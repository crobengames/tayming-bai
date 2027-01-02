import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import {
  collectViewBgAssetIds,
  collectViewCharBgAssetIds,
  getCurrentYearString,
  needsTextAudioEnergy,
  normalizeParticlesConfig,
  normalizeVisualizerConfig,
  stripMp4Extension,
  type ExportJobProgress,
} from "../shared/types";
import {
  clipCuesToRange,
  getOutputDimensions,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../shared/exportTiming";
import { applyOffset } from "../shared/subtitles";
import { resolveExportDeadAir, shiftCuesByDelay } from "../shared/titleCard";
import type { VisualizerTrackData } from "../shared/visualizerEngine";
import type { SseSubscription } from "../api/client";
import type { StartExportRequest } from "../api/exportApi";
import { detectBrowserCapabilities } from "../runtime/environment";
import { getBrowserMediaRecord } from "./browserMediaStore";
import { createCanvasFrameRenderer } from "./canvasFrameRenderer";
import { ensureFontsLoaded } from "./styledTextCanvas";
import { loadHtmlImage } from "../utils/mediaUtils";
import {
  analyzeAudioBufferForVisualizer,
  decodeBrowserAudioShared,
  getCachedVisualizerTrack,
  setCachedVisualizerTrack,
} from "./sharedAudioDecoder";

interface BrowserExportJob {
  id: string;
  downloadName: string;
  cancelled: boolean;
  latest: ExportJobProgress;
  blobUrl?: string;
  listeners: Set<(payload: ExportJobProgress) => void>;
}

const exportJobs = new Map<string, BrowserExportJob>();

const MAX_RETAINED_FINISHED_BLOBS = 1;

function pruneCompletedBrowserJobs(): void {
  const finished: BrowserExportJob[] = [];
  for (const job of exportJobs.values()) {
    if (job.latest.status !== "running") {
      finished.push(job);
    }
  }
  while (finished.length > MAX_RETAINED_FINISHED_BLOBS) {
    const oldest = finished.shift();
    if (!oldest) break;
    if (oldest.blobUrl) {
      URL.revokeObjectURL(oldest.blobUrl);
      oldest.blobUrl = undefined;
    }
    oldest.listeners.clear();
    exportJobs.delete(oldest.id);
  }
}

export function sanitizeBrowserDownloadName(rawName: string | undefined): string {
  const cleaned = stripMp4Extension(rawName || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
    .trim()
    .slice(0, 100);
  return `${cleaned || "tayming-bai-video"}.mp4`;
}

/**
 * Slices an AudioBuffer to the requested export trim window, applies the exact
 * audio fade-in / fade-out envelope used by PreviewCanvas and FFmpeg export,
 * and optionally prepends/appends sample-accurate silent dead air padding.
 */
function buildTrimmedFadedAudioBuffer(params: {
  source: AudioBuffer;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
}): AudioBuffer {
  const {
    source,
    trimRange,
    fadeConfig,
    introDeadAirSec = 0,
    outroDeadAirSec = 0,
  } = params;
  const sampleRate = source.sampleRate;
  const channels = Math.max(1, Math.min(2, source.numberOfChannels));
  const startSample = Math.max(0, Math.min(source.length, Math.floor(trimRange.startSec * sampleRate)));
  const endSample = Math.max(
    startSample + 1,
    Math.min(source.length, Math.ceil(trimRange.endSec * sampleRate))
  );
  const musicLength = Math.max(1, endSample - startSample);
  const introPadSamples = Math.max(0, Math.round(introDeadAirSec * sampleRate));
  const outroPadSamples = Math.max(0, Math.round(outroDeadAirSec * sampleRate));
  const totalLength = introPadSamples + musicLength + outroPadSamples;

  const outBuf = new AudioBuffer({
    numberOfChannels: channels,
    length: totalLength,
    sampleRate,
  });

  const fadeInSamples =
    fadeConfig.fadeAudio && fadeConfig.fadeInSec > 0
      ? Math.min(musicLength, Math.ceil(fadeConfig.fadeInSec * sampleRate))
      : 0;
  const fadeOutSamples =
    fadeConfig.fadeAudio && fadeConfig.fadeOutSec > 0
      ? Math.min(musicLength, Math.ceil(fadeConfig.fadeOutSec * sampleRate))
      : 0;
  const invFadeIn = fadeInSamples > 0 ? 1 / (fadeConfig.fadeInSec * sampleRate) : 0;
  const invFadeOut = fadeOutSamples > 0 ? 1 / (fadeConfig.fadeOutSec * sampleRate) : 0;
  const fadeOutStartIdx = Math.max(0, musicLength - fadeOutSamples);

  for (let ch = 0; ch < channels; ch++) {
    const srcData = source.getChannelData(Math.min(ch, source.numberOfChannels - 1));
    const dstData = outBuf.getChannelData(ch);

    // Fast bulk copy of the full slice, then modulate only the short fade-in/out edge windows
    dstData.set(srcData.subarray(startSample, startSample + musicLength), introPadSamples);

    if (fadeInSamples > 0) {
      for (let i = 0; i < fadeInSamples; i++) {
        const gain = Math.min(1, i * invFadeIn);
        dstData[introPadSamples + i] *= gain;
      }
    }
    if (fadeOutSamples > 0) {
      for (let i = fadeOutStartIdx; i < musicLength; i++) {
        const remaining = musicLength - i;
        const gain = Math.min(1, remaining * invFadeOut);
        dstData[introPadSamples + i] *= gain;
      }
    }
  }

  return outBuf;
}

function emitProgress(job: BrowserExportJob, next: ExportJobProgress): void {
  job.latest = next;
  for (const fn of job.listeners) {
    fn(next);
  }
}

function triggerBrowserDownload(blobUrl: string, fileName: string): void {
  try {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fileName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    // Non-fatal; user can still click the Download MP4 button
  }
}

async function runBrowserMp4Export(
  job: BrowserExportJob,
  payload: StartExportRequest
): Promise<void> {
  let output: Output<Mp4OutputFormat, BufferTarget> | null = null;

  try {
    const caps = await detectBrowserCapabilities();
    if (!caps.mp4ExportSupported || !caps.preferredAudioCodec) {
      throw new Error(
        caps.headline ||
          "This browser does not support WebCodecs H.264/AAC MP4 export. Please use Chrome, Edge, Safari, or the Portable Desktop App."
      );
    }

    const audioRec = await getBrowserMediaRecord(payload.audioAssetId);
    if (!audioRec) {
      throw new Error("Audio file not found in browser memory. Please reload the audio track.");
    }

    emitProgress(job, {
      status: "running",
      progress: 2,
      message: "Decoding audio track...",
    });

    const decodedAudio = await decodeBrowserAudioShared(payload.audioAssetId, audioRec.blob);
    if (job.cancelled) return;

    const fullDurationSec =
      decodedAudio.duration > 0
        ? decodedAudio.duration
        : audioRec.asset.durationSec || 10;
    const trimRange = resolveExportTrimRange({
      trimStartSec: payload.exportConfig.trimStartSec,
      trimEndSec: payload.exportConfig.trimEndSec,
      totalDurationSec: fullDurationSec,
    });
    const fadeConfig = resolveExportFadeConfig({
      exportConfig: payload.exportConfig,
      trimRange,
    });

    const normalizedViz = normalizeVisualizerConfig(payload.visualizer);
    const normalizedParticles = normalizeParticlesConfig(payload.particles);
    const needsAudioAnalysis =
      normalizedViz.enabled ||
      (normalizedParticles.enabled && normalizedParticles.audioReactivity > 0.001) ||
      needsTextAudioEnergy({
        style: payload.style,
        titleCard: payload.titleCard,
        endCard: payload.endCard,
      });
    let visualizerTrack: VisualizerTrackData | null = null;
    if (needsAudioAnalysis) {
      visualizerTrack = getCachedVisualizerTrack(payload.audioAssetId);
      if (!visualizerTrack) {
        emitProgress(job, {
          status: "running",
          progress: 6,
          message: normalizedViz.enabled
            ? "Analyzing audio for visualizer..."
            : "Analyzing audio for reactive particles...",
        });
        visualizerTrack = await analyzeAudioBufferForVisualizer(decodedAudio);
        setCachedVisualizerTrack(payload.audioAssetId, visualizerTrack);
      }
      if (job.cancelled) return;
    }

    const [bgRec, logoRec] = await Promise.all([
      getBrowserMediaRecord(payload.background.imageAssetId),
      getBrowserMediaRecord(payload.logo.assetId),
    ]);
    const bgClipIds = collectViewBgAssetIds(payload.background);
    const bgClipRecs = await Promise.all(
      bgClipIds.map(async (id) => ({ id, rec: await getBrowserMediaRecord(id) }))
    );
    const charBgIds = collectViewCharBgAssetIds({
      style: payload.style,
      titleCard: payload.titleCard,
      endCard: payload.endCard,
    });
    const charBgRecs = await Promise.all(
      charBgIds.map(async (id) => ({ id, rec: await getBrowserMediaRecord(id) }))
    );
    const [bgImage, logoImage, loadedBgClips, loadedCharBgs] = await Promise.all([
      loadHtmlImage(bgRec?.asset.url),
      loadHtmlImage(logoRec?.asset.url),
      Promise.all(bgClipRecs.map((entry) => loadHtmlImage(entry.rec?.asset.url))),
      Promise.all(charBgRecs.map((entry) => loadHtmlImage(entry.rec?.asset.url))),
    ]);
    const bgImages: Record<string, HTMLImageElement | null> = {};
    if (payload.background.imageAssetId && bgImage) {
      bgImages[payload.background.imageAssetId] = bgImage;
    }
    bgClipRecs.forEach((entry, idx) => {
      bgImages[entry.id] = loadedBgClips[idx] ?? null;
    });
    const charBgImages: Record<string, HTMLImageElement | null> = {};
    charBgRecs.forEach((entry, idx) => {
      charBgImages[entry.id] = loadedCharBgs[idx] ?? null;
    });

    const { width, height } = getOutputDimensions(
      payload.exportConfig.resolution,
      payload.exportConfig.aspectRatio
    );
    const fps = payload.exportConfig.fps || 30;
    const audioClipDurationSec = Math.max(0.5, trimRange.clipDurationSec);
    const frameDurationSec = 1 / fps;

    const shiftedCues = applyOffset(payload.cues, payload.exportConfig.offsetMs || 0);
    const clippedAudioCues = clipCuesToRange(shiftedCues, trimRange.startSec, trimRange.endSec);
    const deadAir = resolveExportDeadAir({
      titleCard: payload.titleCard,
      titleCardText: payload.titleCardText,
      endCard: payload.endCard,
      endCardText: payload.endCardText,
      shiftedCues: clippedAudioCues,
      clipStartSec: 0,
      clipAudioDurationSec: audioClipDurationSec,
      lyricsEnabled: payload.style.enabled !== false,
      audioStartSec: payload.exportConfig.audioStartSec,
      masterDurationSec: payload.exportConfig.masterDurationSec,
    });
    const clippedCues =
      deadAir.introDeadAirSec > 0
        ? shiftCuesByDelay(clippedAudioCues, deadAir.introDeadAirSec)
        : clippedAudioCues;
    const clipDurationSec = Math.max(0.5, deadAir.totalOutputSec);
    const totalFrames = Math.max(1, Math.ceil(clipDurationSec * fps));

    const usedFonts: string[] = [payload.style.fontFamily];
    for (const cue of clippedCues) {
      if (cue.fontFamily?.trim()) usedFonts.push(cue.fontFamily.trim());
    }
    if (payload.titleCard?.enabled) {
      if (payload.titleCard.fontFamily) usedFonts.push(payload.titleCard.fontFamily);
      for (const st of payload.titleCard.subtextStyles ?? []) {
        if (st.fontFamily?.trim()) usedFonts.push(st.fontFamily.trim());
      }
    }
    if (payload.endCard?.enabled) {
      if (payload.endCard.fontFamily) usedFonts.push(payload.endCard.fontFamily);
      for (const st of payload.endCard.subtextStyles ?? []) {
        if (st.fontFamily?.trim()) usedFonts.push(st.fontFamily.trim());
      }
    }
    await ensureFontsLoaded(usedFonts);

    const canvas = document.createElement("canvas");
    const renderer = createCanvasFrameRenderer({
      canvas,
      width,
      height,
      clipDurationSec,
      audioClipDurationSec,
      introDeadAirSec: deadAir.introDeadAirSec,
      outroDeadAirSec: deadAir.outroDeadAirSec,
      trimRange,
      fadeConfig,
      background: payload.background,
      bgImage,
      bgImages,
      particles: payload.particles,
      logo: payload.logo,
      logoImage,
      style: payload.style,
      visualizer: payload.visualizer,
      visualizerTrack,
      titleCard: payload.titleCard,
      titleCardText: payload.titleCardText,
      endCard: payload.endCard,
      endCardText: payload.endCardText,
      layerOrder: payload.layerOrder,
      clippedCues,
      charBgImages,
    });

    emitProgress(job, {
      status: "running",
      progress: 10,
      message: "Preparing hardware MP4 encoder...",
    });

    const target = new BufferTarget();
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });

    const videoBitrate = payload.exportConfig.resolution === "1080p" ? 8_000_000 : 5_000_000;
    const videoSource = new CanvasSource(canvas, {
      codec: "avc",
      bitrate: videoBitrate,
      keyFrameInterval: 2,
    });
    const audioSource = new AudioBufferSource({
      codec: caps.preferredAudioCodec,
      bitrate: 192_000,
    });

    output.addVideoTrack(videoSource, { frameRate: fps });
    output.addAudioTrack(audioSource);

    const metaTitle = payload.exportConfig.title?.trim();
    const metaArtist = payload.exportConfig.artist?.trim();
    const metaYear = (payload.exportConfig.year ?? "").trim() || getCurrentYearString();
    const parsedYear = Number.parseInt(metaYear, 10);
    output.setMetadataTags({
      ...(metaTitle ? { title: metaTitle } : {}),
      ...(metaArtist ? { artist: metaArtist } : {}),
      ...(Number.isFinite(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200
        ? { date: new Date(Date.UTC(parsedYear, 0, 1)) }
        : {}),
    });

    await output.start();
    if (job.cancelled) {
      await output.cancel().catch(() => {});
      return;
    }

    // Encode audio track first (fast non-blocking WebCodecs pass)
    emitProgress(job, {
      status: "running",
      progress: 12,
      message: "Encoding audio track...",
    });
    const trimmedAudio = buildTrimmedFadedAudioBuffer({
      source: decodedAudio,
      trimRange,
      fadeConfig,
      introDeadAirSec: deadAir.introDeadAirSec,
      outroDeadAirSec: deadAir.outroDeadAirSec,
    });
    await audioSource.add(trimmedAudio);
    audioSource.close();

    if (job.cancelled) {
      await output.cancel().catch(() => {});
      return;
    }

    // Render & encode frames cooperatively so the browser UI stays responsive
    let lastReportedPct = 12;
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (job.cancelled) {
        await output.cancel().catch(() => {});
        emitProgress(job, {
          status: "cancelled",
          progress: lastReportedPct,
          message: "Export cancelled.",
        });
        return;
      }

      const timestampSec = frameIdx * frameDurationSec;
      const durSec =
        frameIdx === totalFrames - 1
          ? Math.max(frameDurationSec / 2, clipDurationSec - timestampSec)
          : frameDurationSec;

      renderer.renderFrame(timestampSec);
      await videoSource.add(timestampSec, durSec);

      const pct = Math.min(97, 12 + Math.round(((frameIdx + 1) / totalFrames) * 85));
      if (pct !== lastReportedPct || frameIdx % 30 === 0) {
        lastReportedPct = pct;
        emitProgress(job, {
          status: "running",
          progress: pct,
          message: `Encoding video in browser... ${pct}%`,
        });
        // Yield to UI event loop periodically so cancel clicks and progress updates paint smoothly
        if (frameIdx % 10 === 0) {
          await new Promise<void>((r) => window.setTimeout(r, 0));
        }
      }
    }

    videoSource.close();

    if (job.cancelled) {
      await output.cancel().catch(() => {});
      emitProgress(job, {
        status: "cancelled",
        progress: lastReportedPct,
        message: "Export cancelled.",
      });
      return;
    }

    emitProgress(job, {
      status: "running",
      progress: 98,
      message: "Finalizing MP4 container...",
    });

    await output.finalize();
    const buffer = target.buffer;
    if (!buffer) {
      throw new Error("Browser MP4 encoder produced an empty output buffer.");
    }

    const blob = new Blob([buffer], { type: "video/mp4" });
    const blobUrl = URL.createObjectURL(blob);
    job.blobUrl = blobUrl;

    triggerBrowserDownload(blobUrl, job.downloadName);

    emitProgress(job, {
      status: "done",
      progress: 100,
      message: "Export complete! MP4 downloaded.",
      downloadName: job.downloadName,
      downloadUrl: blobUrl,
    });
  } catch (err) {
    if (output && output.state === "started") {
      await output.cancel().catch(() => {});
    }
    if (job.cancelled) {
      emitProgress(job, {
        status: "cancelled",
        progress: job.latest.progress,
        message: "Export cancelled.",
      });
      return;
    }
    const msg = err instanceof Error ? err.message : "Browser MP4 export failed.";
    emitProgress(job, {
      status: "error",
      progress: 0,
      message: "Browser MP4 export failed.",
      error: msg,
    });
  }
}

