/**
 * Pure-TypeScript anti-aliased RGBA rasterizer for all 10 midground particle presets
 * and Super Heat displacement map frames.
 *
 * Uses precomputed squared-distance (d^2) falloff lookup tables to eliminate per-pixel
 * `Math.sqrt` calls in hot loops, plus smart render scaling for soft glowing presets.
 * Shared 1:1 across Live Preview, Browser WebCodecs MP4 Export, and Desktop FFmpeg MP4 Export.
 */

import type { ParticleEffectType, ParticlesConfig } from "./particleConfig.js";
import {
  computeHeatWarpOffset,
  evaluateParticlesFrame,
  type EvaluatedParticle,
} from "./particleEngine.js";

export interface ParticleRenderScratch {
  instances: EvaluatedParticle[];
}

export function createParticleRenderScratch(): ParticleRenderScratch {
  return { instances: [] };
}

// --- Precomputed d^2 lookup tables (256 buckets across d^2 in [0, 1]) ---
const LUT_SIZE = 256;
const LUT_MAX_IDX = LUT_SIZE - 1;

/** Soft glowing orb halo falloff: (1 - d)^2 * (0.45 + 0.55*(1 - d)) */
const SOFT_GLOW_LUT = new Float32Array(LUT_SIZE);
/** Hot core white-mix boost for additive orbs when d < 0.42 */
const CORE_HOT_LUT = new Float32Array(LUT_SIZE);
/** Quadratic heat-wisp falloff: (1 - d)^2 */
const WISP_FALLOFF_LUT = new Float32Array(LUT_SIZE);
/** Camera bokeh disc alpha profile (feathered disc + bright outer rim) */
const BOKEH_ALPHA_LUT = new Float32Array(LUT_SIZE);
/** Camera bokeh rim white-boost profile */
const BOKEH_RIM_LUT = new Float32Array(LUT_SIZE);
/** Crisp-edge smoothstep snow/orb LUT (edgeStart = 0.45) */
const SNOW_CRISP_LUT = new Float32Array(LUT_SIZE);
/** Softer bokeh-snow LUT (edgeStart = 0.25) */
const SNOW_SOFT_LUT = new Float32Array(LUT_SIZE);
/** Bubble base interior + crisp iridescent rim alpha profile */
const BUBBLE_ALPHA_LUT = new Float32Array(LUT_SIZE);
/** Bubble rim intensity profile (peaks near d = 0.90) */
const BUBBLE_RIM_LUT = new Float32Array(LUT_SIZE);

for (let i = 0; i < LUT_SIZE; i++) {
  const d2 = i / LUT_MAX_IDX;
  const d = Math.sqrt(d2);
  const inv = 1 - d;

  SOFT_GLOW_LUT[i] = inv * inv * (0.45 + 0.55 * inv);
  CORE_HOT_LUT[i] = d < 0.42 ? (1 - d / 0.42) * 0.55 : 0;
  WISP_FALLOFF_LUT[i] = inv * inv;

  let disc = 0.68;
  if (d > 0.82) {
    const t = (d - 0.82) / 0.18;
    disc = 0.68 * (1 - t * t * (3 - 2 * t));
  }
  const ringDist = Math.abs(d - 0.82) / 0.14;
  const rim = ringDist < 1 ? (1 - ringDist * ringDist) * 0.45 : 0;
  BOKEH_ALPHA_LUT[i] = Math.min(1, disc + rim);
  BOKEH_RIM_LUT[i] = rim * 0.5;

  const evalSnow = (edgeStart: number) => {
    if (d <= edgeStart) return 1;
    const t = (d - edgeStart) / (1 - edgeStart);
    return 1 - t * t * (3 - 2 * t);
  };
  SNOW_CRISP_LUT[i] = evalSnow(0.45);
  SNOW_SOFT_LUT[i] = evalSnow(0.25);

  // Soap bubble: very sheer interior (0.10..0.24 Fresnel edge) + crisp bright outer shell at d ~ 0.90
  const fresnel = 0.08 + 0.24 * Math.pow(d, 3.2);
  const shellDist = Math.abs(d - 0.91) / 0.095;
  const shell = shellDist < 1 ? (1 - shellDist * shellDist) * 0.85 : 0;
  const outerFade = d > 0.95 ? Math.max(0, (1 - d) / 0.05) : 1;
  BUBBLE_ALPHA_LUT[i] = Math.min(1, (fresnel + shell) * outerFade);
  BUBBLE_RIM_LUT[i] = shell * outerFade;
}

