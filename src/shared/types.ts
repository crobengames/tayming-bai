import { clampNumber, normalizeHexColor } from "./colorUtils.js";
import { BUNDLED_FONT_DEFINITIONS } from "./fonts.js";
import type { ParticlesConfig } from "./particleConfig.js";

export {
  DEFAULT_PARTICLES_CONFIG,
  MAX_PARTICLE_GRADIENT_COLORS,
  PARTICLE_CATEGORY_LABELS,
  PARTICLE_COUNT_MAX,
  PARTICLE_COUNT_MIN,
  PARTICLE_EFFECT_OPTIONS,
  PARTICLE_HEAT_WARP_MAX,
  PARTICLE_HEAT_WARP_MIN,
  PARTICLE_OPACITY_MAX,
  PARTICLE_OPACITY_MIN,
  PARTICLE_PRESET_DEFAULTS,
  PARTICLE_PRESET_PALETTES,
  PARTICLE_SEED_MAX,
  PARTICLE_SEED_MIN,
  PARTICLE_SIZE_MAX,
  PARTICLE_SIZE_MIN,
  PARTICLE_SPEED_MAX,
  PARTICLE_SPEED_MIN,
  PARTICLE_WIND_MAX,
  PARTICLE_WIND_MIN,
  applyParticleEffectDefaults,
  generateRandomParticleSeed,
  normalizeParticlesConfig,
  type ParticleColorMode,
  type ParticleEffectCategory,
  type ParticleEffectDefaults,
  type ParticleEffectType,
  type ParticleGradientDirection,
  type ParticlesConfig,
} from "./particleConfig.js";

export type AspectRatio = "16:9" | "9:16" | "1:1";
export type VideoResolution = "720p" | "1080p";
export type DisplayMode = "single" | "current-next" | "three-line" | "videoke-2line";
export type TransitionEffect = "fade" | "scroll" | "none";
export type KaraokeEffectMode = "wipe" | "step";
export type KaraokeTimingUnit = "syllable" | "word";
export type BackgroundFit = "cover" | "contain" | "blur-fill";
export type BackgroundOverlayMode = "none" | "dim" | "vignette";
export type BackgroundEffect =
  | "original"
  | "desaturate"
  | "color-tint"
  | "hue-shift"
  | "duotone"
  | "sepia"
  | "blur"
  | "mosaic"
  | "mirror"
  | "tile"
  | "invert"
  | "high-contrast"
  | "posterize";
export type BackgroundMirrorMode = "flip-h" | "flip-v" | "split-lr" | "quad";
export type TextAlign = "left" | "center" | "right";
export type AlignmentSpeed = "fast" | "balanced" | "accurate";
export type VisualizerStyle =
  | "bars"
  | "mirror-bars"
  | "wave"
  | "line"
  | "spectrum-area"
  | "mirror-spectrum"
  | "led-bars"
  | "mirror-led-bars"
  | "radial";

export type VisualizerDetailMode = "smooth" | "detailed";

export const VISUALIZER_STYLE_OPTIONS: ReadonlyArray<{
  id: VisualizerStyle;
  label: string;
  description: string;
}> = [
  { id: "bars", label: "Bars", description: "Vertical frequency bars / stepped EQ spectrum" },
  { id: "mirror-bars", label: "Mirror Bars", description: "Symmetric mirrored frequency bars" },
  { id: "wave", label: "Wave", description: "Mirrored waveform columns / stereo wave ribbon" },
  { id: "line", label: "Line", description: "Smooth flowing curve / stereo oscilloscope trace" },
  { id: "spectrum-area", label: "Spectrum", description: "Filled frequency mountain curve" },
  { id: "mirror-spectrum", label: "Mirror Spec", description: "Symmetric mirrored frequency mountain" },
  { id: "led-bars", label: "LED Bars", description: "Segmented retro LED bars with peak caps" },
  { id: "mirror-led-bars", label: "Mirror LED", description: "Mirrored segmented LED bars with peak caps" },
  { id: "radial", label: "Radial Ring", description: "Circular spectrum bars around a ring" },
] as const;

export const VISUALIZER_DETAIL_OPTIONS: ReadonlyArray<{
  id: VisualizerDetailMode;
  label: string;
  description: string;
}> = [
  {
    id: "smooth",
    label: "Smooth",
    description: "Clean stylized look (discrete bars, wave columns, smooth curve)",
  },
  {
    id: "detailed",
    label: "Detailed",
    description: "High-detail stereo & raw FFT look (stepped EQ, translucent ribbon, twin-wire trace)",
  },
] as const;

const VALID_VISUALIZER_STYLES = new Set<VisualizerStyle>(
  VISUALIZER_STYLE_OPTIONS.map((opt) => opt.id)
);

export const VISUALIZER_MIN_HEIGHT_PCT = 0.04;
export const VISUALIZER_MAX_HEIGHT_PCT = 0.85;
export type GradientDirection = "horizontal" | "vertical";
export type ExportFadeMode = "audio" | "audio-video";
export type OverlayLayerId =
  | "particles"
  | "logo"
  | "visualizer"
  | "lyrics"
  | "titleCard"
  | "endCard";
export type TitleCardBehavior = "auto" | "manual" | "always";
export type EndCardBehavior = "auto" | "manual";
export type TitleCardTransition = "fade" | "slide-up" | "slide-down" | "zoom" | "none";

export const DEFAULT_LAYER_ORDER: readonly OverlayLayerId[] = [
  "particles",
  "visualizer",
  "lyrics",
  "titleCard",
  "endCard",
  "logo",
] as const;

