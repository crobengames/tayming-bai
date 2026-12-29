import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISUALIZER_CONFIG,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_STYLE_OPTIONS,
  normalizeVisualizerConfig,
} from "../types.js";
import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  VIZ_BINS_COUNT,
  VIZ_FRAME_BYTES,
  analyzePcmForVisualizer,
  createVisualizerFrame,
  deserializeVisualizerTrack,
  fillDemoVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  serializeVisualizerTrack,
} from "../visualizerEngine.js";
import { renderVisualizerMask } from "../visualizerRenderer.js";

function makeSinePcm(freqHz: number, durationSec: number, amp = 0.7): Float32Array {
  const sr = VIZ_ANALYSIS_SAMPLE_RATE;
  const len = Math.floor(sr * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sr);
  }
  return out;
}

describe("visualizerEngine", () => {
  it("produces silent zero-energy frames for pure silence", () => {
    const pcm = new Float32Array(VIZ_ANALYSIS_SAMPLE_RATE); // 1 second silence
    const track = analyzePcmForVisualizer(pcm, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS);
    expect(track.fps).toBe(30);
    expect(track.frameCount).toBe(30);
    expect(track.frames.length).toBe(30 * VIZ_FRAME_BYTES);

    const frame = createVisualizerFrame();
    sampleVisualizerFrameAtTime(track, 0.5, frame, 1);
    expect(Math.max(...frame.bins)).toBe(0);
    expect(Math.max(...frame.peaks)).toBe(0);
    expect(Math.max(...frame.wave)).toBe(0);
    expect(Math.max(...frame.smoothLine.map(Math.abs))).toBe(0);
    expect(Math.max(...frame.osc.map(Math.abs))).toBe(0);
  });

  it("maps low and high frequency sine waves to distinct spectrum regions and decays LED peaks", () => {
    const bassPcm = makeSinePcm(150, 1.0);
    const treblePcm = makeSinePcm(3500, 1.0);
    const bassTrack = analyzePcmForVisualizer(bassPcm);
    const trebleTrack = analyzePcmForVisualizer(treblePcm);

    const bassFrame = createVisualizerFrame();
    const trebleFrame = createVisualizerFrame();
    sampleVisualizerFrameAtTime(bassTrack, 0.5, bassFrame);
    sampleVisualizerFrameAtTime(trebleTrack, 0.5, trebleFrame);

    let bassPeakIdx = 0;
    let treblePeakIdx = 0;
    for (let i = 1; i < VIZ_BINS_COUNT; i++) {
      if (bassFrame.bins[i] > bassFrame.bins[bassPeakIdx]) bassPeakIdx = i;
      if (trebleFrame.bins[i] > trebleFrame.bins[treblePeakIdx]) treblePeakIdx = i;
    }
    expect(bassPeakIdx).toBeLessThan(16);
    expect(treblePeakIdx).toBeGreaterThan(30);
    expect(bassFrame.bins[bassPeakIdx]).toBeGreaterThan(0.35);
    expect(trebleFrame.bins[treblePeakIdx]).toBeGreaterThan(0.35);
    expect(Math.max(...bassFrame.wave)).toBeGreaterThan(0.4);
    expect(Math.max(...bassFrame.osc.map(Math.abs))).toBeGreaterThan(0.4);

    // Burst followed by silence: peak-hold stays above bins while decaying smoothly
    const burst = new Float32Array(VIZ_ANALYSIS_SAMPLE_RATE * 1.5);
    const tone = makeSinePcm(440, 0.4);
    burst.set(tone, 0);
    const burstTrack = analyzePcmForVisualizer(burst);
    const afterBurst = createVisualizerFrame();
    sampleVisualizerFrameAtTime(burstTrack, 0.65, afterBurst);
    let maxPeak = 0;
    let maxBin = 0;
    for (let i = 0; i < VIZ_BINS_COUNT; i++) {
      if (afterBurst.peaks[i] > maxPeak) maxPeak = afterBurst.peaks[i];
      if (afterBurst.bins[i] > maxBin) maxBin = afterBurst.bins[i];
    }
    expect(maxPeak).toBeGreaterThan(maxBin);
  });

  it("round-trips binary serialization and rejects malformed buffers", () => {
    const track = analyzePcmForVisualizer(makeSinePcm(440, 0.5));
    const encoded = serializeVisualizerTrack(track);
    const decoded = deserializeVisualizerTrack(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.fps).toBe(track.fps);
    expect(decoded!.frameCount).toBe(track.frameCount);
    expect(decoded!.durationSec).toBeCloseTo(track.durationSec, 3);
    expect(Buffer.compare(Buffer.from(decoded!.frames), Buffer.from(track.frames))).toBe(0);

    expect(deserializeVisualizerTrack(new Uint8Array(8))).toBeNull();
    const badMagic = new Uint8Array(encoded);
    badMagic[0] = 0x00;
    expect(deserializeVisualizerTrack(badMagic)).toBeNull();
  });

  it("scales frame amplitudes cleanly by audio fade gain", () => {
    const track = analyzePcmForVisualizer(makeSinePcm(300, 1.0));
    const full = createVisualizerFrame();
    const half = createVisualizerFrame();
    const zero = createVisualizerFrame();
    sampleVisualizerFrameAtTime(track, 0.5, full, 1);
    sampleVisualizerFrameAtTime(track, 0.5, half, 0.5);
    sampleVisualizerFrameAtTime(track, 0.5, zero, 0);

    const maxFull = Math.max(...full.bins);
    const maxHalf = Math.max(...half.bins);
    expect(maxHalf).toBeCloseTo(maxFull * 0.5, 2);
    expect(Math.max(...zero.bins)).toBe(0);
    expect(Math.max(...zero.wave)).toBe(0);
  });
});

