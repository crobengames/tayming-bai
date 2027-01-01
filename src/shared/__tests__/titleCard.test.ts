import { describe, expect, it } from "vitest";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_LAYER_ORDER,
  DEFAULT_TITLE_CARD_CONFIG,
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  type LyricCue,
} from "../types.js";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  TITLE_CARD_FALLBACK_DURATION_SEC,
  TITLE_CARD_LEAD_GAP_SEC,
  TITLE_CARD_ZOOM_MIN_SCALE,
} from "../titleCard.js";
import { computeTitleCardPositionPresets } from "../positionPresets.js";

const SAMPLE_CUES: LyricCue[] = [
  { id: "c1", startSec: 6.0, endSec: 9.0, text: "First lyric line" },
  { id: "c2", startSec: 10.0, endSec: 13.0, text: "Second lyric line" },
];

describe("titleCard & layerOrder normalization", () => {
  it("normalizes default title card config (disabled by default, auto + fade out)", () => {
    const cfg = normalizeTitleCardConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.behavior).toBe("auto");
    expect(cfg.minDurationSec).toBe(2.0);
    expect(cfg.skipIfIntroTooShort).toBe(true);
    expect(cfg.transitionEffect).toBe("fade");
    expect(cfg.animateIn).toBe(false);
  });

  it("clamps out-of-range title card values cleanly", () => {
    const cfg = normalizeTitleCardConfig({
      enabled: true,
      minDurationSec: 999,
      manualDurationSec: -5,
      transitionMs: 5000,
      titleFontSizePx: 500,
      subtextOpacity: 0.01,
    });
    expect(cfg.minDurationSec).toBe(15);
    expect(cfg.manualDurationSec).toBe(0.5);
    expect(cfg.transitionMs).toBe(2000);
    expect(cfg.titleFontSizePx).toBe(200);
    expect(cfg.subtextOpacity).toBe(0.2);
  });

  it("normalizes layerOrder with particles as midground and logo on top by default and deduplicates custom arrays", () => {
    expect(normalizeLayerOrder(undefined)).toEqual([...DEFAULT_LAYER_ORDER]);
    expect(DEFAULT_LAYER_ORDER).toEqual([
      "particles",
      "visualizer",
      "lyrics",
      "titleCard",
      "endCard",
      "logo",
    ]);
    // Legacy arrays missing "particles" receive it prepended at midground index 0
    expect(normalizeLayerOrder(["lyrics", "logo", "lyrics", "bogus"])).toEqual([
      "particles",
      "lyrics",
      "logo",
      "visualizer",
      "titleCard",
      "endCard",
    ]);
    expect(
      normalizeLayerOrder(["titleCard", "endCard", "lyrics", "particles", "visualizer", "logo"])
    ).toEqual(["titleCard", "endCard", "lyrics", "particles", "visualizer", "logo"]);
  });

  it("normalizes default end card config (disabled by default, auto + fade in, hold at end)", () => {
    const cfg = normalizeEndCardConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.behavior).toBe("auto");
    expect(cfg.minDurationSec).toBe(2.0);
    expect(cfg.skipIfOutroTooShort).toBe(true);
    expect(cfg.transitionEffect).toBe("fade");
    expect(cfg.animateOut).toBe(false);
  });

  it("normalizes titleCardText safely", () => {
    expect(normalizeTitleCardText(undefined)).toEqual({ title: "", subtext: "" });
    expect(normalizeTitleCardText({ title: "Song", subtext: "Artist" })).toEqual({
      title: "Song",
      subtext: "Artist",
    });
  });
});

