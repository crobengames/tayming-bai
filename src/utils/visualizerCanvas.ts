import type { VisualizerConfig } from "../shared/types";

export const VIZ_BAR_COUNT = 48;
export const VIZ_WAVE_COLS = 64;
export const VIZ_LINE_PTS = 96;

/**
 * Precomputes log-like frequency bin indices for the bars visualizer so the 60fps
 * render loop never calls Math.pow() 48 times per frame.
 */
export function createBarsBinLut(barCount: number, binCount: number): Uint16Array {
  const lut = new Uint16Array(barCount);
  if (binCount <= 0 || barCount <= 0) return lut;
  const denom = Math.max(1, barCount - 1);
  const maxBin = binCount - 1;
  const usableBins = binCount * 0.65;
  for (let i = 0; i < barCount; i++) {
    const frac = i / denom;
    lut[i] = Math.min(maxBin, Math.floor(Math.pow(frac, 1.75) * usableBins));
  }
  return lut;
}

export function buildVisualizerFillStyle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  visualizer: Pick<VisualizerConfig, "color" | "colorMode" | "gradientColors" | "gradientDirection">
): string | CanvasGradient {
  if (visualizer.colorMode !== "gradient" || visualizer.gradientColors.length < 2) {
    return visualizer.color || "#ff6600";
  }
  const grad =
    visualizer.gradientDirection === "vertical"
      ? ctx.createLinearGradient(0, 0, 0, h)
      : ctx.createLinearGradient(0, 0, w, 0);
  const stops = visualizer.gradientColors.slice(0, 8);
  const last = stops.length - 1;
  for (let i = 0; i < stops.length; i++) {
    grad.addColorStop(i / last, stops[i]);
  }
  return grad;
}

export interface DrawVisualizerFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  style: VisualizerConfig["style"];
  fillStyle: string | CanvasGradient;
  isPlaying: boolean;
  analyserNode: AnalyserNode | null;
  freqBuf: Uint8Array<ArrayBuffer> | null;
  timeBuf: Uint8Array<ArrayBuffer> | null;
  barsBinLut: Uint16Array | null;
}

export function drawVisualizerFrame({
  ctx,
  width: w,
  height: h,
  dpr,
  style,
  fillStyle,
  isPlaying,
  analyserNode,
  freqBuf,
  timeBuf,
  barsBinLut,
}: DrawVisualizerFrameParams): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = fillStyle;
  ctx.strokeStyle = fillStyle;

  const hasLiveSignal = Boolean(isPlaying && analyserNode && freqBuf && timeBuf);

  if (style === "bars") {
    const barCount = VIZ_BAR_COUNT;
    const gap = Math.max(1 * dpr, (w / barCount) * 0.28);
    const barWidth = Math.max(1.5 * dpr, (w - gap * (barCount - 1)) / barCount);

    if (hasLiveSignal && analyserNode && freqBuf) {
      analyserNode.getByteFrequencyData(freqBuf);
    }

    for (let i = 0; i < barCount; i++) {
      let norm = 0.14;
      if (hasLiveSignal && freqBuf && barsBinLut) {
        norm = Math.max(0.06, Math.sqrt(freqBuf[barsBinLut[i]] / 255));
      } else {
        norm = 0.18 + 0.55 * Math.abs(Math.sin(i * 0.34 + 0.8) * Math.cos(i * 0.13));
      }

      const barH = Math.max(2 * dpr, norm * h * 0.92);
      const x = i * (barWidth + gap);
      const y = h - barH;
      ctx.fillRect(x, y, barWidth, barH);
    }
    return;
  }

  if (style === "wave") {
    const cols = VIZ_WAVE_COLS;
    const stepW = w / cols;
    if (hasLiveSignal && analyserNode && timeBuf) {
      analyserNode.getByteTimeDomainData(timeBuf);
    }
    const midY = h / 2;
    const rectW = Math.max(1, stepW * 0.7);
    const xPad = stepW * 0.15;
    for (let i = 0; i < cols; i++) {
      let amp = 0.2;
      if (hasLiveSignal && timeBuf) {
        const idx = Math.min(timeBuf.length - 1, Math.floor((i / cols) * timeBuf.length));
        amp = Math.min(1, Math.abs(timeBuf[idx] - 128) / 96);
      } else {
        amp = 0.16 + 0.52 * Math.abs(Math.sin(i * 0.28) * Math.cos(i * 0.11));
      }
      const barH = Math.max(2 * dpr, amp * h * 0.92);
      ctx.fillRect(i * stepW + xPad, midY - barH / 2, rectW, barH);
    }
    return;
  }

  // Smooth line
  if (hasLiveSignal && analyserNode && timeBuf) {
    analyserNode.getByteTimeDomainData(timeBuf);
  }
  const pts = VIZ_LINE_PTS;
  const lastPt = pts - 1;
  ctx.lineWidth = Math.max(1.5 * dpr, h * 0.045);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < pts; i++) {
    const x = (i / lastPt) * w;
    let normY = 0;
    if (hasLiveSignal && timeBuf) {
      const idx = Math.min(timeBuf.length - 1, Math.floor((i / pts) * timeBuf.length));
      normY = (timeBuf[idx] - 128) / 128;
    } else {
      normY = 0.45 * Math.sin(i * 0.25) * Math.sin((i / pts) * Math.PI);
    }
    const y = h / 2 + normY * (h * 0.42);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}
