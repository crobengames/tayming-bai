import { clampNumber, normalizeHexColor } from "./colorUtils.js";

/**
 * Shared kinetic, directional-wipe, still/idle, and character-background cutout math engine.
 * Pure, deterministic, zero-DOM/zero-Node — used identically by Live Preview, Browser Canvas
 * MP4 Export, and Server FFmpeg Sprite Compositor.
 */

export type TextKineticTransition =
  | "typewriter"
  | "char-pop"
  | "char-scatter"
  | "char-drop"
  | "char-scramble"
  | "char-blur"
  | "wipe-left"
  | "wipe-right"
  | "wipe-up"
  | "wipe-down";

export type LyricsTransitionEffect = "fade" | "scroll" | "none" | TextKineticTransition;
export type CardTransitionEffect =
  | "fade"
  | "slide-up"
  | "slide-down"
  | "zoom"
  | "none"
  | TextKineticTransition;

export type TextTransitionUnit = "char" | "word";

export type TextIdleEffect =
  | "none"
  | "glitch"
  | "shake"
  | "wave"
  | "zine-wobble"
  | "float"
  | "pulse"
  | "flicker"
  | "beat-bounce";

export type TextIdleScope = "char" | "block";

export type CharBgSource = "builtin" | "custom";
export type CharBgTargetMode = "char" | "word" | "line" | "custom";
export type CharBgAssignmentMode = "randomize" | "traverse" | "ping-pong";
export type CharBgFitMode = "stretch" | "cover" | "contain";
export type CharBgBuiltInPreset =
  | "torn-strip"
  | "paper-tile"
  | "jagged-scrap"
  | "masking-tape"
  | "ink-brush";

export interface TextTransitionOptions {
  /** Reveal/animate per character or per word for kinetic transitions. */
  unit: TextTransitionUnit;
  /** Typewriter blinking caret "|" rendered after the last revealed unit. */
  showCursor: boolean;
  /** Animate out by reversing the kinetic entry (e.g., backspace for typewriter). */
  reverseExit: boolean;
  /** Optional entry delay in ms (0..5000ms) for staggered subtext entry after the title. */
  enterDelayMs: number;
}

export interface TextIdleConfig {
  effect: TextIdleEffect;
  intensity: number; // 0..1
  speed: number; // 0.25..3.0
  scope: TextIdleScope;
  seed: number; // 1..999999
}

export interface CharBgSegmentRule {
  /** Flat grapheme index (inclusive) across the text block (newlines excluded). */
  start: number;
  /** Flat grapheme index (exclusive) across the text block (newlines excluded). */
  end: number;
  /** When false, suppresses background cutout on this segment. */
  enabled: boolean;
  /** Optional explicit 0-based image index override; undefined uses assignmentMode. */
  imageIndex?: number;
}

export interface CharBackgroundConfig {
  enabled: boolean;
  source: CharBgSource;
  builtInPresets: CharBgBuiltInPreset[];
  tintColor: string;
  imageAssetIds: string[];
  targetMode: CharBgTargetMode;
  customSegments: CharBgSegmentRule[];
  assignmentMode: CharBgAssignmentMode;
  fitMode: CharBgFitMode;
  paddingX: number; // 0..48 (1080p ref px)
  paddingY: number; // 0..48 (1080p ref px)
  jitterRotationDeg: number; // 0..25 deg
  jitterOffsetPx: number; // 0..24 (1080p ref px)
  scaleVariance: number; // 0..0.35
  opacity: number; // 0.1..1.0
  seed: number; // 1..999999
}

export interface TransitionOptionGroup<T extends string> {
  group: string;
  options: ReadonlyArray<{ id: T; label: string; description: string }>;
}

export const CARD_TRANSITION_GROUPS: ReadonlyArray<TransitionOptionGroup<CardTransitionEffect>> = [
  {
    group: "Classic",
    options: [
      { id: "fade", label: "Fade", description: "Smooth opacity fade in/out" },
      { id: "slide-up", label: "Slide Up", description: "Glide upward while fading" },
      { id: "slide-down", label: "Slide Down", description: "Glide downward while fading" },
      { id: "zoom", label: "Zoom", description: "Subtle scale zoom with fade" },
      { id: "none", label: "None", description: "Instant cut with no transition" },
    ],
  },
  {
    group: "Per-Character Entry",
    options: [
      { id: "typewriter", label: "Typewriter", description: "Typed character-by-character or word-by-word" },
      { id: "char-pop", label: "Stamp / Pop In", description: "Bouncy sticker/cutout pop per unit" },
      { id: "char-scatter", label: "Cutout Assemble (Scatter)", description: "Scattered pieces snap into place" },
      { id: "char-drop", label: "Cascade Drop", description: "Staggered wave dropping from above" },
      { id: "char-scramble", label: "Decode / Scramble", description: "Random glyph decode into final text" },
      { id: "char-blur", label: "Blur Reveal", description: "Cinematic staggered focus-in reveal" },
    ],
  },
  {
    group: "Directional Wipes",
    options: [
      { id: "wipe-right", label: "Wipe Right", description: "Reveal cleanly left-to-right" },
      { id: "wipe-left", label: "Wipe Left", description: "Reveal cleanly right-to-left" },
      { id: "wipe-up", label: "Wipe Up", description: "Reveal cleanly bottom-to-top" },
      { id: "wipe-down", label: "Wipe Down", description: "Reveal cleanly top-to-bottom" },
    ],
  },
];

export const LYRICS_TRANSITION_GROUPS: ReadonlyArray<TransitionOptionGroup<LyricsTransitionEffect>> = [
  {
    group: "Classic",
    options: [
      { id: "scroll", label: "Scroll Up", description: "Smooth vertical slot scrolling" },
      { id: "fade", label: "Fade", description: "Smooth opacity crossfade" },
      { id: "none", label: "None", description: "Instant cut between cues" },
    ],
  },
  {
    group: "Per-Character Entry",
    options: [
      { id: "typewriter", label: "Typewriter", description: "Typed character-by-character or word-by-word" },
      { id: "char-pop", label: "Stamp / Pop In", description: "Bouncy pop per character or word" },
      { id: "char-scatter", label: "Cutout Assemble (Scatter)", description: "Scattered letters assemble cleanly" },
      { id: "char-drop", label: "Cascade Drop", description: "Staggered drop-in wave" },
      { id: "char-scramble", label: "Decode / Scramble", description: "Glitchy glyph decode reveal" },
      { id: "char-blur", label: "Blur Reveal", description: "Smooth per-unit focus reveal" },
    ],
  },
  {
    group: "Directional Wipes",
    options: [
      { id: "wipe-right", label: "Wipe Right", description: "Reveal cleanly left-to-right" },
      { id: "wipe-left", label: "Wipe Left", description: "Reveal cleanly right-to-left" },
      { id: "wipe-up", label: "Wipe Up", description: "Reveal cleanly bottom-to-top" },
      { id: "wipe-down", label: "Wipe Down", description: "Reveal cleanly top-to-bottom" },
    ],
  },
];

