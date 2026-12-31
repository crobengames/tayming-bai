import type { GradientDirection, TextAlign } from "../shared/types";
import { hexToRgba } from "../shared/colorUtils";
import {
  COLOR_EMOJI_FONT_STACK,
  MONOCHROME_EMOJI_FONT_FAMILY,
  containsEmoji,
  splitEmojiRuns,
  toMonochromeEmojiText,
} from "../shared/emoji";
import { sanitizeCssFontFamily } from "../shared/fonts";
import { ACTIVE_LINE_HEIGHT_MULT } from "../shared/lyricLayout";
import type { KaraokeEvaluatedLine } from "../shared/karaoke";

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

let cachedEmojiScratch: HTMLCanvasElement | null = null;
let cachedSilhouetteScratch: HTMLCanvasElement | null = null;

function getScratchCanvas(slot: "emoji" | "silhouette", width: number, height: number): HTMLCanvasElement {
  let canvas = slot === "emoji" ? cachedEmojiScratch : cachedSilhouetteScratch;
  if (!canvas) {
    canvas = document.createElement("canvas");
    if (slot === "emoji") cachedEmojiScratch = canvas;
    else cachedSilhouetteScratch = canvas;
  }
  if (canvas.width < width || canvas.height < height) {
    canvas.width = Math.max(canvas.width, width);
    canvas.height = Math.max(canvas.height, height);
  }
  return canvas;
}

/**
 * Draws a native full-color emoji run with optional 8-direction silhouette outline
 * and drop shadow matching the CSS preview text-shadow treatment.
 */
function drawColorEmojiSegment(params: {
  ctx: CanvasRenderingContext2D;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSizePx: number;
  outlineWidth: number;
  outlineColor: string;
  shadowDepth: number;
  shadowColor: string;
  boxEnabled: boolean;
}): void {
  const {
    ctx,
    text,
    x,
    y,
    width,
    fontSizePx,
    outlineWidth,
    outlineColor,
    shadowDepth,
    shadowColor,
    boxEnabled,
  } = params;

  const font = buildColorEmojiFont(fontSizePx);
  const needsOutline = !boxEnabled && outlineWidth > 0;
  const needsShadow = !boxEnabled && shadowDepth > 0;

  if (!needsOutline && !needsShadow) {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x, y);
    ctx.restore();
    return;
  }

  const pad = Math.ceil(fontSizePx * 0.45);
  const spriteW = Math.max(4, Math.ceil(width + pad * 2));
  const spriteH = Math.max(4, Math.ceil(fontSizePx * 1.6 + pad * 2));

  const emojiCanvas = getScratchCanvas("emoji", spriteW, spriteH);
  const emojiCtx = emojiCanvas.getContext("2d");
  const silCanvas = getScratchCanvas("silhouette", spriteW, spriteH);
  const silCtx = silCanvas.getContext("2d");

  if (!emojiCtx || !silCtx) {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x, y);
    ctx.restore();
    return;
  }

  emojiCtx.clearRect(0, 0, spriteW, spriteH);
  emojiCtx.font = font;
  emojiCtx.textAlign = "left";
  emojiCtx.textBaseline = "middle";
  emojiCtx.fillStyle = "#ffffff";
  emojiCtx.fillText(text, pad, spriteH / 2);

  const drawX = x - pad;
  const drawY = y - spriteH / 2;

  // Build tinted alpha silhouette matching the emoji shape
  const makeSilhouette = (color: string) => {
    silCtx.clearRect(0, 0, spriteW, spriteH);
    silCtx.globalCompositeOperation = "source-over";
    silCtx.drawImage(emojiCanvas, 0, 0, spriteW, spriteH, 0, 0, spriteW, spriteH);
    silCtx.globalCompositeOperation = "source-in";
    silCtx.fillStyle = color;
    silCtx.fillRect(0, 0, spriteW, spriteH);
    silCtx.globalCompositeOperation = "source-over";
  };

  if (needsShadow) {
    makeSilhouette(outlineWidth > 0 ? outlineColor : shadowColor || "#000000");
    ctx.save();
    ctx.shadowColor = hexToRgba(shadowColor || "#000000", 0.7);
    ctx.shadowOffsetX = shadowDepth;
    ctx.shadowOffsetY = shadowDepth;
    ctx.shadowBlur = shadowDepth * 1.4;
    ctx.drawImage(silCanvas, 0, 0, spriteW, spriteH, drawX, drawY, spriteW, spriteH);
    ctx.restore();
  }

  if (needsOutline) {
    makeSilhouette(outlineColor);
    const o = outlineWidth;
    const offsets: ReadonlyArray<[number, number]> = [
      [-o, -o],
      [o, -o],
      [-o, o],
      [o, o],
      [0, -o],
      [0, o],
      [-o, 0],
      [o, 0],
    ];
    for (const [dx, dy] of offsets) {
      ctx.drawImage(silCanvas, 0, 0, spriteW, spriteH, drawX + dx, drawY + dy, spriteW, spriteH);
    }
  }

  // Draw crisp un-tinted native color emoji on top
  ctx.drawImage(emojiCanvas, 0, 0, spriteW, spriteH, drawX, drawY, spriteW, spriteH);
}

