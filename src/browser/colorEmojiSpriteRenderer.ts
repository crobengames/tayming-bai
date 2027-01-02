import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  collectViewCharBgAssetIds,
  hasAdvancedCardFeatures,
  hasAdvancedLyricsFeatures,
  normalizeEndCardConfig,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  type CardVisualStyleConfig,
  type CharBackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type GradientDirection,
  type LyricCue,
  type LyricsStyleConfig,
  type MediaAsset,
  type SubtextEntryTimingMode,
  type TextAlign,
  type TextIdleConfig,
  type TextTransitionOptions,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import {
  buildCueSpriteKey,
  type AdvancedCardSpriteBundle,
  type AdvancedCharLayoutMetric,
  type AdvancedLyricsSpriteBundle,
  type AdvancedTextBlockPlan,
  type ColorEmojiCardSprites,
  type ColorEmojiLyricsSprites,
  type ColorEmojiOverlaySprites,
  type RenderedTextSprite,
} from "../shared/colorEmojiSprites";
import { hexToRgba } from "../shared/colorUtils";
import { containsEmoji, cuesContainEmoji } from "../shared/emoji";
import { resolveCueFontFamily } from "../shared/fonts";
import { getOutputDimensions } from "../shared/exportTiming";
import { ACTIVE_LINE_HEIGHT_MULT, computeMaxCharsPerLine, wrapLyricText } from "../shared/lyricLayout";
import {
  SCRAMBLE_GLYPH_CHARS,
  type CardTransitionEffect,
  type LyricsTransitionEffect,
} from "../shared/textEffects";
import { computeTitleCardLayout } from "../shared/titleCard";
import {
  measureAdvancedTextBlock,
  resolveCharBgSources,
  type CharBgImageSource,
} from "../utils/advancedTextCanvas";
import {
  drawStyledMultilineText,
  ensureFontsLoaded,
  measureStyledMultilineText,
  type DrawStyledMultilineTextParams,
} from "./styledTextCanvas";
import { loadHtmlImage } from "../utils/mediaUtils";
import { resolveClipCues } from "../shared/exportTiming";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

let sharedSpriteCanvas: HTMLCanvasElement | null = null;

function getScratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!sharedSpriteCanvas) {
    sharedSpriteCanvas = document.createElement("canvas");
  }
  sharedSpriteCanvas.width = w;
  sharedSpriteCanvas.height = h;
  return sharedSpriteCanvas;
}

function canvasToPngBase64(canvas: HTMLCanvasElement): string | null {
  const dataUrl = canvas.toDataURL("image/png");
  const idx = dataUrl.indexOf(",");
  return idx === -1 ? null : dataUrl.slice(idx + 1);
}

/** Encodes a cutout background image/canvas into a compact PNG sprite (capped at 420px long edge). */
function encodeCutoutSourceToSprite(source: CharBgImageSource): RenderedTextSprite | null {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (srcW <= 0 || srcH <= 0) return null;

  const maxEdge = 420;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const w = Math.max(2, Math.round(srcW * scale));
  const h = Math.max(2, Math.round(srcH * scale));
  const canvas = getScratchCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  const pngBase64 = canvasToPngBase64(canvas);
  if (!pngBase64) return null;

  return {
    pngBase64,
    width: w,
    height: h,
    anchorOffsetX: Math.round(w / 2),
    anchorOffsetY: Math.round(h / 2),
  };
}

