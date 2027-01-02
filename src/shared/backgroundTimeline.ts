import type {
  BackgroundClip,
  BackgroundClipTransition,
  BackgroundConfig,
  BackgroundVisualFields,
} from "./projectTypes.js";
import { normalizeBackgroundVisualFields } from "./backgroundConfig.js";
import { clampNumber, round3 } from "./colorUtils.js";

export const MIN_BACKGROUND_CLIP_SEC = 0.25;
export const MAX_BACKGROUND_TRANSITION_MS = 2000;
export const DEFAULT_BACKGROUND_TRANSITION_MS = 500;
export const DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC = 30;

export interface EvaluatedBackgroundFrame {
  primary: BackgroundClip;
  secondary: BackgroundClip | null;
  /** 0 = 100% primary; 0..1 = secondary blended over primary with globalAlpha = blendAlpha. */
  blendAlpha: number;
  primaryIndex: number;
  secondaryIndex: number | null;
}

export function createBackgroundClipId(): string {
  return `bgc_${Math.random().toString(36).slice(2, 10)}`;
}

export function stripClipsFromBackground(
  bg: Partial<BackgroundConfig> | null | undefined
): BackgroundVisualFields {
  return normalizeBackgroundVisualFields(bg);
}

export function cloneBackgroundClip(clip: BackgroundClip): BackgroundClip {
  return { ...clip };
}

export function createBackgroundClipFromConfig(
  bg: Partial<BackgroundConfig> | null | undefined,
  startSec: number,
  endSec: number,
  overrides?: Partial<BackgroundClip>
): BackgroundClip {
  const safeStart = round3(Math.max(0, Number.isFinite(startSec) ? startSec : 0));
  const safeEnd = round3(
    Math.max(
      safeStart + MIN_BACKGROUND_CLIP_SEC,
      Number.isFinite(endSec) ? endSec : safeStart + 5
    )
  );
  const visual = normalizeBackgroundVisualFields({ ...bg, ...overrides });
  const transitionOut: BackgroundClipTransition =
    overrides?.transitionOut === "crossfade" ? "crossfade" : "cut";
  const transitionOutMs = Math.round(
    clampNumber(
      overrides?.transitionOutMs ?? DEFAULT_BACKGROUND_TRANSITION_MS,
      0,
      MAX_BACKGROUND_TRANSITION_MS,
      DEFAULT_BACKGROUND_TRANSITION_MS
    )
  );
  return {
    ...visual,
    id: overrides?.id?.trim() || createBackgroundClipId(),
    startSec: safeStart,
    endSec: safeEnd,
    transitionOut,
    transitionOutMs,
  };
}

export function hasMultipleBackgroundClips(
  background?: Partial<BackgroundConfig> | null
): boolean {
  return Boolean(background?.clips && background.clips.length > 1);
}

/**
 * Returns true when rendering the background requires Master-Time evaluation
 * (multiple clips, or a single clip with a leading or trailing gap that shows fallback color).
 */
export function hasTimelineGapOrMultipleClips(
  clips: readonly BackgroundClip[],
  masterDurationSec: number
): boolean {
  if (clips.length === 0) return false;
  if (clips.length > 1) return true;
  const only = clips[0];
  const safeDur =
    Number.isFinite(masterDurationSec) && masterDurationSec > 0 ? masterDurationSec : 0;
  return only.startSec > 0.005 || (safeDur > 0 && only.endSec < safeDur - 0.05);
}

/**
 * Finds the background clip whose strict interior contains `splitSec` with at least
 * `MIN_BACKGROUND_CLIP_SEC` room on both sides. Returns null at 0:00, seams, edges, or gaps.
 */
export function findSplittableClipAtTime(
  clips: readonly BackgroundClip[],
  splitSec: number
): BackgroundClip | null {
  if (!Number.isFinite(splitSec)) return null;
  return (
    clips.find(
      (c) =>
        splitSec >= c.startSec + MIN_BACKGROUND_CLIP_SEC - 1e-4 &&
        splitSec <= c.endSec - MIN_BACKGROUND_CLIP_SEC + 1e-4
    ) ?? null
  );
}

export function canSplitBackgroundClipAtTime(
  clips: readonly BackgroundClip[],
  splitSec: number
): boolean {
  return findSplittableClipAtTime(clips, splitSec) !== null;
}

/**
 * Resolves the canonical ordered, non-overlapping list of BackgroundClips on Master Time.
 * Seamlessly synthesizes a single full-length clip from legacy single-background fields
 * when `background.clips` is absent or empty.
 */
