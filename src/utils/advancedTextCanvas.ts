import type {
  CardVisualStyleConfig,
  CharBackgroundConfig,
  GradientDirection,
  TextAlign,
  TextIdleConfig,
  TextTransitionOptions,
  TitleCardTransition,
} from "../shared/types";
import { hexToRgba } from "../shared/colorUtils";
import {
  COLOR_EMOJI_FONT_STACK,
  MONOCHROME_EMOJI_FONT_FAMILY,
  containsEmoji,
  toMonochromeEmojiText,
} from "../shared/emoji";
import { sanitizeCssFontFamily } from "../shared/fonts";
import type { KaraokeEvaluatedLine } from "../shared/karaoke";
import {
  evaluateBlockIdleAtTime,
  evaluateBlockTransitionAtTime,
  evaluateCharIdleAtTime,
  evaluateCharTransitionTransform,
  getCharBgPoolCount,
  isWipeTransition,
  resolveCharBgTiles,
  tokenizeTextLines,
  type CardTransitionEffect,
  type EvaluatedBlockIdle,
  type LyricsTransitionEffect,
  type ResolvedCharBgTile,
  type TextCharToken,
  type TokenizedTextBlock,
} from "../shared/textEffects";
import {
  TITLE_CARD_SLIDE_OFFSET_MULT,
  TITLE_CARD_ZOOM_MIN_SCALE,
  resolveCardBlockTimings,
  type ResolvedCardTimingBase,
  type TitleCardLayoutMetrics,
} from "../shared/titleCard";
import { getBuiltInCharBgTexture } from "./charBgTextures";

export type CharBgImageSource = HTMLImageElement | HTMLCanvasElement;

export interface MeasuredCharBox {
  token: TextCharToken;
  renderChar: string;
  isEmoji: boolean;
  font: string;
  /** Left X relative to line start (before alignment offset). */
  x: number;
  width: number;
  centerX: number;
}

export interface MeasuredAdvancedLine {
  lineIndex: number;
  lineWidth: number;
  chars: MeasuredCharBox[];
}

