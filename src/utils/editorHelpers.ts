import {
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  stripMp4Extension,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LoadedProjectResponse,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type SaveProjectViewPayload,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import {
  ASPECT_RATIOS,
  type AspectViewBase,
  type AspectViewSnapshot,
  type AspectViewsMap,
  type AspectViewsSnapshotMap,
} from "../shared/aspectViews";

export function isTextInputElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return !["range", "checkbox", "radio", "button", "submit", "color", "file"].includes(type);
  }
  return false;
}

export function isRangeSliderElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  return (
    el.tagName.toLowerCase() === "input" &&
    (el as HTMLInputElement).type.toLowerCase() === "range"
  );
}

export function buildViewsFromDraft(
  draftViews: AspectViewsMap<AspectViewBase>
): AspectViewsSnapshotMap {
  return {
    "16:9": { ...draftViews["16:9"], bgAsset: null, logoAsset: null, charBgAssets: {} },
    "9:16": { ...draftViews["9:16"], bgAsset: null, logoAsset: null, charBgAssets: {} },
    "1:1": { ...draftViews["1:1"], bgAsset: null, logoAsset: null, charBgAssets: {} },
  };
}

export function buildViewsFromLoadedProject(
  loaded: LoadedProjectResponse
): AspectViewsSnapshotMap {
  const { project, bgAsset: activeBg, logoAsset: activeLogo, viewAssets } = loaded;
  const result = {} as AspectViewsSnapshotMap;

  for (const ratio of ASPECT_RATIOS) {
    const savedView = project.views?.[ratio];
    const assets = viewAssets?.[ratio] ?? {
      bgAsset: ratio === project.exportConfig.aspectRatio ? activeBg : null,
      logoAsset: ratio === project.exportConfig.aspectRatio ? activeLogo : null,
    };

    const rawBg = savedView ? savedView.background : project.background;
    const rawParticles = savedView ? savedView.particles : project.particles;
    const rawLogo = savedView ? savedView.logo : project.logo;
    const rawStyle = savedView ? savedView.style : project.style;
    const rawVisualizer = savedView ? savedView.visualizer : project.visualizer;
    const rawTitleCard = savedView ? savedView.titleCard : project.titleCard;
    const rawEndCard = savedView ? savedView.endCard : project.endCard;
    const rawLayerOrder = savedView ? savedView.layerOrder : project.layerOrder;

    result[ratio] = {
      customized: savedView
        ? Boolean(savedView.customized)
        : ratio === project.exportConfig.aspectRatio,
      bgAsset: assets.bgAsset,
      logoAsset: assets.logoAsset,
      charBgAssets: assets.charBgAssets ? { ...assets.charBgAssets } : {},
      background: {
        ...rawBg,
        imageAssetId: assets.bgAsset?.id,
      },
      particles: normalizeParticlesConfig(rawParticles),
      logo: {
        ...rawLogo,
        assetId: assets.logoAsset?.id,
        enabled: Boolean(rawLogo.enabled && assets.logoAsset),
      },
      style: rawStyle,
      visualizer: rawVisualizer,
      titleCard: normalizeTitleCardConfig(rawTitleCard),
      endCard: normalizeEndCardConfig(rawEndCard),
      layerOrder: normalizeLayerOrder(rawLayerOrder),
    };
  }

  return result;
}

export function serializeViewsForSave(
  views: AspectViewsSnapshotMap
): Record<AspectRatio, SaveProjectViewPayload> {
  const out = {} as Record<AspectRatio, SaveProjectViewPayload>;
  for (const ratio of ASPECT_RATIOS) {
    const v = views[ratio];
    out[ratio] = {
      customized: v.customized,
      background: v.background,
      particles: v.particles,
      logo: v.logo,
      style: v.style,
      visualizer: v.visualizer,
      titleCard: v.titleCard,
      endCard: v.endCard,
      layerOrder: v.layerOrder,
    };
  }
  return out;
}

export function buildProjectFingerprint(params: {
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  titleCardText: TitleCardText;
  endCardText: TitleCardText;
  exportConfig: ExportConfig;
  audioId: string | null;
  views: AspectViewsSnapshotMap;
}): string {
  const normalizedViews = {} as Record<
    AspectRatio,
    {
      customized: boolean;
      background: BackgroundConfig;
      particles: ParticlesConfig;
      logo: LogoConfig;
      style: AspectViewSnapshot["style"];
      visualizer: AspectViewSnapshot["visualizer"];
      titleCard: TitleCardConfig;
      endCard: EndCardConfig;
      layerOrder: OverlayLayerId[];
      bgId: string | null;
      logoId: string | null;
    }
  >;

  for (const ratio of ASPECT_RATIOS) {
    const v = params.views[ratio];
    normalizedViews[ratio] = {
      customized: v.customized,
      background: v.background,
      particles: v.particles,
      logo: v.logo,
      style: v.style,
      visualizer: v.visualizer,
      titleCard: v.titleCard,
      endCard: v.endCard,
      layerOrder: v.layerOrder,
      bgId: v.bgAsset?.id ?? null,
      logoId: v.logoAsset?.id ?? null,
    };
  }

  return JSON.stringify({
    cues: params.cues,
    pastedLyrics: params.pastedLyrics,
    languageCode: params.languageCode,
    customLanguage: params.customLanguage,
    titleCardText: params.titleCardText,
    endCardText: params.endCardText,
    exportConfig: params.exportConfig,
    audioId: params.audioId,
    views: normalizedViews,
  });
}

