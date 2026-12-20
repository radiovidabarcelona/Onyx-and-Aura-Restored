import React from 'react';
import { Check, Moon, Sun } from 'lucide-react';
import { STYLE_THEMES, StyleThemePreset } from '../themes/styleThemes';
import { StyleThemeId } from '../types';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';

interface ThemePickerProps {
  currentStyle: StyleThemeId;
  onSelectStyle: (styleId: StyleThemeId) => void;
  currentLanguage: SupportedLanguage;
  variant?: 'grid' | 'compact';
  onAfterSelect?: () => void;
}

const SwatchPreview: React.FC<{
  swatches: [string, string, string];
  previewImage?: string;
  size?: 'sm' | 'md';
}> = ({ swatches, previewImage, size = 'md' }) => {
  if (previewImage) {
    const dim = size === 'sm' ? 'w-9 h-7' : 'w-11 h-8';
    return (
      <span
        className={`${dim} rounded-md overflow-hidden border border-black/15 shrink-0 block bg-cover bg-center`}
        style={{ backgroundImage: `url('${previewImage}')` }}
        aria-hidden="true"
      />
    );
  }
  const [bg, primary, accent] = swatches;
  const dim = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  return (
    <span className="inline-flex items-center -space-x-1 shrink-0" aria-hidden="true">
      <span
        className={`${dim} rounded-full border border-black/15`}
        style={{ backgroundColor: bg }}
      />
      <span
        className={`${dim} rounded-full border border-black/15`}
        style={{ backgroundColor: primary }}
      />
      <span
        className={`${dim} rounded-full border border-black/15`}
        style={{ backgroundColor: accent }}
      />
    </span>
  );
};

export const ThemePicker: React.FC<ThemePickerProps> = ({
  currentStyle,
  onSelectStyle,
  currentLanguage,
  variant = 'grid',
  onAfterSelect,
}) => {
  const labels = getEditorialLabels(currentLanguage);
  const isRu = currentLanguage === 'ru';
  const classicThemes = STYLE_THEMES.filter((item) => item.group === 'classic');
  const vibrantThemes = STYLE_THEMES.filter((item) => item.group === 'vibrant');

  const handlePick = (preset: StyleThemePreset) => {
    onSelectStyle(preset.id);
    onAfterSelect?.();
  };

  if (variant === 'compact') {
    return (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] px-1">
            {labels.moreThemeClassic}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {classicThemes.map((preset) => {
              const active = preset.id === currentStyle;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePick(preset)}
                  aria-pressed={active}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)] font-semibold'
                      : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <SwatchPreview swatches={preset.swatches} size="sm" />
                    <span className="truncate">{isRu ? preset.nameRu : preset.nameEn}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] px-1">
            {labels.moreThemeVibrant}
          </p>
          <div className="space-y-1">
            {vibrantThemes.map((preset) => {
              const active = preset.id === currentStyle;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePick(preset)}
                  aria-pressed={active}
                  className={`w-full flex items-center justify-between gap-2.5 px-2 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)] font-semibold'
                      : 'border-transparent hover:bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <SwatchPreview
                      swatches={preset.swatches}
                      previewImage={preset.previewImage}
                      size="sm"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-[var(--text)]">
                        {isRu ? preset.nameRu : preset.nameEn}
                      </span>
                      <span className="block truncate text-[10px] text-[var(--text-muted)] font-normal">
                        {isRu ? preset.descRu : preset.descEn}
                      </span>
                    </span>
                  </span>
                  {active ? (
                    <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  ) : preset.polarity === 'dark' ? (
                    <Moon className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <Sun className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const renderCard = (preset: StyleThemePreset) => {
    const active = preset.id === currentStyle;
    const [bg, primary, accent] = preset.swatches;
    return (
      <button
        key={preset.id}
        type="button"
        onClick={() => handlePick(preset)}
        aria-pressed={active}
        className={`group rounded-xl border p-2 text-left transition-all cursor-pointer flex flex-col gap-2 ${
          active
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40'
            : 'border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div
          className="h-14 w-full rounded-lg border border-black/15 relative overflow-hidden flex items-end justify-between p-1.5 bg-cover bg-center"
          style={
            preset.previewImage
              ? { backgroundImage: `url('${preset.previewImage}')` }
              : {
                  background: `linear-gradient(125deg, ${bg} 0%, ${bg} 55%, ${accent}33 100%)`,
                }
          }
        >
          <span
            className="h-2.5 w-6 rounded-sm border border-white/40 shadow-sm"
            style={{ backgroundColor: primary }}
          />
          <span
            className="w-3 h-3 rounded-full border border-white/60 shadow-sm"
            style={{ backgroundColor: accent }}
          />
          {active && (
            <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--primary-fg)] flex items-center justify-center shadow">
              <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
            </span>
          )}
        </div>
        <div className="min-w-0 px-0.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-[var(--text)] truncate">
              {isRu ? preset.nameRu : preset.nameEn}
            </span>
            {preset.polarity === 'dark' ? (
              <Moon className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            ) : (
              <Sun className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            )}
          </div>
          <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
            {isRu ? preset.descRu : preset.descEn}
          </p>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
          {labels.moreThemeClassic}
        </p>
        <div className="grid grid-cols-2 gap-2">{classicThemes.map(renderCard)}</div>
      </div>

      <div className="space-y-1.5">
        <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
          {labels.moreThemeVibrant}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{vibrantThemes.map(renderCard)}</div>
      </div>
    </div>
  );
};
