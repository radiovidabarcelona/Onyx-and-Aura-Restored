// =============================================================================
// Stage 6 — Browser WebSocket Real-Time Client (/ws)
// - Connects over ws:// or wss:// to the Express/HTTP server, handles
//   exponential backoff reconnects, real ping/pong RTT telemetry, and dispatches
//   real-time events (chat, moderation, portfolio, ads, reminders, ledger).
// =============================================================================

import type { PeerNode } from '../types';

export interface RealtimeClientEvent {
  eventId: string;
  type:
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
  timestamp: string;
  payload: unknown;
}

export interface RealtimeConnectionState {
  status: 'connecting' | 'connected' | 'disconnected';
  clientId: string | null;
  rttMs: number;
  connectedPeers: PeerNode[];
  lastEventAt: string | null;
}

type EventListener = (event: RealtimeClientEvent) => void;
type StateListener = (state: RealtimeConnectionState) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private eventListeners = new Set<EventListener>();
  private stateListeners = new Set<StateListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private started = false;
  private lastPingLatencyMs = 12;

  private state: RealtimeConnectionState = {
    status: 'disconnected',
    clientId: null,
    rttMs: 0,
    connectedPeers: [],
    lastEventAt: null,
  };

  public ensureConnected(): void {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    if (
      this.started &&
      (this.ws?.readyState === WebSocket.OPEN || this.ws?.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.started = true;
    this.openSocket();
  }

  public getState(): RealtimeConnectionState {
    return { ...this.state, connectedPeers: [...this.state.connectedPeers] };
  }

  public subscribeEvents(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    this.ensureConnected();
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  public subscribeState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    this.ensureConnected();
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public sendPing(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            type: 'ping',
            clientTs: Date.now(),
            latencyMs: this.lastPingLatencyMs,
          })
        );
      } catch {
        // Ignore transient send failure
      }
    }
  }

  private setState(partial: Partial<RealtimeConnectionState>): void {
    this.state = { ...this.state, ...partial };
    const snapshot = this.getState();
    this.stateListeners.forEach((cb) => cb(snapshot));
  }

  private openSocket(): void {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    this.setState({ status: 'connecting' });

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.setState({ status: 'connected' });
        this.sendPing();
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.sendPing(), 10_000);
      };

      socket.onmessage = (msgEvent) => {
        try {
          const parsed = JSON.parse(String(msgEvent.data)) as RealtimeClientEvent;
          if (!parsed || typeof parsed.type !== 'string') return;
          const payload = (parsed.payload ?? {}) as Record<string, unknown>;

          if (parsed.type === 'hello') {
            const peers = Array.isArray(payload.connectedClients)
              ? (payload.connectedClients as PeerNode[])
              : [];
            this.setState({
              clientId: typeof payload.clientId === 'string' ? payload.clientId : null,
              connectedPeers: peers,
              lastEventAt: parsed.timestamp,
            });
          } else if (parsed.type === 'pong') {
            const clientTs = typeof payload.clientTs === 'number' ? payload.clientTs : Date.now();
            const rtt = Math.max(1, Date.now() - clientTs);
            this.lastPingLatencyMs = rtt;
            const peers = Array.isArray(payload.connectedClients)
              ? (payload.connectedClients as PeerNode[])
              : this.state.connectedPeers;
            this.setState({
              rttMs: rtt,
              connectedPeers: peers,
              lastEventAt: parsed.timestamp,
            });
          } else if (parsed.type === 'presence:update') {
            const peers = Array.isArray(payload.connectedClients)
              ? (payload.connectedClients as PeerNode[])
              : this.state.connectedPeers;
            this.setState({
              connectedPeers: peers,
              lastEventAt: parsed.timestamp,
            });
          } else {
            this.setState({ lastEventAt: parsed.timestamp });
          }

          this.eventListeners.forEach((cb) => cb(parsed));
        } catch {
          // Ignore invalid JSON frames
        }
      };

      socket.onclose = () => {
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.ws = null;
        this.setState({ status: 'disconnected' });
        if (this.started) {
          const delayMs = Math.min(15_000, 1000 * Math.pow(1.6, this.reconnectAttempts));
          this.reconnectAttempts += 1;
          this.reconnectTimer = setTimeout(() => this.openSocket(), delayMs);
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    } catch {
      this.setState({ status: 'disconnected' });
    }
  }
}

export const realtimeClient = new RealtimeClient();
