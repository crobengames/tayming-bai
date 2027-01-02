import { clampNumber, normalizeHexColor } from "./colorUtils.js";
import {
  cloneGradientColors,
  type GradientDirection,
  type LyricsStyleConfig,
  type TextAlign,
} from "./lyricsConfig.js";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  cloneCharBackgroundConfig,
  hasActiveCharBackground,
  isAdvancedTransition,
  normalizeCardTransitionEffect,
  normalizeCharBackgroundConfig,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  type CardTransitionEffect,
  type CharBackgroundConfig,
  type TextIdleConfig,
  type TextTransitionOptions,
} from "./textEffects.js";

export type TitleCardBehavior = "auto" | "manual" | "always" | "custom";
export type EndCardBehavior = "auto" | "manual" | "custom";
export type TitleCardTransition = CardTransitionEffect;
export type CardSubtextEntryOrder = "together" | "sequential";
export type SubtextEntryTimingMode =
  | "match-card"
  | "together"
  | "after-previous"
  | "custom-delay";
export type CardDeadAirMode = "none" | "auto-fit" | "fixed";
export type CardHeightMode = "auto" | "custom";
export type CardVerticalAlign = "top" | "center" | "bottom" | "space-between";
export type SubtextPositionMode =
  | "flow"
  | "pin-top"
  | "pin-center"
  | "pin-bottom"
  | "free";

export const MAX_CARD_SUBTEXTS = 8;

export interface CardSubtextTextItem {
  id: string;
  text: string;
}

export interface TitleCardText {
  title: string;
  /** Legacy primary subtext string kept in sync with subtexts[0]?.text for backwards compatibility. */
  subtext: string;
  /** Ordered list of 0..8 independent subtexts. */
  subtexts?: CardSubtextTextItem[];
}

export type SubtextColorSource = "match-title" | "custom";

export interface CardSubtextStyleConfig {
  id: string;
  /** Optional font family override; undefined inherits the card's fontFamily. */
  fontFamily?: string;
  fontSizePx: number; // 14..200 (UI slider 16..140, matching Main Title)
  bold: boolean;
  /** Live color inheritance: "match-title" tracks the card's Title Color / Gradient; "custom" uses per-subtext color fields. */
  colorSource?: SubtextColorSource;
  color: string;
  colorMode: "solid" | "gradient";
  gradientColors: string[];
  gradientDirection: GradientDirection;
  opacity: number; // 0.2..1
  gapPx: number; // -32..96 (negative allows overlapping collage rows)
  letterSpacingPx: number; // -8..32
  lineHeightMult: number; // 0.85..1.8
  /** Placement mode: stacked flow, pinned to Card Box edge/center, or free X/Y position. */
  positionMode?: SubtextPositionMode;
  /** Normalized X (0..1) used when positionMode === "free". */
  freeX?: number;
  /** Normalized Y (0..1) used when positionMode === "free". */
  freeY?: number;
  /** Optional per-subtext horizontal text alignment override. */
  alignOverride?: TextAlign | "match-card";
  /** Controls whether this subtext enters with the title, waits for previous block, or uses custom delay. */
  entryTimingMode?: SubtextEntryTimingMode;
  /** Stroke & shadow override: match-title inherits card outline/shadow, custom uses per-subtext controls. */
  strokeShadowMode?: "match-title" | "custom";
  outlineColor?: string;
  outlineWidth?: number; // 0..12
  shadowColor?: string;
  shadowDepth?: number; // 0..12
  transitionMode: "match-title" | "custom";
  transitionEffect: TitleCardTransition;
  transitionMs: number; // 100..2000
  transitionOptions: TextTransitionOptions;
  idleMode: "match-title" | "custom";
  idleEffect: TextIdleConfig;
  charBgMode: "match-title" | "custom";
  charBackground: CharBackgroundConfig;
}

