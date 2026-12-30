import { spawn } from "node:child_process";
import { getFfmpegPath } from "./binaries.js";
import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  analyzePcmForVisualizer,
  type VisualizerTrackData,
} from "../../src/shared/visualizerEngine.js";

const MAX_CACHE_ENTRIES = 6;
const MAX_STDERR_CHARS = 8192;
const EXTRACTION_TIMEOUT_MS = 90_000;
const PCM_SCALE = 1 / 32768;

const trackCache = new Map<string, VisualizerTrackData>();
const inflightExtractions = new Map<string, Promise<VisualizerTrackData>>();
const assetGenerations = new Map<string, number>();
let globalCacheEpoch = 0;

function setCachedTrack(assetId: string, track: VisualizerTrackData): void {
  if (trackCache.has(assetId)) {
    trackCache.delete(assetId);
  } else if (trackCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = trackCache.keys().next().value;
    if (oldestKey !== undefined) trackCache.delete(oldestKey);
  }
  trackCache.set(assetId, track);
}

/**
 * Invalidates cached AND in-flight visualizer analysis for an audio asset.
 */
export function invalidateVisualizerCache(assetId: string): void {
  assetGenerations.set(assetId, (assetGenerations.get(assetId) ?? 0) + 1);
  trackCache.delete(assetId);
  inflightExtractions.delete(assetId);
}

export function clearVisualizerCache(): void {
  globalCacheEpoch += 1;
  trackCache.clear();
  inflightExtractions.clear();
  assetGenerations.clear();
}

/**
 * Converts chunked 4-byte-aligned stereo interleaved s16le PCM buffers (L, R) into separate
 * Float32Array channels in [-1, 1] without Buffer.concat memory doubling.
 */
export function stereoPcmChunksToFloat32(
  chunks: readonly Buffer[],
  totalFrames: number
): { left: Float32Array; right: Float32Array } {
  const safeFrames = Math.max(0, totalFrames);
  const left = new Float32Array(safeFrames);
  const right = new Float32Array(safeFrames);
  let idx = 0;
  for (const chunk of chunks) {
    for (let off = 0; off + 3 < chunk.length && idx < safeFrames; off += 4) {
      left[idx] = chunk.readInt16LE(off) * PCM_SCALE;
      right[idx] = chunk.readInt16LE(off + 2) * PCM_SCALE;
      idx++;
    }
  }
  return { left, right };
}

/**
 * Decodes primary audio stream (`-map 0:a:0`) to stereo 16kHz signed 16-bit PCM via FFmpeg
 * and computes deterministic 30fps visualizer frames for both browser preview and MP4 export.
 */
export function extractVisualizerTrackFromFile(
  filePath: string,
  fps: number = VIZ_ANALYSIS_FPS
): Promise<VisualizerTrackData> {
  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "error",
      "-i",
      filePath,
      "-map",
      "0:a:0",
      "-ac",
      "2",
      "-ar",
      String(VIZ_ANALYSIS_SAMPLE_RATE),
      "-f",
      "s16le",
      "-",
    ];

    const proc = spawn(getFfmpegPath(), args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let totalFrames = 0;
    let carry = Buffer.alloc(0);
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      reject(err);
    };

    const finishResolve = (track: VisualizerTrackData) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(track);
    };

    const timeoutId = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        // Ignore kill error if process already exited
      }
      finishReject(new Error("FFmpeg visualizer audio analysis timed out."));
    }, EXTRACTION_TIMEOUT_MS);
    timeoutId.unref();

    proc.stdout.on("data", (chunk: Buffer) => {
      if (chunk.length === 0) return;

      let slice = chunk;
      if (carry.length > 0) {
        const needed = 4 - carry.length;
        if (slice.length < needed) {
          carry = Buffer.concat([carry, slice]);
          return;
        }
        const frameBuf = Buffer.concat([carry, slice.subarray(0, needed)]);
        chunks.push(frameBuf);
        totalFrames += 1;
        carry = Buffer.alloc(0);
        slice = slice.subarray(needed);
        if (slice.length === 0) return;
      }

      const rem = slice.length & 3;
      if (rem !== 0) {
        carry = Buffer.from(slice.subarray(slice.length - rem));
        slice = slice.subarray(0, slice.length - rem);
      }

      if (slice.length > 0) {
        chunks.push(slice);
        totalFrames += slice.length >> 2;
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_STDERR_CHARS) {
        stderr += chunk.toString("utf8").slice(0, MAX_STDERR_CHARS - stderr.length);
      }
    });

    proc.on("error", (err) => {
      finishReject(new Error(`FFmpeg visualizer analysis unavailable: ${err.message}`));
    });

    proc.on("close", (code) => {
      if (timedOut) return;
      if (code !== 0) {
        finishReject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
        return;
      }
      const { left, right } = stereoPcmChunksToFloat32(chunks, totalFrames);
      finishResolve(analyzePcmForVisualizer(left, VIZ_ANALYSIS_SAMPLE_RATE, fps, right));
    });
  });
}

export async function getOrExtractVisualizerTrack(
  assetId: string,
  filePath: string
): Promise<VisualizerTrackData> {
  const cached = trackCache.get(assetId);
  if (cached) {
    setCachedTrack(assetId, cached);
    return cached;
  }

  const inflight = inflightExtractions.get(assetId);
  if (inflight) {
    return inflight;
  }

  const startEpoch = globalCacheEpoch;
  const startGen = assetGenerations.get(assetId) ?? 0;

  const promise = extractVisualizerTrackFromFile(filePath, VIZ_ANALYSIS_FPS)
    .then((track) => {
      const stillValid =
        globalCacheEpoch === startEpoch && (assetGenerations.get(assetId) ?? 0) === startGen;
      if (stillValid) {
        setCachedTrack(assetId, track);
      }
      return track;
    })
    .finally(() => {
      if (inflightExtractions.get(assetId) === promise) {
        inflightExtractions.delete(assetId);
      }
    });

  inflightExtractions.set(assetId, promise);
  return promise;
}
