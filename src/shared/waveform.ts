import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  MIN_FADE_DURATION_SEC,
  type ExportConfig,
  type ExportFadeMode,
} from "./types.js";
import { round1, round2, round3 } from "./colorUtils.js";
import { MIN_EXPORT_CLIP_SEC, type ResolvedExportFadeConfig } from "./exportTiming.js";

export const WAVEFORM_BUCKET_COUNT = 2400;
export const WAVEFORM_MIN_BUCKETS = 64;
export const WAVEFORM_MAX_BUCKETS = 4096;

export const WAVEFORM_MIN_ZOOM = 1;
export const WAVEFORM_MAX_ZOOM = 16;
export const WAVEFORM_ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16] as const;

/** Shared pointer snap threshold (CSS px) for playhead magnetic snapping across timeline controls. */
export const HANDLE_SNAP_PX = 8;

export interface WaveformViewport {
  zoom: number;
  /** Normalized start of visible window in [0, 1 - 1/zoom] */
  viewStart: number;
  /** Normalized end of visible window in [1/zoom, 1] */
  viewEnd: number;
}

export interface SnapResult {
  value: number;
  snapped: boolean;
}

export interface WindowSnapResult {
  startSec: number;
  snappedEdge: "start" | "end" | null;
}

export type FadeConfigPatch = Partial<
  Pick<
    ExportConfig,
    "fadeInEnabled" | "fadeInSec" | "fadeOutEnabled" | "fadeOutSec" | "fadeMode" | "trimFadeEdges"
  >
>;

export interface TrimRangePatch {
  trimStartSec?: number;
  trimEndSec?: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Normalizes a desired [startSec, endSec] trim interval into an ExportConfig patch,
 * clearing trimStartSec / trimEndSec back to undefined when flush with full track boundaries.
 */
export function normalizeTrimRangePatch(
  nextStart: number,
  nextEnd: number,
  totalDurationSec: number
): TrimRangePatch {
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) {
    return { trimStartSec: undefined, trimEndSec: undefined };
  }
  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, totalDurationSec);
  const clampedStart = Math.max(0, Math.min(totalDurationSec - minClip, nextStart));
  const clampedEnd = Math.max(clampedStart + minClip, Math.min(totalDurationSec, nextEnd));
  return {
    trimStartSec: clampedStart <= 0.01 ? undefined : round2(clampedStart),
    trimEndSec: clampedEnd >= totalDurationSec - 0.01 ? undefined : round2(clampedEnd),
  };
}

/**
 * Resolves consistent FadeControls props from ExportConfig + ResolvedExportFadeConfig.
 */
export function resolveFadeControlProps(params: {
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  resolvedFade: ResolvedExportFadeConfig;
}): {
  fadeInEnabled: boolean;
  fadeInSec: number;
  fadeOutEnabled: boolean;
  fadeOutSec: number;
  fadeMode: ExportFadeMode;
} {
  return {
    fadeInEnabled: Boolean(params.fadeInEnabled) || params.resolvedFade.fadeInSec > 0,
    fadeInSec:
      params.fadeInSec ??
      (params.resolvedFade.fadeInSec > 0 ? params.resolvedFade.fadeInSec : DEFAULT_FADE_DURATION_SEC),
    fadeOutEnabled: Boolean(params.fadeOutEnabled) || params.resolvedFade.fadeOutSec > 0,
    fadeOutSec:
      params.fadeOutSec ??
      (params.resolvedFade.fadeOutSec > 0 ? params.resolvedFade.fadeOutSec : DEFAULT_FADE_DURATION_SEC),
    fadeMode: params.fadeMode ?? "audio",
  };
}

/**
 * Shared drag calculation for fade-in and fade-out handles on the waveform timeline.
 * Supports magnetic playhead snapping, clean disable-at-zero threshold, and smooth 0.1s/0.5s increments.
 */
