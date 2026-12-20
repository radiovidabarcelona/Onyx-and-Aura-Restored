import { useState, useCallback, useRef, useEffect } from 'react';
import { SponsoredAd } from '../types';
import { createSeedSnapshot } from '../infrastructure/storage/salonRepository';
import { realtimeClient } from '../services/realtimeClient';

export interface UseSponsoredAdsOptions {
  initialAds?: SponsoredAd[];
  externalRevision?: number;
  onBroadcastToSwarm?: (type: string, payload: unknown) => void;
  onPersistAds?: (ads: SponsoredAd[], payload: unknown) => Promise<void> | void;
}

function mergeAdsById(base: SponsoredAd[], incoming: SponsoredAd[]): SponsoredAd[] {
  const byId = new Map<string, SponsoredAd>();
  for (const ad of base) byId.set(ad.id, ad);
  for (const ad of incoming) byId.set(ad.id, ad);
  const incomingIds = new Set(incoming.map((a) => a.id));
  return [...incoming, ...base.filter((a) => !incomingIds.has(a.id))];
}

export function useSponsoredAds({
  initialAds,
  externalRevision = 0,
  onBroadcastToSwarm,
  onPersistAds,
}: UseSponsoredAdsOptions = {}) {
  const [ads, setAds] = useState<SponsoredAd[]>(() => initialAds ?? createSeedSnapshot().ads);
  const adsRef = useRef<SponsoredAd[]>(ads);

  useEffect(() => {
    adsRef.current = ads;
  }, [ads]);

  useEffect(() => {
    if (externalRevision > 0 && initialAds) {
      adsRef.current = initialAds;
      setAds(initialAds);
    }
  }, [externalRevision, initialAds]);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/ads', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ads?: SponsoredAd[] } | null) => {
        if (cancelled || !Array.isArray(data?.ads) || data.ads.length === 0) return;
        const merged = mergeAdsById(adsRef.current, data.ads);
        adsRef.current = merged;
        setAds(merged);
      })
      .catch(() => undefined);

    const unsubWs = realtimeClient.subscribeEvents((event) => {
      if (event.type !== 'ads:updated') return;
      const payload = (event.payload ?? {}) as { ads?: SponsoredAd[] };
      if (!Array.isArray(payload.ads)) return;
      const merged = mergeAdsById(adsRef.current, payload.ads);
      adsRef.current = merged;
      setAds(merged);
    });

    return () => {
      cancelled = true;
      unsubWs();
    };
  }, []);

  const [isAdManagerOpen, setIsAdManagerOpen] = useState<boolean>(false);

  const openAdManager = useCallback(() => {
    setIsAdManagerOpen(true);
  }, []);

  const closeAdManager = useCallback(() => {
    setIsAdManagerOpen(false);
  }, []);

  const handleCreateAdCampaign = useCallback(
    (newAd: SponsoredAd) => {
      const taggedAd: SponsoredAd = { ...newAd, origin: 'user' };
      const nextAds = [taggedAd, ...adsRef.current];
      adsRef.current = nextAds;
      setAds(nextAds);

      void Promise.resolve(
        onPersistAds?.(nextAds, {
          adId: taggedAd.id,
          title: taggedAd.title,
          brandName: taggedAd.brandName,
        })
      ).catch((err) => {
        console.warn('[Ads] Persist failed cleanly:', err);
      });

      void fetch('/api/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(taggedAd),
      }).catch(() => undefined);

      onBroadcastToSwarm?.('NEW_SPONSORED_CAMPAIGN', {
        adId: taggedAd.id,
        title: taggedAd.title,
        brandName: taggedAd.brandName,
        target: taggedAd.targetAudience,
      });
    },
    [onBroadcastToSwarm, onPersistAds]
  );

  const trackAdEvent = useCallback((adId: string, eventType: 'impression' | 'click') => {
    setAds((prev) => {
      const next = prev.map((a) =>
        a.id === adId
          ? {
              ...a,
              impressions: eventType === 'impression' ? a.impressions + 1 : a.impressions,
              clicks: eventType === 'click' ? a.clicks + 1 : a.clicks,
            }
          : a
      );
      adsRef.current = next;
      return next;
    });

    void fetch(`/api/ads/${encodeURIComponent(adId)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ eventType }),
    }).catch(() => undefined);
  }, []);

  return {
    ads,
    isAdManagerOpen,
    setIsAdManagerOpen,
    openAdManager,
    closeAdManager,
    handleCreateAdCampaign,
    trackAdEvent,
  };
}
