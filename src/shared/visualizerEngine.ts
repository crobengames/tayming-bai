/**
 * Deterministic stereo audio visualizer analysis & compact binary format (`TBVZ` v2)
 * shared between the browser preview and server-side FFmpeg export so both render
 * pixel-identical frames across all 9 styles in both Smooth and Detailed modes.
 */

export const VIZ_ANALYSIS_SAMPLE_RATE = 16000;
export const VIZ_ANALYSIS_FPS = 30;
export const VIZ_FFT_SIZE = 1024;

export const VIZ_BINS_COUNT = 48;
export const VIZ_PEAKS_COUNT = 48;
export const VIZ_HI_FFT_COUNT = 192;
export const VIZ_HI_PEAKS_COUNT = 64;
export const VIZ_WAVE_COUNT = 64;
export const VIZ_HI_WAVE_COUNT = 160;
export const VIZ_LINE_COUNT = 32;
export const VIZ_OSC_COUNT = 224;

export const VIZ_FRAME_BYTES =
  VIZ_BINS_COUNT +
  VIZ_PEAKS_COUNT +
  VIZ_HI_FFT_COUNT +
  VIZ_HI_PEAKS_COUNT +
  VIZ_WAVE_COUNT +
  VIZ_HI_WAVE_COUNT * 2 +
  VIZ_LINE_COUNT +
  VIZ_OSC_COUNT * 2;

const OFF_BINS = 0;
const OFF_PEAKS = OFF_BINS + VIZ_BINS_COUNT;
const OFF_HI_FFT = OFF_PEAKS + VIZ_PEAKS_COUNT;
const OFF_HI_PEAKS = OFF_HI_FFT + VIZ_HI_FFT_COUNT;
const OFF_WAVE = OFF_HI_PEAKS + VIZ_HI_PEAKS_COUNT;
const OFF_HI_WAVE_L = OFF_WAVE + VIZ_WAVE_COUNT;
const OFF_HI_WAVE_R = OFF_HI_WAVE_L + VIZ_HI_WAVE_COUNT;
const OFF_LINE = OFF_HI_WAVE_R + VIZ_HI_WAVE_COUNT;
const OFF_OSC_L = OFF_LINE + VIZ_LINE_COUNT;
const OFF_OSC_R = OFF_OSC_L + VIZ_OSC_COUNT;

const MAGIC_0 = 0x54; // 'T'
const MAGIC_1 = 0x42; // 'B'
const MAGIC_2 = 0x56; // 'V'
const MAGIC_3 = 0x5a; // 'Z'
const FORMAT_VERSION = 2;
const HEADER_BYTES = 16;

export interface VisualizerTrackData {
  fps: number;
  frameCount: number;
  durationSec: number;
  /** Packed Uint8Array of length frameCount * VIZ_FRAME_BYTES. */
  frames: Uint8Array;
}

export interface VisualizerFrame {
  /** 48 smoothed log-spaced frequency magnitudes in [0, 1] (Smooth Bars/Spectrum/LED/Radial). */
  bins: Float32Array;
  /** 48 falling peak-hold magnitudes in [0, 1] (Smooth LED peak caps). */
  peaks: Float32Array;
  /** 192 raw 1024-pt cbrt-scaled FFT bins in [0, 1] (Detailed stepped EQ / jagged spectrum / radial). */
  hiFft: Float32Array;
  /** 64 fast falling peak-hold magnitudes in [0, 1] (Detailed micro-LED peak caps). */
  hiPeaks: Float32Array;
  /** 64 smooth local amplitude envelope values in [0, 1] (Smooth Wave columns). */
  wave: Float32Array;
  /** 160 high-res Left-channel raw peak envelope values in [0, 1] (Detailed stereo ribbon). */
  hiWaveL: Float32Array;
  /** 160 high-res Right-channel raw peak envelope values in [0, 1] (Detailed stereo ribbon). */
  hiWaveR: Float32Array;
  /** 32 low-pass smooth signed wave points in [-1, 1] (Smooth Line). */
  smoothLine: Float32Array;
  /** 224 raw Left-channel sqrt-scaled signed waveform points in [-1, 1] (Detailed stereo Line). */
  oscL: Float32Array;
  /** 224 raw Right-channel sqrt-scaled signed waveform points in [-1, 1] (Detailed stereo Line). */
  oscR: Float32Array;
}