export const TEXT_IDLE_EFFECT_OPTIONS: ReadonlyArray<{
  id: TextIdleEffect;
  label: string;
  description: string;
  supportsScope: boolean;
}> = [
  { id: "none", label: "None", description: "Static text while visible", supportsScope: false },
  { id: "glitch", label: "Glitch", description: "RGB chromatic split + horizontal slice jumps", supportsScope: false },
  { id: "shake", label: "Shake", description: "High-frequency handheld or letter tremble", supportsScope: true },
  { id: "wave", label: "Wave", description: "Smooth sinusoidal wave traveling across letters", supportsScope: false },
  { id: "zine-wobble", label: "Stop-Motion Zine Wobble", description: "Low-FPS stepped cutout boil & tilt", supportsScope: true },
  { id: "float", label: "Float", description: "Gentle dreamy slow levitation", supportsScope: true },
  { id: "pulse", label: "Pulse", description: "Rhythmic scale breathing", supportsScope: false },
  { id: "flicker", label: "Neon Flicker", description: "Irregular neon / vintage projector flicker", supportsScope: true },
  { id: "beat-bounce", label: "Audio Beat Bounce", description: "Subtle scale bounce synced to song energy", supportsScope: false },
];

export const CHAR_BG_BUILTIN_OPTIONS: ReadonlyArray<{
  id: CharBgBuiltInPreset;
  label: string;
  description: string;
}> = [
  { id: "paper-tile", label: "Paper Tile", description: "Textured square cutout (ransom-note look)" },
  { id: "torn-strip", label: "Torn Strip", description: "Deckled torn paper strip (collage look)" },
  { id: "jagged-scrap", label: "Jagged Scrap", description: "Sharp ripped zine scrap edges" },
  { id: "masking-tape", label: "Masking Tape", description: "Translucent angled masking tape strip" },
  { id: "ink-brush", label: "Ink Brush", description: "Dry-brush painted stroke behind text" },
];

export const CHAR_BG_TINT_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#f7eed8", label: "Cream Paper" },
  { hex: "#f2d21b", label: "Zine Yellow" },
  { hex: "#ffffff", label: "Chalk White" },
  { hex: "#d9b99b", label: "Kraft" },
  { hex: "#ff6600", label: "Signal Orange" },
  { hex: "#3771c8", label: "Cobalt Blue" },
  { hex: "#f472b6", label: "Punk Pink" },
  { hex: "#1a1a1a", label: "Ink Black" },
];

const KINETIC_TRANSITIONS = new Set<string>([
  "typewriter",
  "char-pop",
  "char-scatter",
  "char-drop",
  "char-scramble",
  "char-blur",
]);

const WIPE_TRANSITIONS = new Set<string>([
  "wipe-left",
  "wipe-right",
  "wipe-up",
  "wipe-down",
]);

const VALID_CARD_TRANSITIONS = new Set<string>([
  "fade",
  "slide-up",
  "slide-down",
  "zoom",
  "none",
  ...KINETIC_TRANSITIONS,
  ...WIPE_TRANSITIONS,
]);

const VALID_LYRICS_TRANSITIONS = new Set<string>([
  "fade",
  "scroll",
  "none",
  ...KINETIC_TRANSITIONS,
  ...WIPE_TRANSITIONS,
]);

const VALID_IDLE_EFFECTS = new Set<string>(TEXT_IDLE_EFFECT_OPTIONS.map((o) => o.id));
const VALID_BUILTIN_PRESETS = new Set<string>(CHAR_BG_BUILTIN_OPTIONS.map((o) => o.id));

export const DEFAULT_TEXT_TRANSITION_OPTIONS: TextTransitionOptions = {
  unit: "char",
  showCursor: false,
  reverseExit: false,
  enterDelayMs: 0,
};

export const DEFAULT_TEXT_IDLE_CONFIG: TextIdleConfig = {
  effect: "none",
  intensity: 0.5,
  speed: 1.0,
  scope: "char",
  seed: 1337,
};

export const DEFAULT_CHAR_BACKGROUND_CONFIG: CharBackgroundConfig = {
  enabled: false,
  source: "builtin",
  builtInPresets: ["paper-tile"],
  tintColor: "#f2d21b",
  imageAssetIds: [],
  targetMode: "char",
  customSegments: [],
  assignmentMode: "randomize",
  fitMode: "stretch",
  paddingX: 10,
  paddingY: 8,
  jitterRotationDeg: 4,
  jitterOffsetPx: 4,
  scaleVariance: 0.08,
  opacity: 0.96,
  seed: 4242,
};

export function isKineticTransition(effect: string | undefined): boolean {
  return Boolean(effect && KINETIC_TRANSITIONS.has(effect));
}

export function isWipeTransition(effect: string | undefined): boolean {
  return Boolean(effect && WIPE_TRANSITIONS.has(effect));
}

export function isAdvancedTransition(effect: string | undefined): boolean {
  return isKineticTransition(effect) || isWipeTransition(effect);
}

export function normalizeCardTransitionEffect(raw: unknown): CardTransitionEffect {
  return typeof raw === "string" && VALID_CARD_TRANSITIONS.has(raw)
    ? (raw as CardTransitionEffect)
    : "fade";
}

export function normalizeLyricsTransitionEffect(raw: unknown): LyricsTransitionEffect {
  return typeof raw === "string" && VALID_LYRICS_TRANSITIONS.has(raw)
    ? (raw as LyricsTransitionEffect)
    : "scroll";
}

export function normalizeTextTransitionOptions(
  raw?: Partial<TextTransitionOptions> | null
): TextTransitionOptions {
  const src = raw ?? {};
  return {
    unit: src.unit === "word" ? "word" : "char",
    showCursor: Boolean(src.showCursor),
    reverseExit: Boolean(src.reverseExit),
    enterDelayMs: Math.round(clampNumber(src.enterDelayMs ?? 0, 0, 5000, 0)),
  };
}

