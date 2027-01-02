import { describe, expect, it } from "vitest";
import {
  DEFAULT_INSTRUMENTAL_BREAK_CONFIG,
  buildInstrumentalBreakWindows,
  evaluateInstrumentalBreakAtTime,
  normalizeInstrumentalBreakConfig,
  resolveInstrumentalBreakText,
} from "../instrumentalBreak";
import type { LyricCue } from "../types";

const SAMPLE_CUES: LyricCue[] = [
  { id: "c1", startSec: 8, endSec: 12, text: "Verse one" },
  { id: "c2", startSec: 14, endSec: 18, text: "Short 2s gap" },
  { id: "c3", startSec: 28, endSec: 32, text: "After 10s solo" },
];

describe("instrumentalBreak", () => {
  it("defaults to disabled with classic Music Notes and resolves all presets including rock & rap", () => {
    expect(DEFAULT_INSTRUMENTAL_BREAK_CONFIG.enabled).toBe(false);
    expect(resolveInstrumentalBreakText({ style: "notes" })).toBe("♪ ♪ ♪");
    expect(resolveInstrumentalBreakText({ style: "dots" })).toBe("• • •");
    expect(resolveInstrumentalBreakText({ style: "instrumental" })).toBe("♫ Instrumental ♫");
    expect(resolveInstrumentalBreakText({ style: "rock" })).toBe("🎸 Guitar Solo 🎸");
    expect(resolveInstrumentalBreakText({ style: "rap" })).toBe("🎤 Beat Break 🎤");
    expect(resolveInstrumentalBreakText({ style: "custom", customText: "🎹 Solo 🎹" })).toBe(
      "🎹 Solo 🎹"
    );
    expect(resolveInstrumentalBreakText({ style: "custom", customText: "   " })).toBe("♪ ♪ ♪");
  });

  it("detects long vocal gaps >= minGapSec and skips short gaps and intro by default", () => {
    const windows = buildInstrumentalBreakWindows({
      cues: SAMPLE_CUES,
      config: { enabled: true, style: "rock", minGapSec: 5, showInIntro: false },
    });
    expect(windows).toHaveLength(1);
    expect(windows[0].text).toBe("🎸 Guitar Solo 🎸");
    expect(windows[0].startSec).toBeCloseTo(18.45, 2);
    expect(windows[0].endSec).toBeCloseTo(27.5, 2);
  });

  it("supports showInIntro, avoids Title Card overlap, and clears before Karaoke Countdown dots", () => {
    const windows = buildInstrumentalBreakWindows({
      cues: SAMPLE_CUES,
      config: { enabled: true, style: "rap", minGapSec: 5, showInIntro: true },
      titleCardWindow: { startSec: 0, endSec: 3.5 },
      countdownWindows: [{ startSec: 25.6, endSec: 28.0 }],
    });
    expect(windows).toHaveLength(2);
    // Intro starts cleanly after Title Card ends + pad
    expect(windows[0].startSec).toBeGreaterThanOrEqual(3.75);
    expect(windows[0].endSec).toBeCloseTo(7.5, 2);
    // Break ends cleanly before countdown starts
    expect(windows[1].endSec).toBeCloseTo(25.3, 2);
  });

  it("evaluates smooth fade and breathing pulse inside an active window", () => {
    const windows = buildInstrumentalBreakWindows({
      cues: SAMPLE_CUES,
      config: { enabled: true, style: "notes", minGapSec: 5 },
    });
    expect(evaluateInstrumentalBreakAtTime(windows, 15)).toBeNull();
    const mid = evaluateInstrumentalBreakAtTime(windows, 22);
    expect(mid).not.toBeNull();
    expect(mid!.text).toBe("♪ ♪ ♪");
    expect(mid!.opacity).toBeGreaterThan(0.5);
    expect(mid!.opacity).toBeLessThanOrEqual(1);
    expect(mid!.scale).toBeGreaterThanOrEqual(0.97);
    expect(mid!.scale).toBeLessThanOrEqual(1.03);
  });

  it("clamps invalid gap values cleanly in normalization", () => {
    const norm = normalizeInstrumentalBreakConfig({ enabled: true, minGapSec: 99 });
    expect(norm.minGapSec).toBe(20);
  });
});
