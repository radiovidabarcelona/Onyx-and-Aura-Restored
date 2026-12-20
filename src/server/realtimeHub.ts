// =============================================================================
// Stage 6 — Real-Time WebSocket Hub & Authoritative Reminder Scheduler
// - Runs `ws` on the shared HTTP server (/ws path, same port 3000) so Vite / Express
//   and all open tabs/clients share real-time studio events without polling loops.
// - Tracks connected browser sessions, measures real client-server RTT via ping/pong,
//   and runs a background timer checking due reminders (with optional webhook delivery).
// =============================================================================

import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createId } from '../domain/ids';
import { PeerNode, ServerReminderRecord } from '../types';
import { resolveConfiguredOrigins } from './originPolicy';
import type { ServerStateStore } from './serverStore';

export type RealtimeEventType =
  | 'hello'
  | 'pong'
  | 'presence:update'
  | 'chat:message'
  | 'moderation:updated'
  | 'portfolio:added'
  | 'ads:updated'
  | 'reminder:scheduled'
  | 'reminder:due'
  | 'sync:outbox_acked'
  | 'ledger:entry';

export interface RealtimeEnvelope<T = unknown> {
  eventId: string;
  type: RealtimeEventType;
  timestamp: string;
  payload: T;
}

interface ConnectedSocketMeta {
  id: string;
  label: string;
  region: string;
  connectedAt: string;
  lastLatencyMs: number;
  bufferedOps: number;
}

export interface RealtimeHubOptions {
  stateStore: ServerStateStore;
  isProduction?: boolean;
  allowedOrigins?: string[];
  schedulerIntervalMs?: number;
}

function isWsOriginAllowed(
  req: IncomingMessage,
  isProduction: boolean,
  explicitOrigins?: string[]
): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) {
    return true;
  }
  let normalized: string;
  try {
    normalized = new URL(originHeader).origin.toLowerCase();
  } catch {
    return false;
  }
  const configured = resolveConfiguredOrigins(explicitOrigins);
  if (configured.includes(normalized)) {
    return true;
  }
  if (!isProduction) {
    const host = req.headers.host;
    if (host) {
      try {
        const originUrl = new URL(normalized);
        if (originUrl.host.toLowerCase() === host.toLowerCase()) {
          return true;
        }
      } catch {
        return false;
      }
    }
  }
  return !isProduction;
}

