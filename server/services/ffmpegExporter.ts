import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, rmSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  getCurrentYearString,
  MAX_GRADIENT_COLORS,
  needsTextAudioEnergy,
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  stripMp4Extension,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_MIN_HEIGHT_PCT,
  type BackgroundConfig,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type ExportConfig,
  type GradientDirection,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../../src/shared/types.js";
import {
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  normalizeBackgroundConfig,
} from "../../src/shared/backgroundConfig.js";
import { parseHexRgb, toFfmpegHexColor } from "../../src/shared/colorUtils.js";
import {
  clipCuesToRange,
  computeFadeGainAtTime,
  getOutputDimensions,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../../src/shared/exportTiming.js";
import {
  computeVisualizerCardVisibilityAlpha,
  createVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerCardVisibilityTiming,
  type VisualizerTrackData,
} from "../../src/shared/visualizerEngine.js";
import {
  getRadialRingBounds,
  renderVisualizerMask,
} from "../../src/shared/visualizerRenderer.js";
import { getParticleExportRenderSize } from "../../src/shared/particleRenderer.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  wrapLyricText,
} from "../../src/shared/lyricLayout.js";
import { applyOffset, sanitizeCues } from "../../src/shared/subtitles.js";
import {
  computeTitleCardLayout,
  resolveEndCardTiming,
  resolveExportDeadAir,
  resolveTitleCardTiming,
  shiftCuesByDelay,
} from "../../src/shared/titleCard.js";
import {
  generateAssSubtitle,
  generateEndCardAss,
  generateTitleCardAss,
} from "./assGenerator.js";
import {
  buildBackgroundFilterGraph,
  generateVignettePgmBuffer,
} from "./backgroundFilters.js";
import { getFfmpegPath, getFontsDir, getTmpJobsDir } from "./binaries.js";
import {
  renderEndCardColorOverlayMovie,
  renderLyricsColorOverlayMovie,
  renderTitleCardColorOverlayMovie,
  type RenderedColorOverlayMovie,
} from "./colorTextOverlayService.js";
import {
  renderAdvancedEndCardOverlayMovie,
  renderAdvancedLyricsOverlayMovie,
  renderAdvancedTitleCardOverlayMovie,
} from "./advancedTextOverlayService.js";
import { MONOCHROME_EMOJI_FONT_FILE } from "../../src/shared/emoji.js";
import { resolveCueFontFamily } from "../../src/shared/fonts.js";
import {
  resolveAssFontMetricScales,
  resolveStageableFontFiles,
} from "./systemFonts.js";
import type { ColorEmojiOverlaySprites } from "../../src/shared/colorEmojiSprites.js";
import { removePathSafeAsync, retryFsOp, TRANSIENT_FS_CODES } from "./fsAtomic.js";
import type { StoredAsset } from "./mediaStore.js";
import {
  renderHeatWarpMapMovies,
  renderParticlesOverlayMovie,
  streamParticlesRgbaFrames,
  type RenderedHeatWarpMaps,
  type RenderedParticlesOverlay,
} from "./particleOverlayService.js";
import { getOrExtractVisualizerTrack } from "./visualizerService.js";

const JOB_RETENTION_MS = 30 * 60_000; // 30 minutes after completion/error/cancel

export interface ExportJobParams {
  audio: StoredAsset;
  backgroundImage?: StoredAsset;
  logoImage?: StoredAsset;
  background: BackgroundConfig;
  particles?: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer?: VisualizerConfig;
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  layerOrder?: OverlayLayerId[];
  exportConfig: ExportConfig;
  cues: LyricCue[];
  destinationPath?: string;
  colorEmojiSprites?: ColorEmojiOverlaySprites;
}

export interface ExportJob {
  id: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number; // 0..100
  message: string;
  outputPath: string;
  savedPath?: string;
  downloadName: string;
  error?: string;
  jobDir: string;
  process?: ChildProcess;
  emitter: EventEmitter;
}

const jobs = new Map<string, ExportJob>();

export function getExportJob(id: string): ExportJob | undefined {
  return jobs.get(id);
}

function scheduleJobEviction(job: ExportJob): void {
  setTimeout(() => {
    const current = jobs.get(job.id);
    if (!current || current !== job || current.status === "running") return;
    jobs.delete(job.id);
    current.process = undefined;
    current.emitter.removeAllListeners();
    if (!current.savedPath) {
      void cleanupJobDirAsync(current.jobDir);
    }
  }, JOB_RETENTION_MS).unref();
}

/**
 * Startup sweep removing abandoned FFmpeg job directories left behind by crashes/restarts.
 */
export async function sweepOrphanedJobDirs(): Promise<number> {
  const jobsDir = getTmpJobsDir();
  if (!existsSync(jobsDir)) return 0;
  let swept = 0;
  try {
    const entries = await readdir(jobsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (jobs.has(entry.name)) continue;
      await removePathSafeAsync(path.join(jobsDir, entry.name)).catch(() => {});
      swept++;
    }
  } catch {
    // Ignore sweep errors
  }
  return swept;
}

