/**
 * Deterministic audio visualizer analysis & compact binary format shared between
 * the browser preview and server-side FFmpeg export so both render identical frames
 * at every timestamp (including paused states, live scrubbing, and audio fades).
 */

export const VIZ_ANALYSIS_SAMPLE_RATE = 16000;
export const VIZ_ANALYSIS_FPS = 30;
export const VIZ_FFT_SIZE = 512;

export const VIZ_BINS_COUNT = 48;
export const VIZ_PEAKS_COUNT = 48;
export const VIZ_WAVE_COUNT = 64;
export const VIZ_LINE_COUNT = 32;
export const VIZ_OSC_COUNT = 160;

export const VIZ_FRAME_BYTES =
  VIZ_BINS_COUNT + VIZ_PEAKS_COUNT + VIZ_WAVE_COUNT + VIZ_LINE_COUNT + VIZ_OSC_COUNT;

const OFF_BINS = 0;
const OFF_PEAKS = OFF_BINS + VIZ_BINS_COUNT;
const OFF_WAVE = OFF_PEAKS + VIZ_PEAKS_COUNT;
const OFF_LINE = OFF_WAVE + VIZ_WAVE_COUNT;
const OFF_OSC = OFF_LINE + VIZ_LINE_COUNT;

const MAGIC_0 = 0x54; // 'T'
const MAGIC_1 = 0x42; // 'B'
const MAGIC_2 = 0x56; // 'V'
const MAGIC_3 = 0x5a; // 'Z'
const FORMAT_VERSION = 1;
const HEADER_BYTES = 16;

export interface VisualizerTrackData {
  fps: number;
  frameCount: number;
  durationSec: number;
  /** Packed Uint8Array of length frameCount * VIZ_FRAME_BYTES. */
  frames: Uint8Array;
}

export interface VisualizerFrame {
  /** 48 log-spaced frequency magnitudes in [0, 1]. */
  bins: Float32Array;
  /** 48 falling peak-hold magnitudes in [0, 1] (for LED peak caps). */
  peaks: Float32Array;
  /** 64 smooth local amplitude envelope values in [0, 1] (for Wave & Ribbon). */
  wave: Float32Array;
  /** 32 low-pass smooth signed wave points in [-1, 1] (for Smooth Line). */
  smoothLine: Float32Array;
  /** 160 high-density raw signed waveform points in [-1, 1] (for Oscilloscope). */
  osc: Float32Array;
}

export function createVisualizerFrame(): VisualizerFrame {
  return {
    bins: new Float32Array(VIZ_BINS_COUNT),
    peaks: new Float32Array(VIZ_PEAKS_COUNT),
    wave: new Float32Array(VIZ_WAVE_COUNT),
    smoothLine: new Float32Array(VIZ_LINE_COUNT),
    osc: new Float32Array(VIZ_OSC_COUNT),
  };
}

export function fillSilentVisualizerFrame(out: VisualizerFrame): VisualizerFrame {
  out.bins.fill(0);
  out.peaks.fill(0);
  out.wave.fill(0);
  out.smoothLine.fill(0);
  out.osc.fill(0);
  return out;
}

/**
 * Generates a rich, representative static demo frame used ONLY when no audio file is loaded yet
 * so users can preview and position every visualizer style before uploading audio.
 */
