import { describe, expect, it } from "vitest";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  MIN_EXPORT_CLIP_SEC,
  applyOffset,
  clipCuesToRange,
  computeWindowRangeFromStart,
  findActiveCueIndex,
  formatLrc,
  formatSrt,
  getOutputDimensions,
  parseLrc,
  parseSrt,
  parseTimestamp,
  resolveExportTrimRange,
  sanitizeCues,
  stripSectionHeaders,
} from "../subtitles";

describe("stripSectionHeaders", () => {
  it("strips [Verse], [Pre-Chorus], [Chorus], [Bridge] tags while keeping Cebuano lyrics verbatim", () => {
    const raw = `
[Verse]
Sa matag adlaw nga ikaw akong makita
Ang akong kalibutan mas nindot na

[Pre-Chorus]
Bisan usahay maluya ko

[Chorus]
Ikaw gihapon ang akong pilion

[Bridge]
Dili ko mobiya, magpabilin ko
(Outro)
Verse 2:
    `;
    const lines = stripSectionHeaders(raw);
    expect(lines).toEqual([
      "Sa matag adlaw nga ikaw akong makita",
      "Ang akong kalibutan mas nindot na",
      "Bisan usahay maluya ko",
      "Ikaw gihapon ang akong pilion",
      "Dili ko mobiya, magpabilin ko",
    ]);
  });
});

describe("getOutputDimensions", () => {
  it("returns exact dimensions for 720p and 1080p in 16:9, 9:16, and 1:1", () => {
    expect(getOutputDimensions("1080p", "16:9")).toEqual({ width: 1920, height: 1080 });
    expect(getOutputDimensions("720p", "16:9")).toEqual({ width: 1280, height: 720 });
    expect(getOutputDimensions("1080p", "9:16")).toEqual({ width: 1080, height: 1920 });
    expect(getOutputDimensions("720p", "9:16")).toEqual({ width: 720, height: 1280 });
    expect(getOutputDimensions("1080p", "1:1")).toEqual({ width: 1080, height: 1080 });
    expect(getOutputDimensions("720p", "1:1")).toEqual({ width: 720, height: 720 });
  });
});

describe("applyOffset & sanitizeCues", () => {
  it("shifts cues positively and clamps negative starts to 0", () => {
    const cues = [
      { id: "1", startSec: 0.3, endSec: 2.0, text: "First line" },
      { id: "2", startSec: 5.0, endSec: 8.0, text: "Second line" },
    ];
    const delayed = applyOffset(cues, 500, 10);
    expect(delayed[0].startSec).toBe(0.8);
    expect(delayed[0].endSec).toBe(2.5);
    expect(delayed[1].startSec).toBe(5.5);
    expect(delayed[1].endSec).toBe(8.5);

    const advanced = applyOffset(cues, -500, 10);
    expect(advanced[0].startSec).toBe(0);
    expect(advanced[1].startSec).toBe(4.5);
  });

  it("sorts and resolves overlapping cues", () => {
    const cues = sanitizeCues([
      { startSec: 5, endSec: 9, text: "Second" },
      { startSec: 1, endSec: 6, text: "First" },
    ]);
    expect(cues[0].text).toBe("First");
    expect(cues[0].endSec).toBeLessThan(cues[1].startSec);
  });
});

