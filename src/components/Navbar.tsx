import React, { useEffect, useRef, useState } from 'react';
import { Palette } from 'lucide-react';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { StyleThemeId } from '../types';
import { STYLE_THEME_MAP } from '../themes/styleThemes';
import { ThemePicker } from './ThemePicker';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenBooking: () => void;
  currentLanguage: SupportedLanguage;
  styleTheme: StyleThemeId;
  onSelectStyleTheme: (styleId: StyleThemeId) => void;
}

const MORE_SUBTABS = new Set([
  'more',
  'instagram',
  'cryptocloud',
  'ledger',
  'analytics',
  'moderation',
]);

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onOpenBooking,
  currentLanguage,
  styleTheme,
  onSelectStyleTheme,
}) => {
  const labels = getEditorialLabels(currentLanguage);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isPaletteOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsPaletteOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPaletteOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isPaletteOpen]);

  const activePreset = STYLE_THEME_MAP[styleTheme];

  const navItems: Array<{ id: string; label: string; active: boolean }> = [
    { id: 'explore', label: labels.navCatalog, active: activeTab === 'explore' },
    { id: 'map', label: labels.navMap, active: activeTab === 'map' },
    { id: 'artists', label: labels.navArtists, active: activeTab === 'artists' },
    { id: 'android', label: labels.navAr, active: activeTab === 'android' },
    { id: 'more', label: labels.navMore, active: MORE_SUBTABS.has(activeTab) },
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-13 md:h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-element display wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('explore')}
          className="font-display text-2xl sm:text-[1.65rem] font-semibold tracking-tight text-[var(--text)] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
        >
          Nailix
        </button>

        {/* Zone 2: 5 concise single-line text links (desktop) */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={item.active ? 'page' : undefined}
              className={`relative py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                item.active
                  ? 'text-[var(--text)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              {item.label}
              {item.active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-[21px] h-[2px] bg-[var(--accent)]"
                />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Minimal theme swatch button + primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <div ref={popoverRef} className="relative">
            <button
              type="button"
              onClick={() => setIsPaletteOpen((v) => !v)}
              aria-label={labels.themePickerAria}
              aria-expanded={isPaletteOpen}
              title={labels.themePickerAria}
              className="w-9 h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text)] inline-flex items-center justify-center relative cursor-pointer transition-colors"
            >
              <Palette className="w-4 h-4" strokeWidth={1.8} />
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full absolute bottom-1 right-1 border border-[var(--surface)]"
                style={{ backgroundColor: activePreset.swatches[2] }}
              />
            </button>

            {isPaletteOpen && (
              <div
                role="dialog"
                aria-label={labels.themePickerAria}
                className="absolute right-0 mt-2 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] shadow-xl p-3.5 z-50"
              >
                <ThemePicker
                  currentStyle={styleTheme}
                  onSelectStyle={onSelectStyleTheme}
                  currentLanguage={currentLanguage}
                  variant="compact"
                  onAfterSelect={() => setIsPaletteOpen(false)}
                />
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenBooking}
            className="editorial-btn-primary text-xs sm:text-sm py-2.5 px-4 sm:px-5 whitespace-nowrap shrink-0"
          >
            {labels.bookCta}
          </button>
        </div>
      </div>
      <div aria-hidden="true" className="theme-header-accent h-[2px] w-full pointer-events-none" />
    </header>
  );
};