export function fillDemoVisualizerFrame(out: VisualizerFrame): VisualizerFrame {
  for (let i = 0; i < VIZ_BINS_COUNT; i++) {
    const val = Math.max(
      0.08,
      Math.min(0.95, 0.22 + 0.58 * Math.abs(Math.sin(i * 0.34 + 0.8) * Math.cos(i * 0.13)))
    );
    out.bins[i] = val;
    out.peaks[i] = Math.min(0.98, val + 0.12 + 0.06 * Math.abs(Math.sin(i * 0.7)));
  }

  for (let i = 0; i < VIZ_WAVE_COUNT; i++) {
    out.wave[i] = Math.max(
      0.1,
      Math.min(0.94, 0.16 + 0.56 * Math.abs(Math.sin(i * 0.28) * Math.cos(i * 0.11)))
    );
  }

  for (let i = 0; i < VIZ_LINE_COUNT; i++) {
    const frac = i / (VIZ_LINE_COUNT - 1);
    out.smoothLine[i] = 0.52 * Math.sin(frac * Math.PI * 3.2 + 0.3) * Math.sin(frac * Math.PI);
  }

  for (let i = 0; i < VIZ_OSC_COUNT; i++) {
    const frac = i / (VIZ_OSC_COUNT - 1);
    const env = 0.28 + 0.62 * Math.abs(Math.sin(frac * Math.PI * 2.6 + 0.4));
    const carrier = Math.sin(i * 0.85) * 0.65 + Math.cos(i * 1.93) * 0.35;
    out.osc[i] = Math.max(-1, Math.min(1, env * carrier));
  }

  return out;
}

// Precomputed Hann window + bit-reversal / twiddle tables for 512-point radix-2 FFT
const HANN_WINDOW = new Float32Array(VIZ_FFT_SIZE);
const BIT_REV = new Uint16Array(VIZ_FFT_SIZE);
const TWIDDLE_COS = new Float32Array(VIZ_FFT_SIZE >> 1);
const TWIDDLE_SIN = new Float32Array(VIZ_FFT_SIZE >> 1);

(() => {
  const n = VIZ_FFT_SIZE;
  const bits = Math.round(Math.log2(n));
  for (let i = 0; i < n; i++) {
    HANN_WINDOW[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    let rev = 0;
    let x = i;
    for (let b = 0; b < bits; b++) {
      rev = (rev << 1) | (x & 1);
      x >>= 1;
    }
    BIT_REV[i] = rev;
  }
  const half = n >> 1;
  for (let i = 0; i < half; i++) {
    const angle = (-2 * Math.PI * i) / n;
    TWIDDLE_COS[i] = Math.cos(angle);
    TWIDDLE_SIN[i] = Math.sin(angle);
  }
})();

// Precomputed log-spaced FFT bin ranges for each of the 48 frequency bands (covers ~60Hz..7.5kHz at 16kHz SR)
const BAND_START = new Uint16Array(VIZ_BINS_COUNT);
const BAND_END = new Uint16Array(VIZ_BINS_COUNT);
const BAND_TILT = new Float32Array(VIZ_BINS_COUNT);

(() => {
  const minBin = 2; // ~62.5 Hz
  const maxBin = Math.floor((VIZ_FFT_SIZE >> 1) * 0.94); // ~7500 Hz
  const ratio = maxBin / minBin;
  for (let i = 0; i < VIZ_BINS_COUNT; i++) {
    const t0 = i / VIZ_BINS_COUNT;
    const t1 = (i + 1) / VIZ_BINS_COUNT;
    const b0 = Math.floor(minBin * Math.pow(ratio, t0));
    const b1 = Math.max(b0 + 1, Math.ceil(minBin * Math.pow(ratio, t1)));
    BAND_START[i] = Math.min(maxBin, b0);
    BAND_END[i] = Math.min(maxBin + 1, b1);
    // Gentle treble tilt so upper harmonics stay visually lively alongside bass
    BAND_TILT[i] = 1 + 0.95 * Math.pow(i / (VIZ_BINS_COUNT - 1), 0.9);
  }
})();

/** In-place 512-point radix-2 Cooley-Tukey FFT. */
function fft512(re: Float32Array, im: Float32Array): void {
  const n = VIZ_FFT_SIZE;
  for (let i = 0; i < n; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < halfSize; k++) {
        const twIdx = k * step;
        const wr = TWIDDLE_COS[twIdx];
        const wi = TWIDDLE_SIN[twIdx];
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfSize;
        const oddRe = re[oddIdx];
        const oddIm = im[oddIdx];
        const tr = wr * oddRe - wi * oddIm;
        const ti = wr * oddIm + wi * oddRe;
        re[oddIdx] = re[evenIdx] - tr;
        im[oddIdx] = im[evenIdx] - ti;
        re[evenIdx] += tr;
        im[evenIdx] += ti;
      }
    }
  }
}

