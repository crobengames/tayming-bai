export type AspectRatio = "16:9" | "9:16";
export type VideoResolution = "720p" | "1080p";
export type DisplayMode = "single" | "three-line";
export type BackgroundFit = "cover" | "contain" | "blur-fill";
export type TextAlign = "left" | "center" | "right";
export type AlignmentSpeed = "fast" | "balanced" | "accurate";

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
  color: string;
  imageAssetId?: string;
  fit: BackgroundFit;
  dimOpacity: number; // 0..0.9
}

export interface LogoConfig {
  enabled: boolean;
  assetId?: string;
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  widthPct: number; // 0.04..0.5 fraction of video width
  opacity: number; // 0..1
}

export interface LyricsStyleConfig {
  displayMode: DisplayMode;
  x: number; // normalized 0..1 (center anchor)
  y: number; // normalized 0..1 (center anchor)
  maxWidthPct: number; // 0.3..0.95
  fontFamily: string;
  fontSizePx: number; // relative to 1080p short/reference height (scaled cleanly on export & preview)
  bold: boolean;
  textColor: string;
  align: TextAlign;
  outlineColor: string;
  outlineWidth: number; // 0..8
  shadowDepth: number; // 0..8
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  fadeMs: number; // 0..600
}

export interface ExportConfig {
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  fps: 30;
  offsetMs: number;
  outputName: string;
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
};

export const DEFAULT_LOGO_CONFIG: LogoConfig = {
  enabled: false,
  x: 0.9,
  y: 0.12,
  widthPct: 0.12,
  opacity: 0.9,
};

export const DEFAULT_LYRICS_STYLE: LyricsStyleConfig = {
  displayMode: "three-line",
  x: 0.5,
  y: 0.8,
  maxWidthPct: 0.82,
  fontFamily: "Segoe UI",
  fontSizePx: 52,
  bold: true,
  textColor: "#ffffff",
  align: "center",
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowDepth: 2,
  boxEnabled: false,
  boxColor: "#000000",
  boxOpacity: 0.55,
  fadeMs: 180,
};

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  resolution: "1080p",
  aspectRatio: "16:9",
  fps: 30,
  offsetMs: 0,
  outputName: "tayming-bai-video",
};

export interface AppServerConfig {
  hasEnvApiKey: boolean;
  defaultModel: string;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
}
