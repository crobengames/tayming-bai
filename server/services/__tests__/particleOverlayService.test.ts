import { existsSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_PARTICLES_CONFIG,
  DEFAULT_VISUALIZER_CONFIG,
  applyParticleEffectDefaults,
} from "../../../src/shared/types.js";
import { getFfmpegPath } from "../binaries.js";
import { startExportJob } from "../ffmpegExporter.js";

function isFfmpegAvailable(): boolean {
  try {
    return spawnSync(getFfmpegPath(), ["-version"], { stdio: "ignore" }).status === 0;
  } catch {
    return false;
  }
}

describe("particleOverlayService & FFmpeg particle export integration", () => {
  it.skipIf(!isFfmpegAvailable())(
    "exports a real MP4 end-to-end with Super Heat midground particles and background heat warp",
    async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tayming-particles-test-"));
    try {
      const ffmpeg = getFfmpegPath();
      const audioPath = path.join(tmpDir, "tone.wav");
      const bgPath = path.join(tmpDir, "bg.png");
      const outMp4 = path.join(tmpDir, "result.mp4");

      // Create a tiny 0.8s test audio file and solid gradient test image via FFmpeg
      const audioGen = spawnSync(ffmpeg, [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.8",
        audioPath,
      ]);
      expect(audioGen.status).toBe(0);

      const imgGen = spawnSync(ffmpeg, [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=320x180:rate=1:duration=1",
        "-frames:v",
        "1",
        bgPath,
      ]);
      expect(imgGen.status).toBe(0);

      const superHeatParticles = {
        ...applyParticleEffectDefaults(
          { ...DEFAULT_PARTICLES_CONFIG, enabled: true, seed: 777 },
          "super-heat"
        ),
        count: 40,
        bgHeatWarp: true,
        bgHeatWarpStrength: 0.6,
      };

      const job = await startExportJob({
        audio: {
          id: "aud-test",
          filePath: audioPath,
          originalName: "tone.wav",
          mimeType: "audio/wav",
          sizeBytes: statSync(audioPath).size,
          kind: "audio",
          durationSec: 0.8,
          url: "/api/media/aud-test",
          createdAt: Date.now(),
          ownedByTemp: false,
        },
        backgroundImage: {
          id: "bg-test",
          filePath: bgPath,
          originalName: "bg.png",
          mimeType: "image/png",
          sizeBytes: statSync(bgPath).size,
          kind: "image",
          width: 320,
          height: 180,
          url: "/api/media/bg-test",
          createdAt: Date.now(),
          ownedByTemp: false,
        },
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: "image",
          imageVisible: true,
          imageAssetId: "bg-test",
        },
        particles: superHeatParticles,
        logo: DEFAULT_LOGO_CONFIG,
        style: { ...DEFAULT_LYRICS_STYLE, enabled: false },
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        exportConfig: {
          ...DEFAULT_EXPORT_CONFIG,
          resolution: "720p",
          aspectRatio: "16:9",
          outputName: "particles-test",
        },
        cues: [],
        destinationPath: outMp4,
      });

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
          else if (ev.status === "error" || ev.status === "cancelled") {
            reject(new Error(ev.error || ev.message || ev.status));
          }
        });
      });

      expect(existsSync(outMp4)).toBe(true);
      expect(statSync(outMp4).size).toBeGreaterThan(2000);

      // Also verify dual-active mode (Visualizer + Bubbles midground particles together)
      const dualMp4 = path.join(tmpDir, "result-dual.mp4");
      const bubblesParticles = {
        ...applyParticleEffectDefaults(
          { ...DEFAULT_PARTICLES_CONFIG, enabled: true, seed: 888 },
          "bubbles"
        ),
        count: 30,
      };
      const dualJob = await startExportJob({
        audio: {
          id: "aud-test-dual",
          filePath: audioPath,
          originalName: "tone.wav",
          mimeType: "audio/wav",
          sizeBytes: statSync(audioPath).size,
          kind: "audio",
          durationSec: 0.8,
          url: "/api/media/aud-test-dual",
          createdAt: Date.now(),
          ownedByTemp: false,
        },
        background: DEFAULT_BACKGROUND_CONFIG,
        particles: bubblesParticles,
        logo: DEFAULT_LOGO_CONFIG,
        style: { ...DEFAULT_LYRICS_STYLE, enabled: false },
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: true },
        exportConfig: {
          ...DEFAULT_EXPORT_CONFIG,
          resolution: "720p",
          aspectRatio: "16:9",
          outputName: "particles-dual-test",
        },
        cues: [],
        destinationPath: dualMp4,
      });

      await new Promise<void>((resolve, reject) => {
        if (dualJob.status === "done") {
          resolve();
          return;
        }
        if (dualJob.status === "error") {
          reject(new Error(dualJob.error || dualJob.message));
          return;
        }
        dualJob.emitter.on(
          "progress",
          (ev: { status: string; error?: string; message?: string }) => {
            if (ev.status === "done") resolve();
            else if (ev.status === "error" || ev.status === "cancelled") {
              reject(new Error(ev.error || ev.message || ev.status));
            }
          }
        );
      });

      expect(existsSync(dualMp4)).toBe(true);
      expect(statSync(dualMp4).size).toBeGreaterThan(2000);
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }, 30_000);
});