/**
 * Effects whose visuals consist purely of soft glowing orbs / plumes / bokeh
 * and benefit from 0.5x export rasterization upscaled with bilinear filtering (4x faster).
 */
const SOFT_GLOW_EFFECTS = new Set<ParticleEffectType>([
  "fireflies",
  "embers",
  "super-heat",
  "bokeh",
  "snow",
  "fireworks",
  "fog",
]);

/**
 * Computes optimal even-dimensioned render resolution for particle export.
 * Soft glowing effects render at 0.5x for >= 720p outputs (4x fewer pixels, smoother glows),
 * while crisp geometric effects (rain, leaves, confetti, starfield, bubbles) stay full-res.
 */
export function getParticleExportRenderSize(
  videoWidth: number,
  videoHeight: number,
  effect: ParticleEffectType
): { renderW: number; renderH: number; isScaled: boolean } {
  const safeW = Math.max(16, Math.round(videoWidth));
  const safeH = Math.max(16, Math.round(videoHeight));
  const shortEdge = Math.min(safeW, safeH);

  if (SOFT_GLOW_EFFECTS.has(effect) && shortEdge >= 640) {
    const rawW = Math.max(16, Math.round(safeW * 0.5));
    const rawH = Math.max(16, Math.round(safeH * 0.5));
    const renderW = rawW % 2 === 0 ? rawW : rawW + 1;
    const renderH = rawH % 2 === 0 ? rawH : rawH + 1;
    return {
      renderW,
      renderH,
      isScaled: renderW !== safeW || renderH !== safeH,
    };
  }

  return { renderW: safeW, renderH: safeH, isScaled: false };
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return (v + 0.5) | 0;
}

/**
 * Blends a straight-alpha pixel `(sr, sg, sb, sa)` into `rgba[off..off+3]`.
 * When `additive` is true, overlapping particles inside the particle layer accumulate
 * luminous screen/additive glow while keeping valid straight RGBA output for downstream overlay.
 */
function blendPixel(
  rgba: Uint8Array | Uint8ClampedArray,
  off: number,
  sr: number,
  sg: number,
  sb: number,
  sa: number,
  additive: boolean
): void {
  if (sa <= 0.002) return;
  const daByte = rgba[off + 3];

  if (daByte === 0) {
    rgba[off] = clampByte(sr);
    rgba[off + 1] = clampByte(sg);
    rgba[off + 2] = clampByte(sb);
    rgba[off + 3] = clampByte(sa * 255);
    return;
  }

  const da = daByte * (1 / 255);

  if (additive) {
    const outA = da + sa - da * sa * 0.45;
    const clampedA = outA > 1 ? 1 : outA;
    if (clampedA <= 0.001) return;
    let pr = rgba[off] * da + sr * sa;
    let pg = rgba[off + 1] * da + sg * sa;
    let pb = rgba[off + 2] * da + sb * sa;
    if (pr > 255) pr = 255;
    if (pg > 255) pg = 255;
    if (pb > 255) pb = 255;
    const invA = 1 / clampedA;
    rgba[off] = clampByte(pr * invA);
    rgba[off + 1] = clampByte(pg * invA);
    rgba[off + 2] = clampByte(pb * invA);
    rgba[off + 3] = clampByte(clampedA * 255);
    return;
  }

  // Standard Porter-Duff source-over compositing
  const invSa = 1 - sa;
  const outA = sa + da * invSa;
  if (outA <= 0.001) return;
  const invOutA = 1 / outA;
  const dstW = da * invSa;
  rgba[off] = clampByte((sr * sa + rgba[off] * dstW) * invOutA);
  rgba[off + 1] = clampByte((sg * sa + rgba[off + 1] * dstW) * invOutA);
  rgba[off + 2] = clampByte((sb * sa + rgba[off + 2] * dstW) * invOutA);
  rgba[off + 3] = clampByte(outA * 255);
}

/**
 * Draws a soft radial orb using precomputed d^2 LUTs (zero `Math.sqrt` per pixel).
 */