export function resolveBackgroundClips(
  background: BackgroundConfig,
  masterDurationSec: number
): BackgroundClip[] {
  const safeDuration = round3(
    Number.isFinite(masterDurationSec) && masterDurationSec > 0
      ? Math.max(MIN_BACKGROUND_CLIP_SEC, masterDurationSec)
      : DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC
  );

  if (!Array.isArray(background.clips) || background.clips.length === 0) {
    return [
      {
        ...stripClipsFromBackground(background),
        id: "bg_main",
        startSec: 0,
        endSec: safeDuration,
        transitionOut: "cut",
        transitionOutMs: DEFAULT_BACKGROUND_TRANSITION_MS,
      },
    ];
  }

  const sorted = background.clips
    .map((clip, idx) => {
      const visual = normalizeBackgroundVisualFields(clip);
      const startSec = round3(
        Math.max(0, Number.isFinite(clip.startSec) ? clip.startSec : 0)
      );
      const endSec = round3(
        Math.max(
          startSec + MIN_BACKGROUND_CLIP_SEC,
          Number.isFinite(clip.endSec) ? clip.endSec : startSec + 5
        )
      );
      return {
        ...visual,
        id: clip.id?.trim() || `bgc_${idx}`,
        startSec,
        endSec,
        transitionOut: (clip.transitionOut === "crossfade"
          ? "crossfade"
          : "cut") as BackgroundClipTransition,
        transitionOutMs: Math.round(
          clampNumber(
            clip.transitionOutMs ?? DEFAULT_BACKGROUND_TRANSITION_MS,
            0,
            MAX_BACKGROUND_TRANSITION_MS,
            DEFAULT_BACKGROUND_TRANSITION_MS
          )
        ),
      };
    })
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const out: BackgroundClip[] = [];
  for (const clip of sorted) {
    const prev = out[out.length - 1];
    let startSec = clip.startSec;
    let endSec = clip.endSec;
    if (prev && startSec < prev.endSec) {
      startSec = prev.endSec;
      endSec = round3(Math.max(startSec + MIN_BACKGROUND_CLIP_SEC, endSec));
    }
    out.push({ ...clip, startSec, endSec });
  }

  return out;
}

/**
 * Mirrors clip 0's visual fields onto top-level BackgroundConfig (for backwards compatibility)
 * while preserving the multi-clip list when >1 clip or custom bounds/transition exist.
 */
export function syncBackgroundFromClips(
  background: BackgroundConfig,
  clips: readonly BackgroundClip[],
  masterDurationSec?: number
): BackgroundConfig {
  if (clips.length === 0) {
    const visual = stripClipsFromBackground(background);
    return { ...visual };
  }

  const normalized = clips.map((c) => cloneBackgroundClip(c));
  const first = normalized[0];
  const firstVisual = stripClipsFromBackground(first);
  const safeMaster =
    typeof masterDurationSec === "number" && Number.isFinite(masterDurationSec) && masterDurationSec > 0
      ? masterDurationSec
      : undefined;

  const isLegacySingleFull =
    normalized.length === 1 &&
    first.startSec <= 0.01 &&
    first.transitionOut === "cut" &&
    (safeMaster === undefined || Math.abs(first.endSec - safeMaster) <= 0.05);

  if (isLegacySingleFull) {
    return { ...firstVisual };
  }

  return {
    ...firstVisual,
    clips: normalized,
  };
}

/**
 * Computes effective trailing crossfade duration (seconds) between clip[i] and clip[i+1].
 * Shared identically by PreviewCanvas, Browser WebCodecs Export, and Server FFmpeg xfade.
 */
export function computeClipCrossfadeSec(
  clip: BackgroundClip,
  nextClip: BackgroundClip | undefined
): number {
  if (!nextClip) return 0;
  if (clip.transitionOut !== "crossfade") return 0;
  if (clip.transitionOutMs <= 0) return 0;
  // Require contiguous boundary (within 60ms) so crossfade doesn't jump across intentional gaps
  if (Math.abs(nextClip.startSec - clip.endSec) > 0.06) return 0;

  const clipDur = Math.max(0, clip.endSec - clip.startSec);
  const nextDur = Math.max(0, nextClip.endSec - nextClip.startSec);
  const maxFade = Math.min(clipDur * 0.5, nextDur * 0.5);
  const requested = clampNumber(clip.transitionOutMs / 1000, 0, MAX_BACKGROUND_TRANSITION_MS / 1000, 0);
  const effective = round3(Math.min(requested, maxFade));
  return effective >= 0.03 ? effective : 0;
}

/**
 * Evaluates which BackgroundClip (and optional crossfading next clip + blendAlpha) is active at masterTimeSec.
 * Returns null if clips is empty or masterTimeSec falls before the first clip, inside an explicit gap,
 * or after the final clip's `endSec` (so the solid fallback background color renders cleanly).
 */
export function evaluateBackgroundAtTime(
  clips: readonly BackgroundClip[],
  masterTimeSec: number,
  masterDurationSec?: number
): EvaluatedBackgroundFrame | null {
  if (clips.length === 0) return null;
  const t = Number.isFinite(masterTimeSec) ? Math.max(0, masterTimeSec) : 0;

  // Before first clip
  if (t < clips[0].startSec - 0.001) {
    return null;
  }

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const isLast = i === clips.length - 1;
    const next = isLast ? undefined : clips[i + 1];

    // Hold final frame ONLY when the last clip genuinely reaches masterDurationSec (avoids last-frame flicker)
    const spansToSongEnd =
      isLast &&
      typeof masterDurationSec === "number" &&
      Number.isFinite(masterDurationSec) &&
      masterDurationSec > 0 &&
      clip.endSec >= masterDurationSec - 0.05 &&
      t <= masterDurationSec + 0.02;

    const inside =
      t >= clip.startSec - 0.001 && (t < clip.endSec - 0.0005 || spansToSongEnd);

    if (!inside) {
      // Check if t lies in an explicit gap before next clip
      if (next && t >= clip.endSec - 0.0005 && t < next.startSec - 0.001) {
        return null;
      }
      continue;
    }

    const fadeSec = computeClipCrossfadeSec(clip, next);
    if (fadeSec > 0 && next) {
      const fadeStart = clip.endSec - fadeSec;
      if (t >= fadeStart) {
        const blendAlpha = clampNumber((t - fadeStart) / fadeSec, 0, 1, 0);
        return {
          primary: clip,
          secondary: next,
          blendAlpha,
          primaryIndex: i,
          secondaryIndex: i + 1,
        };
      }
    }

    return {
      primary: clip,
      secondary: null,
      blendAlpha: 0,
      primaryIndex: i,
      secondaryIndex: null,
    };
  }

  // Past the final clip's endSec -> fallback solid color
  return null;
}

