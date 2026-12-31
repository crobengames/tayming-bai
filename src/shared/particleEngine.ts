/**
 * Pure, stateless, deterministic particle simulation engine shared 1:1 between
 * live Canvas preview, browser WebCodecs MP4 export, and desktop FFmpeg MP4 export.
 *
 * Every particle's state at time `t` is evaluated analytically from `(seed, index, t)`,
 * ensuring frame-exact timeline scrubbing and identical output across all pipelines.
 */

import { parseHexRgb } from "./colorUtils.js";
import {
  normalizeParticlesConfig,
  PARTICLE_PRESET_PALETTES,
  type ParticleEffectType,
  type ParticlesConfig,
} from "./particleConfig.js";
import {
  createVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerFrame,
  type VisualizerTrackData,
} from "./visualizerEngine.js";

const TWO_PI = Math.PI * 2;

/** Seamless periodic loop duration (seconds) for the Super Heat background warp field. */
export const HEAT_WARP_LOOP_SEC = 4.0;

/**
 * Mulberry32 deterministic 32-bit PRNG returning uniform floats in [0, 1).
 */
export function createMulberry32(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hash helper combining a seed and an integer salt into a deterministic uint32.
 */
function mixSeed(seed: number, salt: number): number {
  let h = ((seed >>> 0) ^ Math.imul(salt >>> 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export interface ParticleDescriptor {
  /** Initial normalized horizontal anchor in [0, 1). */
  x0: number;
  /** Initial normalized vertical anchor in [0, 1). */
  y0: number;
  /** Depth parallax factor in [0.25, 1.0] (1 = foreground/close, 0.25 = distant). */
  depth: number;
  /** Random size factor in [-1, 1] modulated by `sizeVariance`. */
  sizeRand: number;
  /** Random speed/timing factor in [-1, 1] modulated by `randomness`. */
  speedRand: number;
  /** Random primary phase in [0, 2π). */
  phaseA: number;
  /** Random secondary phase in [0, 2π). */
  phaseB: number;
  /** Random sway/pulse frequency multiplier in [0.55, 1.55]. */
  freqA: number;
  /** Random secondary frequency multiplier in [0.45, 1.65]. */
  freqB: number;
  /** Random color mixing value in [0, 1). */
  colorMix: number;
  /** Random variant selector in [0, 1) (e.g. wisp vs spark, bokeh vs dust, glint vs star). */
  variant: number;
  /** Random signed spin direction/speed in [-1, 1]. */
  spinRate: number;
  /** Random 3D flip frequency in [0.6, 2.2]. */
  flipRate: number;
  /** Aspect ratio / elongation factor in [0.55, 1.45]. */
  aspect: number;
}

export type ParticleShapeKind =
  | "glow-orb"
  | "bokeh-orb"
  | "streak"
  | "leaf"
  | "confetti"
  | "star-glint"
  | "heat-wisp"
  | "bubble"
  | "fog-cloud";

export interface EvaluatedParticle {
  /** Normalized X coordinate (0..1 is visible stage, margin allowed outside). */
  x: number;
  /** Normalized Y coordinate (0..1 is visible stage, margin allowed outside). */
  y: number;
  /** Base radius in 1080p short-edge reference pixels. */
  radiusRefPx: number;
  /** Optional elongation/length in 1080p reference pixels (streaks, wisps, confetti, leaves). */
  lengthRefPx: number;
  /** Orientation angle in radians. */
  angle: number;
  /** Foreshortening factor in [-1, 1] for 3D leaf/confetti tumble. */
  flipScale: number;
  /** Softness factor in [0, 1] (0 = crisp, 1 = very soft halo). */
  softness: number;
  /** Final opacity in [0, 1] (includes global layer opacity & fade/pulse curves). */
  alpha: number;
  r: number;
  g: number;
  b: number;
  shape: ParticleShapeKind;
  additive: boolean;
}

interface DescriptorCacheEntry {
  key: string;
  descriptors: ParticleDescriptor[];
}

let lastDescriptorCache: DescriptorCacheEntry | null = null;

function effectSalt(effect: ParticleEffectType): number {
  switch (effect) {
    case "fireflies":
      return 101;
    case "embers":
      return 211;
    case "rain":
      return 307;
    case "snow":
      return 401;
    case "super-heat":
      return 503;
    case "leaves":
      return 607;
    case "bokeh":
      return 701;
    case "confetti":
      return 809;
    case "starfield":
      return 907;
    case "bubbles":
      return 1009;
    case "fireworks":
      return 1103;
    case "fog":
      return 1213;
  }
}

/** Deterministic float in [0, 1) from (seed, a, b) for O(1) per-cycle burst randomization. */
function hashUnit(seed: number, a: number, b: number): number {
  const h = mixSeed(mixSeed(seed, a + 1), b + 31);
  return h / 4294967296;
}

/**
 * Generates (and caches) a deterministic descriptor table for `(seed, effect, count)`.
 * Sorted back-to-front by `depth` so near particles naturally layer in front of far ones.
 */
export function buildParticleDescriptors(
  seed: number,
  effect: ParticleEffectType,
  count: number
): readonly ParticleDescriptor[] {
  const safeCount = Math.max(1, Math.min(400, Math.round(count)));
  const safeSeed = (Math.floor(seed) >>> 0);
  const key = `${safeSeed}|${effect}|${safeCount}`;
  if (lastDescriptorCache && lastDescriptorCache.key === key) {
    return lastDescriptorCache.descriptors;
  }

  const rand = createMulberry32(mixSeed(safeSeed, effectSalt(effect)));
  const descriptors: ParticleDescriptor[] = new Array(safeCount);

  for (let i = 0; i < safeCount; i++) {
    descriptors[i] = {
      x0: rand(),
      y0: rand(),
      depth: 0.25 + rand() * 0.75,
      sizeRand: rand() * 2 - 1,
      speedRand: rand() * 2 - 1,
      phaseA: rand() * TWO_PI,
      phaseB: rand() * TWO_PI,
      freqA: 0.55 + rand() * 1.0,
      freqB: 0.45 + rand() * 1.2,
      colorMix: rand(),
      variant: rand(),
      spinRate: (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.85),
      flipRate: 0.6 + rand() * 1.6,
      aspect: 0.55 + rand() * 0.9,
    };
  }

  descriptors.sort((a, b) => a.depth - b.depth);
  lastDescriptorCache = { key, descriptors };
  return descriptors;
}

function wrapRange(val: number, min: number, max: number): number {
  const span = max - min;
  if (span <= 0) return min;
  return ((((val - min) % span) + span) % span) + min;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function resolveParticleRgb(
  config: ParticlesConfig,
  paletteRgb: readonly [number, number, number][],
  primaryRgb: readonly [number, number, number],
  secondaryRgb: readonly [number, number, number],
  colorMix: number
): [number, number, number] {
  if (config.colorMode === "solid") {
    // Subtle deterministic luminance lift/dim (±10%) so solid mode stays lively
    const lift = 0.9 + colorMix * 0.2;
    return [
      Math.min(255, Math.round(primaryRgb[0] * lift)),
      Math.min(255, Math.round(primaryRgb[1] * lift)),
      Math.min(255, Math.round(primaryRgb[2] * lift)),
    ];
  }
  if (config.colorMode === "dual") {
    const t = clamp01(colorMix);
    return [
      Math.round(primaryRgb[0] + (secondaryRgb[0] - primaryRgb[0]) * t),
      Math.round(primaryRgb[1] + (secondaryRgb[1] - primaryRgb[1]) * t),
      Math.round(primaryRgb[2] + (secondaryRgb[2] - primaryRgb[2]) * t),
    ];
  }
  const idx = Math.min(paletteRgb.length - 1, Math.floor(colorMix * paletteRgb.length));
  return paletteRgb[idx];
}

const audioScratchFrame: VisualizerFrame = createVisualizerFrame();

/**
 * Samples a smooth normalized audio energy value in [0, 1] at `timeSec` from an existing
 * VisualizerTrackData, weighted toward low/mid frequencies for musical pulse response.
 */
export function sampleParticleAudioEnergy(
  track: VisualizerTrackData | null,
  timeSec: number,
  audioGain = 1
): number {
  if (!track || track.frameCount <= 0 || audioGain <= 0.001) return 0;
  sampleVisualizerFrameAtTime(track, timeSec, audioScratchFrame, audioGain);
  const bins = audioScratchFrame.bins;
  // Emphasize bass + lower-mid bins (0..13) for rhythmic beat response
  const bassCount = Math.min(14, bins.length);
  let weightedSum = 0;
  let weightTotal = 0;
  for (let i = 0; i < bassCount; i++) {
    const w = 1.6 - (i / bassCount) * 0.8;
    weightedSum += bins[i] * w;
    weightTotal += w;
  }
  const avg = weightTotal > 0 ? weightedSum / weightTotal : 0;
  return clamp01(Math.pow(avg, 0.85) * 1.15);
}

/**
 * Evaluates every active particle analytically for `(config, timeSec, audioEnergy)`.
 * Reuses an optional output array to minimize GC pressure during 30fps/60fps rendering.
 */
export function evaluateParticlesFrame(
  rawConfig: ParticlesConfig,
  timeSec: number,
  audioEnergy = 0,
  outBuffer?: EvaluatedParticle[]
): EvaluatedParticle[] {
  const config = normalizeParticlesConfig(rawConfig);
  const out = outBuffer ?? [];
  if (!config.enabled) {
    out.length = 0;
    return out;
  }

  const descriptors = buildParticleDescriptors(config.seed, config.effect, config.count);
  const count = descriptors.length;
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const safeEnergy = clamp01(audioEnergy) * config.audioReactivity;

  const paletteHex = PARTICLE_PRESET_PALETTES[config.effect];
  const paletteRgb = paletteHex.map((hex) => parseHexRgb(hex, "#ffffff"));
  const primaryRgb = parseHexRgb(config.color, "#ffffff");
  const secondaryRgb = parseHexRgb(config.secondaryColor, "#ffffff");

  const speedMult = config.speed;
  const sizeMult = config.size;
  const sizeVar = config.sizeVariance;
  const randSpread = config.randomness;
  const wind = config.wind;
  const turb = config.turbulence;
  const layerOpacity = config.opacity;

  // Audio reactivity gently boosts glow brightness, particle size, and shimmer
  const energySizeBoost = 1 + safeEnergy * 0.35;
  const energyAlphaBoost = 1 + safeEnergy * 0.45;
  const energyJitter = safeEnergy * 0.012;

  out.length = count;

  for (let i = 0; i < count; i++) {
    const d = descriptors[i];
    const sizeFactor = Math.max(0.25, 1 + d.sizeRand * sizeVar * 0.72) * sizeMult;
    const speedFactor = Math.max(0.2, 1 + d.speedRand * randSpread * 0.65) * speedMult;
    const timeOffset = d.speedRand * randSpread * 12;
    const t = safeTime + timeOffset;
    const [r, g, b] = resolveParticleRgb(config, paletteRgb, primaryRgb, secondaryRgb, d.colorMix);

    let x = d.x0;
    let y = d.y0;
    let radiusRefPx = 8;
    let lengthRefPx = 8;
    let angle = 0;
    let flipScale = 1;
    let softness = 0.7;
    let alpha = 0.8;
    let shape: ParticleShapeKind = "glow-orb";
    let additive = true;

    switch (config.effect) {
      case "fireflies": {
        const wanderX =
          Math.sin(t * 0.55 * speedFactor * d.freqA + d.phaseA) * (0.045 + turb * 0.11) +
          Math.cos(t * 0.27 * speedFactor * d.freqB + d.phaseB) * (0.02 + turb * 0.05);
        const wanderY =
          Math.cos(t * 0.48 * speedFactor * d.freqB + d.phaseB) * (0.035 + turb * 0.09) +
          Math.sin(t * 0.23 * speedFactor * d.freqA + d.phaseA) * (0.015 + turb * 0.04);
        const driftX = wind * 0.12 * speedFactor * d.depth * safeTime;
        const driftY = -0.014 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + wanderX + driftX, -0.06, 1.06);
        y = wrapRange(d.y0 + wanderY + driftY - energyJitter * d.depth, -0.06, 1.06);

        const pulse = 0.5 + 0.5 * Math.sin(t * (1.2 + d.freqA * 1.1) * Math.max(0.4, speedMult) + d.phaseA);
        const glowPulse = 0.14 + 0.86 * Math.pow(pulse, 1.7);
        radiusRefPx = (5 + d.depth * 11) * sizeFactor * energySizeBoost;
        lengthRefPx = radiusRefPx;
        softness = 0.88;
        alpha = clamp01((0.35 + d.depth * 0.65) * glowPulse * energyAlphaBoost * layerOpacity);
        shape = "glow-orb";
        additive = true;
        break;
      }

      case "embers": {
        const riseSpeed = (0.08 + d.depth * 0.14) * speedFactor;
        const yRaw = d.y0 - riseSpeed * safeTime;
        y = wrapRange(yRaw, -0.08, 1.08);
        // Progress from bottom (0) to top (1)
        const life = clamp01((1.08 - y) / 1.16);
        const curl =
          Math.sin(safeTime * (1.8 + d.freqA * 1.4) * speedFactor + d.phaseA + y * 5.0) *
          (0.015 + turb * 0.065) *
          d.depth;
        const driftX = (wind * 0.22 + (d.variant - 0.5) * 0.04 * randSpread) * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + curl + driftX, -0.06, 1.06);

        const flicker =
          0.55 + 0.45 * Math.sin(safeTime * (6.5 + d.freqB * 7.5) + d.phaseB);
        const edgeFade = Math.min(1, life * 4.5) * Math.pow(1 - life, 0.75);
        radiusRefPx = (2.6 + d.depth * 5.8) * sizeFactor * (0.65 + 0.45 * (1 - life)) * energySizeBoost;
        lengthRefPx = radiusRefPx * (1.2 + d.aspect * 0.5);
        angle = Math.atan2(-riseSpeed, wind * 0.22 + Math.cos(safeTime * 2 + d.phaseA) * 0.05);
        softness = 0.75;
        alpha = clamp01((0.4 + d.depth * 0.6) * flicker * edgeFade * energyAlphaBoost * layerOpacity);
        shape = "glow-orb";
        additive = true;
        break;
      }

      case "rain": {
        const fallSpeed = (0.55 + d.depth * 0.95) * speedFactor;
        const windSpeed = (wind * 0.42 + 0.03) * (0.6 + d.depth * 0.5) * speedFactor;
        const jitterX =
          turb > 0.01
            ? Math.sin(safeTime * 4.0 * d.freqA + d.phaseA) * turb * 0.012 * d.depth
            : 0;
        x = wrapRange(d.x0 + windSpeed * safeTime + jitterX, -0.12, 1.12);
        y = wrapRange(d.y0 + fallSpeed * safeTime, -0.14, 1.14);

        angle = Math.atan2(fallSpeed, windSpeed);
        radiusRefPx = (0.9 + d.depth * 1.45) * sizeFactor;
        lengthRefPx = (18 + d.depth * 42) * sizeFactor * (0.75 + 0.35 * Math.min(2, speedMult)) * (1 + safeEnergy * 0.25);
        softness = 0.2;
        alpha = clamp01((0.2 + d.depth * 0.62) * energyAlphaBoost * layerOpacity);
        shape = "streak";
        additive = false;
        break;
      }

      case "snow": {
        const fallSpeed = (0.045 + d.depth * 0.095) * speedFactor;
        const swayX =
          Math.sin(safeTime * (0.8 + d.freqA * 0.9) * Math.max(0.4, speedMult) + d.phaseA) *
          (0.012 + turb * 0.055) *
          (0.5 + d.depth * 0.6);
        const driftX = wind * 0.18 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.06, 1.06);
        y = wrapRange(d.y0 + fallSpeed * safeTime, -0.06, 1.06);

        radiusRefPx = (2.4 + d.depth * 7.8) * sizeFactor * energySizeBoost;
        lengthRefPx = radiusRefPx;
        softness = 0.48 + d.depth * 0.35;
        alpha = clamp01((0.32 + d.depth * 0.62) * energyAlphaBoost * layerOpacity);
        shape = "glow-orb";
        additive = false;
        break;
      }

      case "super-heat": {
        const isWisp = d.variant < 0.24;
        if (isWisp) {
          // Large rising radiant thermal shimmer plume
          const riseSpeed = (0.07 + d.depth * 0.1) * speedFactor;
          y = wrapRange(d.y0 - riseSpeed * safeTime, -0.22, 1.22);
          const life = clamp01((1.22 - y) / 1.44);
          const waveX =
            Math.sin(safeTime * (1.2 + d.freqA) * speedFactor + d.phaseA + y * 4.0) *
            (0.02 + turb * 0.06);
          x = wrapRange(d.x0 + waveX + wind * 0.12 * speedFactor * safeTime, -0.18, 1.18);

          const shimmer = 0.62 + 0.38 * Math.sin(safeTime * (3.2 + d.freqB * 2.5) + d.phaseB);
          const env = Math.sin(life * Math.PI);
          radiusRefPx = (32 + d.depth * 56) * sizeFactor * (1 + safeEnergy * 0.28);
          lengthRefPx = radiusRefPx * (1.6 + d.aspect * 0.7);
          angle = Math.atan2(-1, wind * 0.2 + Math.cos(safeTime * 2.2 + d.phaseA) * 0.15);
          softness = 0.96;
          alpha = clamp01(0.16 * env * shimmer * energyAlphaBoost * layerOpacity);
          shape = "heat-wisp";
          additive = true;
        } else {
          // Rapid scorching sparks / updraft embers
          const riseSpeed = (0.14 + d.depth * 0.24) * speedFactor;
          y = wrapRange(d.y0 - riseSpeed * safeTime, -0.08, 1.08);
          const life = clamp01((1.08 - y) / 1.16);
          const curl =
            Math.sin(safeTime * (2.6 + d.freqA * 2.2) * speedFactor + d.phaseA + y * 7.5) *
            (0.018 + turb * 0.075) *
            d.depth;
          x = wrapRange(d.x0 + curl + wind * 0.26 * speedFactor * d.depth * safeTime, -0.06, 1.06);

          const flicker = 0.45 + 0.55 * Math.sin(safeTime * (9 + d.freqB * 9) + d.phaseB);
          const edgeFade = Math.min(1, life * 5.0) * Math.pow(1 - life, 0.55);
          radiusRefPx = (2.8 + d.depth * 6.8) * sizeFactor * energySizeBoost;
          lengthRefPx = radiusRefPx * 1.4;
          softness = 0.78;
          alpha = clamp01((0.48 + d.depth * 0.52) * flicker * edgeFade * energyAlphaBoost * layerOpacity);
          shape = "glow-orb";
          additive = true;
        }
        break;
      }

      case "leaves": {
        const fallSpeed = (0.055 + d.depth * 0.095) * speedFactor;
        const swayFreq = (0.9 + d.freqA * 0.8) * Math.max(0.4, speedMult);
        const swayPhase = safeTime * swayFreq + d.phaseA;
        const swayX =
          Math.sin(swayPhase) * (0.03 + turb * 0.09) * (0.55 + d.depth * 0.5) +
          Math.sin(swayPhase * 2.1 + d.phaseB) * (0.008 + turb * 0.02);
        const bobY = Math.cos(swayPhase * 2.0) * 0.008 * turb;
        const driftX = wind * 0.24 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.1, 1.1);
        y = wrapRange(d.y0 + fallSpeed * safeTime + bobY, -0.1, 1.1);

        angle = d.phaseB + Math.sin(swayPhase) * 0.9 + safeTime * d.spinRate * 0.65 * speedFactor;
        flipScale = Math.cos(safeTime * d.flipRate * Math.max(0.45, speedMult) + d.phaseA);
        radiusRefPx = (7.5 + d.depth * 11.5) * sizeFactor * (1 + safeEnergy * 0.16);
        lengthRefPx = radiusRefPx * (1.75 + d.aspect * 0.45);
        softness = 0.15;
        alpha = clamp01((0.55 + d.depth * 0.42) * layerOpacity);
        shape = "leaf";
        additive = false;
        break;
      }

      case "bokeh": {
        const isMote = d.variant > 0.72;
        const driftY = -(0.012 + d.depth * 0.026) * speedFactor * safeTime;
        const driftX = wind * 0.08 * speedFactor * d.depth * safeTime;
        const wanderX =
          Math.sin(t * 0.35 * speedFactor * d.freqA + d.phaseA) * (0.02 + turb * 0.07);
        const wanderY =
          Math.cos(t * 0.29 * speedFactor * d.freqB + d.phaseB) * (0.015 + turb * 0.05);
        x = wrapRange(d.x0 + wanderX + driftX, -0.14, 1.14);
        y = wrapRange(d.y0 + wanderY + driftY, -0.14, 1.14);

        const breathe = 0.7 + 0.3 * Math.sin(t * (0.7 + d.freqA * 0.6) + d.phaseA);
        if (isMote) {
          radiusRefPx = (2.2 + d.depth * 4.5) * sizeFactor * energySizeBoost;
          lengthRefPx = radiusRefPx;
          softness = 0.8;
          alpha = clamp01((0.28 + d.depth * 0.42) * breathe * energyAlphaBoost * layerOpacity);
          shape = "glow-orb";
        } else {
          radiusRefPx = (14 + d.depth * 34) * sizeFactor * (1 + safeEnergy * 0.22);
          lengthRefPx = radiusRefPx;
          softness = 0.35;
          alpha = clamp01((0.12 + (1 - d.depth * 0.35) * 0.24) * breathe * energyAlphaBoost * layerOpacity);
          shape = "bokeh-orb";
        }
        additive = true;
        break;
      }

      case "confetti": {
        const fallSpeed = (0.09 + d.depth * 0.14) * speedFactor;
        const swayFreq = (1.4 + d.freqA * 1.2) * Math.max(0.45, speedMult);
        const swayX =
          Math.sin(safeTime * swayFreq + d.phaseA) * (0.02 + turb * 0.06) * (0.5 + d.depth * 0.5);
        const driftX = wind * 0.22 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.08, 1.08);
        y = wrapRange(d.y0 + fallSpeed * safeTime, -0.08, 1.08);

        angle = d.phaseB + safeTime * d.spinRate * 2.2 * speedFactor;
        flipScale = Math.cos(safeTime * d.flipRate * 2.4 * Math.max(0.45, speedMult) + d.phaseA);
        radiusRefPx = (4.2 + d.depth * 5.2) * sizeFactor * (1 + safeEnergy * 0.15);
        lengthRefPx = radiusRefPx * (1.7 + d.aspect * 0.7);
        softness = 0.1;
        alpha = clamp01((0.62 + d.depth * 0.36) * layerOpacity);
        shape = "confetti";
        additive = false;
        break;
      }

      case "starfield": {
        const isShooting = d.variant > 0.95;
        if (isShooting) {
          // Periodic diagonal shooting star (briefly active within a ~6.5s cycle)
          const cycle = 5.5 + d.freqA * 3.5;
          const local = ((safeTime * Math.max(0.35, speedMult) + d.phaseA * 1.5) % cycle) / cycle;
          const activeWindow = 0.14;
          if (local < activeWindow) {
            const prog = local / activeWindow;
            const dirX = wind < -0.15 ? -1 : 1;
            x = d.x0 + dirX * prog * 0.38;
            y = d.y0 * 0.65 + prog * 0.24;
            angle = Math.atan2(0.24, dirX * 0.38);
            radiusRefPx = (1.5 + d.depth * 1.5) * sizeFactor;
            lengthRefPx = (36 + d.depth * 58) * sizeFactor * Math.sin(prog * Math.PI);
            softness = 0.35;
            alpha = clamp01(Math.sin(prog * Math.PI) * 0.92 * energyAlphaBoost * layerOpacity);
            shape = "streak";
            additive = true;
          } else {
            alpha = 0;
            shape = "glow-orb";
          }
        } else {
          const driftX = (wind * 0.04 + 0.008) * speedFactor * d.depth * safeTime;
          const driftY = -0.004 * speedFactor * d.depth * safeTime;
          const wobble =
            turb > 0.01
              ? Math.sin(t * 0.6 * d.freqA + d.phaseA) * turb * 0.012 * d.depth
              : 0;
          x = wrapRange(d.x0 + driftX + wobble, -0.04, 1.04);
          y = wrapRange(d.y0 + driftY, -0.04, 1.04);

          const twinkle =
            0.35 +
            0.65 *
              Math.pow(
                0.5 + 0.5 * Math.sin(safeTime * (1.8 + d.freqB * 2.6) * Math.max(0.4, speedMult) + d.phaseB),
                2.0
              );
          const isGlint = d.variant > 0.76;
          radiusRefPx = (isGlint ? 3.2 + d.depth * 4.5 : 1.8 + d.depth * 3.4) * sizeFactor * energySizeBoost;
          lengthRefPx = radiusRefPx * (isGlint ? 2.6 : 1.0);
          softness = isGlint ? 0.5 : 0.72;
          alpha = clamp01((0.35 + d.depth * 0.65) * twinkle * energyAlphaBoost * layerOpacity);
          shape = isGlint ? "star-glint" : "glow-orb";
          additive = true;
        }
        break;
      }

      case "bubbles": {
        const riseSpeed = (0.042 + d.depth * 0.075) * speedFactor;
        const wobbleFreq = (0.75 + d.freqA * 0.85) * Math.max(0.4, speedMult);
        const wobbleX =
          Math.sin(safeTime * wobbleFreq + d.phaseA) * (0.015 + turb * 0.055) * (0.5 + d.depth * 0.5) +
          Math.cos(safeTime * wobbleFreq * 0.5 + d.phaseB) * (0.006 + turb * 0.018);
        const driftX = wind * 0.16 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + wobbleX + driftX, -0.1, 1.1);
        y = wrapRange(d.y0 - riseSpeed * safeTime, -0.12, 1.12);

        // Gentle buoyant fade-in near bottom and pop/fade near top
        const life = clamp01((1.12 - y) / 1.24);
        const env = Math.min(1, life * 6.0) * Math.min(1, (1 - life) * 7.0);
        // Subtle organic bubble wobble angle for specular shimmer
        angle = d.phaseB + Math.sin(safeTime * (1.2 + d.freqB) + d.phaseA) * 0.25;
        radiusRefPx = (10 + d.depth * 24) * sizeFactor * (1 + safeEnergy * 0.22);
        lengthRefPx = radiusRefPx;
        softness = 0.22;
        alpha = clamp01((0.42 + d.depth * 0.48) * env * energyAlphaBoost * layerOpacity);
        shape = "bubble";
        additive = false;
        break;
      }

      case "fireworks": {
        // Group particles into deterministic repeating sky firework bursts (16 sparks per shell).
        // Each cycle generates a fresh seeded detonation point and color while staying 100% stateless.
        const SPARKS_PER_BURST = 16;
        const burstSlot = (i / SPARKS_PER_BURST) | 0;
        const sparkIdx = i - burstSlot * SPARKS_PER_BURST;

        const baseCycle = (2.7 + hashUnit(config.seed, burstSlot, 1) * 1.9) / Math.max(0.25, speedMult);
        const slotPhase = hashUnit(config.seed, burstSlot, 2) * baseCycle;
        const shifted = safeTime + slotPhase;
        const cycleNum = Math.floor(shifted / baseCycle);
        const local = (shifted - cycleNum * baseCycle) / baseCycle; // [0, 1)

        const cycleKey = burstSlot * 997 + cycleNum * 131;
        const burstX = 0.14 + hashUnit(config.seed, cycleKey, 3) * 0.72;
        const burstY = 0.14 + hashUnit(config.seed, cycleKey, 4) * 0.44;
        const burstScale = (0.72 + hashUnit(config.seed, cycleKey, 5) * 0.56) * (0.78 + 0.38 * sizeMult);
        const burstColorMix = hashUnit(config.seed, cycleKey, 6);

        // Resolve burst color (in preset mode all sparks of a shell share a harmonious color + warm gold core)
        const [br, bg, bb] = resolveParticleRgb(
          config,
          paletteRgb,
          primaryRgb,
          secondaryRgb,
          config.colorMode === "preset" ? burstColorMix : d.colorMix
        );

        const launchFrac = 0.2;
        if (local < launchFrac) {
          // Rising rocket trail (only spark 0 renders during ascent; others skipped in O(1))
          if (sparkIdx === 0) {
            const p = local / launchFrac;
            const eased = 1 - Math.pow(1 - p, 1.8);
            const launchStartX = burstX - wind * 0.08 + (hashUnit(config.seed, cycleKey, 7) - 0.5) * 0.08;
            x = launchStartX + (burstX - launchStartX) * eased;
            y = 1.04 + (burstY - 1.04) * eased;
            const vx = (burstX - launchStartX) * 1.8 * Math.pow(1 - p, 0.8);
            const vy = (burstY - 1.04) * 1.8 * Math.pow(1 - p, 0.8);
            angle = Math.atan2(vy, vx);
            radiusRefPx = 2.4 * sizeMult;
            lengthRefPx = (24 + 26 * (1 - p)) * sizeMult;
            softness = 0.45;
            alpha = clamp01(Math.sin(p * Math.PI) * 0.92 * layerOpacity);
            shape = "streak";
            additive = true;
            // Warm white-gold rocket tail
            const existingRocket = out[i];
            if (existingRocket) {
              existingRocket.x = x;
              existingRocket.y = y;
              existingRocket.radiusRefPx = radiusRefPx;
              existingRocket.lengthRefPx = lengthRefPx;
              existingRocket.angle = angle;
              existingRocket.flipScale = 1;
              existingRocket.softness = softness;
              existingRocket.alpha = alpha;
              existingRocket.r = 255;
              existingRocket.g = 232;
              existingRocket.b = 170;
              existingRocket.shape = shape;
              existingRocket.additive = true;
            } else {
              out[i] = {
                x,
                y,
                radiusRefPx,
                lengthRefPx,
                angle,
                flipScale: 1,
                softness,
                alpha,
                r: 255,
                g: 232,
                b: 170,
                shape,
                additive: true,
              };
            }
            continue;
          } else {
            alpha = 0;
            shape = "glow-orb";
          }
        } else {
          // Detonation & gravity-cascading spark trails
          const age = (local - launchFrac) / (1 - launchFrac); // [0, 1)
          if (sparkIdx === 0) {
            // Brief radiant flash at burst center
            if (age < 0.22) {
              const fp = age / 0.22;
              x = burstX;
              y = burstY;
              radiusRefPx = (18 + fp * 54) * burstScale * energySizeBoost;
              lengthRefPx = radiusRefPx;
              softness = 0.9;
              alpha = clamp01(Math.pow(1 - fp, 1.8) * 0.85 * energyAlphaBoost * layerOpacity);
              shape = "glow-orb";
              additive = true;
            } else {
              alpha = 0;
              shape = "glow-orb";
            }
          } else {
            // Spherical 3D-projected burst angles with user-tunable randomness spread
            const baseTheta = ((sparkIdx - 1) / (SPARKS_PER_BURST - 1)) * TWO_PI;
            const jitterTheta = (d.phaseA - Math.PI) * 0.28 * randSpread;
            const theta = baseTheta + jitterTheta;
            // Projected 3D sphere radial speed (gives depth instead of a flat hollow ring)
            const shellSpeed =
              (0.11 + (0.35 + 0.65 * d.depth) * (0.14 + 0.08 * randSpread * (d.speedRand * 0.5 + 0.5))) *
              burstScale *
              (1 + safeEnergy * 0.24);

            // Analytical air-drag displacement + gravity parabola
            const dragK = 2.85;
            const expDrag = Math.exp(-age * dragK);
            const dragTravel = (1 - expDrag) / dragK;
            const dragVel = expDrag;

            const dirX = Math.cos(theta);
            const dirY = Math.sin(theta);
            const gravity = 0.22 * (0.75 + 0.5 * d.depth);
            const curlX =
              turb > 0.01
                ? Math.sin(age * 10.0 * d.freqA + d.phaseB) * turb * 0.016 * age
                : 0;

            x = burstX + dirX * shellSpeed * dragTravel + wind * 0.14 * age * age + curlX;
            y = burstY + dirY * shellSpeed * dragTravel + gravity * age * age;

            // Instantaneous velocity for oriented spark streak
            const vx = dirX * shellSpeed * dragVel + wind * 0.28 * age;
            const vy = dirY * shellSpeed * dragVel + 2 * gravity * age;
            const speedMag = Math.hypot(vx, vy);
            angle = Math.atan2(vy, vx);

            const glitter =
              age > 0.45
                ? 0.45 + 0.55 * Math.sin(safeTime * (14 + d.freqB * 12) + d.phaseB)
                : 1.0;
            const fadeOut = Math.pow(1 - age, 1.35);
            const sparkRad = (1.6 + d.depth * 2.5) * sizeFactor * energySizeBoost;
            const streakLen = Math.min(54, speedMag * 125) * sizeMult;

            alpha = clamp01(fadeOut * glitter * (0.55 + d.depth * 0.45) * energyAlphaBoost * layerOpacity);
            if (streakLen > sparkRad * 2.6 && age < 0.72) {
              radiusRefPx = sparkRad * 0.8;
              lengthRefPx = streakLen;
              softness = 0.35;
              shape = "streak";
            } else {
              radiusRefPx = sparkRad * 1.45;
              lengthRefPx = radiusRefPx;
              softness = 0.8;
              shape = "glow-orb";
            }
            additive = true;
          }
        }

        // Write burst-colored particle directly so preset-mode shells keep cohesive colors
        const existingFw = out[i];
        if (existingFw) {
          existingFw.x = x;
          existingFw.y = y;
          existingFw.radiusRefPx = radiusRefPx;
          existingFw.lengthRefPx = lengthRefPx;
          existingFw.angle = angle;
          existingFw.flipScale = 1;
          existingFw.softness = softness;
          existingFw.alpha = alpha;
          existingFw.r = br;
          existingFw.g = bg;
          existingFw.b = bb;
          existingFw.shape = shape;
          existingFw.additive = additive;
        } else {
          out[i] = {
            x,
            y,
            radiusRefPx,
            lengthRefPx,
            angle,
            flipScale: 1,
            softness,
            alpha,
            r: br,
            g: bg,
            b: bb,
            shape,
            additive,
          };
        }
        continue;
      }

      case "fog": {
        // Layered drifting atmospheric fog banks & rolling mist clouds
        const dirWind = Math.abs(wind) > 0.02 ? wind : 0.15;
        const driftX = dirWind * (0.055 + d.depth * 0.09) * speedFactor * safeTime;
        const rollY =
          Math.sin(t * 0.22 * speedFactor * d.freqA + d.phaseA) * (0.015 + turb * 0.055) * d.depth;
        x = wrapRange(d.x0 + driftX, -0.35, 1.35);
        // Bias fog gently toward the lower & mid portions of the frame while still allowing upper haze
        const baseY = 0.22 + d.y0 * 0.86;
        y = wrapRange(baseY + rollY, -0.15, 1.18);

        const breathe =
          0.72 + 0.28 * Math.sin(t * (0.35 + d.freqB * 0.4) * Math.max(0.3, speedMult) + d.phaseB);
        // Wide horizontal wispy cloud puffs
        radiusRefPx = (78 + d.depth * 115) * sizeFactor * (1 + safeEnergy * 0.18);
        lengthRefPx = radiusRefPx * (1.75 + d.aspect * 0.65);
        angle = Math.sin(t * 0.15 * d.freqA + d.phaseA) * 0.14 * (0.4 + turb);
        softness = 0.96;
        alpha = clamp01((0.12 + (1 - d.depth * 0.3) * 0.16) * breathe * energyAlphaBoost * layerOpacity);
        shape = "fog-cloud";
        additive = false;
        break;
      }
    }

    const existing = out[i];
    if (existing) {
      existing.x = x;
      existing.y = y;
      existing.radiusRefPx = radiusRefPx;
      existing.lengthRefPx = lengthRefPx;
      existing.angle = angle;
      existing.flipScale = flipScale;
      existing.softness = softness;
      existing.alpha = alpha;
      existing.r = r;
      existing.g = g;
      existing.b = b;
      existing.shape = shape;
      existing.additive = additive;
    } else {
      out[i] = {
        x,
        y,
        radiusRefPx,
        lengthRefPx,
        angle,
        flipScale,
        softness,
        alpha,
        r,
        g,
        b,
        shape,
        additive,
      };
    }
  }

  return out;
}