export function createVisualizerFrame(): VisualizerFrame {
  return {
    bins: new Float32Array(VIZ_BINS_COUNT),
    peaks: new Float32Array(VIZ_PEAKS_COUNT),
    hiFft: new Float32Array(VIZ_HI_FFT_COUNT),
    hiPeaks: new Float32Array(VIZ_HI_PEAKS_COUNT),
    wave: new Float32Array(VIZ_WAVE_COUNT),
    hiWaveL: new Float32Array(VIZ_HI_WAVE_COUNT),
    hiWaveR: new Float32Array(VIZ_HI_WAVE_COUNT),
    smoothLine: new Float32Array(VIZ_LINE_COUNT),
    oscL: new Float32Array(VIZ_OSC_COUNT),
    oscR: new Float32Array(VIZ_OSC_COUNT),
  };
}

export function fillSilentVisualizerFrame(out: VisualizerFrame): VisualizerFrame {
  out.bins.fill(0);
  out.peaks.fill(0);
  out.hiFft.fill(0);
  out.hiPeaks.fill(0);
  out.wave.fill(0);
  out.hiWaveL.fill(0);
  out.hiWaveR.fill(0);
  out.smoothLine.fill(0);
  out.oscL.fill(0);
  out.oscR.fill(0);
  return out;
}