/**
 * Splits a background clip at `splitSec`, preserving its visual settings on both halves.
 */
export function splitBackgroundClipAtTime(
  clips: readonly BackgroundClip[],
  clipId: string,
  splitSec: number
): { clips: BackgroundClip[]; newClipId: string | null } {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1) return { clips: clips.map(cloneBackgroundClip), newClipId: null };

  const target = clips[idx];
  const minSplit = round3(target.startSec + MIN_BACKGROUND_CLIP_SEC);
  const maxSplit = round3(target.endSec - MIN_BACKGROUND_CLIP_SEC);
  if (maxSplit < minSplit) {
    return { clips: clips.map(cloneBackgroundClip), newClipId: null };
  }

  const clampedSplit = round3(clampNumber(splitSec, minSplit, maxSplit, (minSplit + maxSplit) / 2));
  const newId = createBackgroundClipId();

  const leftHalf: BackgroundClip = {
    ...cloneBackgroundClip(target),
    endSec: clampedSplit,
    transitionOut: "cut",
  };
  const rightHalf: BackgroundClip = {
    ...cloneBackgroundClip(target),
    id: newId,
    startSec: clampedSplit,
  };

  const next = clips.map(cloneBackgroundClip);
  next.splice(idx, 1, leftHalf, rightHalf);
  return { clips: next, newClipId: newId };
}

/**
 * Adds a new background clip cleanly to the sequence:
 * - If `insertAtSec` falls inside an existing clip (with room on both sides), splits that clip at `insertAtSec`
 *   and applies `overrides` to the new right-hand clip.
 * - Otherwise splits the last clip in half (if >= 2*MIN_BACKGROUND_CLIP_SEC) and applies `overrides` to its right half,
 *   or appends a new clip right after the last clip.
 */
export function addBackgroundClip(
  clips: readonly BackgroundClip[],
  overrides: Partial<BackgroundClip>,
  masterDurationSec: number,
  insertAtSec?: number
): { clips: BackgroundClip[]; addedClipId: string } {
  const safeMaster = round3(
    Number.isFinite(masterDurationSec) && masterDurationSec > 0
      ? Math.max(MIN_BACKGROUND_CLIP_SEC, masterDurationSec)
      : DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC
  );

  if (clips.length === 0) {
    const first = createBackgroundClipFromConfig(undefined, 0, safeMaster, overrides);
    return { clips: [first], addedClipId: first.id };
  }

  // Case 1: Split clip containing insertAtSec when cursor is comfortably inside it
  if (typeof insertAtSec === "number" && Number.isFinite(insertAtSec)) {
    const hostIdx = clips.findIndex(
      (c) =>
        insertAtSec >= c.startSec + MIN_BACKGROUND_CLIP_SEC + 0.1 &&
        insertAtSec <= c.endSec - MIN_BACKGROUND_CLIP_SEC - 0.1
    );
    if (hostIdx !== -1) {
      const host = clips[hostIdx];
      const splitPoint = round3(insertAtSec);
      const added = createBackgroundClipFromConfig(host, splitPoint, host.endSec, {
        ...overrides,
        id: overrides.id || createBackgroundClipId(),
        transitionOut: host.transitionOut,
        transitionOutMs: host.transitionOutMs,
      });
      const updatedHost: BackgroundClip = {
        ...cloneBackgroundClip(host),
        endSec: splitPoint,
        transitionOut: "cut",
      };
      const next = clips.map(cloneBackgroundClip);
      next.splice(hostIdx, 1, updatedHost, added);
      return { clips: next, addedClipId: added.id };
    }
  }

  // Case 2: Split the last clip in half so total timeline duration stays aligned with the song
  const lastIdx = clips.length - 1;
  const last = clips[lastIdx];
  const lastDur = last.endSec - last.startSec;
  if (lastDur >= MIN_BACKGROUND_CLIP_SEC * 2 + 0.1) {
    const mid = round3(last.startSec + lastDur / 2);
    const added = createBackgroundClipFromConfig(last, mid, last.endSec, {
      ...overrides,
      id: overrides.id || createBackgroundClipId(),
      transitionOut: last.transitionOut,
      transitionOutMs: last.transitionOutMs,
    });
    const updatedLast: BackgroundClip = {
      ...cloneBackgroundClip(last),
      endSec: mid,
      transitionOut: "cut",
    };
    const next = clips.map(cloneBackgroundClip);
    next.splice(lastIdx, 1, updatedLast, added);
    return { clips: next, addedClipId: added.id };
  }

  // Case 3: Append directly after last clip
  const appendDur = Math.max(2, Math.min(5, safeMaster * 0.2));
  const added = createBackgroundClipFromConfig(last, last.endSec, last.endSec + appendDur, {
    ...overrides,
    id: overrides.id || createBackgroundClipId(),
  });
  return {
    clips: [...clips.map(cloneBackgroundClip), added],
    addedClipId: added.id,
  };
}

