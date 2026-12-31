import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARTICLES_CONFIG,
  PARTICLE_EFFECT_OPTIONS,
  applyParticleEffectDefaults,
} from "../particleConfig";
import {
  createParticleRenderScratch,
  getHeatWarpMapDimensions,
  getParticleExportRenderSize,
  renderHeatWarpMapFrame,
  renderParticlesToRgba,
} from "../particleRenderer";

function countVisiblePixels(rgba: Uint8Array): number {
  let visible = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 0) visible++;
  }
  return visible;
}

describe("particleRenderer", () => {
  it("renders deterministic non-empty RGBA frames for all 9 presets across 16:9, 9:16, and 1:1", () => {
    const scratch = createParticleRenderScratch();
    const w = 160;
    const h = 90;

    for (const opt of PARTICLE_EFFECT_OPTIONS) {
      const cfg = applyParticleEffectDefaults(
        { ...DEFAULT_PARTICLES_CONFIG, enabled: true, seed: 555123 },
        opt.id
      );
      const bufA = new Uint8Array(w * h * 4);
      const bufB = new Uint8Array(w * h * 4);

      renderParticlesToRgba(bufA, w, h, cfg, 2.5, 0.2, scratch);
      renderParticlesToRgba(bufB, w, h, cfg, 2.5, 0.2, scratch);

      expect(countVisiblePixels(bufA)).toBeGreaterThan(15);
      expect(Buffer.compare(Buffer.from(bufA), Buffer.from(bufB))).toBe(0);
    }

    // Verify 9:16 portrait and 1:1 square also render cleanly
    const portraitCfg = applyParticleEffectDefaults(
      { ...DEFAULT_PARTICLES_CONFIG, enabled: true, seed: 42 },
      "leaves"
    );
    const portrait = new Uint8Array(90 * 160 * 4);
    renderParticlesToRgba(portrait, 90, 160, portraitCfg, 1.5);
    expect(countVisiblePixels(portrait)).toBeGreaterThan(15);

    const square = new Uint8Array(120 * 120 * 4);
    renderParticlesToRgba(square, 120, 120, portraitCfg, 1.5);
    expect(countVisiblePixels(square)).toBeGreaterThan(15);
  });

  it("outputs a completely transparent buffer when disabled and respects solid custom color", () => {
    const w = 128;
    const h = 72;
    const buf = new Uint8Array(w * h * 4);
    buf.fill(255);

    renderParticlesToRgba(buf, w, h, { ...DEFAULT_PARTICLES_CONFIG, enabled: false }, 1.0);
    expect(countVisiblePixels(buf)).toBe(0);

    renderParticlesToRgba(
      buf,
      w,
      h,
      {
        ...DEFAULT_PARTICLES_CONFIG,
        enabled: true,
        effect: "confetti",
        colorMode: "solid",
        color: "#00aa00",
        count: 140,
      },
      1.0
    );
    expect(countVisiblePixels(buf)).toBeGreaterThan(20);
    // Confetti uses source-over blending with #00aa00 -> green dominates red & blue on visible pixels
    let greenSum = 0;
    let redSum = 0;
    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i + 3] > 20) {
        redSum += buf[i];
        greenSum += buf[i + 1];
      }
    }
    expect(greenSum).toBeGreaterThan(redSum * 4);
  });

  it("generates even-dimensioned heat warp displacement maps centered around 128", () => {
    const { mapW, mapH } = getHeatWarpMapDimensions(1920, 1080);
    expect(mapW % 2).toBe(0);
    expect(mapH % 2).toBe(0);
    expect(mapW).toBe(160);
    expect(mapH).toBe(90);

    const xMap = new Uint8Array(mapW * mapH);
    const yMap = new Uint8Array(mapW * mapH);

    // Zero strength => exact neutral 128 everywhere
    renderHeatWarpMapFrame({
      xMap,
      yMap,
      mapW,
      mapH,
      videoW: 1920,
      videoH: 1080,
      timeSec: 0.5,
      seed: 1337,
      strength: 0,
    });
    expect(xMap.every((v) => v === 128)).toBe(true);
    expect(yMap.every((v) => v === 128)).toBe(true);

    // Active strength => displaced pixels around 128 within [0..255]
    renderHeatWarpMapFrame({
      xMap,
      yMap,
      mapW,
      mapH,
      videoW: 1920,
      videoH: 1080,
      timeSec: 0.5,
      seed: 1337,
      strength: 0.8,
    });
    const minX = Math.min(...xMap);
    const maxX = Math.max(...xMap);
    expect(minX).toBeLessThan(128);
    expect(maxX).toBeGreaterThan(128);
  });

  it("uses 0.5x export render scale for soft glowing presets and full resolution for crisp presets", () => {
    expect(getParticleExportRenderSize(1920, 1080, "fireflies")).toEqual({
      renderW: 960,
      renderH: 540,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1280, 720, "super-heat")).toEqual({
      renderW: 640,
      renderH: 360,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1920, 1080, "fog")).toEqual({
      renderW: 960,
      renderH: 540,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1920, 1080, "fireworks")).toEqual({
      renderW: 960,
      renderH: 540,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1920, 1080, "light-rays")).toEqual({
      renderW: 960,
      renderH: 540,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1920, 1080, "warp")).toEqual({
      renderW: 960,
      renderH: 540,
      isScaled: true,
    });
    expect(getParticleExportRenderSize(1920, 1080, "hearts")).toEqual({
      renderW: 1920,
      renderH: 1080,
      isScaled: false,
    });
    expect(getParticleExportRenderSize(1920, 1080, "notes")).toEqual({
      renderW: 1920,
      renderH: 1080,
      isScaled: false,
    });
    expect(getParticleExportRenderSize(1920, 1080, "bubbles")).toEqual({
      renderW: 1920,
      renderH: 1080,
      isScaled: false,
    });
    expect(getParticleExportRenderSize(1920, 1080, "rain")).toEqual({
      renderW: 1920,
      renderH: 1080,
      isScaled: false,
    });
  });
});
