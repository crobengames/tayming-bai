import type { VisualizerConfig, VisualizerDetailMode, VisualizerStyle } from "../shared/types";
import type { VisualizerFrame } from "../shared/visualizerEngine";
import { getRadialRingBounds, renderVisualizerMask } from "../shared/visualizerRenderer";

export function buildVisualizerFillStyle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  visualizer: Pick<
    VisualizerConfig,
    "style" | "color" | "colorMode" | "gradientColors" | "gradientDirection"
  >
): string | CanvasGradient {
  if (visualizer.colorMode !== "gradient" || visualizer.gradientColors.length < 2) {
    return visualizer.color || "#ff6600";
  }

  let grad: CanvasGradient;
  if (visualizer.style === "radial") {
    const { cx, cy, maxR } = getRadialRingBounds(w, h);
    grad =
      visualizer.gradientDirection === "vertical"
        ? ctx.createLinearGradient(0, cy - maxR, 0, cy + maxR)
        : ctx.createLinearGradient(cx - maxR, 0, cx + maxR, 0);
  } else {
    grad =
      visualizer.gradientDirection === "vertical"
        ? ctx.createLinearGradient(0, 0, 0, h)
        : ctx.createLinearGradient(0, 0, w, 0);
  }

  const stops = visualizer.gradientColors.slice(0, 8);
  const last = stops.length - 1;
  for (let i = 0; i < stops.length; i++) {
    grad.addColorStop(i / last, stops[i]);
  }
  return grad;
}

export interface VisualizerMaskSurface {
  width: number;
  height: number;
  mask: Uint8Array;
  imageData: ImageData;
}

/**
 * Allocates or reuses a matched mask + white-RGB ImageData pair so 60fps preview rendering
 * avoids per-frame allocations while using the exact same mask rasterizer as FFmpeg export.
 */
export function ensureVisualizerMaskSurface(
  ctx: CanvasRenderingContext2D,
  prev: VisualizerMaskSurface | null,
  width: number,
  height: number
): VisualizerMaskSurface {
  if (prev && prev.width === width && prev.height === height) {
    return prev;
  }
  const mask = new Uint8Array(width * height);
  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = 0;
  }
  return { width, height, mask, imageData };
}

/**
 * Renders the unified visualizer grayscale mask onto a 2D canvas and tints it via GPU
 * `source-in` compositing with the solid color or gradient fill — matching FFmpeg's
 * `[vizfill][vizmask]alphamerge` pipeline pixel for pixel.
 */
export function drawVisualizerMaskToCanvas(params: {
  ctx: CanvasRenderingContext2D;
  surface: VisualizerMaskSurface;
  style: VisualizerStyle;
  detailMode?: VisualizerDetailMode;
  fillStyle: string | CanvasGradient;
  frame: VisualizerFrame;
}): void {
  const { ctx, surface, style, detailMode = "smooth", fillStyle, frame } = params;
  const { width, height, mask, imageData } = surface;

  renderVisualizerMask(mask, width, height, style, frame, detailMode);

  const rgba = imageData.data;
  const totalPixels = width * height;
  for (let i = 0; i < totalPixels; i++) {
    rgba[(i << 2) + 3] = mask[i];
  }

  ctx.globalCompositeOperation = "source-over";
  ctx.putImageData(imageData, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = fillStyle;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
}
