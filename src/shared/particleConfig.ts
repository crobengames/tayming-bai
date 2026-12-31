import { clampNumber, normalizeHexColor } from "./colorUtils.js";

export type ParticleEffectType =
  | "fireflies"
  | "embers"
  | "rain"
  | "snow"
  | "super-heat"
  | "leaves"
  | "bokeh"
  | "confetti"
  | "starfield"
  | "bubbles"
  | "fireworks"
  | "fog";

export type ParticleColorMode = "preset" | "solid" | "dual";

export interface ParticlesConfig {
  enabled: boolean;
  effect: ParticleEffectType;
  /** Deterministic 32-bit positive integer seed for reproducible randomization. */
  seed: number;
  /** Number of active particles (10..400). */
  count: number;
  /** Global motion speed multiplier (0.1..3.0). */
  speed: number;
  /** Base particle size multiplier (0.3..3.0). */
  size: number;
  /** Random spread of individual particle sizes (0..1). */
  sizeVariance: number;
  /** Horizontal wind bias (-1..1; negative = left, positive = right). */
  wind: number;
  /** Organic sway / curl / turbulence amplitude (0..1). */
  turbulence: number;
  /** Per-particle speed, timing & scatter randomness (0..1). */
  randomness: number;
  /** Overall midground layer opacity (0.05..1). */
  opacity: number;
  /** Color mode: curated effect palette, custom solid, or dual-color gradient blend. */
  colorMode: ParticleColorMode;
  /** Primary custom color (hex). */
  color: string;
  /** Secondary custom color for "dual" mode (hex). */
  secondaryColor: string;
  /** Optional audio reactivity intensity (0..1; 0 = purely deterministic time + seed). */
  audioReactivity: number;
  /** Super Heat only: apply wavy heat-haze warp to background image (off by default; slower export). */
  bgHeatWarp: boolean;
  /** Super Heat background warp strength (0.1..1). */
  bgHeatWarpStrength: number;
}

export const PARTICLE_SEED_MIN = 0;
export const PARTICLE_SEED_MAX = 2_147_483_647;
export const PARTICLE_COUNT_MIN = 10;
export const PARTICLE_COUNT_MAX = 400;
export const PARTICLE_SPEED_MIN = 0.1;
export const PARTICLE_SPEED_MAX = 3.0;
export const PARTICLE_SIZE_MIN = 0.3;
export const PARTICLE_SIZE_MAX = 3.0;
export const PARTICLE_WIND_MIN = -1.0;
export const PARTICLE_WIND_MAX = 1.0;
export const PARTICLE_OPACITY_MIN = 0.05;
export const PARTICLE_OPACITY_MAX = 1.0;
export const PARTICLE_HEAT_WARP_MIN = 0.1;
export const PARTICLE_HEAT_WARP_MAX = 1.0;

export const PARTICLE_EFFECT_OPTIONS: ReadonlyArray<{
  id: ParticleEffectType;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "fireflies",
    label: "Fireflies",
    shortLabel: "Fireflies",
    description: "Warm bioluminescent orbs wandering and softly pulsing",
  },
  {
    id: "embers",
    label: "Fire / Embers",
    shortLabel: "Embers",
    description: "Rising incandescent sparks and glowing ash flecks",
  },
  {
    id: "rain",
    label: "Rain",
    shortLabel: "Rain",
    description: "Angled falling rain streaks with depth parallax and wind slant",
  },
  {
    id: "snow",
    label: "Snow",
    shortLabel: "Snow",
    description: "Soft multi-depth snowflakes drifting and gently swaying",
  },
  {
    id: "super-heat",
    label: "Super Heat",
    shortLabel: "Super Heat",
    description: "Intense thermal shimmer wisps, scorching embers, and optional heat warp",
  },
  {
    id: "leaves",
    label: "Falling Leaves",
    shortLabel: "Leaves",
    description: "Tumbling, swaying autumn leaves with 3D flip motion",
  },
  {
    id: "bokeh",
    label: "Bokeh",
    shortLabel: "Bokeh",
    description: "Dreamy out-of-focus luminous lens orbs",
  },
  {
    id: "confetti",
    label: "Confetti",
    shortLabel: "Confetti",
    description: "Festive multi-colored fluttering and tumbling ribbons",
  },
  {
    id: "starfield",
    label: "Starfield",
    shortLabel: "Starfield",
    description: "Twinkling cosmic stars with sparkle glints and shooting streaks",
  },
  {
    id: "bubbles",
    label: "Bubbles",
    shortLabel: "Bubbles",
    description: "Rising translucent soap bubbles with glossy highlights and iridescent rims",
  },
  {
    id: "fireworks",
    label: "Fireworks",
    shortLabel: "Fireworks",
    description: "Seeded sky firework launches, radiant bursts, and cascading gravity sparks",
  },
  {
    id: "fog",
    label: "Fog",
    shortLabel: "Fog",
    description: "Soft billowing layers of drifting atmospheric fog and mist",
  },
] as const;