/**
 * Generates a rich, representative static demo frame used ONLY when no audio file is loaded yet
 * so users can preview and position every visualizer style and mode before uploading audio.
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

  for (let i = 0; i < VIZ_HI_FFT_COUNT; i++) {
    const t = i / (VIZ_HI_FFT_COUNT - 1);
    const hump1 = Math.exp(-Math.pow((t - 0.14) / 0.045, 2)) * 0.65;
    const hump2 = Math.exp(-Math.pow((t - 0.34) / 0.04, 2)) * 0.72;
    const base = 0.22 + 0.1 * Math.sin(t * 24) * (1 - t * 0.4) + 0.09 * Math.abs(Math.sin(i * 1.37));
    out.hiFft[i] = Math.max(0.06, Math.min(0.96, base + hump1 + hump2));
  }

  for (let i = 0; i < VIZ_HI_PEAKS_COUNT; i++) {
    const idx = Math.min(VIZ_HI_FFT_COUNT - 1, Math.floor((i / VIZ_HI_PEAKS_COUNT) * VIZ_HI_FFT_COUNT));
    out.hiPeaks[i] = Math.min(0.98, out.hiFft[idx] + 0.12);
  }

  for (let i = 0; i < VIZ_WAVE_COUNT; i++) {
    out.wave[i] = Math.max(
      0.1,
      Math.min(0.94, 0.16 + 0.56 * Math.abs(Math.sin(i * 0.28) * Math.cos(i * 0.11)))
    );
  }

  for (let i = 0; i < VIZ_HI_WAVE_COUNT; i++) {
    const frac = i / (VIZ_HI_WAVE_COUNT - 1);
    const macro = 0.22 + 0.58 * Math.abs(Math.sin(frac * Math.PI * 4.5 + 0.4));
    const rippleL = 0.12 * Math.sin(i * 1.4) + 0.06 * Math.cos(i * 3.1);
    const rippleR = 0.12 * Math.cos(i * 1.25 + 0.8) + 0.07 * Math.sin(i * 2.7);
    out.hiWaveL[i] = Math.max(0.05, Math.min(0.96, macro + rippleL));
    out.hiWaveR[i] = Math.max(0.05, Math.min(0.96, macro * 0.92 + rippleR));
  }

  for (let i = 0; i < VIZ_LINE_COUNT; i++) {
    const frac = i / (VIZ_LINE_COUNT - 1);
    out.smoothLine[i] = 0.52 * Math.sin(frac * Math.PI * 3.2 + 0.3) * Math.sin(frac * Math.PI);
  }

  for (let i = 0; i < VIZ_OSC_COUNT; i++) {
    const frac = i / (VIZ_OSC_COUNT - 1);
    const env = 0.28 + 0.62 * Math.abs(Math.sin(frac * Math.PI * 2.8 + 0.4));
    const cL = Math.sin(i * 0.72) * 0.62 + Math.cos(i * 1.77) * 0.38;
    const cR = Math.sin(i * 0.72 + 0.55) * 0.58 + Math.cos(i * 1.65 - 0.4) * 0.42;
    out.oscL[i] = Math.max(-1, Math.min(1, env * cL));
    out.oscR[i] = Math.max(-1, Math.min(1, env * cR));
  }

  return out;
}

// Precomputed Hann window + bit-reversal / twiddle tables for 1024-point radix-2 FFT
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

// Precomputed log-spaced FFT bin ranges for 48 smooth frequency bands (~47Hz..7500Hz at 16kHz / 1024-pt)
const BAND_START = new Uint16Array(VIZ_BINS_COUNT);
const BAND_END = new Uint16Array(VIZ_BINS_COUNT);
const BAND_TILT = new Float32Array(VIZ_BINS_COUNT);

// Precomputed raw log-mapped 192-slot FFT lookup replicating FFmpeg showfreqs=fscale=log:win_size=1024
// Low-frequency slots deliberately share raw FFT bin indices to reproduce the iconic stepped bass blocks!
const HI_FFT_BIN_START = new Uint16Array(VIZ_HI_FFT_COUNT);
const HI_FFT_BIN_END = new Uint16Array(VIZ_HI_FFT_COUNT);

(() => {
  const minBin = 3; // ~46.8 Hz at 16kHz / 1024
  const maxBin = Math.floor((VIZ_FFT_SIZE >> 1) * 0.94); // ~7500 Hz
  const ratio = maxBin / minBin;
  for (let i = 0; i < VIZ_BINS_COUNT; i++) {
    const t0 = i / VIZ_BINS_COUNT;
    const t1 = (i + 1) / VIZ_BINS_COUNT;
    const b0 = Math.floor(minBin * Math.pow(ratio, t0));
    const b1 = Math.max(b0 + 1, Math.ceil(minBin * Math.pow(ratio, t1)));
    BAND_START[i] = Math.min(maxBin, b0);
    BAND_END[i] = Math.min(maxBin + 1, b1);
    BAND_TILT[i] = 1 + 0.95 * Math.pow(i / (VIZ_BINS_COUNT - 1), 0.9);
  }

  // Log-frequency mapping for 192 hi-res columns matching showfreqs=fscale=log:win_size=1024
  const hiMinBin = 2; // ~31 Hz
  const hiMaxBin = maxBin;
  const hiRatio = hiMaxBin / hiMinBin;
  for (let i = 0; i < VIZ_HI_FFT_COUNT; i++) {
    const t0 = i / VIZ_HI_FFT_COUNT;
    const t1 = (i + 1) / VIZ_HI_FFT_COUNT;
    const b0 = Math.floor(hiMinBin * Math.pow(hiRatio, t0));
    const b1 = Math.floor(hiMinBin * Math.pow(hiRatio, t1));
    HI_FFT_BIN_START[i] = Math.min(hiMaxBin, b0);
    // When multiple adjacent x-slots map to the exact same FFT bin (low bass), keep [b0, b0+1) so
    // they naturally form crisp wide staircase steps just like FFmpeg showfreqs!
    HI_FFT_BIN_END[i] = Math.min(hiMaxBin + 1, Math.max(b0 + 1, b1));
  }
})();

/** In-place 1024-point radix-2 Cooley-Tukey FFT. */
function fft1024(re: Float32Array, im: Float32Array): void {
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

function computeRobustNormScale(left: Float32Array, right?: Float32Array): number {
  const len = left.length;
  if (len === 0) return 0;
  const stride = Math.max(1, Math.floor(len / 60000));
  let maxAbs = 0;
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < len; i += stride) {
    const aL = Math.abs(left[i]);
    const aR = right ? Math.abs(right[i]) : aL;
    const a = aL > aR ? aL : aR;
    if (a > maxAbs) maxAbs = a;
    const bin = a >= 1 ? 255 : Math.floor(a * 255);
    hist[bin]++;
    count++;
  }
  if (maxAbs < 0.0015 || count === 0) return 0;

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
  return Math.min(4.5, 0.92 / Math.max(0.18, p98));
}

