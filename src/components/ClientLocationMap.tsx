import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Building2,
  Calendar,
  Check,
  Clock,
  Compass,
  Crosshair,
  Edit3,
  Footprints,
  LocateFixed,
  MapPin,
  MessageSquare,
  Navigation,
  Plus,
  Route,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { createId } from '../domain/ids';
import { formatAppMessage } from '../i18n/messages';
import { SupportedLanguage, TranslationStrings } from '../i18n/translations';
import {
  rankArtistsByAnchors,
  RouteMetricsOverride,
  WALK_IDEAL_MINUTES,
} from '../services/geoDistance';
import { AnchorCategory, Artist, ClientAnchorPoint, MAX_CLIENT_ANCHORS, ThemeMode } from '../types';
import { SafeImage } from './common/SafeImage';
import { AnchorMarkersLayer, getAnchorCategoryIcon } from './maps/AnchorMarkersLayer';
import { MasterMarkersLayer } from './maps/MasterMarkersLayer';
import { PlaceAddressSearch } from './maps/PlaceAddressSearch';
import {
  GeoLatLng,
  geocodeNominatimAddress,
  SelectedPlaceResult,
} from './maps/useAutocompleteSuggestions';
import { WalkingRouteOverlay } from './maps/WalkingRouteOverlay';

interface ClientLocationMapProps {
  artists: Artist[];
  anchorPoints: ClientAnchorPoint[];
  onUpdateAnchorPoint: (point: ClientAnchorPoint) => void;
  onAddAnchorPoint?: (
    point: Omit<ClientAnchorPoint, 'id' | 'origin'> & { id?: string }
  ) => Promise<ClientAnchorPoint | void> | void;
  onRemoveAnchorPoint?: (anchorId: string) => Promise<void> | void;
  onSelectArtistToBook: (artist: Artist) => void;
  onOpenChatWithArtist: (artist: Artist) => void;
  userRole: 'client' | 'master';
  onUpdateMasterSalon?: (
    artistId: string,
    salonName: string,
    salonAddress: string,
    lat: number,
    lng: number
  ) => void;
  theme: ThemeMode;
  language?: SupportedLanguage;
  t: TranslationStrings;
}

interface CategoryPreset {
  category: AnchorCategory;
  nameEn: string;
  nameRu: string;
  labelEn: string;
  labelRu: string;
  icon: string;
}

const ANCHOR_CATEGORY_PRESETS: CategoryPreset[] = [
  {
    category: 'home',
    nameEn: 'Home',
    nameRu: 'Дом',
    labelEn: 'Home',
    labelRu: 'Дом',
    icon: 'Home',
  },
  {
    category: 'work',
    nameEn: 'Work',
    nameRu: 'Работа',
    labelEn: 'Work',
    labelRu: 'Работа',
    icon: 'Briefcase',
  },
  {
    category: 'club',
    nameEn: 'Club',
    nameRu: 'Клуб',
    labelEn: 'Nightlife / Club',
    labelRu: 'Клуб',
    icon: 'Music',
  },
  {
    category: 'cafe',
    nameEn: 'Cafe',
    nameRu: 'Кафе',
    labelEn: 'Cafe / Lounge',
    labelRu: 'Кафе',
    icon: 'Coffee',
  },
  {
    category: 'gym',
    nameEn: 'Gym',
    nameRu: 'Спортзал',
    labelEn: 'Gym / Pilates',
    labelRu: 'Спортзал',
    icon: 'Dumbbell',
  },
  {
    category: 'studio',
    nameEn: 'Studio',
    nameRu: 'Студия',
    labelEn: 'Coworking / Studio',
    labelRu: 'Студия',
    icon: 'Sparkles',
  },
  {
    category: 'custom',
    nameEn: 'Spot',
    nameRu: 'Место',
    labelEn: 'Custom Pin',
    labelRu: 'Другое',
    icon: 'MapPin',
  },
];

const BARCELONA_FALLBACK_CENTER: GeoLatLng = { lat: 41.3948, lng: 2.162 };

function resolveAnchorIconName(category: AnchorCategory): string {
  return ANCHOR_CATEGORY_PRESETS.find((c) => c.category === category)?.icon || 'MapPin';
}

function deriveOfflineFallbackCoords(address: string, base: GeoLatLng): GeoLatLng {
  let hash = 0;
  for (let i = 0; i < address.length; i++) {
    hash = (hash * 31 + address.charCodeAt(i)) | 0;
  }
  const latDelta = ((hash % 21) - 10) * 0.00045 || 0.0012;
  const lngDelta = (((hash >> 5) % 21) - 10) * 0.00055 || -0.0014;
  return {
    lat: Number((base.lat + latDelta).toFixed(6)),
    lng: Number((base.lng + lngDelta).toFixed(6)),
  };
}