describe("SRT & LRC round trips", () => {
  it("formats and parses SRT with offset", () => {
    const cues = [
      { id: "a", startSec: 12.5, endSec: 15.75, text: "Sa matag adlaw" },
      { id: "b", startSec: 16.0, endSec: 19.2, text: "Ikaw gihapon" },
    ];
    const srt = formatSrt(cues, 250);
    const parsed = parseSrt(srt);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].text).toBe("Sa matag adlaw");
    expect(parsed[0].startSec).toBeCloseTo(12.75, 2);
    expect(parsed[1].endSec).toBeCloseTo(19.45, 2);
  });

  it("preserves explicit multi-line breaks in SRT and flattens them safely for LRC", () => {
    const cues = [
      { id: "a", startSec: 1.0, endSec: 4.0, text: "Sa matag adlaw\nIkaw akong makita" },
    ];
    const srt = formatSrt(cues, 0);
    expect(srt).toContain("Sa matag adlaw\nIkaw akong makita");
    const parsed = parseSrt(srt);
    expect(parsed[0].text).toBe("Sa matag adlaw\nIkaw akong makita");

    const lrc = formatLrc(cues, 0);
    expect(lrc).toContain("[00:01.00]Sa matag adlaw Ikaw akong makita");
    expect(lrc.trim().split("\n")).toHaveLength(1);
  });

  it("formats and parses LRC timestamps accurately", () => {
    const cues = [
      { id: "a", startSec: 10.2, endSec: 13.0, text: "Line one" },
      { id: "b", startSec: 14.5, endSec: 18.0, text: "Line two" },
    ];
    const lrc = formatLrc(cues, 0);
    expect(lrc).toContain("[00:10.20]Line one");
    const parsed = parseLrc(lrc);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].startSec).toBeCloseTo(10.2, 2);
    expect(parsed[1].text).toBe("Line two");
  });

  it("parses flexible timestamp inputs", () => {
    expect(parseTimestamp("14.5")).toBeCloseTo(14.5, 3);
    expect(parseTimestamp("01:05.25")).toBeCloseTo(65.25, 3);
    expect(parseTimestamp("00:02:10,500")).toBeCloseTo(130.5, 3);
    expect(parseTimestamp("invalid")).toBeNull();
  });

  it("finds active cue index for playback time", () => {
    const cues = [
      { id: "a", startSec: 2, endSec: 5, text: "A" },
      { id: "b", startSec: 6, endSec: 9, text: "B" },
    ];
    expect(findActiveCueIndex(cues, 1.5)).toBe(-1);
    expect(findActiveCueIndex(cues, 2.5)).toBe(0);
    expect(findActiveCueIndex(cues, 5.5)).toBe(-1);
    expect(findActiveCueIndex(cues, 7.0)).toBe(1);
  });

  it("resolves export trim ranges defaulting to full length and enforcing minimum clip duration", () => {
    const full = resolveExportTrimRange({ totalDurationSec: 180 });
    expect(full).toMatchObject({
      startSec: 0,
      endSec: 180,
      clipDurationSec: 180,
      isTrimmed: false,
      trimStartActive: false,
      trimEndActive: false,
    });

    const trimmed = resolveExportTrimRange({
      trimStartSec: 45,
      trimEndSec: 75,
      totalDurationSec: 180,
    });
    expect(trimmed).toMatchObject({
      startSec: 45,
      endSec: 75,
      clipDurationSec: 30,
      isTrimmed: true,
      trimStartActive: true,
      trimEndActive: true,
    });

    const crossed = resolveExportTrimRange({
      trimStartSec: 90,
      trimEndSec: 80,
      totalDurationSec: 180,
    });
    expect(crossed.endSec - crossed.startSec).toBeCloseTo(MIN_EXPORT_CLIP_SEC, 3);
  });

  it("clips and shifts lyric cues into a trimmed [startSec, endSec] window", () => {
    const cues = [
      { id: "1", startSec: 5, endSec: 9, text: "Before clip" },
      { id: "2", startSec: 18, endSec: 23, text: "Overlaps start" },
      { id: "3", startSec: 25, endSec: 30, text: "Inside clip" },
      { id: "4", startSec: 38, endSec: 44, text: "Overlaps end" },
      { id: "5", startSec: 50, endSec: 55, text: "After clip" },
    ];
    const clipped = clipCuesToRange(cues, 20, 40);
    expect(clipped.map((c) => c.id)).toEqual(["2", "3", "4"]);
    expect(clipped[0]).toMatchObject({ startSec: 0, endSec: 3 });
    expect(clipped[1]).toMatchObject({ startSec: 5, endSec: 10 });
    expect(clipped[2]).toMatchObject({ startSec: 18, endSec: 20 });
  });

  it("computes max-length sliding windows without pulling Start backward or stretching past audio end", () => {
    expect(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC).toBe(60);

    // Enabling custom length from 00:00 on a 3:15 (195s) song defaults to 00:00 -> 01:00
    expect(
      computeWindowRangeFromStart({ startSec: 0, maxLengthSec: 60, totalDurationSec: 195 })
    ).toEqual({ startSec: 0, endSec: 60 });

    // Start at 03:00 (180s) with 1:00 max length on a 3:15 (195s) song yields 03:00 -> 03:15 (15s clip)
    expect(
      computeWindowRangeFromStart({ startSec: 180, maxLengthSec: 60, totalDurationSec: 195 })
    ).toEqual({ startSec: 180, endSec: 195 });

    // Moving Start back to 01:30 (90s) restores full 1:00 window (01:30 -> 02:30)
    expect(
      computeWindowRangeFromStart({ startSec: 90, maxLengthSec: 60, totalDurationSec: 195 })
    ).toEqual({ startSec: 90, endSec: 150 });

    // Song shorter than 1 minute caps cleanly to song duration
    expect(
      computeWindowRangeFromStart({ startSec: 0, maxLengthSec: 60, totalDurationSec: 42 })
    ).toEqual({ startSec: 0, endSec: 42 });
  });
});
