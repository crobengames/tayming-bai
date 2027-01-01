import { spawn } from "node:child_process";
import { inflateSync } from "node:zlib";
import {
  normalizeEndCardConfig,
  normalizeLyricsStyleConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type TextAlign,
  type TitleCardConfig,
  type TitleCardText,
} from "../../src/shared/types.js";
import {
  buildCueSpriteKey,
  type ColorEmojiCardSprites,
  type ColorEmojiLyricsSprites,
  type RenderedTextSprite,
  type SpriteLineRect,
} from "../../src/shared/colorEmojiSprites.js";
import { resolveCueFontFamily } from "../../src/shared/fonts.js";
import { clipCuesToRange } from "../../src/shared/exportTiming.js";
import {
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../../src/shared/lyricLayout.js";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
} from "../../src/shared/lyricTimeline.js";
import {
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  evaluateKaraokeCueAtTime,
  evaluateVideokeTracksAtTime,
} from "../../src/shared/karaoke.js";
import { applyOffset, findActiveCueIndex, sanitizeCues } from "../../src/shared/subtitles.js";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  shiftCuesByDelay,
  type ResolvedCardTimingBase,
} from "../../src/shared/titleCard.js";
import { getFfmpegPath } from "./binaries.js";

export interface DecodedRgbaSprite {
  width: number;
  height: number;
  anchorOffsetX: number;
  anchorOffsetY: number;
  data: Uint8Array;
  lineRects?: SpriteLineRect[];
}

export interface RenderedColorOverlayMovie {
  fileName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  startSec: number;
  endSec: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Pure Node.js decoder for standard 8-bit non-interlaced PNGs (RGBA, RGB, Gray+Alpha, Gray)
 * using built-in zlib — zero native image library dependencies.
 */
export function decodePngRgba(pngBuffer: Buffer): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  if (pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG header.");
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];

  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuffer.length) break;

    if (type === "IHDR") {
      width = pngBuffer.readUInt32BE(dataStart);
      height = pngBuffer.readUInt32BE(dataStart + 4);
      bitDepth = pngBuffer[dataStart + 8];
      colorType = pngBuffer[dataStart + 9];
      interlace = pngBuffer[dataStart + 12];
    } else if (type === "IDAT") {
      idatChunks.push(pngBuffer.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }

    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || bitDepth !== 8 || interlace !== 0) {
    throw new Error(
      `Unsupported PNG format (${width}x${height}, bitDepth=${bitDepth}, interlace=${interlace}).`
    );
  }

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (channels === 0) {
    throw new Error(`Unsupported PNG colorType: ${colorType}.`);
  }

  const compressed = Buffer.concat(idatChunks);
  const inflated = inflateSync(compressed);
  const stride = width * channels;
  const expectedBytes = height * (stride + 1);
  if (inflated.length < expectedBytes) {
    throw new Error("Truncated PNG image data.");
  }

  const raw = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const inRow = y * (stride + 1) + 1;
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const filt = inflated[inRow + x];
      const a = x >= channels ? raw[outRow + x - channels] : 0;
      const b = y > 0 ? raw[prevRow + x] : 0;
      const c = y > 0 && x >= channels ? raw[prevRow + x - channels] : 0;

      let recon = filt;
      if (filter === 1) {
        recon = (filt + a) & 0xff;
      } else if (filter === 2) {
        recon = (filt + b) & 0xff;
      } else if (filter === 3) {
        recon = (filt + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        recon = (filt + paethPredictor(a, b, c)) & 0xff;
      }
      raw[outRow + x] = recon;
    }
  }

  if (channels === 4) {
    return { width, height, data: raw };
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    if (channels === 3) {
      rgba[p] = raw[i * 3];
      rgba[p + 1] = raw[i * 3 + 1];
      rgba[p + 2] = raw[i * 3 + 2];
      rgba[p + 3] = 255;
    } else if (channels === 2) {
      const g = raw[i * 2];
      rgba[p] = g;
      rgba[p + 1] = g;
      rgba[p + 2] = g;
      rgba[p + 3] = raw[i * 2 + 1];
    } else {
      const g = raw[i];
      rgba[p] = g;
      rgba[p + 1] = g;
      rgba[p + 2] = g;
      rgba[p + 3] = 255;
    }
  }

  return { width, height, data: rgba };
}

function decodeSprite(sprite: RenderedTextSprite | undefined): DecodedRgbaSprite | null {
  if (!sprite || !sprite.pngBase64) return null;
  const buf = Buffer.from(sprite.pngBase64, "base64");
  const decoded = decodePngRgba(buf);
  return {
    width: decoded.width,
    height: decoded.height,
    anchorOffsetX: sprite.anchorOffsetX,
    anchorOffsetY: sprite.anchorOffsetY,
    data: decoded.data,
    lineRects: sprite.lineRects,
  };
}

/**
 * Composites a decoded RGBA sprite onto a cropped RGBA frame buffer using Porter-Duff
 * source-over blending, supporting smooth bilinear scaling and opacity modulation.
 */