function drawGlowOrb(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
  softness: number,
  additive: boolean
): void {
  const rad = Math.max(1.2, Math.min(96, radius));
  const x0 = Math.max(0, Math.floor(cx - rad - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + rad + 1));
  const y0 = Math.max(0, Math.floor(cy - rad - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + rad + 1));
  if (x1 < x0 || y1 < y0) return;

  const invR = 1 / rad;
  const falloffLut =
    softness >= 0.7 ? SOFT_GLOW_LUT : softness >= 0.58 ? SNOW_SOFT_LUT : SNOW_CRISP_LUT;
  const drHot = 255 - r;
  const dgHot = 255 - g;
  const dbHot = 255 - b;

  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) * invR;
    const dy2 = dy * dy;
    if (dy2 >= 1) continue;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) * invR;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;

      const idx = (d2 * LUT_MAX_IDX) | 0;
      const sa = alpha * falloffLut[idx];
      if (sa <= 0.002) continue;

      if (additive) {
        const hot = CORE_HOT_LUT[idx];
        blendPixel(
          rgba,
          rowOff + x * 4,
          r + drHot * hot,
          g + dgHot * hot,
          b + dbHot * hot,
          sa,
          true
        );
      } else {
        blendPixel(rgba, rowOff + x * 4, r, g, b, sa, false);
      }
    }
  }
}

/**
 * Draws a translucent out-of-focus camera bokeh disc with a subtle brighter rim (LUT-accelerated).
 */
function drawBokehOrb(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const rad = Math.max(2.5, Math.min(84, radius));
  const x0 = Math.max(0, Math.floor(cx - rad - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + rad + 1));
  const y0 = Math.max(0, Math.floor(cy - rad - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + rad + 1));
  if (x1 < x0 || y1 < y0) return;

  const invR = 1 / rad;
  const drRim = 255 - r;
  const dgRim = 255 - g;
  const dbRim = 255 - b;

  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) * invR;
    const dy2 = dy * dy;
    if (dy2 >= 1) continue;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) * invR;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;

      const idx = (d2 * LUT_MAX_IDX) | 0;
      const sa = alpha * BOKEH_ALPHA_LUT[idx];
      if (sa <= 0.002) continue;
      const rim = BOKEH_RIM_LUT[idx];
      blendPixel(rgba, rowOff + x * 4, r + drRim * rim, g + dgRim * rim, b + dbRim * rim, sa, true);
    }
  }
}

/**
 * Draws a translucent soap bubble with Fresnel rim, subtle iridescent tinting,
 * upper-left specular highlight, and soft lower-right bounce glint (LUT-accelerated).
 */
function drawBubbleOrb(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const rad = Math.max(2.8, Math.min(80, radius));
  const x0 = Math.max(0, Math.floor(cx - rad - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + rad + 1));
  const y0 = Math.max(0, Math.floor(cy - rad - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + rad + 1));
  if (x1 < x0 || y1 < y0) return;

  const invR = 1 / rad;
  // Subtle wobble of the specular highlight position
  const wobble = Math.sin(angle) * 0.06;
  const specX = -0.34 + wobble;
  const specY = -0.34 - wobble * 0.5;
  const bounceX = 0.36;
  const bounceY = 0.38;

  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) * invR;
    const dy2 = dy * dy;
    if (dy2 >= 1) continue;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) * invR;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;

      const idx = (d2 * LUT_MAX_IDX) | 0;
      const baseA = BUBBLE_ALPHA_LUT[idx];
      const rim = BUBBLE_RIM_LUT[idx];

      // Primary upper-left glossy white specular dot
      const sdx = dx - specX;
      const sdy = dy - specY;
      const specD2 = (sdx * sdx + sdy * sdy) * 18.0; // radius ~ 0.23
      const spec = specD2 < 1 ? (1 - specD2) * (1 - specD2) * 0.92 : 0;

      // Secondary lower-right subtle bounce glint
      const bdx = dx - bounceX;
      const bdy = dy - bounceY;
      const bounceD2 = (bdx * bdx + bdy * bdy) * 28.0;
      const bounce = bounceD2 < 1 ? (1 - bounceD2) * 0.32 : 0;

      const sa = alpha * Math.min(1, baseA + spec + bounce);
      if (sa <= 0.002) continue;

      // Subtle iridescent soap-film shift across the rim (warm top-right / cool bottom-left)
      const irid = (dx - dy) * 0.5; // -0.7..+0.7
      const rimBoost = rim * 0.45;
      const whiteMix = Math.min(1, spec * 0.95 + bounce * 0.5 + rimBoost * 0.35);

      const pr = Math.min(255, Math.max(0, r + irid * 48 * rim + (255 - r) * whiteMix));
      const pg = Math.min(255, Math.max(0, g + Math.abs(irid) * 24 * rim + (255 - g) * whiteMix));
      const pb = Math.min(255, Math.max(0, b - irid * 42 * rim + (255 - b) * whiteMix));

      blendPixel(rgba, rowOff + x * 4, pr, pg, pb, sa, false);
    }
  }
}

