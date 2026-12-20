import React, { useEffect, useRef, useState } from 'react';
import {
  Instagram,
  RefreshCw,
  Check,
  Upload,
  Layers,
  ArrowUpRight,
  Link2,
  LogOut,
  PlusCircle,
} from 'lucide-react';
import { Artist, InstagramMediaItem, ServiceCategory } from '../types';
import { InstagramImportPayload } from '../hooks/usePortfolioGallery';
import { SafeImage } from './common/SafeImage';

interface InstagramSyncSectionProps {
  artists: Artist[];
  onImportPost: (post: InstagramImportPayload) => void;
  onPublishStudioLook?: (post: InstagramImportPayload) => Promise<unknown>;
}

const SERVICE_CATEGORIES: ServiceCategory[] = [
  'Sculptural 3D Chrome',
  'Japanese Glass Aura',
  'Russian E-File Precision',
  'Gothic Velvet Cat-Eye',
  'Baroque Gold Leaf Art',
  'Architectural Nail Extension',
];

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Empty image data.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export const InstagramSyncSection: React.FC<InstagramSyncSectionProps> = ({
  artists,
  onImportPost,
  onPublishStudioLook,
}) => {
  const [selectedArtistId, setSelectedArtistId] = useState<string>(() => artists[0]?.id ?? '');
  const selectedArtist = artists.find((a) => a.id === selectedArtistId) ?? artists[0];

  const [igConfigured, setIgConfigured] = useState<boolean>(false);
  const [igConnected, setIgConnected] = useState<boolean>(false);
  const [igUsername, setIgUsername] = useState<string | null>(null);
  const [igRedirectUri, setIgRedirectUri] = useState<string>('');
  const [igMedia, setIgMedia] = useState<InstagramMediaItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isLoadingMedia, setIsLoadingMedia] = useState<boolean>(false);

  // Real Studio Look Uploader state
  const [lookTitle, setLookTitle] = useState<string>('');
  const [lookCategory, setLookCategory] = useState<ServiceCategory>('Sculptural 3D Chrome');
  const [lookPriceUsd, setLookPriceUsd] = useState<number>(175);
  const [lookDuration, setLookDuration] = useState<number>(110);
  const [lookDescription, setLookDescription] = useState<string>('');
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string>('');
  const [isPublishing, setIsPublishing] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshInstagramStatus = async () => {
    try {
      const res = await fetch('/api/auth/instagram/status', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        configured: boolean;
        connected: boolean;
        username?: string | null;
        callbackUrl?: string;
      };
      setIgConfigured(Boolean(data.configured));
      setIgConnected(Boolean(data.connected));
      setIgUsername(data.username ?? null);
      if (data.callbackUrl) setIgRedirectUri(data.callbackUrl);

      if (data.connected) {
        const mediaRes = await fetch('/api/auth/instagram/media', { credentials: 'same-origin' });
        if (mediaRes.ok) {
          const mediaJson = (await mediaRes.json()) as { items?: InstagramMediaItem[] };
          if (Array.isArray(mediaJson.items)) {
            setIgMedia(mediaJson.items);
          }
        }
      }
    } catch {
      // Static/offline mode cleanly degrades
    }
  };

  useEffect(() => {
    void refreshInstagramStatus();
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msgData =
        event.data && typeof event.data === 'object' ? (event.data as { type?: unknown }) : null;
      if (msgData?.type === 'NAILIX_IG_OAUTH_SUCCESS') {
        setStatusMessage('Connected live Instagram account! Fetching latest portfolio media...');
        void refreshInstagramStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  if (!selectedArtist) {
    return null;
  }

  const handleConnectInstagramOAuth = async () => {
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auth/instagram/url', { credentials: 'same-origin' });
      const data = (await res.json()) as {
        authUrl?: string;
        error?: string;
        callbackUrl?: string;
      };
      if (!res.ok || !data.authUrl) {
        if (data.callbackUrl) setIgRedirectUri(data.callbackUrl);
        setStatusMessage(
          data.error ||
            'Instagram OAuth client is not configured yet (set INSTAGRAM_CLIENT_ID & INSTAGRAM_CLIENT_SECRET).'
        );
        return;
      }

      const popup = window.open(data.authUrl, 'nailix_ig_oauth', 'width=600,height=720');
      if (!popup) {
        setStatusMessage(
          'Popup blocked. Please allow popups for this site to sign in with Instagram.'
        );
      }
    } catch {
      setStatusMessage('Unable to initiate Instagram OAuth flow.');
    }
  };

  const handleDisconnectInstagram = async () => {
    await fetch('/api/auth/instagram/logout', {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => undefined);
    setIgConnected(false);
    setIgUsername(null);
    setIgMedia([]);
    setStatusMessage('Disconnected Instagram OAuth session.');
  };

  const handleFetchAndImportLiveMedia = async () => {
    setIsLoadingMedia(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auth/instagram/media', { credentials: 'same-origin' });
      const data = (await res.json()) as { items?: InstagramMediaItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.items)) {
        setStatusMessage(data.error || 'Failed to fetch Instagram media.');
        return;
      }
      setIgMedia(data.items);
      const first = data.items[0];
      if (first) {
        onImportPost({
          title: (first.caption || 'Instagram Look').slice(0, 72),
          artistId: selectedArtist.id,
          artistName: selectedArtist.name,
          artistHandle: igUsername || selectedArtist.handle,
          artistAvatar: selectedArtist.avatar,
          image: first.media_url,
          category: 'Sculptural 3D Chrome',
          priceUSD: 175,
          durationMinutes: 110,
          igPostId: first.id,
          description: first.caption || 'Imported from connected Instagram profile.',
        });
        setStatusMessage(`Imported "${first.caption?.slice(0, 42) || first.id}" to gallery.`);
      }
    } finally {
      setIsLoadingMedia(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      setUploadedPreviewUrl(compressedDataUrl);
      if (!lookTitle) {
        setLookTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to process image file.');
    }
  };

  const handlePublishStudioForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookTitle.trim()) return;
    setIsPublishing(true);
    setStatusMessage(null);

    const payload: InstagramImportPayload = {
      title: lookTitle.trim(),
      artistId: selectedArtist.id,
      artistName: selectedArtist.name,
      artistHandle: selectedArtist.handle,
      artistAvatar: selectedArtist.avatar,
      image: uploadedPreviewUrl || '/assets/images/portfolio_cyber_chrome_1790123880263.jpg',
      category: lookCategory,
      priceUSD: lookPriceUsd,
      durationMinutes: lookDuration,
      description:
        lookDescription.trim() ||
        `Published directly from studio uploader for ${selectedArtist.name}.`,
      igPostId: `studio_${Date.now()}`,
      materials: ['Studio Hard Gel', 'Mineral Chrome Pigment'],
    };

    try {
      if (onPublishStudioLook) {
        await onPublishStudioLook(payload);
      } else {
        onImportPost(payload);
      }
      setLookTitle('');
      setLookDescription('');
      setUploadedPreviewUrl('');
      setStatusMessage(`Published "${payload.title}" to Nailix Server Catalog & Live Gallery!`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to publish look.');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="py-8 bg-[var(--bg)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <div className="text-[11px] font-medium text-[var(--accent)] flex flex-wrap items-center gap-2 mb-1">
              <Instagram className="w-3.5 h-3.5" />
              <span className="uppercase tracking-[0.12em]">
                STUDIO UPLOADER &amp; INSTAGRAM OAUTH 2.0
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-medium rounded-full border ${
                  igConnected
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]'
                }`}
              >
                {igConnected ? `CONNECTED @${igUsername || 'IG'}` : 'STUDIO SERVER UPLOAD ACTIVE'}
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text)] tracking-tight">
              Studio Portfolio Publisher &amp; Instagram Sync
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              Upload new nail art photography straight to the Nailix server catalog (`POST
              /api/portfolio`) or link a live Instagram account via OAuth 2.0 (`/auth/callback`).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {igConnected ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void handleFetchAndImportLiveMedia();
                  }}
                  disabled={isLoadingMedia}
                  className="editorial-btn-primary text-xs py-2 px-4 inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMedia ? 'animate-spin' : ''}`} />
                  <span>Import Latest IG Post</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleDisconnectInstagram();
                  }}
                  className="editorial-btn-secondary text-xs py-2 px-3 inline-flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect IG</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void handleConnectInstagramOAuth();
                }}
                className="editorial-btn-primary text-xs py-2 px-4 inline-flex items-center gap-2"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Connect Instagram OAuth 2.0</span>
              </button>
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-xs font-mono text-[var(--text)]">
            {statusMessage}
          </div>
        )}

        {/* Artist Profile Selector */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface-muted)] rounded-xl border border-[var(--border)] max-w-fit">
          {artists.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setSelectedArtistId(art.id)}
              className={`px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer ${
                selectedArtist.id === art.id
                  ? 'bg-[var(--surface)] text-[var(--text)] font-medium border border-[var(--border)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
              }`}
            >
              {art.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Real Studio Portfolio Uploader Form */}
          <form
            onSubmit={(e) => {
              void handlePublishStudioForm(e);
            }}
            className="lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h3 className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-[var(--accent)]" />
                <span>Publish New Studio Look to Live Gallery</span>
              </h3>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                For {selectedArtist.name}
              </span>
            </div>

            <div>
              <label
                htmlFor="studio-look-title"
                className="block text-xs text-[var(--text-secondary)] mb-1"
              >
                Look Title
              </label>
              <input
                id="studio-look-title"
                type="text"
                required
                value={lookTitle}
                onChange={(e) => setLookTitle(e.target.value)}
                placeholder="e.g. Liquid Silver Byzantine Sculpture"
                className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="studio-look-category"
                  className="block text-xs text-[var(--text-secondary)] mb-1"
                >
                  Category
                </label>
                <select
                  id="studio-look-category"
                  value={lookCategory}
                  onChange={(e) => setLookCategory(e.target.value as ServiceCategory)}
                  className="w-full px-2.5 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:border-[var(--border-strong)]"
                >
                  {SERVICE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="studio-look-price"
                  className="block text-xs text-[var(--text-secondary)] mb-1"
                >
                  Price (USD)
                </label>
                <input
                  id="studio-look-price"
                  type="number"
                  min={20}
                  max={2500}
                  value={lookPriceUsd}
                  onChange={(e) => setLookPriceUsd(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-look-duration"
                  className="block text-xs text-[var(--text-secondary)] mb-1"
                >
                  Duration (min)
                </label>
                <input
                  id="studio-look-duration"
                  type="number"
                  min={30}
                  max={480}
                  value={lookDuration}
                  onChange={(e) => setLookDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] font-mono focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="studio-look-desc"
                className="block text-xs text-[var(--text-secondary)] mb-1"
              >
                Materials &amp; Notes
              </label>
              <textarea
                id="studio-look-desc"
                rows={2}
                value={lookDescription}
                onChange={(e) => setLookDescription(e.target.value)}
                placeholder="Chrome powder, Japanese hard gel builder, sculpted cuticle detail..."
                className="w-full px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-xl text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    void handleFileChange(e);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="editorial-btn-secondary py-1.5 px-3 text-xs inline-flex items-center gap-1.5 shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Select Studio Photo</span>
                </button>
                <span className="text-[11px] text-[var(--text-muted)] truncate">
                  {uploadedPreviewUrl ? 'Compressed & ready to publish' : 'Optional photo upload'}
                </span>
              </div>
              {uploadedPreviewUrl && (
                <img
                  src={uploadedPreviewUrl}
                  alt="Preview"
                  className="w-10 h-10 rounded-lg object-cover border border-[var(--border-strong)] shrink-0"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={isPublishing || !lookTitle.trim()}
              className="w-full editorial-btn-primary py-2.5 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
            >
              {isPublishing ? 'Publishing to Server Catalog...' : 'Publish Look to Live Gallery'}
            </button>
          </form>

          {/* Right: Live Instagram OAuth Status & Media Grid */}
          <div className="lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <h3 className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>
                  {igConnected
                    ? `Live Instagram Media (@${igUsername || selectedArtist.igHandle})`
                    : 'Instagram OAuth 2.0 Integration Status'}
                </span>
              </h3>
              <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                <span>{igConfigured ? 'Client ID Ready' : 'Waiting Env Keys'}</span>
              </span>
            </div>

            {igConnected && igMedia.length > 0 ? (
              <div className="grid grid-cols-3 gap-3">
                {igMedia.slice(0, 6).map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => {
                      onImportPost({
                        title: (post.caption || 'Instagram Look').slice(0, 72),
                        artistId: selectedArtist.id,
                        artistName: selectedArtist.name,
                        artistHandle: igUsername || selectedArtist.handle,
                        artistAvatar: selectedArtist.avatar,
                        image: post.media_url,
                        category: 'Sculptural 3D Chrome',
                        priceUSD: 180,
                        durationMinutes: 110,
                        igPostId: post.id,
                        description: post.caption,
                      });
                    }}
                    className="group relative rounded-xl overflow-hidden border border-[var(--border)] aspect-square text-left cursor-pointer"
                  >
                    <SafeImage
                      src={post.media_url}
                      fallbackSrc="/assets/images/portfolio_cyber_chrome_1790123880263.jpg"
                      alt={post.caption || 'Instagram media'}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-2 text-white text-[10px]">
                      <span className="font-mono">+ Import to Catalog</span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs space-y-2 text-[var(--text-secondary)]">
                  <p className="font-semibold text-[var(--text)]">
                    {igConfigured
                      ? 'Instagram OAuth 2.0 server route is armed.'
                      : 'Meta / Instagram OAuth 2.0 requires app credentials in environment.'}
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    Configure{' '}
                    <code className="font-mono text-[var(--text)] bg-[var(--surface)] px-1 py-0.5 rounded border border-[var(--border)]">
                      INSTAGRAM_CLIENT_ID
                    </code>{' '}
                    and{' '}
                    <code className="font-mono text-[var(--text)] bg-[var(--surface)] px-1 py-0.5 rounded border border-[var(--border)]">
                      INSTAGRAM_CLIENT_SECRET
                    </code>{' '}
                    in your runtime environment and register this callback URI:
                  </p>
                  {igRedirectUri && (
                    <p className="p-2.5 rounded-lg bg-[var(--surface)] font-mono text-[10px] text-emerald-700 dark:text-emerald-300 break-all border border-[var(--border)]">
                      {igRedirectUri}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onImportPost({
                        title: 'Cyberpunk Platinum French Stilettos [SIM]',
                        artistId: selectedArtist.id,
                        artistName: selectedArtist.name,
                        artistHandle: selectedArtist.handle,
                        artistAvatar: selectedArtist.avatar,
                        image: '/assets/images/portfolio_cyber_chrome_1790123880263.jpg',
                        category: 'Sculptural 3D Chrome',
                        priceUSD: 170,
                        durationMinutes: 110,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-mono text-[11px] hover:bg-rose-500/15 cursor-pointer"
                  >
                    [SIM] Try Demo IG Import Preview
                  </button>

                  <a
                    href={`https://instagram.com/${selectedArtist.igHandle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--accent)] hover:underline flex items-center gap-1 font-mono text-[11px]"
                  >
                    <span>@{selectedArtist.igHandle}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
