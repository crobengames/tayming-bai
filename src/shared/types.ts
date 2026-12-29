import {
  DEFAULT_BACKGROUND_EXTRAS,
  type BackgroundEffect,
  type BackgroundMirrorMode,
  type BackgroundOverlayMode,
} from "./backgroundConfig.js";

export type {
  AspectRatioMetrics,
  BackgroundEffect,
  BackgroundMirrorMode,
  BackgroundOverlayMode,
  LogoCornerPreset,
  PositionPreset,
} from "./backgroundConfig.js";
export {
  BACKGROUND_EFFECT_OPTIONS,
  BACKGROUND_MIRROR_OPTIONS,
  BG_MOSAIC_MAX,
  BG_MOSAIC_MIN,
  BG_OFFSET_MAX,
  BG_OFFSET_MIN,
  BG_POSTERIZE_MAX,
  BG_POSTERIZE_MIN,
  BG_ROTATION_MAX,
  BG_ROTATION_MIN,
  BG_SCALE_MAX,
  BG_SCALE_MIN,
  BG_TILE_MAX,
  BG_TILE_MIN,
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  VERTICAL_SAFE_BOTTOM,
  VERTICAL_SAFE_TOP,
  computeBackgroundImageRect,
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeRotatedBackdropSize,
  computeVignetteAlpha,
  computeVisualizerPositionPresets,
  getAspectRatioMetrics,
  normalizeBackgroundConfig,
  normalizeHexColor,
  normalizeLogoConfig,
  parseHexRgb,
  stepBackgroundRotation,
  toFfmpegHexColor,
} from "./backgroundConfig.js";

export type AspectRatio = "16:9" | "9:16" | "1:1";
export type VideoResolution = "720p" | "1080p";
export type DisplayMode = "single" | "current-next" | "three-line";
export type TransitionEffect = "fade" | "scroll" | "none";
export type BackgroundFit = "cover" | "contain" | "blur-fill";
export type TextAlign = "left" | "center" | "right";
export type AlignmentSpeed = "fast" | "balanced" | "accurate";
export type VisualizerStyle = "bars" | "wave" | "line";
export type GradientDirection = "horizontal" | "vertical";
export type ExportFadeMode = "audio" | "audio-video";

export const DEFAULT_FADE_DURATION_SEC = 1.5;
export const MIN_FADE_DURATION_SEC = 0.1;
export const MAX_FADE_DURATION_SEC = 15;

export const MAX_GRADIENT_COLORS = 8;

export const FALLBACK_MODEL_CHAIN = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
] as const;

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

export interface LyricCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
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
}

export interface VisualizerConfig {
  enabled: boolean;
  style: VisualizerStyle;
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  widthPct: number; // 0.2..1 fraction of video width
  heightPct: number; // 0.05..0.35 fraction of video height
  color: string; // solid color
  colorMode: "solid" | "gradient";
  gradientColors: string[]; // 2..8 hex colors
  gradientDirection: GradientDirection;
  opacity: number; // 0.1..1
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
  logo: Omit<LogoConfig, "assetId">;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  media?: {
    backgroundImage?: SavedMediaMeta;
    logoImage?: SavedMediaMeta;
  };
}

export interface SaveProjectViewPayload {
  customized: boolean;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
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
  background: Omit<BackgroundConfig, "imageAssetId">;
  logo: Omit<LogoConfig, "assetId">;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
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
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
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
export type SavePresetViewPayload = SaveProjectViewPayload;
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
}

export interface SavePresetPayload {
  name: string;
  description?: string;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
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

export type PresetApplyScope = "all" | "current";

export interface PresetApplyOptions {
  scope: PresetApplyScope;
  applyResolution: boolean;
  applyLyrics: boolean;
  applyVisualizer: boolean;
  applyLogo: boolean;
  applyBackground: boolean;
  applyBundledImages: boolean;
}

export interface LanguageOption {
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
  color: "#000000",
  fit: "cover",
  dimOpacity: 0,
  ...DEFAULT_BACKGROUND_EXTRAS,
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
  transitionEffect: "fade",
  transitionMs: 280,
  inactiveOpacity: 0.42,
  x: 0.5,
  y: 0.5,
  maxWidthPct: 0.82,
  fontFamily: "Segoe UI",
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
};

export const DEFAULT_VISUALIZER_CONFIG: VisualizerConfig = {
  enabled: true,
  style: "bars",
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

export function normalizeLyricsStyleConfig(
  raw?: Partial<LyricsStyleConfig> | null
): LyricsStyleConfig {
  const src = raw ?? {};
  const transitionMs =
    typeof src.transitionMs === "number"
      ? src.transitionMs
      : typeof src.fadeMs === "number"
        ? src.fadeMs
        : DEFAULT_LYRICS_STYLE.transitionMs;

  return {
    ...DEFAULT_LYRICS_STYLE,
    ...src,
    enabled: src.enabled !== false,
    textColorMode: src.textColorMode === "gradient" ? "gradient" : "solid",
    textGradientColors:
      Array.isArray(src.textGradientColors) && src.textGradientColors.length >= 2
        ? src.textGradientColors
        : DEFAULT_LYRICS_STYLE.textGradientColors,
    textGradientDirection: src.textGradientDirection === "vertical" ? "vertical" : "horizontal",
    shadowColor:
      typeof src.shadowColor === "string" && src.shadowColor.trim()
        ? src.shadowColor
        : DEFAULT_LYRICS_STYLE.shadowColor,
    shadowDepth:
      typeof src.shadowDepth === "number" ? src.shadowDepth : DEFAULT_LYRICS_STYLE.shadowDepth,
    transitionEffect: src.transitionEffect || DEFAULT_LYRICS_STYLE.transitionEffect,
    transitionMs,
    fadeMs: transitionMs,
    inactiveOpacity:
      typeof src.inactiveOpacity === "number"
        ? src.inactiveOpacity
        : DEFAULT_LYRICS_STYLE.inactiveOpacity,
  };
}

export function normalizeVisualizerConfig(
  raw?: Partial<VisualizerConfig> | null
): VisualizerConfig {
  const src = raw ?? {};
  return {
    ...DEFAULT_VISUALIZER_CONFIG,
    ...src,
    colorMode: src.colorMode === "solid" ? "solid" : "gradient",
    gradientColors:
      Array.isArray(src.gradientColors) && src.gradientColors.length >= 2
        ? src.gradientColors
        : DEFAULT_VISUALIZER_CONFIG.gradientColors,
    gradientDirection: src.gradientDirection === "vertical" ? "vertical" : "horizontal",
  };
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
    fadeInEnabled:
      typeof src.fadeInEnabled === "boolean" ? src.fadeInEnabled : false,
    fadeInSec:
      typeof src.fadeInSec === "number" && Number.isFinite(src.fadeInSec)
        ? Math.max(MIN_FADE_DURATION_SEC, Math.min(MAX_FADE_DURATION_SEC, src.fadeInSec))
        : DEFAULT_FADE_DURATION_SEC,
    fadeOutEnabled:
      typeof src.fadeOutEnabled === "boolean" ? src.fadeOutEnabled : false,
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