/**
 * Draws a soft horizontal billowing fog/mist cloud puff using translucent source-over
 * compositing and the precomputed `SOFT_GLOW_LUT` (ultra-smooth veil with zero harsh blowout).
 */
function drawFogCloud(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  length: number,
  angle: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const rx = Math.max(10, Math.min(260, length * 0.5));
  const ry = Math.max(8, Math.min(180, radius * 0.5));
  const bound = Math.max(rx, ry) + 2;
  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invRx = 1 / rx;
  const invRy = 1 / ry;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = (px * cosA - py * sinA) * invRx;
      const ly = (px * sinA + py * cosA) * invRy;
      const d2 = lx * lx + ly * ly;
      if (d2 >= 1) continue;
      // Subtle wispy billow modulation so clouds feel organic rather than uniform ovals
      const billow = 0.86 + 0.14 * Math.sin(lx * 3.2 + ly * 2.1);
      const sa = alpha * SOFT_GLOW_LUT[(d2 * LUT_MAX_IDX) | 0] * billow;
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, r, g, b, sa, false);
    }
  }
}

/**
 * Draws an elongated, softly blurred rising thermal heat plume (Super Heat wisps, LUT-accelerated).
 */
function drawHeatWisp(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  length: number,
  angle: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const rx = Math.max(4, Math.min(110, length * 0.5));
  const ry = Math.max(3, Math.min(80, radius * 0.55));
  const bound = Math.max(rx, ry) + 2;
  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invRx = 1 / rx;
  const invRy = 1 / ry;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = (px * cosA - py * sinA) * invRx;
      const ly = (px * sinA + py * cosA) * invRy;
      const d2 = lx * lx + ly * ly;
      if (d2 >= 1) continue;
      const sa = alpha * WISP_FALLOFF_LUT[(d2 * LUT_MAX_IDX) | 0];
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, r, g, b, sa, true);
    }
  }
}

/**
 * Draws an anti-aliased tapered directional streak (Rain droplets & Starfield shooting stars).
 */
function drawTaperedStreak(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  halfWidth: number,
  length: number,
  angle: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
  additive: boolean
): void {
  const halfLen = Math.max(1.5, Math.min(180, length * 0.5));
  const hw = Math.max(0.65, Math.min(8, halfWidth));
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const ax = cx - cosA * halfLen;
  const ay = cy - sinA * halfLen;
  const bx = cx + cosA * halfLen;
  const by = cy + sinA * halfLen;

  const pad = hw + 1.5;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - pad));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + pad));
  if (x1 < x0 || y1 < y0) return;

  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 0.0001) return;
  const invLenSq = 1 / lenSq;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - ay;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - ax;
      const tRaw = (px * vx + py * vy) * invLenSq;
      if (tRaw < -0.05 || tRaw > 1.05) continue;
      const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
      const dx = px - vx * t;
      const dy = py - vy * t;
      const localRadius = hw * (0.35 + 0.65 * t);
      const maxR = localRadius + 1;
      const distSq = dx * dx + dy * dy;
      if (distSq >= maxR * maxR) continue;

      const dist = Math.sqrt(distSq);
      const cov = Math.max(0, Math.min(1, localRadius + 0.6 - dist));
      const headWeight = 0.2 + 0.8 * Math.pow(t, 0.85);
      const sa = alpha * cov * headWeight;
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, r, g, b, sa, additive);
    }
  }
}

/**
 * Draws a rotated, 3D-foreshortened pointed leaf silhouette with a subtle center vein.
 */
