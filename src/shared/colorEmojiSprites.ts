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

export interface ColorEmojiOverlaySprites {
  lyrics?: ColorEmojiLyricsSprites;
  titleCard?: ColorEmojiCardSprites;
  endCard?: ColorEmojiCardSprites;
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
