import type { BackgroundClip, BackgroundConfig } from "../shared/types";
import {
  computeBackgroundImageRect,
  computeRotatedBackdropSize,
  computeVignetteAlpha,
  normalizeBackgroundConfig,
} from "../shared/backgroundConfig";
import { evaluateBackgroundAtTime } from "../shared/backgroundTimeline";
import { parseHexRgb } from "../shared/colorUtils";

export type BgImageSource = HTMLImageElement | ImageBitmap | null;

function getBgImageDims(img: BgImageSource): { width: number; height: number } {
  if (!img) return { width: 0, height: 0 };
  if ("naturalWidth" in img) {
    return { width: img.naturalWidth, height: img.naturalHeight };
  }
  return { width: img.width, height: img.height };
}

interface TargetCanvasCache {
  baseCanvas: HTMLCanvasElement;
  effectCanvas: HTMLCanvasElement | null;
  pixelCanvas: HTMLCanvasElement | null;
  mosaicCanvas: HTMLCanvasElement | null;
  quadScratchCanvas: HTMLCanvasElement | null;
  lastImg: BgImageSource;
  baseKey: string;
  effectKey: string;
  effectResultIsBase: boolean;
}

interface RenderedClipSlot {
  canvas: HTMLCanvasElement;
  key: string;
  lastImg: BgImageSource;
  lastUsed: number;
}

const MAX_SEQUENCE_CLIP_CACHE = 3;
const sequenceSlotMap = new WeakMap<HTMLCanvasElement, Map<string, RenderedClipSlot>>();

const canvasCacheMap = new WeakMap<HTMLCanvasElement, TargetCanvasCache>();

function ensureSizedCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number
): HTMLCanvasElement {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  if (canvas.width !== safeW || canvas.height !== safeH) {
    canvas.width = safeW;
    canvas.height = safeH;
  }
  return canvas;
}

function ensureLazyCanvas(
  existing: HTMLCanvasElement | null,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = existing ?? document.createElement("canvas");
  return ensureSizedCanvas(canvas, width, height);
}

function getOrCreateCache(target: HTMLCanvasElement): TargetCanvasCache {
  let entry = canvasCacheMap.get(target);
  if (!entry) {
    entry = {
      baseCanvas: document.createElement("canvas"),
      effectCanvas: null,
      pixelCanvas: null,
      mosaicCanvas: null,
      quadScratchCanvas: null,
      lastImg: null,
      baseKey: "",
      effectKey: "",
      effectResultIsBase: true,
    };
    canvasCacheMap.set(target, entry);
  }
  return entry;
}

function isPixelLoopEffect(effect: BackgroundConfig["effect"]): boolean {
  return (
    effect === "desaturate" ||
    effect === "color-tint" ||
    effect === "duotone" ||
    effect === "sepia" ||
    effect === "invert" ||
    effect === "high-contrast" ||
    effect === "posterize"
  );
}

