import { useEffect, useRef, useState } from "react";
import { resamplePeaksForViewport } from "../shared/waveform";

export interface WaveformCanvasProps {
  peaks: readonly number[] | null;
  isLoading?: boolean;
  variant: "seek" | "trim";
  /** Normalized visible window start in [0, 1] (default 0) */
  viewStartRatio?: number;
  /** Normalized visible window end in [0, 1] (default 1) */
  viewEndRatio?: number;
  /** Normalized playhead position in [0, 1] (used in "seek" variant) */
  playheadRatio?: number;
  /** Normalized trim range in [0, 1] */
  trimStartRatio?: number;
  trimEndRatio?: number;
  isTrimmed?: boolean;
  /** Optional bottom padding in CSS pixels (e.g. to clear the lyric cue strip) */
  bottomPaddingPx?: number;
  className?: string;
}

const COLOR_SEEK_PLAYED = "#3771C8";
const COLOR_SEEK_UNPLAYED = "#545968";
const COLOR_TRIM_ACTIVE = "#FF6600";
const COLOR_TRIM_FULL = "#3771C8";
const COLOR_TRIM_OUTSIDE = "#414654";
const COLOR_MIDLINE = "rgba(255, 255, 255, 0.07)";

export function WaveformCanvas({
  peaks,
  isLoading = false,
  variant,
  viewStartRatio = 0,
  viewEndRatio = 1,
  playheadRatio = 0,
  trimStartRatio = 0,
  trimEndRatio = 1,
  isTrimmed = false,
  bottomPaddingPx = 0,
  className = "",
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      setSize((prev) => {
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        return prev.width === w && prev.height === h ? prev : { width: w, height: h };
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelW = Math.max(1, Math.round(size.width * dpr));
    const pixelH = Math.max(1, Math.round(size.height * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    ctx.clearRect(0, 0, pixelW, pixelH);

    const usableHeightCss = Math.max(8, size.height - bottomPaddingPx);
    const midY = Math.round((usableHeightCss / 2) * dpr);

    // Subtle horizontal centerline
    ctx.fillStyle = COLOR_MIDLINE;
    ctx.fillRect(0, midY, pixelW, Math.max(1, Math.round(dpr * 0.75)));

    if (!peaks || peaks.length === 0) {
      if (isLoading) {
        // Subtle muted placeholder dots while decoding
        const stepCss = 6;
        const count = Math.max(1, Math.floor(size.width / stepCss));
        ctx.fillStyle = "rgba(84, 89, 104, 0.45)";
        const barW = Math.max(1, Math.round(2 * dpr));
        const dotH = Math.max(2, Math.round(2 * dpr));
        for (let i = 0; i < count; i++) {
          const x = Math.round((i * stepCss + 2) * dpr);
          ctx.fillRect(x, midY - Math.floor(dotH / 2), barW, dotH);
        }
      }
      return;
    }

    // Tight mirrored vertical bars matching the reference aesthetic (2px bar + 1px gap)
    const barCssWidth = 2;
    const gapCssWidth = 1;
    const strideCss = barCssWidth + gapCssWidth;
    const barCount = Math.max(1, Math.floor(size.width / strideCss));

    const sampled = resamplePeaksForViewport(peaks, viewStartRatio, viewEndRatio, barCount);
    const span = Math.max(1e-6, viewEndRatio - viewStartRatio);
    const maxHalfHeightPx = Math.max(2, (usableHeightCss * 0.45) * dpr);
    const minHalfHeightPx = Math.max(1, Math.round(0.8 * dpr));
    const barW = Math.max(1, Math.round(barCssWidth * dpr));

    // Center the bar grid horizontally so left/right edges feel balanced
    const totalBarsCssW = barCount * strideCss - gapCssWidth;
    const offsetCssX = Math.max(0, (size.width - totalBarsCssW) / 2);

    for (let i = 0; i < barCount; i++) {
      const amp = sampled[i];
      const barCenterRatio = viewStartRatio + ((i + 0.5) / barCount) * span;

      let fillColor: string;
      let alpha = 1;

      if (variant === "seek") {
        const isPlayed = barCenterRatio <= playheadRatio;
        fillColor = isPlayed ? COLOR_SEEK_PLAYED : COLOR_SEEK_UNPLAYED;
        if (isTrimmed && (barCenterRatio < trimStartRatio || barCenterRatio > trimEndRatio)) {
          alpha = 0.35;
        }
      } else {
        const insideTrim =
          barCenterRatio >= trimStartRatio && barCenterRatio <= trimEndRatio;
        if (insideTrim) {
          fillColor = isTrimmed ? COLOR_TRIM_ACTIVE : COLOR_TRIM_FULL;
          alpha = 0.92;
        } else {
          fillColor = COLOR_TRIM_OUTSIDE;
          alpha = 0.48;
        }
      }

      const halfH = Math.max(minHalfHeightPx, Math.round(amp * maxHalfHeightPx));
      const x = Math.round((offsetCssX + i * strideCss) * dpr);
      const y = midY - halfH;
      const totalH = Math.max(2, halfH * 2);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = fillColor;
      ctx.fillRect(x, y, barW, totalH);
    }

    ctx.globalAlpha = 1;
  }, [
    peaks,
    isLoading,
    variant,
    viewStartRatio,
    viewEndRatio,
    playheadRatio,
    trimStartRatio,
    trimEndRatio,
    isTrimmed,
    bottomPaddingPx,
    size.width,
    size.height,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
}
