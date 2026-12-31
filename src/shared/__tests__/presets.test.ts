import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
  DEFAULT_VISUALIZER_CONFIG,
  type LoadedPresetResponse,
  type MediaAsset,
  type PresetData,
} from "../types.js";
import { createInitialAspectViewsSnapshot } from "../aspectViews.js";
import {
  BUILTIN_PRESETS,
  DEFAULT_PRESET_APPLY_OPTIONS,
  applyPresetToState,
  buildPresetSummary,
  getBuiltInPresetById,
  isBuiltInPresetId,
} from "../presets.js";

function makeAsset(id: string, kind: "image" | "logo", name: string): MediaAsset {
  return {
    id,
    originalName: name,
    mimeType: "image/png",
    sizeBytes: 1234,
    kind,
    url: `/api/media/${id}`,
    width: 1920,
    height: 1080,
  };
}

function makeCustomLoadedPreset(params?: {
  bgAsset16?: MediaAsset | null;
  logoAsset16?: MediaAsset | null;
  bgAsset9?: MediaAsset | null;
  logoAsset9?: MediaAsset | null;
}): LoadedPresetResponse {
  const preset: PresetData = {
    id: "preset_custom1",
    name: "My Channel Style",
    builtIn: false,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-02T00:00:00.000Z",
    resolution: "720p",
    aspectRatio: "9:16",
    views: {
      "16:9": {
        customized: true,
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: params?.bgAsset16 ? "image" : "color",
          color: "#112233",
          fit: "blur-fill",
          overlayMode: "vignette",
          overlayOpacity: 0.5,
        },
        logo: {
          ...DEFAULT_LOGO_CONFIG,
          enabled: true,
          x: 0.1,
          y: 0.15,
          widthPct: 0.16,
          opacity: 0.85,
        },
        style: {
          ...DEFAULT_LYRICS_STYLE,
          enabled: false,
          displayMode: "single",
          fontSizePx: 64,
          textColor: "#ffdd00",
        },
        visualizer: {
          ...DEFAULT_VISUALIZER_CONFIG,
          enabled: false,
          style: "wave",
        },
        media: {
          ...(params?.bgAsset16
            ? {
                backgroundImage: {
                  fileName: "background_16x9.png",
                  originalName: params.bgAsset16.originalName,
                  mimeType: "image/png",
                  sizeBytes: 1234,
                },
              }
            : {}),
          ...(params?.logoAsset16
            ? {
                logoImage: {
                  fileName: "logo_16x9.png",
                  originalName: params.logoAsset16.originalName,
                  mimeType: "image/png",
                  sizeBytes: 1234,
                },
              }
            : {}),
        },
      },
      "9:16": {
        customized: true,
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: params?.bgAsset9 ? "image" : "color",
          color: "#221133",
          fit: "contain",
          effect: "sepia",
          effectIntensity: 0.8,
        },
        logo: {
          ...DEFAULT_LOGO_CONFIG,
          enabled: true,
          x: 0.5,
          y: 0.2,
          widthPct: 0.22,
          opacity: 0.95,
        },
        style: {
          ...DEFAULT_LYRICS_STYLE,
          enabled: true,
          displayMode: "current-next",
          fontSizePx: 46,
          transitionEffect: "scroll",
        },
        visualizer: {
          ...DEFAULT_VISUALIZER_CONFIG,
          enabled: true,
          style: "line",
          y: 0.68,
        },
        media: {
          ...(params?.bgAsset9
            ? {
                backgroundImage: {
                  fileName: "background_9x16.png",
                  originalName: params.bgAsset9.originalName,
                  mimeType: "image/png",
                  sizeBytes: 1234,
                },
              }
            : {}),
          ...(params?.logoAsset9
            ? {
                logoImage: {
                  fileName: "logo_9x16.png",
                  originalName: params.logoAsset9.originalName,
                  mimeType: "image/png",
                  sizeBytes: 1234,
                },
              }
            : {}),
        },
      },
      "1:1": {
        customized: false,
        background: { ...DEFAULT_BACKGROUND_CONFIG, color: "#112233" },
        logo: { ...DEFAULT_LOGO_CONFIG },
        style: { ...DEFAULT_LYRICS_STYLE },
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG },
      },
    },
  };

  return {
    preset,
    viewAssets: {
      "16:9": { bgAsset: params?.bgAsset16 ?? null, logoAsset: params?.logoAsset16 ?? null },
      "9:16": { bgAsset: params?.bgAsset9 ?? null, logoAsset: params?.logoAsset9 ?? null },
      "1:1": { bgAsset: null, logoAsset: null },
    },
  };
}

