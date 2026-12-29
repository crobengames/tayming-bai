import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
} from "../../../src/shared/types.js";
import {
  createVisualizerFrame,
  sampleVisualizerFrameAtTime,
} from "../../../src/shared/visualizerEngine.js";
import { cleanupJobDirAsync, startExportJob } from "../ffmpegExporter.js";
import { checkBinaryAvailable, type StoredAsset } from "../mediaStore.js";
import {
  clearVisualizerCache,
  getOrExtractVisualizerTrack,
  invalidateVisualizerCache,
  pcmChunksToFloat32,
} from "../visualizerService.js";

const TEST_DIR = path.resolve(process.cwd(), "server", "tmp", "test-visualizer-service-suite");

function createSyntheticWav(filePath: string, durationSec = 1): void {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  // First half silent, second half loud 440Hz + 1200Hz blend
  for (let i = 0; i < numSamples; i++) {
    const amp =
      i < numSamples / 2
        ? 0
        : (Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.65 +
            Math.sin((2 * Math.PI * 1200 * i) / sampleRate) * 0.35) *
          26000;
    buf.writeInt16LE(Math.round(amp), 44 + i * 2);
  }

  writeFileSync(filePath, buf);
}

describe("visualizerService", () => {
  beforeAll(() => {
    rmSync(TEST_DIR, { recursive: true, force: true });
    mkdirSync(TEST_DIR, { recursive: true });
    clearVisualizerCache();
  });

  afterAll(() => {
    clearVisualizerCache();
    rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it("converts split s16le PCM chunks to normalized Float32Array accurately", () => {
    const raw = Buffer.alloc(12);
    raw.writeInt16LE(0, 0);
    raw.writeInt16LE(16384, 2);
    raw.writeInt16LE(-16384, 4);
    raw.writeInt16LE(32767, 6);
    raw.writeInt16LE(-32768, 8);
    raw.writeInt16LE(8192, 10);

    const out = pcmChunksToFloat32([raw.subarray(0, 4), raw.subarray(4, 10), raw.subarray(10)], 6);
    expect(out.length).toBe(6);
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(0.5, 4);
    expect(out[2]).toBeCloseTo(-0.5, 4);
    expect(out[3]).toBeCloseTo(1, 3);
    expect(out[4]).toBeCloseTo(-1, 5);
    expect(out[5]).toBeCloseTo(0.25, 4);
  });

  it("extracts deterministic visualizer frames via FFmpeg, caches, and respects invalidation", async () => {
    const hasFfmpeg = await checkBinaryAvailable("ffmpeg");
    if (!hasFfmpeg) return;

    const wavPath = path.join(TEST_DIR, "viz_tone.wav");
    createSyntheticWav(wavPath, 1.0);

    const track = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(track.fps).toBe(30);
    expect(track.frameCount).toBeGreaterThanOrEqual(30);

    const earlyFrame = sampleVisualizerFrameAtTime(track, 0.1, createVisualizerFrame());
    const lateFrame = sampleVisualizerFrameAtTime(track, 0.8, createVisualizerFrame());
    expect(Math.max(...earlyFrame.bins)).toBeLessThan(0.05);
    expect(Math.max(...lateFrame.bins)).toBeGreaterThan(0.4);
    expect(Math.max(...lateFrame.wave)).toBeGreaterThan(0.4);

    // Warm cache returns exact same object reference
    const cached = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(cached).toBe(track);

    // Invalidation forces fresh extraction
    invalidateVisualizerCache("viz-test-1");
    const refreshed = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(refreshed).not.toBe(track);
    expect(Buffer.compare(Buffer.from(refreshed.frames), Buffer.from(track.frames))).toBe(0);
  });

  it("exports a real MP4 with piped grayscale visualizer mask end-to-end via FFmpeg", async () => {
    const hasFfmpeg = await checkBinaryAvailable("ffmpeg");
    if (!hasFfmpeg) return;

    const wavPath = path.join(TEST_DIR, "viz_export.wav");
    createSyntheticWav(wavPath, 1.0);

    const audioAsset: StoredAsset = {
      id: "viz-export-asset",
      originalName: "viz_export.wav",
      mimeType: "audio/wav",
      sizeBytes: statSync(wavPath).size,
      kind: "audio",
      url: "/api/media/viz-export-asset",
      filePath: wavPath,
      durationSec: 1.0,
      createdAt: Date.now(),
      ownedByTemp: false,
    };

    const job = await startExportJob({
      audio: audioAsset,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      style: { ...DEFAULT_LYRICS_STYLE, enabled: false },
      visualizer: {
        ...DEFAULT_VISUALIZER_CONFIG,
        enabled: true,
        style: "ribbon",
        colorMode: "gradient",
      },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        resolution: "720p",
        aspectRatio: "16:9",
        fps: 30,
        outputName: "viz-smoke-test",
      },
      cues: [],
    });

    try {
      await new Promise<void>((resolve, reject) => {
        if (job.status === "done") {
          resolve();
          return;
        }
        if (job.status === "error") {
          reject(new Error(job.error || job.message));
          return;
        }
        job.emitter.on("progress", (ev: { status: string; error?: string; message?: string }) => {
          if (ev.status === "done") resolve();
          else if (ev.status === "error") reject(new Error(ev.error || ev.message));
        });
      });

      expect(job.status).toBe("done");
      expect(existsSync(job.outputPath)).toBe(true);
      expect(statSync(job.outputPath).size).toBeGreaterThan(2000);
    } finally {
      await cleanupJobDirAsync(job.jobDir);
    }
  }, 30_000);
});