/**
 * Computes deterministic 30fps visualizer frames from mono or stereo float PCM samples in [-1, 1].
 * When `rightSamples` is omitted, mono samples are mirrored to both channels.
 */
export function analyzePcmForVisualizer(
  leftSamples: Float32Array,
  sampleRate: number = VIZ_ANALYSIS_SAMPLE_RATE,
  fps: number = VIZ_ANALYSIS_FPS,
  rightSamples?: Float32Array
): VisualizerTrackData {
  const safeSr = Math.max(1000, sampleRate);
  const safeFps = Math.max(1, Math.round(fps));
  const totalSamples = rightSamples
    ? Math.min(leftSamples.length, rightSamples.length)
    : leftSamples.length;
  const durationSec = totalSamples / safeSr;
  const frameCount = Math.max(1, Math.ceil(durationSec * safeFps));
  const frames = new Uint8Array(frameCount * VIZ_FRAME_BYTES);
  const right = rightSamples && rightSamples.length >= totalSamples ? rightSamples : leftSamples;

  const normScale = computeRobustNormScale(leftSamples, rightSamples);
  if (normScale <= 0) {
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
  const hiPeakHold = new Float32Array(VIZ_HI_PEAKS_COUNT);
  const hiPeakHoldFrames = new Uint8Array(VIZ_HI_PEAKS_COUNT);
  const rawWave = new Float32Array(VIZ_WAVE_COUNT);
  const smoothWave = new Float32Array(VIZ_WAVE_COUNT);
  const rawLine = new Float32Array(VIZ_LINE_COUNT);
  const smoothLine = new Float32Array(VIZ_LINE_COUNT);

  const fftHalf = VIZ_FFT_SIZE >> 1;
  const invFftScale = 1 / (VIZ_FFT_SIZE * 0.25);

  const waveWindowHalf = Math.round(safeSr * 0.22); // ~0.44s smooth envelope window
  const hiWaveWindowLen = Math.max(VIZ_HI_WAVE_COUNT * 2, Math.round((safeSr / safeFps) * 1.4)); // crisp ~47ms raw stereo window
  const lineWindowHalf = Math.round(safeSr * 0.055); // ~0.11s low-pass smooth curve window
  const oscWindowLen = Math.max(VIZ_OSC_COUNT, Math.round(safeSr / safeFps)); // 1-frame raw stereo trace

  for (let f = 0; f < frameCount; f++) {
    const centerSample = Math.floor(((f + 0.5) / safeFps) * safeSr);
    const base = f * VIZ_FRAME_BYTES;

    // 1. 1024-point windowed FFT (mono mix) -> Smooth 48 bands + Hi-Res 192 log-stepped FFT
    const fftStart = centerSample - fftHalf;
    for (let i = 0; i < VIZ_FFT_SIZE; i++) {
      const idx = fftStart + i;
      const s =
        idx >= 0 && idx < totalSamples
          ? 0.5 * (leftSamples[idx] + right[idx]) * normScale
          : 0;
      re[i] = s * HANN_WINDOW[i];
      im[i] = 0;
    }
    fft1024(re, im);

    for (let k = 0; k < fftHalf; k++) {
      const r = re[k];
      const imv = im[k];
      mag[k] = Math.sqrt(r * r + imv * imv) * invFftScale;
    }

    // 1a. Smooth 48 bands + falling peaks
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

    // 1b. Hi-Res 192 raw log-stepped FFT (FFmpeg showfreqs=mode=bar:ascale=cbrt:fscale=log feel)
    for (let i = 0; i < VIZ_HI_FFT_COUNT; i++) {
      const start = HI_FFT_BIN_START[i];
      const end = HI_FFT_BIN_END[i];
      let peak = 0;
      for (let k = start; k < end; k++) {
        if (mag[k] > peak) peak = mag[k];
      }
      // Cube-root amplitude scaling (ascale=cbrt) matches FFmpeg showfreqs dynamic range
      const tilt = 1 + 0.55 * (i / (VIZ_HI_FFT_COUNT - 1));
      const val = peak <= 0.0015 ? 0 : Math.min(1, Math.cbrt(peak * tilt * 0.85));
      frames[base + OFF_HI_FFT + i] = toUint8Unit(val);
    }

    // 1c. 64-column fast peak hold for Detailed micro-LED bars
    for (let c = 0; c < VIZ_HI_PEAKS_COUNT; c++) {
      const s0 = Math.floor((c * VIZ_HI_FFT_COUNT) / VIZ_HI_PEAKS_COUNT);
      const s1 = Math.max(s0 + 1, Math.floor(((c + 1) * VIZ_HI_FFT_COUNT) / VIZ_HI_PEAKS_COUNT));
      let colMax = 0;
      for (let s = s0; s < s1; s++) {
        const v = frames[base + OFF_HI_FFT + s] / 255;
        if (v > colMax) colMax = v;
      }
      if (colMax >= hiPeakHold[c]) {
        hiPeakHold[c] = colMax;
        hiPeakHoldFrames[c] = 3;
      } else if (hiPeakHoldFrames[c] > 0) {
        hiPeakHoldFrames[c]--;
      } else {
        hiPeakHold[c] = Math.max(colMax, hiPeakHold[c] - 0.032);
      }
      frames[base + OFF_HI_PEAKS + c] = toUint8Unit(hiPeakHold[c]);
    }

    // 2. Smooth 64-column local amplitude envelope (for Smooth Wave columns)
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
          const v = Math.abs(0.5 * (leftSamples[idx] + right[idx]) * normScale);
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
    for (let c = 0; c < VIZ_WAVE_COUNT; c++) {
      const leftVal = rawWave[c > 0 ? c - 1 : c];
      const midVal = rawWave[c];
      const rightVal = rawWave[c < VIZ_WAVE_COUNT - 1 ? c + 1 : c];
      const spatial = 0.22 * leftVal + 0.56 * midVal + 0.22 * rightVal;
      const prev = smoothWave[c];
      const next = spatial > prev ? prev + (spatial - prev) * 0.65 : prev + (spatial - prev) * 0.35;
      smoothWave[c] = next < 0.003 ? 0 : next;
      frames[base + OFF_WAVE + c] = toUint8Unit(smoothWave[c]);
    }

    // 3. Hi-Res 160-column raw stereo peak envelopes (FFmpeg showwaves=mode=cline:scale=sqrt feel)
    const hiWaveStart = centerSample - (hiWaveWindowLen >> 1);
    for (let c = 0; c < VIZ_HI_WAVE_COUNT; c++) {
      const s0 = hiWaveStart + Math.floor((c * hiWaveWindowLen) / VIZ_HI_WAVE_COUNT);
      const s1 = hiWaveStart + Math.floor(((c + 1) * hiWaveWindowLen) / VIZ_HI_WAVE_COUNT);
      const clamped0 = Math.max(0, s0);
      const clamped1 = Math.min(totalSamples, Math.max(clamped0 + 1, s1));
      let peakL = 0;
      let peakR = 0;
      if (clamped1 > clamped0 && s1 > 0 && s0 < totalSamples) {
        for (let idx = clamped0; idx < clamped1; idx++) {
          const aL = Math.abs(leftSamples[idx] * normScale);
          const aR = Math.abs(right[idx] * normScale);
          if (aL > peakL) peakL = aL;
          if (aR > peakR) peakR = aR;
        }
      }
      const curvedL = peakL < 0.003 ? 0 : Math.min(1, Math.sqrt(peakL));
      const curvedR = peakR < 0.003 ? 0 : Math.min(1, Math.sqrt(peakR));
      frames[base + OFF_HI_WAVE_L + c] = toUint8Unit(curvedL);
      frames[base + OFF_HI_WAVE_R + c] = toUint8Unit(curvedR);
    }

    // 4. Smooth 32-point low-pass curve (for Smooth Line)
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
          sum += 0.5 * (leftSamples[idx] + right[idx]) * normScale;
        }
        const avg = sum / (clamped1 - clamped0);
        const signed = Math.sign(avg) * Math.min(1, Math.pow(Math.abs(avg) * 2.4, 0.72));
        rawLine[p] = Math.abs(avg) < 0.002 ? 0 : signed;
      } else {
        rawLine[p] = 0;
      }
    }
    for (let p = 0; p < VIZ_LINE_COUNT; p++) {
      const l = rawLine[p > 0 ? p - 1 : p];
      const m = rawLine[p];
      const r = rawLine[p < VIZ_LINE_COUNT - 1 ? p + 1 : p];
      const spatial = 0.25 * l + 0.5 * m + 0.25 * r;
      const next = smoothLine[p] + (spatial - smoothLine[p]) * 0.5;
      smoothLine[p] = Math.abs(next) < 0.003 ? 0 : next;
      frames[base + OFF_LINE + p] = toUint8Signed(smoothLine[p]);
    }

    // 5. Hi-Res 224-point dual stereo raw traces (FFmpeg showwaves=mode=p2p:scale=sqrt feel)
    const oscStart = centerSample - (oscWindowLen >> 1);
    for (let p = 0; p < VIZ_OSC_COUNT; p++) {
      const s0 = oscStart + Math.floor((p * oscWindowLen) / VIZ_OSC_COUNT);
      const s1 = oscStart + Math.floor(((p + 1) * oscWindowLen) / VIZ_OSC_COUNT);
      const clamped0 = Math.max(0, s0);
      const clamped1 = Math.min(totalSamples, Math.max(clamped0 + 1, s1));
      let bestL = 0;
      let bestAbsL = 0;
      let bestR = 0;
      let bestAbsR = 0;
      if (clamped1 > clamped0 && s1 > 0 && s0 < totalSamples) {
        for (let idx = clamped0; idx < clamped1; idx++) {
          const vL = leftSamples[idx] * normScale;
          const aL = Math.abs(vL);
          if (aL > bestAbsL) {
            bestAbsL = aL;
            bestL = vL;
          }
          const vR = right[idx] * normScale;
          const aR = Math.abs(vR);
          if (aR > bestAbsR) {
            bestAbsR = aR;
            bestR = vR;
          }
        }
      }
      const cL = bestAbsL < 0.003 ? 0 : Math.sign(bestL) * Math.min(1, Math.sqrt(bestAbsL));
      const cR = bestAbsR < 0.003 ? 0 : Math.sign(bestR) * Math.min(1, Math.sqrt(bestAbsR));
      frames[base + OFF_OSC_L + p] = toUint8Signed(cL);
      frames[base + OFF_OSC_R + p] = toUint8Signed(cR);
    }
  }

  return { fps: safeFps, frameCount, durationSec, frames };
}

