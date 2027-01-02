import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_TITLE_CARD_CONFIG,
  addBackgroundClip,
  canSplitBackgroundClipAtTime,
  collectViewBgAssetIds,
  computeClipCrossfadeSec,
  createBackgroundClipFromConfig,
  evaluateBackgroundAtTime,
  findSplittableClipAtTime,
  hasTimelineGapOrMultipleClips,
  insertBackgroundClipsAtTime,
  moveResizeBackgroundClip,
  remapViewBgAssetIds,
  removeBackgroundClip,
  reorderBackgroundClips,
  rescaleBackgroundClipsToDuration,
  resolveBackgroundClips,
  setBackgroundClipDuration,
  splitBackgroundClipAtTime,
  syncBackgroundFromClips,
  type BackgroundConfig,
} from "../types.js";
import {
  isMasterTimeInAudioRange,
  masterTimeToSourceAudioTime,
  resolveExportTrimRange,
  resolveMasterTimeline,
  sourceAudioTimeToMasterTime,
} from "../exportTiming.js";
import {
  resolveEndCardTiming,
  resolveExportDeadAir,
  resolveTitleCardTiming,
} from "../titleCard.js";

describe("backgroundTimeline", () => {
  it("migrates legacy single-background config seamlessly into 1 full-length clip", () => {
    const legacy: BackgroundConfig = {
      ...DEFAULT_BACKGROUND_CONFIG,
      mode: "image",
      color: "#112233",
      imageAssetId: "img_legacy",
    };

    const clips = resolveBackgroundClips(legacy, 120);
    expect(clips).toHaveLength(1);
    expect(clips[0].id).toBe("bg_main");
    expect(clips[0].startSec).toBe(0);
    expect(clips[0].endSec).toBe(120);
    expect(clips[0].mode).toBe("image");
    expect(clips[0].imageAssetId).toBe("img_legacy");
    expect(clips[0].transitionOut).toBe("cut");
  });

  it("evaluates hard cuts and contiguous crossfades accurately", () => {
    const c1 = createBackgroundClipFromConfig(
      { color: "#111111" },
      0,
      10,
      { id: "c1", transitionOut: "crossfade", transitionOutMs: 1000 }
    );
    const c2 = createBackgroundClipFromConfig(
      { color: "#222222" },
      10,
      20,
      { id: "c2", transitionOut: "cut", transitionOutMs: 500 }
    );
    const clips = [c1, c2];

    expect(computeClipCrossfadeSec(c1, c2)).toBe(1);

    // Before fade window: 100% c1
    const early = evaluateBackgroundAtTime(clips, 5);
    expect(early?.primary.id).toBe("c1");
    expect(early?.secondary).toBeNull();
    expect(early?.blendAlpha).toBe(0);

    // Mid crossfade [9..10]: 50% c2 over c1
    const mid = evaluateBackgroundAtTime(clips, 9.5);
    expect(mid?.primary.id).toBe("c1");
    expect(mid?.secondary?.id).toBe("c2");
    expect(mid?.blendAlpha).toBeCloseTo(0.5, 3);

    // After seam: 100% c2
    const after = evaluateBackgroundAtTime(clips, 10.01);
    expect(after?.primary.id).toBe("c2");
    expect(after?.secondary).toBeNull();
    expect(after?.blendAlpha).toBe(0);
  });

  it("clamps crossfade duration to half the shorter neighboring clip", () => {
    const shortClip = createBackgroundClipFromConfig(undefined, 0, 1, {
      transitionOut: "crossfade",
      transitionOutMs: 2000,
    });
    const nextClip = createBackgroundClipFromConfig(undefined, 1, 10);
    expect(computeClipCrossfadeSec(shortClip, nextClip)).toBe(0.5);
  });

  it("splits, adds, removes, rolls seams, and reorders clips cleanly", () => {
    const base = resolveBackgroundClips(DEFAULT_BACKGROUND_CONFIG, 30);
    const { clips: split, newClipId } = splitBackgroundClipAtTime(base, base[0].id, 10);
    expect(split).toHaveLength(2);
    expect(newClipId).toBeTruthy();
    expect(split[0].endSec).toBe(10);
    expect(split[1].startSec).toBe(10);
    expect(split[1].endSec).toBe(30);

    // Add a 3rd clip at playhead 20s
    const { clips: three, addedClipId } = addBackgroundClip(
      split,
      { mode: "color", color: "#ff6600" },
      30,
      20
    );
    expect(three).toHaveLength(3);
    expect(three[2].id).toBe(addedClipId);
    expect(three[2].startSec).toBe(20);
    expect(three[2].endSec).toBe(30);

    // Rolling seam edit between clip 0 and clip 1
    const rolled = moveResizeBackgroundClip(three, three[0].id, 0, 12, 30, {
      rollNeighborEdge: "end",
    });
    expect(rolled[0].endSec).toBe(12);
    expect(rolled[1].startSec).toBe(12);

    // Reorder clip 2 to front (keeps its 10s duration, shifts neighbors contiguously)
    const reordered = reorderBackgroundClips(rolled, 2, 0);
    expect(reordered[0].id).toBe(addedClipId);
    expect(reordered[0].startSec).toBe(0);
    expect(reordered[0].endSec).toBe(10);
    expect(reordered[1].startSec).toBe(10);

    // Removing middle clip heals the gap cleanly
    const healed = removeBackgroundClip(reordered, reordered[1].id, 30);
    expect(healed).toHaveLength(2);
    expect(healed[0].endSec).toBe(healed[1].startSec);
  });

  it("proportionally rescales multi-BG clips to a different song duration without end gaps", () => {
    const clips = [
      createBackgroundClipFromConfig({ color: "#111111" }, 0, 30, { id: "a" }),
      createBackgroundClipFromConfig({ color: "#222222" }, 30, 90, { id: "b" }),
      createBackgroundClipFromConfig({ color: "#333333" }, 90, 120, { id: "c" }),
    ];

    const scaled = rescaleBackgroundClipsToDuration(clips, 240);
    expect(scaled[0].startSec).toBe(0);
    expect(scaled[0].endSec).toBe(60);
    expect(scaled[1].startSec).toBe(60);
    expect(scaled[1].endSec).toBe(180);
    expect(scaled[2].startSec).toBe(180);
    expect(scaled[2].endSec).toBe(240);
  });

  it("collects, remaps, and syncs clip 0 onto top-level BackgroundConfig", () => {
    const c1 = createBackgroundClipFromConfig(
      { mode: "image", imageAssetId: "old_1" },
      0,
      10,
      { id: "c1" }
    );
    const c2 = createBackgroundClipFromConfig(
      { mode: "image", imageAssetId: "old_2" },
      10,
      20,
      { id: "c2" }
    );
    const synced = syncBackgroundFromClips(DEFAULT_BACKGROUND_CONFIG, [c1, c2], 20);
    expect(synced.imageAssetId).toBe("old_1");
    expect(synced.clips).toHaveLength(2);
    expect(collectViewBgAssetIds(synced)).toEqual(["old_1", "old_2"]);

    const remapped = remapViewBgAssetIds(synced, { old_1: "new_1", old_2: "new_2" });
    expect(remapped.imageAssetId).toBe("new_1");
    expect(remapped.clips?.[0].imageAssetId).toBe("new_1");
    expect(remapped.clips?.[1].imageAssetId).toBe("new_2");
  });

  it("refuses to split at 0:00, clip edges, seams, or gaps and only splits strict interiors", () => {
    const c1 = createBackgroundClipFromConfig({ color: "#111111" }, 0, 10, { id: "c1" });
    const c2 = createBackgroundClipFromConfig({ color: "#222222" }, 10, 20, { id: "c2" });
    const clips = [c1, c2];

    expect(canSplitBackgroundClipAtTime(clips, 0)).toBe(false);
    expect(findSplittableClipAtTime(clips, 0)).toBeNull();
    expect(canSplitBackgroundClipAtTime(clips, 0.1)).toBe(false);
    expect(canSplitBackgroundClipAtTime(clips, 10)).toBe(false);
    expect(canSplitBackgroundClipAtTime(clips, 20)).toBe(false);
    expect(canSplitBackgroundClipAtTime(clips, 25)).toBe(false);

    expect(findSplittableClipAtTime(clips, 5)?.id).toBe("c1");
    expect(findSplittableClipAtTime(clips, 15)?.id).toBe("c2");
  });

  it("returns null (fallback color) past the final clip when BG ends before song duration", () => {
    const shortClip = createBackgroundClipFromConfig(
      { mode: "image", imageAssetId: "img_1", color: "#123456" },
      0,
      10,
      { id: "c1" }
    );
    expect(hasTimelineGapOrMultipleClips([shortClip], 30)).toBe(true);
    expect(hasTimelineGapOrMultipleClips([shortClip], 10)).toBe(false);

    // Inside [0, 10) -> renders image clip
    expect(evaluateBackgroundAtTime([shortClip], 5, 30)?.primary.id).toBe("c1");
    // Past 10s when song is 30s -> returns null so fallback solid color renders
    expect(evaluateBackgroundAtTime([shortClip], 10.05, 30)).toBeNull();
    expect(evaluateBackgroundAtTime([shortClip], 25, 30)).toBeNull();
    // When clip genuinely spans to end of 10s song, exact final frame still holds cleanly
    expect(evaluateBackgroundAtTime([shortClip], 10.0, 10)?.primary.id).toBe("c1");
  });

  it("inserts dropped images sequentially with untouched color fill and rolling duration edits", () => {
    const blank = resolveBackgroundClips(DEFAULT_BACKGROUND_CONFIG, 30);
    // Drop 2 images near 0:00 on untouched color clip -> fills 0..30s equally (0..15, 15..30)
    const dropped = insertBackgroundClipsAtTime(
      blank,
      [
        { mode: "image", imageVisible: true, imageAssetId: "a" },
        { mode: "image", imageVisible: true, imageAssetId: "b" },
      ],
      30,
      0.1
    );
    expect(dropped.clips).toHaveLength(2);
    expect(dropped.clips[0]).toMatchObject({ imageAssetId: "a", startSec: 0, endSec: 15 });
    expect(dropped.clips[1]).toMatchObject({ imageAssetId: "b", startSec: 15, endSec: 30 });

    // Drop 2 more images at 20s inside clip 2 -> splits remaining [20..30] into [20..25], [25..30]
    const droppedMid = insertBackgroundClipsAtTime(
      dropped.clips,
      [
        { mode: "image", imageVisible: true, imageAssetId: "c" },
        { mode: "image", imageVisible: true, imageAssetId: "d" },
      ],
      30,
      20
    );
    expect(droppedMid.clips).toHaveLength(4);
    expect(droppedMid.clips[1]).toMatchObject({ imageAssetId: "b", startSec: 15, endSec: 20 });
    expect(droppedMid.clips[2]).toMatchObject({ imageAssetId: "c", startSec: 20, endSec: 25 });
    expect(droppedMid.clips[3]).toMatchObject({ imageAssetId: "d", startSec: 25, endSec: 30 });

    // Fine duration edit on clip 0 rolls shared seam with clip 1
    const rolled = setBackgroundClipDuration(dropped.clips, dropped.clips[0].id, 12.5, 30);
    expect(rolled[0].endSec).toBe(12.5);
    expect(rolled[1].startSec).toBe(12.5);

    // Shortening the last clip trims its endSec so the remainder falls back to color
    const trimmedTail = setBackgroundClipDuration(rolled, rolled[1].id, 10, 30);
    expect(trimmedTail[1].startSec).toBe(12.5);
    expect(trimmedTail[1].endSec).toBe(22.5);
  });
});

