import type { ChildProcess } from "node:child_process";
import {
  normalizeEndCardConfig,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  type EndCardConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type TitleCardConfig,
  type TitleCardText,
} from "../../src/shared/types.js";
import { parseHexRgb } from "../../src/shared/colorUtils.js";
import {
  buildCueSpriteKey,
  type AdvancedCardSpriteBundle,
  type AdvancedLyricsSpriteBundle,
  type AdvancedTextBlockPlan,
  type RenderedTextSprite,
} from "../../src/shared/colorEmojiSprites.js";
import { resolveClipCues } from "../../src/shared/exportTiming.js";
import { resolveCueFontFamily } from "../../src/shared/fonts.js";
import {
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  evaluateKaraokeCueAtTime,
  evaluateVideokeTracksAtTime,
} from "../../src/shared/karaoke.js";
import {
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../../src/shared/lyricLayout.js";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
} from "../../src/shared/lyricTimeline.js";
import { sampleParticleAudioEnergy } from "../../src/shared/particleEngine.js";
import { findActiveCueIndex } from "../../src/shared/subtitles.js";
import {
  evaluateBlockIdleAtTime,
  evaluateBlockTransitionAtTime,
  evaluateCharIdleAtTime,
  evaluateCharTransitionTransform,
  isWipeTransition,
  resolveCharBgTiles,
  tokenizeTextLines,
  type EvaluatedBlockIdle,
  type ResolvedCharBgTile,
  type TokenizedTextBlock,
} from "../../src/shared/textEffects.js";
import {
  resolveCardBlockTimings,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  TITLE_CARD_SLIDE_OFFSET_MULT,
  TITLE_CARD_ZOOM_MIN_SCALE,
  type ResolvedCardTimingBase,
} from "../../src/shared/titleCard.js";
import type { VisualizerTrackData } from "../../src/shared/visualizerEngine.js";
import {
  blitRgbaSprite,
  clampCropRect,
  decodePngRgba,
  encodeRgbaBufferMovie,
  getAlignedAnchorX,
  type DecodedRgbaSprite,
  type RenderedColorOverlayMovie,
} from "./colorTextOverlayService.js";

interface ClipRectPx {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function decodeSpriteMap(
  map: Readonly<Record<string, RenderedTextSprite>>
): Map<string, DecodedRgbaSprite> {
  const out = new Map<string, DecodedRgbaSprite>();
  for (const [k, sp] of Object.entries(map)) {
    if (!sp?.pngBase64) continue;
    const decoded = decodePngRgba(Buffer.from(sp.pngBase64, "base64"));
    out.set(k, {
      width: decoded.width,
      height: decoded.height,
      anchorOffsetX: sp.anchorOffsetX,
      anchorOffsetY: sp.anchorOffsetY,
      data: decoded.data,
      lineRects: sp.lineRects,
    });
  }
  return out;
}

/**
 * Composites a decoded RGBA sprite with full 2D affine transform (rotation + non-uniform scale),
 * bilinear interpolation, Porter-Duff source-over blending, and optional destination clip rect.
 */
export function blitRgbaSpriteAffine(params: {
  dst: Uint8Array;
  dstWidth: number;
  dstHeight: number;
  sprite: DecodedRgbaSprite;
  dstAnchorX: number;
  dstAnchorY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  opacity: number;
  dstClipRect?: ClipRectPx;
  srcRect?: { x: number; y: number; width: number; height: number };
}): void {
  const {
    dst,
    dstWidth,
    dstHeight,
    sprite,
    dstAnchorX,
    dstAnchorY,
    scaleX,
    scaleY,
    rotationRad,
    opacity,
    dstClipRect,
    srcRect,
  } = params;

  if (opacity <= 0.002 || Math.abs(scaleX) <= 0.005 || Math.abs(scaleY) <= 0.005) return;

  const clampedOp = Math.max(0, Math.min(1, opacity));
  const sw = sprite.width;
  const sh = sprite.height;
  const src = sprite.data;

  const sMinX = srcRect ? Math.max(0, srcRect.x) : 0;
  const sMinY = srcRect ? Math.max(0, srcRect.y) : 0;
  const sMaxX = srcRect ? Math.min(sw, srcRect.x + srcRect.width) : sw;
  const sMaxY = srcRect ? Math.min(sh, srcRect.y + srcRect.height) : sh;
  if (sMinX >= sMaxX || sMinY >= sMaxY) return;

  // Fast path: axis-aligned unity scale (steady-state text & non-rotated chars)
  if (
    Math.abs(rotationRad) < 1e-4 &&
    Math.abs(scaleX - 1) < 2e-3 &&
    Math.abs(scaleY - 1) < 2e-3
  ) {
    const offX = Math.round(dstAnchorX - sprite.anchorOffsetX);
    const offY = Math.round(dstAnchorY - sprite.anchorOffsetY);
    let minX = Math.max(0, offX + Math.floor(sMinX));
    let minY = Math.max(0, offY + Math.floor(sMinY));
    let maxX = Math.min(dstWidth - 1, offX + Math.ceil(sMaxX) - 1);
    let maxY = Math.min(dstHeight - 1, offY + Math.ceil(sMaxY) - 1);
    if (dstClipRect) {
      minX = Math.max(minX, Math.floor(dstClipRect.minX));
      minY = Math.max(minY, Math.floor(dstClipRect.minY));
      maxX = Math.min(maxX, Math.ceil(dstClipRect.maxX) - 1);
      maxY = Math.min(maxY, Math.ceil(dstClipRect.maxY) - 1);
    }
    if (minX > maxX || minY > maxY) return;

    for (let dy = minY; dy <= maxY; dy++) {
      const sy = dy - offY;
      if (sy < 0 || sy >= sh) continue;
      const srcRow = sy * sw * 4;
      const dstRow = dy * dstWidth * 4;
      for (let dx = minX; dx <= maxX; dx++) {
        const sx = dx - offX;
        if (sx < 0 || sx >= sw) continue;
        const sp = srcRow + sx * 4;
        const rawA = src[sp + 3];
        if (rawA === 0) continue;
        const sa = (rawA * clampedOp) / 255;
        if (sa <= 0.001) continue;
        const dp = dstRow + dx * 4;
        const da = dst[dp + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0.001) continue;
        const sr = src[sp];
        const sg = src[sp + 1];
        const sb = src[sp + 2];
        if (da <= 0.001 || sa >= 0.999) {
          dst[dp] = sr;
          dst[dp + 1] = sg;
          dst[dp + 2] = sb;
          dst[dp + 3] = Math.round(outA * 255);
        } else {
          const invOutA = 1 / outA;
          const daTerm = da * (1 - sa);
          dst[dp] = Math.round((sr * sa + dst[dp] * daTerm) * invOutA);
          dst[dp + 1] = Math.round((sg * sa + dst[dp + 1] * daTerm) * invOutA);
          dst[dp + 2] = Math.round((sb * sa + dst[dp + 2] * daTerm) * invOutA);
          dst[dp + 3] = Math.round(outA * 255);
        }
      }
    }
    return;
  }

  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);

  // Transform all 4 source corners to compute tight destination AABB
  const lx0 = (sMinX - sprite.anchorOffsetX) * scaleX;
  const lx1 = (sMaxX - sprite.anchorOffsetX) * scaleX;
  const ly0 = (sMinY - sprite.anchorOffsetY) * scaleY;
  const ly1 = (sMaxY - sprite.anchorOffsetY) * scaleY;

