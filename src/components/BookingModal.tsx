import React, { useEffect, useRef, useState } from 'react';
import { X, Calendar, Clock, Bell } from 'lucide-react';
import { Artist, NailService, PortfolioItem } from '../types';
import { DEMO_CLIENT_PROFILE, getRelativeDateISO } from '../data/initialData';
import { SafeImage } from './common/SafeImage';
import { CornerFlourish } from './OrnamentalFlourish';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  artists: Artist[];
  initialArtist?: Artist | null;
  initialLook?: PortfolioItem | null;
  onProceedToCheckout: (bookingDetails: {
    artist: Artist;
    service: NailService;
    date: string;
    timeSlot: string;
    clientName: string;
    clientPhone: string;
    clientEmail: string;
    customNotes: string;
    enablePush: boolean;
    enableSMS: boolean;
    referenceLook?: PortfolioItem;
  }) => void;
  onTestSMS: (
    phone: string,
    artistName: string,
    serviceName: string,
    date: string,
    time: string
  ) => void;
  onTestPush: (artistName: string, serviceName: string) => void;
}

const TIME_SLOTS = ['10:00', '11:30', '13:00', '14:30', '16:00', '17:30', '19:00'];

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  onClose,
  artists,
  initialArtist,
  initialLook,
  onProceedToCheckout,
  onTestSMS,
  onTestPush,
}) => {
  if (!isOpen) return null;

  return (
    <BookingModalContent
      onClose={onClose}
      artists={artists}
      initialArtist={initialArtist}
      initialLook={initialLook}
      onProceedToCheckout={onProceedToCheckout}
      onTestSMS={onTestSMS}
      onTestPush={onTestPush}
    />
  );
};

type BookingModalContentProps = Omit<BookingModalProps, 'isOpen'>;