export interface DrawStyledMultilineTextParams {
  ctx: CanvasRenderingContext2D;
  lines: string[];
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
  scale?: number;
}

export interface MeasuredLineLayout {
  lineWidth: number;
  segments: Array<{
    text: string;
    renderText: string;
    isEmoji: boolean;
    font: string;
    width: number;
  }>;
}

export function measureStyledMultilineText(params: {
  ctx: CanvasRenderingContext2D;
  lines: string[];
  fontFamily: string;
  monochromeEmoji: boolean;
  fontSizePx: number;
  bold: boolean;
}): {
  lineLayouts: MeasuredLineLayout[];
  maxLineWidth: number;
  lineHeight: number;
  totalHeight: number;
} {
  const { ctx, lines, fontFamily, monochromeEmoji, fontSizePx, bold } = params;
  const primaryFont = buildPrimaryFont(fontFamily, fontSizePx, bold);
  const monoFont = buildMonoEmojiFont(fontSizePx, bold);
  const colorFont = buildColorEmojiFont(fontSizePx);

  const lineHeight = fontSizePx * ACTIVE_LINE_HEIGHT_MULT;
  const totalHeight = lines.length * lineHeight;
  let maxLineWidth = 0;

  const lineLayouts: MeasuredLineLayout[] = lines.map((line) => {
    if (!containsEmoji(line)) {
      ctx.font = primaryFont;
      const w = ctx.measureText(line).width;
      if (w > maxLineWidth) maxLineWidth = w;
      return {
        lineWidth: w,
        segments: [
          {
            text: line,
            renderText: line,
            isEmoji: false,
            font: primaryFont,
            width: w,
          },
        ],
      };
    }

    const runs = splitEmojiRuns(line);
    let lineWidth = 0;
    const segments = runs.map((run) => {
      const font = !run.isEmoji
        ? primaryFont
        : monochromeEmoji
          ? monoFont
          : colorFont;
      const renderText = run.isEmoji && monochromeEmoji ? toMonochromeEmojiText(run.text) : run.text;
      ctx.font = font;
      const width = ctx.measureText(renderText).width;
      lineWidth += width;
      return {
        text: run.text,
        renderText,
        isEmoji: run.isEmoji,
        font,
        width,
      };
    });
    if (lineWidth > maxLineWidth) maxLineWidth = lineWidth;
    return { lineWidth, segments };
  });

  return { lineLayouts, maxLineWidth, lineHeight, totalHeight };
}

export async function ensureFontsLoaded(
  fontFamilies: readonly string[],
  fontSizePx = 48
): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const unique = new Set<string>([MONOCHROME_EMOJI_FONT_FAMILY]);
  for (const fam of fontFamilies) {
    const safe = sanitizeCssFontFamily(fam, "");
    if (safe) unique.add(safe);
  }
  try {
    const loaders: Promise<unknown>[] = [document.fonts.ready];
    for (const family of unique) {
      loaders.push(
        document.fonts.load(`400 ${fontSizePx}px "${family}"`).catch(() => []),
        document.fonts.load(`700 ${fontSizePx}px "${family}"`).catch(() => [])
      );
    }
    await Promise.all(loaders);
  } catch {
    // Best-effort font preload
  }
}

export async function ensureMonochromeEmojiFontLoaded(fontSizePx = 48): Promise<void> {
  await ensureFontsLoaded([MONOCHROME_EMOJI_FONT_FAMILY], fontSizePx);
}

