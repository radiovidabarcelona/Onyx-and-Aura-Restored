import React, { useEffect } from 'react';
import {
  X,
  Heart,
  Bookmark,
  ShieldCheck,
  Clock,
  DollarSign,
  Calendar,
  Instagram,
  Layers,
} from 'lucide-react';
import { PortfolioItem } from '../types';
import { SafeImage } from './common/SafeImage';

interface LightboxModalProps {
  item: PortfolioItem | null;
  onClose: () => void;
  onBookThisLook: (item: PortfolioItem) => void;
  onLikeToggle: (itemId: string) => void;
  isLiked: boolean;
  onSaveToggle: (itemId: string) => void;
  isSaved: boolean;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  item,
  onClose,
  onBookThisLook,
  onLikeToggle,
  isLiked,
  onSaveToggle,
  isSaved,
}) => {
  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/55 backdrop-blur-sm cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lightbox-modal-title"
        className="relative z-10 w-full max-w-4xl bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden shadow-xl max-h-[92vh] flex flex-col md:flex-row text-[var(--text)]"
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-20 p-2 rounded-full bg-[var(--surface)]/90 border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Media Side */}
        <div className="md:w-3/5 bg-[#111110] flex items-center justify-center relative min-h-[280px] md:min-h-[480px]">
          <SafeImage
            src={item.image}
            fallbackSrc="/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg"
            alt={item.title}
            className="w-full h-full max-h-[70vh] md:max-h-[85vh] object-contain"
            referrerPolicy="no-referrer"
          />

          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-stone-200 bg-black/65 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-white/10">
            <span className="font-mono text-[10px] truncate max-w-[200px]">
              Ref Hash: {item.contentHash.slice(0, 16)}...
            </span>
            <span className="text-stone-200 flex items-center gap-1 text-[10px] font-mono">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Demo Hash [SIM]</span>
            </span>
          </div>
        </div>

        {/* Details Side */}
        <div className="md:w-2/5 p-6 flex flex-col justify-between overflow-y-auto max-h-[50vh] md:max-h-[85vh] bg-[var(--surface)]">
          <div className="space-y-5">
            {/* Master Artist Header */}
            <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-3">
                <SafeImage
                  src={item.artistAvatar}
                  fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                  alt={item.artistName}
                  className="w-10 h-10 rounded-full object-cover border border-[var(--border)]"
                  referrerPolicy="no-referrer"
                />
                <div>
                  <h4 className="text-sm font-medium text-[var(--text)]">{item.artistName}</h4>
                  <p className="text-xs text-[var(--text-muted)]">@{item.artistHandle}</p>
                </div>
              </div>

              {item.igPostId && (
                <div className="flex items-center gap-1 text-[11px] text-[var(--accent)] font-mono">
                  <Instagram className="w-3.5 h-3.5" />
                  <span>IG</span>
                </div>
              )}
            </div>

            {/* Title & Metadata */}
            <div>
              <div className="text-[11px] text-[var(--text-muted)] font-mono mb-1">
                <span>{item.category}</span>
                <span className="mx-2" aria-hidden="true">
                  ·
                </span>
                <span>{item.date}</span>
              </div>
              <h2
                id="lightbox-modal-title"
                className="font-display text-2xl font-medium text-[var(--text)] text-balance leading-snug"
              >
                {item.title}
              </h2>
            </div>

            {/* Description */}
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {item.description}
            </p>

            {/* Materials Used */}
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Materials & Formulation</span>
              </p>
              <ul className="text-xs text-[var(--text-secondary)] space-y-1 pl-1">
                {item.materials.map((mat, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <span className="w-1 h-1 rounded-full bg-[var(--accent)]" />
                    <span>{mat}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Duration & Price specs */}
            <div className="grid grid-cols-2 gap-3 py-3 border-y border-[var(--border)] text-xs">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <Clock className="w-4 h-4 text-[var(--accent)]" />
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Duration</p>
                  <p className="font-medium text-[var(--text)] tabular-nums">
                    {item.durationMinutes} minutes
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <DollarSign className="w-4 h-4 text-[var(--success)]" />
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Base Session</p>
                  <p className="font-mono font-medium text-[var(--text)] tabular-nums">
                    ${item.priceUSD} USD
                  </p>
                </div>
              </div>
            </div>

            {/* Social Interactions */}
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-1">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => onLikeToggle(item.id)}
                  className={`flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isLiked ? 'text-[var(--accent)]' : 'hover:text-[var(--text)]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                  <span className="font-mono tabular-nums">{item.likes + (isLiked ? 1 : 0)}</span>
                </button>

                <button
                  onClick={() => onSaveToggle(item.id)}
                  className={`flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isSaved ? 'text-[var(--accent)]' : 'hover:text-[var(--text)]'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                  <span className="font-mono tabular-nums">{item.saves + (isSaved ? 1 : 0)}</span>
                </button>
              </div>

              {item.igLikes && (
                <div className="text-xs text-[var(--text-muted)]">
                  <span className="font-mono tabular-nums">{item.igLikes.toLocaleString()}</span> IG
                </div>
              )}
            </div>
          </div>

          {/* Action Button */}
          <div className="pt-6">
            <button
              onClick={() => {
                onClose();
                onBookThisLook(item);
              }}
              className="w-full editorial-btn-primary py-3 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              <Calendar className="w-4 h-4" />
              <span>Book This Look with {item.artistName.split(' ')[0]}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
