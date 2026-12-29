/**
 * Unified pure-TypeScript anti-aliased grayscale alpha mask rasterizer for all 9 visualizer
 * shapes in both Smooth (clean preview look) and Detailed (hi-res stereo / raw FFT export look).
 * Shared 1:1 between browser Canvas preview and Node/FFmpeg MP4 export.
 */

import type { VisualizerDetailMode, VisualizerStyle } from "./types.js";
import {
  VIZ_BINS_COUNT,
  VIZ_HI_FFT_COUNT,
  VIZ_HI_PEAKS_COUNT,
  VIZ_HI_WAVE_COUNT,
  VIZ_LINE_COUNT,
  VIZ_OSC_COUNT,
  VIZ_WAVE_COUNT,
  type VisualizerFrame,
} from "./visualizerEngine.js";

export const LED_COLS = 32;
export const LED_SEGMENTS = 12;
export const LED_MIRROR_HALF_SEGS = 7;
export const HI_LED_COLS = 64;
export const HI_LED_SEGMENTS = 20;
export const HI_LED_MIRROR_HALF_SEGS = 10;
export const RADIAL_SPOKES = 64;
export const HI_RADIAL_SPOKES = 128;

/**
 * Computes the centered circle bounds for Radial Ring so both Canvas preview and FFmpeg
 * gradient PPM generation span all gradient color stops cleanly from edge to edge of the ring.
 */
export function getRadialRingBounds(
  width: number,
  height: number
): { cx: number; cy: number; maxR: number } {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxR = Math.max(4, Math.min(width, height) * 0.48);
  return { cx, cy, maxR };
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

/** Max-blends an alpha value into the grayscale mask buffer. */
function setMaxPixel(mask: Uint8Array, idx: number, alpha: number): void {
  if (alpha > mask[idx]) {
    mask[idx] = alpha;
  }
}

/**
 * Draws an axis-aligned rectangle with subpixel anti-aliased edges (fast inner fill + AA fringe).
 */
function fillRectAA(
  mask: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  alpha: number = 255
): void {
  const cx0 = Math.max(0, x0);
  const cy0 = Math.max(0, y0);
  const cx1 = Math.min(w, x1);
  const cy1 = Math.min(h, y1);
  if (cx1 <= cx0 || cy1 <= cy0 || alpha <= 0) return;

  const ixStart = Math.floor(cx0);
  const ixEnd = Math.min(w - 1, Math.floor(cx1));
  const iyStart = Math.floor(cy0);
  const iyEnd = Math.min(h - 1, Math.floor(cy1));

  const solidX0 = Math.ceil(cx0);
  const solidX1 = Math.floor(cx1);
  const solidY0 = Math.ceil(cy0);
  const solidY1 = Math.floor(cy1);
  const byteAlpha = clampByte(alpha);

  for (let y = iyStart; y <= iyEnd; y++) {
    const covY = Math.min(cy1, y + 1) - Math.max(cy0, y);
    if (covY <= 0) continue;
    const rowOff = y * w;

    if (y >= solidY0 && y < solidY1 && solidX1 > solidX0) {
      if (ixStart < solidX0) {
        const covX = Math.min(cx1, ixStart + 1) - Math.max(cx0, ixStart);
        setMaxPixel(mask, rowOff + ixStart, clampByte(alpha * covX));
      }
      if (byteAlpha === 255) {
        mask.fill(255, rowOff + solidX0, rowOff + solidX1);
      } else {
        for (let x = solidX0; x < solidX1; x++) {
          setMaxPixel(mask, rowOff + x, byteAlpha);
        }
      }
      if (ixEnd >= solidX1 && ixEnd < w) {
        const covX = Math.min(cx1, ixEnd + 1) - Math.max(cx0, ixEnd);
        setMaxPixel(mask, rowOff + ixEnd, clampByte(alpha * covX));
      }
    } else {
      for (let x = ixStart; x <= ixEnd; x++) {
        const covX = Math.min(cx1, x + 1) - Math.max(cx0, x);
        if (covX <= 0) continue;
        setMaxPixel(mask, rowOff + x, clampByte(alpha * covX * covY));
      }
    }
  }
}

/**
 * Draws an anti-aliased rounded capsule (line segment with round caps) using exact SDF
 * restricted to the tight axis-aligned bounding box of the segment.
 */
function drawCapsuleAA(
  mask: Uint8Array,
  w: number,
  h: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  alpha: number = 255
): void {
  const r = Math.max(0.45, radius);
  const pad = r + 1.25;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
  const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + pad));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - pad));
  const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by) + pad));
  if (minX > maxX || minY > maxY) return;

  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  const invAbLenSq = abLenSq > 1e-6 ? 1 / abLenSq : 0;

  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    const apy = py - ay;
    const rowOff = y * w;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const apx = px - ax;
      let t = invAbLenSq > 0 ? (apx * abx + apy * aby) * invAbLenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = apx - abx * t;
      const dy = apy - aby * t;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const cov = r + 0.5 - dist;
      if (cov <= 0) continue;
      const a = cov >= 1 ? alpha : alpha * cov;
      setMaxPixel(mask, rowOff + x, clampByte(a));
    }
  }
}

