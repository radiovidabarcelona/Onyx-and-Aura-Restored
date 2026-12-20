import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import {
  GeoLatLng,
  NominatimSuggestion,
  SelectedPlaceResult,
  useAutocompleteSuggestions,
} from './useAutocompleteSuggestions';

interface PlaceAddressSearchProps {
  inputId: string;
  value: string;
  onValueChange: (next: string) => void;
  onPlaceSelected: (place: SelectedPlaceResult) => void;
  locationBiasCenter?: GeoLatLng;
  placeholder: string;
  isDark: boolean;
  isRu: boolean;
}

/**
 * Address autocomplete field backed by OpenStreetMap Nominatim geocoding.
 */
export const PlaceAddressSearch: React.FC<PlaceAddressSearchProps> = ({
  inputId,
  value,
  onValueChange,
  onPlaceSelected,
  locationBiasCenter,
  placeholder,
  isRu,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const { suggestions, isLoading, error, selectSuggestion } = useAutocompleteSuggestions(
    value,
    locationBiasCenter,
    isRu ? 'ru' : 'en'
  );

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [suggestions]);

  useEffect(() => {
    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
    };
  }, []);

  const handlePick = (suggestion: NominatimSuggestion) => {
    const details = selectSuggestion(suggestion);
    setDropdownOpen(false);
    setHighlightedIndex(-1);
    onValueChange(details.address);
    onPlaceSelected(details);
  };

  const isListboxVisible = dropdownOpen && suggestions.length > 0;
  const activeOptionId =
    isListboxVisible && highlightedIndex >= 0 && highlightedIndex < suggestions.length
      ? `${listboxId}-opt-${highlightedIndex}`
      : undefined;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setDropdownOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    if (!isListboxVisible) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
      e.preventDefault();
      handlePick(suggestions[highlightedIndex]);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-[var(--accent)] absolute left-3 pointer-events-none" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isListboxVisible}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          value={value}
          onChange={(e) => {
            onValueChange(e.target.value);
            setDropdownOpen(true);
          }}
          onFocus={() => setDropdownOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full pl-9 pr-8 py-2 rounded-xl text-xs border bg-[var(--surface-muted)] border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
        />
        {isLoading && (
          <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin absolute right-2.5" />
        )}
      </div>

      {error && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 font-mono">{error}</p>
      )}

      {isListboxVisible && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 mt-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] shadow-xl max-h-56 overflow-y-auto z-50"
        >
          {suggestions.map((suggestion, idx) => {
            const isHighlighted = idx === highlightedIndex;
            const optionId = `${listboxId}-opt-${idx}`;

            return (
              <li
                key={suggestion.placeId || idx}
                id={optionId}
                role="option"
                aria-selected={isHighlighted}
                className="border-b last:border-b-0 border-[var(--border)]"
              >
                <button
                  type="button"
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handlePick(suggestion)}
                  className={`w-full text-left px-3 py-2 text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                    isHighlighted ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{suggestion.mainText}</div>
                    {suggestion.secondaryText && (
                      <div className="text-[11px] truncate text-[var(--text-muted)]">
                        {suggestion.secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
          <li className="px-3 py-1 text-[10px] font-mono text-[var(--text-muted)] text-right">
            {isRu ? 'OpenStreetMap · Nominatim' : 'Powered by OpenStreetMap'}
          </li>
        </ul>
      )}
    </div>
  );
};