export interface MeasuredAdvancedBlock {
  tokenBlock: TokenizedTextBlock;
  lines: MeasuredAdvancedLine[];
  maxLineWidth: number;
  lineHeight: number;
  totalHeight: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildPrimaryFont(fontFamily: string, fontSizePx: number, bold: boolean): string {
  const safeFamily = sanitizeCssFontFamily(fontFamily, "Segoe UI");
  return `${bold ? 700 : 400} ${fontSizePx}px "${safeFamily}", sans-serif`;
}

function buildMonoEmojiFont(fontSizePx: number, bold: boolean): string {
  return `${bold ? 700 : 400} ${fontSizePx}px "${MONOCHROME_EMOJI_FONT_FAMILY}", sans-serif`;
}

function buildColorEmojiFont(fontSizePx: number): string {
  return `400 ${fontSizePx}px ${COLOR_EMOJI_FONT_STACK}`;
}

function buildGradient(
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

const MAX_MEASURE_CACHE_ENTRIES = 64;
const measureBlockCache = new Map<string, MeasuredAdvancedBlock>();
const charBgTilesCache = new Map<string, ResolvedCharBgTile[]>();
const tokenGraphemeLenCache = new Map<string, number>();

function lruGet<K, V>(map: Map<K, V>, key: K): V | undefined {
  const hit = map.get(key);
  if (hit !== undefined) {
    map.delete(key);
    map.set(key, hit);
  }
  return hit;
}

function lruSet<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function getCachedTokenGraphemeLen(text: string): number {
  const hit = lruGet(tokenGraphemeLenCache, text);
  if (hit !== undefined) return hit;
  const len = tokenizeTextLines([text]).tokens.length;
  lruSet(tokenGraphemeLenCache, text, len, 256);
  return len;
}

function getCachedCharBgTiles(
  tokenBlock: TokenizedTextBlock,
  linesKey: string,
  config: CharBackgroundConfig,
  poolLength: number
): ResolvedCharBgTile[] {
  const segKey =
    config.targetMode === "custom"
      ? (config.customSegments ?? [])
          .map((s) => `${s.start}:${s.end}:${s.enabled ? 1 : 0}:${s.imageIndex ?? ""}`)
          .join(";")
      : "";
  const key = `${linesKey}|${config.targetMode}|${config.assignmentMode}|${config.seed}|${config.jitterRotationDeg}|${config.scaleVariance}|${config.jitterOffsetPx}|${poolLength}|${segKey}`;
  const hit = lruGet(charBgTilesCache, key);
  if (hit) return hit;
  const tiles = resolveCharBgTiles(tokenBlock, config, poolLength);
  lruSet(charBgTilesCache, key, tiles, MAX_MEASURE_CACHE_ENTRIES);
  return tiles;
}

/**
 * Measures kerning-aware character positions across wrapped lines with configurable
 * `letterSpacingPx` and emoji font routing. Results are bounded-LRU cached.
 */
export function measureAdvancedTextBlock(params: {
  ctx: CanvasRenderingContext2D;
  lines: readonly string[];
  fontFamily: string;
  monochromeEmoji: boolean;
  fontSizePx: number;
  bold: boolean;
  letterSpacingPx: number;
  lineHeightMult: number;
}): MeasuredAdvancedBlock {
  const {
    ctx,
    lines,
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
    letterSpacingPx,
    lineHeightMult,
  } = params;

  const cacheKey = `${lines.join("\n")}|${fontFamily}|${monochromeEmoji ? 1 : 0}|${Math.round(fontSizePx * 4)}|${bold ? 1 : 0}|${Math.round(letterSpacingPx * 4)}|${Math.round(lineHeightMult * 100)}`;
  const cached = lruGet(measureBlockCache, cacheKey);
  if (cached) return cached;

  const primaryFont = buildPrimaryFont(fontFamily, fontSizePx, bold);
  const monoFont = buildMonoEmojiFont(fontSizePx, bold);
  const colorFont = buildColorEmojiFont(fontSizePx);
  const tokenBlock = tokenizeTextLines(lines);
  const lineHeight = fontSizePx * Math.max(0.85, lineHeightMult);
  const totalHeight = Math.max(1, lines.length) * lineHeight;
  let maxLineWidth = 0;

  const measuredLines: MeasuredAdvancedLine[] = tokenBlock.lineTokens.map((lTokens, lineIndex) => {
    const chars: MeasuredCharBox[] = [];
    let cursorX = 0;

    // Fast kerning-accurate measurement for contiguous primary-font runs
    let primaryPrefix = "";
    let primaryPrevWidth = 0;

    for (let i = 0; i < lTokens.length; i++) {
      const tok = lTokens[i];
      const isEmoji = !tok.isWhitespace && containsEmoji(tok.char);
      const font = !isEmoji ? primaryFont : monochromeEmoji ? monoFont : colorFont;
      const renderChar = isEmoji && monochromeEmoji ? toMonochromeEmojiText(tok.char) : tok.char;

      let width: number;
      if (!isEmoji) {
        ctx.font = primaryFont;
        const nextPrefix = primaryPrefix + renderChar;
        const nextWidth = ctx.measureText(nextPrefix).width;
        width = Math.max(0, nextWidth - primaryPrevWidth);
        primaryPrefix = nextPrefix;
        primaryPrevWidth = nextWidth;
      } else {
        primaryPrefix = "";
        primaryPrevWidth = 0;
        ctx.font = font;
        width = ctx.measureText(renderChar).width;
      }

      chars.push({
        token: tok,
        renderChar,
        isEmoji,
        font,
        x: cursorX,
        width,
        centerX: cursorX + width / 2,
      });

      cursorX += width;
      if (i < lTokens.length - 1) {
        cursorX += letterSpacingPx;
      }
    }

    const lineWidth = Math.max(0, cursorX);
    if (lineWidth > maxLineWidth) maxLineWidth = lineWidth;
    return { lineIndex, lineWidth, chars };
  });

  const result: MeasuredAdvancedBlock = {
    tokenBlock,
    lines: measuredLines,
    maxLineWidth,
    lineHeight,
    totalHeight,
  };
  lruSet(measureBlockCache, cacheKey, result, MAX_MEASURE_CACHE_ENTRIES);
  return result;
}

export function resolveCharBgSources(
  config: CharBackgroundConfig,
  customImagesById?: Readonly<Record<string, HTMLImageElement | null | undefined>>
): CharBgImageSource[] {
  if (!config.enabled) return [];
  if (config.source === "custom") {
    const out: CharBgImageSource[] = [];
    for (const id of config.imageAssetIds) {
      const img = customImagesById?.[id];
      if (img && img.complete && img.naturalWidth > 0) {
        out.push(img);
      }
    }
    return out;
  }
  const presets = config.builtInPresets.length > 0 ? config.builtInPresets : ["paper-tile" as const];
  // Provide 3 subtle organic shape variants per selected built-in preset so adjacent tiles vary naturally
  const out: CharBgImageSource[] = [];
  if (presets.length === 1) {
    for (let v = 0; v < 3; v++) {
      out.push(getBuiltInCharBgTexture(presets[0], config.tintColor, v));
    }
  } else {
    for (let i = 0; i < presets.length; i++) {
      out.push(getBuiltInCharBgTexture(presets[i], config.tintColor, i));
    }
  }
  return out;
}

function drawFittedImage(
  ctx: CanvasRenderingContext2D,
  img: CharBgImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  fitMode: CharBackgroundConfig["fitMode"]
): void {
  const srcW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const srcH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  if (srcW <= 0 || srcH <= 0 || w <= 0 || h <= 0) return;

  if (fitMode === "stretch") {
    ctx.drawImage(img, x, y, w, h);
    return;
  }

  const srcAspect = srcW / srcH;
  const dstAspect = w / h;

  if (fitMode === "contain") {
    let dw = w;
    let dh = h;
    if (srcAspect > dstAspect) {
      dh = w / srcAspect;
    } else {
      dw = h * srcAspect;
    }
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    return;
  }

  // fitMode === "cover"
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

// Reusable scratch canvases for glitch post-processing (zero per-frame allocations)
let glitchBaseCanvas: HTMLCanvasElement | null = null;
let glitchTintCanvas: HTMLCanvasElement | null = null;

function ensureScratchCanvas(
  slot: "base" | "tint",
  w: number,
  h: number
): HTMLCanvasElement {
  let c = slot === "base" ? glitchBaseCanvas : glitchTintCanvas;
  if (!c) {
    c = document.createElement("canvas");
    if (slot === "base") glitchBaseCanvas = c;
    else glitchTintCanvas = c;
  }
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  return c;
}

function compositeGlitchPostPass(params: {
  targetCtx: CanvasRenderingContext2D;
  sourceCanvas: HTMLCanvasElement;
  srcW: number;
  srcH: number;
  dstX: number;
  dstY: number;
  idle: EvaluatedBlockIdle;
}): void {
  const { targetCtx, sourceCanvas, srcW, srcH, dstX, dstY, idle } = params;
  const split = idle.rgbSplitPx;

  // 1. Chromatic red/cyan offset ghosts
  if (split > 0.5) {
    const tintCanvas = ensureScratchCanvas("tint", srcW, srcH);
    const tctx = tintCanvas.getContext("2d");
    if (tctx) {
      const drawChannel = (color: string, offsetX: number, offsetY: number) => {
        tctx.clearRect(0, 0, srcW, srcH);
        tctx.globalCompositeOperation = "source-over";
        tctx.drawImage(sourceCanvas, 0, 0, srcW, srcH, 0, 0, srcW, srcH);
        tctx.globalCompositeOperation = "source-in";
        tctx.fillStyle = color;
        tctx.fillRect(0, 0, srcW, srcH);
        tctx.globalCompositeOperation = "source-over";
        targetCtx.save();
        targetCtx.globalAlpha *= 0.45;
        targetCtx.drawImage(tintCanvas, 0, 0, srcW, srcH, dstX + offsetX, dstY + offsetY, srcW, srcH);
        targetCtx.restore();
      };
      drawChannel("#ff1e56", -split, -split * 0.2);
      drawChannel("#00f0ff", split, split * 0.2);
    }
  }

  // 2. Main crisp image
  targetCtx.drawImage(sourceCanvas, 0, 0, srcW, srcH, dstX, dstY, srcW, srcH);

  // 3. Horizontal glitch slices shifted left/right
  for (const slice of idle.glitchSlices) {
    const sy = Math.max(0, Math.min(srcH - 1, Math.floor(slice.yFrac * srcH)));
    const sh = Math.max(2, Math.min(srcH - sy, Math.round(slice.hFrac * srcH)));
    if (sh <= 0) continue;
    targetCtx.drawImage(
      sourceCanvas,
      0,
      sy,
      srcW,
      sh,
      dstX + slice.offsetPx,
      dstY + sy,
      srcW,
      sh
    );
  }
}

export interface DrawAdvancedTextBlockParams {
  ctx: CanvasRenderingContext2D;
  lines: readonly string[];
  anchorX: number;
  centerY: number;
  align: TextAlign;
  fontFamily: string;
  monochromeEmoji?: boolean;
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
  letterSpacingPx?: number;
  lineHeightMult?: number;
  scaleFactor?: number;
  scale?: number;
  transitionEffect: CardTransitionEffect | LyricsTransitionEffect;
  transitionOptions: TextTransitionOptions;
  startSec: number;
  endSec: number;
  enterSec: number;
  exitSec: number;
  playbackSec: number;
  holdAtEndBoundary?: boolean;
  idleEffect: TextIdleConfig;
  audioEnergy?: number;
  charBackground: CharBackgroundConfig;
  charBgImages?: Readonly<Record<string, HTMLImageElement | null | undefined>>;
  /** Optional karaoke evaluated lines for Lyrics karaoke + idle/cutout combination. */
  karaokeLines?: KaraokeEvaluatedLine[];
  karaokeHighlightColor?: string;
  karaokeHighlightGradientColors?: string[];
  karaokeHighlightGradientDirection?: GradientDirection;
}

/**
 * Unified 2D Canvas renderer for any text block (Main Title, Subtext, or Lyric Cue)
 * supporting per-character transitions, directional wipes, 8 still/idle effects,
 * and overlapping paper-cutout character/segment backgrounds.
 */
export function drawAdvancedTextBlock(params: DrawAdvancedTextBlockParams): void {
  const {
    ctx,
    lines,
    anchorX,
    centerY,
    align,
    fontFamily,
    monochromeEmoji = true,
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
    letterSpacingPx = 0,
    lineHeightMult = 1.22,
    scaleFactor = 1,
    scale = 1,
    transitionEffect,
    transitionOptions,
    startSec,
    endSec,
    enterSec,
    exitSec,
    playbackSec,
    holdAtEndBoundary = false,
    idleEffect,
    audioEnergy = 0,
    charBackground,
    charBgImages,
    karaokeLines,
    karaokeHighlightColor,
    karaokeHighlightGradientColors,
    karaokeHighlightGradientDirection = "horizontal",
  } = params;

  if (lines.length === 0 || opacity <= 0.002) return;

  const measured = measureAdvancedTextBlock({
    ctx,
    lines,
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
    letterSpacingPx,
    lineHeightMult,
  });

  if (measured.maxLineWidth <= 0 && measured.tokenBlock.totalFlatChars === 0) return;

  const blockTrans = evaluateBlockTransitionAtTime({
    effect: transitionEffect,
    options: transitionOptions,
    startSec,
    endSec,
    enterSec,
    exitSec,
    playbackSec,
    fontSizePx,
    tokenBlock: measured.tokenBlock,
    holdAtEndBoundary,
    slideOffsetMult: TITLE_CARD_SLIDE_OFFSET_MULT,
    zoomMinScale: TITLE_CARD_ZOOM_MIN_SCALE,
  });

  if (!blockTrans.visible || blockTrans.blockOpacity <= 0.002) return;

  const blockIdle = evaluateBlockIdleAtTime({
    config: idleEffect,
    timeSec: playbackSec,
    fontSizePx,
    audioEnergy,
  });

  const finalBlockOpacity = clamp(opacity * blockTrans.blockOpacity * blockIdle.opacityMult, 0, 1);
  if (finalBlockOpacity <= 0.002) return;

  const boxLeft =
    align === "left" ? 0 : align === "right" ? -measured.maxLineWidth : -measured.maxLineWidth / 2;
  const boxTop = -measured.totalHeight / 2;

  const padBgX = charBackground.enabled ? charBackground.paddingX * scaleFactor : 0;
  const padBgY = charBackground.enabled ? charBackground.paddingY * scaleFactor : 0;
  const hasGlitchPass =
    idleEffect.effect === "glitch" && (blockIdle.rgbSplitPx > 0.5 || blockIdle.glitchSlices.length > 0);

  const renderInner = (targetCtx: CanvasRenderingContext2D, originX: number, originY: number) => {
    targetCtx.save();
    targetCtx.translate(originX, originY);

    const totalScaleX = scale * blockTrans.blockScale * blockIdle.scaleX;
    const totalScaleY = scale * blockTrans.blockScale * blockIdle.scaleY;
    if (Math.abs(totalScaleX - 1) > 0.001 || Math.abs(totalScaleY - 1) > 0.001) {
      targetCtx.scale(totalScaleX, totalScaleY);
    }
    if (Math.abs(blockIdle.rotationRad) > 0.0005) {
      targetCtx.rotate(blockIdle.rotationRad);
    }

    // Apply directional wipe clip if active
    if (blockTrans.clipRect && isWipeTransition(transitionEffect)) {
      const marginX = Math.max(fontSizePx * 0.6, padBgX + outlineWidth * 3 + 12);
      const marginY = Math.max(fontSizePx * 0.6, padBgY + outlineWidth * 3 + 12);
      const rx0 = boxLeft - marginX;
      const ry0 = boxTop - marginY;
      const rw = measured.maxLineWidth + marginX * 2;
      const rh = measured.totalHeight + marginY * 2;
      const cx0 = rx0 + blockTrans.clipRect.x0 * rw;
      const cy0 = ry0 + blockTrans.clipRect.y0 * rh;
      const cw = Math.max(0, (blockTrans.clipRect.x1 - blockTrans.clipRect.x0) * rw);
      const ch = Math.max(0, (blockTrans.clipRect.y1 - blockTrans.clipRect.y0) * rh);
      targetCtx.beginPath();
      targetCtx.rect(cx0, cy0, cw, ch);
      targetCtx.clip();
    }

    // Optional solid background box
    if (boxEnabled) {
      const padX = Math.max(5, fontSizePx * 0.34);
      const padY = Math.max(2, fontSizePx * 0.14);
      const radius = Math.max(3, fontSizePx * 0.12);
      targetCtx.fillStyle = hexToRgba(boxColor, boxOpacity);
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === "function") {
        targetCtx.roundRect(
          boxLeft - padX,
          boxTop - padY,
          measured.maxLineWidth + padX * 2,
          measured.totalHeight + padY * 2,
          radius
        );
      } else {
        targetCtx.rect(
          boxLeft - padX,
          boxTop - padY,
          measured.maxLineWidth + padX * 2,
          measured.totalHeight + padY * 2
        );
      }
      targetCtx.fill();
    }

    // Precompute per-char combined transform & position lookup by flatIndex
    interface CharDrawState {
      box: MeasuredCharBox;
      lineStartX: number;
      ly: number;
      visible: boolean;
      opacity: number;
      dx: number;
      dy: number;
      scaleX: number;
      scaleY: number;
      rotationRad: number;
      blurPx: number;
      renderChar: string;
    }

    const statesByFlat = new Map<number, CharDrawState>();
    const allStates: CharDrawState[] = [];

    for (let li = 0; li < measured.lines.length; li++) {
      const mLine = measured.lines[li];
      const ly = -measured.totalHeight / 2 + (li + 0.5) * measured.lineHeight;
      const lineStartX =
        align === "left" ? 0 : align === "right" ? -mLine.lineWidth : -mLine.lineWidth / 2;

      for (const chBox of mLine.chars) {
        const trans = evaluateCharTransitionTransform({
          effect: transitionEffect,
          options: transitionOptions,
          blockEval: blockTrans,
          token: chBox.token,
          tokenBlock: measured.tokenBlock,
          fontSizePx,
          playbackSec,
          seed: idleEffect.seed || 2027,
        });
        const idle = evaluateCharIdleAtTime({
          config: idleEffect,
          timeSec: playbackSec,
          charIndex: chBox.token.flatIndex,
          fontSizePx,
        });

        const st: CharDrawState = {
          box: chBox,
          lineStartX,
          ly,
          visible: trans.visible,
          opacity: clamp(trans.opacity * idle.opacityMult, 0, 1),
          dx: trans.dx + idle.dx,
          dy: trans.dy + idle.dy,
          scaleX: trans.scaleX * idle.scaleX,
          scaleY: trans.scaleY * idle.scaleY,
          rotationRad: trans.rotationRad + idle.rotationRad,
          blurPx: trans.blurPx,
          renderChar: trans.overrideChar ?? chBox.renderChar,
        };
        statesByFlat.set(chBox.token.flatIndex, st);
        allStates.push(st);
      }
    }

    // Pass 1: Character / Segment Background Cutouts (behind characters!)
    const bgSources = resolveCharBgSources(charBackground, charBgImages);
    if (bgSources.length > 0 && getCharBgPoolCount(charBackground) > 0) {
      const tiles = getCachedCharBgTiles(
        measured.tokenBlock,
        lines.join("\n"),
        charBackground,
        bgSources.length
      );
      for (const tile of tiles) {
        let minLeft = Infinity;
        let maxRight = -Infinity;
        let tileLy = 0;
        let sumDx = 0;
        let sumDy = 0;
        let sumRot = 0;
        let sumScaleX = 0;
        let sumScaleY = 0;
        let maxCharOp = 0;
        let visCount = 0;

        for (const fIdx of tile.flatIndices) {
          const st = statesByFlat.get(fIdx);
          if (!st) continue;
          const absLeft = st.lineStartX + st.box.x;
          const absRight = absLeft + st.box.width;
          if (absLeft < minLeft) minLeft = absLeft;
          if (absRight > maxRight) maxRight = absRight;
          tileLy = st.ly;
          if (st.visible && st.opacity > 0.005) {
            sumDx += st.dx;
            sumDy += st.dy;
            sumRot += st.rotationRad;
            sumScaleX += st.scaleX;
            sumScaleY += st.scaleY;
            if (st.opacity > maxCharOp) maxCharOp = st.opacity;
            visCount++;
          }
        }

        if (visCount === 0 || !Number.isFinite(minLeft) || maxRight <= minLeft) continue;

        const img = bgSources[tile.imageSlotIndex % bgSources.length];
        const avgDx = sumDx / visCount;
        const avgDy = sumDy / visCount;
        const avgRot = sumRot / visCount;
        const avgSx = sumScaleX / visCount;
        const avgSy = sumScaleY / visCount;

        const tileW = (maxRight - minLeft + padBgX * 2) * tile.scaleFactor;
        const tileH = (fontSizePx * 1.05 + padBgY * 2) * tile.scaleFactor;
        const tileCx = (minLeft + maxRight) / 2 + tile.offsetXRefPx * scaleFactor + avgDx;
        const tileCy = tileLy + tile.offsetYRefPx * scaleFactor + avgDy;

        targetCtx.save();
        targetCtx.globalAlpha *= clamp(charBackground.opacity * maxCharOp, 0, 1);
        targetCtx.translate(tileCx, tileCy);
        targetCtx.rotate(tile.rotationRad + avgRot);
        if (Math.abs(avgSx - 1) > 0.002 || Math.abs(avgSy - 1) > 0.002) {
          targetCtx.scale(avgSx, avgSy);
        }
        drawFittedImage(targetCtx, img, -tileW / 2, -tileH / 2, tileW, tileH, charBackground.fitMode);
        targetCtx.restore();
      }
    }

    // Pass 2: Characters (shadow + outline + solid/gradient fill + optional karaoke sweep)
    const useGradient = Array.isArray(gradientColors) && gradientColors.length >= 2;
    const textFill: string | CanvasGradient = useGradient
      ? buildGradient(
          targetCtx,
          gradientColors,
          gradientDirection,
          boxLeft,
          boxTop,
          measured.maxLineWidth,
          measured.totalHeight
        )
      : fillColor;

    // Optional karaoke per-character progress map
    const useKaraoke = Boolean(karaokeLines && karaokeLines.length > 0 && karaokeHighlightColor);
    const karaokeProgressByFlat = new Map<number, number>();
    if (useKaraoke && karaokeLines) {
      for (let li = 0; li < karaokeLines.length; li++) {
        const kLine = karaokeLines[li];
        const mLine = measured.lines[li];
        if (!mLine) continue;
        let charPos = 0;
        for (const kTok of kLine.tokens) {
          const gLen = getCachedTokenGraphemeLen(kTok.text);
          for (let g = 0; g < gLen; g++) {
            const cBox = mLine.chars[charPos++];
            if (!cBox) break;
            const frac = gLen <= 1 ? kTok.progress : clamp(kTok.progress * gLen - g, 0, 1);
            karaokeProgressByFlat.set(cBox.token.flatIndex, frac);
          }
        }
      }
    }

    const karaokeFill: string | CanvasGradient | undefined = useKaraoke
      ? Array.isArray(karaokeHighlightGradientColors) && karaokeHighlightGradientColors.length >= 2
        ? buildGradient(
            targetCtx,
            karaokeHighlightGradientColors,
            karaokeHighlightGradientDirection,
            boxLeft,
            boxTop,
            measured.maxLineWidth,
            measured.totalHeight
          )
        : karaokeHighlightColor
      : undefined;

    targetCtx.textBaseline = "middle";
    targetCtx.textAlign = "left";

    for (const st of allStates) {
      if (st.box.token.isWhitespace || !st.visible || st.opacity <= 0.002) continue;

      const absLeft = st.lineStartX + st.box.x;
      const charCx = absLeft + st.box.width / 2;
      const charCy = st.ly;
      const hasTransform =
        Math.abs(st.dx) > 0.01 ||
        Math.abs(st.dy) > 0.01 ||
        Math.abs(st.scaleX - 1) > 0.002 ||
        Math.abs(st.scaleY - 1) > 0.002 ||
        Math.abs(st.rotationRad) > 0.0005;

      targetCtx.save();
      targetCtx.globalAlpha *= st.opacity;
      if (st.blurPx > 0.25 && "filter" in targetCtx) {
        targetCtx.filter = `blur(${st.blurPx.toFixed(1)}px)`;
      }
      if (hasTransform) {
        targetCtx.translate(charCx + st.dx, charCy + st.dy);
        if (Math.abs(st.rotationRad) > 0.0005) targetCtx.rotate(st.rotationRad);
        if (Math.abs(st.scaleX - 1) > 0.002 || Math.abs(st.scaleY - 1) > 0.002) {
          targetCtx.scale(st.scaleX, st.scaleY);
        }
        targetCtx.translate(-charCx, -charCy);
      }

      targetCtx.font = st.box.font;

      if (!boxEnabled && shadowDepth > 0) {
        targetCtx.save();
        targetCtx.shadowColor = hexToRgba(shadowColor || "#000000", 0.7);
        targetCtx.shadowOffsetX = shadowDepth;
        targetCtx.shadowOffsetY = shadowDepth;
        targetCtx.shadowBlur = shadowDepth * 1.4;
        targetCtx.fillStyle = outlineWidth > 0 ? outlineColor : fillColor;
        targetCtx.fillText(st.renderChar, absLeft, charCy);
        targetCtx.restore();
      }

      if (!boxEnabled && outlineWidth > 0 && (!st.box.isEmoji || monochromeEmoji)) {
        targetCtx.lineJoin = "round";
        targetCtx.miterLimit = 2;
        targetCtx.lineWidth = outlineWidth * 2;
        targetCtx.strokeStyle = outlineColor;
        targetCtx.strokeText(st.renderChar, absLeft, charCy);
      }

      targetCtx.fillStyle = st.box.isEmoji && !monochromeEmoji ? "#ffffff" : textFill;
      targetCtx.fillText(st.renderChar, absLeft, charCy);

      // Karaoke sung highlight overpaint for this character
      if (useKaraoke && karaokeFill && (!st.box.isEmoji || monochromeEmoji)) {
        const kProg = karaokeProgressByFlat.get(st.box.token.flatIndex) ?? 0;
        if (kProg > 0.005) {
          targetCtx.save();
          if (kProg < 0.995) {
            targetCtx.beginPath();
            targetCtx.rect(
              absLeft - 1,
              charCy - measured.lineHeight * 0.65,
              st.box.width * kProg + 1,
              measured.lineHeight * 1.3
            );
            targetCtx.clip();
          }
          targetCtx.fillStyle = karaokeFill;
          targetCtx.fillText(st.renderChar, absLeft, charCy);
          targetCtx.restore();
        }
      }

      targetCtx.restore();
    }

    // Pass 3: Typewriter blinking caret "|"
    if (blockTrans.cursorVisible && transitionEffect === "typewriter") {
      let caretX = align === "left" ? 0 : align === "right" ? 0 : 0;
      let caretY = -measured.totalHeight / 2 + 0.5 * measured.lineHeight;
      if (blockTrans.cursorAfterFlatIndex >= 0) {
        const lastSt = statesByFlat.get(blockTrans.cursorAfterFlatIndex);
        if (lastSt) {
          caretX = lastSt.lineStartX + lastSt.box.x + lastSt.box.width + Math.max(2, fontSizePx * 0.08);
          caretY = lastSt.ly;
        }
      } else if (measured.lines[0]) {
        const l0 = measured.lines[0];
        caretX = align === "left" ? 0 : align === "right" ? -l0.lineWidth : -l0.lineWidth / 2;
      }
      const caretW = Math.max(2, fontSizePx * 0.07);
      const caretH = fontSizePx * 0.92;
      targetCtx.save();
      targetCtx.fillStyle = fillColor;
      if (!boxEnabled && outlineWidth > 0) {
        targetCtx.strokeStyle = outlineColor;
        targetCtx.lineWidth = Math.max(1, outlineWidth * 1.2);
        targetCtx.strokeRect(caretX, caretY - caretH / 2, caretW, caretH);
      }
      targetCtx.fillRect(caretX, caretY - caretH / 2, caretW, caretH);
      targetCtx.restore();
    }

    targetCtx.restore();
  };

  // Fast path: draw directly onto destination canvas when fully opaque or no stroke bleed risk
  const needsAlphaComposite =
    !hasGlitchPass && finalBlockOpacity < 0.995 && !boxEnabled && outlineWidth > 0;

  if (!hasGlitchPass && !needsAlphaComposite) {
    ctx.save();
    ctx.globalAlpha *= finalBlockOpacity;
    renderInner(ctx, anchorX + blockIdle.dx, centerY + blockTrans.blockTranslateYPx + blockIdle.dy);
    ctx.restore();
    return;
  }

  // Offscreen scratch path: avoids stroke bleed-through when opacity < 1, or enables glitch post-pass
  const maxScale = Math.max(
    1,
    scale * blockTrans.blockScale * Math.max(blockIdle.scaleX, blockIdle.scaleY)
  );
  const marginX = Math.ceil(
    Math.max(fontSizePx * 1.1, padBgX + outlineWidth * 3 + shadowDepth * 3 + blockIdle.rgbSplitPx * 2 + 24)
  );
  const marginY = Math.ceil(
    Math.max(fontSizePx * 0.9, padBgY + outlineWidth * 3 + shadowDepth * 3 + 24)
  );
  const scratchW = Math.max(4, Math.ceil(measured.maxLineWidth * maxScale + marginX * 2));
  const scratchH = Math.max(4, Math.ceil(measured.totalHeight * maxScale + marginY * 2));
  const scratch = ensureScratchCanvas("base", scratchW, scratchH);
  const sctx = scratch.getContext("2d");
  if (!sctx) return;

  const localOriginX = marginX - boxLeft * maxScale;
  const localOriginY = scratchH / 2;
  sctx.save();
  sctx.globalAlpha = 1;
  sctx.clearRect(0, 0, scratchW, scratchH);
  renderInner(sctx, localOriginX, localOriginY);
  sctx.restore();

  const dstX = anchorX + blockIdle.dx - localOriginX;
  const dstY = centerY + blockTrans.blockTranslateYPx + blockIdle.dy - localOriginY;

  ctx.save();
  ctx.globalAlpha *= finalBlockOpacity;
  if (hasGlitchPass) {
    compositeGlitchPostPass({
      targetCtx: ctx,
      sourceCanvas: scratch,
      srcW: scratchW,
      srcH: scratchH,
      dstX,
      dstY,
      idle: blockIdle,
    });
  } else {
    ctx.drawImage(scratch, 0, 0, scratchW, scratchH, dstX, dstY, scratchW, scratchH);
  }
  ctx.restore();
}

/**
 * Renders all visible blocks (Main Title + 0..N Subtexts) of a Title Card or End Card
 * with independent typography, spacing, transitions, idle effects, and cutout backgrounds.
 */
export function drawAdvancedCard(params: {
  ctx: CanvasRenderingContext2D;
  config: CardVisualStyleConfig & {
    enabled: boolean;
    transitionEffect: TitleCardTransition;
    transitionMs: number;
  };
  timing: ResolvedCardTimingBase;
  layout: TitleCardLayoutMetrics;
  width: number;
  height: number;
  playbackSec: number;
  audioEnergy?: number;
  charBgImages?: Readonly<Record<string, HTMLImageElement | null | undefined>>;
}): void {
  const { ctx, config, timing, layout, playbackSec, audioEnergy = 0, charBgImages } = params;

  if (!config.enabled || !timing.shouldRender || layout.blocks.length === 0) return;

  const blockTimings = resolveCardBlockTimings({
    blocks: layout.blocks,
    timing,
    subtextEntryOrder: config.subtextEntryOrder,
    subtextSequenceGapMs: config.subtextSequenceGapMs,
  });

  for (let i = 0; i < layout.blocks.length; i++) {
    const blk = layout.blocks[i];
    const bt = blockTimings[i];
    const blkOutline = Math.max(0, blk.outlineWidth * layout.scaleFactor);
    const blkShadow = Math.max(0, blk.shadowDepth * layout.scaleFactor);
    const useGrad = blk.colorMode === "gradient" && blk.gradientColors.length >= 2;

    drawAdvancedTextBlock({
      ctx,
      lines: blk.lines,
      anchorX: blk.anchorXPx,
      centerY: blk.centerYPx,
      align: blk.align,
      fontFamily: blk.fontFamily,
      monochromeEmoji: config.monochromeEmoji,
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
      scaleFactor: layout.scaleFactor,
      transitionEffect: blk.transitionEffect,
      transitionOptions: {
        ...blk.transitionOptions,
        enterDelayMs: Math.round(bt.enterDelaySec * 1000),
      },
      startSec: timing.startSec,
      endSec: timing.endSec,
      enterSec: bt.enterSec,
      exitSec: bt.exitSec,
      playbackSec,
      holdAtEndBoundary: timing.holdAtEndBoundary,
      idleEffect: blk.idleEffect,
      audioEnergy,
      charBackground: blk.charBackground,
      charBgImages,
    });
  }
}
