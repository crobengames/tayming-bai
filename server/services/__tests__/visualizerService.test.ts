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
  stereoPcmChunksToFloat32,
} from "../visualizerService.js";

const TEST_DIR = path.resolve(process.cwd(), "server", "tmp", "test-visualizer-service-suite");

function createSyntheticStereoWav(filePath: string, durationSec = 1): void {
  const sampleRate = 16000;
  const numFrames = Math.floor(sampleRate * durationSec);
  const channels = 2;
  const dataSize = numFrames * channels * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  // First half silent; second half stereo L=440Hz loud, R=1200Hz moderate
  for (let i = 0; i < numFrames; i++) {
    const l = i < numFrames / 2 ? 0 : Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 26000;
    const r = i < numFrames / 2 ? 0 : Math.sin((2 * Math.PI * 1200 * i) / sampleRate) * 14000;
    const off = 44 + i * 4;
    buf.writeInt16LE(Math.round(l), off);
    buf.writeInt16LE(Math.round(r), off + 2);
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

  it("converts split stereo s16le PCM chunks to separate normalized L/R Float32Arrays", () => {
    const raw = Buffer.alloc(16); // 4 stereo frames
    // Frame 0: L=0, R=16384
    raw.writeInt16LE(0, 0);
    raw.writeInt16LE(16384, 2);
    // Frame 1: L=-16384, R=32767
    raw.writeInt16LE(-16384, 4);
    raw.writeInt16LE(32767, 6);
    // Frame 2: L=-32768, R=8192
    raw.writeInt16LE(-32768, 8);
    raw.writeInt16LE(8192, 10);
    // Frame 3: L=8192, R=-8192
    raw.writeInt16LE(8192, 12);
    raw.writeInt16LE(-8192, 14);

    const { left, right } = stereoPcmChunksToFloat32([raw.subarray(0, 8), raw.subarray(8)], 4);
    expect(left.length).toBe(4);
    expect(right.length).toBe(4);
    expect(left[0]).toBeCloseTo(0, 5);
    expect(right[0]).toBeCloseTo(0.5, 4);
    expect(left[1]).toBeCloseTo(-0.5, 4);
    expect(right[1]).toBeCloseTo(1, 3);
    expect(left[2]).toBeCloseTo(-1, 5);
    expect(right[2]).toBeCloseTo(0.25, 4);
    expect(left[3]).toBeCloseTo(0.25, 4);
    expect(right[3]).toBeCloseTo(-0.25, 4);
  });

  it("extracts deterministic stereo visualizer frames via FFmpeg, caches, and respects invalidation", async () => {
    const hasFfmpeg = await checkBinaryAvailable("ffmpeg");
    if (!hasFfmpeg) return;

    const wavPath = path.join(TEST_DIR, "viz_tone_stereo.wav");
    createSyntheticStereoWav(wavPath, 1.0);

    const track = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(track.fps).toBe(30);
    expect(track.frameCount).toBeGreaterThanOrEqual(30);

    const earlyFrame = sampleVisualizerFrameAtTime(track, 0.1, createVisualizerFrame());
    const lateFrame = sampleVisualizerFrameAtTime(track, 0.8, createVisualizerFrame());
    expect(Math.max(...earlyFrame.bins)).toBeLessThan(0.05);
    expect(Math.max(...lateFrame.bins)).toBeGreaterThan(0.4);
    expect(Math.max(...lateFrame.hiFft)).toBeGreaterThan(0.4);
    expect(Math.max(...lateFrame.hiWaveL)).toBeGreaterThan(Math.max(...lateFrame.hiWaveR));

    const cached = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(cached).toBe(track);

    invalidateVisualizerCache("viz-test-1");
    const refreshed = await getOrExtractVisualizerTrack("viz-test-1", wavPath);
    expect(refreshed).not.toBe(track);
    expect(Buffer.compare(Buffer.from(refreshed.frames), Buffer.from(track.frames))).toBe(0);
  });

  it("exports a real MP4 with piped Radial Ring gradient & Detailed mode end-to-end via FFmpeg", async () => {
    const hasFfmpeg = await checkBinaryAvailable("ffmpeg");
    if (!hasFfmpeg) return;

    const wavPath = path.join(TEST_DIR, "viz_export.wav");
    createSyntheticStereoWav(wavPath, 1.0);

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
        style: "radial",
        detailMode: "detailed",
        colorMode: "gradient",
      },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        resolution: "720p",
        aspectRatio: "16:9",
        fps: 30,
        outputName: "viz-radial-smoke-test",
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