function buildEqualSplitClips(
  baseConfig: Partial<BackgroundConfig> | undefined,
  overridesList: readonly Partial<BackgroundClip>[],
  rangeStartSec: number,
  rangeEndSec: number,
  trailingTransition?: { transitionOut: BackgroundClipTransition; transitionOutMs: number }
): BackgroundClip[] {
  const count = overridesList.length;
  if (count === 0) return [];
  const safeStart = round3(Math.max(0, rangeStartSec));
  const minTotal = count * MIN_BACKGROUND_CLIP_SEC;
  const safeEnd = round3(Math.max(safeStart + minTotal, rangeEndSec));
  const step = (safeEnd - safeStart) / count;

  const created: BackgroundClip[] = [];
  for (let i = 0; i < count; i++) {
    const segStart = i === 0 ? safeStart : created[i - 1].endSec;
    const segEnd =
      i === count - 1
        ? safeEnd
        : round3(Math.max(segStart + MIN_BACKGROUND_CLIP_SEC, safeStart + (i + 1) * step));
    const isLast = i === count - 1;
    created.push(
      createBackgroundClipFromConfig(baseConfig, segStart, segEnd, {
        ...overridesList[i],
        id: overridesList[i].id || createBackgroundClipId(),
        transitionOut: isLast && trailingTransition ? trailingTransition.transitionOut : "cut",
        transitionOutMs:
          isLast && trailingTransition
            ? trailingTransition.transitionOutMs
            : DEFAULT_BACKGROUND_TRANSITION_MS,
      })
    );
  }
  return created;
}

interface BackgroundClipSideDropTarget {
  clipIndex: number;
  clipId: string;
  indicatorTimeSec: number;
  highlightStartSec: number;
  highlightEndSec: number;
}

export type BackgroundDropTarget =
  | {
      kind: "replace-blank";
      indicatorTimeSec: number;
      rangeStartSec: number;
      rangeEndSec: number;
    }
  | ({ kind: "insert-before" } & BackgroundClipSideDropTarget)
  | ({ kind: "insert-after" } & BackgroundClipSideDropTarget)
  | {
      kind: "gap";
      indicatorTimeSec: number;
      insertIndex: number;
    };

/**
 * Resolves where dropped background image(s) will land for a given cursor time on the BG track:
 * - Single untouched full-length solid-color background (or empty track): replaces the blank background across the full timeline.
 * - Hovering the left half of an existing clip (`dropTime < midpoint`): places dropped image(s) to the left of that clip.
 * - Hovering the right half of an existing clip (`dropTime >= midpoint`): places dropped image(s) to the right of that clip.
 * - Hovering an explicit empty gap: inserts into that gap.
 */
export function resolveBackgroundDropTarget(
  clips: readonly BackgroundClip[],
  dropTimeSec: number,
  masterDurationSec: number
): BackgroundDropTarget {
  const safeMaster = round3(
    Number.isFinite(masterDurationSec) && masterDurationSec > 0
      ? Math.max(MIN_BACKGROUND_CLIP_SEC, masterDurationSec)
      : DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC
  );
  const safeDrop = round3(Math.max(0, Number.isFinite(dropTimeSec) ? dropTimeSec : 0));

  const isSingleFullUntouchedColor =
    clips.length === 1 &&
    clips[0].mode === "color" &&
    !clips[0].imageAssetId &&
    clips[0].startSec <= 0.05 &&
    clips[0].endSec >= safeMaster - 0.05;

  if (clips.length === 0 || isSingleFullUntouchedColor) {
    const rangeEnd = round3(Math.max(safeMaster, clips[0]?.endSec ?? safeMaster));
    return {
      kind: "replace-blank",
      indicatorTimeSec: 0,
      rangeStartSec: 0,
      rangeEndSec: rangeEnd,
    };
  }

  let hostIdx = clips.findIndex((c) => safeDrop >= c.startSec && safeDrop < c.endSec);
  if (hostIdx === -1) {
    hostIdx = clips.findIndex(
      (c) => safeDrop >= c.startSec - 0.01 && safeDrop <= c.endSec + 0.01
    );
  }

  if (hostIdx !== -1) {
    const host = clips[hostIdx];
    const mid = round3((host.startSec + host.endSec) / 2);
    if (safeDrop < mid) {
      return {
        kind: "insert-before",
        clipIndex: hostIdx,
        clipId: host.id,
        indicatorTimeSec: host.startSec,
        highlightStartSec: host.startSec,
        highlightEndSec: mid,
      };
    }
    return {
      kind: "insert-after",
      clipIndex: hostIdx,
      clipId: host.id,
      indicatorTimeSec: host.endSec,
      highlightStartSec: mid,
      highlightEndSec: host.endSec,
    };
  }

  let insertIndex = clips.findIndex((c) => c.startSec > safeDrop);
  if (insertIndex === -1) insertIndex = clips.length;
  return {
    kind: "gap",
    indicatorTimeSec: safeDrop,
    insertIndex,
  };
}