function applyPixelEffect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: BackgroundConfig
): void {
  const s = Math.max(0, Math.min(1, bg.effectIntensity));
  if (bg.effect !== "posterize" && s <= 0) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Uint8ClampedArray clamps [0, 255] and rounds natively on assignment
  if (bg.effect === "desaturate") {
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) * s;
      data[i] = r * inv + luma;
      data[i + 1] = g * inv + luma;
      data[i + 2] = b * inv + luma;
    }
  } else if (bg.effect === "color-tint") {
    const [tr, tg, tb] = parseHexRgb(bg.effectColor, "#3771c8");
    const nr = (tr / 255) * s;
    const ng = (tg / 255) * s;
    const nb = (tb / 255) * s;
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      data[i] = r * inv + luma * nr;
      data[i + 1] = g * inv + luma * ng;
      data[i + 2] = b * inv + luma * nb;
    }
  } else if (bg.effect === "duotone") {
    const [r1, g1, b1] = parseHexRgb(bg.effectColor, "#3771c8");
    const [r2, g2, b2] = parseHexRgb(bg.effectSecondaryColor, "#ff6600");
    const dr = r2 - r1;
    const dg = g2 - g1;
    const db = b2 - b1;
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const t = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      data[i] = r * inv + (r1 + dr * t) * s;
      data[i + 1] = g * inv + (g1 + dg * t) * s;
      data[i + 2] = b * inv + (b1 + db * t) * s;
    }
  } else if (bg.effect === "sepia") {
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const sr = 0.393 * r + 0.769 * g + 0.189 * b;
      const sg = 0.349 * r + 0.686 * g + 0.168 * b;
      const sb = 0.272 * r + 0.534 * g + 0.131 * b;
      data[i] = r * inv + sr * s;
      data[i + 1] = g * inv + sg * s;
      data[i + 2] = b * inv + sb * s;
    }
  } else if (bg.effect === "invert") {
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i] * inv + (255 - data[i]) * s;
      data[i + 1] = data[i + 1] * inv + (255 - data[i + 1]) * s;
      data[i + 2] = data[i + 2] * inv + (255 - data[i + 2]) * s;
    }
  } else if (bg.effect === "high-contrast") {
    const contrast = 1 + 0.85 * s;
    const brightOffset = -0.06 * s * 255;
    const sat = 1 + 0.25 * s;
    for (let i = 0; i < data.length; i += 4) {
      const r = (data[i] - 128) * contrast + 128 + brightOffset;
      const g = (data[i + 1] - 128) * contrast + 128 + brightOffset;
      const b = (data[i + 2] - 128) * contrast + 128 + brightOffset;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      data[i] = luma + (r - luma) * sat;
      data[i + 1] = luma + (g - luma) * sat;
      data[i + 2] = luma + (b - luma) * sat;
    }
  } else if (bg.effect === "posterize") {
    const levels = Math.max(2, Math.min(12, Math.round(bg.posterizeLevels)));
    const maxStep = levels - 1;
    const stepSize = 255 / maxStep;
    const inv255 = maxStep / 255;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.round(data[i] * inv255) * stepSize;
      data[i + 1] = Math.round(data[i + 1] * inv255) * stepSize;
      data[i + 2] = Math.round(data[i + 2] * inv255) * stepSize;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function renderBaseLayer(
  baseCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  img: Exclude<BgImageSource, null>,
  bg: BackgroundConfig
): void {
  ensureSizedCanvas(baseCanvas, width, height);
  const ctx = baseCanvas.getContext("2d");
  if (!ctx) return;

  const { width: imgW, height: imgH } = getBgImageDims(img);
  if (imgW <= 0 || imgH <= 0) return;

  // 1. Solid fallback background color
  ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, width, height);

  const shortEdgeScale = Math.min(width, height) / 1080;
  const rotationRad = (bg.rotation * Math.PI) / 180;
  const hasRotation = Math.abs(bg.rotation) > 0.001;

  // 2. Blur-fill backdrop (rotates to match foreground and scales to stay full-bleed across all corners)
  if (bg.fit === "blur-fill") {
    const backdrop = computeRotatedBackdropSize({
      canvasW: width,
      canvasH: height,
      imageW: imgW,
      imageH: imgH,
      rotationDeg: bg.rotation,
      overscan: 1.08,
    });
    const blurPx = Math.max(4, 28 * shortEdgeScale);
    ctx.save();
    ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
    ctx.translate(width / 2, height / 2);
    if (hasRotation) {
      ctx.rotate(rotationRad);
    }
    ctx.drawImage(img, -backdrop.drawW / 2, -backdrop.drawH / 2, backdrop.drawW, backdrop.drawH);
    ctx.restore();
  }

  // 3. Foreground image with Fit + Scale + Position X/Y + Rotation
  const rect = computeBackgroundImageRect({
    canvasW: width,
    canvasH: height,
    imageW: imgW,
    imageH: imgH,
    fit: bg.fit,
    scale: bg.scale,
    offsetX: bg.offsetX,
    offsetY: bg.offsetY,
  });

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (hasRotation) {
    const cx = rect.drawX + rect.drawW / 2;
    const cy = rect.drawY + rect.drawH / 2;
    ctx.translate(cx, cy);
    ctx.rotate(rotationRad);
    ctx.drawImage(img, -rect.drawW / 2, -rect.drawH / 2, rect.drawW, rect.drawH);
  } else {
    ctx.drawImage(img, rect.drawX, rect.drawY, rect.drawW, rect.drawH);
  }
  ctx.restore();
}