export const PARTICLE_PRESET_PALETTES: Record<ParticleEffectType, readonly string[]> = {
  fireflies: ["#ffe87c", "#d8ff5e", "#ffc947", "#b8f55a", "#fff5b8"],
  embers: ["#fff2a6", "#ffb02e", "#ff6b1a", "#ff3b0a", "#e62e00"],
  rain: ["#d8eeff", "#b6dcfa", "#e8f4ff", "#99c8f0"],
  snow: ["#ffffff", "#eef6ff", "#dceeff", "#f7fbff"],
  "super-heat": ["#fff7cc", "#ffb733", "#ff6600", "#ff2a00", "#ffd166"],
  leaves: ["#e05a1e", "#d4351c", "#e89c24", "#c96a1b", "#a63814", "#c4a82a"],
  bokeh: ["#ffe4b5", "#b8dcff", "#ffd1dc", "#fff5d6", "#c8f0e8"],
  confetti: ["#ff4d6d", "#ffb703", "#00b4d8", "#06d6a0", "#9b5de5", "#ff6600", "#ffd166"],
  starfield: ["#ffffff", "#cfe4ff", "#fff1cc", "#b8d4ff", "#ffd9b3"],
  bubbles: ["#a8e6ff", "#d8b4fe", "#99f6e4", "#fbcfe8", "#bae6fd"],
  fireworks: ["#ff4d6d", "#ffd166", "#38bdf8", "#a855f7", "#34d399", "#fb923c", "#fff5b8"],
  fog: ["#dce6f2", "#c8d6e5", "#e8eef5", "#b8c7d9", "#f0f4f8"],
};

export interface ParticleEffectDefaults {
  count: number;
  speed: number;
  size: number;
  sizeVariance: number;
  wind: number;
  turbulence: number;
  randomness: number;
  opacity: number;
  color: string;
  secondaryColor: string;
}

