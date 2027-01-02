import { describe, expect, it } from "vitest";
import {
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  computeAutoFollowViewStart,
  computeSnappedFadeDrag,
  computeWaveformPeaksFromPcm,
  isTimelineSnapActive,
  normalizeTrimRangePatch,
  resamplePeaksForViewport,
  snapLockedWindowToTarget,
  snapRangeToTargets,
  snapTimeToTarget,
  snapTimeToTargets,
  snapWindowToTarget,
  stepZoomLevel,
  timeToViewportRatio,
  viewportRatioToTime,
  zoomAroundAnchor,
} from "../waveform.js";

describe("computeWaveformPeaksFromPcm", () => {
  it("returns zeroes for empty or silent audio", () => {
    expect(computeWaveformPeaksFromPcm([], 8)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(computeWaveformPeaksFromPcm(new Float32Array(64), 4)).toEqual([0, 0, 0, 0]);
  });

  it("normalizes peaks relative to the loudest bucket and preserves silence", () => {
    // 4 buckets of 4 samples each: silence, half, full, silence
    const samples = [
      0, 0, 0, 0,
      0.5, -0.5, 0.5, -0.5,
      1.0, -1.0, 1.0, -1.0,
      0, 0, 0, 0,
    ];
    const peaks = computeWaveformPeaksFromPcm(samples, 4);
    expect(peaks).toHaveLength(4);
    expect(peaks[0]).toBe(0);
    expect(peaks[1]).toBeGreaterThan(0.5);
    expect(peaks[1]).toBeLessThan(1);
    expect(peaks[2]).toBe(1);
    expect(peaks[3]).toBe(0);
  });

  it("handles Int16 sample scaling cleanly", () => {
    const pcm = new Int16Array([0, 0, 16384, -16384, 32767, -32768]);
    const peaks = computeWaveformPeaksFromPcm(pcm, 3, 1 / 32768);
    expect(peaks[0]).toBe(0);
    expect(peaks[1]).toBeGreaterThan(0.45);
    expect(peaks[2]).toBe(1);
  });
});

describe("resamplePeaksForViewport", () => {
  it("preserves peak transients when downsampling", () => {
    const peaks = [0.1, 0.95, 0.1, 0.1, 0.2, 0.2, 0.8, 0.2];
    const resampled = resamplePeaksForViewport(peaks, 0, 1, 2);
    expect(resampled).toEqual([0.95, 0.8]);
  });

  it("slices accurately into a zoomed viewport window", () => {
    const peaks = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
    const zoomed = resamplePeaksForViewport(peaks, 0.5, 1, 4);
    expect(zoomed).toEqual([0.5, 0.6, 0.7, 0.8]);
  });
});

describe("viewport zoom, pan & auto-follow math", () => {
  it("clamps zoom and viewStart within valid bounds", () => {
    expect(clampViewport(0.5, -0.2)).toEqual({ zoom: WAVEFORM_MIN_ZOOM, viewStart: 0, viewEnd: 1 });
    expect(clampViewport(99, 0.99)).toEqual({
      zoom: WAVEFORM_MAX_ZOOM,
      viewStart: 1 - 1 / WAVEFORM_MAX_ZOOM,
      viewEnd: 1,
    });
  });

  it("preserves the track timestamp under the zoom anchor", () => {
    const initial = clampViewport(1, 0);
    // Zoom to 4x anchored at 50% of the viewport (track ratio 0.5)
    const zoomed = zoomAroundAnchor(initial, 4, 0.5);
    expect(zoomed.zoom).toBe(4);
    expect(zoomed.viewStart).toBeCloseTo(0.375, 6);
    expect(zoomed.viewEnd).toBeCloseTo(0.625, 6);

    // Anchor at 0.5 in new viewport should still map to track ratio 0.5
    const anchorTime = viewportRatioToTime(0.5, zoomed, 100);
    expect(anchorTime).toBeCloseTo(50, 3);
    expect(timeToViewportRatio(50, zoomed, 100)).toBeCloseTo(0.5, 6);
  });

  it("steps zoom cleanly up and down through discrete levels", () => {
    expect(stepZoomLevel(1, 1)).toBe(1.5);
    expect(stepZoomLevel(1.5, 1)).toBe(2);
    expect(stepZoomLevel(16, 1)).toBe(16);
    expect(stepZoomLevel(2, -1)).toBe(1.5);
    expect(stepZoomLevel(1, -1)).toBe(1);
  });

  it("auto-follows only when playhead approaches edges while zoomed", () => {
    const vp = clampViewport(4, 0.2); // visible [0.20, 0.45]
    // Inside middle of window -> stays put
    expect(computeAutoFollowViewStart(0.3, vp)).toBeCloseTo(0.2, 6);
    // Near right edge (0.44 > 0.20 + 0.25 * 0.92 = 0.43) -> pages forward
    const nextStart = computeAutoFollowViewStart(0.44, vp);
    expect(nextStart).toBeGreaterThan(0.2);
    expect(nextStart).toBeCloseTo(0.44 - 0.25 * 0.12, 6);
    // Behind left edge -> re-centers around playhead
    const prevStart = computeAutoFollowViewStart(0.1, vp);
    expect(prevStart).toBeCloseTo(0.1 - 0.25 * 0.12, 6);
  });
});

describe("export trim playhead snapping", () => {
  it("snaps individual handles within threshold and leaves outside values unchanged", () => {
    expect(snapTimeToTarget(30.4, 30, 0.5)).toEqual({ value: 30, snapped: true });
    expect(snapTimeToTarget(30.8, 30, 0.5)).toEqual({ value: 30.8, snapped: false });
  });

  it("snaps sliding clip window start or end edge to the playhead", () => {
    // Window of length 30s on a 180s track, playhead at 60s
    const snapStart = snapWindowToTarget({
      desiredStartSec: 60.4,
      windowLenSec: 30,
      totalDurationSec: 180,
      targetSec: 60,
      thresholdSec: 1.0,
    });
    expect(snapStart).toEqual({ startSec: 60, snappedEdge: "start" });

    // End edge near 60s (start ~30.5 -> end ~60.5)
    const snapEnd = snapWindowToTarget({
      desiredStartSec: 30.5,
      windowLenSec: 30,
      totalDurationSec: 180,
      targetSec: 60,
      thresholdSec: 1.0,
    });
    expect(snapEnd).toEqual({ startSec: 30, snappedEdge: "end" });

    // Outside threshold -> no snap
    const noSnap = snapWindowToTarget({
      desiredStartSec: 45,
      windowLenSec: 30,
      totalDurationSec: 180,
      targetSec: 60,
      thresholdSec: 1.0,
    });
    expect(noSnap).toEqual({ startSec: 45, snappedEdge: null });
  });

  it("respects track boundaries when snapping window edges", () => {
    // Playhead at 10s with a 30s window cannot snap end edge (would require start = -20s)
    const res = snapWindowToTarget({
      desiredStartSec: 0,
      windowLenSec: 30,
      totalDurationSec: 180,
      targetSec: 10,
      thresholdSec: 1.0,
    });
    expect(res).toEqual({ startSec: 0, snappedEdge: null });
  });

  it("toggles timeline snap cleanly with Shift temporary override", () => {
    expect(isTimelineSnapActive(true, false)).toBe(true);
    expect(isTimelineSnapActive(true, true)).toBe(false);
    expect(isTimelineSnapActive(false, false)).toBe(false);
    expect(isTimelineSnapActive(false, true)).toBe(true);
  });

  it("snaps both left and right edges of a max-length locked window, including near track end", () => {
    // Right edge near playhead at 100s (start ~40.4 -> end ~100.4)
    expect(
      snapLockedWindowToTarget({
        desiredStartSec: 40.4,
        maxLengthSec: 60,
        totalDurationSec: 180,
        targetSec: 100,
        thresholdSec: 1.0,
      })
    ).toEqual({ startSec: 40, snappedEdge: "end" });

    // Left edge near playhead at 150s (past totalDuration - maxLength, end caps at 180s)
    expect(
      snapLockedWindowToTarget({
        desiredStartSec: 150.3,
        maxLengthSec: 60,
        totalDurationSec: 180,
        targetSec: 150,
        thresholdSec: 1.0,
      })
    ).toEqual({ startSec: 150, snappedEdge: "start" });

    // Snap disabled (thresholdSec = 0) -> leaves start untouched
    expect(
      snapLockedWindowToTarget({
        desiredStartSec: 40.4,
        maxLengthSec: 60,
        totalDurationSec: 180,
        targetSec: 100,
        thresholdSec: 0,
      })
    ).toEqual({ startSec: 40.4, snappedEdge: null });
  });
});

describe("shared trim and fade drag helpers", () => {
  it("normalizes trim boundaries and clears flush edges back to undefined", () => {
    expect(normalizeTrimRangePatch(0.005, 119.995, 120)).toEqual({
      trimStartSec: undefined,
      trimEndSec: undefined,
    });
    expect(normalizeTrimRangePatch(12.345, 50.678, 120)).toEqual({
      trimStartSec: 12.35,
      trimEndSec: 50.68,
    });
  });

  it("computes snapped fade-in/out drags and disables below threshold", () => {
    const disabled = computeSnappedFadeDrag({
      side: "in",
      rawTimeSec: 10.02,
      trimStartSec: 10,
      trimEndSec: 40,
      clipDurationSec: 30,
      playheadSec: 20,
      snapThresholdSec: 0.5,
      otherFadeSec: 2,
    });
    expect(disabled.patch).toEqual({ fadeInEnabled: false, trimFadeEdges: false });

    const snapped = computeSnappedFadeDrag({
      side: "in",
      rawTimeSec: 13.2,
      trimStartSec: 10,
      trimEndSec: 40,
      clipDurationSec: 30,
      playheadSec: 13.5,
      snapThresholdSec: 0.5,
      otherFadeSec: 2,
    });
    expect(snapped.snapped).toBe(true);
    expect(snapped.effectiveSec).toBe(3.5);
    expect(snapped.patch).toEqual({
      fadeInEnabled: true,
      fadeInSec: 3.5,
      trimFadeEdges: false,
    });
  });

  it("snaps points and clip ranges magnetically against multiple timeline targets", () => {
    const targets = [0, 5.0, 12.5, 30.0];
    expect(snapTimeToTargets(12.2, targets, 0.5)).toEqual({
      value: 12.5,
      snapped: true,
      snappedTarget: 12.5,
    });
    expect(snapTimeToTargets(8.0, targets, 0.5)).toEqual({
      value: 8.0,
      snapped: false,
      snappedTarget: null,
    });

    // Clip of length 5s dragged near 7.7 -> end edge (12.7) snaps cleanly to target 12.5 -> start = 7.5
    expect(
      snapRangeToTargets({
        desiredStartSec: 7.7,
        durationSec: 5.0,
        minStartSec: 0,
        maxStartSec: 25,
        targets,
        thresholdSec: 0.4,
      })
    ).toEqual({
      startSec: 7.5,
      snapped: true,
      snappedTarget: 12.5,
      snappedEdge: "end",
    });
  });
});