function drawLeafShape(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  length: number,
  angle: number,
  flipScale: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const halfLen = Math.max(3, Math.min(48, length * 0.5));
  const flipMag = Math.max(0.24, Math.abs(flipScale));
  const halfWid = Math.max(1.8, Math.min(34, radius * 0.62 * flipMag));
  const bound = Math.max(halfLen, halfWid) + 2;

  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invHalfLen = 1 / halfLen;
  const shade = flipScale >= 0 ? 1.04 : 0.78;
  const lr = Math.min(255, r * shade);
  const lg = Math.min(255, g * shade);
  const lb = Math.min(255, b * shade);

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = px * cosA - py * sinA;
      const ly = px * sinA + py * cosA;
      const u = lx * invHalfLen;
      const absU = u < 0 ? -u : u;
      if (absU >= 1.05) continue;

      const widthAtU = Math.max(0, (1 - absU * absU) * (1 - 0.18 * u)) * halfWid;
      const absLy = ly < 0 ? -ly : ly;
      const distOut = absLy - widthAtU;
      if (distOut >= 1.0) continue;

      const tipFade = absU > 0.92 ? Math.max(0, (1.02 - absU) * 10) : 1;
      const cov = Math.max(0, Math.min(1, 0.75 - distOut)) * tipFade;
      const sa = alpha * cov;
      if (sa <= 0.002) continue;

      const veinMix = absLy < 1.1 ? (1 - absLy * (1 / 1.1)) * 0.22 : 0;
      const pr = lr * (1 - veinMix) + 51 * veinMix;
      const pg = lg * (1 - veinMix) + 34.5 * veinMix;
      const pb = lb * (1 - veinMix) + 16 * veinMix;

      blendPixel(rgba, rowOff + x * 4, pr, pg, pb, sa, false);
    }
  }
}

/**
 * Draws a rotated, 3D-tumbling confetti rectangle with front/back shading.
 */
function drawConfettiQuad(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  length: number,
  angle: number,
  flipScale: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const halfLen = Math.max(2, Math.min(30, length * 0.5));
  const flipMag = Math.max(0.18, Math.abs(flipScale));
  const halfWid = Math.max(1.2, Math.min(20, radius * 0.55 * flipMag));
  const bound = Math.hypot(halfLen, halfWid) + 2;

  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const shade = flipScale >= 0 ? 1.06 : 0.72;
  const cr = Math.min(255, r * shade);
  const cg = Math.min(255, g * shade);
  const cb = Math.min(255, b * shade);

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = Math.abs(px * cosA - py * sinA);
      const ly = Math.abs(px * sinA + py * cosA);
      const dx = lx - halfLen;
      const dy = ly - halfWid;
      if (dx >= 1 || dy >= 1) continue;

      const covX = Math.max(0, Math.min(1, 0.7 - dx));
      const covY = Math.max(0, Math.min(1, 0.7 - dy));
      const sa = alpha * covX * covY;
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, cr, cg, cb, sa, false);
    }
  }
}

/**
 * Draws a bright star with a 4-point cross sparkle glint.
 */
function drawStarGlint(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  spikeLen: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  drawGlowOrb(rgba, w, h, cx, cy, radius * 1.15, r, g, b, alpha, 0.72, true);

  const arm = Math.max(3, Math.min(36, spikeLen));
  const thick = Math.max(0.7, Math.min(2.4, radius * 0.28));
  const x0 = Math.max(0, Math.floor(cx - arm - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + arm + 1));
  const y0 = Math.max(0, Math.floor(cy - arm - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + arm + 1));
  if (x1 < x0 || y1 < y0) return;

  const invArm = 1 / arm;
  const invThick = 1 / (thick + 0.6);
  const sr = r + (255 - r) * 0.6;
  const sg = g + (255 - g) * 0.6;
  const sb = b + (255 - b) * 0.6;

  for (let y = y0; y <= y1; y++) {
    const ady = Math.abs(y + 0.5 - cy);
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const adx = Math.abs(x + 0.5 - cx);
      let spike = 0;
      if (ady < thick + 0.8 && adx <= arm) {
        const across = Math.max(0, 1 - ady * invThick);
        const along = 1 - adx * invArm;
        spike = Math.max(spike, across * along * along);
      }
      if (adx < thick + 0.8 && ady <= arm) {
        const across = Math.max(0, 1 - adx * invThick);
        const along = 1 - ady * invArm;
        spike = Math.max(spike, across * along * along);
      }
      if (spike <= 0.01) continue;
      const sa = alpha * spike * 0.85;
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, sr, sg, sb, sa, true);
    }
  }
}

