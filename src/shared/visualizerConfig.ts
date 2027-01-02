import { clampNumber, normalizeHexColor } from "./colorUtils.js";
import { cloneGradientColors, type GradientDirection } from "./lyricsConfig.js";

export type VisualizerStyle =
  | "bars"
  | "mirror-bars"
  | "wave"
  | "line"
  | "spectrum-area"
  | "mirror-spectrum"
  | "led-bars"
  | "mirror-led-bars"
  | "radial";

export type VisualizerDetailMode = "smooth" | "detailed";

export const VISUALIZER_STYLE_OPTIONS: ReadonlyArray<{
  id: VisualizerStyle;
  label: string;
  description: string;
}> = [
  { id: "bars", label: "Bars", description: "Vertical frequency bars / stepped EQ spectrum" },
  { id: "mirror-bars", label: "Mirror Bars", description: "Symmetric mirrored frequency bars" },
  { id: "wave", label: "Wave", description: "Mirrored waveform columns / stereo wave ribbon" },
  { id: "line", label: "Line", description: "Smooth flowing curve / stereo oscilloscope trace" },
  { id: "spectrum-area", label: "Spectrum", description: "Filled frequency mountain curve" },
  { id: "mirror-spectrum", label: "Mirror Spec", description: "Symmetric mirrored frequency mountain" },
  { id: "led-bars", label: "LED Bars", description: "Segmented retro LED bars with peak caps" },
  { id: "mirror-led-bars", label: "Mirror LED", description: "Mirrored segmented LED bars with peak caps" },
  { id: "radial", label: "Radial Ring", description: "Circular spectrum bars around a ring" },
] as const;

export const VISUALIZER_DETAIL_OPTIONS: ReadonlyArray<{
  id: VisualizerDetailMode;
  label: string;
  description: string;
}> = [
  {
    id: "smooth",
    label: "Smooth",
    description: "Clean stylized look (discrete bars, wave columns, smooth curve)",
  },
  {
    id: "detailed",
    label: "Detailed",
    description: "High-detail stereo & raw FFT look (stepped EQ, translucent ribbon, twin-wire trace)",
  },
] as const;

const VALID_VISUALIZER_STYLES = new Set<VisualizerStyle>(
  VISUALIZER_STYLE_OPTIONS.map((opt) => opt.id)
);

export const VISUALIZER_MIN_HEIGHT_PCT = 0.04;
export const VISUALIZER_MAX_HEIGHT_PCT = 0.85;

export interface VisualizerConfig {
  enabled: boolean;
  style: VisualizerStyle;
  detailMode?: VisualizerDetailMode;
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  widthPct: number; // 0.2..1 fraction of video width
  heightPct: number; // 0.05..0.85 fraction of video height
  color: string; // solid color
  colorMode: "solid" | "gradient";
  gradientColors: string[]; // 2..8 hex colors
  gradientDirection: GradientDirection;
  opacity: number; // 0.1..1
  /** Optional: hide visualizer while the Title Card is visible (smooth crossfade; ignores "Always Show"). Default false. */
  hideDuringTitleCard?: boolean;
  /** Optional: hide visualizer while the End Card is visible (smooth crossfade). Default false. */
  hideDuringEndCard?: boolean;
}

export const DEFAULT_VISUALIZER_CONFIG: VisualizerConfig = {
  enabled: true,
  style: "led-bars",
  detailMode: "detailed",
  x: 0.5,
  y: 0.88,
  widthPct: 0.65,
  heightPct: 0.12,
  color: "#ff6600",
  colorMode: "gradient",
  gradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  gradientDirection: "horizontal",
  opacity: 0.85,
  hideDuringTitleCard: false,
  hideDuringEndCard: false,
};

export function normalizeVisualizerConfig(
  raw?: Partial<VisualizerConfig> | null
): VisualizerConfig {
  const src = raw ?? {};
  const rawStyle = src.style as string | undefined;
  let style: VisualizerStyle = DEFAULT_VISUALIZER_CONFIG.style;
  let detailMode: VisualizerDetailMode =
    src.detailMode === "detailed"
      ? "detailed"
      : src.detailMode === "smooth"
        ? "smooth"
        : rawStyle === undefined
          ? (DEFAULT_VISUALIZER_CONFIG.detailMode ?? "detailed")
          : "smooth";

  // Seamless migration for any saved projects/presets using intermediate style IDs
  if (rawStyle === "ribbon") {
    style = "wave";
    detailMode = "detailed";
  } else if (rawStyle === "oscilloscope") {
    style = "line";
    detailMode = "detailed";
  } else if (typeof rawStyle === "string" && VALID_VISUALIZER_STYLES.has(rawStyle as VisualizerStyle)) {
    style = rawStyle as VisualizerStyle;
  }

  return {
    ...DEFAULT_VISUALIZER_CONFIG,
    ...src,
    enabled: Boolean(src.enabled ?? DEFAULT_VISUALIZER_CONFIG.enabled),
    style,
    detailMode,
    x: clampNumber(src.x ?? DEFAULT_VISUALIZER_CONFIG.x, 0, 1, DEFAULT_VISUALIZER_CONFIG.x),
    y: clampNumber(src.y ?? DEFAULT_VISUALIZER_CONFIG.y, 0, 1, DEFAULT_VISUALIZER_CONFIG.y),
    widthPct: clampNumber(
      src.widthPct ?? DEFAULT_VISUALIZER_CONFIG.widthPct,
      0.1,
      1,
      DEFAULT_VISUALIZER_CONFIG.widthPct
    ),
    heightPct: clampNumber(
      src.heightPct ?? DEFAULT_VISUALIZER_CONFIG.heightPct,
      VISUALIZER_MIN_HEIGHT_PCT,
      VISUALIZER_MAX_HEIGHT_PCT,
      DEFAULT_VISUALIZER_CONFIG.heightPct
    ),
    color: normalizeHexColor(src.color, DEFAULT_VISUALIZER_CONFIG.color),
    colorMode: src.colorMode === "solid" ? "solid" : "gradient",
    gradientColors: cloneGradientColors(
      src.gradientColors,
      DEFAULT_VISUALIZER_CONFIG.gradientColors
    ),
    gradientDirection: src.gradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(
      src.opacity ?? DEFAULT_VISUALIZER_CONFIG.opacity,
      0.05,
      1,
      DEFAULT_VISUALIZER_CONFIG.opacity
    ),
    hideDuringTitleCard: Boolean(src.hideDuringTitleCard),
    hideDuringEndCard: Boolean(src.hideDuringEndCard),
  };
}
