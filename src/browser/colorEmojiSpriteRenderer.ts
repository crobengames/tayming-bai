import {
  normalizeEndCardConfig,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type ExportConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import {
  buildCueSpriteKey,
  type ColorEmojiCardSprites,
  type ColorEmojiLyricsSprites,
  type ColorEmojiOverlaySprites,
  type RenderedTextSprite,
} from "../shared/colorEmojiSprites";
import { containsEmoji, cuesContainEmoji } from "../shared/emoji";
import { resolveCueFontFamily } from "../shared/fonts";
import { getOutputDimensions } from "../shared/exportTiming";
import { computeMaxCharsPerLine, wrapLyricText } from "../shared/lyricLayout";
import { computeTitleCardLayout } from "../shared/titleCard";
import {
  drawStyledMultilineText,
  ensureFontsLoaded,
  measureStyledMultilineText,
  type DrawStyledMultilineTextParams,
} from "./styledTextCanvas";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function renderSpriteFromLines(
  params: Omit<DrawStyledMultilineTextParams, "ctx" | "anchorX" | "centerY" | "scale">
): RenderedTextSprite | undefined {
  if (params.lines.length === 0) return undefined;

  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 4;
  measureCanvas.height = 4;
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) return undefined;

  const { lineLayouts, maxLineWidth, lineHeight, totalHeight } = measureStyledMultilineText({
    ctx: mctx,
    lines: params.lines,
    fontFamily: params.fontFamily,
    monochromeEmoji: params.monochromeEmoji ?? false,
    fontSizePx: params.fontSizePx,
    bold: params.bold,
  });

  if (maxLineWidth <= 0 || totalHeight <= 0) return undefined;

  const padXBox = params.boxEnabled ? Math.max(5, params.fontSizePx * 0.34) : 0;
  const padYBox = params.boxEnabled ? Math.max(2, params.fontSizePx * 0.14) : 0;
  const marginX = Math.ceil(
    Math.max(
      params.fontSizePx * 0.7,
      padXBox + params.outlineWidth * 2.5 + params.shadowDepth * 3 + 10
    )
  );
  const marginY = Math.ceil(
    Math.max(
      params.fontSizePx * 0.7,
      padYBox + params.outlineWidth * 2.5 + params.shadowDepth * 3 + 10
    )
  );

  const width = Math.max(2, Math.ceil(maxLineWidth + marginX * 2));
  const height = Math.max(2, Math.ceil(totalHeight + marginY * 2));

  const boxLeft =
    params.align === "left"
      ? 0
      : params.align === "right"
        ? -maxLineWidth
        : -maxLineWidth / 2;
  const anchorOffsetX = Math.round(marginX - boxLeft);
  const anchorOffsetY = Math.round(height / 2);

  const lineRects = lineLayouts.map((layout, idx) => {
    const lineStartX =
      params.align === "left"
        ? anchorOffsetX
        : params.align === "right"
          ? anchorOffsetX - layout.lineWidth
          : anchorOffsetX - layout.lineWidth / 2;
    const ly = anchorOffsetY - totalHeight / 2 + idx * lineHeight;
    return {
      x: Math.max(0, Math.floor(lineStartX)),
      y: Math.max(0, Math.floor(ly - lineHeight * 0.15)),
      width: Math.max(1, Math.ceil(layout.lineWidth)),
      height: Math.max(1, Math.ceil(lineHeight * 1.3)),
    };
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;

  drawStyledMultilineText({
    ...params,
    ctx,
    anchorX: anchorOffsetX,
    centerY: anchorOffsetY,
    scale: 1,
  });

  const dataUrl = canvas.toDataURL("image/png");
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return undefined;

  return {
    pngBase64: dataUrl.slice(commaIdx + 1),
    width,
    height,
    anchorOffsetX,
    anchorOffsetY,
    lineRects,
  };
}

function buildCardColorSprites(params: {
  config: CardVisualStyleConfig & { enabled: boolean };
  text: TitleCardText;
  width: number;
  height: number;
}): ColorEmojiCardSprites | undefined {
  const { config, text, width, height } = params;
  if (!config.enabled || config.monochromeEmoji !== false) return undefined;
  if (!containsEmoji(text.title) && !containsEmoji(text.subtext)) return undefined;

  const layout = computeTitleCardLayout({ text, config, width, height });
  if (layout.titleLines.length === 0 && layout.subtextLines.length === 0) return undefined;

  const cardOutline = Math.max(0, config.outlineWidth * layout.scaleFactor);
  const cardShadow = Math.max(0, config.shadowDepth * layout.scaleFactor);
  const useTitleGrad =
    config.titleColorMode === "gradient" && (config.titleGradientColors?.length ?? 0) >= 2;

  const title =
    layout.titleLines.length > 0
      ? renderSpriteFromLines({
          lines: layout.titleLines,
          align: config.align,
          fontFamily: config.fontFamily,
          monochromeEmoji: false,
          fontSizePx: layout.titleFontSize,
          bold: config.titleBold,
          fillColor: config.titleColor,
          gradientColors: useTitleGrad ? config.titleGradientColors : undefined,
          gradientDirection: config.titleGradientDirection,
          opacity: 1,
          outlineWidth: cardOutline,
          outlineColor: config.outlineColor,
          shadowDepth: cardShadow,
          shadowColor: config.shadowColor || "#000000",
          boxEnabled: config.boxEnabled,
          boxColor: config.boxColor,
          boxOpacity: config.boxOpacity,
        })
      : undefined;

  const subtext =
    layout.subtextLines.length > 0
      ? renderSpriteFromLines({
          lines: layout.subtextLines,
          align: config.align,
          fontFamily: config.fontFamily,
          monochromeEmoji: false,
          fontSizePx: layout.subtextFontSize,
          bold: config.subtextBold,
          fillColor: config.subtextColor,
          opacity: clamp(config.subtextOpacity, 0, 1),
          outlineWidth: cardOutline,
          outlineColor: config.outlineColor,
          shadowDepth: cardShadow,
          shadowColor: config.shadowColor || "#000000",
          boxEnabled: config.boxEnabled,
          boxColor: config.boxColor,
          boxOpacity: config.boxOpacity,
        })
      : undefined;

  if (!title && !subtext) return undefined;
  return { title, subtext };
}

/**
 * Pre-renders tight transparent RGBA PNG sprites on an offscreen browser canvas ONLY for
 * enabled text layers whose `monochromeEmoji` is unchecked AND whose text contains emojis.
 * Returns undefined when no layer needs color emoji compositing (zero overhead for default monochrome).
 */
export async function buildColorEmojiOverlaySprites(params: {
  style: LyricsStyleConfig;
  cues: LyricCue[];
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  exportConfig: ExportConfig;
}): Promise<ColorEmojiOverlaySprites | undefined> {
  if (typeof document === "undefined") return undefined;

  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  const normalizedTitleCard = normalizeTitleCardConfig(params.titleCard);
  const normalizedTitleText = normalizeTitleCardText(params.titleCardText);
  const normalizedEndCard = normalizeEndCardConfig(params.endCard);
  const normalizedEndText = normalizeTitleCardText(params.endCardText);

  const needsLyrics =
    normalizedStyle.enabled &&
    normalizedStyle.monochromeEmoji === false &&
    cuesContainEmoji(params.cues);
  const needsTitle =
    normalizedTitleCard.enabled &&
    normalizedTitleCard.monochromeEmoji === false &&
    (containsEmoji(normalizedTitleText.title) || containsEmoji(normalizedTitleText.subtext));
  const needsEnd =
    normalizedEndCard.enabled &&
    normalizedEndCard.monochromeEmoji === false &&
    (containsEmoji(normalizedEndText.title) || containsEmoji(normalizedEndText.subtext));

  if (!needsLyrics && !needsTitle && !needsEnd) {
    return undefined;
  }

  const usedFonts: string[] = [normalizedStyle.fontFamily];
  if (needsLyrics) {
    for (const cue of params.cues) {
      if (cue.fontFamily?.trim()) usedFonts.push(cue.fontFamily.trim());
    }
  }
  if (needsTitle) usedFonts.push(normalizedTitleCard.fontFamily);
  if (needsEnd) usedFonts.push(normalizedEndCard.fontFamily);
  await ensureFontsLoaded(usedFonts);

  const { width, height } = getOutputDimensions(
    params.exportConfig.resolution,
    params.exportConfig.aspectRatio
  );

  const out: ColorEmojiOverlaySprites = {};

  if (needsLyrics) {
    const shortEdge = Math.min(width, height);
    const scaleFactor = shortEdge / 1080;
    const activeFontSize = Math.max(10, normalizedStyle.fontSizePx * scaleFactor);
    const scaledOutline = Math.max(0, normalizedStyle.outlineWidth * scaleFactor);
    const scaledShadow = Math.max(0, normalizedStyle.shadowDepth * scaleFactor);
    const karaokeEnabled = Boolean(normalizedStyle.karaokeEnabled);
    const useGradient =
      !karaokeEnabled &&
      normalizedStyle.textColorMode === "gradient" &&
      (normalizedStyle.textGradientColors?.length ?? 0) >= 2;
    const useKaraokeGradient =
      karaokeEnabled &&
      normalizedStyle.karaokeHighlightColorMode === "gradient" &&
      (normalizedStyle.karaokeHighlightGradientColors?.length ?? 0) >= 2;

    const activeByText: Record<string, RenderedTextSprite> = {};
    const sungByText: Record<string, RenderedTextSprite> = {};
    const contextByText: Record<string, RenderedTextSprite> = {};
    const needsContextSprites =
      normalizedStyle.displayMode !== "single" && normalizedStyle.displayMode !== "videoke-2line";

    for (const cue of params.cues) {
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
      const wrappedText = lines.join("\n");
      const spriteKey = buildCueSpriteKey(wrappedText, cueFont, normalizedStyle.fontFamily);
      if (!wrappedText || activeByText[spriteKey]) continue;

      const activeSprite = renderSpriteFromLines({
        lines,
        align: normalizedStyle.align,
        fontFamily: cueFont,
        monochromeEmoji: false,
        fontSizePx: activeFontSize,
        bold: normalizedStyle.bold,
        fillColor: normalizedStyle.textColor,
        gradientColors: useGradient ? normalizedStyle.textGradientColors : undefined,
        gradientDirection: normalizedStyle.textGradientDirection,
        opacity: 1,
        outlineWidth: scaledOutline,
        outlineColor: normalizedStyle.outlineColor,
        shadowDepth: scaledShadow,
        shadowColor: normalizedStyle.shadowColor || "#000000",
        boxEnabled: normalizedStyle.boxEnabled,
        boxColor: normalizedStyle.boxColor,
        boxOpacity: normalizedStyle.boxOpacity,
      });
      if (activeSprite) {
        activeByText[spriteKey] = activeSprite;
      }

      if (karaokeEnabled) {
        const sungSprite = renderSpriteFromLines({
          lines,
          align: normalizedStyle.align,
          fontFamily: cueFont,
          monochromeEmoji: false,
          fontSizePx: activeFontSize,
          bold: normalizedStyle.bold,
          fillColor: normalizedStyle.karaokeHighlightColor || "#00b4ff",
          gradientColors: useKaraokeGradient
            ? normalizedStyle.karaokeHighlightGradientColors
            : undefined,
          gradientDirection: normalizedStyle.karaokeHighlightGradientDirection,
          opacity: 1,
          outlineWidth: scaledOutline,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: scaledShadow,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
        });
        if (sungSprite) {
          sungByText[spriteKey] = sungSprite;
        }
      }

      if (needsContextSprites) {
        const contextSprite = renderSpriteFromLines({
          lines,
          align: normalizedStyle.align,
          fontFamily: cueFont,
          monochromeEmoji: false,
          fontSizePx: activeFontSize,
          bold: false,
          fillColor: normalizedStyle.textColor,
          opacity: 1,
          outlineWidth: 0,
          outlineColor: normalizedStyle.outlineColor,
          shadowDepth: normalizedStyle.boxEnabled ? 0 : 1.5 * scaleFactor,
          shadowColor: normalizedStyle.shadowColor || "#000000",
          boxEnabled: normalizedStyle.boxEnabled,
          boxColor: normalizedStyle.boxColor,
          boxOpacity: normalizedStyle.boxOpacity,
        });
        if (contextSprite) {
          contextByText[spriteKey] = contextSprite;
        }
      }
    }

    if (Object.keys(activeByText).length > 0) {
      const lyricsSprites: ColorEmojiLyricsSprites = {
        activeByText,
        ...(Object.keys(sungByText).length > 0 ? { sungByText } : {}),
        contextByText,
      };
      out.lyrics = lyricsSprites;
    }
  }

  if (needsTitle) {
    out.titleCard = buildCardColorSprites({
      config: normalizedTitleCard,
      text: normalizedTitleText,
      width,
      height,
    });
  }

  if (needsEnd) {
    out.endCard = buildCardColorSprites({
      config: normalizedEndCard,
      text: normalizedEndText,
      width,
      height,
    });
  }

  if (!out.lyrics && !out.titleCard && !out.endCard) {
    return undefined;
  }
  return out;
}
