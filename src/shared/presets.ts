import {
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  rescaleBackgroundClipsToDuration,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LoadedPresetResponse,
  type LoadedPresetViewAssets,
  type LogoConfig,
  type LyricsStyleConfig,
  type MediaAsset,
  type OverlayLayerId,
  type ParticlesConfig,
  type PresetApplyOptions,
  type PresetData,
  type PresetSummary,
  type SavedPresetView,
  type TitleCardConfig,
  type TitleCardText,
  type VideoResolution,
  type VisualizerConfig,
} from "./types.js";
import { normalizeBackgroundConfig, normalizeLogoConfig } from "./backgroundConfig.js";
import {
  ASPECT_RATIOS,
  updateActiveAspectView,
  type AspectViewSnapshot,
  type AspectViewsSnapshotMap,
} from "./aspectViews.js";

export {
  BUILTIN_PRESETS,
  getBuiltInPresetById,
  isBuiltInPresetId,
} from "./builtInPresets.js";

export const DEFAULT_PRESET_APPLY_OPTIONS: PresetApplyOptions = {
  scope: "all",
  applyResolution: true,
  applyLyrics: true,
  applyTitleCard: true,
  applyEndCard: true,
  applyVisualizer: true,
  applyParticles: true,
  applyLogo: true,
  applyBackground: true,
  applyBundledImages: true,
};

export function buildPresetSummary(
  preset: PresetData,
  defaultPresetId: string | null
): PresetSummary {
  const activeView = preset.views[preset.aspectRatio] ?? preset.views["16:9"];
  const customizedRatios = ASPECT_RATIOS.filter((ratio) => preset.views[ratio]?.customized);
  const hasBackgroundImage = ASPECT_RATIOS.some((ratio) => {
    const media = preset.views[ratio]?.media;
    return Boolean(
      media?.backgroundImage ||
        (media?.backgroundClipImages && Object.keys(media.backgroundClipImages).length > 0)
    );
  });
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
    particlesEnabled: Boolean(activeView.particles?.enabled),
    titleCardEnabled: Boolean(activeView.titleCard?.enabled),
    endCardEnabled: Boolean(activeView.endCard?.enabled),
  };
}