  const corners: Array<[number, number]> = [
    [lx0, ly0],
    [lx1, ly0],
    [lx0, ly1],
    [lx1, ly1],
  ];
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const [cx, cy] of corners) {
    const rx = dstAnchorX + cx * cos - cy * sin;
    const ry = dstAnchorY + cx * sin + cy * cos;
    if (rx < bx0) bx0 = rx;
    if (rx > bx1) bx1 = rx;
    if (ry < by0) by0 = ry;
    if (ry > by1) by1 = ry;
  }

  let minX = Math.max(0, Math.floor(bx0));
  let maxX = Math.min(dstWidth - 1, Math.ceil(bx1));
  let minY = Math.max(0, Math.floor(by0));
  let maxY = Math.min(dstHeight - 1, Math.ceil(by1));
  if (dstClipRect) {
    minX = Math.max(minX, Math.floor(dstClipRect.minX));
    minY = Math.max(minY, Math.floor(dstClipRect.minY));
    maxX = Math.min(maxX, Math.ceil(dstClipRect.maxX) - 1);
    maxY = Math.min(maxY, Math.ceil(dstClipRect.maxY) - 1);
  }
  if (minX > maxX || minY > maxY) return;

  const invSx = 1 / scaleX;
  const invSy = 1 / scaleY;

  for (let dy = minY; dy <= maxY; dy++) {
    const ddy = dy + 0.5 - dstAnchorY;
    const dstRow = dy * dstWidth * 4;
    for (let dx = minX; dx <= maxX; dx++) {
      const ddx = dx + 0.5 - dstAnchorX;
      // Inverse rotate then inverse scale
      const rx = ddx * cos + ddy * sin;
      const ry = -ddx * sin + ddy * cos;
      const sxF = rx * invSx + sprite.anchorOffsetX - 0.5;
      const syF = ry * invSy + sprite.anchorOffsetY - 0.5;

      if (sxF <= sMinX - 1 || sxF >= sMaxX || syF <= sMinY - 1 || syF >= sMaxY) continue;

      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sxF)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(syF)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
      const wx = Math.max(0, Math.min(1, sxF - x0));
      const wy = Math.max(0, Math.min(1, syF - y0));
      const wx0 = 1 - wx;
      const wy0 = 1 - wy;

      const p00 = (y0 * sw + x0) * 4;
      const p10 = (y0 * sw + x1) * 4;
      const p01 = (y1 * sw + x0) * 4;
      const p11 = (y1 * sw + x1) * 4;

      const a00 = src[p00 + 3] * wx0 * wy0;
      const a10 = src[p10 + 3] * wx * wy0;
      const a01 = src[p01 + 3] * wx0 * wy;
      const a11 = src[p11 + 3] * wx * wy;
      const alphaSum = a00 + a10 + a01 + a11;
      if (alphaSum <= 0.25) continue;

      const invAlpha = 1 / alphaSum;
      const sr = (src[p00] * a00 + src[p10] * a10 + src[p01] * a01 + src[p11] * a11) * invAlpha;
      const sg =
        (src[p00 + 1] * a00 + src[p10 + 1] * a10 + src[p01 + 1] * a01 + src[p11 + 1] * a11) *
        invAlpha;
      const sb =
        (src[p00 + 2] * a00 + src[p10 + 2] * a10 + src[p01 + 2] * a01 + src[p11 + 2] * a11) *
        invAlpha;

      const sa = (alphaSum * clampedOp) / 255;
      const dp = dstRow + dx * 4;
      const da = dst[dp + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;

      const invOutA = 1 / outA;
      const daRem = da * (1 - sa);
      dst[dp] = Math.round((sr * sa + dst[dp] * daRem) * invOutA);
      dst[dp + 1] = Math.round((sg * sa + dst[dp + 1] * daRem) * invOutA);
      dst[dp + 2] = Math.round((sb * sa + dst[dp + 2] * daRem) * invOutA);
      dst[dp + 3] = Math.round(outA * 255);
    }
  }
}

/** Fast 2-pass separable box blur returning a blurred copy of a decoded RGBA sprite (for char-blur). */
export function blurRgbaSprite(sprite: DecodedRgbaSprite, radiusPx: number): DecodedRgbaSprite {
  const r = Math.min(18, Math.max(1, Math.round(radiusPx)));
  const w = sprite.width;
  const h = sprite.height;
  const src = sprite.data;
  const temp = new Uint8Array(w * h * 4);
  const out = new Uint8Array(w * h * 4);
  const win = r * 2 + 1;

  // Horizontal pass (premultiplied alpha)
  for (let y = 0; y < h; y++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    const row = y * w;
    for (let dx = -r; dx <= r; dx++) {
      const cx = Math.max(0, Math.min(w - 1, dx));
      const p = (row + cx) * 4;
      const a = src[p + 3];
      sr += src[p] * a;
      sg += src[p + 1] * a;
      sb += src[p + 2] * a;
      sa += a;
    }
    for (let x = 0; x < w; x++) {
      const dp = (row + x) * 4;
      const avgA = sa / win;
      if (avgA > 0.5) {
        temp[dp] = Math.min(255, Math.round(sr / sa));
        temp[dp + 1] = Math.min(255, Math.round(sg / sa));
        temp[dp + 2] = Math.min(255, Math.round(sb / sa));
        temp[dp + 3] = Math.min(255, Math.round(avgA));
      }
      const remX = Math.max(0, Math.min(w - 1, x - r));
      const addX = Math.max(0, Math.min(w - 1, x + r + 1));
      const pr = (row + remX) * 4;
      const pa = (row + addX) * 4;
      const ar = src[pr + 3];
      const aa = src[pa + 3];
      sr += src[pa] * aa - src[pr] * ar;
      sg += src[pa + 1] * aa - src[pr + 1] * ar;
      sb += src[pa + 2] * aa - src[pr + 2] * ar;
      sa += aa - ar;
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sa = 0;
    for (let dy = -r; dy <= r; dy++) {
      const cy = Math.max(0, Math.min(h - 1, dy));
      const p = (cy * w + x) * 4;
      const a = temp[p + 3];
      sr += temp[p] * a;
      sg += temp[p + 1] * a;
      sb += temp[p + 2] * a;
      sa += a;
    }
    for (let y = 0; y < h; y++) {
      const dp = (y * w + x) * 4;
      const avgA = sa / win;
      if (avgA > 0.5) {
        out[dp] = Math.min(255, Math.round(sr / sa));
        out[dp + 1] = Math.min(255, Math.round(sg / sa));
        out[dp + 2] = Math.min(255, Math.round(sb / sa));
        out[dp + 3] = Math.min(255, Math.round(avgA));
      }
      const remY = Math.max(0, Math.min(h - 1, y - r));
      const addY = Math.max(0, Math.min(h - 1, y + r + 1));
      const pr = (remY * w + x) * 4;
      const pa = (addY * w + x) * 4;
      const ar = temp[pr + 3];
      const aa = temp[pa + 3];
      sr += temp[pa] * aa - temp[pr] * ar;
      sg += temp[pa + 1] * aa - temp[pr + 1] * ar;
      sb += temp[pa + 2] * aa - temp[pr + 2] * ar;
      sa += aa - ar;
    }
  }

  return {
    ...sprite,
    data: out,
  };
}

/**
 * Applies RGB chromatic split (red/cyan offset ghosts) and horizontal slice shifts onto
 * a destination RGBA buffer in-place, matching `compositeGlitchPostPass` in the browser canvas.
 */
export function applyGlitchPostPassToRgba(
  buf: Uint8Array,
  width: number,
  height: number,
  idle: EvaluatedBlockIdle
): void {
  const split = Math.round(idle.rgbSplitPx);
  if (split <= 0 && idle.glitchSlices.length === 0) return;

  const copy = new Uint8Array(buf);
  const blendPixel = (dp: number, r: number, g: number, b: number, sa: number) => {
    if (sa <= 0.002) return;
    const da = buf[dp + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    const invOut = 1 / outA;
    const daRem = da * (1 - sa);
    buf[dp] = Math.round((r * sa + buf[dp] * daRem) * invOut);
    buf[dp + 1] = Math.round((g * sa + buf[dp + 1] * daRem) * invOut);
    buf[dp + 2] = Math.round((b * sa + buf[dp + 2] * daRem) * invOut);
    buf[dp + 3] = Math.round(outA * 255);
  };

  if (split > 0) {
    buf.fill(0);
    // Red ghost (-split) & Cyan ghost (+split) behind main image
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const dp = (row + x) * 4;
        const rx = x + split;
        if (rx >= 0 && rx < width) {
          const sp = (row + rx) * 4;
          const a = copy[sp + 3];
          if (a > 0) blendPixel(dp, 255, 30, 86, (a / 255) * 0.45);
        }
        const cx = x - split;
        if (cx >= 0 && cx < width) {
          const sp = (row + cx) * 4;
          const a = copy[sp + 3];
          if (a > 0) blendPixel(dp, 0, 240, 255, (a / 255) * 0.45);
        }
        const mp = (row + x) * 4;
        const ma = copy[mp + 3];
        if (ma > 0) blendPixel(dp, copy[mp], copy[mp + 1], copy[mp + 2], ma / 255);
      }
    }
  }

  for (const slice of idle.glitchSlices) {
    const sy = Math.max(0, Math.min(height - 1, Math.floor(slice.yFrac * height)));
    const sh = Math.max(2, Math.min(height - sy, Math.round(slice.hFrac * height)));
    const shiftX = Math.round(slice.offsetPx);
    if (shiftX === 0) continue;
    for (let y = sy; y < sy + sh; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const sx = x - shiftX;
        if (sx < 0 || sx >= width) continue;
        const sp = (row + sx) * 4;
        const sa = copy[sp + 3];
        if (sa === 0) continue;
        const dp = (row + x) * 4;
        blendPixel(dp, copy[sp], copy[sp + 1], copy[sp + 2], sa / 255);
      }
    }
  }
}

