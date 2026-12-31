import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_LAYER_ORDER,
  DEFAULT_LOGO_CONFIG,
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeVisualizerConfig,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type LogoConfig,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type PresetData,
  type SavedPresetView,
  type TitleCardConfig,
  type VisualizerConfig,
} from "./types.js";
import { normalizeBackgroundConfig, normalizeLogoConfig } from "./backgroundConfig.js";
import {
  computeLogoCornerPresets,
  computeVisualizerPositionPresets,
} from "./positionPresets.js";

export const BUILTIN_PRESET_PREFIX = "builtin:";
const BUILTIN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export function isBuiltInPresetId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(BUILTIN_PRESET_PREFIX);
}

function makeSavedView(params: {
  customized: boolean;
  background?: Partial<BackgroundConfig>;
  particles?: Partial<ParticlesConfig>;
  logo?: Partial<LogoConfig>;
  style?: Partial<LyricsStyleConfig>;
  visualizer?: Partial<VisualizerConfig>;
  titleCard?: Partial<TitleCardConfig>;
  endCard?: Partial<EndCardConfig>;
  layerOrder?: OverlayLayerId[];
}): SavedPresetView {
  const { imageAssetId: _bgId, ...background } = normalizeBackgroundConfig({
    ...DEFAULT_BACKGROUND_CONFIG,
    ...params.background,
  });
  const { assetId: _logoId, ...logo } = normalizeLogoConfig({
    ...DEFAULT_LOGO_CONFIG,
    ...params.logo,
  });
  return {
    customized: params.customized,
    background,
    particles: normalizeParticlesConfig(params.particles),
    logo,
    style: normalizeLyricsStyleConfig(params.style),
    visualizer: normalizeVisualizerConfig(params.visualizer),
    titleCard: normalizeTitleCardConfig(params.titleCard),
    endCard: normalizeEndCardConfig(params.endCard),
    layerOrder: normalizeLayerOrder(params.layerOrder ?? DEFAULT_LAYER_ORDER),
  };
}

function getLogoPos(
  aspectRatio: AspectRatio,
  widthPct: number,
  presetId: string
): { x: number; y: number } {
  const presets = computeLogoCornerPresets({ aspectRatio, widthPct });
  const match = presets.find((p) => p.id === presetId) ?? presets[1];
  return { x: match.x, y: match.y };
}

function getSafePos(
  presets: Array<{ id: string; x: number; y: number }>,
  presetId: string,
  fallback: { x: number; y: number }
): { x: number; y: number } {
  const match = presets.find((p) => p.id === presetId);
  return match ? { x: match.x, y: match.y } : fallback;
}

function createBrandDefaultPreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.12, "top-right");
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top-right");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.1 }),
    "safe-bottom",
    { x: 0.5, y: 0.69 }
  );

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#000000",
      fit: "cover",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.25,
    },
    logo: { enabled: true, widthPct: 0.12, opacity: 0.9, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "three-line",
      transitionEffect: "scroll",
      transitionMs: 280,
      fontFamily: "Segoe UI",
      fontSizePx: 52,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 3,
      shadowDepth: 0,
      boxEnabled: false,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.82,
    },
    visualizer: {
      enabled: true,
      style: "led-bars",
      detailMode: "detailed",
      colorMode: "gradient",
      gradientColors: ["#3771c8", "#00aa00", "#ff6600"],
      gradientDirection: "horizontal",
      widthPct: 0.65,
      heightPct: 0.12,
      opacity: 0.85,
      x: 0.5,
      y: 0.88,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#000000",
      fit: "blur-fill",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.25,
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.9, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 48,
      x: 0.5,
      y: 0.45,
      maxWidthPct: 0.86,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.78,
      heightPct: 0.1,
      ...viz9x16,
    },
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view16x9.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}brand-default`,
    name: "Tayming Brand Default",
    description: "1080p • 3-line scroll lyrics + Detailed LED bars, tuned for 16:9 & 9:16",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createReelsSafePreset(): PresetData {
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top");
  const logo16x9 = getLogoPos("16:9", 0.11, "top-right");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.11 }),
    "safe-bottom",
    { x: 0.5, y: 0.68 }
  );

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#0b0d12",
      fit: "blur-fill",
      overlayMode: "vignette",
      overlayColor: "#000000",
      overlayOpacity: 0.48,
      vignetteSoftness: 0.6,
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.92, ...logo9x16 },
    style: {
      enabled: true,
      displayMode: "current-next",
      transitionEffect: "scroll",
      transitionMs: 260,
      inactiveOpacity: 0.45,
      fontFamily: "Segoe UI",
      fontSizePx: 54,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 3.5,
      shadowColor: "#000000",
      shadowDepth: 3,
      boxEnabled: true,
      boxColor: "#000000",
      boxOpacity: 0.4,
      x: 0.5,
      y: 0.45,
      maxWidthPct: 0.86,
    },
    visualizer: {
      enabled: true,
      style: "wave",
      colorMode: "gradient",
      gradientColors: ["#ff512f", "#f09819", "#ff0080"],
      gradientDirection: "horizontal",
      widthPct: 0.82,
      heightPct: 0.11,
      opacity: 0.9,
      ...viz9x16,
    },
  });

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      ...view9x16.background,
      fit: "cover",
    },
    logo: { enabled: true, widthPct: 0.11, opacity: 0.92, ...logo16x9 },
    style: {
      ...view9x16.style,
      fontSizePx: 56,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.8,
    },
    visualizer: {
      ...view9x16.visualizer,
      widthPct: 0.68,
      heightPct: 0.12,
      x: 0.5,
      y: 0.87,
    },
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view9x16.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}reels-safe`,
    name: "Reels / Shorts Safe",
    description: "1080p • 9:16 safe-zone layout, scroll-up lyrics, Sunset wave, blur-fill vignette",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "9:16",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createMinimalKaraokePreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.1, "bottom-right");
  const logo9x16 = getLogoPos("9:16", 0.15, "safe-bottom-right");

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#09090b",
      fit: "cover",
      overlayMode: "dim",
      overlayColor: "#000000",
      overlayOpacity: 0.45,
    },
    logo: { enabled: true, widthPct: 0.1, opacity: 0.75, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "three-line",
      transitionEffect: "scroll",
      transitionMs: 320,
      inactiveOpacity: 0.36,
      fontFamily: "Segoe UI",
      fontSizePx: 60,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#000000",
      outlineWidth: 2,
      shadowColor: "#000000",
      shadowDepth: 4,
      boxEnabled: false,
      x: 0.5,
      y: 0.5,
      maxWidthPct: 0.84,
    },
    visualizer: {
      enabled: false,
      style: "line",
      colorMode: "solid",
      color: "#ffffff",
      widthPct: 0.6,
      heightPct: 0.08,
      opacity: 0.7,
      x: 0.5,
      y: 0.88,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      ...view16x9.background,
      fit: "blur-fill",
    },
    logo: { enabled: true, widthPct: 0.15, opacity: 0.75, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 52,
      x: 0.5,
      y: 0.46,
      maxWidthPct: 0.86,
    },
    visualizer: view16x9.visualizer,
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view16x9.background,
    logo: view16x9.logo,
    style: view16x9.style,
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}minimal-karaoke`,
    name: "Minimal Karaoke",
    description: "1080p • Clean large 3-line scroll lyrics, visualizer hidden, 45% dim backdrop",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createNeonWavePreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.12, "top-left");
  const logo9x16 = getLogoPos("9:16", 0.18, "safe-top-left");
  const logo1x1 = getLogoPos("1:1", 0.14, "top-left");
  const viz9x16 = getSafePos(
    computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.14 }),
    "safe-bottom",
    { x: 0.5, y: 0.67 }
  );

  const neonColors = ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"];

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#090414",
      fit: "cover",
      effect: "high-contrast",
      effectIntensity: 0.55,
      overlayMode: "vignette",
      overlayColor: "#0a0218",
      overlayOpacity: 0.55,
      vignetteSoftness: 0.65,
    },
    logo: { enabled: true, widthPct: 0.12, opacity: 0.9, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "single",
      transitionEffect: "scroll",
      transitionMs: 220,
      fontFamily: "Impact",
      fontSizePx: 66,
      bold: false,
      textColorMode: "gradient",
      textColor: "#ffffff",
      textGradientColors: neonColors,
      textGradientDirection: "horizontal",
      outlineColor: "#080312",
      outlineWidth: 4,
      shadowColor: "#000000",
      shadowDepth: 4,
      boxEnabled: false,
      x: 0.5,
      y: 0.48,
      maxWidthPct: 0.86,
    },
    visualizer: {
      enabled: true,
      style: "wave",
      colorMode: "gradient",
      gradientColors: neonColors,
      gradientDirection: "horizontal",
      widthPct: 0.78,
      heightPct: 0.14,
      opacity: 0.92,
      x: 0.5,
      y: 0.86,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      ...view16x9.background,
      fit: "blur-fill",
    },
    logo: { enabled: true, widthPct: 0.18, opacity: 0.9, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 58,
      x: 0.5,
      y: 0.44,
      maxWidthPct: 0.88,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.86,
      heightPct: 0.14,
      ...viz9x16,
    },
  });

  const view1x1 = makeSavedView({
    customized: true,
    background: view16x9.background,
    logo: { enabled: true, widthPct: 0.14, opacity: 0.9, ...logo1x1 },
    style: {
      ...view16x9.style,
      fontSizePx: 60,
      x: 0.5,
      y: 0.47,
    },
    visualizer: {
      ...view16x9.visualizer,
      widthPct: 0.82,
      heightPct: 0.13,
      x: 0.5,
      y: 0.85,
    },
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}neon-wave`,
    name: "Neon Wave Studio",
    description: "1080p • Gradient headline lyrics, Neon wave visualizer, moody contrast backdrop",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

