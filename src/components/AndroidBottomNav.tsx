import React from 'react';
import { Compass, MapPin, Users, MessageSquare, Menu } from 'lucide-react';
import { triggerHaptic } from '../utils/haptics';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';

interface AndroidBottomNavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  unreadChatCount: number;
  onOpenChat: () => void;
  currentLanguage: SupportedLanguage;
}

const MORE_SUBTABS = new Set([
  'more',
  'instagram',
  'cryptocloud',
  'ledger',
  'analytics',
  'moderation',
  'android',
]);

export const AndroidBottomNav: React.FC<AndroidBottomNavProps> = ({
  activeTab,
  setActiveTab,
  unreadChatCount,
  onOpenChat,
  currentLanguage,
}) => {
  const labels = getEditorialLabels(currentLanguage);

  const handleSelect = (tabId: string) => {
    triggerHaptic('selection');
    if (tabId === 'chat') {
      onOpenChat();
    } else {
      setActiveTab(tabId);
    }
  };

  const items = [
    { id: 'explore', label: labels.navCatalog, icon: Compass, active: activeTab === 'explore' },
    { id: 'map', label: labels.navMap, icon: MapPin, active: activeTab === 'map' },
    { id: 'artists', label: labels.navArtists, icon: Users, active: activeTab === 'artists' },
    {
      id: 'chat',
      label: labels.navChat,
      icon: MessageSquare,
      active: false,
      badge: unreadChatCount > 0 ? unreadChatCount : null,
    },
    { id: 'more', label: labels.navMore, icon: Menu, active: MORE_SUBTABS.has(activeTab) },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 h-15 items-center">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={item.active ? 'page' : undefined}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                item.active
                  ? 'text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              <span className="relative">
                <Icon className="w-[19px] h-[19px]" strokeWidth={item.active ? 2.1 : 1.7} />
                {item.badge && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent)] text-[var(--primary-fg)] text-[10px] font-mono font-semibold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] tracking-tight whitespace-nowrap ${
                  item.active ? 'font-semibold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
