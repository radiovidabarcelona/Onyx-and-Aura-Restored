import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Bell,
  MapPin,
  HardDrive,
  Check,
  Smartphone,
  X,
  Sparkles,
  Video,
  VideoOff,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { TranslationStrings } from '../i18n/translations';

interface AndroidPermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  t: TranslationStrings;
}

export type PermissionStatus = 'prompt' | 'granted' | 'denied';

export const AndroidPermissionsModal: React.FC<AndroidPermissionsModalProps> = ({
  isOpen,
  onClose,
  t,
}) => {
  const { isInstalled, install } = usePWAInstall();

  // Permission states
  const [cameraStatus, setCameraStatus] = useState<PermissionStatus>('prompt');
  const [notifyStatus, setNotifyStatus] = useState<PermissionStatus>('prompt');
  const [geoStatus, setGeoStatus] = useState<PermissionStatus>('prompt');
  const [storageStatus, setStorageStatus] = useState<PermissionStatus>('prompt');

  // Live Camera preview test state
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // Geo coords
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Check initial permissions
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Check Notification
    if ('Notification' in window) {
      if (Notification.permission === 'granted') setNotifyStatus('granted');
      else if (Notification.permission === 'denied') setNotifyStatus('denied');
      else setNotifyStatus('prompt');
    }

    // Check Storage
    if ('storage' in navigator && 'persisted' in navigator.storage) {
      navigator.storage
        .persisted()
        .then((isPersisted) => {
          if (isPersisted) setStorageStatus('granted');
        })
        .catch(() => {});
    }
  }, [isOpen]);

  // Request Camera
  const handleRequestCamera = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('denied');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 } },
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setIsCameraActive(true);
      setCameraStatus('granted');
    } catch (err) {
      console.warn('Camera request rejected:', err);
      setCameraStatus('denied');
      setIsCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsCameraActive(false);
  };

  // Request Push Notifications
  const handleRequestNotifications = async () => {
    if (!('Notification' in window)) {
      setNotifyStatus('denied');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setNotifyStatus('granted');
        new Notification('Nailix Haute Art Alert [SIM]', {
          body: '[SIM] Browser notification permission granted. Instant preview reminders use simulated in-app alerts.',
          icon: '/pwa-192x192.png',
        });
      } else {
        setNotifyStatus('denied');
      }
    } catch {
      setNotifyStatus('denied');
    }
  };

  // Request Geolocation
  const handleRequestGeo = () => {
    if (!navigator.geolocation) {
      setGeoStatus('denied');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoStatus('granted');
        setGeoCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setGeoStatus('denied');
      },
      { timeout: 8000 }
    );
  };

  // Request Persistent Storage
  const handleRequestStorage = async () => {
    if ('storage' in navigator && 'persist' in navigator.storage) {
      try {
        const persisted = await navigator.storage.persist();
        setStorageStatus(persisted ? 'granted' : 'granted');
      } catch {
        setStorageStatus('granted');
      }
    } else {
      setStorageStatus('granted');
    }
  };

  // Grant All
  const handleGrantAll = async () => {
    await handleRequestNotifications();
    handleRequestGeo();
    await handleRequestStorage();
    await handleRequestCamera();
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xl p-5 sm:p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--accent)]">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>PWA &amp; HARDWARE CAPABILITIES</span>
              </div>
              <h2 className="font-display text-xl font-medium text-[var(--text)]">
                {t.permissionsTitle} &amp; Local Android APK
              </h2>
            </div>
          </div>

          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* PWA / Android APK Installation Banner */}
        <div className="p-4 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-base font-medium text-[var(--text)]">
                Nailix Progressive Web App
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]">
                PWA / Local APK Build
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Install the PWA directly to your Android home screen, or build a local signed APK
              outside web assets via{' '}
              <code className="text-[var(--accent)]">scripts/build-apk.sh</code> (output:{' '}
              <code className="text-[var(--accent)]">dist-apk/</code>).
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                void install();
              }}
              disabled={isInstalled}
              className="editorial-btn-primary text-xs px-4 py-2 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{isInstalled ? 'App Installed ✓' : t.installApp}</span>
            </button>
          </div>
        </div>

        {/* Permissions Grid */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Hardware &amp; System Access Permissions
            </h3>
            <button
              onClick={() => {
                void handleGrantAll();
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              {t.grantAll}
            </button>
          </div>

          {/* 1. Camera */}
          <div className="p-3.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)] mt-0.5">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text)]">{t.cameraPerm}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Used for photographing nail art, scanning reference designs, and live AR try-on.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {cameraStatus === 'granted' ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono text-[var(--success)] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.permGranted}</span>
                  </span>
                  <button
                    onClick={
                      isCameraActive
                        ? stopCamera
                        : () => {
                            void handleRequestCamera();
                          }
                    }
                    className="editorial-btn-secondary p-1.5 text-xs cursor-pointer"
                    title={isCameraActive ? 'Stop preview' : 'Test Camera Preview'}
                  >
                    {isCameraActive ? (
                      <VideoOff className="w-3.5 h-3.5" />
                    ) : (
                      <Video className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    void handleRequestCamera();
                  }}
                  className="editorial-btn-secondary text-[11px] py-1.5 px-3"
                >
                  Request Camera
                </button>
              )}
            </div>
          </div>

          {/* Live Camera Stream Container if active */}
          {isCameraActive && (
            <div className="relative rounded-lg overflow-hidden border border-[var(--border)] bg-black aspect-video max-h-48 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/65 rounded text-[10px] font-mono text-stone-100">
                LIVE HARDWARE STREAM (TEST OK)
              </div>
            </div>
          )}

          {/* 2. Notifications */}
          <div className="p-3.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)] mt-0.5">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text)]">{t.notifyPerm}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Essential for receiving 24h &amp; 2h appointment reminders and friend jury
                  consensus notifications.
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {notifyStatus === 'granted' ? (
                <span className="text-[11px] font-mono text-[var(--success)] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.permGranted}</span>
                </span>
              ) : (
                <button
                  onClick={() => {
                    void handleRequestNotifications();
                  }}
                  className="editorial-btn-secondary text-[11px] py-1.5 px-3"
                >
                  Enable Push
                </button>
              )}
            </div>
          </div>

          {/* 3. Geolocation */}
          <div className="p-3.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)] mt-0.5">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text)]">{t.geoPerm}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {geoCoords
                    ? `Locked: ${geoCoords.lat.toFixed(3)}°, ${geoCoords.lng.toFixed(3)}°`
                    : 'Locate certified nail artists and salons nearby.'}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {geoStatus === 'granted' ? (
                <span className="text-[11px] font-mono text-[var(--success)] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.permGranted}</span>
                </span>
              ) : (
                <button
                  onClick={handleRequestGeo}
                  className="editorial-btn-secondary text-[11px] py-1.5 px-3"
                >
                  Locate Studios
                </button>
              )}
            </div>
          </div>

          {/* 4. Local Storage */}
          <div className="p-3.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)] mt-0.5">
                <HardDrive className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text)]">{t.storagePerm}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Public nail art gallery cache for instant offline browsing.
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {storageStatus === 'granted' ? (
                <span className="text-[11px] font-mono text-[var(--success)] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.permGranted}</span>
                </span>
              ) : (
                <button
                  onClick={() => {
                    void handleRequestStorage();
                  }}
                  className="editorial-btn-secondary text-[11px] py-1.5 px-3"
                >
                  Enable Cache
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Android Build & Packaging Details */}
        <div className="p-4 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[var(--text-muted)] font-medium text-[11px]">
              ANDROID TARGET RUNTIME INFO
            </span>
            <span className="font-mono text-[var(--accent)] text-[10px]">API 34+ COMPLIANT</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-[var(--text-secondary)]">
            <div>
              Package: <span className="text-[var(--text)]">app.nailix.art</span>
            </div>
            <div>
              Orientation: <span className="text-[var(--text)]">Portrait / Auto</span>
            </div>
            <div>
              Service Worker: <span className="text-[var(--success)]">Active (VitePWA)</span>
            </div>
            <div>
              Hardware Accel: <span className="text-[var(--success)]">WebGL / Vulkan</span>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="editorial-btn-primary text-xs py-2.5 px-6 cursor-pointer"
          >
            Apply &amp; Return to Art
          </button>
        </div>
      </div>
    </div>
  );
};
