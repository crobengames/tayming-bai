import { describe, expect, it } from "vitest";
import {
  applyOffset,
  findActiveCueIndex,
  formatLrc,
  formatSrt,
  parseLrc,
  parseSrt,
  parseTimestamp,
  sanitizeCues,
  stripSectionHeaders,
} from "../subtitles";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  MIN_EXPORT_CLIP_SEC,
  clipCuesToRange,
  computeFadeGainAtTime,
  computeWindowRangeFromStart,
  getOutputDimensions,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../exportTiming";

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

  it("formats and parses LRC timestamps accurately including colon centiseconds [mm:ss:xx]", () => {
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

    // Legacy LRC colon centisecond syntax [01:23:45] must parse as 83.45s, not 1h 23m 45s
    const colonLrc = "[01:23:45]Bisaya line\n[01:27:10]Next line\n";
    const parsedColon = parseLrc(colonLrc);
    expect(parsedColon).toHaveLength(2);
    expect(parsedColon[0].startSec).toBeCloseTo(83.45, 2);
    expect(parsedColon[1].startSec).toBeCloseTo(87.1, 2);
  });

  it("round-trips Enhanced LRC per-word karaoke timestamps and shifts cue.words on applyOffset & clipCuesToRange", () => {
    const cues = [
      {
        id: "k1",
        startSec: 10.0,
        endSec: 13.0,
        text: "Ikaw gihapon bai",
        words: [
          { text: "Ikaw", startSec: 10.0, endSec: 11.0 },
          { text: "gihapon", startSec: 11.0, endSec: 12.2 },
          { text: "bai", startSec: 12.2, endSec: 13.0 },
        ],
      },
    ];
    const enhanced = formatLrc(cues, 500);
    expect(enhanced).toContain("[00:10.50]<00:10.50>Ikaw <00:11.50>gihapon <00:12.70>bai<00:13.50>");

    const parsed = parseLrc(enhanced);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].text).toBe("Ikaw gihapon bai");
    expect(parsed[0].words).toHaveLength(3);
    expect(parsed[0].words?.[1].startSec).toBeCloseTo(11.5, 2);

    const clipped = clipCuesToRange(cues, 5.0, 20.0);
    expect(clipped[0].words?.[0].startSec).toBeCloseTo(5.0, 2);
    expect(clipped[0].words?.[2].endSec).toBeCloseTo(8.0, 2);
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

  it("resolves independent fade-in/out durations for full and trimmed clips and clamps overlaps", () => {
    const fullRange = resolveExportTrimRange({ totalDurationSec: 120 });
    const audioOnlyFade = resolveExportFadeConfig({
      exportConfig: {
        fadeInEnabled: true,
        fadeInSec: 2,
        fadeOutEnabled: true,
        fadeOutSec: 3,
        fadeMode: "audio",
      },
      trimRange: fullRange,
    });
    expect(audioOnlyFade).toEqual({
      fadeInSec: 2,
      fadeOutSec: 3,
      fadeAudio: true,
      fadeVideo: false,
      hasAnyFade: true,
    });

    // Proportional clamping when fadeIn + fadeOut exceeds short clip length
    const shortRange = resolveExportTrimRange({
      trimStartSec: 10,
      trimEndSec: 14,
      totalDurationSec: 60,
    });
    const clamped = resolveExportFadeConfig({
      exportConfig: {
        fadeInEnabled: true,
        fadeInSec: 3,
        fadeOutEnabled: true,
        fadeOutSec: 5,
        fadeMode: "audio-video",
      },
      trimRange: shortRange,
    });
    expect(clamped.fadeInSec).toBeCloseTo(1.5, 3);
    expect(clamped.fadeOutSec).toBeCloseTo(2.5, 3);
    expect(clamped.fadeAudio).toBe(true);
    expect(clamped.fadeVideo).toBe(true);

    // Legacy trimFadeEdges fallback preserves 0.4s audio-only edge fades
    const legacy = resolveExportFadeConfig({
      exportConfig: { trimFadeEdges: true },
      trimRange: shortRange,
    });
    expect(legacy).toEqual({
      fadeInSec: 0.4,
      fadeOutSec: 0.4,
      fadeAudio: true,
      fadeVideo: false,
      hasAnyFade: true,
    });
  });

  it("computes live fade gain at timestamps inside and outside trimmed bounds", () => {
    const range = resolveExportTrimRange({
      trimStartSec: 10,
      trimEndSec: 30,
      totalDurationSec: 100,
    });
    const fade = resolveExportFadeConfig({
      exportConfig: {
        fadeInEnabled: true,
        fadeInSec: 2,
        fadeOutEnabled: true,
        fadeOutSec: 4,
        fadeMode: "audio-video",
      },
      trimRange: range,
    });

    expect(computeFadeGainAtTime({ timeSec: 10, trimRange: range, fade })).toEqual({
      audioGain: 0,
      videoAlpha: 0,
    });
    expect(computeFadeGainAtTime({ timeSec: 11, trimRange: range, fade })).toEqual({
      audioGain: 0.5,
      videoAlpha: 0.5,
    });
    expect(computeFadeGainAtTime({ timeSec: 20, trimRange: range, fade })).toEqual({
      audioGain: 1,
      videoAlpha: 1,
    });
    expect(computeFadeGainAtTime({ timeSec: 28, trimRange: range, fade })).toEqual({
      audioGain: 0.5,
      videoAlpha: 0.5,
    });
    // Outside trim bounds -> full clarity for inspecting the rest of the song
    expect(computeFadeGainAtTime({ timeSec: 5, trimRange: range, fade })).toEqual({
      audioGain: 1,
      videoAlpha: 1,
    });
  });
});