/**
 * Computes the destination index when dragging an existing BG clip horizontally across sibling clips.
 * Crossing onto the left half of an earlier clip places it to that clip's left; crossing onto the
 * right half of a later clip places it to that clip's right.
 */
export function computeBgClipReorderTargetIndex(
  clips: readonly BackgroundClip[],
  origIdx: number,
  cursorSec: number
): number {
  let targetIdx = origIdx;
  for (let i = 0; i < clips.length; i++) {
    const mid = (clips[i].startSec + clips[i].endSec) / 2;
    if (i < origIdx && cursorSec < mid) {
      targetIdx = i;
      break;
    }
    if (i > origIdx && cursorSec >= mid) {
      targetIdx = i;
    }
  }
  return targetIdx;
}

/**
 * Inserts one or more dropped image clips onto the BG timeline at `dropTimeSec`:
 * - On an empty track or single untouched full-length solid-color clip, replaces it across the full timeline.
 * - On the left half of an existing clip, places the dropped image(s) immediately to its left, sharing that clip's time range equally.
 * - On the right half of an existing clip, places the dropped image(s) immediately to its right, sharing that clip's time range equally.
 * - Inside an explicit empty gap (before first clip, between clips, or after last clip), fills that gap equally.
 */
export function insertBackgroundClipsAtTime(
  clips: readonly BackgroundClip[],
  overridesList: readonly Partial<BackgroundClip>[],
  masterDurationSec: number,
  dropTimeSec: number
): { clips: BackgroundClip[]; addedClipIds: string[] } {
  if (overridesList.length === 0) {
    return { clips: clips.map(cloneBackgroundClip), addedClipIds: [] };
  }

  const safeMaster = round3(
    Number.isFinite(masterDurationSec) && masterDurationSec > 0
      ? Math.max(MIN_BACKGROUND_CLIP_SEC, masterDurationSec)
      : DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC
  );
  const safeDrop = round3(Math.max(0, Number.isFinite(dropTimeSec) ? dropTimeSec : 0));
  const target = resolveBackgroundDropTarget(clips, safeDrop, safeMaster);

  if (target.kind === "replace-blank") {
    const base = clips[0];
    const created = buildEqualSplitClips(
      base,
      overridesList,
      target.rangeStartSec,
      target.rangeEndSec
    );
    return { clips: created, addedClipIds: created.map((c) => c.id) };
  }

  const next = clips.map(cloneBackgroundClip);

  if (target.kind === "insert-before" || target.kind === "insert-after") {
    const hostIdx = target.clipIndex;
    const host = next[hostIdx];
    const trailingTrans = {
      transitionOut: host.transitionOut,
      transitionOutMs: host.transitionOutMs,
    };
    const totalSlots = overridesList.length + 1;
    const minNeeded = round3(totalSlots * MIN_BACKGROUND_CLIP_SEC);
    const hostSpan = round3(host.endSec - host.startSec);

    let rangeStart = host.startSec;
    let rangeEnd = host.endSec;

    if (target.kind === "insert-before") {
      if (hostSpan < minNeeded) {
        const prevClip = hostIdx > 0 ? next[hostIdx - 1] : undefined;
        const minRangeStart = prevClip ? prevClip.endSec : 0;
        const deficit = round3(minNeeded - hostSpan);
        const borrowLeft = Math.min(deficit, Math.max(0, round3(rangeStart - minRangeStart)));
        rangeStart = round3(rangeStart - borrowLeft);
        if (rangeEnd - rangeStart < minNeeded) {
          rangeEnd = round3(rangeStart + minNeeded);
        }
      }

      const effectiveSpan = round3(rangeEnd - rangeStart);
      const insertedEnd = round3(
        Math.min(
          rangeEnd - MIN_BACKGROUND_CLIP_SEC,
          Math.max(
            rangeStart + overridesList.length * MIN_BACKGROUND_CLIP_SEC,
            rangeStart + (effectiveSpan * overridesList.length) / totalSlots
          )
        )
      );
      const inserted = buildEqualSplitClips(host, overridesList, rangeStart, insertedEnd);
      const shiftedHost: BackgroundClip = {
        ...cloneBackgroundClip(host),
        startSec: inserted[inserted.length - 1].endSec,
        endSec: round3(
          Math.max(inserted[inserted.length - 1].endSec + MIN_BACKGROUND_CLIP_SEC, rangeEnd)
        ),
      };
      next.splice(hostIdx, 1, ...inserted, shiftedHost);

      let prevEnd = shiftedHost.endSec;
      for (let i = hostIdx + overridesList.length + 1; i < next.length; i++) {
        if (next[i].startSec < prevEnd) {
          const dur = Math.max(MIN_BACKGROUND_CLIP_SEC, round3(next[i].endSec - next[i].startSec));
          next[i] = { ...next[i], startSec: prevEnd, endSec: round3(prevEnd + dur) };
        }
        prevEnd = next[i].endSec;
      }
      return { clips: next, addedClipIds: inserted.map((c) => c.id) };
    }

    // target.kind === "insert-after"
    if (hostSpan < minNeeded) {
      const afterClip = hostIdx < next.length - 1 ? next[hostIdx + 1] : undefined;
      const maxFreeRight = afterClip ? afterClip.startSec : Math.max(safeMaster, host.endSec);
      const deficit = round3(minNeeded - hostSpan);
      const borrowRight = Math.min(deficit, Math.max(0, round3(maxFreeRight - rangeEnd)));
      rangeEnd = round3(rangeEnd + borrowRight);
      if (rangeEnd - rangeStart < minNeeded) {
        rangeEnd = round3(rangeStart + minNeeded);
      }
    }

    const effectiveSpan = round3(rangeEnd - rangeStart);
    const hostNewEnd = round3(
      Math.max(
        rangeStart + MIN_BACKGROUND_CLIP_SEC,
        Math.min(
          rangeEnd - overridesList.length * MIN_BACKGROUND_CLIP_SEC,
          rangeStart + effectiveSpan / totalSlots
        )
      )
    );
    const updatedHost: BackgroundClip = {
      ...cloneBackgroundClip(host),
      endSec: hostNewEnd,
      transitionOut: "cut",
    };
    const inserted = buildEqualSplitClips(host, overridesList, hostNewEnd, rangeEnd, trailingTrans);
    next.splice(hostIdx, 1, updatedHost, ...inserted);

    let prevEnd = inserted[inserted.length - 1].endSec;
    for (let i = hostIdx + overridesList.length + 1; i < next.length; i++) {
      if (next[i].startSec < prevEnd) {
        const dur = Math.max(MIN_BACKGROUND_CLIP_SEC, round3(next[i].endSec - next[i].startSec));
        next[i] = { ...next[i], startSec: prevEnd, endSec: round3(prevEnd + dur) };
      }
      prevEnd = next[i].endSec;
    }
    return { clips: next, addedClipIds: inserted.map((c) => c.id) };
  }

  // Dropped in an explicit gap (before first clip, between clips, or after last clip)
  const insertIdx = target.insertIndex;
  const prevClip = insertIdx > 0 ? next[insertIdx - 1] : undefined;
  const nextClip = insertIdx < next.length ? next[insertIdx] : undefined;
  const gapStart = round3(Math.max(prevClip ? prevClip.endSec : 0, safeDrop));
  const defaultSpan = Math.max(
    overridesList.length * 3,
    overridesList.length * MIN_BACKGROUND_CLIP_SEC
  );
  const gapEnd = nextClip
    ? nextClip.startSec
    : safeMaster - gapStart >= MIN_BACKGROUND_CLIP_SEC
      ? safeMaster
      : round3(gapStart + defaultSpan);
  const effectiveStart =
    gapEnd - gapStart >= overridesList.length * MIN_BACKGROUND_CLIP_SEC
      ? gapStart
      : round3(
          Math.max(
            prevClip ? prevClip.endSec : 0,
            gapEnd - overridesList.length * MIN_BACKGROUND_CLIP_SEC
          )
        );

  const inserted = buildEqualSplitClips(prevClip ?? nextClip, overridesList, effectiveStart, gapEnd);
  next.splice(insertIdx, 0, ...inserted);
  return { clips: next, addedClipIds: inserted.map((c) => c.id) };
}

