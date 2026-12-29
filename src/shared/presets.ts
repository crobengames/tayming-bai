import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_LOGO_CONFIG,
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeVisualizerPositionPresets,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
  normalizeLyricsStyleConfig,
  normalizeVisualizerConfig,
  type AspectRatio,
  type BackgroundConfig,
  type ExportConfig,
  type LoadedPresetResponse,
  type LoadedPresetViewAssets,
  type LogoConfig,
  type LyricsStyleConfig,
  type PresetApplyOptions,
  type PresetData,
  type PresetSummary,
  type SavedPresetView,
  type VideoResolution,
  type VisualizerConfig,
} from "./types.js";
import {
  ASPECT_RATIOS,
  updateActiveAspectView,
  type AspectViewSnapshot,
  type AspectViewsSnapshotMap,
} from "./aspectViews.js";

export const BUILTIN_PRESET_PREFIX = "builtin:";
const BUILTIN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const DEFAULT_PRESET_APPLY_OPTIONS: PresetApplyOptions = {
  scope: "all",
  applyResolution: true,
  applyLyrics: true,
  applyVisualizer: true,
  applyLogo: true,
  applyBackground: true,
  applyBundledImages: true,
};

export function isBuiltInPresetId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(BUILTIN_PRESET_PREFIX);
}

function makeSavedView(params: {
  customized: boolean;
  background?: Partial<BackgroundConfig>;
  logo?: Partial<LogoConfig>;
  style?: Partial<LyricsStyleConfig>;
  visualizer?: Partial<VisualizerConfig>;
}): SavedPresetView {
  const { imageAssetId: _bgId, ...background } = normalizeBackgroundConfig({
    ...DEFAULT_BACKGROUND_CONFIG,
    ...params.background,
  });
  const { assetId: _logoId, ...logo } = normalizeLogoConfig({
    ...DEFAULT_LOGO_CONFIG,
    ...params.logo,
  });
  return {
    customized: params.customized,
    background,
    logo,
    style: normalizeLyricsStyleConfig(params.style),
    visualizer: normalizeVisualizerConfig(params.visualizer),
  };
}

function getLogoPos(aspectRatio: AspectRatio, widthPct: number, presetId: string): { x: number; y: number } {
  const presets = computeLogoCornerPresets({ aspectRatio, widthPct });
  const match = presets.find((p) => p.id === presetId) ?? presets[1];
  return { x: match.x, y: match.y };
}

function getSafePos(
  presets: Array<{ id: string; x: number; y: number }>,
  presetId: string,
  fallback: { x: number; y: number }
): { x: number; y: number } {
  const match = presets.find((p) => p.id === presetId);
  return match ? { x: match.x, y: match.y } : fallback;
}

function createBrandDefaultPreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.12, "top-right");
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top-right");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.1 }),
    "safe-bottom",
    { x: 0.5, y: 0.69 }
  );

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#000000",
      fit: "cover",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.25,
    },
    logo: { enabled: true, widthPct: 0.12, opacity: 0.9, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "three-line",
      transitionEffect: "fade",
      transitionMs: 280,
      fontFamily: "Segoe UI",
      fontSizePx: 52,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 3,
      shadowDepth: 0,
      boxEnabled: false,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.82,
    },
    visualizer: {
      enabled: true,
      style: "bars",
      colorMode: "gradient",
      gradientColors: ["#3771c8", "#00aa00", "#ff6600"],
      gradientDirection: "horizontal",
      widthPct: 0.65,
      heightPct: 0.12,
      opacity: 0.85,
      x: 0.5,
      y: 0.88,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#000000",
      fit: "blur-fill",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.25,
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.9, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 48,
      x: 0.5,
      y: 0.45,
      maxWidthPct: 0.86,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.78,
      heightPct: 0.1,
      ...viz9x16,
    },
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view16x9.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}brand-default`,
    name: "Tayming Brand Default",
    description: "1080p • 3-line fade lyrics + Brand gradient bars, tuned for 16:9 & 9:16",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createReelsSafePreset(): PresetData {
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top");
  const logo16x9 = getLogoPos("16:9", 0.11, "top-right");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.11 }),
    "safe-bottom",
    { x: 0.5, y: 0.68 }
  );
  const lyrics9x16Safe = getSafePos(
    computeLyricsPositionPresets({
      aspectRatio: "9:16",
      displayMode: "current-next",
      fontSizePx: 54,
    }),
    "center",
    { x: 0.5, y: 0.45 }
  );

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#0b0d12",
      fit: "blur-fill",
      overlayMode: "vignette",
      overlayColor: "#000000",
      overlayOpacity: 0.48,
      vignetteSoftness: 0.6,
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.92, ...logo9x16 },
    style: {
      enabled: true,
      displayMode: "current-next",
      transitionEffect: "scroll",
      transitionMs: 260,
      inactiveOpacity: 0.45,
      fontFamily: "Segoe UI",
      fontSizePx: 54,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 3.5,
      shadowColor: "#000000",
      shadowDepth: 3,
      boxEnabled: true,
      boxColor: "#000000",
      boxOpacity: 0.4,
      x: lyrics9x16Safe.x,
      y: 0.45,
      maxWidthPct: 0.86,
    },
    visualizer: {
      enabled: true,
      style: "wave",
      colorMode: "gradient",
      gradientColors: ["#ff512f", "#f09819", "#ff0080"],
      gradientDirection: "horizontal",
      widthPct: 0.82,
      heightPct: 0.11,
      opacity: 0.9,
      ...viz9x16,
    },
  });

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      ...view9x16.background,
      fit: "cover",
    },
    logo: { enabled: true, widthPct: 0.11, opacity: 0.92, ...logo16x9 },
    style: {
      ...view9x16.style,
      fontSizePx: 56,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.8,
    },
    visualizer: {
      ...view9x16.visualizer,
      widthPct: 0.68,
      heightPct: 0.12,
      x: 0.5,
      y: 0.87,
    },
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view9x16.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}reels-safe`,
    name: "Reels / Shorts Safe",
    description: "1080p • 9:16 safe-zone layout, scroll-up lyrics, Sunset wave, blur-fill vignette",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "9:16",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createMinimalKaraokePreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.1, "bottom-right");
  const logo9x16 = getLogoPos("9:16", 0.15, "safe-bottom-right");

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#09090b",
      fit: "cover",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.45,
    },
    logo: { enabled: true, widthPct: 0.1, opacity: 0.75, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "three-line",
      transitionEffect: "scroll",
      transitionMs: 320,
      inactiveOpacity: 0.36,
      fontFamily: "Segoe UI",
      fontSizePx: 60,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 2,
      shadowColor: "#000000",
      shadowDepth: 4,
      boxEnabled: false,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.84,
    },
    visualizer: {
      enabled: false,
      style: "line",
      colorMode: "solid",
      color: "#ffffff",
      widthPct: 0.6,
      heightPct: 0.08,
      opacity: 0.7,
      x: 0.5,
      y: 0.88,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      ...view16x9.background,
      fit: "blur-fill",
    },
    logo: { enabled: true, widthPct: 0.15, opacity: 0.75, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 52,
      x: 0.5,
      y: 0.46,
      maxWidthPct: 0.86,
    },
    visualizer: view16x9.visualizer,
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view16x9.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}minimal-karaoke`,
    name: "Minimal Karaoke",
    description: "1080p • Clean large 3-line scroll lyrics, visualizer hidden, 45% dim backdrop",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createNeonWavePreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.12, "top-left");
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top-left");
  const logo1x1 = getLogoPos("1:1", 0.14, "top-left");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.14 }),
    "safe-bottom",
    { x: 0.5, y: 0.67 }
  );

  const neonColors = ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"];

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#090414",
      fit: "cover",
      effect: "high-contrast",
      effectIntensity: 0.55,
      overlayMode: "vignette",
      overlayColor: "#0a0218",
      overlayOpacity: 0.55,
      vignetteSoftness: 0.65,
    },
    logo: { enabled: true, widthPct: 0.12, opacity: 0.9, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "single",
      transitionEffect: "fade",
      transitionMs: 220,
      fontFamily: "Impact",
      fontSizePx: 66,
      bold: false,
      textColorMode: "gradient",
      textColor: "#ffffff",
      textGradientColors: neonColors,
      textGradientDirection: "horizontal",
      outlineColor: "#080312",
      outlineWidth: 4,
      shadowColor: "#000000",
      shadowDepth: 4,
      boxEnabled: false,
      x: 0.5,
      y: 0.48,
      maxWidthPct: 0.86,
    },
    visualizer: {
      enabled: true,
      style: "wave",
      colorMode: "gradient",
      gradientColors: neonColors,
      gradientDirection: "horizontal",
      widthPct: 0.78,
      heightPct: 0.14,
      opacity: 0.92,
      x: 0.5,
      y: 0.86,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      ...view16x9.background,
      fit: "blur-fill",
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.9, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 58,
      x: 0.5,
      y: 0.44,
      maxWidthPct: 0.88,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.86,
      heightPct: 0.14,
      ...viz9x16,
    },
  });

  const view1x1 = makeSavedView({
    customized: true,
    background: view16x9.background,
    logo: { enabled: true, widthPct: 0.14, opacity: 0.9, ...logo1x1 },
    style: {
      ...view16x9.style,
      fontSizePx: 60,
      x: 0.5,
      y: 0.47,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.82,
      heightPct: 0.13,
      x: 0.5,
      y: 0.85,
    },
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}neon-wave`,
    name: "Neon Wave Studio",
    description: "1080p • Gradient headline lyrics, Neon wave visualizer, moody contrast backdrop",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

