/**
 * Unified pure-TypeScript anti-aliased grayscale alpha mask rasterizer for all 9 visualizer
 * styles. Used identically by both the browser Canvas preview and the Node/FFmpeg MP4 exporter
 * to guarantee 1:1 visual parity across every resolution and aspect ratio.
 */

import type { VisualizerStyle } from "./types.js";
import {
  VIZ_BINS_COUNT,
  VIZ_LINE_COUNT,
  VIZ_OSC_COUNT,
  VIZ_WAVE_COUNT,
  type VisualizerFrame,
} from "./visualizerEngine.js";

export const LED_COLS = 32;
export const LED_SEGMENTS = 12;
export const RADIAL_SPOKES = 64;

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

  // Fast solid interior bounds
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
      // Left fractional pixel
      if (ixStart < solidX0) {
        const covX = Math.min(cx1, ixStart + 1) - Math.max(cx0, ixStart);
        setMaxPixel(mask, rowOff + ixStart, clampByte(alpha * covX));
      }
      // Solid horizontal span
      if (byteAlpha === 255) {
        mask.fill(255, rowOff + solidX0, rowOff + solidX1);
      } else {
        for (let x = solidX0; x < solidX1; x++) {
          setMaxPixel(mask, rowOff + x, byteAlpha);
        }
      }
      // Right fractional pixel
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
  const r = Math.max(0.5, radius);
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

/**
 * Evaluates a smooth Catmull-Rom spline over a 1D array of control points at normalized `u` in [0, 1].
 */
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

