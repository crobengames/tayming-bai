import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
} from "../../../src/shared/types.js";
import { getFfmpegPath } from "../binaries.js";
import {
  blitRgbaSprite,
  decodePngRgba,
  renderLyricsColorOverlayMovie,
} from "../colorTextOverlayService.js";
import { startExportJob } from "../ffmpegExporter.js";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeSolidRgbaPng(width: number, height: number, r: number, g: number, b: number, a: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // None filter
    for (let x = 0; x < width; x++) {
      const p = rowOff + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([
    sig,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", idat),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function isFfmpegAvailable(): boolean {
  try {
    execFileSync(getFfmpegPath(), ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("colorTextOverlayService", () => {
  it("decodes RGBA PNG buffers accurately without external image libraries", () => {
    const png = encodeSolidRgbaPng(16, 12, 255, 200, 30, 220);
    const decoded = decodePngRgba(png);
    expect(decoded.width).toBe(16);
    expect(decoded.height).toBe(12);
    expect(decoded.data.length).toBe(16 * 12 * 4);
    expect(decoded.data[0]).toBe(255);
    expect(decoded.data[1]).toBe(200);
    expect(decoded.data[2]).toBe(30);
    expect(decoded.data[3]).toBe(220);
  });

  it("composites RGBA sprites with scaling and opacity modulation", () => {
    const dst = new Uint8Array(40 * 40 * 4);
    const spriteData = new Uint8Array(10 * 10 * 4);
    for (let i = 0; i < 10 * 10; i++) {
      spriteData[i * 4] = 255;
      spriteData[i * 4 + 1] = 180;
      spriteData[i * 4 + 2] = 0;
      spriteData[i * 4 + 3] = 255;
    }

    blitRgbaSprite({
      dst,
      dstWidth: 40,
      dstHeight: 40,
      cropX: 0,
      cropY: 0,
      sprite: {
        width: 10,
        height: 10,
        anchorOffsetX: 5,
        anchorOffsetY: 5,
        data: spriteData,
      },
      anchorX: 20,
      centerY: 20,
      scale: 0.8,
      opacity: 0.5,
    });

    const centerIdx = (20 * 40 + 20) * 4;
    expect(dst[centerIdx]).toBe(255);
    expect(dst[centerIdx + 1]).toBe(180);
    expect(dst[centerIdx + 2]).toBe(0);
    expect(dst[centerIdx + 3]).toBeGreaterThanOrEqual(126);
    expect(dst[centerIdx + 3]).toBeLessThanOrEqual(129);
  });

  it.skipIf(!isFfmpegAvailable())(
    "renders a transparent color-emoji overlay movie and exports a real MP4 preserving sprite colors",
    async () => {
      const workDir = path.join(os.tmpdir(), `tayming_color_emoji_${Date.now()}`);
      mkdirSync(workDir, { recursive: true });
      tmpDirs.push(workDir);

      // Synthesize a 1.5s silent test WAV
      const audioPath = path.join(workDir, "tone.wav");
      execFileSync(
        getFfmpegPath(),
        ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "1.5", audioPath],
        { stdio: "ignore" }
      );

      // Bright yellow-orange RGBA sprite simulating a color emoji cue
      const spritePng = encodeSolidRgbaPng(120, 60, 255, 200, 20, 255);
      const spriteBase64 = spritePng.toString("base64");
      const cueText = "Hello 😉";

      const movie = await renderLyricsColorOverlayMovie({
        jobDir: workDir,
        fileName: "lyrics_color.mov",
        cues: [{ id: "1", startSec: 0.1, endSec: 1.4, text: cueText }],
        style: {
          ...DEFAULT_LYRICS_STYLE,
          monochromeEmoji: false,
          transitionEffect: "scroll",
          displayMode: "single",
        },
        sprites: {
          activeByText: {
            [cueText]: {
              pngBase64: spriteBase64,
              width: 120,
              height: 60,
              anchorOffsetX: 60,
              anchorOffsetY: 30,
            },
          },
          contextByText: {},
        },
        width: 1280,
        height: 720,
        fps: 30,
        offsetMs: 0,
        clipDurationSec: 1.5,
      });

      expect(movie).not.toBeNull();
      expect(existsSync(path.join(workDir, "lyrics_color.mov"))).toBe(true);

      // Full end-to-end MP4 export via startExportJob
      const destMp4 = path.join(workDir, "exported_color.mp4");
      const job = await startExportJob({
        audio: {
          id: "audio_color_test",
          filePath: audioPath,
          originalName: "tone.wav",
          mimeType: "audio/wav",
          sizeBytes: 1000,
          kind: "audio",
          durationSec: 1.5,
          url: "/api/media/audio_color_test",
          createdAt: Date.now(),
          ownedByTemp: false,
        },
        background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "color", color: "#101820" },
        logo: { ...DEFAULT_LOGO_CONFIG, enabled: false },
        style: {
          ...DEFAULT_LYRICS_STYLE,
          monochromeEmoji: false,
          transitionEffect: "scroll",
          displayMode: "single",
        },
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        exportConfig: {
          ...DEFAULT_EXPORT_CONFIG,
          resolution: "720p",
          aspectRatio: "16:9",
          outputName: "exported_color",
        },
        cues: [{ id: "1", startSec: 0.1, endSec: 1.4, text: cueText }],
        destinationPath: destMp4,
        colorEmojiSprites: {
          lyrics: {
            activeByText: {
              [cueText]: {
                pngBase64: spriteBase64,
                width: 120,
                height: 60,
                anchorOffsetX: 60,
                anchorOffsetY: 30,
              },
            },
            contextByText: {},
          },
        },
      });

      await new Promise<void>((resolve, reject) => {
        if (job.status === "done") {
          resolve();
          return;
        }
        job.emitter.on("progress", (payload: { status: string; error?: string }) => {
          if (payload.status === "done") resolve();
          else if (payload.status === "error" || payload.status === "cancelled") {
            reject(new Error(payload.error || `Export ended with ${payload.status}`));
          }
        });
      });

      expect(existsSync(destMp4)).toBe(true);

      // Extract the center pixel at t=0.75s to prove the yellow-orange color sprite made it into the MP4!
      const rawRgb = execFileSync(
        getFfmpegPath(),
        [
          "-ss",
          "0.75",
          "-i",
          destMp4,
          "-frames:v",
          "1",
          "-vf",
          "format=rgb24,crop=1:1:640:360",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "pipe:1",
        ],
        { stdio: ["ignore", "pipe", "ignore"] }
      );

      expect(rawRgb.length).toBe(3);
      // Yellow-orange (~255, 200, 20) survives yuv420p/H.264 compression with high R & G and low B
      expect(rawRgb[0]).toBeGreaterThan(210);
      expect(rawRgb[1]).toBeGreaterThan(165);
      expect(rawRgb[2]).toBeLessThan(70);
    },
    20_000
  );
});
