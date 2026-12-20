import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TrendingUp,
  DollarSign,
  Calendar,
  Users,
  Download,
  FileText,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  X,
  Printer,
} from 'lucide-react';
import { Appointment, Artist } from '../types';
import { CalendarSyncButtons } from './CalendarSyncButtons';
import { SafeImage } from './common/SafeImage';
import { downloadAllAppointmentsIcs } from '../utils/calendarSync';

interface AdminAnalyticsDashboardProps {
  appointments: Appointment[];
  artists: Artist[];
  onReleaseEscrow: (appointmentId: string) => void;
  onTriggerReminder: (appointment: Appointment, type: '24h' | '2h') => void;
}

const SIM_SEED_BASELINE_VOLUME_USD = 12840;
const SIM_SEED_COMPLETED_COUNT = 84;
const SIM_SEED_RETENTION_PCT = 89.4;

export function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function escapeHtml(value: string | number): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS_FILTERS: Array<'all' | Appointment['status']> = [
  'all',
  'pending',
  'escrow_locked',
  'confirmed',
  'completed',
  'cancelled',
];

export const AdminAnalyticsDashboard: React.FC<AdminAnalyticsDashboardProps> = ({
  appointments,
  artists,
  onReleaseEscrow,
  onTriggerReminder,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | Appointment['status']>('all');
  const [statementHtml, setStatementHtml] = useState<string | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!statementHtml) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatementHtml(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statementHtml]);

  // Live session stats separated from [SIM] seed historical baselines
  const liveSessionVolume = appointments.reduce((sum, apt) => sum + apt.price, 0);
  const liveCompletedCount = appointments.filter((a) => a.status === 'completed').length;
  const totalGrossVolume = liveSessionVolume + SIM_SEED_BASELINE_VOLUME_USD;
  const totalCompleted = liveCompletedCount + SIM_SEED_COMPLETED_COUNT;
  const escrowLockedCount = appointments.filter((a) => a.status === 'escrow_locked').length;
  const avgTicket = Math.round(totalGrossVolume / (totalCompleted + escrowLockedCount || 1));

  const filteredAppointments =
    filterStatus === 'all' ? appointments : appointments.filter((a) => a.status === filterStatus);

  // Formula-injection-safe downloadable CSV Financial Audit Report
  const handleExportCSV = () => {
    const headers = [
      'Appointment ID',
      'Client Name',
      'Client Contact',
      'Master Artist',
      'Haute Service',
      'Date',
      'Time',
      'Gross Amount (USD)',
      'Payment Currency [SIM]',
      'Deposit Status [SIM]',
      'Booking Ref [SIM]',
      'Created Timestamp',
    ];

    const rows = appointments.map((apt) => [
      escapeCsvCell(apt.id),
      escapeCsvCell(apt.clientName),
      escapeCsvCell(apt.clientPhone),
      escapeCsvCell(apt.artistName),
      escapeCsvCell(apt.serviceName),
      escapeCsvCell(apt.date),
      escapeCsvCell(apt.timeSlot),
      escapeCsvCell(apt.price),
      escapeCsvCell(apt.currency),
      escapeCsvCell(apt.status),
      escapeCsvCell(apt.escrowTxHash || 'N/A'),
      escapeCsvCell(apt.createdAt),
    ]);

    const csvText = [
      headers.map((h) => escapeCsvCell(h)).join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `onyx_financial_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // XSS-safe HTML printable preview using srcDoc + iframe.contentWindow.print() (no window.open / document.write)
  const buildStatementHtml = useMemo(
    () => () => `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Nailix Financial Statement - ${escapeHtml(new Date().toLocaleDateString())}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 32px; color: #111; background: #fff; }
    h1 { margin-bottom: 4px; font-size: 20px; }
    .header-meta { font-size: 12px; color: #555; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
    th, td { border-bottom: 1px solid #ddd; padding: 8px 6px; text-align: left; }
    th { background: #f8f9fa; font-weight: 600; }
    .amount { text-align: right; font-family: monospace; }
    .summary-card { background: #f8f9fa; padding: 14px; border-radius: 6px; margin-bottom: 20px; display: flex; gap: 24px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <h1>ONYX &amp; AURA · STUDIO SESSION REPORT [DEMO / LOCAL_ONLY]</h1>
  <div class="header-meta">
    Local Session Booking &amp; Deposit Simulation [SIM] · Generated on ${escapeHtml(new Date().toLocaleString())}
  </div>
  <div class="summary-card">
    <div><strong>Live Session Volume:</strong><div>$${escapeHtml(liveSessionVolume.toLocaleString())} USD</div></div>
    <div><strong>[SIM] Seed + Live Volume:</strong><div>$${escapeHtml(totalGrossVolume.toLocaleString())} USD</div></div>
    <div><strong>Active Deposit Previews [SIM]:</strong><div>${escapeHtml(escrowLockedCount)} Appointments</div></div>
    <div><strong>[SIM] Seed Retention Baseline:</strong><div>${escapeHtml(SIM_SEED_RETENTION_PCT)}%</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>ID</th><th>Client</th><th>Artist</th><th>Service</th><th>Date</th><th>Status</th><th class="amount">Gross Amount</th>
      </tr>
    </thead>
    <tbody>
      ${appointments
        .map(
          (a) => `
        <tr>
          <td>${escapeHtml(a.id)}</td>
          <td>${escapeHtml(a.clientName)}</td>
          <td>${escapeHtml(a.artistName)}</td>
          <td>${escapeHtml(a.serviceName)}</td>
          <td>${escapeHtml(a.date)} ${escapeHtml(a.timeSlot)}</td>
          <td>${escapeHtml(a.status.toUpperCase())}</td>
          <td class="amount">$${escapeHtml(a.price)}.00 ${escapeHtml(a.currency)}</td>
        </tr>`
        )
        .join('')}
    </tbody>
  </table>
  <div style="margin-top: 24px; font-size: 11px; color: #777;">
    [SIM] Demo report generated from in-memory session appointments. Static baselines ($12,840 USD / 84 sessions) are pre-seeded demo figures.
  </div>
</body>
</html>`,
    [appointments, escrowLockedCount, liveSessionVolume, totalGrossVolume]
  );

  const handleOpenStatementPreview = () => {
    setStatementHtml(buildStatementHtml());
  };

  const handlePrintIframe = () => {
    printFrameRef.current?.contentWindow?.focus();
    printFrameRef.current?.contentWindow?.print();
  };

  return (
    <div className="py-8 bg-[var(--bg)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-medium text-[var(--accent)] flex items-center gap-1.5 mb-1 uppercase tracking-[0.12em]">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>BUSINESS PERFORMANCE &amp; FINANCIAL INTELLIGENCE</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
              Studio Analytics &amp; Deposit Simulation [LOCAL_ONLY · SIM]
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              Live session booking metrics (${liveSessionVolume.toLocaleString()} across{' '}
              {appointments.length} session bookings) combined with clearly badged [SIM] seed demo
              baselines, RFC 5545 .ics sync, and CSV/printable reports.
            </p>
          </div>

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenStatementPreview}
              className="editorial-btn-secondary py-2 px-3.5 text-xs inline-flex items-center gap-2"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Print Financial Audit</span>
            </button>

            <button
              type="button"
              onClick={() => downloadAllAppointmentsIcs(appointments, artists)}
              className="editorial-btn-secondary py-2 px-3.5 text-xs inline-flex items-center gap-2"
              title="Download all appointments as standardized RFC 5545 iCalendar (.ics)"
            >
              <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Export Calendar (.ICS)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="editorial-btn-primary py-2 px-3.5 text-xs inline-flex items-center gap-2"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Custom Report (CSV)</span>
            </button>
          </div>
        </div>

        {/* Analytics High-Level Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Studio Volume [SIM + Live]</span>
              </span>
              <span className="font-mono text-emerald-700 dark:text-emerald-400 text-[11px]">
                Live: ${liveSessionVolume.toLocaleString()}
              </span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              ${totalGrossVolume.toLocaleString()} USD
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Includes [SIM] Seed Baseline ($12,840) + active session bookings
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Deposit Hold [SIM]</span>
              </span>
              <span className="font-mono text-[var(--text-muted)] text-[10px]">
                Pending Release
              </span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              {escrowLockedCount} Active
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              [SIM] Local session deposit preview
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Retention [SIM]</span>
              </span>
              <span className="font-mono text-[var(--accent)] text-[10px]">[SIM] Static</span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              {SIM_SEED_RETENTION_PCT}%
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              [SIM] Pre-seeded re-booking benchmark
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Average Ticket [SIM]</span>
              </span>
              <span className="font-mono text-[var(--accent)] text-[10px]">Couture Tier</span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              ${avgTicket} USD
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Blended [SIM] seed + current session bookings
            </p>
          </div>
        </div>

        {/* Appointment Ledger & Deposit Preview Control [SIM] */}
        <div className="p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[var(--border)]">
            <h3 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              <span>Session Appointments &amp; Deposit Preview [SIM]</span>
            </h3>

            {/* Filter controls & ICS export */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => downloadAllAppointmentsIcs(filteredAppointments, artists)}
                className="flex items-center gap-1.5 px-3 py-1 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25 text-xs font-mono rounded-lg transition-colors cursor-pointer mr-1"
                title="Download appointments as standardized .ics file"
              >
                <Download className="w-3 h-3" />
                <span>Export ICS ({filteredAppointments.length})</span>
              </button>

              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`px-2.5 py-1 text-xs rounded-lg transition-colors cursor-pointer ${
                    filterStatus === st
                      ? 'bg-[var(--primary)] text-[var(--primary-fg)] font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {st === 'all' ? 'All Bookings' : st.replace('_', ' ').toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px]">
                  <th className="py-2.5 px-3">CLIENT &amp; CONTACT</th>
                  <th className="py-2.5 px-3">MASTER ARTIST</th>
                  <th className="py-2.5 px-3">SERVICE / TECHNIQUE</th>
                  <th className="py-2.5 px-3">SCHEDULED TIME</th>
                  <th className="py-2.5 px-3">PRICE / DEPOSIT [SIM]</th>
                  <th className="py-2.5 px-3">CALENDAR SYNC</th>
                  <th className="py-2.5 px-3">REMINDER ACTIONS</th>
                  <th className="py-2.5 px-3">DEPOSIT PREVIEW [SIM]</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
                {filteredAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-[var(--text-muted)]">
                      No appointments matching this filter.
                    </td>
                  </tr>
                ) : (
                  filteredAppointments.map((apt) => (
                    <tr
                      key={apt.id}
                      className="hover:bg-[var(--surface-muted)]/60 transition-colors"
                    >
                      {/* Client */}
                      <td className="py-3 px-3">
                        <p className="font-semibold text-[var(--text)]">{apt.clientName}</p>
                        <p className="text-[11px] text-[var(--text-muted)] font-mono">
                          {apt.clientPhone}
                        </p>
                      </td>

                      {/* Artist */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <SafeImage
                            src={apt.artistAvatar}
                            fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                            alt={apt.artistName}
                            className="w-6 h-6 rounded-full object-cover border border-[var(--border)]"
                            referrerPolicy="no-referrer"
                          />
                          <span>{apt.artistName}</span>
                        </div>
                      </td>

                      {/* Service */}
                      <td className="py-3 px-3">
                        <p className="text-[var(--text)] text-xs">{apt.serviceName}</p>
                        {apt.referenceLookTitle && (
                          <p className="text-[10px] text-[var(--accent)] truncate max-w-[180px]">
                            Ref: {apt.referenceLookTitle}
                          </p>
                        )}
                      </td>

                      {/* Scheduled */}
                      <td className="py-3 px-3 font-mono text-xs">
                        <p className="text-[var(--text)]">{apt.date}</p>
                        <p className="text-[var(--text-muted)] text-[11px]">{apt.timeSlot}</p>
                      </td>

                      {/* Price */}
                      <td className="py-3 px-3 font-mono">
                        <p className="font-semibold text-[var(--text)] tabular-nums">
                          ${apt.price} USD
                        </p>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          {apt.cryptoEquivalent || apt.currency}
                        </p>
                      </td>

                      {/* Calendar Sync */}
                      <td className="py-3 px-3">
                        <CalendarSyncButtons
                          appointment={apt}
                          artist={artists.find((a) => a.id === apt.artistId)}
                          variant="compact"
                        />
                      </td>

                      {/* Reminder Actions */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onTriggerReminder(apt, '24h')}
                            className="px-2 py-1 bg-[var(--surface-muted)] hover:bg-[var(--border)] text-[10px] text-[var(--text)] font-mono rounded-md border border-[var(--border)] cursor-pointer"
                            title="Dispatch 24H simulated push and SMS reminder"
                          >
                            Send 24h
                          </button>
                          <button
                            type="button"
                            onClick={() => onTriggerReminder(apt, '2h')}
                            className="px-2 py-1 bg-[var(--surface-muted)] hover:bg-[var(--border)] text-[10px] text-[var(--accent)] font-mono rounded-md border border-[var(--border)] cursor-pointer"
                            title="Dispatch 2H simulated push and SMS preview"
                          >
                            Send 2h
                          </button>
                        </div>
                      </td>

                      {/* Deposit Settlement Simulation [SIM] */}
                      <td className="py-3 px-3">
                        {apt.status === 'completed' ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-mono text-[11px] flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Released to Artist</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onReleaseEscrow(apt.id)}
                            className="px-3 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-md text-[11px] font-mono font-medium transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Release Deposit [SIM]
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Trending Techniques & Revenue Drivers [SIM Seed Baselines] */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider">
              Top Revenue Techniques [SIM Seed Baseline]
            </h4>
            <div className="space-y-2 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between">
                <span>Sculptural 3D Liquid Chrome</span>
                <span className="font-mono text-[var(--accent)] font-medium">$6,840</span>
              </div>
              <div className="flex justify-between">
                <span>Japanese Glass Aura &amp; Syrups</span>
                <span className="font-mono text-[var(--text)]">$4,920</span>
              </div>
              <div className="flex justify-between">
                <span>Russian E-File Architecture</span>
                <span className="font-mono text-[var(--text)]">$3,180</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider">
              Currency Settlement Mix [SIM Seed Baseline]
            </h4>
            <div className="space-y-2 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between">
                <span>USDC (Stablecoin [SIM])</span>
                <span className="font-mono text-[var(--text)]">48.2%</span>
              </div>
              <div className="flex justify-between">
                <span>Fiat (Stripe Checkout / USD)</span>
                <span className="font-mono text-[var(--text)]">32.6%</span>
              </div>
              <div className="flex justify-between">
                <span>Ethereum &amp; Solana [SIM]</span>
                <span className="font-mono text-[var(--accent)]">19.2%</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-rose-500/30 space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider">
              Demo SLA Targets [SIM]
            </h4>
            <div className="space-y-2 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between">
                <span>Simulated Dispute Rate [SIM]</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  0.02% (Demo)
                </span>
              </div>
              <div className="flex justify-between">
                <span>Reminder Mode [SIM]</span>
                <span className="font-mono text-[var(--text)]">In-App Toast Preview</span>
              </div>
              <div className="flex justify-between">
                <span>Session Sync [SIM]</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  BroadcastChannel
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sandboxed Printable Statement Modal (no window.open / no document.write) */}
      {statementHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close financial audit preview"
            onClick={() => setStatementHtml(null)}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="financial-statement-title"
            className="relative z-10 w-full max-w-4xl bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)]">
              <h3
                id="financial-statement-title"
                className="text-sm font-semibold text-[var(--text)]"
              >
                Studio Financial Audit Preview [SIM / Escaped]
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintIframe}
                  className="editorial-btn-primary py-1.5 px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  aria-label="Close audit preview"
                  onClick={() => setStatementHtml(null)}
                  className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              ref={printFrameRef}
              title="Studio Financial Statement"
              srcDoc={statementHtml}
              sandbox="allow-modals"
              className="w-full h-[70vh] bg-white border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
};
