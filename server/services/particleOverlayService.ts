import type { ChildProcess } from "node:child_process";
import type { ParticlesConfig } from "../../src/shared/types.js";
import { normalizeParticlesConfig } from "../../src/shared/types.js";
import {
  computeFadeGainAtTime,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../../src/shared/exportTiming.js";
import {
  HEAT_WARP_LOOP_SEC,
  sampleParticleAudioEnergy,
} from "../../src/shared/particleEngine.js";
import {
  createParticleRenderScratch,
  getHeatWarpMapDimensions,
  getParticleExportRenderSize,
  renderHeatWarpMapFrame,
  renderParticlesToRgba,
} from "../../src/shared/particleRenderer.js";
import type { VisualizerTrackData } from "../../src/shared/visualizerEngine.js";
import { createDrainWaiter, endStdinSafely, spawnRawPipeEncoder } from "./ffmpegRawPipe.js";

export interface RenderedParticlesOverlay {
  fileName: string;
  renderW: number;
  renderH: number;
  isScaled: boolean;
}

export interface RenderedHeatWarpMaps {
  xMapFileName: string;
  yMapFileName: string;
  mapW: number;
  mapH: number;
}

async function pumpParticleFramesToStdin(params: {
  stdin: NodeJS.WritableStream;
  isClosed: () => boolean;
  waitForDrain: () => Promise<void>;
  normalized: ParticlesConfig;
  renderW: number;
  renderH: number;
  fps: number;
  durationSec: number;
  audioClipDurationSec?: number;
  introDeadAirSec: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  visualizerTrack: VisualizerTrackData | null;
  isCancelled: () => boolean;
  onProgress?: (fraction: number) => void;
}): Promise<boolean> {
  const {
    stdin,
    isClosed,
    waitForDrain,
    normalized,
    renderW,
    renderH,
    fps,
    durationSec,
    audioClipDurationSec,
    introDeadAirSec,
    trimRange,
    fadeConfig,
    visualizerTrack,
    isCancelled,
    onProgress,
  } = params;

  const totalFrames = Math.max(1, Math.ceil(durationSec * fps) + 1);
  const frameBytes = renderW * renderH * 4;
  // Double-buffer RGBA frames so stdin.write never aliases a mutated buffer while queued
  const buffers = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];
  const scratch = createParticleRenderScratch();
  const s = stdin as NodeJS.WritableStream & { destroyed?: boolean };

  let aborted = false;
  let lastReportedPct = -1;
  try {
    for (let f = 0; f < totalFrames; f++) {
      if (isCancelled() || isClosed() || s.destroyed) {
        aborted = isCancelled();
        break;
      }

      const simTimeSec = trimRange.startSec + f / fps;
      const audioRelSec = f / fps - introDeadAirSec;
      const inAudioWindow =
        audioRelSec >= -0.001 &&
        (audioClipDurationSec === undefined || audioRelSec <= audioClipDurationSec + 0.001);
      let audioEnergy = 0;
      if (inAudioWindow && visualizerTrack && normalized.audioReactivity > 0.001) {
        const sourceAudioTimeSec = trimRange.startSec + audioRelSec;
        const { audioGain } = computeFadeGainAtTime({
          timeSec: sourceAudioTimeSec,
          trimRange,
          fade: fadeConfig,
        });
        audioEnergy = sampleParticleAudioEnergy(visualizerTrack, sourceAudioTimeSec, audioGain);
      }

      const buf = buffers[f & 1];
      renderParticlesToRgba(buf, renderW, renderH, normalized, simTimeSec, audioEnergy, scratch);

      const ok = stdin.write(buf);
      if (!ok) {
        await waitForDrain();
      } else if ((f & 7) === 7) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }

      if (onProgress) {
        const pct = Math.floor(((f + 1) / totalFrames) * 100);
        if (pct !== lastReportedPct) {
          lastReportedPct = pct;
          onProgress((f + 1) / totalFrames);
        }
      }
    }
  } finally {
    endStdinSafely(stdin);
  }
  return aborted;
}

/**
 * Streams deterministic RGBA particle frames directly into an FFmpeg process's `pipe:0`
 * in a single pass (zero intermediate .mov file on disk). Used whenever Visualizer is off.
 */
export function streamParticlesRgbaFrames(params: {
  proc: ChildProcess;
  particles: ParticlesConfig;
  renderW: number;
  renderH: number;
  fps: number;
  durationSec: number;
  audioClipDurationSec?: number;
  introDeadAirSec?: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  visualizerTrack: VisualizerTrackData | null;
  isCancelled: () => boolean;
}): void {
  const stdin = params.proc.stdin;
  if (!stdin) return;

  let closed = false;
  const markClosed = () => {
    closed = true;
  };
  stdin.on("error", markClosed);
  stdin.on("close", markClosed);

  const waitForDrain = createDrainWaiter(stdin, () => closed);

  void pumpParticleFramesToStdin({
    stdin,
    isClosed: () => closed,
    waitForDrain,
    normalized: normalizeParticlesConfig(params.particles),
    renderW: params.renderW,
    renderH: params.renderH,
    fps: params.fps,
    durationSec: params.durationSec,
    audioClipDurationSec: params.audioClipDurationSec,
    introDeadAirSec: params.introDeadAirSec ?? 0,
    trimRange: params.trimRange,
    fadeConfig: params.fadeConfig,
    visualizerTrack: params.visualizerTrack,
    isCancelled: params.isCancelled,
  }).catch(() => {
    // Ignore broken-pipe / cancellation errors
  });
}