export function computeSnappedFadeDrag(params: {
  side: "in" | "out";
  rawTimeSec: number;
  trimStartSec: number;
  trimEndSec: number;
  clipDurationSec: number;
  playheadSec: number;
  snapThresholdSec: number;
  otherFadeSec: number;
  disableThresholdSec?: number;
}): {
  patch: FadeConfigPatch;
  snapped: boolean;
  effectiveSec: number;
} {
  const {
    side,
    rawTimeSec,
    trimStartSec,
    trimEndSec,
    clipDurationSec,
    playheadSec,
    snapThresholdSec,
    otherFadeSec,
  } = params;
  const disableThreshold = params.disableThresholdSec ?? 0.08;

  const maxAllowed = Math.max(
    0,
    Math.min(MAX_FADE_DURATION_SEC, Math.max(0, clipDurationSec - otherFadeSec))
  );
  const rawDur = side === "in" ? rawTimeSec - trimStartSec : trimEndSec - rawTimeSec;

  if (rawDur < disableThreshold) {
    return {
      patch:
        side === "in"
          ? { fadeInEnabled: false, trimFadeEdges: false }
          : { fadeOutEnabled: false, trimFadeEdges: false },
      snapped: false,
      effectiveSec: 0,
    };
  }

  let candidate = clamp(rawDur, MIN_FADE_DURATION_SEC, Math.max(MIN_FADE_DURATION_SEC, maxAllowed));
  let snapped = false;

  const targetTime = side === "in" ? trimStartSec + candidate : trimEndSec - candidate;
  const snapRes = snapTimeToTarget(targetTime, playheadSec, snapThresholdSec);
  if (snapRes.snapped) {
    const snappedDur = side === "in" ? snapRes.value - trimStartSec : trimEndSec - snapRes.value;
    if (snappedDur >= MIN_FADE_DURATION_SEC && snappedDur <= maxAllowed) {
      candidate = snappedDur;
      snapped = true;
    }
  }

  const rounded = Math.max(
    MIN_FADE_DURATION_SEC,
    Math.min(maxAllowed, round1(candidate))
  );

  return {
    patch:
      side === "in"
        ? { fadeInEnabled: true, fadeInSec: rounded, trimFadeEdges: false }
        : { fadeOutEnabled: true, fadeOutSec: rounded, trimFadeEdges: false },
    snapped,
    effectiveSec: rounded,
  };
}

/**
 * Normalizes raw peak-weighted RMS bucket values into perceptual [0, 1] amplitudes.
 * Shared between client PCM decoding and server streaming waveform extraction.
 */
export function normalizeWaveformBuckets(
  raw: ArrayLike<number>,
  globalMax: number
): number[] {
  const bucketCount = raw.length;
  if (bucketCount === 0) return [];
  if (globalMax <= 1e-9) {
    return new Array<number>(bucketCount).fill(0);
  }

  const invMax = 1 / globalMax;
  const out = new Array<number>(bucketCount);
  for (let b = 0; b < bucketCount; b++) {
    const normalized = clamp(raw[b] * invMax, 0, 1);
    // Gentle perceptual lift so quieter lyrics remain readable alongside loud peaks
    const lifted = normalized > 0 ? Math.pow(normalized, 0.85) : 0;
    out[b] = round3(clamp(lifted, 0, 1));
  }
  return out;
}

/**
 * Downsamples mono PCM samples into normalized [0, 1] amplitude buckets.
 * Uses a peak-weighted RMS blend and perceptual power curve so both quiet
 * vocal passages and strong rhythmic transients stay clearly visible.
 */
export function computeWaveformPeaksFromPcm(
  samples: ArrayLike<number>,
  bucketCount: number = WAVEFORM_BUCKET_COUNT,
  sampleScale = 1
): number[] {
  const safeBuckets = Math.max(1, Math.floor(bucketCount));
  const len = samples.length;
  if (len === 0) {
    return new Array<number>(safeBuckets).fill(0);
  }

  const raw = new Float64Array(safeBuckets);
  let globalMax = 0;

  for (let b = 0; b < safeBuckets; b++) {
    const startIdx = Math.floor((b * len) / safeBuckets);
    const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) * len) / safeBuckets));
    const clampedEnd = Math.min(len, endIdx);

    let maxAbs = 0;
    let sumSq = 0;
    let count = 0;

    for (let i = startIdx; i < clampedEnd; i++) {
      const v = Math.abs(samples[i] * sampleScale);
      if (v > maxAbs) maxAbs = v;
      sumSq += v * v;
      count++;
    }

    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const blended = 0.8 * maxAbs + 0.2 * rms;
    raw[b] = blended;
    if (blended > globalMax) globalMax = blended;
  }

  return normalizeWaveformBuckets(raw, globalMax);
}

