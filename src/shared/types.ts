import { clampNumber, normalizeHexColor } from "./colorUtils.js";
import { BUNDLED_FONT_DEFINITIONS } from "./fonts.js";
import type { ParticlesConfig } from "./particleConfig.js";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  cloneCharBackgroundConfig,
  hasActiveCharBackground,
  isAdvancedTransition,
  normalizeCardTransitionEffect,
  normalizeCharBackgroundConfig,
  normalizeLyricsTransitionEffect,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  type CardTransitionEffect,
  type CharBackgroundConfig,
  type LyricsTransitionEffect,
  type TextIdleConfig,
  type TextTransitionOptions,
} from "./textEffects.js";

export {
  CARD_TRANSITION_GROUPS,
  CHAR_BG_BUILTIN_OPTIONS,
  CHAR_BG_TINT_SWATCHES,
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  LYRICS_TRANSITION_GROUPS,
  TEXT_IDLE_EFFECT_OPTIONS,
  buildDefaultCustomSegments,
  cloneCharBackgroundConfig,
  generateRandomEffectSeed,
  getCharBgPoolCount,
  hasActiveCharBackground,
  isAdvancedTransition,
  isKineticTransition,
  isWipeTransition,
  normalizeCardTransitionEffect,
  normalizeCharBackgroundConfig,
  normalizeLyricsTransitionEffect,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  type CardTransitionEffect,
  type CharBackgroundConfig,
  type CharBgAssignmentMode,
  type CharBgBuiltInPreset,
  type CharBgFitMode,
  type CharBgSegmentRule,
  type CharBgSource,
  type CharBgTargetMode,
  type LyricsTransitionEffect,
  type TextIdleConfig,
  type TextIdleEffect,
  type TextIdleScope,
  type TextKineticTransition,
  type TextTransitionOptions,
  type TextTransitionUnit,
} from "./textEffects.js";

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
export type TransitionEffect = LyricsTransitionEffect;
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
export type TitleCardTransition = CardTransitionEffect;
export type CardSubtextEntryOrder = "together" | "sequential";
export type SubtextEntryTimingMode =
  | "match-card"
  | "together"
  | "after-previous"
  | "custom-delay";
export type CardDeadAirMode = "none" | "auto-fit" | "fixed";
export type CardHeightMode = "auto" | "custom";
export type CardVerticalAlign = "top" | "center" | "bottom" | "space-between";
export type SubtextPositionMode =
  | "flow"
  | "pin-top"
  | "pin-center"
  | "pin-bottom"
  | "free";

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
  kind: "audio" | "image" | "logo" | "char-bg";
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
  /** Letter spacing in 1080p reference pixels (-8..32). */
  letterSpacingPx?: number;
  /** Extra options for kinetic/typewriter transitions (unit, cursor, reverseExit). */
  transitionOptions?: TextTransitionOptions;
  /** Continuous still/idle animation applied while lyrics are visible. */
  idleEffect?: TextIdleConfig;
  /** Optional per-character / per-word / custom cutout background images. */
  charBackground?: CharBackgroundConfig;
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
  /** Optional: hide visualizer while the Title Card is visible (smooth crossfade; ignores "Always Show"). Default false. */
  hideDuringTitleCard?: boolean;
  /** Optional: hide visualizer while the End Card is visible (smooth crossfade). Default false. */
  hideDuringEndCard?: boolean;
}

export const MAX_CARD_SUBTEXTS = 8;

export interface CardSubtextTextItem {
  id: string;
  text: string;
}

export interface TitleCardText {
  title: string;
  /** Legacy primary subtext string kept in sync with subtexts[0]?.text for backwards compatibility. */
  subtext: string;
  /** Ordered list of 0..8 independent subtexts. */
  subtexts?: CardSubtextTextItem[];
}