function fillRectRgba(params: {
  dst: Uint8Array;
  dstWidth: number;
  dstHeight: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hexColor: string;
  opacity: number;
  clipRect?: ClipRectPx;
}): void {
  const { dst, dstWidth, dstHeight, x, y, w, h, hexColor, opacity, clipRect } = params;
  if (opacity <= 0.002 || w <= 0 || h <= 0) return;
  const [r, g, b] = parseHexRgb(hexColor, "#000000");
  const sa = Math.max(0, Math.min(1, opacity));

  let minX = Math.max(0, Math.floor(x));
  let minY = Math.max(0, Math.floor(y));
  let maxX = Math.min(dstWidth - 1, Math.ceil(x + w) - 1);
  let maxY = Math.min(dstHeight - 1, Math.ceil(y + h) - 1);
  if (clipRect) {
    minX = Math.max(minX, Math.floor(clipRect.minX));
    minY = Math.max(minY, Math.floor(clipRect.minY));
    maxX = Math.min(maxX, Math.ceil(clipRect.maxX) - 1);
    maxY = Math.min(maxY, Math.ceil(clipRect.maxY) - 1);
  }
  if (minX > maxX || minY > maxY) return;

  for (let dy = minY; dy <= maxY; dy++) {
    const row = dy * dstWidth * 4;
    for (let dx = minX; dx <= maxX; dx++) {
      const dp = row + dx * 4;
      const da = dst[dp + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;
      const invOut = 1 / outA;
      const daRem = da * (1 - sa);
      dst[dp] = Math.round((r * sa + dst[dp] * daRem) * invOut);
      dst[dp + 1] = Math.round((g * sa + dst[dp + 1] * daRem) * invOut);
      dst[dp + 2] = Math.round((b * sa + dst[dp + 2] * daRem) * invOut);
      dst[dp + 3] = Math.round(outA * 255);
    }
  }
}

/**
 * Composites a single AdvancedTextBlockPlan onto `dst` at `(anchorX, centerY)` for a given timestamp.
 * Returns `true` if any pixels were drawn.
 */
interface PreparedAdvancedBlock {
  tokenBlock: TokenizedTextBlock;
  tokenByFlat: Map<number, TokenizedTextBlock["tokens"][number]>;
  poolSprites: DecodedRgbaSprite[];
  tiles: ResolvedCharBgTile[];
}

function prepareAdvancedBlock(
  plan: AdvancedTextBlockPlan,
  cutouts: ReadonlyMap<string, DecodedRgbaSprite>
): PreparedAdvancedBlock {
  const tokenBlock = tokenizeTextLines(plan.lines);
  const tokenByFlat = new Map(tokenBlock.tokens.map((t) => [t.flatIndex, t]));
  const poolSprites = plan.charBgPoolKeys
    .map((k) => cutouts.get(k))
    .filter((sp): sp is DecodedRgbaSprite => Boolean(sp));
  const tiles =
    plan.charBackground.enabled && poolSprites.length > 0
      ? resolveCharBgTiles(tokenBlock, plan.charBackground, poolSprites.length)
      : [];
  return { tokenBlock, tokenByFlat, poolSprites, tiles };
}

function compositeAdvancedBlockToBuffer(params: {
  dst: Uint8Array;
  dstWidth: number;
  dstHeight: number;
  plan: AdvancedTextBlockPlan;
  prepared?: PreparedAdvancedBlock;
  glyphs: Map<string, DecodedRgbaSprite>;
  cutouts: Map<string, DecodedRgbaSprite>;
  anchorX: number;
  centerY: number;
  extraScale?: number;
  extraOpacity?: number;
  startSec: number;
  endSec: number;
  enterSec: number;
  exitSec: number;
  playbackSec: number;
  holdAtEndBoundary?: boolean;
  audioEnergy?: number;
  karaokeCharProgress?: ReadonlyMap<number, number>;
}): boolean {
  const {
    dst,
    dstWidth,
    dstHeight,
    plan,
    prepared: providedPrepared,
    glyphs,
    cutouts,
    anchorX,
    centerY,
    extraScale = 1,
    extraOpacity = 1,
    startSec,
    endSec,
    enterSec,
    exitSec,
    playbackSec,
    holdAtEndBoundary = false,
    audioEnergy = 0,
    karaokeCharProgress,
  } = params;

  const prepared = providedPrepared ?? prepareAdvancedBlock(plan, cutouts);
  const { tokenBlock, tokenByFlat, poolSprites, tiles } = prepared;
  if (tokenBlock.totalFlatChars === 0) return false;

  const blockTrans = evaluateBlockTransitionAtTime({
    effect: plan.transitionEffect,
    options: plan.transitionOptions,
    startSec,
    endSec,
    enterSec,
    exitSec,
    playbackSec,
    fontSizePx: plan.fontSizePx,
    tokenBlock,
    holdAtEndBoundary,
    slideOffsetMult: TITLE_CARD_SLIDE_OFFSET_MULT,
    zoomMinScale: TITLE_CARD_ZOOM_MIN_SCALE,
  });
  if (!blockTrans.visible || blockTrans.blockOpacity <= 0.002) return false;

  const blockIdle = evaluateBlockIdleAtTime({
    config: plan.idleEffect,
    timeSec: playbackSec,
    fontSizePx: plan.fontSizePx,
    audioEnergy,
  });

  const finalOpacity = Math.max(
    0,
    Math.min(1, plan.opacity * extraOpacity * blockTrans.blockOpacity * blockIdle.opacityMult)
  );
  if (finalOpacity <= 0.002) return false;

  const totalScaleX = extraScale * blockTrans.blockScale * blockIdle.scaleX;
  const totalScaleY = extraScale * blockTrans.blockScale * blockIdle.scaleY;
  const originX = anchorX + blockIdle.dx;
  const originY = centerY + blockTrans.blockTranslateYPx + blockIdle.dy;

  const padBgX = plan.charBackground.enabled ? plan.charBackground.paddingX * plan.scaleFactor : 0;
  const padBgY = plan.charBackground.enabled ? plan.charBackground.paddingY * plan.scaleFactor : 0;
  const boxLeft =
    plan.align === "left"
      ? 0
      : plan.align === "right"
        ? -plan.maxLineWidth
        : -plan.maxLineWidth / 2;
  const boxTop = -plan.totalHeight / 2;

  let clipRect: ClipRectPx | undefined;
  if (blockTrans.clipRect && isWipeTransition(plan.transitionEffect)) {
    const mX = Math.max(plan.fontSizePx * 0.6, padBgX + plan.outlineWidth * 3 + 12);
    const mY = Math.max(plan.fontSizePx * 0.6, padBgY + plan.outlineWidth * 3 + 12);
    const rx0 = originX + (boxLeft - mX) * totalScaleX;
    const ry0 = originY + (boxTop - mY) * totalScaleY;
    const rw = (plan.maxLineWidth + mX * 2) * totalScaleX;
    const rh = (plan.totalHeight + mY * 2) * totalScaleY;
    clipRect = {
      minX: rx0 + blockTrans.clipRect.x0 * rw,
      minY: ry0 + blockTrans.clipRect.y0 * rh,
      maxX: rx0 + blockTrans.clipRect.x1 * rw,
      maxY: ry0 + blockTrans.clipRect.y1 * rh,
    };
  }

  const hasGlitch =
    plan.idleEffect.effect === "glitch" &&
    (blockIdle.rgbSplitPx > 0.5 || blockIdle.glitchSlices.length > 0);
  const targetBuf = hasGlitch ? new Uint8Array(dstWidth * dstHeight * 4) : dst;

  if (plan.boxEnabled) {
    const padX = Math.max(5, plan.fontSizePx * 0.34);
    const padY = Math.max(2, plan.fontSizePx * 0.14);
    fillRectRgba({
      dst: targetBuf,
      dstWidth,
      dstHeight,
      x: originX + (boxLeft - padX) * totalScaleX,
      y: originY + (boxTop - padY) * totalScaleY,
      w: (plan.maxLineWidth + padX * 2) * totalScaleX,
      h: (plan.totalHeight + padY * 2) * totalScaleY,
      hexColor: plan.boxColor,
      opacity: plan.boxOpacity * finalOpacity,
      clipRect,
    });
  }

  // Evaluate per-char states
  interface EvalChar {
    metric: AdvancedTextBlockPlan["chars"][number];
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
    overrideChar?: string;
  }

  const byFlat = new Map<number, EvalChar>();
  const evalList: EvalChar[] = [];

  for (const metric of plan.chars) {
    const tok = tokenByFlat.get(metric.flatIndex);
    if (!tok) continue;
    const lw = plan.lineWidths[metric.lineIndex] ?? plan.maxLineWidth;
    const lineStartX = plan.align === "left" ? 0 : plan.align === "right" ? -lw : -lw / 2;
    const ly = -plan.totalHeight / 2 + (metric.lineIndex + 0.5) * plan.lineHeight;

    const trans = evaluateCharTransitionTransform({
      effect: plan.transitionEffect,
      options: plan.transitionOptions,
      blockEval: blockTrans,
      token: tok,
      tokenBlock,
      fontSizePx: plan.fontSizePx,
      playbackSec,
      seed: plan.idleEffect.seed || 2027,
    });
    const idle = evaluateCharIdleAtTime({
      config: plan.idleEffect,
      timeSec: playbackSec,
      charIndex: metric.flatIndex,
      fontSizePx: plan.fontSizePx,
    });

    const ec: EvalChar = {
      metric,
      lineStartX,
      ly,
      visible: trans.visible,
      opacity: Math.max(0, Math.min(1, trans.opacity * idle.opacityMult)),
      dx: trans.dx + idle.dx,
      dy: trans.dy + idle.dy,
      scaleX: trans.scaleX * idle.scaleX,
      scaleY: trans.scaleY * idle.scaleY,
      rotationRad: trans.rotationRad + idle.rotationRad,
      blurPx: trans.blurPx,
      overrideChar: trans.overrideChar,
    };
    byFlat.set(metric.flatIndex, ec);
    evalList.push(ec);
  }

  // Pass 1: Cutout Background Tiles behind characters
  if (plan.charBackground.enabled && poolSprites.length > 0 && tiles.length > 0) {
    for (const tile of tiles) {
      let minLeft = Infinity;
      let maxRight = -Infinity;
      let tileLy = 0;
      let sumDx = 0;
      let sumDy = 0;
      let sumRot = 0;
      let sumSx = 0;
      let sumSy = 0;
      let maxOp = 0;
      let visCount = 0;

      for (const fIdx of tile.flatIndices) {
        const ec = byFlat.get(fIdx);
        if (!ec) continue;
        const absLeft = ec.lineStartX + ec.metric.x;
        const absRight = absLeft + ec.metric.width;
        if (absLeft < minLeft) minLeft = absLeft;
        if (absRight > maxRight) maxRight = absRight;
        tileLy = ec.ly;
        if (ec.visible && ec.opacity > 0.005) {
          sumDx += ec.dx;
          sumDy += ec.dy;
          sumRot += ec.rotationRad;
          sumSx += ec.scaleX;
          sumSy += ec.scaleY;
          if (ec.opacity > maxOp) maxOp = ec.opacity;
          visCount++;
        }
      }
      if (visCount === 0 || !Number.isFinite(minLeft) || maxRight <= minLeft) continue;

      const sp = poolSprites[tile.imageSlotIndex % poolSprites.length];
      const tileW = (maxRight - minLeft + padBgX * 2) * tile.scaleFactor;
      const tileH = (plan.fontSizePx * 1.05 + padBgY * 2) * tile.scaleFactor;
      const tileCx =
        originX +
        ((minLeft + maxRight) / 2 + tile.offsetXRefPx * plan.scaleFactor + sumDx / visCount) *
          totalScaleX;
      const tileCy =
        originY +
        (tileLy + tile.offsetYRefPx * plan.scaleFactor + sumDy / visCount) * totalScaleY;

      let sx = (tileW / Math.max(1, sp.width)) * (sumSx / visCount) * totalScaleX;
      let sy = (tileH / Math.max(1, sp.height)) * (sumSy / visCount) * totalScaleY;
      if (plan.charBackground.fitMode === "contain") {
        const uniform = Math.min(sx, sy);
        sx = uniform;
        sy = uniform;
      } else if (plan.charBackground.fitMode === "cover") {
        const uniform = Math.max(sx, sy);
        sx = uniform;
        sy = uniform;
      }

      blitRgbaSpriteAffine({
        dst: targetBuf,
        dstWidth,
        dstHeight,
        sprite: sp,
        dstAnchorX: tileCx,
        dstAnchorY: tileCy,
        scaleX: sx,
        scaleY: sy,
        rotationRad: tile.rotationRad + sumRot / visCount + blockIdle.rotationRad,
        opacity: finalOpacity * plan.charBackground.opacity * maxOp,
        dstClipRect: clipRect,
      });
    }
  }

  // Pass 2: Character Glyphs
  for (const ec of evalList) {
    if (ec.metric.isWhitespace || !ec.visible || ec.opacity <= 0.002) continue;
    const glyphKey =
      ec.overrideChar && plan.scrambleGlyphKeys?.[ec.overrideChar]
        ? plan.scrambleGlyphKeys[ec.overrideChar]
        : ec.metric.glyphKey;
    let sp = glyphs.get(glyphKey);
    if (!sp) continue;

    if (ec.blurPx > 0.75) {
      sp = blurRgbaSprite(sp, ec.blurPx);
    }

    const charCx = originX + (ec.lineStartX + ec.metric.x + ec.metric.width / 2 + ec.dx) * totalScaleX;
    const charCy = originY + (ec.ly + ec.dy) * totalScaleY;
    const sx = ec.scaleX * totalScaleX;
    const sy = ec.scaleY * totalScaleY;
    const rot = ec.rotationRad + blockIdle.rotationRad;
    const op = finalOpacity * ec.opacity;

    blitRgbaSpriteAffine({
      dst: targetBuf,
      dstWidth,
      dstHeight,
      sprite: sp,
      dstAnchorX: charCx,
      dstAnchorY: charCy,
      scaleX: sx,
      scaleY: sy,
      rotationRad: rot,
      opacity: op,
      dstClipRect: clipRect,
    });

    // Optional karaoke sung highlight overpaint for this character
    if (ec.metric.sungGlyphKey && karaokeCharProgress) {
      const kProg = karaokeCharProgress.get(ec.metric.flatIndex) ?? 0;
      if (kProg > 0.005) {
        const sungSp = glyphs.get(ec.metric.sungGlyphKey);
        if (sungSp) {
          const charClip: ClipRectPx | undefined =
            kProg >= 0.995
              ? clipRect
              : {
                  minX: clipRect ? Math.max(clipRect.minX, charCx - (ec.metric.width * sx) / 2 - 2) : charCx - (ec.metric.width * sx) / 2 - 2,
                  minY: clipRect ? clipRect.minY : 0,
                  maxX: Math.min(
                    clipRect ? clipRect.maxX : dstWidth,
                    charCx - (ec.metric.width * sx) / 2 + ec.metric.width * sx * kProg + 1
                  ),
                  maxY: clipRect ? clipRect.maxY : dstHeight,
                };
          blitRgbaSpriteAffine({
            dst: targetBuf,
            dstWidth,
            dstHeight,
            sprite: sungSp,
            dstAnchorX: charCx,
            dstAnchorY: charCy,
            scaleX: sx,
            scaleY: sy,
            rotationRad: rot,
            opacity: op,
            dstClipRect: charClip,
          });
        }
      }
    }
  }

  // Pass 3: Typewriter Blinking Caret "|"
  if (blockTrans.cursorVisible && plan.transitionEffect === "typewriter") {
    let caretLocalX = 0;
    let caretLocalY = -plan.totalHeight / 2 + 0.5 * plan.lineHeight;
    if (blockTrans.cursorAfterFlatIndex >= 0) {
      const lastEc = byFlat.get(blockTrans.cursorAfterFlatIndex);
      if (lastEc) {
        caretLocalX =
          lastEc.lineStartX +
          lastEc.metric.x +
          lastEc.metric.width +
          Math.max(2, plan.fontSizePx * 0.08);
        caretLocalY = lastEc.ly;
      }
    } else {
      const lw0 = plan.lineWidths[0] ?? 0;
      caretLocalX = plan.align === "left" ? 0 : plan.align === "right" ? -lw0 : -lw0 / 2;
    }
    const caretW = Math.max(2, plan.fontSizePx * 0.07) * totalScaleX;
    const caretH = plan.fontSizePx * 0.92 * totalScaleY;
    fillRectRgba({
      dst: targetBuf,
      dstWidth,
      dstHeight,
      x: originX + caretLocalX * totalScaleX,
      y: originY + caretLocalY * totalScaleY - caretH / 2,
      w: caretW,
      h: caretH,
      hexColor: plan.fillColor,
      opacity: finalOpacity,
      clipRect,
    });
  }

  // Composite glitch buffer onto dst
  if (hasGlitch) {
    applyGlitchPostPassToRgba(targetBuf, dstWidth, dstHeight, blockIdle);
    for (let i = 0; i < targetBuf.length; i += 4) {
      const sa = targetBuf[i + 3] / 255;
      if (sa <= 0) continue;
      const da = dst[i + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;
      const invOut = 1 / outA;
      const daRem = da * (1 - sa);
      dst[i] = Math.round((targetBuf[i] * sa + dst[i] * daRem) * invOut);
      dst[i + 1] = Math.round((targetBuf[i + 1] * sa + dst[i + 1] * daRem) * invOut);
      dst[i + 2] = Math.round((targetBuf[i + 2] * sa + dst[i + 2] * daRem) * invOut);
      dst[i + 3] = Math.round(outA * 255);
    }
  }

  return true;
}

async function renderAdvancedCardMovieInternal(params: {
  jobDir: string;
  fileName: string;
  config: TitleCardConfig | EndCardConfig;
  timing: ResolvedCardTimingBase;
  bundle: AdvancedCardSpriteBundle;
  width: number;
  height: number;
  fps: number;
  visualizerTrack?: VisualizerTrackData | null;
  trimStartSec?: number;
  introDeadAirSec?: number;
  audioClipDurationSec?: number;
  isCancelled?: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
}): Promise<RenderedColorOverlayMovie | null> {
  const {
    jobDir,
    fileName,
    config,
    timing,
    bundle,
    width,
    height,
    fps,
    visualizerTrack = null,
    trimStartSec = 0,
    introDeadAirSec = 0,
    audioClipDurationSec,
    isCancelled,
    onProcess,
  } = params;
  if (!config.enabled || !timing.shouldRender || bundle.blocks.length === 0) return null;

  const glyphs = decodeSpriteMap(bundle.glyphSprites);
  const cutouts = decodeSpriteMap(bundle.cutoutSprites);
  const anchorX = getAlignedAnchorX(width, config.x, config.maxWidthPct, config.align);
  const baseY = config.y * height;

  // Resolve sequential / together block entry timings identically to Live Preview & Browser Export
  const blockTimings = resolveCardBlockTimings({
    blocks: bundle.blocks.map((plan) => ({
      role: plan.role === "subtext" ? "subtext" : "title",
      transitionEffect: plan.transitionEffect as TitleCardConfig["transitionEffect"],
      transitionMs: plan.transitionMs,
      transitionOptions: plan.transitionOptions,
      entryTimingMode: plan.entryTimingMode ?? "match-card",
    })),
    timing,
    subtextEntryOrder: bundle.subtextEntryOrder ?? config.subtextEntryOrder,
    subtextSequenceGapMs: bundle.subtextSequenceGapMs ?? config.subtextSequenceGapMs,
  });

  // Compute generous tight bounding box covering cutouts, scatter, drop, shake, and glitch excursions
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const plan of bundle.blocks) {
    const pad = Math.max(
      plan.fontSizePx * 1.6,
      (plan.charBackground.enabled ? Math.max(plan.charBackground.paddingX, plan.charBackground.paddingY) : 0) *
        plan.scaleFactor *
        2 +
        plan.fontSizePx
    );
    const blkAnchorX = anchorX + (plan.anchorOffsetX ?? 0);
    const boxLeft =
      plan.align === "left"
        ? blkAnchorX
        : plan.align === "right"
          ? blkAnchorX - plan.maxLineWidth
          : blkAnchorX - plan.maxLineWidth / 2;
    const cy = baseY + plan.centerOffsetY;
    minX = Math.min(minX, boxLeft - pad);
    maxX = Math.max(maxX, boxLeft + plan.maxLineWidth + pad);
    minY = Math.min(minY, cy - plan.totalHeight / 2 - pad);
    maxY = Math.max(maxY, cy + plan.totalHeight / 2 + pad);
  }
  if (minX >= maxX || minY >= maxY) return null;

  const crop = clampCropRect(minX, minY, maxX, maxY, width, height);
  const windowDur = Math.max(1 / fps, timing.endSec - timing.startSec);
  const totalFrames = Math.max(1, Math.ceil(windowDur * fps) + 1);
  const anyAnimatedIdle = bundle.blocks.some(
    (b) => b.idleEffect.effect !== "none" && b.idleEffect.intensity > 0.001
  );

  // Precompute per-block resolved plans and static tokenization/cutout tiles once outside frame loop
  const resolvedBlocks = bundle.blocks.map((plan, i) => {
    const bt = blockTimings[i];
    const resolvedPlan: AdvancedTextBlockPlan = {
      ...plan,
      transitionOptions: {
        ...plan.transitionOptions,
        enterDelayMs: Math.round(bt.enterDelaySec * 1000),
      },
    };
    return {
      plan: resolvedPlan,
      bt,
      prepared: prepareAdvancedBlock(resolvedPlan, cutouts),
    };
  });

  const computeCardFrameSignature = (frameIndex: number): string => {
    if (anyAnimatedIdle) return `f:${frameIndex}`;
    const t = Math.min(timing.endSec, timing.startSec + frameIndex / fps);
    for (let i = 0; i < resolvedBlocks.length; i++) {
      const { plan, bt } = resolvedBlocks[i];
      const inEnter = t <= timing.startSec + bt.enterDelaySec + bt.enterSec + 0.04;
      const inExit = bt.exitSec > 0 && t >= timing.endSec - bt.exitSec - 0.04;
      const hasCursor = plan.transitionEffect === "typewriter" && plan.transitionOptions.showCursor;
      if (inEnter || inExit || hasCursor) {
        return `f:${frameIndex}`;
      }
    }
    return "static-hold";
  };

  await encodeRgbaBufferMovie({
    jobDir,
    fileName,
    cropW: crop.width,
    cropH: crop.height,
    fps,
    totalFrames,
    isCancelled,
    onProcess,
    getFrameSignature: computeCardFrameSignature,
    renderFrame: (frameIndex, reuseBuf) => {
      const t = Math.min(timing.endSec, timing.startSec + frameIndex / fps);
      const audioRelSec = t - introDeadAirSec;
      const inAudioWindow =
        audioRelSec >= -0.001 &&
        (audioClipDurationSec === undefined || audioRelSec <= audioClipDurationSec + 0.001);
      const audioEnergy =
        inAudioWindow && visualizerTrack
          ? sampleParticleAudioEnergy(visualizerTrack, trimStartSec + audioRelSec, 1)
          : 0;

      const sig = computeCardFrameSignature(frameIndex);
      reuseBuf.fill(0);
      let drewAny = false;

      for (let i = 0; i < resolvedBlocks.length; i++) {
        const { plan: resolvedPlan, bt, prepared } = resolvedBlocks[i];
        const drew = compositeAdvancedBlockToBuffer({
          dst: reuseBuf,
          dstWidth: crop.width,
          dstHeight: crop.height,
          plan: resolvedPlan,
          prepared,
          glyphs,
          cutouts,
          anchorX: anchorX + (resolvedPlan.anchorOffsetX ?? 0) - crop.x,
          centerY: baseY + resolvedPlan.centerOffsetY - crop.y,
          startSec: timing.startSec,
          endSec: timing.endSec,
          enterSec: bt.enterSec,
          exitSec: bt.exitSec,
          playbackSec: t,
          holdAtEndBoundary: timing.holdAtEndBoundary,
          audioEnergy,
        });
        if (drew) drewAny = true;
      }

      return { signature: sig, isEmpty: !drewAny, buffer: reuseBuf };
    },
  });

  return {
    fileName,
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    startSec: timing.startSec,
    endSec: timing.endSec,
  };
}

export async function renderAdvancedTitleCardOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  config: TitleCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  bundle: AdvancedCardSpriteBundle;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  audioClipDurationSec?: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  visualizerTrack?: VisualizerTrackData | null;
  isCancelled?: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
}): Promise<RenderedColorOverlayMovie | null> {
  const normalizedConfig = normalizeTitleCardConfig(params.config);
  const normalizedText = normalizeTitleCardText(params.text);
  const clipCues = resolveClipCues(params);
  const timing = resolveTitleCardTiming({
    config: normalizedConfig,
    text: normalizedText,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: params.clipDurationSec,
    lyricsEnabled: params.lyricsEnabled,
  });
  return renderAdvancedCardMovieInternal({
    jobDir: params.jobDir,
    fileName: params.fileName,
    config: normalizedConfig,
    timing,
    bundle: params.bundle,
    width: params.width,
    height: params.height,
    fps: params.fps,
    visualizerTrack: params.visualizerTrack,
    trimStartSec: params.trimStartSec ?? 0,
    introDeadAirSec: params.introDeadAirSec ?? 0,
    audioClipDurationSec: params.audioClipDurationSec,
    isCancelled: params.isCancelled,
    onProcess: params.onProcess,
  });
}

