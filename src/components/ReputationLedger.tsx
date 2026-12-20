import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  Star,
  ExternalLink,
  Hash,
  Plus,
  CalendarCheck2,
  Lock,
  AlertCircle,
} from 'lucide-react';
import { DEFAULT_ANONYMOUS_SESSION, IdentitySession } from '../domain/identity';
import {
  EligibleBookingForReview,
  PublicReviewView,
  ServerArtistRatingSummary,
} from '../domain/reviews';
import { formatAppMessage } from '../i18n/messages';
import { SupportedLanguage } from '../i18n/translations';
import {
  fetchEligibleBookingsForReview,
  fetchServerReviews,
  submitServerBookingReview,
} from '../infrastructure/reviews/reviewsService';
import { SafeImage } from './common/SafeImage';
import { Review, Artist, ServerAuditLedgerEntry } from '../types';
import { realtimeClient } from '../services/realtimeClient';

interface ReputationLedgerProps {
  reviews: Review[];
  artists: Artist[];
  session?: IdentitySession;
  language?: SupportedLanguage;
  onAddReview: (reviewData: {
    artistId: string;
    artistName: string;
    clientName: string;
    clientAddress: string;
    rating: number;
    breakdown: {
      technique: number;
      hygiene: number;
      durability: number;
      precision: number;
    };
    text: string;
    bookingTxId: string;
  }) => void;
}

