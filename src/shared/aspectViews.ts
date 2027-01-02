import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_LAYER_ORDER,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_PARTICLES_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  DEFAULT_TITLE_CARD_CONFIG,
  DEFAULT_VISUALIZER_CONFIG,
  cloneCardSubtextStyle,
  cloneCharBackgroundConfig,
  stripMp4Extension,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type LogoConfig,
  type LyricsStyleConfig,
  type MediaAsset,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type VisualizerConfig,
} from "./types.js";

export const ASPECT_RATIOS: readonly AspectRatio[] = ["16:9", "9:16", "1:1"] as const;

export const ASPECT_RATIO_FILE_SUFFIX: Record<AspectRatio, string> = {
  "16:9": "16x9",
  "9:16": "9x16",
  "1:1": "1x1",
};

export const ASPECT_RATIO_META: Record<
  AspectRatio,
  { label: string; desc: string; shortcut: string; suffix: string }
> = {
  "16:9": { label: "16:9", desc: "Landscape", shortcut: "Alt+1", suffix: "16x9" },
  "9:16": { label: "9:16", desc: "Reels / Shorts", shortcut: "Alt+2", suffix: "9x16" },
  "1:1": { label: "1:1", desc: "Square / Social", shortcut: "Alt+3", suffix: "1x1" },
};

export interface AspectViewBase {
  customized: boolean;
  background: BackgroundConfig;
  particles: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard: TitleCardConfig;
  endCard: EndCardConfig;
  layerOrder: OverlayLayerId[];
}

export interface AspectViewSnapshot extends AspectViewBase {
  bgAsset: MediaAsset | null;
  /** Multi-background clip image assets keyed by MediaAsset.id. */
  bgAssets?: Record<string, MediaAsset>;
  logoAsset: MediaAsset | null;
  charBgAssets?: Record<string, MediaAsset>;
}

export type AspectViewsMap<T extends AspectViewBase = AspectViewBase> = Record<AspectRatio, T>;
export type AspectViewsSnapshotMap = AspectViewsMap<AspectViewSnapshot>;

