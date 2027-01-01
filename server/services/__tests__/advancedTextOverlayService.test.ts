import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  DEFAULT_TITLE_CARD_CONFIG,
} from "../../../src/shared/types.js";
import { getFfmpegPath } from "../binaries.js";
import {
  applyGlitchPostPassToRgba,
  blitRgbaSpriteAffine,
  blurRgbaSprite,
  renderAdvancedTitleCardOverlayMovie,
} from "../advancedTextOverlayService.js";
import type { DecodedRgbaSprite } from "../colorTextOverlayService.js";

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

function encodeSolidRgbaPng(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a: number
): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const p = rowOff + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  return Buffer.concat([
    sig,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", deflateSync(raw)),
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

describe("advancedTextOverlayService", () => {
  it("composites rotated & scaled sprites cleanly with destination clip rect", () => {
    const dst = new Uint8Array(64 * 64 * 4);
    const data = new Uint8Array(20 * 10 * 4);
    for (let i = 0; i < 20 * 10; i++) {
      data[i * 4] = 242;
      data[i * 4 + 1] = 210;
      data[i * 4 + 2] = 27;
      data[i * 4 + 3] = 255;
    }
    const sprite: DecodedRgbaSprite = {
      width: 20,
      height: 10,
      anchorOffsetX: 10,
      anchorOffsetY: 5,
      data,
    };

    // Rotate 90 degrees so 20x10 becomes vertical 10x20 centered at (32, 32), clipped to x >= 32
    blitRgbaSpriteAffine({
      dst,
      dstWidth: 64,
      dstHeight: 64,
      sprite,
      dstAnchorX: 32,
      dstAnchorY: 32,
      scaleX: 1,
      scaleY: 1,
      rotationRad: Math.PI / 2,
      opacity: 1,
      dstClipRect: { minX: 32, minY: 0, maxX: 64, maxY: 64 },
    });

    // Left of clip should remain transparent
    expect(dst[(32 * 64 + 30) * 4 + 3]).toBe(0);
    // Inside rotated vertical bar & right of clip should be opaque yellow
    const hit = (25 * 64 + 33) * 4;
    expect(dst[hit]).toBeGreaterThan(220);
    expect(dst[hit + 1]).toBeGreaterThan(190);
    expect(dst[hit + 3]).toBeGreaterThan(240);
  });

  it("blurs RGBA sprites smoothly and applies chromatic glitch split + horizontal slices", () => {
    const w = 32;
    const h = 32;
    const data = new Uint8Array(w * h * 4);
    for (let y = 12; y < 20; y++) {
      for (let x = 12; x < 20; x++) {
        const p = (y * w + x) * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
        data[p + 3] = 255;
      }
    }

    const blurred = blurRgbaSprite(
      { width: w, height: h, anchorOffsetX: 16, anchorOffsetY: 16, data },
      3
    );
    // Edge outside original square now has soft non-zero alpha
    expect(blurred.data[(16 * w + 10) * 4 + 3]).toBeGreaterThan(0);
    expect(blurred.data[(16 * w + 10) * 4 + 3]).toBeLessThan(255);

    const glitchBuf = new Uint8Array(data);
    applyGlitchPostPassToRgba(glitchBuf, w, h, {
      dx: 0,
      dy: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      opacityMult: 1,
      rgbSplitPx: 4,
      glitchSlices: [{ yFrac: 0.4, hFrac: 0.2, offsetPx: 5 }],
    });

    // Red chromatic ghost appears to the left of the white square (x = 9)
    const redGhost = (16 * w + 9) * 4;
    expect(glitchBuf[redGhost + 3]).toBeGreaterThan(0);
    expect(glitchBuf[redGhost]).toBeGreaterThan(glitchBuf[redGhost + 2]);
  });

  it.skipIf(!isFfmpegAvailable())(
    "encodes an advanced title card overlay movie with cutout backgrounds, typewriter, and zine wobble",
    async () => {
      const workDir = path.join(os.tmpdir(), `tayming_adv_text_${Date.now()}`);
      mkdirSync(workDir, { recursive: true });
      tmpDirs.push(workDir);

      const glyphPng = encodeSolidRgbaPng(28, 44, 15, 15, 15, 255).toString("base64");
      const cutoutPng = encodeSolidRgbaPng(48, 56, 242, 210, 27, 255).toString("base64");

      const movie = await renderAdvancedTitleCardOverlayMovie({
        jobDir: workDir,
        fileName: "title_card_advanced.mov",
        config: {
          ...DEFAULT_TITLE_CARD_CONFIG,
          enabled: true,
          behavior: "manual",
          manualDurationSec: 1.0,
          animateIn: true,
          transitionEffect: "typewriter",
          transitionMs: 500,
        },
        text: { title: "Mama", subtext: "" },
        cues: [],
        lyricsEnabled: false,
        bundle: {
          blocks: [
            {
              blockId: "title",
              role: "title",
              lines: ["Mama"],
              align: "center",
              fontSizePx: 64,
              lineHeight: 78,
              maxLineWidth: 160,
              totalHeight: 78,
              centerOffsetY: 0,
              scaleFactor: 1,
              opacity: 1,
              fillColor: "#111111",
              outlineColor: "#000000",
              outlineWidth: 0,
              boxEnabled: false,
              boxColor: "#000000",
              boxOpacity: 0.5,
              transitionEffect: "typewriter",
              transitionMs: 500,
              transitionOptions: { ...DEFAULT_TEXT_TRANSITION_OPTIONS, showCursor: true },
              idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "zine-wobble", intensity: 0.6 },
              charBackground: {
                ...DEFAULT_CHAR_BACKGROUND_CONFIG,
                enabled: true,
                targetMode: "char",
                assignmentMode: "randomize",
              },
              charBgPoolKeys: ["cut_0"],
              lineWidths: [160],
              chars: [
                { flatIndex: 0, lineIndex: 0, x: 0, width: 40, isWhitespace: false, glyphKey: "g_M" },
                { flatIndex: 1, lineIndex: 0, x: 40, width: 40, isWhitespace: false, glyphKey: "g_a" },
                { flatIndex: 2, lineIndex: 0, x: 80, width: 40, isWhitespace: false, glyphKey: "g_m" },
                { flatIndex: 3, lineIndex: 0, x: 120, width: 40, isWhitespace: false, glyphKey: "g_a" },
              ],
            },
          ],
          glyphSprites: {
            g_M: { pngBase64: glyphPng, width: 28, height: 44, anchorOffsetX: 14, anchorOffsetY: 22 },
            g_a: { pngBase64: glyphPng, width: 28, height: 44, anchorOffsetX: 14, anchorOffsetY: 22 },
            g_m: { pngBase64: glyphPng, width: 28, height: 44, anchorOffsetX: 14, anchorOffsetY: 22 },
          },
          cutoutSprites: {
            cut_0: { pngBase64: cutoutPng, width: 48, height: 56, anchorOffsetX: 24, anchorOffsetY: 28 },
          },
        },
        width: 1280,
        height: 720,
        fps: 30,
        offsetMs: 0,
        clipDurationSec: 1.0,
      });

      expect(movie).not.toBeNull();
      expect(existsSync(path.join(workDir, "title_card_advanced.mov"))).toBe(true);
    },
    15_000
  );
});
