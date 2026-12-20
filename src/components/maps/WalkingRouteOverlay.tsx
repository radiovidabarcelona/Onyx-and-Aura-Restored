import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { RouteMetricsOverride } from '../../services/geoDistance';
import { GeoLatLng } from './useAutocompleteSuggestions';

interface WalkingRouteOverlayProps {
  map: L.Map | null;
  artistId: string;
  origin: GeoLatLng;
  destination: GeoLatLng;
  fitViewportToken: number;
  onRouteComputed: (artistId: string, metrics: RouteMetricsOverride) => void;
  onRouteStatusChange?: (status: { loading: boolean; error: string | null }) => void;
}

interface CachedOsrmRoute {
  coordinatesLatLng: [number, number][];
  distanceMeters: number;
  durationMillis: number;
}

interface OsrmRouteApiResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: [number, number][];
    };
  }>;
}

// Module-level in-flight deduplication and short-lived route cache across StrictMode remounts
const sharedRouteCache = new Map<string, CachedOsrmRoute>();
const inFlightRouteRequests = new Map<string, Promise<CachedOsrmRoute | null>>();

/**
 * Renders an interactive walking route polyline between the active client anchor
 * and the selected nail master salon using OpenStreetMap's public OSRM foot router.
 * Falls back gracefully to a dashed Haversine line when OSRM is unreachable offline.
 */
export function WalkingRouteOverlay({
  map,
  artistId,
  origin,
  destination,
  fitViewportToken,
  onRouteComputed,
  onRouteStatusChange,
}: WalkingRouteOverlayProps) {
  const polylineRef = useRef<L.Polyline | null>(null);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onStatusRef = useRef(onRouteStatusChange);
  const lastFittedTokenRef = useRef(0);

  onRouteComputedRef.current = onRouteComputed;
  onStatusRef.current = onRouteStatusChange;

  const originLat = origin.lat;
  const originLng = origin.lng;
  const destLat = destination.lat;
  const destLng = destination.lng;

  useEffect(() => {
    if (!map) return;

    let cancelled = false;
    const abortController = new AbortController();

    const clearPolyline = () => {
      if (polylineRef.current) {
        polylineRef.current.remove();
        polylineRef.current = null;
      }
    };

    const renderRoute = (route: CachedOsrmRoute, shouldFit: boolean) => {
      clearPolyline();
      const walkMinutes = Math.max(1, Math.round(route.durationMillis / 60000));
      const color = walkMinutes <= 5 ? '#10b981' : '#06b6d4';

      const polyline = L.polyline(route.coordinatesLatLng, {
        color,
        weight: 5,
        opacity: 0.92,
        lineJoin: 'round',
      }).addTo(map);
      polylineRef.current = polyline;

      if (shouldFit) {
        const bounds = polyline.getBounds();
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [48, 48], maxZoom: 17 });
        }
      }

      onRouteComputedRef.current(artistId, {
        distanceMeters: route.distanceMeters,
        durationMillis: route.durationMillis,
        source: 'osrm_foot',
      });
    };

    const renderFallbackDirectLine = (shouldFit: boolean) => {
      clearPolyline();
      const points: [number, number][] = [
        [originLat, originLng],
        [destLat, destLng],
      ];
      const polyline = L.polyline(points, {
        color: '#06b6d4',
        weight: 4,
        opacity: 0.75,
        dashArray: '8 8',
      }).addTo(map);
      polylineRef.current = polyline;

      if (shouldFit) {
        const bounds = L.latLngBounds(points);
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [48, 48], maxZoom: 17 });
        }
      }
    };

    const cacheKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(
      5
    )},${destLng.toFixed(5)}`;
    const shouldFit = fitViewportToken > lastFittedTokenRef.current;
    if (shouldFit) {
      lastFittedTokenRef.current = fitViewportToken;
    }

    const cached = sharedRouteCache.get(cacheKey);
    if (cached) {
      renderRoute(cached, shouldFit);
      onStatusRef.current?.({ loading: false, error: null });
      return clearPolyline;
    }

    onStatusRef.current?.({ loading: true, error: null });

    let promise = inFlightRouteRequests.get(cacheKey);
    if (!promise) {
      const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${originLng.toFixed(
        6
      )},${originLat.toFixed(6)};${destLng.toFixed(6)},${destLat.toFixed(
        6
      )}?overview=full&geometries=geojson`;

      promise = fetch(osrmUrl, { signal: abortController.signal })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`OSRM HTTP ${res.status}`);
          }
          const data = (await res.json()) as OsrmRouteApiResponse;
          const primary = data.routes?.[0];
          const rawCoords = primary?.geometry?.coordinates;
          if (data.code !== 'Ok' || !primary || !Array.isArray(rawCoords) || rawCoords.length < 2) {
            return null;
          }

          const coordinatesLatLng: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
          const result: CachedOsrmRoute = {
            coordinatesLatLng,
            distanceMeters: Math.round(primary.distance ?? 0),
            durationMillis: Math.round((primary.duration ?? 0) * 1000),
          };

          if (sharedRouteCache.size >= 100) {
            const oldest = sharedRouteCache.keys().next().value;
            if (oldest) sharedRouteCache.delete(oldest);
          }
          sharedRouteCache.set(cacheKey, result);
          return result;
        })
        .finally(() => {
          inFlightRouteRequests.delete(cacheKey);
        });
      inFlightRouteRequests.set(cacheKey, promise);
    }

    promise
      .then((route) => {
        if (cancelled) return;
        onStatusRef.current?.({ loading: false, error: null });
        if (!route) {
          renderFallbackDirectLine(shouldFit);
          return;
        }
        renderRoute(route, shouldFit);
      })
      .catch((err: unknown) => {
        if (abortController.signal.aborted || cancelled) return;
        renderFallbackDirectLine(shouldFit);
        onStatusRef.current?.({
          loading: false,
          error:
            err instanceof Error
              ? err.message
              : 'OSRM walking route unavailable; showing direct line.',
        });
      });

    return () => {
      cancelled = true;
      abortController.abort();
      clearPolyline();
    };
  }, [map, artistId, originLat, originLng, destLat, destLng, fitViewportToken]);

  return null;
}