export function cloneVisualFields<T extends AspectViewBase>(view: T): Omit<T, "customized"> {
  const { customized: _customized, ...rest } = view;
  const maybeCharBgAssets = (view as Partial<AspectViewSnapshot>).charBgAssets;
  const maybeBgAssets = (view as Partial<AspectViewSnapshot>).bgAssets;
  return {
    ...rest,
    ...(maybeBgAssets ? { bgAssets: { ...maybeBgAssets } } : {}),
    ...(maybeCharBgAssets ? { charBgAssets: { ...maybeCharBgAssets } } : {}),
    background: {
      ...view.background,
      ...(Array.isArray(view.background.clips)
        ? { clips: view.background.clips.map((c) => ({ ...c })) }
        : {}),
    },
    particles: {
      ...view.particles,
      gradientColors: [...view.particles.gradientColors],
    },
    logo: { ...view.logo },
    style: {
      ...view.style,
      textGradientColors: [...view.style.textGradientColors],
      karaokeHighlightGradientColors: [...(view.style.karaokeHighlightGradientColors ?? [])],
      transitionOptions: view.style.transitionOptions
        ? { ...view.style.transitionOptions }
        : { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: view.style.idleEffect
        ? { ...view.style.idleEffect }
        : { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: view.style.charBackground
        ? cloneCharBackgroundConfig(view.style.charBackground)
        : cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
    },
    visualizer: {
      ...view.visualizer,
      gradientColors: [...view.visualizer.gradientColors],
    },
    titleCard: {
      ...view.titleCard,
      titleGradientColors: [...view.titleCard.titleGradientColors],
      transitionOptions: view.titleCard.transitionOptions
        ? { ...view.titleCard.transitionOptions }
        : { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: view.titleCard.idleEffect
        ? { ...view.titleCard.idleEffect }
        : { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: view.titleCard.charBackground
        ? cloneCharBackgroundConfig(view.titleCard.charBackground)
        : cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
      subtextStyles: (view.titleCard.subtextStyles ?? []).map(cloneCardSubtextStyle),
    },
    endCard: {
      ...view.endCard,
      titleGradientColors: [...view.endCard.titleGradientColors],
      transitionOptions: view.endCard.transitionOptions
        ? { ...view.endCard.transitionOptions }
        : { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: view.endCard.idleEffect
        ? { ...view.endCard.idleEffect }
        : { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: view.endCard.charBackground
        ? cloneCharBackgroundConfig(view.endCard.charBackground)
        : cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
      subtextStyles: (view.endCard.subtextStyles ?? []).map(cloneCardSubtextStyle),
    },
    layerOrder: [...view.layerOrder],
  };
}

export function createDefaultAspectViewBase(customized = false): AspectViewBase {
  return {
    customized,
    background: { ...DEFAULT_BACKGROUND_CONFIG },
    particles: {
      ...DEFAULT_PARTICLES_CONFIG,
      gradientColors: [...DEFAULT_PARTICLES_CONFIG.gradientColors],
    },
    logo: { ...DEFAULT_LOGO_CONFIG },
    style: {
      ...DEFAULT_LYRICS_STYLE,
      textGradientColors: [...DEFAULT_LYRICS_STYLE.textGradientColors],
      karaokeHighlightGradientColors: [...DEFAULT_LYRICS_STYLE.karaokeHighlightGradientColors],
      transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
    },
    visualizer: {
      ...DEFAULT_VISUALIZER_CONFIG,
      gradientColors: [...DEFAULT_VISUALIZER_CONFIG.gradientColors],
    },
    titleCard: {
      ...DEFAULT_TITLE_CARD_CONFIG,
      titleGradientColors: [...DEFAULT_TITLE_CARD_CONFIG.titleGradientColors],
      transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
      subtextStyles: [],
    },
    endCard: {
      ...DEFAULT_END_CARD_CONFIG,
      titleGradientColors: [...DEFAULT_END_CARD_CONFIG.titleGradientColors],
      transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
      idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
      charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
      subtextStyles: [],
    },
    layerOrder: [...DEFAULT_LAYER_ORDER],
  };
}

function createDefaultAspectViewSnapshot(customized = false): AspectViewSnapshot {
  return {
    ...createDefaultAspectViewBase(customized),
    bgAsset: null,
    bgAssets: {},
    logoAsset: null,
    charBgAssets: {},
  };
}

export function createInitialAspectViewsBase(): AspectViewsMap<AspectViewBase> {
  return {
    "16:9": createDefaultAspectViewBase(false),
    "9:16": createDefaultAspectViewBase(false),
    "1:1": createDefaultAspectViewBase(false),
  };
}

export function createInitialAspectViewsSnapshot(): AspectViewsSnapshotMap {
  return {
    "16:9": createDefaultAspectViewSnapshot(false),
    "9:16": createDefaultAspectViewSnapshot(false),
    "1:1": createDefaultAspectViewSnapshot(false),
  };
}

/**
 * Applies a visual edit to the active aspect-ratio view:
 * - Marks the active view as customized (independent).
 * - Leaves all other customized views completely untouched.
 * - Mirrors the updated visual state to any remaining unedited (customized === false) views
 *   so unedited ratios always inherit fresh settings until edited.
 */
export function updateActiveAspectView<T extends AspectViewBase>(
  views: AspectViewsMap<T>,
  activeRatio: AspectRatio,
  updater: (prev: T) => T
): AspectViewsMap<T> {
  const updatedActive = {
    ...updater(views[activeRatio]),
    customized: true,
  } as T;

  const next = { ...views, [activeRatio]: updatedActive };
  for (const ratio of ASPECT_RATIOS) {
    if (ratio === activeRatio) continue;
    if (!views[ratio].customized) {
      next[ratio] = {
        ...cloneVisualFields(updatedActive),
        customized: false,
      } as T;
    }
  }
  return next;
}

/**
 * Switches active aspect-ratio view without locking an unedited destination view.
 * If the destination view is unedited, it is seeded with the source view's assets and settings
 * while remaining customized === false.
 */
export function switchActiveAspectView<T extends AspectViewBase>(
  views: AspectViewsMap<T>,
  fromRatio: AspectRatio,
  toRatio: AspectRatio
): AspectViewsMap<T> {
  if (fromRatio === toRatio) return views;
  if (views[toRatio].customized) return views;

  return {
    ...views,
    [toRatio]: {
      ...cloneVisualFields(views[fromRatio]),
      customized: false,
    } as T,
  };
}

/**
 * Explicitly copies visual settings and assets from sourceRatio into targetRatio
 * and marks targetRatio as customized (independent).
 */
export function copyAspectView<T extends AspectViewBase>(
  views: AspectViewsMap<T>,
  sourceRatio: AspectRatio,
  targetRatio: AspectRatio
): AspectViewsMap<T> {
  if (sourceRatio === targetRatio) return views;
  return {
    ...views,
    [targetRatio]: {
      ...cloneVisualFields(views[sourceRatio]),
      customized: true,
    } as T,
  };
}

/**
 * Resets a single aspect-ratio view back to default visual settings and clears its images.
 * If other views are customized, keeps this view marked customized so edits to other views
 * don't overwrite the explicit reset.
 */
export function resetAspectViewToDefaults(
  views: AspectViewsSnapshotMap,
  targetRatio: AspectRatio
): AspectViewsSnapshotMap {
  const hasOtherCustomized = ASPECT_RATIOS.some(
    (ratio) => ratio !== targetRatio && views[ratio].customized
  );

  if (!hasOtherCustomized) {
    return createInitialAspectViewsSnapshot();
  }

  return {
    ...views,
    [targetRatio]: createDefaultAspectViewSnapshot(true),
  };
}

export function getCustomizedRatios<T extends AspectViewBase>(
  views: AspectViewsMap<T>
): AspectRatio[] {
  return ASPECT_RATIOS.filter((ratio) => views[ratio].customized);
}

export function getDefaultMultiExportRatios<T extends AspectViewBase>(
  views: AspectViewsMap<T>,
  activeRatio: AspectRatio
): AspectRatio[] {
  const customized = getCustomizedRatios(views);
  return customized.length > 0 ? customized : [activeRatio];
}

export function orderAspectRatios(ratios: Iterable<AspectRatio>): AspectRatio[] {
  const set = new Set<AspectRatio>(ratios);
  return ASPECT_RATIOS.filter((ratio) => set.has(ratio));
}

export function stripAspectRatioSuffix(name: string): string {
  const base = stripMp4Extension(name);
  const stripped = base.replace(/_(16x9|9x16|1x1)$/i, "").trim();
  return stripped || base;
}

export function buildAspectRatioOutputName(
  baseOutputName: string,
  aspectRatio: AspectRatio,
  isMultiExport: boolean
): string {
  const cleanBase = stripMp4Extension(baseOutputName) || "tayming-bai-video";
  if (!isMultiExport) {
    return cleanBase;
  }
  return `${cleanBase}_${ASPECT_RATIO_FILE_SUFFIX[aspectRatio]}`;
}