/**
 * Resamples the visible [viewStartRatio, viewEndRatio] slice of peak data into
 * an exact barCount using max-pooling so transients stay sharp at every zoom level.
 */
export function resamplePeaksForViewport(
  peaks: readonly number[],
  viewStartRatio: number,
  viewEndRatio: number,
  barCount: number
): number[] {
  const safeBars = Math.max(1, Math.floor(barCount));
  const total = peaks.length;
  if (total === 0) {
    return new Array<number>(safeBars).fill(0);
  }

  const start = clamp(viewStartRatio, 0, 1);
  const end = clamp(viewEndRatio, start, 1);
  const span = Math.max(1e-6, end - start);

  const out = new Array<number>(safeBars);
  for (let i = 0; i < safeBars; i++) {
    const segStartRatio = start + (i / safeBars) * span;
    const segEndRatio = start + ((i + 1) / safeBars) * span;

    const fromIdx = clamp(Math.floor(segStartRatio * total), 0, total - 1);
    const toIdx = clamp(Math.ceil(segEndRatio * total), fromIdx + 1, total);

    let maxVal = 0;
    for (let j = fromIdx; j < toIdx; j++) {
      const p = peaks[j];
      if (p > maxVal) maxVal = p;
    }
    out[i] = clamp(maxVal, 0, 1);
  }
  return out;
}

export function clampViewport(zoom: number, viewStart: number): WaveformViewport {
  const safeZoom = clamp(
    Number.isFinite(zoom) ? zoom : WAVEFORM_MIN_ZOOM,
    WAVEFORM_MIN_ZOOM,
    WAVEFORM_MAX_ZOOM
  );
  const span = 1 / safeZoom;
  const maxStart = Math.max(0, 1 - span);
  const safeStart = clamp(Number.isFinite(viewStart) ? viewStart : 0, 0, maxStart);
  const safeEnd = Math.min(1, safeStart + span);
  return {
    zoom: safeZoom,
    viewStart: safeStart,
    viewEnd: safeEnd,
  };
}

/**
 * Changes zoom level while keeping the track point at `anchorViewportRatio`
 * (0 = left edge of viewport, 1 = right edge) pinned to the same screen position.
 */
export function zoomAroundAnchor(
  viewport: WaveformViewport,
  nextZoom: number,
  anchorViewportRatio: number
): WaveformViewport {
  const safeAnchor = clamp(anchorViewportRatio, 0, 1);
  const clampedNextZoom = clamp(nextZoom, WAVEFORM_MIN_ZOOM, WAVEFORM_MAX_ZOOM);
  const currentSpan = viewport.viewEnd - viewport.viewStart;
  const anchorTrackRatio = viewport.viewStart + safeAnchor * currentSpan;
  const nextSpan = 1 / clampedNextZoom;
  const desiredStart = anchorTrackRatio - safeAnchor * nextSpan;
  return clampViewport(clampedNextZoom, desiredStart);
}

export function stepZoomLevel(currentZoom: number, direction: 1 | -1): number {
  const eps = 1e-4;
  if (direction > 0) {
    for (const step of WAVEFORM_ZOOM_STEPS) {
      if (step > currentZoom + eps) return step;
    }
    return WAVEFORM_MAX_ZOOM;
  }
  for (let i = WAVEFORM_ZOOM_STEPS.length - 1; i >= 0; i--) {
    const step = WAVEFORM_ZOOM_STEPS[i];
    if (step < currentZoom - eps) return step;
  }
  return WAVEFORM_MIN_ZOOM;
}

/**
 * Keeps the playhead in view while playing at zoom > 1 by paging forward
 * when the playhead approaches the right edge (or jumps offscreen left).
 */
export function computeAutoFollowViewStart(
  playheadRatio: number,
  viewport: WaveformViewport
): number {
  if (viewport.zoom <= WAVEFORM_MIN_ZOOM + 1e-6) return 0;
  const clampedPlayhead = clamp(playheadRatio, 0, 1);
  const span = viewport.viewEnd - viewport.viewStart;

  if (
    clampedPlayhead >= viewport.viewStart + span * 0.02 &&
    clampedPlayhead <= viewport.viewStart + span * 0.92
  ) {
    return viewport.viewStart;
  }

  const desiredStart = clampedPlayhead - span * 0.12;
  return clampViewport(viewport.zoom, desiredStart).viewStart;
}