export async function renderAdvancedEndCardOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  config: EndCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  bundle: AdvancedCardSpriteBundle;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  audioClipDurationSec?: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  visualizerTrack?: VisualizerTrackData | null;
  isCancelled?: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
}): Promise<RenderedColorOverlayMovie | null> {
  const normalizedConfig = normalizeEndCardConfig(params.config);
  const normalizedText = normalizeTitleCardText(params.text);
  const clipCues = resolveClipCues(params);
  const timing = resolveEndCardTiming({
    config: normalizedConfig,
    text: normalizedText,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: params.clipDurationSec,
    lyricsEnabled: params.lyricsEnabled,
  });
  return renderAdvancedCardMovieInternal({
    jobDir: params.jobDir,
    fileName: params.fileName,
    config: normalizedConfig,
    timing,
    bundle: params.bundle,
    width: params.width,
    height: params.height,
    fps: params.fps,
    visualizerTrack: params.visualizerTrack,
    trimStartSec: params.trimStartSec ?? 0,
    introDeadAirSec: params.introDeadAirSec ?? 0,
    audioClipDurationSec: params.audioClipDurationSec,
    isCancelled: params.isCancelled,
    onProcess: params.onProcess,
  });
}

export async function renderAdvancedLyricsOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  cues: LyricCue[];
  style: LyricsStyleConfig;
  bundle: AdvancedLyricsSpriteBundle;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  audioClipDurationSec?: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  visualizerTrack?: VisualizerTrackData | null;
  isCancelled?: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
}): Promise<RenderedColorOverlayMovie | null> {
  const {
    jobDir,
    fileName,
    bundle,
    width,
    height,
    fps,
    clipDurationSec,
    audioClipDurationSec,
    visualizerTrack = null,
    trimStartSec = 0,
    introDeadAirSec = 0,
    isCancelled,
    onProcess,
  } = params;
  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  if (!normalizedStyle.enabled) return null;

  const clippedCues = resolveClipCues(params);
  if (clippedCues.length === 0) return null;

  const shortEdge = Math.min(width, height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, normalizedStyle.fontSizePx * scaleFactor);

  const wrappedCues = clippedCues.map((cue) => {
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
    return {
      cue: { ...cue, text: wrappedText },
      lines,
      lineCount: Math.max(1, lines.length),
      spriteKey: buildCueSpriteKey(wrappedText, cueFont, normalizedStyle.fontFamily),
    };
  });

  const glyphs = decodeSpriteMap(bundle.glyphSprites);
  const cutouts = decodeSpriteMap(bundle.cutoutSprites);
  const contextMap = decodeSpriteMap(bundle.contextByKey);

  const karaokeEnabled = Boolean(normalizedStyle.karaokeEnabled);
  const karaokeMode = normalizedStyle.karaokeMode ?? "wipe";
  const karaokeUnit = normalizedStyle.karaokeUnit ?? "syllable";
  const karaokeLeadInMs = normalizedStyle.karaokeLeadInMs ?? 0;
  const isVideokeTwoLine = normalizedStyle.displayMode === "videoke-2line";

  const karaokeLinesByCue = karaokeEnabled
    ? wrappedCues.map((w) =>
        buildKaraokeLinesForCue({
          cue: w.cue,
          wrappedLines: w.lines,
          unit: karaokeUnit,
          leadInMs: karaokeLeadInMs,
        })
      )
    : [];

  const anchorX = getAlignedAnchorX(
    width,
    normalizedStyle.x,
    normalizedStyle.maxWidthPct,
    normalizedStyle.align
  );
  const centerY = normalizedStyle.y * height;

  const scrollTracks =
    !isVideokeTwoLine && normalizedStyle.transitionEffect === "scroll"
      ? buildScrollSlotTracks(
          buildLyricWindows(wrappedCues.map((w) => w.cue)),
          normalizedStyle.displayMode,
          normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280,
          normalizedStyle.inactiveOpacity ?? 0.42,
          wrappedCues.map((w) => w.lineCount)
        )
      : [];

  const videokeTracks = isVideokeTwoLine
    ? buildVideokeTwoLineTracks(
        wrappedCues,
        normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 240
      )
    : [];

  // Generous tight crop rect around lyrics region
  const padX = Math.max(activeFontSize * 1.8, (normalizedStyle.charBackground?.paddingX ?? 0) * scaleFactor * 2 + activeFontSize);
  const padY = Math.max(activeFontSize * 4.2, (normalizedStyle.charBackground?.paddingY ?? 0) * scaleFactor * 2 + activeFontSize * 3.5);
  const boxHalfW = (normalizedStyle.maxWidthPct * width) / 2;
  const crop = clampCropRect(
    normalizedStyle.x * width - boxHalfW - padX,
    centerY - padY,
    normalizedStyle.x * width + boxHalfW + padX,
    centerY + padY,
    width,
    height
  );

  const totalFrames = Math.max(1, Math.ceil(clipDurationSec * fps) + 1);
  const transitionMs = normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280;
  const transSec = normalizedStyle.transitionEffect === "none" ? 0 : Math.max(0, transitionMs) / 1000;
  const exitSecForCue =
    normalizedStyle.transitionEffect === "fade" || normalizedStyle.transitionOptions?.reverseExit
      ? transSec
      : 0;
  const hasAnimatedIdle =
    Boolean(normalizedStyle.idleEffect) &&
    normalizedStyle.idleEffect!.effect !== "none" &&
    normalizedStyle.idleEffect!.intensity > 0.001;
  const hasTypewriterCursor =
    normalizedStyle.transitionEffect === "typewriter" &&
    Boolean(normalizedStyle.transitionOptions?.showCursor);

  // Precompute per-cue tokenization/cutout tiles and karaoke token grapheme lengths once
  const preparedByKey = new Map<string, PreparedAdvancedBlock>();
  const noTransPlanByKey = new Map<string, AdvancedTextBlockPlan>();
  for (const [k, plan] of Object.entries(bundle.cuesByKey)) {
    preparedByKey.set(k, prepareAdvancedBlock(plan, cutouts));
    noTransPlanByKey.set(k, { ...plan, transitionEffect: "none" });
  }

  const karaokeTokenLensByCue: number[][][] = karaokeEnabled
    ? karaokeLinesByCue.map((lines) =>
        lines.map((kLine) => kLine.tokens.map((tok) => tokenizeTextLines([tok.text]).tokens.length))
      )
    : [];

  const buildKaraokeCharMap = (cueIdx: number, t: number): Map<number, number> | undefined => {
    if (!karaokeEnabled || cueIdx < 0 || cueIdx >= karaokeLinesByCue.length) return undefined;
    const plan = bundle.cuesByKey[wrappedCues[cueIdx].spriteKey];
    if (!plan) return undefined;
    const evalLines = evaluateKaraokeCueAtTime(karaokeLinesByCue[cueIdx], t, karaokeMode);
    const lenLines = karaokeTokenLensByCue[cueIdx];
    const out = new Map<number, number>();
    let flatIdx = 0;
    for (let li = 0; li < evalLines.length; li++) {
      const kLine = evalLines[li];
      const tokLens = lenLines?.[li];
      for (let ti = 0; ti < kLine.tokens.length; ti++) {
        const kTok = kLine.tokens[ti];
        const gLen = tokLens?.[ti] ?? 1;
        for (let g = 0; g < gLen; g++) {
          const frac =
            gLen <= 1 ? kTok.progress : Math.max(0, Math.min(1, kTok.progress * gLen - g));
          out.set(flatIdx++, frac);
        }
      }
    }
    return out;
  };

  const canStaticHoldLyrics =
    !isVideokeTwoLine &&
    normalizedStyle.transitionEffect !== "scroll" &&
    !karaokeEnabled &&
    !hasAnimatedIdle &&
    !hasTypewriterCursor;

  const computeLyricsFrameSignature = (frameIndex: number): string | null => {
    if (isVideokeTwoLine || normalizedStyle.transitionEffect === "scroll") {
      return null;
    }
    const t = frameIndex / fps;
    const activeIdx = findActiveCueIndex(clippedCues, t);
    if (activeIdx === -1) return "";
    if (!canStaticHoldLyrics) return `f:${frameIndex}`;
    const cueObj = clippedCues[activeIdx];
    const inEnter = transSec > 0 && t <= cueObj.startSec + transSec + 0.04;
    const inExit = exitSecForCue > 0 && t >= cueObj.endSec - exitSecForCue - 0.04;
    return inEnter || inExit ? `f:${frameIndex}` : `hold:${activeIdx}`;
  };

  await encodeRgbaBufferMovie({
    jobDir,
    fileName,
    cropW: crop.width,
    cropH: crop.height,
    fps,
    totalFrames,
    isCancelled,
    onProcess,
    getFrameSignature: computeLyricsFrameSignature,
    renderFrame: (frameIndex, reuseBuf) => {
      const t = frameIndex / fps;
      const audioRelSec = t - introDeadAirSec;
      const inAudioWindow =
        audioRelSec >= -0.001 &&
        (audioClipDurationSec === undefined || audioRelSec <= audioClipDurationSec + 0.001);
      const audioEnergy =
        inAudioWindow && visualizerTrack
          ? sampleParticleAudioEnergy(visualizerTrack, trimStartSec + audioRelSec, 1)
          : 0;

      reuseBuf.fill(0);
      let drewAny = false;

      if (isVideokeTwoLine) {
        const waitingOp = Math.max(0.55, normalizedStyle.inactiveOpacity ?? 0.85);
        const slots = evaluateVideokeTracksAtTime(videokeTracks, t, waitingOp);
        for (const slot of slots) {
          const entry = wrappedCues[slot.cueIndex];
          const plan = entry ? noTransPlanByKey.get(entry.spriteKey) : undefined;
          if (!plan || slot.opacity <= 0.002) continue;
          const drew = compositeAdvancedBlockToBuffer({
            dst: reuseBuf,
            dstWidth: crop.width,
            dstHeight: crop.height,
            plan,
            prepared: preparedByKey.get(entry.spriteKey),
            glyphs,
            cutouts,
            anchorX: anchorX - crop.x,
            centerY: centerY + slot.yUnits * activeFontSize - crop.y,
            extraOpacity: slot.opacity,
            startSec: -1000,
            endSec: 1e9,
            enterSec: 0,
            exitSec: 0,
            playbackSec: t,
            holdAtEndBoundary: true,
            audioEnergy,
            karaokeCharProgress: buildKaraokeCharMap(slot.cueIndex, t),
          });
          if (drew) drewAny = true;
        }
        return { signature: `f:${frameIndex}`, isEmpty: !drewAny, buffer: reuseBuf };
      }

      if (normalizedStyle.transitionEffect === "scroll") {
        const slots = evaluateScrollTracksAtTime(scrollTracks, t);
        for (const slot of slots) {
          const entry = wrappedCues[slot.cueIndex];
          if (!entry || slot.opacity <= 0.002) continue;
          if (slot.role === "active") {
            const plan = noTransPlanByKey.get(entry.spriteKey);
            if (!plan) continue;
            const drew = compositeAdvancedBlockToBuffer({
              dst: reuseBuf,
              dstWidth: crop.width,
              dstHeight: crop.height,
              plan,
              prepared: preparedByKey.get(entry.spriteKey),
              glyphs,
              cutouts,
              anchorX: anchorX - crop.x,
              centerY: centerY + slot.yUnits * activeFontSize - crop.y,
              extraScale: slot.scale,
              extraOpacity: slot.opacity,
              startSec: -1000,
              endSec: 1e9,
              enterSec: 0,
              exitSec: 0,
              playbackSec: t,
              holdAtEndBoundary: true,
              audioEnergy,
              karaokeCharProgress: buildKaraokeCharMap(slot.cueIndex, t),
            });
            if (drew) drewAny = true;
          } else {
            const ctxSp = contextMap.get(entry.spriteKey);
            if (!ctxSp) continue;
            blitRgbaSprite({
              dst: reuseBuf,
              dstWidth: crop.width,
              dstHeight: crop.height,
              cropX: 0,
              cropY: 0,
              sprite: ctxSp,
              anchorX: anchorX - crop.x,
              centerY: centerY + slot.yUnits * activeFontSize - crop.y,
              scale: slot.scale,
              opacity: slot.opacity,
            });
            drewAny = true;
          }
        }
        return { signature: `f:${frameIndex}`, isEmpty: !drewAny, buffer: reuseBuf };
      }

      const activeIdx = findActiveCueIndex(clippedCues, t);
      if (activeIdx === -1) {
        return { signature: "", isEmpty: true };
      }

      const curr = wrappedCues[activeIdx];
      const inactiveOp = normalizedStyle.inactiveOpacity ?? 0.42;
      const showPrev = normalizedStyle.displayMode === "three-line" && activeIdx > 0;
      const showNext =
        (normalizedStyle.displayMode === "current-next" ||
          normalizedStyle.displayMode === "three-line") &&
        activeIdx < wrappedCues.length - 1;

      if (showPrev) {
        const prev = wrappedCues[activeIdx - 1];
        const psp = contextMap.get(prev.spriteKey);
        if (psp) {
          const offset = computePrevCenterOffsetUnits(curr.lineCount, prev.lineCount) * activeFontSize;
          blitRgbaSprite({
            dst: reuseBuf,
            dstWidth: crop.width,
            dstHeight: crop.height,
            cropX: 0,
            cropY: 0,
            sprite: psp,
            anchorX: anchorX - crop.x,
            centerY: centerY + offset - crop.y,
            scale: INACTIVE_SCALE,
            opacity: inactiveOp,
          });
          drewAny = true;
        }
      }

      const activePlan = bundle.cuesByKey[curr.spriteKey];
      if (activePlan) {
        const cueObj = clippedCues[activeIdx];
        const drew = compositeAdvancedBlockToBuffer({
          dst: reuseBuf,
          dstWidth: crop.width,
          dstHeight: crop.height,
          plan: activePlan,
          prepared: preparedByKey.get(curr.spriteKey),
          glyphs,
          cutouts,
          anchorX: anchorX - crop.x,
          centerY: centerY - crop.y,
          startSec: cueObj.startSec,
          endSec: cueObj.endSec,
          enterSec: transSec,
          exitSec: exitSecForCue,
          playbackSec: t,
          holdAtEndBoundary: true,
          audioEnergy,
          karaokeCharProgress: buildKaraokeCharMap(activeIdx, t),
        });
        if (drew) drewAny = true;
      }

      if (showNext) {
        const next = wrappedCues[activeIdx + 1];
        const nsp = contextMap.get(next.spriteKey);
        if (nsp) {
          const offset = computeNextCenterOffsetUnits(curr.lineCount, next.lineCount) * activeFontSize;
          blitRgbaSprite({
            dst: reuseBuf,
            dstWidth: crop.width,
            dstHeight: crop.height,
            cropX: 0,
            cropY: 0,
            sprite: nsp,
            anchorX: anchorX - crop.x,
            centerY: centerY + offset - crop.y,
            scale: INACTIVE_SCALE,
            opacity: inactiveOp,
          });
          drewAny = true;
        }
      }

      const sig = computeLyricsFrameSignature(frameIndex) ?? `f:${frameIndex}`;
      return { signature: sig, isEmpty: !drewAny, buffer: reuseBuf };
    },
  });

  return {
    fileName,
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    startSec: 0,
    endSec: clipDurationSec,
  };
}