export interface CardVisualStyleConfig {
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  /** Card height bounds mode: "auto" wraps content tightly; "custom" defines a box height for vertical alignment & edge pinning. */
  boxHeightMode?: CardHeightMode;
  /** Normalized card bounds height (0.15..0.95) used when boxHeightMode === "custom". */
  boxHeightPct?: number;
  /** Vertical distribution of Flow blocks inside the Card Box when boxHeightMode === "custom". */
  verticalAlign?: CardVerticalAlign;
  align: TextAlign;
  fontFamily: string;
  monochromeEmoji: boolean;
  titleFontSizePx: number; // relative to 1080p short edge
  titleBold: boolean;
  titleColor: string;
  titleColorMode: "solid" | "gradient";
  titleGradientColors: string[]; // 2..8 hex colors
  titleGradientDirection: GradientDirection;
  titleLetterSpacingPx?: number; // -8..32
  titleLineHeightMult?: number; // 0.85..1.8
  subtextFontSizePx: number; // relative to 1080p short edge (matches title range up to 200)
  subtextBold: boolean;
  subtextColor: string;
  subtextOpacity: number; // 0.2..1
  subtextGapPx: number; // -32..96 (relative to 1080p short edge)
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowColor: string;
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  /** Default entry sequencing for subtexts: together with title, or one after another. */
  subtextEntryOrder?: CardSubtextEntryOrder;
  /** Pause (or slight overlap when negative) in ms between sequential blocks (-1000..3000). */
  subtextSequenceGapMs?: number;
  /** Extra options for kinetic/typewriter transitions on the Main Title. */
  transitionOptions?: TextTransitionOptions;
  /** Continuous still/idle animation on the Main Title. */
  idleEffect?: TextIdleConfig;
  /** Optional cutout background images on the Main Title. */
  charBackground?: CharBackgroundConfig;
  /** Per-subtext independent style & effect configurations (matched by id with positional fallback). */
  subtextStyles?: CardSubtextStyleConfig[];
}

export interface TitleCardConfig extends CardVisualStyleConfig {
  enabled: boolean;
  behavior: TitleCardBehavior;
  minDurationSec: number; // 0.5..15 (default 2.0)
  skipIfIntroTooShort: boolean; // default true
  manualDurationSec: number; // 0.5..60 (default 4.0)
  transitionEffect: TitleCardTransition; // default "fade"
  transitionMs: number; // 100..2000 (default 500)
  animateIn: boolean; // default false (starts visible at clip start, fades out by default)
  /** Optional silent padding before music starts so the Title Card fits cleanly without overlapping lyrics. */
  introDeadAirMode?: CardDeadAirMode; // default "none"
  /** Fixed silent intro duration in seconds (0.5..15) when introDeadAirMode === "fixed". */
  introDeadAirSec?: number;
  /** Custom Master Time start (seconds >= 0) when behavior === "custom" (set by NLE timeline drag/resize). */
  customStartSec?: number;
  /** Custom Master Time end (seconds > customStartSec) when behavior === "custom". */
  customEndSec?: number;
}

export interface EndCardConfig extends CardVisualStyleConfig {
  enabled: boolean;
  behavior: EndCardBehavior;
  minDurationSec: number; // 0.5..15 (default 2.0)
  skipIfOutroTooShort: boolean; // default true
  manualDurationSec: number; // 0.5..60 (default 4.0)
  transitionEffect: TitleCardTransition; // default "fade"
  transitionMs: number; // 100..2000 (default 500)
  animateOut: boolean; // default false (fades in after last lyric, holds through final frame)
  /** Optional silent padding after music ends so the End Card fits cleanly without overlapping lyrics. */
  outroDeadAirMode?: CardDeadAirMode; // default "none"
  /** Fixed silent outro duration in seconds (0.5..15) when outroDeadAirMode === "fixed". */
  outroDeadAirSec?: number;
  /** Custom Master Time start (seconds >= 0) when behavior === "custom" (set by NLE timeline drag/resize). */
  customStartSec?: number;
  /** Custom Master Time end (seconds > customStartSec) when behavior === "custom". */
  customEndSec?: number;
}

export const DEFAULT_TITLE_CARD_TEXT: TitleCardText = {
  title: "",
  subtext: "",
};

export const DEFAULT_END_CARD_TEXT: TitleCardText = {
  title: "",
  subtext: "",
};

export const DEFAULT_END_CARD_SEED_TEXT: TitleCardText = {
  title: "Thanks for watching!",
  subtext: "Like & Subscribe",
};

const DEFAULT_CARD_VISUAL_STYLE: CardVisualStyleConfig = {
  x: 0.5,
  y: 0.5,
  maxWidthPct: 0.82,
  boxHeightMode: "auto",
  boxHeightPct: 0.75,
  verticalAlign: "center",
  align: "center",
  fontFamily: "Segoe UI",
  monochromeEmoji: true,
  titleFontSizePx: 64,
  titleBold: true,
  titleColor: "#ffffff",
  titleColorMode: "solid",
  titleGradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  titleGradientDirection: "horizontal",
  titleLetterSpacingPx: 0,
  titleLineHeightMult: 1.22,
  subtextFontSizePx: 34,
  subtextBold: false,
  subtextColor: "#ffffff",
  subtextOpacity: 1,
  subtextGapPx: 14,
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "#000000",
  shadowDepth: 0,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
  subtextEntryOrder: "together",
  subtextSequenceGapMs: 0,
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
};