const BookingModalContent: React.FC<BookingModalContentProps> = ({
  onClose,
  artists,
  initialArtist,
  initialLook,
  onProceedToCheckout,
  onTestSMS,
  onTestPush,
}) => {
  const minDateISO = getRelativeDateISO(0);

  const [selectedArtistId, setSelectedArtistId] = useState<string>(
    initialArtist?.id || initialLook?.artistId || artists[0]?.id || ''
  );

  const currentArtist = artists.find((a) => a.id === selectedArtistId) || artists[0];

  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    currentArtist?.services[0]?.id || ''
  );
  const currentService =
    currentArtist?.services.find((s) => s.id === selectedServiceId) || currentArtist?.services[0];

  const [selectedDate, setSelectedDate] = useState<string>(() => getRelativeDateISO(2));
  const [selectedSlot, setSelectedSlot] = useState<string>('14:30');

  const [clientName, setClientName] = useState<string>(DEMO_CLIENT_PROFILE.name);
  const [clientPhone, setClientPhone] = useState<string>(DEMO_CLIENT_PROFILE.phone);
  const [clientEmail, setClientEmail] = useState<string>(DEMO_CLIENT_PROFILE.email);
  const [customNotes, setCustomNotes] = useState<string>(
    'Prefer coffin shape length 2; matte velvet base with sculpted liquid chrome crests.'
  );

  const [enablePush, setEnablePush] = useState<boolean>(true);
  const [enableSMS, setEnableSMS] = useState<boolean>(true);
  const [smsTestDispatched, setSmsTestDispatched] = useState<boolean>(false);
  const [pushTestDispatched, setPushTestDispatched] = useState<boolean>(false);

  const smsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (smsTimerRef.current) clearTimeout(smsTimerRef.current);
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    };
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentArtist || !currentService) return;

    onProceedToCheckout({
      artist: currentArtist,
      service: currentService,
      date: selectedDate,
      timeSlot: selectedSlot,
      clientName,
      clientPhone,
      clientEmail,
      customNotes,
      enablePush,
      enableSMS,
      referenceLook: initialLook || undefined,
    });
  };

  const handleTriggerTestSMS = () => {
    if (!currentArtist || !currentService) return;
    onTestSMS(clientPhone, currentArtist.name, currentService.name, selectedDate, selectedSlot);
    setSmsTestDispatched(true);
    if (smsTimerRef.current) clearTimeout(smsTimerRef.current);
    smsTimerRef.current = setTimeout(() => setSmsTestDispatched(false), 3000);
  };

  const handleTriggerTestPush = () => {
    if (!currentArtist || !currentService) return;
    onTestPush(currentArtist.name, currentService.name);
    setPushTestDispatched(true);
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    pushTimerRef.current = setTimeout(() => setPushTestDispatched(false), 3000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close booking dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-sm cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        className="relative z-10 w-full max-w-2xl rounded-xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <CornerFlourish position="top-left" />
        <CornerFlourish position="top-right" />

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-mono text-[var(--accent)]">
              STEP 1 OF 2 · APPOINTMENT CONFIGURATION
            </div>
            <h2
              id="booking-modal-title"
              className="font-display text-xl font-medium text-[var(--text)]"
            >
              Book Manicure Session
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6">
          {/* Reference Look Card */}
          {initialLook && (
            <div className="flex items-center gap-4 p-3 bg-[var(--surface-muted)] rounded-lg border border-[var(--border)]">
              <SafeImage
                src={initialLook.image}
                fallbackSrc="/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg"
                alt={initialLook.title}
                className="w-16 h-16 rounded-lg object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-[var(--accent)] font-mono">
                  SELECTED REFERENCE LOOK
                </div>
                <h4 className="text-sm font-medium text-[var(--text)] truncate">
                  {initialLook.title}
                </h4>
                <p className="text-xs text-[var(--text-secondary)]">
                  By {initialLook.artistName} · ${initialLook.priceUSD} USD
                </p>
              </div>
            </div>
          )}

          {/* Artist Selector */}
          <div className="space-y-2">
            <p
              id="booking-artist-label"
              className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
            >
              Select Master Artist
            </p>
            <div
              role="group"
              aria-labelledby="booking-artist-label"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
            >
              {artists.map((art) => {
                const isSelected = art.id === selectedArtistId;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => {
                      setSelectedArtistId(art.id);
                      if (art.services[0]) setSelectedServiceId(art.services[0].id);
                    }}
                    className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <SafeImage
                      src={art.avatar}
                      fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                      alt={art.name}
                      className="w-9 h-9 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <div className="truncate">
                      <p className="text-xs font-medium text-[var(--text)] truncate">{art.name}</p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate tabular-nums">
                        ★ {art.rating} ({art.totalReviews})
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Service Selector */}
          {currentArtist && (
            <div className="space-y-2">
              <p
                id="booking-service-label"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
              >
                Choose Service
              </p>
              <div role="group" aria-labelledby="booking-service-label" className="space-y-2">
                {currentArtist.services.map((srv) => {
                  const isSelected = srv.id === selectedServiceId;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setSelectedServiceId(srv.id)}
                      className={`w-full text-left p-3.5 rounded-lg border flex items-center justify-between cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <div className="space-y-1 pr-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-[var(--text)]">{srv.name}</span>
                          <span className="text-[11px] text-[var(--text-muted)] font-mono">
                            · {srv.durationMinutes} mins
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {srv.description}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-base font-medium text-[var(--text)] tabular-nums">
                          ${srv.priceUSD}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)]">Session Deposit</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Date & Time Slot Picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="booking-date"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5"
              >
                <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Appointment Date</span>
              </label>
              <input
                id="booking-date"
                type="date"
                value={selectedDate}
                min={minDateISO}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="booking-time-slot"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Available Time Slot (24h Local)</span>
              </label>
              <select
                id="booking-time-slot"
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Client Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="booking-client-name"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
              >
                Your Full Name
              </label>
              <input
                id="booking-client-name"
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Client Name"
                className="w-full px-3 py-2 text-sm bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="booking-client-phone"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
              >
                Mobile Phone
              </label>
              <input
                id="booking-client-phone"
                type="tel"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="+34 600 000 000"
                className="w-full px-3 py-2 text-sm bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="booking-client-email"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
              >
                Email (for Calendar)
              </label>
              <input
                id="booking-client-email"
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="guest.demo@nailix.example"
                className="w-full px-3 py-2 text-sm bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                required
              />
            </div>
          </div>

          {/* Reminder Scheduler & Alert Preview */}
          <div className="p-4 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[var(--accent)]" />
                <h4 className="text-sm font-medium text-[var(--text)]">
                  Server-Scheduled Reminders &amp; Previews
                </h4>
              </div>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                Express Scheduler + Web Push
              </span>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Confirmed bookings register reminders on `/api/reminders` (delivered via `/ws` + Web
              Push). External carrier SMS requires `REMINDER_WEBHOOK_URL` [SIM preview otherwise].
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3 bg-[var(--surface)] rounded-lg border border-[var(--border)] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--text)]">Server Web Push Alerts</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Browser tray + live WebSocket alert
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleTriggerTestPush}
                    className="text-[10px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {pushTestDispatched ? 'Previewed!' : 'Test Push'}
                  </button>
                  <input
                    type="checkbox"
                    aria-label="Enable simulated push alert"
                    checked={enablePush}
                    onChange={(e) => setEnablePush(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)] rounded cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-3 bg-[var(--surface)] rounded-lg border border-[var(--border)] flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--text)]">Simulated SMS [SIM]</p>
                  <p className="text-[11px] text-[var(--text-muted)]">In-app demo preview only</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleTriggerTestSMS}
                    className="text-[10px] text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {smsTestDispatched ? 'Previewed!' : 'Test SMS'}
                  </button>
                  <input
                    type="checkbox"
                    aria-label="Enable simulated SMS preview"
                    checked={enableSMS}
                    onChange={(e) => setEnableSMS(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)] rounded cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Custom Notes */}
          <div className="space-y-1.5">
            <label
              htmlFor="booking-custom-notes"
              className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
            >
              Custom Art Request &amp; Prep Notes
            </label>
            <textarea
              id="booking-custom-notes"
              rows={2}
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Action buttons */}
          <div className="pt-3 flex items-center justify-between border-t border-[var(--border)]">
            <div className="text-xs">
              <span className="text-[var(--text-secondary)]">Estimated Total: </span>
              <span className="font-mono text-base font-medium text-[var(--text)] tabular-nums">
                ${currentService?.priceUSD || 0} USD
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="editorial-btn-primary text-xs py-2.5 px-5 flex items-center gap-1.5"
              >
                <span>Proceed to Checkout</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