export const BUILTIN_PRESETS: readonly PresetData[] = [
  createBrandDefaultPreset(),
  createReelsSafePreset(),
  createMinimalKaraokePreset(),
  createNeonWavePreset(),
];

export function getBuiltInPresetById(id: string): PresetData | undefined {
  return BUILTIN_PRESETS.find((p) => p.id === id);
}

export function buildPresetSummary(
  preset: PresetData,
  defaultPresetId: string | null
): PresetSummary {
  const activeView = preset.views[preset.aspectRatio] ?? preset.views["16:9"];
  const customizedRatios = ASPECT_RATIOS.filter((ratio) => preset.views[ratio]?.customized);
  const hasBackgroundImage = ASPECT_RATIOS.some((ratio) =>
    Boolean(preset.views[ratio]?.media?.backgroundImage)
  );
  const hasLogoImage = ASPECT_RATIOS.some((ratio) =>
    Boolean(preset.views[ratio]?.media?.logoImage)
  );

  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    builtIn: Boolean(preset.builtIn),
    isDefault: defaultPresetId === preset.id,
    updatedAt: preset.updatedAt,
    resolution: preset.resolution,
    aspectRatio: preset.aspectRatio,
    customizedRatios,
    hasBackgroundImage,
    hasLogoImage,
    lyricsEnabled: activeView.style.enabled !== false,
    visualizerEnabled: Boolean(activeView.visualizer.enabled),
  };
}