function createPhVideokePreset(): PresetData {
  const logo16x9 = getLogoPos("16:9", 0.11, "top-right");
  const logo9x16 = getLogoPos("9:16", 0.16, "safe-top-right");
  const logo1x1 = getLogoPos("1:1", 0.13, "top-right");

  const view16x9 = makeSavedView({
    customized: true,
    background: {
      mode: "image",
      color: "#071024",
      fit: "cover",
      overlayMode: "dim",
      overlayColor: "#000818",
      overlayOpacity: 0.42,
    },
    logo: { enabled: true, widthPct: 0.11, opacity: 0.85, ...logo16x9 },
    style: {
      enabled: true,
      displayMode: "videoke-2line",
      transitionEffect: "scroll",
      transitionMs: 240,
      inactiveOpacity: 0.85,
      fontFamily: "Segoe UI",
      fontSizePx: 58,
      bold: true,
      textColorMode: "solid",
      textColor: "#ffffff",
      outlineColor: "#001433",
      outlineWidth: 4.5,
      shadowColor: "#000000",
      shadowDepth: 4,
      boxEnabled: false,
      x: 0.5,
      y: 0.72,
      maxWidthPct: 0.86,
      karaokeEnabled: true,
      karaokeMode: "wipe",
      karaokeUnit: "syllable",
      karaokeHighlightColor: "#00b4ff",
      karaokeHighlightColorMode: "solid",
      karaokeHighlightGradientColors: ["#00b4ff", "#00e5ff", "#ffd400"],
      karaokeHighlightGradientDirection: "horizontal",
      karaokeLeadInMs: 80,
      karaokeCountdownEnabled: true,
      karaokeCountdownColor: "#ffd400",
    },
    visualizer: {
      enabled: false,
      style: "led-bars",
      detailMode: "detailed",
      colorMode: "gradient",
      gradientColors: ["#00b4ff", "#00e5ff", "#ffd400"],
      gradientDirection: "horizontal",
      widthPct: 0.65,
      heightPct: 0.1,
      opacity: 0.8,
      x: 0.5,
      y: 0.91,
    },
  });

  const view9x16 = makeSavedView({
    customized: true,
    background: {
      ...view16x9.background,
      fit: "blur-fill",
    },
    logo: { enabled: true, widthPct: 0.16, opacity: 0.85, ...logo9x16 },
    style: {
      ...view16x9.style,
      fontSizePx: 50,
      x: 0.5,
      y: 0.56,
      maxWidthPct: 0.88,
    },
    visualizer: view16x9.visualizer,
  });

  const view1x1 = makeSavedView({
    customized: false,
    background: view16x9.background,
    logo: { enabled: true, widthPct: 0.13, opacity: 0.85, ...logo1x1 },
    style: {
      ...view16x9.style,
      fontSizePx: 54,
      x: 0.5,
      y: 0.68,
    },
    visualizer: view16x9.visualizer,
  });

  return {
    id: `${BUILTIN_PRESET_PREFIX}ph-videoke`,
    name: "PH Videoke Classic",
    description:
      "1080p • Classic 2-line alternating videoke, smooth syllable blue wipe, ● ● ● countdown",
    builtIn: true,
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    resolution: "1080p",
    aspectRatio: "16:9",
    views: {
      "16:9": view16x9,
      "9:16": view9x16,
      "1:1": view1x1,
    },
  };
}

export const BUILTIN_PRESETS: readonly PresetData[] = [
  createBrandDefaultPreset(),
  createReelsSafePreset(),
  createMinimalKaraokePreset(),
  createNeonWavePreset(),
  createPhVideokePreset(),
];

export function getBuiltInPresetById(id: string): PresetData | undefined {
  return BUILTIN_PRESETS.find((p) => p.id === id);
}