describe("masterTimeline & custom card timing", () => {
  it("resolves Master Timeline bounds and maps Master <-> Source Audio time accurately", () => {
    const trimRange = resolveExportTrimRange({
      trimStartSec: 10,
      trimEndSec: 70,
      totalDurationSec: 120,
    });
    const deadAir = resolveExportDeadAir({
      shiftedCues: [],
      clipStartSec: 0,
      clipAudioDurationSec: trimRange.clipDurationSec,
      lyricsEnabled: true,
      audioStartSec: 4,
      masterDurationSec: 70,
    });

    expect(deadAir.introDeadAirSec).toBe(4);
    expect(deadAir.outroDeadAirSec).toBe(6);
    expect(deadAir.totalOutputSec).toBe(70);

    const bounds = resolveMasterTimeline({
      trimRange,
      introDeadAirSec: deadAir.introDeadAirSec,
      outroDeadAirSec: deadAir.outroDeadAirSec,
    });
    expect(bounds.audioStartSec).toBe(4);
    expect(bounds.audioEndSec).toBe(64);
    expect(bounds.masterDurationSec).toBe(70);

    expect(isMasterTimeInAudioRange(2, bounds)).toBe(false);
    expect(isMasterTimeInAudioRange(4, bounds)).toBe(true);
    expect(isMasterTimeInAudioRange(66, bounds)).toBe(false);

    // Master t = 14s => 10s into trimmed audio => source audio t = 20s
    expect(
      masterTimeToSourceAudioTime(14, {
        audioStartSec: bounds.audioStartSec,
        trimStartSec: bounds.trimRange.startSec,
      })
    ).toBe(20);
    expect(
      sourceAudioTimeToMasterTime(20, {
        audioStartSec: bounds.audioStartSec,
        trimStartSec: bounds.trimRange.startSec,
      })
    ).toBe(14);
  });

  it("supports custom timeline start/end windows on Title and End cards", () => {
    const titleTiming = resolveTitleCardTiming({
      config: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        enabled: true,
        behavior: "custom",
        customStartSec: 2,
        customEndSec: 7,
      },
      text: { title: "Song Title", subtext: "" },
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
    });
    expect(titleTiming.shouldRender).toBe(true);
    expect(titleTiming.startSec).toBe(2);
    expect(titleTiming.endSec).toBe(7);
    expect(titleTiming.durationSec).toBe(5);

    const endTiming = resolveEndCardTiming({
      config: {
        ...DEFAULT_END_CARD_CONFIG,
        enabled: true,
        behavior: "custom",
        customStartSec: 50,
        customEndSec: 58,
      },
      text: { title: "Thanks!", subtext: "" },
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
    });
    expect(endTiming.shouldRender).toBe(true);
    expect(endTiming.startSec).toBe(50);
    expect(endTiming.endSec).toBe(58);
    expect(endTiming.holdAtEndBoundary).toBe(false);
  });
});
