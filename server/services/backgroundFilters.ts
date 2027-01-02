import type { BackgroundConfig } from "../../src/shared/types.js";
import {
  computeBackgroundImageRect,
  computeRotatedBackdropSize,
  computeVignetteAlpha,
  normalizeBackgroundConfig,
} from "../../src/shared/backgroundConfig.js";
import { parseHexRgb, toFfmpegHexColor } from "../../src/shared/colorUtils.js";

/**
 * Generates a binary P5 grayscale PGM radial vignette alpha mask (1 byte/pixel)
 * using the exact same smoothstep falloff curve as Canvas2D preview.
 * Exploits exact 4-way quadrant symmetry (4x fewer sqrt/falloff evaluations)
 * and writes into a single contiguous buffer with zero concat copies.
 */
export function generateVignettePgmBuffer(
  width: number,
  height: number,
  strength: number,
  softness: number
): Buffer {
  const safeW = Math.max(2, Math.round(width));
  const safeH = Math.max(2, Math.round(height));
  const header = Buffer.from(`P5\n${safeW} ${safeH}\n255\n`, "ascii");
  const headerLen = header.length;
  const out = Buffer.allocUnsafe(headerLen + safeW * safeH);
  header.copy(out, 0);

  const halfW = safeW / 2;
  const halfH = safeH / 2;
  const topRows = Math.ceil(safeH / 2);
  const leftCols = Math.ceil(safeW / 2);

  for (let y = 0; y < topRows; y++) {
    const dy = (y + 0.5 - halfH) / halfH;
    const dySq = dy * dy;
    const topRowStart = headerLen + y * safeW;
    for (let x = 0; x < leftCols; x++) {
      const dx = (x + 0.5 - halfW) / halfW;
      const normDist = Math.sqrt(dx * dx + dySq) / Math.SQRT2;
      const alpha = computeVignetteAlpha(normDist, softness, strength);
      const byteVal = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      out[topRowStart + x] = byteVal;
      out[topRowStart + (safeW - 1 - x)] = byteVal;
    }

    const mirrorY = safeH - 1 - y;
    if (mirrorY !== y) {
      const bottomRowStart = headerLen + mirrorY * safeW;
      out.copy(out, bottomRowStart, topRowStart, topRowStart + safeW);
    }
  }

  return out;
}

