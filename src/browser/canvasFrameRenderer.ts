import {
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  type BackgroundConfig,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type GradientDirection,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import {
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../shared/backgroundConfig";
import { hexToRgba } from "../shared/colorUtils";
import {
  computeFadeGainAtTime,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../shared/exportTiming";
import {
  ACTIVE_LINE_HEIGHT_MULT,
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
import { findActiveCueIndex } from "../shared/subtitles";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  type ResolvedCardTimingBase,
  type TitleCardLayoutMetrics,
} from "../shared/titleCard";
import {
  createVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerFrame,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";
import { renderBackgroundToCanvas } from "../utils/backgroundCanvas";
import {
  buildVisualizerFillStyle,
  drawVisualizerMaskToCanvas,
  ensureVisualizerMaskSurface,
  type VisualizerMaskSurface,
} from "../utils/visualizerCanvas";

export interface PreparedFrameRenderer {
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

function buildTextGradient(
  ctx: CanvasRenderingContext2D,
  colors: string[],
  direction: GradientDirection,
  x0: number,
  y0: number,
  w: number,
  h: number
): CanvasGradient {
  const grad =
    direction === "vertical"
      ? ctx.createLinearGradient(0, y0, 0, y0 + Math.max(1, h))
      : ctx.createLinearGradient(x0, 0, x0 + Math.max(1, w), 0);
  const stops = colors.slice(0, 8);
  const last = Math.max(1, stops.length - 1);
  for (let i = 0; i < stops.length; i++) {
    grad.addColorStop(i / last, stops[i]);
  }
  return grad;
}

function drawStyledMultilineText(params: {
  ctx: CanvasRenderingContext2D;
  lines: string[];
  anchorX: number;
  centerY: number;
  align: "left" | "center" | "right";
  fontFamily: string;
  fontSizePx: number;
  bold: boolean;
  fillColor: string;
  gradientColors?: string[];
  gradientDirection?: GradientDirection;
  opacity: number;
  outlineWidth: number;
  outlineColor: string;
  shadowDepth: number;
  shadowColor: string;
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number;
  scale?: number;
}): void {
  const {
    ctx,
    lines,
    anchorX,
    centerY,
    align,
    fontFamily,
    fontSizePx,
    bold,
    fillColor,
    gradientColors,
    gradientDirection = "horizontal",
    opacity,
    outlineWidth,
    outlineColor,
    shadowDepth,
    shadowColor,
    boxEnabled,
    boxColor,
    boxOpacity,
    scale = 1,
  } = params;

  if (lines.length === 0 || opacity <= 0.001) return;

  const lineHeight = fontSizePx * ACTIVE_LINE_HEIGHT_MULT;
  const totalHeight = lines.length * lineHeight;

  ctx.save();
  ctx.globalAlpha *= clamp(opacity, 0, 1);
  ctx.translate(anchorX, centerY);
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }
  ctx.font = `${bold ? 700 : 400} ${fontSizePx}px "${fontFamily}", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";

  // Measure widest line for box & horizontal gradient bounds
  let maxLineWidth = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxLineWidth) maxLineWidth = w;
  }

  const boxLeft =
    align === "left" ? 0 : align === "right" ? -maxLineWidth : -maxLineWidth / 2;
  const boxTop = -totalHeight / 2;

  if (boxEnabled) {
    const padX = Math.max(5, fontSizePx * 0.34);
    const padY = Math.max(2, fontSizePx * 0.14);
    const radius = Math.max(3, fontSizePx * 0.12);
    const rx = boxLeft - padX;
    const ry = boxTop - padY;
    const rw = maxLineWidth + padX * 2;
    const rh = totalHeight + padY * 2;

    ctx.fillStyle = hexToRgba(boxColor, boxOpacity);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(rx, ry, rw, rh, radius);
    } else {
      ctx.rect(rx, ry, rw, rh);
    }
    ctx.fill();
  }

  const useGradient = Array.isArray(gradientColors) && gradientColors.length >= 2;
  const textFill: string | CanvasGradient = useGradient
    ? buildTextGradient(ctx, gradientColors, gradientDirection, boxLeft, boxTop, maxLineWidth, totalHeight)
    : fillColor;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ly = -totalHeight / 2 + (i + 0.5) * lineHeight;

    if (!boxEnabled && shadowDepth > 0) {
      ctx.save();
      ctx.shadowColor = hexToRgba(shadowColor || "#000000", 0.7);
      ctx.shadowOffsetX = shadowDepth;
      ctx.shadowOffsetY = shadowDepth;
      ctx.shadowBlur = shadowDepth * 1.4;
      ctx.fillStyle = outlineWidth > 0 ? outlineColor : fillColor;
      ctx.fillText(line, 0, ly);
      ctx.restore();
    }

    if (!boxEnabled && outlineWidth > 0) {
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = outlineWidth * 2;
      ctx.strokeStyle = outlineColor;
      ctx.strokeText(line, 0, ly);
    }

    ctx.fillStyle = textFill;
    ctx.fillText(line, 0, ly);
  }

  ctx.restore();
}

export function createCanvasFrameRenderer(params: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  clipDurationSec: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  background: BackgroundConfig;
  bgImage: HTMLImageElement | null;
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
}): PreparedFrameRenderer {
  const {
    canvas,
    width,
    height,
    clipDurationSec,
    trimRange,
    fadeConfig,
    bgImage,
    logoImage,
    visualizerTrack,
    clippedCues,
  } = params;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize 2D canvas context for MP4 export.");
  }

  const normalizedBg = normalizeBackgroundConfig(params.background);
  const normalizedLogo = normalizeLogoConfig(params.logo);
  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  const normalizedViz = normalizeVisualizerConfig(params.visualizer);
  const normalizedTitleCard = normalizeTitleCardConfig(params.titleCard);
  const normalizedTitleText = normalizeTitleCardText(params.titleCardText);
  const normalizedEndCard = normalizeEndCardConfig(params.endCard);
  const normalizedEndText = normalizeTitleCardText(params.endCardText);
  const orderedLayers = normalizeLayerOrder(params.layerOrder);

  // 1. Pre-render static background once into an offscreen canvas
  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = width;
  bgCanvas.height = height;
  renderBackgroundToCanvas(bgCanvas, bgImage, normalizedBg);

  // 2. Pre-compute visualizer offscreen canvas + reusable mask surface
  const vizWidth = Math.max(32, Math.round(width * normalizedViz.widthPct));
  const vizHeight = Math.max(16, Math.round(height * normalizedViz.heightPct));
  const vizCanvas = document.createElement("canvas");
  vizCanvas.width = vizWidth;
  vizCanvas.height = vizHeight;
  const vizCtx = vizCanvas.getContext("2d");
  let vizSurface: VisualizerMaskSurface | null = null;
  const vizFillStyle = vizCtx
    ? buildVisualizerFillStyle(vizCtx, vizWidth, vizHeight, normalizedViz)
    : normalizedViz.color;
  const vizFrame: VisualizerFrame = createVisualizerFrame();

  // 3. Pre-wrap cues & pre-build scroll tracks
  const shortEdge = Math.min(width, height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, normalizedStyle.fontSizePx * scaleFactor);
  const dimFontSize = Math.max(8, activeFontSize * INACTIVE_SCALE);
  const scaledOutline = Math.max(0, normalizedStyle.outlineWidth * scaleFactor);
  const scaledShadow = Math.max(0, normalizedStyle.shadowDepth * scaleFactor);

  const maxCharsPerLine = computeMaxCharsPerLine({
    width,
    height,
    fontSizePx: normalizedStyle.fontSizePx,
    maxWidthPct: normalizedStyle.maxWidthPct,
    bold: normalizedStyle.bold,
    fontFamily: normalizedStyle.fontFamily,
  });

  const wrappedCues: WrappedCueEntry[] = clippedCues.map((cue) => {
    const lines = wrapLyricText(cue.text, maxCharsPerLine);
    return {
      cue: { ...cue, text: lines.join("\n") },
      lines,
      lineCount: Math.max(1, lines.length),
    };
  });

  const scrollTracks: ScrollSlotTrack[] =
    normalizedStyle.enabled && normalizedStyle.transitionEffect === "scroll"
      ? buildScrollSlotTracks(
          buildLyricWindows(wrappedCues.map((w) => w.cue)),
          normalizedStyle.displayMode,
          normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280,
          normalizedStyle.inactiveOpacity ?? 0.42,
          wrappedCues.map((w) => w.lineCount)
        )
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
    if (!normalizedViz.enabled || !visualizerTrack || !vizCtx) return;
    const sourceTimeSec = trimRange.startSec + clipTimeSec;
    sampleVisualizerFrameAtTime(visualizerTrack, sourceTimeSec, vizFrame);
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
    ctx.globalAlpha = clamp(normalizedViz.opacity, 0, 1);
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
      normalizedStyle.textColorMode === "gradient" &&
      (normalizedStyle.textGradientColors?.length ?? 0) >= 2;

    if (normalizedStyle.transitionEffect === "scroll") {
      const slots = evaluateScrollTracksAtTime(scrollTracks, clipTimeSec);
      for (const slot of slots) {
        const isActive = slot.role === "active";
        drawStyledMultilineText({
          ctx,
          lines: slot.text.split("\n"),
          anchorX,
          centerY: centerY + slot.yUnits * activeFontSize,
          align: normalizedStyle.align,
          fontFamily: normalizedStyle.fontFamily,
          fontSizePx: activeFontSize,
          bold: Boolean(normalizedStyle.bold && isActive),
          fillColor: normalizedStyle.textColor,
          gradientColors: isActive && useGradient ? normalizedStyle.textGradientColors : undefined,
          gradientDirection: normalizedStyle.textGradientDirection,
          opacity: slot.opacity,
          outlineWidth: isActive ? scaledOutline : 0,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: isActive ? scaledShadow : 1.5 * scaleFactor,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
          scale: slot.scale,
        });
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
        fontFamily: normalizedStyle.fontFamily,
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

    drawStyledMultilineText({
      ctx,
      lines: activeEntry.lines,
      anchorX,
      centerY,
      align: normalizedStyle.align,
      fontFamily: normalizedStyle.fontFamily,
      fontSizePx: activeFontSize,
      bold: normalizedStyle.bold,
      fillColor: normalizedStyle.textColor,
      gradientColors: useGradient ? normalizedStyle.textGradientColors : undefined,
      gradientDirection: normalizedStyle.textGradientDirection,
      opacity: fadeAlpha,
      outlineWidth: scaledOutline,
      outlineColor: normalizedStyle.outlineColor,
      shadowDepth: scaledShadow,
      shadowColor: normalizedStyle.shadowColor || "#000000",
      boxEnabled: normalizedStyle.boxEnabled,
      boxColor: normalizedStyle.boxColor,
      boxOpacity: normalizedStyle.boxOpacity,
    });

    if (showNext && nextEntry) {
      const nextOffset =
        computeNextCenterOffsetUnits(activeEntry.lineCount, nextEntry.lineCount) * activeFontSize;
      drawStyledMultilineText({
        ctx,
        lines: nextEntry.lines,
        anchorX,
        centerY: centerY + nextOffset,
        align: normalizedStyle.align,
        fontFamily: normalizedStyle.fontFamily,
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
    cardConfig: CardVisualStyleConfig & { enabled: boolean; transitionEffect: TitleCardConfig["transitionEffect"] },
    timing: ResolvedCardTimingBase,
    layout: TitleCardLayoutMetrics,
    clipTimeSec: number
  ) => {
    if (!cardConfig.enabled || !timing.shouldRender) return;
    if (layout.titleLines.length === 0 && layout.subtextLines.length === 0) return;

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
      drawStyledMultilineText({
        ctx,
        lines: layout.subtextLines,
        anchorX: 0,
        centerY: layout.subtextCenterOffsetPx,
        align: cardConfig.align,
        fontFamily: cardConfig.fontFamily,
        fontSizePx: layout.subtextFontSize,
        bold: cardConfig.subtextBold,
        fillColor: cardConfig.subtextColor,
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
    ctx.drawImage(bgCanvas, 0, 0);

    for (const layerId of orderedLayers) {
      switch (layerId) {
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
          drawCardLayer(normalizedTitleCard, titleTiming, titleLayout, clipTimeSec);
          break;
        case "endCard":
          drawCardLayer(normalizedEndCard, endTiming, endLayout, clipTimeSec);
          break;
      }
    }

    const { videoAlpha } = computeFadeGainAtTime({
      timeSec: trimRange.startSec + clipTimeSec,
      trimRange,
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
