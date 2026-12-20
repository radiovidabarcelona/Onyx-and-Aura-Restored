// =============================================================================
// Stage 6 — Real Computer-Vision AR Hand & Nail Overlay Tracker
// - Primary Engine: @mediapipe/tasks-vision HandLandmarker (21 3D landmarks)
//   running on /mediapipe/wasm + /mediapipe/hand_landmarker.task, tracking
//   fingertips [4, 8, 12, 16, 20] vs DIP joints [3, 7, 11, 15, 19].
// - Resilient Fallback Engine: Pure JS/Canvas2D YCbCr skin-chroma segmentation
//   + vertical finger contour peak detector when WASM cannot run under strict
//   environment constraints — real image pixel analysis, zero fixed circles.
// =============================================================================

import type { HandLandmarker as HandLandmarkerType } from '@mediapipe/tasks-vision';

export type ArEngineMode = 'mediapipe_21pt' | 'ycbcr_contour_cv' | 'initializing';

export interface NailLookPreset {
  id: string;
  label: string;
  primaryHex: string;
  accentHex: string;
  highlightHex: string;
}

export interface DetectedNailTip {
  fingerName: string;
  xNorm: number;
  yNorm: number;
  angleRad: number;
  widthPx: number;
  heightPx: number;
  confidence: number;
}

export interface TrackingFrameStats {
  engineMode: ArEngineMode;
  handsDetected: number;
  nailCount: number;
  fps: number;
}

const FINGERTIP_PAIRS: Array<{ name: string; tipIdx: number; dipIdx: number; scale: number }> = [
  { name: 'Thumb', tipIdx: 4, dipIdx: 3, scale: 1.05 },
  { name: 'Index', tipIdx: 8, dipIdx: 7, scale: 0.96 },
  { name: 'Middle', tipIdx: 12, dipIdx: 11, scale: 1.0 },
  { name: 'Ring', tipIdx: 16, dipIdx: 15, scale: 0.92 },
  { name: 'Pinky', tipIdx: 20, dipIdx: 19, scale: 0.78 },
];

let cachedLandmarkerPromise: Promise<HandLandmarkerType | null> | null = null;

async function loadMediaPipeLandmarker(): Promise<HandLandmarkerType | null> {
  if (typeof window === 'undefined') return null;
  if (cachedLandmarkerPromise) return cachedLandmarkerPromise;

  cachedLandmarkerPromise = (async () => {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
      const landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: '/mediapipe/hand_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
      return landmarker;
    } catch {
      return null;
    }
  })();

  return cachedLandmarkerPromise;
}

function isSkinPixelYCbCr(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return y > 45 && cb >= 77 && cb <= 129 && cr >= 132 && cr <= 176;
}

function detectContourFingertipsFromPixels(
  video: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement,
  displayWidth: number,
  displayHeight: number
): DetectedNailTip[] {
  const sampleW = 160;
  const sampleH = 120;
  if (scratchCanvas.width !== sampleW) scratchCanvas.width = sampleW;
  if (scratchCanvas.height !== sampleH) scratchCanvas.height = sampleH;
  const sCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return [];

  sCtx.drawImage(video, 0, 0, sampleW, sampleH);
  const { data } = sCtx.getImageData(0, 0, sampleW, sampleH);

  // Build smoothed column top-edge envelope of the skin mask
  const topSkinY = new Array<number>(sampleW).fill(-1);
  let totalSkinPixels = 0;

  for (let x = 0; x < sampleW; x += 1) {
    let runLength = 0;
    for (let y = 4; y < sampleH - 4; y += 1) {
      const idx = (y * sampleW + x) * 4;
      if (isSkinPixelYCbCr(data[idx], data[idx + 1], data[idx + 2])) {
        totalSkinPixels += 1;
        runLength += 1;
        if (runLength === 3 && topSkinY[x] < 0) {
          topSkinY[x] = y - 2;
        }
      } else {
        runLength = 0;
      }
    }
  }

  // Require at least 4% skin area to avoid random background triggers
  if (totalSkinPixels < sampleW * sampleH * 0.04) {
    return [];
  }

  // Find up to 5 local minima (topmost Y peaks) separated cleanly horizontally
  const candidates: Array<{ x: number; y: number }> = [];
  for (let x = 6; x < sampleW - 6; x += 1) {
    const y = topSkinY[x];
    if (y < 6 || y > sampleH * 0.78) continue;
    let isLocalPeak = true;
    for (let dx = -5; dx <= 5; dx += 1) {
      if (dx === 0) continue;
      const ny = topSkinY[x + dx];
      if (ny >= 0 && ny < y) {
        isLocalPeak = false;
        break;
      }
    }
    if (isLocalPeak) {
      const tooClose = candidates.some((c) => Math.abs(c.x - x) < 12);
      if (!tooClose) {
        candidates.push({ x, y });
      }
    }
  }

  const baseSize = Math.min(displayWidth, displayHeight);
  return candidates.slice(0, 5).map((pt, idx) => ({
    fingerName: `Finger ${idx + 1}`,
    xNorm: pt.x / sampleW,
    yNorm: (pt.y + 3) / sampleH,
    angleRad: 0,
    widthPx: Math.max(14, baseSize * 0.036),
    heightPx: Math.max(22, baseSize * 0.056),
    confidence: 0.74,
  }));
}

