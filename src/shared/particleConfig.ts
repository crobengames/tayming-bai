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
  | "fog"
  | "hearts"
  | "petals"
  | "feathers"
  | "notes"
  | "light-rays"
  | "sparkles"
  | "smoke"
  | "film-grain"
  | "lightning"
  | "warp"
  | "matrix"
  | "butterflies";

export type ParticleEffectCategory =
  | "nature"
  | "romantic"
  | "music"
  | "atmospheric"
  | "scifi";

export type ParticleColorMode = "preset" | "solid" | "gradient";
export type ParticleGradientDirection = "vertical" | "horizontal" | "per-particle";

export const MAX_PARTICLE_GRADIENT_COLORS = 8;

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
  /** Color mode: curated effect palette, custom solid, or multi-stop gradient. */
  colorMode: ParticleColorMode;
  /** Primary custom color (hex). */
  color: string;
  /** Legacy secondary color kept synced with gradientColors[1] for backwards compatibility. */
  secondaryColor: string;
  /** 2..8 hex color stops used when colorMode === "gradient". */
  gradientColors: string[];
  /** How gradient stops map across particles ("vertical" | "horizontal" | "per-particle"). */
  gradientDirection: ParticleGradientDirection;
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

export const PARTICLE_CATEGORY_LABELS: ReadonlyArray<{
  id: ParticleEffectCategory;
  label: string;
}> = [
  { id: "nature", label: "Nature & Weather" },
  { id: "romantic", label: "Romantic & Celebration" },
  { id: "music", label: "Music & Stage" },
  { id: "atmospheric", label: "Atmospheric & Cinematic" },
  { id: "scifi", label: "Sci-Fi & Energetic" },
] as const;

