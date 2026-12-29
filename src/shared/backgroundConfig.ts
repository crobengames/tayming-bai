import type {
  AspectRatio,
  BackgroundConfig,
  BackgroundFit,
  DisplayMode,
  LogoConfig,
} from "./types.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  INACTIVE_LINE_HEIGHT_MULT,
  SLOT_GAP_MULT,
} from "./lyricLayout.js";

/** Vertical (9:16) safe-area boundaries clearing Reels / TikTok / Shorts top & bottom UI chrome. */
export const VERTICAL_SAFE_TOP = 0.15;
export const VERTICAL_SAFE_BOTTOM = 0.75;
const VERTICAL_SAFE_PAD = 0.005;

export type BackgroundOverlayMode = "none" | "dim" | "vignette";

export type BackgroundEffect =
  | "original"
  | "desaturate"
  | "color-tint"
  | "hue-shift"
  | "duotone"
  | "sepia"
  | "blur"
  | "mosaic"
  | "mirror"
  | "tile"
  | "invert"
  | "high-contrast"
  | "posterize";

export type BackgroundMirrorMode = "flip-h" | "flip-v" | "split-lr" | "quad";

export const LOGO_POS_MIN = -0.5;
export const LOGO_POS_MAX = 1.5;

export const BG_SCALE_MIN = 0.25;
export const BG_SCALE_MAX = 5.0;
export const BG_OFFSET_MIN = -1.0;
export const BG_OFFSET_MAX = 1.0;
export const BG_ROTATION_MIN = -180;
export const BG_ROTATION_MAX = 180;
export const BG_MOSAIC_MIN = 4;
export const BG_MOSAIC_MAX = 64;
export const BG_TILE_MIN = 2;
export const BG_TILE_MAX = 6;
export const BG_POSTERIZE_MIN = 2;
export const BG_POSTERIZE_MAX = 12;

export const BACKGROUND_EFFECT_OPTIONS: ReadonlyArray<{
  id: BackgroundEffect;
  label: string;
}> = [
  { id: "original", label: "Original" },
  { id: "desaturate", label: "Desaturate (B&W)" },
  { id: "color-tint", label: "Color Tint" },
  { id: "hue-shift", label: "Hue Shift" },
  { id: "duotone", label: "Duotone" },
  { id: "sepia", label: "Sepia (Vintage)" },
  { id: "blur", label: "Soft Blur" },
  { id: "mosaic", label: "Mosaic (Pixelate)" },
  { id: "mirror", label: "Mirror" },
  { id: "tile", label: "Tile (Grid)" },
  { id: "invert", label: "Invert (Negative)" },
  { id: "high-contrast", label: "High Contrast / Moody" },
  { id: "posterize", label: "Posterize" },
];

export const BACKGROUND_MIRROR_OPTIONS: ReadonlyArray<{
  id: BackgroundMirrorMode;
  label: string;
}> = [
  { id: "flip-h", label: "Flip H" },
  { id: "flip-v", label: "Flip V" },
  { id: "split-lr", label: "Split L/R" },
  { id: "quad", label: "Quad" },
];

