import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildNominatimSearchUrl } from '../components/maps/useAutocompleteSuggestions';
import { validateAnchorPointRecord } from '../domain/schemas';
import { MemoryStorageAdapter } from '../infrastructure/storage/indexedDbAdapter';
import { SalonRepository } from '../infrastructure/storage/salonRepository';
import {
  classifyWalkability,
  rankArtistsByAnchors,
  WALK_COMFORT_MINUTES,
  WALK_IDEAL_MINUTES,
} from '../services/geoDistance';
import { Artist, ClientAnchorPoint, MAX_CLIENT_ANCHORS } from '../types';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');

const SAMPLE_ARTISTS: Artist[] = [
  {
    id: 'artist-far',
    name: 'Elena Far',
    handle: 'elena_far',
    avatar: '/assets/images/avatar_master_artist_1790123890131.jpg',
    bio: 'Luxury nail care',
    location: 'Barcelona',
    verifiedTier: 'Master Guild Gold',
    reputationScore: 98,
    totalReviews: 30,
    rating: 4.9,
    walletAddress: '0x1111...1111',
    stakedNAIL: 10000,
    igHandle: 'elena.far',
    igFollowers: 12000,
    igEngagementRate: '6.2%',
    isIgConnected: true,
    services: [],
    portfolioCount: 18,
    salonName: 'Far Salon',
    salonAddress: 'Diagonal 500, Barcelona',
    coordinates: { lat: 41.404, lng: 2.175 },
  },
  {
    id: 'artist-home-walk',
    name: 'Sofia Walkable',
    handle: 'sofia_walk',
    avatar: '/assets/images/avatar_master_artist_1790123890131.jpg',
    bio: 'Express manicure',
    location: 'Eixample, Barcelona',
    verifiedTier: 'Master Guild Gold',
    reputationScore: 99,
    totalReviews: 44,
    rating: 5.0,
    walletAddress: '0x2222...2222',
    stakedNAIL: 25000,
    igHandle: 'sofia.walk',
    igFollowers: 24000,
    igEngagementRate: '7.5%',
    isIgConnected: true,
    services: [],
    portfolioCount: 25,
    salonName: 'Atelier Near Home',
    salonAddress: 'Rambla de Catalunya 88, Eixample',
    coordinates: { lat: 41.3949, lng: 2.1623 },
  },
  {
    id: 'artist-club-walk',
    name: 'Mila Nightlife',
    handle: 'mila_club',
    avatar: '/assets/images/avatar_master_artist_1790123890131.jpg',
    bio: 'Neon nails',
    location: 'Poblenou, Barcelona',
    verifiedTier: 'Guild Verified [SIM]',
    reputationScore: 96,
    totalReviews: 19,
    rating: 4.8,
    walletAddress: '0x3333...3333',
    stakedNAIL: 15000,
    igHandle: 'mila.club',
    igFollowers: 9500,
    igEngagementRate: '5.8%',
    isIgConnected: true,
    services: [],
    portfolioCount: 14,
    salonName: 'Studio Near Club',
    salonAddress: 'Carrer de Pamplona 88, Poblenou',
    coordinates: { lat: 41.3978, lng: 2.1912 },
  },
];

const HOME_ANCHOR: ClientAnchorPoint = {
  id: 'home',
  name: 'Дом',
  label: 'Дом',
  icon: 'Home',
  category: 'home',
  address: 'Rambla de Catalunya 85, Eixample',
  coordinates: { lat: 41.3945, lng: 2.1618 },
};

const CLUB_ANCHOR: ClientAnchorPoint = {
  id: 'club-1',
  name: 'Razzmatazz Club',
  label: 'Клуб',
  icon: 'Music',
  category: 'club',
  address: 'Carrer dels Almogàvers 122, Poblenou',
  coordinates: { lat: 41.3977, lng: 2.1911 },
};

