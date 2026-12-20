import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Calendar, MessageSquare, Navigation, Star } from 'lucide-react';
import { createPortal } from 'react-dom';
import { RankedArtistProximity } from '../../services/geoDistance';
import { Artist } from '../../types';
import { SafeImage } from '../common/SafeImage';

const FALLBACK_AVATAR = '/assets/images/avatar_master_artist_1790123890131.jpg';
const SVG_NS = 'http://www.w3.org/2000/svg';

function createSmallIconSvg(kind: 'footprints' | 'star'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', kind === 'star' ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'w-2.5 h-2.5 shrink-0');

  const paths =
    kind === 'star'
      ? [
          'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z',
        ]
      : [
          'M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z',
          'M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z',
        ];

  paths.forEach((d) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  });
  return svg;
}

function buildMasterMarkerElement(params: {
  artist: Artist;
  walkMinutes: number;
  distanceKm: number;
  isSelected: boolean;
  isIdealWalk: boolean;
  isClosest: boolean;
  isRu: boolean;
}): HTMLElement {
  const { artist, walkMinutes, distanceKm, isSelected, isIdealWalk, isClosest, isRu } = params;

  const wrapper = document.createElement('div');
  wrapper.className =
    '-translate-x-1/2 -translate-y-full w-max flex flex-col items-center cursor-pointer transition-transform hover:scale-110';

  const walkBadge = document.createElement('div');
  walkBadge.className = `px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold shadow-md mb-1 whitespace-nowrap border flex items-center gap-1 ${
    isSelected
      ? 'bg-[#1a1816] text-white border-[#1a1816]'
      : isIdealWalk
        ? 'bg-emerald-700 text-white border-emerald-600'
        : isClosest
          ? 'bg-[#9a5b4a] text-white border-[#874c3c]'
          : 'bg-white/95 text-[#1a1816] border-[#d6d0c7]'
  }`;
  walkBadge.appendChild(createSmallIconSvg('footprints'));
  const walkSpan = document.createElement('span');
  walkSpan.textContent = `${walkMinutes} ${isRu ? 'мин' : 'm'} · ${distanceKm} km`;
  walkBadge.appendChild(walkSpan);

  const avatarWrap = document.createElement('div');
  avatarWrap.className = 'relative';

  const img = document.createElement('img');
  img.src = artist.avatar || FALLBACK_AVATAR;
  img.alt = artist.name;
  img.referrerPolicy = 'no-referrer';
  img.className = `w-10 h-10 rounded-full object-cover shadow-lg transition-all ${
    isSelected
      ? 'ring-3 ring-[#1a1816]'
      : isIdealWalk
        ? 'ring-2 ring-emerald-600'
        : isClosest
          ? 'ring-2 ring-[#9a5b4a]'
          : 'ring-2 ring-white'
  }`;
  img.addEventListener(
    'error',
    () => {
      if (!img.src.endsWith(FALLBACK_AVATAR)) {
        img.src = FALLBACK_AVATAR;
      }
    },
    { once: true }
  );

  const starBadge = document.createElement('div');
  starBadge.className =
    'absolute -bottom-1 -right-1 p-0.5 rounded-full bg-[#9a5b4a] text-white shadow-sm';
  starBadge.appendChild(createSmallIconSvg('star'));

  avatarWrap.append(img, starBadge);

  const label = document.createElement('span');
  label.className =
    'text-[10px] font-medium text-white bg-[#1a1816]/90 px-1.5 py-0.5 rounded-md mt-0.5 truncate max-w-[110px]';
  label.textContent = artist.salonName?.split(' ')[0] || artist.name.split(' ')[0];

  wrapper.append(walkBadge, avatarWrap, label);
  return wrapper;
}

interface SingleMasterMarkerProps {
  map: L.Map;
  item: RankedArtistProximity;
  isSelected: boolean;
  isClosest: boolean;
  zIndexOffset: number;
  isRu: boolean;
  onSelectArtist: (artistId: string, focusRoute?: boolean) => void;
  onBookArtist: (artist: Artist) => void;
  onChatArtist: (artist: Artist) => void;
}

