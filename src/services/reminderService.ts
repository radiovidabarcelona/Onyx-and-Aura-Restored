// =============================================================================
// Stage 6 — Hybrid Real Server Reminder Scheduler + Browser Push Notifications
// - Schedules real persisted reminders on Express (`POST /api/reminders`) and
//   listens for WebSocket `reminder:due` events from `RealtimeHub`, firing
//   native Browser Notifications (or ServiceWorker notifications) + in-app toast.
// - Preserves explicit `[SIM]` instant demo preview methods for offline preview.
// =============================================================================

import { Appointment, ServerReminderRecord } from '../types';
import { createShortId } from '../domain/ids';
import { realtimeClient } from './realtimeClient';

export interface ReminderNotificationEvent {
  id: string;
  type: 'sms' | 'push';
  title: string;
  message: string;
  timestamp: string;
  phoneOrTarget: string;
}

type ReminderListener = (event: ReminderNotificationEvent) => void;

class ReminderService {
  private listeners: ReminderListener[] = [];
  private wsStarted = false;

  public subscribe(cb: ReminderListener) {
    this.listeners.push(cb);
    this.ensureWsListener();
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private ensureWsListener() {
    if (this.wsStarted || typeof window === 'undefined') return;
    this.wsStarted = true;
    realtimeClient.subscribeEvents((event) => {
      if (event.type !== 'reminder:due') return;
      const payload = (event.payload ?? {}) as { reminder?: ServerReminderRecord };
      if (!payload.reminder) return;
      this.handleServerReminderDue(payload.reminder);
    });
  }

  private showBrowserNotification(title: string, body: string) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) => {
          if (typeof reg.showNotification === 'function') {
            return reg.showNotification(title, {
              body,
              icon: '/pwa-192x192.png',
              badge: '/pwa-192x192.png',
            });
          }
          return undefined;
        })
        .catch(() => undefined);
      return;
    }

    try {
      new Notification(title, {
        body,
        icon: '/assets/images/avatar_master_artist_1790123890131.jpg',
      });
    } catch {
      // Ignore Notification constructor errors in restricted environments
    }
  }

  private notify(event: ReminderNotificationEvent) {
    this.listeners.forEach((cb) => {
      try {
        cb(event);
      } catch (err) {
        console.error('[ReminderService] Error in reminder listener', err);
      }
    });

    if (event.type === 'push') {
      this.showBrowserNotification(event.title, event.message);
    }
  }

  public handleServerReminderDue(reminder: ServerReminderRecord): void {
    const title = `Appointment Reminder: ${reminder.artistName}`;
    const body = `${reminder.serviceName} for ${reminder.clientName} (ref ${reminder.bookingReferenceId.slice(0, 12)})`;
    this.notify({
      id: `srv-${reminder.id}`,
      type: 'push',
      title,
      message: body,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      phoneOrTarget:
        reminder.channel === 'webhook_sms' && reminder.clientPhone
          ? `${reminder.clientPhone} (Server Webhook)`
          : 'Web Push + Server WebSocket',
    });
  }

  public async requestPushPermission(): Promise<boolean> {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const res = await Notification.requestPermission();
        return res === 'granted';
      } catch {
        return false;
      }
    }
    return false;
  }

  public getPushPermissionStatus(): NotificationPermission {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'denied';
  }

  public async fetchServerReminders(): Promise<{
    externalWebhookConfigured: boolean;
    reminders: ServerReminderRecord[];
  }> {
    const res = await fetch('/api/reminders', { credentials: 'same-origin' });
    if (!res.ok) {
      return { externalWebhookConfigured: false, reminders: [] };
    }
    const data = (await res.json()) as {
      externalWebhookConfigured?: boolean;
      reminders?: ServerReminderRecord[];
    };
    return {
      externalWebhookConfigured: Boolean(data.externalWebhookConfigured),
      reminders: Array.isArray(data.reminders) ? data.reminders : [],
    };
  }

  public async scheduleServerReminder(
    apt: Appointment,
    delayMs?: number
  ): Promise<ServerReminderRecord | null> {
    const appointmentMs = Date.parse(`${apt.date}T${apt.timeSlot}:00`);
    let scheduledMs = Date.now() + 30_000;
    if (typeof delayMs === 'number' && Number.isFinite(delayMs)) {
      scheduledMs = Date.now() + Math.max(0, delayMs);
    } else if (Number.isFinite(appointmentMs)) {
      const twoHoursBefore = appointmentMs - 2 * 60 * 60 * 1000;
      scheduledMs = twoHoursBefore > Date.now() ? twoHoursBefore : Date.now() + 20_000;
    }

    try {
      const res = await fetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          bookingReferenceId: apt.id,
          artistName: apt.artistName,
          serviceName: apt.serviceName,
          clientName: apt.clientName,
          clientPhone: apt.clientPhone,
          channel: apt.smsReminderScheduled ? 'webhook_sms' : 'push',
          scheduledForIso: new Date(scheduledMs).toISOString(),
        }),
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { reminder?: ServerReminderRecord };
      return payload.reminder ?? null;
    } catch {
      return null;
    }
  }

  public async triggerServerReminderNow(id: string): Promise<ServerReminderRecord | null> {
    try {
      const res = await fetch(`/api/reminders/${encodeURIComponent(id)}/trigger`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { reminder?: ServerReminderRecord };
      if (payload.reminder) {
        this.handleServerReminderDue(payload.reminder);
      }
      return payload.reminder ?? null;
    } catch {
      return null;
    }
  }

  // [SIM] Trigger simulated 24h appointment reminder preview (fires immediately for demo)
  public dispatch24HourReminder(apt: Appointment) {
    const smsMessage = `[SIM Preview] 24h reminder: Appointment with ${apt.artistName} for "${apt.serviceName}" on ${apt.date} at ${apt.timeSlot}. No live SMS is sent.`;

    this.notify({
      id: createShortId('sim-24h'),
      type: 'sms',
      title: '[SIM] Simulated 24h SMS Preview',
      message: smsMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      phoneOrTarget: `${apt.clientPhone || '+34 600 000 000'} (Demo)`,
    });

    if (apt.pushReminderScheduled) {
      this.notify({
        id: createShortId('sim-push-24h'),
        type: 'push',
        title: `[SIM] 24h Push Preview: ${apt.serviceName}`,
        message: `Local preview for session with ${apt.artistName} at ${apt.timeSlot}.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        phoneOrTarget: 'Local Browser Toast [SIM]',
      });
    }
  }

  // [SIM] Trigger simulated 2h appointment reminder preview (fires immediately for demo)
  public dispatch2HourReminder(apt: Appointment) {
    const smsMessage = `[SIM Preview] 2h alert: ${apt.artistName} for "${apt.serviceName}" at ${apt.timeSlot}. Demo notification only.`;

    this.notify({
      id: createShortId('sim-2h'),
      type: 'sms',
      title: '[SIM] Simulated 2h SMS Preview',
      message: smsMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      phoneOrTarget: `${apt.clientPhone || '+34 600 000 000'} (Demo)`,
    });

    this.notify({
      id: createShortId('sim-push-2h'),
      type: 'push',
      title: `[SIM] 2h Push Preview: ${apt.artistName}`,
      message: `Session scheduled for ${apt.timeSlot} (instant demo alert).`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      phoneOrTarget: 'Local Browser Toast [SIM]',
    });
  }
}

export const reminderService = new ReminderService();