/**
 * Renders the selected effect from cache.baseCanvas into either cache.pixelCanvas or cache.effectCanvas
 * without allocating fresh offscreen canvases on every slider tick.
 * Returns true if the output is identical to baseCanvas (zero extra copy needed).
 */
function renderEffectLayer(
  cache: TargetCanvasCache,
  width: number,
  height: number,
  bg: BackgroundConfig
): boolean {
  const shortEdgeScale = Math.min(width, height) / 1080;

  if (bg.effect === "original") return true;

  if (isPixelLoopEffect(bg.effect)) {
    const s = Math.max(0, Math.min(1, bg.effectIntensity));
    if (bg.effect !== "posterize" && s <= 0) return true;

    // Only the dedicated pixel-effect scratch canvas opts into willReadFrequently
    const pixelCanvas = ensureLazyCanvas(cache.pixelCanvas, width, height);
    cache.pixelCanvas = pixelCanvas;
    const pCtx = pixelCanvas.getContext("2d", { willReadFrequently: true });
    if (!pCtx) return true;
    pCtx.clearRect(0, 0, width, height);
    pCtx.drawImage(cache.baseCanvas, 0, 0);
    applyPixelEffect(pCtx, width, height, bg);

    const effectCanvas = ensureLazyCanvas(cache.effectCanvas, width, height);
    cache.effectCanvas = effectCanvas;
    const eCtx = effectCanvas.getContext("2d");
    if (eCtx) {
      eCtx.clearRect(0, 0, width, height);
      eCtx.drawImage(pixelCanvas, 0, 0);
    }
    return false;
  }

  const effectCanvas = ensureLazyCanvas(cache.effectCanvas, width, height);
  cache.effectCanvas = effectCanvas;
  const ctx = effectCanvas.getContext("2d");
  if (!ctx) return true;

  switch (bg.effect) {
    case "hue-shift": {
      const deg = Math.round(bg.hueDegrees % 360);
      if (deg === 0) return true;
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.filter = `hue-rotate(${deg}deg)`;
      ctx.drawImage(cache.baseCanvas, 0, 0);
      ctx.restore();
      return false;
    }

    case "blur": {
      const s = Math.max(0, Math.min(1, bg.effectIntensity));
      if (s <= 0) return true;
      const sigma = Math.max(0.5, s * shortEdgeScale * 32);
      const pad = Math.ceil(sigma * 2.5);
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.filter = `blur(${sigma.toFixed(2)}px)`;
      // Draw slightly oversized from edges to prevent transparent border halo
      ctx.drawImage(cache.baseCanvas, -pad, -pad, width + pad * 2, height + pad * 2);
      ctx.restore();
      return false;
    }

    case "mosaic": {
      const blockPx = Math.max(2, Math.round(bg.mosaicSize * shortEdgeScale));
      const smallW = Math.max(2, Math.round(width / blockPx));
      const smallH = Math.max(2, Math.round(height / blockPx));
      const mosaicCanvas = ensureLazyCanvas(cache.mosaicCanvas, smallW, smallH);
      cache.mosaicCanvas = mosaicCanvas;
      const tinyCtx = mosaicCanvas.getContext("2d");
      if (!tinyCtx) return true;
      tinyCtx.imageSmoothingEnabled = true;
      tinyCtx.clearRect(0, 0, smallW, smallH);
      tinyCtx.drawImage(cache.baseCanvas, 0, 0, smallW, smallH);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(mosaicCanvas, 0, 0, width, height);
      ctx.restore();
      return false;
    }

    case "mirror": {
      ctx.save();
      ctx.clearRect(0, 0, width, height);

      if (bg.mirrorMode === "flip-v") {
        ctx.translate(0, height);
        ctx.scale(1, -1);
        ctx.drawImage(cache.baseCanvas, 0, 0);
      } else if (bg.mirrorMode === "split-lr") {
        const halfW = Math.max(1, Math.floor(width / 2));
        const rightW = width - halfW;
        ctx.drawImage(cache.baseCanvas, 0, 0, halfW, height, 0, 0, halfW, height);
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(cache.baseCanvas, 0, 0, halfW, height, 0, 0, rightW, height);
        ctx.restore();
      } else if (bg.mirrorMode === "quad") {
        const halfW = Math.max(1, Math.floor(width / 2));
        const halfH = Math.max(1, Math.floor(height / 2));
        const rightW = width - halfW;
        const bottomH = height - halfH;

        const quadScratchCanvas = ensureLazyCanvas(cache.quadScratchCanvas, width, halfH);
        cache.quadScratchCanvas = quadScratchCanvas;
        const topCtx = quadScratchCanvas.getContext("2d");
        if (topCtx) {
          topCtx.clearRect(0, 0, width, halfH);
          topCtx.drawImage(cache.baseCanvas, 0, 0, halfW, halfH, 0, 0, halfW, halfH);
          topCtx.save();
          topCtx.translate(width, 0);
          topCtx.scale(-1, 1);
          topCtx.drawImage(cache.baseCanvas, 0, 0, halfW, halfH, 0, 0, rightW, halfH);
          topCtx.restore();

          ctx.drawImage(quadScratchCanvas, 0, 0);
          ctx.save();
          ctx.translate(0, height);
          ctx.scale(1, -1);
          ctx.drawImage(cache.quadScratchCanvas, 0, 0, width, halfH, 0, 0, width, bottomH);
          ctx.restore();
        }
      } else {
        // flip-h
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(cache.baseCanvas, 0, 0);
      }

      ctx.restore();
      return false;
    }

    case "tile": {
      const n = Math.max(2, Math.min(6, Math.round(bg.tileCount)));
      const tileW = Math.ceil(width / n);
      const tileH = Math.ceil(height / n);
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      for (let row = 0; row < n; row++) {
        for (let col = 0; col < n; col++) {
          ctx.drawImage(cache.baseCanvas, col * tileW, row * tileH, tileW, tileH);
        }
      }
      ctx.restore();
      return false;
    }

    default:
      return true;
  }
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: BackgroundConfig
): void {
  if (bg.overlayMode === "none" || bg.overlayOpacity <= 0) return;
  const [r, g, b] = parseHexRgb(bg.overlayColor, "#000000");

  if (bg.overlayMode === "dim") {
    ctx.save();
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, bg.overlayOpacity))})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  if (bg.overlayMode === "vignette") {
    const cx = width / 2;
    const cy = height / 2;
    const rx = cx * Math.SQRT2;
    const ry = cy * Math.SQRT2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const d = i / steps;
      const alpha = computeVignetteAlpha(d, bg.vignetteSoftness, bg.overlayOpacity);
      grad.addColorStop(d, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
}

/**
 * Renders the full background layer (fallback color, image fit/transform,
 * selected effect, and dim/vignette overlay) onto a GPU-accelerated Canvas2D context
 * using pooled scratch canvases and 3-stage intermediate caching.
 */
export function renderBackgroundToCanvas(
  canvas: HTMLCanvasElement,
  img: BgImageSource,
  rawConfig: BackgroundConfig
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return;

  const bg = normalizeBackgroundConfig(rawConfig);
  const { width: imgW, height: imgH } = getBgImageDims(img);

  if (
    bg.mode !== "image" ||
    !bg.imageVisible ||
    !img ||
    imgW <= 0 ||
    imgH <= 0
  ) {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const cache = getOrCreateCache(canvas);

  const baseKey = `${width}x${height}|${imgW}x${imgH}|${bg.color}|${bg.fit}|${bg.scale}|${bg.offsetX}|${bg.offsetY}|${bg.rotation}`;
  const baseDirty = cache.lastImg !== img || cache.baseKey !== baseKey;
  if (baseDirty) {
    renderBaseLayer(cache.baseCanvas, width, height, img, bg);
    cache.lastImg = img;
    cache.baseKey = baseKey;
    cache.effectKey = "";
  }

  const effectKey = `${baseKey}|${bg.effect}|${bg.effectIntensity}|${bg.effectColor}|${bg.effectSecondaryColor}|${bg.hueDegrees}|${bg.mosaicSize}|${bg.mirrorMode}|${bg.tileCount}|${bg.posterizeLevels}`;
  if (cache.effectKey !== effectKey) {
    cache.effectResultIsBase = renderEffectLayer(cache, width, height, bg);
    cache.effectKey = effectKey;
  }

  // Stage 3: Composite cached effect layer onto GPU display canvas + dim/vignette overlay
  const activeSource =
    cache.effectResultIsBase || !cache.effectCanvas ? cache.baseCanvas : cache.effectCanvas;
  ctx.drawImage(activeSource, 0, 0);
  drawOverlay(ctx, width, height, bg);
}

function buildClipVisualKey(
  clip: BackgroundClip,
  width: number,
  height: number,
  img: BgImageSource
): string {
  const { width: imgW, height: imgH } = getBgImageDims(img);
  return `${width}x${height}|${clip.mode}|${clip.imageVisible ? 1 : 0}|${clip.imageAssetId ?? ""}|${imgW}x${imgH}|${clip.color}|${clip.fit}|${clip.scale}|${clip.offsetX}|${clip.offsetY}|${clip.rotation}|${clip.effect}|${clip.effectIntensity}|${clip.effectColor}|${clip.effectSecondaryColor}|${clip.hueDegrees}|${clip.mosaicSize}|${clip.mirrorMode}|${clip.tileCount}|${clip.posterizeLevels}|${clip.overlayMode}|${clip.overlayColor}|${clip.overlayOpacity}|${clip.vignetteSoftness}`;
}

function getOrRenderClipCanvas(
  hostCanvas: HTMLCanvasElement,
  clip: BackgroundClip,
  img: BgImageSource,
  width: number,
  height: number
): HTMLCanvasElement {
  let slots = sequenceSlotMap.get(hostCanvas);
  if (!slots) {
    slots = new Map();
    sequenceSlotMap.set(hostCanvas, slots);
  }

  const now = performance.now();
  const key = buildClipVisualKey(clip, width, height, img);
  const existing = slots.get(clip.id);
  if (existing) {
    existing.lastUsed = now;
    if (existing.key !== key || existing.lastImg !== img) {
      ensureSizedCanvas(existing.canvas, width, height);
      renderBackgroundToCanvas(existing.canvas, img, clip);
      existing.key = key;
      existing.lastImg = img;
    }
    return existing.canvas;
  }

  // Evict least-recently-used rendered clip canvas when cache exceeds 3 slots
  if (slots.size >= MAX_SEQUENCE_CLIP_CACHE) {
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    for (const [id, entry] of slots.entries()) {
      if (entry.lastUsed < oldestTime) {
        oldestTime = entry.lastUsed;
        oldestId = id;
      }
    }
    if (oldestId) {
      const reused = slots.get(oldestId)!;
      slots.delete(oldestId);
      ensureSizedCanvas(reused.canvas, width, height);
      renderBackgroundToCanvas(reused.canvas, img, clip);
      reused.key = key;
      reused.lastImg = img;
      reused.lastUsed = now;
      slots.set(clip.id, reused);
      return reused.canvas;
    }
  }

  const off = document.createElement("canvas");
  ensureSizedCanvas(off, width, height);
  renderBackgroundToCanvas(off, img, clip);
  slots.set(clip.id, { canvas: off, key, lastImg: img, lastUsed: now });
  return off;
}

export interface RenderedBackgroundSequenceState {
  activeClipId: string | null;
  secondaryClipId: string | null;
  isCrossfading: boolean;
  hasVisibleImage: boolean;
  /** Compact frame signature to skip redundant static-canvas repaints & track heat-warp revisions. */
  signature: string;
}

/**
 * Renders a multi-background clip sequence at `masterTimeSec` onto `canvas` using a
 * 3-entry LRU rendered-clip cache. Steady frames and crossfade frames are at most 2 GPU blits (<0.5ms).
 */
export function renderBackgroundSequenceToCanvas(params: {
  canvas: HTMLCanvasElement;
  clips: readonly BackgroundClip[];
  masterTimeSec: number;
  masterDurationSec?: number;
  getClipImage: (assetId: string | undefined) => BgImageSource;
  fallbackColor: string;
}): RenderedBackgroundSequenceState {
  const { canvas, clips, masterTimeSec, masterDurationSec, getClipImage, fallbackColor } = params;
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
    return {
      activeClipId: null,
      secondaryClipId: null,
      isCrossfading: false,
      hasVisibleImage: false,
      signature: "empty",
    };
  }

  const { width, height } = canvas;
  const evaluated = evaluateBackgroundAtTime(clips, masterTimeSec, masterDurationSec);
  if (!evaluated) {
    ctx.fillStyle = fallbackColor || "#000000";
    ctx.fillRect(0, 0, width, height);
    return {
      activeClipId: null,
      secondaryClipId: null,
      isCrossfading: false,
      hasVisibleImage: false,
      signature: `gap:${width}x${height}:${fallbackColor}`,
    };
  }

  const primaryImg =
    evaluated.primary.mode === "image" && evaluated.primary.imageVisible
      ? getClipImage(evaluated.primary.imageAssetId)
      : null;
  const primaryDims = getBgImageDims(primaryImg);
  const primaryHasImg = primaryDims.width > 0 && primaryDims.height > 0;

  if (!evaluated.secondary || evaluated.blendAlpha <= 0.001) {
    if (clips.length === 1) {
      // Single-clip fast path uses the direct canvas cache with zero extra offscreen copy
      renderBackgroundToCanvas(canvas, primaryImg, evaluated.primary);
    } else {
      const slotA = getOrRenderClipCanvas(canvas, evaluated.primary, primaryImg, width, height);
      ctx.drawImage(slotA, 0, 0);
    }
    return {
      activeClipId: evaluated.primary.id,
      secondaryClipId: null,
      isCrossfading: false,
      hasVisibleImage: primaryHasImg,
      signature: `clip:${evaluated.primary.id}:${buildClipVisualKey(evaluated.primary, width, height, primaryImg)}`,
    };
  }

  const secondaryImg =
    evaluated.secondary.mode === "image" && evaluated.secondary.imageVisible
      ? getClipImage(evaluated.secondary.imageAssetId)
      : null;
  const secondaryDims = getBgImageDims(secondaryImg);
  const secondaryHasImg = secondaryDims.width > 0 && secondaryDims.height > 0;

  const slotA = getOrRenderClipCanvas(canvas, evaluated.primary, primaryImg, width, height);
  const slotB = getOrRenderClipCanvas(canvas, evaluated.secondary, secondaryImg, width, height);

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.drawImage(slotA, 0, 0);
  ctx.globalAlpha = Math.max(0, Math.min(1, evaluated.blendAlpha));
  ctx.drawImage(slotB, 0, 0);
  ctx.restore();

  return {
    activeClipId: evaluated.primary.id,
    secondaryClipId: evaluated.secondary.id,
    isCrossfading: true,
    hasVisibleImage: primaryHasImg || secondaryHasImg,
    signature: `xf:${evaluated.primary.id}>${evaluated.secondary.id}:${Math.round(evaluated.blendAlpha * 1000)}`,
  };
}
