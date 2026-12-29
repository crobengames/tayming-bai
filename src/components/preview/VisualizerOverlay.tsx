import { memo, useEffect, useRef } from "react";
import type { VisualizerConfig } from "../../shared/types";
import {
  VIZ_BAR_COUNT,
  buildVisualizerFillStyle,
  createBarsBinLut,
  drawVisualizerFrame,
} from "../../utils/visualizerCanvas";

interface VisualizerOverlayProps {
  visualizer: VisualizerConfig;
  analyserNode: AnalyserNode | null;
  isPlaying: boolean;
  isDragging: boolean;
  zIndex?: number;
  onPointerDown: (e: React.PointerEvent) => void;
}

interface FillCache {
  key: string;
  fillStyle: string | CanvasGradient;
}

export const VisualizerOverlay = memo(function VisualizerOverlay({
  visualizer,
  analyserNode,
  isPlaying,
  isDragging,
  zIndex,
  onPointerDown,
}: VisualizerOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cssSizeRef = useRef({ width: 0, height: 0 });
  const fillCacheRef = useRef<FillCache | null>(null);
  const buffersRef = useRef<{
    analyser: AnalyserNode | null;
    freqBuf: Uint8Array<ArrayBuffer> | null;
    timeBuf: Uint8Array<ArrayBuffer> | null;
    barsBinLut: Uint16Array | null;
  }>({
    analyser: null,
    freqBuf: null,
    timeBuf: null,
    barsBinLut: null,
  });

  const liveParamsRef = useRef({ visualizer, analyserNode, isPlaying });
  liveParamsRef.current = { visualizer, analyserNode, isPlaying };

  const renderOnceRef = useRef<() => void>(() => {});

  renderOnceRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { visualizer: viz, analyserNode: analyser, isPlaying: playing } = liveParamsRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = cssSizeRef.current.width || canvas.clientWidth || 160;
    const cssH = cssSizeRef.current.height || canvas.clientHeight || 48;
    const w = Math.max(40, Math.round(cssW * dpr));
    const h = Math.max(16, Math.round(cssH * dpr));

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      fillCacheRef.current = null;
    }

    const fillKey = `${w}x${h}|${viz.colorMode}|${viz.color}|${viz.gradientDirection}|${viz.gradientColors.join(",")}`;
    let fillStyle: string | CanvasGradient;
    if (fillCacheRef.current && fillCacheRef.current.key === fillKey) {
      fillStyle = fillCacheRef.current.fillStyle;
    } else {
      fillStyle = buildVisualizerFillStyle(ctx, w, h, viz);
      fillCacheRef.current = { key: fillKey, fillStyle };
    }

    if (buffersRef.current.analyser !== analyser) {
      buffersRef.current = analyser
        ? {
            analyser,
            freqBuf: new Uint8Array(analyser.frequencyBinCount),
            timeBuf: new Uint8Array(analyser.fftSize),
            barsBinLut: createBarsBinLut(VIZ_BAR_COUNT, analyser.frequencyBinCount),
          }
        : { analyser: null, freqBuf: null, timeBuf: null, barsBinLut: null };
    }

    drawVisualizerFrame({
      ctx,
      width: w,
      height: h,
      dpr,
      style: viz.style,
      fillStyle,
      isPlaying: playing,
      analyserNode: analyser,
      freqBuf: buffersRef.current.freqBuf,
      timeBuf: buffersRef.current.timeBuf,
      barsBinLut: buffersRef.current.barsBinLut,
    });
  };

  // Observe canvas CSS dimensions without per-frame getBoundingClientRect() layout reads
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const updateSize = () => {
      const nextW = canvas.clientWidth;
      const nextH = canvas.clientHeight;
      if (nextW === cssSizeRef.current.width && nextH === cssSizeRef.current.height) return;
      cssSizeRef.current = { width: nextW, height: nextH };
      renderOnceRef.current();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Run rAF loop ONLY while playing with a live analyser; otherwise paint a single idle frame
  useEffect(() => {
    if (!isPlaying || !analyserNode) {
      renderOnceRef.current();
      return;
    }
    let rafId = 0;
    const tick = () => {
      renderOnceRef.current();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, analyserNode]);

  // Repaint static idle frame immediately when visual style properties change while paused
  useEffect(() => {
    if (!isPlaying || !analyserNode) {
      renderOnceRef.current();
    }
  }, [
    isPlaying,
    analyserNode,
    visualizer.style,
    visualizer.color,
    visualizer.colorMode,
    visualizer.gradientColors,
    visualizer.gradientDirection,
    visualizer.widthPct,
    visualizer.heightPct,
  ]);

  return (
    <div
      onPointerDown={onPointerDown}
      style={{
        left: `${visualizer.x * 100}%`,
        top: `${visualizer.y * 100}%`,
        width: `${visualizer.widthPct * 100}%`,
        height: `${visualizer.heightPct * 100}%`,
        opacity: visualizer.opacity,
        zIndex,
      }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded active:cursor-grabbing ${
        isDragging
          ? "ring-2 ring-[#3771C8]"
          : "hover:ring-1 hover:ring-dashed hover:ring-[#3771C8]/70"
      }`}
      title="Drag to move audio visualizer"
    >
      <canvas ref={canvasRef} className="pointer-events-none block h-full w-full" />
    </div>
  );
});