export function viewportRatioToTime(
  localRatio: number,
  viewport: WaveformViewport,
  durationSec: number
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const safeLocal = clamp(localRatio, 0, 1);
  const trackRatio = viewport.viewStart + safeLocal * (viewport.viewEnd - viewport.viewStart);
  return round3(clamp(trackRatio, 0, 1) * durationSec);
}

export function timeToViewportRatio(
  timeSec: number,
  viewport: WaveformViewport,
  durationSec: number
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const trackRatio = clamp(timeSec / durationSec, 0, 1);
  const span = Math.max(1e-6, viewport.viewEnd - viewport.viewStart);
  return (trackRatio - viewport.viewStart) / span;
}

/**
 * Resolves whether magnetic timeline snapping is active for the current drag event.
 * Holding Shift temporarily inverts the user's snap toggle (bypasses when ON, snaps when OFF).
 */
export function isTimelineSnapActive(snapEnabled: boolean, shiftKey: boolean): boolean {
  return snapEnabled ? !shiftKey : shiftKey;
}

export interface MultiSnapResult {
  value: number;
  snapped: boolean;
  snappedTarget: number | null;
}

export interface MultiRangeSnapResult {
  startSec: number;
  snapped: boolean;
  snappedTarget: number | null;
  snappedEdge: "start" | "end" | null;
}

/**
 * Magnetically snaps `sec` to the nearest value in `targets` within `thresholdSec`.
 * O(M) allocation-free scan (<0.01ms for hundreds of timeline targets).
 */
export function snapTimeToTargets(
  sec: number,
  targets: readonly number[],
  thresholdSec: number
): MultiSnapResult {
  if (thresholdSec <= 0 || targets.length === 0) {
    return { value: sec, snapped: false, snappedTarget: null };
  }
  let bestTarget: number | null = null;
  let bestDist = thresholdSec;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!Number.isFinite(t)) continue;
    const dist = Math.abs(sec - t);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = t;
    }
  }
  if (bestTarget !== null) {
    return { value: bestTarget, snapped: true, snappedTarget: bestTarget };
  }
  return { value: sec, snapped: false, snappedTarget: null };
}

/**
 * Magnetically snaps either the start edge or end edge of a moving clip `[desiredStartSec, desiredStartSec + durationSec]`
 * against multiple timeline snap targets, preferring whichever edge/target is closest.
 */
export function snapRangeToTargets(params: {
  desiredStartSec: number;
  durationSec: number;
  minStartSec: number;
  maxStartSec: number;
  targets: readonly number[];
  thresholdSec: number;
}): MultiRangeSnapResult {
  const { desiredStartSec, durationSec, minStartSec, maxStartSec, targets, thresholdSec } = params;
  const clampedStart = clamp(desiredStartSec, minStartSec, Math.max(minStartSec, maxStartSec));
  if (thresholdSec <= 0 || targets.length === 0) {
    return { startSec: clampedStart, snapped: false, snappedTarget: null, snappedEdge: null };
  }

  let bestStart = clampedStart;
  let bestTarget: number | null = null;
  let bestEdge: "start" | "end" | null = null;
  let bestDist = thresholdSec;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!Number.isFinite(t)) continue;

    const dStart = Math.abs(clampedStart - t);
    if (dStart <= bestDist && t >= minStartSec - 1e-4 && t <= maxStartSec + 1e-4) {
      bestDist = dStart;
      bestStart = clamp(t, minStartSec, Math.max(minStartSec, maxStartSec));
      bestTarget = t;
      bestEdge = "start";
    }

    const candEndStart = t - durationSec;
    const dEnd = Math.abs(clampedStart + durationSec - t);
    if (dEnd <= bestDist && candEndStart >= minStartSec - 1e-4 && candEndStart <= maxStartSec + 1e-4) {
      bestDist = dEnd;
      bestStart = clamp(candEndStart, minStartSec, Math.max(minStartSec, maxStartSec));
      bestTarget = t;
      bestEdge = "end";
    }
  }

  return {
    startSec: bestStart,
    snapped: bestTarget !== null,
    snappedTarget: bestTarget,
    snappedEdge: bestEdge,
  };
}

