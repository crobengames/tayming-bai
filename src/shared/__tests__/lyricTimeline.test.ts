import { describe, expect, it } from "vitest";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
} from "../lyricTimeline";

describe("lyricTimeline", () => {
  it("keeps lines seated across short gaps (<= 3s) and splits on long breaks (> 3s)", () => {
    const cues = [
      { id: "1", startSec: 2, endSec: 4, text: "Line 1" },
      { id: "2", startSec: 5.5, endSec: 8, text: "Line 2" }, // 1.5s gap -> continues
      { id: "3", startSec: 14, endSec: 17, text: "Line 3" }, // 6.0s gap -> break
    ];

    const windows = buildLyricWindows(cues);
    expect(windows).toHaveLength(3);
    expect(windows[0].continuesToNext).toBe(true);
    expect(windows[0].displayEndSec).toBe(5.5);

    expect(windows[1].continuesFromPrev).toBe(true);
    expect(windows[1].continuesToNext).toBe(false);
    expect(windows[1].displayEndSec).toBe(8);

    expect(windows[2].continuesFromPrev).toBe(false);
  });

  it("emits Current + Upcoming (no Previous) in current-next mode", () => {
    const cues = [
      { id: "1", startSec: 1, endSec: 3, text: "One" },
      { id: "2", startSec: 3.5, endSec: 6, text: "Two" },
      { id: "3", startSec: 6.5, endSec: 9, text: "Three" },
    ];
    const windows = buildLyricWindows(cues);
    const tracks = buildScrollSlotTracks(windows, "current-next", 300, 0.45);

    expect(tracks.some((t) => t.key.startsWith("prev_"))).toBe(false);
    expect(tracks.some((t) => t.key.startsWith("exit_curr_"))).toBe(true);
    expect(tracks.some((t) => t.key.startsWith("next_"))).toBe(true);
  });

  it("smoothly interpolates slotOffset, scale, and opacity during Scroll Up transition", () => {
    const cues = [
      { id: "1", startSec: 0, endSec: 2, text: "First" },
      { id: "2", startSec: 2.2, endSec: 5, text: "Second" },
    ];
    const windows = buildLyricWindows(cues);
    const tracks = buildScrollSlotTracks(windows, "three-line", 400, 0.4);

    // At t=2.2 (exact start of cue 2), Second begins at +1 (Upcoming) and glides to 0 (Current)
    const atStart = evaluateScrollTracksAtTime(tracks, 2.2);
    const activeStart = atStart.find((s) => s.key === "act_1");
    const prevStart = atStart.find((s) => s.key === "prev_1");
    expect(activeStart?.slotOffset).toBeCloseTo(1, 2);
    expect(activeStart?.scale).toBeCloseTo(INACTIVE_SCALE, 2);
    expect(prevStart?.slotOffset).toBeCloseTo(0, 2);

    // Halfway through 400ms transition (t=2.4): easeOutCubic(0.5) = 0.875
    const atMid = evaluateScrollTracksAtTime(tracks, 2.4);
    const activeMid = atMid.find((s) => s.key === "act_1");
    expect(activeMid?.slotOffset).toBeLessThan(0.2);
    expect(activeMid?.slotOffset).toBeGreaterThan(0);

    // Settled after 400ms (t=2.7): Second is at slot 0, scale 1, opacity 1; First is at slot -1
    const settled = evaluateScrollTracksAtTime(tracks, 2.7);
    const activeEnd = settled.find((s) => s.key === "act_1");
    const prevEnd = settled.find((s) => s.key === "prev_1");
    expect(activeEnd?.slotOffset).toBe(0);
    expect(activeEnd?.scale).toBe(1);
    expect(activeEnd?.opacity).toBe(1);
    expect(prevEnd?.slotOffset).toBe(-1);
    expect(prevEnd?.opacity).toBeCloseTo(0.4, 2);
  });

  it("expands vertical yUnits dynamically for multi-line cues with seamless handoff between windows", () => {
    const cues = [
      { id: "1", startSec: 0, endSec: 2, text: "Line 1a\nLine 1b" },
      { id: "2", startSec: 2.2, endSec: 5, text: "Line 2a\nLine 2b" },
      { id: "3", startSec: 5.2, endSec: 8, text: "Line 3a\nLine 3b\nLine 3c" },
    ];
    const windows = buildLyricWindows(cues);
    const singleTracks = buildScrollSlotTracks(windows, "three-line", 300, 0.4, [1, 1, 1]);
    const multiTracks = buildScrollSlotTracks(windows, "three-line", 300, 0.4, [2, 2, 3]);

    const singlePrev1 = singleTracks.find((t) => t.key === "prev_1")!;
    const multiPrev1 = multiTracks.find((t) => t.key === "prev_1")!;
    expect(Math.abs(multiPrev1.toYUnits)).toBeGreaterThan(Math.abs(singlePrev1.toYUnits) + 0.8);

    // Seamless handoff: cue 2 starts active at the exact yUnits where it sat as next_0
    const next0 = multiTracks.find((t) => t.key === "next_0")!;
    const act1 = multiTracks.find((t) => t.key === "act_1")!;
    expect(act1.fromYUnits).toBeCloseTo(next0.toYUnits, 5);

    // Seamless exit: cue 1 exits from exact prev_1 settled yUnits
    const exitPrev2 = multiTracks.find((t) => t.key === "exit_prev_2")!;
    expect(exitPrev2.fromYUnits).toBeCloseTo(multiPrev1.toYUnits, 5);
  });
});
