import { memo, useEffect, useMemo, useRef, useState } from "react";
import { resamplePeaksForViewport } from "../shared/waveform";
import type { PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";

interface WaveformCanvasProps {
  peaks: readonly number[] | null;
  isLoading?: boolean;
  variant: "seek" | "trim";
  /** Normalized visible window start in [0, 1] (default 0) */
  viewStartRatio?: number;
  /** Normalized visible window end in [0, 1] (default 1) */
  viewEndRatio?: number;
  /** Normalized playhead position in [0, 1] (used in "seek" variant when playbackStore is not provided) */
  playheadRatio?: number;
  /** Optional external playback store for zero-re-render 60fps playhead compositing */
  playbackStore?: PlaybackTimeStore;
  /** Total audio duration in seconds (required when playbackStore is provided) */
  duration?: number;
  /** Optional override timestamp while user is actively scrubbing */
  overrideTimeSec?: number | null;
  /** Normalized trim range in [0, 1] */
  trimStartRatio?: number;
  trimEndRatio?: number;
  isTrimmed?: boolean;
  /** Optional bottom padding in CSS pixels (e.g. to clear the lyric cue strip) */
  bottomPaddingPx?: number;
}

const COLOR_SEEK_PLAYED = "#3771C8";
const COLOR_SEEK_UNPLAYED = "#545968";
const COLOR_TRIM_ACTIVE = "#FF6600";
const COLOR_TRIM_FULL = "#3771C8";
const COLOR_TRIM_OUTSIDE = "#414654";
const COLOR_MIDLINE = "rgba(255, 255, 255, 0.07)";

const BAR_CSS_WIDTH = 2;
const GAP_CSS_WIDTH = 1;
const STRIDE_CSS = BAR_CSS_WIDTH + GAP_CSS_WIDTH;

interface CachedBarMetrics {
  pixelW: number;
  pixelH: number;
  dpr: number;
  barCount: number;
  offsetCssX: number;
  hasPeaks: boolean;
}

function ensureOffscreenCanvas(
  ref: React.MutableRefObject<HTMLCanvasElement | null>,
  pixelW: number,
  pixelH: number
): HTMLCanvasElement {
  let canvas = ref.current;
  if (!canvas) {
    canvas = document.createElement("canvas");
    ref.current = canvas;
  }
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  return canvas;
}

export const WaveformCanvas = memo(function WaveformCanvas({
  peaks,
  isLoading = false,
  variant,
  viewStartRatio = 0,
  viewEndRatio = 1,
  playheadRatio = 0,
  playbackStore,
  duration = 0,
  overrideTimeSec = null,
  trimStartRatio = 0,
  trimEndRatio = 1,
  isTrimmed = false,
  bottomPaddingPx = 0,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseLayerRef = useRef<HTMLCanvasElement | null>(null);
  const playedLayerRef = useRef<HTMLCanvasElement | null>(null);
  const metricsRef = useRef<CachedBarMetrics | null>(null);
  const lastCompositeKeyRef = useRef<string>("");
  const [layerRevision, setLayerRevision] = useState(0);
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

  // Release offscreen backing stores cleanly on unmount
  useEffect(() => {
    return () => {
      if (baseLayerRef.current) {
        baseLayerRef.current.width = 0;
        baseLayerRef.current.height = 0;
        baseLayerRef.current = null;
      }
      if (playedLayerRef.current) {
        playedLayerRef.current.width = 0;
        playedLayerRef.current.height = 0;
        playedLayerRef.current = null;
      }
    };
  }, []);

  const barCount = size.width > 0 ? Math.max(1, Math.floor(size.width / STRIDE_CSS)) : 0;

  // Memoize peak resampling so 60fps playhead ticks never re-scan the peaks array
  const resampledPeaks = useMemo(() => {
    if (!peaks || peaks.length === 0 || barCount <= 0) return null;
    return resamplePeaksForViewport(peaks, viewStartRatio, viewEndRatio, barCount);
  }, [peaks, viewStartRatio, viewEndRatio, barCount]);

  // Render static offscreen waveform layer(s) ONLY when peaks, viewport, trim, or size change
  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelW = Math.max(1, Math.round(size.width * dpr));
    const pixelH = Math.max(1, Math.round(size.height * dpr));

    const baseCanvas = ensureOffscreenCanvas(baseLayerRef, pixelW, pixelH);
    const baseCtx = baseCanvas.getContext("2d");
    if (!baseCtx) return;

    baseCtx.clearRect(0, 0, pixelW, pixelH);

    const usableHeightCss = Math.max(8, size.height - bottomPaddingPx);
    const midY = Math.round((usableHeightCss / 2) * dpr);
    const midlineH = Math.max(1, Math.round(dpr * 0.75));

    baseCtx.fillStyle = COLOR_MIDLINE;
    baseCtx.fillRect(0, midY, pixelW, midlineH);

    const totalBarsCssW = barCount * STRIDE_CSS - GAP_CSS_WIDTH;
    const offsetCssX = Math.max(0, (size.width - totalBarsCssW) / 2);

    if (!resampledPeaks || resampledPeaks.length === 0) {
      if (isLoading) {
        const stepCss = 6;
        const count = Math.max(1, Math.floor(size.width / stepCss));
        baseCtx.fillStyle = "rgba(84, 89, 104, 0.45)";
        const dotW = Math.max(1, Math.round(2 * dpr));
        const dotH = Math.max(2, Math.round(2 * dpr));
        for (let i = 0; i < count; i++) {
          const x = Math.round((i * stepCss + 2) * dpr);
          baseCtx.fillRect(x, midY - Math.floor(dotH / 2), dotW, dotH);
        }
      }
      metricsRef.current = { pixelW, pixelH, dpr, barCount, offsetCssX, hasPeaks: false };
      lastCompositeKeyRef.current = "";
      setLayerRevision((v) => v + 1);
      return;
    }

    const span = Math.max(1e-6, viewEndRatio - viewStartRatio);
    const maxHalfHeightPx = Math.max(2, usableHeightCss * 0.45 * dpr);
    const minHalfHeightPx = Math.max(1, Math.round(0.8 * dpr));
    const barW = Math.max(1, Math.round(BAR_CSS_WIDTH * dpr));

    if (variant === "seek") {
      const playedCanvas = ensureOffscreenCanvas(playedLayerRef, pixelW, pixelH);
      const playedCtx = playedCanvas.getContext("2d");
      if (playedCtx) {
        playedCtx.clearRect(0, 0, pixelW, pixelH);
        playedCtx.fillStyle = COLOR_MIDLINE;
        playedCtx.fillRect(0, midY, pixelW, midlineH);
        playedCtx.fillStyle = COLOR_SEEK_PLAYED;
      }
      baseCtx.fillStyle = COLOR_SEEK_UNPLAYED;

      for (let i = 0; i < barCount; i++) {
        const amp = resampledPeaks[i];
        const barCenterRatio = viewStartRatio + ((i + 0.5) / barCount) * span;
        const alpha =
          isTrimmed && (barCenterRatio < trimStartRatio || barCenterRatio > trimEndRatio)
            ? 0.35
            : 1;

        const halfH = Math.max(minHalfHeightPx, Math.round(amp * maxHalfHeightPx));
        const x = Math.round((offsetCssX + i * STRIDE_CSS) * dpr);
        const y = midY - halfH;
        const totalH = Math.max(2, halfH * 2);

        baseCtx.globalAlpha = alpha;
        baseCtx.fillRect(x, y, barW, totalH);
        if (playedCtx) {
          playedCtx.globalAlpha = alpha;
          playedCtx.fillRect(x, y, barW, totalH);
        }
      }

      baseCtx.globalAlpha = 1;
      if (playedCtx) playedCtx.globalAlpha = 1;
    } else {
      for (let i = 0; i < barCount; i++) {
        const amp = resampledPeaks[i];
        const barCenterRatio = viewStartRatio + ((i + 0.5) / barCount) * span;
        const insideTrim = barCenterRatio >= trimStartRatio && barCenterRatio <= trimEndRatio;

        baseCtx.globalAlpha = insideTrim ? 0.92 : 0.48;
        baseCtx.fillStyle = insideTrim
          ? isTrimmed
            ? COLOR_TRIM_ACTIVE
            : COLOR_TRIM_FULL
          : COLOR_TRIM_OUTSIDE;

        const halfH = Math.max(minHalfHeightPx, Math.round(amp * maxHalfHeightPx));
        const x = Math.round((offsetCssX + i * STRIDE_CSS) * dpr);
        const y = midY - halfH;
        const totalH = Math.max(2, halfH * 2);
        baseCtx.fillRect(x, y, barW, totalH);
      }
      baseCtx.globalAlpha = 1;
    }

    metricsRef.current = { pixelW, pixelH, dpr, barCount, offsetCssX, hasPeaks: true };
    lastCompositeKeyRef.current = "";
    setLayerRevision((v) => v + 1);
  }, [
    resampledPeaks,
    isLoading,
    variant,
    viewStartRatio,
    viewEndRatio,
    trimStartRatio,
    trimEndRatio,
    isTrimmed,
    bottomPaddingPx,
    size.width,
    size.height,
    barCount,
  ]);

  // Fast 60fps composite: at most 2 drawImage clip calls, skipped entirely if playhead stays on the same bar
  useEffect(() => {
    const composite = (resolvedPlayheadRatio: number) => {
      const canvas = canvasRef.current;
      const baseLayer = baseLayerRef.current;
      const metrics = metricsRef.current;
      if (!canvas || !baseLayer || !metrics) return;

      const { pixelW, pixelH, dpr, barCount: cachedBarCount, offsetCssX, hasPeaks } = metrics;

      let playedBars = 0;
      if (variant === "seek" && hasPeaks && cachedBarCount > 0) {
        const span = Math.max(1e-6, viewEndRatio - viewStartRatio);
        const localRatio = (resolvedPlayheadRatio - viewStartRatio) / span;
        playedBars = Math.max(
          0,
          Math.min(cachedBarCount, Math.floor(localRatio * cachedBarCount + 0.5))
        );
      }

      const compositeKey = `${layerRevision}:${variant}:${playedBars}`;
      if (compositeKey === lastCompositeKeyRef.current) return;
      lastCompositeKeyRef.current = compositeKey;

      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, pixelW, pixelH);

      if (variant !== "seek" || !hasPeaks || playedBars <= 0 || !playedLayerRef.current) {
        ctx.drawImage(baseLayer, 0, 0);
        return;
      }

      if (playedBars >= cachedBarCount) {
        ctx.drawImage(playedLayerRef.current, 0, 0);
        return;
      }

      const splitX = Math.max(
        0,
        Math.min(pixelW, Math.round((offsetCssX + playedBars * STRIDE_CSS) * dpr))
      );
      if (splitX > 0) {
        ctx.drawImage(playedLayerRef.current, 0, 0, splitX, pixelH, 0, 0, splitX, pixelH);
      }
      const rightW = pixelW - splitX;
      if (rightW > 0) {
        ctx.drawImage(baseLayer, splitX, 0, rightW, pixelH, splitX, 0, rightW, pixelH);
      }
    };

    const resolveRatio = () => {
      if (playbackStore && variant === "seek") {
        const t = overrideTimeSec !== null ? overrideTimeSec : playbackStore.getTime();
        return duration > 0 ? Math.max(0, Math.min(1, t / duration)) : 0;
      }
      return playheadRatio;
    };

    composite(resolveRatio());

    if (playbackStore && variant === "seek" && overrideTimeSec === null) {
      return playbackStore.subscribe(() => {
        composite(resolveRatio());
      });
    }
    return undefined;
  }, [
    layerRevision,
    variant,
    playheadRatio,
    playbackStore,
    duration,
    overrideTimeSec,
    viewStartRatio,
    viewEndRatio,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none block h-full w-full"
    />
  );
});
