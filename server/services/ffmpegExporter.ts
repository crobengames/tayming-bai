import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  normalizeEndCardConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  resolveBackgroundClips,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../../src/shared/types.js";
import { normalizeBackgroundConfig } from "../../src/shared/backgroundConfig.js";
import type { ColorEmojiOverlaySprites } from "../../src/shared/colorEmojiSprites.js";
import {
  computeFadeGainAtTime,
  getOutputDimensions,
  resolveClipCues,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../../src/shared/exportTiming.js";
import { getParticleExportRenderSize } from "../../src/shared/particleRenderer.js";
import {
  resolveEndCardTiming,
  resolveExportDeadAir,
  resolveTitleCardTiming,
  shiftCuesByDelay,
} from "../../src/shared/titleCard.js";
import {
  computeVisualizerCardVisibilityAlpha,
  createVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerCardVisibilityTiming,
  type VisualizerTrackData,
} from "../../src/shared/visualizerEngine.js";
import { renderVisualizerMask } from "../../src/shared/visualizerRenderer.js";
import { getFfmpegPath, getFilterComplexScriptFlag, getTmpJobsDir } from "./binaries.js";
import { prepareExportOverlays } from "./exportOverlayPrep.js";
import {
  buildFfmpegArgs,
  generateGradientPpmBuffer,
  getLyricsGradientSpan,
  getTitleCardGradientSpan,
  getVisualizerGradientSpan,
  getVisualizerPixelSize,
} from "./ffmpegFilterGraph.js";
import { createDrainWaiter, endStdinSafely } from "./ffmpegRawPipe.js";
import { removePathSafeAsync, retryFsOp, TRANSIENT_FS_CODES } from "./fsAtomic.js";
import type { StoredAsset } from "./mediaStore.js";
import {
  renderHeatWarpMapMovies,
  renderParticlesOverlayMovie,
  streamParticlesRgbaFrames,
  type RenderedHeatWarpMaps,
  type RenderedParticlesOverlay,
} from "./particleOverlayService.js";

export {
  buildFfmpegArgs,
  generateGradientPpmBuffer,
  getLyricsGradientSpan,
  getTitleCardGradientSpan,
  getVisualizerGradientSpan,
  getVisualizerPixelSize,
};

const JOB_RETENTION_MS = 30 * 60_000; // 30 minutes after completion/error/cancel

interface ExportJobParams {
  audio: StoredAsset;
  backgroundImage?: StoredAsset;
  backgroundClipAssets?: Readonly<Record<string, StoredAsset>>;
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

interface ExportJob {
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
  activeProcesses: Set<ChildProcess>;
  emitter: EventEmitter;
}

const jobs = new Map<string, ExportJob>();

export function getExportJob(id: string): ExportJob | undefined {
  return jobs.get(id);
}

function registerChildProcess(job: ExportJob, proc: ChildProcess): void {
  job.process = proc;
  job.activeProcesses.add(proc);
  const cleanup = () => {
    job.activeProcesses.delete(proc);
    if (job.process === proc) {
      job.process = undefined;
    }
  };
  proc.once("close", cleanup);
  proc.once("error", cleanup);
  if (job.status !== "running") {
    try {
      proc.stdin?.destroy();
      proc.kill("SIGKILL");
    } catch {
      // Ignore kill errors
    }
  }
}

function scheduleJobEviction(job: ExportJob): void {
  setTimeout(() => {
    const current = jobs.get(job.id);
    if (!current || current !== job || current.status === "running") return;
    jobs.delete(job.id);
    current.process = undefined;
    current.activeProcesses.clear();
    current.emitter.removeAllListeners();
    if (!current.savedPath) {
      void cleanupJobDirAsync(current.jobDir);
    }
  }, JOB_RETENTION_MS).unref();
}

/**
 * Startup sweep removing abandoned FFmpeg job directories left behind by crashes/restarts.
 */
export async function sweepOrphanedJobDirs(minAgeMs = 60_000): Promise<number> {
  const jobsDir = getTmpJobsDir();
  if (!existsSync(jobsDir)) return 0;
  let swept = 0;
  const now = Date.now();
  try {
    const entries = await readdir(jobsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (jobs.has(entry.name)) continue;
      const fullPath = path.join(jobsDir, entry.name);
      if (minAgeMs > 0) {
        const info = await stat(fullPath).catch(() => null);
        if (info && now - info.mtimeMs < minAgeMs) continue;
      }
      await removePathSafeAsync(fullPath).catch(() => {});
      swept++;
    }
  } catch {
    // Ignore sweep errors
  }
  return swept;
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
  const maskBuffers = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];

  let closed = false;
  const markClosed = () => {
    closed = true;
  };
  stdin.on("error", markClosed);
  stdin.on("close", markClosed);

  const waitForDrain = createDrainWaiter(stdin, () => closed);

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
          if (frameBytes < 32768 && stdin.writableLength > 0) {
            await waitForDrain();
          }
          buf = maskBuffers[f & 1];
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
      endStdinSafely(stdin);
    }
  })();
}