function toUint8Unit(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return Math.round(v * 255);
}

function toUint8Signed(v: number): number {
  const clamped = v < -1 ? -1 : v > 1 ? 1 : v;
  return Math.round(128 + clamped * 127);
}

function computeRobustNormScale(samples: Float32Array): number {
  const len = samples.length;
  if (len === 0) return 0;
  // Subsample up to ~60k points to find robust 99th-percentile amplitude without full sort
  const stride = Math.max(1, Math.floor(len / 60000));
  let maxAbs = 0;
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < len; i += stride) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
    const bin = a >= 1 ? 255 : Math.floor(a * 255);
    hist[bin]++;
    count++;
  }
  if (maxAbs < 0.0015 || count === 0) return 0;

  // Find ~98.5th percentile amplitude so isolated clicks don't crush quiet songs
  const target = Math.floor(count * 0.985);
  let acc = 0;
  let p98 = maxAbs;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= target) {
      p98 = Math.max(0.08, (b + 0.5) / 255);
      break;
    }
  }
  // Keep loud mastered tracks around ~1.0x and boost quieter recordings up to ~4.5x
  return Math.min(4.5, 0.92 / Math.max(0.18, p98));
}

/**
 * Computes deterministic 30fps visualizer analysis frames from mono float PCM samples in [-1, 1].
 */