describe("visualizerRenderer & config normalization", () => {
  it("normalizes all 9 visualizer styles and allows heightPct up to 85%", () => {
    expect(VISUALIZER_STYLE_OPTIONS).toHaveLength(9);
    for (const opt of VISUALIZER_STYLE_OPTIONS) {
      const cfg = normalizeVisualizerConfig({
        ...DEFAULT_VISUALIZER_CONFIG,
        style: opt.id,
        heightPct: VISUALIZER_MAX_HEIGHT_PCT,
      });
      expect(cfg.style).toBe(opt.id);
      expect(cfg.heightPct).toBe(VISUALIZER_MAX_HEIGHT_PCT);
    }
    const clamped = normalizeVisualizerConfig({ heightPct: 1.5 });
    expect(clamped.heightPct).toBe(VISUALIZER_MAX_HEIGHT_PCT);
  });

  it("renders valid non-empty masks for all 9 styles on both demo and silent resting frames", () => {
    const w = 240;
    const h = 120;
    const mask = new Uint8Array(w * h);
    const demoFrame = fillDemoVisualizerFrame(createVisualizerFrame());
    const silentFrame = fillSilentVisualizerFrame(createVisualizerFrame());

    for (const opt of VISUALIZER_STYLE_OPTIONS) {
      renderVisualizerMask(mask, w, h, opt.id, demoFrame);
      let activeNonZero = 0;
      let activeMax = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0) activeNonZero++;
        if (mask[i] > activeMax) activeMax = mask[i];
      }
      expect(activeNonZero, `${opt.id} demo non-zero pixels`).toBeGreaterThan(50);
      expect(activeMax, `${opt.id} demo peak alpha`).toBeGreaterThan(180);

      // Wave Ribbon must have both translucent inner pixels and bright rim pixels
      if (opt.id === "ribbon") {
        let midAlphaCount = 0;
        let brightRimCount = 0;
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] >= 40 && mask[i] <= 140) midAlphaCount++;
          if (mask[i] >= 220) brightRimCount++;
        }
        expect(midAlphaCount).toBeGreaterThan(100);
        expect(brightRimCount).toBeGreaterThan(100);
      }

      // Silent resting baseline must render subtly without exploding into full height
      renderVisualizerMask(mask, w, h, opt.id, silentFrame);
      let silentNonZero = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0) silentNonZero++;
      }
      expect(silentNonZero, `${opt.id} silent baseline pixels`).toBeGreaterThan(20);
      expect(silentNonZero, `${opt.id} silent baseline < active`).toBeLessThanOrEqual(
        activeNonZero + 20
      );
    }
  });
});