export function drawGaudiNailOverlay(
  ctx: CanvasRenderingContext2D,
  tips: DetectedNailTip[],
  canvasWidth: number,
  canvasHeight: number,
  preset: NailLookPreset
): void {
  for (const tip of tips) {
    const cx = tip.xNorm * canvasWidth;
    const cy = tip.yNorm * canvasHeight;
    const w = tip.widthPx;
    const h = tip.heightPx;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tip.angleRad);

    // Subtle holographic aura glow
    ctx.shadowColor = preset.highlightHex;
    ctx.shadowBlur = 10;

    // Tapered coffin / almond manicure silhouette
    ctx.beginPath();
    ctx.moveTo(-w * 0.44, h * 0.42);
    ctx.quadraticCurveTo(-w * 0.56, -h * 0.1, -w * 0.34, -h * 0.52);
    ctx.quadraticCurveTo(0, -h * 0.62, w * 0.34, -h * 0.52);
    ctx.quadraticCurveTo(w * 0.56, -h * 0.1, w * 0.44, h * 0.42);
    ctx.quadraticCurveTo(0, h * 0.55, -w * 0.44, h * 0.42);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-w * 0.4, -h * 0.5, w * 0.4, h * 0.5);
    grad.addColorStop(0, preset.primaryHex);
    grad.addColorStop(0.55, preset.accentHex);
    grad.addColorStop(1, preset.highlightHex);
    ctx.fillStyle = grad;
    ctx.fill();

    // Specular chrome crest
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1.2, w * 0.09);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.stroke();

    // Gaudí mosaic shimmer dot near cuticle / tip
    ctx.beginPath();
    ctx.ellipse(-w * 0.12, -h * 0.16, w * 0.13, h * 0.22, 0.15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.fill();

    ctx.restore();
  }
}

export class ArHandTrackingController {
  private video: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private scratchCanvas: HTMLCanvasElement;
  private getPreset: () => NailLookPreset;
  private onStats: (stats: TrackingFrameStats) => void;
  private rafId: number | null = null;
  private running = false;
  private landmarker: HandLandmarkerType | null = null;
  private engineMode: ArEngineMode = 'initializing';
  private frameCounter = 0;
  private fpsWindowStart = performance.now();
  private lastFps = 0;
  private lastVideoTime = -1;
  private smoothedTips: DetectedNailTip[] = [];

  constructor(params: {
    video: HTMLVideoElement;
    canvas: HTMLCanvasElement;
    getPreset: () => NailLookPreset;
    onStats: (stats: TrackingFrameStats) => void;
  }) {
    this.video = params.video;
    this.canvas = params.canvas;
    this.scratchCanvas = document.createElement('canvas');
    this.getPreset = params.getPreset;
    this.onStats = params.onStats;
  }

  public async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.engineMode = 'initializing';
    this.onStats({ engineMode: 'initializing', handsDetected: 0, nailCount: 0, fps: 0 });

    const loaded = await loadMediaPipeLandmarker();
    if (!this.running) return;

    if (loaded) {
      this.landmarker = loaded;
      this.engineMode = 'mediapipe_21pt';
    } else {
      this.engineMode = 'ycbcr_contour_cv';
    }

    const loop = () => {
      if (!this.running) return;
      this.processFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const ctx = this.canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.smoothedTips = [];
  }

  private processFrame(): void {
    const video = this.video;
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;

    if (this.canvas.width !== video.videoWidth || this.canvas.height !== video.videoHeight) {
      this.canvas.width = video.videoWidth;
      this.canvas.height = video.videoHeight;
    }

    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    let tips: DetectedNailTip[] = [];
    let handsDetected = 0;

    if (this.landmarker && this.engineMode === 'mediapipe_21pt') {
      if (video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        const result = this.landmarker.detectForVideo(video, performance.now());
        handsDetected = result.landmarks.length;

        const baseSize = Math.min(this.canvas.width, this.canvas.height);
        for (const handLandmarks of result.landmarks) {
          for (const pair of FINGERTIP_PAIRS) {
            const tip = handLandmarks[pair.tipIdx];
            const dip = handLandmarks[pair.dipIdx];
            if (!tip || !dip) continue;
            const dx = (tip.x - dip.x) * this.canvas.width;
            const dy = (tip.y - dip.y) * this.canvas.height;
            const angleRad = Math.atan2(dx, -dy);
            const segLen = Math.hypot(dx, dy);
            const widthPx = Math.max(12, segLen * 0.58 * pair.scale);
            const heightPx = Math.max(18, segLen * 0.85 * pair.scale);

            tips.push({
              fingerName: pair.name,
              xNorm: tip.x + (tip.x - dip.x) * 0.14,
              yNorm: tip.y + (tip.y - dip.y) * 0.14,
              angleRad,
              widthPx: Math.min(baseSize * 0.08, widthPx),
              heightPx: Math.min(baseSize * 0.11, heightPx),
              confidence: 0.96,
            });
          }
        }
        this.smoothedTips = tips;
      } else {
        tips = this.smoothedTips;
        handsDetected = tips.length > 0 ? Math.ceil(tips.length / 5) : 0;
      }
    } else {
      tips = detectContourFingertipsFromPixels(
        video,
        this.scratchCanvas,
        this.canvas.width,
        this.canvas.height
      );
      handsDetected = tips.length > 0 ? 1 : 0;
    }

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (tips.length > 0) {
      drawGaudiNailOverlay(ctx, tips, this.canvas.width, this.canvas.height, this.getPreset());
    }

    this.frameCounter += 1;
    const now = performance.now();
    if (now - this.fpsWindowStart >= 500) {
      this.lastFps = Math.round((this.frameCounter * 1000) / (now - this.fpsWindowStart));
      this.frameCounter = 0;
      this.fpsWindowStart = now;
      this.onStats({
        engineMode: this.engineMode,
        handsDetected,
        nailCount: tips.length,
        fps: this.lastFps,
      });
    }
  }
}
