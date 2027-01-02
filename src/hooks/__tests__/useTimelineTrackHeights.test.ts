import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMELINE_TRACK_HEIGHTS,
  TIMELINE_TRACK_BOUNDS,
  clampTrackHeight,
  computeTrackResizeUpdate,
} from "../useTimelineTrackHeights";

describe("useTimelineTrackHeights helpers", () => {
  it("defaults Cards, Lyrics, and Audio uniformly to 28px and BG min to 40px", () => {
    expect(DEFAULT_TIMELINE_TRACK_HEIGHTS.cards).toBe(28);
    expect(DEFAULT_TIMELINE_TRACK_HEIGHTS.lyrics).toBe(28);
    expect(DEFAULT_TIMELINE_TRACK_HEIGHTS.audio).toBe(28);
    expect(DEFAULT_TIMELINE_TRACK_HEIGHTS.background).toBe(40);
  });

  it("clamps per-track heights cleanly within bounds", () => {
    expect(clampTrackHeight("cards", 10)).toBe(TIMELINE_TRACK_BOUNDS.cards.min);
    expect(clampTrackHeight("lyrics", 999)).toBe(TIMELINE_TRACK_BOUNDS.lyrics.max);
    expect(clampTrackHeight("background", 12)).toBe(TIMELINE_TRACK_BOUNDS.background.min);
    expect(clampTrackHeight("audio", 72)).toBe(72);
  });

  it("resizes fixed tracks directly and lets BG seam drag both down (grow BG) and up (grow Audio)", () => {
    const start = { ...DEFAULT_TIMELINE_TRACK_HEIGHTS };

    const tallerLyrics = computeTrackResizeUpdate({
      track: "lyrics",
      deltaY: 30,
      startHeights: start,
      startBgRenderedHeight: 64,
      availableBgFlexHeight: 64,
    });
    expect(tallerLyrics.lyrics).toBe(58);
    expect(tallerLyrics.audio).toBe(28);

    // Dragging BG seam DOWN grows BG from its rendered height (64 -> 104)
    const tallerBg = computeTrackResizeUpdate({
      track: "background",
      deltaY: 40,
      startHeights: start,
      startBgRenderedHeight: 64,
      availableBgFlexHeight: 64,
    });
    expect(tallerBg.background).toBe(104);
    expect(tallerBg.audio).toBe(28);

    // Dragging BG seam UP from flex-stretched 84px pulls Audio taller (28 -> 52) while keeping BG >= 40
    const pullUpBg = computeTrackResizeUpdate({
      track: "background",
      deltaY: -24,
      startHeights: start,
      startBgRenderedHeight: 84,
      availableBgFlexHeight: 84,
    });
    expect(pullUpBg.audio).toBe(52);
    expect(pullUpBg.background).toBe(40);
  });
});
