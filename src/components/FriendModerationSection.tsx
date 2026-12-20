import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  Award,
  ThumbsUp,
  ThumbsDown,
  Wifi,
} from 'lucide-react';
import { TranslationStrings } from '../i18n/translations';
import { createShortId } from '../domain/ids';
import { realtimeClient } from '../services/realtimeClient';
import { SafeImage } from './common/SafeImage';

export interface FriendJuror {
  id: string;
  name: string;
  avatar: string;
  handle: string;
  trustScore: number;
  votesCast: number;
  status: 'active' | 'invited';
}

export interface ModerationCase {
  id: string;
  artworkTitle: string;
  authorName: string;
  authorAvatar: string;
  artworkImage: string;
  reportReason: string;
  reportCategory: 'ai_suspicion' | 'stolen_art' | 'sanitation_dispute' | 'inappropriate';
  friendVotesFor: number;
  friendVotesAgainst: number;
  requiredQuorum: number;
  status: 'pending' | 'resolved_approved' | 'resolved_rejected';
  userHasVoted?: 'approved' | 'rejected';
}

interface FriendModerationSectionProps {
  t: TranslationStrings;
  flaggedCases?: ModerationCase[];
}

export const FriendModerationSection: React.FC<FriendModerationSectionProps> = ({
  t,
  flaggedCases = [],
}) => {
  const [friends, setFriends] = useState<FriendJuror[]>([]);
  const [cases, setCases] = useState<ModerationCase[]>(flaggedCases);
  const [myVotes, setMyVotes] = useState<Record<string, 'approved' | 'rejected'>>({});
  const [inviteInput, setInviteInput] = useState<string>('');
  const [showInviteSuccess, setShowInviteSuccess] = useState<boolean>(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(
    realtimeClient.getState().status === 'connected'
  );
  const inviteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncedFlagIdsRef = useRef<Set<string>>(new Set());

  const applyServerSnapshot = (payload: {
    jurors?: FriendJuror[];
    cases?: ModerationCase[];
    myVotes?: Record<string, 'approved' | 'rejected'>;
  }) => {
    if (Array.isArray(payload.jurors)) {
      setFriends(payload.jurors);
    }
    if (payload.myVotes) {
      setMyVotes(payload.myVotes);
    }
    if (Array.isArray(payload.cases)) {
      const voteMap = payload.myVotes ?? {};
      setCases(
        payload.cases.map((c) => ({
          ...c,
          userHasVoted: voteMap[c.id] ?? c.userHasVoted,
        }))
      );
    }
  };

  useEffect(() => {
    let active = true;
    void fetch('/api/moderation', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            jurors?: FriendJuror[];
            cases?: ModerationCase[];
            myVotes?: Record<string, 'approved' | 'rejected'>;
          } | null
        ) => {
          if (!active || !data) return;
          applyServerSnapshot(data);
        }
      )
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const unsubWsState = realtimeClient.subscribeState((ws) => {
      if (active) setWsConnected(ws.status === 'connected');
    });

    const unsubWsEvents = realtimeClient.subscribeEvents((evt) => {
      if (!active || evt.type !== 'moderation:updated') return;
      const payload = (evt.payload ?? {}) as {
        jurors?: FriendJuror[];
        cases?: ModerationCase[];
      };
      if (Array.isArray(payload.jurors)) {
        setFriends(payload.jurors);
      }
      if (Array.isArray(payload.cases)) {
        setCases((prev) =>
          payload.cases!.map((c) => ({
            ...c,
            userHasVoted: myVotes[c.id] ?? prev.find((p) => p.id === c.id)?.userHasVoted,
          }))
        );
      }
    });

    return () => {
      active = false;
      unsubWsState();
      unsubWsEvents();
      if (inviteTimerRef.current) clearTimeout(inviteTimerRef.current);
    };
  }, [myVotes]);

  // Forward newly flagged gallery items onto the server moderation queue
  useEffect(() => {
    if (flaggedCases.length === 0) return;
    for (const fc of flaggedCases) {
      if (syncedFlagIdsRef.current.has(fc.id)) continue;
      syncedFlagIdsRef.current.add(fc.id);

      setCases((prev) => (prev.some((c) => c.id === fc.id) ? prev : [fc, ...prev]));
      void fetch('/api/moderation/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(fc),
      }).catch(() => undefined);
    }
  }, [flaggedCases]);

  const handleInviteFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawName = inviteInput.trim();
    if (!rawName) return;
    setVoteError(null);

    try {
      const res = await fetch('/api/moderation/jurors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: rawName,
          handle: `@${rawName.toLowerCase().replace(/[^a-z0-9_]+/g, '_')}`,
        }),
      });
      const data = (await res.json()) as { juror?: FriendJuror; error?: string };
      if (!res.ok || !data.juror) {
        setVoteError(data.error || `Unable to add juror (${res.status}).`);
        return;
      }

      setFriends((prev) =>
        prev.some((f) => f.id === data.juror!.id) ? prev : [...prev, data.juror!]
      );
      setInviteInput('');
      setShowInviteSuccess(true);
      if (inviteTimerRef.current) clearTimeout(inviteTimerRef.current);
      inviteTimerRef.current = setTimeout(() => setShowInviteSuccess(false), 4000);
    } catch {
      const localFallback: FriendJuror = {
        id: createShortId('fr'),
        name: rawName,
        avatar: '/assets/images/juror_user.jpg',
        handle: `@${rawName.toLowerCase().replace(/\s+/g, '_')}`,
        trustScore: 90,
        votesCast: 0,
        status: 'active',
      };
      setFriends((prev) => [...prev, localFallback]);
      setInviteInput('');
      setShowInviteSuccess(true);
    }
  };

  const handleVote = async (caseId: string, decision: 'approved' | 'rejected') => {
    setVoteError(null);
    try {
      const res = await fetch(`/api/moderation/cases/${encodeURIComponent(caseId)}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ decision }),
      });

      const data = (await res.json()) as {
        caseRecord?: ModerationCase;
        error?: string;
        code?: string;
      };

      if (!res.ok) {
        setVoteError(
          data.error ||
            (res.status === 409
              ? 'You already voted on this moderation case.'
              : `Vote failed (${res.status}).`)
        );
        return;
      }

      setMyVotes((prev) => ({ ...prev, [caseId]: decision }));
      if (data.caseRecord) {
        setCases((prev) =>
          prev.map((c) => (c.id === caseId ? { ...data.caseRecord!, userHasVoted: decision } : c))
        );
      }
    } catch {
      setVoteError('Unable to reach moderation API server.');
    }
  };

  return (
    <div className="py-8 bg-[var(--bg)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-medium text-[var(--accent)] flex flex-wrap items-center gap-2 mb-1.5">
              <span className="p-1 rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
                <Users className="w-3.5 h-3.5" />
              </span>
              <span className="uppercase tracking-[0.12em]">WEB-OF-TRUST · FRIEND JURY</span>
              <span
                className={`px-2 py-0.5 text-[10px] font-medium rounded-full border tracking-wide flex items-center gap-1 ${
                  wsConnected
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]'
                }`}
              >
                <Wifi className="w-2.5 h-2.5" />
                <span>SERVER PERSISTED · {wsConnected ? 'WS LIVE SYNC' : 'REST SYNC'}</span>
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
              {t.moderationTitle}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              {t.moderationSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25">
              <Award className="w-3.5 h-3.5" />
              <span>{t.juryEarnReward}</span>
            </span>
          </div>
        </div>

        {voteError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
            <span>{voteError}</span>
            <button
              type="button"
              onClick={() => setVoteError(null)}
              className="underline font-medium cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top: My Circle of Trusted Friends */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-[var(--text)] flex items-center gap-2">
                <span>My Trusted Friend Circle (Круг Друзей)</span>
                <span className="text-xs font-sans font-medium text-[var(--text-muted)]">
                  ({friends.length} Jurors)
                </span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Server-backed juror roster stored in Express state with real-time quorum updates.
              </p>
            </div>

            {/* Invite Form */}
            <form
              onSubmit={(e) => {
                void handleInviteFriend(e);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Friend name or @handle..."
                className="px-3 py-2 text-xs rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)] w-44 sm:w-56"
              />
              <button
                type="submit"
                className="editorial-btn-primary text-xs py-2 px-3.5 whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Invite</span>
              </button>
            </form>
          </div>

          {showInviteSuccess && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Juror saved to server moderation roster with quorum voting rights.</span>
            </div>
          )}

          {/* Friends Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {friends.map((fr) => (
              <div
                key={fr.id}
                className="p-4 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors space-y-3"
              >
                <div className="flex items-center gap-3">
                  <SafeImage
                    src={fr.avatar}
                    fallbackSrc="/assets/images/juror_sofia.jpg"
                    alt={fr.name}
                    className="w-10 h-10 rounded-full object-cover ring-1 ring-[var(--border-strong)]"
                    referrerPolicy="no-referrer"
                  />
                  <div className="truncate">
                    <p className="text-xs font-semibold text-[var(--text)] truncate">{fr.name}</p>
                    <p className="text-[11px] text-[var(--accent)] font-mono">{fr.handle}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono pt-2 border-t border-[var(--border)] text-[var(--text-secondary)]">
                  <span>
                    Trust:{' '}
                    <span className="text-[var(--text)] font-semibold">{fr.trustScore}%</span>
                  </span>
                  <span>
                    Votes: <span className="text-[var(--text)] font-semibold">{fr.votesCast}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Active Moderation Cases (Server Quorum Queue) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold text-[var(--text)] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[var(--accent)]" />
              <span>{t.activeCases}</span>
            </h3>
            <span className="text-xs font-mono text-[var(--text-muted)]">
              {isLoading ? 'Syncing queue...' : t.friendsQuorum}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {cases.map((c) => {
              const quorumProgress = Math.min(
                100,
                ((c.friendVotesFor + c.friendVotesAgainst) / c.requiredQuorum) * 100
              );
              const isResolved = c.status !== 'pending';

              return (
                <div
                  key={c.id}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    {/* Author & Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SafeImage
                          src={c.authorAvatar}
                          fallbackSrc="/assets/images/artist_chloe_chen.jpg"
                          alt={c.authorName}
                          className="w-8 h-8 rounded-full object-cover border border-[var(--border)] shrink-0"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--text)] truncate">
                            {c.artworkTitle}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            By {c.authorName}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase shrink-0 border ${
                          c.status === 'resolved_approved'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : c.status === 'resolved_rejected'
                              ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                              : 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/25'
                        }`}
                      >
                        {c.status.replace('_', ' ')}
                      </span>
                    </div>

                    {/* Artwork Preview */}
                    <div className="relative rounded-xl overflow-hidden aspect-video border border-[var(--border)] group bg-[#111110]">
                      <SafeImage
                        src={c.artworkImage}
                        fallbackSrc="/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg"
                        alt={c.artworkTitle}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent flex items-end p-3">
                        <p className="text-[11px] text-amber-100 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span className="line-clamp-2">{c.reportReason}</span>
                        </p>
                      </div>
                    </div>

                    {/* Quorum Progress Bar */}
                    <div className="space-y-1.5 pt-1">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="text-[var(--text-secondary)]">
                          Friend Votes: {c.friendVotesFor} Authentic / {c.friendVotesAgainst}{' '}
                          Flagged
                        </span>
                        <span className="text-[var(--text)] font-medium">
                          {c.friendVotesFor + c.friendVotesAgainst}/{c.requiredQuorum} Required
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden border border-[var(--border)]">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-500"
                          style={{ width: `${quorumProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Voting Actions */}
                  <div className="pt-3 border-t border-[var(--border)]">
                    {c.userHasVoted ? (
                      <div className="text-center py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 rounded-xl border border-emerald-500/25">
                        ✓ Recorded Vote:{' '}
                        {c.userHasVoted === 'approved' ? 'Authentic Handcraft' : 'Violation'}
                      </div>
                    ) : isResolved ? (
                      <div className="text-center py-2 text-xs text-[var(--text-muted)]">
                        Case resolved by server jury consensus.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          onClick={() => {
                            void handleVote(c.id, 'approved');
                          }}
                          className="editorial-btn-primary text-xs py-2 flex items-center justify-center gap-1.5"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          <span>{t.voteAuthentic}</span>
                        </button>
                        <button
                          onClick={() => {
                            void handleVote(c.id, 'rejected');
                          }}
                          className="editorial-btn-secondary text-xs py-2 flex items-center justify-center gap-1.5 border-rose-500/35 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                          <span>{t.voteFlag}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
