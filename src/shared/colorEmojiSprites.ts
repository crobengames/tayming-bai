import type {
  CardSubtextEntryOrder,
  CardTransitionEffect,
  CharBackgroundConfig,
  LyricsTransitionEffect,
  SubtextEntryTimingMode,
  TextAlign,
  TextIdleConfig,
  TextTransitionOptions,
} from "./types.js";

export interface SpriteLineRect {
  /** Pixel bounds inside the sprite PNG for one wrapped lyric line */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderedTextSprite {
  /** Base64-encoded RGBA PNG (without data URL prefix) */
  pngBase64: string;
  width: number;
  height: number;
  /** Offset in pixels from sprite top-left to the text horizontal alignment anchor */
  anchorOffsetX: number;
  /** Offset in pixels from sprite top-left to the text vertical center */
  anchorOffsetY: number;
  /** Optional per-wrapped-line pixel bounds used for karaoke horizontal sweep clipping */
  lineRects?: SpriteLineRect[];
}

export interface ColorEmojiLyricsSprites {
  /** Keyed by wrapped cue text (lines joined by "\n") — active/unsung line style */
  activeByText: Record<string, RenderedTextSprite>;
  /** Keyed by wrapped cue text (lines joined by "\n") — sung/highlighted karaoke style */
  sungByText?: Record<string, RenderedTextSprite>;
  /** Keyed by wrapped cue text (lines joined by "\n") — inactive/dim style */
  contextByText: Record<string, RenderedTextSprite>;
}

export interface ColorEmojiCardSprites {
  title?: RenderedTextSprite;
  subtext?: RenderedTextSprite;
}

export interface AdvancedCharLayoutMetric {
  flatIndex: number;
  lineIndex: number;
  /** Character left X relative to line start. */
  x: number;
  width: number;
  isWhitespace: boolean;
  /** Key into glyphSprites map (empty for whitespace). */
  glyphKey: string;
  /** Optional karaoke sung highlight glyph key. */
  sungGlyphKey?: string;
}

export interface AdvancedTextBlockPlan {
  blockId: string;
  role: "title" | "subtext" | "lyric";
  lines: string[];
  align: TextAlign;
  fontSizePx: number;
  lineHeight: number;
  maxLineWidth: number;
  totalHeight: number;
  /** Optional horizontal offset from the card's default anchorX (for per-subtext align / free X). */
  anchorOffsetX?: number;
  /** Vertical offset from the card/lyrics anchorY to this block's center. */
  centerOffsetY: number;
  scaleFactor: number;
  opacity: number;
  fillColor: string;
  outlineColor: string;
  outlineWidth: number;
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number;
  entryTimingMode?: SubtextEntryTimingMode;
  transitionEffect: CardTransitionEffect | LyricsTransitionEffect;
  transitionMs: number;
  transitionOptions: TextTransitionOptions;
  idleEffect: TextIdleConfig;
  charBackground: CharBackgroundConfig;
  /** Keys into cutoutSprites map for this block's active cutout image pool. */
  charBgPoolKeys: string[];
  lineWidths: number[];
  chars: AdvancedCharLayoutMetric[];
  /** Optional map of scramble glyph character -> glyphKey (populated for char-scramble). */
  scrambleGlyphKeys?: Record<string, string>;
}

export interface AdvancedCardSpriteBundle {
  blocks: AdvancedTextBlockPlan[];
  glyphSprites: Record<string, RenderedTextSprite>;
  cutoutSprites: Record<string, RenderedTextSprite>;
  subtextEntryOrder?: CardSubtextEntryOrder;
  subtextSequenceGapMs?: number;
}

export interface AdvancedLyricsSpriteBundle {
  cuesByKey: Record<string, AdvancedTextBlockPlan>;
  contextByKey: Record<string, RenderedTextSprite>;
  glyphSprites: Record<string, RenderedTextSprite>;
  cutoutSprites: Record<string, RenderedTextSprite>;
}

export interface ColorEmojiOverlaySprites {
  lyrics?: ColorEmojiLyricsSprites;
  titleCard?: ColorEmojiCardSprites;
  endCard?: ColorEmojiCardSprites;
  /** Present when Lyrics uses per-char transitions, wipes, idle effects, letter spacing, or cutouts. */
  advancedLyrics?: AdvancedLyricsSpriteBundle;
  /** Present when Title Card uses advanced text effects, cutouts, or multi-subtext layouts. */
  advancedTitleCard?: AdvancedCardSpriteBundle;
  /** Present when End Card uses advanced text effects, cutouts, or multi-subtext layouts. */
  advancedEndCard?: AdvancedCardSpriteBundle;
}

/**
 * Builds the lookup key for a lyric cue sprite. Uses bare wrapped text when the cue inherits
 * the default Lyrics font (backwards-compatible), and namespaces by font family when overridden.
 */
export function buildCueSpriteKey(
  wrappedText: string,
  cueFontFamily: string,
  defaultFontFamily: string
): string {
  const normCue = (cueFontFamily || "").trim();
  const normDefault = (defaultFontFamily || "").trim();
  if (!normCue || normCue.toLowerCase() === normDefault.toLowerCase()) {
    return wrappedText;
  }
  return `${normCue}\u0000${wrappedText}`;
}