/**
 * Serializes VisualizerTrackData into a compact little-endian binary buffer (`TBVZ` v2).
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
 * Deserializes a binary `TBVZ` v2 buffer back into VisualizerTrackData.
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
    for (let i = 0; i < VIZ_BINS_COUNT; i++) out.bins[i] = data[base0 + OFF_BINS + i] * scaleUnit;
    for (let i = 0; i < VIZ_PEAKS_COUNT; i++) out.peaks[i] = data[base0 + OFF_PEAKS + i] * scaleUnit;
    for (let i = 0; i < VIZ_HI_FFT_COUNT; i++) out.hiFft[i] = data[base0 + OFF_HI_FFT + i] * scaleUnit;
    for (let i = 0; i < VIZ_HI_PEAKS_COUNT; i++) out.hiPeaks[i] = data[base0 + OFF_HI_PEAKS + i] * scaleUnit;
    for (let i = 0; i < VIZ_WAVE_COUNT; i++) out.wave[i] = data[base0 + OFF_WAVE + i] * scaleUnit;
    for (let i = 0; i < VIZ_HI_WAVE_COUNT; i++) {
      out.hiWaveL[i] = data[base0 + OFF_HI_WAVE_L + i] * scaleUnit;
      out.hiWaveR[i] = data[base0 + OFF_HI_WAVE_R + i] * scaleUnit;
    }
    for (let i = 0; i < VIZ_LINE_COUNT; i++) {
      out.smoothLine[i] = (data[base0 + OFF_LINE + i] - 128) * scaleSigned;
    }
    for (let i = 0; i < VIZ_OSC_COUNT; i++) {
      out.oscL[i] = (data[base0 + OFF_OSC_L + i] - 128) * scaleSigned;
      out.oscR[i] = (data[base0 + OFF_OSC_R + i] - 128) * scaleSigned;
    }
    return out;
  }

  for (let i = 0; i < VIZ_BINS_COUNT; i++) {
    out.bins[i] = (data[base0 + OFF_BINS + i] * invFrac + data[base1 + OFF_BINS + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_PEAKS_COUNT; i++) {
    out.peaks[i] = (data[base0 + OFF_PEAKS + i] * invFrac + data[base1 + OFF_PEAKS + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_HI_FFT_COUNT; i++) {
    out.hiFft[i] = (data[base0 + OFF_HI_FFT + i] * invFrac + data[base1 + OFF_HI_FFT + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_HI_PEAKS_COUNT; i++) {
    out.hiPeaks[i] = (data[base0 + OFF_HI_PEAKS + i] * invFrac + data[base1 + OFF_HI_PEAKS + i] * frac) * scaleUnit;
  }
  for (let i = 0; i < VIZ_WAVE_COUNT; i++) {
    out.wave[i] = (data[base0 + OFF_WAVE + i] * invFrac + data[base1 + OFF_WAVE + i] * frac) * scaleUnit;
  }
  const snapBase = frac >= 0.5 ? base1 : base0;
  for (let i = 0; i < VIZ_HI_WAVE_COUNT; i++) {
    out.hiWaveL[i] = data[snapBase + OFF_HI_WAVE_L + i] * scaleUnit;
    out.hiWaveR[i] = data[snapBase + OFF_HI_WAVE_R + i] * scaleUnit;
  }
  for (let i = 0; i < VIZ_LINE_COUNT; i++) {
    const v0 = data[base0 + OFF_LINE + i] - 128;
    const v1 = data[base1 + OFF_LINE + i] - 128;
    out.smoothLine[i] = (v0 * invFrac + v1 * frac) * scaleSigned;
  }
  for (let i = 0; i < VIZ_OSC_COUNT; i++) {
    out.oscL[i] = (data[snapBase + OFF_OSC_L + i] - 128) * scaleSigned;
    out.oscR[i] = (data[snapBase + OFF_OSC_R + i] - 128) * scaleSigned;
  }

  return out;
}

/**
 * Fast low/mid-band bass energy sampler reading only the first 14 frequency bins
 * directly from `track.frames` (avoids unpacking all 944 floats of a full VisualizerFrame).
 */