export function patchExportConfig(
  prev: ExportConfig,
  patch: Partial<ExportConfig>
): ExportConfig {
  const next: ExportConfig = { ...prev, ...patch };
  if (patch.outputName !== undefined && patch.title === undefined) {
    const prevBase = stripMp4Extension(prev.outputName);
    const prevTitle = (prev.title ?? "").trim();
    if (!prevTitle || prevTitle === prevBase) {
      next.title = stripMp4Extension(patch.outputName);
    }
  }
  return next;
}

export const BG_CONTINUOUS_KEYS: ReadonlySet<keyof BackgroundConfig> = new Set([
  "color",
  "dimOpacity",
  "overlayColor",
  "overlayOpacity",
  "vignetteSoftness",
  "effectIntensity",
  "effectColor",
  "effectSecondaryColor",
  "hueDegrees",
  "mosaicSize",
  "tileCount",
  "posterizeLevels",
  "scale",
  "offsetX",
  "offsetY",
  "rotation",
]);

export const PARTICLES_CONTINUOUS_KEYS: ReadonlySet<keyof ParticlesConfig> = new Set([
  "count",
  "speed",
  "size",
  "sizeVariance",
  "wind",
  "turbulence",
  "randomness",
  "opacity",
  "color",
  "secondaryColor",
  "gradientColors",
  "audioReactivity",
  "bgHeatWarpStrength",
]);

export const LOGO_CONTINUOUS_KEYS: ReadonlySet<keyof LogoConfig> = new Set([
  "x",
  "y",
  "widthPct",
  "opacity",
]);

export const STYLE_CONTINUOUS_KEYS: ReadonlySet<keyof LyricsStyleConfig> = new Set([
  "transitionMs",
  "fadeMs",
  "inactiveOpacity",
  "x",
  "y",
  "maxWidthPct",
  "fontSizePx",
  "textColor",
  "textGradientColors",
  "outlineColor",
  "outlineWidth",
  "shadowColor",
  "shadowDepth",
  "boxColor",
  "boxOpacity",
  "karaokeHighlightColor",
  "karaokeHighlightGradientColors",
  "karaokeLeadInMs",
  "karaokeCountdownColor",
  "letterSpacingPx",
  "idleEffect",
  "charBackground",
  "transitionOptions",
]);

export const VIZ_CONTINUOUS_KEYS: ReadonlySet<keyof VisualizerConfig> = new Set([
  "x",
  "y",
  "widthPct",
  "heightPct",
  "color",
  "gradientColors",
  "opacity",
]);

export const TITLE_CARD_CONTINUOUS_KEYS: ReadonlySet<keyof TitleCardConfig> = new Set([
  "minDurationSec",
  "manualDurationSec",
  "transitionMs",
  "x",
  "y",
  "maxWidthPct",
  "boxHeightPct",
  "titleFontSizePx",
  "titleColor",
  "titleGradientColors",
  "subtextFontSizePx",
  "subtextColor",
  "subtextOpacity",
  "subtextGapPx",
  "outlineColor",
  "outlineWidth",
  "shadowColor",
  "shadowDepth",
  "boxColor",
  "boxOpacity",
  "titleLetterSpacingPx",
  "titleLineHeightMult",
  "idleEffect",
  "charBackground",
  "transitionOptions",
  "subtextStyles",
  "subtextSequenceGapMs",
  "introDeadAirSec",
]);

export const TITLE_CARD_TEXT_CONTINUOUS_KEYS: ReadonlySet<keyof TitleCardText> = new Set([
  "title",
  "subtext",
  "subtexts",
]);

export const END_CARD_CONTINUOUS_KEYS: ReadonlySet<keyof EndCardConfig> = new Set([
  "minDurationSec",
  "manualDurationSec",
  "transitionMs",
  "x",
  "y",
  "maxWidthPct",
  "boxHeightPct",
  "titleFontSizePx",
  "titleColor",
  "titleGradientColors",
  "subtextFontSizePx",
  "subtextColor",
  "subtextOpacity",
  "subtextGapPx",
  "outlineColor",
  "outlineWidth",
  "shadowColor",
  "shadowDepth",
  "boxColor",
  "boxOpacity",
  "titleLetterSpacingPx",
  "titleLineHeightMult",
  "idleEffect",
  "charBackground",
  "transitionOptions",
  "subtextStyles",
  "subtextSequenceGapMs",
  "outroDeadAirSec",
]);

export const EXPORT_CONTINUOUS_KEYS: ReadonlySet<keyof ExportConfig> = new Set([
  "offsetMs",
  "outputName",
  "artist",
  "title",
  "year",
  "trimStartSec",
  "trimEndSec",
  "fadeInSec",
  "fadeOutSec",
]);

export function getPatchCoalesceKey<T extends object>(
  scope: string,
  patch: Partial<T>,
  continuousKeys: ReadonlySet<keyof T>
): string | undefined {
  const keys = Object.keys(patch) as Array<keyof T>;
  if (keys.length === 0) return undefined;
  if (keys.every((k) => continuousKeys.has(k))) {
    return `${scope}:${keys.map(String).sort().join(",")}`;
  }
  return undefined;
}

export function getCuesCoalesceKey(prevCues: LyricCue[], nextCues: LyricCue[]): string | undefined {
  if (prevCues.length !== nextCues.length) return undefined;
  let changedTextCueId: string | null = null;
  for (let i = 0; i < prevCues.length; i++) {
    const a = prevCues[i];
    const b = nextCues[i];
    if (a.id !== b.id || a.startSec !== b.startSec || a.endSec !== b.endSec) {
      return undefined;
    }
    if (a.text !== b.text) {
      if (changedTextCueId !== null) return undefined;
      changedTextCueId = a.id;
    }
  }
  return changedTextCueId ? `cue-text:${changedTextCueId}` : undefined;
}