export function blitRgbaSprite(params: {
  dst: Uint8Array;
  dstWidth: number;
  dstHeight: number;
  cropX: number;
  cropY: number;
  sprite: DecodedRgbaSprite;
  anchorX: number;
  centerY: number;
  scale: number;
  opacity: number;
  srcClipRect?: { x: number; y: number; width: number; height: number };
}): void {
  const {
    dst,
    dstWidth,
    dstHeight,
    cropX,
    cropY,
    sprite,
    anchorX,
    centerY,
    scale,
    opacity,
    srcClipRect,
  } = params;
  if (opacity <= 0.002 || scale <= 0.01) return;

  const clampedOp = Math.max(0, Math.min(1, opacity));
  const sw = sprite.width;
  const sh = sprite.height;
  const src = sprite.data;

  const clipMinX = srcClipRect ? Math.max(0, srcClipRect.x) : 0;
  const clipMinY = srcClipRect ? Math.max(0, srcClipRect.y) : 0;
  const clipMaxX = srcClipRect ? Math.min(sw, srcClipRect.x + srcClipRect.width) : sw;
  const clipMaxY = srcClipRect ? Math.min(sh, srcClipRect.y + srcClipRect.height) : sh;
  if (clipMinX >= clipMaxX || clipMinY >= clipMaxY) return;

  const localAnchorX = anchorX - cropX;
  const localCenterY = centerY - cropY;

  const left = localAnchorX - sprite.anchorOffsetX * scale;
  const top = localCenterY - sprite.anchorOffsetY * scale;
  const right = left + clipMaxX * scale;
  const bottom = top + clipMaxY * scale;

  const minX = Math.max(0, Math.floor(left + clipMinX * scale));
  const maxX = Math.min(dstWidth - 1, Math.ceil(right) - 1);
  const minY = Math.max(0, Math.floor(top + clipMinY * scale));
  const maxY = Math.min(dstHeight - 1, Math.ceil(bottom) - 1);
  if (minX > maxX || minY > maxY) return;

  const nearUnityScale = Math.abs(scale - 1) <= 0.002;
  const invScale = 1 / scale;

  if (nearUnityScale) {
    const ox = Math.round(left);
    const oy = Math.round(top);
    for (let dy = minY; dy <= maxY; dy++) {
      const sy = dy - oy;
      if (sy < clipMinY || sy >= clipMaxY) continue;
      const srcRow = sy * sw * 4;
      const dstRow = dy * dstWidth * 4;
      for (let dx = minX; dx <= maxX; dx++) {
        const sx = dx - ox;
        if (sx < clipMinX || sx >= clipMaxX) continue;
        const sp = srcRow + sx * 4;
        const saRaw = src[sp + 3];
        if (saRaw === 0) continue;

        const sa = (saRaw * clampedOp) / 255;
        const dp = dstRow + dx * 4;
        const da = dst[dp + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) continue;

        const invOutA = 1 / outA;
        const daRem = da * (1 - sa);
        dst[dp] = Math.round((src[sp] * sa + dst[dp] * daRem) * invOutA);
        dst[dp + 1] = Math.round((src[sp + 1] * sa + dst[dp + 1] * daRem) * invOutA);
        dst[dp + 2] = Math.round((src[sp + 2] * sa + dst[dp + 2] * daRem) * invOutA);
        dst[dp + 3] = Math.round(outA * 255);
      }
    }
    return;
  }

  for (let dy = minY; dy <= maxY; dy++) {
    const syF = (dy - top + 0.5) * invScale - 0.5;
    if (syF <= clipMinY - 1 || syF >= clipMaxY) continue;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(syF)));
    const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
    const wy = Math.max(0, Math.min(1, syF - y0));
    const wy0 = 1 - wy;

    const row0 = y0 * sw * 4;
    const row1 = y1 * sw * 4;
    const dstRow = dy * dstWidth * 4;

    for (let dx = minX; dx <= maxX; dx++) {
      const sxF = (dx - left + 0.5) * invScale - 0.5;
      if (sxF <= -1 || sxF >= sw) continue;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sxF)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const wx = Math.max(0, Math.min(1, sxF - x0));
      const wx0 = 1 - wx;

      const p00 = row0 + x0 * 4;
      const p10 = row0 + x1 * 4;
      const p01 = row1 + x0 * 4;
      const p11 = row1 + x1 * 4;

      const w00 = wx0 * wy0;
      const w10 = wx * wy0;
      const w01 = wx0 * wy;
      const w11 = wx * wy;

      const a00 = src[p00 + 3] * w00;
      const a10 = src[p10 + 3] * w10;
      const a01 = src[p01 + 3] * w01;
      const a11 = src[p11 + 3] * w11;
      const alphaSum = a00 + a10 + a01 + a11;
      if (alphaSum <= 0.25) continue;

      const invAlpha = 1 / alphaSum;
      const sr = (src[p00] * a00 + src[p10] * a10 + src[p01] * a01 + src[p11] * a11) * invAlpha;
      const sg =
        (src[p00 + 1] * a00 + src[p10 + 1] * a10 + src[p01 + 1] * a01 + src[p11 + 1] * a11) *
        invAlpha;
      const sb =
        (src[p00 + 2] * a00 + src[p10 + 2] * a10 + src[p01 + 2] * a01 + src[p11 + 2] * a11) *
        invAlpha;

      const sa = (alphaSum * clampedOp) / 255;
      const dp = dstRow + dx * 4;
      const da = dst[dp + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;

      const invOutA = 1 / outA;
      const daRem = da * (1 - sa);
      dst[dp] = Math.round((sr * sa + dst[dp] * daRem) * invOutA);
      dst[dp + 1] = Math.round((sg * sa + dst[dp + 1] * daRem) * invOutA);
      dst[dp + 2] = Math.round((sb * sa + dst[dp + 2] * daRem) * invOutA);
      dst[dp + 3] = Math.round(outA * 255);
    }
  }
}