describe('OpenStreetMap Proximity, 10-Anchor CRUD & Compliance Suite (Stage 6)', () => {
  describe('Walkability classification & multi-anchor ranking (3-5 min stroll target)', () => {
    it('classifies walkability tiers accurately around WALK_IDEAL_MINUTES (5) and WALK_COMFORT_MINUTES (12)', () => {
      expect(WALK_IDEAL_MINUTES).toBe(5);
      expect(WALK_COMFORT_MINUTES).toBe(12);
      expect(classifyWalkability(1)).toBe('ideal_walk');
      expect(classifyWalkability(5)).toBe('ideal_walk');
      expect(classifyWalkability(6)).toBe('easy_walk');
      expect(classifyWalkability(12)).toBe('easy_walk');
      expect(classifyWalkability(15)).toBe('short_ride');
    });

    it('ranks the closest master within 3-5 min walk first in active mode and prefers OSRM foot metrics when provided', () => {
      const ranked = rankArtistsByAnchors({
        artists: SAMPLE_ARTISTS,
        anchorPoints: [HOME_ANCHOR, CLUB_ANCHOR],
        activeAnchor: HOME_ANCHOR,
        rankingMode: 'active',
        routeMetricsByArtistId: {
          'artist-home-walk': {
            distanceMeters: 240,
            durationMillis: 180_000, // 3 minutes
            source: 'osrm_foot',
          },
        },
      });

      expect(ranked[0].artist.id).toBe('artist-home-walk');
      expect(ranked[0].walkMinutes).toBe(3);
      expect(ranked[0].isIdealWalk).toBe(true);
      expect(ranked[0].metricSource).toBe('osrm_foot');
      expect(ranked[0].matchedAnchor.id).toBe('home');
      // Cross-anchor hint spots that Mila is 1 min walk from Club
      const mila = ranked.find((r) => r.artist.id === 'artist-club-walk');
      expect(mila).toBeDefined();
      expect(mila!.bestSavedAnchor.anchor.id).toBe('club-1');
      expect(mila!.bestSavedAnchor.isIdealWalk).toBe(true);
    });

    it('surfaces masters within a 3-5 min walk from ANY of the client saved places in best_any mode', () => {
      const rankedAny = rankArtistsByAnchors({
        artists: SAMPLE_ARTISTS,
        anchorPoints: [HOME_ANCHOR, CLUB_ANCHOR],
        activeAnchor: HOME_ANCHOR,
        rankingMode: 'best_any',
      });

      const topTwoIds = rankedAny.slice(0, 2).map((r) => r.artist.id);
      expect(topTwoIds).toContain('artist-home-walk');
      expect(topTwoIds).toContain('artist-club-walk');
      expect(rankedAny[2].artist.id).toBe('artist-far');

      const mila = rankedAny.find((r) => r.artist.id === 'artist-club-walk');
      expect(mila!.matchedAnchor.id).toBe('club-1');
      expect(mila!.isIdealWalk).toBe(true);
    });
  });

  describe('SalonRepository up-to-10 client anchors CRUD, bounds validation & transactional outbox', () => {
    it('supports saving up to 10 addresses (Home, Work, Clubs, Cafes), blocks an 11th, preserves at least 1, and records outbox', async () => {
      const store = new Map<string, unknown>();
      const repo = new SalonRepository(new MemoryStorageAdapter(store), { language: 'en' });
      const initial = await repo.ensureSeededAndLoad();
      const seedCount = initial.anchorPoints.length;
      expect(seedCount).toBeGreaterThanOrEqual(1);
      expect(MAX_CLIENT_ANCHORS).toBe(10);

      // Fill up to exactly 10 anchors
      const categories = [
        'club',
        'cafe',
        'gym',
        'studio',
        'custom',
        'cafe',
        'club',
        'work',
      ] as const;
      let fullAnchors = initial.anchorPoints;
      for (let i = 0; fullAnchors.length < MAX_CLIENT_ANCHORS; i++) {
        const res = await repo.addAnchorPointWithOutbox({
          name: `Spot ${i + 1}`,
          label: 'Frequent Place',
          icon: 'Coffee',
          category: categories[i % categories.length],
          address: `Carrer Test ${i + 1}, Barcelona`,
          coordinates: {
            lat: Number((41.39 + i * 0.001).toFixed(5)),
            lng: Number((2.16 + i * 0.001).toFixed(5)),
          },
          placeId: `osm:test_${i}`,
        });
        fullAnchors = res.anchorPoints;
        expect(res.added.origin).toBe('user');
        expect(res.outbox.some((m) => m.action === 'ANCHOR_POINT_ADDED')).toBe(true);
      }

      expect(fullAnchors).toHaveLength(10);

      // Adding an 11th must reject cleanly
      await expect(
        repo.addAnchorPointWithOutbox({
          name: '11th Place',
          label: 'Overflow',
          icon: 'MapPin',
          category: 'custom',
          address: 'Overflow Street 11',
          coordinates: { lat: 41.4, lng: 2.17 },
        })
      ).rejects.toThrow(/10/);

      // Remove down to 1 anchor, verify last-1 protection
      for (let i = fullAnchors.length - 1; i >= 1; i--) {
        const removed = await repo.removeAnchorPointWithOutbox(fullAnchors[i].id);
        expect(removed.outbox.some((m) => m.action === 'ANCHOR_POINT_REMOVED')).toBe(true);
      }

      const reloaded = await repo.ensureSeededAndLoad();
      expect(reloaded.anchorPoints).toHaveLength(1);

      await expect(repo.removeAnchorPointWithOutbox(reloaded.anchorPoints[0].id)).rejects.toThrow(
        /At least one.*address/i
      );
    });

    it('rejects out-of-range geographic coordinates in anchor schema validation', () => {
      const badLat = validateAnchorPointRecord({
        id: 'bad-1',
        name: 'Mars',
        label: 'Custom',
        icon: 'MapPin',
        address: 'Invalid Lat',
        coordinates: { lat: 95, lng: 2.16 },
      });
      expect(badLat.ok).toBe(false);

      const badLng = validateAnchorPointRecord({
        id: 'bad-2',
        name: 'Out of Bounds',
        label: 'Custom',
        icon: 'MapPin',
        address: 'Invalid Lng',
        coordinates: { lat: 41.39, lng: -185 },
      });
      expect(badLng.ok).toBe(false);

      const valid = validateAnchorPointRecord({
        id: 'ok-1',
        name: 'Cafe',
        label: 'Cafe',
        icon: 'Coffee',
        category: 'cafe',
        address: 'Rambla 10',
        coordinates: { lat: 41.39, lng: 2.16 },
        placeId: 'osm:12345',
      });
      expect(valid.ok).toBe(true);
    });
  });

  describe('OpenStreetMap + Leaflet + Nominatim + OSRM architectural guards', () => {
    it('builds Nominatim global search URLs without hard country/bounding locks', () => {
      const biased = new URL(
        buildNominatimSearchUrl({
          query: 'Ginza Tokyo',
          language: 'ru',
          biasLat: 41.39,
          biasLng: 2.16,
        })
      );
      expect(biased.origin + biased.pathname).toBe('https://nominatim.openstreetmap.org/search');
      expect(biased.searchParams.get('format')).toBe('jsonv2');
      expect(biased.searchParams.get('bounded')).toBeNull();
      expect(biased.searchParams.get('countrycodes')).toBeNull();
      expect(biased.searchParams.get('viewbox')).toBeTruthy();
      expect(biased.searchParams.get('accept-language')).toBe('ru,en');
    });

    it('uses zero Google Maps SDK imports, API keys, or quota hacks across map components and shell', () => {
      const mapFiles = [
        path.join(PROJECT_ROOT, 'src', 'components', 'ClientLocationMap.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'maps', 'AnchorMarkersLayer.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'maps', 'MasterMarkersLayer.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'maps', 'PlaceAddressSearch.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'maps', 'WalkingRouteOverlay.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'maps', 'useAutocompleteSuggestions.ts'),
      ];

      const forbiddenPatterns = [
        /@vis\.gl\/react-google-maps/,
        /google\.maps\b/,
        /VITE_GOOGLE_MAPS_API_KEY/,
        /gmp-quota-exceeded/,
        /gm_authFailure/,
        /DEMO_MAP_ID/,
        /routes_api/,
        /internalUsageAttributionIds/,
      ];

      for (const file of mapFiles) {
        const src = fs.readFileSync(file, 'utf8');
        for (const pattern of forbiddenPatterns) {
          expect(src).not.toMatch(pattern);
        }
      }

      const clientMapSrc = fs.readFileSync(mapFiles[0], 'utf8');
      expect(clientMapSrc).toContain("import L from 'leaflet'");
      expect(clientMapSrc).toContain('tile.openstreetmap.org');

      const routeOverlaySrc = fs.readFileSync(mapFiles[4], 'utf8');
      expect(routeOverlaySrc).toContain('router.project-osrm.org/route/v1/foot');

      const mainSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'main.tsx'), 'utf8');
      const appSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.tsx'), 'utf8');
      expect(mainSrc).not.toContain('gmp-quota-exceeded');
      expect(mainSrc).not.toContain('gm_authFailure');
      expect(appSrc).not.toContain('gmp-quota-exceeded');
      expect(appSrc).not.toContain('maps.googleapis.com');
    });
  });
});
