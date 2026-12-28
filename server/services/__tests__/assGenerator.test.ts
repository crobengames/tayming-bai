import { describe, expect, it } from "vitest";
import { DEFAULT_LYRICS_STYLE } from "../../../src/shared/types.js";
import { escapeAssText, formatAssTime, generateAssSubtitle, hexToAssColor } from "../assGenerator.js";

describe("assGenerator", () => {
  it("converts hex colors to ASS &HAABBGGRR format", () => {
    expect(hexToAssColor("#3771C8", 1)).toBe("&H00C87137");
    expect(hexToAssColor("#FF6600", 1)).toBe("&H000066FF");
    expect(hexToAssColor("#000000", 0)).toBe("&HFF000000");
  });

  it("formats ASS timestamps with centiseconds", () => {
    expect(formatAssTime(0)).toBe("0:00:00.00");
    expect(formatAssTime(65.43)).toBe("0:01:05.43");
  });

  it("escapes ASS control characters safely", () => {
    expect(escapeAssText("a {b} c\nd")).toBe("a \\{b\\} c\\Nd");
  });

  it("generates single-line ASS events without context lines", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 2, endSec: 5, text: "First line" },
        { id: "2", startSec: 6, endSec: 9, text: "Second line" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "single", fadeMs: 150 },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("PlayResX: 1920");
    expect(ass).toContain("PlayResY: 1080");
    expect(ass).toContain("\\fad(150,150)");
    expect(ass).not.toContain(",Context,");
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(2);
  });

  it("generates 3-line focus ASS events with dimmed prev and next lines", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 2, endSec: 5, text: "Line One" },
        { id: "2", startSec: 6, endSec: 9, text: "Line Two" },
        { id: "3", startSec: 10, endSec: 13, text: "Line Three" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "three-line" },
      width: 1080,
      height: 1920,
      offsetMs: 500,
    });
    // Cue 1: Active + Next (2), Cue 2: Prev + Active + Next (3), Cue 3: Prev + Active (2) = 7 events
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(7);
    expect(ass).toContain(",Context,");
    expect(ass).toContain("0:00:02.50,0:00:05.50");
  });
});