export function getAlignedAnchorX(
  width: number,
  xPct: number,
  maxWidthPct: number,
  align: TextAlign
): number {
  const centerX = xPct * width;
  const boxW = maxWidthPct * width;
  if (align === "left") return centerX - boxW / 2;
  if (align === "right") return centerX + boxW / 2;
  return centerX;
}

export function clampCropRect(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  videoW: number,
  videoH: number
): { x: number; y: number; width: number; height: number } {
  const x0 = Math.max(0, Math.floor(minX / 2) * 2);
  const y0 = Math.max(0, Math.floor(minY / 2) * 2);
  const x1 = Math.min(videoW, Math.ceil(maxX / 2) * 2);
  const y1 = Math.min(videoH, Math.ceil(maxY / 2) * 2);
  const w = Math.max(2, x1 - x0);
  const h = Math.max(2, y1 - y0);
  return {
    x: Math.min(videoW - 2, x0),
    y: Math.min(videoH - 2, y0),
    width: w % 2 === 0 ? w : Math.min(videoW - x0, w + 1),
    height: h % 2 === 0 ? h : Math.min(videoH - y0, h + 1),
  };
}

/**
 * Streams rendered RGBA frame buffers directly into FFmpeg qtrle ARGB movie encoding
 * with automatic frame deduplication via caller-supplied signature keys.
 */
export async function encodeRgbaBufferMovie(params: {
  jobDir: string;
  fileName: string;
  cropW: number;
  cropH: number;
  fps: number;
  totalFrames: number;
  renderFrame: (
    frameIndex: number,
    reuseBuf: Buffer
  ) => { signature: string; isEmpty: boolean; buffer?: Buffer };
}): Promise<void> {
  const { jobDir, fileName, cropW, cropH, fps, totalFrames, renderFrame } = params;
  const ffmpegBin = getFfmpegPath();

  const args = [
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${cropW}x${cropH}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-c:v",
    "qtrle",
    "-pix_fmt",
    "argb",
    fileName,
  ];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "ignore", "pipe"] });
    let stderrTail = "";
    proc.stderr?.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1500);
    });

    let stdinClosed = false;
    const stdin = proc.stdin;
    if (!stdin) {
      reject(new Error("Failed to open FFmpeg stdin for text overlay."));
      return;
    }
    stdin.on("error", () => {
      stdinClosed = true;
    });
    stdin.on("close", () => {
      stdinClosed = true;
    });

    const waitForDrain = (): Promise<void> =>
      new Promise((res) => {
        if (stdinClosed || stdin.destroyed) {
          res();
          return;
        }
        const cleanup = () => {
          stdin.off("drain", onDone);
          stdin.off("close", onDone);
          stdin.off("error", onDone);
        };
        const onDone = () => {
          cleanup();
          res();
        };
        stdin.once("drain", onDone);
        stdin.once("close", onDone);
        stdin.once("error", onDone);
      });

    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrTail.trim() || `Text overlay encode failed (${code}).`));
    });

    void (async () => {
      const frameBytes = cropW * cropH * 4;
      const emptyFrame = Buffer.alloc(frameBytes);
      let workBuf = Buffer.alloc(frameBytes);
      let cachedSig = "";
      let cachedBuf: Buffer = emptyFrame;

      try {
        for (let f = 0; f < totalFrames; f++) {
          if (stdinClosed || stdin.destroyed) break;
          const res = renderFrame(f, workBuf);
          let outBuf: Buffer;
          if (res.isEmpty) {
            outBuf = emptyFrame;
            cachedSig = "";
            cachedBuf = emptyFrame;
          } else if (res.signature && res.signature === cachedSig) {
            outBuf = cachedBuf;
          } else {
            outBuf = res.buffer ?? workBuf;
            cachedSig = res.signature;
            cachedBuf = Buffer.from(outBuf);
            workBuf = Buffer.alloc(frameBytes);
          }

          const ok = stdin.write(outBuf);
          if (!ok) {
            await waitForDrain();
          } else if ((f & 15) === 15) {
            await new Promise<void>((r) => setImmediate(r));
          }
        }
      } catch {
        // Close listener handles error reporting
      } finally {
        if (!stdin.destroyed && !stdin.writableEnded) {
          try {
            stdin.end();
          } catch {
            // Ignore
          }
        }
      }
    })();
  });
}

