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
  "light-rays",
  "smoke",
  "lightning",
  "warp",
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
 * Draws a crisp rotated heart silhouette using the implicit heart curve `(u^2 + v^2 - 1)^3 - u^2 v^3 <= 0`
 * with smooth anti-aliased edges and a subtle glossy top-left highlight.
 */
function drawHeartShape(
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
  const rad = Math.max(3, Math.min(48, radius));
  const bound = rad * 1.35 + 2;
  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invR = 1.25 / rad;
  const aaWidth = Math.max(0.14, 1.8 / rad);

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const u = (px * cosA - py * sinA) * invR;
      const v = -(px * sinA + py * cosA) * invR + 0.12;
      const u2 = u * u;
      const v2 = v * v;
      const a = u2 + v2 - 1;
      const f = a * a * a - u2 * v2 * v;
      if (f > aaWidth) continue;

      const cov = f <= -aaWidth ? 1 : (aaWidth - f) / (2 * aaWidth);
      const sa = alpha * cov;
      if (sa <= 0.002) continue;

      // Subtle glossy top-left lobe highlight
      const hl = u < 0 && v > 0.1 ? Math.max(0, 1 - ((u + 0.42) * (u + 0.42) + (v - 0.52) * (v - 0.52)) * 4.5) * 0.35 : 0;
      blendPixel(
        rgba,
        rowOff + x * 4,
        r + (255 - r) * hl,
        g + (255 - g) * hl,
        b + (255 - b) * hl,
        sa,
        false
      );
    }
  }
}

/**
 * Draws a soft, curved cherry/rose flower petal with a delicate top notch and 3D flip shading.
 */
function drawPetalShape(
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
  const halfLen = Math.max(2.5, Math.min(36, length * 0.5));
  const flipMag = Math.max(0.25, Math.abs(flipScale));
  const halfWid = Math.max(2, Math.min(28, radius * 0.72 * flipMag));
  const bound = Math.max(halfLen, halfWid) + 2;

  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invLen = 1 / halfLen;
  const shade = flipScale >= 0 ? 1.04 : 0.84;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = px * cosA - py * sinA;
      const ly = px * sinA + py * cosA;
      const u = lx * invLen; // -1 (stem base) .. +1 (petal tip)
      if (u < -1.04 || u > 1.04) continue;

      // Teardrop petal profile: rounded wide tip with a subtle cherry-blossom notch at u -> 1
      const baseEnv = Math.max(0, (1 - u * u) * (0.72 + 0.45 * u));
      const notch = u > 0.65 && Math.abs(ly) < halfWid * 0.25 ? (u - 0.65) * 2.2 : 0;
      const effU = u + notch * 0.12;
      if (effU > 1.0) continue;

      const widthAtU = baseEnv * halfWid;
      const distOut = Math.abs(ly) - widthAtU;
      if (distOut >= 1.0) continue;

      const cov = Math.max(0, Math.min(1, 0.78 - distOut));
      const sa = alpha * cov;
      if (sa <= 0.002) continue;

      // Soft brighter pastel blush near the petal base
      const blush = Math.max(0, (0.3 - u) * 0.25);
      const pr = Math.min(255, (r + (255 - r) * blush) * shade);
      const pg = Math.min(255, (g + (255 - g) * blush) * shade);
      const pb = Math.min(255, (b + (255 - b) * blush) * shade);
      blendPixel(rgba, rowOff + x * 4, pr, pg, pb, sa, false);
    }
  }
}

/**
 * Draws a slender gracefully curved feather plume with a soft central quill.
 */
function drawFeatherShape(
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
  const halfLen = Math.max(4, Math.min(54, length * 0.5));
  const halfWid = Math.max(2, Math.min(22, radius * 0.46 * Math.max(0.35, Math.abs(flipScale))));
  const bound = Math.max(halfLen, halfWid) + 4;

  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invLen = 1 / halfLen;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = px * cosA - py * sinA;
      const ly = px * sinA + py * cosA;
      const u = lx * invLen;
      if (u < -1.04 || u > 1.04) continue;

      // Gentle graceful curve along the feather shaft
      const spineY = (u * u - 0.35) * halfWid * 0.42;
      const dy = Math.abs(ly - spineY);
      // Tapered plume envelope (bare thin quill at u < -0.7, fluffy barbs across body)
      const plumeW =
        u < -0.68
          ? 0.9
          : Math.max(0.8, Math.sin(Math.max(0, Math.min(1, (u + 0.72) / 1.72)) * Math.PI) * halfWid);
      const distOut = dy - plumeW;
      if (distOut >= 1.1) continue;

      // Soft airy barb falloff toward outer edge + crisp bright central quill
      const edgeCov = Math.max(0, Math.min(1, 0.8 - distOut));
      const barbSoft = plumeW > 2 ? 0.55 + 0.45 * Math.max(0, 1 - dy / plumeW) : 1;
      const quill = dy < 1.1 ? 0.3 : 0;
      const sa = alpha * edgeCov * Math.min(1, barbSoft + quill);
      if (sa <= 0.002) continue;

      blendPixel(
        rgba,
        rowOff + x * 4,
        r + (255 - r) * quill,
        g + (255 - g) * quill,
        b + (255 - b) * quill,
        sa,
        false
      );
    }
  }
}

