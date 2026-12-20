import React, { useState } from 'react';
import {
  Calendar,
  KeyRound,
  Palette,
  Globe,
  Bell,
  MessageSquare,
  Instagram,
  Shield,
  FileText,
  Megaphone,
  BarChart3,
  Scale,
  Smartphone,
  ChevronRight,
  User,
} from 'lucide-react';
import { IdentitySession } from '../domain/identity';
import { LANGUAGES, SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { StyleThemeId, ThemeMode, UserRole } from '../types';
import { STYLE_THEME_MAP } from '../themes/styleThemes';
import { ThemePicker } from './ThemePicker';
import { reminderService } from '../services/reminderService';

interface MoreHubViewProps {
  currentLanguage: SupportedLanguage;
  onSelectLanguage: (lang: SupportedLanguage) => void;
  theme: ThemeMode;
  styleTheme: StyleThemeId;
  onSelectStyleTheme: (styleId: StyleThemeId) => void;
  userRole: UserRole;
  onSelectRole: (role: UserRole) => void;
  identitySession: IdentitySession;
  appointmentsCount: number;
  unreadChatCount: number;
  pendingOutboxCount: number;
  onOpenAppointments: () => void;
  onOpenPasskeyAuth: () => void;
  onOpenChat: () => void;
  onOpenAdManager: () => void;
  onOpenPermissions: () => void;
  onNavigateTab: (tab: string) => void;
}

interface MenuRowProps {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
  meta?: string;
  onClick: () => void;
}

const MenuRow: React.FC<MenuRowProps> = ({ icon: Icon, title, description, meta, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full min-h-[60px] flex items-center gap-4 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
  >
    <span className="w-9 h-9 rounded-full bg-[var(--surface-muted)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
      <Icon className="w-[18px] h-[18px]" strokeWidth={1.7} />
    </span>
    <span className="flex-1 min-w-0">
      <span className="block text-sm font-medium text-[var(--text)] truncate">{title}</span>
      <span className="block text-xs text-[var(--text-muted)] truncate mt-0.5">{description}</span>
    </span>
    {meta && (
      <span className="text-xs font-mono text-[var(--text-secondary)] shrink-0">{meta}</span>
    )}
    <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" strokeWidth={1.7} />
  </button>
);

export const MoreHubView: React.FC<MoreHubViewProps> = ({
  currentLanguage,
  onSelectLanguage,
  styleTheme,
  onSelectStyleTheme,
  userRole,
  onSelectRole,
  identitySession,
  appointmentsCount,
  unreadChatCount,
  pendingOutboxCount,
  onOpenAppointments,
  onOpenPasskeyAuth,
  onOpenChat,
  onOpenAdManager,
  onOpenPermissions,
  onNavigateTab,
}) => {
  const labels = getEditorialLabels(currentLanguage);
  const [notifStatus, setNotifStatus] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const handleRequestNotifications = async () => {
    const granted = await reminderService.requestPushPermission();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifStatus(Notification.permission);
    } else {
      setNotifStatus(granted ? 'granted' : 'denied');
    }
  };

  return (
    <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
      <header className="space-y-1.5 section-header-surface">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--text)]">
          {labels.moreTitle}
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">{labels.moreSubtitle}</p>
      </header>

      {/* Personal & Preferences */}
      <div className="space-y-3">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[var(--text-muted)] px-1 section-kicker-surface">
          {labels.moreSectionAccount}
        </h2>
        <div className="editorial-surface divide-y divide-[var(--border)] overflow-hidden">
          <MenuRow
            icon={Calendar}
            title={labels.moreBookings}
            description={labels.moreBookingsDesc}
            meta={appointmentsCount > 0 ? String(appointmentsCount) : undefined}
            onClick={onOpenAppointments}
          />
          <MenuRow
            icon={KeyRound}
            title={labels.morePasskey}
            description={
              identitySession.authenticated
                ? `${labels.morePasskeySignedIn} · ${identitySession.displayName ?? ''}`
                : labels.morePasskeySignedOut
            }
            onClick={onOpenPasskeyAuth}
          />

          {/* Theme Style Picker Row */}
          <div className="px-4 sm:px-5 py-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-4 min-w-0">
                <span className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <Palette className="w-[18px] h-[18px]" strokeWidth={1.7} />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--text)]">
                    {labels.moreTheme}
                  </span>
                  <span className="block text-xs text-[var(--text-muted)] truncate">
                    {currentLanguage === 'ru'
                      ? `${STYLE_THEME_MAP[styleTheme].nameRu} — ${STYLE_THEME_MAP[styleTheme].descRu}`
                      : `${STYLE_THEME_MAP[styleTheme].nameEn} — ${STYLE_THEME_MAP[styleTheme].descEn}`}
                  </span>
                </div>
              </div>
            </div>
            <ThemePicker
              currentStyle={styleTheme}
              onSelectStyle={onSelectStyleTheme}
              currentLanguage={currentLanguage}
              variant="grid"
            />
          </div>

          {/* Language Select Row */}
          <div className="min-h-[60px] flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5">
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[var(--surface-muted)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                <Globe className="w-[18px] h-[18px]" strokeWidth={1.7} />
              </span>
              <label
                htmlFor="nailix-lang-select"
                className="text-sm font-medium text-[var(--text)]"
              >
                {labels.moreLanguage}
              </label>
            </div>
            <select
              id="nailix-lang-select"
              value={currentLanguage}
              onChange={(e) => onSelectLanguage(e.target.value as SupportedLanguage)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] text-xs font-medium px-3 py-2 cursor-pointer"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.flag} {lang.nativeName}
                </option>
              ))}
            </select>
          </div>

          {/* Explicit Push Permission Row */}
          <div className="min-h-[60px] flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5">
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[var(--surface-muted)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                <Bell className="w-[18px] h-[18px]" strokeWidth={1.7} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text)] truncate">
                  {labels.moreNotifications}
                </p>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  {labels.moreNotificationsHint}
                </p>
              </div>
            </div>
            {notifStatus === 'granted' ? (
              <span className="text-xs font-medium text-[var(--success)] shrink-0">
                {labels.moreNotificationsGranted}
              </span>
            ) : notifStatus === 'denied' ? (
              <span className="text-xs text-[var(--text-muted)] shrink-0">
                {labels.moreNotificationsDenied}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void handleRequestNotifications()}
                className="editorial-btn-secondary text-xs py-2 px-3"
              >
                {labels.moreNotificationsBtn}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Studio & Secondary Tools (All existing modules preserved here) */}
      <div className="space-y-3">
        <h2 className="text-xs font-medium tracking-wider uppercase text-[var(--text-muted)] px-1 section-kicker-surface">
          {labels.moreSectionStudio}
        </h2>
        <div className="editorial-surface divide-y divide-[var(--border)] overflow-hidden">
          <MenuRow
            icon={MessageSquare}
            title={labels.moreChat}
            description={labels.moreChatDesc}
            meta={unreadChatCount > 0 ? String(unreadChatCount) : undefined}
            onClick={onOpenChat}
          />
          <MenuRow
            icon={Instagram}
            title={labels.moreInstagram}
            description={labels.moreInstagramDesc}
            onClick={() => onNavigateTab('instagram')}
          />
          <MenuRow
            icon={Shield}
            title={labels.moreVault}
            description={labels.moreVaultDesc}
            meta={pendingOutboxCount > 0 ? `${pendingOutboxCount} pending` : undefined}
            onClick={() => onNavigateTab('cryptocloud')}
          />
          <MenuRow
            icon={FileText}
            title={labels.moreLedger}
            description={labels.moreLedgerDesc}
            onClick={() => onNavigateTab('ledger')}
          />
          <MenuRow
            icon={Megaphone}
            title={labels.moreAds}
            description={labels.moreAdsDesc}
            onClick={onOpenAdManager}
          />
          <MenuRow
            icon={BarChart3}
            title={labels.moreAnalytics}
            description={labels.moreAnalyticsDesc}
            onClick={() => onNavigateTab('analytics')}
          />
          <MenuRow
            icon={Scale}
            title={labels.moreModeration}
            description={labels.moreModerationDesc}
            onClick={() => onNavigateTab('moderation')}
          />
          <MenuRow
            icon={Smartphone}
            title={labels.moreAndroid}
            description={labels.moreAndroidDesc}
            onClick={onOpenPermissions}
          />

          {/* Role Preview Switch */}
          <div className="min-h-[60px] flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5">
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[var(--surface-muted)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                <User className="w-[18px] h-[18px]" strokeWidth={1.7} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text)] truncate">{labels.moreRole}</p>
                <p className="text-xs text-[var(--text-muted)] truncate">{labels.moreRoleHint}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] shrink-0">
              <button
                type="button"
                onClick={() => onSelectRole('client')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  userRole === 'client'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {labels.moreRoleClient}
              </button>
              <button
                type="button"
                onClick={() => onSelectRole('master')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  userRole === 'master'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {labels.moreRoleMaster}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