function buildEffectFilters(
  inLabel: string,
  outLabel: string,
  bg: BackgroundConfig,
  width: number,
  height: number,
  padPrefix = ""
): string[] {
  const p = padPrefix;
  const s = Math.max(0, Math.min(1, bg.effectIntensity));
  const shortEdgeScale = Math.min(width, height) / 1080;

  switch (bg.effect) {
    case "original":
      return [];

    case "desaturate": {
      const sat = (1 - s).toFixed(3);
      return [`[${inLabel}]hue=s=${sat}[${outLabel}]`];
    }

    case "color-tint": {
      if (s <= 0) return [];
      const [r, g, b] = parseHexRgb(bg.effectColor, "#3771c8");
      const tr = r / 255;
      const tg = g / 255;
      const tb = b / 255;
      const inv = 1 - s;
      const rr = (inv + s * 0.299 * tr).toFixed(4);
      const rg = (s * 0.587 * tr).toFixed(4);
      const rb = (s * 0.114 * tr).toFixed(4);
      const gr = (s * 0.299 * tg).toFixed(4);
      const gg = (inv + s * 0.587 * tg).toFixed(4);
      const gb = (s * 0.114 * tg).toFixed(4);
      const br = (s * 0.299 * tb).toFixed(4);
      const bgVal = (s * 0.587 * tb).toFixed(4);
      const bb = (inv + s * 0.114 * tb).toFixed(4);
      return [
        `[${inLabel}]format=rgb24,colorchannelmixer=rr=${rr}:rg=${rg}:rb=${rb}:gr=${gr}:gg=${gg}:gb=${gb}:br=${br}:bg=${bgVal}:bb=${bb},format=yuv420p[${outLabel}]`,
      ];
    }

    case "hue-shift": {
      const deg = Math.round(bg.hueDegrees % 360);
      if (deg === 0) return [];
      return [`[${inLabel}]hue=h=${deg}[${outLabel}]`];
    }

    case "duotone": {
      if (s <= 0) return [];
      const [r1, g1, b1] = parseHexRgb(bg.effectColor, "#3771c8");
      const [r2, g2, b2] = parseHexRgb(bg.effectSecondaryColor, "#ff6600");
      const lumaToDuo =
        `format=rgb24,colorchannelmixer=rr=0.299:rg=0.587:rb=0.114:gr=0.299:gg=0.587:gb=0.114:br=0.299:bg=0.587:bb=0.114,` +
        `lutrgb=r='clip(${r1}+(${r2}-${r1})*val/255,0,255)':g='clip(${g1}+(${g2}-${g1})*val/255,0,255)':b='clip(${b1}+(${b2}-${b1})*val/255,0,255)'`;
      if (s >= 0.995) {
        return [`[${inLabel}]${lumaToDuo},format=yuv420p[${outLabel}]`];
      }
      return [
        `[${inLabel}]format=rgb24,split[${p}dtorig][${p}dtsrc]`,
        `[${p}dtsrc]${lumaToDuo}[${p}dtmapped]`,
        `[${p}dtorig][${p}dtmapped]blend=all_mode=normal:all_opacity=${s.toFixed(3)},format=yuv420p[${outLabel}]`,
      ];
    }

    case "sepia": {
      if (s <= 0) return [];
      const inv = 1 - s;
      const rr = (inv + s * 0.393).toFixed(4);
      const rg = (s * 0.769).toFixed(4);
      const rb = (s * 0.189).toFixed(4);
      const gr = (s * 0.349).toFixed(4);
      const gg = (inv + s * 0.686).toFixed(4);
      const gb = (s * 0.168).toFixed(4);
      const br = (s * 0.272).toFixed(4);
      const bgVal = (s * 0.534).toFixed(4);
      const bb = (inv + s * 0.131).toFixed(4);
      return [
        `[${inLabel}]format=rgb24,colorchannelmixer=rr=${rr}:rg=${rg}:rb=${rb}:gr=${gr}:gg=${gg}:gb=${gb}:br=${br}:bg=${bgVal}:bb=${bb},format=yuv420p[${outLabel}]`,
      ];
    }

    case "blur": {
      if (s <= 0) return [];
      const sigma = Math.max(0.5, s * shortEdgeScale * 32).toFixed(2);
      return [`[${inLabel}]gblur=sigma=${sigma}[${outLabel}]`];
    }

    case "mosaic": {
      const blockPx = Math.max(2, Math.round(bg.mosaicSize * shortEdgeScale));
      const smallW = Math.max(2, Math.round(width / blockPx));
      const smallH = Math.max(2, Math.round(height / blockPx));
      return [
        `[${inLabel}]scale=${smallW}:${smallH}:flags=area,scale=${width}:${height}:flags=neighbor[${outLabel}]`,
      ];
    }

    case "mirror": {
      if (bg.mirrorMode === "flip-v") {
        return [`[${inLabel}]vflip[${outLabel}]`];
      }
      if (bg.mirrorMode === "split-lr") {
        const halfW = Math.max(2, Math.floor(width / 2));
        return [
          `[${inLabel}]split[${p}mir1][${p}mir2]`,
          `[${p}mir1]crop=${halfW}:${height}:0:0[${p}mirl]`,
          `[${p}mir2]crop=${halfW}:${height}:0:0,hflip[${p}mirr]`,
          `[${p}mirl][${p}mirr]hstack,scale=${width}:${height}[${outLabel}]`,
        ];
      }
      if (bg.mirrorMode === "quad") {
        const halfW = Math.max(2, Math.floor(width / 2));
        const halfH = Math.max(2, Math.floor(height / 2));
        return [
          `[${inLabel}]split[${p}q1][${p}q2]`,
          `[${p}q1]crop=${halfW}:${halfH}:0:0[${p}qtl]`,
          `[${p}q2]crop=${halfW}:${halfH}:0:0,hflip[${p}qtr]`,
          `[${p}qtl][${p}qtr]hstack,split[${p}qt][${p}qb0]`,
          `[${p}qb0]vflip[${p}qb]`,
          `[${p}qt][${p}qb]vstack,scale=${width}:${height}[${outLabel}]`,
        ];
      }
      return [`[${inLabel}]hflip[${outLabel}]`];
    }

    case "tile": {
      const n = Math.max(2, Math.min(6, Math.round(bg.tileCount)));
      const tileW = Math.max(2, Math.ceil(width / n));
      const tileH = Math.max(2, Math.ceil(height / n));
      const rowLabels = Array.from({ length: n }, (_, i) => `${p}tcol${i}`);
      const stackLabels = Array.from({ length: n }, (_, i) => `${p}trow${i}`);
      return [
        `[${inLabel}]scale=${tileW}:${tileH},split=${n}${rowLabels.map((l) => `[${l}]`).join("")}`,
        `${rowLabels.map((l) => `[${l}]`).join("")}hstack=inputs=${n},split=${n}${stackLabels.map((l) => `[${l}]`).join("")}`,
        `${stackLabels.map((l) => `[${l}]`).join("")}vstack=inputs=${n},crop=${width}:${height}:0:0[${outLabel}]`,
      ];
    }

    case "invert": {
      if (s <= 0) return [];
      if (s >= 0.995) {
        return [`[${inLabel}]format=rgb24,negate,format=yuv420p[${outLabel}]`];
      }
      const inv = (1 - s).toFixed(4);
      const sf = s.toFixed(4);
      const expr = `val*${inv}+(255-val)*${sf}`;
      return [
        `[${inLabel}]format=rgb24,lutrgb=r='${expr}':g='${expr}':b='${expr}',format=yuv420p[${outLabel}]`,
      ];
    }

    case "high-contrast": {
      if (s <= 0) return [];
      const contrast = (1 + 0.85 * s).toFixed(3);
      const brightness = (-0.06 * s).toFixed(3);
      const saturation = (1 + 0.25 * s).toFixed(3);
      return [
        `[${inLabel}]eq=contrast=${contrast}:brightness=${brightness}:saturation=${saturation}[${outLabel}]`,
      ];
    }

    case "posterize": {
      const levels = Math.max(2, Math.min(12, Math.round(bg.posterizeLevels)));
      const maxStep = levels - 1;
      const expr = `round(val*${maxStep}/255)*255/${maxStep}`;
      return [
        `[${inLabel}]format=rgb24,lutrgb=r='${expr}':g='${expr}':b='${expr}',format=yuv420p[${outLabel}]`,
      ];
    }

    default:
      return [];
  }
}