export const ClientLocationMap: React.FC<ClientLocationMapProps> = ({
  artists,
  anchorPoints,
  onUpdateAnchorPoint,
  onAddAnchorPoint,
  onRemoveAnchorPoint,
  onSelectArtistToBook,
  onOpenChatWithArtist,
  userRole,
  onUpdateMasterSalon,
  theme,
  language = 'ru',
}) => {
  const isRu = language === 'ru';
  const isDark = theme === 'dark';

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const [leafletMap, setLeafletMap] = useState<L.Map | null>(null);

  const [selectedAnchorId, setSelectedAnchorId] = useState<string>(anchorPoints[0]?.id || 'home');
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [rankingMode, setRankingMode] = useState<'active' | 'best_any'>('active');
  const [mapClickMode, setMapClickMode] = useState<'update_active' | 'add_new'>('update_active');

  // Anchor add/edit drawers
  const [isAddingAnchor, setIsAddingAnchor] = useState(false);
  const [newCategory, setNewCategory] = useState<AnchorCategory>('cafe');
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newCoords, setNewCoords] = useState<GeoLatLng | null>(null);
  const [newPlaceId, setNewPlaceId] = useState<string | undefined>(undefined);
  const [anchorActionFeedback, setAnchorActionFeedback] = useState<string | null>(null);

  const [isEditingAnchor, setIsEditingAnchor] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCategory, setEditCategory] = useState<AnchorCategory>('custom');
  const [editCoords, setEditCoords] = useState<GeoLatLng | null>(null);
  const [editPlaceId, setEditPlaceId] = useState<string | undefined>(undefined);

  // Master salon editor state
  const [isEditingSalon, setIsEditingSalon] = useState(false);
  const [salonMasterId, setSalonMasterId] = useState<string>(artists[0]?.id || 'artist-1');
  const [salonNameInput, setSalonNameInput] = useState<string>(
    artists[0]?.salonName || 'Atelier Vasiliev Couture'
  );
  const [salonAddressInput, setSalonAddressInput] = useState<string>(
    artists[0]?.salonAddress || 'Carrer de Provença 261, Eixample'
  );
  const [salonCoords, setSalonCoords] = useState<GeoLatLng | null>(null);

  // Live OSRM Foot route metrics cache keyed by `${anchorId}:${artistId}`
  const [routeMetricsCache, setRouteMetricsCache] = useState<
    Record<string, Record<string, RouteMetricsOverride>>
  >({});
  const [routeStatus, setRouteStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [fitViewportToken, setFitViewportToken] = useState(0);
  const [panTrigger, setPanTrigger] = useState(0);
  const [isLocating, setIsLocating] = useState(false);
  const [isGeocodingSubmit, setIsGeocodingSubmit] = useState(false);

  const fallbackAnchor: ClientAnchorPoint = useMemo(
    () =>
      anchorPoints[0] ?? {
        id: 'home',
        name: isRu ? 'Дом' : 'Home',
        label: isRu ? 'Дом' : 'Home',
        icon: 'Home',
        category: 'home',
        address: 'Rambla de Catalunya 85, Eixample',
        coordinates: BARCELONA_FALLBACK_CENTER,
      },
    [anchorPoints, isRu]
  );

  const currentAnchor = useMemo(
    () => anchorPoints.find((p) => p.id === selectedAnchorId) || fallbackAnchor,
    [anchorPoints, selectedAnchorId, fallbackAnchor]
  );

  const initialCenterRef = useRef<[number, number]>([
    currentAnchor.coordinates.lat,
    currentAnchor.coordinates.lng,
  ]);

  // Ensure selectedAnchorId stays valid if anchors are removed
  useEffect(() => {
    if (anchorPoints.length > 0 && !anchorPoints.some((p) => p.id === selectedAnchorId)) {
      setSelectedAnchorId(anchorPoints[0].id);
    }
  }, [anchorPoints, selectedAnchorId]);

  const activeAnchorMetrics = routeMetricsCache[currentAnchor.id];

  const rankedArtists = useMemo(
    () =>
      rankArtistsByAnchors({
        artists,
        anchorPoints,
        activeAnchor: currentAnchor,
        rankingMode,
        routeMetricsByArtistId: activeAnchorMetrics,
      }),
    [artists, anchorPoints, currentAnchor, rankingMode, activeAnchorMetrics]
  );

  const activeArtistEntry = useMemo(
    () =>
      rankedArtists.find((item) => item.artist.id === selectedArtistId) || rankedArtists[0] || null,
    [rankedArtists, selectedArtistId]
  );

  const idealWalkMatches = useMemo(
    () => rankedArtists.filter((item) => item.isIdealWalk),
    [rankedArtists]
  );

  // Count how many masters are <= 5 min walk from each anchor pill
  const idealWalkCountByAnchorId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const anchor of anchorPoints) {
      const rankedForAnchor = rankArtistsByAnchors({
        artists,
        anchorPoints: [anchor],
        activeAnchor: anchor,
        rankingMode: 'active',
        routeMetricsByArtistId: routeMetricsCache[anchor.id],
      });
      counts[anchor.id] = rankedForAnchor.filter((r) => r.isIdealWalk).length;
    }
    return counts;
  }, [anchorPoints, artists, routeMetricsCache]);

  const handleSelectAnchor = useCallback((anchorId: string) => {
    setSelectedAnchorId(anchorId);
    setRankingMode('active');
    setPanTrigger((prev) => prev + 1);
  }, []);

  const handleRouteComputed = useCallback(
    (artistId: string, metrics: RouteMetricsOverride) => {
      const anchorKey = currentAnchor.id;
      setRouteMetricsCache((prev) => ({
        ...prev,
        [anchorKey]: {
          ...(prev[anchorKey] || {}),
          [artistId]: metrics,
        },
      }));
    },
    [currentAnchor.id]
  );

  const handleSelectArtist = useCallback((artistId: string, focusRoute = false) => {
    setSelectedArtistId(artistId);
    if (focusRoute) {
      setFitViewportToken((prev) => prev + 1);
    }
  }, []);

  const createAnchorAtCoords = useCallback(
    async (params: {
      category: AnchorCategory;
      name: string;
      address: string;
      lat: number;
      lng: number;
      placeId?: string;
    }) => {
      if (anchorPoints.length >= MAX_CLIENT_ANCHORS) {
        setAnchorActionFeedback(formatAppMessage('app.anchor_limit_reached', {}, language));
        return;
      }

      const preset =
        ANCHOR_CATEGORY_PRESETS.find((c) => c.category === params.category) ??
        ANCHOR_CATEGORY_PRESETS[6];
      const finalName = params.name.trim() || (isRu ? preset.nameRu : preset.nameEn);
      const payload: Omit<ClientAnchorPoint, 'id' | 'origin'> = {
        name: finalName,
        label: isRu ? preset.labelRu : preset.labelEn,
        icon: resolveAnchorIconName(params.category),
        category: params.category,
        address: params.address.trim() || `${params.lat.toFixed(4)}, ${params.lng.toFixed(4)}`,
        coordinates: {
          lat: Number(params.lat.toFixed(6)),
          lng: Number(params.lng.toFixed(6)),
        },
        ...(params.placeId ? { placeId: params.placeId } : {}),
      };

      if (onAddAnchorPoint) {
        const added = await onAddAnchorPoint(payload);
        if (added && 'id' in added) {
          setSelectedAnchorId(added.id);
        }
      } else {
        onUpdateAnchorPoint({ ...payload, id: createId('anchor') });
      }

      setPanTrigger((prev) => prev + 1);
      setMapClickMode('update_active');
      setIsAddingAnchor(false);
      setNewName('');
      setNewAddress('');
      setNewCoords(null);
      setNewPlaceId(undefined);
      setAnchorActionFeedback(null);
    },
    [anchorPoints.length, isRu, language, onAddAnchorPoint, onUpdateAnchorPoint]
  );

  const handleMapClick = useCallback(
    (lat: number, lng: number) => {
      if (mapClickMode === 'add_new' && anchorPoints.length < MAX_CLIENT_ANCHORS) {
        void createAnchorAtCoords({
          category: newCategory,
          name: newName,
          address:
            newAddress.trim() ||
            `${isRu ? 'Точка на карте' : 'Map Pin'} (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          lat,
          lng,
        });
        return;
      }

      const updated: ClientAnchorPoint = {
        ...currentAnchor,
        address: `${isRu ? 'Точка на карте' : 'Selected Pin'} (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        coordinates: {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
        },
      };
      onUpdateAnchorPoint(updated);
      setFitViewportToken((prev) => prev + 1);
    },
    [
      anchorPoints.length,
      createAnchorAtCoords,
      currentAnchor,
      isRu,
      mapClickMode,
      newAddress,
      newCategory,
      newName,
      onUpdateAnchorPoint,
    ]
  );

  const onMapClickRef = useRef(handleMapClick);
  onMapClickRef.current = handleMapClick;

  // Initialize Leaflet + OpenStreetMap tile layer
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: initialCenterRef.current,
      zoom: 15,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      onMapClickRef.current(ev.latlng.lat, ev.latlng.lng);
    });

    setLeafletMap(map);

    return () => {
      map.off();
      map.remove();
      setLeafletMap(null);
    };
  }, []);

  // Pan smoothly to newly selected or updated anchor
  useEffect(() => {
    if (!leafletMap || panTrigger === 0) return;
    leafletMap.panTo([currentAnchor.coordinates.lat, currentAnchor.coordinates.lng], {
      animate: true,
    });
  }, [leafletMap, currentAnchor.coordinates.lat, currentAnchor.coordinates.lng, panTrigger]);

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAnchorActionFeedback(
        isRu ? 'Геолокация не поддерживается в этом браузере.' : 'Geolocation is not supported.'
      );
      return;
    }
    setIsLocating(true);
    setAnchorActionFeedback(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));

        if (isAddingAnchor && anchorPoints.length < MAX_CLIENT_ANCHORS) {
          void createAnchorAtCoords({
            category: newCategory,
            name: newName || (isRu ? 'Сейчас здесь' : 'Current Spot'),
            address: `GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
            lat,
            lng,
          });
        } else {
          onUpdateAnchorPoint({
            ...currentAnchor,
            address: `GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
            coordinates: { lat, lng },
          });
          setPanTrigger((prev) => prev + 1);
        }
      },
      (err) => {
        setIsLocating(false);
        setAnchorActionFeedback(
          err.message ||
            (isRu ? 'Не удалось получить GPS-координаты.' : 'Unable to obtain GPS location.')
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const submitNewAnchorForm = async () => {
    const trimmedAddr = newAddress.trim();
    if (!newCoords && !trimmedAddr) {
      setAnchorActionFeedback(
        isRu
          ? 'Выберите адрес из подсказок OpenStreetMap или нажмите «Клик по карте».'
          : 'Pick an address from OpenStreetMap search or click directly on the map.'
      );
      return;
    }

    let resolvedCoords = newCoords;
    let resolvedPlaceId = newPlaceId;
    let resolvedAddress = trimmedAddr;

    if (!resolvedCoords && trimmedAddr) {
      setIsGeocodingSubmit(true);
      const geocoded = await geocodeNominatimAddress(
        trimmedAddr,
        language,
        currentAnchor.coordinates
      );
      setIsGeocodingSubmit(false);
      if (geocoded) {
        resolvedCoords = { lat: geocoded.lat, lng: geocoded.lng };
        resolvedPlaceId = geocoded.placeId;
        resolvedAddress = geocoded.address;
      } else {
        resolvedCoords = deriveOfflineFallbackCoords(trimmedAddr, currentAnchor.coordinates);
      }
    }

    if (!resolvedCoords) return;

    await createAnchorAtCoords({
      category: newCategory,
      name: newName,
      address: resolvedAddress,
      lat: resolvedCoords.lat,
      lng: resolvedCoords.lng,
      placeId: resolvedPlaceId,
    });
  };

  const submitAnchorEditForm = async () => {
    const trimmed = editAddress.trim();
    if (!trimmed) return;
    const addressChanged = trimmed !== currentAnchor.address;

    let nextCoords = editCoords;
    let nextPlaceId = editPlaceId;
    let nextAddress = trimmed;

    if (addressChanged && !nextCoords) {
      setIsGeocodingSubmit(true);
      const geocoded = await geocodeNominatimAddress(trimmed, language, currentAnchor.coordinates);
      setIsGeocodingSubmit(false);
      if (geocoded) {
        nextCoords = { lat: geocoded.lat, lng: geocoded.lng };
        nextPlaceId = geocoded.placeId;
        nextAddress = geocoded.address;
      } else {
        nextCoords = deriveOfflineFallbackCoords(trimmed, currentAnchor.coordinates);
      }
    }

    const preset =
      ANCHOR_CATEGORY_PRESETS.find((c) => c.category === editCategory) ??
      ANCHOR_CATEGORY_PRESETS[6];

    const updated: ClientAnchorPoint = {
      ...currentAnchor,
      name: editName.trim() || currentAnchor.name,
      category: editCategory,
      icon: resolveAnchorIconName(editCategory),
      label: isRu ? preset.labelRu : preset.labelEn,
      address: nextAddress,
      coordinates: nextCoords ?? currentAnchor.coordinates,
      ...(nextPlaceId ? { placeId: nextPlaceId } : {}),
    };
    onUpdateAnchorPoint(updated);
    setAnchorActionFeedback(null);
    setIsEditingAnchor(false);
    setPanTrigger((prev) => prev + 1);
  };

  const handleRemoveAnchor = (anchorId: string) => {
    if (anchorPoints.length <= 1) {
      setAnchorActionFeedback(formatAppMessage('app.anchor_min_required', {}, language));
      return;
    }
    if (onRemoveAnchorPoint) {
      void onRemoveAnchorPoint(anchorId);
    }
    setAnchorActionFeedback(null);
  };

  const submitMasterSalonForm = async () => {
    const trimmed = salonAddressInput.trim();
    const art = artists.find((a) => a.id === salonMasterId);
    const addrChanged = Boolean(trimmed) && trimmed !== (art?.salonAddress || '');
    const fallback = art?.coordinates ?? BARCELONA_FALLBACK_CENTER;

    let resolved = salonCoords;
    let resolvedAddress = trimmed;
    if (addrChanged && !resolved) {
      setIsGeocodingSubmit(true);
      const geocoded = await geocodeNominatimAddress(trimmed, language, fallback);
      setIsGeocodingSubmit(false);
      if (geocoded) {
        resolved = { lat: geocoded.lat, lng: geocoded.lng };
        resolvedAddress = geocoded.address;
      } else {
        resolved = deriveOfflineFallbackCoords(trimmed, fallback);
      }
    }

    if (onUpdateMasterSalon) {
      const coords = resolved ?? fallback;
      onUpdateMasterSalon(salonMasterId, salonNameInput, resolvedAddress, coords.lat, coords.lng);
    }
    setAnchorActionFeedback(null);
    setIsEditingSalon(false);
  };

  const handlePlacePickForNew = (place: SelectedPlaceResult) => {
    setNewAddress(place.address);
    if (!newName.trim()) {
      setNewName(place.name);
    }
    setNewCoords({ lat: place.lat, lng: place.lng });
    setNewPlaceId(place.placeId);
    setAnchorActionFeedback(null);
  };

  const handlePlacePickForEdit = (place: SelectedPlaceResult) => {
    setEditAddress(place.address);
    setEditCoords({ lat: place.lat, lng: place.lng });
    setEditPlaceId(place.placeId);
  };

  const activeDest = activeArtistEntry?.artist.coordinates;
  const isAddLimitReached = anchorPoints.length >= MAX_CLIENT_ANCHORS;

  return (
    <section className="py-8 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)] section-header-surface">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--accent)] flex items-center gap-2 mb-1.5">
            <Compass className="w-3.5 h-3.5" />
            <span>
              {isRu
                ? 'OPENSTREETMAP · ШАГОВАЯ ДОСТУПНОСТЬ И ЛИЧНЫЕ ТОЧКИ'
                : 'OPENSTREETMAP · WALKABLE ATELIERS & PERSONAL SPOTS'}
            </span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text)]">
            {isRu
              ? 'Мастера в 3–5 минутах пешком от ваших мест'
              : 'Nail Masters Within an Easy 3–5 Min Walk'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
            {isRu
              ? 'Отметьте до 10 привычных адресов — дом, работу, клубы, кафе или спортзал. Интерактивная карта OpenStreetMap покажет ближайшие студии и проложит приятный пеший маршрут.'
              : 'Save up to 10 everyday addresses—Home, Work, Clubs, Cafes, or Studio. OpenStreetMap finds the closest nail salons and builds your walking route.'}
          </p>
        </div>

        {userRole === 'master' && (
          <button
            type="button"
            onClick={() => setIsEditingSalon((v) => !v)}
            className="editorial-btn-primary text-xs py-2 px-4 inline-flex items-center gap-2 self-start md:self-end cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{isRu ? 'Адрес моего салона' : 'Update My Salon Address'}</span>
          </button>
        )}
      </div>

      {/* Quick Walkability Spotlight Banner (3-5 min walk goal) */}
      {idealWalkMatches.length > 0 ? (
        <div className="rounded-xl border border-emerald-600/30 bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[var(--text)]">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-emerald-600/15 text-emerald-700 shrink-0">
              <Footprints className="w-5 h-5" />
            </div>
            <div className="space-y-0.5 text-xs">
              <div className="font-display font-semibold text-sm flex items-center gap-2 flex-wrap">
                <span>
                  {isRu
                    ? `Прогулка ${idealWalkMatches[0].walkMinutes} мин пешком без транспорта`
                    : `${idealWalkMatches[0].walkMinutes}-Min Scenic Walk Nearby`}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-700 text-white font-mono text-[10px] font-semibold">
                  3–5 {isRu ? 'МИН' : 'MIN'}
                </span>
              </div>
              <p className="text-[var(--text-secondary)]">
                {isRu
                  ? `Рекомендуем: ${idealWalkMatches[0].artist.salonName || idealWalkMatches[0].artist.name} (${idealWalkMatches[0].distanceKm} км от точки «${idealWalkMatches[0].matchedAnchor.name}»).`
                  : `Recommended: ${idealWalkMatches[0].artist.salonName || idealWalkMatches[0].artist.name} (${idealWalkMatches[0].distanceKm} km from "${idealWalkMatches[0].matchedAnchor.name}").`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSelectArtist(idealWalkMatches[0].artist.id, true)}
            className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium text-xs inline-flex items-center gap-1.5 self-start sm:self-center cursor-pointer shrink-0 transition-colors"
          >
            <Route className="w-3.5 h-3.5" />
            <span>{isRu ? 'Показать маршрут' : 'Show Walk Route'}</span>
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-xs flex items-center justify-between gap-3 text-[var(--text-secondary)]">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>
              {isRu
                ? `Ближайший мастер от «${currentAnchor.name}» — ${rankedArtists[0]?.walkMinutes ?? '—'} мин пешком. Попробуйте переключить режим «Ко всем местам» или добавьте адрес кафе/клуба рядом.`
                : `Closest salon from "${currentAnchor.name}" is ~${rankedArtists[0]?.walkMinutes ?? '—'} min walk. Switch to "All Saved Places" or add another spot.`}
            </span>
          </div>
        </div>
      )}

      {/* Anchor Points Ribbon (Up to 10 Places: Home, Work, Clubs, Cafes...) */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] font-mono text-[var(--accent)] uppercase tracking-wider flex items-center gap-2">
              <Crosshair className="w-3.5 h-3.5" />
              <span>
                {isRu ? 'Мои локации (дом, работа, клубы, кафе):' : 'My Frequent Places:'}
              </span>
              <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] border border-[var(--border)] text-[var(--text)] font-semibold">
                {anchorPoints.length} / {MAX_CLIENT_ANCHORS}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isRu
                ? `Активная точка: ${currentAnchor.address}`
                : `Active reference: ${currentAnchor.address}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={isLocating}
              className="editorial-btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <LocateFixed className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} />
              <span>{isRu ? 'Моё GPS' : 'Use GPS'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditName(currentAnchor.name);
                setEditAddress(currentAnchor.address);
                setEditCategory(currentAnchor.category ?? 'custom');
                setEditCoords(currentAnchor.coordinates);
                setEditPlaceId(currentAnchor.placeId);
                setIsAddingAnchor(false);
                setIsEditingAnchor((v) => !v);
              }}
              className="editorial-btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{isRu ? 'Изменить' : 'Edit'}</span>
            </button>

            <button
              type="button"
              disabled={isAddLimitReached}
              onClick={() => {
                setIsEditingAnchor(false);
                setIsAddingAnchor((v) => !v);
                setAnchorActionFeedback(null);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                isAddLimitReached
                  ? 'bg-[var(--surface-muted)] text-[var(--text-muted)] border border-[var(--border)] cursor-not-allowed'
                  : 'editorial-btn-primary cursor-pointer'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {isAddLimitReached
                  ? isRu
                    ? `Лимит ${MAX_CLIENT_ANCHORS}/${MAX_CLIENT_ANCHORS}`
                    : `Max ${MAX_CLIENT_ANCHORS}/${MAX_CLIENT_ANCHORS}`
                  : isRu
                    ? 'Добавить адрес'
                    : 'Add Place'}
              </span>
            </button>
          </div>
        </div>

        {/* Saved Anchors Strip */}
        <div className="flex flex-wrap items-center gap-2">
          {anchorPoints.map((point) => {
            const isActive = point.id === currentAnchor.id;
            const IconComp = getAnchorCategoryIcon(point.category, point.icon);
            const idealCount = idealWalkCountByAnchorId[point.id] ?? 0;

            return (
              <div
                key={point.id}
                className={`inline-flex items-center rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-[var(--primary)] text-[var(--primary-fg)] border-[var(--primary)]'
                    : 'bg-[var(--surface-muted)] hover:bg-[var(--accent-soft)] text-[var(--text)] border-[var(--border)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectAnchor(point.id)}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" />
                  <span className="max-w-[140px] truncate">{point.name}</span>
                  {idealCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                        isActive
                          ? 'bg-emerald-600 text-white'
                          : 'bg-emerald-500/15 text-emerald-700'
                      }`}
                      title={
                        isRu
                          ? `Мастеров в ${WALK_IDEAL_MINUTES} мин пешком`
                          : `Masters within ${WALK_IDEAL_MINUTES} min walk`
                      }
                    >
                      {idealCount} · ≤5м
                    </span>
                  )}
                </button>

                {anchorPoints.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAnchor(point.id)}
                    aria-label={isRu ? `Удалить ${point.name}` : `Remove ${point.name}`}
                    className={`pr-2.5 pl-1 py-1.5 text-xs cursor-pointer transition-colors ${
                      isActive
                        ? 'text-[var(--primary-fg)]/75 hover:text-[var(--primary-fg)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--danger)]'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {anchorActionFeedback && (
          <p className="text-xs font-mono text-[var(--warning)] bg-[var(--accent-soft)] border border-[var(--border)] rounded-lg px-3 py-2">
            {anchorActionFeedback}
          </p>
        )}
      </div>

      {/* Add New Place Form (up to 10 spots) */}
      {isAddingAnchor && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitNewAnchorForm();
          }}
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border)]">
            <h4 className="font-display text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              <span>
                {isRu
                  ? `Новый адрес (${anchorPoints.length + 1} из ${MAX_CLIENT_ANCHORS})`
                  : `Add Frequent Place (${anchorPoints.length + 1} of ${MAX_CLIENT_ANCHORS})`}
              </span>
            </h4>
            <button
              type="button"
              onClick={() => {
                setIsAddingAnchor(false);
                setMapClickMode('update_active');
              }}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{isRu ? 'Закрыть' : 'Cancel'}</span>
            </button>
          </div>

          {/* Category Quick Chips */}
          <div className="flex flex-wrap gap-1.5">
            {ANCHOR_CATEGORY_PRESETS.map((preset) => {
              const IconComp = getAnchorCategoryIcon(preset.category, preset.icon);
              const active = newCategory === preset.category;
              return (
                <button
                  key={preset.category}
                  type="button"
                  onClick={() => setNewCategory(preset.category)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--primary-fg)] border-[var(--primary)]'
                      : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <IconComp className="w-3 h-3" />
                  <span>{isRu ? preset.nameRu : preset.nameEn}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
            <div className="md:col-span-4">
              <label htmlFor="new-anchor-name" className="block text-[var(--text-secondary)] mb-1">
                {isRu ? 'Название места' : 'Place Name'}
              </label>
              <input
                id="new-anchor-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  isRu ? 'Напр.: Любимое кафе, Клуб Razzmatazz' : 'e.g. Morning Cafe, Favorite Club'
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="md:col-span-8">
              <label
                htmlFor="new-anchor-search"
                className="block text-[var(--text-secondary)] mb-1"
              >
                {isRu ? 'Поиск адреса (OpenStreetMap Nominatim)' : 'Search Address (OpenStreetMap)'}
              </label>
              <PlaceAddressSearch
                inputId="new-anchor-search"
                value={newAddress}
                onValueChange={(val) => {
                  setNewAddress(val);
                  setNewCoords(null);
                  setNewPlaceId(undefined);
                }}
                onPlaceSelected={handlePlacePickForNew}
                locationBiasCenter={currentAnchor.coordinates}
                placeholder={
                  isRu
                    ? 'Введите улицу, кафе, клуб или район…'
                    : 'Search street, cafe, club, or neighborhood…'
                }
                isDark={isDark}
                isRu={isRu}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                setMapClickMode((prev) => (prev === 'add_new' ? 'update_active' : 'add_new'))
              }
              className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                mapClickMode === 'add_new'
                  ? 'bg-[var(--primary)] text-[var(--primary-fg)] border-[var(--primary)] font-medium'
                  : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>
                {mapClickMode === 'add_new'
                  ? isRu
                    ? 'Режим активен: кликните по карте для добавления'
                    : 'Click on the OpenStreetMap to drop new pin'
                  : isRu
                    ? 'Указать кликом на карте'
                    : 'Drop pin on map instead'}
              </span>
            </button>

            <button
              type="submit"
              disabled={isGeocodingSubmit}
              className="editorial-btn-primary text-xs py-2 px-4 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isRu ? 'Сохранить адрес' : 'Save Place'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Edit Current Anchor Modal Form */}
      {isEditingAnchor && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitAnchorEditForm();
          }}
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border)]">
            <h4 className="font-display text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Edit3 className="w-4 h-4 text-[var(--accent)]" />
              <span>
                {isRu
                  ? `Редактировать локацию: ${currentAnchor.name}`
                  : `Configure Spot: ${currentAnchor.name}`}
              </span>
            </h4>
            <button
              type="button"
              onClick={() => setIsEditingAnchor(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {isRu ? 'Отмена' : 'Cancel'}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ANCHOR_CATEGORY_PRESETS.map((preset) => {
              const IconComp = getAnchorCategoryIcon(preset.category, preset.icon);
              const active = editCategory === preset.category;
              return (
                <button
                  key={preset.category}
                  type="button"
                  onClick={() => setEditCategory(preset.category)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--primary-fg)] border-[var(--primary)]'
                      : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <IconComp className="w-3 h-3" />
                  <span>{isRu ? preset.nameRu : preset.nameEn}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label htmlFor="anchor-spot-name" className="block text-[var(--text-secondary)] mb-1">
                {isRu ? 'Название' : 'Spot Name'}
              </label>
              <input
                id="anchor-spot-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div>
              <label
                htmlFor="anchor-street-address"
                className="block text-[var(--text-secondary)] mb-1"
              >
                {isRu ? 'Адрес (OpenStreetMap)' : 'Street Address (OpenStreetMap)'}
              </label>
              <PlaceAddressSearch
                inputId="anchor-street-address"
                value={editAddress}
                onValueChange={(val) => {
                  setEditAddress(val);
                  setEditCoords(null);
                  setEditPlaceId(undefined);
                }}
                onPlaceSelected={handlePlacePickForEdit}
                locationBiasCenter={currentAnchor.coordinates}
                placeholder="Passeig de Gràcia 45, Eixample"
                isDark={isDark}
                isRu={isRu}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={isGeocodingSubmit}
              className="editorial-btn-primary text-xs py-1.5 px-4 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isRu ? 'Сохранить' : 'Save & Reposition'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Edit Master Salon Address Modal Form */}
      {isEditingSalon && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitMasterSalonForm();
          }}
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border)]">
            <h4 className="font-display text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[var(--accent)]" />
              <span>
                {isRu ? 'Адрес салона мастера' : 'Master Salon Profile & Address Registry'}
              </span>
            </h4>
            <button
              type="button"
              onClick={() => setIsEditingSalon(false)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {isRu ? 'Отмена' : 'Cancel'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label
                htmlFor="salon-master-select"
                className="block text-[var(--text-secondary)] mb-1"
              >
                {isRu ? 'Мастер' : 'Master Account'}
              </label>
              <select
                id="salon-master-select"
                value={salonMasterId}
                onChange={(e) => {
                  setSalonMasterId(e.target.value);
                  const art = artists.find((a) => a.id === e.target.value);
                  if (art) {
                    setSalonNameInput(art.salonName || '');
                    setSalonAddressInput(art.salonAddress || '');
                    setSalonCoords(art.coordinates ?? null);
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
              >
                {artists.map((art) => (
                  <option key={art.id} value={art.id}>
                    {art.name} (@{art.handle})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="salon-name-input" className="block text-[var(--text-secondary)] mb-1">
                {isRu ? 'Название студии' : 'Salon Name'}
              </label>
              <input
                id="salon-name-input"
                type="text"
                value={salonNameInput}
                onChange={(e) => setSalonNameInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div>
              <label
                htmlFor="salon-address-input"
                className="block text-[var(--text-secondary)] mb-1"
              >
                {isRu ? 'Адрес студии (OpenStreetMap)' : 'Salon Street Address (OpenStreetMap)'}
              </label>
              <PlaceAddressSearch
                inputId="salon-address-input"
                value={salonAddressInput}
                onValueChange={(val) => {
                  setSalonAddressInput(val);
                  setSalonCoords(null);
                }}
                onPlaceSelected={(place) => {
                  setSalonAddressInput(place.address);
                  setSalonCoords({ lat: place.lat, lng: place.lng });
                }}
                locationBiasCenter={currentAnchor.coordinates}
                placeholder="Carrer de Provença 261, Eixample"
                isDark={isDark}
                isRu={isRu}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={isGeocodingSubmit}
              className="editorial-btn-primary text-xs py-1.5 px-4 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isRu ? 'Обновить адрес на карте' : 'Publish Salon Address'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Main OpenStreetMap + Walkability Recommendations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive OpenStreetMap (7 Cols) */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
              <Navigation className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                {mapClickMode === 'add_new'
                  ? isRu
                    ? 'Кликните на карту, чтобы добавить новый адрес'
                    : 'Click anywhere on map to add new anchor'
                  : isRu
                    ? `OpenStreetMap · Клик перемещает точку «${currentAnchor.name}»`
                    : `OpenStreetMap · Click to reposition "${currentAnchor.name}"`}
              </span>
            </span>
            {routeStatus.loading && (
              <span className="text-[11px] font-mono text-emerald-700">
                {isRu ? 'Строим пеший маршрут…' : 'Calculating walking route…'}
              </span>
            )}
            {routeStatus.error && (
              <span className="text-[11px] font-mono text-[var(--warning)]">
                {routeStatus.error}
              </span>
            )}
          </div>

          <div className="relative w-full h-[440px] sm:h-[520px] rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)]">
            <div
              ref={mapContainerRef}
              className={`w-full h-full z-0 ${isDark ? 'nailix-osm-dark' : ''}`}
            />

            <AnchorMarkersLayer
              map={leafletMap}
              anchors={anchorPoints}
              activeAnchorId={currentAnchor.id}
              isRu={isRu}
              onSelectAnchor={handleSelectAnchor}
              onRemoveAnchor={handleRemoveAnchor}
            />

            <MasterMarkersLayer
              map={leafletMap}
              rankedArtists={rankedArtists}
              selectedArtistId={selectedArtistId}
              isRu={isRu}
              onSelectArtist={handleSelectArtist}
              onBookArtist={onSelectArtistToBook}
              onChatArtist={onOpenChatWithArtist}
            />

            {activeArtistEntry && activeDest && (
              <WalkingRouteOverlay
                map={leafletMap}
                artistId={activeArtistEntry.artist.id}
                origin={currentAnchor.coordinates}
                destination={activeDest}
                fitViewportToken={fitViewportToken}
                onRouteComputed={handleRouteComputed}
                onRouteStatusChange={setRouteStatus}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
            <span>
              {isRu
                ? 'Зелёный маркер — 3–5 мин пешком · Кликните по маркеру мастера для деталей и записи.'
                : 'Emerald pin = 3-5 min walk · Click any salon marker for route & instant booking.'}
            </span>
            <span>
              {activeArtistEntry?.metricSource === 'osrm_foot'
                ? isRu
                  ? 'Маршрут: OpenStreetMap OSRM (пешком)'
                  : 'Route: OpenStreetMap OSRM (Walking)'
                : isRu
                  ? 'Оценка по координатам'
                  : 'Coordinate walk estimate'}
            </span>
          </div>
        </div>

        {/* Proximity Sorted List of Salons (5 Cols) */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase text-[var(--accent)] font-semibold">
              {rankingMode === 'best_any'
                ? isRu
                  ? `Рядом с любым из ${anchorPoints.length} мест`
                  : `Near Any of Your ${anchorPoints.length} Places`
                : isRu
                  ? `Рядом с «${currentAnchor.name}» (${rankedArtists.length})`
                  : `Closest to "${currentAnchor.name}" (${rankedArtists.length})`}
            </span>

            <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5 bg-[var(--surface-muted)] text-[11px]">
              <button
                type="button"
                onClick={() => setRankingMode('active')}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                  rankingMode === 'active'
                    ? 'bg-[var(--primary)] text-[var(--primary-fg)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {isRu ? 'От выбранной' : 'Active Spot'}
              </button>
              <button
                type="button"
                onClick={() => setRankingMode('best_any')}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                  rankingMode === 'best_any'
                    ? 'bg-emerald-700 text-white font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                }`}
              >
                {isRu ? 'Ко всем 10 местам' : 'All My Places'}
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {rankedArtists.map((item, index) => {
              const {
                artist,
                distanceKm,
                walkMinutes,
                isIdealWalk,
                matchedAnchor,
                bestSavedAnchor,
                metricSource,
              } = item;
              const isSelected =
                artist.id === (activeArtistEntry?.artist.id ?? rankedArtists[0]?.artist.id);
              const isClosest = index === 0;

              return (
                <div
                  key={artist.id}
                  className={`rounded-xl border p-4 transition-colors bg-[var(--surface)] ${
                    isSelected
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                      : isIdealWalk
                        ? 'border-emerald-600/40'
                        : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectArtist(artist.id, true)}
                    className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <SafeImage
                        src={artist.avatar}
                        fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                        alt={artist.name}
                        className="w-11 h-11 rounded-lg object-cover border border-[var(--border)] shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="font-display text-sm font-semibold text-[var(--text)] truncate">
                            {artist.name}
                          </h4>
                          {isIdealWalk && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[9px] font-semibold font-mono">
                              {isRu ? '3–5 МИН ПЕШКОМ' : '3–5M WALK'}
                            </span>
                          )}
                          {!isIdealWalk && isClosest && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[9px] font-semibold font-mono">
                              {isRu ? 'БЛИЖАЙШИЙ' : 'CLOSEST'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[var(--accent)] truncate">
                          {artist.salonName || 'Private Nail Atelier'}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5 truncate">
                          <MapPin className="w-3 h-3 text-[var(--accent)] shrink-0" />
                          <span className="truncate">{artist.salonAddress || artist.location}</span>
                        </p>
                      </div>
                    </div>

                    {/* Proximity & Walk Time */}
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono text-xs font-semibold ${
                          isIdealWalk ? 'text-emerald-700' : 'text-[var(--text)]'
                        }`}
                      >
                        {walkMinutes} {isRu ? 'мин' : 'min'}
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                        {distanceKm} km
                      </div>
                      <div className="text-[9px] text-[var(--text-muted)] font-mono">
                        {metricSource === 'osrm_foot'
                          ? 'OSRM Foot'
                          : `${isRu ? 'от' : 'from'} ${matchedAnchor.name}`}
                      </div>
                    </div>
                  </button>

                  {/* Cross-anchor tip when a different saved spot is closer */}
                  {rankingMode === 'active' &&
                    bestSavedAnchor.anchor.id !== currentAnchor.id &&
                    bestSavedAnchor.isIdealWalk && (
                      <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-600/25 text-[11px] text-emerald-700 flex items-center justify-between gap-2">
                        <span>
                          {isRu
                            ? `Всего ${bestSavedAnchor.walkMinutes} мин пешком от «${bestSavedAnchor.anchor.name}»`
                            : `Only ${bestSavedAnchor.walkMinutes} min walk from "${bestSavedAnchor.anchor.name}"`}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectAnchor(bestSavedAnchor.anchor.id)}
                          className="underline font-semibold cursor-pointer"
                        >
                          {isRu ? 'Переключить' : 'Switch'}
                        </button>
                      </div>
                    )}

                  {/* Working Hours, Rating & Quick Actions */}
                  <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-3 text-[11px]">
                      <span className="flex items-center gap-1 text-[var(--accent)] font-semibold">
                        <Star className="w-3 h-3 fill-current" />
                        <span>{artist.rating}</span>
                      </span>
                      <span className="flex items-center gap-1 text-[var(--text-muted)] font-mono">
                        <Clock className="w-3 h-3" />
                        <span>{artist.workingHours || '10:00 - 20:00'}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectArtist(artist.id, true)}
                        className="editorial-btn-secondary p-1.5 cursor-pointer"
                        title={isRu ? 'Пеший маршрут' : 'Walking route'}
                      >
                        <Route className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenChatWithArtist(artist)}
                        className="editorial-btn-secondary p-1.5 cursor-pointer"
                        title={isRu ? 'Чат с мастером' : 'Chat & Consult'}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectArtistToBook(artist)}
                        className="editorial-btn-primary text-xs py-1 px-3 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Calendar className="w-3 h-3" />
                        <span>{isRu ? 'Запись' : 'Book'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