export const PARTICLE_PRESET_DEFAULTS: Record<ParticleEffectType, ParticleEffectDefaults> = {
  fireflies: {
    count: 65,
    speed: 0.75,
    size: 1.0,
    sizeVariance: 0.55,
    wind: 0.0,
    turbulence: 0.65,
    randomness: 0.6,
    opacity: 0.85,
    color: "#ffe87c",
    secondaryColor: "#b8f55a",
  },
  embers: {
    count: 110,
    speed: 1.15,
    size: 0.9,
    sizeVariance: 0.65,
    wind: 0.15,
    turbulence: 0.55,
    randomness: 0.65,
    opacity: 0.9,
    color: "#ff6600",
    secondaryColor: "#fff2a6",
  },
  rain: {
    count: 190,
    speed: 1.5,
    size: 1.0,
    sizeVariance: 0.45,
    wind: 0.18,
    turbulence: 0.1,
    randomness: 0.5,
    opacity: 0.65,
    color: "#cfe8ff",
    secondaryColor: "#8ec5f8",
  },
  snow: {
    count: 130,
    speed: 0.85,
    size: 1.0,
    sizeVariance: 0.65,
    wind: 0.12,
    turbulence: 0.5,
    randomness: 0.55,
    opacity: 0.85,
    color: "#ffffff",
    secondaryColor: "#cfe8ff",
  },
  "super-heat": {
    count: 120,
    speed: 1.35,
    size: 1.15,
    sizeVariance: 0.7,
    wind: 0.08,
    turbulence: 0.7,
    randomness: 0.7,
    opacity: 0.85,
    color: "#ff5500",
    secondaryColor: "#fff2a6",
  },
  leaves: {
    count: 55,
    speed: 0.9,
    size: 1.15,
    sizeVariance: 0.5,
    wind: 0.28,
    turbulence: 0.7,
    randomness: 0.6,
    opacity: 0.9,
    color: "#e05a1e",
    secondaryColor: "#e89c24",
  },
  bokeh: {
    count: 48,
    speed: 0.5,
    size: 1.35,
    sizeVariance: 0.75,
    wind: 0.04,
    turbulence: 0.4,
    randomness: 0.65,
    opacity: 0.6,
    color: "#ffe4b5",
    secondaryColor: "#b8dcff",
  },
  confetti: {
    count: 110,
    speed: 1.05,
    size: 1.05,
    sizeVariance: 0.4,
    wind: 0.1,
    turbulence: 0.65,
    randomness: 0.65,
    opacity: 0.92,
    color: "#ff4d6d",
    secondaryColor: "#00b4d8",
  },
  starfield: {
    count: 140,
    speed: 0.45,
    size: 0.9,
    sizeVariance: 0.7,
    wind: 0.05,
    turbulence: 0.25,
    randomness: 0.7,
    opacity: 0.88,
    color: "#ffffff",
    secondaryColor: "#b8d4ff",
  },
  bubbles: {
    count: 55,
    speed: 0.75,
    size: 1.15,
    sizeVariance: 0.65,
    wind: 0.06,
    turbulence: 0.55,
    randomness: 0.6,
    opacity: 0.78,
    color: "#a8e6ff",
    secondaryColor: "#f0abfc",
  },
  fireworks: {
    count: 160,
    speed: 1.0,
    size: 1.05,
    sizeVariance: 0.45,
    wind: 0.04,
    turbulence: 0.3,
    randomness: 0.6,
    opacity: 0.92,
    color: "#ffd166",
    secondaryColor: "#ff4d6d",
  },
  fog: {
    count: 32,
    speed: 0.5,
    size: 1.4,
    sizeVariance: 0.6,
    wind: 0.22,
    turbulence: 0.35,
    randomness: 0.55,
    opacity: 0.58,
    color: "#dce6f2",
    secondaryColor: "#b8c7d9",
  },
};

const VALID_PARTICLE_EFFECTS = new Set<string>(PARTICLE_EFFECT_OPTIONS.map((o) => o.id));
const VALID_COLOR_MODES = new Set<string>(["preset", "solid", "dual"]);

export const DEFAULT_PARTICLES_CONFIG: ParticlesConfig = {
  enabled: false,
  effect: "fireflies",
  seed: 1337,
  ...PARTICLE_PRESET_DEFAULTS.fireflies,
  colorMode: "preset",
  audioReactivity: 0,
  bgHeatWarp: false,
  bgHeatWarpStrength: 0.45,
};

