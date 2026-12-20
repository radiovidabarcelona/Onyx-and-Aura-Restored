import React, { useEffect, useState } from 'react';
import L from 'leaflet';
import { Briefcase, Coffee, Dumbbell, Home, MapPin, Music, Sparkles, Trash2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { AnchorCategory, ClientAnchorPoint } from '../../types';

interface AnchorPinProps {
  map: L.Map;
  anchor: ClientAnchorPoint;
  isActive: boolean;
  canDelete: boolean;
  isRu: boolean;
  onSelect: (anchorId: string) => void;
  onRemove: (anchorId: string) => void;
}

export function getAnchorCategoryIcon(category?: AnchorCategory, icon?: string) {
  const key = category || icon?.toLowerCase();
  if (key === 'home') return Home;
  if (key === 'work' || key === 'briefcase') return Briefcase;
  if (key === 'club' || key === 'music') return Music;
  if (key === 'cafe' || key === 'coffee') return Coffee;
  if (key === 'gym' || key === 'dumbbell') return Dumbbell;
  if (key === 'studio' || key === 'sparkles') return Sparkles;
  return MapPin;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createAnchorPinSvg(category?: AnchorCategory, icon?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'w-4 h-4');

  const key = category || icon?.toLowerCase();
  const addPath = (d: string) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  };
  const addRect = (x: string, y: string, width: string, height: string, rx: string) => {
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', x);
    r.setAttribute('y', y);
    r.setAttribute('width', width);
    r.setAttribute('height', height);
    r.setAttribute('rx', rx);
    svg.appendChild(r);
  };
  const addCircle = (cx: string, cy: string, rVal: string) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', cx);
    c.setAttribute('cy', cy);
    c.setAttribute('r', rVal);
    svg.appendChild(c);
  };

  if (key === 'home') {
    addPath('M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8');
    addPath(
      'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
    );
  } else if (key === 'work' || key === 'briefcase') {
    addPath('M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16');
    addRect('2', '6', '20', '14', '2');
  } else if (key === 'club' || key === 'music') {
    addPath('M9 18V5l12-2v13');
    addCircle('6', '18', '3');
    addCircle('18', '16', '3');
  } else if (key === 'cafe' || key === 'coffee') {
    addPath('M10 2v2');
    addPath('M14 2v2');
    addPath(
      'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1'
    );
    addPath('M6 2v2');
  } else if (key === 'gym' || key === 'dumbbell') {
    addPath('M14.4 14.4 9.6 9.6');
    addPath(
      'M18.657 21.485a2 2 0 1 1-2.829-2.828l-1.767 1.768a2 2 0 1 1-2.829-2.829l6.364-6.364a2 2 0 1 1 2.829 2.829l-1.768 1.767a2 2 0 1 1 2.828 2.829z'
    );
    addPath('m21.5 21.5-1.4-1.4');
    addPath('M3.9 3.9 2.5 2.5');
    addPath(
      'M6.404 12.768a2 2 0 1 1-2.829-2.829l1.768-1.767a2 2 0 1 1-2.828-2.829l2.828-2.828a2 2 0 1 1 2.829 2.828l1.767-1.768a2 2 0 1 1 2.829 2.829z'
    );
  } else if (key === 'studio' || key === 'sparkles') {
    addPath(
      'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z'
    );
  } else {
    addPath(
      'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0'
    );
    addCircle('12', '10', '3');
  }

  return svg;
}