function renderBars(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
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

function renderMirrorBars(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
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

function renderWaveColumns(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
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

function renderSmoothLine(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const midY = h * 0.5;
  const ampScale = h * 0.42;
  const radius = Math.max(1.25, h * 0.028);
  const steps = Math.max(64, Math.min(256, Math.ceil(w / 4)));
  const invSteps = 1 / steps;

  let prevX = 0;
  let prevY = midY + Math.max(-1, Math.min(1, sampleCatmullRom(frame.smoothLine, VIZ_LINE_COUNT, 0))) * ampScale;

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

function renderWaveRibbon(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const midY = h * 0.5;
  const maxHalf = h * 0.46;
  const minHalf = Math.max(1.5, h * 0.025);
  const rimThick = Math.max(2, h * 0.048);
  const innerAlpha = 88; // Translucent interior matching FFmpeg showwaves=cline ribbon depth
  const invW = w > 1 ? 1 / (w - 1) : 0;

  for (let x = 0; x < w; x++) {
    const u = x * invW;
    const raw = sampleCatmullRom(frame.wave, VIZ_WAVE_COUNT, u);
    const amp = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    const halfH = Math.max(minHalf, minHalf + amp * (maxHalf - minHalf));
    const yTop = midY - halfH;
    const yBot = midY + halfH;

    const iyStart = Math.max(0, Math.floor(yTop));
    const iyEnd = Math.min(h - 1, Math.ceil(yBot));

    for (let y = iyStart; y <= iyEnd; y++) {
      const py = y + 0.5;
      const distFromCenter = Math.abs(py - midY);
      const edgeDist = halfH - distFromCenter;
      if (edgeDist <= -0.5) continue;

      const outerCov = edgeDist >= 0.5 ? 1 : edgeDist + 0.5;
      let val: number;
      if (edgeDist <= rimThick) {
        // Bright saturated outer contour with soft inner transition
        const t = Math.max(0, edgeDist / rimThick);
        const rimAlpha = 255 - (255 - innerAlpha) * Math.pow(t, 2.2);
        val = rimAlpha * outerCov;
      } else {
        // Subtle gradient slightly darker near the exact center
        const centerFactor = 1 - Math.min(1, (halfH - distFromCenter) / Math.max(1, halfH)) * 0.25;
        val = innerAlpha * centerFactor * outerCov;
      }
      setMaxPixel(mask, y * w + x, clampByte(val));
    }
  }
}

function renderOscilloscope(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const count = VIZ_OSC_COUNT;
  const midY = h * 0.5;
  const ampScale = h * 0.45;
  const radius = Math.max(0.75, h * 0.0085);
  const invLast = 1 / (count - 1);

  let prevX = 0;
  let prevY = midY + frame.osc[0] * ampScale;

  for (let i = 1; i < count; i++) {
    const x = i * invLast * (w - 1);
    const y = midY + frame.osc[i] * ampScale;
    drawCapsuleAA(mask, w, h, prevX, prevY, x, y, radius, 255);
    prevX = x;
    prevY = y;
  }
}

function renderSpectrumArea(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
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

function renderLedBars(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const cols = LED_COLS;
  const segs = LED_SEGMENTS;
  const colGap = Math.max(1.5, (w / cols) * 0.24);
  const colW = Math.max(2, (w - colGap * (cols - 1)) / cols);
  const segGap = Math.max(1, (h / segs) * 0.26);
  const segH = Math.max(1.5, (h - segGap * (segs - 1)) / segs);

  for (let c = 0; c < cols; c++) {
    // Group bins/peaks cleanly from 48 -> 32 columns
    const b0 = Math.floor((c * VIZ_BINS_COUNT) / cols);
    const b1 = Math.max(b0 + 1, Math.floor(((c + 1) * VIZ_BINS_COUNT) / cols));
    let maxVal = 0;
    let maxPeak = 0;
    for (let b = b0; b < b1; b++) {
      if (frame.bins[b] > maxVal) maxVal = frame.bins[b];
      if (frame.peaks[b] > maxPeak) maxPeak = frame.peaks[b];
    }

    const x0 = c * (colW + colGap);
    const x1 = x0 + colW;
    const isSilent = maxVal < 0.015;
    const litCount = isSilent ? 1 : Math.max(1, Math.min(segs, Math.ceil(maxVal * segs)));

    for (let s = 0; s < litCount; s++) {
      const y1 = h - s * (segH + segGap);
      const y0 = y1 - segH;
      const segAlpha = isSilent ? 175 : 225;
      fillRectAA(mask, w, h, x0, y0, x1, y1, segAlpha);
    }

    // Falling bright peak cap
    if (maxPeak >= 0.025) {
      const peakSeg = Math.max(litCount - 1, Math.min(segs - 1, Math.floor(maxPeak * segs)));
      const y1 = h - peakSeg * (segH + segGap);
      const y0 = y1 - segH;
      fillRectAA(mask, w, h, x0, y0, x1, y1, 255);
    }
  }
}

function renderRadialRing(mask: Uint8Array, w: number, h: number, frame: VisualizerFrame): void {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.min(w, h) * 0.48;
  if (maxR < 6) return;

  const innerR = maxR * 0.46;
  const ringHalfW = Math.max(1, maxR * 0.02);
  const spokeGap = Math.max(1.5, maxR * 0.035);
  const maxSpokeLen = Math.max(3, maxR - innerR - spokeGap);
  const spokeRadius = Math.max(1, (2 * Math.PI * innerR) / (RADIAL_SPOKES * 3.1));

  // 1. Clean anti-aliased base ring (also serves as the resting baseline during silence)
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
      if (cov <= 0) continue;
      setMaxPixel(mask, rowOff + x, clampByte((cov >= 1 ? 1 : cov) * 230));
    }
  }

  // 2. Symmetric 64 radial spokes radiating outward (mirrored left-right for zero seam)
  const halfSpokes = RADIAL_SPOKES >> 1;
  for (let i = 0; i < RADIAL_SPOKES; i++) {
    // Symmetric index 0..halfSpokes-1 so bass sits at top/bottom and left/right mirror seamlessly
    const symIdx = i < halfSpokes ? i : RADIAL_SPOKES - 1 - i;
    const binF = (symIdx / Math.max(1, halfSpokes - 1)) * (VIZ_BINS_COUNT - 1);
    const b0 = Math.floor(binF);
    const b1 = Math.min(VIZ_BINS_COUNT - 1, b0 + 1);
    const frac = binF - b0;
    const val = frame.bins[b0] * (1 - frac) + frame.bins[b1] * frac;

    if (val < 0.008) continue;
    const len = Math.max(spokeRadius * 1.5, val * maxSpokeLen);
    const angle = (i / RADIAL_SPOKES) * Math.PI * 2 - Math.PI * 0.5;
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
 * Renders the requested visualizer style into a caller-provided `w * h` grayscale alpha mask
 * (`0` = transparent, `255` = fully opaque). Caller may reuse the buffer across frames.
 */
export function renderVisualizerMask(
  mask: Uint8Array,
  width: number,
  height: number,
  style: VisualizerStyle,
  frame: VisualizerFrame
): void {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  mask.fill(0, 0, w * h);

  switch (style) {
    case "bars":
      renderBars(mask, w, h, frame);
      return;
    case "mirror-bars":
      renderMirrorBars(mask, w, h, frame);
      return;
    case "wave":
      renderWaveColumns(mask, w, h, frame);
      return;
    case "line":
      renderSmoothLine(mask, w, h, frame);
      return;
    case "ribbon":
      renderWaveRibbon(mask, w, h, frame);
      return;
    case "oscilloscope":
      renderOscilloscope(mask, w, h, frame);
      return;
    case "spectrum-area":
      renderSpectrumArea(mask, w, h, frame);
      return;
    case "led-bars":
      renderLedBars(mask, w, h, frame);
      return;
    case "radial":
      renderRadialRing(mask, w, h, frame);
      return;
  }
}