export const PARTICLE_EFFECT_OPTIONS: ReadonlyArray<{
  id: ParticleEffectType;
  label: string;
  shortLabel: string;
  category: ParticleEffectCategory;
  description: string;
}> = [
  // Nature & Weather
  {
    id: "fireflies",
    label: "Fireflies",
    shortLabel: "Fireflies",
    category: "nature",
    description: "Warm bioluminescent orbs wandering and softly pulsing",
  },
  {
    id: "rain",
    label: "Rain",
    shortLabel: "Rain",
    category: "nature",
    description: "Angled falling rain streaks with depth parallax and wind slant",
  },
  {
    id: "snow",
    label: "Snow",
    shortLabel: "Snow",
    category: "nature",
    description: "Soft multi-depth snowflakes drifting and gently swaying",
  },
  {
    id: "leaves",
    label: "Falling Leaves",
    shortLabel: "Leaves",
    category: "nature",
    description: "Tumbling, swaying autumn leaves with 3D flip motion",
  },
  {
    id: "butterflies",
    label: "Butterflies",
    shortLabel: "Butterflies",
    category: "nature",
    description: "Flapping butterfly silhouettes wandering gracefully across the frame",
  },
  // Romantic & Celebration
  {
    id: "hearts",
    label: "Hearts",
    shortLabel: "Hearts",
    category: "romantic",
    description: "Floating, rising romantic hearts with gentle sway",
  },
  {
    id: "petals",
    label: "Flower Petals",
    shortLabel: "Petals",
    category: "romantic",
    description: "Tumbling sakura and rose petals gliding softly in the breeze",
  },
  {
    id: "feathers",
    label: "Feathers",
    shortLabel: "Feathers",
    category: "romantic",
    description: "Weightless drifting feathers with slow pendulum arcs",
  },
  {
    id: "bubbles",
    label: "Bubbles",
    shortLabel: "Bubbles",
    category: "romantic",
    description: "Rising translucent soap bubbles with glossy highlights and iridescent rims",
  },
  {
    id: "confetti",
    label: "Confetti",
    shortLabel: "Confetti",
    category: "romantic",
    description: "Festive multi-colored fluttering and tumbling ribbons",
  },
  {
    id: "fireworks",
    label: "Fireworks",
    shortLabel: "Fireworks",
    category: "romantic",
    description: "Seeded sky firework launches, radiant bursts, and cascading gravity sparks",
  },
  // Music & Stage
  {
    id: "notes",
    label: "Musical Notes",
    shortLabel: "Notes",
    category: "music",
    description: "Rising musical notes (♪ ♫) that sway and pulse with audio reactivity",
  },
  {
    id: "sparkles",
    label: "Sparkles",
    shortLabel: "Sparkles",
    category: "music",
    description: "Glamorous drifting 4-point stage diamond glints and shimmers",
  },
  {
    id: "light-rays",
    label: "Light Rays",
    shortLabel: "Light Rays",
    category: "music",
    description: "Volumetric diagonal sunbeams and stage spotlights sweeping gently",
  },
  {
    id: "bokeh",
    label: "Bokeh",
    shortLabel: "Bokeh",
    category: "music",
    description: "Dreamy out-of-focus luminous lens orbs",
  },
  // Atmospheric & Cinematic
  {
    id: "embers",
    label: "Fire / Embers",
    shortLabel: "Embers",
    category: "atmospheric",
    description: "Rising incandescent sparks and glowing ash flecks",
  },
  {
    id: "super-heat",
    label: "Super Heat",
    shortLabel: "Super Heat",
    category: "atmospheric",
    description: "Intense thermal shimmer wisps, scorching embers, and optional heat warp",
  },
  {
    id: "fog",
    label: "Fog",
    shortLabel: "Fog",
    category: "atmospheric",
    description: "Soft billowing layers of drifting atmospheric fog and mist",
  },
  {
    id: "smoke",
    label: "Smoke Plumes",
    shortLabel: "Smoke",
    category: "atmospheric",
    description: "Curling vertical incense and atmospheric smoke plumes rising upward",
  },
  {
    id: "film-grain",
    label: "Film Grain",
    shortLabel: "Film Grain",
    category: "atmospheric",
    description: "Retro vertical film scratches and subtle vintage projector specks",
  },
  // Sci-Fi & Energetic
  {
    id: "starfield",
    label: "Starfield",
    shortLabel: "Starfield",
    category: "scifi",
    description: "Twinkling cosmic stars with sparkle glints and shooting streaks",
  },
  {
    id: "lightning",
    label: "Lightning",
    shortLabel: "Lightning",
    category: "scifi",
    description: "Intermittent seeded electric bolts and crackling atmospheric flashes",
  },
  {
    id: "warp",
    label: "Warp / Hyperspace",
    shortLabel: "Warp",
    category: "scifi",
    description: "High-speed radial star streaks accelerating outward from center",
  },
  {
    id: "matrix",
    label: "Matrix Rain",
    shortLabel: "Matrix",
    category: "scifi",
    description: "Falling glowing digital cyber-code glyphs and emerald trails",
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
  hearts: ["#ff4d6d", "#ff758f", "#ff8fab", "#e63946", "#ffb3c1", "#ff5c8a"],
  petals: ["#ffb7c5", "#ffc8dd", "#ff8fab", "#ffe5ec", "#f472b6", "#fda4af"],
  feathers: ["#ffffff", "#f8fafc", "#e2e8f0", "#fff7ed", "#f1f5f9"],
  notes: ["#38bdf8", "#ff6600", "#ffd166", "#34d399", "#c084fc", "#f472b6"],
  "light-rays": ["#fff7d6", "#ffe8a3", "#e0f2fe", "#fef3c7"],
  sparkles: ["#ffffff", "#fff3b0", "#fde68a", "#bae6fd", "#fbcfe8"],
  smoke: ["#d4d8df", "#b8c0cc", "#e5e7eb", "#9ca3af"],
  "film-grain": ["#e5dcc5", "#d4c8ae", "#f5efe0", "#b8ab92"],
  lightning: ["#e0f2fe", "#7dd3fc", "#c4b5fd", "#ffffff", "#38bdf8"],
  warp: ["#ffffff", "#bae6fd", "#93c5fd", "#e0e7ff", "#fde68a"],
  matrix: ["#22c55e", "#4ade80", "#16a34a", "#86efac", "#10b981"],
  butterflies: ["#f59e0b", "#fb7185", "#38bdf8", "#c084fc", "#facc15", "#f472b6"],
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
  gradientColors: string[];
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
    gradientColors: ["#ffe87c", "#b8f55a", "#ffb703"],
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
    gradientColors: ["#fff2a6", "#ff6600", "#d92600"],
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
    gradientColors: ["#e8f4ff", "#8ec5f8", "#3771c8"],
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
    gradientColors: ["#ffffff", "#cfe8ff", "#93c5fd"],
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
    gradientColors: ["#fff7cc", "#ff6600", "#dc2626"],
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
    gradientColors: ["#e89c24", "#e05a1e", "#b91c1c"],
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
    gradientColors: ["#ffe4b5", "#ffd1dc", "#b8dcff"],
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
    gradientColors: ["#ff4d6d", "#ffd166", "#00b4d8", "#9b5de5"],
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
    gradientColors: ["#ffffff", "#b8d4ff", "#ffd9b3"],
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
    gradientColors: ["#a8e6ff", "#d8b4fe", "#99f6e4"],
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
    gradientColors: ["#ffd166", "#ff4d6d", "#38bdf8", "#a855f7"],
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
    gradientColors: ["#e8eef5", "#b8c7d9", "#94a3b8"],
  },
  hearts: {
    count: 52,
    speed: 0.75,
    size: 1.1,
    sizeVariance: 0.55,
    wind: 0.04,
    turbulence: 0.55,
    randomness: 0.6,
    opacity: 0.85,
    color: "#ff4d6d",
    secondaryColor: "#ffb3c1",
    gradientColors: ["#ffb3c1", "#ff4d6d", "#be123c"],
  },
  petals: {
    count: 68,
    speed: 0.85,
    size: 1.05,
    sizeVariance: 0.5,
    wind: 0.24,
    turbulence: 0.68,
    randomness: 0.6,
    opacity: 0.88,
    color: "#ffb7c5",
    secondaryColor: "#f472b6",
    gradientColors: ["#ffe5ec", "#ffb7c5", "#f472b6"],
  },
  feathers: {
    count: 36,
    speed: 0.55,
    size: 1.25,
    sizeVariance: 0.45,
    wind: 0.14,
    turbulence: 0.72,
    randomness: 0.55,
    opacity: 0.86,
    color: "#ffffff",
    secondaryColor: "#e2e8f0",
    gradientColors: ["#ffffff", "#f1f5f9", "#cbd5e1"],
  },
  notes: {
    count: 48,
    speed: 0.8,
    size: 1.1,
    sizeVariance: 0.45,
    wind: 0.06,
    turbulence: 0.5,
    randomness: 0.6,
    opacity: 0.88,
    color: "#38bdf8",
    secondaryColor: "#ff6600",
    gradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  },
  "light-rays": {
    count: 14,
    speed: 0.45,
    size: 1.3,
    sizeVariance: 0.55,
    wind: 0.1,
    turbulence: 0.35,
    randomness: 0.5,
    opacity: 0.52,
    color: "#fff7d6",
    secondaryColor: "#ffe8a3",
    gradientColors: ["#fff7d6", "#fde68a", "#bae6fd"],
  },
  sparkles: {
    count: 52,
    speed: 0.7,
    size: 1.15,
    sizeVariance: 0.65,
    wind: 0.02,
    turbulence: 0.45,
    randomness: 0.7,
    opacity: 0.9,
    color: "#fff3b0",
    secondaryColor: "#bae6fd",
    gradientColors: ["#ffffff", "#fde68a", "#bae6fd"],
  },
  smoke: {
    count: 34,
    speed: 0.65,
    size: 1.35,
    sizeVariance: 0.6,
    wind: 0.1,
    turbulence: 0.6,
    randomness: 0.6,
    opacity: 0.5,
    color: "#d4d8df",
    secondaryColor: "#9ca3af",
    gradientColors: ["#e5e7eb", "#b8c0cc", "#6b7280"],
  },
  "film-grain": {
    count: 120,
    speed: 1.4,
    size: 0.95,
    sizeVariance: 0.65,
    wind: 0.0,
    turbulence: 0.3,
    randomness: 0.85,
    opacity: 0.45,
    color: "#e5dcc5",
    secondaryColor: "#b8ab92",
    gradientColors: ["#f5efe0", "#d4c8ae", "#9c8f78"],
  },
  lightning: {
    count: 16,
    speed: 1.0,
    size: 1.1,
    sizeVariance: 0.45,
    wind: 0.0,
    turbulence: 0.65,
    randomness: 0.7,
    opacity: 0.92,
    color: "#7dd3fc",
    secondaryColor: "#c4b5fd",
    gradientColors: ["#ffffff", "#7dd3fc", "#8b5cf6"],
  },
  warp: {
    count: 140,
    speed: 1.25,
    size: 1.0,
    sizeVariance: 0.5,
    wind: 0.0,
    turbulence: 0.08,
    randomness: 0.65,
    opacity: 0.88,
    color: "#bae6fd",
    secondaryColor: "#fde68a",
    gradientColors: ["#ffffff", "#38bdf8", "#a855f7"],
  },
  matrix: {
    count: 160,
    speed: 1.1,
    size: 1.0,
    sizeVariance: 0.35,
    wind: 0.0,
    turbulence: 0.05,
    randomness: 0.65,
    opacity: 0.85,
    color: "#22c55e",
    secondaryColor: "#86efac",
    gradientColors: ["#86efac", "#22c55e", "#15803d"],
  },
  butterflies: {
    count: 32,
    speed: 0.85,
    size: 1.1,
    sizeVariance: 0.45,
    wind: 0.08,
    turbulence: 0.72,
    randomness: 0.65,
    opacity: 0.9,
    color: "#f59e0b",
    secondaryColor: "#38bdf8",
    gradientColors: ["#f59e0b", "#fb7185", "#38bdf8", "#c084fc"],
  },
};

