import React from 'react';
import { X } from 'lucide-react';
import { WallpaperTheme } from '../types';

interface CornerFlourishProps {
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  className?: string;
  size?: number;
}

/** Decorative corner flourishes are intentionally disabled in the minimalist editorial design. */
export const CornerFlourish: React.FC<CornerFlourishProps> = () => null;

interface OrnamentDividerProps {
  className?: string;
}

export const OrnamentDivider: React.FC<OrnamentDividerProps> = ({ className = '' }) => (
  <div className={`max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 ${className}`} aria-hidden="true">
    <div className="border-t border-[var(--border)]" />
  </div>
);

interface WallpaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWallpaper: WallpaperTheme;
  onSelectWallpaper: (wp: WallpaperTheme) => void;
  theme: 'dark' | 'light';
}

export const WallpaperModal: React.FC<WallpaperModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="editorial-surface w-full max-w-md p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-[var(--text)]">Surface style</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">
          Choose between classic light/dark modes and vibrant palettes (Gaudí, Starry Night,
          Emerald, Barcelona, Rose Atelier) using the palette button in the header or inside Profile
          &amp; More.
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="editorial-btn-primary text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
