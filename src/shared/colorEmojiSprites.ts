export interface RenderedTextSprite {
  /** Base64-encoded RGBA PNG (without data URL prefix) */
  pngBase64: string;
  width: number;
  height: number;
  /** Offset in pixels from sprite top-left to the text horizontal alignment anchor */
  anchorOffsetX: number;
  /** Offset in pixels from sprite top-left to the text vertical center */
  anchorOffsetY: number;
}

export interface ColorEmojiLyricsSprites {
  /** Keyed by wrapped cue text (lines joined by "\n") — active line style */
  activeByText: Record<string, RenderedTextSprite>;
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
