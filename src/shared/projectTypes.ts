import type { EndCardConfig, TitleCardConfig, TitleCardText } from "./cardConfig.js";
import type { LyricCue, LyricsStyleConfig } from "./lyricsConfig.js";
import type { ParticlesConfig } from "./particleConfig.js";
import type { VisualizerConfig } from "./visualizerConfig.js";

export type AspectRatio = "16:9" | "9:16" | "1:1";
export type VideoResolution = "720p" | "1080p";
export type BackgroundFit = "cover" | "contain" | "blur-fill";
export type BackgroundOverlayMode = "none" | "dim" | "vignette";
export type BackgroundClipTransition = "cut" | "crossfade";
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
export type AlignmentSpeed = "fast" | "balanced" | "accurate";
export type ExportFadeMode = "audio" | "audio-video";
export type OverlayLayerId =
  | "particles"
  | "logo"
  | "visualizer"
  | "lyrics"
  | "titleCard"
  | "endCard";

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

export interface BackgroundVisualFields {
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

export interface BackgroundClip extends BackgroundVisualFields {
  id: string;
  startSec: number;
  endSec: number;
  transitionOut: BackgroundClipTransition;
  transitionOutMs: number; // 0..2000
}

export interface BackgroundConfig extends BackgroundVisualFields {
  /** Optional multi-background clip sequence on Master Time (undefined = single legacy background). */
  clips?: BackgroundClip[];
}

export interface LogoConfig {
  enabled: boolean;
  assetId?: string;
  x: number; // normalized -0.5..1.5 (center anchor; negative/overflow allowed for padded logos)
  y: number; // normalized -0.5..1.5 (center anchor; negative/overflow allowed for padded logos)
  widthPct: number; // 0.04..0.5 fraction of video width
  opacity: number; // 0..1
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
  /** Optional NLE Master Time offset (seconds >= 0) where the Audio clip begins (shifts synced lyrics with it). */
  audioStartSec?: number;
  /** Optional explicit NLE Master Timeline duration in seconds (extends past audio end for outro cards/backgrounds). */
  masterDurationSec?: number;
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
    /** Multi-background clip images keyed by saved clip imageAssetId -> saved file metadata inside media/. */
    backgroundClipImages?: Record<string, SavedMediaMeta>;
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
  /** Multi-background clip assets keyed by MediaAsset.id. */
  bgAssets?: Record<string, MediaAsset>;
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
    audioStartSec:
      typeof src.audioStartSec === "number" && Number.isFinite(src.audioStartSec)
        ? Math.max(0, Math.min(3600, src.audioStartSec))
        : undefined,
    masterDurationSec:
      typeof src.masterDurationSec === "number" &&
      Number.isFinite(src.masterDurationSec) &&
      src.masterDurationSec > 0
        ? Math.max(0.5, Math.min(7200, src.masterDurationSec))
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