export function normalizeTextIdleConfig(raw?: Partial<TextIdleConfig> | null): TextIdleConfig {
  const src = raw ?? {};
  const effect: TextIdleEffect =
    typeof src.effect === "string" && VALID_IDLE_EFFECTS.has(src.effect)
      ? (src.effect as TextIdleEffect)
      : "none";
  return {
    effect,
    intensity: clampNumber(src.intensity ?? DEFAULT_TEXT_IDLE_CONFIG.intensity, 0, 1, 0.5),
    speed: clampNumber(src.speed ?? DEFAULT_TEXT_IDLE_CONFIG.speed, 0.25, 3, 1),
    scope: src.scope === "block" ? "block" : "char",
    seed: Math.round(clampNumber(src.seed ?? DEFAULT_TEXT_IDLE_CONFIG.seed, 1, 999999, 1337)),
  };
}

export function normalizeCharBackgroundConfig(
  raw?: Partial<CharBackgroundConfig> | null
): CharBackgroundConfig {
  const src = raw ?? {};
  const rawPresets = Array.isArray(src.builtInPresets)
    ? src.builtInPresets.filter(
        (p): p is CharBgBuiltInPreset => typeof p === "string" && VALID_BUILTIN_PRESETS.has(p)
      )
    : [];
  const builtInPresets: CharBgBuiltInPreset[] =
    rawPresets.length > 0 ? Array.from(new Set(rawPresets)) : ["paper-tile"];

  const imageAssetIds = Array.isArray(src.imageAssetIds)
    ? src.imageAssetIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];

  const customSegments: CharBgSegmentRule[] = Array.isArray(src.customSegments)
    ? src.customSegments
        .filter(
          (seg): seg is CharBgSegmentRule =>
            Boolean(seg) &&
            typeof seg.start === "number" &&
            typeof seg.end === "number" &&
            Number.isFinite(seg.start) &&
            Number.isFinite(seg.end) &&
            seg.end > seg.start
        )
        .map((seg) => ({
          start: Math.max(0, Math.floor(seg.start)),
          end: Math.max(1, Math.floor(seg.end)),
          enabled: seg.enabled !== false,
          ...(typeof seg.imageIndex === "number" && Number.isFinite(seg.imageIndex) && seg.imageIndex >= 0
            ? { imageIndex: Math.floor(seg.imageIndex) }
            : {}),
        }))
        .sort((a, b) => a.start - b.start)
    : [];

  const targetMode: CharBgTargetMode =
    src.targetMode === "word" || src.targetMode === "line" || src.targetMode === "custom"
      ? src.targetMode
      : "char";
  const assignmentMode: CharBgAssignmentMode =
    src.assignmentMode === "traverse" || src.assignmentMode === "ping-pong"
      ? src.assignmentMode
      : "randomize";
  const fitMode: CharBgFitMode =
    src.fitMode === "cover" || src.fitMode === "contain" ? src.fitMode : "stretch";

  return {
    enabled: Boolean(src.enabled),
    source: src.source === "custom" ? "custom" : "builtin",
    builtInPresets,
    tintColor: normalizeHexColor(src.tintColor, DEFAULT_CHAR_BACKGROUND_CONFIG.tintColor),
    imageAssetIds,
    targetMode,
    customSegments,
    assignmentMode,
    fitMode,
    paddingX: Math.round(clampNumber(src.paddingX ?? DEFAULT_CHAR_BACKGROUND_CONFIG.paddingX, 0, 48, 10)),
    paddingY: Math.round(clampNumber(src.paddingY ?? DEFAULT_CHAR_BACKGROUND_CONFIG.paddingY, 0, 48, 8)),
    jitterRotationDeg: clampNumber(
      src.jitterRotationDeg ?? DEFAULT_CHAR_BACKGROUND_CONFIG.jitterRotationDeg,
      0,
      25,
      4
    ),
    jitterOffsetPx: clampNumber(
      src.jitterOffsetPx ?? DEFAULT_CHAR_BACKGROUND_CONFIG.jitterOffsetPx,
      0,
      24,
      4
    ),
    scaleVariance: clampNumber(
      src.scaleVariance ?? DEFAULT_CHAR_BACKGROUND_CONFIG.scaleVariance,
      0,
      0.35,
      0.08
    ),
    opacity: clampNumber(src.opacity ?? DEFAULT_CHAR_BACKGROUND_CONFIG.opacity, 0.1, 1, 0.96),
    seed: Math.round(clampNumber(src.seed ?? DEFAULT_CHAR_BACKGROUND_CONFIG.seed, 1, 999999, 4242)),
  };
}

export function cloneCharBackgroundConfig(cfg: CharBackgroundConfig): CharBackgroundConfig {
  return {
    ...cfg,
    builtInPresets: [...cfg.builtInPresets],
    imageAssetIds: [...cfg.imageAssetIds],
    customSegments: cfg.customSegments.map((s) => ({ ...s })),
  };
}

export function hasActiveCharBackground(cfg: CharBackgroundConfig | undefined): boolean {
  if (!cfg || !cfg.enabled) return false;
  if (cfg.source === "custom") {
    return cfg.imageAssetIds.length > 0;
  }
  return cfg.builtInPresets.length > 0;
}

export function generateRandomEffectSeed(): number {
  return Math.floor(1 + Math.random() * 999998);
}

// ---------------------------------------------------------------------------
// Deterministic Hashing & Easing
// ---------------------------------------------------------------------------

/** Fast deterministic 32-bit hash returning float in [0, 1). */
export function hashUnit(seed: number, a: number, b = 0, c = 0): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(a | 0, 668265263)) | 0;
  h = (h ^ Math.imul((b | 0) + 17, 2246822519)) | 0;
  h = (h ^ Math.imul((c | 0) + 31, 3266489917)) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** Deterministic signed float in [-1, 1]. */
