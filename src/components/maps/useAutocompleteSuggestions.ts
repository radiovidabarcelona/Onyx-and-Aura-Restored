import { useCallback, useEffect, useRef, useState } from 'react';
import { SupportedLanguage } from '../../i18n/translations';

export interface GeoLatLng {
  lat: number;
  lng: number;
}

export interface SelectedPlaceResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId?: string;
}

export interface NominatimSuggestion {
  placeId: string;
  displayName: string;
  mainText: string;
  secondaryText: string;
  lat: number;
  lng: number;
}

export interface UseAutocompleteSuggestionsReturn {
  suggestions: NominatimSuggestion[];
  isLoading: boolean;
  error: string | null;
  selectSuggestion: (suggestion: NominatimSuggestion) => SelectedPlaceResult;
  resetSession: () => void;
  retry: () => void;
}

interface NominatimApiItem {
  place_id?: number | string;
  osm_type?: string;
  osm_id?: number | string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: {
    road?: string;
    house_number?: string;
    neighbourhood?: string;
    suburb?: string;
    city?: string;
    town?: string;
    village?: string;
    country?: string;
  };
}

/**
 * Pure helper exported for deterministic unit testing of Nominatim geocoding requests.
 * Applies a soft `viewbox` preference (without `bounded=1`) so global addresses remain searchable.
 */
export function buildNominatimSearchUrl(params: {
  query: string;
  language?: SupportedLanguage;
  biasLat?: number;
  biasLng?: number;
  limit?: number;
}): string {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', String(params.limit ?? 6));
  url.searchParams.set('q', params.query.trim());
  url.searchParams.set('accept-language', params.language === 'ru' ? 'ru,en' : 'en');

  const hasBias =
    typeof params.biasLat === 'number' &&
    Number.isFinite(params.biasLat) &&
    typeof params.biasLng === 'number' &&
    Number.isFinite(params.biasLng);

  if (hasBias) {
    const lat = params.biasLat as number;
    const lng = params.biasLng as number;
    const lngDelta = 0.16;
    const latDelta = 0.12;
    url.searchParams.set(
      'viewbox',
      `${(lng - lngDelta).toFixed(4)},${(lat + latDelta).toFixed(4)},${(lng + lngDelta).toFixed(
        4
      )},${(lat - latDelta).toFixed(4)}`
    );
  }

  return url.toString();
}

function mapNominatimItem(item: NominatimApiItem): NominatimSuggestion | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const displayName = (item.display_name || '').trim();
  const roadLine = [item.address?.road, item.address?.house_number]
    .filter(Boolean)
    .join(' ')
    .trim();
  const firstSegment = displayName.split(',')[0]?.trim() || '';
  const mainText = (item.name || '').trim() || roadLine || firstSegment || 'Saved Place';

  const restParts = displayName
    .split(',')
    .slice(1)
    .map((p) => p.trim())
    .filter(Boolean);
  const secondaryText =
    restParts.slice(0, 3).join(', ') ||
    [item.address?.neighbourhood || item.address?.suburb, item.address?.city || item.address?.town]
      .filter(Boolean)
      .join(', ');

  const rawId = item.place_id ?? `${item.osm_type ?? 'osm'}_${item.osm_id ?? `${lat}_${lng}`}`;

  return {
    placeId: `osm:${String(rawId)}`,
    displayName: displayName || mainText,
    mainText,
    secondaryText,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

/**
 * Direct one-shot Nominatim geocoder used on form submit when the user typed an address
 * without picking a suggestion from the autocomplete dropdown.
 */
export async function geocodeNominatimAddress(
  query: string,
  language: SupportedLanguage = 'en',
  biasCenter?: GeoLatLng
): Promise<SelectedPlaceResult | null> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;

  try {
    const url = buildNominatimSearchUrl({
      query: trimmed,
      language,
      biasLat: biasCenter?.lat,
      biasLng: biasCenter?.lng,
      limit: 1,
    });
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload) || payload.length === 0) return null;

    const mapped = mapNominatimItem(payload[0] as NominatimApiItem);
    if (!mapped) return null;

    return {
      name: mapped.mainText,
      address: mapped.displayName,
      lat: mapped.lat,
      lng: mapped.lng,
      placeId: mapped.placeId,
    };
  } catch {
    return null;
  }
}

/**
 * OpenStreetMap Nominatim address search hook with debounce, soft location bias,
 * AbortController cleanup, and error latching.
 */
export function useAutocompleteSuggestions(
  inputString: string,
  locationBiasCenter?: GeoLatLng,
  language: SupportedLanguage = 'en'
): UseAutocompleteSuggestionsReturn {
  const lastFetchedKeyRef = useRef<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [suggestions, setSuggestions] = useState<NominatimSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const biasLat = locationBiasCenter?.lat;
  const biasLng = locationBiasCenter?.lng;

  const resetSession = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
  }, []);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const trimmed = inputString.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      setError(null);
      lastFetchedKeyRef.current = null;
      return;
    }

    const requestKey = `${language}|${trimmed}|${
      typeof biasLat === 'number' ? biasLat.toFixed(4) : ''
    }|${typeof biasLng === 'number' ? biasLng.toFixed(4) : ''}`;
    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    let cancelled = false;
    const abortController = new AbortController();
    setIsLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      const url = buildNominatimSearchUrl({
        query: trimmed,
        language,
        biasLat,
        biasLng,
        limit: 6,
      });

      fetch(url, {
        signal: abortController.signal,
        headers: {
          Accept: 'application/json',
        },
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`Nominatim HTTP ${res.status}`);
          }
          const payload = (await res.json()) as unknown;
          const items = Array.isArray(payload)
            ? payload
                .map((entry) => mapNominatimItem(entry as NominatimApiItem))
                .filter((entry): entry is NominatimSuggestion => entry !== null)
            : [];

          lastFetchedKeyRef.current = requestKey;
          if (cancelled) return;
          setSuggestions(items);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (abortController.signal.aborted || cancelled) return;
          lastFetchedKeyRef.current = requestKey;
          setIsLoading(false);
          setSuggestions([]);
          setError(err instanceof Error ? err.message : 'Unable to reach OpenStreetMap Nominatim.');
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      abortController.abort();
    };
  }, [inputString, biasLat, biasLng, language, retryNonce]);

  const selectSuggestion = useCallback(
    (suggestion: NominatimSuggestion): SelectedPlaceResult => {
      resetSession();
      return {
        name: suggestion.mainText || 'Saved Place',
        address: suggestion.displayName || suggestion.mainText || 'Saved Address',
        lat: suggestion.lat,
        lng: suggestion.lng,
        placeId: suggestion.placeId,
      };
    },
    [resetSession]
  );

  return {
    suggestions,
    isLoading,
    error,
    selectSuggestion,
    resetSession,
    retry,
  };
}
