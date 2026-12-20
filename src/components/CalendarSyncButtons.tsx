import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Download, ExternalLink, Check, Copy, ChevronDown } from 'lucide-react';
import { Appointment, Artist } from '../types';
import {
  downloadIcsFile,
  generateGoogleCalendarUrl,
  generateOutlookCalendarUrl,
} from '../utils/calendarSync';
import { triggerHaptic } from '../utils/haptics';

interface CalendarSyncButtonsProps {
  appointment: Appointment;
  artist?: Artist | null;
  variant?: 'banner' | 'compact' | 'inline';
  className?: string;
  onNotification?: (msg: string) => void;
}

export const CalendarSyncButtons: React.FC<CalendarSyncButtonsProps> = ({
  appointment,
  artist,
  variant = 'banner',
  className = '',
  onNotification,
}) => {
  const [downloaded, setDownloaded] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isOpenMenu, setIsOpenMenu] = useState<boolean>(false);
  const downloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpenMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpenMenu(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpenMenu]);

  const handleDownloadIcs = () => {
    triggerHaptic('success');
    downloadIcsFile(appointment, artist);
    if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
    setDownloaded(true);
    if (onNotification) {
      onNotification(`Календарный файл (.ics) успешно скачан для Apple Calendar и Outlook!`);
    }
    downloadTimerRef.current = setTimeout(() => {
      downloadTimerRef.current = null;
      setDownloaded(false);
    }, 3500);
  };

  const googleCalendarUrl = generateGoogleCalendarUrl(appointment, artist);
  const outlookCalendarUrl = generateOutlookCalendarUrl(appointment, artist);

  const handleTrackGoogleOpen = () => {
    triggerHaptic('selection');
    if (onNotification) {
      onNotification(`Открываем Google Calendar для синхронизации записи...`);
    }
  };

  const handleTrackOutlookOpen = () => {
    triggerHaptic('selection');
  };

  const handleCopyDetails = async () => {
    triggerHaptic('light');
    const details = `💅 Nailix Запись на маникюр\nУслуга: ${appointment.serviceName}\nМастер: ${appointment.artistName}\nДата: ${appointment.date} в ${appointment.timeSlot}\nСтоимость: $${appointment.price} USD (${appointment.currency})\nРеференс [SIM]: ${appointment.escrowTxHash || 'Demo'}\nАдрес: ${artist?.salonAddress || 'Салон мастера'}\nhttps://nailix.art`;

    try {
      await navigator.clipboard.writeText(details);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      setCopied(true);
      if (onNotification) {
        onNotification(`Детали записи скопированы в буфер обмена!`);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 3000);
    } catch {
      // fallback
    }
  };

  // Compact icon button with dropdown for table rows or cards
  if (variant === 'compact') {
    return (
      <div className={`relative inline-block ${className}`}>
        <button
          onClick={() => setIsOpenMenu(!isOpenMenu)}
          className="p-1.5 rounded-lg bg-[var(--surface-muted)] hover:opacity-90 text-[var(--text)] border border-[var(--border)] transition-opacity flex items-center gap-1 text-[11px] font-mono cursor-pointer"
          title="Синхронизировать с Календарём (Google / Apple / .ICS)"
          aria-label="Синхронизировать с Календарём"
        >
          <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="hidden sm:inline">Календарь</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </button>

        {isOpenMenu && (
          <>
            <button
              type="button"
              aria-label="Close calendar menu"
              className="fixed inset-0 z-30 cursor-default"
              onClick={() => setIsOpenMenu(false)}
            />
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-xl z-40 p-1.5 space-y-1 text-xs font-sans">
              <div className="px-2.5 py-1 text-[10px] font-mono text-[var(--text-muted)] border-b border-[var(--border)] uppercase tracking-wider">
                Синхронизация записи
              </div>

              <a
                href={googleCalendarUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  setIsOpenMenu(false);
                  handleTrackGoogleOpen();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                <div className="w-5 h-5 rounded bg-[var(--surface-muted)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <ExternalLink className="w-3 h-3" />
                </div>
                <div>
                  <div className="font-medium text-xs">Google Calendar</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Открыть в браузере</div>
                </div>
              </a>

              <button
                onClick={() => {
                  setIsOpenMenu(false);
                  handleDownloadIcs();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                <div className="w-5 h-5 rounded bg-[var(--surface-muted)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <Download className="w-3 h-3" />
                </div>
                <div>
                  <div className="font-medium text-xs">Apple / Outlook (.ICS)</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Скачать файл RFC 5545</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsOpenMenu(false);
                  void handleCopyDetails();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer border-t border-[var(--border)] pt-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="text-[11px]">Копировать детали</span>
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // Inline mode: Two neat buttons side-by-side
  if (variant === 'inline') {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        <a
          href={googleCalendarUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleTrackGoogleOpen}
          className="editorial-btn-secondary px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          title="Добавить в Google Calendar"
        >
          <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Google Calendar</span>
        </a>

        <button
          onClick={handleDownloadIcs}
          className="editorial-btn-secondary px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          title="Скачать файл iCalendar (.ics) для Apple Calendar и Outlook"
        >
          {downloaded ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--success)]" />
              <span className="text-[var(--success)]">Файл скачан ✓</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Apple Calendar (.ICS)</span>
            </>
          )}
        </button>
      </div>
    );
  }

  // Banner mode: Full rich card with explanation and both actions
  return (
    <div
      className={`p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-left space-y-3 ${className}`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)]">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-display text-sm font-medium text-[var(--text)] flex items-center gap-1.5 flex-wrap">
              <span>Добавить запись в календарь</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-[var(--success)] border border-emerald-500/30">
                iCalendar RFC 5545
              </span>
            </h4>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Синхронизируйте дату с автоматическими напоминаниями за 24 ч и 2 ч
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        {/* Google Calendar Web Intent */}
        <a
          href={googleCalendarUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleTrackGoogleOpen}
          className="editorial-btn-secondary px-3.5 py-2.5 flex items-center justify-center gap-2 text-xs font-medium cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Google Calendar</span>
        </a>

        {/* Apple Calendar / Standard .ICS Download */}
        <button
          onClick={handleDownloadIcs}
          className="editorial-btn-primary px-3.5 py-2.5 flex items-center justify-center gap-2 text-xs font-medium cursor-pointer"
        >
          {downloaded ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
          <span>{downloaded ? 'Файл .ICS сохранён ✓' : 'Apple Calendar (.ICS)'}</span>
        </button>
      </div>

      {/* Auxiliary Actions & Info */}
      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[11px] font-mono text-[var(--text-muted)]">
        <button
          onClick={() => {
            void handleCopyDetails();
          }}
          className="hover:text-[var(--text)] transition-colors flex items-center gap-1 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[var(--success)]" />
              <span className="text-[var(--success)]">Скопировано!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Скопировать детали</span>
            </>
          )}
        </button>

        <a
          href={outlookCalendarUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleTrackOutlookOpen}
          className="hover:text-[var(--text)] transition-colors flex items-center gap-1 cursor-pointer"
        >
          <span>Outlook Calendar</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
};
