import type { ParticlesConfig } from "../shared/types";
import { computeHeatWarpOffset } from "../shared/particleEngine";
import {
  createParticleRenderScratch,
  renderParticlesToRgba,
  type ParticleRenderScratch,
} from "../shared/particleRenderer";

export interface ParticleCanvasSurface {
  width: number;
  height: number;
  imageData: ImageData;
  scratch: ParticleRenderScratch;
}

export function ensureParticleCanvasSurface(
  ctx: CanvasRenderingContext2D,
  prev: ParticleCanvasSurface | null,
  width: number,
  height: number
): ParticleCanvasSurface {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  if (prev && prev.width === safeW && prev.height === safeH) {
    return prev;
  }
  return {
    width: safeW,
    height: safeH,
    imageData: ctx.createImageData(safeW, safeH),
    scratch: prev?.scratch ?? createParticleRenderScratch(),
  };
}

/**
 * Renders the deterministic particle layer onto a 2D canvas using the exact same
 * pure-TS RGBA rasterizer used by Desktop FFmpeg MP4 export.
 */
export function drawParticlesToCanvas(params: {
  ctx: CanvasRenderingContext2D;
  surface: ParticleCanvasSurface;
  config: ParticlesConfig;
  timeSec: number;
  audioEnergy?: number;
}): void {
  const { ctx, surface, config, timeSec, audioEnergy = 0 } = params;
  renderParticlesToRgba(
    surface.imageData.data,
    surface.width,
    surface.height,
    config,
    timeSec,
    audioEnergy,
    surface.scratch
  );
  ctx.putImageData(surface.imageData, 0, 0);
}

export interface HeatWarpScratch {
  width: number;
  height: number;
  srcCanvas: HTMLCanvasElement;
  dstCanvas: HTMLCanvasElement;
  srcImageData: ImageData;
  dstImageData: ImageData;
}

export function ensureHeatWarpScratch(
  prev: HeatWarpScratch | null,
  width: number,
  height: number
): HeatWarpScratch | null {
  const safeW = Math.max(2, Math.round(width));
  const safeH = Math.max(2, Math.round(height));
  if (prev && prev.width === safeW && prev.height === safeH) {
    return prev;
  }
  const srcCanvas = prev?.srcCanvas ?? document.createElement("canvas");
  const dstCanvas = prev?.dstCanvas ?? document.createElement("canvas");
  srcCanvas.width = safeW;
  srcCanvas.height = safeH;
  dstCanvas.width = safeW;
  dstCanvas.height = safeH;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const dstCtx = dstCanvas.getContext("2d");
  if (!srcCtx || !dstCtx) return null;
  return {
    width: safeW,
    height: safeH,
    srcCanvas,
    dstCanvas,
    srcImageData: srcCtx.createImageData(safeW, safeH),
    dstImageData: dstCtx.createImageData(safeW, safeH),
  };
}

/**
 * Applies the deterministic 4-second periodic Super Heat background displacement field
 * onto `targetCtx` from a pre-rendered static `sourceCanvas`, using fast bilinear sampling
 * on a pooled work buffer (matching FFmpeg's `displace=edge=clamp` behavior).
 */
export function drawHeatWarpedBackgroundToCanvas(params: {
  targetCtx: CanvasRenderingContext2D;
  sourceCanvas: HTMLCanvasElement;
  targetWidth: number;
  targetHeight: number;
  timeSec: number;
  seed: number;
  strength: number;
  scratch: HeatWarpScratch | null;
  maxWorkLongEdge?: number;
}): HeatWarpScratch | null {
  const {
    targetCtx,
    sourceCanvas,
    targetWidth,
    targetHeight,
    timeSec,
    seed,
    strength,
    maxWorkLongEdge = 960,
  } = params;

  if (strength <= 0.001 || targetWidth <= 0 || targetHeight <= 0) {
    targetCtx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);
    return params.scratch;
  }

  const longEdge = Math.max(targetWidth, targetHeight);
  const scale = longEdge > maxWorkLongEdge ? maxWorkLongEdge / longEdge : 1;
  const workW = Math.max(16, Math.round(targetWidth * scale));
  const workH = Math.max(16, Math.round(targetHeight * scale));

  const scratch = ensureHeatWarpScratch(params.scratch, workW, workH);
  if (!scratch) {
    targetCtx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);
    return null;
  }

  const srcCtx = scratch.srcCanvas.getContext("2d", { willReadFrequently: true });
  const dstCtx = scratch.dstCanvas.getContext("2d");
  if (!srcCtx || !dstCtx) {
    targetCtx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);
    return scratch;
  }

  srcCtx.drawImage(sourceCanvas, 0, 0, workW, workH);
  const srcData = srcCtx.getImageData(0, 0, workW, workH).data;
  const dstData = scratch.dstImageData.data;

  const maxX = workW - 1;
  const maxY = workH - 1;

  for (let y = 0; y < workH; y++) {
    const normY = (y + 0.5) / workH;
    const rowOut = y * workW * 4;
    for (let x = 0; x < workW; x++) {
      const normX = (x + 0.5) / workW;
      const { dxNorm, dyNorm } = computeHeatWarpOffset(normX, normY, timeSec, seed, strength);

      // Sample displaced source coordinates with edge clamping
      let sx = x + dxNorm * workW;
      let sy = y + dyNorm * workH;
      if (sx < 0) sx = 0;
      else if (sx > maxX) sx = maxX;
      if (sy < 0) sy = 0;
      else if (sy > maxY) sy = maxY;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < maxX ? x0 + 1 : maxX;
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const fx = sx - x0;
      const fy = sy - y0;
      const invFx = 1 - fx;
      const invFy = 1 - fy;

      const w00 = invFx * invFy;
      const w10 = fx * invFy;
      const w01 = invFx * fy;
      const w11 = fx * fy;

      const i00 = (y0 * workW + x0) * 4;
      const i10 = (y0 * workW + x1) * 4;
      const i01 = (y1 * workW + x0) * 4;
      const i11 = (y1 * workW + x1) * 4;
      const outOff = rowOut + x * 4;

      dstData[outOff] =
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      dstData[outOff + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      dstData[outOff + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      dstData[outOff + 3] = 255;
    }
  }

  dstCtx.putImageData(scratch.dstImageData, 0, 0);
  targetCtx.save();
  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = "high";
  targetCtx.drawImage(scratch.dstCanvas, 0, 0, targetWidth, targetHeight);
  targetCtx.restore();

  return scratch;
}
