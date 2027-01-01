import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISUALIZER_CONFIG,
  VISUALIZER_DETAIL_OPTIONS,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_STYLE_OPTIONS,
  normalizeVisualizerConfig,
  type VisualizerStyle,
} from "../types.js";
import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  VIZ_BINS_COUNT,
  VIZ_FRAME_BYTES,
  analyzePcmForVisualizer,
  computeVisualizerCardVisibilityAlpha,
  createVisualizerFrame,
  deserializeVisualizerTrack,
  fillDemoVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  serializeVisualizerTrack,
} from "../visualizerEngine.js";
import { getRadialRingBounds, renderVisualizerMask } from "../visualizerRenderer.js";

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
    const pcm = new Float32Array(VIZ_ANALYSIS_SAMPLE_RATE);
    const track = analyzePcmForVisualizer(pcm, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS);
    expect(track.fps).toBe(30);
    expect(track.frameCount).toBe(30);
    expect(track.frames.length).toBe(30 * VIZ_FRAME_BYTES);

    const frame = createVisualizerFrame();
    sampleVisualizerFrameAtTime(track, 0.5, frame, 1);
    expect(Math.max(...frame.bins)).toBe(0);
    expect(Math.max(...frame.peaks)).toBe(0);
    expect(Math.max(...frame.hiFft)).toBe(0);
    expect(Math.max(...frame.hiPeaks)).toBe(0);
    expect(Math.max(...frame.wave)).toBe(0);
    expect(Math.max(...frame.hiWaveL)).toBe(0);
    expect(Math.max(...frame.hiWaveR)).toBe(0);
    expect(Math.max(...frame.smoothLine.map(Math.abs))).toBe(0);
    expect(Math.max(...frame.oscL.map(Math.abs))).toBe(0);
    expect(Math.max(...frame.oscR.map(Math.abs))).toBe(0);
  });

  it("maps low/high frequencies, preserves distinct stereo L/R channels, and decays LED peaks", () => {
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
    expect(Math.max(...bassFrame.hiFft)).toBeGreaterThan(0.35);

    // Distinct stereo L (loud) vs R (quiet) should yield distinct hiWaveL/hiWaveR & oscL/oscR
    const leftLoud = makeSinePcm(300, 1.0, 0.8);
    const rightQuiet = makeSinePcm(300, 1.0, 0.12);
    const stereoTrack = analyzePcmForVisualizer(leftLoud, VIZ_ANALYSIS_SAMPLE_RATE, 30, rightQuiet);
    const stereoFrame = sampleVisualizerFrameAtTime(stereoTrack, 0.5, createVisualizerFrame());
    expect(Math.max(...stereoFrame.hiWaveL)).toBeGreaterThan(Math.max(...stereoFrame.hiWaveR) * 1.4);
    expect(Math.max(...stereoFrame.oscL.map(Math.abs))).toBeGreaterThan(
      Math.max(...stereoFrame.oscR.map(Math.abs)) * 1.4
    );

    // Burst followed by silence: peak-hold decays cleanly above current bin level
    const burst = new Float32Array(VIZ_ANALYSIS_SAMPLE_RATE * 1.5);
    burst.set(makeSinePcm(440, 0.4), 0);
    const burstTrack = analyzePcmForVisualizer(burst);
    const afterBurst = sampleVisualizerFrameAtTime(burstTrack, 0.65, createVisualizerFrame());
    expect(Math.max(...afterBurst.peaks)).toBeGreaterThan(Math.max(...afterBurst.bins));
  });

  it("round-trips binary TBVZ v2 serialization and rejects malformed buffers", () => {
    const track = analyzePcmForVisualizer(
      makeSinePcm(440, 0.5),
      VIZ_ANALYSIS_SAMPLE_RATE,
      30,
      makeSinePcm(660, 0.5)
    );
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
    const full = sampleVisualizerFrameAtTime(track, 0.5, createVisualizerFrame(), 1);
    const half = sampleVisualizerFrameAtTime(track, 0.5, createVisualizerFrame(), 0.5);
    const zero = sampleVisualizerFrameAtTime(track, 0.5, createVisualizerFrame(), 0);

    expect(Math.max(...half.bins)).toBeCloseTo(Math.max(...full.bins) * 0.5, 2);
    expect(Math.max(...half.hiFft)).toBeCloseTo(Math.max(...full.hiFft) * 0.5, 2);
    expect(Math.max(...zero.bins)).toBe(0);
    expect(Math.max(...zero.hiWaveL)).toBe(0);
  });
});

