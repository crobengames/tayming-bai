import { useCallback, useSyncExternalStore } from "react";
import type { LyricCue } from "../shared/types";
import { findActiveCueIndex } from "../shared/subtitles";

/**
 * Lightweight external store for high-frequency 60fps playback time updates.
 * Allows PreviewCanvas, WaveformSeekBar, and ExportRangeSlider's playhead to subscribe
 * directly via useSyncExternalStore without triggering re-renders of App, MediaPanel,
 * StylePanel, ExportPanel, or modals on every animation frame.
 */
export interface PlaybackTimeStore {
  getTime: () => number;
  setTime: (sec: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPlaybackTimeStore(initialSec = 0): PlaybackTimeStore {
  let current = initialSec;
  const listeners = new Set<() => void>();

  return {
    getTime: () => current,
    setTime: (sec: number) => {
      const next = Number.isFinite(sec) ? Math.max(0, sec) : 0;
      if (next === current) return;
      current = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function usePlaybackTime(store: PlaybackTimeStore): number {
  return useSyncExternalStore(store.subscribe, store.getTime, store.getTime);
}

/**
 * Subscribes only to the active cue index derived from playback time so CueEditor
 * re-renders only when the active line actually changes (~0.3 Hz) instead of 60fps.
 */
export function useActiveCueIndex(store: PlaybackTimeStore, shiftedCues: LyricCue[]): number {
  const getSnapshot = useCallback(
    () => findActiveCueIndex(shiftedCues, store.getTime()),
    [store, shiftedCues]
  );
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
