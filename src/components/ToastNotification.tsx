import React from 'react';
import { Bell, MessageSquare, X } from 'lucide-react';
import { ReminderNotificationEvent } from '../services/reminderService';

interface ToastNotificationProps {
  notifications: ReminderNotificationEvent[];
  onDismiss: (id: string) => void;
}

export const ToastNotification: React.FC<ToastNotificationProps> = ({
  notifications,
  onDismiss,
}) => {
  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {notifications.map((n) => {
        const isSms = n.type === 'sms';

        return (
          <div
            key={n.id}
            className="pointer-events-auto p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-strong)] shadow-lg text-xs space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {isSms ? (
                  <MessageSquare className="w-4 h-4 text-[var(--accent)] shrink-0" />
                ) : (
                  <Bell className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                )}
                <span className="font-semibold text-[var(--text)] truncate">{n.title}</span>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(n.id)}
                aria-label="Dismiss notification"
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-[var(--text-secondary)] leading-relaxed">{n.message}</p>

            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono pt-1.5 border-t border-[var(--border)]">
              <span className="truncate">{n.phoneOrTarget}</span>
              <span className="shrink-0">{n.timestamp}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
