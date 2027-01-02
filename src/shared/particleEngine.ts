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
  sampleVisualizerBassEnergy,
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
  | "fog-cloud"
  | "heart"
  | "petal"
  | "feather"
  | "music-note"
  | "light-ray"
  | "lightning"
  | "matrix-glyph"
  | "butterfly";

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
  /** Foreshortening factor in [-1, 1] for 3D leaf/confetti/petal/butterfly tumble. */
  flipScale: number;
  /** Softness factor in [0, 1] (0 = crisp, 1 = very soft halo). */
  softness: number;
  /** Final opacity in [0, 1] (includes global layer opacity & fade/pulse curves). */
  alpha: number;
  /** Optional deterministic shape sub-variant / seed (note type, matrix glyph bits, bolt seed). */
  variantCode: number;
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
    case "hearts":
      return 1301;
    case "petals":
      return 1409;
    case "feathers":
      return 1511;
    case "notes":
      return 1601;
    case "light-rays":
      return 1709;
    case "sparkles":
      return 1801;
    case "smoke":
      return 1907;
    case "film-grain":
      return 2003;
    case "lightning":
      return 2111;
    case "warp":
      return 2203;
    case "matrix":
      return 2309;
    case "butterflies":
      return 2411;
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

interface CachedParticleColors {
  key: string;
  paletteRgb: [number, number, number][];
  primaryRgb: [number, number, number];
  gradientRgb: [number, number, number][];
}

let cachedParticleColors: CachedParticleColors | null = null;

function getCachedParticleColors(config: ParticlesConfig): CachedParticleColors {
  const gradKey = config.gradientColors.join(",");
  const key = `${config.effect}|${config.color}|${gradKey}`;
  if (cachedParticleColors && cachedParticleColors.key === key) {
    return cachedParticleColors;
  }
  const paletteHex = PARTICLE_PRESET_PALETTES[config.effect];
  const entry: CachedParticleColors = {
    key,
    paletteRgb: paletteHex.map((hex) => parseHexRgb(hex, "#ffffff")),
    primaryRgb: parseHexRgb(config.color, "#ffffff"),
    gradientRgb: config.gradientColors.map((hex) => parseHexRgb(hex, "#ffffff")),
  };
  cachedParticleColors = entry;
  return entry;
}