export const OVERLAY_LAYER_META: Record<
  OverlayLayerId,
  { label: string; shortLabel: string }
> = {
  particles: { label: "Particles (Midground)", shortLabel: "Particles" },
  logo: { label: "Logo", shortLabel: "Logo" },
  visualizer: { label: "Audio Visualizer", shortLabel: "Visualizer" },
  lyrics: { label: "Lyrics", shortLabel: "Lyrics" },
  titleCard: { label: "Title Card", shortLabel: "Title" },
  endCard: { label: "End Card", shortLabel: "End" },
};

export const DEFAULT_FADE_DURATION_SEC = 1.5;
export const MIN_FADE_DURATION_SEC = 0.1;
export const MAX_FADE_DURATION_SEC = 15;
export const MIN_KARAOKE_LEAD_IN_MS = -1000;
export const MAX_KARAOKE_LEAD_IN_MS = 1000;

export const MAX_GRADIENT_COLORS = 8;

export const FALLBACK_MODEL_CHAIN = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
] as const;

export const DEFAULT_GEMINI_MODEL = FALLBACK_MODEL_CHAIN[0];

export const GEMINI_MODEL_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "gemini-helium", label: "gemini-helium (Default — fast & accurate)" },
  { id: "gemini-4-hydrogen", label: "gemini-4-hydrogen (Fast general multimodal)" },
  { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fastest / lowest cost)" },
  { id: "gemini-4-neon", label: "gemini-4-neon (Higher accuracy for tricky songs)" },
  {
    id: "gemini-transcribe-1",
    label: "gemini-transcribe-1 (Dedicated speech-to-text, auto-gen only)",
  },
];

export type LyricJobStage =
  | "uploading"
  | "analyzing"
  | "streaming"
  | "fallback"
  | "done"
  | "error"
  | "cancelled";

export interface LyricJobProgress {
  jobId: string;
  status: "running" | "done" | "error" | "cancelled";
  stage: LyricJobStage;
  progress: number; // 0..100
  message: string;
  activeModel?: string;
  attemptIndex?: number;
  totalAttempts?: number;
  linesReceived?: number;
  totalLines?: number;
  fallbackNotice?: string;
  cues?: LyricCue[];
  modelUsed?: string;
  error?: string;
}

export interface ExportJobProgress {
  status: "running" | "done" | "error" | "cancelled";
  progress: number; // 0..100
  message?: string;
  error?: string;
  downloadName?: string;
  savedPath?: string;
  downloadUrl?: string;
}

export interface LyricWordTiming {
  text: string;
  startSec: number;
  endSec: number;
}

export interface LyricCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  /** Optional per-word or per-syllable timed tokens (Gemini Word Sync, Enhanced LRC, or manual edits). */
  words?: LyricWordTiming[];
  /** Optional per-cue font family override. When omitted, inherits LyricsStyleConfig.fontFamily. */
  fontFamily?: string;
}

export interface MediaAsset {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  kind: "audio" | "image" | "logo";
  url: string;
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  width?: number;
  height?: number;
}

export interface BackgroundConfig {
  mode: "color" | "image";
  imageVisible: boolean;
  color: string;
  imageAssetId?: string;
  fit: BackgroundFit;
  dimOpacity: number; // 0..0.9 (legacy alias synced with overlayMode === "dim")
  overlayMode: BackgroundOverlayMode;
  overlayColor: string;
  overlayOpacity: number; // 0..0.9
  vignetteSoftness: number; // 0.15..0.95
  effect: BackgroundEffect;
  effectIntensity: number; // 0..1
  effectColor: string; // tint color or duotone shadow color
  effectSecondaryColor: string; // duotone highlight color
  hueDegrees: number; // 0..360
  mosaicSize: number; // 4..64 px
  mirrorMode: BackgroundMirrorMode;
  tileCount: number; // 2..6
  posterizeLevels: number; // 2..12
  scale: number; // 0.25..5.0
  offsetX: number; // -1.0..1.0
  offsetY: number; // -1.0..1.0
  rotation: number; // -180..180 degrees
}

export interface LogoConfig {
  enabled: boolean;
  assetId?: string;
  x: number; // normalized -0.5..1.5 (center anchor; negative/overflow allowed for padded logos)
  y: number; // normalized -0.5..1.5 (center anchor; negative/overflow allowed for padded logos)
  widthPct: number; // 0.04..0.5 fraction of video width
  opacity: number; // 0..1
}

export interface LyricsStyleConfig {
  enabled: boolean;
  displayMode: DisplayMode;
  transitionEffect: TransitionEffect;
  transitionMs: number; // 100..600
  inactiveOpacity: number; // 0.2..0.75
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  fontFamily: string;
  monochromeEmoji: boolean;
  fontSizePx: number; // relative to 1080p short/reference height (scaled cleanly on export & preview)
  bold: boolean;
  textColor: string;
  textColorMode: "solid" | "gradient";
  textGradientColors: string[]; // 2..8 hex colors (applied to active line)
  textGradientDirection: GradientDirection;
  align: TextAlign;
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowColor: string;
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  fadeMs: number; // kept in sync with transitionMs for backwards compatibility
  karaokeEnabled: boolean;
  karaokeMode: KaraokeEffectMode;
  karaokeUnit: KaraokeTimingUnit;
  karaokeHighlightColor: string;
  karaokeHighlightColorMode: "solid" | "gradient";
  karaokeHighlightGradientColors: string[];
  karaokeHighlightGradientDirection: GradientDirection;
  karaokeLeadInMs: number; // -1000..1000ms (+ = earlier anticipation, - = delayed later; 0 = exact beat)
  karaokeCountdownEnabled: boolean;
  karaokeCountdownColor: string;
}

