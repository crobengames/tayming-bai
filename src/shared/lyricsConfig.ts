import { clampNumber, normalizeHexColor } from "./colorUtils.js";
import {
  DEFAULT_INSTRUMENTAL_BREAK_CONFIG,
  normalizeInstrumentalBreakConfig,
  type InstrumentalBreakConfig,
} from "./instrumentalBreak.js";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  cloneCharBackgroundConfig,
  hasActiveCharBackground,
  isAdvancedTransition,
  normalizeCharBackgroundConfig,
  normalizeLyricsTransitionEffect,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  type CharBackgroundConfig,
  type LyricsTransitionEffect,
  type TextIdleConfig,
  type TextTransitionOptions,
} from "./textEffects.js";

export type DisplayMode = "single" | "current-next" | "three-line" | "videoke-2line";
export type KaraokeEffectMode = "wipe" | "step";
export type KaraokeTimingUnit = "syllable" | "word";
export type TextAlign = "left" | "center" | "right";
export type GradientDirection = "horizontal" | "vertical";

export const MIN_KARAOKE_LEAD_IN_MS = -1000;
export const MAX_KARAOKE_LEAD_IN_MS = 1000;
export const MAX_GRADIENT_COLORS = 8;

export interface LyricWordTiming {
  text: string;
  startSec: number;
  endSec: number;
}

export interface LyricCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  /** Optional per-word or per-syllable timed tokens (Gemini Word Sync, Enhanced LRC, or manual edits). */
  words?: LyricWordTiming[];
  /** Optional per-cue font family override. When omitted, inherits LyricsStyleConfig.fontFamily. */
  fontFamily?: string;
}

export interface LyricsStyleConfig {
  enabled: boolean;
  displayMode: DisplayMode;
  transitionEffect: LyricsTransitionEffect;
  transitionMs: number; // 100..600
  inactiveOpacity: number; // 0.2..0.75
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  fontFamily: string;
  monochromeEmoji: boolean;
  fontSizePx: number; // relative to 1080p short/reference height (scaled cleanly on export & preview)
  bold: boolean;
  textColor: string;
  textColorMode: "solid" | "gradient";
  textGradientColors: string[]; // 2..8 hex colors (applied to active line)
  textGradientDirection: GradientDirection;
  align: TextAlign;
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowColor: string;
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  fadeMs: number; // kept in sync with transitionMs for backwards compatibility
  karaokeEnabled: boolean;
  karaokeMode: KaraokeEffectMode;
  karaokeUnit: KaraokeTimingUnit;
  karaokeHighlightColor: string;
  karaokeHighlightColorMode: "solid" | "gradient";
  karaokeHighlightGradientColors: string[];
  karaokeHighlightGradientDirection: GradientDirection;
  karaokeLeadInMs: number; // -1000..1000ms (+ = earlier anticipation, - = delayed later; 0 = exact beat)
  karaokeCountdownEnabled: boolean;
  karaokeCountdownColor: string;
  /** Letter spacing in 1080p reference pixels (-8..32). */
  letterSpacingPx?: number;
  /** Extra options for kinetic/typewriter transitions (unit, cursor, reverseExit). */
  transitionOptions?: TextTransitionOptions;
  /** Continuous still/idle animation applied while lyrics are visible. */
  idleEffect?: TextIdleConfig;
  /** Optional per-character / per-word / custom cutout background images. */
  charBackground?: CharBackgroundConfig;
  /** Optional indicator displayed during long instrumental breaks (off by default). */
  instrumentalBreak?: InstrumentalBreakConfig;
}

export const DEFAULT_LYRICS_STYLE: LyricsStyleConfig = {
  enabled: true,
  displayMode: "three-line",
  transitionEffect: "scroll",
  transitionMs: 280,
  inactiveOpacity: 0.42,
  x: 0.5,
  y: 0.5,
  maxWidthPct: 0.82,
  fontFamily: "Segoe UI",
  monochromeEmoji: true,
  fontSizePx: 52,
  bold: true,
  textColor: "#ffffff",
  textColorMode: "solid",
  textGradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  textGradientDirection: "horizontal",
  align: "center",
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "#000000",
  shadowDepth: 0,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
  fadeMs: 280,
  karaokeEnabled: false,
  karaokeMode: "wipe",
  karaokeUnit: "syllable",
  karaokeHighlightColor: "#00b4ff",
  karaokeHighlightColorMode: "solid",
  karaokeHighlightGradientColors: ["#00b4ff", "#00e5ff", "#ffd400"],
  karaokeHighlightGradientDirection: "horizontal",
  karaokeLeadInMs: 0,
  karaokeCountdownEnabled: false,
  karaokeCountdownColor: "#ffd400",
  letterSpacingPx: 0,
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  instrumentalBreak: { ...DEFAULT_INSTRUMENTAL_BREAK_CONFIG },
};

export function cloneGradientColors(
  raw: unknown,
  fallback: readonly string[]
): string[] {
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw
      .slice(0, MAX_GRADIENT_COLORS)
      .map((c, idx) =>
        normalizeHexColor(typeof c === "string" ? c : undefined, fallback[idx % fallback.length])
      );
  }
  return [...fallback];
}

