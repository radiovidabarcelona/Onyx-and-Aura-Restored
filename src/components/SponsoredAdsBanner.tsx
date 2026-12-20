import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Check } from 'lucide-react';
import { SponsoredAd, ThemeMode } from '../types';
import { SupportedLanguage, TranslationStrings } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { SafeImage } from './common/SafeImage';

interface SponsoredAdsBannerProps {
  ads: SponsoredAd[];
  userRole: 'client' | 'master';
  onOpenAdManager: () => void;
  onTrackAdEvent?: (adId: string, eventType: 'impression' | 'click') => void;
  theme: ThemeMode;
  currentLanguage?: SupportedLanguage;
  t: TranslationStrings;
}

export const SponsoredAdsBanner: React.FC<SponsoredAdsBannerProps> = ({
  ads,
  userRole,
  onOpenAdManager,
  onTrackAdEvent,
  currentLanguage = 'en',
}) => {
  const labels = getEditorialLabels(currentLanguage);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordedImpressionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const targetedAds = ads.filter(
    (ad) => ad.isActive && (ad.targetAudience === userRole || ad.targetAudience === 'all')
  );
  const featured = targetedAds[0];
  const featuredId = featured?.id ?? '';

  useEffect(() => {
    if (!onTrackAdEvent || !featuredId) return;
    if (!recordedImpressionsRef.current.has(featuredId)) {
      recordedImpressionsRef.current.add(featuredId);
      onTrackAdEvent(featuredId, 'impression');
    }
  }, [featuredId, onTrackAdEvent]);

  const handleCopyCode = (id: string, code: string) => {
    onTrackAdEvent?.(id, 'click');
    void navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCodeId(id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedCodeId(null), 3000);
  };

  if (!featured) return null;

  const safeHttpsUrl =
    featured.ctaUrl && featured.ctaUrl.startsWith('https://') ? featured.ctaUrl : undefined;

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 border-t border-[var(--border)]">
      <div className="editorial-surface p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5">
        <div className="w-full sm:w-44 aspect-[16/10] rounded-lg overflow-hidden bg-[var(--surface-muted)] shrink-0">
          <SafeImage
            src={featured.bannerImage}
            fallbackSrc="/assets/images/portfolio_cyber_chrome_1790123880263.jpg"
            alt={featured.title}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-[11px] font-medium tracking-wider uppercase text-[var(--text-muted)]">
            {labels.partnerEyebrow} · {featured.brandName}
            {featured.discountPercent ? ` · -${featured.discountPercent}%` : ''}
          </p>
          <h3 className="font-display text-xl font-semibold text-[var(--text)] leading-snug">
            {featured.title}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
            {featured.description}
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 shrink-0">
          {featured.discountCode && (
            <button
              type="button"
              onClick={() => handleCopyCode(featured.id, featured.discountCode!)}
              className="editorial-btn-secondary text-xs py-2 px-3"
            >
              {copiedCodeId === featured.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  <span>{labels.partnerCopied}</span>
                </>
              ) : (
                <span className="font-mono">{featured.discountCode}</span>
              )}
            </button>
          )}
          {safeHttpsUrl ? (
            <a
              href={safeHttpsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onTrackAdEvent?.(featured.id, 'click')}
              className="text-xs font-medium text-[var(--text)] inline-flex items-center gap-1 underline underline-offset-4 hover:text-[var(--accent)]"
            >
              <span>{featured.ctaText}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <button
              type="button"
              onClick={onOpenAdManager}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] underline underline-offset-4 cursor-pointer"
            >
              {labels.partnerManage}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
