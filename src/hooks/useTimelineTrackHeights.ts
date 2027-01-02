import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "tayming-bai:timeline-tracks:v1";

export type ResizableTimelineTrackId = "cards" | "lyrics" | "background" | "audio";

export interface TimelineTrackHeights {
  cards: number;
  lyrics: number;
  /** Minimum height of the BG track; BG also uses flex-1 to absorb spare dock height. */
  background: number;
  audio: number;
}

export const DEFAULT_TIMELINE_TRACK_HEIGHTS: TimelineTrackHeights = {
  cards: 28,
  lyrics: 28,
  background: 40,
  audio: 28,
};

export const TIMELINE_TRACK_BOUNDS: Record<
  ResizableTimelineTrackId,
  { min: number; max: number }
> = {
  cards: { min: 24, max: 160 },
  lyrics: { min: 24, max: 160 },
  background: { min: 40, max: 240 },
  audio: { min: 24, max: 160 },
};

export function clampTrackHeight(track: ResizableTimelineTrackId, heightPx: number): number {
  const { min, max } = TIMELINE_TRACK_BOUNDS[track];
  if (!Number.isFinite(heightPx)) return DEFAULT_TIMELINE_TRACK_HEIGHTS[track];
  return Math.round(Math.max(min, Math.min(max, heightPx)));
}

/**
 * Computes updated track heights when dragging the divider below a given track.
 * - `cards`, `lyrics`, `audio`: resizes that track directly within its bounds.
 * - `background` (seam between BG and Audio):
 *   - Dragging down expands BG's minimum height directly from its rendered height.
 *   - Dragging up shrinks BG's min height first; once BG is flex-stretched above its min,
 *     continuing upward expands Audio so the seam tracks the pointer 1:1.
 */
export function computeTrackResizeUpdate(params: {
  track: ResizableTimelineTrackId;
  deltaY: number;
  startHeights: TimelineTrackHeights;
  startBgRenderedHeight: number;
  availableBgFlexHeight: number;
}): TimelineTrackHeights {
  const { track, deltaY, startHeights, startBgRenderedHeight, availableBgFlexHeight } = params;

  if (track !== "background") {
    return {
      ...startHeights,
      [track]: clampTrackHeight(track, startHeights[track] + deltaY),
    };
  }

  const desiredBg = startBgRenderedHeight + deltaY;
  if (deltaY >= 0) {
    return {
      ...startHeights,
      background: clampTrackHeight("background", desiredBg),
    };
  }

  // Dragging UP: first consume any excess min-height above available flex height,
  // then grow Audio to pull the BG/Audio seam upward smoothly.
  const clampedMinBg = clampTrackHeight("background", desiredBg);
  const bgFloor = Math.max(TIMELINE_TRACK_BOUNDS.background.min, clampedMinBg);
  if (desiredBg >= availableBgFlexHeight) {
    return {
      ...startHeights,
      background: bgFloor,
    };
  }

  const pullIntoAudio = Math.max(0, availableBgFlexHeight - Math.max(TIMELINE_TRACK_BOUNDS.background.min, desiredBg));
  const nextAudio = clampTrackHeight("audio", startHeights.audio + pullIntoAudio);
  return {
    ...startHeights,
    background: clampTrackHeight("background", Math.min(startHeights.background, bgFloor)),
    audio: nextAudio,
  };
}

function loadInitialTrackHeights(): TimelineTrackHeights {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TimelineTrackHeights>;
      return {
        cards: clampTrackHeight("cards", parsed.cards ?? DEFAULT_TIMELINE_TRACK_HEIGHTS.cards),
        lyrics: clampTrackHeight("lyrics", parsed.lyrics ?? DEFAULT_TIMELINE_TRACK_HEIGHTS.lyrics),
        background: clampTrackHeight(
          "background",
          parsed.background ?? DEFAULT_TIMELINE_TRACK_HEIGHTS.background
        ),
        audio: clampTrackHeight("audio", parsed.audio ?? DEFAULT_TIMELINE_TRACK_HEIGHTS.audio),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_TIMELINE_TRACK_HEIGHTS };
}

/**
 * Manages persisted per-track heights inside the NLE Timeline (Cards, Lyrics, BG, Audio).
 * BG defaults to flex-1 (absorbing bottom-dock stretching), while all 4 tracks are individually resizable.
 */
export function useTimelineTrackHeights() {
  const [heights, setHeights] = useState<TimelineTrackHeights>(() => loadInitialTrackHeights());
  const [resizingTrack, setResizingTrack] = useState<ResizableTimelineTrackId | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(heights));
    } catch {
      // Ignore storage errors
    }
  }, [heights]);

  const resetTrackHeight = useCallback((track: ResizableTimelineTrackId) => {
    setHeights((prev) => ({
      ...prev,
      [track]: DEFAULT_TIMELINE_TRACK_HEIGHTS[track],
    }));
  }, []);

  const resetAllTrackHeights = useCallback(() => {
    setHeights({ ...DEFAULT_TIMELINE_TRACK_HEIGHTS });
  }, []);

  return {
    heights,
    setHeights,
    resizingTrack,
    setResizingTrack,
    resetTrackHeight,
    resetAllTrackHeights,
  };
}