export function normalizeLyricsStyleConfig(
  raw?: Partial<LyricsStyleConfig> | null
): LyricsStyleConfig {
  const src = raw ?? {};
  const rawTransitionMs =
    typeof src.transitionMs === "number"
      ? src.transitionMs
      : typeof src.fadeMs === "number"
        ? src.fadeMs
        : DEFAULT_LYRICS_STYLE.transitionMs;
  const transitionMs = Math.round(
    clampNumber(rawTransitionMs, 0, 2500, DEFAULT_LYRICS_STYLE.transitionMs)
  );
  const displayMode: DisplayMode =
    src.displayMode === "single" ||
    src.displayMode === "current-next" ||
    src.displayMode === "three-line" ||
    src.displayMode === "videoke-2line"
      ? src.displayMode
      : DEFAULT_LYRICS_STYLE.displayMode;
  const transitionEffect: LyricsTransitionEffect = normalizeLyricsTransitionEffect(
    src.transitionEffect
  );
  const align: TextAlign =
    src.align === "left" || src.align === "right" || src.align === "center"
      ? src.align
      : DEFAULT_LYRICS_STYLE.align;

  return {
    ...DEFAULT_LYRICS_STYLE,
    ...src,
    enabled: src.enabled !== false,
    displayMode,
    transitionEffect,
    transitionMs,
    fadeMs: transitionMs,
    inactiveOpacity: clampNumber(
      src.inactiveOpacity ?? DEFAULT_LYRICS_STYLE.inactiveOpacity,
      0.1,
      1,
      DEFAULT_LYRICS_STYLE.inactiveOpacity
    ),
    x: clampNumber(src.x ?? DEFAULT_LYRICS_STYLE.x, 0, 1, DEFAULT_LYRICS_STYLE.x),
    y: clampNumber(src.y ?? DEFAULT_LYRICS_STYLE.y, 0, 1, DEFAULT_LYRICS_STYLE.y),
    maxWidthPct: clampNumber(
      src.maxWidthPct ?? DEFAULT_LYRICS_STYLE.maxWidthPct,
      0.2,
      1,
      DEFAULT_LYRICS_STYLE.maxWidthPct
    ),
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : DEFAULT_LYRICS_STYLE.fontFamily,
    monochromeEmoji: src.monochromeEmoji !== false,
    fontSizePx: Math.round(
      clampNumber(
        src.fontSizePx ?? DEFAULT_LYRICS_STYLE.fontSizePx,
        12,
        200,
        DEFAULT_LYRICS_STYLE.fontSizePx
      )
    ),
    bold: src.bold !== false,
    textColor: normalizeHexColor(src.textColor, DEFAULT_LYRICS_STYLE.textColor),
    textColorMode: src.textColorMode === "gradient" ? "gradient" : "solid",
    textGradientColors: cloneGradientColors(
      src.textGradientColors,
      DEFAULT_LYRICS_STYLE.textGradientColors
    ),
    textGradientDirection: src.textGradientDirection === "vertical" ? "vertical" : "horizontal",
    align,
    outlineColor: normalizeHexColor(src.outlineColor, DEFAULT_LYRICS_STYLE.outlineColor),
    outlineWidth: clampNumber(
      src.outlineWidth ?? DEFAULT_LYRICS_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_LYRICS_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(src.shadowColor, DEFAULT_LYRICS_STYLE.shadowColor),
    shadowDepth: clampNumber(
      src.shadowDepth ?? DEFAULT_LYRICS_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_LYRICS_STYLE.shadowDepth
    ),
    boxEnabled: Boolean(src.boxEnabled),
    boxColor: normalizeHexColor(src.boxColor, DEFAULT_LYRICS_STYLE.boxColor),
    boxOpacity: clampNumber(
      src.boxOpacity ?? DEFAULT_LYRICS_STYLE.boxOpacity,
      0,
      1,
      DEFAULT_LYRICS_STYLE.boxOpacity
    ),
    karaokeEnabled: Boolean(src.karaokeEnabled),
    karaokeMode: src.karaokeMode === "step" ? "step" : "wipe",
    karaokeUnit: src.karaokeUnit === "word" ? "word" : "syllable",
    karaokeHighlightColor: normalizeHexColor(
      src.karaokeHighlightColor,
      DEFAULT_LYRICS_STYLE.karaokeHighlightColor
    ),
    karaokeHighlightColorMode:
      src.karaokeHighlightColorMode === "gradient" ? "gradient" : "solid",
    karaokeHighlightGradientColors: cloneGradientColors(
      src.karaokeHighlightGradientColors,
      DEFAULT_LYRICS_STYLE.karaokeHighlightGradientColors
    ),
    karaokeHighlightGradientDirection:
      src.karaokeHighlightGradientDirection === "vertical" ? "vertical" : "horizontal",
    karaokeLeadInMs: Math.round(
      clampNumber(
        src.karaokeLeadInMs ?? DEFAULT_LYRICS_STYLE.karaokeLeadInMs,
        MIN_KARAOKE_LEAD_IN_MS,
        MAX_KARAOKE_LEAD_IN_MS,
        DEFAULT_LYRICS_STYLE.karaokeLeadInMs
      )
    ),
    karaokeCountdownEnabled: Boolean(src.karaokeCountdownEnabled),
    karaokeCountdownColor: normalizeHexColor(
      src.karaokeCountdownColor,
      DEFAULT_LYRICS_STYLE.karaokeCountdownColor
    ),
    letterSpacingPx: clampNumber(src.letterSpacingPx ?? 0, -8, 32, 0),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
    instrumentalBreak: normalizeInstrumentalBreakConfig(src.instrumentalBreak),
  };
}

export function hasAdvancedLyricsFeatures(style?: Partial<LyricsStyleConfig> | null): boolean {
  if (!style) return false;
  if (isAdvancedTransition(style.transitionEffect)) return true;
  if (style.idleEffect && style.idleEffect.effect !== "none" && style.idleEffect.intensity > 0.001) {
    return true;
  }
  if (hasActiveCharBackground(style.charBackground)) return true;
  if (typeof style.letterSpacingPx === "number" && Math.abs(style.letterSpacingPx) > 0.01) {
    return true;
  }
  return false;
}
