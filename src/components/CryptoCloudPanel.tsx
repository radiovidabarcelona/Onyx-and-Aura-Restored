import React, { useRef, useState } from 'react';
import {
  Radio,
  Shield,
  Download,
  Upload,
  RefreshCw,
  HardDrive,
  Lock,
  Cpu,
  Server,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';
import { CryptoCloudState, PeerNode } from '../types';
import { StorageBackendKind } from '../domain/storage';

interface CryptoCloudPanelProps {
  swarmState: CryptoCloudState;
  peers: PeerNode[];
  wsStatus?: 'connecting' | 'connected' | 'disconnected';
  wsRttMs?: number | null;
  onTriggerBackup: (passphrase?: string) => Promise<void> | void;
  onRestoreVaultBackup?: (rawJson: string, passphrase: string) => Promise<void>;
  onSimulatePulse: () => void;
  isBackingUp: boolean;
  backupSuccessMessage?: string | null;
  vaultErrorMessage?: string | null;
  storageBackend?: StorageBackendKind;
  pendingOutboxCount?: number;
  onFlushOutboxToServer?: () => Promise<void> | void;
}

export const CryptoCloudPanel: React.FC<CryptoCloudPanelProps> = ({
  swarmState,
  peers,
  wsStatus = 'disconnected',
  wsRttMs = null,
  onTriggerBackup,
  onRestoreVaultBackup,
  onSimulatePulse,
  isBackingUp,
  backupSuccessMessage,
  vaultErrorMessage,
  storageBackend = 'indexeddb',
  pendingOutboxCount = 0,
  onFlushOutboxToServer,
}) => {
  const [vaultPassphrase, setVaultPassphrase] = useState<string>('nailix-atelier-2026');
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [isFlushing, setIsFlushing] = useState<boolean>(false);
  const [flushNotice, setFlushNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleVaultFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onRestoreVaultBackup) return;
    setIsRestoring(true);
    try {
      const text = await file.text();
      await onRestoreVaultBackup(text, vaultPassphrase);
    } catch {
      // Handled via vaultErrorMessage prop
    } finally {
      setIsRestoring(false);
      e.target.value = '';
    }
  };

  const handleFlushServer = async () => {
    if (!onFlushOutboxToServer) return;
    setIsFlushing(true);
    setFlushNotice(null);
    try {
      await onFlushOutboxToServer();
      setFlushNotice('Outbox mutations acknowledged by server and recorded on audit chain.');
    } catch (err) {
      setFlushNotice(err instanceof Error ? err.message : 'Unable to sync outbox.');
    } finally {
      setIsFlushing(false);
    }
  };

  return (
    <div className="py-8 bg-[var(--bg)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-medium text-[var(--accent)] flex flex-wrap items-center gap-2 mb-1">
              <span className="flex items-center gap-1.5 uppercase tracking-[0.12em]">
                <Radio className="w-3.5 h-3.5" />
                <span>WEBSOCKET SYNC &amp; AES-GCM VAULT</span>
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-medium rounded-full border tracking-wide ${
                  wsStatus === 'connected'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                {wsStatus === 'connected'
                  ? `WS LIVE (${wsRttMs !== null ? `${wsRttMs} ms RTT` : 'TLS'})`
                  : `WS ${wsStatus.toUpperCase()}`}
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
              Real-Time WebSocket Sync &amp; AES-GCM Sealed Vault
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              Live WebSocket topology (`/ws`), server outbox reconciliation, and Web Crypto
              PBKDF2-SHA256 + AES-GCM passphrase-sealed `.nailix-vault.json` backup export/restore.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onSimulatePulse}
              className="editorial-btn-secondary text-xs py-2 px-3.5 inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Ping Server Hub (/ws)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void onTriggerBackup(vaultPassphrase);
              }}
              disabled={isBackingUp || vaultPassphrase.trim().length < 6}
              className="editorial-btn-primary text-xs py-2 px-3.5 inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isBackingUp ? 'Sealing Vault...' : 'Export AES-GCM Vault (.nailix-vault.json)'}
              </span>
            </button>
          </div>
        </div>

        {/* Status notifications */}
        {backupSuccessMessage && (
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs font-mono text-emerald-700 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
            <span>✓ {backupSuccessMessage}</span>
            <span className="text-[10px] text-[var(--text-muted)]">
              Web Crypto AES-GCM · PBKDF2-SHA256
            </span>
          </div>
        )}

        {vaultErrorMessage && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{vaultErrorMessage}</span>
          </div>
        )}

        {/* Metrics Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Hub Connection</span>
              </span>
              <span className="font-mono text-emerald-700 dark:text-emerald-400 uppercase">
                {wsStatus}
              </span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              {wsRttMs !== null ? `${wsRttMs} ms` : `${swarmState.bufferHealthPct}%`}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">Live WebSocket round-trip timing</p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Server Audit Entries</span>
              </span>
              <span className="font-mono text-[var(--text)] text-[11px]">SHA-256 Chain</span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              {swarmState.totalSyncedBlocks} entries
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {pendingOutboxCount} local mutations pending server sync
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Vault Seal Mode</span>
              </span>
              <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                PBKDF2 + AES-GCM
              </span>
            </div>
            <p className="font-mono text-sm font-semibold text-[var(--text)] truncate">
              {swarmState.encryptionMode}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              150,000 PBKDF2-SHA256 rounds + 12B IV
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-secondary)] text-xs">
              <span className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Connected Clients</span>
              </span>
              <span className="font-mono text-[var(--accent)] text-xs">{peers.length} Active</span>
            </div>
            <p className="font-mono text-2xl font-semibold text-[var(--text)] tabular-nums">
              {peers.length} Live
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Presence tracked by Express WS hub
            </p>
          </div>
        </div>

        {/* Connected Peers Table */}
        <div className="p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <h3 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
              <span>Real-Time WebSocket Client Topology</span>
            </h3>
            <span className="text-xs font-mono text-[var(--text-muted)]">
              Session Node: {swarmState.localNodeId}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)] font-mono text-[11px]">
                  <th className="py-2.5 px-3">CLIENT NODE</th>
                  <th className="py-2.5 px-3">TRANSPORT</th>
                  <th className="py-2.5 px-3">RTT LATENCY</th>
                  <th className="py-2.5 px-3">CHUNKS</th>
                  <th className="py-2.5 px-3">TRUST</th>
                  <th className="py-2.5 px-3">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text)]">
                {peers.map((peer) => (
                  <tr
                    key={peer.id}
                    className="hover:bg-[var(--surface-muted)]/60 transition-colors"
                  >
                    <td className="py-3 px-3 flex items-center gap-2 text-[var(--text)]">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          peer.status === 'online' ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <span className="font-mono">{peer.name}</span>
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)]">{peer.region}</td>
                    <td className="py-3 px-3 font-mono text-[var(--text-secondary)] tabular-nums">
                      {peer.latencyMs} ms
                    </td>
                    <td className="py-3 px-3 font-mono text-[var(--text-muted)] tabular-nums">
                      {peer.bufferedChunks}
                    </td>
                    <td className="py-3 px-3 font-mono text-[var(--accent)] tabular-nums">
                      {peer.reputation}%
                    </td>
                    <td className="py-3 px-3 font-mono text-xs">
                      <span
                        className={
                          peer.status === 'online'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {peer.status.toUpperCase()}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Vault Export/Restore & Outbox Sync Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h4 className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--accent)]" />
              <span>Passphrase-Sealed Web Crypto Vault (.nailix-vault.json)</span>
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Derives a 256-bit key via PBKDF2-SHA256 (150,000 rounds + 16B random salt) and seals
              your bookings, portfolio looks, reviews, and chats inside AES-GCM.
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="vault-passphrase"
                className="text-[11px] font-mono text-[var(--text-secondary)] flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Vault Passphrase (min 6 characters):</span>
              </label>
              <input
                id="vault-passphrase"
                type="password"
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                minLength={6}
                className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.nailix-vault.json"
                onChange={(e) => {
                  void handleVaultFileSelected(e);
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={isRestoring || !onRestoreVaultBackup}
                onClick={() => fileInputRef.current?.click()}
                className="editorial-btn-secondary text-xs py-2 px-3.5 inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isRestoring ? 'Opening Vault...' : 'Unlock & Restore Vault File'}</span>
              </button>

              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                Last export: {new Date(swarmState.lastBackupTimestamp).toLocaleTimeString()}
              </span>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <h4 className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Server className="w-4 h-4 text-[var(--accent)]" />
              <span>Transactional Outbox &amp; Server Reconciliation</span>
            </h4>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Local mutations are queued inside IndexedDB with zero PII leakage and acknowledged by
              Express `POST /api/sync/outbox` with a SHA-256 server audit trail entry.
            </p>
            <div className="p-3.5 bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] text-xs space-y-2.5">
              <p className="text-[var(--text-secondary)]">
                Storage Engine:{' '}
                <span className="font-mono text-emerald-700 dark:text-emerald-300">
                  {storageBackend === 'indexeddb'
                    ? 'IndexedDB (Browser Persistent)'
                    : 'Memory Fallback (Current Tab)'}
                </span>
                . Pending Outbox Queue:{' '}
                <span className="font-mono text-amber-700 dark:text-amber-300">
                  {pendingOutboxCount} pending_sync
                </span>
                .
              </p>
              {flushNotice && (
                <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  {flushNotice}
                </p>
              )}
              {onFlushOutboxToServer && (
                <button
                  type="button"
                  disabled={isFlushing || pendingOutboxCount === 0}
                  onClick={() => {
                    void handleFlushServer();
                  }}
                  className="editorial-btn-secondary py-1.5 px-3 text-[11px] font-mono disabled:opacity-45"
                >
                  {isFlushing
                    ? 'Syncing Outbox...'
                    : `Sync ${pendingOutboxCount} Outbox Items to Server`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