const VALID_PARTICLE_EFFECTS = new Set<string>(PARTICLE_EFFECT_OPTIONS.map((o) => o.id));
const VALID_COLOR_MODES = new Set<string>(["preset", "solid", "gradient"]);
const VALID_GRADIENT_DIRS = new Set<string>(["vertical", "horizontal", "per-particle"]);

export const DEFAULT_PARTICLES_CONFIG: ParticlesConfig = {
  enabled: false,
  effect: "fireflies",
  seed: 1337,
  ...PARTICLE_PRESET_DEFAULTS.fireflies,
  gradientColors: [...PARTICLE_PRESET_DEFAULTS.fireflies.gradientColors],
  colorMode: "preset",
  gradientDirection: "vertical",
  audioReactivity: 0,
  bgHeatWarp: false,
  bgHeatWarpStrength: 0.45,
};

function normalizeGradientColors(
  raw: unknown,
  fallback: readonly string[]
): string[] {
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw
      .slice(0, MAX_PARTICLE_GRADIENT_COLORS)
      .map((c, idx) =>
        normalizeHexColor(
          typeof c === "string" ? c : undefined,
          fallback[idx % fallback.length]
        )
      );
  }
  return [...fallback];
}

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
  const rawColorMode = src.colorMode as string | undefined;
  const isLegacyDual = rawColorMode === "dual";
  const colorMode: ParticleColorMode = isLegacyDual
    ? "gradient"
    : typeof rawColorMode === "string" && VALID_COLOR_MODES.has(rawColorMode)
      ? (rawColorMode as ParticleColorMode)
      : DEFAULT_PARTICLES_CONFIG.colorMode;

  const primaryColor = normalizeHexColor(src.color, effectDefaults.color);
  const secondaryColor = normalizeHexColor(src.secondaryColor, effectDefaults.secondaryColor);
  const gradientColors = isLegacyDual
    ? [primaryColor, secondaryColor]
    : normalizeGradientColors(src.gradientColors, effectDefaults.gradientColors);

  const gradientDirection: ParticleGradientDirection = isLegacyDual
    ? "per-particle"
    : typeof src.gradientDirection === "string" && VALID_GRADIENT_DIRS.has(src.gradientDirection)
      ? (src.gradientDirection as ParticleGradientDirection)
      : DEFAULT_PARTICLES_CONFIG.gradientDirection;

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
    color: primaryColor,
    secondaryColor: gradientColors[1] ?? secondaryColor,
    gradientColors,
    gradientDirection,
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
    gradientColors: [...defaults.gradientColors],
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