/**
 * Sets a background clip's exact duration in seconds using a rolling seam:
 * - If a contiguous next neighbor exists, adjusts the shared seam (clip.endSec = next.startSec).
 * - If a gap follows before next, adjusts clip.endSec within the available gap.
 * - For the last/only clip, trims/extends clip.endSec up to masterDurationSec; if requested duration
 *   exceeds the remaining song length and a contiguous previous clip exists, rolls prev.endSec back.
 */
export function setBackgroundClipDuration(
  clips: readonly BackgroundClip[],
  clipId: string,
  targetDurationSec: number,
  masterDurationSec: number
): BackgroundClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1 || !Number.isFinite(targetDurationSec)) {
    return clips.map(cloneBackgroundClip);
  }

  const next = clips.map(cloneBackgroundClip);
  const clip = next[idx];
  const prev = idx > 0 ? next[idx - 1] : null;
  const after = idx < next.length - 1 ? next[idx + 1] : null;
  const safeDur = round3(Math.max(MIN_BACKGROUND_CLIP_SEC, targetDurationSec));

  if (after) {
    const contiguousNext = Math.abs(after.startSec - clip.endSec) <= 0.06;
    if (contiguousNext) {
      const maxEnd = round3(after.endSec - MIN_BACKGROUND_CLIP_SEC);
      const nextEnd = round3(
        clampNumber(clip.startSec + safeDur, clip.startSec + MIN_BACKGROUND_CLIP_SEC, maxEnd, clip.endSec)
      );
      clip.endSec = nextEnd;
      after.startSec = nextEnd;
      return next;
    }
    const nextEnd = round3(
      clampNumber(clip.startSec + safeDur, clip.startSec + MIN_BACKGROUND_CLIP_SEC, after.startSec, clip.endSec)
    );
    clip.endSec = nextEnd;
    return next;
  }

  // Last or only clip
  const maxBound = round3(
    Math.max(MIN_BACKGROUND_CLIP_SEC, masterDurationSec, clip.endSec)
  );
  const desiredEnd = round3(clip.startSec + safeDur);
  if (desiredEnd <= maxBound + 0.001) {
    clip.endSec = round3(
      clampNumber(desiredEnd, clip.startSec + MIN_BACKGROUND_CLIP_SEC, maxBound, clip.endSec)
    );
    return next;
  }

  // Requested duration extends past song end: snap end to maxBound and roll previous seam back if contiguous
  clip.endSec = maxBound;
  if (prev && Math.abs(prev.endSec - clip.startSec) <= 0.06) {
    const minStart = round3(prev.startSec + MIN_BACKGROUND_CLIP_SEC);
    const maxStart = round3(clip.endSec - MIN_BACKGROUND_CLIP_SEC);
    const nextStart = round3(
      clampNumber(clip.endSec - safeDur, minStart, maxStart, clip.startSec)
    );
    prev.endSec = nextStart;
    clip.startSec = nextStart;
  }
  return next;
}

