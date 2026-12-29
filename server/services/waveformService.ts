import { spawn } from "node:child_process";
import {
  WAVEFORM_BUCKET_COUNT,
  WAVEFORM_MAX_BUCKETS,
  WAVEFORM_MIN_BUCKETS,
  computeWaveformPeaksFromPcm,
} from "../../src/shared/waveform.js";

const MAX_CACHE_ENTRIES = 24;
const waveformCache = new Map<string, number[]>();
const inflightExtractions = new Map<string, Promise<number[]>>();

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

export function invalidateWaveformCache(assetId: string): void {
  const prefix = `${assetId}:`;
  for (const key of waveformCache.keys()) {
    if (key.startsWith(prefix)) {
      waveformCache.delete(key);
    }
  }
}

export function clearWaveformCache(): void {
  waveformCache.clear();
  inflightExtractions.clear();
}

/**
 * Decodes the primary audio stream to mono 8kHz signed 16-bit PCM via FFmpeg
 * and downsamples it into normalized [0, 1] waveform peaks.
 * Uses explicit `-map 0:a:0` so embedded cover art streams never interfere.
 */
export function extractWaveformPeaksFromFile(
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

    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let stderr = "";

    proc.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.on("error", (err) => {
      reject(new Error(`FFmpeg waveform extraction unavailable: ${err.message}`));
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
        return;
      }

      const raw = Buffer.concat(chunks);
      const sampleCount = Math.floor(raw.byteLength / 2);
      if (sampleCount === 0) {
        resolve(new Array<number>(safeBuckets).fill(0));
        return;
      }

      // Copy into an aligned ArrayBuffer view before interpreting as Int16Array
      const alignedBytes = raw.byteLength - (raw.byteLength % 2);
      const view =
        raw.byteOffset % 2 === 0
          ? new Int16Array(raw.buffer, raw.byteOffset, sampleCount)
          : new Int16Array(
              Uint8Array.prototype.slice.call(raw, 0, alignedBytes).buffer
            );

      resolve(computeWaveformPeaksFromPcm(view, safeBuckets, 1 / 32768));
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

  const promise = extractWaveformPeaksFromFile(filePath, safeBuckets)
    .then((peaks) => {
      setCachedPeaks(key, peaks);
      return peaks;
    })
    .finally(() => {
      inflightExtractions.delete(key);
    });

  inflightExtractions.set(key, promise);
  return promise;
}