export function drawStyledMultilineText(params: DrawStyledMultilineTextParams): void {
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
    scale = 1,
  } = params;

  if (lines.length === 0 || opacity <= 0.001) return;

  ctx.save();
  ctx.globalAlpha *= clamp(opacity, 0, 1);
  ctx.translate(anchorX, centerY);
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }
  ctx.textBaseline = "middle";

  const { lineLayouts, maxLineWidth, lineHeight, totalHeight } = measureStyledMultilineText({
    ctx,
    lines,
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
  });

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

  ctx.textAlign = "left";

  for (let i = 0; i < lineLayouts.length; i++) {
    const layout = lineLayouts[i];
    const ly = -totalHeight / 2 + (i + 0.5) * lineHeight;
    let cursorX =
      align === "left"
        ? 0
        : align === "right"
          ? -layout.lineWidth
          : -layout.lineWidth / 2;

    for (const seg of layout.segments) {
      if (!seg.renderText) continue;

      if (seg.isEmoji && !monochromeEmoji) {
        drawColorEmojiSegment({
          ctx,
          text: seg.renderText,
          x: cursorX,
          y: ly,
          width: seg.width,
          fontSizePx,
          outlineWidth,
          outlineColor,
          shadowDepth,
          shadowColor,
          boxEnabled,
        });
      } else {
        ctx.font = seg.font;

        if (!boxEnabled && shadowDepth > 0) {
          ctx.save();
          ctx.shadowColor = hexToRgba(shadowColor || "#000000", 0.7);
          ctx.shadowOffsetX = shadowDepth;
          ctx.shadowOffsetY = shadowDepth;
          ctx.shadowBlur = shadowDepth * 1.4;
          ctx.fillStyle = outlineWidth > 0 ? outlineColor : fillColor;
          ctx.fillText(seg.renderText, cursorX, ly);
          ctx.restore();
        }

        if (!boxEnabled && outlineWidth > 0) {
          ctx.lineJoin = "round";
          ctx.miterLimit = 2;
          ctx.lineWidth = outlineWidth * 2;
          ctx.strokeStyle = outlineColor;
          ctx.strokeText(seg.renderText, cursorX, ly);
        }

        ctx.fillStyle = textFill;
        ctx.fillText(seg.renderText, cursorX, ly);
      }

      cursorX += seg.width;
    }
  }

  ctx.restore();
}

export interface DrawKaraokeMultilineTextParams extends DrawStyledMultilineTextParams {
  karaokeLines: KaraokeEvaluatedLine[];
  highlightColor: string;
  highlightGradientColors?: string[];
  highlightGradientDirection?: GradientDirection;
}

/**
 * Draws karaoke-styled multiline text onto a 2D canvas with 1:1 parity against CSS preview & libass:
 * 1. Renders box, drop shadow, outline, and unsung fill via `drawStyledMultilineText`.
 * 2. Clips each wrapped line to the exact horizontal sweep width (wipe) or highlighted token rects (step)
 *    and overpaints the sung fill (solid or gradient) cleanly while keeping native color emojis un-tinted.
 */
