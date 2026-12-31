/**
 * Pure-TypeScript anti-aliased RGBA rasterizer for all 9 midground particle presets
 * and Super Heat displacement map frames.
 *
 * Shared 1:1 across Live Preview, Browser WebCodecs MP4 Export, and Desktop FFmpeg MP4 Export
 * with zero DOM or native image library dependencies.
 */

import type { ParticlesConfig } from "./particleConfig.js";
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

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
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
  const da = rgba[off + 3] / 255;

  if (da <= 0.001) {
    rgba[off] = clampByte(sr);
    rgba[off + 1] = clampByte(sg);
    rgba[off + 2] = clampByte(sb);
    rgba[off + 3] = clampByte(sa * 255);
    return;
  }

  if (additive) {
    // Screen-like alpha + additive premultiplied RGB -> re-straightened cleanly
    const outA = Math.min(1, da + sa - da * sa * 0.45);
    if (outA <= 0.001) return;
    const pr = Math.min(255, rgba[off] * da + sr * sa);
    const pg = Math.min(255, rgba[off + 1] * da + sg * sa);
    const pb = Math.min(255, rgba[off + 2] * da + sb * sa);
    const invA = 1 / outA;
    rgba[off] = clampByte(pr * invA);
    rgba[off + 1] = clampByte(pg * invA);
    rgba[off + 2] = clampByte(pb * invA);
    rgba[off + 3] = clampByte(outA * 255);
    return;
  }

  // Standard Porter-Duff source-over compositing
  const invSa = 1 - sa;
  const outA = sa + da * invSa;
  if (outA <= 0.001) return;
  const invOutA = 1 / outA;
  rgba[off] = clampByte((sr * sa + rgba[off] * da * invSa) * invOutA);
  rgba[off + 1] = clampByte((sg * sa + rgba[off + 1] * da * invSa) * invOutA);
  rgba[off + 2] = clampByte((sb * sa + rgba[off + 2] * da * invSa) * invOutA);
  rgba[off + 3] = clampByte(outA * 255);
}

/**
 * Draws a soft radial orb with a hot bright center (for Fireflies, Embers, Snow, Super Heat sparks).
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
  const coreBoost = additive ? 0.55 : 0.0;

  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) * invR;
    const dy2 = dy * dy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) * invR;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;

      const d = Math.sqrt(d2);
      let falloff: number;
      if (softness >= 0.7) {
        // Soft bioluminescent / glowing halo curve
        const inv = 1 - d;
        falloff = inv * inv * (0.45 + 0.55 * inv);
      } else {
        // Crisp inner snow core with smooth outer rim
        const edgeStart = Math.max(0.15, 1 - softness * 0.85);
        if (d <= edgeStart) {
          falloff = 1;
        } else {
          const t = (d - edgeStart) / (1 - edgeStart);
          falloff = 1 - t * t * (3 - 2 * t);
        }
      }

      const sa = alpha * falloff;
      if (sa <= 0.002) continue;

      let pr = r;
      let pg = g;
      let pb = b;
      if (coreBoost > 0 && d < 0.42) {
        const hot = (1 - d / 0.42) * coreBoost;
        pr = r + (255 - r) * hot;
        pg = g + (255 - g) * hot;
        pb = b + (255 - b) * hot;
      }

      blendPixel(rgba, rowOff + x * 4, pr, pg, pb, sa, additive);
    }
  }
}

/**
 * Draws a translucent out-of-focus camera bokeh disc with a subtle brighter rim.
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

  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) * invR;
    const dy2 = dy * dy;
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) * invR;
      const d2 = dx * dx + dy2;
      if (d2 >= 1) continue;

      const d = Math.sqrt(d2);
      // Softly feathered edge + gentle bright bokeh ring near d = 0.78..0.92
      let disc = 0.68;
      if (d > 0.82) {
        const t = (d - 0.82) / 0.18;
        disc = 0.68 * (1 - t * t * (3 - 2 * t));
      }
      const ringDist = Math.abs(d - 0.82) / 0.14;
      const rim = ringDist < 1 ? (1 - ringDist * ringDist) * 0.45 : 0;

      const sa = alpha * Math.min(1, disc + rim);
      if (sa <= 0.002) continue;
      const pr = r + (255 - r) * rim * 0.5;
      const pg = g + (255 - g) * rim * 0.5;
      const pb = b + (255 - b) * rim * 0.5;
      blendPixel(rgba, rowOff + x * 4, pr, pg, pb, sa, true);
    }
  }
}

/**
 * Draws an elongated, softly blurred rising thermal heat plume (Super Heat wisps).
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
      const inv = 1 - Math.sqrt(d2);
      const sa = alpha * inv * inv;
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
      const dist = Math.sqrt(dx * dx + dy * dy);
      // Taper slightly from tail (t=0) to leading head (t=1)
      const localRadius = hw * (0.35 + 0.65 * t);
      if (dist >= localRadius + 1) continue;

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
  // Subtle lighting shift depending on which side of the leaf faces the camera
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
      const u = lx / halfLen; // -1..1 along leaf stem axis
      const absU = Math.abs(u);
      if (absU >= 1.05) continue;

      // Almond / pointed leaf profile: widest around u = -0.1, tapered sharply at tips
      const widthAtU = Math.max(0, (1 - absU * absU) * (1 - 0.18 * u)) * halfWid;
      const distOut = Math.abs(ly) - widthAtU;
      if (distOut >= 1.0) continue;

      const tipFade = absU > 0.92 ? Math.max(0, (1.02 - absU) / 0.1) : 1;
      const cov = Math.max(0, Math.min(1, 0.75 - distOut)) * tipFade;
      const sa = alpha * cov;
      if (sa <= 0.002) continue;

      // Subtle central vein highlight/darken
      const veinDist = Math.abs(ly);
      const veinMix = veinDist < 1.1 ? (1 - veinDist / 1.1) * 0.22 : 0;
      const pr = lr * (1 - veinMix) + 255 * veinMix * 0.2;
      const pg = lg * (1 - veinMix) + 230 * veinMix * 0.15;
      const pb = lb * (1 - veinMix) + 160 * veinMix * 0.1;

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
  for (let y = y0; y <= y1; y++) {
    const ady = Math.abs(y + 0.5 - cy);
    const rowOff = y * w * 4;
    for (let x = x0; x <= x1; x++) {
      const adx = Math.abs(x + 0.5 - cx);
      let spike = 0;
      if (ady < thick + 0.8 && adx <= arm) {
        const across = Math.max(0, 1 - ady / (thick + 0.6));
        const along = 1 - adx * invArm;
        spike = Math.max(spike, across * along * along);
      }
      if (adx < thick + 0.8 && ady <= arm) {
        const across = Math.max(0, 1 - adx / (thick + 0.6));
        const along = 1 - ady * invArm;
        spike = Math.max(spike, across * along * along);
      }
      if (spike <= 0.01) continue;
      const sa = alpha * spike * 0.85;
      if (sa <= 0.002) continue;
      blendPixel(
        rgba,
        rowOff + x * 4,
        r + (255 - r) * 0.6,
        g + (255 - g) * 0.6,
        b + (255 - b) * 0.6,
        sa,
        true
      );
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
