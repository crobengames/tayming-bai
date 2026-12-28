import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  BackgroundConfig,
  ExportConfig,
  LogoConfig,
  LyricCue,
  LyricsStyleConfig,
} from "../../src/shared/types.js";
import { getOutputDimensions } from "../../src/shared/subtitles.js";
import { generateAssSubtitle } from "./assGenerator.js";
import type { StoredAsset } from "./mediaStore.js";

const TMP_JOBS_DIR = path.resolve(process.cwd(), "server", "tmp", "jobs");

export interface ExportJobParams {
  audio: StoredAsset;
  backgroundImage?: StoredAsset;
  logoImage?: StoredAsset;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  exportConfig: ExportConfig;
  cues: LyricCue[];
}

export interface ExportJob {
  id: string;
  status: "running" | "done" | "error" | "cancelled";
  progress: number; // 0..100
  message: string;
  outputPath: string;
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

function sanitizeHexColor(hex: string): string {
  const cleaned = (hex || "#000000").trim().replace(/^#/, "");
  const valid = /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned : "000000";
  return `0x${valid.toUpperCase()}`;
}

function sanitizeFileName(name: string): string {
  const base = (name || "tayming-bai-video")
    .replace(/\.mp4$/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .trim();
  return `${base || "tayming-bai-video"}.mp4`;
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
  logoImagePath?: string;
  assFileName: string;
  outputFileName: string;
  durationSec: number;
  background: BackgroundConfig;
  logo: LogoConfig;
  exportConfig: ExportConfig;
}): FilterGraphResult {
  const {
    audioPath,
    backgroundImagePath,
    logoImagePath,
    assFileName,
    outputFileName,
    durationSec,
    background,
    logo,
    exportConfig,
  } = params;

  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const fps = exportConfig.fps || 30;
  const safeDuration = Math.max(0.5, durationSec);
  const bgHex = sanitizeHexColor(background.color);

  const hasBgImage = background.mode === "image" && Boolean(backgroundImagePath);
  const hasLogo = logo.enabled && Boolean(logoImagePath);

  const inputArgs: string[] = ["-y", "-i", audioPath];
  let nextInputIdx = 1;
  let bgInputIdx = -1;
  let logoInputIdx = -1;

  if (hasBgImage && backgroundImagePath) {
    bgInputIdx = nextInputIdx++;
    inputArgs.push("-loop", "1", "-framerate", String(fps), "-i", backgroundImagePath);
  }
  if (hasLogo && logoImagePath) {
    logoInputIdx = nextInputIdx++;
    inputArgs.push("-loop", "1", "-framerate", String(fps), "-i", logoImagePath);
  }

  const filters: string[] = [];
  let currentLabel = "bg";

  // 1. Background layer
  if (!hasBgImage) {
    filters.push(`color=c=${bgHex}:s=${width}x${height}:r=${fps}:d=${safeDuration.toFixed(3)},format=yuv420p[bg]`);
  } else if (background.fit === "contain") {
    filters.push(
      `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bgHex},setsar=1,trim=duration=${safeDuration.toFixed(3)},format=yuv420p[bg]`
    );
  } else if (background.fit === "blur-fill") {
    filters.push(
      `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
        `crop=${width}:${height},gblur=sigma=28,setsar=1[bgblur]`,
      `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[bgfg]`,
      `[bgblur][bgfg]overlay=(W-w)/2:(H-h)/2,trim=duration=${safeDuration.toFixed(3)},format=yuv420p[bg]`
    );
  } else {
    // cover (default)
    filters.push(
      `[${bgInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
        `crop=${width}:${height},setsar=1,trim=duration=${safeDuration.toFixed(3)},format=yuv420p[bg]`
    );
  }

  // 2. Optional dim overlay (only if background image + dimOpacity > 0)
  if (hasBgImage && background.dimOpacity > 0) {
    const dim = Math.max(0, Math.min(0.95, background.dimOpacity)).toFixed(3);
    filters.push(`[${currentLabel}]drawbox=x=0:y=0:w=iw:h=ih:color=black@${dim}:t=fill[bgdim]`);
    currentLabel = "bgdim";
  }

  // 3. Optional logo overlay (omitted completely when not enabled/provided)
  if (hasLogo) {
    const logoWidth = Math.max(24, Math.round(width * Math.max(0.03, Math.min(0.6, logo.widthPct))));
    const opacity = Math.max(0.05, Math.min(1, logo.opacity)).toFixed(3);
    const xPct = Math.max(0, Math.min(1, logo.x)).toFixed(4);
    const yPct = Math.max(0, Math.min(1, logo.y)).toFixed(4);

    filters.push(
      `[${logoInputIdx}:v]scale=${logoWidth}:-1,format=rgba,colorchannelmixer=aa=${opacity}[logo]`,
      `[${currentLabel}][logo]overlay=x=W*${xPct}-w/2:y=H*${yPct}-h/2:shortest=1[withlogo]`
    );
    currentLabel = "withlogo";
  }

  // 4. Lyrics subtitle burn-in via relative ASS filename inside job cwd
  filters.push(`[${currentLabel}]ass=${assFileName}[vout]`);
  const filterComplex = filters.join(";");

  const args = [
    ...inputArgs,
    "-filter_complex",
    filterComplex,
    "-map",
    "[vout]",
    "-map",
    "0:a:0",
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

  return { args, filterComplex, outputLabel: "[vout]" };
}

export function startExportJob(params: ExportJobParams): ExportJob {
  const id = randomUUID();
  const jobDir = path.join(TMP_JOBS_DIR, id);
  mkdirSync(jobDir, { recursive: true });

  const { width, height } = getOutputDimensions(
    params.exportConfig.resolution,
    params.exportConfig.aspectRatio
  );
  const durationSec = params.audio.durationSec && params.audio.durationSec > 0
    ? params.audio.durationSec
    : Math.max(
        5,
        params.cues.reduce((max, c) => Math.max(max, c.endSec), 0) + 1
      );

  const assFileName = "subtitles.ass";
  const outputFileName = "output.mp4";
  const outputPath = path.join(jobDir, outputFileName);
  const assContent = generateAssSubtitle({
    cues: params.cues,
    style: params.style,
    width,
    height,
    offsetMs: params.exportConfig.offsetMs,
    maxDurationSec: durationSec,
  });
  writeFileSync(path.join(jobDir, assFileName), assContent, "utf8");

  const { args } = buildFfmpegArgs({
    audioPath: params.audio.filePath,
    backgroundImagePath: params.backgroundImage?.filePath,
    logoImagePath: params.logoImage?.filePath,
    assFileName,
    outputFileName,
    durationSec,
    background: params.background,
    logo: params.logo,
    exportConfig: params.exportConfig,
  });

  const job: ExportJob = {
    id,
    status: "running",
    progress: 0,
    message: "Starting FFmpeg render...",
    outputPath,
    downloadName: sanitizeFileName(params.exportConfig.outputName),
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
        if (Number.isFinite(us) && us >= 0 && durationSec > 0) {
          const pct = Math.min(99, Math.round((us / 1_000_000 / durationSec) * 100));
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
      job.status = "done";
      job.progress = 100;
      job.message = "Export complete!";
      job.emitter.emit("progress", {
        status: "done",
        progress: 100,
        message: job.message,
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
