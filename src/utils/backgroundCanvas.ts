import type { BackgroundConfig } from "../shared/types";
import {
  computeBackgroundImageRect,
  computeRotatedBackdropSize,
  computeVignetteAlpha,
  normalizeBackgroundConfig,
} from "../shared/backgroundConfig";
import { parseHexRgb } from "../shared/colorUtils";

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

function snapshotCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = createOffscreenCanvas(source.width, source.height);
  const copyCtx = copy.getContext("2d");
  if (copyCtx) {
    copyCtx.drawImage(source, 0, 0);
  }
  return copy;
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

  if (bg.effect === "desaturate") {
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      data[i] = clampByte(r * inv + luma * s);
      data[i + 1] = clampByte(g * inv + luma * s);
      data[i + 2] = clampByte(b * inv + luma * s);
    }
  } else if (bg.effect === "color-tint") {
    const [tr, tg, tb] = parseHexRgb(bg.effectColor, "#3771c8");
    const nr = tr / 255;
    const ng = tg / 255;
    const nb = tb / 255;
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      data[i] = clampByte(r * inv + luma * nr * s);
      data[i + 1] = clampByte(g * inv + luma * ng * s);
      data[i + 2] = clampByte(b * inv + luma * nb * s);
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
      const duoR = r1 + dr * t;
      const duoG = g1 + dg * t;
      const duoB = b1 + db * t;
      data[i] = clampByte(r * inv + duoR * s);
      data[i + 1] = clampByte(g * inv + duoG * s);
      data[i + 2] = clampByte(b * inv + duoB * s);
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
      data[i] = clampByte(r * inv + sr * s);
      data[i + 1] = clampByte(g * inv + sg * s);
      data[i + 2] = clampByte(b * inv + sb * s);
    }
  } else if (bg.effect === "invert") {
    const inv = 1 - s;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = clampByte(data[i] * inv + (255 - data[i]) * s);
      data[i + 1] = clampByte(data[i + 1] * inv + (255 - data[i + 1]) * s);
      data[i + 2] = clampByte(data[i + 2] * inv + (255 - data[i + 2]) * s);
    }
  } else if (bg.effect === "high-contrast") {
    const contrast = 1 + 0.85 * s;
    const brightOffset = -0.06 * s * 255;
    const sat = 1 + 0.25 * s;
    for (let i = 0; i < data.length; i += 4) {
      let r = (data[i] - 128) * contrast + 128 + brightOffset;
      let g = (data[i + 1] - 128) * contrast + 128 + brightOffset;
      let b = (data[i + 2] - 128) * contrast + 128 + brightOffset;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma + (r - luma) * sat;
      g = luma + (g - luma) * sat;
      b = luma + (b - luma) * sat;
      data[i] = clampByte(r);
      data[i + 1] = clampByte(g);
      data[i + 2] = clampByte(b);
    }
  } else if (bg.effect === "posterize") {
    const levels = Math.max(2, Math.min(12, Math.round(bg.posterizeLevels)));
    const maxStep = levels - 1;
    const stepSize = 255 / maxStep;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = clampByte(Math.round((data[i] * maxStep) / 255) * stepSize);
      data[i + 1] = clampByte(Math.round((data[i + 1] * maxStep) / 255) * stepSize);
      data[i + 2] = clampByte(Math.round((data[i + 2] * maxStep) / 255) * stepSize);
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function applyBackgroundEffect(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  bg: BackgroundConfig
): void {
  const { width, height } = canvas;
  const shortEdgeScale = Math.min(width, height) / 1080;

  switch (bg.effect) {
    case "original":
      return;

    case "desaturate":
    case "color-tint":
    case "duotone":
    case "sepia":
    case "invert":
    case "high-contrast":
    case "posterize":
      applyPixelEffect(ctx, width, height, bg);
      return;

    case "hue-shift": {
      const deg = Math.round(bg.hueDegrees % 360);
      if (deg === 0) return;
      const snap = snapshotCanvas(canvas);
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.filter = `hue-rotate(${deg}deg)`;
      ctx.drawImage(snap, 0, 0);
      ctx.restore();
      return;
    }

    case "blur": {
      const s = Math.max(0, Math.min(1, bg.effectIntensity));
      if (s <= 0) return;
      const sigma = Math.max(0.5, s * shortEdgeScale * 32);
      const snap = snapshotCanvas(canvas);
      const pad = Math.ceil(sigma * 2.5);
      ctx.save();
      ctx.filter = `blur(${sigma.toFixed(2)}px)`;
      // Draw slightly oversized from edges to prevent transparent border halo
      ctx.drawImage(snap, -pad, -pad, width + pad * 2, height + pad * 2);
      ctx.restore();
      return;
    }

    case "mosaic": {
      const blockPx = Math.max(2, Math.round(bg.mosaicSize * shortEdgeScale));
      const smallW = Math.max(2, Math.round(width / blockPx));
      const smallH = Math.max(2, Math.round(height / blockPx));
      const tiny = createOffscreenCanvas(smallW, smallH);
      const tinyCtx = tiny.getContext("2d");
      if (!tinyCtx) return;
      tinyCtx.imageSmoothingEnabled = true;
      tinyCtx.drawImage(canvas, 0, 0, smallW, smallH);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(tiny, 0, 0, width, height);
      ctx.restore();
      return;
    }

    case "mirror": {
      const snap = snapshotCanvas(canvas);
      ctx.save();
      ctx.clearRect(0, 0, width, height);

      if (bg.mirrorMode === "flip-v") {
        ctx.translate(0, height);
        ctx.scale(1, -1);
        ctx.drawImage(snap, 0, 0);
      } else if (bg.mirrorMode === "split-lr") {
        const halfW = Math.max(1, Math.floor(width / 2));
        const rightW = width - halfW;
        ctx.drawImage(snap, 0, 0, halfW, height, 0, 0, halfW, height);
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(snap, 0, 0, halfW, height, 0, 0, rightW, height);
        ctx.restore();
      } else if (bg.mirrorMode === "quad") {
        const halfW = Math.max(1, Math.floor(width / 2));
        const halfH = Math.max(1, Math.floor(height / 2));
        const rightW = width - halfW;
        const bottomH = height - halfH;
        // Top-left
        ctx.drawImage(snap, 0, 0, halfW, halfH, 0, 0, halfW, halfH);
        // Top-right (horizontal flip)
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(snap, 0, 0, halfW, halfH, 0, 0, rightW, halfH);
        ctx.restore();
        // Bottom half (vertical flip of top half)
        const topStrip = snapshotCanvas(canvas);
        ctx.save();
        ctx.translate(0, height);
        ctx.scale(1, -1);
        ctx.drawImage(topStrip, 0, 0, width, halfH, 0, 0, width, bottomH);
        ctx.restore();
      } else {
        // flip-h
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(snap, 0, 0);
      }

      ctx.restore();
      return;
    }

    case "tile": {
      const n = Math.max(2, Math.min(6, Math.round(bg.tileCount)));
      const tileW = Math.ceil(width / n);
      const tileH = Math.ceil(height / n);
      const snap = snapshotCanvas(canvas);
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      for (let row = 0; row < n; row++) {
        for (let col = 0; col < n; col++) {
          ctx.drawImage(snap, col * tileW, row * tileH, tileW, tileH);
        }
      }
      ctx.restore();
      return;
    }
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
 * selected effect, and dim/vignette overlay) onto a Canvas2D context.
 */
export function renderBackgroundToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | null,
  rawConfig: BackgroundConfig
): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return;

  const bg = normalizeBackgroundConfig(rawConfig);

  // 1. Solid fallback background color
  ctx.save();
  ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  if (
    bg.mode !== "image" ||
    !bg.imageVisible ||
    !img ||
    img.naturalWidth <= 0 ||
    img.naturalHeight <= 0
  ) {
    return;
  }

  const shortEdgeScale = Math.min(width, height) / 1080;
  const rotationRad = (bg.rotation * Math.PI) / 180;
  const hasRotation = Math.abs(bg.rotation) > 0.001;

  // 2. Blur-fill backdrop (rotates to match foreground and scales to stay full-bleed across all corners)
  if (bg.fit === "blur-fill") {
    const backdrop = computeRotatedBackdropSize({
      canvasW: width,
      canvasH: height,
      imageW: img.naturalWidth,
      imageH: img.naturalHeight,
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

  // 3. Foreground image with Fit + Scale (25%-500%) + Position X/Y (-100%..+100%) + Rotation (-180..+180 deg)
  const rect = computeBackgroundImageRect({
    canvasW: width,
    canvasH: height,
    imageW: img.naturalWidth,
    imageH: img.naturalHeight,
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

  // 4. Image effect
  applyBackgroundEffect(canvas, ctx, bg);

  // 5. Dim / Vignette overlay
  drawOverlay(ctx, width, height, bg);
}