/**
 * Draws a crisp procedural musical note: single eighth note (`♪`, variant 0) or
 * beamed double eighth note (`♫`, variant 1).
 */
function drawMusicNoteShape(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  variantCode: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const s = Math.max(4, Math.min(40, radius));
  const isBeamed = variantCode === 1;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const mapPt = (lx: number, ly: number): [number, number] => [
    cx + lx * cosA - ly * sinA,
    cy + lx * sinA + ly * cosA,
  ];

  const stemW = Math.max(1.0, s * 0.13);
  const headR = Math.max(1.8, s * 0.28);

  if (isBeamed) {
    // Two noteheads + two stems + tilted top beam
    const [h1x, h1y] = mapPt(-s * 0.45, s * 0.42);
    const [h2x, h2y] = mapPt(s * 0.45, s * 0.25);
    const [t1x, t1y] = mapPt(-s * 0.25, -s * 0.65);
    const [t2x, t2y] = mapPt(s * 0.65, -s * 0.82);
    const [b1x, b1y] = mapPt(-s * 0.25, s * 0.36);
    const [b2x, b2y] = mapPt(s * 0.65, s * 0.19);

    drawGlowOrb(rgba, w, h, h1x, h1y, headR * 1.15, r, g, b, alpha, 0.25, false);
    drawGlowOrb(rgba, w, h, h2x, h2y, headR * 1.15, r, g, b, alpha, 0.25, false);
    drawTaperedStreak(rgba, w, h, (b1x + t1x) * 0.5, (b1y + t1y) * 0.5, stemW, Math.hypot(t1x - b1x, t1y - b1y), Math.atan2(t1y - b1y, t1x - b1x), r, g, b, alpha, false);
    drawTaperedStreak(rgba, w, h, (b2x + t2x) * 0.5, (b2y + t2y) * 0.5, stemW, Math.hypot(t2x - b2x, t2y - b2y), Math.atan2(t2y - b2y, t2x - b2x), r, g, b, alpha, false);
    drawTaperedStreak(rgba, w, h, (t1x + t2x) * 0.5, (t1y + t2y) * 0.5, stemW * 1.5, Math.hypot(t2x - t1x, t2y - t1y), Math.atan2(t2y - t1y, t2x - t1x), r, g, b, alpha, false);
  } else {
    // Single notehead + stem + curved flag
    const [hx, hy] = mapPt(-s * 0.18, s * 0.45);
    const [bx, by] = mapPt(s * 0.04, s * 0.38);
    const [tx, ty] = mapPt(s * 0.04, -s * 0.72);
    const [fx, fy] = mapPt(s * 0.56, -s * 0.28);

    drawGlowOrb(rgba, w, h, hx, hy, headR * 1.25, r, g, b, alpha, 0.25, false);
    drawTaperedStreak(rgba, w, h, (bx + tx) * 0.5, (by + ty) * 0.5, stemW, Math.hypot(tx - bx, ty - by), Math.atan2(ty - by, tx - bx), r, g, b, alpha, false);
    drawTaperedStreak(rgba, w, h, (tx + fx) * 0.5, (ty + fy) * 0.5, stemW * 1.35, Math.hypot(fx - tx, fy - ty), Math.atan2(fy - ty, fx - tx), r, g, b, alpha, false);
  }
}

/**
 * Draws a soft volumetric diagonal light ray / stage beam (LUT-accelerated).
 */