/**
 * Renders the deterministic midground particle layer into a lossless RLE RGBA movie
 * (`particles_overlay.mov`) inside `jobDir` at optimal export resolution when Visualizer
 * already occupies `pipe:0`.
 */
export async function renderParticlesOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  particles: ParticlesConfig;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  audioClipDurationSec?: number;
  introDeadAirSec?: number;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  visualizerTrack: VisualizerTrackData | null;
  isCancelled: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
  onProgress?: (fraction: number) => void;
}): Promise<RenderedParticlesOverlay> {
  const { jobDir, fileName, width, height, fps, isCancelled, onProcess, onProgress } = params;

  const normalized = normalizeParticlesConfig(params.particles);
  const { renderW, renderH, isScaled } = getParticleExportRenderSize(
    width,
    height,
    normalized.effect
  );

  const { proc, done, isClosed, waitForDrain } = spawnRawPipeEncoder({
    jobDir,
    fileName,
    width: renderW,
    height: renderH,
    fps,
    inputPixFmt: "rgba",
    outputPixFmt: "argb",
    onProcess,
  });

  const stdin = proc.stdin;
  if (!stdin) {
    throw new Error("Failed to open FFmpeg stdin for particle overlay.");
  }

  const aborted = await pumpParticleFramesToStdin({
    stdin,
    isClosed,
    waitForDrain,
    normalized,
    renderW,
    renderH,
    fps,
    durationSec: params.durationSec,
    audioClipDurationSec: params.audioClipDurationSec,
    introDeadAirSec: params.introDeadAirSec ?? 0,
    trimRange: params.trimRange,
    fadeConfig: params.fadeConfig,
    visualizerTrack: params.visualizerTrack,
    isCancelled,
    onProgress,
  });

  if (aborted || isCancelled()) {
    try {
      proc.kill("SIGKILL");
    } catch {
      // Ignore kill errors
    }
    await done.catch(() => {});
    throw new Error("Export cancelled.");
  }

  await done;
  return { fileName, renderW, renderH, isScaled };
}

/**
 * Renders a compact, seamlessly 4-second looping grayscale X/Y displacement map movie pair
 * for Super Heat's optional Background Heat Warp (`displace=edge=smear` filter).
 */
export async function renderHeatWarpMapMovies(params: {
  jobDir: string;
  xMapFileName: string;
  yMapFileName: string;
  videoWidth: number;
  videoHeight: number;
  fps: number;
  seed: number;
  strength: number;
  isCancelled: () => boolean;
  onProcess?: (proc: ChildProcess) => void;
}): Promise<RenderedHeatWarpMaps> {
  const {
    jobDir,
    xMapFileName,
    yMapFileName,
    videoWidth,
    videoHeight,
    fps,
    seed,
    strength,
    isCancelled,
    onProcess,
  } = params;

  const { mapW, mapH } = getHeatWarpMapDimensions(videoWidth, videoHeight);
  const loopFrames = Math.max(1, Math.round(HEAT_WARP_LOOP_SEC * fps));
  const frameBytes = mapW * mapH;
  const xBufs = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];
  const yBufs = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];

  const encX = spawnRawPipeEncoder({
    jobDir,
    fileName: xMapFileName,
    width: mapW,
    height: mapH,
    fps,
    inputPixFmt: "gray",
    outputPixFmt: "gray",
    onProcess,
  });
  const encY = spawnRawPipeEncoder({
    jobDir,
    fileName: yMapFileName,
    width: mapW,
    height: mapH,
    fps,
    inputPixFmt: "gray",
    outputPixFmt: "gray",
    onProcess,
  });

  const stdinX = encX.proc.stdin;
  const stdinY = encY.proc.stdin;
  if (!stdinX || !stdinY) {
    throw new Error("Failed to open FFmpeg stdin for heat warp maps.");
  }

  let aborted = false;
  try {
    for (let f = 0; f < loopFrames; f++) {
      if (isCancelled() || encX.isClosed() || encY.isClosed()) {
        aborted = isCancelled();
        break;
      }

      const timeSec = (f / loopFrames) * HEAT_WARP_LOOP_SEC;
      const xBuf = xBufs[f & 1];
      const yBuf = yBufs[f & 1];
      renderHeatWarpMapFrame({
        xMap: xBuf,
        yMap: yBuf,
        mapW,
        mapH,
        videoW: videoWidth,
        videoH: videoHeight,
        timeSec,
        seed,
        strength,
      });

      const okX = stdinX.write(xBuf);
      const okY = stdinY.write(yBuf);
      const drainX = okX ? null : encX.waitForDrain();
      const drainY = okY ? null : encY.waitForDrain();
      if (drainX || drainY) {
        await Promise.all([drainX, drainY]);
      }
    }
  } finally {
    endStdinSafely(stdinX);
    endStdinSafely(stdinY);
  }

  if (aborted || isCancelled()) {
    for (const p of [encX.proc, encY.proc]) {
      try {
        p.kill("SIGKILL");
      } catch {
        // Ignore kill errors
      }
    }
    await Promise.allSettled([encX.done, encY.done]);
    throw new Error("Export cancelled.");
  }

  await Promise.all([encX.done, encY.done]);
  return { xMapFileName, yMapFileName, mapW, mapH };
}