export async function startBrowserExport(
  payload: StartExportRequest
): Promise<{ jobId: string; downloadName: string; targetPath?: string }> {
  const jobId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `exp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const downloadName = sanitizeBrowserDownloadName(payload.exportConfig.outputName);

  const job: BrowserExportJob = {
    id: jobId,
    downloadName,
    cancelled: false,
    latest: {
      status: "running",
      progress: 0,
      message: "Starting browser MP4 export...",
      downloadName,
    },
    listeners: new Set(),
  };

  exportJobs.set(jobId, job);
  pruneCompletedBrowserJobs();
  void runBrowserMp4Export(job, payload);

  return { jobId, downloadName };
}

export function getBrowserExportStatus(jobId: string): ExportJobProgress {
  const job = exportJobs.get(jobId);
  if (!job) {
    return {
      status: "error",
      progress: 0,
      message: "Export job not found.",
      error: "Export job not found.",
    };
  }
  return job.latest;
}

export function getBrowserExportDownloadUrl(jobId: string): string | undefined {
  return exportJobs.get(jobId)?.blobUrl;
}

export function subscribeBrowserExportProgress(
  jobId: string,
  handlers: {
    onMessage: (payload: ExportJobProgress) => void;
    onError: () => void;
  }
): SseSubscription {
  const job = exportJobs.get(jobId);
  if (!job) {
    window.setTimeout(() => handlers.onError(), 0);
    return { close: () => {} };
  }

  const listener = (payload: ExportJobProgress) => {
    handlers.onMessage(payload);
    if (payload.status !== "running") {
      job.listeners.delete(listener);
    }
  };
  job.listeners.add(listener);

  window.setTimeout(() => {
    if (job.listeners.has(listener) || job.latest.status !== "running") {
      handlers.onMessage(job.latest);
    }
  }, 0);

  return {
    close: () => {
      job.listeners.delete(listener);
    },
  };
}

export async function cancelBrowserExport(jobId: string): Promise<{ cancelled: boolean }> {
  const job = exportJobs.get(jobId);
  if (!job) return { cancelled: false };
  job.cancelled = true;
  return { cancelled: true };
}