/**
 * Removes a background clip and heals the gap by expanding its previous (or next) neighbor.
 * Guarantees at least 1 clip remains.
 */
export function removeBackgroundClip(
  clips: readonly BackgroundClip[],
  clipId: string,
  masterDurationSec?: number
): BackgroundClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1) return clips.map(cloneBackgroundClip);

  if (clips.length <= 1) {
    const only = clips[0];
    const safeEnd =
      typeof masterDurationSec === "number" && masterDurationSec > 0
        ? round3(masterDurationSec)
        : only.endSec;
    return [
      {
        ...stripClipsFromBackground(only),
        mode: "color",
        imageAssetId: undefined,
        id: "bg_main",
        startSec: 0,
        endSec: Math.max(MIN_BACKGROUND_CLIP_SEC, safeEnd),
        transitionOut: "cut",
        transitionOutMs: DEFAULT_BACKGROUND_TRANSITION_MS,
      },
    ];
  }

  const removed = clips[idx];
  const next = clips.map(cloneBackgroundClip);
  next.splice(idx, 1);

  if (idx > 0) {
    next[idx - 1] = {
      ...next[idx - 1],
      endSec: removed.endSec,
    };
  } else if (next.length > 0) {
    next[0] = {
      ...next[0],
      startSec: removed.startSec,
    };
  }

  return next;
}

export function updateBackgroundClip(
  clips: readonly BackgroundClip[],
  clipId: string,
  patch: Partial<BackgroundClip>
): BackgroundClip[] {
  return clips.map((clip) => {
    if (clip.id !== clipId) return cloneBackgroundClip(clip);
    const mergedVisual = normalizeBackgroundVisualFields({ ...clip, ...patch });
    const transitionOut: BackgroundClipTransition =
      patch.transitionOut !== undefined
        ? patch.transitionOut === "crossfade"
          ? "crossfade"
          : "cut"
        : clip.transitionOut;
    const transitionOutMs =
      patch.transitionOutMs !== undefined
        ? Math.round(
            clampNumber(
              patch.transitionOutMs,
              0,
              MAX_BACKGROUND_TRANSITION_MS,
              clip.transitionOutMs
            )
          )
        : clip.transitionOutMs;
    return {
      ...mergedVisual,
      id: clip.id,
      startSec: clip.startSec,
      endSec: clip.endSec,
      transitionOut,
      transitionOutMs,
    };
  });
}

/**
 * Moves or edge-trims a clip while clamping cleanly against adjacent clips (preventing overlap).
 * When `rippleBoundary` is true and dragging an edge that touches an adjacent clip,
 * adjusts the shared seam cleanly between the two neighbors (NLE rolling edit).
 */
export function moveResizeBackgroundClip(
  clips: readonly BackgroundClip[],
  clipId: string,
  nextStartSec: number,
  nextEndSec: number,
  masterDurationSec: number,
  options?: { rollNeighborEdge?: "start" | "end" }
): BackgroundClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1) return clips.map(cloneBackgroundClip);

  const next = clips.map(cloneBackgroundClip);
  const prev = idx > 0 ? next[idx - 1] : null;
  const after = idx < next.length - 1 ? next[idx + 1] : null;
  const maxBound = round3(
    Math.max(
      MIN_BACKGROUND_CLIP_SEC,
      masterDurationSec,
      next[next.length - 1]?.endSec ?? MIN_BACKGROUND_CLIP_SEC
    )
  );

  if (options?.rollNeighborEdge === "start" && prev && Math.abs(prev.endSec - next[idx].startSec) <= 0.06) {
    const minSeam = round3(prev.startSec + MIN_BACKGROUND_CLIP_SEC);
    const maxSeam = round3(next[idx].endSec - MIN_BACKGROUND_CLIP_SEC);
    const seam = round3(clampNumber(nextStartSec, minSeam, maxSeam, next[idx].startSec));
    prev.endSec = seam;
    next[idx].startSec = seam;
    return next;
  }

  if (options?.rollNeighborEdge === "end" && after && Math.abs(after.startSec - next[idx].endSec) <= 0.06) {
    const minSeam = round3(next[idx].startSec + MIN_BACKGROUND_CLIP_SEC);
    const maxSeam = round3(after.endSec - MIN_BACKGROUND_CLIP_SEC);
    const seam = round3(clampNumber(nextEndSec, minSeam, maxSeam, next[idx].endSec));
    next[idx].endSec = seam;
    after.startSec = seam;
    return next;
  }

  const minAllowedStart = prev ? prev.endSec : 0;
  const maxAllowedEnd = after ? after.startSec : maxBound;
  const requestedDur = Math.max(MIN_BACKGROUND_CLIP_SEC, nextEndSec - nextStartSec);

  let clampedStart = round3(
    clampNumber(nextStartSec, minAllowedStart, Math.max(minAllowedStart, maxAllowedEnd - MIN_BACKGROUND_CLIP_SEC), next[idx].startSec)
  );
  let clampedEnd = round3(
    clampNumber(nextEndSec, clampedStart + MIN_BACKGROUND_CLIP_SEC, Math.max(clampedStart + MIN_BACKGROUND_CLIP_SEC, maxAllowedEnd), clampedStart + requestedDur)
  );

  if (clampedEnd > maxAllowedEnd) {
    clampedEnd = round3(maxAllowedEnd);
    clampedStart = round3(Math.max(minAllowedStart, clampedEnd - requestedDur));
  }

  next[idx].startSec = clampedStart;
  next[idx].endSec = Math.max(round3(clampedStart + MIN_BACKGROUND_CLIP_SEC), clampedEnd);
  return next;
}