async function dispatchOptionalWebhook(reminder: ServerReminderRecord): Promise<void> {
  const hookUrl = process.env.REMINDER_WEBHOOK_URL?.trim();
  if (!hookUrl || !/^https?:\/\//i.test(hookUrl)) return;
  try {
    await fetch(hookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'nailix.reminder.due',
        reminderId: reminder.id,
        bookingReferenceId: reminder.bookingReferenceId,
        artistName: reminder.artistName,
        serviceName: reminder.serviceName,
        clientName: reminder.clientName,
        scheduledForIso: reminder.scheduledForIso,
        deliveredAt: new Date().toISOString(),
      }),
    });
  } catch {
    // Non-fatal; WebSocket notification still dispatches directly to active clients
  }
}

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ConnectedSocketMeta>();
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private readonly stateStore: ServerStateStore;
  private readonly isProduction: boolean;
  private readonly explicitOrigins?: string[];
  private readonly schedulerIntervalMs: number;

  constructor(options: RealtimeHubOptions) {
    this.stateStore = options.stateStore;
    this.isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
    this.explicitOrigins = options.allowedOrigins;
    this.schedulerIntervalMs = options.schedulerIntervalMs ?? 15_000;
  }

  public attach(httpServer: HttpServer): void {
    if (this.wss) return;

    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      verifyClient: ({ req }, done) => {
        const ok = isWsOriginAllowed(req, this.isProduction, this.explicitOrigins);
        done(ok, ok ? undefined : 403, ok ? undefined : 'Untrusted WebSocket origin');
      },
    });

    this.wss.on('connection', (socket, req) => {
      const clientId = createId('ws');
      const userAgent = String(req.headers['user-agent'] ?? 'Browser');
      const shortAgent = userAgent.includes('Mobile') ? 'Mobile Client' : 'Desktop Studio';
      const meta: ConnectedSocketMeta = {
        id: clientId,
        label: `${shortAgent} (${clientId.slice(-4).toUpperCase()})`,
        region: 'TLS /ws Session',
        connectedAt: new Date().toISOString(),
        lastLatencyMs: 12,
        bufferedOps: 0,
      };
      this.clients.set(socket, meta);

      this.sendToSocket(socket, {
        eventId: createId('evt'),
        type: 'hello',
        timestamp: new Date().toISOString(),
        payload: {
          clientId,
          connectedClients: this.getPresenceList(),
        },
      });

      this.broadcast('presence:update', {
        connectedClients: this.getPresenceList(),
      });

      socket.on('message', (raw) => {
        try {
          const text =
            typeof raw === 'string'
              ? raw
              : Array.isArray(raw)
                ? Buffer.concat(raw).toString('utf8')
                : raw instanceof ArrayBuffer
                  ? Buffer.from(raw).toString('utf8')
                  : Buffer.from(raw).toString('utf8');
          const parsed = JSON.parse(text) as {
            type?: unknown;
            clientTs?: unknown;
            latencyMs?: unknown;
          };
          if (parsed.type === 'ping') {
            const clientTs = typeof parsed.clientTs === 'number' ? parsed.clientTs : Date.now();
            const reportedLatency =
              typeof parsed.latencyMs === 'number' &&
              Number.isFinite(parsed.latencyMs) &&
              parsed.latencyMs >= 0
                ? Math.round(parsed.latencyMs)
                : meta.lastLatencyMs;
            meta.lastLatencyMs = reportedLatency;
            this.sendToSocket(socket, {
              eventId: createId('evt'),
              type: 'pong',
              timestamp: new Date().toISOString(),
              payload: {
                clientTs,
                serverTs: Date.now(),
                connectedClients: this.getPresenceList(),
              },
            });
          }
        } catch {
          // Ignore malformed WS control packets
        }
      });

      socket.on('close', () => {
        this.clients.delete(socket);
        this.broadcast('presence:update', {
          connectedClients: this.getPresenceList(),
        });
      });
    });

    this.schedulerTimer = setInterval(() => {
      void this.processDueReminders();
    }, this.schedulerIntervalMs);
    this.schedulerTimer.unref?.();
  }

  public async processDueReminders(): Promise<ServerReminderRecord[]> {
    const nowMs = Date.now();
    const list = await this.stateStore.listReminders();
    const delivered: ServerReminderRecord[] = [];
    for (const rem of list) {
      if (rem.status !== 'scheduled') continue;
      const dueMs = Date.parse(rem.scheduledForIso);
      if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;
      const updated = await this.stateStore.markReminderDelivered(rem.id);
      if (updated) {
        delivered.push(updated);
        await dispatchOptionalWebhook(updated);
        this.broadcast('reminder:due', { reminder: updated });
      }
    }
    return delivered;
  }

  public getPresenceList(): PeerNode[] {
    const serverNode: PeerNode = {
      id: 'nailix-express-core',
      name: 'Nailix Express State Core',
      region: 'Primary Host (:3000)',
      latencyMs: 1,
      bufferedChunks: this.clients.size,
      status: 'online',
      reputation: 100,
    };
    const activeClients: PeerNode[] = Array.from(this.clients.values()).map((c) => ({
      id: c.id,
      name: c.label,
      region: c.region,
      latencyMs: c.lastLatencyMs,
      bufferedChunks: c.bufferedOps,
      status: 'online',
      reputation: 100,
    }));
    return [serverNode, ...activeClients];
  }

  public getConnectedCount(): number {
    return this.clients.size;
  }

  public broadcast(type: RealtimeEventType, payload: unknown): RealtimeEnvelope {
    const envelope: RealtimeEnvelope = {
      eventId: createId('evt'),
      type,
      timestamp: new Date().toISOString(),
      payload,
    };
    const encoded = JSON.stringify(envelope);
    for (const [socket, meta] of this.clients.entries()) {
      if (socket.readyState === WebSocket.OPEN) {
        meta.bufferedOps += 1;
        socket.send(encoded);
      }
    }
    return envelope;
  }

  private sendToSocket(socket: WebSocket, envelope: RealtimeEnvelope): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(envelope));
    }
  }

  public async close(): Promise<void> {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.wss) {
      const server = this.wss;
      this.wss = null;
      for (const socket of this.clients.keys()) {
        socket.terminate();
      }
      this.clients.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  }
}