function sampleCatmullRom(pts: Float32Array, count: number, u: number): number {
  const scaled = Math.max(0, Math.min(1, u)) * (count - 1);
  const i1 = Math.min(count - 1, Math.floor(scaled));
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(count - 1, i1 + 1);
  const i3 = Math.min(count - 1, i1 + 2);
  const t = scaled - i1;
  const t2 = t * t;
  const t3 = t2 * t;

  const p0 = pts[i0];
  const p1 = pts[i1];
  const p2 = pts[i2];
  const p3 = pts[i3];

  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleLinear(pts: Float32Array, count: number, u: number): number {
  const scaled = Math.max(0, Math.min(1, u)) * (count - 1);
  const i0 = Math.min(count - 1, Math.floor(scaled));
  const i1 = Math.min(count - 1, i0 + 1);
  const frac = scaled - i0;
  return pts[i0] * (1 - frac) + pts[i1] * frac;
}

// ---------- 1. BARS (Smooth: 48 spaced bars | Detailed: continuous log-stepped FFT EQ) ----------

function renderBarsSmooth(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_BINS_COUNT;
  const gap = Math.max(1, (w / count) * 0.28);
  const barWidth = Math.max(1.5, (w - gap * (count - 1)) / count);
  const minBarH = Math.max(2, h * 0.04);

  for (let i = 0; i < count; i++) {
    const val = frame.bins[i];
    const barH = Math.max(minBarH, (0.04 + 0.9 * val) * h);
    const x0 = i * (barWidth + gap);
    fillRectAA(mask, w, h, x0, h - barH, x0 + barWidth, h, 255);
  }
}

function renderBarsDetailed(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_HI_FFT_COUNT;
  const minBarH = Math.max(2, h * 0.03);
  const maxBarH = h * 0.94;

  for (let x = 0; x < w; x++) {
    const slot = Math.min(count - 1, Math.floor((x / w) * count));
    const val = frame.hiFft[slot];
    const colH = Math.max(minBarH, minBarH + val * (maxBarH - minBarH));
    const yTop = h - colH;
    const iyStart = Math.max(0, Math.floor(yTop));
    for (let y = iyStart; y < h; y++) {
      const cov = y + 1 - Math.max(yTop, y);
      setMaxPixel(mask, y * w + x, clampByte(255 * Math.min(1, cov)));
    }
  }
}

// ---------- 2. MIRROR BARS (Smooth: 48 spaced mirrored | Detailed: continuous mirrored EQ) ----------

function renderMirrorBarsSmooth(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_BINS_COUNT;
  const gap = Math.max(1, (w / count) * 0.28);
  const barWidth = Math.max(1.5, (w - gap * (count - 1)) / count);
  const midY = h * 0.5;
  const centerSplit = Math.max(1, h * 0.014);
  const minHalfH = Math.max(1.5, h * 0.025);

  for (let i = 0; i < count; i++) {
    const val = frame.bins[i];
    const halfH = Math.max(minHalfH, (0.03 + 0.45 * val) * h);
    const x0 = i * (barWidth + gap);
    const x1 = x0 + barWidth;
    fillRectAA(mask, w, h, x0, midY - centerSplit - halfH, x1, midY - centerSplit, 255);
    fillRectAA(mask, w, h, x0, midY + centerSplit, x1, midY + centerSplit + halfH, 235);
  }
}

function renderMirrorBarsDetailed(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_HI_FFT_COUNT;
  const midY = h * 0.5;
  const minHalfH = Math.max(1.5, h * 0.02);
  const maxHalfH = h * 0.47;

  for (let x = 0; x < w; x++) {
    const slot = Math.min(count - 1, Math.floor((x / w) * count));
    const val = frame.hiFft[slot];
    const halfH = Math.max(minHalfH, minHalfH + val * (maxHalfH - minHalfH));
    const yTop = midY - halfH;
    const yBot = midY + halfH;
    const iyStart = Math.max(0, Math.floor(yTop));
    const iyEnd = Math.min(h - 1, Math.ceil(yBot));

    for (let y = iyStart; y <= iyEnd; y++) {
      const py = y + 0.5;
      const dist = Math.abs(py - midY);
      const edge = halfH - dist;
      if (edge <= -0.5) continue;
      const cov = edge >= 0.5 ? 1 : edge + 0.5;
      const alpha = py <= midY ? 255 : 225;
      setMaxPixel(mask, y * w + x, clampByte(alpha * cov));
    }
  }
}

// ---------- 3. WAVE (Smooth: 64 discrete columns | Detailed: stereo translucent jagged ribbon) ----------

function renderWaveSmooth(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const cols = VIZ_WAVE_COUNT;
  const stepW = w / cols;
  const rectW = Math.max(1, stepW * 0.7);
  const xPad = stepW * 0.15;
  const midY = h * 0.5;
  const minBarH = Math.max(2, h * 0.05);

  for (let i = 0; i < cols; i++) {
    const amp = frame.wave[i];
    const barH = Math.max(minBarH, (0.05 + 0.87 * amp) * h);
    const x0 = i * stepW + xPad;
    fillRectAA(mask, w, h, x0, midY - barH * 0.5, x0 + rectW, midY + barH * 0.5, 255);
  }
}

function renderWaveDetailed(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const midY = h * 0.5;
  const maxHalf = h * 0.47;
  const minHalf = Math.max(1.5, h * 0.022);
  const rimThick = Math.max(2, h * 0.042);
  const coreAlpha = 78; // Rich dark translucent center matching FFmpeg showwaves=mode=cline
  const invW = w > 1 ? 1 / (w - 1) : 0;

  for (let x = 0; x < w; x++) {
    const u = x * invW;
    const ampL = sampleLinear(frame.hiWaveL, VIZ_HI_WAVE_COUNT, u);
    const ampR = sampleLinear(frame.hiWaveR, VIZ_HI_WAVE_COUNT, u);
    const outerAmp = ampL > ampR ? ampL : ampR;
    const innerAmp = ampL < ampR ? ampL : ampR;

    const outerHalf = Math.max(minHalf, minHalf + outerAmp * (maxHalf - minHalf));
    const innerHalf = Math.max(0, minHalf + innerAmp * (maxHalf - minHalf) - rimThick);

    const iyStart = Math.max(0, Math.floor(midY - outerHalf));
    const iyEnd = Math.min(h - 1, Math.ceil(midY + outerHalf));

    for (let y = iyStart; y <= iyEnd; y++) {
      const py = y + 0.5;
      const dist = Math.abs(py - midY);
      const edgeDist = outerHalf - dist;
      if (edgeDist <= -0.5) continue;

      const outerCov = edgeDist >= 0.5 ? 1 : edgeDist + 0.5;
      let val: number;
      if (dist >= innerHalf) {
        // Bright outer rim & stereo channel difference band
        const rimFrac = Math.min(1, edgeDist / Math.max(1, outerHalf - innerHalf));
        const rimAlpha = 255 - (255 - 165) * Math.pow(rimFrac, 1.8);
        val = rimAlpha * outerCov;
      } else {
        // Deep translucent stereo overlap core
        const depthFrac = dist / Math.max(1, innerHalf);
        val = (coreAlpha * (0.72 + 0.35 * depthFrac)) * outerCov;
      }
      setMaxPixel(mask, y * w + x, clampByte(val));
    }
  }
}

// ---------- 4. LINE (Smooth: thick flowing curve | Detailed: stereo dual-channel spiky p2p trace) ----------

function renderLineSmooth(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const midY = h * 0.5;
  const ampScale = h * 0.42;
  const radius = Math.max(1.25, h * 0.028);
  const steps = Math.max(64, Math.min(256, Math.ceil(w / 4)));
  const invSteps = 1 / steps;

  let prevX = 0;
  let prevY =
    midY + Math.max(-1, Math.min(1, sampleCatmullRom(frame.smoothLine, VIZ_LINE_COUNT, 0))) * ampScale;

  for (let s = 1; s <= steps; s++) {
    const u = s * invSteps;
    const x = u * (w - 1);
    const val = Math.max(-1, Math.min(1, sampleCatmullRom(frame.smoothLine, VIZ_LINE_COUNT, u)));
    const y = midY + val * ampScale;
    drawCapsuleAA(mask, w, h, prevX, prevY, x, y, radius, 255);
    prevX = x;
    prevY = y;
  }
}

function renderLineDetailed(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_OSC_COUNT;
  const midY = h * 0.5;
  const ampScale = h * 0.45;
  const radius = Math.max(0.55, h * 0.0065);
  const invLast = 1 / (count - 1);

  // Secondary Right stereo trace (slightly softer alpha for iconic twin-wire depth)
  let prevRx = 0;
  let prevRy = midY + frame.oscR[0] * ampScale;
  for (let i = 1; i < count; i++) {
    const x = i * invLast * (w - 1);
    const y = midY + frame.oscR[i] * ampScale;
    drawCapsuleAA(mask, w, h, prevRx, prevRy, x, y, radius, 195);
    prevRx = x;
    prevRy = y;
  }

  // Primary Left stereo trace at full brightness
  let prevLx = 0;
  let prevLy = midY + frame.oscL[0] * ampScale;
  for (let i = 1; i < count; i++) {
    const x = i * invLast * (w - 1);
    const y = midY + frame.oscL[i] * ampScale;
    drawCapsuleAA(mask, w, h, prevLx, prevLy, x, y, radius, 255);
    prevLx = x;
    prevLy = y;
  }
}

// ---------- 5. SPECTRUM AREA (Smooth: mountain curve | Detailed: sharp raw FFT peak silhouette) ----------

function renderSpectrumAreaSmooth(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const minH = Math.max(2, h * 0.035);
  const maxH = h * 0.92;
  const crestThick = Math.max(2, h * 0.035);
  const invW = w > 1 ? 1 / (w - 1) : 0;

  for (let x = 0; x < w; x++) {
    const u = x * invW;
    const raw = sampleCatmullRom(frame.bins, VIZ_BINS_COUNT, u);
    const amp = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    const colH = Math.max(minH, minH + amp * (maxH - minH));
    const yTop = h - colH;
    const iyStart = Math.max(0, Math.floor(yTop));

    for (let y = iyStart; y < h; y++) {
      const py = y + 0.5;
      const depth = py - yTop;
      if (depth <= -0.5) continue;
      const topCov = depth >= 0.5 ? 1 : depth + 0.5;
      let val: number;
      if (depth <= crestThick) {
        val = 255 * topCov;
      } else {
        const downFrac = Math.min(1, (depth - crestThick) / Math.max(1, colH - crestThick));
        val = (210 - downFrac * 135) * topCov;
      }
      setMaxPixel(mask, y * w + x, clampByte(val));
    }
  }
}

function renderSpectrumAreaDetailed(
  mask: Uint8Array,
  w: number,
  h: number,
  frame: VisualizerFrame
): void {
  const minH = Math.max(2, h * 0.03);
  const maxH = h * 0.94;
  const crestThick = Math.max(1.8, h * 0.03);
  const invW = w > 1 ? 1 / (w - 1) : 0;

  for (let x = 0; x < w; x++) {
    const u = x * invW;
    const amp = sampleLinear(frame.hiFft, VIZ_HI_FFT_COUNT, u);
    const colH = Math.max(minH, minH + amp * (maxH - minH));
    const yTop = h - colH;
    const iyStart = Math.max(0, Math.floor(yTop));

    for (let y = iyStart; y < h; y++) {
      const py = y + 0.5;
      const depth = py - yTop;
      if (depth <= -0.5) continue;
      const topCov = depth >= 0.5 ? 1 : depth + 0.5;
      let val: number;
      if (depth <= crestThick) {
        val = 255 * topCov;
      } else {
        const downFrac = Math.min(1, (depth - crestThick) / Math.max(1, colH - crestThick));
        val = (155 - downFrac * 100) * topCov;
      }
      setMaxPixel(mask, y * w + x, clampByte(val));
    }
  }
}

// ---------- 6. MIRROR SPECTRUM (Smooth: mirrored mountain | Detailed: mirrored raw FFT silhouette) ----------

function renderMirrorSpectrum(
  mask: Uint8Array,
  w: number,
  h: number,
  frame: VisualizerFrame,
  detailed: boolean
): void {
  const midY = h * 0.5;
  const minHalf = Math.max(1.5, h * 0.024);
  const maxHalf = h * 0.47;
  const crestThick = Math.max(1.8, h * 0.032);
  const invW = w > 1 ? 1 / (w - 1) : 0;

  for (let x = 0; x < w; x++) {
    const u = x * invW;
    const raw = detailed
      ? sampleLinear(frame.hiFft, VIZ_HI_FFT_COUNT, u)
      : sampleCatmullRom(frame.bins, VIZ_BINS_COUNT, u);
    const amp = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    const halfH = Math.max(minHalf, minHalf + amp * (maxHalf - minHalf));
    const iyStart = Math.max(0, Math.floor(midY - halfH));
    const iyEnd = Math.min(h - 1, Math.ceil(midY + halfH));

    for (let y = iyStart; y <= iyEnd; y++) {
      const py = y + 0.5;
      const dist = Math.abs(py - midY);
      const edgeDist = halfH - dist;
      if (edgeDist <= -0.5) continue;
      const outerCov = edgeDist >= 0.5 ? 1 : edgeDist + 0.5;
      let val: number;
      if (edgeDist <= crestThick) {
        val = 255 * outerCov;
      } else {
        const innerFrac = Math.min(1, (edgeDist - crestThick) / Math.max(1, halfH - crestThick));
        const base = detailed ? 145 : 205;
        const floor = detailed ? 52 : 82;
        val = (base - innerFrac * (base - floor)) * outerCov;
      }
      setMaxPixel(mask, y * w + x, clampByte(val));
    }
  }
}

// ---------- 7. LED BARS (Smooth: 32x12 chunky LED | Detailed: 64x20 fine micro-LED) ----------

function renderLedBars(
  mask: Uint8Array,
  w: number,
  h: number,
  frame: VisualizerFrame,
  detailed: boolean
): void {
  const cols = detailed ? HI_LED_COLS : LED_COLS;
  const segs = detailed ? HI_LED_SEGMENTS : LED_SEGMENTS;
  const colGap = Math.max(1, (w / cols) * (detailed ? 0.22 : 0.24));
  const colW = Math.max(1.5, (w - colGap * (cols - 1)) / cols);
  const segGap = Math.max(1, (h / segs) * (detailed ? 0.24 : 0.26));
  const segH = Math.max(1.2, (h - segGap * (segs - 1)) / segs);

  const srcBins = detailed ? frame.hiFft : frame.bins;
  const srcLen = detailed ? VIZ_HI_FFT_COUNT : VIZ_BINS_COUNT;

  for (let c = 0; c < cols; c++) {
    const b0 = Math.floor((c * srcLen) / cols);
    const b1 = Math.max(b0 + 1, Math.floor(((c + 1) * srcLen) / cols));
    let maxVal = 0;
    let maxPeak = 0;
    for (let b = b0; b < b1; b++) {
      if (srcBins[b] > maxVal) maxVal = srcBins[b];
      if (!detailed && frame.peaks[b] > maxPeak) maxPeak = frame.peaks[b];
    }
    if (detailed) {
      maxPeak = frame.hiPeaks[Math.min(VIZ_HI_PEAKS_COUNT - 1, c)];
    }

    const x0 = c * (colW + colGap);
    const x1 = x0 + colW;
    const isSilent = maxVal < 0.015;
    const litCount = isSilent ? 1 : Math.max(1, Math.min(segs, Math.ceil(maxVal * segs)));

    for (let s = 0; s < litCount; s++) {
      const y1 = h - s * (segH + segGap);
      const y0 = y1 - segH;
      fillRectAA(mask, w, h, x0, y0, x1, y1, isSilent ? 175 : 225);
    }

    if (maxPeak >= 0.025) {
      const peakSeg = Math.max(litCount - 1, Math.min(segs - 1, Math.floor(maxPeak * segs)));
      const y1 = h - peakSeg * (segH + segGap);
      const y0 = y1 - segH;
      fillRectAA(mask, w, h, x0, y0, x1, y1, 255);
    }
  }
}

// ---------- 8. MIRROR LED BARS (Smooth: 32x7/side | Detailed: 64x10/side) ----------

function renderMirrorLedBars(
  mask: Uint8Array,
  w: number,
  h: number,
  frame: VisualizerFrame,
  detailed: boolean
): void {
  const cols = detailed ? HI_LED_COLS : LED_COLS;
  const halfSegs = detailed ? HI_LED_MIRROR_HALF_SEGS : LED_MIRROR_HALF_SEGS;
  const colGap = Math.max(1, (w / cols) * (detailed ? 0.22 : 0.24));
  const colW = Math.max(1.5, (w - colGap * (cols - 1)) / cols);
  const midY = h * 0.5;
  const centerGap = Math.max(1, h * 0.016);
  const halfAvailH = Math.max(4, midY - centerGap);
  const segGap = Math.max(1, (halfAvailH / halfSegs) * 0.24);
  const segH = Math.max(1.2, (halfAvailH - segGap * (halfSegs - 1)) / halfSegs);

  const srcBins = detailed ? frame.hiFft : frame.bins;
  const srcLen = detailed ? VIZ_HI_FFT_COUNT : VIZ_BINS_COUNT;

  for (let c = 0; c < cols; c++) {
    const b0 = Math.floor((c * srcLen) / cols);
    const b1 = Math.max(b0 + 1, Math.floor(((c + 1) * srcLen) / cols));
    let maxVal = 0;
    let maxPeak = 0;
    for (let b = b0; b < b1; b++) {
      if (srcBins[b] > maxVal) maxVal = srcBins[b];
      if (!detailed && frame.peaks[b] > maxPeak) maxPeak = frame.peaks[b];
    }
    if (detailed) {
      maxPeak = frame.hiPeaks[Math.min(VIZ_HI_PEAKS_COUNT - 1, c)];
    }

    const x0 = c * (colW + colGap);
    const x1 = x0 + colW;
    const isSilent = maxVal < 0.015;
    const litCount = isSilent ? 1 : Math.max(1, Math.min(halfSegs, Math.ceil(maxVal * halfSegs)));

    for (let s = 0; s < litCount; s++) {
      const offset = centerGap + s * (segH + segGap);
      // Top half
      fillRectAA(mask, w, h, x0, midY - offset - segH, x1, midY - offset, isSilent ? 175 : 225);
      // Bottom half (subtle mirror contrast)
      fillRectAA(mask, w, h, x0, midY + offset, x1, midY + offset + segH, isSilent ? 160 : 205);
    }

    if (maxPeak >= 0.025) {
      const peakSeg = Math.max(litCount - 1, Math.min(halfSegs - 1, Math.floor(maxPeak * halfSegs)));
      const offset = centerGap + peakSeg * (segH + segGap);
      fillRectAA(mask, w, h, x0, midY - offset - segH, x1, midY - offset, 255);
      fillRectAA(mask, w, h, x0, midY + offset, x1, midY + offset + segH, 240);
    }
  }
}

// ---------- 9. RADIAL RING (Smooth: 64 clean spokes | Detailed: 128 hi-res spikes + stereo ring) ----------

function renderRadialRing(
  mask: Uint8Array,
  w: number,
  h: number,
  frame: VisualizerFrame,
  detailed: boolean
): void {
  const { cx, cy, maxR } = getRadialRingBounds(w, h);
  if (maxR < 6) return;

  const innerR = maxR * 0.46;
  const ringHalfW = Math.max(1, maxR * (detailed ? 0.016 : 0.02));
  const spokeGap = Math.max(1.5, maxR * 0.032);
  const maxSpokeLen = Math.max(3, maxR - innerR - spokeGap);
  const spokeCount = detailed ? HI_RADIAL_SPOKES : RADIAL_SPOKES;
  const spokeRadius = Math.max(
    detailed ? 0.65 : 1,
    (2 * Math.PI * innerR) / (spokeCount * (detailed ? 2.6 : 3.1))
  );

  // 1. Base ring (also serves as the resting baseline during silence)
  // In Detailed mode, also render a subtle translucent inward stereo wave glow inside the ring!
  const rOut = innerR + ringHalfW + 1.25;
  const minX = Math.max(0, Math.floor(cx - rOut));
  const maxX = Math.min(w - 1, Math.ceil(cx + rOut));
  const minY = Math.max(0, Math.floor(cy - rOut));
  const maxY = Math.min(h - 1, Math.ceil(cy + rOut));

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const dy2 = dy * dy;
    const rowOff = y * w;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      const dist = Math.sqrt(dx * dx + dy2);
      const ringDist = Math.abs(dist - innerR);
      const cov = ringHalfW + 0.5 - ringDist;
      if (cov > 0) {
        setMaxPixel(mask, rowOff + x, clampByte((cov >= 1 ? 1 : cov) * 235));
      } else if (detailed && dist < innerR - ringHalfW) {
        // Subtle stereo waveform pulse inward inside the ring
        const normAngle = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI);
        const wL = sampleLinear(frame.hiWaveL, VIZ_HI_WAVE_COUNT, normAngle);
        const wR = sampleLinear(frame.hiWaveR, VIZ_HI_WAVE_COUNT, normAngle);
        const waveDepth = Math.max(wL, wR) * innerR * 0.42;
        const innerEdge = innerR - ringHalfW - waveDepth;
        if (dist >= innerEdge - 0.5 && waveDepth > 1) {
          const innerCov = Math.min(1, dist - (innerEdge - 0.5));
          const rim = dist - innerEdge < Math.max(1.5, maxR * 0.025) ? 175 : 72;
          setMaxPixel(mask, rowOff + x, clampByte(rim * innerCov));
        }
      }
    }
  }

  // 2. Symmetric outward spokes (left-right mirrored for seamless 360 deg loop)
  const halfSpokes = spokeCount >> 1;
  const srcBins = detailed ? frame.hiFft : frame.bins;
  const srcLen = detailed ? VIZ_HI_FFT_COUNT : VIZ_BINS_COUNT;

  for (let i = 0; i < spokeCount; i++) {
    const symIdx = i < halfSpokes ? i : spokeCount - 1 - i;
    const binF = (symIdx / Math.max(1, halfSpokes - 1)) * (srcLen - 1);
    const b0 = Math.floor(binF);
    const b1 = Math.min(srcLen - 1, b0 + 1);
    const frac = binF - b0;
    const val = srcBins[b0] * (1 - frac) + srcBins[b1] * frac;

    if (val < 0.008) continue;
    const len = Math.max(spokeRadius * 1.5, val * maxSpokeLen);
    const angle = (i / spokeCount) * Math.PI * 2 - Math.PI * 0.5;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const r0 = innerR + spokeGap;
    const r1 = r0 + len;

    drawCapsuleAA(
      mask,
      w,
      h,
      cx + cosA * r0,
      cy + sinA * r0,
      cx + cosA * r1,
      cy + sinA * r1,
      spokeRadius,
      255
    );
  }
}

