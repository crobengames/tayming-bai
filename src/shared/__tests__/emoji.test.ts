import { describe, expect, it } from "vitest";
import {
  COLOR_EMOJI_FONT_STACK,
  MONOCHROME_EMOJI_FONT_FAMILY,
  buildFontFamilyWithEmoji,
  containsEmoji,
  cuesContainEmoji,
  isEmojiGrapheme,
  splitEmojiRuns,
  toMonochromeEmojiText,
} from "../emoji.js";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
  normalizeEndCardConfig,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
} from "../types.js";

describe("emoji shared helpers", () => {
  it("detects standard, VS16, ZWJ, flag, and keycap emojis without false positives on text", () => {
    expect(containsEmoji("Makaingon sa 😉")).toBe(true);
    expect(containsEmoji("Love ❤️ you")).toBe(true);
    expect(containsEmoji("Family 👨‍👩‍👧‍👦")).toBe(true);
    expect(containsEmoji("Cebu 🇵🇭")).toBe(true);
    expect(containsEmoji("Count 1️⃣")).toBe(true);
    expect(containsEmoji("Gihigugma tika, bay! 123 #tag")).toBe(false);
    expect(containsEmoji("")).toBe(false);
    expect(isEmojiGrapheme("😉")).toBe(true);
    expect(isEmojiGrapheme("A")).toBe(false);
    expect(isEmojiGrapheme(" ")).toBe(false);
  });

  it("checks whether any cue in a list contains emojis", () => {
    expect(cuesContainEmoji([{ text: "Line 1" }, { text: "Line 2 🔥" }])).toBe(true);
    expect(cuesContainEmoji([{ text: "Line 1" }, { text: "Line 2" }])).toBe(false);
  });

  it("splits text into emoji and non-emoji runs while keeping spaces in text runs", () => {
    const runs = splitEmojiRuns("sa 😉 🔥 bay");
    expect(runs).toEqual([
      { text: "sa ", isEmoji: false },
      { text: "😉", isEmoji: true },
      { text: " ", isEmoji: false },
      { text: "🔥", isEmoji: true },
      { text: " bay", isEmoji: false },
    ]);
  });

  it("strips VS16 color variation selector for monochrome rendering", () => {
    expect(toMonochromeEmojiText("❤️")).toBe("❤");
    expect(toMonochromeEmojiText("😉")).toBe("😉");
  });

  it("builds font stacks for monochrome vs color emoji modes", () => {
    expect(buildFontFamilyWithEmoji("Segoe UI", true)).toContain(MONOCHROME_EMOJI_FONT_FAMILY);
    expect(buildFontFamilyWithEmoji("Segoe UI", false)).toContain(COLOR_EMOJI_FONT_STACK);
  });

  it("defaults monochromeEmoji to true and normalizes legacy configs cleanly", () => {
    expect(DEFAULT_LYRICS_STYLE.monochromeEmoji).toBe(true);
    expect(DEFAULT_TITLE_CARD_CONFIG.monochromeEmoji).toBe(true);
    expect(DEFAULT_END_CARD_CONFIG.monochromeEmoji).toBe(true);

    expect(normalizeLyricsStyleConfig({}).monochromeEmoji).toBe(true);
    expect(normalizeLyricsStyleConfig({ monochromeEmoji: false }).monochromeEmoji).toBe(false);
    expect(normalizeTitleCardConfig({}).monochromeEmoji).toBe(true);
    expect(normalizeTitleCardConfig({ monochromeEmoji: false }).monochromeEmoji).toBe(false);
    expect(normalizeEndCardConfig({}).monochromeEmoji).toBe(true);
    expect(normalizeEndCardConfig({ monochromeEmoji: false }).monochromeEmoji).toBe(false);
  });
});