export const DEFAULT_TITLE_CARD_CONFIG: TitleCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfIntroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateIn: false,
  introDeadAirMode: "none",
  introDeadAirSec: 3.0,
};

export const DEFAULT_END_CARD_CONFIG: EndCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfOutroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateOut: false,
  outroDeadAirMode: "none",
  outroDeadAirSec: 3.0,
};

export function createSubtextId(index = 0): string {
  return `sub_${index}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultSubtextStyle(
  id: string,
  baseCard?: Partial<CardVisualStyleConfig>
): CardSubtextStyleConfig {
  const inheritedColor = normalizeHexColor(
    baseCard?.titleColor ?? baseCard?.subtextColor,
    DEFAULT_CARD_VISUAL_STYLE.titleColor
  );
  const inheritedColorMode: "solid" | "gradient" =
    baseCard?.titleColorMode === "gradient" ? "gradient" : "solid";
  return {
    id,
    fontFamily: undefined,
    fontSizePx: Math.round(
      clampNumber(
        baseCard?.subtextFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx,
        14,
        200,
        DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx
      )
    ),
    bold:
      typeof baseCard?.subtextBold === "boolean"
        ? baseCard.subtextBold
        : DEFAULT_CARD_VISUAL_STYLE.subtextBold,
    colorSource: "match-title",
    color: inheritedColor,
    colorMode: inheritedColorMode,
    gradientColors: cloneGradientColors(
      baseCard?.titleGradientColors,
      DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    gradientDirection: baseCard?.titleGradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(
      baseCard?.subtextOpacity ?? DEFAULT_CARD_VISUAL_STYLE.subtextOpacity,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.subtextOpacity
    ),
    gapPx: Math.round(
      clampNumber(
        baseCard?.subtextGapPx ?? DEFAULT_CARD_VISUAL_STYLE.subtextGapPx,
        -32,
        96,
        DEFAULT_CARD_VISUAL_STYLE.subtextGapPx
      )
    ),
    letterSpacingPx: 0,
    lineHeightMult: 1.22,
    positionMode: "flow",
    freeX: 0.5,
    freeY: 0.82,
    alignOverride: "match-card",
    entryTimingMode: "match-card",
    strokeShadowMode: "match-title",
    outlineColor: normalizeHexColor(
      baseCard?.outlineColor,
      DEFAULT_CARD_VISUAL_STYLE.outlineColor
    ),
    outlineWidth: clampNumber(
      baseCard?.outlineWidth ?? DEFAULT_CARD_VISUAL_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(baseCard?.shadowColor, DEFAULT_CARD_VISUAL_STYLE.shadowColor),
    shadowDepth: clampNumber(
      baseCard?.shadowDepth ?? DEFAULT_CARD_VISUAL_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.shadowDepth
    ),
    transitionMode: "match-title",
    transitionEffect: "fade",
    transitionMs: 500,
    transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
    idleMode: "match-title",
    idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
    charBgMode: "match-title",
    charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  };
}

function normalizeCardSubtextStyle(
  raw?: Partial<CardSubtextStyleConfig> | null,
  fallbackId = "sub_0",
  baseCard?: Partial<CardVisualStyleConfig>
): CardSubtextStyleConfig {
  const src = raw ?? {};
  const defaults = createDefaultSubtextStyle(
    typeof src.id === "string" && src.id.trim() ? src.id.trim() : fallbackId,
    baseCard
  );
  const entryTimingMode: SubtextEntryTimingMode =
    src.entryTimingMode === "together" ||
    src.entryTimingMode === "after-previous" ||
    src.entryTimingMode === "custom-delay"
      ? src.entryTimingMode
      : "match-card";
  const positionMode: SubtextPositionMode =
    src.positionMode === "pin-top" ||
    src.positionMode === "pin-center" ||
    src.positionMode === "pin-bottom" ||
    src.positionMode === "free"
      ? src.positionMode
      : "flow";
  const alignOverride: TextAlign | "match-card" =
    src.alignOverride === "left" ||
    src.alignOverride === "center" ||
    src.alignOverride === "right"
      ? src.alignOverride
      : "match-card";
  const baseTitleColor = normalizeHexColor(
    baseCard?.titleColor,
    DEFAULT_CARD_VISUAL_STYLE.titleColor
  );
  const resolvedColor = normalizeHexColor(src.color, defaults.color);
  const resolvedColorMode: "solid" | "gradient" =
    src.colorMode === "gradient" ? "gradient" : "solid";
  // Preserve explicit custom colors from legacy saved projects that predate `colorSource`
  const colorSource: SubtextColorSource =
    src.colorSource === "match-title" || src.colorSource === "custom"
      ? src.colorSource
      : resolvedColorMode === "gradient" ||
          (typeof src.color === "string" &&
            resolvedColor.toLowerCase() !== baseTitleColor.toLowerCase())
        ? "custom"
        : "match-title";
  return {
    id: defaults.id,
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : undefined,
    fontSizePx: Math.round(
      clampNumber(src.fontSizePx ?? defaults.fontSizePx, 14, 200, defaults.fontSizePx)
    ),
    bold: typeof src.bold === "boolean" ? src.bold : defaults.bold,
    colorSource,
    color: resolvedColor,
    colorMode: resolvedColorMode,
    gradientColors: cloneGradientColors(src.gradientColors, defaults.gradientColors),
    gradientDirection: src.gradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(src.opacity ?? defaults.opacity, 0.2, 1, defaults.opacity),
    gapPx: Math.round(clampNumber(src.gapPx ?? defaults.gapPx, -32, 96, defaults.gapPx)),
    letterSpacingPx: clampNumber(src.letterSpacingPx ?? 0, -8, 32, 0),
    lineHeightMult: clampNumber(src.lineHeightMult ?? 1.22, 0.85, 1.8, 1.22),
    positionMode,
    freeX: Number(clampNumber(src.freeX ?? defaults.freeX ?? 0.5, 0, 1, 0.5).toFixed(4)),
    freeY: Number(clampNumber(src.freeY ?? defaults.freeY ?? 0.82, 0, 1, 0.82).toFixed(4)),
    alignOverride,
    entryTimingMode,
    strokeShadowMode: src.strokeShadowMode === "custom" ? "custom" : "match-title",
    outlineColor: normalizeHexColor(src.outlineColor, defaults.outlineColor ?? "#000000"),
    outlineWidth: clampNumber(
      src.outlineWidth ?? defaults.outlineWidth ?? 3,
      0,
      12,
      defaults.outlineWidth ?? 3
    ),
    shadowColor: normalizeHexColor(src.shadowColor, defaults.shadowColor ?? "#000000"),
    shadowDepth: clampNumber(
      src.shadowDepth ?? defaults.shadowDepth ?? 0,
      0,
      12,
      defaults.shadowDepth ?? 0
    ),
    transitionMode: src.transitionMode === "custom" ? "custom" : "match-title",
    transitionEffect: normalizeCardTransitionEffect(src.transitionEffect),
    transitionMs: Math.round(clampNumber(src.transitionMs ?? 500, 100, 2000, 500)),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleMode: src.idleMode === "custom" ? "custom" : "match-title",
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBgMode: src.charBgMode === "custom" ? "custom" : "match-title",
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
  };
}

export function cloneCardSubtextStyle(style: CardSubtextStyleConfig): CardSubtextStyleConfig {
  return {
    ...style,
    gradientColors: [...style.gradientColors],
    transitionOptions: { ...style.transitionOptions },
    idleEffect: { ...style.idleEffect },
    charBackground: cloneCharBackgroundConfig(style.charBackground),
  };
}

/**
 * Resolves the canonical ordered list of subtext items from a TitleCardText object,
 * handling both modern `subtexts[]` and legacy single `subtext` seamlessly.
 */
export function resolveCardSubtexts(text?: Partial<TitleCardText> | null): CardSubtextTextItem[] {
  if (!text) return [];
  if (Array.isArray(text.subtexts)) {
    return text.subtexts.slice(0, MAX_CARD_SUBTEXTS).map((item, idx) => ({
      id: typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `sub_${idx}`,
      text: typeof item?.text === "string" ? item.text : "",
    }));
  }
  const legacy = typeof text.subtext === "string" ? text.subtext : "";
  if (legacy.length > 0) {
    return [{ id: "sub_0", text: legacy }];
  }
  return [];
}

export function resolveCardSubtextStyle(
  config: CardVisualStyleConfig,
  subtextId: string,
  index: number
): CardSubtextStyleConfig {
  const list = config.subtextStyles ?? [];
  const byId = list.find((s) => s.id === subtextId);
  if (byId) return normalizeCardSubtextStyle(byId, subtextId, config);
  const byIdx = list[index];
  if (byIdx) return normalizeCardSubtextStyle({ ...byIdx, id: subtextId }, subtextId, config);
  return createDefaultSubtextStyle(subtextId, config);
}

/**
 * Resolves the effective solid/gradient fill for a subtext, tracking Title Color live
 * whenever `colorSource` is `"match-title"` (the default).
 */
export function resolveEffectiveSubtextColor(
  config: Partial<CardVisualStyleConfig>,
  st: Pick<CardSubtextStyleConfig, "colorSource" | "color" | "colorMode" | "gradientColors" | "gradientDirection">
): {
  colorSource: SubtextColorSource;
  color: string;
  colorMode: "solid" | "gradient";
  gradientColors: string[];
  gradientDirection: GradientDirection;
} {
  const source: SubtextColorSource =
    st.colorSource === "custom" ? "custom" : "match-title";
  if (source === "match-title") {
    return {
      colorSource: "match-title",
      color: normalizeHexColor(config.titleColor, DEFAULT_CARD_VISUAL_STYLE.titleColor),
      colorMode: config.titleColorMode === "gradient" ? "gradient" : "solid",
      gradientColors: cloneGradientColors(
        config.titleGradientColors,
        DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
      ),
      gradientDirection: config.titleGradientDirection === "vertical" ? "vertical" : "horizontal",
    };
  }
  return {
    colorSource: "custom",
    color: normalizeHexColor(st.color, DEFAULT_CARD_VISUAL_STYLE.titleColor),
    colorMode: st.colorMode === "gradient" ? "gradient" : "solid",
    gradientColors: cloneGradientColors(
      st.gradientColors,
      config.titleGradientColors ?? DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    gradientDirection: st.gradientDirection === "vertical" ? "vertical" : "horizontal",
  };
}

/**
 * Resolves the effective primary subtext solid color for simple single-subtext paths
 * (DOM preview, ASS generator, color emoji sprites, legacy canvas renderer).
 */
export function resolvePrimarySubtextSolidColor(
  config: CardVisualStyleConfig,
  text?: Partial<TitleCardText> | null
): string {
  const subs = resolveCardSubtexts(text);
  const firstId = subs[0]?.id ?? "sub_0";
  const st = resolveCardSubtextStyle(config, firstId, 0);
  return resolveEffectiveSubtextColor(config, st).color;
}

export function normalizeTitleCardText(raw?: Partial<TitleCardText> | null): TitleCardText {
  const src = raw ?? {};
  const title = typeof src.title === "string" ? src.title : "";
  if (Array.isArray(src.subtexts)) {
    const subtexts = src.subtexts.slice(0, MAX_CARD_SUBTEXTS).map((item, idx) => ({
      id: typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `sub_${idx}`,
      text: typeof item?.text === "string" ? item.text : "",
    }));
    return {
      title,
      subtext: subtexts[0]?.text ?? "",
      subtexts,
    };
  }
  const legacySub = typeof src.subtext === "string" ? src.subtext : "";
  return {
    title,
    subtext: legacySub,
  };
}

function normalizeCardVisualFields(
  raw?: Partial<CardVisualStyleConfig> | null
): CardVisualStyleConfig {
  const src = raw ?? {};
  const align: TextAlign =
    src.align === "left" || src.align === "right" || src.align === "center"
      ? src.align
      : DEFAULT_CARD_VISUAL_STYLE.align;

  const baseNormalized = {
    x: clampNumber(src.x ?? DEFAULT_CARD_VISUAL_STYLE.x, 0, 1, DEFAULT_CARD_VISUAL_STYLE.x),
    y: clampNumber(src.y ?? DEFAULT_CARD_VISUAL_STYLE.y, 0, 1, DEFAULT_CARD_VISUAL_STYLE.y),
    maxWidthPct: clampNumber(
      src.maxWidthPct ?? DEFAULT_CARD_VISUAL_STYLE.maxWidthPct,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.maxWidthPct
    ),
    boxHeightMode: (src.boxHeightMode === "custom" ? "custom" : "auto") as CardHeightMode,
    boxHeightPct: Number(
      clampNumber(
        src.boxHeightPct ?? DEFAULT_CARD_VISUAL_STYLE.boxHeightPct ?? 0.75,
        0.15,
        0.95,
        0.75
      ).toFixed(4)
    ),
    verticalAlign: (src.verticalAlign === "top" ||
    src.verticalAlign === "bottom" ||
    src.verticalAlign === "space-between"
      ? src.verticalAlign
      : "center") as CardVerticalAlign,
    align,
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : DEFAULT_CARD_VISUAL_STYLE.fontFamily,
    monochromeEmoji: src.monochromeEmoji !== false,
    titleFontSizePx: Math.round(
      clampNumber(
        src.titleFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.titleFontSizePx,
        20,
        200,
        DEFAULT_CARD_VISUAL_STYLE.titleFontSizePx
      )
    ),
    titleBold:
      typeof src.titleBold === "boolean" ? src.titleBold : DEFAULT_CARD_VISUAL_STYLE.titleBold,
    titleColor: normalizeHexColor(src.titleColor, DEFAULT_CARD_VISUAL_STYLE.titleColor),
    titleColorMode: (src.titleColorMode === "gradient" ? "gradient" : "solid") as "solid" | "gradient",
    titleGradientColors: cloneGradientColors(
      src.titleGradientColors,
      DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    titleGradientDirection: (src.titleGradientDirection === "vertical"
      ? "vertical"
      : "horizontal") as GradientDirection,
    titleLetterSpacingPx: clampNumber(src.titleLetterSpacingPx ?? 0, -8, 32, 0),
    titleLineHeightMult: clampNumber(src.titleLineHeightMult ?? 1.22, 0.85, 1.8, 1.22),
    subtextFontSizePx: Math.round(
      clampNumber(
        src.subtextFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx,
        14,
        200,
        DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx
      )
    ),
    subtextBold:
      typeof src.subtextBold === "boolean"
        ? src.subtextBold
        : DEFAULT_CARD_VISUAL_STYLE.subtextBold,
    subtextColor: normalizeHexColor(src.subtextColor, DEFAULT_CARD_VISUAL_STYLE.subtextColor),
    subtextOpacity: clampNumber(
      src.subtextOpacity ?? DEFAULT_CARD_VISUAL_STYLE.subtextOpacity,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.subtextOpacity
    ),
    subtextGapPx: Math.round(
      clampNumber(
        src.subtextGapPx ?? DEFAULT_CARD_VISUAL_STYLE.subtextGapPx,
        -32,
        96,
        DEFAULT_CARD_VISUAL_STYLE.subtextGapPx
      )
    ),
    outlineColor: normalizeHexColor(src.outlineColor, DEFAULT_CARD_VISUAL_STYLE.outlineColor),
    outlineWidth: clampNumber(
      src.outlineWidth ?? DEFAULT_CARD_VISUAL_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(src.shadowColor, DEFAULT_CARD_VISUAL_STYLE.shadowColor),
    shadowDepth: clampNumber(
      src.shadowDepth ?? DEFAULT_CARD_VISUAL_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.shadowDepth
    ),
    boxEnabled: Boolean(src.boxEnabled),
    boxColor: normalizeHexColor(src.boxColor, DEFAULT_CARD_VISUAL_STYLE.boxColor),
    boxOpacity: clampNumber(
      src.boxOpacity ?? DEFAULT_CARD_VISUAL_STYLE.boxOpacity,
      0,
      1,
      DEFAULT_CARD_VISUAL_STYLE.boxOpacity
    ),
    subtextEntryOrder: (src.subtextEntryOrder === "sequential"
      ? "sequential"
      : "together") as CardSubtextEntryOrder,
    subtextSequenceGapMs: Math.round(clampNumber(src.subtextSequenceGapMs ?? 0, -1000, 3000, 0)),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
  };

  const subtextStyles = Array.isArray(src.subtextStyles)
    ? src.subtextStyles
        .slice(0, MAX_CARD_SUBTEXTS)
        .map((st, idx) => normalizeCardSubtextStyle(st, `sub_${idx}`, baseNormalized))
    : [];

  return {
    ...baseNormalized,
    subtextStyles,
  };
}

function normalizeCommonCardTimingFields(
  src: Partial<TitleCardConfig | EndCardConfig>,
  defaults: TitleCardConfig | EndCardConfig
) {
  return {
    enabled: Boolean(src.enabled ?? defaults.enabled),
    minDurationSec: Number(
      clampNumber(src.minDurationSec ?? defaults.minDurationSec, 0.5, 15, defaults.minDurationSec).toFixed(2)
    ),
    manualDurationSec: Number(
      clampNumber(
        src.manualDurationSec ?? defaults.manualDurationSec,
        0.5,
        60,
        defaults.manualDurationSec
      ).toFixed(2)
    ),
    transitionEffect: normalizeCardTransitionEffect(src.transitionEffect),
    transitionMs: Math.round(
      clampNumber(src.transitionMs ?? defaults.transitionMs, 100, 2000, defaults.transitionMs)
    ),
  };
}

export function hasAdvancedCardFeatures(
  config?: Partial<CardVisualStyleConfig & { transitionEffect?: TitleCardTransition }> | null,
  text?: Partial<TitleCardText> | null
): boolean {
  if (!config) return false;
  if (isAdvancedTransition(config.transitionEffect)) return true;
  if (config.transitionOptions && (config.transitionOptions.enterDelayMs ?? 0) > 0) return true;
  if (config.idleEffect && config.idleEffect.effect !== "none" && config.idleEffect.intensity > 0.001) {
    return true;
  }
  if (hasActiveCharBackground(config.charBackground)) return true;
  if (typeof config.titleLetterSpacingPx === "number" && Math.abs(config.titleLetterSpacingPx) > 0.01) {
    return true;
  }
  if (
    typeof config.titleLineHeightMult === "number" &&
    Math.abs(config.titleLineHeightMult - 1.22) > 0.01
  ) {
    return true;
  }
  if (config.boxHeightMode === "custom") return true;
  const subtexts = resolveCardSubtexts(text);
  const nonEmptySubtexts = subtexts.filter((s) => s.text.trim().length > 0);
  if (nonEmptySubtexts.length > 0 && config.subtextEntryOrder === "sequential") return true;
  if (nonEmptySubtexts.length > 1) return true;
  if (nonEmptySubtexts.length === 1) {
    const sub = nonEmptySubtexts[0];
    const st = resolveCardSubtextStyle(config as CardVisualStyleConfig, sub.id, 0);
    const effColor = resolveEffectiveSubtextColor(config, st);
    if (st.fontFamily && st.fontFamily.toLowerCase() !== (config.fontFamily || "").toLowerCase()) {
      return true;
    }
    if (effColor.colorMode === "gradient") return true;
    if (Math.abs(st.letterSpacingPx) > 0.01 || Math.abs(st.lineHeightMult - 1.22) > 0.01) return true;
    if (st.gapPx < 0) return true;
    if (st.positionMode && st.positionMode !== "flow") return true;
    if (st.alignOverride && st.alignOverride !== "match-card" && st.alignOverride !== config.align) {
      return true;
    }
    if (st.entryTimingMode === "after-previous" || st.entryTimingMode === "custom-delay") return true;
    if (st.strokeShadowMode === "custom") return true;
    if (st.transitionMode === "custom") return true;
    if (st.idleMode === "custom" && st.idleEffect.effect !== "none") return true;
    if (st.charBgMode === "custom" && hasActiveCharBackground(st.charBackground)) return true;
  }
  return false;
}

export function needsTextAudioEnergy(params: {
  style?: Partial<LyricsStyleConfig> | null;
  titleCard?: Partial<TitleCardConfig> | null;
  endCard?: Partial<EndCardConfig> | null;
}): boolean {
  const checkIdle = (idle?: TextIdleConfig) =>
    Boolean(idle && idle.effect === "beat-bounce" && idle.intensity > 0.001);
  if (params.style?.enabled !== false && checkIdle(params.style?.idleEffect)) return true;
  const checkCard = (card?: Partial<CardVisualStyleConfig & { enabled?: boolean }> | null) => {
    if (!card?.enabled) return false;
    if (checkIdle(card.idleEffect)) return true;
    for (const st of card.subtextStyles ?? []) {
      if (st.idleMode === "custom" && checkIdle(st.idleEffect)) return true;
    }
    return false;
  };
  return checkCard(params.titleCard) || checkCard(params.endCard);
}

/** Collects every custom character-background MediaAsset ID referenced by a view. */
export function collectViewCharBgAssetIds(view: {
  style?: Partial<LyricsStyleConfig>;
  titleCard?: Partial<CardVisualStyleConfig>;
  endCard?: Partial<CardVisualStyleConfig>;
}): string[] {
  const ids = new Set<string>();
  const addCfg = (cfg?: CharBackgroundConfig) => {
    if (!cfg || !Array.isArray(cfg.imageAssetIds)) return;
    for (const id of cfg.imageAssetIds) {
      if (typeof id === "string" && id.trim()) ids.add(id.trim());
    }
  };
  addCfg(view.style?.charBackground);
  addCfg(view.titleCard?.charBackground);
  for (const st of view.titleCard?.subtextStyles ?? []) addCfg(st.charBackground);
  addCfg(view.endCard?.charBackground);
  for (const st of view.endCard?.subtextStyles ?? []) addCfg(st.charBackground);
  return Array.from(ids);
}

/** Remaps character-background asset IDs across a view (e.g. after loading a saved project/preset). */
export function remapViewCharBgAssetIds<
  T extends {
    style: LyricsStyleConfig;
    titleCard: TitleCardConfig;
    endCard: EndCardConfig;
  },
>(view: T, idMap: Readonly<Record<string, string>>): T {
  const remapCfg = (cfg?: CharBackgroundConfig): CharBackgroundConfig | undefined => {
    if (!cfg) return cfg;
    const mapped = cfg.imageAssetIds
      .map((id) => idMap[id] ?? id)
      .filter((id): id is string => Boolean(id));
    return { ...cloneCharBackgroundConfig(cfg), imageAssetIds: mapped };
  };
  const remapCard = <C extends CardVisualStyleConfig>(card: C): C => ({
    ...card,
    charBackground: remapCfg(card.charBackground),
    subtextStyles: (card.subtextStyles ?? []).map((st) => ({
      ...cloneCardSubtextStyle(st),
      charBackground: remapCfg(st.charBackground) ?? cloneCharBackgroundConfig(st.charBackground),
    })),
  });
  return {
    ...view,
    style: {
      ...view.style,
      charBackground: remapCfg(view.style.charBackground),
    },
    titleCard: remapCard(view.titleCard),
    endCard: remapCard(view.endCard),
  };
}

export function normalizeTitleCardConfig(
  raw?: Partial<TitleCardConfig> | null
): TitleCardConfig {
  const src = raw ?? {};
  const behavior: TitleCardBehavior =
    src.behavior === "manual" ||
    src.behavior === "always" ||
    src.behavior === "auto" ||
    src.behavior === "custom"
      ? src.behavior
      : DEFAULT_TITLE_CARD_CONFIG.behavior;

  const customStartSec =
    typeof src.customStartSec === "number" && Number.isFinite(src.customStartSec)
      ? Number(Math.max(0, src.customStartSec).toFixed(3))
      : undefined;
  const customEndSec =
    typeof src.customEndSec === "number" && Number.isFinite(src.customEndSec)
      ? Number(Math.max((customStartSec ?? 0) + 0.25, src.customEndSec).toFixed(3))
      : undefined;

  return {
    ...normalizeCardVisualFields(src),
    ...normalizeCommonCardTimingFields(src, DEFAULT_TITLE_CARD_CONFIG),
    behavior,
    skipIfIntroTooShort:
      typeof src.skipIfIntroTooShort === "boolean"
        ? src.skipIfIntroTooShort
        : DEFAULT_TITLE_CARD_CONFIG.skipIfIntroTooShort,
    animateIn:
      typeof src.animateIn === "boolean" ? src.animateIn : DEFAULT_TITLE_CARD_CONFIG.animateIn,
    introDeadAirMode:
      src.introDeadAirMode === "auto-fit" || src.introDeadAirMode === "fixed"
        ? src.introDeadAirMode
        : "none",
    introDeadAirSec: Number(
      clampNumber(
        src.introDeadAirSec ?? DEFAULT_TITLE_CARD_CONFIG.introDeadAirSec ?? 3.0,
        0.5,
        15,
        3.0
      ).toFixed(2)
    ),
    ...(customStartSec !== undefined ? { customStartSec } : {}),
    ...(customEndSec !== undefined ? { customEndSec } : {}),
  };
}

export function normalizeEndCardConfig(
  raw?: Partial<EndCardConfig> | null
): EndCardConfig {
  const src = raw ?? {};
  const behavior: EndCardBehavior =
    src.behavior === "manual" || src.behavior === "auto" || src.behavior === "custom"
      ? src.behavior
      : DEFAULT_END_CARD_CONFIG.behavior;

  const customStartSec =
    typeof src.customStartSec === "number" && Number.isFinite(src.customStartSec)
      ? Number(Math.max(0, src.customStartSec).toFixed(3))
      : undefined;
  const customEndSec =
    typeof src.customEndSec === "number" && Number.isFinite(src.customEndSec)
      ? Number(Math.max((customStartSec ?? 0) + 0.25, src.customEndSec).toFixed(3))
      : undefined;

  return {
    ...normalizeCardVisualFields(src),
    ...normalizeCommonCardTimingFields(src, DEFAULT_END_CARD_CONFIG),
    behavior,
    skipIfOutroTooShort:
      typeof src.skipIfOutroTooShort === "boolean"
        ? src.skipIfOutroTooShort
        : DEFAULT_END_CARD_CONFIG.skipIfOutroTooShort,
    animateOut:
      typeof src.animateOut === "boolean" ? src.animateOut : DEFAULT_END_CARD_CONFIG.animateOut,
    outroDeadAirMode:
      src.outroDeadAirMode === "auto-fit" || src.outroDeadAirMode === "fixed"
        ? src.outroDeadAirMode
        : "none",
    outroDeadAirSec: Number(
      clampNumber(
        src.outroDeadAirSec ?? DEFAULT_END_CARD_CONFIG.outroDeadAirSec ?? 3.0,
        0.5,
        15,
        3.0
      ).toFixed(2)
    ),
    ...(customStartSec !== undefined ? { customStartSec } : {}),
    ...(customEndSec !== undefined ? { customEndSec } : {}),
  };
}
