import React, { useEffect, useRef, useState } from 'react';
import { Heart, Bookmark, Flag } from 'lucide-react';
import { PortfolioItem, ServiceCategory } from '../types';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { SafeImage } from './common/SafeImage';

interface PortfolioGalleryProps {
  items: PortfolioItem[];
  onSelectItem: (item: PortfolioItem) => void;
  onBookItem: (item: PortfolioItem) => void;
  likedIds: Set<string>;
  onToggleLike: (id: string) => void;
  savedIds: Set<string>;
  onToggleSave: (id: string) => void;
  onFlagToJury?: (item: PortfolioItem) => void;
  currentLanguage: SupportedLanguage;
}

const CATEGORIES: (ServiceCategory | 'All Styles')[] = [
  'All Styles',
  'Sculptural 3D Chrome',
  'Japanese Glass Aura',
  'Russian E-File Precision',
  'Gothic Velvet Cat-Eye',
  'Baroque Gold Leaf Art',
  'Architectural Nail Extension',
];

export const PortfolioGallery: React.FC<PortfolioGalleryProps> = ({
  items,
  onSelectItem,
  onBookItem,
  likedIds,
  onToggleLike,
  savedIds,
  onToggleSave,
  onFlagToJury,
  currentLanguage,
}) => {
  const labels = getEditorialLabels(currentLanguage);
  const [selectedCategory, setSelectedCategory] = useState<ServiceCategory | 'All Styles'>(
    'All Styles'
  );
  const [flaggedToast, setFlaggedToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const filteredItems =
    selectedCategory === 'All Styles'
      ? items
      : items.filter((item) => item.category === selectedCategory);

  const handleReport = (item: PortfolioItem) => {
    onFlagToJury?.(item);
    setFlaggedToast(labels.catalogFlagToast);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setFlaggedToast(null), 4000);
  };

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8 border-t border-[var(--border)]">
      {/* Header + Clean Interactive Filter Bar */}
      <div className="space-y-5 section-header-surface">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--text)]">
            {labels.catalogTitle}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-md">{labels.catalogSubtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                    : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {cat === 'All Styles' ? labels.catalogAll : cat}
              </button>
            );
          })}
        </div>
      </div>

      {flaggedToast && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-xs text-[var(--text-secondary)]"
        >
          {flaggedToast}
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)]">
          {labels.catalogEmpty}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
          {filteredItems.map((item) => {
            const isLiked = likedIds.has(item.id);
            const isSaved = savedIds.has(item.id);

            return (
              <article key={item.id} className="group flex flex-col portfolio-card-surface">
                <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-[var(--surface-muted)]">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    aria-label={`${labels.catalogInspect}: ${item.title}`}
                    className="block w-full h-full cursor-pointer text-left"
                  >
                    <SafeImage
                      src={item.image}
                      fallbackSrc="/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg"
                      alt={item.title}
                      className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                    />
                  </button>

                  {/* Minimal floating action triggers */}
                  <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                    <button
                      type="button"
                      onClick={() => onToggleLike(item.id)}
                      aria-label="Like design"
                      className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                        isLiked
                          ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                          : 'bg-white/85 text-[#1C1917] hover:bg-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSave(item.id)}
                      aria-label="Save design"
                      className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                        isSaved
                          ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                          : 'bg-white/85 text-[#1C1917] hover:bg-white'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Max 3 quiet lines below image */}
                <div className="pt-3.5 space-y-1 flex-1 flex flex-col">
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {item.artistName} · {item.category}
                  </p>
                  <h3 className="text-base font-medium text-[var(--text)] leading-snug">
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="text-left hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      {item.title}
                    </button>
                  </h3>
                  <div className="pt-2 mt-auto flex items-center justify-between gap-3">
                    <span className="text-sm font-mono text-[var(--text)]">
                      ${item.priceUSD} · {item.durationMinutes} {labels.catalogMinSuffix}
                    </span>
                    <div className="flex items-center gap-2">
                      {onFlagToJury && (
                        <button
                          type="button"
                          onClick={() => handleReport(item)}
                          title={labels.catalogFlag}
                          aria-label={labels.catalogFlag}
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onBookItem(item)}
                        className="text-xs font-semibold text-[var(--text)] underline underline-offset-4 hover:text-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {labels.catalogBook}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