describe("resolveTitleCardTiming", () => {
  const enabledCfg = { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true };
  const sampleText = { title: "Ikaw Gihapon", subtext: "Croben" };

  it("auto-syncs before the first lyric cue with lead gap and zero overlap", () => {
    const timing = resolveTitleCardTiming({
      config: enabledCfg,
      text: sampleText,
      shiftedCues: SAMPLE_CUES,
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
    });
    expect(timing.shouldRender).toBe(true);
    expect(timing.skipped).toBe(false);
    expect(timing.overlapsLyrics).toBe(false);
    expect(timing.startSec).toBe(0);
    expect(timing.endSec).toBeCloseTo(6.0 - TITLE_CARD_LEAD_GAP_SEC, 2);
    expect(timing.enterSec).toBe(0);
    expect(timing.exitSec).toBeCloseTo(0.5, 2);
  });

  it("skips rendering in Auto mode when intro is shorter than minDurationSec and skipIfIntroTooShort is true", () => {
    const timing = resolveTitleCardTiming({
      config: { ...enabledCfg, minDurationSec: 2.0, skipIfIntroTooShort: true },
      text: sampleText,
      shiftedCues: [{ id: "c1", startSec: 1.5, endSec: 4.0, text: "Immediate lyric" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(timing.shouldRender).toBe(false);
    expect(timing.skipped).toBe(true);
    expect(timing.skipReason).toBe("intro-too-short");
  });

  it("renders for minDurationSec with an overlap warning when skipIfIntroTooShort is false", () => {
    const timing = resolveTitleCardTiming({
      config: { ...enabledCfg, minDurationSec: 2.5, skipIfIntroTooShort: false },
      text: sampleText,
      shiftedCues: [{ id: "c1", startSec: 1.0, endSec: 4.0, text: "Immediate lyric" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(timing.shouldRender).toBe(true);
    expect(timing.skipped).toBe(false);
    expect(timing.durationSec).toBe(2.5);
    expect(timing.overlapsLyrics).toBe(true);
  });

  it("falls back to 4s when Auto mode has no cues or lyrics are hidden", () => {
    const timingNoCues = resolveTitleCardTiming({
      config: enabledCfg,
      text: sampleText,
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(timingNoCues.shouldRender).toBe(true);
    expect(timingNoCues.durationSec).toBe(TITLE_CARD_FALLBACK_DURATION_SEC);

    const timingHiddenLyrics = resolveTitleCardTiming({
      config: enabledCfg,
      text: sampleText,
      shiftedCues: [{ id: "c1", startSec: 0.2, endSec: 3.0, text: "Hidden" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: false,
    });
    expect(timingHiddenLyrics.shouldRender).toBe(true);
    expect(timingHiddenLyrics.durationSec).toBe(TITLE_CARD_FALLBACK_DURATION_SEC);
  });

  it("anchors cleanly to trimmed clip start", () => {
    const timing = resolveTitleCardTiming({
      config: enabledCfg,
      text: sampleText,
      shiftedCues: [
        { id: "c1", startSec: 2.0, endSec: 5.0, text: "Before trim" },
        { id: "c2", startSec: 15.0, endSec: 18.0, text: "First inside trim" },
      ],
      clipStartSec: 10,
      clipDurationSec: 20,
      lyricsEnabled: true,
    });
    expect(timing.shouldRender).toBe(true);
    expect(timing.startSec).toBe(10);
    expect(timing.firstCueRelSec).toBe(5);
    expect(timing.endSec).toBeCloseTo(14.65, 2);
  });

  it("supports Manual mode with overlap detection and Always mode with Y-proximity warning", () => {
    const manual = resolveTitleCardTiming({
      config: { ...enabledCfg, behavior: "manual", manualDurationSec: 8.0 },
      text: sampleText,
      shiftedCues: SAMPLE_CUES,
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
    });
    expect(manual.shouldRender).toBe(true);
    expect(manual.durationSec).toBe(8.0);
    expect(manual.overlapsLyrics).toBe(true);

    const alwaysNear = resolveTitleCardTiming({
      config: { ...enabledCfg, behavior: "always", y: 0.5 },
      text: sampleText,
      shiftedCues: SAMPLE_CUES,
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
      lyricsStyleY: 0.52,
    });
    expect(alwaysNear.shouldRender).toBe(true);
    expect(alwaysNear.durationSec).toBe(60);
    expect(alwaysNear.exitSec).toBe(0);
    expect(alwaysNear.overlapsLyrics).toBe(true);

    const alwaysClear = resolveTitleCardTiming({
      config: { ...enabledCfg, behavior: "always", y: 0.14 },
      text: sampleText,
      shiftedCues: SAMPLE_CUES,
      clipStartSec: 0,
      clipDurationSec: 60,
      lyricsEnabled: true,
      lyricsStyleY: 0.55,
    });
    expect(alwaysClear.overlapsLyrics).toBe(false);
  });
});

describe("evaluateTitleCardAtTime & layout", () => {
  const baseCfg = {
    ...DEFAULT_TITLE_CARD_CONFIG,
    enabled: true,
    behavior: "manual" as const,
    manualDurationSec: 4.0,
    transitionMs: 500,
    animateIn: false,
  };
  const text = { title: "Ikaw Gihapon", subtext: "Acoustic Version" };

  it("stays fully opaque at t=0 and fades out during the last 0.5s by default", () => {
    const timing = resolveTitleCardTiming({
      config: baseCfg,
      text,
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 20,
      lyricsEnabled: false,
    });
    const atStart = evaluateTitleCardAtTime({
      timing,
      config: baseCfg,
      playbackSec: 0,
      titleFontSizePx: 64,
    });
    expect(atStart.visible).toBe(true);
    expect(atStart.opacity).toBe(1);

    const midExit = evaluateTitleCardAtTime({
      timing,
      config: baseCfg,
      playbackSec: 3.75,
      titleFontSizePx: 64,
    });
    expect(midExit.visible).toBe(true);
    expect(midExit.opacity).toBeCloseTo(0.5, 2);

    const afterEnd = evaluateTitleCardAtTime({
      timing,
      config: baseCfg,
      playbackSec: 4.0,
      titleFontSizePx: 64,
    });
    expect(afterEnd.visible).toBe(false);
  });

  it("animates slide-up, slide-down, and zoom transforms cleanly", () => {
    const zoomCfg = { ...baseCfg, transitionEffect: "zoom" as const, animateIn: true };
    const timing = resolveTitleCardTiming({
      config: zoomCfg,
      text,
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 20,
      lyricsEnabled: false,
    });
    const enterMid = evaluateTitleCardAtTime({
      timing,
      config: zoomCfg,
      playbackSec: 0.25,
      titleFontSizePx: 64,
    });
    expect(enterMid.opacity).toBeCloseTo(0.5, 2);
    expect(enterMid.scale).toBeCloseTo((TITLE_CARD_ZOOM_MIN_SCALE + 1) / 2, 2);

    const slideUpCfg = { ...baseCfg, transitionEffect: "slide-up" as const, animateIn: false };
    const slideMidExit = evaluateTitleCardAtTime({
      timing: resolveTitleCardTiming({
        config: slideUpCfg,
        text,
        shiftedCues: [],
        clipStartSec: 0,
        clipDurationSec: 20,
        lyricsEnabled: false,
      }),
      config: slideUpCfg,
      playbackSec: 3.75,
      titleFontSizePx: 64,
    });
    expect(slideMidExit.translateYPx).toBeLessThan(0);
  });

  it("centers main title above subtext with exact gap and computes 9:16 safe presets", () => {
    const layout = computeTitleCardLayout({
      text,
      config: baseCfg,
      width: 1920,
      height: 1080,
    });
    expect(layout.titleLines).toHaveLength(1);
    expect(layout.subtextLines).toHaveLength(1);
    expect(layout.titleCenterOffsetPx).toBeLessThan(0);
    expect(layout.subtextCenterOffsetPx).toBeGreaterThan(0);
    expect(layout.gapPx).toBe(baseCfg.subtextGapPx);

    const presets916 = computeTitleCardPositionPresets({
      aspectRatio: "9:16",
      titleFontSizePx: 64,
      subtextFontSizePx: 34,
      subtextGapPx: 14,
    });
    expect(presets916.some((p) => p.id === "safe-top")).toBe(true);
    expect(presets916.some((p) => p.id === "safe-bottom")).toBe(true);
  });
});

describe("resolveEndCardTiming", () => {
  const enabledEnd = { ...DEFAULT_END_CARD_CONFIG, enabled: true };
  const outroText = { title: "Thanks for watching!", subtext: "Like & Subscribe" };

  it("auto-syncs after the last lyric cue with lead gap and holds through clip end", () => {
    const timing = resolveEndCardTiming({
      config: enabledEnd,
      text: outroText,
      shiftedCues: [
        { id: "c1", startSec: 4.0, endSec: 8.0, text: "Line 1" },
        { id: "c2", startSec: 10.0, endSec: 20.0, text: "Final line" },
      ],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(timing.shouldRender).toBe(true);
    expect(timing.skipped).toBe(false);
    expect(timing.overlapsLyrics).toBe(false);
    expect(timing.startSec).toBeCloseTo(20 + TITLE_CARD_LEAD_GAP_SEC, 2);
    expect(timing.endSec).toBe(30);
    expect(timing.enterSec).toBeCloseTo(0.5, 2);
    expect(timing.exitSec).toBe(0);
    expect(timing.holdAtEndBoundary).toBe(true);

    // Strictly hidden before startSec, visible and held at exact endSec
    const before = evaluateTitleCardAtTime({
      timing,
      config: enabledEnd,
      playbackSec: 15,
      titleFontSizePx: 64,
    });
    expect(before.visible).toBe(false);

    const atExactEnd = evaluateTitleCardAtTime({
      timing,
      config: enabledEnd,
      playbackSec: 30,
      titleFontSizePx: 64,
    });
    expect(atExactEnd.visible).toBe(true);
    expect(atExactEnd.opacity).toBe(1);
  });

  it("skips when outro is shorter than minDurationSec and warns on overlap when skip is disabled", () => {
    const skipped = resolveEndCardTiming({
      config: { ...enabledEnd, minDurationSec: 2.0, skipIfOutroTooShort: true },
      text: outroText,
      shiftedCues: [{ id: "c1", startSec: 20.0, endSec: 28.5, text: "Late final lyric" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(skipped.shouldRender).toBe(false);
    expect(skipped.skipped).toBe(true);
    expect(skipped.skipReason).toBe("outro-too-short");

    const forced = resolveEndCardTiming({
      config: { ...enabledEnd, minDurationSec: 2.5, skipIfOutroTooShort: false },
      text: outroText,
      shiftedCues: [{ id: "c1", startSec: 20.0, endSec: 28.5, text: "Late final lyric" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(forced.shouldRender).toBe(true);
    expect(forced.startSec).toBe(27.5);
    expect(forced.endSec).toBe(30);
    expect(forced.overlapsLyrics).toBe(true);
  });

  it("supports no-lyrics 4s fallback, trimmed clips, and Manual last-N-seconds mode", () => {
    const fallback = resolveEndCardTiming({
      config: enabledEnd,
      text: outroText,
      shiftedCues: [],
      clipStartSec: 0,
      clipDurationSec: 25,
      lyricsEnabled: true,
    });
    expect(fallback.startSec).toBe(21);
    expect(fallback.endSec).toBe(25);

    const trimmed = resolveEndCardTiming({
      config: enabledEnd,
      text: outroText,
      shiftedCues: [
        { id: "c1", startSec: 12, endSec: 24, text: "In trim" },
        { id: "c2", startSec: 35, endSec: 40, text: "Outside trim" },
      ],
      clipStartSec: 10,
      clipDurationSec: 20,
      lyricsEnabled: true,
    });
    expect(trimmed.startSec).toBeCloseTo(24.35, 2);
    expect(trimmed.endSec).toBe(30);

    const manual = resolveEndCardTiming({
      config: { ...enabledEnd, behavior: "manual", manualDurationSec: 6.0, animateOut: true },
      text: outroText,
      shiftedCues: [{ id: "c1", startSec: 10, endSec: 26, text: "Last cue" }],
      clipStartSec: 0,
      clipDurationSec: 30,
      lyricsEnabled: true,
    });
    expect(manual.startSec).toBe(24);
    expect(manual.endSec).toBe(30);
    expect(manual.overlapsLyrics).toBe(true);
    expect(manual.exitSec).toBeCloseTo(0.5, 2);
    expect(manual.holdAtEndBoundary).toBe(false);
  });
});

describe("multi-subtext layout, sizing & independent effects", () => {
  it("lays out main title plus multiple subtexts with independent sizes, negative overlap gaps, and effects", () => {
    const cfg = normalizeTitleCardConfig({
      enabled: true,
      titleFontSizePx: 96,
      transitionEffect: "typewriter",
      subtextStyles: [
        {
          id: "sub_by",
          fontSizePx: 42,
          bold: true,
          color: "#111111",
          colorMode: "solid",
          gradientColors: ["#3771c8", "#ff6600"],
          gradientDirection: "horizontal",
          opacity: 1,
          gapPx: 12,
          letterSpacingPx: 2,
          lineHeightMult: 1.15,
          transitionMode: "match-title",
          transitionEffect: "fade",
          transitionMs: 500,
          transitionOptions: { unit: "char", showCursor: false, reverseExit: false, enterDelayMs: 0 },
          idleMode: "match-title",
          idleEffect: { effect: "none", intensity: 0.5, speed: 1, scope: "char", seed: 1 },
          charBgMode: "match-title",
          charBackground: {
            enabled: false,
            source: "builtin",
            builtInPresets: ["paper-tile"],
            tintColor: "#f2d21b",
            imageAssetIds: [],
            targetMode: "char",
            customSegments: [],
            assignmentMode: "randomize",
            fitMode: "stretch",
            paddingX: 10,
            paddingY: 8,
            jitterRotationDeg: 4,
            jitterOffsetPx: 4,
            scaleVariance: 0.08,
            opacity: 0.96,
            seed: 42,
          },
        },
        {
          id: "sub_artist",
          fontSizePx: 96, // Same size as main title!
          bold: true,
          color: "#111111",
          colorMode: "solid",
          gradientColors: ["#3771c8", "#ff6600"],
          gradientDirection: "horizontal",
          opacity: 1,
          gapPx: -10, // Tight overlapping collage row
          letterSpacingPx: 4,
          lineHeightMult: 1.1,
          transitionMode: "custom",
          transitionEffect: "char-pop",
          transitionMs: 700,
          transitionOptions: { unit: "char", showCursor: false, reverseExit: false, enterDelayMs: 400 },
          idleMode: "custom",
          idleEffect: { effect: "zine-wobble", intensity: 0.7, speed: 1, scope: "char", seed: 99 },
          charBgMode: "custom",
          charBackground: {
            enabled: true,
            source: "builtin",
            builtInPresets: ["paper-tile"],
            tintColor: "#f2d21b",
            imageAssetIds: [],
            targetMode: "char",
            customSegments: [],
            assignmentMode: "randomize",
            fitMode: "stretch",
            paddingX: 12,
            paddingY: 10,
            jitterRotationDeg: 6,
            jitterOffsetPx: 5,
            scaleVariance: 0.1,
            opacity: 1,
            seed: 77,
          },
        },
      ],
    });

    const multiText = normalizeTitleCardText({
      title: "Mama",
      subtext: "by",
      subtexts: [
        { id: "sub_by", text: "by" },
        { id: "sub_artist", text: "Mantequilla" },
      ],
    });

    const layout = computeTitleCardLayout({
      text: multiText,
      config: cfg,
      width: 1920,
      height: 1080,
    });

    expect(layout.blocks).toHaveLength(3);
    expect(layout.blocks[0].role).toBe("title");
    expect(layout.blocks[1].fontSizePx).toBe(42);
    expect(layout.blocks[1].transitionEffect).toBe("typewriter"); // matched title
    expect(layout.blocks[2].fontSizePx).toBe(96); // same size as title
    expect(layout.blocks[2].gapAbovePx).toBe(-10);
    expect(layout.blocks[2].transitionEffect).toBe("char-pop"); // custom override
    expect(layout.blocks[2].transitionOptions.enterDelayMs).toBe(400);
    expect(layout.blocks[2].idleEffect.effect).toBe("zine-wobble");
    expect(layout.blocks[2].charBackground.enabled).toBe(true);
    expect(layout.blocks[2].centerOffsetPx).toBeGreaterThan(layout.blocks[1].centerOffsetPx);
  });
});