export interface VisualizerConfig {
  enabled: boolean;
  style: VisualizerStyle;
  detailMode?: VisualizerDetailMode;
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  widthPct: number; // 0.2..1 fraction of video width
  heightPct: number; // 0.05..0.85 fraction of video height
  color: string; // solid color
  colorMode: "solid" | "gradient";
  gradientColors: string[]; // 2..8 hex colors
  gradientDirection: GradientDirection;
  opacity: number; // 0.1..1
}

export interface TitleCardText {
  title: string;
  subtext: string;
}

export interface CardVisualStyleConfig {
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  align: TextAlign;
  fontFamily: string;
  monochromeEmoji: boolean;
  titleFontSizePx: number; // relative to 1080p short edge
  titleBold: boolean;
  titleColor: string;
  titleColorMode: "solid" | "gradient";
  titleGradientColors: string[]; // 2..8 hex colors
  titleGradientDirection: GradientDirection;
  subtextFontSizePx: number; // relative to 1080p short edge
  subtextBold: boolean;
  subtextColor: string;
  subtextOpacity: number; // 0.2..1
  subtextGapPx: number; // 0..64 (relative to 1080p short edge)
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowColor: string;
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
}

export interface TitleCardConfig extends CardVisualStyleConfig {
  enabled: boolean;
  behavior: TitleCardBehavior;
  minDurationSec: number; // 0.5..15 (default 2.0)
  skipIfIntroTooShort: boolean; // default true
  manualDurationSec: number; // 0.5..60 (default 4.0)
  transitionEffect: TitleCardTransition; // default "fade"
  transitionMs: number; // 100..2000 (default 500)
  animateIn: boolean; // default false (starts visible at clip start, fades out by default)
}

export interface EndCardConfig extends CardVisualStyleConfig {
  enabled: boolean;
  behavior: EndCardBehavior;
  minDurationSec: number; // 0.5..15 (default 2.0)
  skipIfOutroTooShort: boolean; // default true
  manualDurationSec: number; // 0.5..60 (default 4.0)
  transitionEffect: TitleCardTransition; // default "fade"
  transitionMs: number; // 100..2000 (default 500)
  animateOut: boolean; // default false (fades in after last lyric, holds through final frame)
}

export interface ExportConfig {
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  fps: 30;
  offsetMs: number;
  outputName: string;
  artist?: string;
  title?: string;
  year?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  /** Legacy single-checkbox fade edges flag (kept for backwards compatibility) */
  trimFadeEdges?: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
}

export function stripMp4Extension(name: string): string {
  return (name || "").replace(/\.mp4$/i, "").trim();
}

export function getCurrentYearString(): string {
  return String(new Date().getFullYear());
}

export interface SavedMediaMeta {
  fileName: string; // relative filename inside project media/
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  width?: number;
  height?: number;
}

export interface SavedProjectView {
  customized: boolean;
  background: Omit<BackgroundConfig, "imageAssetId">;
  particles?: ParticlesConfig;
  logo: Omit<LogoConfig, "assetId">;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard?: TitleCardConfig;
  endCard?: EndCardConfig;
  layerOrder?: OverlayLayerId[];
  media?: {
    backgroundImage?: SavedMediaMeta;
    logoImage?: SavedMediaMeta;
  };
}

export interface SaveProjectViewPayload {
  customized: boolean;
  background: BackgroundConfig;
  particles?: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard?: TitleCardConfig;
  endCard?: EndCardConfig;
  layerOrder?: OverlayLayerId[];
}

export interface LoadedProjectViewAssets {
  bgAsset: MediaAsset | null;
  logoAsset: MediaAsset | null;
}

export interface ProjectData {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  languageCode: string;
  customLanguage: string;
  pastedLyrics: string;
  cues: LyricCue[];
  titleCardText?: TitleCardText;
  endCardText?: TitleCardText;
  background: Omit<BackgroundConfig, "imageAssetId">;
  particles?: ParticlesConfig;
  logo: Omit<LogoConfig, "assetId">;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard?: TitleCardConfig;
  endCard?: EndCardConfig;
  layerOrder?: OverlayLayerId[];
  exportConfig: ExportConfig;
  views?: Record<AspectRatio, SavedProjectView>;
  media: {
    audio?: SavedMediaMeta;
    backgroundImage?: SavedMediaMeta;
    logoImage?: SavedMediaMeta;
  };
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  cueCount: number;
  audioName?: string;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  customizedRatios?: AspectRatio[];
}

export interface SaveProjectPayload {
  name: string;
  languageCode: string;
  customLanguage: string;
  pastedLyrics: string;
  cues: LyricCue[];
  titleCardText?: TitleCardText;
  endCardText?: TitleCardText;
  background: BackgroundConfig;
  particles?: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard?: TitleCardConfig;
  endCard?: EndCardConfig;
  layerOrder?: OverlayLayerId[];
  exportConfig: ExportConfig;
  views?: Record<AspectRatio, SaveProjectViewPayload>;
  audioAssetId?: string;
}

export interface LoadedProjectResponse {
  project: ProjectData;
  audioAsset: MediaAsset | null;
  bgAsset: MediaAsset | null;
  logoAsset: MediaAsset | null;
  viewAssets?: Record<AspectRatio, LoadedProjectViewAssets>;
}