export function sampleVisualizerBassEnergy(
  track: VisualizerTrackData,
  timeSec: number,
  gain: number = 1
): number {
  const safeGain = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 1;
  if (track.frameCount <= 0 || safeGain <= 0.001) return 0;

  const fPos = Math.max(0, Math.min(track.frameCount - 1, timeSec * track.fps));
  const f0 = Math.floor(fPos);
  const f1 = Math.min(track.frameCount - 1, f0 + 1);
  const frac = fPos - f0;
  const invFrac = 1 - frac;

  const base0 = f0 * VIZ_FRAME_BYTES + OFF_BINS;
  const base1 = f1 * VIZ_FRAME_BYTES + OFF_BINS;
  const data = track.frames;
  const scaleUnit = safeGain / 255;

  const bassCount = Math.min(14, VIZ_BINS_COUNT);
  let weightedSum = 0;
  let weightTotal = 0;
  const interp = f0 !== f1 && frac >= 0.001;
  for (let i = 0; i < bassCount; i++) {
    const w = 1.6 - (i / bassCount) * 0.8;
    const binVal = interp
      ? (data[base0 + i] * invFrac + data[base1 + i] * frac) * scaleUnit
      : data[base0 + i] * scaleUnit;
    weightedSum += binVal * w;
    weightTotal += w;
  }
  return weightTotal > 0 ? weightedSum / weightTotal : 0;
}