export function hashSigned(seed: number, a: number, b = 0, c = 0): number {
  return hashUnit(seed, a, b, c) * 2 - 1;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeOutBack(t: number, overshoot = 1.70158): number {
  const x = clamp01(t) - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
}

// ---------------------------------------------------------------------------
// Unicode Grapheme & Word Tokenization
// ---------------------------------------------------------------------------

interface GraphemeSegmenterLike {
  segment(input: string): Iterable<{ segment: string }>;
}

let cachedSegmenter: GraphemeSegmenterLike | null | undefined;

function getGraphemeSegmenter(): GraphemeSegmenterLike | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    const IntlObj = Intl as unknown as {
      Segmenter?: new (
        locales?: string,
        options?: { granularity: "grapheme" }
      ) => GraphemeSegmenterLike;
    };
    cachedSegmenter = IntlObj.Segmenter ? new IntlObj.Segmenter(undefined, { granularity: "grapheme" }) : null;
  } catch {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

/** Splits text into visual grapheme clusters (handles surrogate pairs, emoji ZWJ & combining marks). */
export function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  const seg = getGraphemeSegmenter();
  if (seg) {
    const out: string[] = [];
    for (const part of seg.segment(text)) {
      out.push(part.segment);
    }
    return out;
  }
  return Array.from(text);
}

export interface TextCharToken {
  char: string;
  lineIndex: number;
  charIndexInLine: number;
  /** Flat index across all lines (excluding newline separators). */
  flatIndex: number;
  /** Sequential index among non-whitespace characters (-1 for whitespace). */
  visibleCharIndex: number;
  /** Word index across all lines (-1 for whitespace). */
  wordIndex: number;
  isWhitespace: boolean;
}

export interface TokenizedTextBlock {
  lines: string[];
  tokens: TextCharToken[];
  lineTokens: TextCharToken[][];
  totalFlatChars: number;
  totalVisibleChars: number;
  totalWords: number;
}

export function tokenizeTextLines(lines: readonly string[]): TokenizedTextBlock {
  const tokens: TextCharToken[] = [];
  const lineTokens: TextCharToken[][] = [];
  let flatIndex = 0;
  let visibleCharIndex = 0;
  let wordIndex = -1;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex] ?? "";
    const graphemes = segmentGraphemes(line);
    const curLine: TextCharToken[] = [];
    let inWord = false;

    for (let c = 0; c < graphemes.length; c++) {
      const ch = graphemes[c];
      const isWhitespace = /^\s+$/.test(ch);
      let tokWordIdx = -1;
      let tokVisIdx = -1;
      if (!isWhitespace) {
        if (!inWord) {
          wordIndex += 1;
          inWord = true;
        }
        tokWordIdx = wordIndex;
        tokVisIdx = visibleCharIndex++;
      } else {
        inWord = false;
      }

      const tok: TextCharToken = {
        char: ch,
        lineIndex,
        charIndexInLine: c,
        flatIndex: flatIndex++,
        visibleCharIndex: tokVisIdx,
        wordIndex: tokWordIdx,
        isWhitespace,
      };
      tokens.push(tok);
      curLine.push(tok);
    }

    lineTokens.push(curLine);
  }

  return {
    lines: [...lines],
    tokens,
    lineTokens,
    totalFlatChars: flatIndex,
    totalVisibleChars: visibleCharIndex,
    totalWords: wordIndex + 1,
  };
}

/**
 * Generates clean initial custom segment rules for the visual segment editor
 * (e.g. splitting by word or by character across non-newline graphemes).
 */
export function buildDefaultCustomSegments(
  text: string,
  mode: "word" | "char" = "word"
): CharBgSegmentRule[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const block = tokenizeTextLines(lines);
  if (block.tokens.length === 0) return [];

  const rules: CharBgSegmentRule[] = [];
  if (mode === "char") {
    for (const tok of block.tokens) {
      if (tok.isWhitespace) continue;
      rules.push({ start: tok.flatIndex, end: tok.flatIndex + 1, enabled: true });
    }
    return rules;
  }

  let curStart = -1;
  let curWord = -1;
  let curLine = -1;
  for (const tok of block.tokens) {
    if (tok.isWhitespace) {
      if (curStart !== -1) {
        rules.push({ start: curStart, end: tok.flatIndex, enabled: true });
        curStart = -1;
      }
      continue;
    }
    if (curStart === -1) {
      curStart = tok.flatIndex;
      curWord = tok.wordIndex;
      curLine = tok.lineIndex;
    } else if (tok.wordIndex !== curWord || tok.lineIndex !== curLine) {
      rules.push({ start: curStart, end: tok.flatIndex, enabled: true });
      curStart = tok.flatIndex;
      curWord = tok.wordIndex;
      curLine = tok.lineIndex;
    }
  }
  if (curStart !== -1) {
    rules.push({ start: curStart, end: block.totalFlatChars, enabled: true });
  }
  return rules;
}

// ---------------------------------------------------------------------------
// Character / Part Background Tile Resolution
// ---------------------------------------------------------------------------

export interface ResolvedCharBgTile {
  tileIndex: number;
  lineIndex: number;
  /** Flat token indices belonging to this cutout tile on `lineIndex`. */
  flatIndices: number[];
  /** Index into the active image/preset pool (0..poolCount-1). */
  imageSlotIndex: number;
  rotationRad: number;
  /** Normalized jitter offsets in 1080p reference pixels (multiply by scaleFactor). */
  offsetXRefPx: number;
  offsetYRefPx: number;
  scaleFactor: number;
}

function pickPoolSlotIndex(
  tileIndex: number,
  poolCount: number,
  mode: CharBgAssignmentMode,
  seed: number,
  pinnedIndex?: number
): number {
  if (poolCount <= 1) return 0;
  if (typeof pinnedIndex === "number" && Number.isFinite(pinnedIndex) && pinnedIndex >= 0) {
    return Math.floor(pinnedIndex) % poolCount;
  }
  if (mode === "traverse") {
    return tileIndex % poolCount;
  }
  if (mode === "ping-pong") {
    const cycle = poolCount * 2 - 2;
    const pos = tileIndex % cycle;
    return pos < poolCount ? pos : cycle - pos;
  }
  return Math.floor(hashUnit(seed, tileIndex, 7919) * poolCount) % poolCount;
}

/**
 * Resolves deterministic background cutout tiles for a tokenized text block.
 * Splits custom ranges automatically at line boundaries so multi-line custom segments
 * never stretch across separate lines.
 */