function buildAnchorMarkerElement(
  anchor: ClientAnchorPoint,
  isActive: boolean,
  isRu: boolean
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className =
    '-translate-x-1/2 -translate-y-full w-max flex flex-col items-center cursor-pointer group';

  const pill = document.createElement('div');
  pill.className = `px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold shadow-md mb-1 whitespace-nowrap border transition-transform group-hover:scale-105 ${
    isActive
      ? 'bg-emerald-700 text-white border-emerald-600'
      : 'bg-white/95 text-[#1a1816] border-[#d6d0c7]'
  }`;
  pill.textContent = isActive ? `${anchor.name} · ${isRu ? 'ВЫ ЗДЕСЬ' : 'ACTIVE'}` : anchor.name;

  const badge = document.createElement('div');
  badge.className = `w-8 h-8 rounded-full flex items-center justify-center shadow-lg transition-all ${
    isActive
      ? 'bg-emerald-700 text-white ring-3 ring-emerald-200 scale-110'
      : 'bg-[#1a1816] text-white ring-2 ring-white hover:scale-105'
  }`;
  badge.appendChild(createAnchorPinSvg(anchor.category, anchor.icon));

  const pointer = document.createElement('div');
  pointer.className = `w-2 h-2 rotate-45 -mt-1 ${isActive ? 'bg-emerald-700' : 'bg-[#1a1816]'}`;

  wrapper.append(pill, badge, pointer);
  return wrapper;
}

const SingleAnchorMarker: React.FC<AnchorPinProps> = ({
  map,
  anchor,
  isActive,
  canDelete,
  isRu,
  onSelect,
  onRemove,
}) => {
  const [popupEl] = useState<HTMLDivElement>(() => document.createElement('div'));
  const [markerInstance, setMarkerInstance] = useState<L.Marker | null>(null);
  const onSelectRef = React.useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const icon = L.divIcon({
      className: 'nailix-leaflet-div-icon',
      html: buildAnchorMarkerElement(anchor, isActive, isRu),
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      popupAnchor: [0, -56],
    });

    const marker = L.marker([anchor.coordinates.lat, anchor.coordinates.lng], {
      icon,
      zIndexOffset: isActive ? 950 : 500,
      title: `${anchor.name} · ${anchor.address}`,
    });

    marker.bindPopup(popupEl, {
      className: 'nailix-osm-popup',
      maxWidth: 260,
      minWidth: 190,
      closeButton: true,
    });

    marker.on('click', () => {
      onSelectRef.current(anchor.id);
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
    anchor,
    anchor.id,
    anchor.name,
    anchor.address,
    anchor.category,
    anchor.icon,
    anchor.coordinates.lat,
    anchor.coordinates.lng,
    isActive,
    isRu,
  ]);

  const IconComp = getAnchorCategoryIcon(anchor.category, anchor.icon);

  return createPortal(
    <div className="p-1 min-w-[185px] max-w-[235px] text-slate-900 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-xs flex items-center gap-1">
          <IconComp className="w-3.5 h-3.5 text-emerald-700" />
          <span>{anchor.name}</span>
        </span>
        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
          {anchor.label}
        </span>
      </div>
      <p className="text-[11px] text-slate-600 leading-snug">{anchor.address}</p>
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
        {!isActive ? (
          <button
            type="button"
            onClick={() => {
              onSelect(anchor.id);
              markerInstance?.closePopup();
            }}
            className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            {isRu ? 'Искать рядом' : 'Search nearby'}
          </button>
        ) : (
          <span className="text-[10px] font-mono text-emerald-700 font-semibold">
            {isRu ? 'Активная точка' : 'Active anchor'}
          </span>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={() => {
              markerInstance?.closePopup();
              onRemove(anchor.id);
            }}
            className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:text-rose-800 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>{isRu ? 'Удалить' : 'Remove'}</span>
          </button>
        )}
      </div>
    </div>,
    popupEl
  );
};

interface AnchorMarkersLayerProps {
  map: L.Map | null;
  anchors: ClientAnchorPoint[];
  activeAnchorId: string;
  isRu: boolean;
  onSelectAnchor: (anchorId: string) => void;
  onRemoveAnchor: (anchorId: string) => void;
}

export const AnchorMarkersLayer: React.FC<AnchorMarkersLayerProps> = ({
  map,
  anchors,
  activeAnchorId,
  isRu,
  onSelectAnchor,
  onRemoveAnchor,
}) => {
  if (!map) return null;

  return (
    <>
      {anchors.map((anchor) => (
        <SingleAnchorMarker
          key={anchor.id}
          map={map}
          anchor={anchor}
          isActive={anchor.id === activeAnchorId}
          canDelete={anchors.length > 1}
          isRu={isRu}
          onSelect={onSelectAnchor}
          onRemove={onRemoveAnchor}
        />
      ))}
    </>
  );
};