/** Renders a single character glyph (with stroke, shadow, and solid/gradient color) to a tight RGBA PNG. */
function renderSingleCharGlyphSprite(params: {
  char: string;
  font: string;
  isEmoji: boolean;
  monochromeEmoji: boolean;
  fontSizePx: number;
  charWidth: number;
  fillColor: string;
  gradientColors?: string[];
  gradientDirection?: GradientDirection;
  /** Position of this char inside the block gradient bounding box so multi-stop gradients stay continuous! */
  gradX0: number;
  gradY0: number;
  gradW: number;
  gradH: number;
  charLeftInBlock: number;
  charCenterYInBlock: number;
  outlineWidth: number;
  outlineColor: string;
  shadowDepth: number;
  shadowColor: string;
  boxEnabled: boolean;
}): RenderedTextSprite | null {
  const {
    char,
    font,
    isEmoji,
    monochromeEmoji,
    fontSizePx,
    charWidth,
    fillColor,
    gradientColors,
    gradientDirection = "horizontal",
    gradX0,
    gradY0,
    gradW,
    gradH,
    charLeftInBlock,
    charCenterYInBlock,
    outlineWidth,
    outlineColor,
    shadowDepth,
    shadowColor,
    boxEnabled,
  } = params;

  const pad = Math.ceil(
    Math.max(fontSizePx * 0.45, outlineWidth * 2.5 + shadowDepth * 3 + 8)
  );
  const w = Math.max(4, Math.ceil(Math.max(charWidth, fontSizePx * 0.35) + pad * 2));
  const h = Math.max(4, Math.ceil(fontSizePx * 1.45 + pad * 2));
  const canvas = getScratchCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const drawX = pad;
  const drawY = h / 2;
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const useGrad = Array.isArray(gradientColors) && gradientColors.length >= 2 && (!isEmoji || monochromeEmoji);
  let textFill: string | CanvasGradient = isEmoji && !monochromeEmoji ? "#ffffff" : fillColor;
  if (useGrad && gradientColors) {
    const gx0 = drawX + (gradX0 - charLeftInBlock);
    const gy0 = drawY + (gradY0 - charCenterYInBlock);
    const grad =
      gradientDirection === "vertical"
        ? ctx.createLinearGradient(0, gy0, 0, gy0 + Math.max(1, gradH))
        : ctx.createLinearGradient(gx0, 0, gx0 + Math.max(1, gradW), 0);
    const stops = gradientColors.slice(0, 8);
    const last = Math.max(1, stops.length - 1);
    for (let i = 0; i < stops.length; i++) {
      grad.addColorStop(i / last, stops[i]);
    }
    textFill = grad;
  }

  if (!boxEnabled && shadowDepth > 0) {
    ctx.save();
    ctx.shadowColor = hexToRgba(shadowColor || "#000000", 0.7);
    ctx.shadowOffsetX = shadowDepth;
    ctx.shadowOffsetY = shadowDepth;
    ctx.shadowBlur = shadowDepth * 1.4;
    ctx.fillStyle = outlineWidth > 0 ? outlineColor : fillColor;
    ctx.fillText(char, drawX, drawY);
    ctx.restore();
  }

  if (!boxEnabled && outlineWidth > 0 && (!isEmoji || monochromeEmoji)) {
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.lineWidth = outlineWidth * 2;
    ctx.strokeStyle = outlineColor;
    ctx.strokeText(char, drawX, drawY);
  }

  ctx.fillStyle = textFill;
  ctx.fillText(char, drawX, drawY);

  const pngBase64 = canvasToPngBase64(canvas);
  if (!pngBase64) return null;

  return {
    pngBase64,
    width: w,
    height: h,
    anchorOffsetX: Math.round(drawX + charWidth / 2),
    anchorOffsetY: Math.round(drawY),
  };
}