interface BackgroundFilterGraphParams {
  hasBgImage: boolean;
  bgInputIdx: number;
  vignetteMaskInputIdx: number;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  background: BackgroundConfig;
  imageWidth?: number;
  imageHeight?: number;
  /** When true, generates a single static frame to be looped once downstream (much faster). */
  singleFrame?: boolean;
  /** Optional prefix applied to every internal filter pad label (for collision-free multi-BG graphs). */
  padPrefix?: string;
}

interface BackgroundFilterGraphResult {
  filters: string[];
  outputLabel: string;
}

/**
 * Pure builder for the background layer, image transform (scale & X/Y offset),
 * selected image effect (13 effects), and Dim / colored Vignette overlay.
 */
export function buildBackgroundFilterGraph(
  params: BackgroundFilterGraphParams
): BackgroundFilterGraphResult {
  const {
    hasBgImage,
    bgInputIdx,
    vignetteMaskInputIdx,
    width,
    height,
    fps,
    durationSec,
    imageWidth,
    imageHeight,
    singleFrame = false,
    padPrefix = "",
  } = params;

  const p = padPrefix;
  const bg = normalizeBackgroundConfig(params.background);
  const safeDuration = Math.max(0.5, durationSec).toFixed(3);
  const colorRate = singleFrame ? 1 : fps;
  const colorDur = singleFrame ? "1" : safeDuration;
  const trimSuffix = singleFrame ? "" : `,trim=duration=${safeDuration}`;
  const bgHex = toFfmpegHexColor(bg.color);
  const filters: string[] = [];
  let currentLabel = `${p}bg`;

  const hasRotation = Math.abs(bg.rotation) > 0.001;
  const hasTransform =
    hasRotation ||
    Math.abs(bg.scale - 1) > 0.001 ||
    Math.abs(bg.offsetX) > 0.001 ||
    Math.abs(bg.offsetY) > 0.001;

  // 1. Base background + fit + optional scale/reposition/rotation transform
  if (!hasBgImage) {
    filters.push(
      `color=c=${bgHex}:s=${width}x${height}:r=${colorRate}:d=${colorDur},format=yuv420p[${p}bg]`
    );
  } else if (!hasTransform) {
    if (bg.fit === "contain") {
      filters.push(
        `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgHex},setsar=1${trimSuffix},format=yuv420p[${p}bg]`
      );
    } else if (bg.fit === "blur-fill") {
      filters.push(
        `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
          `crop=${width}:${height},gblur=sigma=28,setsar=1[${p}bgblur]`,
        `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[${p}bgfg]`,
        `[${p}bgblur][${p}bgfg]overlay=(W-w)/2:(H-h)/2${trimSuffix},format=yuv420p[${p}bg]`
      );
    } else {
      filters.push(
        `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
          `crop=${width}:${height},setsar=1${trimSuffix},format=yuv420p[${p}bg]`
      );
    }
  } else {
    const radStr = ((bg.rotation * Math.PI) / 180).toFixed(6);

    // Transformed background image (scale 25%..500%, offsetX/Y -100%..+100%, rotation -180..+180 deg)
    if (bg.fit === "blur-fill") {
      if (hasRotation) {
        if (imageWidth && imageHeight && imageWidth > 0 && imageHeight > 0) {
          const backdrop = computeRotatedBackdropSize({
            canvasW: width,
            canvasH: height,
            imageW: imageWidth,
            imageH: imageHeight,
            rotationDeg: bg.rotation,
            overscan: 1.08,
          });
          filters.push(
            `[${bgInputIdx}:v]scale=${backdrop.drawW}:${backdrop.drawH},rotate=${radStr}:ow=${width}:oh=${height}:c=${bgHex},gblur=sigma=28,setsar=1${trimSuffix}[${p}bgbase]`
          );
        } else {
          const rad = (bg.rotation * Math.PI) / 180;
          const reqW = Math.ceil((width * Math.abs(Math.cos(rad)) + height * Math.abs(Math.sin(rad))) * 1.08);
          const reqH = Math.ceil((width * Math.abs(Math.sin(rad)) + height * Math.abs(Math.cos(rad))) * 1.08);
          filters.push(
            `[${bgInputIdx}:v]scale=${reqW}:${reqH}:force_original_aspect_ratio=increase,rotate=${radStr}:ow=${width}:oh=${height}:c=${bgHex},gblur=sigma=28,setsar=1${trimSuffix}[${p}bgbase]`
          );
        }
      } else {
        filters.push(
          `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
            `crop=${width}:${height},gblur=sigma=28,setsar=1${trimSuffix}[${p}bgbase]`
        );
      }
    } else {
      filters.push(
        `color=c=${bgHex}:s=${width}x${height}:r=${colorRate}:d=${colorDur},setsar=1[${p}bgbase]`
      );
    }

    if (imageWidth && imageHeight && imageWidth > 0 && imageHeight > 0) {
      const rect = computeBackgroundImageRect({
        canvasW: width,
        canvasH: height,
        imageW: imageWidth,
        imageH: imageHeight,
        fit: bg.fit,
        scale: bg.scale,
        offsetX: bg.offsetX,
        offsetY: bg.offsetY,
      });
      if (hasRotation) {
        const cx = Math.round(rect.drawX + rect.drawW / 2);
        const cy = Math.round(rect.drawY + rect.drawH / 2);
        filters.push(
          `[${bgInputIdx}:v]scale=${rect.drawW}:${rect.drawH},format=rgba,rotate=${radStr}:ow=rotw(${radStr}):oh=roth(${radStr}):c=none,setsar=1[${p}bgfg]`,
          `[${p}bgbase][${p}bgfg]overlay=x='${cx}-w/2':y='${cy}-h/2':shortest=1${trimSuffix},format=yuv420p[${p}bg]`
        );
      } else {
        filters.push(
          `[${bgInputIdx}:v]scale=${rect.drawW}:${rect.drawH},setsar=1[${p}bgfg]`,
          `[${p}bgbase][${p}bgfg]overlay=x=${rect.drawX}:y=${rect.drawY}:shortest=1${trimSuffix},format=yuv420p[${p}bg]`
        );
      }
    } else {
      const scaleExpr = bg.scale.toFixed(4);
      const ratioFn = bg.fit === "cover" ? "max" : "min";
      const dx = Math.round(bg.offsetX * width);
      const dy = Math.round(bg.offsetY * height);
      const rotateSuffix = hasRotation
        ? `,format=rgba,rotate=${radStr}:ow=rotw(${radStr}):oh=roth(${radStr}):c=none`
        : "";
      filters.push(
        `[${bgInputIdx}:v]scale='max(2,trunc(iw*${ratioFn}(${width}/iw,${height}/ih)*${scaleExpr}))':'max(2,trunc(ih*${ratioFn}(${width}/iw,${height}/ih)*${scaleExpr}))'${rotateSuffix},setsar=1[${p}bgfg]`,
        `[${p}bgbase][${p}bgfg]overlay=x='(W-w)/2+(${dx})':y='(H-h)/2+(${dy})':shortest=1${trimSuffix},format=yuv420p[${p}bg]`
      );
    }
  }

  // 2. Image effects (only when in image mode)
  if (hasBgImage && bg.effect !== "original") {
    const effectSteps = buildEffectFilters(currentLabel, `${p}bgefx`, bg, width, height, p);
    if (effectSteps.length > 0) {
      filters.push(...effectSteps);
      currentLabel = `${p}bgefx`;
    }
  }

  // 3. Dim or colored Vignette overlay (image mode)
  // Uses RGBA overlay compositing instead of YUV drawbox so dark dim overlays preserve rich color.
  if (hasBgImage && bg.overlayMode === "dim" && bg.overlayOpacity > 0) {
    const dim = Math.max(0, Math.min(0.95, bg.overlayOpacity)).toFixed(3);
    const overlayHex = toFfmpegHexColor(bg.overlayColor);
    filters.push(
      `[${currentLabel}]format=rgba[${p}dimbase]`,
      `color=c=${overlayHex}:s=${width}x${height}:r=${colorRate}:d=${colorDur},format=rgba,colorchannelmixer=aa=${dim}[${p}dimfill]`,
      `[${p}dimbase][${p}dimfill]overlay=0:0:shortest=1,format=yuv420p[${p}bgoverlay]`
    );
    currentLabel = `${p}bgoverlay`;
  } else if (
    hasBgImage &&
    bg.overlayMode === "vignette" &&
    bg.overlayOpacity > 0 &&
    vignetteMaskInputIdx >= 0
  ) {
    const overlayHex = toFfmpegHexColor(bg.overlayColor);
    filters.push(
      `color=c=${overlayHex}:s=${width}x${height}:r=${colorRate}:d=${colorDur},format=rgba[${p}vigfill]`,
      `[${vignetteMaskInputIdx}:v]${singleFrame ? "" : `trim=duration=${safeDuration},`}format=gray[${p}vigmask]`,
      `[${p}vigfill][${p}vigmask]alphamerge[${p}vig]`,
      `[${currentLabel}][${p}vig]overlay=0:0:shortest=1,format=yuv420p[${p}bgoverlay]`
    );
    currentLabel = `${p}bgoverlay`;
  }

  return { filters, outputLabel: currentLabel };
}