/**
 * Reorders a background clip from `fromIndex` to `toIndex`, preserving each clip's duration
 * contiguously starting from the sequence's original start time.
 */
export function reorderBackgroundClips(
  clips: readonly BackgroundClip[],
  fromIndex: number,
  toIndex: number
): BackgroundClip[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= clips.length ||
    toIndex >= clips.length
  ) {
    return clips.map(cloneBackgroundClip);
  }

  const startOrigin = clips[0]?.startSec ?? 0;
  const reordered = clips.map(cloneBackgroundClip);
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);

  let cursor = startOrigin;
  return reordered.map((clip) => {
    const dur = Math.max(MIN_BACKGROUND_CLIP_SEC, round3(clip.endSec - clip.startSec));
    const startSec = round3(cursor);
    const endSec = round3(cursor + dur);
    cursor = endSec;
    return { ...clip, startSec, endSec };
  });
}

/**
 * Proportionally rescales multi-background clip timestamps to fit a target song/master duration
 * (used when applying a saved multi-BG Preset to a track of different length so there are never black gaps).
 */
export function rescaleBackgroundClipsToDuration(
  clips: readonly BackgroundClip[],
  targetDurationSec: number
): BackgroundClip[] {
  if (clips.length === 0) return [];
  const safeTarget = round3(
    Number.isFinite(targetDurationSec) && targetDurationSec > 0
      ? Math.max(MIN_BACKGROUND_CLIP_SEC, targetDurationSec)
      : DEFAULT_BACKGROUND_FALLBACK_DURATION_SEC
  );

  const sourceEnd = clips.reduce((max, c) => Math.max(max, c.endSec), 0);
  if (sourceEnd <= 0.001) {
    const perClip = round3(Math.max(MIN_BACKGROUND_CLIP_SEC, safeTarget / clips.length));
    return clips.map((clip, i) => ({
      ...cloneBackgroundClip(clip),
      startSec: round3(i * perClip),
      endSec: i === clips.length - 1 ? safeTarget : round3((i + 1) * perClip),
    }));
  }

  const scale = safeTarget / sourceEnd;
  const out: BackgroundClip[] = [];
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const prev = out[i - 1];
    let startSec = round3(clip.startSec * scale);
    let endSec = round3(clip.endSec * scale);

    if (prev && startSec < prev.endSec) {
      startSec = prev.endSec;
    } else if (prev && Math.abs(clip.startSec - clips[i - 1].endSec) <= 0.05) {
      // Preserve exact contiguous seams after rounding
      startSec = prev.endSec;
    }

    if (i === clips.length - 1) {
      // Snap last clip cleanly to targetDurationSec when source ended contiguously
      endSec = Math.max(round3(startSec + MIN_BACKGROUND_CLIP_SEC), safeTarget);
    } else {
      endSec = round3(Math.max(startSec + MIN_BACKGROUND_CLIP_SEC, endSec));
    }

    out.push({
      ...cloneBackgroundClip(clip),
      startSec,
      endSec,
    });
  }

  return out;
}

/** Collects every deduplicated background image MediaAsset ID referenced by a BackgroundConfig (legacy + clips). */
export function collectViewBgAssetIds(background?: Partial<BackgroundConfig> | null): string[] {
  if (!background) return [];
  const ids = new Set<string>();
  if (typeof background.imageAssetId === "string" && background.imageAssetId.trim()) {
    ids.add(background.imageAssetId.trim());
  }
  if (Array.isArray(background.clips)) {
    for (const clip of background.clips) {
      if (typeof clip?.imageAssetId === "string" && clip.imageAssetId.trim()) {
        ids.add(clip.imageAssetId.trim());
      }
    }
  }
  return Array.from(ids);
}

/** Remaps background imageAssetIds across both top-level BackgroundConfig and all clips. */
export function remapViewBgAssetIds(
  background: BackgroundConfig,
  idMap: Readonly<Record<string, string>>
): BackgroundConfig {
  const remapId = (id?: string) => (id ? idMap[id] ?? id : undefined);
  return {
    ...background,
    imageAssetId: remapId(background.imageAssetId),
    ...(Array.isArray(background.clips)
      ? {
          clips: background.clips.map((clip) => ({
            ...clip,
            imageAssetId: remapId(clip.imageAssetId),
          })),
        }
      : {}),
  };
}
