import { spawn, type ChildProcess } from "node:child_process";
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
import { getFfmpegPath } from "./binaries.js";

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

function createDrainWaiter(stdin: NodeJS.WritableStream, isClosed: () => boolean): () => Promise<void> {
  return () =>
    new Promise<void>((resolve) => {
      if (isClosed() || ("destroyed" in stdin && Boolean((stdin as { destroyed?: boolean }).destroyed))) {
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
}

function spawnRawPipeEncoder(params: {
  jobDir: string;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  inputPixFmt: "rgba" | "gray";
  outputPixFmt: "argb" | "gray";
  onProcess?: (proc: ChildProcess) => void;
}): {
  proc: ChildProcess;
  done: Promise<void>;
  isClosed: () => boolean;
  waitForDrain: () => Promise<void>;
} {
  const { jobDir, fileName, width, height, fps, inputPixFmt, outputPixFmt, onProcess } = params;
  const ffmpegBin = getFfmpegPath();
  const args = [
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    inputPixFmt,
    "-s",
    `${width}x${height}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-c:v",
    "qtrle",
    "-pix_fmt",
    outputPixFmt,
    fileName,
  ];

  const proc = spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "ignore", "pipe"] });
  onProcess?.(proc);

  let stderrTail = "";
  proc.stderr?.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1500);
  });

  let closed = false;
  const stdin = proc.stdin;
  if (stdin) {
    stdin.on("error", () => {
      closed = true;
    });
    stdin.on("close", () => {
      closed = true;
    });
  } else {
    closed = true;
  }

  const done = new Promise<void>((resolve, reject) => {
    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrTail.trim() || `FFmpeg overlay encode failed (${code}).`));
    });
  });

  const waitForDrain = stdin
    ? createDrainWaiter(stdin, () => closed)
    : () => Promise.resolve();

  return { proc, done, isClosed: () => closed, waitForDrain };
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
  const {
    proc,
    renderW,
    renderH,
    fps,
    durationSec,
    audioClipDurationSec,
    introDeadAirSec = 0,
    trimRange,
    fadeConfig,
    visualizerTrack,
    isCancelled,
  } = params;
  const stdin = proc.stdin;
  if (!stdin) return;

  const normalized = normalizeParticlesConfig(params.particles);
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps) + 1);
  const frameBytes = renderW * renderH * 4;
  const buffers = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];
  const scratch = createParticleRenderScratch();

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
        if (closed || isCancelled() || stdin.destroyed) break;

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
        renderParticlesToRgba(
          buf,
          renderW,
          renderH,
          normalized,
          simTimeSec,
          audioEnergy,
          scratch
        );

        const ok = stdin.write(buf);
        if (!ok) {
          await waitForDrain();
        } else if ((f & 7) === 7) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
    } catch {
      // Ignore broken-pipe / cancellation errors
    } finally {
      if (!stdin.destroyed && !stdin.writableEnded) {
        try {
          stdin.end();
        } catch {
          // Ignore pipe end errors on closing pipe
        }
      }
    }
  })();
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
  const {
    jobDir,
    fileName,
    width,
    height,
    fps,
    durationSec,
    audioClipDurationSec,
    introDeadAirSec = 0,
    trimRange,
    fadeConfig,
    visualizerTrack,
    isCancelled,
    onProcess,
    onProgress,
  } = params;

  const normalized = normalizeParticlesConfig(params.particles);
  const { renderW, renderH, isScaled } = getParticleExportRenderSize(
    width,
    height,
    normalized.effect
  );
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps) + 1);
  const frameBytes = renderW * renderH * 4;
  // Double-buffer RGBA frames so stdin.write never aliases a mutated buffer while queued
  const buffers = [Buffer.allocUnsafe(frameBytes), Buffer.allocUnsafe(frameBytes)];
  const scratch = createParticleRenderScratch();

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

  let aborted = false;
  try {
    let lastReportedPct = -1;
    for (let f = 0; f < totalFrames; f++) {
      if (isCancelled() || isClosed() || stdin.destroyed) {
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
      renderParticlesToRgba(
        buf,
        renderW,
        renderH,
        normalized,
        simTimeSec,
        audioEnergy,
        scratch
      );

      const ok = stdin.write(buf);
      if (!ok) {
        await waitForDrain();
      } else if ((f & 7) === 7) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }

      const pct = Math.floor(((f + 1) / totalFrames) * 100);
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        onProgress?.((f + 1) / totalFrames);
      }
    }
  } finally {
    if (!stdin.destroyed && !stdin.writableEnded) {
      try {
        stdin.end();
      } catch {
        // Ignore pipe end errors on cancel/close
      }
    }
  }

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
 * for Super Heat's optional Background Heat Warp (`displace=edge=clamp` filter).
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
  });
  const encY = spawnRawPipeEncoder({
    jobDir,
    fileName: yMapFileName,
    width: mapW,
    height: mapH,
    fps,
    inputPixFmt: "gray",
    outputPixFmt: "gray",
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
    for (const st of [stdinX, stdinY]) {
      if (!st.destroyed && !st.writableEnded) {
        try {
          st.end();
        } catch {
          // Ignore close errors
        }
      }
    }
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