export function analyzePcmForVisualizer(
  samples: Float32Array,
  sampleRate: number = VIZ_ANALYSIS_SAMPLE_RATE,
  fps: number = VIZ_ANALYSIS_FPS
): VisualizerTrackData {
  const safeSr = Math.max(1000, sampleRate);
  const safeFps = Math.max(1, Math.round(fps));
  const durationSec = samples.length / safeSr;
  const frameCount = Math.max(1, Math.ceil(durationSec * safeFps));
  const frames = new Uint8Array(frameCount * VIZ_FRAME_BYTES);

  const normScale = computeRobustNormScale(samples);
  if (normScale <= 0) {
    // Pure silence: bins/peaks/wave = 0, signed channels = 128 (zero center)
    for (let f = 0; f < frameCount; f++) {
      const base = f * VIZ_FRAME_BYTES;
      frames.fill(128, base + OFF_LINE, base + VIZ_FRAME_BYTES);
    }
    return { fps: safeFps, frameCount, durationSec, frames };
  }

  const re = new Float32Array(VIZ_FFT_SIZE);
  const im = new Float32Array(VIZ_FFT_SIZE);
  const mag = new Float32Array(VIZ_FFT_SIZE >> 1);

  const smoothBins = new Float32Array(VIZ_BINS_COUNT);
  const peakHold = new Float32Array(VIZ_PEAKS_COUNT);
  const peakHoldFrames = new Uint8Array(VIZ_PEAKS_COUNT);
  const rawWave = new Float32Array(VIZ_WAVE_COUNT);
  const smoothWave = new Float32Array(VIZ_WAVE_COUNT);
  const rawLine = new Float32Array(VIZ_LINE_COUNT);
  const smoothLine = new Float32Array(VIZ_LINE_COUNT);

  const fftHalf = VIZ_FFT_SIZE >> 1;
  const invFftScale = 1 / (VIZ_FFT_SIZE * 0.28);

  // Sliding window lengths (in samples at safeSr)
  const waveWindowHalf = Math.round(safeSr * 0.22); // ~0.44s window centered on frame
  const lineWindowHalf = Math.round(safeSr * 0.055); // ~0.11s low-pass window for smooth flowing curve
  const oscWindowLen = Math.max(VIZ_OSC_COUNT, Math.round(safeSr / safeFps)); // 1 frame of raw audio

  const totalSamples = samples.length;

  for (let f = 0; f < frameCount; f++) {
    const centerSample = Math.floor(((f + 0.5) / safeFps) * safeSr);
    const base = f * VIZ_FRAME_BYTES;

    // 1. 512-point windowed FFT -> 48 log-frequency bins + falling peaks
    const fftStart = centerSample - fftHalf;
    for (let i = 0; i < VIZ_FFT_SIZE; i++) {
      const idx = fftStart + i;
      const s = idx >= 0 && idx < totalSamples ? samples[idx] * normScale : 0;
      re[i] = s * HANN_WINDOW[i];
      im[i] = 0;
    }
    fft512(re, im);

    for (let k = 0; k < fftHalf; k++) {
      mag[k] = Math.hypot(re[k], im[k]) * invFftScale;
    }

    for (let b = 0; b < VIZ_BINS_COUNT; b++) {
      const start = BAND_START[b];
      const end = BAND_END[b];
      let sum = 0;
      let peak = 0;
      const count = Math.max(1, end - start);
      for (let k = start; k < end; k++) {
        const m = mag[k];
        sum += m;
        if (m > peak) peak = m;
      }
      const combined = (0.55 * peak + 0.45 * (sum / count)) * BAND_TILT[b];
      const curved = combined <= 0.004 ? 0 : Math.min(1, Math.pow(combined, 0.58));

      const prev = smoothBins[b];
      const next = curved > prev ? prev + (curved - prev) * 0.68 : prev + (curved - prev) * 0.28;
      const clean = next < 0.003 ? 0 : next;
      smoothBins[b] = clean;

      if (clean >= peakHold[b]) {
        peakHold[b] = clean;
        peakHoldFrames[b] = 4;
      } else if (peakHoldFrames[b] > 0) {
        peakHoldFrames[b]--;
      } else {
        peakHold[b] = Math.max(clean, peakHold[b] - 0.028);
      }

      frames[base + OFF_BINS + b] = toUint8Unit(clean);
      frames[base + OFF_PEAKS + b] = toUint8Unit(peakHold[b]);
    }

    // 2. 64-column local amplitude envelope (for Wave Columns & Wave Ribbon)
    const waveStart = centerSample - waveWindowHalf;
    const waveSpan = waveWindowHalf * 2;
    for (let c = 0; c < VIZ_WAVE_COUNT; c++) {
      const s0 = waveStart + Math.floor((c * waveSpan) / VIZ_WAVE_COUNT);
      const s1 = waveStart + Math.floor(((c + 1) * waveSpan) / VIZ_WAVE_COUNT);
      const clamped0 = Math.max(0, s0);
      const clamped1 = Math.min(totalSamples, Math.max(clamped0 + 1, s1));
      let maxA = 0;
      let sumSq = 0;
      const n = clamped1 - clamped0;
      if (n > 0 && s1 > 0 && s0 < totalSamples) {
        for (let idx = clamped0; idx < clamped1; idx++) {
          const v = Math.abs(samples[idx] * normScale);
          if (v > maxA) maxA = v;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / n);
        const blended = 0.62 * maxA + 0.38 * rms;
        rawWave[c] = blended <= 0.004 ? 0 : Math.min(1, Math.pow(blended, 0.66));
      } else {
        rawWave[c] = 0;
      }
    }
    // 3-tap spatial smoothing + temporal smoothing for cohesive undulating humps
    for (let c = 0; c < VIZ_WAVE_COUNT; c++) {
      const left = rawWave[c > 0 ? c - 1 : c];
      const mid = rawWave[c];
      const right = rawWave[c < VIZ_WAVE_COUNT - 1 ? c + 1 : c];
      const spatial = 0.22 * left + 0.56 * mid + 0.22 * right;
      const prev = smoothWave[c];
      const next = spatial > prev ? prev + (spatial - prev) * 0.65 : prev + (spatial - prev) * 0.35;
      smoothWave[c] = next < 0.003 ? 0 : next;
      frames[base + OFF_WAVE + c] = toUint8Unit(smoothWave[c]);
    }

    // 3. 32-point low-pass smooth curve (for Smooth Line — thick sweeping ribbon curve)
    const lineStart = centerSample - lineWindowHalf;
    const lineSpan = lineWindowHalf * 2;
    for (let p = 0; p < VIZ_LINE_COUNT; p++) {
      const s0 = lineStart + Math.floor((p * lineSpan) / VIZ_LINE_COUNT);
      const s1 = lineStart + Math.floor(((p + 1) * lineSpan) / VIZ_LINE_COUNT);
      const clamped0 = Math.max(0, s0);
      const clamped1 = Math.min(totalSamples, Math.max(clamped0 + 1, s1));
      if (clamped1 > clamped0 && s1 > 0 && s0 < totalSamples) {
        let sum = 0;
        for (let idx = clamped0; idx < clamped1; idx++) {
          sum += samples[idx] * normScale;
        }
        const avg = sum / (clamped1 - clamped0);
        // Gentle non-linear boost so smooth bass/mid curve stays expressive without clipping
        const signed = Math.sign(avg) * Math.min(1, Math.pow(Math.abs(avg) * 2.4, 0.72));
        rawLine[p] = Math.abs(avg) < 0.002 ? 0 : signed;
      } else {
        rawLine[p] = 0;
      }
    }
    for (let p = 0; p < VIZ_LINE_COUNT; p++) {
      const left = rawLine[p > 0 ? p - 1 : p];
      const mid = rawLine[p];
      const right = rawLine[p < VIZ_LINE_COUNT - 1 ? p + 1 : p];
      const spatial = 0.25 * left + 0.5 * mid + 0.25 * right;
      const next = smoothLine[p] + (spatial - smoothLine[p]) * 0.5;
      smoothLine[p] = Math.abs(next) < 0.003 ? 0 : next;
      frames[base + OFF_LINE + p] = toUint8Signed(smoothLine[p]);
    }

    // 4. 160-point dense raw audio trace (for Oscilloscope — spiky FFmpeg p2p aesthetic)
    const oscStart = centerSample - (oscWindowLen >> 1);
    for (let p = 0; p < VIZ_OSC_COUNT; p++) {
      const s0 = oscStart + Math.floor((p * oscWindowLen) / VIZ_OSC_COUNT);
      const s1 = oscStart + Math.floor(((p + 1) * oscWindowLen) / VIZ_OSC_COUNT);
      const clamped0 = Math.max(0, s0);
      const clamped1 = Math.min(totalSamples, Math.max(clamped0 + 1, s1));
      let best = 0;
      let bestAbs = 0;
      if (clamped1 > clamped0 && s1 > 0 && s0 < totalSamples) {
        for (let idx = clamped0; idx < clamped1; idx++) {
          const v = samples[idx] * normScale;
          const a = Math.abs(v);
          if (a > bestAbs) {
            bestAbs = a;
            best = v;
          }
        }
      }
      // Sign-preserving sqrt compression matches FFmpeg showwaves=scale=sqrt punchiness
      const curved = bestAbs < 0.003 ? 0 : Math.sign(best) * Math.min(1, Math.pow(bestAbs, 0.65));
      frames[base + OFF_OSC + p] = toUint8Signed(curved);
    }
  }

  return { fps: safeFps, frameCount, durationSec, frames };
}