/**
 * Renders the complete particle layer for `(config, timeSec, audioEnergy)` into a
 * zeroed RGBA pixel buffer (`width * height * 4` bytes).
 */
export function renderParticlesToRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  config: ParticlesConfig,
  timeSec: number,
  audioEnergy = 0,
  scratch?: ParticleRenderScratch
): void {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  rgba.fill(0);

  if (!config.enabled) return;

  const instances = evaluateParticlesFrame(
    config,
    timeSec,
    audioEnergy,
    scratch?.instances
  );
  if (instances.length === 0) return;

  const shortEdgeScale = Math.min(safeW, safeH) / 1080;

  for (let i = 0; i < instances.length; i++) {
    const p = instances[i];
    if (p.alpha <= 0.003) continue;

    const cx = p.x * safeW;
    const cy = p.y * safeH;
    const rad = p.radiusRefPx * shortEdgeScale;
    const len = p.lengthRefPx * shortEdgeScale;

    switch (p.shape) {
      case "glow-orb":
        drawGlowOrb(rgba, safeW, safeH, cx, cy, rad, p.r, p.g, p.b, p.alpha, p.softness, p.additive);
        break;
      case "bokeh-orb":
        drawBokehOrb(rgba, safeW, safeH, cx, cy, rad, p.r, p.g, p.b, p.alpha);
        break;
      case "bubble":
        drawBubbleOrb(rgba, safeW, safeH, cx, cy, rad, p.angle, p.r, p.g, p.b, p.alpha);
        break;
      case "fog-cloud":
        drawFogCloud(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.r, p.g, p.b, p.alpha);
        break;
      case "heat-wisp":
        drawHeatWisp(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.r, p.g, p.b, p.alpha);
        break;
      case "streak":
        drawTaperedStreak(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.r, p.g, p.b, p.alpha, p.additive);
        break;
      case "leaf":
        drawLeafShape(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.flipScale, p.r, p.g, p.b, p.alpha);
        break;
      case "confetti":
        drawConfettiQuad(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.flipScale, p.r, p.g, p.b, p.alpha);
        break;
      case "star-glint":
        drawStarGlint(rgba, safeW, safeH, cx, cy, rad, len, p.r, p.g, p.b, p.alpha);
        break;
    }
  }
}

/**
 * Computes compact, even-dimensioned displacement map dimensions matching the video aspect ratio
 * (~160px on the long edge) for fast FFmpeg `displace` heat-haze warping.
 */
export function getHeatWarpMapDimensions(
  videoWidth: number,
  videoHeight: number
): { mapW: number; mapH: number } {
  const maxDim = 160;
  const safeW = Math.max(16, videoWidth);
  const safeH = Math.max(16, videoHeight);
  const scale = maxDim / Math.max(safeW, safeH);
  const rawW = Math.max(16, Math.round(safeW * scale));
  const rawH = Math.max(16, Math.round(safeH * scale));
  return {
    mapW: rawW % 2 === 0 ? rawW : rawW + 1,
    mapH: rawH % 2 === 0 ? rawH : rawH + 1,
  };
}

/**
 * Renders one 8-bit grayscale X/Y displacement map frame pair for FFmpeg's `displace` filter
 * where byte value `128` represents zero displacement and `128 + d` shifts pixels by `d`.
 */
export function renderHeatWarpMapFrame(params: {
  xMap: Uint8Array;
  yMap: Uint8Array;
  mapW: number;
  mapH: number;
  videoW: number;
  videoH: number;
  timeSec: number;
  seed: number;
  strength: number;
}): void {
  const { xMap, yMap, mapW, mapH, videoW, videoH, timeSec, seed, strength } = params;
  for (let y = 0; y < mapH; y++) {
    const normY = (y + 0.5) / mapH;
    const rowOff = y * mapW;
    for (let x = 0; x < mapW; x++) {
      const normX = (x + 0.5) / mapW;
      const { dxNorm, dyNorm } = computeHeatWarpOffset(normX, normY, timeSec, seed, strength);
      xMap[rowOff + x] = clampByte(128 + dxNorm * videoW);
      yMap[rowOff + x] = clampByte(128 + dyNorm * videoH);
    }
  }
}
