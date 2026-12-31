import { describe, expect, it } from "vitest";
import { createInitialAspectViewsSnapshot } from "../aspectViews";
import { areAspectViewsEqual } from "../../hooks/useEditorHistory";
import {
  DEFAULT_PARTICLES_CONFIG,
  PARTICLE_COUNT_MAX,
  PARTICLE_COUNT_MIN,
  PARTICLE_EFFECT_OPTIONS,
  PARTICLE_SEED_MAX,
  applyParticleEffectDefaults,
  generateRandomParticleSeed,
  normalizeParticlesConfig,
} from "../particleConfig";

describe("particleConfig", () => {
  it("normalizes defaults cleanly with disabled midground particles and bgHeatWarp off", () => {
    const cfg = normalizeParticlesConfig();
    expect(cfg).toEqual(DEFAULT_PARTICLES_CONFIG);
    expect(cfg.enabled).toBe(false);
    expect(cfg.effect).toBe("fireflies");
    expect(cfg.seed).toBe(1337);
    expect(cfg.audioReactivity).toBe(0);
    expect(cfg.bgHeatWarp).toBe(false);
  });

  it("clamps all numeric values and sanitizes invalid effects/colors", () => {
    const cfg = normalizeParticlesConfig({
      enabled: true,
      effect: "not-a-real-effect" as never,
      seed: 999_999_999_999,
      count: 9999,
      speed: -5,
      size: 99,
      sizeVariance: 5,
      wind: -4,
      turbulence: -1,
      randomness: 2,
      opacity: 0,
      colorMode: "bogus" as never,
      color: "invalid",
      secondaryColor: "#abc",
      audioReactivity: 4,
      bgHeatWarp: true,
      bgHeatWarpStrength: 5,
    });

    expect(cfg.effect).toBe("fireflies");
    expect(cfg.seed).toBe(PARTICLE_SEED_MAX);
    expect(cfg.count).toBe(PARTICLE_COUNT_MAX);
    expect(cfg.speed).toBe(0.1);
    expect(cfg.size).toBe(3);
    expect(cfg.sizeVariance).toBe(1);
    expect(cfg.wind).toBe(-1);
    expect(cfg.turbulence).toBe(0);
    expect(cfg.randomness).toBe(1);
    expect(cfg.opacity).toBe(0.05);
    expect(cfg.colorMode).toBe("preset");
    expect(cfg.color).toBe("#ffe87c");
    expect(cfg.secondaryColor).toBe("#b8f55a");
    expect(cfg.gradientColors).toEqual(["#ffe87c", "#b8f55a", "#ffb703"]);
    expect(cfg.audioReactivity).toBe(1);
    // bgHeatWarp is stripped whenever effect is not super-heat
    expect(cfg.bgHeatWarp).toBe(false);
    expect(cfg.bgHeatWarpStrength).toBe(1);

    const lowCount = normalizeParticlesConfig({ count: 1 });
    expect(lowCount.count).toBe(PARTICLE_COUNT_MIN);
  });

  it("supports all 24 particle presets and migrates legacy dust and dual modes cleanly", () => {
    expect(PARTICLE_EFFECT_OPTIONS).toHaveLength(24);
    expect(normalizeParticlesConfig({ effect: "dust" as never }).effect).toBe("fireworks");

    const migratedDual = normalizeParticlesConfig({
      colorMode: "dual" as never,
      color: "#112233",
      secondaryColor: "#ff6600",
    });
    expect(migratedDual.colorMode).toBe("gradient");
    expect(migratedDual.gradientDirection).toBe("per-particle");
    expect(migratedDual.gradientColors).toEqual(["#112233", "#ff6600"]);

    const customGrad = normalizeParticlesConfig({
      colorMode: "gradient",
      gradientDirection: "horizontal",
      gradientColors: ["#ff0000", "#00ff00", "#0000ff", "#ffff00"],
    });
    expect(customGrad.colorMode).toBe("gradient");
    expect(customGrad.gradientDirection).toBe("horizontal");
    expect(customGrad.gradientColors).toEqual(["#ff0000", "#00ff00", "#0000ff", "#ffff00"]);
    const base = normalizeParticlesConfig({
      enabled: true,
      effect: "fireflies",
      seed: 424242,
      audioReactivity: 0.4,
    });

    for (const opt of PARTICLE_EFFECT_OPTIONS) {
      const next = applyParticleEffectDefaults(base, opt.id);
      expect(next.enabled).toBe(true);
      expect(next.seed).toBe(424242);
      expect(next.audioReactivity).toBe(0.4);
      expect(next.effect).toBe(opt.id);
      expect(next.colorMode).toBe("preset");
    }

    // Super Heat preserves bgHeatWarp, while switching away resets it to false
    const superHeat = normalizeParticlesConfig({
      enabled: true,
      effect: "super-heat",
      bgHeatWarp: true,
    });
    expect(superHeat.bgHeatWarp).toBe(true);
    expect(applyParticleEffectDefaults(superHeat, "snow").bgHeatWarp).toBe(false);
  });

  it("generates valid positive integer seeds", () => {
    const seeds = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const s = generateRandomParticleSeed();
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(PARTICLE_SEED_MAX);
      seeds.add(s);
    }
    expect(seeds.size).toBeGreaterThan(10);
  });

  it("detects particle edits in editor history equality checks", () => {
    const views = createInitialAspectViewsSnapshot();
    const base = { ...views["16:9"], customized: true };
    const toggledOn = { ...base, particles: { ...base.particles, enabled: true } };
    const reseeded = { ...toggledOn, particles: { ...toggledOn.particles, seed: 9999 } };

    expect(areAspectViewsEqual(base, base)).toBe(true);
    expect(areAspectViewsEqual(base, toggledOn)).toBe(false);
    expect(areAspectViewsEqual(toggledOn, reseeded)).toBe(false);
  });
});