/**
 * Renders the requested visualizer style + detail mode into a caller-provided `w * h`
 * grayscale alpha mask (`0` = transparent, `255` = fully opaque).
 */
export function renderVisualizerMask(
  mask: Uint8Array,
  width: number,
  height: number,
  style: VisualizerStyle,
  frame: VisualizerFrame,
  detailMode: VisualizerDetailMode = "smooth"
): void {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  const detailed = detailMode === "detailed";
  mask.fill(0, 0, w * h);

  switch (style) {
    case "bars":
      if (detailed) renderBarsDetailed(mask, w, h, frame);
      else renderBarsSmooth(mask, w, h, frame);
      return;
    case "mirror-bars":
      if (detailed) renderMirrorBarsDetailed(mask, w, h, frame);
      else renderMirrorBarsSmooth(mask, w, h, frame);
      return;
    case "wave":
      if (detailed) renderWaveDetailed(mask, w, h, frame);
      else renderWaveSmooth(mask, w, h, frame);
      return;
    case "line":
      if (detailed) renderLineDetailed(mask, w, h, frame);
      else renderLineSmooth(mask, w, h, frame);
      return;
    case "spectrum-area":
      if (detailed) renderSpectrumAreaDetailed(mask, w, h, frame);
      else renderSpectrumAreaSmooth(mask, w, h, frame);
      return;
    case "mirror-spectrum":
      renderMirrorSpectrum(mask, w, h, frame, detailed);
      return;
    case "led-bars":
      renderLedBars(mask, w, h, frame, detailed);
      return;
    case "mirror-led-bars":
      renderMirrorLedBars(mask, w, h, frame, detailed);
      return;
    case "radial":
      renderRadialRing(mask, w, h, frame, detailed);
      return;
  }
}