const DEFAULT_VIZ_CARD_CROSSFADE_SEC = 0.3;

export interface VisualizerCardVisibilityTiming {
  shouldRender: boolean;
  startSec: number;
  endSec: number;
  durationSec: number;
  enterSec: number;
  exitSec: number;
}

/**
 * Computes the visualizer's smooth opacity multiplier [0, 1] when `hideDuringTitleCard`
 * and/or `hideDuringEndCard` are enabled:
 * - During Title Card (ignoring behavior === "always"): stays at 0 while the card is up,
 *   then crossfades smoothly 0 -> 1 synced to the Title Card's exit transition (or 300ms).
 * - During End Card: crossfades smoothly 1 -> 0 synced to the End Card's entry transition
 *   (or 300ms), then stays at 0 through the end of the End Card.
 * Shared identically across Live Preview, Browser MP4 Export, and Server FFmpeg Export.
 */
export function computeVisualizerCardVisibilityAlpha(params: {
  timeSec: number;
  hideDuringTitleCard?: boolean;
  hideDuringEndCard?: boolean;
  titleCardEnabled?: boolean;
  titleCardBehavior?: string;
  titleCardTiming?: VisualizerCardVisibilityTiming | null;
  endCardEnabled?: boolean;
  endCardTiming?: VisualizerCardVisibilityTiming | null;
}): number {
  const {
    timeSec,
    hideDuringTitleCard,
    hideDuringEndCard,
    titleCardEnabled,
    titleCardBehavior,
    titleCardTiming,
    endCardEnabled,
    endCardTiming,
  } = params;

  if (!hideDuringTitleCard && !hideDuringEndCard) {
    return 1;
  }

  let alpha = 1;

  if (
    hideDuringTitleCard &&
    titleCardEnabled &&
    titleCardBehavior !== "always" &&
    titleCardTiming?.shouldRender
  ) {
    if (timeSec >= titleCardTiming.startSec - 0.001 && timeSec < titleCardTiming.endSec) {
      const fadeDur =
        titleCardTiming.exitSec > 0.005
          ? Math.min(titleCardTiming.exitSec, titleCardTiming.durationSec)
          : Math.min(DEFAULT_VIZ_CARD_CROSSFADE_SEC, titleCardTiming.durationSec * 0.5);
      const fadeStart = titleCardTiming.endSec - fadeDur;
      if (timeSec <= fadeStart || fadeDur <= 0.005) {
        alpha = 0;
      } else {
        const frac = (timeSec - fadeStart) / fadeDur;
        alpha = Math.min(alpha, Math.max(0, Math.min(1, frac)));
      }
    }
  }

  if (hideDuringEndCard && endCardEnabled && endCardTiming?.shouldRender) {
    if (timeSec >= endCardTiming.startSec - 0.001 && timeSec <= endCardTiming.endSec + 0.001) {
      const fadeDur =
        endCardTiming.enterSec > 0.005
          ? Math.min(endCardTiming.enterSec, endCardTiming.durationSec)
          : Math.min(DEFAULT_VIZ_CARD_CROSSFADE_SEC, endCardTiming.durationSec * 0.5);
      const fadeEnd = endCardTiming.startSec + fadeDur;
      if (timeSec >= fadeEnd || fadeDur <= 0.005) {
        alpha = 0;
      } else {
        const frac = 1 - (timeSec - endCardTiming.startSec) / fadeDur;
        alpha = Math.min(alpha, Math.max(0, Math.min(1, frac)));
      }
    }
  }

  return Math.max(0, Math.min(1, alpha));
}