function drawLightRayBeam(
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
  alpha: number
): void {
  const halfLen = Math.max(24, Math.min(Math.max(w, h) * 1.2, length * 0.5));
  const hw = Math.max(6, Math.min(220, halfWidth));
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  // Bounding box of the oriented beam rectangle
  const extX = Math.abs(cosA) * halfLen + Math.abs(sinA) * hw + 2;
  const extY = Math.abs(sinA) * halfLen + Math.abs(cosA) * hw + 2;
  const x0 = Math.max(0, Math.floor(cx - extX));
  const x1 = Math.min(w - 1, Math.ceil(cx + extX));
  const y0 = Math.max(0, Math.floor(cy - extY));
  const y1 = Math.min(h - 1, Math.ceil(cy + extY));
  if (x1 < x0 || y1 < y0) return;

  const invLen = 1 / halfLen;
  const invHw = 1 / hw;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const along = (px * cosA + py * sinA) * invLen; // -1 (origin) .. +1 (far end)
      if (along <= -1 || along >= 1) continue;
      // Gently widen beam cone from source (-1) to far end (+1)
      const coneScale = 0.55 + (along + 1) * 0.45;
      const across = ((-px * sinA + py * cosA) * invHw) / coneScale;
      const across2 = across * across;
      if (across2 >= 1) continue;

      const acrossFalloff = SOFT_GLOW_LUT[(across2 * LUT_MAX_IDX) | 0];
      // Brighter near top source, softly fading out toward bottom
      const lenEnv = (1 - (along + 1) * 0.5) * Math.min(1, (along + 1) * 2.5);
      const sa = alpha * acrossFalloff * lenEnv;
      if (sa <= 0.002) continue;
      blendPixel(rgba, rowOff + x * 4, r, g, b, sa, true);
    }
  }
}

/**
 * Draws a deterministic jagged lightning bolt with 1–2 forked branches using glowing additive streaks.
 */
function drawLightningBolt(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  startX: number,
  startY: number,
  thickness: number,
  length: number,
  angle: number,
  seedBits: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const segments = 7;
  const segLen = Math.max(8, length / segments);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const perpX = -sinA;
  const perpY = cosA;

  let st = (seedBits >>> 0) || 1;
  const nextRand = () => {
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
    return st / 4294967296;
  };

  let px = startX;
  let py = startY;
  const coreW = Math.max(0.8, thickness * 0.65);
  const haloW = Math.max(2.0, thickness * 2.3);

  for (let s = 0; s < segments; s++) {
    const jitter = (nextRand() - 0.5) * segLen * 0.85;
    const nx = px + cosA * segLen + perpX * jitter;
    const ny = py + sinA * segLen + perpY * jitter;
    const midX = (px + nx) * 0.5;
    const midY = (py + ny) * 0.5;
    const segDist = Math.hypot(nx - px, ny - py);
    const segAngle = Math.atan2(ny - py, nx - px);
    const taper = 1 - (s / segments) * 0.45;

    // Outer electric colored glow + hot white core
    drawTaperedStreak(rgba, w, h, midX, midY, haloW * taper, segDist + 2, segAngle, r, g, b, alpha * 0.42, true);
    drawTaperedStreak(
      rgba,
      w,
      h,
      midX,
      midY,
      coreW * taper,
      segDist + 1,
      segAngle,
      r + (255 - r) * 0.75,
      g + (255 - g) * 0.75,
      b + (255 - b) * 0.75,
      alpha,
      true
    );

    // Optional deterministic fork branch on segments 2 or 4
    if ((s === 2 || s === 4) && nextRand() > 0.35) {
      const forkDir = nextRand() < 0.5 ? -1 : 1;
      const forkAng = segAngle + forkDir * (0.45 + nextRand() * 0.4);
      const forkLen = segLen * (1.2 + nextRand() * 1.1);
      const fx = nx + Math.cos(forkAng) * forkLen;
      const fy = ny + Math.sin(forkAng) * forkLen;
      drawTaperedStreak(
        rgba,
        w,
        h,
        (nx + fx) * 0.5,
        (ny + fy) * 0.5,
        haloW * 0.45,
        forkLen,
        forkAng,
        r,
        g,
        b,
        alpha * 0.3,
        true
      );
      drawTaperedStreak(
        rgba,
        w,
        h,
        (nx + fx) * 0.5,
        (ny + fy) * 0.5,
        coreW * 0.55,
        forkLen,
        forkAng,
        r + (255 - r) * 0.65,
        g + (255 - g) * 0.65,
        b + (255 - b) * 0.65,
        alpha * 0.75,
        true
      );
    }

    px = nx;
    py = ny;
  }
}

/**
 * Draws a crisp glowing 3x4 cyber-code matrix glyph block (with bright white-tinted head highlight).
 */