function emitJobProgress(
  job: ExportJob,
  extra?: { error?: string; savedPath?: string }
): void {
  job.emitter.emit("progress", {
    status: job.status,
    progress: job.progress,
    message: job.message,
    ...(extra?.error ? { error: extra.error } : {}),
    ...(extra?.savedPath ? { savedPath: extra.savedPath } : {}),
  });
}

function failOrCancelJob(job: ExportJob, err: unknown, fallbackMessage: string): void {
  job.process = undefined;
  void cleanupJobDirAsync(job.jobDir);
  if (job.status === "cancelled") {
    job.message = "Export cancelled.";
    emitJobProgress(job);
  } else {
    job.status = "error";
    job.error = err instanceof Error ? err.message : String(err || fallbackMessage);
    job.message = fallbackMessage;
    emitJobProgress(job, { error: job.error });
  }
  scheduleJobEviction(job);
}

/**
 * Registers and immediately returns an export job, running all overlay preparation,
 * audio analysis, particle pre-rendering, and FFmpeg encoding asynchronously so
 * `POST /api/export` never blocks and users get live progress + instant cancellation.
 */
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

  const clippedForDeadAir = resolveClipCues({
    cues: params.cues,
    offsetMs: params.exportConfig.offsetMs,
    maxDurationSec: fullDurationSec,
    ...(trimRange.isTrimmed
      ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
      : {}),
  });
  const deadAir = resolveExportDeadAir({
    titleCard: params.titleCard,
    titleCardText: params.titleCardText,
    endCard: params.endCard,
    endCardText: params.endCardText,
    shiftedCues: clippedForDeadAir,
    clipStartSec: 0,
    clipAudioDurationSec: audioClipDurationSec,
    lyricsEnabled,
    audioStartSec: params.exportConfig.audioStartSec,
    masterDurationSec: params.exportConfig.masterDurationSec,
  });
  const introDeadAirSec = deadAir.introDeadAirSec;
  const outroDeadAirSec = deadAir.outroDeadAirSec;
  const progressDurationSec = Math.max(0.5, deadAir.totalOutputSec);
  const safeDuration = Math.max(0.5, progressDurationSec);
  const outputFileName = "output.mp4";
  const outputPath = path.join(jobDir, outputFileName);

  const normalizedBg = normalizeBackgroundConfig(params.background);
  const normalizedParticles = normalizeParticlesConfig(params.particles);
  const hasParticles = normalizedParticles.enabled;
  const hasVisualizer = Boolean(params.visualizer?.enabled);
  const streamParticlesDirect = hasParticles && !hasVisualizer;
  const resolvedBgClips = resolveBackgroundClips(normalizedBg, safeDuration);
  const hasMultiBgSequence =
    resolvedBgClips.length > 1 ||
    (resolvedBgClips.length === 1 && resolvedBgClips[0].startSec > 0.01);
  const hasBgImageVisible = hasMultiBgSequence
    ? resolvedBgClips.some(
        (c) =>
          c.mode === "image" &&
          c.imageVisible !== false &&
          Boolean(
            c.imageAssetId &&
              (params.backgroundClipAssets?.[c.imageAssetId] ||
                params.backgroundImage?.id === c.imageAssetId)
          )
      )
    : normalizedBg.mode === "image" && normalizedBg.imageVisible && Boolean(params.backgroundImage);
  const needsHeatWarp =
    hasParticles &&
    normalizedParticles.effect === "super-heat" &&
    normalizedParticles.bgHeatWarp &&
    hasBgImageVisible;
  const hasSlowPreRender =
    hasMultiBgSequence ||
    Boolean(params.colorEmojiSprites?.advancedLyrics) ||
    Boolean(params.colorEmojiSprites?.advancedTitleCard) ||
    Boolean(params.colorEmojiSprites?.advancedEndCard) ||
    Boolean(params.colorEmojiSprites?.lyrics) ||
    Boolean(params.colorEmojiSprites?.titleCard) ||
    Boolean(params.colorEmojiSprites?.endCard) ||
    (hasParticles && !streamParticlesDirect) ||
    needsHeatWarp;

  const job: ExportJob = {
    id,
    status: "running",
    progress: 0,
    message: hasSlowPreRender ? "Preparing export overlays..." : "Starting FFmpeg render...",
    outputPath,
    downloadName: params.destinationPath
      ? path.basename(params.destinationPath)
      : sanitizeExportFileName(params.exportConfig.outputName),
    jobDir,
    activeProcesses: new Set(),
    emitter: new EventEmitter(),
  };
  jobs.set(id, job);

  const fadeConfig = resolveExportFadeConfig({
    exportConfig: params.exportConfig,
    trimRange: {
      ...trimRange,
      clipDurationSec: audioClipDurationSec,
    },
  });
  const particleExportSize = getParticleExportRenderSize(
    width,
    height,
    normalizedParticles.effect
  );
  const isCancelled = () => job.status !== "running";
  const trackProc = (proc: ChildProcess) => registerChildProcess(job, proc);

  void (async () => {
    try {
      const prep = await prepareExportOverlays({
        jobDir,
        audio: params.audio,
        backgroundImage: params.backgroundImage,
        backgroundClipAssets: params.backgroundClipAssets,
        normalizedBg,
        normalizedParticles,
        style: params.style,
        visualizer: params.visualizer,
        titleCard: params.titleCard,
        titleCardText: params.titleCardText,
        endCard: params.endCard,
        endCardText: params.endCardText,
        exportConfig: params.exportConfig,
        cues: params.cues,
        colorEmojiSprites: params.colorEmojiSprites,
        width,
        height,
        fps,
        fullDurationSec,
        trimRange,
        audioClipDurationSec,
        introDeadAirSec,
        progressDurationSec,
        isCancelled,
        onProcess: trackProc,
      });

      if (isCancelled()) {
        failOrCancelJob(job, null, "Export cancelled.");
        return;
      }

      let particlesOverlay: RenderedParticlesOverlay | undefined;
      let heatWarpMaps: RenderedHeatWarpMaps | undefined;

      if (hasParticles && !streamParticlesDirect) {
        job.progress = Math.max(job.progress, 10);
        job.message = "Rendering midground particles...";
        emitJobProgress(job);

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
              isCancelled,
              onProcess: trackProc,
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
          visualizerTrack: prep.vizTrack,
          isCancelled,
          onProcess: trackProc,
          onProgress: (frac) => {
            if (isCancelled()) return;
            const pct = Math.min(34, Math.round(10 + frac * 24));
            job.progress = pct;
            job.message = `Rendering midground particles... ${Math.round(frac * 100)}%`;
            emitJobProgress(job);
          },
        });

        [particlesOverlay, heatWarpMaps] = await Promise.all([
          particlesOverlayPromise,
          heatWarpPromise,
        ]);
      } else if (streamParticlesDirect && needsHeatWarp) {
        job.progress = Math.max(job.progress, 5);
        job.message = "Preparing heat warp maps...";
        emitJobProgress(job);

        heatWarpMaps = await renderHeatWarpMapMovies({
          jobDir,
          xMapFileName: "heat_xmap.mov",
          yMapFileName: "heat_ymap.mov",
          videoWidth: width,
          videoHeight: height,
          fps,
          seed: normalizedParticles.seed,
          strength: normalizedParticles.bgHeatWarpStrength,
          isCancelled,
          onProcess: trackProc,
        });
      }

      if (isCancelled()) {
        failOrCancelJob(job, null, "Export cancelled.");
        return;
      }

      const progressBase = particlesOverlay ? 35 : hasSlowPreRender ? 15 : 0;
      const progressSpan = 100 - progressBase;
      if (progressBase > 0) {
        job.progress = progressBase;
        job.message = "Compositing video with FFmpeg...";
        emitJobProgress(job);
      }

      const ffmpegBin = getFfmpegPath();
      const filterScriptFileName = "filter_complex.txt";
      const { args, filterComplex } = buildFfmpegArgs({
        audioPath: params.audio.filePath,
        backgroundImagePath: params.backgroundImage?.filePath,
        backgroundImageWidth: params.backgroundImage?.width,
        backgroundImageHeight: params.backgroundImage?.height,
        preparedBgClips: prep.preparedBgClips,
        filterComplexScriptFileName: filterScriptFileName,
        filterComplexScriptFlag: getFilterComplexScriptFlag(ffmpegBin),
        vignetteMaskFileName: prep.vignetteMaskFileName,
        particlesOverlay,
        particlesPipe: streamParticlesDirect
          ? { renderW: particleExportSize.renderW, renderH: particleExportSize.renderH }
          : undefined,
        heatWarpMaps,
        logoImagePath: params.logoImage?.filePath,
        visualizerGradientFileName: prep.visualizerGradientFileName,
        lyricsGradientFileName: prep.lyricsGradientFileName,
        lyricsGradientMaskAssFileName: prep.lyricsGradientMaskAssFileName,
        assFileName: prep.assFileName,
        lyricsColorOverlay: prep.lyricsColorOverlay,
        titleCardAssFileName: prep.titleCard.assFileName,
        titleCardColorOverlay: prep.titleCard.colorOverlay,
        titleCardGradientFileName: prep.titleCard.gradientFileName,
        titleCardGradientMaskAssFileName: prep.titleCard.gradientMaskAssFileName,
        endCardAssFileName: prep.endCard.assFileName,
        endCardColorOverlay: prep.endCard.colorOverlay,
        endCardGradientFileName: prep.endCard.gradientFileName,
        endCardGradientMaskAssFileName: prep.endCard.gradientMaskAssFileName,
        fontsDirName: prep.fontsDirName,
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

      await writeFile(path.join(jobDir, filterScriptFileName), filterComplex, "utf8");

      const usesStdinPipe = hasVisualizer || streamParticlesDirect;
      const proc = usesStdinPipe
        ? spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "pipe", "pipe"] })
        : spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["ignore", "pipe", "pipe"] });
      trackProc(proc);

      if (hasVisualizer && prep.vizTrack && params.visualizer) {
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
          track: prep.vizTrack,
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
          visualizerTrack: prep.vizTrack,
          isCancelled,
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
              emitJobProgress(job);
            }
          } else if (line === "progress=end") {
            job.progress = 100;
          }
        }
      });

      proc.on("error", (err) => {
        failOrCancelJob(job, err, `FFmpeg failed to start: ${err.message}`);
      });

      proc.on("close", (code) => {
        void (async () => {
          if (job.status === "cancelled") {
            await cleanupJobDirAsync(jobDir);
            job.message = "Export cancelled.";
            emitJobProgress(job);
            scheduleJobEviction(job);
            return;
          }

          if (code === 0 && existsSync(outputPath)) {
            if (params.destinationPath) {
              job.progress = 99;
              job.message = "Finalizing and saving MP4...";
              emitJobProgress(job);
              try {
                await saveExportFileAtomically(outputPath, params.destinationPath);
                job.savedPath = params.destinationPath;
                void cleanupJobDirAsync(jobDir);
              } catch (err) {
                failOrCancelJob(job, err, "Failed to save exported MP4.");
                return;
              }
            }

            job.status = "done";
            job.progress = 100;
            job.message = job.savedPath ? "Export saved!" : "Export complete!";
            emitJobProgress(job, { savedPath: job.savedPath });
            scheduleJobEviction(job);
          } else {
            failOrCancelJob(
              job,
              new Error(stderrTail.trim() || `FFmpeg exited with code ${code}`),
              "FFmpeg render failed."
            );
          }
        })();
      });
    } catch (err) {
      failOrCancelJob(job, err, "Export preparation failed.");
    }
  })();

  return job;
}

export function cancelExportJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== "running") return false;
  job.status = "cancelled";
  job.message = "Cancelling export...";
  for (const proc of job.activeProcesses) {
    try {
      proc.stdin?.destroy();
      proc.kill("SIGTERM");
    } catch {
      // Ignore kill errors
    }
  }
  return true;
}

export async function cleanupJobDirAsync(jobDir: string): Promise<void> {
  try {
    await removePathSafeAsync(jobDir, 5);
  } catch {
    // Ignore cleanup errors
  }
}
