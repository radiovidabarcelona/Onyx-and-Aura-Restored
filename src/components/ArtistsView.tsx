import React from 'react';
import { Star, MapPin } from 'lucide-react';
import { Artist } from '../types';
import { SupportedLanguage } from '../i18n/translations';
import { getEditorialLabels } from '../i18n/uiLabels';
import { SafeImage } from './common/SafeImage';

interface ArtistsViewProps {
  artists: Artist[];
  onSelectArtistToBook: (artist: Artist) => void;
  onOpenChatWithArtist: (artist: Artist) => void;
  currentLanguage: SupportedLanguage;
}

export const ArtistsView: React.FC<ArtistsViewProps> = ({
  artists,
  onSelectArtistToBook,
  onOpenChatWithArtist,
  currentLanguage,
}) => {
  const labels = getEditorialLabels(currentLanguage);

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
      <header className="space-y-2 pb-6 border-b border-[var(--border)] section-header-surface">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[var(--text)]">
          {labels.artistsTitle}
        </h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-xl">{labels.artistsSubtitle}</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {artists.map((artist) => {
          const minPrice =
            artist.services.length > 0 ? Math.min(...artist.services.map((s) => s.priceUSD)) : null;

          return (
            <article
              key={artist.id}
              className="editorial-surface p-6 flex flex-col justify-between gap-6"
            >
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <SafeImage
                    src={artist.avatar}
                    fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                    alt={artist.name}
                    className="w-16 h-16 rounded-full object-cover bg-[var(--surface-muted)] shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-2xl font-semibold text-[var(--text)] leading-tight truncate">
                      {artist.name}
                    </h2>
                    <p className="text-xs text-[var(--text-muted)] flex items-center gap-1 mt-1 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{artist.location}</span>
                    </p>
                  </div>
                </div>

                <p className="text-sm text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                  {artist.bio}
                </p>

                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] font-mono">
                  <span className="inline-flex items-center gap-1 text-[var(--text)] font-medium">
                    <Star className="w-3.5 h-3.5 fill-[var(--accent)] text-[var(--accent)]" />
                    {artist.rating.toFixed(1)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {artist.totalReviews} {labels.artistsReviews}
                  </span>
                  {minPrice !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {labels.catalogFrom} ${minPrice}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--border)] flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onSelectArtistToBook(artist)}
                  className="editorial-btn-primary text-xs py-2.5 px-4 flex-1"
                >
                  {labels.artistsBook}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChatWithArtist(artist)}
                  className="editorial-btn-secondary text-xs py-2.5 px-4"
                >
                  {labels.artistsChat}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
