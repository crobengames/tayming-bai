import { sanitizeCssFontFamily } from "./fonts.js";

export const MONOCHROME_EMOJI_FONT_FAMILY = "Noto Emoji";
export const MONOCHROME_EMOJI_FONT_FILE = "NotoEmoji.ttf";
export const COLOR_EMOJI_FONT_STACK =
  '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export interface EmojiTextSegment {
  text: string;
  isEmoji: boolean;
}

const EMOJI_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const EMOJI_FLAG_RE = /^\p{Regional_Indicator}{2}$/u;
const EMOJI_KEYCAP_RE = /^[#*0-9]\uFE0F?\u20E3$/u;
const EMOJI_QUICK_TEST_RE =
  /(\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3)/u;

type GraphemeSegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

let cachedSegmenter: GraphemeSegmenterLike | null | undefined;

function getGraphemeSegmenter(): GraphemeSegmenterLike | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    cachedSegmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  } else {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

export function isEmojiGrapheme(grapheme: string): boolean {
  if (!grapheme) return false;
  return (
    EMOJI_PICTOGRAPHIC_RE.test(grapheme) ||
    EMOJI_FLAG_RE.test(grapheme) ||
    EMOJI_KEYCAP_RE.test(grapheme)
  );
}

/**
 * Strips Unicode VS16 (U+FE0F) color-presentation selectors from an emoji sequence
 * so browsers and libass render it using the monochrome outline Noto Emoji font
 * instead of jumping to a system color emoji font (e.g. for ❤️ or ☀️).
 */
export function toMonochromeEmojiText(emojiText: string): string {
  return emojiText.replace(/\uFE0F/g, "");
}

export function containsEmoji(text: string): boolean {
  if (!text) return false;
  return EMOJI_QUICK_TEST_RE.test(text);
}

export function cuesContainEmoji(cues: readonly { text: string }[]): boolean {
  for (const cue of cues) {
    if (containsEmoji(cue.text)) return true;
  }
  return false;
}

/**
 * Splits a string into contiguous non-emoji text runs and individual/adjacent emoji runs.
 * Spaces and punctuation stay in non-emoji runs so normal font spacing is preserved.
 */
export function splitEmojiRuns(text: string): EmojiTextSegment[] {
  if (!text) return [];
  if (!containsEmoji(text)) {
    return [{ text, isEmoji: false }];
  }

  const segmenter = getGraphemeSegmenter();
  const graphemes: string[] = segmenter
    ? Array.from(segmenter.segment(text), (item) => item.segment)
    : Array.from(text);

  const runs: EmojiTextSegment[] = [];
  for (const grapheme of graphemes) {
    const isEmoji = isEmojiGrapheme(grapheme);
    const prev = runs[runs.length - 1];
    if (prev && prev.isEmoji === isEmoji) {
      prev.text += grapheme;
    } else {
      runs.push({ text: grapheme, isEmoji });
    }
  }
  return runs;
}

export function buildFontFamilyWithEmoji(
  primaryFontFamily: string,
  monochromeEmoji: boolean
): string {
  const safePrimary = sanitizeCssFontFamily(primaryFontFamily, "Segoe UI");
  return monochromeEmoji
    ? `"${safePrimary}", "${MONOCHROME_EMOJI_FONT_FAMILY}", sans-serif`
    : `"${safePrimary}", ${COLOR_EMOJI_FONT_STACK}`;
}
