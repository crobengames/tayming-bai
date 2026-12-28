import { describe, expect, it } from "vitest";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  INACTIVE_SCALE,
  SLOT_GAP_MULT,
  computeBlockHeightUnits,
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../lyricLayout";

describe("lyricLayout", () => {
  it("computes resolution-independent maxCharsPerLine and wraps tighter in 9:16 than 16:9", () => {
    const hd169 = computeMaxCharsPerLine({
      width: 1280,
      height: 720,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Segoe UI",
    });
    const fhd169 = computeMaxCharsPerLine({
      width: 1920,
      height: 1080,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Segoe UI",
    });
    const hd916 = computeMaxCharsPerLine({
      width: 720,
      height: 1280,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Segoe UI",
    });
    const fhd916 = computeMaxCharsPerLine({
      width: 1080,
      height: 1920,
      fontSizePx: 52,
      maxWidthPct: 0.82,
      bold: true,
      fontFamily: "Segoe UI",
    });

    expect(hd169).toBe(fhd169);
    expect(hd916).toBe(fhd916);
    expect(fhd916).toBeLessThan(fhd169);
  });

  it("balances two-line wraps cleanly without leaving a lone orphan word", () => {
    const lines = wrapLyricText("Sa matag adlaw nga ikaw akong makita ko", 28);
    expect(lines).toHaveLength(2);
    expect(Math.abs(lines[0].length - lines[1].length)).toBeLessThanOrEqual(8);
    expect(lines[1].split(/\s+/).length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe("Sa matag adlaw nga ikaw akong makita ko");
  });

  it("wraps very long lyrics into 3+ balanced lines without dropping words", () => {
    const text =
      "Bisan unsa pa ang mahitabo sa atong kinabuhi dili gyud ko mobiya kanimo hangtod sa kahangturan";
    const lines = wrapLyricText(text, 30);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(30);
    }
    expect(lines.join(" ")).toBe(text);
  });

  it("preserves explicit manual line breaks and only wraps individual lines that exceed the limit", () => {
    const lines = wrapLyricText("First manual line\nSecond manual line", 40);
    expect(lines).toEqual(["First manual line", "Second manual line"]);

    const mixed = wrapLyricText(
      "Short top\nThis second manual line is long enough to wrap",
      32
    );
    expect(mixed[0]).toBe("Short top");
    expect(mixed.length).toBe(3);
    expect(mixed[1].length).toBeLessThanOrEqual(32);
    expect(mixed[2].length).toBeLessThanOrEqual(32);
  });

  it("computes dynamic height-aware Prev/Next offsets with exact SLOT_GAP_MULT clearance", () => {
    for (const activeLines of [1, 2, 3]) {
      for (const contextLines of [1, 2, 3]) {
        const prevCenter = computePrevCenterOffsetUnits(activeLines, contextLines);
        const nextCenter = computeNextCenterOffsetUnits(activeLines, contextLines);

        const activeHalf = computeBlockHeightUnits(activeLines, 1) / 2;
        const contextHalf = computeBlockHeightUnits(contextLines, INACTIVE_SCALE) / 2;

        // Prev bottom edge must sit exactly SLOT_GAP_MULT above Active top edge
        const prevBottom = prevCenter + contextHalf;
        const activeTop = -activeHalf;
        expect(activeTop - prevBottom).toBeCloseTo(SLOT_GAP_MULT, 5);

        // Next top edge must sit exactly SLOT_GAP_MULT below Active bottom edge
        const nextTop = nextCenter - contextHalf;
        const activeBottom = activeHalf;
        expect(nextTop - activeBottom).toBeCloseTo(SLOT_GAP_MULT, 5);
      }
    }

    // Sanity check: 2-line active expands well beyond 1-line spacing
    expect(Math.abs(computePrevCenterOffsetUnits(2, 2))).toBeGreaterThan(
      Math.abs(computePrevCenterOffsetUnits(1, 1)) + ACTIVE_LINE_HEIGHT_MULT * 0.8
    );
  });
});