function mergePresetViewIntoSnapshot(
  currentView: AspectViewSnapshot,
  presetView: SavedPresetView,
  presetAssets: LoadedPresetViewAssets,
  options: PresetApplyOptions,
  targetDurationSec?: number
): AspectViewSnapshot {
  let nextBgAsset = currentView.bgAsset;
  let nextBgAssets: Record<string, MediaAsset> = { ...(currentView.bgAssets ?? {}) };
  let nextBackground: BackgroundConfig = {
    ...currentView.background,
    ...(currentView.background.clips
      ? { clips: currentView.background.clips.map((c) => ({ ...c })) }
      : {}),
  };
  let nextParticles: ParticlesConfig = {
    ...currentView.particles,
    gradientColors: [...currentView.particles.gradientColors],
  };
  let nextLogoAsset = currentView.logoAsset;
  let nextLogo: LogoConfig = { ...currentView.logo };
  let nextStyle: LyricsStyleConfig = {
    ...currentView.style,
    textGradientColors: [...currentView.style.textGradientColors],
    karaokeHighlightGradientColors: [...currentView.style.karaokeHighlightGradientColors],
  };
  let nextVisualizer: VisualizerConfig = {
    ...currentView.visualizer,
    gradientColors: [...currentView.visualizer.gradientColors],
  };
  let nextTitleCard: TitleCardConfig = {
    ...currentView.titleCard,
    titleGradientColors: [...currentView.titleCard.titleGradientColors],
  };
  let nextEndCard: EndCardConfig = {
    ...currentView.endCard,
    titleGradientColors: [...currentView.endCard.titleGradientColors],
  };
  let nextLayerOrder: OverlayLayerId[] = [...currentView.layerOrder];

  if (options.applyLyrics) {
    const normalized = normalizeLyricsStyleConfig(presetView.style);
    nextStyle = {
      ...normalized,
      textGradientColors: [...normalized.textGradientColors],
      karaokeHighlightGradientColors: [...normalized.karaokeHighlightGradientColors],
    };
  }

  if (options.applyTitleCard) {
    const normalized = normalizeTitleCardConfig(presetView.titleCard);
    nextTitleCard = {
      ...normalized,
      titleGradientColors: [...normalized.titleGradientColors],
    };
  }

  if (options.applyEndCard) {
    const normalized = normalizeEndCardConfig(presetView.endCard);
    nextEndCard = {
      ...normalized,
      titleGradientColors: [...normalized.titleGradientColors],
    };
  }

  if (options.applyVisualizer) {
    const normalized = normalizeVisualizerConfig(presetView.visualizer);
    nextVisualizer = {
      ...normalized,
      gradientColors: [...normalized.gradientColors],
    };
  }

  if (options.applyParticles !== false) {
    nextParticles = normalizeParticlesConfig(presetView.particles);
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
    const presetBgAssetsMap = presetAssets.bgAssets ?? {};
    const hasBundledMultiBg = Object.keys(presetBgAssetsMap).length > 0;

    // Proportionally rescale multi-BG clips when applying preset to a song of different length
    const rescaledClips =
      Array.isArray(normalizedBg.clips) && normalizedBg.clips.length > 0
        ? typeof targetDurationSec === "number" &&
          Number.isFinite(targetDurationSec) &&
          targetDurationSec > 0
          ? rescaleBackgroundClipsToDuration(normalizedBg.clips, targetDurationSec)
          : normalizedBg.clips.map((c) => ({ ...c }))
        : undefined;

    if ((presetBgAsset || hasBundledMultiBg) && options.applyBundledImages) {
      nextBgAssets = { ...presetBgAssetsMap };
      if (presetBgAsset) {
        nextBgAssets[presetBgAsset.id] = presetBgAsset;
      }
      const firstClipId = rescaledClips?.[0]?.imageAssetId;
      nextBgAsset =
        presetBgAsset ?? (firstClipId ? nextBgAssets[firstClipId] ?? null : null);
      nextBackground = {
        ...normalizedBg,
        imageAssetId: nextBgAsset?.id,
        ...(rescaledClips
          ? {
              clips: rescaledClips.map((c, idx) => ({
                ...c,
                imageAssetId:
                  c.imageAssetId && nextBgAssets[c.imageAssetId]
                    ? c.imageAssetId
                    : idx === 0 && nextBgAsset && c.mode === "image"
                      ? nextBgAsset.id
                      : undefined,
                mode:
                  c.mode === "image" &&
                  ((c.imageAssetId && nextBgAssets[c.imageAssetId]) ||
                    (idx === 0 && nextBgAsset))
                    ? "image"
                    : "color",
              })),
            }
          : {}),
      };
    } else if ((presetBgAsset || hasBundledMultiBg) && !options.applyBundledImages) {
      // User explicitly opted to keep current images while applying background styling
      nextBgAsset = currentView.bgAsset;
      nextBgAssets = { ...(currentView.bgAssets ?? {}) };
      nextBackground = {
        ...normalizedBg,
        imageAssetId: currentView.bgAsset?.id,
        mode: currentView.bgAsset ? currentView.background.mode : "color",
        clips: undefined,
      };
    } else {
      // Preset has no bundled background images (e.g. multi-color sequence or solid color preset)
      nextBgAsset = currentView.bgAsset;
      nextBgAssets = { ...(currentView.bgAssets ?? {}) };
      nextBackground = {
        ...normalizedBg,
        imageAssetId: currentView.bgAsset?.id,
        mode: currentView.bgAsset ? normalizedBg.mode : "color",
        ...(rescaledClips
          ? {
              clips: rescaledClips.map((c) => ({
                ...c,
                mode: "color",
                imageAssetId: undefined,
              })),
            }
          : {}),
      };
    }
  }

  const isFullOverlayApply =
    Boolean(options.applyLyrics) &&
    Boolean(options.applyTitleCard) &&
    Boolean(options.applyEndCard) &&
    Boolean(options.applyVisualizer) &&
    options.applyParticles !== false &&
    Boolean(options.applyLogo);
  if (isFullOverlayApply && presetView.layerOrder) {
    nextLayerOrder = normalizeLayerOrder(presetView.layerOrder);
  }

  let nextCharBgAssets = { ...(currentView.charBgAssets ?? {}) };
  if (presetAssets.charBgAssets && options.applyBundledImages) {
    nextCharBgAssets = { ...nextCharBgAssets, ...presetAssets.charBgAssets };
  }

  return {
    customized: currentView.customized,
    bgAsset: nextBgAsset,
    bgAssets: nextBgAssets,
    logoAsset: nextLogoAsset,
    charBgAssets: nextCharBgAssets,
    background: nextBackground,
    particles: nextParticles,
    logo: nextLogo,
    style: nextStyle,
    visualizer: nextVisualizer,
    titleCard: nextTitleCard,
    endCard: nextEndCard,
    layerOrder: nextLayerOrder,
  };
}