/**
 * Computes a deterministic, seamlessly 4-second periodic rising heat-haze displacement
 * vector `(dxNorm, dyNorm)` in normalized frame units for Super Heat's optional background warp.
 * Shared identically between Canvas2D preview/web-export and FFmpeg's `displace` map generator.
 */
export function computeHeatWarpOffset(
  normX: number,
  normY: number,
  timeSec: number,
  seed: number,
  strength: number
): { dxNorm: number; dyNorm: number } {
  const safeStrength = clamp01(strength);
  if (safeStrength <= 0.001) {
    return { dxNorm: 0, dyNorm: 0 };
  }

  const phase1 = ((mixSeed(seed, 17) & 0xffff) / 65536) * TWO_PI;
  const phase2 = ((mixSeed(seed, 43) & 0xffff) / 65536) * TWO_PI;
  const phase3 = ((mixSeed(seed, 89) & 0xffff) / 65536) * TWO_PI;

  // Angular frequencies locked to integer multiples of 2π / HEAT_WARP_LOOP_SEC for seamless looping
  const baseOmega = TWO_PI / HEAT_WARP_LOOP_SEC;
  const t1 = timeSec * baseOmega * 2.0; // 2 cycles per 4s
  const t2 = timeSec * baseOmega * 3.0; // 3 cycles per 4s
  const t3 = timeSec * baseOmega * 5.0; // 5 cycles per 4s

  // Heat rises stronger from the lower/mid part of the frame and softens gently at the very top
  const verticalWeight = 0.45 + 0.55 * clamp01(normY * 1.15);
  // Subtle edge taper keeps borders clean without hard clamp smearing
  const edgeX = Math.sin(clamp01(normX) * Math.PI);
  const edgeY = Math.sin(clamp01(normY) * Math.PI);
  const envelope = verticalWeight * (0.25 + 0.75 * Math.pow(edgeX * edgeY, 0.35));

  const waveX =
    Math.sin(normY * 15.0 + t1 + normX * 4.5 + phase1) * 0.52 +
    Math.sin(normY * 29.0 + t2 - normX * 9.0 + phase2) * 0.32 +
    Math.cos(normY * 46.0 + t3 + normX * 13.0 + phase3) * 0.16;

  const waveY =
    Math.cos(normY * 12.0 + t1 - normX * 6.0 + phase2) * 0.55 +
    Math.sin(normY * 24.0 + t2 + normX * 11.0 + phase3) * 0.3 +
    Math.cos(normY * 38.0 + t3 - normX * 7.0 + phase1) * 0.15;

  const ampX = 0.011 * safeStrength * envelope;
  const ampY = 0.0055 * safeStrength * envelope;

  return {
    dxNorm: waveX * ampX,
    dyNorm: waveY * ampY,
  };
}