export interface CardSubtextStyleConfig {
  id: string;
  /** Optional font family override; undefined inherits the card's fontFamily. */
  fontFamily?: string;
  fontSizePx: number; // 14..200 (UI slider 16..140, matching Main Title)
  bold: boolean;
  color: string;
  colorMode: "solid" | "gradient";
  gradientColors: string[];
  gradientDirection: GradientDirection;
  opacity: number; // 0.2..1
  gapPx: number; // -32..96 (negative allows overlapping collage rows)
  letterSpacingPx: number; // -8..32
  lineHeightMult: number; // 0.85..1.8
  /** Placement mode: stacked flow, pinned to Card Box edge/center, or free X/Y position. */
  positionMode?: SubtextPositionMode;
  /** Normalized X (0..1) used when positionMode === "free". */
  freeX?: number;
  /** Normalized Y (0..1) used when positionMode === "free". */
  freeY?: number;
  /** Optional per-subtext horizontal text alignment override. */
  alignOverride?: TextAlign | "match-card";
  /** Controls whether this subtext enters with the title, waits for previous block, or uses custom delay. */
  entryTimingMode?: SubtextEntryTimingMode;
  /** Stroke & shadow override: match-title inherits card outline/shadow, custom uses per-subtext controls. */
  strokeShadowMode?: "match-title" | "custom";
  outlineColor?: string;
  outlineWidth?: number; // 0..12
  shadowColor?: string;
  shadowDepth?: number; // 0..12
  transitionMode: "match-title" | "custom";
  transitionEffect: TitleCardTransition;
  transitionMs: number; // 100..2000
  transitionOptions: TextTransitionOptions;
  idleMode: "match-title" | "custom";
  idleEffect: TextIdleConfig;
  charBgMode: "match-title" | "custom";
  charBackground: CharBackgroundConfig;
}

export interface CardVisualStyleConfig {
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  /** Card height bounds mode: "auto" wraps content tightly; "custom" defines a box height for vertical alignment & edge pinning. */
  boxHeightMode?: CardHeightMode;
  /** Normalized card bounds height (0.15..0.95) used when boxHeightMode === "custom". */
  boxHeightPct?: number;
  /** Vertical distribution of Flow blocks inside the Card Box when boxHeightMode === "custom". */
  verticalAlign?: CardVerticalAlign;
  align: TextAlign;
  fontFamily: string;
  monochromeEmoji: boolean;
  titleFontSizePx: number; // relative to 1080p short edge
  titleBold: boolean;
  titleColor: string;
  titleColorMode: "solid" | "gradient";
  titleGradientColors: string[]; // 2..8 hex colors
  titleGradientDirection: GradientDirection;
  titleLetterSpacingPx?: number; // -8..32
  titleLineHeightMult?: number; // 0.85..1.8
  subtextFontSizePx: number; // relative to 1080p short edge (matches title range up to 200)
  subtextBold: boolean;
  subtextColor: string;
  subtextOpacity: number; // 0.2..1
  subtextGapPx: number; // -32..96 (relative to 1080p short edge)
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowColor: string;
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  /** Default entry sequencing for subtexts: together with title, or one after another. */
  subtextEntryOrder?: CardSubtextEntryOrder;
  /** Pause (or slight overlap when negative) in ms between sequential blocks (-1000..3000). */
  subtextSequenceGapMs?: number;
  /** Extra options for kinetic/typewriter transitions on the Main Title. */
  transitionOptions?: TextTransitionOptions;
  /** Continuous still/idle animation on the Main Title. */
  idleEffect?: TextIdleConfig;
  /** Optional cutout background images on the Main Title. */
  charBackground?: CharBackgroundConfig;
  /** Per-subtext independent style & effect configurations (matched by id with positional fallback). */
  subtextStyles?: CardSubtextStyleConfig[];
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
  /** Optional silent padding before music starts so the Title Card fits cleanly without overlapping lyrics. */
  introDeadAirMode?: CardDeadAirMode; // default "none"
  /** Fixed silent intro duration in seconds (0.5..15) when introDeadAirMode === "fixed". */
  introDeadAirSec?: number;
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
  /** Optional silent padding after music ends so the End Card fits cleanly without overlapping lyrics. */
  outroDeadAirMode?: CardDeadAirMode; // default "none"
  /** Fixed silent outro duration in seconds (0.5..15) when outroDeadAirMode === "fixed". */
  outroDeadAirSec?: number;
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
    /** Keyed by original assetId -> saved file metadata inside media/. */
    charBgImages?: Record<string, SavedMediaMeta>;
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
  charBgAssets?: Record<string, MediaAsset>;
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
  letterSpacingPx: 0,
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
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
  hideDuringTitleCard: false,
  hideDuringEndCard: false,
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
  boxHeightMode: "auto",
  boxHeightPct: 0.75,
  verticalAlign: "center",
  align: "center",
  fontFamily: "Segoe UI",
  monochromeEmoji: true,
  titleFontSizePx: 64,
  titleBold: true,
  titleColor: "#ffffff",
  titleColorMode: "solid",
  titleGradientColors: ["#3771c8", "#00aa00", "#ff6600"],
  titleGradientDirection: "horizontal",
  titleLetterSpacingPx: 0,
  titleLineHeightMult: 1.22,
  subtextFontSizePx: 34,
  subtextBold: false,
  subtextColor: "#ffffff",
  subtextOpacity: 1,
  subtextGapPx: 14,
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "#000000",
  shadowDepth: 0,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
  subtextEntryOrder: "together",
  subtextSequenceGapMs: 0,
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
};

