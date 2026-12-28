import type { BackgroundConfig, BackgroundFit, LogoConfig } from "./types.js";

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

export const DEFAULT_BACKGROUND_EXTRAS = {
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