interface DrawItem {
  key: string;
  sprite: DecodedRgbaSprite;
  anchorX: number;
  centerY: number;
  scale: number;
  opacity: number;
  srcClipRect?: { x: number; y: number; width: number; height: number };
}

async function encodeRgbaOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  cropW: number;
  cropH: number;
  fps: number;
  totalFrames: number;
  getFrameItems: (frameIndex: number) => DrawItem[];
}): Promise<void> {
  const { jobDir, fileName, cropW, cropH, fps, totalFrames, getFrameItems } = params;
  const ffmpegBin = getFfmpegPath();

  const args = [
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${cropW}x${cropH}`,
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    "-c:v",
    "qtrle",
    "-pix_fmt",
    "argb",
    fileName,
  ];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["pipe", "ignore", "pipe"] });
    let stderrTail = "";
    proc.stderr?.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1500);
    });

    let stdinClosed = false;
    const stdin = proc.stdin;
    if (!stdin) {
      reject(new Error("Failed to open FFmpeg stdin for color emoji overlay."));
      return;
    }
    stdin.on("error", () => {
      stdinClosed = true;
    });
    stdin.on("close", () => {
      stdinClosed = true;
    });

    const waitForDrain = (): Promise<void> =>
      new Promise((res) => {
        if (stdinClosed || stdin.destroyed) {
          res();
          return;
        }
        const cleanup = () => {
          stdin.off("drain", onDone);
          stdin.off("close", onDone);
          stdin.off("error", onDone);
        };
        const onDone = () => {
          cleanup();
          res();
        };
        stdin.once("drain", onDone);
        stdin.once("close", onDone);
        stdin.once("error", onDone);
      });

    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrTail.trim() || `Color emoji overlay encode failed (${code}).`));
    });

    void (async () => {
      const frameBytes = cropW * cropH * 4;
      const emptyFrame = Buffer.alloc(frameBytes);
      let cachedSignature = "";
      let cachedBuf: Buffer = emptyFrame;

      try {
        for (let f = 0; f < totalFrames; f++) {
          if (stdinClosed || stdin.destroyed) break;
          const items = getFrameItems(f);

          let outBuf: Buffer;
          if (items.length === 0) {
            outBuf = emptyFrame;
            cachedSignature = "";
            cachedBuf = emptyFrame;
          } else {
            const sig = items
              .map(
                (it) =>
                  `${it.key}:${Math.round(it.anchorX * 2)}:${Math.round(it.centerY * 2)}:${Math.round(it.scale * 500)}:${Math.round(it.opacity * 255)}:${it.srcClipRect ? `${it.srcClipRect.x},${it.srcClipRect.y},${it.srcClipRect.width},${it.srcClipRect.height}` : ""}`
              )
              .join("|");

            if (sig === cachedSignature) {
              outBuf = cachedBuf;
            } else {
              const nextBuf = Buffer.alloc(frameBytes);
              for (const it of items) {
                blitRgbaSprite({
                  dst: nextBuf,
                  dstWidth: cropW,
                  dstHeight: cropH,
                  cropX: 0,
                  cropY: 0,
                  sprite: it.sprite,
                  anchorX: it.anchorX,
                  centerY: it.centerY,
                  scale: it.scale,
                  opacity: it.opacity,
                  srcClipRect: it.srcClipRect,
                });
              }
              cachedSignature = sig;
              cachedBuf = nextBuf;
              outBuf = nextBuf;
            }
          }

          const ok = stdin.write(outBuf);
          if (!ok) {
            await waitForDrain();
          } else if ((f & 15) === 15) {
            await new Promise<void>((r) => setImmediate(r));
          }
        }
      } catch {
        // Process close listener will report errors
      } finally {
        if (!stdin.destroyed && !stdin.writableEnded) {
          try {
            stdin.end();
          } catch {
            // Ignore
          }
        }
      }
    })();
  });
}

export async function renderLyricsColorOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  cues: LyricCue[];
  style: LyricsStyleConfig;
  sprites: ColorEmojiLyricsSprites;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
}): Promise<RenderedColorOverlayMovie | null> {
  const { jobDir, fileName, sprites, width, height, fps, offsetMs, clipDurationSec, maxDurationSec } =
    params;
  const normalizedStyle = normalizeLyricsStyleConfig(params.style);
  if (!normalizedStyle.enabled) return null;

  const fullShifted = applyOffset(
    sanitizeCues(params.cues, maxDurationSec),
    offsetMs,
    maxDurationSec
  );
  const hasTrim =
    typeof params.trimStartSec === "number" || typeof params.trimEndSec === "number";
  const rawClipped = hasTrim
    ? clipCuesToRange(
        fullShifted,
        params.trimStartSec ?? 0,
        params.trimEndSec ??
          maxDurationSec ??
          fullShifted.reduce((max, c) => Math.max(max, c.endSec), 0)
      )
    : fullShifted;
  const clippedCues =
    params.introDeadAirSec && params.introDeadAirSec > 0
      ? shiftCuesByDelay(rawClipped, params.introDeadAirSec)
      : rawClipped;

  if (clippedCues.length === 0) return null;

  const shortEdge = Math.min(width, height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, normalizedStyle.fontSizePx * scaleFactor);

  const wrappedCues = clippedCues.map((cue) => {
    const cueFont = resolveCueFontFamily(cue, normalizedStyle.fontFamily);
    const maxCharsPerLine = computeMaxCharsPerLine({
      width,
      height,
      fontSizePx: normalizedStyle.fontSizePx,
      maxWidthPct: normalizedStyle.maxWidthPct,
      bold: normalizedStyle.bold,
      fontFamily: cueFont,
    });
    const lines = wrapLyricText(cue.text, maxCharsPerLine);
    const wrappedText = lines.join("\n");
    return {
      cue: { ...cue, text: wrappedText },
      lines,
      lineCount: Math.max(1, lines.length),
      spriteKey: buildCueSpriteKey(wrappedText, cueFont, normalizedStyle.fontFamily),
    };
  });

  const activeMap = new Map<string, DecodedRgbaSprite>();
  const sungMap = new Map<string, DecodedRgbaSprite>();
  const contextMap = new Map<string, DecodedRgbaSprite>();
  for (const [text, sp] of Object.entries(sprites.activeByText)) {
    const decoded = decodeSprite(sp);
    if (decoded) activeMap.set(text, decoded);
  }
  for (const [text, sp] of Object.entries(sprites.sungByText ?? {})) {
    const decoded = decodeSprite(sp);
    if (decoded) sungMap.set(text, decoded);
  }
  for (const [text, sp] of Object.entries(sprites.contextByText)) {
    const decoded = decodeSprite(sp);
    if (decoded) contextMap.set(text, decoded);
  }
  if (activeMap.size === 0) return null;

  const lookupCueSprite = (
    map: Map<string, DecodedRgbaSprite>,
    cueIdx: number,
    fallbackText: string
  ): DecodedRgbaSprite | undefined => {
    const entry = cueIdx >= 0 && cueIdx < wrappedCues.length ? wrappedCues[cueIdx] : undefined;
    if (entry) {
      return map.get(entry.spriteKey) ?? map.get(entry.cue.text);
    }
    return map.get(fallbackText);
  };

  const karaokeEnabled = Boolean(normalizedStyle.karaokeEnabled) && sungMap.size > 0;
  const karaokeMode = normalizedStyle.karaokeMode ?? "wipe";
  const karaokeUnit = normalizedStyle.karaokeUnit ?? "syllable";
  const karaokeLeadInMs = normalizedStyle.karaokeLeadInMs ?? 0;
  const isVideokeTwoLine = normalizedStyle.displayMode === "videoke-2line";

  const karaokeLinesByCue = karaokeEnabled
    ? wrappedCues.map((w) =>
        buildKaraokeLinesForCue({
          cue: w.cue,
          wrappedLines: w.lines,
          unit: karaokeUnit,
          leadInMs: karaokeLeadInMs,
        })
      )
    : [];

  const anchorX = getAlignedAnchorX(
    width,
    normalizedStyle.x,
    normalizedStyle.maxWidthPct,
    normalizedStyle.align
  );
  const centerY = normalizedStyle.y * height;

  const scrollTracks =
    !isVideokeTwoLine && normalizedStyle.transitionEffect === "scroll"
      ? buildScrollSlotTracks(
          buildLyricWindows(wrappedCues.map((w) => w.cue)),
          normalizedStyle.displayMode,
          normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280,
          normalizedStyle.inactiveOpacity ?? 0.42,
          wrappedCues.map((w) => w.lineCount)
        )
      : [];

  const videokeTracks = isVideokeTwoLine
    ? buildVideokeTwoLineTracks(
        wrappedCues,
        normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 240
      )
    : [];

  // Compute tight bounding box across all sprite placements
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  const expandFor = (sp: DecodedRgbaSprite, cy: number, sc: number) => {
    const l = anchorX - sp.anchorOffsetX * sc;
    const t = cy - sp.anchorOffsetY * sc;
    minX = Math.min(minX, l);
    minY = Math.min(minY, t);
    maxX = Math.max(maxX, l + sp.width * sc);
    maxY = Math.max(maxY, t + sp.height * sc);
  };

  if (isVideokeTwoLine) {
    for (const tr of videokeTracks) {
      const sp = lookupCueSprite(activeMap, tr.cueIndex, tr.text);
      if (sp) expandFor(sp, centerY + tr.yUnits * activeFontSize, 1);
    }
  } else if (normalizedStyle.transitionEffect === "scroll") {
    for (const tr of scrollTracks) {
      const sp =
        tr.role === "active"
          ? lookupCueSprite(activeMap, tr.cueIndex, tr.text)
          : lookupCueSprite(contextMap, tr.cueIndex, tr.text) ??
            lookupCueSprite(activeMap, tr.cueIndex, tr.text);
      if (!sp) continue;
      expandFor(sp, centerY + tr.fromYUnits * activeFontSize, tr.fromScale);
      expandFor(sp, centerY + tr.toYUnits * activeFontSize, tr.toScale);
    }
  } else {
    const showPrev = normalizedStyle.displayMode === "three-line";
    const showNext =
      normalizedStyle.displayMode === "current-next" ||
      normalizedStyle.displayMode === "three-line";
    for (let i = 0; i < wrappedCues.length; i++) {
      const curr = wrappedCues[i];
      const sp = lookupCueSprite(activeMap, i, curr.cue.text);
      if (sp) expandFor(sp, centerY, 1);
      if (showPrev && i > 0) {
        const prev = wrappedCues[i - 1];
        const psp =
          lookupCueSprite(contextMap, i - 1, prev.cue.text) ??
          lookupCueSprite(activeMap, i - 1, prev.cue.text);
        if (psp) {
          const offset =
            computePrevCenterOffsetUnits(curr.lineCount, prev.lineCount) * activeFontSize;
          expandFor(psp, centerY + offset, INACTIVE_SCALE);
        }
      }
      if (showNext && i < wrappedCues.length - 1) {
        const next = wrappedCues[i + 1];
        const nsp =
          lookupCueSprite(contextMap, i + 1, next.cue.text) ??
          lookupCueSprite(activeMap, i + 1, next.cue.text);
        if (nsp) {
          const offset =
            computeNextCenterOffsetUnits(curr.lineCount, next.lineCount) * activeFontSize;
          expandFor(nsp, centerY + offset, INACTIVE_SCALE);
        }
      }
    }
  }

  if (minX >= maxX || minY >= maxY) return null;

  const crop = clampCropRect(minX - 4, minY - 4, maxX + 4, maxY + 4, width, height);
  const totalFrames = Math.max(1, Math.ceil(clipDurationSec * fps) + 1);
  const transitionMs = normalizedStyle.transitionMs ?? normalizedStyle.fadeMs ?? 280;

  const pushKaraokeSungItems = (
    items: DrawItem[],
    keyPrefix: string,
    cueIdx: number,
    text: string,
    t: number,
    ax: number,
    cy: number,
    scale: number,
    opacity: number
  ) => {
    if (!karaokeEnabled || cueIdx < 0 || cueIdx >= karaokeLinesByCue.length) return;
    const sungSp = lookupCueSprite(sungMap, cueIdx, text);
    if (!sungSp || !sungSp.lineRects || sungSp.lineRects.length === 0) return;

    const evalLines = evaluateKaraokeCueAtTime(karaokeLinesByCue[cueIdx], t, karaokeMode);
    for (let li = 0; li < evalLines.length; li++) {
      const rect = sungSp.lineRects[li];
      const frac = evalLines[li].sweepFraction;
      if (!rect || frac <= 0.002) continue;
      const clipW = Math.max(1, Math.round(rect.width * Math.min(1, frac)));
      items.push({
        key: `${keyPrefix}_k${li}`,
        sprite: sungSp,
        anchorX: ax,
        centerY: cy,
        scale,
        opacity,
        srcClipRect: { x: rect.x, y: rect.y, width: clipW, height: rect.height },
      });
    }
  };

  await encodeRgbaOverlayMovie({
    jobDir,
    fileName,
    cropW: crop.width,
    cropH: crop.height,
    fps,
    totalFrames,
    getFrameItems: (frameIndex) => {
      const t = frameIndex / fps;
      const items: DrawItem[] = [];

      if (isVideokeTwoLine) {
        const waitingOp = Math.max(0.55, normalizedStyle.inactiveOpacity ?? 0.85);
        const slots = evaluateVideokeTracksAtTime(videokeTracks, t, waitingOp);
        for (const slot of slots) {
          const sp = lookupCueSprite(activeMap, slot.cueIndex, slot.text);
          if (!sp || slot.opacity <= 0.002) continue;
          const ax = anchorX - crop.x;
          const cy = centerY + slot.yUnits * activeFontSize - crop.y;
          items.push({
            key: `vk:${slot.key}`,
            sprite: sp,
            anchorX: ax,
            centerY: cy,
            scale: 1,
            opacity: slot.opacity,
          });
          pushKaraokeSungItems(items, `vk:${slot.key}`, slot.cueIndex, slot.text, t, ax, cy, 1, slot.opacity);
        }
        return items;
      }

      if (normalizedStyle.transitionEffect === "scroll") {
        const slots = evaluateScrollTracksAtTime(scrollTracks, t);
        for (const slot of slots) {
          const isActive = slot.role === "active";
          const sprite = isActive
            ? lookupCueSprite(activeMap, slot.cueIndex, slot.text)
            : lookupCueSprite(contextMap, slot.cueIndex, slot.text) ??
              lookupCueSprite(activeMap, slot.cueIndex, slot.text);
          if (!sprite || slot.opacity <= 0.002) continue;
          const ax = anchorX - crop.x;
          const cy = centerY + slot.yUnits * activeFontSize - crop.y;
          items.push({
            key: `${isActive ? "a" : "c"}:${slot.key}`,
            sprite,
            anchorX: ax,
            centerY: cy,
            scale: slot.scale,
            opacity: slot.opacity,
          });
          if (isActive && slot.cueIndex >= 0) {
            pushKaraokeSungItems(items, `a:${slot.key}`, slot.cueIndex, slot.text, t, ax, cy, slot.scale, slot.opacity);
          }
        }
        return items;
      }

      const activeIdx = findActiveCueIndex(clippedCues, t);
      if (activeIdx === -1) return items;

      let fadeAlpha = 1;
      if (normalizedStyle.transitionEffect === "fade" && transitionMs > 0) {
        const cue = clippedCues[activeIdx];
        const fadeSec = transitionMs / 1000;
        const sinceStart = t - cue.startSec;
        const untilEnd = cue.endSec - t;
        if (sinceStart < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, sinceStart / fadeSec));
        if (untilEnd < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, untilEnd / fadeSec));
      }
      if (fadeAlpha <= 0.002) return items;

      const curr = wrappedCues[activeIdx];
      const inactiveOp = (normalizedStyle.inactiveOpacity ?? 0.42) * fadeAlpha;
      const showPrev = normalizedStyle.displayMode === "three-line" && activeIdx > 0;
      const showNext =
        (normalizedStyle.displayMode === "current-next" ||
          normalizedStyle.displayMode === "three-line") &&
        activeIdx < wrappedCues.length - 1;

      if (showPrev) {
        const prev = wrappedCues[activeIdx - 1];
        const sp =
          lookupCueSprite(contextMap, activeIdx - 1, prev.cue.text) ??
          lookupCueSprite(activeMap, activeIdx - 1, prev.cue.text);
        if (sp) {
          const offset =
            computePrevCenterOffsetUnits(curr.lineCount, prev.lineCount) * activeFontSize;
          items.push({
            key: `p:${activeIdx - 1}`,
            sprite: sp,
            anchorX: anchorX - crop.x,
            centerY: centerY + offset - crop.y,
            scale: INACTIVE_SCALE,
            opacity: inactiveOp,
          });
        }
      }

      const activeSprite = lookupCueSprite(activeMap, activeIdx, curr.cue.text);
      if (activeSprite) {
        const ax = anchorX - crop.x;
        const cy = centerY - crop.y;
        items.push({
          key: `a:${activeIdx}`,
          sprite: activeSprite,
          anchorX: ax,
          centerY: cy,
          scale: 1,
          opacity: fadeAlpha,
        });
        pushKaraokeSungItems(items, `a:${activeIdx}`, activeIdx, curr.cue.text, t, ax, cy, 1, fadeAlpha);
      }

      if (showNext) {
        const next = wrappedCues[activeIdx + 1];
        const sp =
          lookupCueSprite(contextMap, activeIdx + 1, next.cue.text) ??
          lookupCueSprite(activeMap, activeIdx + 1, next.cue.text);
        if (sp) {
          const offset =
            computeNextCenterOffsetUnits(curr.lineCount, next.lineCount) * activeFontSize;
          items.push({
            key: `n:${activeIdx + 1}`,
            sprite: sp,
            anchorX: anchorX - crop.x,
            centerY: centerY + offset - crop.y,
            scale: INACTIVE_SCALE,
            opacity: inactiveOp,
          });
        }
      }

      return items;
    },
  });

  return {
    fileName,
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    startSec: 0,
    endSec: clipDurationSec,
  };
}

async function renderCardColorOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  config: CardVisualStyleConfig & {
    enabled: boolean;
    transitionEffect: TitleCardConfig["transitionEffect"];
  };
  text: TitleCardText;
  timing: ResolvedCardTimingBase;
  sprites: ColorEmojiCardSprites;
  width: number;
  height: number;
  fps: number;
}): Promise<RenderedColorOverlayMovie | null> {
  const { jobDir, fileName, config, text, timing, sprites, width, height, fps } = params;
  if (!config.enabled || !timing.shouldRender) return null;

  const titleSprite = decodeSprite(sprites.title);
  const subSprite = decodeSprite(sprites.subtext);
  if (!titleSprite && !subSprite) return null;

  const layout = computeTitleCardLayout({ text, config, width, height });
  const anchorX = getAlignedAnchorX(width, config.x, config.maxWidthPct, config.align);
  const baseY = config.y * height;

  const windowDur = Math.max(1 / fps, timing.endSec - timing.startSec);
  const totalFrames = Math.max(1, Math.ceil(windowDur * fps) + 1);

  // Sample card bounds over its active window (captures slide/zoom excursions)
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  const expand = (sp: DecodedRgbaSprite, cy: number, sc: number) => {
    const l = anchorX - sp.anchorOffsetX * sc;
    const t = cy - sp.anchorOffsetY * sc;
    minX = Math.min(minX, l);
    minY = Math.min(minY, t);
    maxX = Math.max(maxX, l + sp.width * sc);
    maxY = Math.max(maxY, t + sp.height * sc);
  };

  for (let f = 0; f < totalFrames; f++) {
    const t = Math.min(timing.endSec, timing.startSec + f / fps);
    const ev = evaluateTitleCardAtTime({
      timing,
      config,
      playbackSec: t,
      titleFontSizePx: layout.titleFontSize,
    });
    if (!ev.visible) continue;
    const cyBase = baseY + ev.translateYPx;
    if (titleSprite) expand(titleSprite, cyBase + layout.titleCenterOffsetPx * ev.scale, ev.scale);
    if (subSprite) expand(subSprite, cyBase + layout.subtextCenterOffsetPx * ev.scale, ev.scale);
  }

  if (minX >= maxX || minY >= maxY) return null;

  const crop = clampCropRect(minX - 4, minY - 4, maxX + 4, maxY + 4, width, height);

  await encodeRgbaOverlayMovie({
    jobDir,
    fileName,
    cropW: crop.width,
    cropH: crop.height,
    fps,
    totalFrames,
    getFrameItems: (frameIndex) => {
      const t = Math.min(timing.endSec, timing.startSec + frameIndex / fps);
      const ev = evaluateTitleCardAtTime({
        timing,
        config,
        playbackSec: t,
        titleFontSizePx: layout.titleFontSize,
      });
      if (!ev.visible || ev.opacity <= 0.002) return [];

      const items: DrawItem[] = [];
      const cyBase = baseY + ev.translateYPx - crop.y;
      if (titleSprite) {
        items.push({
          key: "title",
          sprite: titleSprite,
          anchorX: anchorX - crop.x,
          centerY: cyBase + layout.titleCenterOffsetPx * ev.scale,
          scale: ev.scale,
          opacity: ev.opacity,
        });
      }
      if (subSprite) {
        items.push({
          key: "sub",
          sprite: subSprite,
          anchorX: anchorX - crop.x,
          centerY: cyBase + layout.subtextCenterOffsetPx * ev.scale,
          scale: ev.scale,
          opacity: ev.opacity,
        });
      }
      return items;
    },
  });

  return {
    fileName,
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    startSec: timing.startSec,
    endSec: timing.endSec,
  };
}

function resolveClipCues(opts: {
  cues: LyricCue[];
  offsetMs: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
}): LyricCue[] {
  const fullShifted = applyOffset(
    sanitizeCues(opts.cues, opts.maxDurationSec),
    opts.offsetMs,
    opts.maxDurationSec
  );
  const hasTrim =
    typeof opts.trimStartSec === "number" || typeof opts.trimEndSec === "number";
  const clipped = hasTrim
    ? clipCuesToRange(
        fullShifted,
        opts.trimStartSec ?? 0,
        opts.trimEndSec ??
          opts.maxDurationSec ??
          fullShifted.reduce((max, c) => Math.max(max, c.endSec), 0)
      )
    : fullShifted;
  return opts.introDeadAirSec && opts.introDeadAirSec > 0
    ? shiftCuesByDelay(clipped, opts.introDeadAirSec)
    : clipped;
}

export async function renderTitleCardColorOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  config: TitleCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  sprites: ColorEmojiCardSprites;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
}): Promise<RenderedColorOverlayMovie | null> {
  const normalizedConfig = normalizeTitleCardConfig(params.config);
  const normalizedText = normalizeTitleCardText(params.text);
  const clipCues = resolveClipCues(params);
  const timing = resolveTitleCardTiming({
    config: normalizedConfig,
    text: normalizedText,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: params.clipDurationSec,
    lyricsEnabled: params.lyricsEnabled,
  });

  return renderCardColorOverlayMovie({
    jobDir: params.jobDir,
    fileName: params.fileName,
    config: normalizedConfig,
    text: normalizedText,
    timing,
    sprites: params.sprites,
    width: params.width,
    height: params.height,
    fps: params.fps,
  });
}

export async function renderEndCardColorOverlayMovie(params: {
  jobDir: string;
  fileName: string;
  config: EndCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  sprites: ColorEmojiCardSprites;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  clipDurationSec: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
}): Promise<RenderedColorOverlayMovie | null> {
  const normalizedConfig = normalizeEndCardConfig(params.config);
  const normalizedText = normalizeTitleCardText(params.text);
  const clipCues = resolveClipCues(params);
  const timing = resolveEndCardTiming({
    config: normalizedConfig,
    text: normalizedText,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: params.clipDurationSec,
    lyricsEnabled: params.lyricsEnabled,
  });

  return renderCardColorOverlayMovie({
    jobDir: params.jobDir,
    fileName: params.fileName,
    config: normalizedConfig,
    text: normalizedText,
    timing,
    sprites: params.sprites,
    width: params.width,
    height: params.height,
    fps: params.fps,
  });
}
