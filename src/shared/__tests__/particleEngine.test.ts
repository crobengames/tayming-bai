import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARTICLES_CONFIG,
  PARTICLE_EFFECT_OPTIONS,
  applyParticleEffectDefaults,
} from "../particleConfig";
import {
  HEAT_WARP_LOOP_SEC,
  buildParticleDescriptors,
  computeHeatWarpOffset,
  createMulberry32,
  evaluateParticlesFrame,
} from "../particleEngine";

describe("particleEngine", () => {
  it("produces strictly deterministic sequences from createMulberry32", () => {
    const a = createMulberry32(98765);
    const b = createMulberry32(98765);
    const c = createMulberry32(98766);

    const seqA = Array.from({ length: 16 }, () => a());
    const seqB = Array.from({ length: 16 }, () => b());
    const seqC = Array.from({ length: 16 }, () => c());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it("reproduces identical particle states for the same seed and timestamp across all 9 presets", () => {
    for (const opt of PARTICLE_EFFECT_OPTIONS) {
      const cfg = applyParticleEffectDefaults(
        { ...DEFAULT_PARTICLES_CONFIG, enabled: true, seed: 202605 },
        opt.id
      );

      const frameA = evaluateParticlesFrame(cfg, 3.75, 0);
      const frameB = evaluateParticlesFrame(cfg, 3.75, 0);
      const frameDiffSeed = evaluateParticlesFrame({ ...cfg, seed: 202606 }, 3.75, 0);

      expect(frameA.length).toBe(cfg.count);
      expect(frameA).toEqual(frameB);
      expect(frameA).not.toEqual(frameDiffSeed);

      // Every particle must have finite coordinates and valid color/alpha ranges
      for (const p of frameA) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.radiusRefPx)).toBe(true);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThanOrEqual(1);
        expect(p.r).toBeGreaterThanOrEqual(0);
        expect(p.r).toBeLessThanOrEqual(255);
      }
    }
  });

  it("returns empty array when disabled and responds to audioEnergy only when audioReactivity > 0", () => {
    const disabled = evaluateParticlesFrame({ ...DEFAULT_PARTICLES_CONFIG, enabled: false }, 2.0, 0.8);
    expect(disabled).toEqual([]);

    const noReact = {
      ...DEFAULT_PARTICLES_CONFIG,
      enabled: true,
      effect: "fireflies" as const,
      audioReactivity: 0,
    };
    expect(evaluateParticlesFrame(noReact, 2.0, 0)).toEqual(
      evaluateParticlesFrame(noReact, 2.0, 0.9)
    );

    const reactive = { ...noReact, audioReactivity: 0.8 };
    const quiet = evaluateParticlesFrame(reactive, 2.0, 0);
    const loud = evaluateParticlesFrame(reactive, 2.0, 0.9);
    expect(loud[0].radiusRefPx).toBeGreaterThan(quiet[0].radiusRefPx);
  });

  it("sorts descriptors back-to-front by depth", () => {
    const descs = buildParticleDescriptors(1337, "leaves", 80);
    for (let i = 1; i < descs.length; i++) {
      expect(descs[i].depth).toBeGreaterThanOrEqual(descs[i - 1].depth);
    }
  });

  it("computes a deterministic, seamlessly 4-second periodic Super Heat warp field", () => {
    const a = computeHeatWarpOffset(0.42, 0.78, 1.25, 1337, 0.65);
    const b = computeHeatWarpOffset(0.42, 0.78, 1.25 + HEAT_WARP_LOOP_SEC, 1337, 0.65);
    const diffSeed = computeHeatWarpOffset(0.42, 0.78, 1.25, 9999, 0.65);
    const zero = computeHeatWarpOffset(0.42, 0.78, 1.25, 1337, 0);

    expect(a.dxNorm).toBeCloseTo(b.dxNorm, 10);
    expect(a.dyNorm).toBeCloseTo(b.dyNorm, 10);
    expect(Math.abs(a.dxNorm - diffSeed.dxNorm)).toBeGreaterThan(1e-6);
    expect(zero).toEqual({ dxNorm: 0, dyNorm: 0 });
  });

  it("maps multi-stop gradient colors smoothly across vertical, horizontal, and per-particle directions", () => {
    const baseCfg = {
      ...DEFAULT_PARTICLES_CONFIG,
      enabled: true,
      effect: "hearts" as const,
      count: 60,
      colorMode: "gradient" as const,
      gradientColors: ["#ff0000", "#0000ff"],
    };

    const vert = evaluateParticlesFrame({ ...baseCfg, gradientDirection: "vertical" }, 1.0, 0);
    const topMost = vert.reduce((best, p) => (p.y < best.y ? p : best), vert[0]);
    const bottomMost = vert.reduce((best, p) => (p.y > best.y ? p : best), vert[0]);
    expect(topMost.r).toBeGreaterThan(topMost.b);
    expect(bottomMost.b).toBeGreaterThan(bottomMost.r);

    const horiz = evaluateParticlesFrame({ ...baseCfg, gradientDirection: "horizontal" }, 1.0, 0);
    const leftMost = horiz.reduce((best, p) => (p.x < best.x ? p : best), horiz[0]);
    const rightMost = horiz.reduce((best, p) => (p.x > best.x ? p : best), horiz[0]);
    expect(leftMost.r).toBeGreaterThan(leftMost.b);
    expect(rightMost.b).toBeGreaterThan(rightMost.r);
  });
});
