import type { DisplayMode, LyricCue } from "./types.js";
import { round3 } from "./colorUtils.js";
import {
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  INACTIVE_SCALE,
} from "./lyricLayout.js";

export { INACTIVE_SCALE };
export const SHORT_GAP_THRESHOLD_SEC = 3.0;

export interface LyricWindow {
  index: number;
  cue: LyricCue;
  displayStartSec: number;
  displayEndSec: number;
  continuesFromPrev: boolean;
  continuesToNext: boolean;
}

export type SlotRole = "active" | "context" | "exit";

export interface ScrollSlotTrack {
  key: string;
  role: SlotRole;
  /** Index into the wrapped cues array that produced this slot. */
  cueIndex: number;
  text: string;
  startSec: number;
  endSec: number;
  fromSlot: number; // -1 = previous, 0 = current, +1 = upcoming
  toSlot: number;
  fromYUnits: number; // exact vertical center offset in multiples of activeFontSize
  toYUnits: number;
  fromScale: number;
  toScale: number;
  fromOpacity: number;
  toOpacity: number;
  animDurSec: number;
  fadeInSec: number;
  fadeOutSec: number;
}

export interface EvaluatedSlot {
  key: string;
  role: SlotRole;
  /** Index into the wrapped cues array that produced this slot. */
  cueIndex: number;
  text: string;
  slotOffset: number;
  yUnits: number;
  scale: number;
  opacity: number;
}

/**
 * Groups cues into continuous musical phrases when gaps are <= SHORT_GAP_THRESHOLD_SEC.
 * Lines stay seated during short gaps (no flicker) and gently exit before long breaks (> 3s).
 */
export function buildLyricWindows(cues: LyricCue[]): LyricWindow[] {
  if (cues.length === 0) return [];
  const windows: LyricWindow[] = [];

  for (let i = 0; i < cues.length; i++) {
    const curr = cues[i];
    const prev = i > 0 ? cues[i - 1] : undefined;
    const next = i < cues.length - 1 ? cues[i + 1] : undefined;

    const continuesFromPrev = prev ? curr.startSec - prev.endSec <= SHORT_GAP_THRESHOLD_SEC : false;
    const continuesToNext = next ? next.startSec - curr.endSec <= SHORT_GAP_THRESHOLD_SEC : false;

    const displayEndSec =
      continuesToNext && next ? Math.max(curr.endSec, next.startSec) : curr.endSec;

    windows.push({
      index: i,
      cue: curr,
      displayStartSec: curr.startSec,
      displayEndSec: round3(Math.max(curr.startSec + 0.15, displayEndSec)),
      continuesFromPrev,
      continuesToNext,
    });
  }

  return windows;
}

/**
 * Builds deterministic animated slot tracks for the "Scroll Up" transition effect
 * across all three visibility modes ("single", "current-next", "three-line").
 */
