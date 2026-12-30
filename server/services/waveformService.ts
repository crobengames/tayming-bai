import { spawn } from "node:child_process";
import { getFfmpegPath } from "./binaries.js";
import {
  WAVEFORM_BUCKET_COUNT,
  WAVEFORM_MAX_BUCKETS,
  WAVEFORM_MIN_BUCKETS,
  computeWaveformPeaksFromPcm,
  normalizeWaveformBuckets,
} from "../../src/shared/waveform.js";

const MAX_CACHE_ENTRIES = 24;
const MAX_STDERR_CHARS = 8192;
const WAVEFORM_TIMEOUT_MS = 60_000;
const PCM_SCALE = 1 / 32768;

const waveformCache = new Map<string, number[]>();
const inflightExtractions = new Map<string, Promise<number[]>>();
const assetGenerations = new Map<string, number>();
let globalCacheEpoch = 0;

function makeCacheKey(assetId: string, bucketCount: number): string {
  return `${assetId}:${bucketCount}`;
}

export function clampWaveformBucketCount(raw: unknown): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) return WAVEFORM_BUCKET_COUNT;
  return Math.max(WAVEFORM_MIN_BUCKETS, Math.min(WAVEFORM_MAX_BUCKETS, Math.floor(parsed)));
}

function setCachedPeaks(key: string, peaks: number[]): void {
  if (waveformCache.has(key)) {
    waveformCache.delete(key);
  } else if (waveformCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = waveformCache.keys().next().value;
    if (oldestKey !== undefined) waveformCache.delete(oldestKey);
  }
  waveformCache.set(key, peaks);
}

/**
 * Invalidates cached AND in-flight waveform extractions for an asset.
 * Uses a per-asset generation counter so an in-flight FFmpeg decode cannot
 * repopulate the cache after the asset has been invalidated or deleted.
 */
export function invalidateWaveformCache(assetId: string): void {
  assetGenerations.set(assetId, (assetGenerations.get(assetId) ?? 0) + 1);
  const prefix = `${assetId}:`;
  for (const key of waveformCache.keys()) {
    if (key.startsWith(prefix)) {
      waveformCache.delete(key);
    }
  }
  for (const key of inflightExtractions.keys()) {
    if (key.startsWith(prefix)) {
      inflightExtractions.delete(key);
    }
  }
}

export function clearWaveformCache(): void {
  globalCacheEpoch += 1;
  waveformCache.clear();
  inflightExtractions.clear();
  assetGenerations.clear();
}

/**
 * Computes exact peak-weighted RMS buckets across chunked even-byte s16le PCM buffers
 * in a single forward pass with zero Buffer.concat memory doubling.
 */
export function computePeaksFromPcmChunks(
  chunks: readonly Buffer[],
  totalSamples: number,
  bucketCount: number
): number[] {
  const safeBuckets = Math.max(1, Math.floor(bucketCount));
  if (totalSamples <= 0) {
    return new Array<number>(safeBuckets).fill(0);
  }

  // For very short clips where multiple buckets map to overlapping sample indices,
  // copy the tiny (< 16 KB) sample array and delegate directly to computeWaveformPeaksFromPcm.
  if (totalSamples < safeBuckets) {
    const samples = new Int16Array(totalSamples);
    let outIdx = 0;
    for (const chunk of chunks) {
      for (let off = 0; off + 1 < chunk.length && outIdx < totalSamples; off += 2) {
        samples[outIdx++] = chunk.readInt16LE(off);
      }
    }
    return computeWaveformPeaksFromPcm(samples, safeBuckets, PCM_SCALE);
  }

  const raw = new Float64Array(safeBuckets);
  let globalMax = 0;
  let cIdx = 0;
  let cOff = 0;

  for (let b = 0; b < safeBuckets; b++) {
    const startIdx = Math.floor((b * totalSamples) / safeBuckets);
    const endIdx = Math.min(
      totalSamples,
      Math.max(startIdx + 1, Math.floor(((b + 1) * totalSamples) / safeBuckets))
    );
    const count = endIdx - startIdx;

    let maxAbs = 0;
    let sumSq = 0;

    for (let i = 0; i < count; i++) {
      while (cIdx < chunks.length && cOff + 1 >= chunks[cIdx].length) {
        cIdx++;
        cOff = 0;
      }
      if (cIdx >= chunks.length) break;
      const sample = chunks[cIdx].readInt16LE(cOff);
      cOff += 2;
      const v = Math.abs(sample * PCM_SCALE);
      if (v > maxAbs) maxAbs = v;
      sumSq += v * v;
    }

    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const blended = 0.8 * maxAbs + 0.2 * rms;
    raw[b] = blended;
    if (blended > globalMax) globalMax = blended;
  }

  return normalizeWaveformBuckets(raw, globalMax);
}

/**
 * Decodes the primary audio stream to mono 8kHz signed 16-bit PCM via FFmpeg
 * and downsamples it into normalized [0, 1] waveform peaks without Buffer.concat doubling.
 * Uses explicit `-map 0:a:0` so embedded cover art streams never interfere.
 */
function extractWaveformPeaksFromFile(
  filePath: string,
  bucketCount: number = WAVEFORM_BUCKET_COUNT
): Promise<number[]> {
  const safeBuckets = clampWaveformBucketCount(bucketCount);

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
      "8000",
      "-f",
      "s16le",
      "-",
    ];

    const proc = spawn(getFfmpegPath(), args, { stdio: ["ignore", "pipe", "pipe"] });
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

    const finishResolve = (peaks: number[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(peaks);
    };

    const timeoutId = setTimeout(() => {
      timedOut = true;
      try {
        proc.kill("SIGKILL");
      } catch {
        // Ignore kill error if process already exited
      }
      finishReject(new Error("FFmpeg waveform extraction timed out."));
    }, WAVEFORM_TIMEOUT_MS);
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
      finishReject(new Error(`FFmpeg waveform extraction unavailable: ${err.message}`));
    });

    proc.on("close", (code) => {
      if (timedOut) return;
      if (code !== 0) {
        finishReject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
        return;
      }
      finishResolve(computePeaksFromPcmChunks(chunks, totalSamples, safeBuckets));
    });
  });
}

export async function getOrExtractWaveformPeaks(
  assetId: string,
  filePath: string,
  bucketCount: number = WAVEFORM_BUCKET_COUNT
): Promise<number[]> {
  const safeBuckets = clampWaveformBucketCount(bucketCount);
  const key = makeCacheKey(assetId, safeBuckets);

  const cached = waveformCache.get(key);
  if (cached) {
    // Refresh LRU order
    setCachedPeaks(key, cached);
    return cached;
  }

  const inflight = inflightExtractions.get(key);
  if (inflight) {
    return inflight;
  }

  const startEpoch = globalCacheEpoch;
  const startGen = assetGenerations.get(assetId) ?? 0;

  const promise = extractWaveformPeaksFromFile(filePath, safeBuckets)
    .then((peaks) => {
      const stillValid =
        globalCacheEpoch === startEpoch && (assetGenerations.get(assetId) ?? 0) === startGen;
      if (stillValid) {
        setCachedPeaks(key, peaks);
      }
      return peaks;
    })
    .finally(() => {
      if (inflightExtractions.get(key) === promise) {
        inflightExtractions.delete(key);
      }
    });

  inflightExtractions.set(key, promise);
  return promise;
}
