import { useState, useEffect, useCallback } from 'react';
import {
  TRANSLATIONS,
  LANGUAGES,
  SupportedLanguage,
  detectUserLanguage,
  TranslationStrings,
} from '../i18n/translations';
import { StyleThemeId, ThemeMode, WallpaperTheme } from '../types';
import { STYLE_THEME_MAP, isStyleThemeId } from '../themes/styleThemes';

export interface UseAppChromeReturn {
  currentLanguage: SupportedLanguage;
  setCurrentLanguage: (lang: SupportedLanguage) => void;
  t: TranslationStrings;
  theme: ThemeMode;
  styleTheme: StyleThemeId;
  handleSelectStyleTheme: (styleId: StyleThemeId) => void;
  handleToggleTheme: () => void;
  wallpaper: WallpaperTheme;
  isWallpaperModalOpen: boolean;
  setIsWallpaperModalOpen: (open: boolean) => void;
  handleSelectWallpaper: (wp: WallpaperTheme) => void;
  wallpaperClass: string;
}

/**
 * Global UI chrome hook:
 * - Localization across 10 languages with html lang/dir sync
 * - Curated style themes (Porcelain light default, Graphite dark, plus vibrant styles)
 *   synced with Tailwind dark class, data-style attribute, and browser theme-color
 */
export function useAppChrome(): UseAppChromeReturn {
  const [currentLanguage, setCurrentLanguage] = useState<SupportedLanguage>(() =>
    detectUserLanguage()
  );
  const t = TRANSLATIONS[currentLanguage] || TRANSLATIONS.en;

  const [styleTheme, setStyleTheme] = useState<StyleThemeId>(() => {
    if (typeof window !== 'undefined') {
      const savedStyle = localStorage.getItem('nailix_style_theme');
      if (isStyleThemeId(savedStyle)) return savedStyle;

      const legacyTheme = localStorage.getItem('nailix_theme');
      if (legacyTheme === 'dark') return 'graphite';
      if (legacyTheme === 'light') return 'porcelain';
    }
    return 'porcelain';
  });

  const theme: ThemeMode = STYLE_THEME_MAP[styleTheme].polarity;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      const preset = STYLE_THEME_MAP[styleTheme];
      root.setAttribute('data-style', styleTheme);

      if (preset.polarity === 'dark') {
        root.classList.add('dark', 'theme-dark');
        root.classList.remove('light', 'theme-light');
        document.body.classList.add('theme-dark');
        document.body.classList.remove('theme-light');
      } else {
        root.classList.add('light', 'theme-light');
        root.classList.remove('dark', 'theme-dark');
        document.body.classList.add('theme-light');
        document.body.classList.remove('theme-dark');
      }

      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', preset.metaThemeColor);
      }
      try {
        localStorage.setItem('nailix_style_theme', styleTheme);
        localStorage.setItem('nailix_theme', preset.polarity);
      } catch {
        // Ignore storage errors
      }
    }
  }, [styleTheme]);

  const handleSelectStyleTheme = useCallback((styleId: StyleThemeId) => {
    setStyleTheme(styleId);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setStyleTheme((prev) => (STYLE_THEME_MAP[prev].polarity === 'dark' ? 'porcelain' : 'graphite'));
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = currentLanguage;
      const langMeta = LANGUAGES.find((l) => l.code === currentLanguage);
      document.documentElement.dir = langMeta?.direction || 'ltr';
    }
  }, [currentLanguage]);

  const [wallpaper, setWallpaper] = useState<WallpaperTheme>('minimal');
  const [isWallpaperModalOpen, setIsWallpaperModalOpen] = useState<boolean>(false);

  const handleSelectWallpaper = (wp: WallpaperTheme) => {
    setWallpaper(wp);
    try {
      localStorage.setItem('nailix_wallpaper', wp);
    } catch {
      // Ignore storage errors
    }
  };

  const wallpaperClass =
    theme === 'dark' ? 'app-wallpaper-minimal-dark' : 'app-wallpaper-minimal-light';

  return {
    currentLanguage,
    setCurrentLanguage,
    t,
    theme,
    styleTheme,
    handleSelectStyleTheme,
    handleToggleTheme,
    wallpaper,
    isWallpaperModalOpen,
    setIsWallpaperModalOpen,
    handleSelectWallpaper,
    wallpaperClass,
  };
}