describe("presets shared module", () => {
  it("provides 5 valid built-in starter presets including PH Videoke Classic", () => {
    expect(BUILTIN_PRESETS).toHaveLength(5);
    for (const preset of BUILTIN_PRESETS) {
      expect(isBuiltInPresetId(preset.id)).toBe(true);
      expect(preset.builtIn).toBe(true);
      expect(getBuiltInPresetById(preset.id)).toBeDefined();
      const summary = buildPresetSummary(preset, preset.id);
      expect(summary.isDefault).toBe(true);
      expect(summary.builtIn).toBe(true);
      expect(summary.hasBackgroundImage).toBe(false);
      expect(summary.hasLogoImage).toBe(false);
    }
    expect(isBuiltInPresetId("preset_abc123")).toBe(false);

    const brandDefault = getBuiltInPresetById("builtin:brand-default")!;
    expect(brandDefault.views["16:9"].visualizer.style).toBe("led-bars");
    expect(brandDefault.views["16:9"].visualizer.detailMode).toBe("detailed");
    expect(brandDefault.views["9:16"].visualizer.style).toBe("led-bars");
    expect(brandDefault.views["9:16"].visualizer.detailMode).toBe("detailed");
    expect(brandDefault.views["16:9"].style.karaokeEnabled).toBe(false);

    const phVideoke = getBuiltInPresetById("builtin:ph-videoke")!;
    expect(phVideoke.views["16:9"].style.displayMode).toBe("videoke-2line");
    expect(phVideoke.views["16:9"].style.karaokeEnabled).toBe(true);
    expect(phVideoke.views["16:9"].style.karaokeMode).toBe("wipe");
    expect(phVideoke.views["16:9"].style.karaokeUnit).toBe("syllable");
    expect(phVideoke.views["16:9"].style.karaokeCountdownEnabled).toBe(true);

    expect(DEFAULT_LYRICS_STYLE.transitionEffect).toBe("scroll");
    for (const preset of BUILTIN_PRESETS) {
      expect(preset.views["16:9"].style.transitionEffect).toBe("scroll");
      expect(preset.views["9:16"].style.transitionEffect).toBe("scroll");
      expect(preset.views["1:1"].style.transitionEffect).toBe("scroll");
    }
  });

  it("applies all views, resolution, aspect ratio, and bundled images while preserving song metadata", () => {
    const presetBg = makeAsset("pbg1", "image", "studio-bg.png");
    const presetLogo = makeAsset("plogo1", "logo", "channel-logo.png");
    const loaded = makeCustomLoadedPreset({ bgAsset16: presetBg, logoAsset16: presetLogo });

    const current = {
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        resolution: "1080p" as const,
        aspectRatio: "16:9" as const,
        outputName: "Ikaw Gihapon",
        artist: "Croben",
        title: "Ikaw Gihapon",
        year: "2026",
        offsetMs: 250,
        trimStartSec: 12,
        trimEndSec: 55,
      },
      views: createInitialAspectViewsSnapshot(),
    };

    const next = applyPresetToState(current, loaded, DEFAULT_PRESET_APPLY_OPTIONS);

    // Resolution & aspect ratio updated
    expect(next.exportConfig.resolution).toBe("720p");
    expect(next.exportConfig.aspectRatio).toBe("9:16");

    // Song-specific fields untouched
    expect(next.exportConfig.outputName).toBe("Ikaw Gihapon");
    expect(next.exportConfig.artist).toBe("Croben");
    expect(next.exportConfig.title).toBe("Ikaw Gihapon");
    expect(next.exportConfig.year).toBe("2026");
    expect(next.exportConfig.offsetMs).toBe(250);
    expect(next.exportConfig.trimStartSec).toBe(12);
    expect(next.exportConfig.trimEndSec).toBe(55);

    // 16:9 view adopted bundled assets & settings
    expect(next.views["16:9"].customized).toBe(true);
    expect(next.views["16:9"].bgAsset?.id).toBe("pbg1");
    expect(next.views["16:9"].background.imageAssetId).toBe("pbg1");
    expect(next.views["16:9"].background.mode).toBe("image");
    expect(next.views["16:9"].logoAsset?.id).toBe("plogo1");
    expect(next.views["16:9"].logo.enabled).toBe(true);
    expect(next.views["16:9"].style.enabled).toBe(false);
    expect(next.views["16:9"].visualizer.enabled).toBe(false);

    // 9:16 view adopted its own customized settings
    expect(next.views["9:16"].customized).toBe(true);
    expect(next.views["9:16"].style.displayMode).toBe("current-next");
    expect(next.views["9:16"].style.transitionEffect).toBe("scroll");
    expect(next.views["9:16"].visualizer.style).toBe("line");
    expect(next.views["9:16"].background.effect).toBe("sepia");
  });

  it("supports current-view-only scope without switching aspect ratio or touching other customized views", () => {
    const loaded = makeCustomLoadedPreset();
    const views = createInitialAspectViewsSnapshot();
    views["9:16"] = {
      ...views["9:16"],
      customized: true,
      style: { ...views["9:16"].style, fontSizePx: 88 },
    };

    const current = {
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, resolution: "1080p" as const, aspectRatio: "16:9" as const },
      views,
    };

    const next = applyPresetToState(current, loaded, {
      ...DEFAULT_PRESET_APPLY_OPTIONS,
      scope: "current",
    });

    // Stays on 16:9, updates resolution
    expect(next.exportConfig.aspectRatio).toBe("16:9");
    expect(next.exportConfig.resolution).toBe("720p");

    // 16:9 updated from preset's 16:9 view
    expect(next.views["16:9"].style.fontSizePx).toBe(64);
    expect(next.views["16:9"].background.color).toBe("#112233");

    // Already-customized 9:16 view remained completely untouched
    expect(next.views["9:16"].style.fontSizePx).toBe(88);
  });

  it("preserves current song images when applyBundledImages is false or preset has no bundled images", () => {
    const songCover = makeAsset("song_bg", "image", "album-cover.jpg");
    const myLogo = makeAsset("my_logo", "logo", "my-logo.png");
    const presetBg = makeAsset("preset_bg", "image", "preset-wall.png");
    const presetLogo = makeAsset("preset_logo", "logo", "preset-logo.png");

    const views = createInitialAspectViewsSnapshot();
    views["16:9"] = {
      ...views["16:9"],
      customized: true,
      bgAsset: songCover,
      logoAsset: myLogo,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image", imageAssetId: songCover.id },
      logo: { ...DEFAULT_LOGO_CONFIG, enabled: true, assetId: myLogo.id },
    };

    const current = {
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "16:9" as const },
      views,
    };

    // Case 1: Preset has bundled images, but applyBundledImages = false
    const withBundled = makeCustomLoadedPreset({ bgAsset16: presetBg, logoAsset16: presetLogo });
    const kept = applyPresetToState(current, withBundled, {
      ...DEFAULT_PRESET_APPLY_OPTIONS,
      applyBundledImages: false,
    });
    expect(kept.views["16:9"].bgAsset?.id).toBe("song_bg");
    expect(kept.views["16:9"].background.imageAssetId).toBe("song_bg");
    expect(kept.views["16:9"].background.mode).toBe("image");
    expect(kept.views["16:9"].background.fit).toBe("blur-fill");
    expect(kept.views["16:9"].background.overlayMode).toBe("vignette");
    expect(kept.views["16:9"].logoAsset?.id).toBe("my_logo");
    expect(kept.views["16:9"].logo.x).toBe(0.1);
    expect(kept.views["16:9"].logo.enabled).toBe(true);

    // Case 2: Built-in preset (no bundled images) preserves existing song cover & logo while styling them
    const reelsBuiltIn = getBuiltInPresetById("builtin:reels-safe")!;
    const styled = applyPresetToState(
      current,
      {
        preset: reelsBuiltIn,
        viewAssets: {
          "16:9": { bgAsset: null, logoAsset: null },
          "9:16": { bgAsset: null, logoAsset: null },
          "1:1": { bgAsset: null, logoAsset: null },
        },
      },
      DEFAULT_PRESET_APPLY_OPTIONS
    );
    expect(styled.views["16:9"].bgAsset?.id).toBe("song_bg");
    expect(styled.views["16:9"].background.mode).toBe("image");
    expect(styled.views["16:9"].background.overlayMode).toBe("vignette");
    expect(styled.views["16:9"].logoAsset?.id).toBe("my_logo");
    expect(styled.views["16:9"].logo.enabled).toBe(true);
  });

  it("supports selective section toggles (e.g., Lyrics & Visualizer only)", () => {
    const loaded = makeCustomLoadedPreset();
    const views = createInitialAspectViewsSnapshot();
    views["16:9"] = {
      ...views["16:9"],
      customized: true,
      background: { ...DEFAULT_BACKGROUND_CONFIG, color: "#abcdef" },
      logo: { ...DEFAULT_LOGO_CONFIG, x: 0.77 },
    };

    const current = {
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, resolution: "1080p" as const, aspectRatio: "16:9" as const },
      views,
    };

    const next = applyPresetToState(current, loaded, {
      scope: "all",
      applyResolution: false,
      applyLyrics: true,
      applyVisualizer: true,
      applyLogo: false,
      applyBackground: false,
      applyBundledImages: true,
    });

    expect(next.exportConfig.resolution).toBe("1080p");
    expect(next.exportConfig.aspectRatio).toBe("16:9");
    expect(next.views["16:9"].background.color).toBe("#abcdef");
    expect(next.views["16:9"].logo.x).toBe(0.77);
    expect(next.views["16:9"].style.fontSizePx).toBe(64);
    expect(next.views["16:9"].visualizer.style).toBe("wave");
  });

  it("applies Title Card, End Card styling + reusable End Card text, and layerOrder while honoring toggles", () => {
    const loaded = makeCustomLoadedPreset();
    loaded.preset.endCardText = { title: "Thanks for watching!", subtext: "@MyChannel" };
    loaded.preset.views["16:9"].titleCard = {
      ...DEFAULT_TITLE_CARD_CONFIG,
      enabled: true,
      transitionEffect: "zoom",
      titleFontSizePx: 76,
    };
    loaded.preset.views["16:9"].endCard = {
      ...DEFAULT_END_CARD_CONFIG,
      enabled: true,
      transitionEffect: "slide-up",
      manualDurationSec: 5,
    };
    loaded.preset.views["16:9"].layerOrder = [
      "visualizer",
      "lyrics",
      "titleCard",
      "endCard",
      "logo",
    ];

    const summary = buildPresetSummary(loaded.preset, null);
    expect(summary.titleCardEnabled).toBe(false); // active ratio is 9:16 where titleCard is default off
    expect(summary.endCardEnabled).toBe(false);

    const current = {
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "16:9" as const },
      views: createInitialAspectViewsSnapshot(),
      endCardText: { title: "Existing Outro", subtext: "" },
    };

    const applied = applyPresetToState(current, loaded, {
      ...DEFAULT_PRESET_APPLY_OPTIONS,
      scope: "current",
    });
    expect(applied.views["16:9"].titleCard.enabled).toBe(true);
    expect(applied.views["16:9"].titleCard.transitionEffect).toBe("zoom");
    expect(applied.views["16:9"].titleCard.titleFontSizePx).toBe(76);
    expect(applied.views["16:9"].endCard.enabled).toBe(true);
    expect(applied.views["16:9"].endCard.transitionEffect).toBe("slide-up");
    expect(applied.endCardText).toEqual({ title: "Thanks for watching!", subtext: "@MyChannel" });
    expect(applied.views["16:9"].layerOrder).toEqual([
      "particles",
      "visualizer",
      "lyrics",
      "titleCard",
      "endCard",
      "logo",
    ]);

    const skippedCards = applyPresetToState(current, loaded, {
      ...DEFAULT_PRESET_APPLY_OPTIONS,
      scope: "current",
      applyTitleCard: false,
      applyEndCard: false,
    });
    expect(skippedCards.views["16:9"].titleCard.enabled).toBe(false);
    expect(skippedCards.views["16:9"].endCard.enabled).toBe(false);
    expect(skippedCards.endCardText).toEqual({ title: "Existing Outro", subtext: "" });
  });
});