export const ReputationLedger: React.FC<ReputationLedgerProps> = ({
  reviews,
  artists,
  session = DEFAULT_ANONYMOUS_SESSION,
  language = 'en',
  onAddReview,
}) => {
  const [selectedArtistFilter, setSelectedArtistFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [inspectedReview, setInspectedReview] = useState<Review | null>(null);

  // Server-backed Sprint 5.2 state
  const [feedMode, setFeedMode] = useState<'loading' | 'server' | 'local_only'>('loading');
  const [serverReviews, setServerReviews] = useState<PublicReviewView[]>([]);
  const [serverArtistRatings, setServerArtistRatings] = useState<
    Record<string, ServerArtistRatingSummary>
  >({});
  const [eligibleBookings, setEligibleBookings] = useState<EligibleBookingForReview[]>([]);
  const [selectedBookingRef, setSelectedBookingRef] = useState<string>('');
  const [serverAuthRequired, setServerAuthRequired] = useState<boolean>(false);
  const [serverSubmitError, setServerSubmitError] = useState<string | null>(null);
  const [isSubmittingServer, setIsSubmittingServer] = useState<boolean>(false);
  const [auditEntries, setAuditEntries] = useState<ServerAuditLedgerEntry[]>([]);
  const [auditChainValid, setAuditChainValid] = useState<boolean | null>(null);

  // Fallback [SIM] local form state (active ONLY when backend API is unreachable)
  const [formArtistId, setFormArtistId] = useState<string>(artists[0]?.id || '');
  const [formClientName, setFormClientName] = useState<string>('Marina Sol (Demo)');
  const [formClientAddress, setFormClientAddress] = useState<string>('0xSIM_3dA2...98c1');
  const [formTechnique, setFormTechnique] = useState<number>(5);
  const [formHygiene, setFormHygiene] = useState<number>(5);
  const [formDurability, setFormDurability] = useState<number>(5);
  const [formPrecision, setFormPrecision] = useState<number>(5);
  const [formText, setFormText] = useState<string>(
    'Exemplary Russian prep. The metallic chrome application has zero bubbling or texture flaws.'
  );
  const [formBookingTx, setFormBookingTx] = useState<string>('0xSIM_DEMO_BOOKING_REF');

  const hasServerPasskey =
    session.authenticated && session.verificationScope === 'server_spki_verified';

  const refreshServerState = useCallback(async () => {
    const feed = await fetchServerReviews();
    if (!feed.available) {
      setFeedMode('local_only');
      setEligibleBookings([]);
      return;
    }

    setFeedMode('server');
    setServerReviews(feed.reviews);
    setServerArtistRatings(feed.artistRatings);

    if (hasServerPasskey) {
      const eligible = await fetchEligibleBookingsForReview();
      if (eligible.available && eligible.requiresAuth) {
        setServerAuthRequired(true);
        setEligibleBookings([]);
        setSelectedBookingRef('');
      } else if (eligible.available && !eligible.requiresAuth) {
        setServerAuthRequired(false);
        setEligibleBookings(eligible.eligibleBookings);
        if (eligible.eligibleBookings.length > 0) {
          setSelectedBookingRef((prev) =>
            eligible.eligibleBookings.some((b) => b.bookingReferenceId === prev)
              ? prev
              : eligible.eligibleBookings[0].bookingReferenceId
          );
        } else {
          setSelectedBookingRef('');
        }
      } else {
        setEligibleBookings([]);
      }
    } else {
      setServerAuthRequired(true);
      setEligibleBookings([]);
      setSelectedBookingRef('');
    }
  }, [hasServerPasskey]);

  useEffect(() => {
    void refreshServerState();
  }, [refreshServerState, session.credentialId]);

  useEffect(() => {
    let active = true;
    const loadAuditChain = async () => {
      try {
        const res = await fetch('/api/ledger', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          valid?: boolean;
          entries?: ServerAuditLedgerEntry[];
        };
        if (!active) return;
        if (typeof data.valid === 'boolean') setAuditChainValid(data.valid);
        if (Array.isArray(data.entries)) setAuditEntries(data.entries.slice(-8).reverse());
      } catch {
        // Offline mode cleanly ignores
      }
    };
    void loadAuditChain();

    const unsubWs = realtimeClient.subscribeEvents((evt) => {
      if (evt.type !== 'ledger:entry') return;
      const payload = (evt.payload ?? {}) as { entry?: ServerAuditLedgerEntry };
      if (!payload.entry) return;
      setAuditEntries((prev) =>
        prev.some((e) => e.index === payload.entry!.index)
          ? prev
          : [payload.entry!, ...prev].slice(0, 8)
      );
    });

    return () => {
      active = false;
      unsubWs();
    };
  }, []);

  const clampScore = (val: number): number => {
    if (!Number.isFinite(val)) return 5;
    return Math.min(5, Math.max(1, Math.round(val)));
  };

  const computedRating = Number(
    (
      (clampScore(formTechnique) +
        clampScore(formHygiene) +
        clampScore(formDurability) +
        clampScore(formPrecision)) /
      4
    ).toFixed(1)
  );

  const filteredServerReviews =
    selectedArtistFilter === 'all'
      ? serverReviews
      : serverReviews.filter((r) => r.artistId === selectedArtistFilter);

  const filteredSeedReviews =
    selectedArtistFilter === 'all'
      ? reviews
      : reviews.filter((r) => r.artistId === selectedArtistFilter);

  const selectedEligibleBooking =
    eligibleBookings.find((b) => b.bookingReferenceId === selectedBookingRef) ??
    eligibleBookings[0] ??
    null;

  const handleOpenModal = () => {
    setServerSubmitError(null);
    if (feedMode === 'server') {
      if (!hasServerPasskey || eligibleBookings.length === 0) return;
      if (!selectedBookingRef && eligibleBookings[0]) {
        setSelectedBookingRef(eligibleBookings[0].bookingReferenceId);
      }
    }
    setIsModalOpen(true);
  };

  const handleServerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEligibleBooking) return;

    setServerSubmitError(null);
    setIsSubmittingServer(true);
    try {
      const result = await submitServerBookingReview({
        bookingReferenceId: selectedEligibleBooking.bookingReferenceId,
        artistId: selectedEligibleBooking.artistId,
        rating: computedRating,
        breakdown: {
          technique: clampScore(formTechnique),
          hygiene: clampScore(formHygiene),
          durability: clampScore(formDurability),
          precision: clampScore(formPrecision),
        },
        text: formText.trim(),
        language,
      });

      setServerReviews((prev) => {
        const withoutSame = prev.filter((r) => r.id !== result.review.id);
        return [result.review, ...withoutSame];
      });
      setServerArtistRatings((prev) => ({
        ...prev,
        [result.artistRating.artistId]: result.artistRating,
      }));
      const remaining = eligibleBookings.filter(
        (b) => b.bookingReferenceId !== selectedEligibleBooking.bookingReferenceId
      );
      setEligibleBookings(remaining);
      setSelectedBookingRef(remaining[0]?.bookingReferenceId ?? '');
      setIsModalOpen(false);
    } catch (err) {
      setServerSubmitError(
        err instanceof Error ? err.message : formatAppMessage('reviews.submit_error', {}, language)
      );
    } finally {
      setIsSubmittingServer(false);
    }
  };

  const handleLocalSimSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const art = artists.find((a) => a.id === formArtistId) || artists[0];
    if (!art) return;

    onAddReview({
      artistId: art.id,
      artistName: art.name,
      clientName: formClientName,
      clientAddress: formClientAddress,
      rating: computedRating,
      breakdown: {
        technique: clampScore(formTechnique),
        hygiene: clampScore(formHygiene),
        durability: clampScore(formDurability),
        precision: clampScore(formPrecision),
      },
      text: formText,
      bookingTxId: formBookingTx,
    });
    setIsModalOpen(false);
  };

  const canPostServerReview =
    feedMode === 'server' && hasServerPasskey && !serverAuthRequired && eligibleBookings.length > 0;

  return (
    <div className="py-8 bg-[var(--bg)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            {feedMode === 'server' ? (
              <>
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center gap-2 mb-1">
                  <span className="flex items-center gap-1.5 uppercase tracking-[0.12em]">
                    <CalendarCheck2 className="w-3.5 h-3.5" />
                    <span>BOOKING-GATED REVIEWS</span>
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 tracking-wide">
                    SERVER API · CAPTURED DEPOSIT REQUIRED
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
                  {formatAppMessage('reviews.server_banner_title', {}, language)}
                </h2>
                <div className="my-2 p-3 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{formatAppMessage('reviews.server_banner_desc', {}, language)}</span>
                </div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-medium text-[var(--accent)] flex flex-wrap items-center gap-2 mb-1">
                  <span className="flex items-center gap-1.5 uppercase tracking-[0.12em]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>DEMO REPUTATION LEDGER [SIM]</span>
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30 tracking-wide">
                    [SIM] LOCAL_ONLY REPUTATION
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
                  Session Reputation &amp; Demo Review Stream [SIM]
                </h2>
                <div className="my-2 p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl text-[11px] text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <span className="font-mono font-semibold bg-rose-500/15 px-1.5 py-0.5 rounded text-rose-700 dark:text-rose-300 text-[10px]">
                    [SIM]
                  </span>
                  <span>
                    Backend API недоступен (статичный / офлайн режим LOCAL_ONLY): демо-отзывы и
                    [SIM] хэши (Web Crypto SHA-256) сохраняются только в IndexedDB браузера.
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              aria-label="Filter artist reviews"
              value={selectedArtistFilter}
              onChange={(e) => setSelectedArtistFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-[var(--surface)] border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
            >
              <option value="all">All Artists</option>
              {artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            {feedMode === 'server' ? (
              <button
                type="button"
                onClick={handleOpenModal}
                disabled={!canPostServerReview}
                className={`px-4 py-2 text-xs font-medium rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  canPostServerReview
                    ? 'editorial-btn-primary'
                    : 'text-[var(--text-muted)] bg-[var(--surface-muted)] border border-[var(--border)] cursor-not-allowed opacity-70'
                }`}
              >
                {canPostServerReview ? (
                  <Plus className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Leave Booking Review</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenModal}
                className="editorial-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Demo Review [SIM]</span>
              </button>
            )}
          </div>
        </div>

        {/* Strict Gating Notice when Server Mode is active but user has no eligible booking */}
        {feedMode === 'server' && !canPostServerReview && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              {hasServerPasskey && !serverAuthRequired
                ? formatAppMessage('reviews.gate_no_booking', {}, language)
                : formatAppMessage('reviews.gate_signin_required', {}, language)}
            </span>
          </div>
        )}

        {/* Artist Trust Cards Overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {artists.map((art) => {
            const serverSummary = serverArtistRatings[art.id];
            const showServerRating = feedMode === 'server' && Boolean(serverSummary);

            return (
              <div
                key={art.id}
                className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4 hover:border-[var(--border-strong)] transition-colors"
              >
                <div className="flex items-center gap-3.5">
                  <SafeImage
                    src={art.avatar}
                    fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                    alt={art.name}
                    className="w-11 h-11 rounded-full object-cover border border-[var(--border)]"
                    referrerPolicy="no-referrer"
                  />
                  <div className="truncate">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-semibold text-[var(--text)] truncate">
                        {art.name}
                      </h4>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    </div>
                    <p className="text-xs text-[var(--text-muted)] truncate">{art.verifiedTier}</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-[var(--border)] text-center">
                  <div>
                    <p className="font-mono text-base font-semibold text-[var(--text)] tabular-nums">
                      {showServerRating ? serverSummary.rating.toFixed(2) : art.rating}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {showServerRating
                        ? `Server Rating (${serverSummary.totalReviews})`
                        : `Seed [SIM] (${art.totalReviews})`}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-semibold text-[var(--accent)] tabular-nums">
                      {art.reputationScore}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">Demo Score [SIM]</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {art.stakedNAIL.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">$NAIL [SIM]</p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                  <span>Ref: {art.walletAddress}</span>
                  <span
                    className={
                      showServerRating
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-300'
                    }
                  >
                    {showServerRating ? 'Live Booking Stats' : '[SIM] Demo Baseline'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Server Booking-Gated Reviews */}
        {feedMode === 'server' && (
          <div className="space-y-4 pt-2">
            <h3 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider flex items-center gap-2">
              <CalendarCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Confirmed Booking Reviews ({filteredServerReviews.length})</span>
            </h3>

            {filteredServerReviews.length === 0 ? (
              <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
                No server-confirmed booking reviews yet for the selected artist filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredServerReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-5 rounded-2xl bg-[var(--surface)] border border-emerald-500/30 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[var(--text)]">
                            {rev.authorDisplayName}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            {formatAppMessage('reviews.badge_confirmed_booking', {}, language)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--accent)] mt-0.5">
                          Review for{' '}
                          <span className="text-[var(--text)] font-medium">{rev.artistName}</span>
                          {rev.appointmentDate
                            ? ` · ${rev.appointmentDate}${rev.appointmentTimeSlot ? ` ${rev.appointmentTimeSlot}` : ''}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 text-xs font-mono text-[var(--accent)] shrink-0">
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span className="font-semibold">{rev.rating.toFixed(1)}</span>
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      &ldquo;{rev.text}&rdquo;
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--text-muted)] font-mono py-2 border-y border-[var(--border)]">
                      <div>
                        Technique:{' '}
                        <span className="text-[var(--text)]">{rev.breakdown.technique}/5</span>
                      </div>
                      <div>
                        Hygiene:{' '}
                        <span className="text-[var(--text)]">{rev.breakdown.hygiene}/5</span>
                      </div>
                      <div>
                        Durability:{' '}
                        <span className="text-[var(--text)]">{rev.breakdown.durability}/5</span>
                      </div>
                      <div>
                        Precision:{' '}
                        <span className="text-[var(--text)]">{rev.breakdown.precision}/5</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                      <span className="truncate max-w-[260px] text-emerald-700 dark:text-emerald-400">
                        Booking: {rev.bookingReferenceId}
                      </span>
                      <span className="text-[10px]">
                        {new Date(rev.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Live Server SHA-256 Append-Only Audit Ledger */}
        {auditEntries.length > 0 && (
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
              <h3 className="text-xs font-mono font-semibold text-[var(--text)] uppercase tracking-wider flex items-center gap-2">
                <Hash className="w-4 h-4 text-[var(--accent)]" />
                <span>Server Append-Only SHA-256 Audit Chain ({auditEntries.length} Recent)</span>
              </h3>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                  auditChainValid
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                {auditChainValid ? 'CHAIN INTEGRITY INTACT' : 'CHAIN STATUS PENDING'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {auditEntries.slice(0, 4).map((entry) => (
                <div
                  key={entry.index}
                  className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] font-mono text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between text-[var(--accent)]">
                    <span>
                      Entry #{entry.index} · {entry.eventType}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-[var(--text)] truncate">{entry.summary}</p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-400 truncate">
                    SHA-256: {entry.entryHash}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pre-Seeded / Local Demo Fixtures (Explicitly Separated & Badged [SIM]) */}
        <div className="space-y-4 pt-2">
          <h3 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider">
            [SIM] Seed Demo Samples ({filteredSeedReviews.length})
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredSeedReviews.map((rev) => (
              <div
                key={rev.id}
                className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4 hover:border-[var(--border-strong)] transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {rev.clientName}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] font-mono">
                        ({rev.clientAddress})
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full border ${
                          rev.verifiedInPerson
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {rev.verifiedInPerson ? '[SIM] Seed Sample' : '[SIM] Unverified Demo'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--accent)] mt-0.5">
                      Review for{' '}
                      <span className="text-[var(--text)] font-medium">{rev.artistName}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1 text-xs font-mono text-[var(--accent)] shrink-0">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span className="font-semibold">{rev.rating.toFixed(1)}</span>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  &ldquo;{rev.text}&rdquo;
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--text-muted)] font-mono py-2 border-y border-[var(--border)]">
                  <div>
                    Technique:{' '}
                    <span className="text-[var(--text)]">{rev.breakdown.technique}/5</span>
                  </div>
                  <div>
                    Hygiene: <span className="text-[var(--text)]">{rev.breakdown.hygiene}/5</span>
                  </div>
                  <div>
                    Durability:{' '}
                    <span className="text-[var(--text)]">{rev.breakdown.durability}/5</span>
                  </div>
                  <div>
                    Precision:{' '}
                    <span className="text-[var(--text)]">{rev.breakdown.precision}/5</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                  <div className="space-y-0.5 truncate max-w-[280px]">
                    <p className="text-[var(--text)] flex items-center gap-1">
                      <Hash className="w-3 h-3 text-[var(--accent)]" />
                      <span>Demo Block #{rev.blockHeight} [SIM]</span>
                    </p>
                    <p className="truncate text-[10px]">Hash: {rev.blockHash.slice(0, 24)}...</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setInspectedReview(rev)}
                    className="text-[var(--accent)] hover:underline text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>Inspect Payload</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Block Inspector Modal */}
      {inspectedReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="relative w-full max-w-xl bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2 text-[var(--accent)]">
                <ShieldCheck className="w-4 h-4" />
                <h3 className="font-mono text-sm font-semibold text-[var(--text)]">
                  Demo Block #{inspectedReview.blockHeight} Payload [SIM]
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedReview(null)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="space-y-3 font-mono text-xs">
              <div className="p-3 bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] space-y-1">
                <span className="text-[var(--text-muted)] text-[10px]">
                  LOCAL PAYLOAD HASH [SIM]
                </span>
                <p className="text-[var(--text)] break-all text-[11px]">
                  {inspectedReview.blockHash}
                </p>
              </div>

              <div className="p-3 bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] space-y-1">
                <span className="text-[var(--text-muted)] text-[10px]">
                  PREVIOUS ENTRY REF [SIM]
                </span>
                <p className="text-[var(--text-secondary)] break-all text-[11px]">
                  {inspectedReview.parentHash}
                </p>
              </div>

              <div className="p-3 bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] space-y-1">
                <span className="text-[var(--text-muted)] text-[10px]">
                  DEMO BOOKING REFERENCE [SIM]
                </span>
                <p className="text-emerald-700 dark:text-emerald-400 break-all text-[11px]">
                  {inspectedReview.verifiedBookingTx}
                </p>
              </div>

              <div className="flex justify-between text-[11px] text-rose-700 dark:text-rose-300 pt-1">
                <span>
                  Verification:{' '}
                  {inspectedReview.verifiedInPerson
                    ? '[SIM] Pre-seeded Demo Entry'
                    : '[SIM] Unverified Client Submission'}
                </span>
                <span>Browser Session Only</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Booking-Gated Server Review Modal OR [SIM] Local Offline Modal */}
      {isModalOpen && feedMode === 'server' && selectedEligibleBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div>
                <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                  SERVER BOOKING-GATED SUBMISSION
                </span>
                <h3 className="font-display text-lg font-semibold text-[var(--text)]">
                  Post Booking Review
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                Close
              </button>
            </div>

            <form
              onSubmit={(e) => {
                void handleServerSubmit(e);
              }}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="server-booking-select"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Eligible Captured Booking
                </label>
                <select
                  id="server-booking-select"
                  value={selectedEligibleBooking.bookingReferenceId}
                  onChange={(e) => setSelectedBookingRef(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono focus:outline-none focus:border-[var(--border-strong)]"
                >
                  {eligibleBookings.map((b) => (
                    <option key={b.bookingReferenceId} value={b.bookingReferenceId}>
                      {b.bookingReferenceId} · {b.artistName} ({b.serviceName})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Booked Master (Locked)
                  </span>
                  <div className="mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)]">
                    {selectedEligibleBooking.artistName}
                  </div>
                </div>
                <div>
                  <span className="block text-xs text-[var(--text-secondary)]">Passkey Author</span>
                  <div className="mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-emerald-700 dark:text-emerald-400 truncate">
                    {session.displayName ?? 'Passkey Client'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label
                    htmlFor="srv-score-technique"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Technique
                  </label>
                  <input
                    id="srv-score-technique"
                    type="number"
                    min="1"
                    max="5"
                    value={formTechnique}
                    onChange={(e) => setFormTechnique(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="srv-score-hygiene"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Hygiene
                  </label>
                  <input
                    id="srv-score-hygiene"
                    type="number"
                    min="1"
                    max="5"
                    value={formHygiene}
                    onChange={(e) => setFormHygiene(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="srv-score-durability"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Durability
                  </label>
                  <input
                    id="srv-score-durability"
                    type="number"
                    min="1"
                    max="5"
                    value={formDurability}
                    onChange={(e) => setFormDurability(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="srv-score-precision"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Precision
                  </label>
                  <input
                    id="srv-score-precision"
                    type="number"
                    min="1"
                    max="5"
                    value={formPrecision}
                    onChange={(e) => setFormPrecision(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="srv-review-commentary"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Review Commentary (Overall {computedRating.toFixed(1)}/5)
                </label>
                <textarea
                  id="srv-review-commentary"
                  rows={3}
                  minLength={5}
                  maxLength={1500}
                  value={formText}
                  onChange={(e) => setFormText(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
                  required
                />
              </div>

              {serverSubmitError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{serverSubmitError}</span>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="editorial-btn-secondary px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingServer}
                  className="editorial-btn-primary px-5 py-2 text-xs disabled:opacity-60"
                >
                  {isSubmittingServer ? 'Saving...' : 'Publish Booking Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isModalOpen && feedMode !== 'server' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div>
                <span className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                  [SIM] DEMO SUBMISSION
                </span>
                <h3 className="font-display text-lg font-semibold text-[var(--text)]">
                  Submit Demo Master Review [SIM]
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text)] cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleLocalSimSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="review-artist-select"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Select Artist
                </label>
                <select
                  id="review-artist-select"
                  value={formArtistId}
                  onChange={(e) => setFormArtistId(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)]"
                >
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.handle})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="review-client-name"
                    className="text-xs text-[var(--text-secondary)]"
                  >
                    Your Name
                  </label>
                  <input
                    id="review-client-name"
                    type="text"
                    value={formClientName}
                    onChange={(e) => setFormClientName(e.target.value)}
                    className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="review-client-ref"
                    className="text-xs text-[var(--text-secondary)]"
                  >
                    Demo Handle / Ref
                  </label>
                  <input
                    id="review-client-ref"
                    type="text"
                    value={formClientAddress}
                    onChange={(e) => setFormClientAddress(e.target.value)}
                    className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label
                    htmlFor="review-score-technique"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Technique
                  </label>
                  <input
                    id="review-score-technique"
                    type="number"
                    min="1"
                    max="5"
                    value={formTechnique}
                    onChange={(e) => setFormTechnique(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="review-score-hygiene"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Hygiene
                  </label>
                  <input
                    id="review-score-hygiene"
                    type="number"
                    min="1"
                    max="5"
                    value={formHygiene}
                    onChange={(e) => setFormHygiene(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="review-score-durability"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Durability
                  </label>
                  <input
                    id="review-score-durability"
                    type="number"
                    min="1"
                    max="5"
                    value={formDurability}
                    onChange={(e) => setFormDurability(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="review-score-precision"
                    className="text-[10px] text-[var(--text-secondary)]"
                  >
                    Precision
                  </label>
                  <input
                    id="review-score-precision"
                    type="number"
                    min="1"
                    max="5"
                    value={formPrecision}
                    onChange={(e) => setFormPrecision(Number(e.target.value))}
                    className="w-full mt-1 px-2 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="review-commentary" className="text-xs text-[var(--text-secondary)]">
                  Review Commentary
                </label>
                <textarea
                  id="review-commentary"
                  rows={2}
                  value={formText}
                  onChange={(e) => setFormText(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)]"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="review-booking-ref"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Demo Booking Ref [SIM] (Unverified)
                </label>
                <input
                  id="review-booking-ref"
                  type="text"
                  value={formBookingTx}
                  onChange={(e) => setFormBookingTx(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono"
                  required
                />
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="editorial-btn-secondary px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" className="editorial-btn-primary px-5 py-2 text-xs">
                  Save Demo Review [SIM]
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