function buildAdvancedBlockPlan(params: {
  blockId: string;
  role: "title" | "subtext" | "lyric";
  lines: string[];
  align: TextAlign;
  fontFamily: string;
  monochromeEmoji: boolean;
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
  letterSpacingPx: number;
  lineHeightMult: number;
  anchorOffsetX?: number;
  centerOffsetY: number;
  scaleFactor: number;
  transitionEffect: CardTransitionEffect | LyricsTransitionEffect;
  transitionMs: number;
  transitionOptions: TextTransitionOptions;
  entryTimingMode?: SubtextEntryTimingMode;
  idleEffect: TextIdleConfig;
  charBackground: CharBackgroundConfig;
  charBgImages: Readonly<Record<string, HTMLImageElement | null | undefined>>;
  glyphSprites: Record<string, RenderedTextSprite>;
  cutoutSprites: Record<string, RenderedTextSprite>;
  karaokeSung?: {
    highlightColor: string;
    highlightGradientColors?: string[];
    highlightGradientDirection?: GradientDirection;
  };
}): AdvancedTextBlockPlan | null {
  const {
    blockId,
    role,
    lines,
    align,
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
    fillColor,
    gradientColors,
    gradientDirection,
    opacity,
    outlineWidth,
    outlineColor,
    shadowDepth,
    shadowColor,
    boxEnabled,
    boxColor,
    boxOpacity,
    letterSpacingPx,
    lineHeightMult,
    anchorOffsetX,
    centerOffsetY,
    scaleFactor,
    transitionEffect,
    transitionMs,
    transitionOptions,
    entryTimingMode,
    idleEffect,
    charBackground,
    charBgImages,
    glyphSprites,
    cutoutSprites,
    karaokeSung,
  } = params;

  if (lines.length === 0) return null;

  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 4;
  measureCanvas.height = 4;
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) return null;

  const measured = measureAdvancedTextBlock({
    ctx: mctx,
    lines,
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
    letterSpacingPx,
    lineHeightMult,
  });

  // Encode cutout background pool images (deduplicated)
  const charBgPoolKeys: string[] = [];
  if (charBackground.enabled) {
    const sources = resolveCharBgSources(charBackground, charBgImages);
    for (let i = 0; i < sources.length; i++) {
      const key =
        charBackground.source === "custom"
          ? `custom:${charBackground.imageAssetIds[i] ?? i}`
          : `builtin:${charBackground.builtInPresets.join(",")}:${charBackground.tintColor}:${i}`;
      if (!cutoutSprites[key]) {
        const encoded = encodeCutoutSourceToSprite(sources[i]);
        if (encoded) cutoutSprites[key] = encoded;
      }
      if (cutoutSprites[key]) {
        charBgPoolKeys.push(key);
      }
    }
  }

  const useGrad = Array.isArray(gradientColors) && gradientColors.length >= 2;
  const boxLeft =
    align === "left" ? 0 : align === "right" ? -measured.maxLineWidth : -measured.maxLineWidth / 2;
  const boxTop = -measured.totalHeight / 2;
  const styleSig = `${fontFamily}|${Math.round(fontSizePx * 10)}|${bold ? 1 : 0}|${fillColor}|${outlineColor}|${Math.round(outlineWidth * 10)}|${shadowColor}|${Math.round(shadowDepth * 10)}|${boxEnabled ? 1 : 0}`;

  const chars: AdvancedCharLayoutMetric[] = [];
  for (let li = 0; li < measured.lines.length; li++) {
    const mLine = measured.lines[li];
    const lineStartX =
      align === "left" ? 0 : align === "right" ? -mLine.lineWidth : -mLine.lineWidth / 2;
    const ly = -measured.totalHeight / 2 + (li + 0.5) * measured.lineHeight;

    for (const chBox of mLine.chars) {
      if (chBox.token.isWhitespace) {
        chars.push({
          flatIndex: chBox.token.flatIndex,
          lineIndex: li,
          x: chBox.x,
          width: chBox.width,
          isWhitespace: true,
          glyphKey: "",
        });
        continue;
      }

      const charLeftInBlock = lineStartX + chBox.x;
      // When gradient fill is active, quantize position bucket so gradient stays smooth across chars
      const gradBucket = useGrad
        ? `|g:${gradientColors!.join(",")}:${gradientDirection}:${Math.round(charLeftInBlock / 4)}:${Math.round(ly / 4)}`
        : "";
      const glyphKey = `${styleSig}${gradBucket}|${chBox.renderChar}`;

      if (!glyphSprites[glyphKey]) {
        const sp = renderSingleCharGlyphSprite({
          char: chBox.renderChar,
          font: chBox.font,
          isEmoji: chBox.isEmoji,
          monochromeEmoji,
          fontSizePx,
          charWidth: chBox.width,
          fillColor,
          gradientColors: useGrad ? gradientColors : undefined,
          gradientDirection,
          gradX0: boxLeft,
          gradY0: boxTop,
          gradW: measured.maxLineWidth,
          gradH: measured.totalHeight,
          charLeftInBlock,
          charCenterYInBlock: ly,
          outlineWidth,
          outlineColor,
          shadowDepth,
          shadowColor,
          boxEnabled,
        });
        if (sp) glyphSprites[glyphKey] = sp;
      }

      let sungGlyphKey: string | undefined;
      if (karaokeSung && (!chBox.isEmoji || monochromeEmoji)) {
        const useSungGrad =
          Array.isArray(karaokeSung.highlightGradientColors) &&
          karaokeSung.highlightGradientColors.length >= 2;
        const sungGradBucket = useSungGrad
          ? `|sg:${karaokeSung.highlightGradientColors!.join(",")}:${karaokeSung.highlightGradientDirection}:${Math.round(charLeftInBlock / 4)}:${Math.round(ly / 4)}`
          : "";
        sungGlyphKey = `sung|${styleSig}|${karaokeSung.highlightColor}${sungGradBucket}|${chBox.renderChar}`;
        if (!glyphSprites[sungGlyphKey]) {
          const sp = renderSingleCharGlyphSprite({
            char: chBox.renderChar,
            font: chBox.font,
            isEmoji: chBox.isEmoji,
            monochromeEmoji,
            fontSizePx,
            charWidth: chBox.width,
            fillColor: karaokeSung.highlightColor,
            gradientColors: useSungGrad ? karaokeSung.highlightGradientColors : undefined,
            gradientDirection: karaokeSung.highlightGradientDirection,
            gradX0: boxLeft,
            gradY0: boxTop,
            gradW: measured.maxLineWidth,
            gradH: measured.totalHeight,
            charLeftInBlock,
            charCenterYInBlock: ly,
            outlineWidth,
            outlineColor,
            shadowDepth,
            shadowColor,
            boxEnabled,
          });
          if (sp) glyphSprites[sungGlyphKey] = sp;
        }
      }

      chars.push({
        flatIndex: chBox.token.flatIndex,
        lineIndex: li,
        x: chBox.x,
        width: chBox.width,
        isWhitespace: false,
        glyphKey,
        ...(sungGlyphKey ? { sungGlyphKey } : {}),
      });
    }
  }

  let scrambleGlyphKeys: Record<string, string> | undefined;
  if (transitionEffect === "char-scramble") {
    scrambleGlyphKeys = {};
    const primaryFont = `${bold ? 700 : 400} ${fontSizePx}px "${fontFamily}", sans-serif`;
    mctx.font = primaryFont;
    for (const scChar of SCRAMBLE_GLYPH_CHARS) {
      const key = `scr|${styleSig}|${scChar}`;
      if (!glyphSprites[key]) {
        const w = mctx.measureText(scChar).width;
        const sp = renderSingleCharGlyphSprite({
          char: scChar,
          font: primaryFont,
          isEmoji: false,
          monochromeEmoji,
          fontSizePx,
          charWidth: w,
          fillColor,
          gradX0: boxLeft,
          gradY0: boxTop,
          gradW: measured.maxLineWidth,
          gradH: measured.totalHeight,
          charLeftInBlock: 0,
          charCenterYInBlock: 0,
          outlineWidth,
          outlineColor,
          shadowDepth,
          shadowColor,
          boxEnabled,
        });
        if (sp) glyphSprites[key] = sp;
      }
      if (glyphSprites[key]) {
        scrambleGlyphKeys[scChar] = key;
      }
    }
  }

  return {
    blockId,
    role,
    lines,
    align,
    fontSizePx,
    lineHeight: measured.lineHeight,
    maxLineWidth: measured.maxLineWidth,
    totalHeight: measured.totalHeight,
    ...(typeof anchorOffsetX === "number" && Math.abs(anchorOffsetX) > 0.01 ? { anchorOffsetX } : {}),
    centerOffsetY,
    scaleFactor,
    opacity,
    fillColor,
    outlineColor,
    outlineWidth,
    boxEnabled,
    boxColor,
    boxOpacity,
    transitionEffect,
    transitionMs,
    transitionOptions,
    ...(entryTimingMode ? { entryTimingMode } : {}),
    idleEffect,
    charBackground,
    charBgPoolKeys,
    lineWidths: measured.lines.map((l) => l.lineWidth),
    chars,
    ...(scrambleGlyphKeys ? { scrambleGlyphKeys } : {}),
  };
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

  const pngBase64 = canvasToPngBase64(canvas);
  if (!pngBase64) return undefined;

  return {
    pngBase64,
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

  const firstSubBlock = layout.blocks.find((b) => b.role === "subtext");
  const subtext =
    layout.subtextLines.length > 0
      ? renderSpriteFromLines({
          lines: layout.subtextLines,
          align: config.align,
          fontFamily: config.fontFamily,
          monochromeEmoji: false,
          fontSizePx: layout.subtextFontSize,
          bold: config.subtextBold,
          fillColor: firstSubBlock?.color ?? config.titleColor,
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

function buildAdvancedCardSpriteBundle(params: {
  config: CardVisualStyleConfig & {
    enabled: boolean;
    transitionEffect: CardTransitionEffect;
    transitionMs: number;
  };
  text: TitleCardText;
  width: number;
  height: number;
  charBgImages: Readonly<Record<string, HTMLImageElement | null | undefined>>;
}): AdvancedCardSpriteBundle | undefined {
  const { config, text, width, height, charBgImages } = params;
  if (!config.enabled) return undefined;

  const layout = computeTitleCardLayout({ text, config, width, height });
  if (layout.blocks.length === 0) return undefined;

  const cardCenterX = config.x * width;
  const cardBoxW = config.maxWidthPct * width;
  const cardDefaultAnchorX =
    config.align === "left"
      ? cardCenterX - cardBoxW / 2
      : config.align === "right"
        ? cardCenterX + cardBoxW / 2
        : cardCenterX;

  const glyphSprites: Record<string, RenderedTextSprite> = {};
  const cutoutSprites: Record<string, RenderedTextSprite> = {};
  const blocks: AdvancedTextBlockPlan[] = [];

  for (const blk of layout.blocks) {
    const blkOutline = Math.max(0, blk.outlineWidth * layout.scaleFactor);
    const blkShadow = Math.max(0, blk.shadowDepth * layout.scaleFactor);
    const useGrad = blk.colorMode === "gradient" && blk.gradientColors.length >= 2;
    const plan = buildAdvancedBlockPlan({
      blockId: blk.id,
      role: blk.role,
      lines: blk.lines,
      align: blk.align,
      fontFamily: blk.fontFamily,
      monochromeEmoji: config.monochromeEmoji !== false,
      fontSizePx: blk.fontSizePx,
      bold: blk.bold,
      fillColor: blk.color,
      gradientColors: useGrad ? blk.gradientColors : undefined,
      gradientDirection: blk.gradientDirection,
      opacity: blk.opacity,
      outlineWidth: blkOutline,
      outlineColor: blk.outlineColor,
      shadowDepth: blkShadow,
      shadowColor: blk.shadowColor || "#000000",
      boxEnabled: config.boxEnabled,
      boxColor: config.boxColor,
      boxOpacity: config.boxOpacity,
      letterSpacingPx: blk.letterSpacingPx,
      lineHeightMult: blk.lineHeightMult,
      anchorOffsetX: blk.anchorXPx - cardDefaultAnchorX,
      centerOffsetY: blk.centerOffsetPx,
      scaleFactor: layout.scaleFactor,
      transitionEffect: blk.transitionEffect,
      transitionMs: blk.transitionMs,
      transitionOptions: blk.transitionOptions,
      entryTimingMode: blk.entryTimingMode,
      idleEffect: blk.idleEffect,
      charBackground: blk.charBackground,
      charBgImages,
      glyphSprites,
      cutoutSprites,
    });
    if (plan) blocks.push(plan);
  }

  if (blocks.length === 0) return undefined;
  return {
    blocks,
    glyphSprites,
    cutoutSprites,
    subtextEntryOrder: config.subtextEntryOrder,
    subtextSequenceGapMs: config.subtextSequenceGapMs,
  };
}

/**
 * Pre-renders tight transparent RGBA PNG sprites on an offscreen browser canvas for:
 * 1. Color emoji layers (`monochromeEmoji === false` + emojis present), AND
 * 2. Advanced text effect layers (kinetic/typewriter/wipe transitions, idle effects,
 *    character cutout backgrounds, letter spacing, or multi-subtext cards).
 * Returns undefined when no layer needs raster compositing (zero overhead for standard ASS exports).
 */
export async function buildColorEmojiOverlaySprites(params: {
  style: LyricsStyleConfig;
  cues: LyricCue[];
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  exportConfig: ExportConfig;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
}): Promise<ColorEmojiOverlaySprites | undefined> {
  if (typeof document === "undefined") return undefined;

  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  const normalizedTitleCard = normalizeTitleCardConfig(params.titleCard);
  const normalizedTitleText = normalizeTitleCardText(params.titleCardText);
  const normalizedEndCard = normalizeEndCardConfig(params.endCard);
  const normalizedEndText = normalizeTitleCardText(params.endCardText);

  const needsAdvancedLyrics =
    normalizedStyle.enabled && hasAdvancedLyricsFeatures(normalizedStyle) && params.cues.length > 0;
  const needsAdvancedTitle =
    normalizedTitleCard.enabled &&
    hasAdvancedCardFeatures(normalizedTitleCard, normalizedTitleText);
  const needsAdvancedEnd =
    normalizedEndCard.enabled && hasAdvancedCardFeatures(normalizedEndCard, normalizedEndText);

  const needsColorLyrics =
    !needsAdvancedLyrics &&
    normalizedStyle.enabled &&
    normalizedStyle.monochromeEmoji === false &&
    cuesContainEmoji(params.cues);
  const needsColorTitle =
    !needsAdvancedTitle &&
    normalizedTitleCard.enabled &&
    normalizedTitleCard.monochromeEmoji === false &&
    (containsEmoji(normalizedTitleText.title) || containsEmoji(normalizedTitleText.subtext));
  const needsColorEnd =
    !needsAdvancedEnd &&
    normalizedEndCard.enabled &&
    normalizedEndCard.monochromeEmoji === false &&
    (containsEmoji(normalizedEndText.title) || containsEmoji(normalizedEndText.subtext));

  if (
    !needsAdvancedLyrics &&
    !needsAdvancedTitle &&
    !needsAdvancedEnd &&
    !needsColorLyrics &&
    !needsColorTitle &&
    !needsColorEnd
  ) {
    return undefined;
  }

  // Preload all fonts (including custom subtext fonts)
  const usedFonts: string[] = [normalizedStyle.fontFamily];
  if (needsColorLyrics || needsAdvancedLyrics) {
    for (const cue of params.cues) {
      if (cue.fontFamily?.trim()) usedFonts.push(cue.fontFamily.trim());
    }
  }
  if (needsColorTitle || needsAdvancedTitle) {
    usedFonts.push(normalizedTitleCard.fontFamily);
    for (const st of normalizedTitleCard.subtextStyles ?? []) {
      if (st.fontFamily?.trim()) usedFonts.push(st.fontFamily.trim());
    }
  }
  if (needsColorEnd || needsAdvancedEnd) {
    usedFonts.push(normalizedEndCard.fontFamily);
    for (const st of normalizedEndCard.subtextStyles ?? []) {
      if (st.fontFamily?.trim()) usedFonts.push(st.fontFamily.trim());
    }
  }

  // Load any custom character-background images referenced by advanced layers
  const charBgIds =
    needsAdvancedLyrics || needsAdvancedTitle || needsAdvancedEnd
      ? collectViewCharBgAssetIds({
          style: normalizedStyle,
          titleCard: normalizedTitleCard,
          endCard: normalizedEndCard,
        })
      : [];
  const charBgImages: Record<string, HTMLImageElement | null> = {};

  await Promise.all([
    ensureFontsLoaded(usedFonts),
    ...charBgIds.map(async (id) => {
      const url = params.charBgAssets?.[id]?.url || `/api/media/${encodeURIComponent(id)}`;
      charBgImages[id] = await loadHtmlImage(url);
    }),
  ]);

  const { width, height } = getOutputDimensions(
    params.exportConfig.resolution,
    params.exportConfig.aspectRatio
  );

  const out: ColorEmojiOverlaySprites = {};

  if (needsAdvancedLyrics) {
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
    const needsContextSprites =
      normalizedStyle.displayMode !== "single" && normalizedStyle.displayMode !== "videoke-2line";

    const cuesByKey: Record<string, AdvancedTextBlockPlan> = {};
    const contextByKey: Record<string, RenderedTextSprite> = {};
    const glyphSprites: Record<string, RenderedTextSprite> = {};
    const cutoutSprites: Record<string, RenderedTextSprite> = {};

    const hasTrim =
      typeof params.exportConfig.trimStartSec === "number" ||
      typeof params.exportConfig.trimEndSec === "number";
    const cuesToRender = hasTrim
      ? resolveClipCues({
          cues: params.cues,
          offsetMs: params.exportConfig.offsetMs,
          trimStartSec: params.exportConfig.trimStartSec,
          trimEndSec: params.exportConfig.trimEndSec,
        })
      : params.cues;

    for (const cue of cuesToRender) {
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
      if (!wrappedText || cuesByKey[spriteKey]) continue;

      const plan = buildAdvancedBlockPlan({
        blockId: spriteKey,
        role: "lyric",
        lines,
        align: normalizedStyle.align,
        fontFamily: cueFont,
        monochromeEmoji: normalizedStyle.monochromeEmoji !== false,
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
        letterSpacingPx: (normalizedStyle.letterSpacingPx ?? 0) * scaleFactor,
        lineHeightMult: ACTIVE_LINE_HEIGHT_MULT,
        centerOffsetY: 0,
        scaleFactor,
        transitionEffect: normalizedStyle.transitionEffect,
        transitionMs: normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280,
        transitionOptions: normalizedStyle.transitionOptions ?? DEFAULT_TEXT_TRANSITION_OPTIONS,
        idleEffect: normalizedStyle.idleEffect ?? DEFAULT_TEXT_IDLE_CONFIG,
        charBackground: normalizedStyle.charBackground ?? DEFAULT_CHAR_BACKGROUND_CONFIG,
        charBgImages,
        glyphSprites,
        cutoutSprites,
        ...(karaokeEnabled
          ? {
              karaokeSung: {
                highlightColor: normalizedStyle.karaokeHighlightColor || "#00b4ff",
                highlightGradientColors: useKaraokeGradient
                  ? normalizedStyle.karaokeHighlightGradientColors
                  : undefined,
                highlightGradientDirection: normalizedStyle.karaokeHighlightGradientDirection,
              },
            }
          : {}),
      });
      if (plan) cuesByKey[spriteKey] = plan;

      if (needsContextSprites) {
        const ctxSp = renderSpriteFromLines({
          lines,
          align: normalizedStyle.align,
          fontFamily: cueFont,
          monochromeEmoji: normalizedStyle.monochromeEmoji !== false,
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
        if (ctxSp) contextByKey[spriteKey] = ctxSp;
      }
    }

    if (Object.keys(cuesByKey).length > 0) {
      const advLyrics: AdvancedLyricsSpriteBundle = {
        cuesByKey,
        contextByKey,
        glyphSprites,
        cutoutSprites,
      };
      out.advancedLyrics = advLyrics;
    }
  } else if (needsColorLyrics) {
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

  if (needsAdvancedTitle) {
    out.advancedTitleCard = buildAdvancedCardSpriteBundle({
      config: normalizedTitleCard,
      text: normalizedTitleText,
      width,
      height,
      charBgImages,
    });
  } else if (needsColorTitle) {
    out.titleCard = buildCardColorSprites({
      config: normalizedTitleCard,
      text: normalizedTitleText,
      width,
      height,
    });
  }

  if (needsAdvancedEnd) {
    out.advancedEndCard = buildAdvancedCardSpriteBundle({
      config: normalizedEndCard,
      text: normalizedEndText,
      width,
      height,
      charBgImages,
    });
  } else if (needsColorEnd) {
    out.endCard = buildCardColorSprites({
      config: normalizedEndCard,
      text: normalizedEndText,
      width,
      height,
    });
  }

  if (
    !out.lyrics &&
    !out.titleCard &&
    !out.endCard &&
    !out.advancedLyrics &&
    !out.advancedTitleCard &&
    !out.advancedEndCard
  ) {
    return undefined;
  }
  return out;
}
