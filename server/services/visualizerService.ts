import { spawn } from "node:child_process";
import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  analyzePcmForVisualizer,
  type VisualizerTrackData,
} from "../../src/shared/visualizerEngine.js";

const MAX_CACHE_ENTRIES = 8;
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
 * Converts chunked even-byte s16le PCM buffers into a mono Float32Array in [-1, 1]
 * without Buffer.concat memory doubling.
 */
export function pcmChunksToFloat32(chunks: readonly Buffer[], totalSamples: number): Float32Array {
  const out = new Float32Array(Math.max(0, totalSamples));
  let idx = 0;
  for (const chunk of chunks) {
    for (let off = 0; off + 1 < chunk.length && idx < totalSamples; off += 2) {
      out[idx++] = chunk.readInt16LE(off) * PCM_SCALE;
    }
  }
  return out;
}

/**
 * Decodes primary audio stream (`-map 0:a:0`) to mono 16kHz signed 16-bit PCM via FFmpeg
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
      "1",
      "-ar",
      String(VIZ_ANALYSIS_SAMPLE_RATE),
      "-f",
      "s16le",
      "-",
    ];

    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let totalSamples = 0;
    let carryByte: number | null = null;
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
      if (carryByte !== null) {
        const pair = Buffer.allocUnsafe(2);
        pair[0] = carryByte;
        pair[1] = chunk[0];
        chunks.push(pair);
        totalSamples += 1;
        carryByte = null;
        slice = chunk.subarray(1);
        if (slice.length === 0) return;
      }

      if ((slice.length & 1) === 1) {
        carryByte = slice[slice.length - 1];
        slice = slice.subarray(0, slice.length - 1);
      }

      if (slice.length > 0) {
        chunks.push(slice);
        totalSamples += slice.length >> 1;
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
      const samples = pcmChunksToFloat32(chunks, totalSamples);
      finishResolve(analyzePcmForVisualizer(samples, VIZ_ANALYSIS_SAMPLE_RATE, fps));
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