function mergePresetViewIntoSnapshot(
  currentView: AspectViewSnapshot,
  presetView: SavedPresetView,
  presetAssets: LoadedPresetViewAssets,
  options: PresetApplyOptions
): AspectViewSnapshot {
  let nextBgAsset = currentView.bgAsset;
  let nextBackground: BackgroundConfig = { ...currentView.background };
  let nextLogoAsset = currentView.logoAsset;
  let nextLogo: LogoConfig = { ...currentView.logo };
  let nextStyle: LyricsStyleConfig = {
    ...currentView.style,
    textGradientColors: [...currentView.style.textGradientColors],
  };
  let nextVisualizer: VisualizerConfig = {
    ...currentView.visualizer,
    gradientColors: [...currentView.visualizer.gradientColors],
  };

  if (options.applyLyrics) {
    const normalized = normalizeLyricsStyleConfig(presetView.style);
    nextStyle = {
      ...normalized,
      textGradientColors: [...normalized.textGradientColors],
    };
  }

  if (options.applyVisualizer) {
    const normalized = normalizeVisualizerConfig(presetView.visualizer);
    nextVisualizer = {
      ...normalized,
      gradientColors: [...normalized.gradientColors],
    };
  }

  if (options.applyLogo) {
    const normalizedLogo = normalizeLogoConfig(presetView.logo);
    const presetLogoAsset = presetAssets.logoAsset;

    if (presetLogoAsset && options.applyBundledImages) {
      nextLogoAsset = presetLogoAsset;
      nextLogo = {
        ...normalizedLogo,
        assetId: presetLogoAsset.id,
        enabled: Boolean(normalizedLogo.enabled),
      };
    } else {
      nextLogoAsset = currentView.logoAsset;
      nextLogo = {
        ...normalizedLogo,
        assetId: currentView.logoAsset?.id,
        enabled: Boolean(normalizedLogo.enabled && currentView.logoAsset),
      };
    }
  }

  if (options.applyBackground) {
    const normalizedBg = normalizeBackgroundConfig(presetView.background);
    const presetBgAsset = presetAssets.bgAsset;

    if (presetBgAsset && options.applyBundledImages) {
      nextBgAsset = presetBgAsset;
      nextBackground = {
        ...normalizedBg,
        imageAssetId: presetBgAsset.id,
      };
    } else if (presetBgAsset && !options.applyBundledImages) {
      // User explicitly opted to keep current images while applying background styling
      nextBgAsset = currentView.bgAsset;
      nextBackground = {
        ...normalizedBg,
        imageAssetId: currentView.bgAsset?.id,
        mode: currentView.bgAsset ? currentView.background.mode : "color",
      };
    } else {
      // Preset has no bundled background image: preserve current image if any
      nextBgAsset = currentView.bgAsset;
      nextBackground = {
        ...normalizedBg,
        imageAssetId: currentView.bgAsset?.id,
        mode: currentView.bgAsset ? normalizedBg.mode : "color",
      };
    }
  }

  return {
    customized: currentView.customized,
    bgAsset: nextBgAsset,
    logoAsset: nextLogoAsset,
    background: nextBackground,
    logo: nextLogo,
    style: nextStyle,
    visualizer: nextVisualizer,
  };
}

export interface PresetTargetState {
  exportConfig: ExportConfig;
  views: AspectViewsSnapshotMap;
}

/**
 * Pure helper applying a loaded preset onto the studio's exportConfig & aspect views.
 * Strictly preserves song-specific data (outputName, trim, offsetMs, metadata, audio, cues).
 */
export function applyPresetToState(
  current: PresetTargetState,
  loaded: LoadedPresetResponse,
  rawOptions?: Partial<PresetApplyOptions>
): PresetTargetState {
  const options: PresetApplyOptions = {
    ...DEFAULT_PRESET_APPLY_OPTIONS,
    ...rawOptions,
  };

  const { preset, viewAssets } = loaded;
  const isFullVisualApply =
    options.applyLyrics &&
    options.applyVisualizer &&
    options.applyLogo &&
    options.applyBackground;

  const resolution: VideoResolution = options.applyResolution
    ? preset.resolution
    : current.exportConfig.resolution;

  if (options.scope === "current") {
    const activeRatio = current.exportConfig.aspectRatio;
    const sourcePresetView = preset.views[activeRatio] ?? preset.views[preset.aspectRatio];
    const sourceAssets = viewAssets?.[activeRatio] ?? { bgAsset: null, logoAsset: null };

    const nextViews = updateActiveAspectView(current.views, activeRatio, (prevView) =>
      mergePresetViewIntoSnapshot(prevView, sourcePresetView, sourceAssets, options)
    );

    return {
      exportConfig: {
        ...current.exportConfig,
        resolution,
      },
      views: nextViews,
    };
  }

  // Scope === "all": apply every aspect ratio view from the preset
  const nextViews = {} as AspectViewsSnapshotMap;
  for (const ratio of ASPECT_RATIOS) {
    const currentView = current.views[ratio];
    const presetView = preset.views[ratio] ?? preset.views[preset.aspectRatio];
    const presetAssets = viewAssets?.[ratio] ?? { bgAsset: null, logoAsset: null };
    const merged = mergePresetViewIntoSnapshot(currentView, presetView, presetAssets, options);
    nextViews[ratio] = {
      ...merged,
      customized: isFullVisualApply
        ? Boolean(presetView.customized)
        : Boolean(currentView.customized || presetView.customized),
    };
  }

  const nextAspectRatio: AspectRatio = options.applyResolution
    ? preset.aspectRatio
    : current.exportConfig.aspectRatio;

  return {
    exportConfig: {
      ...current.exportConfig,
      resolution,
      aspectRatio: nextAspectRatio,
    },
    views: nextViews,
  };
}
