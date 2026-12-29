import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeWaveformPeaksFromPcm } from "../../../src/shared/waveform.js";
import { checkBinaryAvailable } from "../mediaStore.js";
import {
  clampWaveformBucketCount,
  clearWaveformCache,
  computePeaksFromPcmChunks,
  getOrExtractWaveformPeaks,
  invalidateWaveformCache,
} from "../waveformService.js";

const TEST_DIR = path.resolve(process.cwd(), "server", "tmp", "test-waveform-service-suite");

function createSyntheticWav(filePath: string): void {
  const sampleRate = 8000;
  const durationSec = 1;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  // First half silent, second half loud 440Hz sine wave
  for (let i = 0; i < numSamples; i++) {
    const amp = i < numSamples / 2 ? 0 : Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 28000;
    buf.writeInt16LE(Math.round(amp), 44 + i * 2);
  }

  writeFileSync(filePath, buf);
}

describe("waveformService", () => {
  beforeAll(() => {
    rmSync(TEST_DIR, { recursive: true, force: true });
    mkdirSync(TEST_DIR, { recursive: true });
    clearWaveformCache();
  });

  afterAll(() => {
    clearWaveformCache();
    rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it("clamps requested bucket counts to safe bounds", () => {
    expect(clampWaveformBucketCount(undefined)).toBe(2400);
    expect(clampWaveformBucketCount("10")).toBe(64);
    expect(clampWaveformBucketCount("99999")).toBe(4096);
    expect(clampWaveformBucketCount("512")).toBe(512);
  });

  it("extracts normalized waveform peaks via FFmpeg and caches them", async () => {
    const hasFfmpeg = await checkBinaryAvailable("ffmpeg");
    if (!hasFfmpeg) return;

    const wavPath = path.join(TEST_DIR, "tone.wav");
    createSyntheticWav(wavPath);

    const peaks = await getOrExtractWaveformPeaks("test-asset-1", wavPath, 64);
    expect(peaks).toHaveLength(64);

    // First quarter should be silent; last quarter should be near full scale
    const firstAvg = peaks.slice(0, 16).reduce((a, b) => a + b, 0) / 16;
    const lastAvg = peaks.slice(48, 64).reduce((a, b) => a + b, 0) / 16;
    expect(firstAvg).toBeLessThan(0.05);
    expect(lastAvg).toBeGreaterThan(0.75);

    // Cached call should return identical array reference
    const cached = await getOrExtractWaveformPeaks("test-asset-1", wavPath, 64);
    expect(cached).toBe(peaks);

    // Invalidation forces fresh extraction
    invalidateWaveformCache("test-asset-1");
    const refreshed = await getOrExtractWaveformPeaks("test-asset-1", wavPath, 64);
    expect(refreshed).not.toBe(peaks);
    expect(refreshed).toEqual(peaks);

    // Mid-flight invalidation prevents an in-flight extraction from repopulating the cache
    invalidateWaveformCache("test-asset-race");
    const inflightPromise = getOrExtractWaveformPeaks("test-asset-race", wavPath, 64);
    invalidateWaveformCache("test-asset-race");
    const firstResult = await inflightPromise;
    const afterInvalidation = await getOrExtractWaveformPeaks("test-asset-race", wavPath, 64);
    expect(afterInvalidation).not.toBe(firstResult);
    expect(afterInvalidation).toEqual(firstResult);
  });

  it("computes bit-identical peaks across arbitrarily split PCM chunks without Buffer.concat", () => {
    const sampleCount = 1357;
    const pcm = new Int16Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      pcm[i] = Math.round(Math.sin(i * 0.17) * Math.cos(i * 0.03) * 30000);
    }

    const fullBuf = Buffer.alloc(sampleCount * 2);
    for (let i = 0; i < sampleCount; i++) {
      fullBuf.writeInt16LE(pcm[i], i * 2);
    }

    // Split into uneven even-byte chunks
    const chunks: Buffer[] = [];
    const sizes = [14, 102, 6, 512, 200, 38, 1024];
    let offset = 0;
    let sIdx = 0;
    while (offset < fullBuf.length) {
      const len = Math.min(fullBuf.length - offset, sizes[sIdx % sizes.length]);
      chunks.push(fullBuf.subarray(offset, offset + len));
      offset += len;
      sIdx++;
    }

    // Normal case: totalSamples >= bucketCount
    expect(computePeaksFromPcmChunks(chunks, sampleCount, 128)).toEqual(
      computeWaveformPeaksFromPcm(pcm, 128, 1 / 32768)
    );

    // Short clip case: totalSamples < bucketCount
    const tinyCount = 24;
    const tinyPcm = pcm.subarray(0, tinyCount);
    const tinyBuf = fullBuf.subarray(0, tinyCount * 2);
    expect(
      computePeaksFromPcmChunks([tinyBuf.subarray(0, 12), tinyBuf.subarray(12)], tinyCount, 64)
    ).toEqual(computeWaveformPeaksFromPcm(tinyPcm, 64, 1 / 32768));
  });
});
