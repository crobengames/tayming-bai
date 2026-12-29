import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkBinaryAvailable } from "../mediaStore.js";
import {
  clampWaveformBucketCount,
  clearWaveformCache,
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
  });
});
