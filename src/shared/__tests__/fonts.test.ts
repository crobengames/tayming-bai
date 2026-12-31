import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUNDLED_FONT_DEFINITIONS,
  isBundledFontFamily,
  isExcludedFontFamily,
  parseGoogleFontInput,
  resolveCueFontFamily,
  sanitizeAssFontFamily,
  sanitizeCssFontFamily,
  slugifyFontFamily,
} from "../fonts.js";
import { buildFontFamilyWithEmoji } from "../emoji.js";
import { computeMaxCharsPerLine } from "../lyricLayout.js";
import { sanitizeCues } from "../subtitles.js";
import { buildCueSpriteKey } from "../colorEmojiSprites.js";

describe("shared font registry & helpers", () => {
  it("bundles all declared OFL font files on disk", () => {
    const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
    expect(BUNDLED_FONT_DEFINITIONS.length).toBeGreaterThanOrEqual(8);
    for (const def of BUNDLED_FONT_DEFINITIONS) {
      expect(isBundledFontFamily(def.family)).toBe(true);
      expect(def.assMetricScale).toBeGreaterThanOrEqual(1);
      expect(def.assMetricScale).toBeLessThanOrEqual(2.2);
      for (const file of def.files) {
        expect(existsSync(path.join(fontsDir, file))).toBe(true);
      }
    }
  });

  it("sanitizes CSS and ASS font names safely", () => {
    expect(sanitizeCssFontFamily('My "Quoted" \\ Font;\n')).toBe("My Quoted  Font");
    expect(sanitizeCssFontFamily("   ")).toBe("Segoe UI");
    expect(sanitizeAssFontFamily("Bad,Font{Name}\r\n")).toBe("BadFontName");
    expect(sanitizeAssFontFamily("")).toBe("Segoe UI");

    expect(buildFontFamilyWithEmoji('Custom "Font"', true)).toBe(
      '"Custom Font", "Noto Emoji", sans-serif'
    );
    expect(buildFontFamilyWithEmoji("Pacifico", false)).toContain('"Pacifico", "Segoe UI Emoji"');
  });

  it("parses Google Font names, specimen URLs, and CSS2 URLs while rejecting arbitrary hosts", () => {
    expect(parseGoogleFontInput("Permanent Marker")).toBe("Permanent Marker");
    expect(parseGoogleFontInput("  Press Start 2P  ")).toBe("Press Start 2P");
    expect(parseGoogleFontInput("https://fonts.google.com/specimen/Permanent+Marker")).toBe(
      "Permanent Marker"
    );
    expect(
      parseGoogleFontInput("https://fonts.google.com/noto/specimen/Noto+Sans+JP?query=noto")
    ).toBe("Noto Sans JP");
    expect(
      parseGoogleFontInput(
        "https://fonts.googleapis.com/css2?family=Roboto+Slab:wght@400;700&display=swap"
      )
    ).toBe("Roboto Slab");
    expect(parseGoogleFontInput("https://evil.example/specimen/Bangers")).toBeNull();
    expect(parseGoogleFontInput("file:///etc/passwd")).toBeNull();
    expect(parseGoogleFontInput("<script>alert(1)</script>")).toBeNull();
    expect(slugifyFontFamily("Playfair Display")).toBe("playfair-display");
  });

  it("excludes internal emoji and symbol-only font families", () => {
    expect(isExcludedFontFamily("Noto Emoji")).toBe(true);
    expect(isExcludedFontFamily("Segoe UI Emoji")).toBe(true);
    expect(isExcludedFontFamily("Wingdings")).toBe(true);
    expect(isExcludedFontFamily(".SF NS")).toBe(true);
    expect(isExcludedFontFamily("Montserrat")).toBe(false);
  });

  it("resolves and preserves per-cue fontFamily overrides cleanly", () => {
    expect(resolveCueFontFamily({ fontFamily: "Pacifico" }, "Montserrat")).toBe("Pacifico");
    expect(resolveCueFontFamily({ fontFamily: "   " }, "Montserrat")).toBe("Montserrat");
    expect(resolveCueFontFamily({}, "Montserrat")).toBe("Montserrat");

    const sanitized = sanitizeCues([
      { id: "c1", startSec: 0, endSec: 2, text: "Hello", fontFamily: "  Pacifico  " },
      { id: "c2", startSec: 2.5, endSec: 4, text: "World", fontFamily: "   " },
    ]);
    expect(sanitized[0].fontFamily).toBe("Pacifico");
    expect(sanitized[1].fontFamily).toBeUndefined();

    expect(buildCueSpriteKey("Hello", "Montserrat", "Montserrat")).toBe("Hello");
    expect(buildCueSpriteKey("Hello", "Pacifico", "Montserrat")).toBe("Pacifico\u0000Hello");
  });

  it("uses condensed char-width factors for condensed bundled fonts", () => {
    const oswaldChars = computeMaxCharsPerLine({
      width: 1080,
      height: 1920,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Oswald",
    });
    const montserratChars = computeMaxCharsPerLine({
      width: 1080,
      height: 1920,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Montserrat",
    });
    expect(oswaldChars).toBeGreaterThan(montserratChars);
  });
});
