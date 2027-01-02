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
 * Returns null only if clips is empty or masterTimeSec falls inside an explicit gap between clips.
 */
export function evaluateBackgroundAtTime(
  clips: readonly BackgroundClip[],
  masterTimeSec: number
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

    // Hold last clip cleanly at/past its end boundary so final-frame rounding never flashes black
    const inside = isLast
      ? t >= clip.startSec - 0.001
      : t >= clip.startSec - 0.001 && t < clip.endSec - 0.0005;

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

  // Fallback hold last clip
  const lastIdx = clips.length - 1;
  return {
    primary: clips[lastIdx],
    secondary: null,
    blendAlpha: 0,
    primaryIndex: lastIdx,
    secondaryIndex: null,
  };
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