/**
 * Serializes VisualizerTrackData into a compact little-endian binary buffer (`TBVZ` v1).
 */
export function serializeVisualizerTrack(track: VisualizerTrackData): Uint8Array {
  const totalBytes = HEADER_BYTES + track.frames.byteLength;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out[0] = MAGIC_0;
  out[1] = MAGIC_1;
  out[2] = MAGIC_2;
  out[3] = MAGIC_3;
  view.setUint16(4, FORMAT_VERSION, true);
  view.setUint16(6, track.fps, true);
  view.setUint32(8, track.frameCount, true);
  view.setFloat32(12, track.durationSec, true);
  out.set(track.frames, HEADER_BYTES);
  return out;
}

/**
 * Deserializes a binary `TBVZ` buffer back into VisualizerTrackData.
 */
export function deserializeVisualizerTrack(buf: ArrayBuffer | Uint8Array): VisualizerTrackData | null {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < HEADER_BYTES) return null;
  if (
    bytes[0] !== MAGIC_0 ||
    bytes[1] !== MAGIC_1 ||
    bytes[2] !== MAGIC_2 ||
    bytes[3] !== MAGIC_3
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== FORMAT_VERSION) return null;
  const fps = view.getUint16(6, true);
  const frameCount = view.getUint32(8, true);
  const durationSec = view.getFloat32(12, true);
  const expectedBytes = HEADER_BYTES + frameCount * VIZ_FRAME_BYTES;
  if (fps <= 0 || frameCount <= 0 || bytes.byteLength < expectedBytes) return null;
  const frames = bytes.subarray(HEADER_BYTES, expectedBytes);
  return { fps, frameCount, durationSec, frames };
}