function writeParticleRgb(
  target: EvaluatedParticle,
  config: ParticlesConfig,
  paletteRgb: readonly [number, number, number][],
  primaryRgb: readonly [number, number, number],
  gradientRgb: readonly [number, number, number][],
  colorMix: number,
  x: number,
  y: number
): void {
  if (config.colorMode === "solid") {
    const lift = 0.9 + colorMix * 0.2;
    target.r = Math.min(255, Math.round(primaryRgb[0] * lift));
    target.g = Math.min(255, Math.round(primaryRgb[1] * lift));
    target.b = Math.min(255, Math.round(primaryRgb[2] * lift));
    return;
  }
  if (config.colorMode === "gradient") {
    const t =
      config.gradientDirection === "horizontal"
        ? x
        : config.gradientDirection === "vertical"
          ? y
          : colorMix;
    const len = gradientRgb.length;
    if (len === 0) {
      target.r = 255;
      target.g = 255;
      target.b = 255;
      return;
    }
    if (len === 1) {
      target.r = gradientRgb[0][0];
      target.g = gradientRgb[0][1];
      target.b = gradientRgb[0][2];
      return;
    }
    const clamped = clamp01(t);
    const scaled = clamped * (len - 1);
    const idx = Math.min(len - 2, Math.floor(scaled));
    const frac = scaled - idx;
    const a = gradientRgb[idx];
    const b = gradientRgb[idx + 1];
    target.r = Math.round(a[0] + (b[0] - a[0]) * frac);
    target.g = Math.round(a[1] + (b[1] - a[1]) * frac);
    target.b = Math.round(a[2] + (b[2] - a[2]) * frac);
    return;
  }
  const idx = Math.min(paletteRgb.length - 1, Math.floor(colorMix * paletteRgb.length));
  const c = paletteRgb[idx];
  target.r = c[0];
  target.g = c[1];
  target.b = c[2];
}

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
  const avg = sampleVisualizerBassEnergy(track, timeSec, audioGain);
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

  const { paletteRgb, primaryRgb, gradientRgb } = getCachedParticleColors(config);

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

    let x = d.x0;
    let y = d.y0;
    let radiusRefPx = 8;
    let lengthRefPx = 8;
    let angle = 0;
    let flipScale = 1;
    let softness = 0.7;
    let alpha = 0.8;
    let variantCode = 0;
    let colorMixOverride: number | null = null;
    let rgbOverride: [number, number, number] | null = null;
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
        if (config.colorMode === "preset") {
          colorMixOverride = burstColorMix;
        }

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
            if (config.colorMode === "preset") {
              rgbOverride = [255, 232, 170];
            }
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
            const shellSpeed =
              (0.11 + (0.35 + 0.65 * d.depth) * (0.14 + 0.08 * randSpread * (d.speedRand * 0.5 + 0.5))) *
              burstScale *
              (1 + safeEnergy * 0.24);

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
        break;
      }

      case "fog": {
        // Layered drifting atmospheric fog banks & rolling mist clouds
        const dirWind = Math.abs(wind) > 0.02 ? wind : 0.15;
        const driftX = dirWind * (0.055 + d.depth * 0.09) * speedFactor * safeTime;
        const rollY =
          Math.sin(t * 0.22 * speedFactor * d.freqA + d.phaseA) * (0.015 + turb * 0.055) * d.depth;
        x = wrapRange(d.x0 + driftX, -0.35, 1.35);
        const baseY = 0.22 + d.y0 * 0.86;
        y = wrapRange(baseY + rollY, -0.15, 1.18);

        const breathe =
          0.72 + 0.28 * Math.sin(t * (0.35 + d.freqB * 0.4) * Math.max(0.3, speedMult) + d.phaseB);
        radiusRefPx = (78 + d.depth * 115) * sizeFactor * (1 + safeEnergy * 0.18);
        lengthRefPx = radiusRefPx * (1.75 + d.aspect * 0.65);
        angle = Math.sin(t * 0.15 * d.freqA + d.phaseA) * 0.14 * (0.4 + turb);
        softness = 0.96;
        alpha = clamp01((0.12 + (1 - d.depth * 0.3) * 0.16) * breathe * energyAlphaBoost * layerOpacity);
        shape = "fog-cloud";
        additive = false;
        break;
      }

      case "hearts": {
        const riseSpeed = (0.045 + d.depth * 0.075) * speedFactor;
        const swayFreq = (0.8 + d.freqA * 0.8) * Math.max(0.4, speedMult);
        const swayX =
          Math.sin(safeTime * swayFreq + d.phaseA) * (0.016 + turb * 0.055) * (0.5 + d.depth * 0.5);
        const driftX = wind * 0.16 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.08, 1.08);
        y = wrapRange(d.y0 - riseSpeed * safeTime, -0.1, 1.1);

        const life = clamp01((1.1 - y) / 1.2);
        const env = Math.min(1, life * 5.0) * Math.min(1, (1 - life) * 5.0);
        const heartbeat = 1 + Math.pow(0.5 + 0.5 * Math.sin(safeTime * 2.2 * d.freqB + d.phaseB), 4) * 0.12;
        angle = Math.sin(safeTime * swayFreq + d.phaseA) * 0.28;
        radiusRefPx = (8 + d.depth * 14) * sizeFactor * heartbeat * (1 + safeEnergy * 0.28);
        lengthRefPx = radiusRefPx;
        softness = 0.18;
        alpha = clamp01((0.48 + d.depth * 0.48) * env * energyAlphaBoost * layerOpacity);
        shape = "heart";
        additive = false;
        break;
      }

      case "petals": {
        const fallSpeed = (0.042 + d.depth * 0.08) * speedFactor;
        const swayFreq = (0.95 + d.freqA * 0.85) * Math.max(0.4, speedMult);
        const swayPhase = safeTime * swayFreq + d.phaseA;
        const swayX =
          Math.sin(swayPhase) * (0.032 + turb * 0.088) * (0.55 + d.depth * 0.5) +
          Math.cos(swayPhase * 1.9 + d.phaseB) * (0.008 + turb * 0.02);
        const bobY = Math.cos(swayPhase * 2.0) * 0.009 * turb;
        const driftX = wind * 0.24 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.1, 1.1);
        y = wrapRange(d.y0 + fallSpeed * safeTime + bobY, -0.1, 1.1);

        angle = d.phaseB + Math.sin(swayPhase) * 0.95 + safeTime * d.spinRate * 0.75 * speedFactor;
        flipScale = Math.cos(safeTime * d.flipRate * 1.15 * Math.max(0.45, speedMult) + d.phaseA);
        radiusRefPx = (6.5 + d.depth * 9.5) * sizeFactor * (1 + safeEnergy * 0.16);
        lengthRefPx = radiusRefPx * (1.35 + d.aspect * 0.35);
        softness = 0.15;
        alpha = clamp01((0.52 + d.depth * 0.44) * layerOpacity);
        shape = "petal";
        additive = false;
        break;
      }

      case "feathers": {
        const fallSpeed = (0.026 + d.depth * 0.048) * speedFactor;
        const swayFreq = (0.65 + d.freqA * 0.55) * Math.max(0.35, speedMult);
        const swayPhase = safeTime * swayFreq + d.phaseA;
        // Wide graceful pendulum arc with gentle upward float at arc peaks
        const swayX = Math.sin(swayPhase) * (0.055 + turb * 0.115) * (0.55 + d.depth * 0.45);
        const bobY = -Math.abs(Math.sin(swayPhase)) * (0.012 + turb * 0.024);
        const driftX = wind * 0.18 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.12, 1.12);
        y = wrapRange(d.y0 + fallSpeed * safeTime + bobY, -0.12, 1.12);

        angle = Math.cos(swayPhase) * 0.75 + (d.variant - 0.5) * 0.4;
        flipScale = 0.45 + 0.55 * Math.cos(swayPhase * 0.8 + d.phaseB);
        radiusRefPx = (8 + d.depth * 11) * sizeFactor * (1 + safeEnergy * 0.14);
        lengthRefPx = radiusRefPx * (2.6 + d.aspect * 0.6);
        softness = 0.2;
        alpha = clamp01((0.46 + d.depth * 0.48) * layerOpacity);
        shape = "feather";
        additive = false;
        break;
      }

      case "notes": {
        const riseSpeed = (0.048 + d.depth * 0.075) * speedFactor;
        const swayFreq = (1.1 + d.freqA * 0.9) * Math.max(0.4, speedMult);
        const swayX =
          Math.sin(safeTime * swayFreq + d.phaseA) * (0.018 + turb * 0.055) * (0.5 + d.depth * 0.5);
        const driftX = wind * 0.16 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + swayX + driftX, -0.08, 1.08);
        y = wrapRange(d.y0 - riseSpeed * safeTime, -0.1, 1.1);

        const life = clamp01((1.1 - y) / 1.2);
        const env = Math.min(1, life * 5.0) * Math.min(1, (1 - life) * 5.0);
        angle = Math.sin(safeTime * swayFreq + d.phaseB) * 0.26;
        radiusRefPx = (9 + d.depth * 13) * sizeFactor * (1 + safeEnergy * 0.34);
        lengthRefPx = radiusRefPx;
        variantCode = d.variant > 0.48 ? 1 : 0; // 0 = single ♪, 1 = beamed ♫
        softness = 0.12;
        alpha = clamp01((0.48 + d.depth * 0.48) * env * energyAlphaBoost * layerOpacity);
        shape = "music-note";
        additive = false;
        break;
      }

      case "light-rays": {
        const driftX = (wind * 0.06 + 0.014) * speedFactor * d.depth * safeTime;
        const sway =
          Math.sin(t * (0.28 + d.freqA * 0.25) * Math.max(0.35, speedMult) + d.phaseA) *
          (0.03 + turb * 0.08);
        x = wrapRange(d.x0 + driftX + sway, -0.25, 1.25);
        y = 0.36 + (d.y0 - 0.5) * 0.28;

        const breathe =
          0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(t * (0.42 + d.freqB * 0.45) + d.phaseB), 1.4);
        // Diagonal sunbeam / stage spotlight angle (~65° downward-right, tilted by wind)
        angle = 1.12 - wind * 0.28 + Math.sin(t * 0.18 + d.phaseA) * 0.08 * (0.4 + turb);
        radiusRefPx = (44 + d.depth * 76) * sizeFactor * (1 + safeEnergy * 0.22);
        lengthRefPx = (780 + d.depth * 480) * sizeFactor;
        softness = 0.92;
        alpha = clamp01((0.08 + d.depth * 0.14) * breathe * energyAlphaBoost * layerOpacity);
        shape = "light-ray";
        additive = true;
        break;
      }

      case "sparkles": {
        const wanderX =
          Math.sin(t * 0.35 * speedFactor * d.freqA + d.phaseA) * (0.02 + turb * 0.065);
        const wanderY =
          Math.cos(t * 0.31 * speedFactor * d.freqB + d.phaseB) * (0.02 + turb * 0.055);
        const driftX = wind * 0.08 * speedFactor * d.depth * safeTime;
        const driftY = -0.012 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + wanderX + driftX, -0.06, 1.06);
        y = wrapRange(d.y0 + wanderY + driftY, -0.06, 1.06);

        // Crisp periodic diamond flare
        const flare = Math.pow(
          0.5 + 0.5 * Math.sin(safeTime * (1.4 + d.freqB * 1.8) * Math.max(0.4, speedMult) + d.phaseB),
          3.2
        );
        radiusRefPx = (3.4 + d.depth * 6.5) * sizeFactor * (0.45 + 0.85 * flare) * energySizeBoost;
        lengthRefPx = radiusRefPx * (3.2 + d.aspect * 1.1);
        softness = 0.48;
        alpha = clamp01((0.15 + 0.85 * flare) * (0.45 + d.depth * 0.55) * energyAlphaBoost * layerOpacity);
        shape = "star-glint";
        additive = true;
        break;
      }

      case "smoke": {
        const riseSpeed = (0.042 + d.depth * 0.065) * speedFactor;
        y = wrapRange(d.y0 - riseSpeed * safeTime, -0.24, 1.24);
        const life = clamp01((1.24 - y) / 1.48); // 0 at bottom, 1 at top
        const curlX =
          Math.sin(safeTime * (0.75 + d.freqA * 0.7) * speedFactor + d.phaseA + life * 4.5) *
          (0.025 + turb * 0.085) *
          (0.35 + life * 0.85);
        const driftX = wind * 0.16 * speedFactor * life * (0.5 + d.depth * 0.5);
        x = wrapRange(d.x0 + curlX + driftX, -0.24, 1.24);

        const env = Math.sin(life * Math.PI);
        // Plumes expand and thin out gracefully as they rise
        radiusRefPx = (38 + d.depth * 56) * (0.65 + life * 0.95) * sizeFactor * (1 + safeEnergy * 0.16);
        lengthRefPx = radiusRefPx * (1.35 + d.aspect * 0.45);
        angle = -Math.PI * 0.5 + Math.cos(life * 4.0 + d.phaseA) * 0.35;
        softness = 0.96;
        alpha = clamp01((0.11 + (1 - d.depth * 0.3) * 0.14) * env * energyAlphaBoost * layerOpacity);
        shape = "fog-cloud";
        additive = false;
        break;
      }

      case "film-grain": {
        // Stepped 18fps cinema shutter feel for authentic vintage film scratches & specks
        const shutterTick = Math.floor(safeTime * (14 + speedMult * 8));
        const tickKey = i * 409 + shutterTick * 137;
        const isScratch = d.variant > 0.82;
        if (isScratch) {
          // Intermittent vertical projector hairline scratches
          const showChance = hashUnit(config.seed, tickKey, 1);
          if (showChance < 0.35 + randSpread * 0.25) {
            x = hashUnit(config.seed, tickKey, 2);
            y = 0.15 + hashUnit(config.seed, tickKey, 3) * 0.7;
            angle = Math.PI * 0.5 + (hashUnit(config.seed, tickKey, 4) - 0.5) * 0.03;
            radiusRefPx = (0.65 + d.depth * 0.65) * sizeFactor;
            lengthRefPx = (160 + hashUnit(config.seed, tickKey, 5) * 620) * sizeFactor;
            softness = 0.15;
            alpha = clamp01((0.18 + hashUnit(config.seed, tickKey, 6) * 0.38) * layerOpacity);
            shape = "streak";
            additive = false;
          } else {
            alpha = 0;
            shape = "glow-orb";
          }
        } else {
          // Random fleeting film dust flecks & speckles
          x = hashUnit(config.seed, tickKey, 7);
          y = hashUnit(config.seed, tickKey, 8);
          radiusRefPx = (1.1 + hashUnit(config.seed, tickKey, 9) * 2.8) * sizeFactor;
          lengthRefPx = radiusRefPx;
          softness = 0.35;
          const visible = hashUnit(config.seed, tickKey, 10) < 0.55 + randSpread * 0.3;
          alpha = visible
            ? clamp01((0.22 + hashUnit(config.seed, tickKey, 11) * 0.45) * layerOpacity)
            : 0;
          shape = "glow-orb";
          additive = false;
        }
        break;
      }

      case "lightning": {
        // Staggered seeded electric bolts flashing cleanly across the sky/midground
        const cycleSec = (2.2 + d.freqA * 2.4) / Math.max(0.3, speedMult);
        const stagger = (i / Math.max(1, count)) * cycleSec;
        const jitter = (d.phaseA / TWO_PI - 0.5) * 0.35 * cycleSec * randSpread;
        const shifted = safeTime + stagger + jitter + cycleSec;
        const cycleNum = Math.floor(shifted / cycleSec);
        const local = (shifted - cycleNum * cycleSec) / cycleSec;
        const flashWindow = 0.2 + safeEnergy * 0.1;
        if (local < flashWindow) {
          const fp = local / flashWindow;
          // Double-flicker lightning envelope (initial bright strike + quick restrike)
          const flicker =
            fp < 0.25
              ? Math.sin((fp / 0.25) * Math.PI)
              : fp < 0.42
                ? 0.25
                : Math.pow(Math.max(0, 1 - (fp - 0.42) / 0.58), 1.6);
          const strikeKey = i * 977 + cycleNum * 157;
          x = 0.1 + hashUnit(config.seed, strikeKey, 1) * 0.8;
          y = 0.02 + hashUnit(config.seed, strikeKey, 2) * 0.16;
          angle = Math.PI * 0.5 + (hashUnit(config.seed, strikeKey, 3) - 0.5) * 0.42 + wind * 0.25;
          radiusRefPx = (2.2 + d.depth * 2.4) * sizeFactor * (1 + safeEnergy * 0.35);
          lengthRefPx = (360 + d.depth * 520) * sizeFactor;
          variantCode = mixSeed(config.seed, strikeKey);
          softness = 0.35;
          alpha = clamp01(flicker * (0.65 + d.depth * 0.35) * energyAlphaBoost * layerOpacity);
          shape = "lightning";
          additive = true;
        } else {
          alpha = 0;
          shape = "glow-orb";
        }
        break;
      }

      case "warp": {
        // Radial hyperspace star streaks accelerating smoothly outward from screen center
        const cycle = (1.6 + d.freqA * 1.4) / Math.max(0.25, speedFactor);
        const prog = (((safeTime + d.phaseA * 1.7) % cycle) + cycle) % cycle / cycle; // [0, 1)
        const theta = d.phaseB + (d.x0 - 0.5) * TWO_PI * 0.35 + wind * 0.25 * prog;
        const dist = 0.025 + Math.pow(prog, 2.55) * 0.78;
        x = 0.5 + Math.cos(theta) * dist;
        y = 0.5 + Math.sin(theta) * dist;
        angle = theta;
        radiusRefPx = (0.85 + prog * 2.2) * sizeFactor * (1 + safeEnergy * 0.25);
        lengthRefPx = (8 + Math.pow(prog, 2.2) * 125) * sizeFactor * Math.min(2.2, 0.75 + speedMult * 0.55) * (1 + safeEnergy * 0.35);
        softness = 0.25;
        const fadeIn = Math.min(1, prog * 5.0);
        const fadeEdge = Math.min(1, (1 - prog) * 6.0);
        alpha = clamp01(fadeIn * fadeEdge * (0.35 + prog * 0.65) * energyAlphaBoost * layerOpacity);
        shape = "streak";
        additive = true;
        break;
      }

      case "matrix": {
        // Vertical columns of falling cyber-code glyphs with bright leading heads
        const columns = Math.max(12, Math.min(48, Math.round(count * 0.22)));
        const colIdx = i % columns;
        const rankInCol = (i / columns) | 0;
        const colSpeed = (0.16 + hashUnit(config.seed, colIdx, 1) * 0.24) * speedMult;
        const colPhase = hashUnit(config.seed, colIdx, 2) * 1.4;
        const trailSpacing = 0.042 * (0.75 + sizeMult * 0.35);
        const headY = wrapRange(colPhase + colSpeed * safeTime, -0.25, 1.35);
        y = wrapRange(headY - rankInCol * trailSpacing, -0.1, 1.15);
        x = (colIdx + 0.5) / columns + wind * 0.03 * Math.sin(safeTime + colIdx);

        const isHead = rankInCol === 0;
        const tailFade = isHead ? 1.0 : Math.max(0.12, 1 - rankInCol * 0.16);
        // Flip glyph bitmask periodically for authentic live scrolling matrix characters
        const glyphTick = Math.floor(safeTime * (4 + d.freqB * 6) + i * 7);
        const glyphBits = mixSeed(config.seed, i * 67 + glyphTick * 29) & 0xfff;
        variantCode = (isHead ? 0x1000 : 0) | glyphBits;
        radiusRefPx = (6.5 + d.depth * 3.5) * sizeFactor * (1 + safeEnergy * 0.15);
        lengthRefPx = radiusRefPx * 1.4;
        softness = 0.15;
        alpha = clamp01(tailFade * (0.45 + d.depth * 0.55) * energyAlphaBoost * layerOpacity);
        shape = "matrix-glyph";
        additive = true;
        break;
      }

      case "butterflies": {
        // Curved fluttering flight paths with smooth wing-beat flapping
        const wanderX =
          Math.sin(t * 0.65 * speedFactor * d.freqA + d.phaseA) * (0.06 + turb * 0.12) +
          Math.cos(t * 0.31 * speedFactor * d.freqB + d.phaseB) * (0.025 + turb * 0.05);
        const wanderY =
          Math.cos(t * 0.58 * speedFactor * d.freqB + d.phaseB) * (0.045 + turb * 0.095) +
          Math.sin(t * 0.27 * speedFactor * d.freqA + d.phaseA) * (0.02 + turb * 0.04);
        const driftX = (wind * 0.18 + (d.variant < 0.5 ? -0.025 : 0.025)) * speedFactor * d.depth * safeTime;
        const driftY = -0.012 * speedFactor * d.depth * safeTime;
        x = wrapRange(d.x0 + wanderX + driftX, -0.08, 1.08);
        y = wrapRange(d.y0 + wanderY + driftY, -0.08, 1.08);

        // Heading aligned with instantaneous flight velocity
        const vx =
          Math.cos(t * 0.65 * speedFactor * d.freqA + d.phaseA) * 0.65 * d.freqA * (0.06 + turb * 0.12) +
          wind * 0.18 * d.depth;
        const vy =
          -Math.sin(t * 0.58 * speedFactor * d.freqB + d.phaseB) * 0.58 * d.freqB * (0.045 + turb * 0.095) -
          0.012 * d.depth;
        angle = Math.atan2(vy, vx) + Math.PI * 0.5;
        // Rapid organic wing flap in [0.22, 1.0]
        const flapFreq = (7.5 + d.freqB * 5.0) * Math.max(0.5, speedMult);
        flipScale = 0.22 + 0.78 * Math.abs(Math.sin(safeTime * flapFreq + d.phaseA));
        radiusRefPx = (9.5 + d.depth * 13.5) * sizeFactor * (1 + safeEnergy * 0.22);
        lengthRefPx = radiusRefPx;
        softness = 0.15;
        alpha = clamp01((0.58 + d.depth * 0.4) * layerOpacity);
        shape = "butterfly";
        additive = false;
        break;
      }
    }

    let slot = out[i];
    if (slot) {
      slot.x = x;
      slot.y = y;
      slot.radiusRefPx = radiusRefPx;
      slot.lengthRefPx = lengthRefPx;
      slot.angle = angle;
      slot.flipScale = flipScale;
      slot.softness = softness;
      slot.alpha = alpha;
      slot.variantCode = variantCode;
      slot.shape = shape;
      slot.additive = additive;
    } else {
      slot = {
        x,
        y,
        radiusRefPx,
        lengthRefPx,
        angle,
        flipScale,
        softness,
        alpha,
        variantCode,
        r: 255,
        g: 255,
        b: 255,
        shape,
        additive,
      };
      out[i] = slot;
    }

    if (rgbOverride) {
      slot.r = rgbOverride[0];
      slot.g = rgbOverride[1];
      slot.b = rgbOverride[2];
    } else {
      writeParticleRgb(
        slot,
        config,
        paletteRgb,
        primaryRgb,
        gradientRgb,
        colorMixOverride ?? d.colorMix,
        x,
        y
      );
    }
  }

  return out;
}