export interface ExportLocationInfo {
  exportDir: string;
  defaultExportDir: string;
  recentExportDirs: string[];
}

export interface ExportCheckResponse {
  targetPath: string;
  exists: boolean;
  fileName: string;
  dir: string;
}

export interface ProjectsListResponse {
  projects: ProjectSummary[];
  projectsDir: string;
  defaultProjectsDir: string;
  recentDirs: string[];
}

export type SavedPresetView = SavedProjectView;
type SavePresetViewPayload = SaveProjectViewPayload;
export type LoadedPresetViewAssets = LoadedProjectViewAssets;

export interface PresetData {
  id: string;
  name: string;
  description?: string;
  builtIn?: boolean;
  createdAt: string;
  updatedAt: string;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  endCardText?: TitleCardText;
  views: Record<AspectRatio, SavedPresetView>;
}

export interface PresetSummary {
  id: string;
  name: string;
  description?: string;
  builtIn: boolean;
  isDefault: boolean;
  updatedAt: string;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  customizedRatios: AspectRatio[];
  hasBackgroundImage: boolean;
  hasLogoImage: boolean;
  lyricsEnabled: boolean;
  visualizerEnabled: boolean;
  particlesEnabled?: boolean;
  titleCardEnabled?: boolean;
  endCardEnabled?: boolean;
}

export interface SavePresetPayload {
  name: string;
  description?: string;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  endCardText?: TitleCardText;
  views: Record<AspectRatio, SavePresetViewPayload>;
  includeBackgroundImage?: boolean;
  includeLogoImage?: boolean;
}

export interface LoadedPresetResponse {
  preset: PresetData;
  viewAssets: Record<AspectRatio, LoadedPresetViewAssets>;
}

export interface PresetsLocationInfo {
  presetsDir: string;
  defaultPresetsDir: string;
  recentDirs: string[];
}

export interface PresetsListResponse extends PresetsLocationInfo {
  presets: PresetSummary[];
  defaultPresetId: string | null;
}

type PresetApplyScope = "all" | "current";

export interface PresetApplyOptions {
  scope: PresetApplyScope;
  applyResolution: boolean;
  applyLyrics: boolean;
  applyTitleCard?: boolean;
  applyEndCard?: boolean;
  applyVisualizer: boolean;
  applyParticles?: boolean;
  applyLogo: boolean;
  applyBackground: boolean;
  applyBundledImages: boolean;
}

interface LanguageOption {
  code: string;
  label: string;
  bcp47?: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "ceb", label: "Cebuano (Bisaya)", bcp47: "ceb" },
  { code: "auto", label: "Auto-detect" },
  { code: "en", label: "English", bcp47: "en-US" },
  { code: "fil", label: "Tagalog / Filipino", bcp47: "fil-PH" },
  { code: "hil", label: "Hiligaynon (Ilonggo)" },
  { code: "ilo", label: "Ilokano" },
  { code: "es", label: "Spanish", bcp47: "es-419" },
  { code: "ja", label: "Japanese", bcp47: "ja-JP" },
  { code: "ko", label: "Korean", bcp47: "ko-KR" },
  { code: "zh", label: "Chinese (Mandarin)", bcp47: "cmn-Hans-CN" },
  { code: "custom", label: "Custom language..." },
];

export const DEFAULT_LANGUAGE_CODE = "ceb";

export const FONT_OPTIONS: string[] = [
  ...BUNDLED_FONT_DEFINITIONS.map((f) => f.family),
  "Segoe UI",
  "Arial",
  "Trebuchet MS",
  "Verdana",
  "Georgia",
  "Calibri",
  "Impact",
  "Courier New",
];

export const DEFAULT_BACKGROUND_CONFIG: BackgroundConfig = {
  mode: "color",
  imageVisible: true,
  color: "#000000",
  fit: "cover",
  dimOpacity: 0,
  overlayMode: "none",
  overlayColor: "#000000",
  overlayOpacity: 0.4,
  vignetteSoftness: 0.55,
  effect: "original",
  effectIntensity: 1,
  effectColor: "#3771c8",
  effectSecondaryColor: "#ff6600",
  hueDegrees: 180,
  mosaicSize: 16,
  mirrorMode: "flip-h",
  tileCount: 3,
  posterizeLevels: 5,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

export const DEFAULT_LOGO_CONFIG: LogoConfig = {
  enabled: false,
  x: 0.9,
  y: 0.12,
  widthPct: 0.12,
  opacity: 0.9,
};

export const DEFAULT_LYRICS_STYLE: LyricsStyleConfig = {
  enabled: true,
  displayMode: "three-line",
  transitionEffect: "scroll",
  transitionMs: 280,
  inactiveOpacity: 0.42,
  x: 0.5,
  y: 0.5,
  maxWidthPct: 0.82,
  fontFamily: "Segoe UI",
  monochromeEmoji: true,
  fontSizePx: 52,
  bold: true,
  textColor: "#ffffff",
  textColorMode: "solid",
  textGradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  textGradientDirection: "horizontal",
  align: "center",
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "#000000",
  shadowDepth: 0,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
  fadeMs: 280,
  karaokeEnabled: false,
  karaokeMode: "wipe",
  karaokeUnit: "syllable",
  karaokeHighlightColor: "#00b4ff",
  karaokeHighlightColorMode: "solid",
  karaokeHighlightGradientColors: ["#00b4ff", "#00e5ff", "#ffd400"],
  karaokeHighlightGradientDirection: "horizontal",
  karaokeLeadInMs: 0,
  karaokeCountdownEnabled: false,
  karaokeCountdownColor: "#ffd400",
};

export const DEFAULT_VISUALIZER_CONFIG: VisualizerConfig = {
  enabled: true,
  style: "led-bars",
  detailMode: "detailed",
  x: 0.5,
  y: 0.88,
  widthPct: 0.65,
  heightPct: 0.12,
  color: "#ff6600",
  colorMode: "gradient",
  gradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  gradientDirection: "horizontal",
  opacity: 0.85,
};

export const DEFAULT_TITLE_CARD_TEXT: TitleCardText = {
  title: "",
  subtext: "",
};

export const DEFAULT_END_CARD_TEXT: TitleCardText = {
  title: "",
  subtext: "",
};

export const DEFAULT_END_CARD_SEED_TEXT: TitleCardText = {
  title: "Thanks for watching!",
  subtext: "Like & Subscribe",
};

const DEFAULT_CARD_VISUAL_STYLE: CardVisualStyleConfig = {
  x: 0.5,
  y: 0.5,
  maxWidthPct: 0.82,
  align: "center",
  fontFamily: "Segoe UI",
  monochromeEmoji: true,
  titleFontSizePx: 64,
  titleBold: true,
  titleColor: "#ffffff",
  titleColorMode: "solid",
  titleGradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  titleGradientDirection: "horizontal",
  subtextFontSizePx: 34,
  subtextBold: false,
  subtextColor: "#e5e5e5",
  subtextOpacity: 0.85,
  subtextGapPx: 14,
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "#000000",
  shadowDepth: 0,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
};

export const DEFAULT_TITLE_CARD_CONFIG: TitleCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfIntroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateIn: false,
};