export const DEFAULT_TITLE_CARD_CONFIG: TitleCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfIntroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateIn: false,
  introDeadAirMode: "none",
  introDeadAirSec: 3.0,
};

export const DEFAULT_END_CARD_CONFIG: EndCardConfig = {
  ...DEFAULT_CARD_VISUAL_STYLE,
  titleGradientColors: [...DEFAULT_CARD_VISUAL_STYLE.titleGradientColors],
  transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
  idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
  charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  subtextStyles: [],
  enabled: false,
  behavior: "auto",
  minDurationSec: 2.0,
  skipIfOutroTooShort: true,
  manualDurationSec: 4.0,
  transitionEffect: "fade",
  transitionMs: 500,
  animateOut: false,
  outroDeadAirMode: "none",
  outroDeadAirSec: 3.0,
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
    clampNumber(rawTransitionMs, 0, 2500, DEFAULT_LYRICS_STYLE.transitionMs)
  );
  const displayMode: DisplayMode =
    src.displayMode === "single" ||
    src.displayMode === "current-next" ||
    src.displayMode === "three-line" ||
    src.displayMode === "videoke-2line"
      ? src.displayMode
      : DEFAULT_LYRICS_STYLE.displayMode;
  const transitionEffect: TransitionEffect = normalizeLyricsTransitionEffect(
    src.transitionEffect
  );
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
    letterSpacingPx: clampNumber(src.letterSpacingPx ?? 0, -8, 32, 0),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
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
    hideDuringTitleCard: Boolean(src.hideDuringTitleCard),
    hideDuringEndCard: Boolean(src.hideDuringEndCard),
  };
}