export function buildScrollSlotTracks(
  windows: LyricWindow[],
  displayMode: DisplayMode,
  transitionMs: number,
  inactiveOpacity: number,
  lineCounts?: number[]
): ScrollSlotTrack[] {
  const tracks: ScrollSlotTrack[] = [];
  if (windows.length === 0) return tracks;

  const baseAnimSec = Math.max(0.08, Math.min(0.6, transitionMs / 1000));
  const dimOp = Math.max(0.15, Math.min(0.85, inactiveOpacity));
  const showPrev = displayMode === "three-line";
  const showNext = displayMode === "current-next" || displayMode === "three-line";

  const linesAt = (idx: number): number => Math.max(1, lineCounts?.[idx] ?? 1);
  const prevYAt = (idx: number): number =>
    idx > 0
      ? computePrevCenterOffsetUnits(linesAt(idx), linesAt(idx - 1))
      : computePrevCenterOffsetUnits(linesAt(idx), 1);
  const nextYAt = (idx: number): number =>
    idx < windows.length - 1
      ? computeNextCenterOffsetUnits(linesAt(idx), linesAt(idx + 1))
      : computeNextCenterOffsetUnits(linesAt(idx), 1);

  for (let i = 0; i < windows.length; i++) {
    const win = windows[i];
    const startSec = win.displayStartSec;
    const endSec = win.displayEndSec;
    const dur = Math.max(0.15, endSec - startSec);
    const animDurSec = round3(Math.min(baseAnimSec, dur * 0.72));
    const exitFadeSec = win.continuesToNext ? 0 : round3(Math.min(baseAnimSec * 0.85, dur * 0.4));
    const enterFadeSec = win.continuesFromPrev ? 0 : round3(Math.min(baseAnimSec * 0.7, dur * 0.4));

    const prevTargetY = prevYAt(i);
    const nextTargetY = nextYAt(i);

    // 1. Active (Current) line: glides from Upcoming (+1) -> Current (0) if continuing, or gentle entry
    tracks.push({
      key: `act_${i}`,
      role: "active",
      cueIndex: i,
      text: win.cue.text,
      startSec,
      endSec,
      fromSlot: win.continuesFromPrev ? 1 : 0.32,
      toSlot: 0,
      fromYUnits: win.continuesFromPrev && i > 0 ? nextYAt(i - 1) : 0.48,
      toYUnits: 0,
      fromScale: win.continuesFromPrev ? INACTIVE_SCALE : 0.94,
      toScale: 1,
      fromOpacity: win.continuesFromPrev ? dimOp : 0,
      toOpacity: 1,
      animDurSec,
      fadeInSec: enterFadeSec,
      fadeOutSec: exitFadeSec,
    });

    // 2. Previous line: either demoted Current -> Previous (when 3-line) or exiting Current upwards (single / current-next)
    if (i > 0 && win.continuesFromPrev) {
      const prevCue = windows[i - 1].cue;
      if (showPrev) {
        tracks.push({
          key: `prev_${i}`,
          role: "context",
          cueIndex: i - 1,
          text: prevCue.text,
          startSec,
          endSec,
          fromSlot: 0,
          toSlot: -1,
          fromYUnits: 0,
          toYUnits: prevTargetY,
          fromScale: 1,
          toScale: INACTIVE_SCALE,
          fromOpacity: 1,
          toOpacity: dimOp,
          animDurSec,
          fadeInSec: 0,
          fadeOutSec: exitFadeSec,
        });
      } else {
        // Slide old current upward & fade away so Upcoming cleanly replaces Current
        tracks.push({
          key: `exit_curr_${i}`,
          role: "exit",
          cueIndex: i - 1,
          text: prevCue.text,
          startSec,
          endSec: round3(Math.min(endSec, startSec + animDurSec)),
          fromSlot: 0,
          toSlot: -0.75,
          fromYUnits: 0,
          toYUnits: prevTargetY * 0.85,
          fromScale: 1,
          toScale: INACTIVE_SCALE,
          fromOpacity: 1,
          toOpacity: 0,
          animDurSec,
          fadeInSec: 0,
          fadeOutSec: 0,
        });
      }
    }

    // 3. Exiting Previous line in 3-line mode (glides upward from previous window's prevY and fades out)
    if (showPrev && i > 1 && win.continuesFromPrev && windows[i - 1].continuesFromPrev) {
      const prevWindowPrevY = prevYAt(i - 1);
      tracks.push({
        key: `exit_prev_${i}`,
        role: "exit",
        cueIndex: i - 2,
        text: windows[i - 2].cue.text,
        startSec,
        endSec: round3(Math.min(endSec, startSec + animDurSec)),
        fromSlot: -1,
        toSlot: -1.7,
        fromYUnits: prevWindowPrevY,
        toYUnits: prevWindowPrevY - 1.05,
        fromScale: INACTIVE_SCALE,
        toScale: INACTIVE_SCALE * 0.9,
        fromOpacity: dimOp,
        toOpacity: 0,
        animDurSec,
        fadeInSec: 0,
        fadeOutSec: 0,
      });
    }

    // 4. Upcoming line in current-next / three-line modes
    if (showNext && i < windows.length - 1 && win.continuesToNext) {
      tracks.push({
        key: `next_${i}`,
        role: "context",
        cueIndex: i + 1,
        text: windows[i + 1].cue.text,
        startSec,
        endSec,
        fromSlot: win.continuesFromPrev ? 1.7 : 1.35,
        toSlot: 1,
        fromYUnits: nextTargetY + (win.continuesFromPrev ? 1.05 : 0.52),
        toYUnits: nextTargetY,
        fromScale: INACTIVE_SCALE * 0.9,
        toScale: INACTIVE_SCALE,
        fromOpacity: 0,
        toOpacity: dimOp,
        animDurSec,
        fadeInSec: 0,
        fadeOutSec: 0,
      });
    }
  }

  return tracks;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Evaluates all active ScrollSlotTracks at an arbitrary playback timestamp (for 60fps WYSIWYG preview).
 */
export function evaluateScrollTracksAtTime(
  tracks: ScrollSlotTrack[],
  playbackSec: number
): EvaluatedSlot[] {
  const active: EvaluatedSlot[] = [];

  for (const tr of tracks) {
    if (playbackSec < tr.startSec || playbackSec >= tr.endSec) continue;

    const elapsed = playbackSec - tr.startSec;
    const rawT = tr.animDurSec > 0 ? Math.min(1, elapsed / tr.animDurSec) : 1;
    const eased = easeOutCubic(rawT);

    const slotOffset = tr.fromSlot + (tr.toSlot - tr.fromSlot) * eased;
    const yUnits = tr.fromYUnits + (tr.toYUnits - tr.fromYUnits) * eased;
    const scale = tr.fromScale + (tr.toScale - tr.fromScale) * eased;
    let opacity = tr.fromOpacity + (tr.toOpacity - tr.fromOpacity) * eased;

    if (tr.fadeInSec > 0 && elapsed < tr.fadeInSec) {
      opacity *= Math.max(0, elapsed / tr.fadeInSec);
    }
    const remaining = tr.endSec - playbackSec;
    if (tr.fadeOutSec > 0 && remaining < tr.fadeOutSec) {
      opacity *= Math.max(0, remaining / tr.fadeOutSec);
    }

    if (opacity <= 0.005) continue;

    active.push({
      key: tr.key,
      role: tr.role,
      cueIndex: tr.cueIndex,
      text: tr.text,
      slotOffset,
      yUnits,
      scale,
      opacity: Math.max(0, Math.min(1, opacity)),
    });
  }

  return active;
}