function drawMatrixGlyph(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  variantCode: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const isHead = (variantCode & 0x1000) !== 0;
  const bits = variantCode & 0xfff;
  const cell = Math.max(1.2, Math.min(8, radius * 0.34));
  const glyphW = cell * 3;
  const glyphH = cell * 4;
  const gx0 = cx - glyphW * 0.5;
  const gy0 = cy - glyphH * 0.5;

  const gr = isHead ? r + (255 - r) * 0.78 : r;
  const gg = isHead ? g + (255 - g) * 0.78 : g;
  const gb = isHead ? b + (255 - b) * 0.78 : b;

  // Soft vertical cyber glow behind leading glyphs
  if (isHead) {
    drawGlowOrb(rgba, w, h, cx, cy, radius * 1.45, r, g, b, alpha * 0.45, 0.82, true);
  }

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const bitIdx = row * 3 + col;
      // Always keep at least a couple bars active so glyphs never vanish completely
      const lit = ((bits >> bitIdx) & 1) === 1 || (row === 1 && col === 1);
      if (!lit) continue;

      const x0 = Math.max(0, Math.floor(gx0 + col * cell));
      const x1 = Math.min(w - 1, Math.floor(gx0 + (col + 0.78) * cell));
      const y0 = Math.max(0, Math.floor(gy0 + row * cell));
      const y1 = Math.min(h - 1, Math.floor(gy0 + (row + 0.78) * cell));
      for (let y = y0; y <= y1; y++) {
        const rowOff = y * w * 4;
        for (let x = x0; x <= x1; x++) {
          blendPixel(rgba, rowOff + x * 4, gr, gg, gb, alpha, true);
        }
      }
    }
  }
}

/**
 * Draws a symmetrical flapping butterfly silhouette (upper forewings + lower hindwings + body).
 */
function drawButterflyShape(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  wingFold: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  const rad = Math.max(3.5, Math.min(44, radius));
  const fold = Math.max(0.2, Math.min(1.0, Math.abs(wingFold)));
  const bound = rad * 1.25 + 2;
  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(w - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(h - 1, Math.ceil(cy + bound));
  if (x1 < x0 || y1 < y0) return;

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const invR = 1 / rad;

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5 - cy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - cx;
      const lx = (px * cosA - py * sinA) * invR;
      const ly = (px * sinA + py * cosA) * invR;
      const ax = Math.abs(lx);

      // Slim central body
      const inBody = ax < 0.08 && Math.abs(ly) < 0.52;
      // Forewing (upper large oval) and hindwing (lower smaller oval), foreshortened by wingFold
      const ux = (ax - 0.48 * fold) / (0.48 * fold);
      const uy = (ly + 0.22) / 0.46;
      const dFore = ux * ux + uy * uy;

      const hx = (ax - 0.34 * fold) / (0.34 * fold);
      const hy = (ly - 0.32) / 0.34;
      const dHind = hx * hx + hy * hy;

      const minD = Math.min(dFore, dHind);
      if (!inBody && minD >= 1.12) continue;

      const cov = inBody ? 1 : Math.max(0, Math.min(1, (1.12 - minD) * 4.5));
      const sa = alpha * cov;
      if (sa <= 0.002) continue;

      if (inBody) {
        blendPixel(rgba, rowOff + x * 4, r * 0.35, g * 0.35, b * 0.35, sa, false);
      } else {
        // Darker wing tips + warm luminous inner wing spots
        const rimShade = minD > 0.72 ? 0.72 : 1.05;
        blendPixel(
          rgba,
          rowOff + x * 4,
          Math.min(255, r * rimShade),
          Math.min(255, g * rimShade),
          Math.min(255, b * rimShade),
          sa,
          false
        );
      }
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
      case "heart":
        drawHeartShape(rgba, safeW, safeH, cx, cy, rad, p.angle, p.r, p.g, p.b, p.alpha);
        break;
      case "petal":
        drawPetalShape(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.flipScale, p.r, p.g, p.b, p.alpha);
        break;
      case "feather":
        drawFeatherShape(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.flipScale, p.r, p.g, p.b, p.alpha);
        break;
      case "music-note":
        drawMusicNoteShape(rgba, safeW, safeH, cx, cy, rad, p.angle, p.variantCode, p.r, p.g, p.b, p.alpha);
        break;
      case "light-ray":
        drawLightRayBeam(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.r, p.g, p.b, p.alpha);
        break;
      case "lightning":
        drawLightningBolt(rgba, safeW, safeH, cx, cy, rad, len, p.angle, p.variantCode, p.r, p.g, p.b, p.alpha);
        break;
      case "matrix-glyph":
        drawMatrixGlyph(rgba, safeW, safeH, cx, cy, rad, p.variantCode, p.r, p.g, p.b, p.alpha);
        break;
      case "butterfly":
        drawButterflyShape(rgba, safeW, safeH, cx, cy, rad, p.angle, p.flipScale, p.r, p.g, p.b, p.alpha);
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