export interface HeatWarpFrameParams {
  safeStrength: number;
  phase1: number;
  phase2: number;
  phase3: number;
  t1: number;
  t2: number;
  t3: number;
}

/** Precomputes frame-constant phase & time terms for zero-allocation heat warp evaluation. */
export function createHeatWarpFrameParams(
  timeSec: number,
  seed: number,
  strength: number
): HeatWarpFrameParams {
  const safeStrength = clamp01(strength);
  const baseOmega = TWO_PI / HEAT_WARP_LOOP_SEC;
  return {
    safeStrength,
    phase1: ((mixSeed(seed, 17) & 0xffff) / 65536) * TWO_PI,
    phase2: ((mixSeed(seed, 43) & 0xffff) / 65536) * TWO_PI,
    phase3: ((mixSeed(seed, 89) & 0xffff) / 65536) * TWO_PI,
    t1: timeSec * baseOmega * 2.0,
    t2: timeSec * baseOmega * 3.0,
    t3: timeSec * baseOmega * 5.0,
  };
}

/**
 * Evaluates normalized heat-haze displacement `(dxNorm, dyNorm)` directly into a pair of
 * Float32Arrays (zero per-pixel object allocations) using precomputed frame parameters.
 */
export function fillHeatWarpGrid(
  dxGrid: Float32Array,
  dyGrid: Float32Array,
  gridW: number,
  gridH: number,
  params: HeatWarpFrameParams
): void {
  const { safeStrength, phase1, phase2, phase3, t1, t2, t3 } = params;
  if (safeStrength <= 0.001) {
    dxGrid.fill(0);
    dyGrid.fill(0);
    return;
  }

  const maxGx = Math.max(1, gridW - 1);
  const maxGy = Math.max(1, gridH - 1);
  for (let gy = 0; gy < gridH; gy++) {
    const normY = gy / maxGy;
    const verticalWeight = 0.45 + 0.55 * clamp01(normY * 1.15);
    const edgeY = Math.sin(normY * Math.PI);
    const y15 = normY * 15.0 + t1 + phase1;
    const y29 = normY * 29.0 + t2 + phase2;
    const y46 = normY * 46.0 + t3 + phase3;
    const y12 = normY * 12.0 + t1 + phase2;
    const y24 = normY * 24.0 + t2 + phase3;
    const y38 = normY * 38.0 + t3 + phase1;
    const rowOff = gy * gridW;

    for (let gx = 0; gx < gridW; gx++) {
      const normX = gx / maxGx;
      const edgeX = Math.sin(normX * Math.PI);
      const envelope = verticalWeight * (0.25 + 0.75 * Math.pow(edgeX * edgeY, 0.35));

      const waveX =
        Math.sin(y15 + normX * 4.5) * 0.52 +
        Math.sin(y29 - normX * 9.0) * 0.32 +
        Math.cos(y46 + normX * 13.0) * 0.16;

      const waveY =
        Math.cos(y12 - normX * 6.0) * 0.55 +
        Math.sin(y24 + normX * 11.0) * 0.3 +
        Math.cos(y38 - normX * 7.0) * 0.15;

      const idx = rowOff + gx;
      dxGrid[idx] = waveX * 0.011 * safeStrength * envelope;
      dyGrid[idx] = waveY * 0.0055 * safeStrength * envelope;
    }
  }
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

  const { phase1, phase2, phase3, t1, t2, t3 } = createHeatWarpFrameParams(
    timeSec,
    seed,
    safeStrength
  );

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