describe("visualizerRenderer & config normalization", () => {
  it("defaults new visualizers to Detailed LED Bars while keeping legacy saved configs smooth", () => {
    expect(DEFAULT_VISUALIZER_CONFIG.style).toBe("led-bars");
    expect(DEFAULT_VISUALIZER_CONFIG.detailMode).toBe("detailed");

    const empty = normalizeVisualizerConfig();
    expect(empty.style).toBe("led-bars");
    expect(empty.detailMode).toBe("detailed");

    const legacy = normalizeVisualizerConfig({ style: "bars" });
    expect(legacy.style).toBe("bars");
    expect(legacy.detailMode).toBe("smooth");
  });

  it("normalizes all 9 styles, both detail modes, legacy ribbon/oscilloscope, and 85% height", () => {
    expect(VISUALIZER_STYLE_OPTIONS).toHaveLength(9);
    expect(VISUALIZER_DETAIL_OPTIONS).toHaveLength(2);
    for (const opt of VISUALIZER_STYLE_OPTIONS) {
      for (const detail of VISUALIZER_DETAIL_OPTIONS) {
        const cfg = normalizeVisualizerConfig({
          ...DEFAULT_VISUALIZER_CONFIG,
          style: opt.id,
          detailMode: detail.id,
          heightPct: VISUALIZER_MAX_HEIGHT_PCT,
        });
        expect(cfg.style).toBe(opt.id);
        expect(cfg.detailMode).toBe(detail.id);
        expect(cfg.heightPct).toBe(VISUALIZER_MAX_HEIGHT_PCT);
      }
    }

    // Legacy style migration
    const migratedRibbon = normalizeVisualizerConfig({
      style: "ribbon" as unknown as VisualizerStyle,
    });
    expect(migratedRibbon.style).toBe("wave");
    expect(migratedRibbon.detailMode).toBe("detailed");

    const migratedOsc = normalizeVisualizerConfig({
      style: "oscilloscope" as unknown as VisualizerStyle,
    });
    expect(migratedOsc.style).toBe("line");
    expect(migratedOsc.detailMode).toBe("detailed");

    expect(normalizeVisualizerConfig({ heightPct: 1.5 }).heightPct).toBe(VISUALIZER_MAX_HEIGHT_PCT);
  });

  it("computes centered circular radial ring bounds for wide and tall boxes", () => {
    const wide = getRadialRingBounds(1200, 200);
    expect(wide.cx).toBe(600);
    expect(wide.cy).toBe(100);
    expect(wide.maxR).toBeCloseTo(96, 1);

    const tall = getRadialRingBounds(200, 800);
    expect(tall.cx).toBe(100);
    expect(tall.cy).toBe(400);
    expect(tall.maxR).toBeCloseTo(96, 1);
  });

  it("renders valid non-empty masks for all 18 (9 styles x 2 detail modes) on demo and silent frames", () => {
    const w = 240;
    const h = 120;
    const mask = new Uint8Array(w * h);
    const demoFrame = fillDemoVisualizerFrame(createVisualizerFrame());
    const silentFrame = fillSilentVisualizerFrame(createVisualizerFrame());

    for (const opt of VISUALIZER_STYLE_OPTIONS) {
      for (const detail of VISUALIZER_DETAIL_OPTIONS) {
        const tag = `${opt.id}:${detail.id}`;
        renderVisualizerMask(mask, w, h, opt.id, demoFrame, detail.id);
        let activeNonZero = 0;
        let activeMax = 0;
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] > 0) activeNonZero++;
          if (mask[i] > activeMax) activeMax = mask[i];
        }
        expect(activeNonZero, `${tag} demo non-zero pixels`).toBeGreaterThan(50);
        expect(activeMax, `${tag} demo peak alpha`).toBeGreaterThan(180);

        // Detailed Wave must have both translucent stereo core pixels and bright outer rim pixels
        if (opt.id === "wave" && detail.id === "detailed") {
          let midAlphaCount = 0;
          let brightRimCount = 0;
          for (let i = 0; i < mask.length; i++) {
            if (mask[i] >= 35 && mask[i] <= 130) midAlphaCount++;
            if (mask[i] >= 220) brightRimCount++;
          }
          expect(midAlphaCount).toBeGreaterThan(100);
          expect(brightRimCount).toBeGreaterThan(100);
        }

        // Silent resting baseline must render subtly without exploding into full height
        renderVisualizerMask(mask, w, h, opt.id, silentFrame, detail.id);
        let silentNonZero = 0;
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] > 0) silentNonZero++;
        }
        expect(silentNonZero, `${tag} silent baseline pixels`).toBeGreaterThan(20);
        expect(silentNonZero, `${tag} silent baseline <= active`).toBeLessThanOrEqual(
          activeNonZero + 20
        );
      }
    }
  });

  it("crossfades visualizer visibility cleanly during Title Card and End Card while ignoring Always Show", () => {
    const titleTiming = {
      shouldRender: true,
      startSec: 0,
      endSec: 4.0,
      durationSec: 4.0,
      enterSec: 0.5,
      exitSec: 0.5,
    };
    const endTiming = {
      shouldRender: true,
      startSec: 26.0,
      endSec: 30.0,
      durationSec: 4.0,
      enterSec: 0.5,
      exitSec: 0,
    };

    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 1.0,
        hideDuringTitleCard: false,
        hideDuringEndCard: false,
        titleCardEnabled: true,
        titleCardBehavior: "auto",
        titleCardTiming: titleTiming,
      })
    ).toBe(1);

    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 1.5,
        hideDuringTitleCard: true,
        titleCardEnabled: true,
        titleCardBehavior: "auto",
        titleCardTiming: titleTiming,
      })
    ).toBe(0);
    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 3.75,
        hideDuringTitleCard: true,
        titleCardEnabled: true,
        titleCardBehavior: "auto",
        titleCardTiming: titleTiming,
      })
    ).toBeCloseTo(0.5, 2);
    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 4.1,
        hideDuringTitleCard: true,
        titleCardEnabled: true,
        titleCardBehavior: "auto",
        titleCardTiming: titleTiming,
      })
    ).toBe(1);

    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 1.5,
        hideDuringTitleCard: true,
        titleCardEnabled: true,
        titleCardBehavior: "always",
        titleCardTiming: titleTiming,
      })
    ).toBe(1);

    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 25.0,
        hideDuringEndCard: true,
        endCardEnabled: true,
        endCardTiming: endTiming,
      })
    ).toBe(1);
    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 26.25,
        hideDuringEndCard: true,
        endCardEnabled: true,
        endCardTiming: endTiming,
      })
    ).toBeCloseTo(0.5, 2);
    expect(
      computeVisualizerCardVisibilityAlpha({
        timeSec: 28.0,
        hideDuringEndCard: true,
        endCardEnabled: true,
        endCardTiming: endTiming,
      })
    ).toBe(0);
  });
});