export function snapTimeToTarget(
  sec: number,
  targetSec: number,
  thresholdSec: number
): SnapResult {
  if (thresholdSec > 0 && Math.abs(sec - targetSec) <= thresholdSec) {
    return { value: targetSec, snapped: true };
  }
  return { value: sec, snapped: false };
}

/**
 * Magnetically snaps either the start edge or end edge of a sliding clip window
 * to `targetSec` (typically the current playhead), preferring whichever edge is closer.
 */
export function snapWindowToTarget(params: {
  desiredStartSec: number;
  windowLenSec: number;
  totalDurationSec: number;
  targetSec: number;
  thresholdSec: number;
}): WindowSnapResult {
  const { desiredStartSec, windowLenSec, totalDurationSec, targetSec, thresholdSec } = params;
  const maxStart = Math.max(0, totalDurationSec - windowLenSec);
  const clampedStart = clamp(desiredStartSec, 0, maxStart);

  if (thresholdSec <= 0 || totalDurationSec <= 0) {
    return { startSec: clampedStart, snappedEdge: null };
  }

  const distStart = Math.abs(clampedStart - targetSec);
  const distEnd = Math.abs(clampedStart + windowLenSec - targetSec);

  const canSnapStart = distStart <= thresholdSec && targetSec >= 0 && targetSec <= maxStart;
  const snappedEndStart = targetSec - windowLenSec;
  const canSnapEnd = distEnd <= thresholdSec && snappedEndStart >= 0 && snappedEndStart <= maxStart;

  if (canSnapStart && canSnapEnd) {
    if (distStart <= distEnd) {
      return { startSec: targetSec, snappedEdge: "start" };
    }
    return { startSec: snappedEndStart, snappedEdge: "end" };
  }

  if (canSnapStart) {
    return { startSec: targetSec, snappedEdge: "start" };
  }
  if (canSnapEnd) {
    return { startSec: snappedEndStart, snappedEdge: "end" };
  }

  return { startSec: clampedStart, snappedEdge: null };
}

/**
 * Magnetically snaps either the start edge or end edge of a max-length locked window
 * to `targetSec` while allowing `startSec` to approach the end of the track (where end caps
 * at `totalDurationSec`, matching `computeWindowRangeFromStart`).
 */
export function snapLockedWindowToTarget(params: {
  desiredStartSec: number;
  maxLengthSec: number;
  totalDurationSec: number;
  targetSec: number;
  thresholdSec: number;
}): WindowSnapResult {
  const { desiredStartSec, maxLengthSec, totalDurationSec, targetSec, thresholdSec } = params;
  if (totalDurationSec <= 0) {
    return { startSec: 0, snappedEdge: null };
  }

  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, totalDurationSec);
  const safeMaxLen = clamp(maxLengthSec, minClip, totalDurationSec);
  const maxStart = Math.max(0, totalDurationSec - minClip);
  const clampedStart = clamp(desiredStartSec, 0, maxStart);

  if (thresholdSec <= 0) {
    return { startSec: clampedStart, snappedEdge: null };
  }

  const effectiveEnd = Math.min(totalDurationSec, clampedStart + safeMaxLen);
  const distStart = Math.abs(clampedStart - targetSec);
  const distEnd = Math.abs(effectiveEnd - targetSec);

  const canSnapStart = distStart <= thresholdSec && targetSec >= 0 && targetSec <= maxStart;
  const snappedEndStart = targetSec - safeMaxLen;
  const canSnapEnd =
    distEnd <= thresholdSec &&
    targetSec <= totalDurationSec &&
    snappedEndStart >= 0 &&
    snappedEndStart <= maxStart;

  if (canSnapStart && canSnapEnd) {
    return distStart <= distEnd
      ? { startSec: targetSec, snappedEdge: "start" }
      : { startSec: snappedEndStart, snappedEdge: "end" };
  }

  if (canSnapStart) {
    return { startSec: targetSec, snappedEdge: "start" };
  }
  if (canSnapEnd) {
    return { startSec: snappedEndStart, snappedEdge: "end" };
  }

  return { startSec: clampedStart, snappedEdge: null };
}