const VALID_EFFECTS = new Set<string>(BACKGROUND_EFFECT_OPTIONS.map((opt) => opt.id));
const VALID_MIRROR_MODES = new Set<string>(BACKGROUND_MIRROR_OPTIONS.map((opt) => opt.id));
const VALID_OVERLAY_MODES = new Set<string>(["none", "dim", "vignette"]);
const VALID_FITS = new Set<string>(["cover", "contain", "blur-fill"]);

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function normalizeHexColor(hex: string | undefined, fallback = "#000000"): string {
  const raw = typeof hex === "string" ? hex.trim().replace(/^#/, "") : "";
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase()}`;
  }
  return fallback;
}

export function parseHexRgb(hex: string | undefined, fallback = "#000000"): [number, number, number] {
  const full = normalizeHexColor(hex, fallback).slice(1);
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

export function toFfmpegHexColor(hex: string | undefined, fallback = "#000000"): string {
  return `0x${normalizeHexColor(hex, fallback).slice(1).toUpperCase()}`;
}

export interface AspectRatioMetrics {
  numericAspect: number;
  cssAspectRatio: string;
  refWidth: number;
  refHeight: number;
  isVertical: boolean;
}

export function getAspectRatioMetrics(aspectRatio: AspectRatio): AspectRatioMetrics {
  if (aspectRatio === "9:16") {
    return {
      numericAspect: 9 / 16,
      cssAspectRatio: "9 / 16",
      refWidth: 1080,
      refHeight: 1920,
      isVertical: true,
    };
  }
  if (aspectRatio === "1:1") {
    return {
      numericAspect: 1,
      cssAspectRatio: "1 / 1",
      refWidth: 1080,
      refHeight: 1080,
      isVertical: false,
    };
  }
  return {
    numericAspect: 16 / 9,
    cssAspectRatio: "16 / 9",
    refWidth: 1920,
    refHeight: 1080,
    isVertical: false,
  };
}

export const DEFAULT_BACKGROUND_EXTRAS = {
  imageVisible: true,
  overlayMode: "none" as BackgroundOverlayMode,
  overlayColor: "#000000",
  overlayOpacity: 0.4,
  vignetteSoftness: 0.55,
  effect: "original" as BackgroundEffect,
  effectIntensity: 1,
  effectColor: "#3771c8",
  effectSecondaryColor: "#ff6600",
  hueDegrees: 180,
  mosaicSize: 16,
  mirrorMode: "flip-h" as BackgroundMirrorMode,
  tileCount: 3,
  posterizeLevels: 5,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

export function normalizeBackgroundConfig(
  raw?: Partial<BackgroundConfig> | null
): BackgroundConfig {
  const src = raw ?? {};
  const fit: BackgroundFit =
    typeof src.fit === "string" && VALID_FITS.has(src.fit) ? (src.fit as BackgroundFit) : "cover";

  const legacyDim = clampNumber(src.dimOpacity ?? 0, 0, 0.9, 0);
  const hasExplicitOverlayMode =
    typeof src.overlayMode === "string" && VALID_OVERLAY_MODES.has(src.overlayMode);

  const overlayMode: BackgroundOverlayMode = hasExplicitOverlayMode
    ? (src.overlayMode as BackgroundOverlayMode)
    : legacyDim > 0
      ? "dim"
      : "none";

  const overlayOpacity = clampNumber(
    typeof src.overlayOpacity === "number"
      ? src.overlayOpacity
      : legacyDim > 0
        ? legacyDim
        : DEFAULT_BACKGROUND_EXTRAS.overlayOpacity,
    0,
    0.9,
    DEFAULT_BACKGROUND_EXTRAS.overlayOpacity
  );

  const effect: BackgroundEffect =
    typeof src.effect === "string" && VALID_EFFECTS.has(src.effect)
      ? (src.effect as BackgroundEffect)
      : "original";

  const mirrorMode: BackgroundMirrorMode =
    typeof src.mirrorMode === "string" && VALID_MIRROR_MODES.has(src.mirrorMode)
      ? (src.mirrorMode as BackgroundMirrorMode)
      : "flip-h";

  return {
    mode: src.mode === "image" ? "image" : "color",
    imageVisible: src.imageVisible !== false,
    color: normalizeHexColor(src.color, "#000000"),
    imageAssetId:
      typeof src.imageAssetId === "string" && src.imageAssetId.trim()
        ? src.imageAssetId
        : undefined,
    fit,
    dimOpacity: overlayMode === "dim" ? overlayOpacity : 0,
    overlayMode,
    overlayColor: normalizeHexColor(src.overlayColor, DEFAULT_BACKGROUND_EXTRAS.overlayColor),
    overlayOpacity,
    vignetteSoftness: clampNumber(
      src.vignetteSoftness ?? DEFAULT_BACKGROUND_EXTRAS.vignetteSoftness,
      0.15,
      0.95,
      DEFAULT_BACKGROUND_EXTRAS.vignetteSoftness
    ),
    effect,
    effectIntensity: clampNumber(
      src.effectIntensity ?? DEFAULT_BACKGROUND_EXTRAS.effectIntensity,
      0,
      1,
      DEFAULT_BACKGROUND_EXTRAS.effectIntensity
    ),
    effectColor: normalizeHexColor(src.effectColor, DEFAULT_BACKGROUND_EXTRAS.effectColor),
    effectSecondaryColor: normalizeHexColor(
      src.effectSecondaryColor,
      DEFAULT_BACKGROUND_EXTRAS.effectSecondaryColor
    ),
    hueDegrees: Math.round(
      clampNumber(src.hueDegrees ?? DEFAULT_BACKGROUND_EXTRAS.hueDegrees, 0, 360, 180)
    ),
    mosaicSize: Math.round(
      clampNumber(
        src.mosaicSize ?? DEFAULT_BACKGROUND_EXTRAS.mosaicSize,
        BG_MOSAIC_MIN,
        BG_MOSAIC_MAX,
        DEFAULT_BACKGROUND_EXTRAS.mosaicSize
      )
    ),
    mirrorMode,
    tileCount: Math.round(
      clampNumber(
        src.tileCount ?? DEFAULT_BACKGROUND_EXTRAS.tileCount,
        BG_TILE_MIN,
        BG_TILE_MAX,
        DEFAULT_BACKGROUND_EXTRAS.tileCount
      )
    ),
    posterizeLevels: Math.round(
      clampNumber(
        src.posterizeLevels ?? DEFAULT_BACKGROUND_EXTRAS.posterizeLevels,
        BG_POSTERIZE_MIN,
        BG_POSTERIZE_MAX,
        DEFAULT_BACKGROUND_EXTRAS.posterizeLevels
      )
    ),
    scale: clampNumber(
      src.scale ?? DEFAULT_BACKGROUND_EXTRAS.scale,
      BG_SCALE_MIN,
      BG_SCALE_MAX,
      DEFAULT_BACKGROUND_EXTRAS.scale
    ),
    offsetX: clampNumber(
      src.offsetX ?? DEFAULT_BACKGROUND_EXTRAS.offsetX,
      BG_OFFSET_MIN,
      BG_OFFSET_MAX,
      DEFAULT_BACKGROUND_EXTRAS.offsetX
    ),
    offsetY: clampNumber(
      src.offsetY ?? DEFAULT_BACKGROUND_EXTRAS.offsetY,
      BG_OFFSET_MIN,
      BG_OFFSET_MAX,
      DEFAULT_BACKGROUND_EXTRAS.offsetY
    ),
    rotation: Math.round(
      clampNumber(
        src.rotation ?? DEFAULT_BACKGROUND_EXTRAS.rotation,
        BG_ROTATION_MIN,
        BG_ROTATION_MAX,
        DEFAULT_BACKGROUND_EXTRAS.rotation
      )
    ),
  };
}

export function normalizeLogoConfig(raw?: Partial<LogoConfig> | null): LogoConfig {
  const src = raw ?? {};
  return {
    enabled: Boolean(src.enabled),
    assetId: typeof src.assetId === "string" && src.assetId.trim() ? src.assetId : undefined,
    x: clampNumber(src.x ?? 0.9, LOGO_POS_MIN, LOGO_POS_MAX, 0.9),
    y: clampNumber(src.y ?? 0.12, LOGO_POS_MIN, LOGO_POS_MAX, 0.12),
    widthPct: clampNumber(src.widthPct ?? 0.12, 0.04, 0.5, 0.12),
    opacity: clampNumber(src.opacity ?? 0.9, 0.05, 1, 0.9),
  };
}

export interface PositionPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  isSafeArea?: boolean;
  title?: string;
}

export interface LogoCornerPreset extends PositionPreset {
  id:
    | "top-left"
    | "top-right"
    | "center"
    | "bottom-left"
    | "bottom-right"
    | "safe-top-left"
    | "safe-top"
    | "safe-top-right"
    | "safe-bottom-left"
    | "safe-bottom"
    | "safe-bottom-right";
}

/**
 * Computes scale- and aspect-ratio-aware corner presets for the logo overlay so the logo's
 * outer edge sits cleanly inside each corner with a uniform ~0.89% short-edge (~10px at 1080p) margin.
 * In 9:16 vertical mode, also appends Safe Top and Safe Bot presets centered horizontally inside
 * [VERTICAL_SAFE_TOP, VERTICAL_SAFE_BOTTOM].
 */
export function computeLogoCornerPresets(params: {
  widthPct: number;
  aspectRatio: AspectRatio;
  logoWidth?: number;
  logoHeight?: number;
}): LogoCornerPreset[] {
  const widthPct = clampNumber(params.widthPct, 0.04, 0.5, 0.12);
  const { numericAspect: videoAspect, isVertical } = getAspectRatioMetrics(params.aspectRatio);
  const logoAspect =
    params.logoWidth && params.logoHeight && params.logoWidth > 0 && params.logoHeight > 0
      ? params.logoHeight / params.logoWidth
      : 1;

  // Uniform physical edge margin (~9.6px on 1080p regardless of aspect ratio)
  const shortEdgeMargin = 0.005 * (16 / 9);
  const marginX = videoAspect < 1 ? shortEdgeMargin : shortEdgeMargin / videoAspect;
  const marginY = videoAspect < 1 ? shortEdgeMargin * videoAspect : shortEdgeMargin;

  const halfW = widthPct / 2;
  const halfH = (widthPct * videoAspect * logoAspect) / 2;

  const xLeft = Number(Math.min(0.5, Math.max(0, halfW + marginX)).toFixed(4));
  const xRight = Number((1 - xLeft).toFixed(4));
  const yTop = Number(Math.min(0.5, Math.max(0, halfH + marginY)).toFixed(4));
  const yBottom = Number((1 - yTop).toFixed(4));

  const presets: LogoCornerPreset[] = [
    { id: "top-left", label: "Top L", x: xLeft, y: yTop },
    { id: "top-right", label: "Top R", x: xRight, y: yTop },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom-left", label: "Bot L", x: xLeft, y: yBottom },
    { id: "bottom-right", label: "Bot R", x: xRight, y: yBottom },
  ];

  if (isVertical) {
    const safeTopY = Number(
      Math.min(0.5, Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + halfH + marginY)).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(0.5, Math.min(VERTICAL_SAFE_BOTTOM, VERTICAL_SAFE_BOTTOM - halfH - marginY)).toFixed(4)
    );
    presets.push(
      {
        id: "safe-top-left",
        label: "Safe Top L",
        x: xLeft,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Top Left — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-top-right",
        label: "Safe Top R",
        x: xRight,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Top Right — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom-left",
        label: "Safe Bot L",
        x: xLeft,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Bottom Left — clears 9:16 bottom UI (25%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      },
      {
        id: "safe-bottom-right",
        label: "Safe Bot R",
        x: xRight,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Bottom Right — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

/**
 * Computes position presets for the Audio Visualizer.
 * In 9:16, appends element-height-aware Safe Top and Safe Bot centered presets.
 */
export function computeVisualizerPositionPresets(params: {
  aspectRatio: AspectRatio;
  heightPct: number;
}): PositionPreset[] {
  const presets: PositionPreset[] = [
    { id: "top", label: "Top", x: 0.5, y: 0.14 },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom", label: "Bottom", x: 0.5, y: 0.88 },
  ];

  if (params.aspectRatio === "9:16") {
    const halfH = clampNumber(params.heightPct, 0.04, 0.4, 0.12) / 2;
    const safeTopY = Number(
      Math.min(0.5, Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + halfH + VERTICAL_SAFE_PAD)).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(
        0.5,
        Math.min(VERTICAL_SAFE_BOTTOM, VERTICAL_SAFE_BOTTOM - halfH - VERTICAL_SAFE_PAD)
      ).toFixed(4)
    );
    presets.push(
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

/**
 * Computes position presets for the Lyrics block.
 * In 9:16, appends Safe Top and Safe Bot centered presets sized to keep the full active +
 * context block (accounting for displayMode, fontSizePx, and 2-line wrapping) strictly inside
 * [VERTICAL_SAFE_TOP, VERTICAL_SAFE_BOTTOM].
 */
export function computeLyricsPositionPresets(params: {
  aspectRatio: AspectRatio;
  displayMode: DisplayMode;
  fontSizePx: number;
  activeLines?: number;
  contextLines?: number;
}): PositionPreset[] {
  const presets: PositionPreset[] = [
    { id: "top", label: "Top", x: 0.5, y: 0.18 },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom", label: "Bottom", x: 0.5, y: 0.8 },
  ];

  if (params.aspectRatio === "9:16") {
    const refHeight = 1920;
    const fontPx = clampNumber(params.fontSizePx, 20, 120, 52);
    const activeLines = Math.max(1, params.activeLines ?? 2);
    const contextLines = Math.max(1, params.contextLines ?? 2);

    const activeHalfPx = (activeLines * ACTIVE_LINE_HEIGHT_MULT * fontPx) / 2;
    const contextExtraPx =
      SLOT_GAP_MULT * fontPx + contextLines * INACTIVE_LINE_HEIGHT_MULT * fontPx;

    const topExtentPx =
      params.displayMode === "three-line" ? activeHalfPx + contextExtraPx : activeHalfPx;
    const bottomExtentPx =
      params.displayMode === "single" ? activeHalfPx : activeHalfPx + contextExtraPx;

    const safeTopY = Number(
      Math.min(
        0.5,
        Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + topExtentPx / refHeight + VERTICAL_SAFE_PAD)
      ).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(
        0.5,
        Math.min(
          VERTICAL_SAFE_BOTTOM,
          VERTICAL_SAFE_BOTTOM - bottomExtentPx / refHeight - VERTICAL_SAFE_PAD
        )
      ).toFixed(4)
    );

    presets.push(
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

export interface BackgroundImageRect {
  drawW: number;
  drawH: number;
  drawX: number;
  drawY: number;
}

/**
 * Pure geometry helper computing the foreground image draw rectangle inside the canvas.
 * Shared between the Canvas2D preview renderer and FFmpeg filter graph builder for 1:1 parity.
 */
export function computeBackgroundImageRect(params: {
  canvasW: number;
  canvasH: number;
  imageW: number;
  imageH: number;
  fit: BackgroundFit;
  scale: number;
  offsetX: number;
  offsetY: number;
}): BackgroundImageRect {
  const canvasW = Math.max(1, params.canvasW);
  const canvasH = Math.max(1, params.canvasH);
  const imageW = Math.max(1, params.imageW);
  const imageH = Math.max(1, params.imageH);
  const scale = clampNumber(params.scale, BG_SCALE_MIN, BG_SCALE_MAX, 1);
  const offsetX = clampNumber(params.offsetX, BG_OFFSET_MIN, BG_OFFSET_MAX, 0);
  const offsetY = clampNumber(params.offsetY, BG_OFFSET_MIN, BG_OFFSET_MAX, 0);

  const baseRatio =
    params.fit === "cover"
      ? Math.max(canvasW / imageW, canvasH / imageH)
      : Math.min(canvasW / imageW, canvasH / imageH);

  const drawW = Math.max(2, Math.round(imageW * baseRatio * scale));
  const drawH = Math.max(2, Math.round(imageH * baseRatio * scale));
  const drawX = Math.round((canvasW - drawW) / 2 + offsetX * canvasW);
  const drawY = Math.round((canvasH - drawH) / 2 + offsetY * canvasH);

  return { drawW, drawH, drawX, drawY };
}

/**
 * Steps a rotation angle by deltaDeg (e.g. -90 or +90) and wraps cleanly into [-180, 180].
 */
export function stepBackgroundRotation(currentDeg: number, deltaDeg: number): number {
  const safeCurr = Number.isFinite(currentDeg) ? currentDeg : 0;
  let next = ((((safeCurr + deltaDeg + 180) % 360) + 360) % 360) - 180;
  if (next === -180 && deltaDeg > 0) next = 180;
  return Math.round(next);
}

/**
 * Computes scaled image dimensions for a full-bleed Blur Fill backdrop rotated by rotationDeg
 * so all 4 canvas corners remain completely covered at any angle (shared by Canvas2D & FFmpeg).
 */
export function computeRotatedBackdropSize(params: {
  canvasW: number;
  canvasH: number;
  imageW: number;
  imageH: number;
  rotationDeg: number;
  overscan?: number;
}): { drawW: number; drawH: number } {
  const canvasW = Math.max(1, params.canvasW);
  const canvasH = Math.max(1, params.canvasH);
  const imageW = Math.max(1, params.imageW);
  const imageH = Math.max(1, params.imageH);
  const overscan = params.overscan ?? 1.08;
  const rad = (clampNumber(params.rotationDeg, BG_ROTATION_MIN, BG_ROTATION_MAX, 0) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  const reqW = canvasW * absCos + canvasH * absSin;
  const reqH = canvasW * absSin + canvasH * absCos;
  const ratio = Math.max(reqW / imageW, reqH / imageH) * overscan;

  return {
    drawW: Math.max(2, Math.round(imageW * ratio)),
    drawH: Math.max(2, Math.round(imageH * ratio)),
  };
}

/**
 * Smoothstep radial vignette falloff shared between Canvas2D and FFmpeg PGM mask generation.
 * normDist: 0 at center, ~0.707 at edge midpoints, 1.0 at frame corners.
 */
export function computeVignetteAlpha(
  normDist: number,
  softness: number,
  strength: number
): number {
  const safeStrength = clampNumber(strength, 0, 1, 0);
  if (safeStrength <= 0) return 0;

  const safeSoftness = clampNumber(softness, 0.15, 0.95, 0.55);
  const inner = Math.max(0.05, Math.min(0.75, 0.74 - safeSoftness * 0.6));
  const outer = 1.02;
  const t = Math.max(0, Math.min(1, (normDist - inner) / (outer - inner)));
  const smooth = t * t * (3 - 2 * t);
  return smooth * safeStrength;
}