export function resolveCharBgTiles(
  block: TokenizedTextBlock,
  config: CharBackgroundConfig,
  poolCount: number
): ResolvedCharBgTile[] {
  if (!config.enabled || poolCount <= 0 || block.tokens.length === 0) return [];

  const groups: Array<{ lineIndex: number; flatIndices: number[]; pinnedImageIndex?: number }> = [];

  if (config.targetMode === "char") {
    for (const tok of block.tokens) {
      if (tok.isWhitespace) continue;
      groups.push({ lineIndex: tok.lineIndex, flatIndices: [tok.flatIndex] });
    }
  } else if (config.targetMode === "word") {
    for (let li = 0; li < block.lineTokens.length; li++) {
      const ltoks = block.lineTokens[li];
      let cur: number[] = [];
      let curWord = -1;
      for (const tok of ltoks) {
        if (tok.isWhitespace) {
          if (cur.length > 0) {
            groups.push({ lineIndex: li, flatIndices: cur });
            cur = [];
            curWord = -1;
          }
          continue;
        }
        if (cur.length === 0 || tok.wordIndex === curWord) {
          cur.push(tok.flatIndex);
          curWord = tok.wordIndex;
        } else {
          groups.push({ lineIndex: li, flatIndices: cur });
          cur = [tok.flatIndex];
          curWord = tok.wordIndex;
        }
      }
      if (cur.length > 0) {
        groups.push({ lineIndex: li, flatIndices: cur });
      }
    }
  } else if (config.targetMode === "line") {
    for (let li = 0; li < block.lineTokens.length; li++) {
      const visible = block.lineTokens[li].filter((t) => !t.isWhitespace).map((t) => t.flatIndex);
      if (visible.length > 0) {
        groups.push({ lineIndex: li, flatIndices: visible });
      }
    }
  } else {
    // targetMode === "custom"
    const effectiveRules =
      config.customSegments.length > 0
        ? config.customSegments
        : buildDefaultCustomSegments(block.lines.join("\n"), "word");

    for (const rule of effectiveRules) {
      if (!rule.enabled) continue;
      const byLine = new Map<number, number[]>();
      for (const tok of block.tokens) {
        if (tok.flatIndex < rule.start || tok.flatIndex >= rule.end) continue;
        if (tok.isWhitespace) continue;
        let arr = byLine.get(tok.lineIndex);
        if (!arr) {
          arr = [];
          byLine.set(tok.lineIndex, arr);
        }
        arr.push(tok.flatIndex);
      }
      for (const [li, indices] of byLine.entries()) {
        if (indices.length > 0) {
          groups.push({
            lineIndex: li,
            flatIndices: indices,
            pinnedImageIndex: rule.imageIndex,
          });
        }
      }
    }
  }

  const maxRotRad = (config.jitterRotationDeg * Math.PI) / 180;
  const maxOffset = config.jitterOffsetPx;
  const maxScaleVar = config.scaleVariance;

  return groups.map((g, tileIndex) => {
    const imageSlotIndex = pickPoolSlotIndex(
      tileIndex,
      poolCount,
      config.assignmentMode,
      config.seed,
      g.pinnedImageIndex
    );
    const rotationRad = maxRotRad > 0 ? hashSigned(config.seed, tileIndex, 101) * maxRotRad : 0;
    const offsetXRefPx = maxOffset > 0 ? hashSigned(config.seed, tileIndex, 211) * maxOffset * 0.55 : 0;
    const offsetYRefPx = maxOffset > 0 ? hashSigned(config.seed, tileIndex, 307) * maxOffset : 0;
    const scaleFactor =
      maxScaleVar > 0 ? 1 + hashSigned(config.seed, tileIndex, 409) * maxScaleVar : 1;

    return {
      tileIndex,
      lineIndex: g.lineIndex,
      flatIndices: g.flatIndices,
      imageSlotIndex,
      rotationRad,
      offsetXRefPx,
      offsetYRefPx,
      scaleFactor,
    };
  });
}

// ---------------------------------------------------------------------------
// Per-Character / Block Transition Evaluation
// ---------------------------------------------------------------------------

