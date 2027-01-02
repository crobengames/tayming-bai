import { memo, useEffect, useRef } from "react";
import type { EndCardConfig, TitleCardConfig, VisualizerConfig } from "../../shared/types";
import {
  computeFadeGainAtTime,
  masterTimeToSourceAudioTime,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../../shared/exportTiming";
import { computeZoomedCanvasSize } from "../../shared/previewZoom";
import type { ResolvedEndCardTiming, ResolvedTitleCardTiming } from "../../shared/titleCard";
import {
  computeVisualizerCardVisibilityAlpha,
  createVisualizerFrame,
  fillDemoVisualizerFrame,
  fillSilentVisualizerFrame,
  sampleVisualizerFrameAtTime,
  type VisualizerTrackData,
} from "../../shared/visualizerEngine";
import type { PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import {
  buildVisualizerFillStyle,
  drawVisualizerMaskToCanvas,
  ensureVisualizerMaskSurface,
  type VisualizerMaskSurface,
} from "../../utils/visualizerCanvas";

interface VisualizerOverlayProps {
  visualizer: VisualizerConfig;
  hasAudio: boolean;
  visualizerTrack: VisualizerTrackData | null;
  playbackStore: PlaybackTimeStore;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
  titleCard?: TitleCardConfig;
  titleCardTiming?: ResolvedTitleCardTiming;
  endCard?: EndCardConfig;
  endCardTiming?: ResolvedEndCardTiming;
  isDragging: boolean;
  previewZoom?: number;
  zIndex?: number;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
}

interface FillCache {
  key: string;
  fillStyle: string | CanvasGradient;
}

const MAX_PREVIEW_CANVAS_WIDTH = 1920;
const MAX_PREVIEW_CANVAS_HEIGHT = 1080;

export const VisualizerOverlay = memo(function VisualizerOverlay({
  visualizer,
  hasAudio,
  visualizerTrack,
  playbackStore,
  trimRange,
  fadeConfig,
  introDeadAirSec = 0,
  outroDeadAirSec = 0,
  titleCard,
  titleCardTiming,
  endCard,
  endCardTiming,
  isDragging,
  previewZoom = 1,
  zIndex,
  onPointerDown,
  onDoubleClick,
}: VisualizerOverlayProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cssSizeRef = useRef({ width: 0, height: 0 });
  const fillCacheRef = useRef<FillCache | null>(null);
  const surfaceRef = useRef<VisualizerMaskSurface | null>(null);
  const frameScratchRef = useRef(createVisualizerFrame());

  const liveParamsRef = useRef({
    visualizer,
    hasAudio,
    visualizerTrack,
    playbackStore,
    trimRange,
    fadeConfig,
    introDeadAirSec,
    outroDeadAirSec,
    titleCard,
    titleCardTiming,
    endCard,
    endCardTiming,
    previewZoom,
  });
  liveParamsRef.current = {
    visualizer,
    hasAudio,
    visualizerTrack,
    playbackStore,
    trimRange,
    fadeConfig,
    introDeadAirSec,
    outroDeadAirSec,
    titleCard,
    titleCardTiming,
    endCard,
    endCardTiming,
    previewZoom,
  };

  const renderOnceRef = useRef<() => void>(() => {});

  renderOnceRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const {
      visualizer: viz,
      hasAudio: audioLoaded,
      visualizerTrack: track,
      playbackStore: store,
      trimRange: activeTrim,
      fadeConfig: activeFade,
      introDeadAirSec: introPad,
      titleCard: activeTitleCard,
      titleCardTiming: activeTitleTiming,
      endCard: activeEndCard,
      endCardTiming: activeEndTiming,
      previewZoom: activeZoom,
    } = liveParamsRef.current;

    const currentTimeSec = store.getTime();
    const cardVisAlpha = computeVisualizerCardVisibilityAlpha({
      timeSec: currentTimeSec,
      hideDuringTitleCard: viz.hideDuringTitleCard,
      hideDuringEndCard: viz.hideDuringEndCard,
      titleCardEnabled: activeTitleCard?.enabled,
      titleCardBehavior: activeTitleCard?.behavior,
      titleCardTiming: activeTitleTiming,
      endCardEnabled: activeEndCard?.enabled,
      endCardTiming: activeEndTiming,
    });

    const wrapper = wrapperRef.current;
    if (wrapper) {
      wrapper.style.opacity = String(viz.opacity * cardVisAlpha);
      wrapper.style.pointerEvents = cardVisAlpha <= 0.02 ? "none" : "";
    }
    if (cardVisAlpha <= 0.002) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const cssW = cssSizeRef.current.width || canvas.clientWidth || 160;
    const cssH = cssSizeRef.current.height || canvas.clientHeight || 48;

    const { width: w, height: h } = computeZoomedCanvasSize({
      cssWidth: cssW,
      cssHeight: cssH,
      devicePixelRatio: window.devicePixelRatio || 1,
      zoom: activeZoom,
      minWidth: 40,
      minHeight: 16,
      maxWidth: MAX_PREVIEW_CANVAS_WIDTH,
      maxHeight: MAX_PREVIEW_CANVAS_HEIGHT,
    });

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      fillCacheRef.current = null;
    }

    const fillKey = `${w}x${h}|${viz.style}|${viz.colorMode}|${viz.color}|${viz.gradientDirection}|${viz.gradientColors.join(",")}`;
    let fillStyle: string | CanvasGradient;
    if (fillCacheRef.current && fillCacheRef.current.key === fillKey) {
      fillStyle = fillCacheRef.current.fillStyle;
    } else {
      fillStyle = buildVisualizerFillStyle(ctx, w, h, viz);
      fillCacheRef.current = { key: fillKey, fillStyle };
    }

    const surface = ensureVisualizerMaskSurface(ctx, surfaceRef.current, w, h);
    surfaceRef.current = surface;

    const frame = frameScratchRef.current;
    if (!audioLoaded) {
      fillDemoVisualizerFrame(frame);
    } else if (!track) {
      fillSilentVisualizerFrame(frame);
    } else {
      const masterSec = store.getTime();
      const audioStartSec = Math.max(0, introPad);
      const audioEndSec = audioStartSec + activeTrim.clipDurationSec;
      const inSilentDeadAir =
        activeTrim.clipDurationSec <= 0.001 ||
        masterSec < audioStartSec - 0.001 ||
        masterSec > audioEndSec + 0.001;
      if (inSilentDeadAir) {
        fillSilentVisualizerFrame(frame);
      } else {
        const sourceSec = masterTimeToSourceAudioTime(masterSec, {
          audioStartSec,
          trimStartSec: activeTrim.startSec,
        });
        const { audioGain } = computeFadeGainAtTime({
          timeSec: sourceSec,
          trimRange: activeTrim,
          fade: activeFade,
        });
        sampleVisualizerFrameAtTime(track, sourceSec, frame, audioGain);
      }
    }

    drawVisualizerMaskToCanvas({
      ctx,
      surface,
      style: viz.style,
      detailMode: viz.detailMode ?? "smooth",
      fillStyle,
      frame,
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

  // Subscribe directly to PlaybackTimeStore so playback, scrubbing, seeking, and cue jumps
  // repaint the canvas immediately with zero React re-renders
  useEffect(() => {
    renderOnceRef.current();
    return playbackStore.subscribe(() => {
      renderOnceRef.current();
    });
  }, [playbackStore]);

  // Repaint immediately whenever style, colors, track data, trim range, or fade settings change
  useEffect(() => {
    renderOnceRef.current();
  }, [
    hasAudio,
    visualizerTrack,
    trimRange,
    fadeConfig,
    previewZoom,
    visualizer.style,
    visualizer.detailMode,
    visualizer.color,
    visualizer.colorMode,
    visualizer.gradientColors,
    visualizer.gradientDirection,
    visualizer.widthPct,
    visualizer.heightPct,
    visualizer.opacity,
    visualizer.hideDuringTitleCard,
    visualizer.hideDuringEndCard,
    titleCard?.enabled,
    titleCard?.behavior,
    titleCardTiming,
    endCard?.enabled,
    endCardTiming,
  ]);

  return (
    <div
      ref={wrapperRef}
      data-stage-overlay="visualizer"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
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