export function createSubtextId(index = 0): string {
  return `sub_${index}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultSubtextStyle(
  id: string,
  baseCard?: Partial<CardVisualStyleConfig>
): CardSubtextStyleConfig {
  return {
    id,
    fontFamily: undefined,
    fontSizePx: Math.round(
      clampNumber(
        baseCard?.subtextFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx,
        14,
        200,
        DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx
      )
    ),
    bold:
      typeof baseCard?.subtextBold === "boolean"
        ? baseCard.subtextBold
        : DEFAULT_CARD_VISUAL_STYLE.subtextBold,
    color: normalizeHexColor(baseCard?.subtextColor, DEFAULT_CARD_VISUAL_STYLE.subtextColor),
    colorMode: "solid",
    gradientColors: cloneGradientColors(
      baseCard?.titleGradientColors,
      DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    gradientDirection: baseCard?.titleGradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(
      baseCard?.subtextOpacity ?? DEFAULT_CARD_VISUAL_STYLE.subtextOpacity,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.subtextOpacity
    ),
    gapPx: Math.round(
      clampNumber(
        baseCard?.subtextGapPx ?? DEFAULT_CARD_VISUAL_STYLE.subtextGapPx,
        -32,
        96,
        DEFAULT_CARD_VISUAL_STYLE.subtextGapPx
      )
    ),
    letterSpacingPx: 0,
    lineHeightMult: 1.22,
    positionMode: "flow",
    freeX: 0.5,
    freeY: 0.82,
    alignOverride: "match-card",
    entryTimingMode: "match-card",
    strokeShadowMode: "match-title",
    outlineColor: normalizeHexColor(
      baseCard?.outlineColor,
      DEFAULT_CARD_VISUAL_STYLE.outlineColor
    ),
    outlineWidth: clampNumber(
      baseCard?.outlineWidth ?? DEFAULT_CARD_VISUAL_STYLE.outlineWidth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.outlineWidth
    ),
    shadowColor: normalizeHexColor(baseCard?.shadowColor, DEFAULT_CARD_VISUAL_STYLE.shadowColor),
    shadowDepth: clampNumber(
      baseCard?.shadowDepth ?? DEFAULT_CARD_VISUAL_STYLE.shadowDepth,
      0,
      12,
      DEFAULT_CARD_VISUAL_STYLE.shadowDepth
    ),
    transitionMode: "match-title",
    transitionEffect: "fade",
    transitionMs: 500,
    transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS },
    idleMode: "match-title",
    idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG },
    charBgMode: "match-title",
    charBackground: cloneCharBackgroundConfig(DEFAULT_CHAR_BACKGROUND_CONFIG),
  };
}

export function normalizeCardSubtextStyle(
  raw?: Partial<CardSubtextStyleConfig> | null,
  fallbackId = "sub_0",
  baseCard?: Partial<CardVisualStyleConfig>
): CardSubtextStyleConfig {
  const src = raw ?? {};
  const defaults = createDefaultSubtextStyle(
    typeof src.id === "string" && src.id.trim() ? src.id.trim() : fallbackId,
    baseCard
  );
  const entryTimingMode: SubtextEntryTimingMode =
    src.entryTimingMode === "together" ||
    src.entryTimingMode === "after-previous" ||
    src.entryTimingMode === "custom-delay"
      ? src.entryTimingMode
      : "match-card";
  const positionMode: SubtextPositionMode =
    src.positionMode === "pin-top" ||
    src.positionMode === "pin-center" ||
    src.positionMode === "pin-bottom" ||
    src.positionMode === "free"
      ? src.positionMode
      : "flow";
  const alignOverride: TextAlign | "match-card" =
    src.alignOverride === "left" ||
    src.alignOverride === "center" ||
    src.alignOverride === "right"
      ? src.alignOverride
      : "match-card";
  return {
    id: defaults.id,
    fontFamily:
      typeof src.fontFamily === "string" && src.fontFamily.trim()
        ? src.fontFamily.trim()
        : undefined,
    fontSizePx: Math.round(clampNumber(src.fontSizePx ?? defaults.fontSizePx, 14, 200, defaults.fontSizePx)),
    bold: typeof src.bold === "boolean" ? src.bold : defaults.bold,
    color: normalizeHexColor(src.color, defaults.color),
    colorMode: src.colorMode === "gradient" ? "gradient" : "solid",
    gradientColors: cloneGradientColors(src.gradientColors, defaults.gradientColors),
    gradientDirection: src.gradientDirection === "vertical" ? "vertical" : "horizontal",
    opacity: clampNumber(src.opacity ?? defaults.opacity, 0.2, 1, defaults.opacity),
    gapPx: Math.round(clampNumber(src.gapPx ?? defaults.gapPx, -32, 96, defaults.gapPx)),
    letterSpacingPx: clampNumber(src.letterSpacingPx ?? 0, -8, 32, 0),
    lineHeightMult: clampNumber(src.lineHeightMult ?? 1.22, 0.85, 1.8, 1.22),
    positionMode,
    freeX: Number(clampNumber(src.freeX ?? defaults.freeX ?? 0.5, 0, 1, 0.5).toFixed(4)),
    freeY: Number(clampNumber(src.freeY ?? defaults.freeY ?? 0.82, 0, 1, 0.82).toFixed(4)),
    alignOverride,
    entryTimingMode,
    strokeShadowMode: src.strokeShadowMode === "custom" ? "custom" : "match-title",
    outlineColor: normalizeHexColor(src.outlineColor, defaults.outlineColor ?? "#000000"),
    outlineWidth: clampNumber(
      src.outlineWidth ?? defaults.outlineWidth ?? 3,
      0,
      12,
      defaults.outlineWidth ?? 3
    ),
    shadowColor: normalizeHexColor(src.shadowColor, defaults.shadowColor ?? "#000000"),
    shadowDepth: clampNumber(
      src.shadowDepth ?? defaults.shadowDepth ?? 0,
      0,
      12,
      defaults.shadowDepth ?? 0
    ),
    transitionMode: src.transitionMode === "custom" ? "custom" : "match-title",
    transitionEffect: normalizeCardTransitionEffect(src.transitionEffect),
    transitionMs: Math.round(clampNumber(src.transitionMs ?? 500, 100, 2000, 500)),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleMode: src.idleMode === "custom" ? "custom" : "match-title",
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBgMode: src.charBgMode === "custom" ? "custom" : "match-title",
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
  };
}

export function cloneCardSubtextStyle(style: CardSubtextStyleConfig): CardSubtextStyleConfig {
  return {
    ...style,
    gradientColors: [...style.gradientColors],
    transitionOptions: { ...style.transitionOptions },
    idleEffect: { ...style.idleEffect },
    charBackground: cloneCharBackgroundConfig(style.charBackground),
  };
}

/**
 * Resolves the canonical ordered list of subtext items from a TitleCardText object,
 * handling both modern `subtexts[]` and legacy single `subtext` seamlessly.
 */
export function resolveCardSubtexts(text?: Partial<TitleCardText> | null): CardSubtextTextItem[] {
  if (!text) return [];
  if (Array.isArray(text.subtexts)) {
    return text.subtexts.slice(0, MAX_CARD_SUBTEXTS).map((item, idx) => ({
      id: typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `sub_${idx}`,
      text: typeof item?.text === "string" ? item.text : "",
    }));
  }
  const legacy = typeof text.subtext === "string" ? text.subtext : "";
  if (legacy.length > 0) {
    return [{ id: "sub_0", text: legacy }];
  }
  return [];
}

export function resolveCardSubtextStyle(
  config: CardVisualStyleConfig,
  subtextId: string,
  index: number
): CardSubtextStyleConfig {
  const list = config.subtextStyles ?? [];
  const byId = list.find((s) => s.id === subtextId);
  if (byId) return normalizeCardSubtextStyle(byId, subtextId, config);
  const byIdx = list[index];
  if (byIdx) return normalizeCardSubtextStyle({ ...byIdx, id: subtextId }, subtextId, config);
  return createDefaultSubtextStyle(subtextId, config);
}

export function normalizeTitleCardText(
  raw?: Partial<TitleCardText> | null
): TitleCardText {
  const src = raw ?? {};
  const title = typeof src.title === "string" ? src.title : "";
  if (Array.isArray(src.subtexts)) {
    const subtexts = src.subtexts.slice(0, MAX_CARD_SUBTEXTS).map((item, idx) => ({
      id: typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `sub_${idx}`,
      text: typeof item?.text === "string" ? item.text : "",
    }));
    return {
      title,
      subtext: subtexts[0]?.text ?? "",
      subtexts,
    };
  }
  const legacySub = typeof src.subtext === "string" ? src.subtext : "";
  return {
    title,
    subtext: legacySub,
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

  const baseNormalized = {
    x: clampNumber(src.x ?? DEFAULT_CARD_VISUAL_STYLE.x, 0, 1, DEFAULT_CARD_VISUAL_STYLE.x),
    y: clampNumber(src.y ?? DEFAULT_CARD_VISUAL_STYLE.y, 0, 1, DEFAULT_CARD_VISUAL_STYLE.y),
    maxWidthPct: clampNumber(
      src.maxWidthPct ?? DEFAULT_CARD_VISUAL_STYLE.maxWidthPct,
      0.2,
      1,
      DEFAULT_CARD_VISUAL_STYLE.maxWidthPct
    ),
    boxHeightMode: (src.boxHeightMode === "custom" ? "custom" : "auto") as CardHeightMode,
    boxHeightPct: Number(
      clampNumber(
        src.boxHeightPct ?? DEFAULT_CARD_VISUAL_STYLE.boxHeightPct ?? 0.75,
        0.15,
        0.95,
        0.75
      ).toFixed(4)
    ),
    verticalAlign: (src.verticalAlign === "top" ||
    src.verticalAlign === "bottom" ||
    src.verticalAlign === "space-between"
      ? src.verticalAlign
      : "center") as CardVerticalAlign,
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
    titleColorMode: (src.titleColorMode === "gradient" ? "gradient" : "solid") as "solid" | "gradient",
    titleGradientColors: cloneGradientColors(
      src.titleGradientColors,
      DEFAULT_CARD_VISUAL_STYLE.titleGradientColors
    ),
    titleGradientDirection: (src.titleGradientDirection === "vertical"
      ? "vertical"
      : "horizontal") as GradientDirection,
    titleLetterSpacingPx: clampNumber(src.titleLetterSpacingPx ?? 0, -8, 32, 0),
    titleLineHeightMult: clampNumber(src.titleLineHeightMult ?? 1.22, 0.85, 1.8, 1.22),
    subtextFontSizePx: Math.round(
      clampNumber(
        src.subtextFontSizePx ?? DEFAULT_CARD_VISUAL_STYLE.subtextFontSizePx,
        14,
        200,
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
        -32,
        96,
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
    subtextEntryOrder: (src.subtextEntryOrder === "sequential"
      ? "sequential"
      : "together") as CardSubtextEntryOrder,
    subtextSequenceGapMs: Math.round(clampNumber(src.subtextSequenceGapMs ?? 0, -1000, 3000, 0)),
    transitionOptions: normalizeTextTransitionOptions(src.transitionOptions),
    idleEffect: normalizeTextIdleConfig(src.idleEffect),
    charBackground: normalizeCharBackgroundConfig(src.charBackground),
  };

  const subtextStyles = Array.isArray(src.subtextStyles)
    ? src.subtextStyles
        .slice(0, MAX_CARD_SUBTEXTS)
        .map((st, idx) => normalizeCardSubtextStyle(st, `sub_${idx}`, baseNormalized))
    : [];

  return {
    ...baseNormalized,
    subtextStyles,
  };
}

function normalizeCardTransition(raw: unknown): TitleCardTransition {
  return normalizeCardTransitionEffect(raw);
}

export function hasAdvancedLyricsFeatures(style?: Partial<LyricsStyleConfig> | null): boolean {
  if (!style) return false;
  if (isAdvancedTransition(style.transitionEffect)) return true;
  if (style.idleEffect && style.idleEffect.effect !== "none" && style.idleEffect.intensity > 0.001) {
    return true;
  }
  if (hasActiveCharBackground(style.charBackground)) return true;
  if (typeof style.letterSpacingPx === "number" && Math.abs(style.letterSpacingPx) > 0.01) {
    return true;
  }
  return false;
}

export function hasAdvancedCardFeatures(
  config?: Partial<CardVisualStyleConfig & { transitionEffect?: TitleCardTransition }> | null,
  text?: Partial<TitleCardText> | null
): boolean {
  if (!config) return false;
  if (isAdvancedTransition(config.transitionEffect)) return true;
  if (config.transitionOptions && (config.transitionOptions.enterDelayMs ?? 0) > 0) return true;
  if (config.idleEffect && config.idleEffect.effect !== "none" && config.idleEffect.intensity > 0.001) {
    return true;
  }
  if (hasActiveCharBackground(config.charBackground)) return true;
  if (typeof config.titleLetterSpacingPx === "number" && Math.abs(config.titleLetterSpacingPx) > 0.01) {
    return true;
  }
  if (
    typeof config.titleLineHeightMult === "number" &&
    Math.abs(config.titleLineHeightMult - 1.22) > 0.01
  ) {
    return true;
  }
  if (config.boxHeightMode === "custom") return true;
  const subtexts = resolveCardSubtexts(text);
  const nonEmptySubtexts = subtexts.filter((s) => s.text.trim().length > 0);
  if (nonEmptySubtexts.length > 0 && config.subtextEntryOrder === "sequential") return true;
  if (nonEmptySubtexts.length > 1) return true;
  if (nonEmptySubtexts.length === 1) {
    const sub = nonEmptySubtexts[0];
    const st = resolveCardSubtextStyle(config as CardVisualStyleConfig, sub.id, 0);
    if (st.fontFamily && st.fontFamily.toLowerCase() !== (config.fontFamily || "").toLowerCase()) {
      return true;
    }
    if (st.colorMode === "gradient") return true;
    if (Math.abs(st.letterSpacingPx) > 0.01 || Math.abs(st.lineHeightMult - 1.22) > 0.01) return true;
    if (st.gapPx < 0) return true;
    if (st.positionMode && st.positionMode !== "flow") return true;
    if (st.alignOverride && st.alignOverride !== "match-card" && st.alignOverride !== config.align) {
      return true;
    }
    if (st.entryTimingMode === "after-previous" || st.entryTimingMode === "custom-delay") return true;
    if (st.strokeShadowMode === "custom") return true;
    if (st.transitionMode === "custom") return true;
    if (st.idleMode === "custom" && st.idleEffect.effect !== "none") return true;
    if (st.charBgMode === "custom" && hasActiveCharBackground(st.charBackground)) return true;
  }
  return false;
}

export function needsTextAudioEnergy(params: {
  style?: Partial<LyricsStyleConfig> | null;
  titleCard?: Partial<TitleCardConfig> | null;
  endCard?: Partial<EndCardConfig> | null;
}): boolean {
  const checkIdle = (idle?: TextIdleConfig) =>
    Boolean(idle && idle.effect === "beat-bounce" && idle.intensity > 0.001);
  if (params.style?.enabled !== false && checkIdle(params.style?.idleEffect)) return true;
  const checkCard = (card?: Partial<CardVisualStyleConfig & { enabled?: boolean }> | null) => {
    if (!card?.enabled) return false;
    if (checkIdle(card.idleEffect)) return true;
    for (const st of card.subtextStyles ?? []) {
      if (st.idleMode === "custom" && checkIdle(st.idleEffect)) return true;
    }
    return false;
  };
  return checkCard(params.titleCard) || checkCard(params.endCard);
}

/** Collects every custom character-background MediaAsset ID referenced by a view. */
export function collectViewCharBgAssetIds(view: {
  style?: Partial<LyricsStyleConfig>;
  titleCard?: Partial<CardVisualStyleConfig>;
  endCard?: Partial<CardVisualStyleConfig>;
}): string[] {
  const ids = new Set<string>();
  const addCfg = (cfg?: CharBackgroundConfig) => {
    if (!cfg || !Array.isArray(cfg.imageAssetIds)) return;
    for (const id of cfg.imageAssetIds) {
      if (typeof id === "string" && id.trim()) ids.add(id.trim());
    }
  };
  addCfg(view.style?.charBackground);
  addCfg(view.titleCard?.charBackground);
  for (const st of view.titleCard?.subtextStyles ?? []) addCfg(st.charBackground);
  addCfg(view.endCard?.charBackground);
  for (const st of view.endCard?.subtextStyles ?? []) addCfg(st.charBackground);
  return Array.from(ids);
}

/** Remaps character-background asset IDs across a view (e.g. after loading a saved project/preset). */
export function remapViewCharBgAssetIds<
  T extends {
    style: LyricsStyleConfig;
    titleCard: TitleCardConfig;
    endCard: EndCardConfig;
  },
>(view: T, idMap: Readonly<Record<string, string>>): T {
  const remapCfg = (cfg?: CharBackgroundConfig): CharBackgroundConfig | undefined => {
    if (!cfg) return cfg;
    const mapped = cfg.imageAssetIds
      .map((id) => idMap[id] ?? id)
      .filter((id): id is string => Boolean(id));
    return { ...cloneCharBackgroundConfig(cfg), imageAssetIds: mapped };
  };
  const remapCard = <C extends CardVisualStyleConfig>(card: C): C => ({
    ...card,
    charBackground: remapCfg(card.charBackground),
    subtextStyles: (card.subtextStyles ?? []).map((st) => ({
      ...cloneCardSubtextStyle(st),
      charBackground: remapCfg(st.charBackground) ?? cloneCharBackgroundConfig(st.charBackground),
    })),
  });
  return {
    ...view,
    style: {
      ...view.style,
      charBackground: remapCfg(view.style.charBackground),
    },
    titleCard: remapCard(view.titleCard),
    endCard: remapCard(view.endCard),
  };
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
    introDeadAirMode:
      src.introDeadAirMode === "auto-fit" || src.introDeadAirMode === "fixed"
        ? src.introDeadAirMode
        : "none",
    introDeadAirSec: Number(
      clampNumber(
        src.introDeadAirSec ?? DEFAULT_TITLE_CARD_CONFIG.introDeadAirSec ?? 3.0,
        0.5,
        15,
        3.0
      ).toFixed(2)
    ),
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
    outroDeadAirMode:
      src.outroDeadAirMode === "auto-fit" || src.outroDeadAirMode === "fixed"
        ? src.outroDeadAirMode
        : "none",
    outroDeadAirSec: Number(
      clampNumber(
        src.outroDeadAirSec ?? DEFAULT_END_CARD_CONFIG.outroDeadAirSec ?? 3.0,
        0.5,
        15,
        3.0
      ).toFixed(2)
    ),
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
