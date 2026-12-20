import React, { useEffect, useState } from 'react';
import {
  X,
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
  Download,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { Appointment, Artist } from '../types';
import { StorageBackendKind, StorageHealth } from '../domain/storage';
import { CalendarSyncButtons } from './CalendarSyncButtons';
import { SafeImage } from './common/SafeImage';
import { downloadAllAppointmentsIcs } from '../utils/calendarSync';
import { CornerFlourish } from './OrnamentalFlourish';
import { triggerHaptic } from '../utils/haptics';

interface ClientAppointmentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  appointments: Appointment[];
  artists: Artist[];
  onOpenBooking: () => void;
  onResetLocalData?: (options: { preserveIdentity: boolean }) => void;
  storageBackend?: StorageBackendKind;
  storageHealth?: StorageHealth;
  pendingOutboxCount?: number;
  theme?: 'dark' | 'light';
  onNotification?: (msg: string) => void;
}

export const ClientAppointmentsModal: React.FC<ClientAppointmentsModalProps> = ({
  isOpen,
  onClose,
  appointments,
  artists,
  onOpenBooking,
  onResetLocalData,
  storageBackend = 'indexeddb',
  storageHealth = 'ok',
  pendingOutboxCount = 0,
  onNotification,
}) => {
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);
  const [alsoClearIdentity, setAlsoClearIdentity] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const confirmedAppointments = appointments.filter((a) => a.status !== 'cancelled');

  const handleDownloadAll = () => {
    triggerHaptic('success');
    downloadAllAppointmentsIcs(confirmedAppointments, artists);
    if (onNotification) {
      onNotification(
        `Все ${confirmedAppointments.length} записи выгружены в один календарный файл (.ics)!`
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Закрыть мои записи"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-sm cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="appointments-modal-title"
        className="relative z-10 w-full max-w-3xl rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xl flex flex-col max-h-[92vh]"
      >
        <CornerFlourish position="top-left" />
        <CornerFlourish position="top-right" />

        {/* Modal Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="appointments-modal-title"
                  className="font-display font-medium text-lg sm:text-xl text-[var(--text)]"
                >
                  Мои Записи и Синхронизация
                </h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--success)] font-medium">
                  {confirmedAppointments.length} Активных
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Экспорт в Google Calendar, Apple Calendar (.ICS) и Microsoft Outlook
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {confirmedAppointments.length > 1 && (
              <button
                type="button"
                onClick={handleDownloadAll}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:opacity-90 text-xs font-medium text-[var(--text)] transition-opacity cursor-pointer"
                title="Скачать все записи единым файлом .ics"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Экспорт всех (.ICS)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content list */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto max-h-[70vh] bg-[var(--bg)]">
          {confirmedAppointments.length === 0 ? (
            <div className="text-center py-12 space-y-4">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]">
                <Calendar className="w-7 h-7 opacity-80" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-lg font-medium text-[var(--text)]">
                  У вас пока нет активных записей
                </h3>
                <p className="text-xs max-w-sm mx-auto text-[var(--text-secondary)]">
                  Выберите мастера в каталоге или дизайн в галерее, забронируйте удобное время и
                  синхронизируйте его с вашим календарём!
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBooking();
                }}
                className="editorial-btn-primary text-xs py-2.5 px-6 inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Забронировать сеанс</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {confirmedAppointments.map((apt) => {
                const artist = artists.find((a) => a.id === apt.artistId);

                return (
                  <div
                    key={apt.id}
                    className="p-4 sm:p-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-3.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <SafeImage
                          src={apt.artistAvatar}
                          fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                          alt={apt.artistName}
                          className="w-11 h-11 rounded-lg object-cover border border-[var(--border)] shrink-0"
                          referrerPolicy="no-referrer"
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-display font-medium text-base text-[var(--text)]">
                              {apt.serviceName}
                            </h4>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-[var(--success)]">
                              {apt.status === 'escrow_locked'
                                ? 'Deposit Hold [SIM]'
                                : apt.status.toUpperCase()}
                            </span>
                            {apt.origin === 'seed' && (
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[var(--text-muted)]">
                                DEMO SEED
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            Мастер:{' '}
                            <span className="text-[var(--text)] font-medium">{apt.artistName}</span>
                          </p>
                          {artist?.salonAddress && (
                            <p className="text-[11px] flex items-center gap-1 text-[var(--text-muted)]">
                              <MapPin className="w-3 h-3 shrink-0 text-[var(--accent)]" />
                              <span className="truncate max-w-[280px] sm:max-w-md">
                                {artist.salonAddress}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between border-t sm:border-t-0 pt-2 sm:pt-0 font-mono text-right border-[var(--border)]">
                        <div className="flex items-center gap-1.5 font-medium text-xs sm:text-sm text-[var(--text)]">
                          <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>{apt.date}</span>
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                          <Clock className="w-3 h-3 text-[var(--text-muted)]" />
                          <span>{apt.timeSlot}</span>
                        </div>
                        <div className="text-[11px] pt-0.5 text-[var(--text-muted)] tabular-nums">
                          ${apt.price} USD ({apt.cryptoEquivalent || apt.currency})
                        </div>
                      </div>
                    </div>

                    {(apt.referenceLookTitle || apt.customNotes) && (
                      <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-xs space-y-1 text-[var(--text-secondary)]">
                        {apt.referenceLookTitle && (
                          <div className="text-[11px] font-mono text-[var(--accent)]">
                            Референс: {apt.referenceLookTitle}
                          </div>
                        )}
                        {apt.customNotes && (
                          <div className="text-[11px] italic">«{apt.customNotes}»</div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-[var(--border)]">
                      <CalendarSyncButtons
                        appointment={apt}
                        artist={artist}
                        variant="inline"
                        onNotification={onNotification}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Reset Confirmation Drawer (L-13) */}
          {confirmResetOpen && onResetLocalData && (
            <div className="p-4 rounded-xl border border-red-500/35 bg-red-500/5 space-y-3 text-xs">
              <div className="flex items-start gap-2 text-[var(--danger)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-medium">Подтвердите сброс локальной демо-базы</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Будут удалены пользовательские записи, лайки/избранное, отзывы, чат и пины карты
                    (вернутся исходные демо-фикстуры). Локальная очередь Outbox также очистится.
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] cursor-pointer select-none text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={alsoClearIdentity}
                  onChange={(e) => setAlsoClearIdentity(e.target.checked)}
                  className="accent-red-500"
                />
                <span>Также удалить локальный реестр ключей Passkey и активную сессию</span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetLocalData({ preserveIdentity: !alsoClearIdentity });
                    setConfirmResetOpen(false);
                    setAlsoClearIdentity(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                >
                  Подтвердить сброс
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmResetOpen(false);
                    setAlsoClearIdentity(false);
                  }}
                  className="editorial-btn-secondary px-3 py-1.5 cursor-pointer"
                >
                  Отмена
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] font-mono bg-[var(--surface)] text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 ${
                storageHealth === 'ok' && storageBackend === 'indexeddb'
                  ? 'text-[var(--success)]'
                  : 'text-[var(--warning)]'
              }`}
            />
            <span>
              {storageBackend === 'indexeddb'
                ? storageHealth === 'degraded'
                  ? 'IndexedDB (режим DEGRADED — буфер в памяти)'
                  : 'Локальная база IndexedDB (сохраняется оффлайн)'
                : 'Временный Memory-фоллбэк (данные не сохранятся после F5)'}
              {pendingOutboxCount > 0 ? ` · Outbox: ${pendingOutboxCount} (без облака)` : ''}
              {' · [SIM] Депозит-превью'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {confirmedAppointments.length > 1 && (
              <button
                type="button"
                onClick={handleDownloadAll}
                className="underline cursor-pointer text-[var(--accent)] hover:opacity-80"
              >
                Скачать единый .ICS для всех записей
              </button>
            )}
            {onResetLocalData && (
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="text-xs underline cursor-pointer text-[var(--text-muted)] hover:text-[var(--danger)]"
              >
                Сбросить локальную демо-базу
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="editorial-btn-primary px-5 py-2 text-xs font-medium cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