function interpolateStops(
  stops: Array<[number, number, number]>,
  t: number
): [number, number, number] {
  if (stops.length === 0) return [255, 255, 255];
  if (stops.length === 1) return stops[0];

  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

/**
 * Generates a binary P6 PPM gradient image for FFmpeg alphamerge compositing
 * with zero external native image libraries (supports 1..8 hex color stops).
 */
export function generateGradientPpmBuffer(
  width: number,
  height: number,
  colors: string[],
  direction: GradientDirection = "horizontal",
  span?: { start: number; end: number }
): Buffer {
  const safeW = Math.max(2, Math.round(width));
  const safeH = Math.max(2, Math.round(height));
  const capped = (colors.length > 0 ? colors : ["#3771c8", "#00aa00", "#ff6600"]).slice(
    0,
    MAX_GRADIENT_COLORS
  );
  const stops = capped.map((col) => parseHexRgb(col, "#ffffff"));

  const header = Buffer.from(`P6\n${safeW} ${safeH}\n255\n`, "ascii");
  const headerLen = header.length;
  const rowBytes = safeW * 3;
  const out = Buffer.allocUnsafe(headerLen + rowBytes * safeH);
  header.copy(out, 0);

  const axisSize = direction === "vertical" ? safeH : safeW;
  const spanStart = span ? Math.max(0, Math.min(axisSize - 1, span.start)) : 0;
  const spanEnd = span
    ? Math.max(spanStart + 1, Math.min(axisSize - 1, span.end))
    : Math.max(1, axisSize - 1);
  const spanLen = Math.max(1, spanEnd - spanStart);

  if (direction === "vertical") {
    const triplet = Buffer.allocUnsafe(3);
    for (let y = 0; y < safeH; y++) {
      const t = (y - spanStart) / spanLen;
      const [r, g, b] = interpolateStops(stops, t);
      triplet[0] = r;
      triplet[1] = g;
      triplet[2] = b;
      const rowStart = headerLen + y * rowBytes;
      out.fill(triplet, rowStart, rowStart + rowBytes);
    }
  } else {
    for (let x = 0; x < safeW; x++) {
      const t = (x - spanStart) / spanLen;
      const [r, g, b] = interpolateStops(stops, t);
      const p = headerLen + x * 3;
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
    }
    const firstRowEnd = headerLen + rowBytes;
    for (let y = 1; y < safeH; y++) {
      out.copy(out, headerLen + y * rowBytes, headerLen, firstRowEnd);
    }
  }

  return out;
}

export function getLyricsGradientSpan(
  width: number,
  height: number,
  style: LyricsStyleConfig,
  maxActiveLines = 1
): { start: number; end: number } {
  const direction = style.karaokeEnabled
    ? style.karaokeHighlightGradientDirection || "horizontal"
    : style.textGradientDirection || "horizontal";
  if (direction === "vertical") {
    const scaleFactor = Math.min(width, height) / 1080;
    const activeFontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
    const anchorY = Math.round(height * style.y);
    const lines = Math.max(1, maxActiveLines);
    const halfH = Math.max(8, Math.round(activeFontSize * ACTIVE_LINE_HEIGHT_MULT * lines * 0.5));
    return {
      start: Math.max(0, anchorY - halfH),
      end: Math.min(height - 1, anchorY + halfH),
    };
  }
  const centerX = width * style.x;
  const maxW = width * style.maxWidthPct;
  return {
    start: Math.max(0, Math.round(centerX - maxW / 2)),
    end: Math.min(width - 1, Math.round(centerX + maxW / 2)),
  };
}

export function getTitleCardGradientSpan(
  width: number,
  height: number,
  config: CardVisualStyleConfig,
  text: TitleCardText
): { start: number; end: number } {
  const direction = config.titleGradientDirection || "horizontal";
  if (direction === "vertical") {
    const layout = computeTitleCardLayout({ text, config, width, height });
    const anchorY = Math.round(height * config.y + layout.titleCenterOffsetPx);
    const halfH = Math.max(8, Math.round(layout.titleBlockHeightPx * 0.5));
    return {
      start: Math.max(0, anchorY - halfH),
      end: Math.min(height - 1, anchorY + halfH),
    };
  }
  const centerX = width * config.x;
  const maxW = width * config.maxWidthPct;
  return {
    start: Math.max(0, Math.round(centerX - maxW / 2)),
    end: Math.min(width - 1, Math.round(centerX + maxW / 2)),
  };
}

function roundEven(val: number, min = 32): number {
  const rounded = Math.max(min, Math.round(val));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function sanitizeExportFileName(name: string): string {
  const base = (name || "tayming-bai-video")
    .replace(/\.mp4$/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .trim();
  return `${base || "tayming-bai-video"}.mp4`;
}

export function resolveExportTargetPath(params: {
  exportDir: string;
  outputName: string;
  explicitPath?: string;
}): { targetPath: string; dir: string; fileName: string } {
  if (params.explicitPath && params.explicitPath.trim()) {
    const resolved = path.resolve(params.explicitPath.trim());
    const withExt = /\.mp4$/i.test(resolved) ? resolved : `${resolved}.mp4`;
    return {
      targetPath: withExt,
      dir: path.dirname(withExt),
      fileName: path.basename(withExt),
    };
  }
  const dir = path.resolve(params.exportDir);
  const fileName = sanitizeExportFileName(params.outputName);
  return {
    targetPath: path.join(dir, fileName),
    dir,
    fileName,
  };
}

/**
 * Moves or copies the completed MP4 to destinationPath without blocking Node's event loop,
 * retrying transient Windows EPERM/EBUSY locks (e.g. Explorer or antivirus scans).
 */
export async function saveExportFileAtomically(
  sourcePath: string,
  destinationPath: string
): Promise<void> {
  const destDir = path.dirname(destinationPath);
  await mkdir(destDir, { recursive: true });

  // Fast path: direct same-volume rename avoids copying 100+ MB unnecessarily
  try {
    await retryFsOp(() => rename(sourcePath, destinationPath));
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "EXDEV" && (!code || !TRANSIENT_FS_CODES.has(code))) {
      throw err;
    }
  }

  // Cross-volume (EXDEV) or fallback atomic write: copy to temp in destDir, then rename
  const tmpDest = path.join(
    destDir,
    `.tayming_export_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    await copyFile(sourcePath, tmpDest);
    await retryFsOp(() => rename(tmpDest, destinationPath));
  } catch (err) {
    try {
      if (existsSync(tmpDest)) {
        await retryFsOp(() => rm(tmpDest, { force: true }), 4);
      }
    } catch {
      // Ignore temp cleanup errors
    }
    throw err;
  }
}

export function getVisualizerGradientSpan(
  vw: number,
  vh: number,
  visualizer: Pick<VisualizerConfig, "style" | "gradientDirection">
): { start: number; end: number } | undefined {
  if (visualizer.style !== "radial") return undefined;
  const { cx, cy, maxR } = getRadialRingBounds(vw, vh);
  const axisSize = visualizer.gradientDirection === "vertical" ? vh : vw;
  const center = visualizer.gradientDirection === "vertical" ? cy : cx;
  return {
    start: Math.max(0, Math.round(center - maxR)),
    end: Math.min(axisSize - 1, Math.round(center + maxR)),
  };
}

export function getVisualizerPixelSize(
  videoWidth: number,
  videoHeight: number,
  visualizer: VisualizerConfig
): { vw: number; vh: number } {
  const vw = Math.min(
    videoWidth,
    roundEven(videoWidth * Math.max(0.15, Math.min(1, visualizer.widthPct)), 64)
  );
  const vh = Math.min(
    videoHeight,
    roundEven(
      videoHeight *
        Math.max(VISUALIZER_MIN_HEIGHT_PCT, Math.min(VISUALIZER_MAX_HEIGHT_PCT, visualizer.heightPct)),
      24
    )
  );
  return { vw, vh };
}

export interface FilterGraphResult {
  args: string[];
  filterComplex: string;
  outputLabel: string;
}

class InputRegistry {
  readonly args: string[] = ["-y"];
  private nextIndex = 0;

  add(filePath: string): number {
    const idx = this.nextIndex++;
    this.args.push("-i", filePath);
    return idx;
  }

  addIf(condition: boolean, filePath: string | undefined): number {
    if (!condition || !filePath) return -1;
    return this.add(filePath);
  }

  addLoopingIf(condition: boolean, filePath: string | undefined): number {
    if (!condition || !filePath) return -1;
    const idx = this.nextIndex++;
    this.args.push("-stream_loop", "-1", "-i", filePath);
    return idx;
  }

  addOverlayMovie(movie: RenderedColorOverlayMovie | undefined): number {
    if (!movie) return -1;
    const idx = this.nextIndex++;
    if (movie.startSec > 0.001) {
      this.args.push("-itsoffset", movie.startSec.toFixed(3));
    }
    this.args.push("-i", movie.fileName);
    return idx;
  }

  addRawGrayPipe(width: number, height: number, fps: number): number {
    const idx = this.nextIndex++;
    this.args.push(
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "-s",
      `${width}x${height}`,
      "-r",
      String(fps),
      "-i",
      "pipe:0"
    );
    return idx;
  }

  addRawRgbaPipe(width: number, height: number, fps: number): number {
    const idx = this.nextIndex++;
    this.args.push(
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${width}x${height}`,
      "-r",
      String(fps),
      "-i",
      "pipe:0"
    );
    return idx;
  }
}

function appendLogoOverlayOnStream(params: {
  filters: string[];
  currentLabel: string;
  logoInputIdx: number;
  logo: LogoConfig;
  width: number;
  loopAfterOverlay: boolean;
  fps: number;
  safeDuration: number;
}): string {
  const {
    filters,
    currentLabel,
    logoInputIdx,
    logo,
    width,
    loopAfterOverlay,
    fps,
    safeDuration,
  } = params;

  const logoWidth = Math.max(24, Math.round(width * Math.max(0.03, Math.min(0.6, logo.widthPct))));
  const opacity = Math.max(0.05, Math.min(1, logo.opacity)).toFixed(3);
  const xPct = Math.max(LOGO_POS_MIN, Math.min(LOGO_POS_MAX, logo.x)).toFixed(4);
  const yPct = Math.max(LOGO_POS_MIN, Math.min(LOGO_POS_MAX, logo.y)).toFixed(4);

  filters.push(
    `[${logoInputIdx}:v]scale=${logoWidth}:-1,format=rgba,colorchannelmixer=aa=${opacity}[logo]`
  );

  if (loopAfterOverlay) {
    filters.push(
      `[${currentLabel}][logo]overlay=x=W*(${xPct})-w/2:y=H*(${yPct})-h/2:shortest=1,format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[withlogo]`
    );
  } else {
    filters.push(
      `[${currentLabel}][logo]overlay=x=W*(${xPct})-w/2:y=H*(${yPct})-h/2:eof_action=repeat,format=yuv420p[withlogo]`
    );
  }
  return "withlogo";
}

function appendAudioFilterStage(params: {
  filters: string[];
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  safeDuration: number;
  audioClipDurationSec?: number;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
}): { audioMapArg: string } {
  const {
    filters,
    trimRange,
    fadeConfig,
    safeDuration,
    audioClipDurationSec,
    introDeadAirSec = 0,
    outroDeadAirSec = 0,
  } = params;
  const hasIntroDeadAir = introDeadAirSec > 0.001;
  const hasOutroDeadAir = outroDeadAirSec > 0.001;

  if (!trimRange.isTrimmed && !fadeConfig.fadeAudio && !hasIntroDeadAir && !hasOutroDeadAir) {
    return { audioMapArg: "0:a:0" };
  }

  const musicDuration = Math.max(0.1, audioClipDurationSec ?? safeDuration);
  const audioChain: string[] = [];
  if (trimRange.isTrimmed) {
    audioChain.push(
      `atrim=start=${trimRange.startSec.toFixed(3)}:end=${trimRange.endSec.toFixed(3)}`,
      "asetpts=PTS-STARTPTS"
    );
  }
  if (fadeConfig.fadeAudio) {
    if (fadeConfig.fadeInSec > 0) {
      audioChain.push(`afade=t=in:st=0:d=${fadeConfig.fadeInSec.toFixed(3)}`);
    }
    if (fadeConfig.fadeOutSec > 0) {
      const fadeOutStart = Math.max(0, musicDuration - fadeConfig.fadeOutSec);
      audioChain.push(
        `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeConfig.fadeOutSec.toFixed(3)}`
      );
    }
  }
  if (hasIntroDeadAir) {
    audioChain.push(`adelay=${Math.round(introDeadAirSec * 1000)}:all=1`);
  }
  if (hasOutroDeadAir) {
    audioChain.push(`apad=pad_dur=${outroDeadAirSec.toFixed(3)}`);
  }
  if (hasIntroDeadAir || hasOutroDeadAir) {
    audioChain.push(`atrim=duration=${safeDuration.toFixed(3)}`, "asetpts=PTS-STARTPTS");
  }

  filters.push(`[0:a:0]${audioChain.join(",")}[aout]`);
  return { audioMapArg: "[aout]" };
}

function appendVisualizerStage(params: {
  filters: string[];
  currentLabel: string;
  visualizer: VisualizerConfig;
  vizMaskInputIdx: number;
  useVizGradient: boolean;
  vizGradInputIdx: number;
  width: number;
  height: number;
  fps: number;
  safeDuration: number;
}): string {
  const {
    filters,
    currentLabel,
    visualizer,
    vizMaskInputIdx,
    useVizGradient,
    vizGradInputIdx,
    width,
    height,
    fps,
    safeDuration,
  } = params;

  const { vw, vh } = getVisualizerPixelSize(width, height, visualizer);
  const vizOpacity = Math.max(0.05, Math.min(1, visualizer.opacity)).toFixed(3);
  const vxPct = Math.max(0, Math.min(1, visualizer.x)).toFixed(4);
  const vyPct = Math.max(0, Math.min(1, visualizer.y)).toFixed(4);

  // Grayscale alpha mask streamed frame-by-frame via pipe:0 from the shared visualizer renderer
  filters.push(`[${vizMaskInputIdx}:v]format=gray[vizmask]`);

  if (useVizGradient) {
    filters.push(
      `[${vizGradInputIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[vizfill]`
    );
  } else {
    const vizHex = toFfmpegHexColor(visualizer.color);
    filters.push(
      `color=c=${vizHex}:s=${vw}x${vh}:r=${fps}:d=${safeDuration.toFixed(3)},format=rgba[vizfill]`
    );
  }

  filters.push(
    `[vizfill][vizmask]alphamerge,colorchannelmixer=aa=${vizOpacity}[viz]`,
    `[${currentLabel}][viz]overlay=x=W*${vxPct}-w/2:y=H*${vyPct}-h/2:shortest=1[withviz]`
  );
  return "withviz";
}

function appendAssOverlayStage(params: {
  filters: string[];
  currentLabel: string;
  assFileName: string;
  fontsDirName?: string;
  useGradient: boolean;
  gradientMaskAssFileName?: string;
  gradientInputIdx: number;
  prefix: "lyric" | "title" | "end";
  outLabel: string;
  width: number;
  height: number;
  fps: number;
  safeDuration: number;
}): string {
  const {
    filters,
    currentLabel,
    assFileName,
    fontsDirName,
    useGradient,
    gradientMaskAssFileName,
    gradientInputIdx,
    prefix,
    outLabel,
    width,
    height,
    fps,
    safeDuration,
  } = params;

  const fontsSuffix = fontsDirName ? `:fontsdir=${fontsDirName}` : "";

  if (useGradient && gradientMaskAssFileName && gradientInputIdx >= 0) {
    filters.push(
      `[${currentLabel}]ass=${assFileName}${fontsSuffix}[${prefix}base]`,
      `color=c=0x000000:s=${width}x${height}:r=${fps}:d=${safeDuration.toFixed(3)},format=yuv420p,ass=${gradientMaskAssFileName}${fontsSuffix},format=gray[${prefix}mask]`,
      `[${gradientInputIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[${prefix}grad]`,
      `[${prefix}grad][${prefix}mask]alphamerge[${prefix}fill]`,
      `[${prefix}base][${prefix}fill]overlay=0:0:shortest=1[${outLabel}]`
    );
  } else {
    filters.push(`[${currentLabel}]ass=${assFileName}${fontsSuffix}[${outLabel}]`);
  }

  return outLabel;
}

function appendColorOverlayMovieStage(params: {
  filters: string[];
  currentLabel: string;
  movieInputIdx: number;
  movie: RenderedColorOverlayMovie;
  outLabel: string;
  safeDuration: number;
}): string {
  const { filters, currentLabel, movieInputIdx, movie, outLabel, safeDuration } = params;
  const boundedWindow = movie.startSec > 0.001 || movie.endSec < safeDuration - 0.05;
  const enablePart = boundedWindow
    ? `:enable='between(t,${movie.startSec.toFixed(3)},${movie.endSec.toFixed(3)})'`
    : "";
  filters.push(
    `[${currentLabel}][${movieInputIdx}:v]overlay=x=${movie.x}:y=${movie.y}:eof_action=pass${enablePart}[${outLabel}]`
  );
  return outLabel;
}

function appendVideoFadeStage(params: {
  filters: string[];
  outputLabel: string;
  fadeConfig: ResolvedExportFadeConfig;
  safeDuration: number;
}): string {
  const { filters, outputLabel, fadeConfig, safeDuration } = params;
  if (!fadeConfig.fadeVideo) return outputLabel;

  const videoFades: string[] = [];
  if (fadeConfig.fadeInSec > 0) {
    videoFades.push(`fade=t=in:st=0:d=${fadeConfig.fadeInSec.toFixed(3)}`);
  }
  if (fadeConfig.fadeOutSec > 0) {
    const fadeOutStart = Math.max(0, safeDuration - fadeConfig.fadeOutSec);
    videoFades.push(`fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeConfig.fadeOutSec.toFixed(3)}`);
  }
  if (videoFades.length === 0) return outputLabel;

  filters.push(`${outputLabel}${videoFades.join(",")}[vfaded]`);
  return "[vfaded]";
}

function buildMetadataArgs(exportConfig: ExportConfig): string[] {
  const metadataArgs: string[] = ["-map_metadata", "-1"];
  const cleanArtist = typeof exportConfig.artist === "string" ? exportConfig.artist.trim() : "";
  const cleanTitle =
    typeof exportConfig.title === "string"
      ? exportConfig.title.trim()
      : stripMp4Extension(exportConfig.outputName);
  const cleanYear =
    typeof exportConfig.year === "string" ? exportConfig.year.trim() : getCurrentYearString();
  if (cleanArtist) metadataArgs.push("-metadata", `artist=${cleanArtist}`);
  if (cleanTitle) metadataArgs.push("-metadata", `title=${cleanTitle}`);
  if (cleanYear) metadataArgs.push("-metadata", `date=${cleanYear}`);
  return metadataArgs;
}

/**
 * Pure builder for FFmpeg CLI arguments and filter_complex.
 * Kept pure so unit tests can assert exact graph structure across all options.
 */
export function buildFfmpegArgs(params: {
  audioPath: string;
  backgroundImagePath?: string;
  backgroundImageWidth?: number;
  backgroundImageHeight?: number;
  vignetteMaskFileName?: string;
  particlesOverlayFileName?: string;
  particlesOverlay?: RenderedParticlesOverlay;
  particlesPipe?: { renderW: number; renderH: number };
  heatWarpMaps?: RenderedHeatWarpMaps;
  logoImagePath?: string;
  visualizerGradientFileName?: string;
  lyricsGradientFileName?: string;
  lyricsGradientMaskAssFileName?: string;
  assFileName?: string;
  lyricsColorOverlay?: RenderedColorOverlayMovie;
  titleCardAssFileName?: string;
  titleCardColorOverlay?: RenderedColorOverlayMovie;
  titleCardGradientFileName?: string;
  titleCardGradientMaskAssFileName?: string;
  endCardAssFileName?: string;
  endCardColorOverlay?: RenderedColorOverlayMovie;
  endCardGradientFileName?: string;
  endCardGradientMaskAssFileName?: string;
  fontsDirName?: string;
  layerOrder?: OverlayLayerId[];
  outputFileName: string;
  durationSec: number;
  background: BackgroundConfig;
  particles?: ParticlesConfig;
  logo: LogoConfig;
  visualizer?: VisualizerConfig;
  exportConfig: ExportConfig;
  precomputedTrimRange?: ExportTrimRange;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
}): FilterGraphResult {
  const {
    audioPath,
    backgroundImagePath,
    backgroundImageWidth,
    backgroundImageHeight,
    vignetteMaskFileName,
    particlesOverlayFileName,
    particlesOverlay,
    particlesPipe,
    heatWarpMaps,
    logoImagePath,
    visualizerGradientFileName,
    lyricsGradientFileName,
    lyricsGradientMaskAssFileName,
    assFileName,
    lyricsColorOverlay,
    titleCardAssFileName,
    titleCardColorOverlay,
    titleCardGradientFileName,
    titleCardGradientMaskAssFileName,
    endCardAssFileName,
    endCardColorOverlay,
    endCardGradientFileName,
    endCardGradientMaskAssFileName,
    fontsDirName,
    layerOrder,
    outputFileName,
    durationSec,
    background,
    logo,
    visualizer,
    exportConfig,
    precomputedTrimRange,
    introDeadAirSec = 0,
    outroDeadAirSec = 0,
  } = params;

  const normalizedBg = normalizeBackgroundConfig(background);
  const orderedLayers = normalizeLayerOrder(layerOrder);
  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const fps = exportConfig.fps || 30;
  const fullDurationSec = Math.max(0.5, durationSec);
  const trimRange =
    precomputedTrimRange ??
    resolveExportTrimRange({
      trimStartSec: exportConfig.trimStartSec,
      trimEndSec: exportConfig.trimEndSec,
      totalDurationSec: fullDurationSec,
    });
  const safeIntroDeadAir = Math.max(0, introDeadAirSec);
  const safeOutroDeadAir = Math.max(0, outroDeadAirSec);
  const audioClipDurationSec = Math.max(
    0.5,
    trimRange.isTrimmed ? trimRange.clipDurationSec : fullDurationSec
  );
  const safeDuration = Math.max(
    0.5,
    audioClipDurationSec + safeIntroDeadAir + safeOutroDeadAir
  );
  const audioFadeConfig = resolveExportFadeConfig({
    exportConfig,
    trimRange: {
      ...trimRange,
      clipDurationSec: audioClipDurationSec,
    },
  });
  const fadeConfig = resolveExportFadeConfig({
    exportConfig,
    trimRange: {
      ...trimRange,
      clipDurationSec: safeDuration,
    },
  });

  const hasBgImage =
    normalizedBg.mode === "image" && normalizedBg.imageVisible && Boolean(backgroundImagePath);
  const useVignetteMask =
    hasBgImage &&
    normalizedBg.overlayMode === "vignette" &&
    normalizedBg.overlayOpacity > 0 &&
    Boolean(vignetteMaskFileName);
  const hasLogo = logo.enabled && Boolean(logoImagePath);
  const resolvedParticlesFile = particlesOverlay?.fileName ?? particlesOverlayFileName;
  const hasVisualizer = Boolean(visualizer?.enabled);
  const useParticlesPipe = Boolean(particlesPipe && !hasVisualizer && !resolvedParticlesFile);
  const hasParticles = Boolean(resolvedParticlesFile || useParticlesPipe);
  const particlesRenderW =
    particlesPipe?.renderW ?? particlesOverlay?.renderW ?? width;
  const particlesRenderH =
    particlesPipe?.renderH ?? particlesOverlay?.renderH ?? height;
  const useHeatWarp = Boolean(
    hasBgImage && heatWarpMaps?.xMapFileName && heatWarpMaps?.yMapFileName
  );
  const useVizGradient =
    hasVisualizer &&
    visualizer?.colorMode === "gradient" &&
    (visualizer.gradientColors?.length ?? 0) >= 2 &&
    Boolean(visualizerGradientFileName);
  const hasLyrics = Boolean(assFileName || lyricsColorOverlay);
  const useLyricsGradient =
    Boolean(assFileName) && Boolean(lyricsGradientFileName && lyricsGradientMaskAssFileName);
  const hasTitleCard = Boolean(titleCardAssFileName || titleCardColorOverlay);
  const useTitleCardGradient =
    Boolean(titleCardAssFileName) &&
    Boolean(titleCardGradientFileName && titleCardGradientMaskAssFileName);
  const hasEndCard = Boolean(endCardAssFileName || endCardColorOverlay);
  const useEndCardGradient =
    Boolean(endCardAssFileName) &&
    Boolean(endCardGradientFileName && endCardGradientMaskAssFileName);

  const inputs = new InputRegistry();
  inputs.add(audioPath); // input 0 is always audio
  const bgInputIdx = inputs.addIf(hasBgImage, backgroundImagePath);
  const vignetteMaskInputIdx = inputs.addIf(useVignetteMask, vignetteMaskFileName);
  const heatXMapInputIdx = inputs.addLoopingIf(useHeatWarp, heatWarpMaps?.xMapFileName);
  const heatYMapInputIdx = inputs.addLoopingIf(useHeatWarp, heatWarpMaps?.yMapFileName);
  const particlesInputIdx = useParticlesPipe
    ? inputs.addRawRgbaPipe(particlesRenderW, particlesRenderH, fps)
    : inputs.addIf(hasParticles, resolvedParticlesFile);
  const logoInputIdx = inputs.addIf(hasLogo, logoImagePath);
  let vizMaskInputIdx = -1;
  if (hasVisualizer && visualizer) {
    const { vw, vh } = getVisualizerPixelSize(width, height, visualizer);
    vizMaskInputIdx = inputs.addRawGrayPipe(vw, vh, fps);
  }
  const vizGradInputIdx = inputs.addIf(useVizGradient, visualizerGradientFileName);
  const lyricGradInputIdx = inputs.addIf(useLyricsGradient, lyricsGradientFileName);
  const titleGradInputIdx = inputs.addIf(useTitleCardGradient, titleCardGradientFileName);
  const endGradInputIdx = inputs.addIf(useEndCardGradient, endCardGradientFileName);
  const lyricColorMovieInputIdx = inputs.addOverlayMovie(lyricsColorOverlay);
  const titleColorMovieInputIdx = inputs.addOverlayMovie(titleCardColorOverlay);
  const endColorMovieInputIdx = inputs.addOverlayMovie(endCardColorOverlay);

  const isLayerActive = (id: OverlayLayerId): boolean => {
    if (id === "particles") return hasParticles;
    if (id === "logo") return hasLogo;
    if (id === "visualizer") return hasVisualizer;
    if (id === "lyrics") return hasLyrics;
    if (id === "titleCard") return hasTitleCard;
    return hasEndCard;
  };
  const activeOrderedLayers = orderedLayers.filter(isLayerActive);
  const logoIsFirstActiveOverlay = !useHeatWarp && activeOrderedLayers[0] === "logo";
  const isStaticSingleFrame = hasBgImage || (hasLogo && logoIsFirstActiveOverlay);

  const filters: string[] = [];

  // 1 & 2. Background layer, transform, image effects, and dim/vignette overlay
  const bgGraph = buildBackgroundFilterGraph({
    hasBgImage,
    bgInputIdx,
    vignetteMaskInputIdx,
    width,
    height,
    fps,
    durationSec: safeDuration,
    background: normalizedBg,
    imageWidth: backgroundImageWidth,
    imageHeight: backgroundImageHeight,
    singleFrame: isStaticSingleFrame,
  });
  filters.push(...bgGraph.filters);
  let currentLabel = bgGraph.outputLabel;

  // If static background frame won't be looped by an initial logo composite, loop it now
  if (isStaticSingleFrame && !(hasLogo && logoIsFirstActiveOverlay)) {
    filters.push(
      `[${currentLabel}]format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[bgloop]`
    );
    currentLabel = "bgloop";
  }

  // 2b. Optional Super Heat background heat-haze warp (displace filter using 4s looping maps)
  if (useHeatWarp && heatXMapInputIdx >= 0 && heatYMapInputIdx >= 0) {
    filters.push(
      `[${currentLabel}]format=gbrp[bgprewarp]`,
      `[${heatXMapInputIdx}:v]scale=${width}:${height}:flags=bilinear,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS,format=gbrp[hxmap]`,
      `[${heatYMapInputIdx}:v]scale=${width}:${height}:flags=bilinear,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS,format=gbrp[hymap]`,
      `[bgprewarp][hxmap][hymap]displace=edge=smear,format=yuv420p[bgwarped]`
    );
    currentLabel = "bgwarped";
  }

  // 3. Optional sample-accurate audio trim, audio fade-in/out, and intro/outro dead air padding
  const { audioMapArg } = appendAudioFilterStage({
    filters,
    trimRange,
    fadeConfig: audioFadeConfig,
    safeDuration,
    audioClipDurationSec,
    introDeadAirSec: safeIntroDeadAir,
    outroDeadAirSec: safeOutroDeadAir,
  });

  // 4. Composite all active overlay layers in user-defined bottom-to-top render order
  const lastActiveLayer = activeOrderedLayers[activeOrderedLayers.length - 1];
  for (const layerId of activeOrderedLayers) {
    if (layerId === "particles" && hasParticles && particlesInputIdx >= 0) {
      const outLabel = lastActiveLayer === "particles" ? "vout" : "withparticles";
      const eofOpt = useParticlesPipe ? "shortest=1" : "eof_action=pass";
      if (particlesRenderW !== width || particlesRenderH !== height) {
        filters.push(
          `[${particlesInputIdx}:v]scale=${width}:${height}:flags=bilinear[particlesfull]`,
          `[${currentLabel}][particlesfull]overlay=0:0:${eofOpt},format=yuv420p[${outLabel}]`
        );
      } else {
        filters.push(
          `[${currentLabel}][${particlesInputIdx}:v]overlay=0:0:${eofOpt},format=yuv420p[${outLabel}]`
        );
      }
      currentLabel = outLabel;
    } else if (layerId === "logo" && hasLogo) {
      currentLabel = appendLogoOverlayOnStream({
        filters,
        currentLabel,
        logoInputIdx,
        logo,
        width,
        loopAfterOverlay: logoIsFirstActiveOverlay && isStaticSingleFrame,
        fps,
        safeDuration,
      });
    } else if (layerId === "visualizer" && hasVisualizer && visualizer) {
      currentLabel = appendVisualizerStage({
        filters,
        currentLabel,
        visualizer,
        vizMaskInputIdx,
        useVizGradient,
        vizGradInputIdx,
        width,
        height,
        fps,
        safeDuration,
      });
    } else if (layerId === "lyrics" && (lyricsColorOverlay || assFileName)) {
      const outLabel = lastActiveLayer === "lyrics" ? "vout" : "withlyrics";
      if (lyricsColorOverlay && lyricColorMovieInputIdx >= 0) {
        currentLabel = appendColorOverlayMovieStage({
          filters,
          currentLabel,
          movieInputIdx: lyricColorMovieInputIdx,
          movie: lyricsColorOverlay,
          outLabel,
          safeDuration,
        });
      } else if (assFileName) {
        currentLabel = appendAssOverlayStage({
          filters,
          currentLabel,
          assFileName,
          fontsDirName,
          useGradient: useLyricsGradient,
          gradientMaskAssFileName: lyricsGradientMaskAssFileName,
          gradientInputIdx: lyricGradInputIdx,
          prefix: "lyric",
          outLabel,
          width,
          height,
          fps,
          safeDuration,
        });
      }
    } else if (layerId === "titleCard" && (titleCardColorOverlay || titleCardAssFileName)) {
      const outLabel = lastActiveLayer === "titleCard" ? "vout" : "withtitle";
      if (titleCardColorOverlay && titleColorMovieInputIdx >= 0) {
        currentLabel = appendColorOverlayMovieStage({
          filters,
          currentLabel,
          movieInputIdx: titleColorMovieInputIdx,
          movie: titleCardColorOverlay,
          outLabel,
          safeDuration,
        });
      } else if (titleCardAssFileName) {
        currentLabel = appendAssOverlayStage({
          filters,
          currentLabel,
          assFileName: titleCardAssFileName,
          fontsDirName,
          useGradient: useTitleCardGradient,
          gradientMaskAssFileName: titleCardGradientMaskAssFileName,
          gradientInputIdx: titleGradInputIdx,
          prefix: "title",
          outLabel,
          width,
          height,
          fps,
          safeDuration,
        });
      }
    } else if (layerId === "endCard" && (endCardColorOverlay || endCardAssFileName)) {
      const outLabel = lastActiveLayer === "endCard" ? "vout" : "withend";
      if (endCardColorOverlay && endColorMovieInputIdx >= 0) {
        currentLabel = appendColorOverlayMovieStage({
          filters,
          currentLabel,
          movieInputIdx: endColorMovieInputIdx,
          movie: endCardColorOverlay,
          outLabel,
          safeDuration,
        });
      } else if (endCardAssFileName) {
        currentLabel = appendAssOverlayStage({
          filters,
          currentLabel,
          assFileName: endCardAssFileName,
          fontsDirName,
          useGradient: useEndCardGradient,
          gradientMaskAssFileName: endCardGradientMaskAssFileName,
          gradientInputIdx: endGradInputIdx,
          prefix: "end",
          outLabel,
          width,
          height,
          fps,
          safeDuration,
        });
      }
    }
  }

  // 5. Optional Video Fade In / Fade Out from/to black (when fadeMode === "audio-video")
  const outputLabel = appendVideoFadeStage({
    filters,
    outputLabel: `[${currentLabel}]`,
    fadeConfig,
    safeDuration,
  });

  const filterComplex = filters.join(";");
  const metadataArgs = buildMetadataArgs(exportConfig);

  const args = [
    ...inputs.args,
    "-filter_complex",
    filterComplex,
    "-map",
    outputLabel,
    "-map",
    audioMapArg,
    ...metadataArgs,
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(fps),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-shortest",
    "-progress",
    "pipe:1",
    "-nostats",
    outputFileName,
  ];

  return { args, filterComplex, outputLabel };
}

function streamVisualizerMaskFrames(params: {
  proc: ChildProcess;
  job: ExportJob;
  track: VisualizerTrackData;
  visualizer: VisualizerConfig;
  width: number;
  height: number;
  fps: number;
  safeDuration: number;
  audioClipDurationSec?: number;
  introDeadAirSec?: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  titleCard?: TitleCardConfig;
  titleCardTiming?: VisualizerCardVisibilityTiming | null;
  endCard?: EndCardConfig;
  endCardTiming?: VisualizerCardVisibilityTiming | null;
}): void {
  const {
    proc,
    job,
    track,
    visualizer,
    width,
    height,
    fps,
    safeDuration,
    audioClipDurationSec,
    introDeadAirSec = 0,
    trimRange,
    fadeConfig,
    titleCard,
    titleCardTiming,
    endCard,
    endCardTiming,
  } = params;
  const stdin = proc.stdin;
  if (!stdin) return;

  const { vw, vh } = getVisualizerPixelSize(width, height, visualizer);
  const frameBytes = vw * vh;
  const totalFrames = Math.max(1, Math.ceil(safeDuration * fps) + 1);
  const normalizedViz = normalizeVisualizerConfig(visualizer);
  const frameScratch = createVisualizerFrame();
  const emptyMaskBuf = Buffer.alloc(frameBytes);

  let closed = false;
  const markClosed = () => {
    closed = true;
  };
  stdin.on("error", markClosed);
  stdin.on("close", markClosed);

  const waitForDrain = (): Promise<void> =>
    new Promise((resolve) => {
      if (closed || stdin.destroyed) {
        resolve();
        return;
      }
      const cleanup = () => {
        stdin.off("drain", onDone);
        stdin.off("close", onDone);
        stdin.off("error", onDone);
      };
      const onDone = () => {
        cleanup();
        resolve();
      };
      stdin.once("drain", onDone);
      stdin.once("close", onDone);
      stdin.once("error", onDone);
    });

  void (async () => {
    try {
      for (let f = 0; f < totalFrames; f++) {
        if (closed || job.status !== "running" || stdin.destroyed) break;
        const clipTimeSec = f / fps;
        const cardVisAlpha = computeVisualizerCardVisibilityAlpha({
          timeSec: clipTimeSec,
          hideDuringTitleCard: normalizedViz.hideDuringTitleCard,
          hideDuringEndCard: normalizedViz.hideDuringEndCard,
          titleCardEnabled: titleCard?.enabled,
          titleCardBehavior: titleCard?.behavior,
          titleCardTiming,
          endCardEnabled: endCard?.enabled,
          endCardTiming,
        });

        let buf: Buffer;
        if (cardVisAlpha <= 0.002) {
          buf = emptyMaskBuf;
        } else {
          const audioRelSec = clipTimeSec - introDeadAirSec;
          const inAudioWindow =
            audioRelSec >= -0.001 &&
            (audioClipDurationSec === undefined || audioRelSec <= audioClipDurationSec + 0.001);
          if (!inAudioWindow) {
            fillSilentVisualizerFrame(frameScratch);
          } else {
            const sourceTimeSec = trimRange.startSec + audioRelSec;
            const { audioGain } = computeFadeGainAtTime({
              timeSec: sourceTimeSec,
              trimRange,
              fade: fadeConfig,
            });
            sampleVisualizerFrameAtTime(track, sourceTimeSec, frameScratch, audioGain);
          }
          buf = Buffer.allocUnsafe(frameBytes);
          renderVisualizerMask(
            buf,
            vw,
            vh,
            normalizedViz.style,
            frameScratch,
            normalizedViz.detailMode
          );
          if (cardVisAlpha < 0.998) {
            for (let p = 0; p < frameBytes; p++) {
              const v = buf[p];
              if (v > 0) buf[p] = Math.round(v * cardVisAlpha);
            }
          }
        }

        const ok = stdin.write(buf);
        if (!ok) {
          await waitForDrain();
        } else if ((f & 15) === 15) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
    } catch {
      // Ignore broken-pipe / cancellation stream errors
    } finally {
      if (!stdin.destroyed && !stdin.writableEnded) {
        try {
          stdin.end();
        } catch {
          // Ignore end errors on closing pipe
        }
      }
    }
  })();
}

export async function startExportJob(params: ExportJobParams): Promise<ExportJob> {
  const id = randomUUID();
  const jobDir = path.join(getTmpJobsDir(), id);
  await mkdir(jobDir, { recursive: true });

  const { width, height } = getOutputDimensions(
    params.exportConfig.resolution,
    params.exportConfig.aspectRatio
  );
  const fullDurationSec =
    params.audio.durationSec && params.audio.durationSec > 0
      ? params.audio.durationSec
      : Math.max(5, params.cues.reduce((max, c) => Math.max(max, c.endSec), 0) + 1);
  const trimRange = resolveExportTrimRange({
    trimStartSec: params.exportConfig.trimStartSec,
    trimEndSec: params.exportConfig.trimEndSec,
    totalDurationSec: fullDurationSec,
  });
  const audioClipDurationSec = Math.max(
    0.5,
    trimRange.isTrimmed ? trimRange.clipDurationSec : fullDurationSec
  );

  const fps = params.exportConfig.fps || 30;
  const lyricsEnabled = params.style.enabled !== false;

  const fullShiftedForDeadAir = applyOffset(
    sanitizeCues(params.cues, fullDurationSec),
    params.exportConfig.offsetMs,
    fullDurationSec
  );
  const clippedForDeadAir = trimRange.isTrimmed
    ? clipCuesToRange(fullShiftedForDeadAir, trimRange.startSec, trimRange.endSec)
    : fullShiftedForDeadAir;
  const deadAir = resolveExportDeadAir({
    titleCard: params.titleCard,
    titleCardText: params.titleCardText,
    endCard: params.endCard,
    endCardText: params.endCardText,
    shiftedCues: clippedForDeadAir,
    clipStartSec: 0,
    clipAudioDurationSec: audioClipDurationSec,
    lyricsEnabled,
  });
  const introDeadAirSec = deadAir.introDeadAirSec;
  const outroDeadAirSec = deadAir.outroDeadAirSec;
  const progressDurationSec = Math.max(0.5, deadAir.totalOutputSec);
  const useAdvancedLyricsOverlay =
    lyricsEnabled && Boolean(params.colorEmojiSprites?.advancedLyrics);
  const useColorLyricsOverlay =
    !useAdvancedLyricsOverlay &&
    lyricsEnabled &&
    params.style.monochromeEmoji === false &&
    Boolean(params.colorEmojiSprites?.lyrics);
  const useLyricsGradient =
    lyricsEnabled &&
    !useAdvancedLyricsOverlay &&
    !useColorLyricsOverlay &&
    (params.style.karaokeEnabled
      ? params.style.karaokeHighlightColorMode === "gradient" &&
        (params.style.karaokeHighlightGradientColors?.length ?? 0) >= 2
      : params.style.textColorMode === "gradient" &&
        (params.style.textGradientColors?.length ?? 0) >= 2);

  const assFileName =
    lyricsEnabled && !useColorLyricsOverlay && !useAdvancedLyricsOverlay
      ? useLyricsGradient
        ? "subtitles_base.ass"
        : "subtitles.ass"
      : undefined;
  const outputFileName = "output.mp4";
  const outputPath = path.join(jobDir, outputFileName);

  // Collect every distinct font family used across Lyrics, per-cue overrides, Title Card, and End Card
  const allUsedFontFamilies: string[] = [];
  if (lyricsEnabled) {
    allUsedFontFamilies.push(params.style.fontFamily);
    for (const cue of params.cues) {
      if (cue.fontFamily?.trim()) {
        allUsedFontFamilies.push(cue.fontFamily.trim());
      }
    }
  }
  if (params.titleCard?.enabled && params.titleCard.fontFamily) {
    allUsedFontFamilies.push(params.titleCard.fontFamily);
  }
  if (params.endCard?.enabled && params.endCard.fontFamily) {
    allUsedFontFamilies.push(params.endCard.fontFamily);
  }
  const fontMetricScales =
    allUsedFontFamilies.length > 0 ? await resolveAssFontMetricScales(allUsedFontFamilies) : {};

  const pendingWrites: Promise<void>[] = [];
  let lyricsColorOverlay: RenderedColorOverlayMovie | undefined;
  let titleCardColorOverlay: RenderedColorOverlayMovie | undefined;
  let endCardColorOverlay: RenderedColorOverlayMovie | undefined;

  const normalizedParticles = normalizeParticlesConfig(params.particles);
  const hasParticles = normalizedParticles.enabled;
  const hasVisualizer = Boolean(params.visualizer?.enabled);
  const needsBeatAudio = needsTextAudioEnergy({
    style: params.style,
    titleCard: params.titleCard,
    endCard: params.endCard,
  });
  const needsVizTrack =
    hasVisualizer ||
    (hasParticles && normalizedParticles.audioReactivity > 0.001) ||
    needsBeatAudio;
  const vizTrackPromise = needsVizTrack
    ? getOrExtractVisualizerTrack(params.audio.id, params.audio.filePath)
    : Promise.resolve(null);

  if (useAdvancedLyricsOverlay && params.colorEmojiSprites?.advancedLyrics) {
    const bundle = params.colorEmojiSprites.advancedLyrics;
    pendingWrites.push(
      (needsBeatAudio ? vizTrackPromise : Promise.resolve(null)).then((resolvedTrack) =>
        renderAdvancedLyricsOverlayMovie({
          jobDir,
          fileName: "lyrics_advanced.mov",
          cues: params.cues,
          style: params.style,
          bundle,
          width,
          height,
          fps,
          offsetMs: params.exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          audioClipDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...(trimRange.isTrimmed
            ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
            : {}),
          visualizerTrack: resolvedTrack,
        }).then((movie) => {
          if (movie) lyricsColorOverlay = movie;
        })
      )
    );
  } else if (useColorLyricsOverlay && params.colorEmojiSprites?.lyrics) {
    const sprites = params.colorEmojiSprites.lyrics;
    pendingWrites.push(
      renderLyricsColorOverlayMovie({
        jobDir,
        fileName: "lyrics_color.mov",
        cues: params.cues,
        style: params.style,
        sprites,
        width,
        height,
        fps,
        offsetMs: params.exportConfig.offsetMs,
        clipDurationSec: progressDurationSec,
        introDeadAirSec,
        maxDurationSec: fullDurationSec,
        ...(trimRange.isTrimmed
          ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
          : {}),
      }).then((movie) => {
        if (movie) lyricsColorOverlay = movie;
      })
    );
  } else if (lyricsEnabled && assFileName) {
    const assContent = generateAssSubtitle({
      cues: params.cues,
      style: params.style,
      width,
      height,
      offsetMs: params.exportConfig.offsetMs,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: useLyricsGradient ? "gradient-base" : "full",
      fontMetricScales,
    });
    pendingWrites.push(writeFile(path.join(jobDir, assFileName), assContent, "utf8"));
  }

  let lyricsGradientMaskAssFileName: string | undefined;
  let lyricsGradientFileName: string | undefined;
  if (useLyricsGradient) {
    lyricsGradientMaskAssFileName = "subtitles_mask.ass";
    const maskAssContent = generateAssSubtitle({
      cues: params.cues,
      style: params.style,
      width,
      height,
      offsetMs: params.exportConfig.offsetMs,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: "gradient-mask",
      fontMetricScales,
    });
    pendingWrites.push(
      writeFile(path.join(jobDir, lyricsGradientMaskAssFileName), maskAssContent, "utf8")
    );

    lyricsGradientFileName = "lyrics_gradient.ppm";
    const effectiveCues = trimRange.isTrimmed
      ? clipCuesToRange(params.cues, trimRange.startSec, trimRange.endSec)
      : params.cues;
    const maxActiveLines = effectiveCues.reduce((max, c) => {
      const cueMaxChars = computeMaxCharsPerLine({
        width,
        height,
        fontSizePx: params.style.fontSizePx,
        maxWidthPct: params.style.maxWidthPct,
        bold: params.style.bold,
        fontFamily: resolveCueFontFamily(c, params.style.fontFamily),
      });
      return Math.max(max, wrapLyricText(c.text, cueMaxChars).length);
    }, 1);
    const span = getLyricsGradientSpan(width, height, params.style, maxActiveLines);
    const lyricGradColors = params.style.karaokeEnabled
      ? params.style.karaokeHighlightGradientColors
      : params.style.textGradientColors;
    const lyricGradDir = params.style.karaokeEnabled
      ? params.style.karaokeHighlightGradientDirection || "horizontal"
      : params.style.textGradientDirection || "horizontal";
    const lyricPpm = generateGradientPpmBuffer(
      width,
      height,
      lyricGradColors,
      lyricGradDir,
      span
    );
    pendingWrites.push(writeFile(path.join(jobDir, lyricsGradientFileName), lyricPpm));
  }

  let visualizerGradientFileName: string | undefined;
  if (
    params.visualizer?.enabled &&
    params.visualizer.colorMode === "gradient" &&
    (params.visualizer.gradientColors?.length ?? 0) >= 2
  ) {
    const normalizedViz = normalizeVisualizerConfig(params.visualizer);
    const { vw, vh } = getVisualizerPixelSize(width, height, normalizedViz);
    const vizSpan = getVisualizerGradientSpan(vw, vh, normalizedViz);
    visualizerGradientFileName = "visualizer_gradient.ppm";
    const ppmBuf = generateGradientPpmBuffer(
      vw,
      vh,
      normalizedViz.gradientColors,
      normalizedViz.gradientDirection,
      vizSpan
    );
    pendingWrites.push(writeFile(path.join(jobDir, visualizerGradientFileName), ppmBuf));
  }

  let titleCardAssFileName: string | undefined;
  let titleCardGradientMaskAssFileName: string | undefined;
  let titleCardGradientFileName: string | undefined;
  if (params.titleCard?.enabled) {
    const normalizedTitleCard = normalizeTitleCardConfig(params.titleCard);
    const normalizedTitleText = normalizeTitleCardText(params.titleCardText);
    const useAdvancedTitleOverlay = Boolean(params.colorEmojiSprites?.advancedTitleCard);
    const useColorTitleOverlay =
      !useAdvancedTitleOverlay &&
      normalizedTitleCard.monochromeEmoji === false &&
      Boolean(params.colorEmojiSprites?.titleCard);

    if (useAdvancedTitleOverlay && params.colorEmojiSprites?.advancedTitleCard) {
      const bundle = params.colorEmojiSprites.advancedTitleCard;
      pendingWrites.push(
        (needsBeatAudio ? vizTrackPromise : Promise.resolve(null)).then((resolvedTrack) =>
          renderAdvancedTitleCardOverlayMovie({
            jobDir,
            fileName: "title_card_advanced.mov",
            config: normalizedTitleCard,
            text: normalizedTitleText,
            cues: params.cues,
            lyricsEnabled,
            bundle,
            width,
            height,
            fps,
            offsetMs: params.exportConfig.offsetMs,
            clipDurationSec: progressDurationSec,
            audioClipDurationSec,
            introDeadAirSec,
            maxDurationSec: fullDurationSec,
            ...(trimRange.isTrimmed
              ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
              : {}),
            visualizerTrack: resolvedTrack,
          }).then((movie) => {
            if (movie) titleCardColorOverlay = movie;
          })
        )
      );
    } else if (useColorTitleOverlay && params.colorEmojiSprites?.titleCard) {
      const sprites = params.colorEmojiSprites.titleCard;
      pendingWrites.push(
        renderTitleCardColorOverlayMovie({
          jobDir,
          fileName: "title_card_color.mov",
          config: normalizedTitleCard,
          text: normalizedTitleText,
          cues: params.cues,
          lyricsEnabled,
          sprites,
          width,
          height,
          fps,
          offsetMs: params.exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...(trimRange.isTrimmed
            ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
            : {}),
        }).then((movie) => {
          if (movie) titleCardColorOverlay = movie;
        })
      );
    } else {
    const useTitleCardGradient =
      normalizedTitleCard.titleColorMode === "gradient" &&
      normalizedTitleCard.titleGradientColors.length >= 2 &&
      Boolean(normalizedTitleText.title.trim());

    const titleBaseAss = generateTitleCardAss({
      config: normalizedTitleCard,
      text: normalizedTitleText,
      cues: params.cues,
      lyricsEnabled,
      width,
      height,
      offsetMs: params.exportConfig.offsetMs,
      clipDurationSec: progressDurationSec,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: useTitleCardGradient ? "gradient-base" : "full",
      fontMetricScales,
    });

    if (titleBaseAss) {
      titleCardAssFileName = useTitleCardGradient ? "title_card_base.ass" : "title_card.ass";
      pendingWrites.push(writeFile(path.join(jobDir, titleCardAssFileName), titleBaseAss, "utf8"));

      if (useTitleCardGradient) {
        const titleMaskAss = generateTitleCardAss({
          config: normalizedTitleCard,
          text: normalizedTitleText,
          cues: params.cues,
          lyricsEnabled,
          width,
          height,
          offsetMs: params.exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...(trimRange.isTrimmed
            ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
            : {}),
          renderPass: "gradient-mask",
          fontMetricScales,
        });
        if (titleMaskAss) {
          titleCardGradientMaskAssFileName = "title_card_mask.ass";
          pendingWrites.push(
            writeFile(path.join(jobDir, titleCardGradientMaskAssFileName), titleMaskAss, "utf8")
          );
          titleCardGradientFileName = "title_card_gradient.ppm";
          const titleSpan = getTitleCardGradientSpan(
            width,
            height,
            normalizedTitleCard,
            normalizedTitleText
          );
          const titlePpm = generateGradientPpmBuffer(
            width,
            height,
            normalizedTitleCard.titleGradientColors,
            normalizedTitleCard.titleGradientDirection,
            titleSpan
          );
          pendingWrites.push(writeFile(path.join(jobDir, titleCardGradientFileName), titlePpm));
        }
      }
    }
    }
  }

  let endCardAssFileName: string | undefined;
  let endCardGradientMaskAssFileName: string | undefined;
  let endCardGradientFileName: string | undefined;
  if (params.endCard?.enabled) {
    const normalizedEndCard = normalizeEndCardConfig(params.endCard);
    const normalizedEndText = normalizeTitleCardText(params.endCardText);
    const useAdvancedEndOverlay = Boolean(params.colorEmojiSprites?.advancedEndCard);
    const useColorEndOverlay =
      !useAdvancedEndOverlay &&
      normalizedEndCard.monochromeEmoji === false &&
      Boolean(params.colorEmojiSprites?.endCard);

    if (useAdvancedEndOverlay && params.colorEmojiSprites?.advancedEndCard) {
      const bundle = params.colorEmojiSprites.advancedEndCard;
      pendingWrites.push(
        (needsBeatAudio ? vizTrackPromise : Promise.resolve(null)).then((resolvedTrack) =>
          renderAdvancedEndCardOverlayMovie({
            jobDir,
            fileName: "end_card_advanced.mov",
            config: normalizedEndCard,
            text: normalizedEndText,
            cues: params.cues,
            lyricsEnabled,
            bundle,
            width,
            height,
            fps,
            offsetMs: params.exportConfig.offsetMs,
            clipDurationSec: progressDurationSec,
            audioClipDurationSec,
            introDeadAirSec,
            maxDurationSec: fullDurationSec,
            ...(trimRange.isTrimmed
              ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
              : {}),
            visualizerTrack: resolvedTrack,
          }).then((movie) => {
            if (movie) endCardColorOverlay = movie;
          })
        )
      );
    } else if (useColorEndOverlay && params.colorEmojiSprites?.endCard) {
      const sprites = params.colorEmojiSprites.endCard;
      pendingWrites.push(
        renderEndCardColorOverlayMovie({
          jobDir,
          fileName: "end_card_color.mov",
          config: normalizedEndCard,
          text: normalizedEndText,
          cues: params.cues,
          lyricsEnabled,
          sprites,
          width,
          height,
          fps,
          offsetMs: params.exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...(trimRange.isTrimmed
            ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
            : {}),
        }).then((movie) => {
          if (movie) endCardColorOverlay = movie;
        })
      );
    } else {
    const useEndCardGradient =
      normalizedEndCard.titleColorMode === "gradient" &&
      normalizedEndCard.titleGradientColors.length >= 2 &&
      Boolean(normalizedEndText.title.trim());

    const endBaseAss = generateEndCardAss({
      config: normalizedEndCard,
      text: normalizedEndText,
      cues: params.cues,
      lyricsEnabled,
      width,
      height,
      offsetMs: params.exportConfig.offsetMs,
      clipDurationSec: progressDurationSec,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: useEndCardGradient ? "gradient-base" : "full",
      fontMetricScales,
    });

    if (endBaseAss) {
      endCardAssFileName = useEndCardGradient ? "end_card_base.ass" : "end_card.ass";
      pendingWrites.push(writeFile(path.join(jobDir, endCardAssFileName), endBaseAss, "utf8"));

      if (useEndCardGradient) {
        const endMaskAss = generateEndCardAss({
          config: normalizedEndCard,
          text: normalizedEndText,
          cues: params.cues,
          lyricsEnabled,
          width,
          height,
          offsetMs: params.exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...(trimRange.isTrimmed
            ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
            : {}),
          renderPass: "gradient-mask",
          fontMetricScales,
        });
        if (endMaskAss) {
          endCardGradientMaskAssFileName = "end_card_mask.ass";
          pendingWrites.push(
            writeFile(path.join(jobDir, endCardGradientMaskAssFileName), endMaskAss, "utf8")
          );
          endCardGradientFileName = "end_card_gradient.ppm";
          const endSpan = getTitleCardGradientSpan(
            width,
            height,
            normalizedEndCard,
            normalizedEndText
          );
          const endPpm = generateGradientPpmBuffer(
            width,
            height,
            normalizedEndCard.titleGradientColors,
            normalizedEndCard.titleGradientDirection,
            endSpan
          );
          pendingWrites.push(writeFile(path.join(jobDir, endCardGradientFileName), endPpm));
        }
      }
    }
    }
  }

  // Stage bundled monochrome Noto Emoji font + active bundled OFL, Google, & user-local fonts inside jobDir/fonts/
  let fontsDirName: string | undefined;
  const usesAnyAss = Boolean(assFileName || titleCardAssFileName || endCardAssFileName);
  if (usesAnyAss) {
    const fontsRoot = getFontsDir();
    const filesToStage: Array<{ srcPath: string; destFileName: string }> = [];
    const monoFontSrc = path.join(fontsRoot, MONOCHROME_EMOJI_FONT_FILE);
    if (existsSync(monoFontSrc)) {
      filesToStage.push({ srcPath: monoFontSrc, destFileName: MONOCHROME_EMOJI_FONT_FILE });
    }
    const extraFonts = await resolveStageableFontFiles(allUsedFontFamilies, fontsRoot);
    for (const item of extraFonts) {
      if (item.destFileName.toLowerCase() !== MONOCHROME_EMOJI_FONT_FILE.toLowerCase()) {
        filesToStage.push(item);
      }
    }
    if (filesToStage.length > 0) {
      fontsDirName = "fonts";
      const jobFontsDir = path.join(jobDir, fontsDirName);
      pendingWrites.push(
        mkdir(jobFontsDir, { recursive: true }).then(async () => {
          await Promise.all(
            filesToStage.map((f) => copyFile(f.srcPath, path.join(jobFontsDir, f.destFileName)))
          );
        })
      );
    }
  }

  let vignetteMaskFileName: string | undefined;
  const normalizedBg = normalizeBackgroundConfig(params.background);
  if (
    normalizedBg.mode === "image" &&
    normalizedBg.imageVisible &&
    Boolean(params.backgroundImage) &&
    normalizedBg.overlayMode === "vignette" &&
    normalizedBg.overlayOpacity > 0
  ) {
    vignetteMaskFileName = "vignette_mask.pgm";
    const vigBuf = generateVignettePgmBuffer(
      width,
      height,
      normalizedBg.overlayOpacity,
      normalizedBg.vignetteSoftness
    );
    pendingWrites.push(writeFile(path.join(jobDir, vignetteMaskFileName), vigBuf));
  }

  const hasBgImageVisible =
    normalizedBg.mode === "image" && normalizedBg.imageVisible && Boolean(params.backgroundImage);
  const needsHeatWarp =
    hasParticles &&
    normalizedParticles.effect === "super-heat" &&
    normalizedParticles.bgHeatWarp &&
    hasBgImageVisible;

  let vizTrack: VisualizerTrackData | null = null;
  try {
    const [, resolvedVizTrack] = await Promise.all([Promise.all(pendingWrites), vizTrackPromise]);
    vizTrack = resolvedVizTrack;
  } catch (err) {
    await cleanupJobDirAsync(jobDir);
    throw err;
  }

  const safeDuration = Math.max(0.5, progressDurationSec);
  const fadeConfig = resolveExportFadeConfig({
    exportConfig: params.exportConfig,
    trimRange: {
      ...trimRange,
      clipDurationSec: audioClipDurationSec,
    },
  });

  const streamParticlesDirect = hasParticles && !hasVisualizer;
  const particleExportSize = getParticleExportRenderSize(
    width,
    height,
    normalizedParticles.effect
  );

  const job: ExportJob = {
    id,
    status: "running",
    progress: 0,
    message:
      hasParticles && !streamParticlesDirect
        ? "Rendering midground particles..."
        : "Starting FFmpeg render...",
    outputPath,
    downloadName: params.destinationPath
      ? path.basename(params.destinationPath)
      : sanitizeExportFileName(params.exportConfig.outputName),
    jobDir,
    emitter: new EventEmitter(),
  };
  jobs.set(id, job);

  const launchMainFfmpeg = (
    particlesOverlay?: RenderedParticlesOverlay,
    heatWarpMaps?: RenderedHeatWarpMaps
  ) => {
    if (job.status !== "running") return;

    const progressBase = particlesOverlay ? 35 : 0;
    const progressSpan = 100 - progressBase;

    const { args } = buildFfmpegArgs({
      audioPath: params.audio.filePath,
      backgroundImagePath: params.backgroundImage?.filePath,
      backgroundImageWidth: params.backgroundImage?.width,
      backgroundImageHeight: params.backgroundImage?.height,
      vignetteMaskFileName,
      particlesOverlay,
      particlesPipe: streamParticlesDirect
        ? { renderW: particleExportSize.renderW, renderH: particleExportSize.renderH }
        : undefined,
      heatWarpMaps,
      logoImagePath: params.logoImage?.filePath,
      visualizerGradientFileName,
      lyricsGradientFileName,
      lyricsGradientMaskAssFileName,
      assFileName,
      lyricsColorOverlay,
      titleCardAssFileName,
      titleCardColorOverlay,
      titleCardGradientFileName,
      titleCardGradientMaskAssFileName,
      endCardAssFileName,
      endCardColorOverlay,
      endCardGradientFileName,
      endCardGradientMaskAssFileName,
      fontsDirName,
      layerOrder: params.layerOrder,
      outputFileName,
      durationSec: fullDurationSec,
      background: normalizedBg,
      logo: params.logo,
      visualizer: params.visualizer,
      exportConfig: params.exportConfig,
      precomputedTrimRange: trimRange,
      introDeadAirSec,
      outroDeadAirSec,
    });

    const ffmpegBin = getFfmpegPath();
    const usesStdinPipe = hasVisualizer || streamParticlesDirect;
    const proc = usesStdinPipe
      ? spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "pipe", "pipe"] })
      : spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["ignore", "pipe", "pipe"] });
    job.process = proc;

    if (hasVisualizer && vizTrack && params.visualizer) {
      const normalizedVizForHide = normalizeVisualizerConfig(params.visualizer);
      const outputShiftedCues =
        introDeadAirSec > 0 ? shiftCuesByDelay(clippedForDeadAir, introDeadAirSec) : clippedForDeadAir;
      const vizTitleTiming =
        normalizedVizForHide.hideDuringTitleCard && params.titleCard?.enabled
          ? resolveTitleCardTiming({
              config: normalizeTitleCardConfig(params.titleCard),
              text: normalizeTitleCardText(params.titleCardText),
              shiftedCues: outputShiftedCues,
              clipStartSec: 0,
              clipDurationSec: safeDuration,
              lyricsEnabled,
              lyricsStyleY: params.style.y,
            })
          : null;
      const vizEndTiming =
        normalizedVizForHide.hideDuringEndCard && params.endCard?.enabled
          ? resolveEndCardTiming({
              config: normalizeEndCardConfig(params.endCard),
              text: normalizeTitleCardText(params.endCardText),
              shiftedCues: outputShiftedCues,
              clipStartSec: 0,
              clipDurationSec: safeDuration,
              lyricsEnabled,
            })
          : null;

      streamVisualizerMaskFrames({
        proc,
        job,
        track: vizTrack,
        visualizer: params.visualizer,
        width,
        height,
        fps,
        safeDuration,
        audioClipDurationSec,
        introDeadAirSec,
        trimRange,
        fadeConfig,
        titleCard: params.titleCard,
        titleCardTiming: vizTitleTiming,
        endCard: params.endCard,
        endCardTiming: vizEndTiming,
      });
    } else if (streamParticlesDirect) {
      streamParticlesRgbaFrames({
        proc,
        particles: normalizedParticles,
        renderW: particleExportSize.renderW,
        renderH: particleExportSize.renderH,
        fps,
        durationSec: safeDuration,
        audioClipDurationSec,
        introDeadAirSec,
        trimRange,
        fadeConfig,
        visualizerTrack: vizTrack,
        isCancelled: () => job.status !== "running",
      });
    }

    let stderrTail = "";
    proc.stderr.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000);
    });

    let stdoutBuffer = "";
    proc.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";

      for (const line of lines) {
        if (line.startsWith("out_time_us=")) {
          const us = Number.parseInt(line.split("=")[1] ?? "", 10);
          if (Number.isFinite(us) && us >= 0 && progressDurationSec > 0) {
            const rawFrac = Math.max(0, Math.min(1, us / 1_000_000 / progressDurationSec));
            const pct = Math.min(99, Math.round(progressBase + rawFrac * progressSpan));
            job.progress = pct;
            job.message = `Rendering video... ${pct}%`;
            job.emitter.emit("progress", {
              status: job.status,
              progress: job.progress,
              message: job.message,
            });
          }
        } else if (line === "progress=end") {
          job.progress = 100;
        }
      }
    });

    proc.on("error", (err) => {
      job.status = "error";
      job.error = err.message;
      job.message = `FFmpeg failed to start: ${err.message}`;
      job.process = undefined;
      void cleanupJobDirAsync(jobDir);
      job.emitter.emit("progress", {
        status: job.status,
        progress: job.progress,
        message: job.message,
        error: job.error,
      });
      scheduleJobEviction(job);
    });

    proc.on("close", (code) => {
      void (async () => {
        job.process = undefined;

        if (job.status === "cancelled") {
          await cleanupJobDirAsync(jobDir);
          job.emitter.emit("progress", {
            status: "cancelled",
            progress: job.progress,
            message: "Export cancelled.",
          });
          scheduleJobEviction(job);
          return;
        }

        if (code === 0 && existsSync(outputPath)) {
          if (params.destinationPath) {
            job.progress = 99;
            job.message = "Finalizing and saving MP4...";
            job.emitter.emit("progress", {
              status: "running",
              progress: 99,
              message: job.message,
            });
            try {
              await saveExportFileAtomically(outputPath, params.destinationPath);
              job.savedPath = params.destinationPath;
              void cleanupJobDirAsync(jobDir);
            } catch (err) {
              job.status = "error";
              job.error = (err as Error).message || "Failed to write exported file to destination.";
              job.message = "Failed to save exported MP4.";
              void cleanupJobDirAsync(jobDir);
              job.emitter.emit("progress", {
                status: "error",
                progress: job.progress,
                message: job.message,
                error: job.error,
              });
              scheduleJobEviction(job);
              return;
            }
          }

          job.status = "done";
          job.progress = 100;
          job.message = job.savedPath ? "Export saved!" : "Export complete!";
          job.emitter.emit("progress", {
            status: "done",
            progress: 100,
            message: job.message,
            savedPath: job.savedPath,
          });
          scheduleJobEviction(job);
        } else {
          job.status = "error";
          job.error = stderrTail.trim() || `FFmpeg exited with code ${code}`;
          job.message = "FFmpeg render failed.";
          void cleanupJobDirAsync(jobDir);
          job.emitter.emit("progress", {
            status: "error",
            progress: job.progress,
            message: job.message,
            error: job.error,
          });
          scheduleJobEviction(job);
        }
      })();
    });
  };

  if (hasParticles && !streamParticlesDirect) {
    void (async () => {
      try {
        const heatWarpPromise = needsHeatWarp
          ? renderHeatWarpMapMovies({
              jobDir,
              xMapFileName: "heat_xmap.mov",
              yMapFileName: "heat_ymap.mov",
              videoWidth: width,
              videoHeight: height,
              fps,
              seed: normalizedParticles.seed,
              strength: normalizedParticles.bgHeatWarpStrength,
              isCancelled: () => job.status !== "running",
            })
          : Promise.resolve(undefined);

        const particlesOverlayPromise = renderParticlesOverlayMovie({
          jobDir,
          fileName: "particles_overlay.mov",
          particles: normalizedParticles,
          width,
          height,
          fps,
          durationSec: safeDuration,
          audioClipDurationSec,
          introDeadAirSec,
          trimRange,
          fadeConfig,
          visualizerTrack: vizTrack,
          isCancelled: () => job.status !== "running",
          onProcess: (p) => {
            job.process = p;
          },
          onProgress: (frac) => {
            if (job.status !== "running") return;
            const pct = Math.min(34, Math.round(frac * 34));
            job.progress = pct;
            job.message = `Rendering midground particles... ${Math.round(frac * 100)}%`;
            job.emitter.emit("progress", {
              status: "running",
              progress: job.progress,
              message: job.message,
            });
          },
        });

        const [particlesOverlay, heatWarpMaps] = await Promise.all([
          particlesOverlayPromise,
          heatWarpPromise,
        ]);

        if (job.status !== "running") {
          await cleanupJobDirAsync(jobDir);
          job.emitter.emit("progress", {
            status: "cancelled",
            progress: job.progress,
            message: "Export cancelled.",
          });
          scheduleJobEviction(job);
          return;
        }

        job.progress = 35;
        job.message = "Compositing video with FFmpeg...";
        job.emitter.emit("progress", {
          status: "running",
          progress: 35,
          message: job.message,
        });
        launchMainFfmpeg(particlesOverlay, heatWarpMaps);
      } catch (err) {
        job.process = undefined;
        await cleanupJobDirAsync(jobDir);
        if (job.status === "cancelled") {
          job.emitter.emit("progress", {
            status: "cancelled",
            progress: job.progress,
            message: "Export cancelled.",
          });
        } else {
          job.status = "error";
          job.error = (err as Error).message || "Failed to render midground particle layer.";
          job.message = "Particle render failed.";
          job.emitter.emit("progress", {
            status: "error",
            progress: job.progress,
            message: job.message,
            error: job.error,
          });
        }
        scheduleJobEviction(job);
      }
    })();
  } else if (streamParticlesDirect && needsHeatWarp) {
    void (async () => {
      try {
        const heatWarpMaps = await renderHeatWarpMapMovies({
          jobDir,
          xMapFileName: "heat_xmap.mov",
          yMapFileName: "heat_ymap.mov",
          videoWidth: width,
          videoHeight: height,
          fps,
          seed: normalizedParticles.seed,
          strength: normalizedParticles.bgHeatWarpStrength,
          isCancelled: () => job.status !== "running",
        });

        if (job.status !== "running") {
          await cleanupJobDirAsync(jobDir);
          job.emitter.emit("progress", {
            status: "cancelled",
            progress: job.progress,
            message: "Export cancelled.",
          });
          scheduleJobEviction(job);
          return;
        }

        launchMainFfmpeg(undefined, heatWarpMaps);
      } catch (err) {
        job.process = undefined;
        await cleanupJobDirAsync(jobDir);
        if (job.status === "cancelled") {
          job.emitter.emit("progress", {
            status: "cancelled",
            progress: job.progress,
            message: "Export cancelled.",
          });
        } else {
          job.status = "error";
          job.error = (err as Error).message || "Failed to generate heat warp maps.";
          job.message = "Heat warp prep failed.";
          job.emitter.emit("progress", {
            status: "error",
            progress: job.progress,
            message: job.message,
            error: job.error,
          });
        }
        scheduleJobEviction(job);
      }
    })();
  } else {
    launchMainFfmpeg();
  }

  return job;
}

export function cancelExportJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== "running") return false;
  job.status = "cancelled";
  job.message = "Cancelling export...";
  try {
    job.process?.stdin?.destroy();
    job.process?.kill("SIGTERM");
  } catch {
    // Ignore kill errors
  }
  return true;
}

export function cleanupJobDir(jobDir: string): void {
  try {
    if (existsSync(jobDir)) {
      rmSync(jobDir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

export async function cleanupJobDirAsync(jobDir: string): Promise<void> {
  try {
    await removePathSafeAsync(jobDir, 5);
  } catch {
    // Ignore cleanup errors
  }
}
