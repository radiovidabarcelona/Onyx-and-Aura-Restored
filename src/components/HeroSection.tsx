import React from 'react';
import { ArrowRight } from 'lucide-react';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { SafeImage } from './common/SafeImage';

interface HeroSectionProps {
  onExploreClick: () => void;
  onBookClick: () => void;
  currentLanguage: SupportedLanguage;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  onExploreClick,
  onBookClick,
  currentLanguage,
}) => {
  const labels = getEditorialLabels(currentLanguage);

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-12 sm:pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        {/* Left: Calm editorial copy (gains frosted backing on raster ornament themes) */}
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6 hero-copy-surface">
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[var(--accent)]">
            {labels.heroEyebrow}
          </p>

          <h1
            className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold leading-[1.06] text-[var(--text)]"
            style={{ textWrap: 'balance' }}
          >
            {labels.heroTitle}
          </h1>

          <p className="text-base leading-relaxed text-[var(--text-secondary)] max-w-md">
            {labels.heroSubtitle}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="button" onClick={onBookClick} className="editorial-btn-primary">
              <span>{labels.heroPrimaryCta}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.8} />
            </button>
            <button type="button" onClick={onExploreClick} className="editorial-btn-secondary">
              {labels.heroSecondaryCta}
            </button>
          </div>
        </div>

        {/* Right: Single dominant editorial photograph */}
        <div className="lg:col-span-6">
          <div className="relative h-full min-h-[300px] sm:min-h-[380px] lg:min-h-[420px] rounded-2xl overflow-hidden bg-[var(--surface-muted)]">
            <SafeImage
              src="/assets/images/hero_editorial_nailart_1790123859239.jpg"
              fallbackSrc="/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg"
              alt="Editorial manicure lookbook showcase"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 bg-gradient-to-t from-black/75 via-black/35 to-transparent text-white">
              <p className="text-sm font-medium">{labels.heroCaptionService}</p>
              <p className="text-xs text-white/80 mt-0.5">{labels.heroCaptionArtist}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
