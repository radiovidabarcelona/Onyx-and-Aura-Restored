// =============================================================================
// Stage 6 — Real-Time WebSocket Sync & Web Crypto AES-GCM Vault Coordinator
// - Connects to Express WebSocket hub (/ws) for live client presence and RTT.
// - Seals & restores `.nailix-vault.json` backups using PBKDF2-SHA256 + AES-GCM.
// =============================================================================

import { useState, useEffect, useCallback, useMemo } from 'react';
import { CryptoCloudState, Appointment, Review, PortfolioItem, ChatMessage } from '../types';
import { openVaultBackup, sealVaultBackup, VaultBackupPayload } from '../services/cryptoVault';
import { realtimeClient, RealtimeConnectionState } from '../services/realtimeClient';
import { cryptoCloudSwarm } from '../simulation/cryptocloud';

export interface CryptoCloudBackupPayload {
  appointments: Appointment[];
  reviews: Review[];
  portfolio: PortfolioItem[];
  chats: ChatMessage[];
}

export function useCryptoSwarm() {
  const [swarmState, setSwarmState] = useState<CryptoCloudState>(() => ({
    ...cryptoCloudSwarm.getState(),
    encryptionMode: 'Web Crypto AES-GCM Vault',
  }));
  const [wsState, setWsState] = useState<RealtimeConnectionState>(() => realtimeClient.getState());
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [backupSuccessMessage, setBackupSuccessMessage] = useState<string | null>(null);
  const [vaultErrorMessage, setVaultErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubSwarm = cryptoCloudSwarm.subscribe(() => {
      setSwarmState({
        ...cryptoCloudSwarm.getState(),
        encryptionMode: 'Web Crypto AES-GCM Vault',
      });
    });

    const unsubWsState = realtimeClient.subscribeState((nextWs) => {
      setWsState(nextWs);
    });

    void fetch('/api/sync/status', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { auditChain?: { length?: number } } | null) => {
        if (data?.auditChain && typeof data.auditChain.length === 'number') {
          setSwarmState((prev) => ({
            ...prev,
            totalSyncedBlocks: data.auditChain?.length ?? prev.totalSyncedBlocks,
          }));
        }
      })
      .catch(() => undefined);

    return () => {
      unsubSwarm();
      unsubWsState();
    };
  }, []);

  const peers = useMemo(() => {
    if (wsState.connectedPeers.length > 0) {
      return wsState.connectedPeers;
    }
    return swarmState.connectedPeers;
  }, [wsState.connectedPeers, swarmState.connectedPeers]);

  const effectiveSwarmState = useMemo<CryptoCloudState>(() => {
    return {
      ...swarmState,
      localNodeId: wsState.clientId ?? swarmState.localNodeId,
      connectedPeers: peers,
      encryptionMode: 'Web Crypto AES-GCM Vault',
    };
  }, [peers, swarmState, wsState.clientId]);

  const swarmOnlineCount = useMemo(() => {
    return peers.filter((p) => p.status === 'online').length;
  }, [peers]);

  const handleExportCryptoCloudBackup = useCallback(
    async (data: CryptoCloudBackupPayload, passphrase?: string) => {
      setIsBackingUp(true);
      setBackupSuccessMessage(null);
      setVaultErrorMessage(null);
      try {
        if (passphrase && passphrase.trim().length >= 6) {
          const { filename, blob, checksum } = await sealVaultBackup(data, passphrase);
          if (typeof window !== 'undefined') {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
          setBackupSuccessMessage(
            `Sealed AES-GCM Vault ${filename} (PBKDF2-SHA256 150k rounds). Digest: ${checksum.slice(0, 18)}...`
          );
          setSwarmState((prev) => ({
            ...prev,
            lastBackupTimestamp: new Date().toISOString(),
            encryptionMode: 'Web Crypto AES-GCM Vault',
          }));
          return;
        }

        const { filename, blob, checksum, isRealSha256 } =
          await cryptoCloudSwarm.exportSessionSnapshot(data);

        if (typeof window !== 'undefined') {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        const hashKind = isRealSha256 ? 'Web Crypto SHA-256' : '[SIM] Pseudohash (non-HTTPS)';
        setBackupSuccessMessage(
          `[SIM] Exported plaintext JSON snapshot ${filename}. ${hashKind}: ${checksum.slice(0, 16)}...`
        );
      } catch (err) {
        setVaultErrorMessage(err instanceof Error ? err.message : 'Vault export failed.');
      } finally {
        setIsBackingUp(false);
      }
    },
    []
  );

  const handleRestoreVaultBackup = useCallback(
    async (rawJson: string, passphrase: string): Promise<VaultBackupPayload> => {
      setVaultErrorMessage(null);
      try {
        const payload = await openVaultBackup(rawJson, passphrase);
        setBackupSuccessMessage(
          `Opened AES-GCM Vault (${payload.appointments.length} bookings, ${payload.portfolio.length} looks, ${payload.chats.length} messages).`
        );
        return payload;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to unlock vault.';
        setVaultErrorMessage(msg);
        throw err;
      }
    },
    []
  );

  const handleSimulatePeerPulse = useCallback(() => {
    realtimeClient.sendPing();
    void fetch('/api/sync/status', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { auditChain?: { length?: number } } | null) => {
        if (data?.auditChain && typeof data.auditChain.length === 'number') {
          setSwarmState((prev) => ({
            ...prev,
            totalSyncedBlocks: data.auditChain?.length ?? prev.totalSyncedBlocks,
          }));
        }
      })
      .catch(() => undefined);
  }, []);

  const broadcastBlock = useCallback(<T>(blockType: string, payload: T) => {
    cryptoCloudSwarm.broadcastBlock(blockType, payload);
  }, []);

  return {
    swarmState: effectiveSwarmState,
    wsStatus: wsState.status,
    wsRttMs: wsState.rttMs,
    peers,
    isBackingUp,
    backupSuccessMessage,
    vaultErrorMessage,
    swarmOnlineCount,
    handleExportCryptoCloudBackup,
    handleRestoreVaultBackup,
    handleSimulatePeerPulse,
    broadcastBlock,
  };
}
