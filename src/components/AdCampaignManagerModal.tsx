import React, { useEffect, useRef, useState } from 'react';
import { X, Megaphone, DollarSign, CheckCircle2, Zap } from 'lucide-react';
import { SponsoredAd, AdTargetAudience, AdCategory, ThemeMode } from '../types';
import { createShortId } from '../domain/ids';
import { TranslationStrings } from '../i18n/translations';

interface AdCampaignManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  ads: SponsoredAd[];
  onCreateCampaign: (newAd: SponsoredAd) => void;
  theme: ThemeMode;
  t?: TranslationStrings;
}

export const AdCampaignManagerModal: React.FC<AdCampaignManagerModalProps> = ({
  isOpen,
  onClose,
  ads,
  onCreateCampaign,
  theme,
}) => {
  if (!isOpen) return null;

  return (
    <AdCampaignManagerModalContent
      onClose={onClose}
      ads={ads}
      onCreateCampaign={onCreateCampaign}
      theme={theme}
    />
  );
};

interface AdCampaignManagerModalContentProps {
  onClose: () => void;
  ads: SponsoredAd[];
  onCreateCampaign: (newAd: SponsoredAd) => void;
  theme: ThemeMode;
}

const AdCampaignManagerModalContent: React.FC<AdCampaignManagerModalContentProps> = ({
  onClose,
  ads,
  onCreateCampaign,
}) => {
  const [activeTab, setActiveTab] = useState<'create' | 'analytics'>('create');

  const [title, setTitle] = useState('');
  const [brandName, setBrandName] = useState('');
  const [description, setDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState<AdTargetAudience>('client');
  const [category, setCategory] = useState<AdCategory>('salon_spa');
  const [ctaText, setCtaText] = useState('Claim Exclusive Offer');
  const [discountCode, setDiscountCode] = useState('NAILIX20');
  const [discountPercent, setDiscountPercent] = useState<number>(20);
  const [bidCpcUsd, setBidCpcUsd] = useState<number>(2);
  const [successToast, setSuccessToast] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !brandName.trim()) return;

    const newAd: SponsoredAd = {
      id: createShortId('ad'),
      title: title.trim(),
      brandName: brandName.trim(),
      tagline: 'Sponsored Atelier Campaign',
      description: description.trim() || 'Featured partner promotion published via Nailix Server.',
      targetAudience,
      category,
      bannerImage: '/assets/images/ad_gilded_leaf.jpg',
      ctaText: ctaText.trim() || 'Learn More',
      discountCode: discountCode.trim() || undefined,
      discountPercent: discountPercent > 0 ? discountPercent : undefined,
      bidPerClickNAIL: bidCpcUsd,
      impressions: 1,
      clicks: 0,
      isActive: true,
      sponsoredBadge: targetAudience === 'master' ? 'PARTNER TOOLS' : 'SALON OFFER',
    };

    onCreateCampaign(newAd);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setSuccessToast(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setSuccessToast(false);
      onClose();
    }, 1500);
  };

  const totalImpressions = ads.reduce((sum, a) => sum + a.impressions, 0);
  const totalClicks = ads.reduce((sum, a) => sum + a.clicks, 0);
  const avgCTR = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : '0';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close ad campaign modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-sm cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ad-campaign-modal-title"
        className="relative z-10 w-full max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-mono flex items-center gap-1.5 text-[var(--accent)]">
              <Megaphone className="w-3.5 h-3.5" />
              <span>NAILIX SPONSORED FEED · SERVER PERSISTED</span>
            </div>
            <h2
              id="ad-campaign-modal-title"
              className="font-display text-xl font-medium text-[var(--text)]"
            >
              Create Sponsored Ad Campaign
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close ad campaign modal"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex border-b border-[var(--border)] bg-[var(--surface-muted)]">
          <button
            onClick={() => setActiveTab('create')}
            className={`flex-1 py-3 text-xs font-medium text-center cursor-pointer transition-colors ${
              activeTab === 'create'
                ? 'border-b-2 border-[var(--accent)] text-[var(--text)] bg-[var(--surface)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            Launch New Ad
          </button>
          <button
            onClick={() => setActiveTab('analytics')}
            className={`flex-1 py-3 text-xs font-medium text-center cursor-pointer transition-colors ${
              activeTab === 'analytics'
                ? 'border-b-2 border-[var(--accent)] text-[var(--text)] bg-[var(--surface)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            Live Ad Metrics &amp; CTR
          </button>
        </div>

        {/* Success Banner */}
        {successToast && (
          <div className="p-3.5 bg-emerald-500/10 border-b border-emerald-500/30 text-[var(--success)] text-xs font-mono flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>Campaign persisted on Express server and broadcast via WebSocket!</span>
          </div>
        )}

        {/* Content Body */}
        {activeTab === 'create' ? (
          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 text-xs">
            <div>
              <p
                id="ad-audience-label"
                className="block text-[var(--text-secondary)] font-medium mb-1.5"
              >
                Target Audience Segment <span className="text-[var(--danger)]">*</span>
              </p>
              <div
                role="group"
                aria-labelledby="ad-audience-label"
                className="grid grid-cols-2 gap-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    setTargetAudience('client');
                    setCategory('salon_spa');
                  }}
                  className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                    targetAudience === 'client'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <p className="font-medium text-[var(--text)] text-xs">Clients (Consumers)</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Promote local beauty salons, SPA packages, lashes, luxury pedicures.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTargetAudience('master');
                    setCategory('tools_supplies');
                  }}
                  className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                    targetAudience === 'master'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <p className="font-medium text-[var(--text)] text-xs">Nail Masters (Artisans)</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Promote professional e-files, dry heat autoclaves, chrome pigments, lamps.
                  </p>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ad-brand-name" className="block text-[var(--text-secondary)] mb-1">
                  Brand or Salon Name
                </label>
                <input
                  id="ad-brand-name"
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Royal Atelier Spa"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="ad-campaign-title"
                  className="block text-[var(--text-secondary)] mb-1"
                >
                  Campaign Headline
                </label>
                <input
                  id="ad-campaign-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. 20% Off Studio Tools"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ad-offer-desc" className="block text-[var(--text-secondary)] mb-1">
                Offer Details &amp; Copy
              </label>
              <textarea
                id="ad-offer-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your promotion, certification, or treatment..."
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ad-promo-code" className="block text-[var(--text-secondary)] mb-1">
                  Promo Code
                </label>
                <input
                  id="ad-promo-code"
                  type="text"
                  value={discountCode}
                  onChange={(e) => setDiscountCode(e.target.value)}
                  placeholder="NAILIX20"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label
                  htmlFor="ad-discount-pct"
                  className="block text-[var(--text-secondary)] mb-1"
                >
                  Discount (% Off)
                </label>
                <input
                  id="ad-discount-pct"
                  type="number"
                  min="0"
                  max="90"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label htmlFor="ad-cta-text" className="block text-[var(--text-secondary)] mb-1">
                  Button Call to Action
                </label>
                <input
                  id="ad-cta-text"
                  type="text"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  placeholder="Claim Deal"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* USD CPC Placement Weight */}
            <div className="p-3.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text)] flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-[var(--accent)]" />
                  <span>Target CPC Weight (USD):</span>
                </span>
                <span className="font-mono font-medium text-[var(--accent)] text-sm tabular-nums">
                  ${bidCpcUsd.toFixed(2)} USD / click
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="25"
                value={bidCpcUsd}
                onChange={(e) => setBidCpcUsd(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
              <p className="text-[10px] text-[var(--text-muted)] font-mono">
                Impressions &amp; clicks are tracked live on Express `/api/ads/:adId/event` (invoice
                settlement handled offline unless Stripe billing is enabled).
              </p>
            </div>

            <div className="pt-1">
              <button
                type="submit"
                className="w-full editorial-btn-primary py-3 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                <span>Publish Campaign to Live Feed</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="p-6 overflow-y-auto space-y-5 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-center font-mono">
                <p className="text-[10px] text-[var(--text-muted)] uppercase">Impressions</p>
                <p className="text-base font-semibold text-[var(--text)] tabular-nums">
                  {totalImpressions.toLocaleString()}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-center font-mono">
                <p className="text-[10px] text-[var(--text-muted)] uppercase">Clicks</p>
                <p className="text-base font-semibold text-[var(--accent)] tabular-nums">
                  {totalClicks.toLocaleString()}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-center font-mono">
                <p className="text-[10px] text-[var(--text-muted)] uppercase">Live CTR</p>
                <p className="text-base font-semibold text-[var(--success)] tabular-nums">
                  {avgCTR}%
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <h4 className="font-medium text-[var(--text)]">
                Active Server Campaigns ({ads.length})
              </h4>
              {ads.map((ad) => (
                <div
                  key={ad.id}
                  className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text)] truncate">{ad.title}</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {ad.brandName} · Target:{' '}
                      <span className="text-[var(--accent)] uppercase">{ad.targetAudience}</span>
                    </p>
                  </div>
                  <div className="text-right font-mono text-[11px] shrink-0 tabular-nums">
                    <p className="text-[var(--text)]">
                      {ad.clicks} clicks / {ad.impressions} views
                    </p>
                    <p className="text-[var(--success)] font-medium">
                      ${ad.bidPerClickNAIL.toFixed(2)} USD CPC
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
