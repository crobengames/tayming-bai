import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  buildInstrumentalBreakWindows,
  evaluateInstrumentalBreakAtTime,
  hasAdvancedCardFeatures,
  hasAdvancedLyricsFeatures,
  needsTextAudioEnergy,
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  resolveBackgroundClips,
  type BackgroundConfig,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import {
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  isBackgroundImageVisible,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../shared/backgroundConfig";
import {
  computeFadeGainAtTime,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../shared/exportTiming";
import { resolveCueFontFamily } from "../shared/fonts";
import {
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../shared/lyricLayout";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
  type ScrollSlotTrack,
} from "../shared/lyricTimeline";
import {
  buildKaraokeCountdowns,
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  evaluateCountdownAtTime,
  evaluateKaraokeCueAtTime,
  evaluateVideokeTracksAtTime,
  type KaraokeWrappedLine,
} from "../shared/karaoke";
import { findActiveCueIndex } from "../shared/subtitles";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  type ResolvedCardTimingBase,
  type TitleCardLayoutMetrics,
} from "../shared/titleCard";
import { sampleParticleAudioEnergy } from "../shared/particleEngine";
import { getParticleExportRenderSize } from "../shared/particleRenderer";
import {
  computeVisualizerCardVisibilityAlpha,
  createVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerFrame,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";
import {
  renderBackgroundSequenceToCanvas,
  renderBackgroundToCanvas,
  type BgImageSource,
} from "../utils/backgroundCanvas";
import {
  drawHeatWarpedBackgroundToCanvas,
  drawParticlesToCanvas,
  ensureParticleCanvasSurface,
  type HeatWarpScratch,
  type ParticleCanvasSurface,
} from "../utils/particleCanvas";
import {
  buildVisualizerFillStyle,
  drawVisualizerMaskToCanvas,
  ensureVisualizerMaskSurface,
  type VisualizerMaskSurface,
} from "../utils/visualizerCanvas";
import {
  drawCountdownDots,
  drawKaraokeMultilineText,
  drawStyledMultilineText,
} from "./styledTextCanvas";
import { drawAdvancedCard, drawAdvancedTextBlock } from "../utils/advancedTextCanvas";

interface PreparedFrameRenderer {
  width: number;
  height: number;
  renderFrame: (clipTimeSec: number) => void;
}

interface WrappedCueEntry {
  cue: LyricCue;
  lines: string[];
  lineCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createCanvasFrameRenderer(params: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  clipDurationSec: number;
  audioClipDurationSec?: number;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  background: BackgroundConfig;
  bgImage: HTMLImageElement | null;
  bgImages?: Readonly<Record<string, BgImageSource | undefined>>;
  particles?: ParticlesConfig;
  logo: LogoConfig;
  logoImage: HTMLImageElement | null;
  style: LyricsStyleConfig;
  visualizer?: VisualizerConfig;
  visualizerTrack: VisualizerTrackData | null;
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  layerOrder?: OverlayLayerId[];
  clippedCues: LyricCue[];
  charBgImages?: Readonly<Record<string, HTMLImageElement | null | undefined>>;
}): PreparedFrameRenderer {
  const {
    canvas,
    width,
    height,
    clipDurationSec,
    audioClipDurationSec,
    introDeadAirSec = 0,
    outroDeadAirSec = 0,
    trimRange,
    fadeConfig,
    bgImage,
    bgImages,
    logoImage,
    visualizerTrack,
    clippedCues,
    charBgImages,
  } = params;
  const effectiveAudioDur =
    audioClipDurationSec ?? Math.max(0.5, clipDurationSec - introDeadAirSec - outroDeadAirSec);
  const videoFadeTrimRange: ExportTrimRange =
    introDeadAirSec > 0.001 || outroDeadAirSec > 0.001
      ? {
          ...trimRange,
          startSec: 0,
          endSec: clipDurationSec,
          clipDurationSec,
          fullDurationSec: clipDurationSec,
          isTrimmed: false,
          trimStartActive: false,
          trimEndActive: false,
        }
      : trimRange;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize 2D canvas context for MP4 export.");
  }

  const normalizedBg = normalizeBackgroundConfig(params.background);
  const normalizedParticles = normalizeParticlesConfig(params.particles);
  const normalizedLogo = normalizeLogoConfig(params.logo);
  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  const normalizedViz = normalizeVisualizerConfig(params.visualizer);
  const normalizedTitleCard = normalizeTitleCardConfig(params.titleCard);
  const normalizedTitleText = normalizeTitleCardText(params.titleCardText);
  const normalizedEndCard = normalizeEndCardConfig(params.endCard);
  const normalizedEndText = normalizeTitleCardText(params.endCardText);
  const orderedLayers = normalizeLayerOrder(params.layerOrder);

  // 1. Resolve background sequence & prepare offscreen canvas (pre-rendered for single-BG, streaming LRU for multi-BG or trimmed-gap BG)
  const bgClips = resolveBackgroundClips(normalizedBg, clipDurationSec);
  const usesMultiBg =
    bgClips.length > 1 ||
    (bgClips.length === 1 &&
      (bgClips[0].startSec > 0.005 || bgClips[0].endSec < clipDurationSec - 0.05));

  const getClipImage = (assetId: string | undefined): BgImageSource => {
    if (!assetId) return null;
    const fromMap = bgImages?.[assetId];
    if (fromMap) return fromMap;
    if (normalizedBg.imageAssetId === assetId) return bgImage;
    return null;
  };

  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = width;
  bgCanvas.height = height;
  let lastBgSignature = "";
  let bgRevision = 1;

  if (!usesMultiBg) {
    renderBackgroundToCanvas(bgCanvas, bgImage, normalizedBg);
  }

  const hasBgImageVisible = usesMultiBg
    ? bgClips.some(
        (c) =>
          c.mode === "image" &&
          c.imageVisible !== false &&
          Boolean(getClipImage(c.imageAssetId))
      )
    : isBackgroundImageVisible(normalizedBg, Boolean(bgImage && bgImage.naturalWidth > 0));
  const useHeatWarp =
    normalizedParticles.enabled &&
    normalizedParticles.effect === "super-heat" &&
    normalizedParticles.bgHeatWarp &&
    hasBgImageVisible;
  let heatWarpScratch: HeatWarpScratch | null = null;

  // 1b. Pre-allocate offscreen particle canvas + pooled RGBA surface at optimal render scale
  const particleSize = getParticleExportRenderSize(width, height, normalizedParticles.effect);
  let particleCanvas: HTMLCanvasElement | null = null;
  let particleCtx: CanvasRenderingContext2D | null = null;
  let particleSurface: ParticleCanvasSurface | null = null;
  if (normalizedParticles.enabled) {
    particleCanvas = document.createElement("canvas");
    particleCanvas.width = particleSize.renderW;
    particleCanvas.height = particleSize.renderH;
    particleCtx = particleCanvas.getContext("2d");
  }

  // 2. Pre-compute visualizer offscreen canvas + reusable mask surface only when enabled
  const vizWidth = Math.max(32, Math.round(width * normalizedViz.widthPct));
  const vizHeight = Math.max(16, Math.round(height * normalizedViz.heightPct));
  let vizCanvas: HTMLCanvasElement | null = null;
  let vizCtx: CanvasRenderingContext2D | null = null;
  let vizSurface: VisualizerMaskSurface | null = null;
  let vizFillStyle: string | CanvasGradient = normalizedViz.color;
  if (normalizedViz.enabled) {
    vizCanvas = document.createElement("canvas");
    vizCanvas.width = vizWidth;
    vizCanvas.height = vizHeight;
    vizCtx = vizCanvas.getContext("2d");
    vizFillStyle = vizCtx
      ? buildVisualizerFillStyle(vizCtx, vizWidth, vizHeight, normalizedViz)
      : normalizedViz.color;
  }
  const vizFrame: VisualizerFrame = createVisualizerFrame();

  // 3. Pre-wrap cues & pre-build scroll tracks
  const shortEdge = Math.min(width, height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, normalizedStyle.fontSizePx * scaleFactor);
  const dimFontSize = Math.max(8, activeFontSize * INACTIVE_SCALE);
  const scaledOutline = Math.max(0, normalizedStyle.outlineWidth * scaleFactor);
  const scaledShadow = Math.max(0, normalizedStyle.shadowDepth * scaleFactor);

  const wrappedCues: Array<WrappedCueEntry & { fontFamily: string }> = clippedCues.map((cue) => {
    const cueFont = resolveCueFontFamily(cue, normalizedStyle.fontFamily);
    const maxCharsPerLine = computeMaxCharsPerLine({
      width,
      height,
      fontSizePx: normalizedStyle.fontSizePx,
      maxWidthPct: normalizedStyle.maxWidthPct,
      bold: normalizedStyle.bold,
      fontFamily: cueFont,
    });
    const lines = wrapLyricText(cue.text, maxCharsPerLine);
    return {
      cue: { ...cue, text: lines.join("\n") },
      lines,
      lineCount: Math.max(1, lines.length),
      fontFamily: cueFont,
    };
  });

  const getCueFont = (cueIdx: number): string =>
    cueIdx >= 0 && cueIdx < wrappedCues.length
      ? wrappedCues[cueIdx].fontFamily
      : normalizedStyle.fontFamily;

  const karaokeEnabled = Boolean(normalizedStyle.karaokeEnabled);
  const karaokeMode = normalizedStyle.karaokeMode ?? "wipe";
  const karaokeUnit = normalizedStyle.karaokeUnit ?? "syllable";
  const karaokeLeadInMs = normalizedStyle.karaokeLeadInMs ?? 0;
  const karaokeCountdownEnabled = karaokeEnabled && Boolean(normalizedStyle.karaokeCountdownEnabled);
  const isVideokeTwoLine = normalizedStyle.displayMode === "videoke-2line";

  const karaokeLinesByCue: KaraokeWrappedLine[][] = karaokeEnabled
    ? wrappedCues.map((entry) =>
        buildKaraokeLinesForCue({
          cue: entry.cue,
          wrappedLines: entry.lines,
          unit: karaokeUnit,
          leadInMs: karaokeLeadInMs,
        })
      )
    : [];

  const scrollTracks: ScrollSlotTrack[] =
    normalizedStyle.enabled && !isVideokeTwoLine && normalizedStyle.transitionEffect === "scroll"
      ? buildScrollSlotTracks(
          buildLyricWindows(wrappedCues.map((w) => w.cue)),
          normalizedStyle.displayMode,
          normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280,
          normalizedStyle.inactiveOpacity ?? 0.42,
          wrappedCues.map((w) => w.lineCount)
        )
      : [];

  const videokeTracks =
    normalizedStyle.enabled && isVideokeTwoLine
      ? buildVideokeTwoLineTracks(
          wrappedCues,
          normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 240
        )
      : [];

  const countdownWindows =
    normalizedStyle.enabled && karaokeCountdownEnabled
      ? buildKaraokeCountdowns(wrappedCues, {
          displayMode: normalizedStyle.displayMode,
          leadInMs: karaokeLeadInMs,
        })
      : [];

  // 4. Pre-compute Title Card & End Card timing and layout on clipped timeline (clipStartSec = 0)
  const titleTiming = resolveTitleCardTiming({
    config: normalizedTitleCard,
    text: normalizedTitleText,
    shiftedCues: clippedCues,
    clipStartSec: 0,
    clipDurationSec,
    lyricsEnabled: normalizedStyle.enabled,
    lyricsStyleY: normalizedStyle.y,
  });
  const titleLayout = computeTitleCardLayout({
    text: normalizedTitleText,
    config: normalizedTitleCard,
    width,
    height,
  });

  const endTiming = resolveEndCardTiming({
    config: normalizedEndCard,
    text: normalizedEndText,
    shiftedCues: clippedCues,
    clipStartSec: 0,
    clipDurationSec,
    lyricsEnabled: normalizedStyle.enabled,
  });
  const endLayout = computeTitleCardLayout({
    text: normalizedEndText,
    config: normalizedEndCard,
    width,
    height,
  });

  const instrumentalBreakWindows =
    normalizedStyle.enabled && normalizedStyle.instrumentalBreak?.enabled
      ? buildInstrumentalBreakWindows({
          cues: clippedCues,
          config: normalizedStyle.instrumentalBreak,
          countdownWindows,
          titleCardWindow:
            normalizedTitleCard.enabled && titleTiming.shouldRender
              ? { startSec: titleTiming.startSec, endSec: titleTiming.endSec }
              : null,
          endCardWindow:
            normalizedEndCard.enabled && endTiming.shouldRender
              ? { startSec: endTiming.startSec, endSec: endTiming.endSec }
              : null,
          clipStartSec: 0,
        })
      : [];

  const useAdvancedLyrics = hasAdvancedLyricsFeatures(normalizedStyle);
  const useAdvancedTitleCard = hasAdvancedCardFeatures(normalizedTitleCard, normalizedTitleText);
  const useAdvancedEndCard = hasAdvancedCardFeatures(normalizedEndCard, normalizedEndText);
  const needsBeatAudio = needsTextAudioEnergy({
    style: normalizedStyle,
    titleCard: normalizedTitleCard,
    endCard: normalizedEndCard,
  });

  const sampleClipAudioEnergy = (clipTimeSec: number): number => {
    if (!needsBeatAudio || !visualizerTrack) return 0;
    const audioRelSec = clipTimeSec - introDeadAirSec;
    if (audioRelSec < -0.001 || audioRelSec > effectiveAudioDur + 0.001) return 0;
    const sourceTimeSec = trimRange.startSec + audioRelSec;
    const { audioGain } = computeFadeGainAtTime({
      timeSec: sourceTimeSec,
      trimRange,
      fade: fadeConfig,
    });
    return sampleParticleAudioEnergy(visualizerTrack, sourceTimeSec, audioGain);
  };

  const drawParticlesLayer = (clipTimeSec: number) => {
    if (!normalizedParticles.enabled || !particleCanvas || !particleCtx) return;
    const audioRelSec = clipTimeSec - introDeadAirSec;
    const sourceTimeSec = trimRange.startSec + audioRelSec;
    let audioEnergy = 0;
    const inAudioWindow = audioRelSec >= -0.001 && audioRelSec <= effectiveAudioDur + 0.001;
    if (inAudioWindow && visualizerTrack && normalizedParticles.audioReactivity > 0.001) {
      const { audioGain } = computeFadeGainAtTime({
        timeSec: sourceTimeSec,
        trimRange,
        fade: fadeConfig,
      });
      audioEnergy = sampleParticleAudioEnergy(visualizerTrack, sourceTimeSec, audioGain);
    }
    particleSurface = ensureParticleCanvasSurface(
      particleCtx,
      particleSurface,
      particleSize.renderW,
      particleSize.renderH
    );
    drawParticlesToCanvas({
      ctx: particleCtx,
      surface: particleSurface,
      config: normalizedParticles,
      timeSec: trimRange.startSec + clipTimeSec,
      audioEnergy,
    });
    if (particleSize.isScaled) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(particleCanvas, 0, 0, width, height);
      ctx.restore();
    } else {
      ctx.drawImage(particleCanvas, 0, 0);
    }
  };

  const drawLogoLayer = () => {
    if (!normalizedLogo.enabled || !logoImage || logoImage.naturalWidth <= 0) return;
    const drawW = Math.max(8, Math.round(width * normalizedLogo.widthPct));
    const drawH = Math.max(
      8,
      Math.round((logoImage.naturalHeight / logoImage.naturalWidth) * drawW)
    );
    const cx = clamp(normalizedLogo.x, LOGO_POS_MIN, LOGO_POS_MAX) * width;
    const cy = clamp(normalizedLogo.y, LOGO_POS_MIN, LOGO_POS_MAX) * height;
    ctx.save();
    ctx.globalAlpha = clamp(normalizedLogo.opacity, 0, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logoImage, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
    ctx.restore();
  };

  const drawVisualizerLayer = (clipTimeSec: number) => {
    if (!normalizedViz.enabled || !visualizerTrack || !vizCanvas || !vizCtx) return;
    const cardVisAlpha = computeVisualizerCardVisibilityAlpha({
      timeSec: clipTimeSec,
      hideDuringTitleCard: normalizedViz.hideDuringTitleCard,
      hideDuringEndCard: normalizedViz.hideDuringEndCard,
      titleCardEnabled: normalizedTitleCard.enabled,
      titleCardBehavior: normalizedTitleCard.behavior,
      titleCardTiming: titleTiming,
      endCardEnabled: normalizedEndCard.enabled,
      endCardTiming: endTiming,
    });
    if (cardVisAlpha <= 0.002) return;

    const audioRelSec = clipTimeSec - introDeadAirSec;
    if (audioRelSec < -0.001 || audioRelSec > effectiveAudioDur + 0.001) {
      fillSilentVisualizerFrame(vizFrame);
    } else {
      const sourceTimeSec = trimRange.startSec + audioRelSec;
      const { audioGain } = computeFadeGainAtTime({
        timeSec: sourceTimeSec,
        trimRange,
        fade: fadeConfig,
      });
      sampleVisualizerFrameAtTime(visualizerTrack, sourceTimeSec, vizFrame, audioGain);
    }
    vizSurface = ensureVisualizerMaskSurface(vizCtx, vizSurface, vizWidth, vizHeight);
    vizCtx.clearRect(0, 0, vizWidth, vizHeight);
    drawVisualizerMaskToCanvas({
      ctx: vizCtx,
      surface: vizSurface,
      style: normalizedViz.style,
      detailMode: normalizedViz.detailMode,
      fillStyle: vizFillStyle,
      frame: vizFrame,
    });
    const cx = normalizedViz.x * width;
    const cy = normalizedViz.y * height;
    ctx.save();
    ctx.globalAlpha = clamp(normalizedViz.opacity * cardVisAlpha, 0, 1);
    ctx.drawImage(vizCanvas, cx - vizWidth / 2, cy - vizHeight / 2);
    ctx.restore();
  };

  const getAlignedAnchorX = (xPct: number, maxWidthPct: number, align: "left" | "center" | "right") => {
    const centerX = xPct * width;
    const boxW = maxWidthPct * width;
    if (align === "left") return centerX - boxW / 2;
    if (align === "right") return centerX + boxW / 2;
    return centerX;
  };

  const drawLyricsLayer = (clipTimeSec: number) => {
    if (!normalizedStyle.enabled || wrappedCues.length === 0) return;

    const anchorX = getAlignedAnchorX(
      normalizedStyle.x,
      normalizedStyle.maxWidthPct,
      normalizedStyle.align
    );
    const centerY = normalizedStyle.y * height;
    const useGradient =
      !karaokeEnabled &&
      normalizedStyle.textColorMode === "gradient" &&
      (normalizedStyle.textGradientColors?.length ?? 0) >= 2;
    const useKaraokeGradient =
      karaokeEnabled &&
      normalizedStyle.karaokeHighlightColorMode === "gradient" &&
      (normalizedStyle.karaokeHighlightGradientColors?.length ?? 0) >= 2;

    if (karaokeCountdownEnabled) {
      const cd = evaluateCountdownAtTime(countdownWindows, clipTimeSec);
      if (cd) {
        drawCountdownDots({
          ctx,
          anchorX,
          centerY: centerY + cd.yUnits * activeFontSize,
          align: normalizedStyle.align,
          activeFontSize,
          activeDots: cd.activeDots,
          totalDots: cd.totalDots,
          dotColor: normalizedStyle.karaokeCountdownColor || "#ffd400",
          dimColor: normalizedStyle.textColor,
          outlineColor: normalizedStyle.outlineColor,
          outlineWidth: Math.max(1.5 * scaleFactor, scaledOutline),
          opacity: cd.opacity,
        });
      }
    }

    if (instrumentalBreakWindows.length > 0) {
      const activeBreak = evaluateInstrumentalBreakAtTime(instrumentalBreakWindows, clipTimeSec);
      if (activeBreak) {
        drawStyledMultilineText({
          ctx,
          lines: [activeBreak.text],
          anchorX,
          centerY,
          align: normalizedStyle.align,
          fontFamily: normalizedStyle.fontFamily,
          monochromeEmoji: normalizedStyle.monochromeEmoji,
          fontSizePx: activeFontSize * 0.92,
          bold: normalizedStyle.bold,
          fillColor: normalizedStyle.textColor,
          gradientColors: useGradient ? normalizedStyle.textGradientColors : undefined,
          gradientDirection: normalizedStyle.textGradientDirection,
          opacity: activeBreak.opacity,
          outlineWidth: scaledOutline,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: scaledShadow,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
          scale: activeBreak.scale,
        });
      }
    }

    const drawActiveCueLines = (
      cueIdx: number,
      lines: string[],
      cy: number,
      opacity: number,
      scale = 1,
      timingWindow?: { startSec: number; endSec: number; enterSec: number; exitSec: number }
    ) => {
      const cueFont = getCueFont(cueIdx);
      if (useAdvancedLyrics) {
        const evalKLines =
          karaokeEnabled && cueIdx >= 0 && cueIdx < karaokeLinesByCue.length
            ? evaluateKaraokeCueAtTime(karaokeLinesByCue[cueIdx], clipTimeSec, karaokeMode)
            : undefined;
        drawAdvancedTextBlock({
          ctx,
          lines,
          anchorX,
          centerY: cy,
          align: normalizedStyle.align,
          fontFamily: cueFont,
          monochromeEmoji: normalizedStyle.monochromeEmoji,
          fontSizePx: activeFontSize,
          bold: normalizedStyle.bold,
          fillColor: normalizedStyle.textColor,
          gradientColors: useGradient ? normalizedStyle.textGradientColors : undefined,
          gradientDirection: normalizedStyle.textGradientDirection,
          opacity,
          outlineWidth: scaledOutline,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: scaledShadow,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
          letterSpacingPx: (normalizedStyle.letterSpacingPx ?? 0) * scaleFactor,
          scaleFactor,
          scale,
          transitionEffect: timingWindow ? normalizedStyle.transitionEffect : "none",
          transitionOptions: normalizedStyle.transitionOptions ?? DEFAULT_TEXT_TRANSITION_OPTIONS,
          startSec: timingWindow?.startSec ?? -1000,
          endSec: timingWindow?.endSec ?? 1e9,
          enterSec: timingWindow?.enterSec ?? 0,
          exitSec: timingWindow?.exitSec ?? 0,
          playbackSec: clipTimeSec,
          holdAtEndBoundary: true,
          idleEffect: normalizedStyle.idleEffect ?? DEFAULT_TEXT_IDLE_CONFIG,
          audioEnergy: sampleClipAudioEnergy(clipTimeSec),
          charBackground: normalizedStyle.charBackground ?? DEFAULT_CHAR_BACKGROUND_CONFIG,
          charBgImages,
          karaokeLines: evalKLines,
          karaokeHighlightColor: normalizedStyle.karaokeHighlightColor || "#00b4ff",
          karaokeHighlightGradientColors: useKaraokeGradient
            ? normalizedStyle.karaokeHighlightGradientColors
            : undefined,
          karaokeHighlightGradientDirection: normalizedStyle.karaokeHighlightGradientDirection,
        });
        return;
      }
      if (karaokeEnabled && cueIdx >= 0 && cueIdx < karaokeLinesByCue.length) {
        drawKaraokeMultilineText({
          ctx,
          lines,
          karaokeLines: evaluateKaraokeCueAtTime(karaokeLinesByCue[cueIdx], clipTimeSec, karaokeMode),
          anchorX,
          centerY: cy,
          align: normalizedStyle.align,
          fontFamily: cueFont,
          monochromeEmoji: normalizedStyle.monochromeEmoji,
          fontSizePx: activeFontSize,
          bold: normalizedStyle.bold,
          fillColor: normalizedStyle.textColor,
          highlightColor: normalizedStyle.karaokeHighlightColor || "#00b4ff",
          highlightGradientColors: useKaraokeGradient
            ? normalizedStyle.karaokeHighlightGradientColors
            : undefined,
          highlightGradientDirection: normalizedStyle.karaokeHighlightGradientDirection,
          opacity,
          outlineWidth: scaledOutline,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: scaledShadow,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
          scale,
        });
        return;
      }

      drawStyledMultilineText({
        ctx,
        lines,
        anchorX,
        centerY: cy,
        align: normalizedStyle.align,
        fontFamily: cueFont,
        monochromeEmoji: normalizedStyle.monochromeEmoji,
        fontSizePx: activeFontSize,
        bold: normalizedStyle.bold,
        fillColor: normalizedStyle.textColor,
        gradientColors: useGradient ? normalizedStyle.textGradientColors : undefined,
        gradientDirection: normalizedStyle.textGradientDirection,
        opacity,
        outlineWidth: scaledOutline,
        outlineColor: normalizedStyle.outlineColor,
        shadowDepth: scaledShadow,
        shadowColor: normalizedStyle.shadowColor || "#000000",
        boxEnabled: normalizedStyle.boxEnabled,
        boxColor: normalizedStyle.boxColor,
        boxOpacity: normalizedStyle.boxOpacity,
        scale,
      });
    };

    if (isVideokeTwoLine) {
      const waitingOp = Math.max(0.55, normalizedStyle.inactiveOpacity ?? 0.85);
      const slots = evaluateVideokeTracksAtTime(videokeTracks, clipTimeSec, waitingOp);
      for (const slot of slots) {
        drawActiveCueLines(
          slot.cueIndex,
          slot.text.split("\n"),
          centerY + slot.yUnits * activeFontSize,
          slot.opacity,
          1
        );
      }
      return;
    }

    if (normalizedStyle.transitionEffect === "scroll") {
      const slots = evaluateScrollTracksAtTime(scrollTracks, clipTimeSec);
      for (const slot of slots) {
        const isActive = slot.role === "active";
        if (isActive) {
          drawActiveCueLines(
            slot.cueIndex,
            slot.text.split("\n"),
            centerY + slot.yUnits * activeFontSize,
            slot.opacity,
            slot.scale
          );
        } else {
          drawStyledMultilineText({
            ctx,
            lines: slot.text.split("\n"),
            anchorX,
            centerY: centerY + slot.yUnits * activeFontSize,
            align: normalizedStyle.align,
            fontFamily: getCueFont(slot.cueIndex),
            monochromeEmoji: normalizedStyle.monochromeEmoji,
            fontSizePx: activeFontSize,
            bold: false,
            fillColor: normalizedStyle.textColor,
            opacity: slot.opacity,
            outlineWidth: 0,
            outlineColor: normalizedStyle.outlineColor,
            shadowDepth: 1.5 * scaleFactor,
            shadowColor: normalizedStyle.shadowColor || "#000000",
            boxEnabled: normalizedStyle.boxEnabled,
            boxColor: normalizedStyle.boxColor,
            boxOpacity: normalizedStyle.boxOpacity,
            scale: slot.scale,
          });
        }
      }
      return;
    }

    const activeIdx = findActiveCueIndex(clippedCues, clipTimeSec);
    if (activeIdx === -1) return;

    const transitionMs = normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280;
    let fadeAlpha = 1;
    if (normalizedStyle.transitionEffect === "fade" && transitionMs > 0) {
      const cue = clippedCues[activeIdx];
      const fadeSec = transitionMs / 1000;
      const sinceStart = clipTimeSec - cue.startSec;
      const untilEnd = cue.endSec - clipTimeSec;
      if (sinceStart < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, sinceStart / fadeSec));
      if (untilEnd < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, untilEnd / fadeSec));
    }

    const activeEntry = wrappedCues[activeIdx];
    const prevEntry = activeIdx > 0 ? wrappedCues[activeIdx - 1] : null;
    const nextEntry = activeIdx < wrappedCues.length - 1 ? wrappedCues[activeIdx + 1] : null;
    const inactiveOp = (normalizedStyle.inactiveOpacity ?? 0.42) * fadeAlpha;
    const showPrev = normalizedStyle.displayMode === "three-line" && prevEntry;
    const showNext =
      (normalizedStyle.displayMode === "current-next" ||
        normalizedStyle.displayMode === "three-line") &&
      nextEntry;

    if (showPrev && prevEntry) {
      const prevOffset =
        computePrevCenterOffsetUnits(activeEntry.lineCount, prevEntry.lineCount) * activeFontSize;
      drawStyledMultilineText({
        ctx,
        lines: prevEntry.lines,
        anchorX,
        centerY: centerY + prevOffset,
        align: normalizedStyle.align,
        fontFamily: prevEntry.fontFamily,
        monochromeEmoji: normalizedStyle.monochromeEmoji,
        fontSizePx: dimFontSize,
        bold: false,
        fillColor: normalizedStyle.textColor,
        opacity: inactiveOp,
        outlineWidth: 0,
        outlineColor: normalizedStyle.outlineColor,
        shadowDepth: normalizedStyle.boxEnabled ? 0 : 1.5 * scaleFactor,
        shadowColor: "#000000",
        boxEnabled: normalizedStyle.boxEnabled,
        boxColor: normalizedStyle.boxColor,
        boxOpacity: normalizedStyle.boxOpacity,
      });
    }

    const transSec =
      normalizedStyle.transitionEffect === "none" ? 0 : Math.max(0, transitionMs) / 1000;
    const activeCueObj = clippedCues[activeIdx];
    const activeTimingWindow = useAdvancedLyrics
      ? {
          startSec: activeCueObj.startSec,
          endSec: activeCueObj.endSec,
          enterSec: transSec,
          exitSec:
            normalizedStyle.transitionEffect === "fade" ||
            normalizedStyle.transitionOptions?.reverseExit
              ? transSec
              : 0,
        }
      : undefined;
    drawActiveCueLines(
      activeIdx,
      activeEntry.lines,
      centerY,
      useAdvancedLyrics ? 1 : fadeAlpha,
      1,
      activeTimingWindow
    );

    if (showNext && nextEntry) {
      const nextOffset =
        computeNextCenterOffsetUnits(activeEntry.lineCount, nextEntry.lineCount) * activeFontSize;
      drawStyledMultilineText({
        ctx,
        lines: nextEntry.lines,
        anchorX,
        centerY: centerY + nextOffset,
        align: normalizedStyle.align,
        fontFamily: nextEntry.fontFamily,
        monochromeEmoji: normalizedStyle.monochromeEmoji,
        fontSizePx: dimFontSize,
        bold: false,
        fillColor: normalizedStyle.textColor,
        opacity: inactiveOp,
        outlineWidth: 0,
        outlineColor: normalizedStyle.outlineColor,
        shadowDepth: normalizedStyle.boxEnabled ? 0 : 1.5 * scaleFactor,
        shadowColor: "#000000",
        boxEnabled: normalizedStyle.boxEnabled,
        boxColor: normalizedStyle.boxColor,
        boxOpacity: normalizedStyle.boxOpacity,
      });
    }
  };

  const drawCardLayer = (
    cardConfig: CardVisualStyleConfig & {
      enabled: boolean;
      transitionEffect: TitleCardConfig["transitionEffect"];
      transitionMs: number;
    },
    timing: ResolvedCardTimingBase,
    layout: TitleCardLayoutMetrics,
    clipTimeSec: number,
    useAdvanced: boolean
  ) => {
    if (!cardConfig.enabled || !timing.shouldRender) return;
    if (layout.blocks.length === 0) return;

    if (useAdvanced) {
      drawAdvancedCard({
        ctx,
        config: cardConfig,
        timing,
        layout,
        width,
        height,
        playbackSec: clipTimeSec,
        audioEnergy: sampleClipAudioEnergy(clipTimeSec),
        charBgImages,
      });
      return;
    }

    const evaluated = evaluateTitleCardAtTime({
      timing,
      config: cardConfig,
      playbackSec: clipTimeSec,
      titleFontSizePx: layout.titleFontSize,
    });
    if (!evaluated.visible || evaluated.opacity <= 0.001) return;

    const anchorX = getAlignedAnchorX(cardConfig.x, cardConfig.maxWidthPct, cardConfig.align);
    const baseY = cardConfig.y * height + evaluated.translateYPx;
    const cardOutline = Math.max(0, cardConfig.outlineWidth * layout.scaleFactor);
    const cardShadow = Math.max(0, cardConfig.shadowDepth * layout.scaleFactor);
    const useTitleGrad =
      cardConfig.titleColorMode === "gradient" &&
      (cardConfig.titleGradientColors?.length ?? 0) >= 2;

    ctx.save();
    ctx.translate(anchorX, baseY);
    if (Math.abs(evaluated.scale - 1) > 0.001) {
      ctx.scale(evaluated.scale, evaluated.scale);
    }

    if (layout.titleLines.length > 0) {
      drawStyledMultilineText({
        ctx,
        lines: layout.titleLines,
        anchorX: 0,
        centerY: layout.titleCenterOffsetPx,
        align: cardConfig.align,
        fontFamily: cardConfig.fontFamily,
        monochromeEmoji: cardConfig.monochromeEmoji,
        fontSizePx: layout.titleFontSize,
        bold: cardConfig.titleBold,
        fillColor: cardConfig.titleColor,
        gradientColors: useTitleGrad ? cardConfig.titleGradientColors : undefined,
        gradientDirection: cardConfig.titleGradientDirection,
        opacity: evaluated.opacity,
        outlineWidth: cardOutline,
        outlineColor: cardConfig.outlineColor,
        shadowDepth: cardShadow,
        shadowColor: cardConfig.shadowColor || "#000000",
        boxEnabled: cardConfig.boxEnabled,
        boxColor: cardConfig.boxColor,
        boxOpacity: cardConfig.boxOpacity,
      });
    }

    if (layout.subtextLines.length > 0) {
      const firstSubBlock = layout.blocks.find((b) => b.role === "subtext");
      drawStyledMultilineText({
        ctx,
        lines: layout.subtextLines,
        anchorX: 0,
        centerY: layout.subtextCenterOffsetPx,
        align: cardConfig.align,
        fontFamily: cardConfig.fontFamily,
        monochromeEmoji: cardConfig.monochromeEmoji,
        fontSizePx: layout.subtextFontSize,
        bold: cardConfig.subtextBold,
        fillColor: firstSubBlock?.color ?? cardConfig.titleColor,
        opacity: evaluated.opacity * clamp(cardConfig.subtextOpacity, 0, 1),
        outlineWidth: cardOutline,
        outlineColor: cardConfig.outlineColor,
        shadowDepth: cardShadow,
        shadowColor: cardConfig.shadowColor || "#000000",
        boxEnabled: cardConfig.boxEnabled,
        boxColor: cardConfig.boxColor,
        boxOpacity: cardConfig.boxOpacity,
      });
    }

    ctx.restore();
  };

  const renderFrame = (clipTimeSec: number) => {
    ctx.clearRect(0, 0, width, height);

    let frameHasVisibleBgImage = hasBgImageVisible;
    if (usesMultiBg) {
      const seqState = renderBackgroundSequenceToCanvas({
        canvas: bgCanvas,
        clips: bgClips,
        masterTimeSec: clipTimeSec,
        masterDurationSec: clipDurationSec,
        getClipImage,
        fallbackColor: normalizedBg.color,
      });
      frameHasVisibleBgImage = seqState.hasVisibleImage;
      if (seqState.isCrossfading || seqState.signature !== lastBgSignature) {
        lastBgSignature = seqState.signature;
        bgRevision += 1;
      }
    }

    if (useHeatWarp && frameHasVisibleBgImage) {
      heatWarpScratch = drawHeatWarpedBackgroundToCanvas({
        targetCtx: ctx,
        sourceCanvas: bgCanvas,
        sourceRevision: bgRevision,
        targetWidth: width,
        targetHeight: height,
        timeSec: trimRange.startSec + clipTimeSec,
        seed: normalizedParticles.seed,
        strength: normalizedParticles.bgHeatWarpStrength,
        scratch: heatWarpScratch,
        maxWorkLongEdge: Math.max(width, height),
      });
    } else {
      ctx.drawImage(bgCanvas, 0, 0);
    }

    for (const layerId of orderedLayers) {
      switch (layerId) {
        case "particles":
          drawParticlesLayer(clipTimeSec);
          break;
        case "logo":
          drawLogoLayer();
          break;
        case "visualizer":
          drawVisualizerLayer(clipTimeSec);
          break;
        case "lyrics":
          drawLyricsLayer(clipTimeSec);
          break;
        case "titleCard":
          drawCardLayer(
            normalizedTitleCard,
            titleTiming,
            titleLayout,
            clipTimeSec,
            useAdvancedTitleCard
          );
          break;
        case "endCard":
          drawCardLayer(
            normalizedEndCard,
            endTiming,
            endLayout,
            clipTimeSec,
            useAdvancedEndCard
          );
          break;
      }
    }

    const { videoAlpha } = computeFadeGainAtTime({
      timeSec:
        introDeadAirSec > 0.001 || outroDeadAirSec > 0.001
          ? clipTimeSec
          : trimRange.startSec + clipTimeSec,
      trimRange: videoFadeTrimRange,
      fade: fadeConfig,
    });
    if (videoAlpha < 0.999) {
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${(1 - clamp(videoAlpha, 0, 1)).toFixed(4)})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  };

  return { width, height, renderFrame };
}