interface PresetTargetState {
  exportConfig: ExportConfig;
  views: AspectViewsSnapshotMap;
  endCardText?: TitleCardText;
}

/**
 * Pure helper applying a loaded preset onto the studio's exportConfig, aspect views, and reusable endCardText.
 * Strictly preserves song-specific data (outputName, trim, offsetMs, metadata, audio, cues, titleCardText).
 */
export function applyPresetToState(
  current: PresetTargetState,
  loaded: LoadedPresetResponse,
  rawOptions?: Partial<PresetApplyOptions>,
  targetDurationSec?: number
): PresetTargetState {
  const options: PresetApplyOptions = {
    ...DEFAULT_PRESET_APPLY_OPTIONS,
    ...rawOptions,
  };

  const { preset, viewAssets } = loaded;
  const isFullVisualApply =
    options.applyLyrics &&
    options.applyTitleCard !== false &&
    options.applyEndCard !== false &&
    options.applyVisualizer &&
    options.applyParticles !== false &&
    options.applyLogo &&
    options.applyBackground;

  const presetEndCardText = preset.endCardText ? normalizeTitleCardText(preset.endCardText) : null;
  const hasPresetEndCardText = Boolean(
    presetEndCardText && (presetEndCardText.title.trim() || presetEndCardText.subtext.trim())
  );
  const nextEndCardText: TitleCardText | undefined =
    options.applyEndCard && hasPresetEndCardText
      ? presetEndCardText!
      : current.endCardText;

  const resolution: VideoResolution = options.applyResolution
    ? preset.resolution
    : current.exportConfig.resolution;

  if (options.scope === "current") {
    const activeRatio = current.exportConfig.aspectRatio;
    const sourcePresetView = preset.views[activeRatio] ?? preset.views[preset.aspectRatio];
    const sourceAssets = viewAssets?.[activeRatio] ?? { bgAsset: null, logoAsset: null };

    const nextViews = updateActiveAspectView(current.views, activeRatio, (prevView) =>
      mergePresetViewIntoSnapshot(
        prevView,
        sourcePresetView,
        sourceAssets,
        options,
        targetDurationSec
      )
    );

    return {
      exportConfig: {
        ...current.exportConfig,
        resolution,
      },
      views: nextViews,
      ...(nextEndCardText !== undefined ? { endCardText: nextEndCardText } : {}),
    };
  }

  // Scope === "all": apply every aspect ratio view from the preset
  const nextViews = {} as AspectViewsSnapshotMap;
  for (const ratio of ASPECT_RATIOS) {
    const currentView = current.views[ratio];
    const presetView = preset.views[ratio] ?? preset.views[preset.aspectRatio];
    const presetAssets = viewAssets?.[ratio] ?? { bgAsset: null, logoAsset: null };
    const merged = mergePresetViewIntoSnapshot(
      currentView,
      presetView,
      presetAssets,
      options,
      targetDurationSec
    );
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
    ...(nextEndCardText !== undefined ? { endCardText: nextEndCardText } : {}),
  };
}