export function normalizeParticlesConfig(
  raw?: Partial<ParticlesConfig> | null
): ParticlesConfig {
  const src = raw ?? {};
  const rawEffect = src.effect as string | undefined;
  const effect: ParticleEffectType =
    rawEffect === "dust"
      ? "fireworks"
      : typeof rawEffect === "string" && VALID_PARTICLE_EFFECTS.has(rawEffect)
        ? (rawEffect as ParticleEffectType)
        : DEFAULT_PARTICLES_CONFIG.effect;

  const effectDefaults = PARTICLE_PRESET_DEFAULTS[effect];
  const colorMode: ParticleColorMode =
    typeof src.colorMode === "string" && VALID_COLOR_MODES.has(src.colorMode)
      ? (src.colorMode as ParticleColorMode)
      : DEFAULT_PARTICLES_CONFIG.colorMode;

  return {
    enabled: Boolean(src.enabled ?? DEFAULT_PARTICLES_CONFIG.enabled),
    effect,
    seed: Math.floor(
      clampNumber(
        src.seed ?? DEFAULT_PARTICLES_CONFIG.seed,
        PARTICLE_SEED_MIN,
        PARTICLE_SEED_MAX,
        DEFAULT_PARTICLES_CONFIG.seed
      )
    ),
    count: Math.round(
      clampNumber(
        src.count ?? effectDefaults.count,
        PARTICLE_COUNT_MIN,
        PARTICLE_COUNT_MAX,
        effectDefaults.count
      )
    ),
    speed: Number(
      clampNumber(
        src.speed ?? effectDefaults.speed,
        PARTICLE_SPEED_MIN,
        PARTICLE_SPEED_MAX,
        effectDefaults.speed
      ).toFixed(2)
    ),
    size: Number(
      clampNumber(
        src.size ?? effectDefaults.size,
        PARTICLE_SIZE_MIN,
        PARTICLE_SIZE_MAX,
        effectDefaults.size
      ).toFixed(2)
    ),
    sizeVariance: Number(
      clampNumber(
        src.sizeVariance ?? effectDefaults.sizeVariance,
        0,
        1,
        effectDefaults.sizeVariance
      ).toFixed(2)
    ),
    wind: Number(
      clampNumber(
        src.wind ?? effectDefaults.wind,
        PARTICLE_WIND_MIN,
        PARTICLE_WIND_MAX,
        effectDefaults.wind
      ).toFixed(2)
    ),
    turbulence: Number(
      clampNumber(
        src.turbulence ?? effectDefaults.turbulence,
        0,
        1,
        effectDefaults.turbulence
      ).toFixed(2)
    ),
    randomness: Number(
      clampNumber(
        src.randomness ?? effectDefaults.randomness,
        0,
        1,
        effectDefaults.randomness
      ).toFixed(2)
    ),
    opacity: Number(
      clampNumber(
        src.opacity ?? effectDefaults.opacity,
        PARTICLE_OPACITY_MIN,
        PARTICLE_OPACITY_MAX,
        effectDefaults.opacity
      ).toFixed(2)
    ),
    colorMode,
    color: normalizeHexColor(src.color, effectDefaults.color),
    secondaryColor: normalizeHexColor(src.secondaryColor, effectDefaults.secondaryColor),
    audioReactivity: Number(
      clampNumber(src.audioReactivity ?? 0, 0, 1, 0).toFixed(2)
    ),
    bgHeatWarp: effect === "super-heat" && Boolean(src.bgHeatWarp),
    bgHeatWarpStrength: Number(
      clampNumber(
        src.bgHeatWarpStrength ?? DEFAULT_PARTICLES_CONFIG.bgHeatWarpStrength,
        PARTICLE_HEAT_WARP_MIN,
        PARTICLE_HEAT_WARP_MAX,
        DEFAULT_PARTICLES_CONFIG.bgHeatWarpStrength
      ).toFixed(2)
    ),
  };
}

/**
 * Switches particle effect while loading that effect's tuned visual defaults,
 * preserving user's enabled toggle, seed, and audio reactivity.
 */
export function applyParticleEffectDefaults(
  prev: ParticlesConfig,
  nextEffect: ParticleEffectType
): ParticlesConfig {
  const defaults = PARTICLE_PRESET_DEFAULTS[nextEffect];
  return normalizeParticlesConfig({
    ...prev,
    effect: nextEffect,
    ...defaults,
    colorMode: "preset",
    bgHeatWarp: nextEffect === "super-heat" ? prev.bgHeatWarp : false,
  });
}

export function generateRandomParticleSeed(): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] % (PARTICLE_SEED_MAX - 1)) + 1;
  }
  return Math.floor(Math.random() * (PARTICLE_SEED_MAX - 1)) + 1;
}
