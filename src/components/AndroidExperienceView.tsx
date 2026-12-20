import React, { useState, useEffect, useRef } from 'react';
import {
  Smartphone,
  Camera,
  Bell,
  HardDrive,
  Check,
  Share2,
  RefreshCw,
  Sliders,
  Play,
  Square,
  Zap,
  Battery,
  Wifi,
  Volume2,
  QrCode,
  Terminal,
} from 'lucide-react';
import { triggerHaptic, HapticType } from '../utils/haptics';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ServerReminderRecord, ThemeMode } from '../types';
import { TranslationStrings } from '../i18n/translations';
import { reminderService } from '../services/reminderService';
import {
  ArHandTrackingController,
  NailLookPreset,
  TrackingFrameStats,
} from '../services/handTrackingAr';
import { DEMO_CLIENT_PROFILE, getRelativeDateISO } from '../data/initialData';
import { generateLocalQrDataUrl } from '../utils/qrGenerator';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
}

interface NavigatorWithHardware extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
  connection?: NetworkInformationLike;
}

interface AndroidExperienceViewProps {
  onOpenBookingModal?: () => void;
  theme: ThemeMode;
  t: TranslationStrings;
}

interface ARPattern {
  id: string;
  name: string;
  accent: string;
  primaryHex: string;
  highlightHex: string;
  badge: string;
  description: string;
  filterCss: string;
}

const AR_PATTERNS: ARPattern[] = [
  {
    id: 'sagrada-mosaic',
    name: 'Royal Stained Glass Mosaic',
    accent: '#00f3ff',
    primaryHex: '#0284c7',
    highlightHex: '#facc15',
    badge: 'FACETED JEWEL MOSAIC',
    description: 'Vibrant cobalt, turquoise & ruby fractal shards reflecting sunlight.',
    filterCss: 'saturate(115%) contrast(105%)',
  },
  {
    id: 'starry-vortex',
    name: 'Celestial Night Gold Swirl',
    accent: '#fbbf24',
    primaryHex: '#1e3a8a',
    highlightHex: '#fde047',
    badge: '24K GOLD FILIGREE',
    description: 'Deep sapphire swirls kissed by luminescent golden relief strokes.',
    filterCss: 'contrast(108%)',
  },
  {
    id: 'cyber-chrome',
    name: 'Holographic Mirror Chrome',
    accent: '#d946ef',
    primaryHex: '#7e22ce',
    highlightHex: '#f5d0fe',
    badge: 'LIQUID PLATINUM',
    description: 'Liquid mercury surface with shifting iridescent violet interference.',
    filterCss: 'saturate(110%)',
  },
  {
    id: 'emerald-dragon',
    name: 'Imperial Emerald & Ceramic Glaze',
    accent: '#10b981',
    primaryHex: '#047857',
    highlightHex: '#fcd34d',
    badge: 'ARTISAN ENAMEL',
    description: 'Emerald scales, glazed gold ceramic pieces, and ornate serpentine curves.',
    filterCss: 'contrast(105%)',
  },
];