const SingleMasterMarker: React.FC<SingleMasterMarkerProps> = ({
  map,
  item,
  isSelected,
  isClosest,
  zIndexOffset,
  isRu,
  onSelectArtist,
  onBookArtist,
  onChatArtist,
}) => {
  const { artist, walkMinutes, distanceKm, isIdealWalk, matchedAnchor, metricSource } = item;
  const coords = artist.coordinates ?? { lat: 41.395, lng: 2.162 };

  const [popupEl] = useState<HTMLDivElement>(() => document.createElement('div'));
  const [markerInstance, setMarkerInstance] = useState<L.Marker | null>(null);
  const onSelectRef = useRef(onSelectArtist);
  onSelectRef.current = onSelectArtist;

  useEffect(() => {
    const icon = L.divIcon({
      className: 'nailix-leaflet-div-icon',
      html: buildMasterMarkerElement({
        artist,
        walkMinutes,
        distanceKm,
        isSelected,
        isIdealWalk,
        isClosest,
        isRu,
      }),
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      popupAnchor: [0, -78],
    });

    const marker = L.marker([coords.lat, coords.lng], {
      icon,
      zIndexOffset,
      title: `${artist.salonName || artist.name} (${walkMinutes} min walk)`,
    });

    marker.bindPopup(popupEl, {
      className: 'nailix-osm-popup',
      maxWidth: 270,
      minWidth: 215,
      closeButton: true,
    });

    marker.on('click', () => {
      onSelectRef.current(artist.id, true);
    });

    marker.addTo(map);
    setMarkerInstance(marker);

    return () => {
      marker.remove();
      setMarkerInstance(null);
    };
  }, [
    map,
    popupEl,
    artist,
    coords.lat,
    coords.lng,
    walkMinutes,
    distanceKm,
    isSelected,
    isIdealWalk,
    isClosest,
    zIndexOffset,
    isRu,
  ]);

  return createPortal(
    <div className="p-1 min-w-[215px] max-w-[255px] text-slate-900 space-y-2">
      <div className="flex items-center gap-2.5">
        <SafeImage
          src={artist.avatar}
          fallbackSrc={FALLBACK_AVATAR}
          alt={artist.name}
          className="w-10 h-10 rounded-lg object-cover shrink-0"
        />
        <div className="min-w-0">
          <div className="font-bold text-xs truncate">{artist.name}</div>
          <div className="text-[11px] font-medium text-amber-700 truncate">
            {artist.salonName || 'Private Nail Atelier'}
          </div>
          <div className="text-[10px] text-slate-500 flex items-center gap-1">
            <Star className="w-3 h-3 text-amber-500 fill-current" />
            <span>{artist.rating}</span>
            <span>·</span>
            <span>{artist.workingHours || '10:00 - 20:00'}</span>
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-600 leading-snug">
        {artist.salonAddress || artist.location}
      </div>

      <div
        className={`rounded-md px-2 py-1 text-[11px] font-mono font-semibold flex items-center justify-between ${
          isIdealWalk ? 'bg-emerald-100 text-emerald-900' : 'bg-sky-50 text-sky-900'
        }`}
      >
        <span>
          {walkMinutes} {isRu ? 'мин пешком' : 'min walk'} ({distanceKm} km)
        </span>
        <span className="text-[9px] uppercase">
          {metricSource === 'osrm_foot' ? 'OSRM Foot' : matchedAnchor.name}
        </span>
      </div>

      <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200">
        <button
          type="button"
          onClick={() => {
            onSelectArtist(artist.id, true);
            markerInstance?.closePopup();
          }}
          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold cursor-pointer"
        >
          <Navigation className="w-3 h-3" />
          <span>{isRu ? 'Маршрут' : 'Walk'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            markerInstance?.closePopup();
            onChatArtist(artist);
          }}
          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] cursor-pointer"
          title={isRu ? 'Написать мастеру' : 'Chat'}
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            markerInstance?.closePopup();
            onBookArtist(artist);
          }}
          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold cursor-pointer"
        >
          <Calendar className="w-3 h-3" />
          <span>{isRu ? 'Запись' : 'Book'}</span>
        </button>
      </div>
    </div>,
    popupEl
  );
};

interface MasterMarkersLayerProps {
  map: L.Map | null;
  rankedArtists: RankedArtistProximity[];
  selectedArtistId: string | null;
  isRu: boolean;
  onSelectArtist: (artistId: string, focusRoute?: boolean) => void;
  onBookArtist: (artist: Artist) => void;
  onChatArtist: (artist: Artist) => void;
}

const Z_INDEX_SELECTED = 1000;
const Z_INDEX_IDEAL_WALK = 800;

export const MasterMarkersLayer: React.FC<MasterMarkersLayerProps> = ({
  map,
  rankedArtists,
  selectedArtistId,
  isRu,
  onSelectArtist,
  onBookArtist,
  onChatArtist,
}) => {
  if (!map) return null;

  const byLat = [...rankedArtists].sort(
    (a, b) => (b.artist.coordinates?.lat ?? 0) - (a.artist.coordinates?.lat ?? 0)
  );
  const closestId = rankedArtists[0]?.artist.id;

  return (
    <>
      {byLat.map((item, idx) => {
        const isSelected = item.artist.id === (selectedArtistId || closestId);
        const isClosest = item.artist.id === closestId;
        let zIndexOffset = idx + 10;
        if (item.isIdealWalk) zIndexOffset = Z_INDEX_IDEAL_WALK + idx;
        if (isSelected) zIndexOffset = Z_INDEX_SELECTED;

        return (
          <SingleMasterMarker
            key={item.artist.id}
            map={map}
            item={item}
            isSelected={isSelected}
            isClosest={isClosest}
            zIndexOffset={zIndexOffset}
            isRu={isRu}
            onSelectArtist={onSelectArtist}
            onBookArtist={onBookArtist}
            onChatArtist={onChatArtist}
          />
        );
      })}
    </>
  );
};
