import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import {
  getCurrentYearString,
  MAX_GRADIENT_COLORS,
  stripMp4Extension,
  type BackgroundConfig,
  type ExportConfig,
  type GradientDirection,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type VisualizerConfig,
} from "../../src/shared/types.js";
import {
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  normalizeBackgroundConfig,
} from "../../src/shared/backgroundConfig.js";
import { parseHexRgb, toFfmpegHexColor } from "../../src/shared/colorUtils.js";
import {
  getOutputDimensions,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../../src/shared/exportTiming.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  wrapLyricText,
} from "../../src/shared/lyricLayout.js";
import { generateAssSubtitle } from "./assGenerator.js";
import {
  buildBackgroundFilterGraph,
  generateVignettePgmBuffer,
} from "./backgroundFilters.js";
import type { StoredAsset } from "./mediaStore.js";

const TMP_JOBS_DIR = path.resolve(process.cwd(), "server", "tmp", "jobs");

export interface ExportJobParams {
  audio: StoredAsset;
  backgroundImage?: StoredAsset;
  logoImage?: StoredAsset;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer?: VisualizerConfig;
  exportConfig: ExportConfig;
  cues: LyricCue[];
  destinationPath?: string;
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

function interpolateStops(stops: Array<[number, number, number]>, t: number): [number, number, number] {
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
  const pixels = Buffer.allocUnsafe(safeW * safeH * 3);

  const axisSize = direction === "vertical" ? safeH : safeW;
  const spanStart = span ? Math.max(0, Math.min(axisSize - 1, span.start)) : 0;
  const spanEnd = span
    ? Math.max(spanStart + 1, Math.min(axisSize - 1, span.end))
    : Math.max(1, axisSize - 1);
  const spanLen = Math.max(1, spanEnd - spanStart);

  if (direction === "vertical") {
    for (let y = 0; y < safeH; y++) {
      const t = (y - spanStart) / spanLen;
      const [r, g, b] = interpolateStops(stops, t);
      const rowOffset = y * safeW * 3;
      for (let x = 0; x < safeW; x++) {
        const p = rowOffset + x * 3;
        pixels[p] = r;
        pixels[p + 1] = g;
        pixels[p + 2] = b;
      }
    }
  } else {
    const firstRow = Buffer.allocUnsafe(safeW * 3);
    for (let x = 0; x < safeW; x++) {
      const t = (x - spanStart) / spanLen;
      const [r, g, b] = interpolateStops(stops, t);
      const p = x * 3;
      firstRow[p] = r;
      firstRow[p + 1] = g;
      firstRow[p + 2] = b;
    }
    for (let y = 0; y < safeH; y++) {
      firstRow.copy(pixels, y * safeW * 3);
    }
  }

  return Buffer.concat([header, pixels]);
}

export function getLyricsGradientSpan(
  width: number,
  height: number,
  style: LyricsStyleConfig,
  maxActiveLines = 1
): { start: number; end: number } {
  const direction = style.textGradientDirection || "horizontal";
  if (direction === "vertical") {
    const scaleFactor = Math.min(width, height) / 1080;
    const activeFontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
    const anchorY = Math.round(height * style.y);
    const lines = Math.max(1, maxActiveLines);
    const halfH = Math.max(
      8,
      Math.round(activeFontSize * ACTIVE_LINE_HEIGHT_MULT * lines * 0.5)
    );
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

const TRANSIENT_FS_CODES = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryFsOp<T>(op: () => Promise<T>, maxAttempts = 8): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === maxAttempts) {
        throw err;
      }
      await delay(Math.min(1500, 150 * attempt));
    }
  }
  throw lastErr;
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
    if (code !== "EXDEV") {
      // Fall through to temp-copy path if rename failed on an existing locked target,
      // otherwise rethrow non-cross-device errors after attempting fallback only for EXDEV
      if (!code || !TRANSIENT_FS_CODES.has(code)) {
        throw err;
      }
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

export function getVisualizerPixelSize(
  videoWidth: number,
  videoHeight: number,
  visualizer: VisualizerConfig
): { vw: number; vh: number } {
  const vw = Math.min(videoWidth, roundEven(videoWidth * Math.max(0.15, Math.min(1, visualizer.widthPct)), 64));
  const vh = Math.min(videoHeight, roundEven(videoHeight * Math.max(0.04, Math.min(0.4, visualizer.heightPct)), 24));
  return { vw, vh };
}

export interface FilterGraphResult {
  args: string[];
  filterComplex: string;
  outputLabel: string;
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
  logoImagePath?: string;
  visualizerGradientFileName?: string;
  lyricsGradientFileName?: string;
  lyricsGradientMaskAssFileName?: string;
  assFileName?: string;
  outputFileName: string;
  durationSec: number;
  background: BackgroundConfig;
  logo: LogoConfig;
  visualizer?: VisualizerConfig;
  exportConfig: ExportConfig;
}): FilterGraphResult {
  const {
    audioPath,
    backgroundImagePath,
    backgroundImageWidth,
    backgroundImageHeight,
    vignetteMaskFileName,
    logoImagePath,
    visualizerGradientFileName,
    lyricsGradientFileName,
    lyricsGradientMaskAssFileName,
    assFileName,
    outputFileName,
    durationSec,
    background,
    logo,
    visualizer,
    exportConfig,
  } = params;

  const normalizedBg = normalizeBackgroundConfig(background);
  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const fps = exportConfig.fps || 30;
  const fullDurationSec = Math.max(0.5, durationSec);
  const trimRange = resolveExportTrimRange({
    trimStartSec: exportConfig.trimStartSec,
    trimEndSec: exportConfig.trimEndSec,
    totalDurationSec: fullDurationSec,
  });
  const safeDuration = Math.max(0.5, trimRange.isTrimmed ? trimRange.clipDurationSec : fullDurationSec);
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
  const hasVisualizer = Boolean(visualizer?.enabled);
  const useVizGradient =
    hasVisualizer &&
    visualizer?.colorMode === "gradient" &&
    (visualizer.gradientColors?.length ?? 0) >= 2 &&
    Boolean(visualizerGradientFileName);
  const hasLyrics = Boolean(assFileName);
  const useLyricsGradient =
    hasLyrics && Boolean(lyricsGradientFileName && lyricsGradientMaskAssFileName);

  const inputArgs: string[] = ["-y", "-i", audioPath];
  let nextInputIdx = 1;
  let bgInputIdx = -1;
  let vignetteMaskInputIdx = -1;
  let logoInputIdx = -1;
  let vizGradInputIdx = -1;
  let lyricGradInputIdx = -1;

  const isStaticSingleFrame = hasBgImage || hasLogo;

  if (hasBgImage && backgroundImagePath) {
    bgInputIdx = nextInputIdx++;
    inputArgs.push("-i", backgroundImagePath);
  }
  if (useVignetteMask && vignetteMaskFileName) {
    vignetteMaskInputIdx = nextInputIdx++;
    inputArgs.push("-i", vignetteMaskFileName);
  }
  if (hasLogo && logoImagePath) {
    logoInputIdx = nextInputIdx++;
    inputArgs.push("-i", logoImagePath);
  }
  if (useVizGradient && visualizerGradientFileName) {
    vizGradInputIdx = nextInputIdx++;
    inputArgs.push("-i", visualizerGradientFileName);
  }
  if (useLyricsGradient && lyricsGradientFileName) {
    lyricGradInputIdx = nextInputIdx++;
    inputArgs.push("-i", lyricsGradientFileName);
  }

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

  // 3. Optional logo overlay (composited once on the static frame before looping to fps)
  if (hasLogo) {
    const logoWidth = Math.max(24, Math.round(width * Math.max(0.03, Math.min(0.6, logo.widthPct))));
    const opacity = Math.max(0.05, Math.min(1, logo.opacity)).toFixed(3);
    const xPct = Math.max(LOGO_POS_MIN, Math.min(LOGO_POS_MAX, logo.x)).toFixed(4);
    const yPct = Math.max(LOGO_POS_MIN, Math.min(LOGO_POS_MAX, logo.y)).toFixed(4);

    filters.push(
      `[${logoInputIdx}:v]scale=${logoWidth}:-1,format=rgba,colorchannelmixer=aa=${opacity}[logo]`,
      `[${currentLabel}][logo]overlay=x=W*(${xPct})-w/2:y=H*(${yPct})-h/2:shortest=1,format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[withlogo]`
    );
    currentLabel = "withlogo";
  } else if (isStaticSingleFrame) {
    filters.push(
      `[${currentLabel}]format=yuv420p,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[bgloop]`
    );
    currentLabel = "bgloop";
  }

  // 3.5 Optional sample-accurate audio trim & independent audio fade-in/out (full or trimmed)
  let audioMapArg = "0:a:0";
  let vizAudioInput = "0:a:0";
  if (trimRange.isTrimmed || fadeConfig.fadeAudio) {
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
        const fadeOutStart = Math.max(0, safeDuration - fadeConfig.fadeOutSec);
        audioChain.push(
          `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeConfig.fadeOutSec.toFixed(3)}`
        );
      }
    }
    if (hasVisualizer) {
      filters.push(`[0:a:0]${audioChain.join(",")},asplit=2[aout][aviz]`);
      vizAudioInput = "aviz";
    } else {
      filters.push(`[0:a:0]${audioChain.join(",")}[aout]`);
    }
    audioMapArg = "[aout]";
  }

  // 4. Optional Audio Visualizer (underneath lyrics so text stays crisp on top)
  if (hasVisualizer && visualizer) {
    const { vw, vh } = getVisualizerPixelSize(width, height, visualizer);
    const vizOpacity = Math.max(0.05, Math.min(1, visualizer.opacity)).toFixed(3);
    const vxPct = Math.max(0, Math.min(1, visualizer.x)).toFixed(4);
    const vyPct = Math.max(0, Math.min(1, visualizer.y)).toFixed(4);

    if (visualizer.style === "wave") {
      filters.push(
        `[${vizAudioInput}]showwaves=s=${vw}x${vh}:mode=cline:rate=${fps}:colors=0xFFFFFF:scale=sqrt,format=gray[vizraw]`
      );
    } else if (visualizer.style === "line") {
      filters.push(
        `[${vizAudioInput}]showwaves=s=${vw}x${vh}:mode=p2p:rate=${fps}:colors=0xFFFFFF:scale=sqrt,format=gray[vizraw]`
      );
    } else {
      filters.push(
        `[${vizAudioInput}]aresample=16000,showfreqs=s=${vw}x${vh}:rate=${fps}:mode=bar:ascale=cbrt:fscale=log:colors=0xFFFFFF:win_size=1024,format=gray[vizraw]`
      );
    }

    // Pad mask from t=0 with black (transparent alpha) so alphamerge never leaks a solid
    // gradient bar before showwaves/showfreqs emits its first audio-primed frame (or after EOF).
    filters.push(
      `color=c=0x000000:s=${vw}x${vh}:r=${fps}:d=${safeDuration.toFixed(3)},format=gray[vizblack]`,
      `[vizblack][vizraw]overlay=0:0:eof_action=pass,format=gray[vizmask]`
    );

    if (useVizGradient) {
      filters.push(
        `[${vizGradInputIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[vizfill]`
      );
    } else {
      const vizHex = toFfmpegHexColor(visualizer.color);
      filters.push(`color=c=${vizHex}:s=${vw}x${vh}:r=${fps}:d=${safeDuration.toFixed(3)},format=rgba[vizfill]`);
    }

    filters.push(
      `[vizfill][vizmask]alphamerge,colorchannelmixer=aa=${vizOpacity}[viz]`,
      `[${currentLabel}][viz]overlay=x=W*${vxPct}-w/2:y=H*${vyPct}-h/2:shortest=1[withviz]`
    );
    currentLabel = "withviz";
  }

  // 5. Optional lyrics subtitle burn-in via relative ASS filename(s) inside job cwd
  let outputLabel = `[${currentLabel}]`;
  if (hasLyrics && assFileName) {
    if (useLyricsGradient && lyricsGradientMaskAssFileName) {
      filters.push(
        `[${currentLabel}]ass=${assFileName}[lyricbase]`,
        `color=c=0x000000:s=${width}x${height}:r=${fps}:d=${safeDuration.toFixed(3)},format=yuv420p,ass=${lyricsGradientMaskAssFileName},format=gray[lyricmask]`,
        `[${lyricGradInputIdx}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},trim=duration=${safeDuration.toFixed(3)},setpts=PTS-STARTPTS[lyricgrad]`,
        `[lyricgrad][lyricmask]alphamerge[lyricfill]`,
        `[lyricbase][lyricfill]overlay=0:0:shortest=1[vout]`
      );
    } else {
      filters.push(`[${currentLabel}]ass=${assFileName}[vout]`);
    }
    outputLabel = "[vout]";
  }

  // 5.5 Optional Video Fade In / Fade Out from/to black (when fadeMode === "audio-video")
  if (fadeConfig.fadeVideo) {
    const videoFades: string[] = [];
    if (fadeConfig.fadeInSec > 0) {
      videoFades.push(`fade=t=in:st=0:d=${fadeConfig.fadeInSec.toFixed(3)}`);
    }
    if (fadeConfig.fadeOutSec > 0) {
      const fadeOutStart = Math.max(0, safeDuration - fadeConfig.fadeOutSec);
      videoFades.push(`fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeConfig.fadeOutSec.toFixed(3)}`);
    }
    if (videoFades.length > 0) {
      filters.push(`${outputLabel}${videoFades.join(",")}[vfaded]`);
      outputLabel = "[vfaded]";
    }
  }
  const filterComplex = filters.join(";");

  const metadataArgs: string[] = ["-map_metadata", "-1"];
  const cleanArtist = typeof exportConfig.artist === "string" ? exportConfig.artist.trim() : "";
  const cleanTitle =
    typeof exportConfig.title === "string"
      ? exportConfig.title.trim()
      : stripMp4Extension(exportConfig.outputName);
  const cleanYear =
    typeof exportConfig.year === "string" ? exportConfig.year.trim() : getCurrentYearString();
  if (cleanArtist) {
    metadataArgs.push("-metadata", `artist=${cleanArtist}`);
  }
  if (cleanTitle) {
    metadataArgs.push("-metadata", `title=${cleanTitle}`);
  }
  if (cleanYear) {
    metadataArgs.push("-metadata", `date=${cleanYear}`);
  }

  const args = [
    ...inputArgs,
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

export function startExportJob(params: ExportJobParams): ExportJob {
  const id = randomUUID();
  const jobDir = path.join(TMP_JOBS_DIR, id);
  mkdirSync(jobDir, { recursive: true });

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
  const progressDurationSec = trimRange.isTrimmed ? trimRange.clipDurationSec : fullDurationSec;

  const lyricsEnabled = params.style.enabled !== false;
  const useLyricsGradient =
    lyricsEnabled &&
    params.style.textColorMode === "gradient" &&
    (params.style.textGradientColors?.length ?? 0) >= 2;

  const assFileName = lyricsEnabled
    ? useLyricsGradient
      ? "subtitles_base.ass"
      : "subtitles.ass"
    : undefined;
  const outputFileName = "output.mp4";
  const outputPath = path.join(jobDir, outputFileName);
  if (lyricsEnabled && assFileName) {
    const assContent = generateAssSubtitle({
      cues: params.cues,
      style: params.style,
      width,
      height,
      offsetMs: params.exportConfig.offsetMs,
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: useLyricsGradient ? "gradient-base" : "full",
    });
    writeFileSync(path.join(jobDir, assFileName), assContent, "utf8");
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
      maxDurationSec: fullDurationSec,
      ...(trimRange.isTrimmed
        ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
        : {}),
      renderPass: "gradient-mask",
    });
    writeFileSync(path.join(jobDir, lyricsGradientMaskAssFileName), maskAssContent, "utf8");

    lyricsGradientFileName = "lyrics_gradient.ppm";
    const maxChars = computeMaxCharsPerLine({
      width,
      height,
      fontSizePx: params.style.fontSizePx,
      maxWidthPct: params.style.maxWidthPct,
      bold: params.style.bold,
      fontFamily: params.style.fontFamily,
    });
    const maxActiveLines = params.cues.reduce(
      (max, c) => Math.max(max, wrapLyricText(c.text, maxChars).length),
      1
    );
    const span = getLyricsGradientSpan(width, height, params.style, maxActiveLines);
    const lyricPpm = generateGradientPpmBuffer(
      width,
      height,
      params.style.textGradientColors,
      params.style.textGradientDirection || "horizontal",
      span
    );
    writeFileSync(path.join(jobDir, lyricsGradientFileName), lyricPpm);
  }

  let visualizerGradientFileName: string | undefined;
  if (
    params.visualizer?.enabled &&
    params.visualizer.colorMode === "gradient" &&
    (params.visualizer.gradientColors?.length ?? 0) >= 2
  ) {
    const { vw, vh } = getVisualizerPixelSize(width, height, params.visualizer);
    visualizerGradientFileName = "visualizer_gradient.ppm";
    const ppmBuf = generateGradientPpmBuffer(
      vw,
      vh,
      params.visualizer.gradientColors,
      params.visualizer.gradientDirection
    );
    writeFileSync(path.join(jobDir, visualizerGradientFileName), ppmBuf);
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
    writeFileSync(path.join(jobDir, vignetteMaskFileName), vigBuf);
  }

  const { args } = buildFfmpegArgs({
    audioPath: params.audio.filePath,
    backgroundImagePath: params.backgroundImage?.filePath,
    backgroundImageWidth: params.backgroundImage?.width,
    backgroundImageHeight: params.backgroundImage?.height,
    vignetteMaskFileName,
    logoImagePath: params.logoImage?.filePath,
    visualizerGradientFileName,
    lyricsGradientFileName,
    lyricsGradientMaskAssFileName,
    assFileName,
    outputFileName,
    durationSec: fullDurationSec,
    background: normalizedBg,
    logo: params.logo,
    visualizer: params.visualizer,
    exportConfig: params.exportConfig,
  });

  const job: ExportJob = {
    id,
    status: "running",
    progress: 0,
    message: "Starting FFmpeg render...",
    outputPath,
    downloadName: params.destinationPath
      ? path.basename(params.destinationPath)
      : sanitizeExportFileName(params.exportConfig.outputName),
    jobDir,
    emitter: new EventEmitter(),
  };
  jobs.set(id, job);

  const proc = spawn("ffmpeg", args, { cwd: jobDir, stdio: ["ignore", "pipe", "pipe"] });
  job.process = proc;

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
          const pct = Math.min(99, Math.round((us / 1_000_000 / progressDurationSec) * 100));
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
    job.emitter.emit("progress", {
      status: job.status,
      progress: job.progress,
      message: job.message,
      error: job.error,
    });
  });

  proc.on("close", (code) => {
    void (async () => {
      if (job.status === "cancelled") {
        cleanupJobDir(jobDir);
        job.emitter.emit("progress", {
          status: "cancelled",
          progress: job.progress,
          message: "Export cancelled.",
        });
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
            // Clean up temporary render artifacts promptly since final MP4 is safely on disk
            void cleanupJobDirAsync(jobDir);
          } catch (err) {
            job.status = "error";
            job.error = (err as Error).message || "Failed to write exported file to destination.";
            job.message = "Failed to save exported MP4.";
            job.emitter.emit("progress", {
              status: "error",
              progress: job.progress,
              message: job.message,
              error: job.error,
            });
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
      } else {
        job.status = "error";
        job.error = stderrTail.trim() || `FFmpeg exited with code ${code}`;
        job.message = "FFmpeg render failed.";
        job.emitter.emit("progress", {
          status: "error",
          progress: job.progress,
          message: job.message,
          error: job.error,
        });
      }
    })();
  });

  return job;
}

export function cancelExportJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== "running") return false;
  job.status = "cancelled";
  job.message = "Cancelling export...";
  try {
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

async function cleanupJobDirAsync(jobDir: string): Promise<void> {
  try {
    if (existsSync(jobDir)) {
      await retryFsOp(() => rm(jobDir, { recursive: true, force: true }), 5);
    }
  } catch {
    // Ignore cleanup errors
  }
}