/**
 * Samples the deterministic visualizer frame at any timestamp `timeSec` (with smooth linear
 * interpolation between adjacent frames for 60fps preview, and optional gain scaling for fades).
 */
export function sampleVisualizerFrameAtTime(
  track: VisualizerTrackData,
  timeSec: number,
  out: VisualizerFrame,
  gain: number = 1
): VisualizerFrame {
  const safeGain = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 1;
  if (track.frameCount <= 0 || safeGain <= 0.0005) {
    return fillSilentVisualizerFrame(out);
  }

  const fPos = Math.max(0, Math.min(track.frameCount - 1, timeSec * track.fps));
  const f0 = Math.floor(fPos);
  const f1 = Math.min(track.frameCount - 1, f0 + 1);
  const frac = fPos - f0;
  const invFrac = 1 - frac;

  const base0 = f0 * VIZ_FRAME_BYTES;
  const base1 = f1 * VIZ_FRAME_BYTES;
  const data = track.frames;
  const scaleUnit = safeGain / 255;
  const scaleSigned = safeGain / 127;

  if (f0 === f1 || frac < 0.001) {
    for (let i = 0; i < VIZ_BINS_COUNT; i++) {
      out.bins[i] = data[base0 + OFF_BINS + i] * scaleUnit;
    }
    for (let i = 0; i < VIZ_PEAKS_COUNT; i++) {
      out.peaks[i] = data[base0 + OFF_PEAKS + i] * scaleUnit;
    }
    for (let i = 0; i < VIZ_WAVE_COUNT; i++) {
      out.wave[i] = data[base0 + OFF_WAVE + i] * scaleUnit;
    }
    for (let i = 0; i < VIZ_LINE_COUNT; i++) {
      out.smoothLine[i] = (data[base0 + OFF_LINE + i] - 128) * scaleSigned;
    }
    for (let i = 0; i < VIZ_OSC_COUNT; i++) {
      out.osc[i] = (data[base0 + OFF_OSC + i] - 128) * scaleSigned;
    }
    return out;
  }

  for (let i = 0; i < VIZ_BINS_COUNT; i++) {
    out.bins[i] = (data[base0 + OFF_BINS + i] * invFrac + data[base1 + OFF_BINS + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_PEAKS_COUNT; i++) {
    out.peaks[i] = (data[base0 + OFF_PEAKS + i] * invFrac + data[base1 + OFF_PEAKS + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_WAVE_COUNT; i++) {
    out.wave[i] = (data[base0 + OFF_WAVE + i] * invFrac + data[base1 + OFF_WAVE + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_LINE_COUNT; i++) {
    const v0 = data[base0 + OFF_LINE + i] - 128;
    const v1 = data[base1 + OFF_LINE + i] - 128;
    out.smoothLine[i] = (v0 * invFrac + v1 * frac) * scaleSigned;
  }
  // Oscilloscope stays crisp by snapping to the nearest frame's raw trace rather than blurring phase
  const oscBase = frac >= 0.5 ? base1 : base0;
  for (let i = 0; i < VIZ_OSC_COUNT; i++) {
    out.osc[i] = (data[oscBase + OFF_OSC + i] - 128) * scaleSigned;
  }

  return out;
}