export const DEFAULT_END_CARD_CONFIG: EndCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfOutroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateOut: false,
};

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  resolution: "1080p",
  aspectRatio: "16:9",
  fps: 30,
  offsetMs: 0,
  outputName: "tayming-bai-video",
  artist: "",
  title: "tayming-bai-video",
  year: getCurrentYearString(),
  fadeInEnabled: false,
  fadeInSec: DEFAULT_FADE_DURATION_SEC,
  fadeOutEnabled: false,
  fadeOutSec: DEFAULT_FADE_DURATION_SEC,
  fadeMode: "audio",
};

function cloneGradientColors(
  raw: unknown,
  fallback: readonly string[]
): string[] {
  if (Array.isArray(raw) && raw.length >= 2) {
    return raw
      .slice(0, MAX_GRADIENT_COLORS)
      .map((c, idx) =>
        normalizeHexColor(typeof c === "string" ? c : undefined, fallback[idx % fallback.length])
      );
  }
  return [...fallback];
}

export function normalizeLyricsStyleConfig(
  raw?: Partial<LyricsStyleConfig> | null
): LyricsStyleConfig {
  const src = raw ?? {};
  const rawTransitionMs =
    typeof src.transitionMs === "number"
      ? src.transitionMs
      : typeof src.fadeMs === "number"
        ? src.fadeMs
        : DEFAULT_LYRICS_STYLE.transitionMs;
  const transitionMs = Math.round(
    clampNumber(rawTransitionMs, 0, 1500, DEFAULT_LYRICS_STYLE.transitionMs)
  );
  const displayMode: DisplayMode =
    src.displayMode === "single" ||
    src.displayMode === "current-next" ||
    src.displayMode === "three-line" ||
    src.displayMode === "videoke-2line"
      ? src.displayMode
      : DEFAULT_LYRICS_STYLE.displayMode;
  const transitionEffect: TransitionEffect =
    src.transitionEffect === "fade" ||
    src.transitionEffect === "scroll" ||
    src.transitionEffect === "none"
      ? src.transitionEffect
      : DEFAULT_LYRICS_STYLE.transitionEffect;
  const align: TextAlign =
    src.align === "left" || src.align === "right" || src.align === "center"
      ? src.align
      : DEFAULT_LYRICS_STYLE.align;

  return {
    ...DEFAULT_LYRICS_STYLE,
    ...src,
    enabled: src.enabled !== false,
    displayMode,
    transitionEffect,
    transitionMs,
    fadeMs: transitionMs,
    inactiveOpacity: clampNumber(
      src.inactiveOpacity ?? DEFAULT_LYRICS_STYLE.inactiveOpacity,
      0.1,
      1,
      DEFAULT_LYRICS_STYLE.inactiveOpacity
    ),
    x: clampNumber(src.x ?? DEFAULT_LYRICS_STYLE.x, 0, 1, DEFAULT_LYRICS_STYLE.x),
    y: clampNumber(src.y ?? DEFAULT_LYRICS_STYLE.y, 0, 1, DEFAULT_LYRICS_STYLE.y),
    maxWidthPct: clampNumber(
      src.maxWidthPct ?? DEFAULT_LYRICS_STYLE.maxWidthPct,
      0.2,
      1,
      DEFAULT_LYRICS_STYLE.maxWidthPct
    ),
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : DEFAULT_LYRICS_STYLE.fontFamily,
    monochromeEmoji: src.monochromeEmoji !== false,
    fontSizePx: Math.round(
      clampNumber(
        src.fontSizePx ?? DEFAULT_LYRICS_STYLE.fontSizePx,
        12,
        200,
        DEFAULT_LYRICS_STYLE.fontSizePx
      )
    ),
    bold: src.bold !== false,
    textColor: normalizeHexColor(src.textColor, DEFAULT_LYRICS_STYLE.textColor),
    textColorMode: src.textColorMode === "gradient" ? "gradient" : "solid",
    textGradientColors: cloneGradientColors(
      src.textGradientColors,
      DEFAULT_LYRICS_STYLE.textGradientColors
    ),
    textGradientDirection: src.textGradientDirection === "vertical" ? "vertical" : "horizontal",
    align,
    outlineColor: normalizeHexColor(src.outlineColor, DEFAULT_LYRICS_STYLE.outlineColor),
    outlineWidth: clampNumber(
      src.outlineWidth ?? DEFAULT_LYRICS_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_LYRICS_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(src.shadowColor, DEFAULT_LYRICS_STYLE.shadowColor),
    shadowDepth: clampNumber(
      src.shadowDepth ?? DEFAULT_LYRICS_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_LYRICS_STYLE.shadowDepth
    ),
    boxEnabled: Boolean(src.boxEnabled),
    boxColor: normalizeHexColor(src.boxColor, DEFAULT_LYRICS_STYLE.boxColor),
    boxOpacity: clampNumber(
      src.boxOpacity ?? DEFAULT_LYRICS_STYLE.boxOpacity,
      0,
      1,
      DEFAULT_LYRICS_STYLE.boxOpacity
    ),
    karaokeEnabled: Boolean(src.karaokeEnabled),
    karaokeMode: src.karaokeMode === "step" ? "step" : "wipe",
    karaokeUnit: src.karaokeUnit === "word" ? "word" : "syllable",
    karaokeHighlightColor: normalizeHexColor(
      src.karaokeHighlightColor,
      DEFAULT_LYRICS_STYLE.karaokeHighlightColor
    ),
    karaokeHighlightColorMode:
      src.karaokeHighlightColorMode === "gradient" ? "gradient" : "solid",
    karaokeHighlightGradientColors: cloneGradientColors(
      src.karaokeHighlightGradientColors,
      DEFAULT_LYRICS_STYLE.karaokeHighlightGradientColors
    ),
    karaokeHighlightGradientDirection:
      src.karaokeHighlightGradientDirection === "vertical" ? "vertical" : "horizontal",
    karaokeLeadInMs: Math.round(
      clampNumber(
        src.karaokeLeadInMs ?? DEFAULT_LYRICS_STYLE.karaokeLeadInMs,
        MIN_KARAOKE_LEAD_IN_MS,
        MAX_KARAOKE_LEAD_IN_MS,
        DEFAULT_LYRICS_STYLE.karaokeLeadInMs
      )
    ),
    karaokeCountdownEnabled: Boolean(src.karaokeCountdownEnabled),
    karaokeCountdownColor: normalizeHexColor(
      src.karaokeCountdownColor,
      DEFAULT_LYRICS_STYLE.karaokeCountdownColor
    ),
  };
}

export function normalizeVisualizerConfig(
  raw?: Partial<VisualizerConfig> | null
): VisualizerConfig {
  const src = raw ?? {};
  const rawStyle = src.style as string | undefined;
  let style: VisualizerStyle = DEFAULT_VISUALIZER_CONFIG.style;
  let detailMode: VisualizerDetailMode =
    src.detailMode === "detailed"
      ? "detailed"
      : src.detailMode === "smooth"
        ? "smooth"
        : rawStyle === undefined
          ? (DEFAULT_VISUALIZER_CONFIG.detailMode ?? "detailed")
          : "smooth";

  // Seamless migration for any saved projects/presets using intermediate style IDs
  if (rawStyle === "ribbon") {
    style = "wave";
    detailMode = "detailed";
  } else if (rawStyle === "oscilloscope") {
    style = "line";
    detailMode = "detailed";
  } else if (typeof rawStyle === "string" && VALID_VISUALIZER_STYLES.has(rawStyle as VisualizerStyle)) {
    style = rawStyle as VisualizerStyle;
  }

  return {
    ...DEFAULT_VISUALIZER_CONFIG,
    ...src,
    enabled: Boolean(src.enabled ?? DEFAULT_VISUALIZER_CONFIG.enabled),
    style,
    detailMode,
    x: clampNumber(src.x ?? DEFAULT_VISUALIZER_CONFIG.x, 0, 1, DEFAULT_VISUALIZER_CONFIG.x),
    y: clampNumber(src.y ?? DEFAULT_VISUALIZER_CONFIG.y, 0, 1, DEFAULT_VISUALIZER_CONFIG.y),
    widthPct: clampNumber(
      src.widthPct ?? DEFAULT_VISUALIZER_CONFIG.widthPct,
      0.1,
      1,
      DEFAULT_VISUALIZER_CONFIG.widthPct
    ),
    heightPct: clampNumber(
      src.heightPct ?? DEFAULT_VISUALIZER_CONFIG.heightPct,
      VISUALIZER_MIN_HEIGHT_PCT,
      VISUALIZER_MAX_HEIGHT_PCT,
      DEFAULT_VISUALIZER_CONFIG.heightPct
    ),
    color: normalizeHexColor(src.color, DEFAULT_VISUALIZER_CONFIG.color),
    colorMode: src.colorMode === "solid" ? "solid" : "gradient",
    gradientColors: cloneGradientColors(
      src.gradientColors,
      DEFAULT_VISUALIZER_CONFIG.gradientColors
    ),
    gradientDirection: src.gradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(
      src.opacity ?? DEFAULT_VISUALIZER_CONFIG.opacity,
      0.05,
      1,
      DEFAULT_VISUALIZER_CONFIG.opacity
    ),
  };
}

export function normalizeTitleCardText(
  raw?: Partial<TitleCardText> | null
): TitleCardText {
  const src = raw ?? {};
  return {
    title: typeof src.title === "string" ? src.title : "",
    subtext: typeof src.subtext === "string" ? src.subtext : "",
  };
}

function normalizeCardVisualFields(
  raw?: Partial<CardVisualStyleConfig> | null
): CardVisualStyleConfig {
  const src = raw ?? {};
  const align: TextAlign =
    src.align === "left" || src.align === "right" || src.align === "center"
      ? src.align
      : DEFAULT_CARD_VISUAL_STYLE.align;

  return {
    x: clampNumber(src.x ?? DEFAULT_CARD_VISUAL_STYLE.x, 0, 1, DEFAULT_CARD_VISUAL_STYLE.x),
    y: clampNumber(src.y ?? DEFAULT_CARD_VISUAL_STYLE.y, 0, 1, DEFAULT_CARD_VISUAL_STYLE.y),
    maxWidthPct: clampNumber(
      src.maxWidthPct ?? DEFAULT_CARD_VISUAL_STYLE.maxWidthPct,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.maxWidthPct
    ),
    align,
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : DEFAULT_CARD_VISUAL_STYLE.fontFamily,
    monochromeEmoji: src.monochromeEmoji !== false,
    titleFontSizePx: Math.round(
      clampNumber(
        src.titleFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.titleFontSizePx,
        20,
        200,
        DEFAULT_CARD_VISUAL_STYLE.titleFontSizePx
      )
    ),
    titleBold:
      typeof src.titleBold === "boolean" ? src.titleBold : DEFAULT_CARD_VISUAL_STYLE.titleBold,
    titleColor: normalizeHexColor(src.titleColor, DEFAULT_CARD_VISUAL_STYLE.titleColor),
    titleColorMode: src.titleColorMode === "gradient" ? "gradient" : "solid",
    titleGradientColors: cloneGradientColors(
      src.titleGradientColors,
      DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    titleGradientDirection:
      src.titleGradientDirection === "vertical" ? "vertical" : "horizontal",
    subtextFontSizePx: Math.round(
      clampNumber(
        src.subtextFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx,
        14,
        140,
        DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx
      )
    ),
    subtextBold:
      typeof src.subtextBold === "boolean"
        ? src.subtextBold
        : DEFAULT_CARD_VISUAL_STYLE.subtextBold,
    subtextColor: normalizeHexColor(src.subtextColor, DEFAULT_CARD_VISUAL_STYLE.subtextColor),
    subtextOpacity: clampNumber(
      src.subtextOpacity ?? DEFAULT_CARD_VISUAL_STYLE.subtextOpacity,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.subtextOpacity
    ),
    subtextGapPx: Math.round(
      clampNumber(
        src.subtextGapPx ?? DEFAULT_CARD_VISUAL_STYLE.subtextGapPx,
        0,
        64,
        DEFAULT_CARD_VISUAL_STYLE.subtextGapPx
      )
    ),
    outlineColor: normalizeHexColor(src.outlineColor, DEFAULT_CARD_VISUAL_STYLE.outlineColor),
    outlineWidth: clampNumber(
      src.outlineWidth ?? DEFAULT_CARD_VISUAL_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(src.shadowColor, DEFAULT_CARD_VISUAL_STYLE.shadowColor),
    shadowDepth: clampNumber(
      src.shadowDepth ?? DEFAULT_CARD_VISUAL_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.shadowDepth
    ),
    boxEnabled: Boolean(src.boxEnabled),
    boxColor: normalizeHexColor(src.boxColor, DEFAULT_CARD_VISUAL_STYLE.boxColor),
    boxOpacity: clampNumber(
      src.boxOpacity ?? DEFAULT_CARD_VISUAL_STYLE.boxOpacity,
      0,
      1,
      DEFAULT_CARD_VISUAL_STYLE.boxOpacity
    ),
  };
}

function normalizeCardTransition(raw: unknown): TitleCardTransition {
  return raw === "fade" ||
    raw === "slide-up" ||
    raw === "slide-down" ||
    raw === "zoom" ||
    raw === "none"
    ? raw
    : "fade";
}

export function normalizeTitleCardConfig(
  raw?: Partial<TitleCardConfig> | null
): TitleCardConfig {
  const src = raw ?? {};
  const behavior: TitleCardBehavior =
    src.behavior === "manual" || src.behavior === "always" || src.behavior === "auto"
      ? src.behavior
      : DEFAULT_TITLE_CARD_CONFIG.behavior;

  return {
    ...normalizeCardVisualFields(src),
    enabled: Boolean(src.enabled ?? DEFAULT_TITLE_CARD_CONFIG.enabled),
    behavior,
    minDurationSec: Number(
      clampNumber(
        src.minDurationSec ?? DEFAULT_TITLE_CARD_CONFIG.minDurationSec,
        0.5,
        15,
        DEFAULT_TITLE_CARD_CONFIG.minDurationSec
      ).toFixed(2)
    ),
    skipIfIntroTooShort:
      typeof src.skipIfIntroTooShort === "boolean"
        ? src.skipIfIntroTooShort
        : DEFAULT_TITLE_CARD_CONFIG.skipIfIntroTooShort,
    manualDurationSec: Number(
      clampNumber(
        src.manualDurationSec ?? DEFAULT_TITLE_CARD_CONFIG.manualDurationSec,
        0.5,
        60,
        DEFAULT_TITLE_CARD_CONFIG.manualDurationSec
      ).toFixed(2)
    ),
    transitionEffect: normalizeCardTransition(src.transitionEffect),
    transitionMs: Math.round(
      clampNumber(
        src.transitionMs ?? DEFAULT_TITLE_CARD_CONFIG.transitionMs,
        100,
        2000,
        DEFAULT_TITLE_CARD_CONFIG.transitionMs
      )
    ),
    animateIn:
      typeof src.animateIn === "boolean"
        ? src.animateIn
        : DEFAULT_TITLE_CARD_CONFIG.animateIn,
  };
}

export function normalizeEndCardConfig(
  raw?: Partial<EndCardConfig> | null
): EndCardConfig {
  const src = raw ?? {};
  const behavior: EndCardBehavior =
    src.behavior === "manual" || src.behavior === "auto"
      ? src.behavior
      : DEFAULT_END_CARD_CONFIG.behavior;

  return {
    ...normalizeCardVisualFields(src),
    enabled: Boolean(src.enabled ?? DEFAULT_END_CARD_CONFIG.enabled),
    behavior,
    minDurationSec: Number(
      clampNumber(
        src.minDurationSec ?? DEFAULT_END_CARD_CONFIG.minDurationSec,
        0.5,
        15,
        DEFAULT_END_CARD_CONFIG.minDurationSec
      ).toFixed(2)
    ),
    skipIfOutroTooShort:
      typeof src.skipIfOutroTooShort === "boolean"
        ? src.skipIfOutroTooShort
        : DEFAULT_END_CARD_CONFIG.skipIfOutroTooShort,
    manualDurationSec: Number(
      clampNumber(
        src.manualDurationSec ?? DEFAULT_END_CARD_CONFIG.manualDurationSec,
        0.5,
        60,
        DEFAULT_END_CARD_CONFIG.manualDurationSec
      ).toFixed(2)
    ),
    transitionEffect: normalizeCardTransition(src.transitionEffect),
    transitionMs: Math.round(
      clampNumber(
        src.transitionMs ?? DEFAULT_END_CARD_CONFIG.transitionMs,
        100,
        2000,
        DEFAULT_END_CARD_CONFIG.transitionMs
      )
    ),
    animateOut:
      typeof src.animateOut === "boolean"
        ? src.animateOut
        : DEFAULT_END_CARD_CONFIG.animateOut,
  };
}

export function normalizeLayerOrder(raw?: unknown): OverlayLayerId[] {
  const validSet = new Set<OverlayLayerId>(DEFAULT_LAYER_ORDER);
  const out: OverlayLayerId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        typeof item === "string" &&
        validSet.has(item as OverlayLayerId) &&
        !out.includes(item as OverlayLayerId)
      ) {
        out.push(item as OverlayLayerId);
      }
    }
  }
  // Midground "particles" defaults right above Background (index 0) when migrating legacy saved orders
  if (!out.includes("particles")) {
    out.unshift("particles");
  }
  for (const id of DEFAULT_LAYER_ORDER) {
    if (!out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}

export function normalizeExportConfig(raw?: Partial<ExportConfig> | null): ExportConfig {
  const src = raw ?? {};
  const outputName = src.outputName || DEFAULT_EXPORT_CONFIG.outputName;
  const hasYearField = typeof src.year === "string";
  const defaultTitle = stripMp4Extension(outputName);
  const aspectRatio: AspectRatio =
    src.aspectRatio === "9:16" ? "9:16" : src.aspectRatio === "1:1" ? "1:1" : "16:9";
  const resolution: VideoResolution = src.resolution === "720p" ? "720p" : "1080p";

  return {
    ...DEFAULT_EXPORT_CONFIG,
    ...src,
    resolution,
    aspectRatio,
    outputName,
    artist: typeof src.artist === "string" ? src.artist : "",
    title:
      hasYearField && typeof src.title === "string"
        ? src.title
        : typeof src.title === "string" && src.title.trim()
          ? src.title
          : defaultTitle,
    year: hasYearField ? src.year : getCurrentYearString(),
    trimStartSec:
      typeof src.trimStartSec === "number" && Number.isFinite(src.trimStartSec)
        ? Math.max(0, src.trimStartSec)
        : undefined,
    trimEndSec:
      typeof src.trimEndSec === "number" && Number.isFinite(src.trimEndSec)
        ? Math.max(0, src.trimEndSec)
        : undefined,
    trimFadeEdges: Boolean(src.trimFadeEdges),
    fadeInEnabled: typeof src.fadeInEnabled === "boolean" ? src.fadeInEnabled : false,
    fadeInSec:
      typeof src.fadeInSec === "number" && Number.isFinite(src.fadeInSec)
        ? Math.max(MIN_FADE_DURATION_SEC, Math.min(MAX_FADE_DURATION_SEC, src.fadeInSec))
        : DEFAULT_FADE_DURATION_SEC,
    fadeOutEnabled: typeof src.fadeOutEnabled === "boolean" ? src.fadeOutEnabled : false,
    fadeOutSec:
      typeof src.fadeOutSec === "number" && Number.isFinite(src.fadeOutSec)
        ? Math.max(MIN_FADE_DURATION_SEC, Math.min(MAX_FADE_DURATION_SEC, src.fadeOutSec))
        : DEFAULT_FADE_DURATION_SEC,
    fadeMode: src.fadeMode === "audio-video" ? "audio-video" : "audio",
  };
}

export interface AppServerConfig {
  hasEnvApiKey: boolean;
  defaultModel: string;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
}