export interface BlockClipRectFrac {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface EvaluatedBlockTransition {
  visible: boolean;
  blockOpacity: number;
  blockTranslateYPx: number;
  blockScale: number;
  /** Progress of entry in [0, 1]. */
  inProgress: number;
  /** Progress of exit in [0, 1] (0 = fully visible, 1 = exited). */
  outProgress: number;
  /** Optional normalized clip box for wipe-left/right/up/down transitions. */
  clipRect?: BlockClipRectFrac;
  /** Flat index of the last revealed character for typewriter cursor placement (-1 if none). */
  cursorAfterFlatIndex: number;
  /** Whether blinking typewriter cursor is currently lit. */
  cursorVisible: boolean;
}

export interface EvaluatedCharTransform {
  visible: boolean;
  opacity: number;
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  blurPx: number;
  /** Replacement glyph when `char-scramble` is mid-decode. */
  overrideChar?: string;
}

const SCRAMBLE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@%&*+?!";
export const SCRAMBLE_GLYPH_CHARS: readonly string[] = SCRAMBLE_ALPHABET.split("");

export function evaluateBlockTransitionAtTime(params: {
  effect: CardTransitionEffect | LyricsTransitionEffect;
  options: TextTransitionOptions;
  startSec: number;
  endSec: number;
  enterSec: number;
  exitSec: number;
  playbackSec: number;
  fontSizePx: number;
  tokenBlock: TokenizedTextBlock;
  holdAtEndBoundary?: boolean;
  slideOffsetMult?: number;
  zoomMinScale?: number;
}): EvaluatedBlockTransition {
  const {
    effect,
    options,
    startSec,
    endSec,
    enterSec,
    exitSec,
    playbackSec,
    fontSizePx,
    tokenBlock,
    holdAtEndBoundary = false,
    slideOffsetMult = 0.8,
    zoomMinScale = 0.86,
  } = params;

  const delaySec = Math.max(0, (options.enterDelayMs || 0) / 1000);
  const effectiveStart = startSec + delaySec;

  const pastEnd = holdAtEndBoundary ? playbackSec > endSec + 0.001 : playbackSec >= endSec;
  if (playbackSec < effectiveStart - 0.001 || pastEnd) {
    return {
      visible: false,
      blockOpacity: 0,
      blockTranslateYPx: 0,
      blockScale: 1,
      inProgress: 0,
      outProgress: 1,
      cursorAfterFlatIndex: -1,
      cursorVisible: false,
    };
  }

  const windowDur = Math.max(0.01, endSec - effectiveStart);
  const clampedEnter = Math.min(enterSec, windowDur * (exitSec > 0 ? 0.5 : 0.92));
  const clampedExit = Math.min(exitSec, windowDur * (clampedEnter > 0 ? 0.5 : 0.92));

  const elapsed = Math.max(0, playbackSec - effectiveStart);
  const remaining = Math.max(0, endSec - playbackSec);

  const inProgress = clampedEnter > 0.001 ? clamp01(elapsed / clampedEnter) : 1;
  const outProgress = clampedExit > 0.001 ? clamp01(1 - remaining / clampedExit) : 0;

  let blockOpacity = 1;
  let blockTranslateYPx = 0;
  let blockScale = 1;
  let clipRect: BlockClipRectFrac | undefined;

  if (effect === "fade" || effect === "slide-up" || effect === "slide-down" || effect === "zoom") {
    blockOpacity = Math.min(inProgress, 1 - outProgress);
    const slideDist = fontSizePx * slideOffsetMult;
    if (effect === "slide-up") {
      if (inProgress < 1) blockTranslateYPx += (1 - inProgress) * slideDist;
      if (outProgress > 0) blockTranslateYPx -= outProgress * slideDist;
    } else if (effect === "slide-down") {
      if (inProgress < 1) blockTranslateYPx -= (1 - inProgress) * slideDist;
      if (outProgress > 0) blockTranslateYPx += outProgress * slideDist;
    } else if (effect === "zoom") {
      if (inProgress < 1) blockScale *= zoomMinScale + (1 - zoomMinScale) * inProgress;
      if (outProgress > 0) blockScale *= 1 - (1 - zoomMinScale) * outProgress;
    }
  } else if (isWipeTransition(effect)) {
    const enterEase = easeOutCubic(inProgress);
    const exitEase = easeOutCubic(outProgress);
    if (effect === "wipe-right") {
      clipRect = { x0: exitEase, y0: 0, x1: enterEase, y1: 1 };
    } else if (effect === "wipe-left") {
      clipRect = { x0: 1 - enterEase, y0: 0, x1: 1 - exitEase, y1: 1 };
    } else if (effect === "wipe-down") {
      clipRect = { x0: 0, y0: exitEase, x1: 1, y1: enterEase };
    } else {
      // wipe-up
      clipRect = { x0: 0, y0: 1 - enterEase, x1: 1, y1: 1 - exitEase };
    }
    if (clipRect.x1 <= clipRect.x0 + 0.001 || clipRect.y1 <= clipRect.y0 + 0.001) {
      blockOpacity = 0;
    }
  } else if (isKineticTransition(effect)) {
    if (!options.reverseExit && outProgress > 0) {
      blockOpacity = 1 - outProgress;
    }
  }

  let cursorAfterFlatIndex = -1;
  let cursorVisible = false;
  if (effect === "typewriter" && options.showCursor && blockOpacity > 0.01) {
    const totalUnits =
      options.unit === "word"
        ? Math.max(1, tokenBlock.totalWords)
        : Math.max(1, tokenBlock.totalVisibleChars);
    let revealedUnits = Math.floor(inProgress * totalUnits + 1e-6);
    if (options.reverseExit && outProgress > 0) {
      revealedUnits = Math.min(revealedUnits, Math.ceil((1 - outProgress) * totalUnits - 1e-6));
    }
    // Find last visible token within revealedUnits
    for (let i = tokenBlock.tokens.length - 1; i >= 0; i--) {
      const tok = tokenBlock.tokens[i];
      if (tok.isWhitespace) continue;
      const unitIdx = options.unit === "word" ? tok.wordIndex : tok.visibleCharIndex;
      if (unitIdx < revealedUnits) {
        cursorAfterFlatIndex = tok.flatIndex;
        break;
      }
    }
    const isActivelyTyping = inProgress < 1 || (options.reverseExit && outProgress > 0);
    // Steady on while actively typing, blinks smoothly at ~1.8Hz while holding
    cursorVisible = isActivelyTyping || Math.floor(elapsed * 3.6) % 2 === 0;
  }

  return {
    visible: blockOpacity > 0.005,
    blockOpacity: clamp01(blockOpacity),
    blockTranslateYPx,
    blockScale,
    inProgress,
    outProgress,
    clipRect,
    cursorAfterFlatIndex,
    cursorVisible,
  };
}

/**
 * Evaluates per-character kinetic transition transform for one character token.
 * Non-kinetic transitions return identity transforms (block-level transform applies instead).
 */
export function evaluateCharTransitionTransform(params: {
  effect: CardTransitionEffect | LyricsTransitionEffect;
  options: TextTransitionOptions;
  blockEval: EvaluatedBlockTransition;
  token: TextCharToken;
  tokenBlock: TokenizedTextBlock;
  fontSizePx: number;
  playbackSec: number;
  seed?: number;
}): EvaluatedCharTransform {
  const {
    effect,
    options,
    blockEval,
    token,
    tokenBlock,
    fontSizePx,
    playbackSec,
    seed = 2027,
  } = params;

  if (!isKineticTransition(effect)) {
    return {
      visible: blockEval.visible,
      opacity: 1,
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  if (token.isWhitespace) {
    return {
      visible: true,
      opacity: 1,
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  const totalUnits =
    options.unit === "word"
      ? Math.max(1, tokenBlock.totalWords)
      : Math.max(1, tokenBlock.totalVisibleChars);
  const unitIndex = options.unit === "word" ? token.wordIndex : token.visibleCharIndex;

  if (effect === "typewriter") {
    const threshold = (unitIndex + 1) / totalUnits;
    const entered = blockEval.inProgress >= 1 || blockEval.inProgress >= threshold - 1e-6;
    let exited = false;
    if (options.reverseExit && blockEval.outProgress > 0) {
      // Backspace from the end of the string
      const exitThreshold = (totalUnits - unitIndex) / totalUnits;
      exited = blockEval.outProgress >= exitThreshold - 1e-6;
    }
    const vis = entered && !exited;
    return {
      visible: vis,
      opacity: vis ? 1 : 0,
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  // Smooth staggered per-unit local progress in [0, 1]
  // Window overlap keeps animations snappy even on longer lines
  const windowWidth = Math.max(0.18, Math.min(0.45, 2.2 / Math.max(1, totalUnits)));
  const staggerSpan = Math.max(0, 1 - windowWidth);
  const unitStart = totalUnits > 1 ? (unitIndex / (totalUnits - 1)) * staggerSpan : 0;
  const localIn =
    blockEval.inProgress >= 1
      ? 1
      : clamp01((blockEval.inProgress - unitStart) / Math.max(0.01, windowWidth));

  let localProgress = localIn;
  if (options.reverseExit && blockEval.outProgress > 0) {
    const revIndex = totalUnits - 1 - unitIndex;
    const exitStart = totalUnits > 1 ? (revIndex / (totalUnits - 1)) * staggerSpan : 0;
    const localOut = clamp01((blockEval.outProgress - exitStart) / Math.max(0.01, windowWidth));
    localProgress = Math.min(localProgress, 1 - localOut);
  }

  if (localProgress <= 0.001) {
    return {
      visible: false,
      opacity: 0,
      dx: 0,
      dy: 0,
      scaleX: 0.01,
      scaleY: 0.01,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  if (effect === "char-pop") {
    const sc = Math.max(0.01, easeOutBack(localProgress, 2.1));
    const op = clamp01(localProgress * 2.4);
    return {
      visible: true,
      opacity: op,
      dx: 0,
      dy: 0,
      scaleX: sc,
      scaleY: sc,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  if (effect === "char-scatter") {
    const ease = easeOutCubic(localProgress);
    const inv = 1 - ease;
    const maxDist = fontSizePx * 1.35;
    const dx = hashSigned(seed, token.flatIndex, 13) * maxDist * inv;
    const dy = hashSigned(seed, token.flatIndex, 29) * maxDist * inv;
    const rot = hashSigned(seed, token.flatIndex, 47) * 0.65 * inv;
    const sc = 0.65 + 0.35 * ease;
    return {
      visible: true,
      opacity: clamp01(localProgress * 1.8),
      dx,
      dy,
      scaleX: sc,
      scaleY: sc,
      rotationRad: rot,
      blurPx: 0,
    };
  }

  if (effect === "char-drop") {
    const ease = easeOutCubic(localProgress);
    const inv = 1 - ease;
    return {
      visible: true,
      opacity: clamp01(localProgress * 1.7),
      dx: 0,
      dy: -fontSizePx * 0.85 * inv,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      blurPx: 0,
    };
  }

  if (effect === "char-blur") {
    const ease = easeOutCubic(localProgress);
    const inv = 1 - ease;
    return {
      visible: true,
      opacity: ease,
      dx: 0,
      dy: fontSizePx * 0.12 * inv,
      scaleX: 1 + 0.12 * inv,
      scaleY: 1 + 0.12 * inv,
      rotationRad: 0,
      blurPx: Math.max(0, fontSizePx * 0.18 * inv),
    };
  }

  // effect === "char-scramble"
  if (localProgress >= 0.999) {
    return {
      visible: true,
      opacity: 1,
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      blurPx: 0,
    };
  }
  const tick = Math.floor(playbackSec * 24);
  const idx =
    Math.floor(hashUnit(seed, token.flatIndex, tick, 83) * SCRAMBLE_ALPHABET.length) %
    SCRAMBLE_ALPHABET.length;
  return {
    visible: true,
    opacity: clamp01(0.35 + localProgress * 0.65),
    dx: 0,
    dy: 0,
    scaleX: 1,
    scaleY: 1,
    rotationRad: 0,
    blurPx: 0,
    overrideChar: SCRAMBLE_ALPHABET[idx],
  };
}

// ---------------------------------------------------------------------------
// Still / Idle Text Effect Evaluation
// ---------------------------------------------------------------------------

export interface GlitchSliceBand {
  yFrac: number; // 0..1
  hFrac: number; // 0..1
  offsetPx: number;
}

export interface EvaluatedBlockIdle {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  opacityMult: number;
  /** Non-zero during active glitch bursts (in pixels). */
  rgbSplitPx: number;
  glitchSlices: GlitchSliceBand[];
}

export interface EvaluatedCharIdle {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  opacityMult: number;
}

const IDENTITY_BLOCK_IDLE: EvaluatedBlockIdle = {
  dx: 0,
  dy: 0,
  scaleX: 1,
  scaleY: 1,
  rotationRad: 0,
  opacityMult: 1,
  rgbSplitPx: 0,
  glitchSlices: [],
};

const IDENTITY_CHAR_IDLE: EvaluatedCharIdle = {
  dx: 0,
  dy: 0,
  scaleX: 1,
  scaleY: 1,
  rotationRad: 0,
  opacityMult: 1,
};

export function evaluateBlockIdleAtTime(params: {
  config: TextIdleConfig;
  timeSec: number;
  fontSizePx: number;
  audioEnergy?: number;
}): EvaluatedBlockIdle {
  const { config, timeSec, fontSizePx, audioEnergy = 0 } = params;
  if (config.effect === "none" || config.intensity <= 0.001) {
    return IDENTITY_BLOCK_IDLE;
  }

  const intensity = clamp01(config.intensity);
  const speed = clampNumber(config.speed, 0.25, 3, 1);
  const seed = config.seed || 1337;
  const t = timeSec * speed;

  if (config.effect === "glitch") {
    // Deterministic burst cadence: brief crisp bursts punctuated by calm periods
    const burstSlot = Math.floor(t * 7.5);
    const burstRoll = hashUnit(seed, burstSlot, 503);
    const burstChance = 0.16 + intensity * 0.34;
    if (burstRoll > burstChance) {
      return IDENTITY_BLOCK_IDLE;
    }

    const microTick = Math.floor(t * 30);
    const strength = (0.45 + 0.55 * hashUnit(seed, microTick, 613)) * intensity;
    const rgbSplitPx = Math.max(1.5, fontSizePx * 0.095 * strength);
    const sliceCount = 2 + Math.floor(hashUnit(seed, microTick, 701) * 4);
    const glitchSlices: GlitchSliceBand[] = [];
    for (let s = 0; s < sliceCount; s++) {
      const yFrac = hashUnit(seed, microTick, 800 + s);
      const hFrac = 0.05 + hashUnit(seed, microTick, 900 + s) * 0.16;
      const offsetPx = hashSigned(seed, microTick, 1000 + s) * fontSizePx * 0.28 * strength;
      glitchSlices.push({ yFrac, hFrac, offsetPx });
    }
    const dx = hashSigned(seed, microTick, 1103) * fontSizePx * 0.04 * strength;
    const dy = hashSigned(seed, microTick, 1117) * fontSizePx * 0.025 * strength;
    const opacityMult = 1 - hashUnit(seed, microTick, 1129) * 0.22 * strength;

    return {
      dx,
      dy,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      opacityMult: clampNumber(opacityMult, 0.5, 1, 1),
      rgbSplitPx,
      glitchSlices,
    };
  }

  if (config.effect === "pulse") {
    const wave = Math.sin(t * Math.PI * 1.8);
    const sc = 1 + wave * 0.075 * intensity;
    return {
      ...IDENTITY_BLOCK_IDLE,
      scaleX: sc,
      scaleY: sc,
    };
  }

  if (config.effect === "beat-bounce") {
    const clampedEnergy = clamp01(audioEnergy);
    // Gentle fallback breathing if no audio track is loaded in preview
    const effective =
      clampedEnergy > 0.001
        ? clampedEnergy
        : Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2.2), 2) * 0.55;
    const sc = 1 + effective * 0.14 * intensity;
    const dy = -effective * fontSizePx * 0.12 * intensity;
    return {
      ...IDENTITY_BLOCK_IDLE,
      dy,
      scaleX: sc,
      scaleY: sc,
    };
  }

  if (config.scope === "block") {
    if (config.effect === "shake") {
      const tick = Math.floor(t * 28);
      const amp = fontSizePx * 0.07 * intensity;
      return {
        ...IDENTITY_BLOCK_IDLE,
        dx: hashSigned(seed, tick, 11) * amp,
        dy: hashSigned(seed, tick, 23) * amp,
        rotationRad: hashSigned(seed, tick, 37) * 0.025 * intensity,
      };
    }
    if (config.effect === "zine-wobble") {
      const step = Math.floor(t * 7);
      const amp = fontSizePx * 0.045 * intensity;
      return {
        ...IDENTITY_BLOCK_IDLE,
        dx: hashSigned(seed, step, 41) * amp,
        dy: hashSigned(seed, step, 53) * amp,
        rotationRad: hashSigned(seed, step, 67) * 0.045 * intensity,
      };
    }
    if (config.effect === "float") {
      return {
        ...IDENTITY_BLOCK_IDLE,
        dx: Math.sin(t * 1.15) * fontSizePx * 0.055 * intensity,
        dy: Math.sin(t * 1.85) * fontSizePx * 0.14 * intensity,
        rotationRad: Math.sin(t * 0.9) * 0.022 * intensity,
      };
    }
    if (config.effect === "flicker") {
      const tick = Math.floor(t * 22);
      const dip = hashUnit(seed, tick, 97) < 0.28 * intensity ? 0.35 + hashUnit(seed, tick, 107) * 0.45 : 1;
      const slow = 0.9 + 0.1 * Math.sin(t * 11.3);
      return {
        ...IDENTITY_BLOCK_IDLE,
        opacityMult: clampNumber(dip * slow, 0.2, 1, 1),
      };
    }
  }

  return IDENTITY_BLOCK_IDLE;
}

export function evaluateCharIdleAtTime(params: {
  config: TextIdleConfig;
  timeSec: number;
  charIndex: number;
  fontSizePx: number;
}): EvaluatedCharIdle {
  const { config, timeSec, charIndex, fontSizePx } = params;
  if (config.effect === "none" || config.intensity <= 0.001) {
    return IDENTITY_CHAR_IDLE;
  }

  const intensity = clamp01(config.intensity);
  const speed = clampNumber(config.speed, 0.25, 3, 1);
  const seed = config.seed || 1337;
  const t = timeSec * speed;

  if (config.effect === "wave") {
    const phase = t * 4.4 - charIndex * 0.58;
    const dy = Math.sin(phase) * fontSizePx * 0.16 * intensity;
    const rot = Math.cos(phase) * 0.055 * intensity;
    return {
      dx: 0,
      dy,
      scaleX: 1,
      scaleY: 1,
      rotationRad: rot,
      opacityMult: 1,
    };
  }

  if (config.scope !== "char") {
    return IDENTITY_CHAR_IDLE;
  }

  if (config.effect === "shake") {
    const tick = Math.floor(t * 30);
    const amp = fontSizePx * 0.065 * intensity;
    return {
      dx: hashSigned(seed, tick, charIndex, 17) * amp,
      dy: hashSigned(seed, tick, charIndex, 31) * amp,
      scaleX: 1,
      scaleY: 1,
      rotationRad: hashSigned(seed, tick, charIndex, 43) * 0.04 * intensity,
      opacityMult: 1,
    };
  }

  if (config.effect === "zine-wobble") {
    // Classic 7 FPS stop-motion boiling-line / ransom-note cutout motion
    const step = Math.floor(t * 7);
    const amp = fontSizePx * 0.05 * intensity;
    return {
      dx: hashSigned(seed, step, charIndex, 61) * amp,
      dy: hashSigned(seed, step, charIndex, 73) * amp,
      scaleX: 1 + hashSigned(seed, step, charIndex, 89) * 0.035 * intensity,
      scaleY: 1 + hashSigned(seed, step, charIndex, 97) * 0.035 * intensity,
      rotationRad: hashSigned(seed, step, charIndex, 109) * 0.075 * intensity,
      opacityMult: 1,
    };
  }

  if (config.effect === "float") {
    const phase = t * 1.9 + charIndex * 0.42;
    return {
      dx: Math.cos(phase * 0.7) * fontSizePx * 0.03 * intensity,
      dy: Math.sin(phase) * fontSizePx * 0.12 * intensity,
      scaleX: 1,
      scaleY: 1,
      rotationRad: Math.sin(phase * 0.6) * 0.025 * intensity,
      opacityMult: 1,
    };
  }

  if (config.effect === "flicker") {
    const tick = Math.floor(t * 20);
    const roll = hashUnit(seed, tick, charIndex, 131);
    const opacityMult =
      roll < 0.22 * intensity ? 0.3 + hashUnit(seed, tick, charIndex, 149) * 0.5 : 1;
    return {
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      opacityMult: clampNumber(opacityMult, 0.2, 1, 1),
    };
  }

  return IDENTITY_CHAR_IDLE;
}

export function getCharBgPoolCount(cfg: CharBackgroundConfig | undefined): number {
  if (!cfg || !cfg.enabled) return 0;
  return cfg.source === "custom" ? cfg.imageAssetIds.length : cfg.builtInPresets.length;
}