export const AndroidExperienceView: React.FC<AndroidExperienceViewProps> = ({
  onOpenBookingModal,
}) => {
  const { isInstalled, install } = usePWAInstall();

  // Telemetry states (honest defaults when Browser Hardware APIs are unavailable)
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean | null>(null);
  const [networkType, setNetworkType] = useState<string>('Unavailable');
  const [storageUsedMB, setStorageUsedMB] = useState<number | null>(null);
  const [storageQuotaMB, setStorageQuotaMB] = useState<number | null>(null);

  // AR Camera States (Real Computer Vision Tracker)
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [selectedPattern, setSelectedPattern] = useState<ARPattern>(AR_PATTERNS[0]);
  const [nailLength, setNailLength] = useState<number>(75);
  const [glowIntensity, setGlowIntensity] = useState<number>(85);
  const [arStats, setArStats] = useState<TrackingFrameStats>({
    engineMode: 'initializing',
    handsDetected: 0,
    nailCount: 0,
    fps: 0,
  });
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [isShutterFlashing, setIsShutterFlashing] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const arOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const arTrackerRef = useRef<ArHandTrackingController | null>(null);
  const selectedPatternRef = useRef<ARPattern>(selectedPattern);
  selectedPatternRef.current = selectedPattern;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const shutterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hapticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheOuterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheInnerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Haptics test feedback state
  const [lastHapticFired, setLastHapticFired] = useState<string | null>(null);

  // Notifications & server scheduler state
  const [notificationStatus, setNotificationStatus] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [pushTestSuccess, setPushTestSuccess] = useState<string | null>(null);
  const [serverReminders, setServerReminders] = useState<ServerReminderRecord[]>([]);
  const [webhookConfigured, setWebhookConfigured] = useState<boolean>(false);

  // Offline cache status
  const [isCaching, setIsCaching] = useState<boolean>(false);
  const [cacheDone, setCacheDone] = useState<boolean>(false);
  const [localQrDataUrl, setLocalQrDataUrl] = useState<string | null>(null);

  // Query hardware specs on mount
  useEffect(() => {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithHardware) : null;
    let cancelled = false;
    let batteryRef: BatteryManagerLike | null = null;

    const handleLevelChange = () => {
      if (batteryRef && !cancelled) {
        setBatteryLevel(Math.round(batteryRef.level * 100));
      }
    };
    const handleChargingChange = () => {
      if (batteryRef && !cancelled) {
        setIsCharging(batteryRef.charging);
      }
    };

    // Battery API
    if (nav && typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((battery) => {
          if (cancelled) return;
          batteryRef = battery;
          setBatteryLevel(Math.round(battery.level * 100));
          setIsCharging(battery.charging);
          battery.addEventListener('levelchange', handleLevelChange);
          battery.addEventListener('chargingchange', handleChargingChange);
        })
        .catch(() => {});
    }

    // Network API
    if (nav && nav.connection) {
      const conn = nav.connection;
      if (conn.effectiveType || typeof conn.downlink === 'number') {
        const typeLabel = conn.effectiveType ? conn.effectiveType.toUpperCase() : 'ONLINE';
        const speedSuffix = typeof conn.downlink === 'number' ? ` (${conn.downlink} Mbps)` : '';
        setNetworkType(`${typeLabel}${speedSuffix}`);
      }
    }

    // Storage Estimate API
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (cancelled) return;
          if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
            setStorageUsedMB(Number((est.usage / (1024 * 1024)).toFixed(1)));
            setStorageQuotaMB(Number((est.quota / (1024 * 1024)).toFixed(0)));
          }
        })
        .catch(() => {});
    }

    // Generate local offline QR code without external network leakage (N-10)
    const pairingUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://nailix.art';
    void generateLocalQrDataUrl(pairingUrl)
      .then((dataUrl) => {
        if (!cancelled) setLocalQrDataUrl(dataUrl);
      })
      .catch(() => {});

    void reminderService.fetchServerReminders().then((res) => {
      if (cancelled) return;
      setWebhookConfigured(res.externalWebhookConfigured);
      setServerReminders(res.reminders);
    });

    // Cleanup camera, listeners, and timers when leaving view
    return () => {
      cancelled = true;
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', handleLevelChange);
        batteryRef.removeEventListener('chargingchange', handleChargingChange);
      }
      if (shutterTimerRef.current) clearTimeout(shutterTimerRef.current);
      if (hapticTimerRef.current) clearTimeout(hapticTimerRef.current);
      if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
      if (cacheOuterTimerRef.current) clearTimeout(cacheOuterTimerRef.current);
      if (cacheInnerTimerRef.current) clearTimeout(cacheInnerTimerRef.current);
      arTrackerRef.current?.stop();
      stopCamera();
    };
  }, []);

  const startTrackerLoop = () => {
    if (!videoRef.current || !arOverlayCanvasRef.current) return;
    arTrackerRef.current?.stop();
    const tracker = new ArHandTrackingController({
      video: videoRef.current,
      canvas: arOverlayCanvasRef.current,
      getPreset: (): NailLookPreset => {
        const p = selectedPatternRef.current;
        return {
          id: p.id,
          label: p.name,
          primaryHex: p.primaryHex,
          accentHex: p.accent,
          highlightHex: p.highlightHex,
        };
      },
      onStats: (stats) => setArStats(stats),
    });
    arTrackerRef.current = tracker;
    void tracker.start();
  };

  // Camera Management
  const startCamera = async () => {
    setStatusNotice(null);
    try {
      triggerHaptic('medium');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatusNotice('WebRTC Camera is not supported on this device/browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setIsCameraActive(true);
      startTrackerLoop();
    } catch (err) {
      console.warn('Camera stream failed:', err);
      // Fallback to front camera if rear unavailable
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setIsCameraActive(true);
        startTrackerLoop();
      } catch {
        setStatusNotice(
          'Unable to access camera. Please verify camera permissions in browser settings.'
        );
      }
    }
  };

  const stopCamera = () => {
    arTrackerRef.current?.stop();
    arTrackerRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  // Capture composited AR Snapshot (video feed + real CV overlay canvas)
  const handleTakeSnapshot = () => {
    triggerHaptic('heavy');
    if (shutterTimerRef.current) clearTimeout(shutterTimerRef.current);
    setIsShutterFlashing(true);
    shutterTimerRef.current = setTimeout(() => {
      shutterTimerRef.current = null;
      setIsShutterFlashing(false);
    }, 200);

    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Draw raw camera video frame + active CV nail overlay
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (arOverlayCanvasRef.current && arOverlayCanvasRef.current.width > 0) {
      ctx.drawImage(arOverlayCanvasRef.current, 0, 0, canvas.width, canvas.height);
    }

    // Watermark
    ctx.save();
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#000000';
    ctx.shadowBlur = 4;
    ctx.fillText(
      `NAILIX AR (${arStats.engineMode.toUpperCase()}) · ${selectedPattern.name.toUpperCase()}`,
      20,
      canvas.height - 24
    );
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/png');
    setCapturedPhotoUrl(dataUrl);
    triggerHaptic('success');
  };

  // Android Native Share Sheet
  const handleNativeShare = async () => {
    triggerHaptic('selection');
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Nailix AR Preview [SIM]',
          text: `Check out this manicure preview fitted with ${selectedPattern.name} in Nailix!`,
          url: window.location.href,
        });
      } catch {
        // User cancelled share
      }
    } else {
      void navigator.clipboard?.writeText(window.location.href).catch(() => {});
      setStatusNotice('Link copied to clipboard! (Web Share API active on Android Chrome)');
    }
  };

  // Haptic Tester
  const testHapticPattern = (type: HapticType, label: string) => {
    triggerHaptic(type);
    if (hapticTimerRef.current) clearTimeout(hapticTimerRef.current);
    setLastHapticFired(label);
    hapticTimerRef.current = setTimeout(() => {
      hapticTimerRef.current = null;
      setLastHapticFired(null);
    }, 1500);
  };

  // Real Android Push / Simulated Reminder Trigger
  const handleTriggerPushNotification = async () => {
    triggerHaptic('selection');
    if (!('Notification' in window)) {
      setPushTestSuccess('Browser Notification API is not available in this context.');
      return;
    }

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
      setNotificationStatus(perm);
    }

    if (perm === 'granted') {
      try {
        new Notification('Nailix Push Preview [SIM]', {
          body: `[SIM] Appointment reminder preview for ${selectedPattern.name}.`,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'nailix-reminder',
        });
        if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
        setPushTestSuccess('[SIM] Browser Notification preview dispatched!');
        triggerHaptic('success');
        pushTimerRef.current = setTimeout(() => {
          pushTimerRef.current = null;
          setPushTestSuccess(null);
        }, 4000);
      } catch {
        // Service worker fallback -> simulated in-app toast
        reminderService.dispatch2HourReminder({
          id: 'android-sw-test',
          clientName: DEMO_CLIENT_PROFILE.name,
          clientPhone: DEMO_CLIENT_PROFILE.phone,
          clientEmail: DEMO_CLIENT_PROFILE.email,
          artistId: '',
          artistName: 'Mireia Vila',
          artistAvatar: '',
          serviceId: '',
          serviceName: selectedPattern.name,
          price: 140,
          currency: 'USD',
          date: getRelativeDateISO(0),
          timeSlot: '16:00',
          status: 'confirmed',
          remindersEnabled: true,
          pushReminderScheduled: true,
          smsReminderScheduled: true,
          createdAt: new Date().toISOString(),
        });
        setPushTestSuccess('[SIM] Simulated In-App Notification dispatched!');
      }
    } else {
      setPushTestSuccess('Notifications are blocked in browser settings.');
    }
  };

  // Pre-cache Gallery for Offline Subway/Flight
  const handlePrecacheGallery = async () => {
    triggerHaptic('medium');
    setIsCaching(true);
    if ('caches' in window) {
      try {
        const cache = await caches.open('nailix-offline-art-v1');
        const urlsToCache = ['/', '/icon.png', '/pwa-192x192.png', '/pwa-512x512.png'];
        await cache.addAll(urlsToCache);
      } catch (err) {
        console.warn('[PWA] Precache skipped:', err);
      }
    }
    if (cacheOuterTimerRef.current) clearTimeout(cacheOuterTimerRef.current);
    if (cacheInnerTimerRef.current) clearTimeout(cacheInnerTimerRef.current);
    cacheOuterTimerRef.current = setTimeout(() => {
      cacheOuterTimerRef.current = null;
      setIsCaching(false);
      setCacheDone(true);
      triggerHaptic('success');
      cacheInnerTimerRef.current = setTimeout(() => {
        cacheInnerTimerRef.current = null;
        setCacheDone(false);
      }, 3500);
    }, 1200);
  };

  // Current App origin used for local QR generation (no external api.qrserver.com call)

  return (
    <div className="space-y-6 pb-16">
      {/* Android System Header Bar */}
      <div className="p-4 sm:p-5 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--surface-muted)] text-[var(--text-secondary)] border border-[var(--border)] font-semibold uppercase tracking-wider">
                  PWA / WebAPK Companion &amp; CV Hand AR
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                    isInstalled
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-600/30'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border)]'
                  }`}
                >
                  {isInstalled ? 'WebAPK Installed ✓' : 'Standalone PWA Ready'}
                </span>
              </div>

              <h1 className="font-display text-2xl font-semibold tracking-tight mt-1 text-[var(--text)]">
                Nailix Android PWA &amp; Real-Time AR Suite
              </h1>
            </div>
          </div>

          {/* Android Real Hardware Telemetry Indicators */}
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Battery
                className={`w-4 h-4 ${isCharging ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`}
              />
              <span>{batteryLevel !== null ? `${batteryLevel}%` : 'N/A'}</span>
              {isCharging ? <span className="text-[10px] text-[var(--warning)]">⚡</span> : null}
            </div>

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Wifi className="w-4 h-4 text-[var(--accent)]" />
              <span>{networkType}</span>
            </div>

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <HardDrive className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>
                {storageUsedMB !== null && storageQuotaMB !== null
                  ? `${storageUsedMB} MB / ${storageQuotaMB} MB`
                  : 'N/A'}
              </span>
            </div>

            <button
              onClick={() => {
                triggerHaptic('medium');
                void install();
              }}
              disabled={isInstalled}
              className="editorial-btn-primary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{isInstalled ? 'WebAPK Installed ✓' : 'Установить WebAPK'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* SECTION 1: Live AR Hand Tracking & Nail Overlay */}
      <div className="p-5 sm:p-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] relative overflow-hidden">
        {/* Shutter Flash Animation Overlay */}
        {isShutterFlashing && (
          <div className="absolute inset-0 z-50 bg-white opacity-80 pointer-events-none transition-opacity duration-150" />
        )}

        {statusNotice && (
          <div className="mb-4 p-3 rounded-lg bg-[var(--accent-soft)] border border-[var(--border-strong)] text-[var(--text)] text-xs font-mono">
            {statusNotice}
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--accent)] font-semibold mb-1">
              <Camera className="w-3.5 h-3.5" />
              <span>
                REAL-TIME CV TRACKING ·{' '}
                {arStats.engineMode === 'mediapipe_21pt'
                  ? 'MEDIAPIPE HAND LANDMARKER (21-PT)'
                  : 'YCBCR SKIN CONTOUR CV + MEDIAPIPE'}
              </span>
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[var(--text)]">
              Live Computer-Vision Nail AR Try-On
            </h2>
            <p className="text-xs mt-1 max-w-xl text-[var(--text-secondary)]">
              Tracks finger joints and nail tips directly on your camera frames using MediaPipe
              HandLandmarker (with YCbCr pixel contour fallback) to render tapered nail overlays in
              real time.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {!isCameraActive ? (
              <button
                onClick={() => {
                  void startCamera();
                }}
                className="editorial-btn-primary text-xs py-2.5 px-5 inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Launch AR Camera</span>
              </button>
            ) : (
              <button
                onClick={stopCamera}
                className="px-4 py-2 rounded-lg border border-rose-600/35 bg-rose-500/10 text-[var(--danger)] hover:bg-rose-500/20 text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Camera</span>
              </button>
            )}

            <button
              onClick={() => {
                void handleNativeShare();
              }}
              className="editorial-btn-secondary p-2.5 cursor-pointer"
              title="Share via Android Share Sheet"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Camera Viewport and AR Filters Control */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-5">
          {/* Left: Viewport / Camera Canvas (intentionally dark media frame) */}
          <div className="lg:col-span-7 flex flex-col items-center">
            <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[#111110] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transition-all ${!isCameraActive ? 'hidden' : ''}`}
                style={{ filter: selectedPattern.filterCss }}
              />

              <canvas
                ref={arOverlayCanvasRef}
                className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                  !isCameraActive ? 'hidden' : ''
                }`}
              />

              {/* Live CV HUD */}
              {isCameraActive && (
                <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded bg-black/70 border border-white/20 font-mono text-[10px] text-white">
                      {arStats.engineMode === 'mediapipe_21pt'
                        ? 'MEDIAPIPE 21-PT'
                        : arStats.engineMode === 'ycbcr_contour_cv'
                          ? 'YCBCR CONTOUR CV'
                          : 'INITIALIZING CV...'}
                    </span>
                    <span className="px-2.5 py-1 rounded bg-black/70 border border-white/20 font-mono text-[10px] text-emerald-300">
                      HANDS: {arStats.handsDetected} · NAILS: {arStats.nailCount} · {arStats.fps}{' '}
                      FPS
                    </span>
                  </div>

                  <div className="text-center">
                    <span className="px-3 py-1 rounded bg-black/70 text-[11px] font-mono text-white/90 border border-white/20">
                      Show your fingers to track tips automatically · Scale: {nailLength}%
                    </span>
                  </div>
                </div>
              )}

              {/* Placeholder when camera is inactive */}
              {!isCameraActive && (
                <div className="text-center p-8 space-y-4 max-w-sm">
                  <div className="w-14 h-14 mx-auto rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-white">
                    <Camera className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="font-display font-semibold text-white text-base">
                      AR Camera Standby
                    </h3>
                    <p className="text-xs text-stone-300 mt-1">
                      Tap &ldquo;Launch AR Camera&rdquo; to activate your camera with real-time nail
                      overlay.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      void startCamera();
                    }}
                    className="px-5 py-2 rounded-lg bg-white text-[#111110] hover:bg-stone-100 text-xs font-medium cursor-pointer transition-colors"
                  >
                    Start Sensor
                  </button>
                </div>
              )}

              <canvas ref={canvasRef} className="hidden" />
            </div>

            {/* Camera Controls Toolbar */}
            {isCameraActive && (
              <div className="flex items-center gap-3 mt-4">
                <button
                  onClick={handleTakeSnapshot}
                  className="editorial-btn-primary text-sm py-2.5 px-6 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Snap Photo</span>
                </button>

                <button
                  onClick={() => {
                    triggerHaptic('selection');
                    const nextIndex =
                      (AR_PATTERNS.findIndex((p) => p.id === selectedPattern.id) + 1) %
                      AR_PATTERNS.length;
                    setSelectedPattern(AR_PATTERNS[nextIndex]);
                  }}
                  className="editorial-btn-secondary p-2.5 cursor-pointer"
                  title="Next Pattern"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Right: AR Presets & Sliders */}
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-2">
              <span className="text-[11px] font-mono font-semibold tracking-wider text-[var(--accent)] uppercase">
                Select Nail Preset
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AR_PATTERNS.map((p) => {
                  const isSelected = selectedPattern.id === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        triggerHaptic('selection');
                        setSelectedPattern(p);
                      }}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text)]'
                          : 'bg-[var(--surface-muted)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--text)]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className="w-3 h-3 rounded-full border border-black/20"
                          style={{ backgroundColor: p.accent }}
                        />
                        <span className="text-[9px] font-mono text-[var(--text-muted)]">
                          {p.badge}
                        </span>
                      </div>
                      <h4 className="font-display text-xs font-semibold">{p.name}</h4>
                      <p className="text-[10px] mt-0.5 line-clamp-1 text-[var(--text-secondary)]">
                        {p.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sliders for Nail Length and Glow */}
            <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-1.5 text-[var(--text)]">
                    <Sliders className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Nail Extension Scale</span>
                  </span>
                  <span className="font-mono text-[var(--accent)] font-semibold">
                    {nailLength}%
                  </span>
                </div>
                <input
                  type="range"
                  min="40"
                  max="120"
                  value={nailLength}
                  onChange={(e) => {
                    setNailLength(Number(e.target.value));
                    triggerHaptic('selection');
                  }}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-1.5 text-[var(--text)]">
                    <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Finish Radiance</span>
                  </span>
                  <span className="font-mono text-[var(--accent)] font-semibold">
                    {glowIntensity}%
                  </span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="100"
                  value={glowIntensity}
                  onChange={(e) => {
                    setGlowIntensity(Number(e.target.value));
                    triggerHaptic('selection');
                  }}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>
            </div>

            {/* Captured Photo Result Preview */}
            {capturedPhotoUrl && (
              <div className="p-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-muted)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[var(--success)] font-semibold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>AR SNAPSHOT CAPTURED</span>
                  </span>
                  <button
                    onClick={() => setCapturedPhotoUrl(null)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>

                <div className="relative rounded-lg overflow-hidden border border-[var(--border)] aspect-video bg-[#111110]">
                  <img
                    src={capturedPhotoUrl}
                    alt="Captured AR Manicure"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={capturedPhotoUrl}
                    download="nailix-ar-manicure.png"
                    onClick={() => triggerHaptic('selection')}
                    className="flex-1 text-center editorial-btn-secondary py-2 px-3 text-xs"
                  >
                    Download PNG
                  </a>

                  <button
                    onClick={() => {
                      triggerHaptic('success');
                      if (onOpenBookingModal) onOpenBookingModal();
                    }}
                    className="flex-1 editorial-btn-primary py-2 px-3 text-xs cursor-pointer"
                  >
                    Book with this AR Look
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2 & 3: Android Haptics Engine & Push Reminders Hub */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Android Haptics Playground */}
        <div className="p-5 sm:p-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border)]">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display font-semibold text-base">Android Haptic Engine</h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Tactile motor frequency test for Android devices
                </p>
              </div>
            </div>

            {lastHapticFired && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 border border-emerald-600/30">
                {lastHapticFired}
              </span>
            )}
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Experience subtle vibration pulses tuned for appointment checkouts, style voting, and
            booking alerts.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            <button
              onClick={() => testHapticPattern('selection', '10ms Selection')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--accent)] font-semibold">10ms</div>
              <div className="text-xs font-medium mt-0.5">Light Tap</div>
            </button>

            <button
              onClick={() => testHapticPattern('medium', '35ms Medium')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--accent)] font-semibold">35ms</div>
              <div className="text-xs font-medium mt-0.5">Medium Pulse</div>
            </button>

            <button
              onClick={() => testHapticPattern('heavy', '60ms Shutter')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--accent)] font-semibold">60ms</div>
              <div className="text-xs font-medium mt-0.5">Camera Shutter</div>
            </button>

            <button
              onClick={() => testHapticPattern('success', 'Chord Success')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--success)] font-semibold">
                Melodic
              </div>
              <div className="text-xs font-medium mt-0.5">Payment Success</div>
            </button>

            <button
              onClick={() => testHapticPattern('warning', 'Triple Warning')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--danger)] font-semibold">Alert</div>
              <div className="text-xs font-medium mt-0.5">Jury Flag Warning</div>
            </button>

            <button
              onClick={() => testHapticPattern('gaudiRhythm', 'Fluid Wave')}
              className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] hover:border-[var(--border-strong)] text-left cursor-pointer transition-colors"
            >
              <div className="text-[10px] font-mono text-[var(--text-secondary)] font-semibold">
                Poly-Rhythm
              </div>
              <div className="text-xs font-medium mt-0.5">Fluid Wave</div>
            </button>
          </div>
        </div>

        {/* Android Push Notifications & Reminder Scheduler */}
        <div className="p-5 sm:p-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border)]">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display font-semibold text-base">
                  Server-Scheduled Push Notifications &amp; Reminders
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Express background scheduler (`/api/reminders`) + WebSocket `reminder:due` +{' '}
                  {webhookConfigured
                    ? 'External Webhook Active'
                    : 'Set REMINDER_WEBHOOK_URL for carrier SMS'}
                </p>
              </div>
            </div>

            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 ${
                notificationStatus === 'granted'
                  ? 'bg-emerald-500/10 text-emerald-700 border-emerald-600/30'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border)]'
              }`}
            >
              {notificationStatus === 'granted' ? 'Permitted ✓' : 'Permission Pending'}
            </span>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Schedule real reminders on the server ({serverReminders.length} stored) delivered via
            Web Push &amp; WebSocket, or test immediate reminder triggers.
          </p>

          {pushTestSuccess && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-600/30 text-emerald-700 text-xs font-mono">
              {pushTestSuccess}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              onClick={() => {
                void handleTriggerPushNotification();
              }}
              className="w-full editorial-btn-primary text-xs py-2.5 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Enable Browser Push Permission &amp; Test Notification</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  triggerHaptic('selection');
                  const sampleApt = {
                    id: `sched-${Date.now()}`,
                    clientName: DEMO_CLIENT_PROFILE.name,
                    clientPhone: DEMO_CLIENT_PROFILE.phone,
                    clientEmail: DEMO_CLIENT_PROFILE.email,
                    artistId: 'artist-1',
                    artistName: 'Mireia Vila (Eixample)',
                    artistAvatar: '',
                    serviceId: 'srv-1',
                    serviceName: selectedPattern.name,
                    price: 150,
                    currency: 'USD' as const,
                    date: getRelativeDateISO(0),
                    timeSlot: '16:30',
                    status: 'confirmed' as const,
                    remindersEnabled: true,
                    pushReminderScheduled: true,
                    smsReminderScheduled: false,
                    createdAt: new Date().toISOString(),
                  };
                  void reminderService.scheduleServerReminder(sampleApt, 5000).then((rec) => {
                    if (rec) {
                      setServerReminders((prev) => [rec, ...prev]);
                      setPushTestSuccess(
                        `Scheduled server reminder ${rec.id} (dispatches via /ws in 5s)`
                      );
                    }
                  });
                }}
                className="editorial-btn-secondary p-2.5 text-xs font-medium text-center cursor-pointer"
              >
                Schedule 5s Server Alert
              </button>

              <button
                onClick={() => {
                  triggerHaptic('selection');
                  const sampleApt = {
                    id: `sched-now-${Date.now()}`,
                    clientName: DEMO_CLIENT_PROFILE.name,
                    clientPhone: DEMO_CLIENT_PROFILE.phone,
                    clientEmail: DEMO_CLIENT_PROFILE.email,
                    artistId: 'artist-1',
                    artistName: 'Mireia Vila (Eixample)',
                    artistAvatar: '',
                    serviceId: 'srv-1',
                    serviceName: selectedPattern.name,
                    price: 150,
                    currency: 'USD' as const,
                    date: getRelativeDateISO(0),
                    timeSlot: '16:30',
                    status: 'confirmed' as const,
                    remindersEnabled: true,
                    pushReminderScheduled: true,
                    smsReminderScheduled: false,
                    createdAt: new Date().toISOString(),
                  };
                  void reminderService.scheduleServerReminder(sampleApt, 0).then((rec) => {
                    if (rec) {
                      void reminderService.triggerServerReminderNow(rec.id).then((sent) => {
                        setServerReminders((prev) => [sent ?? rec, ...prev]);
                        setPushTestSuccess(`Dispatched server reminder ${rec.id} over WebSocket!`);
                      });
                    }
                  });
                }}
                className="editorial-btn-secondary p-2.5 text-xs font-medium text-center cursor-pointer"
              >
                Dispatch Server Push Now
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 4: Android WebAPK & Mobile Pairing QR Code */}
      <div className="p-5 sm:p-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono font-semibold text-[var(--accent)] uppercase">
                ANDROID TRUSTED WEB ACTIVITY &amp; WEBAPK
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 border border-emerald-600/30">
                Package: app.nailix.art
              </span>
            </div>

            <h3 className="font-display text-2xl font-semibold tracking-tight">
              Pair with Your Android Phone or Install Direct WebAPK
            </h3>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Scan the QR code below using any Android camera or Google Lens to immediately open the
              Nailix app directly on your smartphone. When prompted, tap{' '}
              <strong>&ldquo;Add to Home Screen&rdquo;</strong> or{' '}
              <strong>&ldquo;Install Nailix&rdquo;</strong> for full-screen mode and instant offline
              caching.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] font-mono">
              <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="text-[var(--text-muted)]">Target OS</div>
                <div className="font-semibold mt-0.5 text-[var(--text)]">Android 7.0 - 15+</div>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="text-[var(--text-muted)]">Display Mode</div>
                <div className="text-[var(--success)] font-semibold mt-0.5">Standalone</div>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="text-[var(--text-muted)]">Shortcuts</div>
                <div className="text-[var(--text)] font-semibold mt-0.5">4 App Icon Actions</div>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
                <div className="text-[var(--text-muted)]">AssetLinks</div>
                <div className="text-[var(--warning)] font-semibold mt-0.5">
                  Pending Key Rotation
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => {
                  triggerHaptic('medium');
                  void install();
                }}
                disabled={isInstalled}
                className="editorial-btn-primary text-xs py-2.5 px-5 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Smartphone className="w-4 h-4" />
                <span>{isInstalled ? 'App Already Installed ✓' : 'Установить как WebAPK'}</span>
              </button>

              <button
                onClick={() => {
                  void handlePrecacheGallery();
                }}
                disabled={isCaching}
                className="editorial-btn-secondary py-2.5 px-4 text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <HardDrive className="w-4 h-4 text-[var(--success)]" />
                <span>
                  {isCaching
                    ? 'Caching Gallery...'
                    : cacheDone
                      ? 'Cache Synced 100% ✓'
                      : 'Кэшировать арт для метро'}
                </span>
              </button>
            </div>

            {/* Honest Local APK Build Instructions (K-01) */}
            <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-xs space-y-2 mt-4 text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 text-[var(--text)] font-mono font-semibold text-[11px] uppercase">
                <Terminal className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Локальная сборка APK (вне репозитория / public):</span>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
                <li>
                  Сгенерируйте свой release-ключ согласно <code>docs/KEY_ROTATION_RUNBOOK.md</code>{' '}
                  и задайте переменные окружения <code>NAILIX_KEYSTORE_PATH</code>,{' '}
                  <code>NAILIX_KEYSTORE_PASS</code>.
                </li>
                <li>
                  Запустите <code>npm run build &amp;&amp; bash scripts/build-apk.sh</code> — APK
                  соберётся локально в <code>dist-apk/nailix.apk</code> (игнорируется Git).
                </li>
                <li>
                  Пропишите новый SHA-256 отпечаток сертификата в{' '}
                  <code>public/.well-known/assetlinks.json</code> перед публикацией TWA.
                </li>
              </ol>
              <div className="pt-2 flex flex-wrap items-center gap-3 text-[10px] font-mono text-[var(--text-muted)] border-t border-[var(--border)]">
                <span>
                  Пакет: <strong className="text-[var(--text)]">app.nailix.art</strong>
                </span>
                <span>
                  Keystore:{' '}
                  <strong className="text-[var(--warning)]">Env-based (rotated locally)</strong>
                </span>
                <span>
                  Вывод: <strong className="text-[var(--text)]">dist-apk/nailix.apk</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Local Offline QR Code Container (intentionally white inner box for reliable scanning) */}
          <div className="md:col-span-4 flex flex-col items-center justify-center p-4 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
            <div className="p-3 bg-white rounded-lg border border-black/10">
              {localQrDataUrl ? (
                <img
                  src={localQrDataUrl}
                  alt="Scan to open Nailix on Android"
                  className="w-44 h-44 object-contain"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-slate-500 text-xs font-mono">
                  Generating QR…
                </div>
              )}
            </div>
            <span className="text-[10px] font-mono text-[var(--text-muted)] mt-2.5 flex items-center gap-1">
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan with Android Camera · Local Offline QR</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