export function drawKaraokeMultilineText(params: DrawKaraokeMultilineTextParams): void {
  const {
    ctx,
    karaokeLines,
    anchorX,
    centerY,
    align,
    fontFamily,
    monochromeEmoji = true,
    fontSizePx,
    bold,
    highlightColor,
    highlightGradientColors,
    highlightGradientDirection = "horizontal",
    opacity,
    scale = 1,
  } = params;

  if (karaokeLines.length === 0 || opacity <= 0.001) return;

  // Pass 1: Draw full unsung text with box, outline, and drop shadow
  drawStyledMultilineText({
    ...params,
    lines: karaokeLines.map((l) => l.text),
    gradientColors: undefined,
  });

  // Pass 2: Overpaint sung fill cleanly clipped per line / per token
  const primaryFont = buildPrimaryFont(fontFamily, fontSizePx, bold);
  const monoFont = buildMonoEmojiFont(fontSizePx, bold);
  const colorFont = buildColorEmojiFont(fontSizePx);

  const measureTokenWidth = (tokenText: string): number => {
    if (!containsEmoji(tokenText)) {
      ctx.font = primaryFont;
      return ctx.measureText(tokenText).width;
    }
    let w = 0;
    for (const run of splitEmojiRuns(tokenText)) {
      const font = !run.isEmoji ? primaryFont : monochromeEmoji ? monoFont : colorFont;
      const renderText = run.isEmoji && monochromeEmoji ? toMonochromeEmojiText(run.text) : run.text;
      ctx.font = font;
      w += ctx.measureText(renderText).width;
    }
    return w;
  };

  ctx.save();
  ctx.globalAlpha *= clamp(opacity, 0, 1);
  ctx.translate(anchorX, centerY);
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const { lineLayouts, maxLineWidth, lineHeight, totalHeight } = measureStyledMultilineText({
    ctx,
    lines: karaokeLines.map((l) => l.text),
    fontFamily,
    monochromeEmoji,
    fontSizePx,
    bold,
  });

  const boxLeft = align === "left" ? 0 : align === "right" ? -maxLineWidth : -maxLineWidth / 2;
  const boxTop = -totalHeight / 2;
  const useHighlightGradient =
    Array.isArray(highlightGradientColors) && highlightGradientColors.length >= 2;
  const sungFill: string | CanvasGradient = useHighlightGradient
    ? buildTextGradient(
        ctx,
        highlightGradientColors,
        highlightGradientDirection,
        boxLeft,
        boxTop,
        maxLineWidth,
        totalHeight
      )
    : highlightColor;

  for (let i = 0; i < karaokeLines.length; i++) {
    const kLine = karaokeLines[i];
    const layout = lineLayouts[i];
    if (!layout) continue;

    const ly = -totalHeight / 2 + (i + 0.5) * lineHeight;
    const lineStartX =
      align === "left" ? 0 : align === "right" ? -layout.lineWidth : -layout.lineWidth / 2;

    // Collect highlighted horizontal clip spans [x0, x1] on this line
    const clipSpans: Array<[number, number]> = [];
    let tokCursorX = lineStartX;
    for (const tok of kLine.tokens) {
      const tw = measureTokenWidth(tok.text);
      if (tok.progress > 0.001) {
        const spanEnd = tokCursorX + tw * Math.min(1, tok.progress);
        const prev = clipSpans[clipSpans.length - 1];
        if (prev && Math.abs(prev[1] - tokCursorX) <= 1.5) {
          prev[1] = spanEnd;
        } else {
          clipSpans.push([tokCursorX, spanEnd]);
        }
      }
      tokCursorX += tw;
    }

    if (clipSpans.length === 0) continue;

    const clipY = ly - lineHeight * 0.65;
    const clipH = lineHeight * 1.3;

    ctx.save();
    ctx.beginPath();
    for (const [x0, x1] of clipSpans) {
      ctx.rect(x0, clipY, Math.max(0, x1 - x0), clipH);
    }
    ctx.clip();

    let segX = lineStartX;
    for (const seg of layout.segments) {
      if (!seg.renderText) continue;
      if (!seg.isEmoji || monochromeEmoji) {
        ctx.font = seg.font;
        ctx.fillStyle = sungFill;
        ctx.fillText(seg.renderText, segX, ly);
      }
      segX += seg.width;
    }
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws classic Philippine videoke countdown dots (`● ● ●` -> `● ●` -> `●`) on a 2D canvas.
 */
export function drawCountdownDots(params: {
  ctx: CanvasRenderingContext2D;
  anchorX: number;
  centerY: number;
  align: TextAlign;
  activeFontSize: number;
  activeDots: number;
  totalDots: number;
  dotColor: string;
  dimColor: string;
  outlineColor: string;
  outlineWidth: number;
  opacity: number;
}): void {
  const {
    ctx,
    anchorX,
    centerY,
    align,
    activeFontSize,
    activeDots,
    totalDots,
    dotColor,
    dimColor,
    outlineColor,
    outlineWidth,
    opacity,
  } = params;
  if (totalDots <= 0 || opacity <= 0.005) return;

  const diameter = Math.max(6, activeFontSize * 0.28);
  const radius = diameter / 2;
  const gap = Math.max(4, diameter * 0.75);
  const totalWidth = totalDots * diameter + Math.max(0, totalDots - 1) * gap;

  const startX =
    align === "left"
      ? anchorX + radius
      : align === "right"
        ? anchorX - totalWidth + radius
        : anchorX - totalWidth / 2 + radius;

  ctx.save();
  ctx.globalAlpha *= clamp(opacity, 0, 1);

  for (let i = 0; i < totalDots; i++) {
    const cx = startX + i * (diameter + gap);
    const isLit = i < activeDots;

    ctx.beginPath();
    ctx.arc(cx, centerY, radius, 0, Math.PI * 2);
    ctx.fillStyle = isLit ? dotColor : hexToRgba(dimColor, 0.22);
    ctx.fill();

    const strokeW = Math.max(1, outlineWidth * 0.65);
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = outlineColor || "#000000";
    ctx.stroke();
  }

  ctx.restore();
}
