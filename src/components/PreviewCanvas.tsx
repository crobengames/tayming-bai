import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Eye, EyeOff, PanelLeftOpen, PanelRightOpen } from "lucide-react";
import type {
  AspectRatio,
  BackgroundClip,
  BackgroundConfig,
  EndCardConfig,
  ExportConfig,
  ExportFadeMode,
  LogoConfig,
  LyricCue,
  LyricsStyleConfig,
  MediaAsset,
  OverlayLayerId,
  ParticlesConfig,
  TitleCardConfig,
  TitleCardText,
  VisualizerConfig,
} from "../shared/types";
import { isBackgroundImageVisible } from "../shared/backgroundConfig";
import {
  hasTimelineGapOrMultipleClips,
  resolveBackgroundClips,
} from "../shared/backgroundTimeline";
import { getAspectRatioMetrics } from "../shared/positionPresets";
import { computeZoomedCanvasSize } from "../shared/previewZoom";
import { applyOffset } from "../shared/subtitles";
import {
  computeFadeGainAtTime,
  resolveClipCues,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  resolveMasterTimeline,
  type ExportTrimRange,
  type MasterTimelineBounds,
  type ResolvedExportFadeConfig,
} from "../shared/exportTiming";
import { shiftCuesByDelay } from "../shared/titleCard";
import type { ResolvedEndCardTiming, ResolvedTitleCardTiming } from "../shared/titleCard";
import type { VisualizerTrackData } from "../shared/visualizerEngine";
import type { FadeConfigPatch } from "../shared/waveform";
import { renderBackgroundSequenceToCanvas } from "../utils/backgroundCanvas";
import {
  drawHeatWarpedBackgroundToCanvas,
  type HeatWarpScratch,
} from "../utils/particleCanvas";
import { useBgClipImages } from "../hooks/useBgClipImages";
import { usePlaybackTime, type PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import type { TimelineTrackLocks } from "../hooks/useProjectDraft";
import { useCharBgImageLoader } from "../hooks/useCharBgImageLoader";
import { usePreviewZoom, type PreviewZoomActions } from "../hooks/usePreviewZoom";
import { useStageDrag, type CardBoundsPatch, type CardResizeEdge } from "../hooks/useStageDrag";
import { LayerVisibilityBar } from "./preview/LayerVisibilityBar";
import { LyricsOverlay } from "./preview/LyricsOverlay";
import { ParticleOverlay } from "./preview/ParticleOverlay";
import { PreviewZoomBar } from "./preview/PreviewZoomBar";
import { SafeAreaOverlay } from "./preview/SafeAreaOverlay";
import { TitleCardOverlay } from "./preview/TitleCardOverlay";
import { TransportBar } from "./preview/TransportBar";
import { VisualizerOverlay } from "./preview/VisualizerOverlay";
import type { StyleSubTab } from "./StylePanel";

interface PreviewCanvasProps {
  audioAsset: MediaAsset | null;
  bgAsset: MediaAsset | null;
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  logoAsset: MediaAsset | null;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  background: BackgroundConfig;
  particles: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard: TitleCardConfig;
  titleCardText: TitleCardText;
  titleCardTiming: ResolvedTitleCardTiming;
  endCard: EndCardConfig;
  endCardText: TitleCardText;
  endCardTiming: ResolvedEndCardTiming;
  layerOrder: OverlayLayerId[];
  previewParticlesMotion?: boolean;
  previewTextMotion?: boolean;
  visualizerTrack: VisualizerTrackData | null;
  waveformPeaks: readonly number[] | null;
  isWaveformLoading?: boolean;
  cues: LyricCue[];
  masterShiftedCues?: LyricCue[];
  masterBounds?: MasterTimelineBounds;
  offsetMs: number;
  exportTrimStartSec?: number;
  exportTrimEndSec?: number;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
  trimFadeEdges?: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  aspectRatio: AspectRatio;
  playbackStore: PlaybackTimeStore;
  duration: number;
  isPlaying: boolean;
  isLoopEnabled?: boolean;
  volume: number;
  isMuted: boolean;
  timelineSnapEnabled?: boolean;
  trackLocks?: TimelineTrackLocks;
  selectedBgClipId?: string | null;
  forcePinTitleCard?: boolean;
  forcePinEndCard?: boolean;
  onTogglePlay: () => void;
  onToggleLoop?: () => void;
  onRestart: () => void;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeExport?: (patch: Partial<ExportConfig>) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeCues?: (nextCues: LyricCue[]) => void;
  onChangeBgClips?: (nextClips: BackgroundClip[]) => void;
  onSelectBgClip?: (clipId: string) => void;
  onQuickAddBgImage?: (file: File) => void;
  onQuickAddBgColor?: () => void;
  onSplitBgAtPlayhead?: () => void;
  onDropBgImages?: (files: File[], dropTimeSec: number) => void;
  onDropError?: (message: string) => void;
  onToggleTrackLock?: (track: keyof TimelineTrackLocks) => void;
  onChangeTitleCard?: (patch: Partial<TitleCardConfig>) => void;
  onChangeEndCard?: (patch: Partial<EndCardConfig>) => void;
  onSelectTitleCardBlock?: (blockId: string) => void;
  onSelectEndCardBlock?: (blockId: string) => void;
  onHidePinnedCard?: () => void;
  onJumpToPinnedCard?: () => void;
  onToggleTimelineSnap?: () => void;
  onOpenLyricsTab?: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeOffset: (offsetMs: number) => void;
  onChangeLogoPos: (x: number, y: number) => void;
  onChangeLyricsPos: (x: number, y: number) => void;
  onChangeVisualizerPos: (x: number, y: number) => void;
  onChangeTitleCardPos: (x: number, y: number) => void;
  onChangeEndCardPos: (x: number, y: number) => void;
  onResizeTitleCardBounds?: (patch: CardBoundsPatch) => void;
  onResizeEndCardBounds?: (patch: CardBoundsPatch) => void;
  onMoveTitleCardSubtext?: (subtextId: string, freeX: number, freeY: number) => void;
  onMoveEndCardSubtext?: (subtextId: string, freeX: number, freeY: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onToggleBgVisible: () => void;
  onToggleParticlesVisible: () => void;
  onToggleLogoVisible: () => void;
  onToggleVisualizerVisible: () => void;
  onToggleLyricsVisible: () => void;
  onToggleTitleCardVisible: () => void;
  onToggleEndCardVisible: () => void;
  onChangeLayerOrder: (nextOrder: OverlayLayerId[]) => void;
  activeStyleLayer?: StyleSubTab | null;
  onSyncStyleLayer?: (layer: StyleSubTab) => void;
  onInspectLayer?: (layer: StyleSubTab) => void;
  leftSidebarOpen?: boolean;
  rightSidebarOpen?: boolean;
  onOpenLeftSidebar?: () => void;
  onOpenRightSidebar?: () => void;
  zoomActionsRef?: RefObject<PreviewZoomActions | null>;
}

/**
 * Isolated 60fps subscriber for live Audio + Video black fade overlay so PreviewCanvas
 * itself never re-renders during playback ticks.
 */
function LiveVideoFadeOverlay({
  playbackStore,
  trimRange,
  fadeConfig,
}: {
  playbackStore: PlaybackTimeStore;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
}) {
  const currentTime = usePlaybackTime(playbackStore);
  const { videoAlpha } = computeFadeGainAtTime({
    timeSec: currentTime,
    trimRange,
    fade: fadeConfig,
  });

  if (videoAlpha >= 0.999) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 bg-black"
      style={{ opacity: Math.max(0, Math.min(1, 1 - videoAlpha)) }}
    />
  );
}

/**
 * Isolated 60fps badge showing when the preview playhead is inside silent Intro or Outro Dead Air.
 */
function LiveDeadAirBadge({
  playbackStore,
  audioStartSec,
  audioEndSec,
  outroDeadAirSec,
}: {
  playbackStore: PlaybackTimeStore;
  audioStartSec: number;
  audioEndSec: number;
  outroDeadAirSec: number;
}) {
  const currentTime = usePlaybackTime(playbackStore);
  if (audioStartSec > 0.001 && currentTime < audioStartSec - 0.005) {
    const remaining = Math.max(0, audioStartSec - currentTime);
    return (
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded border border-[#3771C8]/60 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-blue-200 backdrop-blur-sm">
        Intro Dead Air • music in {remaining.toFixed(1)}s
      </div>
    );
  }
  if (outroDeadAirSec > 0.001 && currentTime > audioEndSec + 0.005) {
    const elapsed = Math.max(0, currentTime - audioEndSec);
    return (
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded border border-[#FF6600]/60 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-orange-200 backdrop-blur-sm">
        Outro Dead Air • +{elapsed.toFixed(1)}s / {outroDeadAirSec.toFixed(1)}s
      </div>
    );
  }
  return null;
}

/**
 * Isolated badge shown only when a Title or End Card is force-pinned on stage while paused
 * outside its real timeline window. Re-renders zero times during playback.
 */
function LivePinnedCardBadge({
  label,
  playbackStore,
  timing,
  onJump,
  onHide,
}: {
  label: string;
  playbackStore: PlaybackTimeStore;
  timing: { shouldRender: boolean; startSec: number; endSec: number; holdAtEndBoundary?: boolean };
  onJump?: () => void;
  onHide?: () => void;
}) {
  const currentTime = usePlaybackTime(playbackStore);
  const pastEnd = timing.holdAtEndBoundary
    ? currentTime > timing.endSec + 0.001
    : currentTime >= timing.endSec;
  const isInWindow = timing.shouldRender && currentTime >= timing.startSec - 0.001 && !pastEnd;
  if (isInWindow) return null;

  return (
    <div className="pointer-events-auto absolute right-3 bottom-3 z-20 flex items-center gap-1.5 rounded-md border border-[#3771C8]/65 bg-black/80 px-2.5 py-1 text-[10px] text-blue-100 shadow-lg backdrop-blur-sm">
      <span className="font-medium">Previewing {label} (paused)</span>
      {onJump && timing.shouldRender && (
        <button
          type="button"
          onClick={onJump}
          className="rounded border border-[#FF6600]/60 bg-[#FF6600]/20 px-1.5 py-px font-medium text-amber-200 hover:bg-[#FF6600]/35"
        >
          Jump
        </button>
      )}
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          className="rounded border border-white/15 bg-white/10 px-1.5 py-px text-neutral-200 hover:bg-white/20"
        >
          Hide
        </button>
      )}
    </div>
  );
}

export const PreviewCanvas = memo(function PreviewCanvas({
  audioAsset,
  bgAsset,
  bgAssets,
  logoAsset,
  charBgAssets,
  background,
  particles,
  logo,
  style,
  visualizer,
  titleCard,
  titleCardText,
  titleCardTiming,
  endCard,
  endCardText,
  endCardTiming,
  layerOrder,
  previewParticlesMotion = false,
  previewTextMotion = false,
  visualizerTrack,
  waveformPeaks,
  isWaveformLoading = false,
  cues,
  masterShiftedCues,
  masterBounds,
  offsetMs,
  exportTrimStartSec,
  exportTrimEndSec,
  introDeadAirSec = 0,
  outroDeadAirSec = 0,
  trimFadeEdges,
  fadeInEnabled,
  fadeInSec,
  fadeOutEnabled,
  fadeOutSec,
  fadeMode,
  aspectRatio,
  playbackStore,
  duration,
  isPlaying,
  isLoopEnabled = false,
  volume,
  isMuted,
  timelineSnapEnabled = true,
  trackLocks,
  selectedBgClipId = null,
  forcePinTitleCard = false,
  forcePinEndCard = false,
  onTogglePlay,
  onToggleLoop,
  onRestart,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeExport,
  onChangeFade,
  onChangeCues,
  onChangeBgClips,
  onSelectBgClip,
  onQuickAddBgImage,
  onQuickAddBgColor,
  onSplitBgAtPlayhead,
  onDropBgImages,
  onDropError,
  onToggleTrackLock,
  onChangeTitleCard,
  onChangeEndCard,
  onSelectTitleCardBlock,
  onSelectEndCardBlock,
  onHidePinnedCard,
  onJumpToPinnedCard,
  onToggleTimelineSnap,
  onOpenLyricsTab,
  onChangeVolume,
  onToggleMute,
  onChangeOffset,
  onChangeLogoPos,
  onChangeLyricsPos,
  onChangeVisualizerPos,
  onChangeTitleCardPos,
  onChangeEndCardPos,
  onResizeTitleCardBounds,
  onResizeEndCardBounds,
  onMoveTitleCardSubtext,
  onMoveEndCardSubtext,
  onDragStart,
  onDragEnd,
  onToggleBgVisible,
  onToggleParticlesVisible,
  onToggleLogoVisible,
  onToggleVisualizerVisible,
  onToggleLyricsVisible,
  onToggleTitleCardVisible,
  onToggleEndCardVisible,
  onChangeLayerOrder,
  activeStyleLayer = null,
  onSyncStyleLayer,
  onInspectLayer,
  leftSidebarOpen = true,
  rightSidebarOpen = true,
  onOpenLeftSidebar,
  onOpenRightSidebar,
  zoomActionsRef,
}: PreviewCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const staticBgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticBgRevisionRef = useRef(0);
  const lastStaticBgSignatureRef = useRef("");
  const heatWarpScratchRef = useRef<HeatWarpScratch | null>(null);
  const loadedCharBgImages = useCharBgImageLoader(charBgAssets);
  const [stageSize, setStageSize] = useState({ width: 640, height: 360 });
  const [showSafeArea, setShowSafeArea] = useState(true);

  const {
    zoom,
    pan,
    handMode,
    canPan,
    isPanning,
    isZoomModified,
    zoomIn,
    zoomOut,
    setZoomPreset,
    resetZoom,
    toggleHandMode,
    handleViewportPointerDown,
    handleViewportPointerMove,
    handleViewportPointerUp,
    handleViewportDoubleClick,
    handleViewportAuxClick,
  } = usePreviewZoom({
    viewportRef,
    stageBoxRef,
    stageSize,
    aspectRatio,
    actionsRef: zoomActionsRef,
  });

  const {
    dragTarget,
    activeSubtextId,
    snapX,
    snapYTarget,
    handlePointerDown,
    handleCardResizePointerDown,
    handleFreeSubtextPointerDown,
    handlePointerMove,
    handlePointerUp,
  } = useStageDrag({
    stageRef,
    aspectRatio,
    zoom,
    disabled: handMode,
    logo,
    logoAsset,
    visualizer,
    style,
    titleCard,
    endCard,
    onChangeLogoPos,
    onChangeLyricsPos,
    onChangeVisualizerPos,
    onChangeTitleCardPos,
    onChangeEndCardPos,
    onResizeTitleCardBounds,
    onResizeEndCardBounds,
    onMoveTitleCardSubtext,
    onMoveEndCardSubtext,
    onDragStart,
    onDragEnd,
  });

  const handleVisualizerPointerDown = useCallback(
    (e: React.PointerEvent) => {
      onSyncStyleLayer?.("visualizer");
      handlePointerDown("visualizer", e);
    },
    [handlePointerDown, onSyncStyleLayer]
  );
  const handleLogoPointerDown = useCallback(
    (e: React.PointerEvent) => {
      onSyncStyleLayer?.("logo");
      handlePointerDown("logo", e);
    },
    [handlePointerDown, onSyncStyleLayer]
  );
  const handleLyricsPointerDown = useCallback(
    (e: React.PointerEvent) => {
      onSyncStyleLayer?.("lyrics");
      handlePointerDown("lyrics", e);
    },
    [handlePointerDown, onSyncStyleLayer]
  );
  const handleTitleCardPointerDown = useCallback(
    (e: React.PointerEvent) => {
      onSyncStyleLayer?.("titleCard");
      onSelectTitleCardBlock?.("title");
      handlePointerDown("titleCard", e);
    },
    [handlePointerDown, onSelectTitleCardBlock, onSyncStyleLayer]
  );
  const handleEndCardPointerDown = useCallback(
    (e: React.PointerEvent) => {
      onSyncStyleLayer?.("endCard");
      onSelectEndCardBlock?.("title");
      handlePointerDown("endCard", e);
    },
    [handlePointerDown, onSelectEndCardBlock, onSyncStyleLayer]
  );

  const handleVisualizerDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInspectLayer?.("visualizer");
    },
    [onInspectLayer]
  );
  const handleLogoDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInspectLayer?.("logo");
    },
    [onInspectLayer]
  );
  const handleLyricsDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInspectLayer?.("lyrics");
    },
    [onInspectLayer]
  );
  const handleTitleCardDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInspectLayer?.("titleCard");
    },
    [onInspectLayer]
  );
  const handleEndCardDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onInspectLayer?.("endCard");
    },
    [onInspectLayer]
  );
  const handleTitleCardResizeDown = useCallback(
    (edge: CardResizeEdge, hPx: number, e: React.PointerEvent) =>
      handleCardResizePointerDown("titleCard", edge, hPx, e),
    [handleCardResizePointerDown]
  );
  const handleEndCardResizeDown = useCallback(
    (edge: CardResizeEdge, hPx: number, e: React.PointerEvent) =>
      handleCardResizePointerDown("endCard", edge, hPx, e),
    [handleCardResizePointerDown]
  );
  const handleTitleCardFreeSubDown = useCallback(
    (subId: string, fx: number, fy: number, e: React.PointerEvent) => {
      onSyncStyleLayer?.("titleCard");
      onSelectTitleCardBlock?.(subId);
      handleFreeSubtextPointerDown("titleCard", subId, fx, fy, e);
    },
    [handleFreeSubtextPointerDown, onSelectTitleCardBlock, onSyncStyleLayer]
  );
  const handleEndCardFreeSubDown = useCallback(
    (subId: string, fx: number, fy: number, e: React.PointerEvent) => {
      onSyncStyleLayer?.("endCard");
      onSelectEndCardBlock?.(subId);
      handleFreeSubtextPointerDown("endCard", subId, fx, fy, e);
    },
    [handleFreeSubtextPointerDown, onSelectEndCardBlock, onSyncStyleLayer]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const nextW = el.clientWidth || 640;
      const nextH = el.clientHeight || 360;
      setStageSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspectRatio]);

  const effectiveBgDuration =
    masterBounds?.masterDurationSec && masterBounds.masterDurationSec > 0
      ? masterBounds.masterDurationSec
      : duration > 0
        ? duration + introDeadAirSec + outroDeadAirSec
        : 30;

  const bgClips = useMemo(
    () => resolveBackgroundClips(background, effectiveBgDuration),
    [background, effectiveBgDuration]
  );

  const {
    getClipImage: getBgClipImage,
    prewarmForTime: prewarmBgClipsForTime,
    thumbnails: bgThumbnails,
    imageVersion: bgImageVersion,
  } = useBgClipImages({
    bgAsset,
    bgAssets,
    clips: bgClips,
    playbackStore,
  });

  const hasAnyBgClipAsset = useMemo(
    () =>
      Boolean(bgAsset) ||
      bgClips.some(
        (c) =>
          c.mode === "image" &&
          c.imageVisible &&
          Boolean(c.imageAssetId && (bgAssets?.[c.imageAssetId] || bgAsset?.id === c.imageAssetId))
      ),
    [bgAsset, bgAssets, bgClips]
  );

  const bgImageVisible =
    isBackgroundImageVisible(background, Boolean(bgAsset)) ||
    bgClips.some(
      (c) =>
        c.mode === "image" &&
        c.imageVisible &&
        Boolean(c.imageAssetId && (bgAssets?.[c.imageAssetId] || bgAsset?.id === c.imageAssetId))
    );

  const isHeatWarpEnabled = Boolean(
    particles.enabled &&
      particles.effect === "super-heat" &&
      particles.bgHeatWarp &&
      bgImageVisible
  );

  const isMultiBgActive = hasTimelineGapOrMultipleClips(bgClips, effectiveBgDuration);

  const bgRenderParamsRef = useRef({
    bgClips,
    effectiveBgDuration,
    fallbackColor: background.color || "#000000",
    stageSize,
    zoom,
    isHeatWarpEnabled,
    seed: particles.seed,
    heatStrength: particles.bgHeatWarpStrength,
    getBgClipImage,
    prewarmBgClipsForTime,
  });
  bgRenderParamsRef.current = {
    bgClips,
    effectiveBgDuration,
    fallbackColor: background.color || "#000000",
    stageSize,
    zoom,
    isHeatWarpEnabled,
    seed: particles.seed,
    heatStrength: particles.bgHeatWarpStrength,
    getBgClipImage,
    prewarmBgClipsForTime,
  };

  const paintBackgroundAtTime = useCallback(
    (masterTimeSec: number, warpClockSec: number, forceRepaint = false) => {
      const canvas = bgCanvasRef.current;
      if (!canvas) return;
      const p = bgRenderParamsRef.current;
      p.prewarmBgClipsForTime(masterTimeSec);

      const { width: w, height: h } = computeZoomedCanvasSize({
        cssWidth: p.stageSize.width,
        cssHeight: p.stageSize.height,
        devicePixelRatio: window.devicePixelRatio || 1,
        zoom: p.zoom,
        minWidth: 64,
        minHeight: 64,
        maxWidth: 2560,
        maxHeight: 2560,
      });
      const sizeChanged = canvas.width !== w || canvas.height !== h;
      if (sizeChanged) {
        canvas.width = w;
        canvas.height = h;
      }

      if (p.isHeatWarpEnabled) {
        let staticCanvas = staticBgCanvasRef.current;
        if (!staticCanvas) {
          staticCanvas = document.createElement("canvas");
          staticBgCanvasRef.current = staticCanvas;
        }
        if (staticCanvas.width !== w || staticCanvas.height !== h) {
          staticCanvas.width = w;
          staticCanvas.height = h;
        }
        const seqState = renderBackgroundSequenceToCanvas({
          canvas: staticCanvas,
          clips: p.bgClips,
          masterTimeSec,
          masterDurationSec: p.effectiveBgDuration,
          getClipImage: p.getBgClipImage,
          fallbackColor: p.fallbackColor,
        });
        if (
          forceRepaint ||
          sizeChanged ||
          seqState.isCrossfading ||
          seqState.signature !== lastStaticBgSignatureRef.current
        ) {
          lastStaticBgSignatureRef.current = seqState.signature;
          staticBgRevisionRef.current += 1;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        if (seqState.hasVisibleImage) {
          heatWarpScratchRef.current = drawHeatWarpedBackgroundToCanvas({
            targetCtx: ctx,
            sourceCanvas: staticCanvas,
            sourceRevision: staticBgRevisionRef.current,
            targetWidth: w,
            targetHeight: h,
            timeSec: warpClockSec,
            seed: p.seed,
            strength: p.heatStrength,
            scratch: heatWarpScratchRef.current,
            maxWorkLongEdge: 720,
          });
        } else {
          ctx.drawImage(staticCanvas, 0, 0);
        }
        return;
      }

      const seqState = renderBackgroundSequenceToCanvas({
        canvas,
        clips: p.bgClips,
        masterTimeSec,
        masterDurationSec: p.effectiveBgDuration,
        getClipImage: p.getBgClipImage,
        fallbackColor: p.fallbackColor,
      });
      lastStaticBgSignatureRef.current = seqState.signature;
    },
    []
  );

  // Coalesce rapid background slider / zoom / image-decode redraws onto animation frames
  useEffect(() => {
    let rafId = requestAnimationFrame(() => {
      rafId = 0;
      const t = playbackStore.getTime();
      paintBackgroundAtTime(t, t, true);
    });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    bgClips,
    bgImageVersion,
    background.color,
    stageSize,
    zoom,
    isHeatWarpEnabled,
    particles.seed,
    particles.bgHeatWarpStrength,
    playbackStore,
    paintBackgroundAtTime,
  ]);

  // Imperatively subscribe bgCanvasRef to playbackStore when multi-BG or Super Heat warp is active (0 React re-renders)
  useEffect(() => {
    if (!isMultiBgActive && !isHeatWarpEnabled) return;

    const unsub = playbackStore.subscribe(() => {
      const t = playbackStore.getTime();
      paintBackgroundAtTime(t, t, false);
    });

    if (!isHeatWarpEnabled || isPlaying || !previewParticlesMotion) {
      return unsub;
    }

    let rafId = 0;
    let idleOffsetSec = 0;
    let lastMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      idleOffsetSec += dt;
      const baseT = playbackStore.getTime();
      paintBackgroundAtTime(baseT, baseT + idleOffsetSec, false);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      unsub();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    isMultiBgActive,
    isHeatWarpEnabled,
    playbackStore,
    isPlaying,
    previewParticlesMotion,
    paintBackgroundAtTime,
  ]);

  const exportTrimRange = useMemo(
    () =>
      masterBounds?.trimRange ??
      resolveExportTrimRange({
        trimStartSec: exportTrimStartSec,
        trimEndSec: exportTrimEndSec,
        totalDurationSec: duration,
      }),
    [masterBounds?.trimRange, exportTrimStartSec, exportTrimEndSec, duration]
  );

  const audioStartSec = masterBounds?.audioStartSec ?? introDeadAirSec;
  const audioEndSec =
    masterBounds?.audioEndSec ?? audioStartSec + exportTrimRange.clipDurationSec;
  const masterDurationSec =
    masterBounds?.masterDurationSec ?? audioEndSec + outroDeadAirSec;

  const shiftedCues = useMemo(() => {
    if (masterShiftedCues) return masterShiftedCues;
    if (duration <= 0) {
      const offsetted = applyOffset(cues, offsetMs);
      return audioStartSec > 0 ? shiftCuesByDelay(offsetted, audioStartSec) : offsetted;
    }
    return resolveClipCues({
      cues,
      offsetMs,
      maxDurationSec: duration,
      ...(exportTrimRange.isTrimmed
        ? { trimStartSec: exportTrimRange.startSec, trimEndSec: exportTrimRange.endSec }
        : {}),
      introDeadAirSec: audioStartSec,
    });
  }, [
    masterShiftedCues,
    duration,
    cues,
    offsetMs,
    audioStartSec,
    exportTrimRange.isTrimmed,
    exportTrimRange.startSec,
    exportTrimRange.endSec,
  ]);

  const aspectMetrics = getAspectRatioMetrics(aspectRatio);
  const isParticlesVisible = Boolean(particles.enabled);
  const isLogoVisible = Boolean(logoAsset && logo.enabled);
  const isVisualizerVisible = Boolean(visualizer.enabled);
  const isLyricsVisible = style.enabled !== false;
  const isTitleCardVisible = Boolean(titleCard.enabled);
  const isEndCardVisible = Boolean(endCard.enabled);

  const layerZIndex = useMemo(() => {
    const map: Record<OverlayLayerId, number> = {
      particles: 2,
      visualizer: 3,
      lyrics: 4,
      titleCard: 5,
      endCard: 6,
      logo: 7,
    };
    layerOrder.forEach((id, idx) => {
      map[id] = 2 + idx;
    });
    return map;
  }, [layerOrder]);

  const titleCardWindow = useMemo(
    () =>
      titleCard.enabled && titleCardTiming.shouldRender
        ? { startSec: titleCardTiming.startSec, endSec: titleCardTiming.endSec }
        : null,
    [titleCard.enabled, titleCardTiming.shouldRender, titleCardTiming.startSec, titleCardTiming.endSec]
  );

  const endCardWindow = useMemo(
    () =>
      endCard.enabled && endCardTiming.shouldRender
        ? {
            startSec: endCardTiming.startSec,
            endSec: endCardTiming.endSec,
            holdAtEnd: Boolean(endCardTiming.holdAtEndBoundary),
          }
        : null,
    [
      endCard.enabled,
      endCardTiming.shouldRender,
      endCardTiming.startSec,
      endCardTiming.endSec,
      endCardTiming.holdAtEndBoundary,
    ]
  );

  const videoFadeTrimRange = useMemo<ExportTrimRange>(
    () => ({
      ...exportTrimRange,
      startSec: 0,
      endSec: masterDurationSec,
      clipDurationSec: masterDurationSec,
      fullDurationSec: masterDurationSec,
    }),
    [exportTrimRange, masterDurationSec]
  );

  const liveFadeConfig = useMemo(
    () =>
      resolveExportFadeConfig({
        exportConfig: {
          trimFadeEdges,
          fadeInEnabled,
          fadeInSec,
          fadeOutEnabled,
          fadeOutSec,
          fadeMode,
        },
        trimRange: exportTrimRange,
      }),
    [trimFadeEdges, fadeInEnabled, fadeInSec, fadeOutEnabled, fadeOutSec, fadeMode, exportTrimRange]
  );

  const viewportCursorClass = isPanning
    ? "cursor-grabbing select-none"
    : canPan
      ? "cursor-grab"
      : "";

  const stageTransform =
    zoom === 1 && pan.x === 0 && pan.y === 0
      ? undefined
      : `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;

  const resolvedMasterBounds = useMemo<MasterTimelineBounds>(
    () =>
      masterBounds ??
      resolveMasterTimeline({
        trimRange: exportTrimRange,
        introDeadAirSec,
        outroDeadAirSec,
      }),
    [masterBounds, exportTrimRange, introDeadAirSec, outroDeadAirSec]
  );

  return (
    <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#161616]">
      {/* Canvas viewport */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Top floating viewport chrome: Left expand + Layer visibility (left) + Safe Area, Zoom & Right expand (right) */}
        <div className="pointer-events-none absolute top-2.5 right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            {!leftSidebarOpen && onOpenLeftSidebar && (
              <button
                type="button"
                onClick={onOpenLeftSidebar}
                className="flex items-center gap-1 rounded-md border border-white/[0.12] bg-[#202020]/95 px-2 py-1 text-[11px] font-medium text-neutral-200 shadow transition hover:border-[#3771C8] hover:text-white"
                title="Expand Content sidebar"
                aria-label="Expand Content sidebar"
              >
                <PanelLeftOpen className="h-3.5 w-3.5 text-[#3771C8]" />
                <span>Content</span>
              </button>
            )}
            <LayerVisibilityBar
              hasBgAsset={hasAnyBgClipAsset}
              hasLogoAsset={Boolean(logoAsset)}
              isBgImageVisible={bgImageVisible}
              isParticlesVisible={isParticlesVisible}
              isLogoVisible={isLogoVisible}
              isVisualizerVisible={isVisualizerVisible}
              isLyricsVisible={isLyricsVisible}
              isTitleCardVisible={isTitleCardVisible}
              isEndCardVisible={isEndCardVisible}
              layerOrder={layerOrder}
              activeStyleLayer={activeStyleLayer}
              onInspectLayer={onInspectLayer}
              onToggleBgVisible={onToggleBgVisible}
              onToggleParticlesVisible={onToggleParticlesVisible}
              onToggleLogoVisible={onToggleLogoVisible}
              onToggleVisualizerVisible={onToggleVisualizerVisible}
              onToggleLyricsVisible={onToggleLyricsVisible}
              onToggleTitleCardVisible={onToggleTitleCardVisible}
              onToggleEndCardVisible={onToggleEndCardVisible}
              onChangeLayerOrder={onChangeLayerOrder}
            />
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
            {aspectRatio === "9:16" && (
              <button
                type="button"
                onClick={() => setShowSafeArea((v) => !v)}
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  showSafeArea
                    ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
                    : "border-white/[0.1] bg-[#202020]/90 text-neutral-400 hover:border-white/[0.2] hover:text-neutral-200"
                }`}
                title="Toggle 9:16 vertical safe-area guide (preview only — never exported)"
              >
                {showSafeArea ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>Safe Area</span>
              </button>
            )}

            <PreviewZoomBar
              zoom={zoom}
              canPan={canPan}
              handMode={handMode}
              isZoomModified={isZoomModified}
              onZoomIn={zoomIn}
              onZoomOut={zoomOut}
              onSelectPreset={setZoomPreset}
              onResetZoom={resetZoom}
              onToggleHandMode={toggleHandMode}
            />

            {!rightSidebarOpen && onOpenRightSidebar && (
              <button
                type="button"
                onClick={onOpenRightSidebar}
                className="flex items-center gap-1 rounded-md border border-white/[0.12] bg-[#202020]/95 px-2 py-1 text-[11px] font-medium text-neutral-200 shadow transition hover:border-[#FF6600] hover:text-white"
                title="Expand Inspector sidebar"
                aria-label="Expand Inspector sidebar"
              >
                <span>Inspector</span>
                <PanelRightOpen className="h-3.5 w-3.5 text-[#FF6600]" />
              </button>
            )}
          </div>
        </div>

        {/* Interactive zoomable & pannable stage viewport */}
        <div
          ref={viewportRef}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          onLostPointerCapture={handleViewportPointerUp}
          onDoubleClick={handleViewportDoubleClick}
          onAuxClick={handleViewportAuxClick}
          className={`flex flex-1 items-center justify-center overflow-hidden px-5 pt-11 pb-5 ${viewportCursorClass}`}
        >
          <div
            ref={stageBoxRef}
            className="flex h-full w-full items-center justify-center"
            style={{ containerType: "size" }}
          >
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onLostPointerCapture={handlePointerUp}
              style={{
                backgroundColor: background.color || "#000000",
                aspectRatio: aspectMetrics.cssAspectRatio,
                transform: stageTransform,
                transformOrigin: "center center",
                ...(aspectRatio === "9:16"
                  ? { height: "min(100cqh, calc(100cqw * 16 / 9))" }
                  : aspectRatio === "1:1"
                    ? { width: "min(100cqw, 100cqh)" }
                    : { width: "min(100cqw, calc(100cqh * 16 / 9), 56rem)" }),
              }}
              className="relative select-none overflow-hidden rounded-lg border border-[#434343] shadow-2xl"
            >
              {/* Background canvas (handles solid color, fit, scale/offset, 13 effects, dim/vignette) */}
              <canvas
                ref={bgCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {/* Snap guides while dragging */}
              {dragTarget && snapX && (
                <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 z-20 w-px -translate-x-1/2 bg-[#FF6600]/90" />
              )}
              {dragTarget && snapYTarget === "center" && (
                <div className="pointer-events-none absolute right-0 left-0 top-1/2 z-20 h-px -translate-y-1/2 bg-[#FF6600]/90" />
              )}

              {/* Interactive draggable overlays (disabled while Hand pan tool is active) */}
              <div className={`absolute inset-0 ${handMode ? "pointer-events-none" : ""}`}>
                {/* Optional Midground Particles Layer */}
                {particles.enabled && (
                  <ParticleOverlay
                    particles={particles}
                    hasAudio={Boolean(audioAsset)}
                    visualizerTrack={visualizerTrack}
                    playbackStore={playbackStore}
                    isPlaying={isPlaying}
                    previewMotionWhenPaused={previewParticlesMotion}
                    trimRange={exportTrimRange}
                    fadeConfig={liveFadeConfig}
                    introDeadAirSec={introDeadAirSec}
                    outroDeadAirSec={outroDeadAirSec}
                    previewZoom={zoom}
                    zIndex={layerZIndex.particles}
                  />
                )}

                {/* Optional draggable Audio Visualizer */}
                {visualizer.enabled && (
                  <VisualizerOverlay
                    visualizer={visualizer}
                    hasAudio={Boolean(audioAsset)}
                    visualizerTrack={visualizerTrack}
                    playbackStore={playbackStore}
                    trimRange={exportTrimRange}
                    fadeConfig={liveFadeConfig}
                    introDeadAirSec={introDeadAirSec}
                    outroDeadAirSec={outroDeadAirSec}
                    titleCard={titleCard}
                    titleCardTiming={titleCardTiming}
                    endCard={endCard}
                    endCardTiming={endCardTiming}
                    isDragging={dragTarget === "visualizer"}
                    previewZoom={zoom}
                    zIndex={layerZIndex.visualizer}
                    onPointerDown={handleVisualizerPointerDown}
                    onDoubleClick={handleVisualizerDoubleClick}
                  />
                )}

                {/* Optional draggable Logo */}
                {logo.enabled && logoAsset && (
                  <div
                    data-stage-overlay="logo"
                    onPointerDown={handleLogoPointerDown}
                    onDoubleClick={handleLogoDoubleClick}
                    style={{
                      left: `${logo.x * 100}%`,
                      top: `${logo.y * 100}%`,
                      width: `${logo.widthPct * 100}%`,
                      opacity: logo.opacity,
                      zIndex: layerZIndex.logo,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none transition-shadow active:cursor-grabbing ${
                      dragTarget === "logo"
                        ? "ring-2 ring-[#00AA00]"
                        : "hover:ring-1 hover:ring-[#00AA00]/70"
                    }`}
                    title="Drag to move logo (double-click to inspect)"
                  >
                    <img
                      src={logoAsset.url}
                      alt="Logo overlay"
                      draggable={false}
                      className="pointer-events-none block h-auto w-full object-contain"
                    />
                  </div>
                )}

                {/* Draggable Lyrics block */}
                {isLyricsVisible && (
                  <LyricsOverlay
                    shiftedCues={shiftedCues}
                    style={style}
                    aspectRatio={aspectRatio}
                    stageSize={stageSize}
                    playbackStore={playbackStore}
                    isPlaying={isPlaying}
                    previewMotionWhenPaused={previewTextMotion}
                    previewZoom={zoom}
                    visualizerTrack={visualizerTrack}
                    charBgImages={loadedCharBgImages}
                    isDragging={dragTarget === "lyrics"}
                    zIndex={layerZIndex.lyrics}
                    audioStartSec={audioStartSec}
                    audioTrimStartSec={exportTrimRange.startSec}
                    audioEndSec={audioEndSec}
                    titleCardWindow={titleCardWindow}
                    endCardWindow={endCardWindow}
                    onPointerDown={handleLyricsPointerDown}
                    onDoubleClick={handleLyricsDoubleClick}
                  />
                )}

                {/* Optional draggable Title Card */}
                {isTitleCardVisible && (
                  <TitleCardOverlay
                    config={titleCard}
                    text={titleCardText}
                    timing={titleCardTiming}
                    stageSize={stageSize}
                    playbackStore={playbackStore}
                    isPlaying={isPlaying}
                    previewMotionWhenPaused={previewTextMotion}
                    previewZoom={zoom}
                    visualizerTrack={visualizerTrack}
                    charBgImages={loadedCharBgImages}
                    isDragging={dragTarget === "titleCard"}
                    isResizing={dragTarget === "titleCardResize"}
                    activeFreeSubtextId={
                      dragTarget === "titleCardSubtext" ? activeSubtextId : null
                    }
                    zIndex={layerZIndex.titleCard}
                    audioStartSec={audioStartSec}
                    audioTrimStartSec={exportTrimRange.startSec}
                    audioEndSec={audioEndSec}
                    forcePinPreview={forcePinTitleCard}
                    suppressedBySiblingPin={Boolean(
                      !isPlaying &&
                        forcePinEndCard &&
                        endCard.enabled &&
                        titleCard.behavior !== "always"
                    )}
                    dragTitle="Drag to reposition Title Card (double-click to inspect)"
                    onPointerDown={handleTitleCardPointerDown}
                    onDoubleClick={handleTitleCardDoubleClick}
                    onResizePointerDown={handleTitleCardResizeDown}
                    onFreeSubtextPointerDown={handleTitleCardFreeSubDown}
                  />
                )}

                {/* Optional draggable End Card */}
                {isEndCardVisible && (
                  <TitleCardOverlay
                    config={endCard}
                    text={endCardText}
                    timing={endCardTiming}
                    stageSize={stageSize}
                    playbackStore={playbackStore}
                    isPlaying={isPlaying}
                    previewMotionWhenPaused={previewTextMotion}
                    previewZoom={zoom}
                    visualizerTrack={visualizerTrack}
                    charBgImages={loadedCharBgImages}
                    isDragging={dragTarget === "endCard"}
                    isResizing={dragTarget === "endCardResize"}
                    activeFreeSubtextId={
                      dragTarget === "endCardSubtext" ? activeSubtextId : null
                    }
                    zIndex={layerZIndex.endCard}
                    audioStartSec={audioStartSec}
                    audioTrimStartSec={exportTrimRange.startSec}
                    audioEndSec={audioEndSec}
                    forcePinPreview={forcePinEndCard}
                    suppressedBySiblingPin={Boolean(
                      !isPlaying && forcePinTitleCard && titleCard.enabled
                    )}
                    dragTitle="Drag to reposition End Card (double-click to inspect)"
                    onPointerDown={handleEndCardPointerDown}
                    onDoubleClick={handleEndCardDoubleClick}
                    onResizePointerDown={handleEndCardResizeDown}
                    onFreeSubtextPointerDown={handleEndCardFreeSubDown}
                  />
                )}
              </div>

              {/* Live Video Fade In / Fade Out Overlay (when fadeMode === "audio-video") */}
              {audioAsset && liveFadeConfig.fadeVideo && (
                <LiveVideoFadeOverlay
                  playbackStore={playbackStore}
                  trimRange={videoFadeTrimRange}
                  fadeConfig={liveFadeConfig}
                />
              )}

              {/* Live Dead Air Indicator Pill (only shown during silent intro/outro padding) */}
              {audioAsset && (audioStartSec > 0.001 || outroDeadAirSec > 0.001) && (
                <LiveDeadAirBadge
                  playbackStore={playbackStore}
                  audioStartSec={audioStartSec}
                  audioEndSec={audioEndSec}
                  outroDeadAirSec={outroDeadAirSec}
                />
              )}

              {/* 9:16 Vertical Safe Area Overlay (preview-only — never exported) */}
              {aspectRatio === "9:16" &&
                (showSafeArea || snapYTarget === "safe-top" || snapYTarget === "safe-bottom") && (
                  <SafeAreaOverlay snapYTarget={snapYTarget} />
                )}

              {/* Paused Auto-Pin Preview Pill (Title or End Card) */}
              {!isPlaying && forcePinTitleCard && titleCard.enabled && (
                <LivePinnedCardBadge
                  label="Title Card"
                  playbackStore={playbackStore}
                  timing={titleCardTiming}
                  onJump={onJumpToPinnedCard}
                  onHide={onHidePinnedCard}
                />
              )}
              {!isPlaying && forcePinEndCard && endCard.enabled && (
                <LivePinnedCardBadge
                  label="End Card"
                  playbackStore={playbackStore}
                  timing={endCardTiming}
                  onJump={onJumpToPinnedCard}
                  onHide={onHidePinnedCard}
                />
              )}

              {/* Subtle helper hint when empty */}
              {!audioAsset && (
                <div className="pointer-events-none absolute top-3 left-3 rounded bg-black/60 px-2.5 py-1 text-[11px] text-neutral-300 backdrop-blur-sm">
                  Upload audio on the left to begin • Drag text, visualizer &amp; logo to position
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Compact Slim Toolbar + 4-Track Interactive NLE Timeline Dock */}
      <TransportBar
        audioAsset={audioAsset}
        waveformPeaks={waveformPeaks}
        isWaveformLoading={isWaveformLoading}
        cues={cues}
        shiftedCues={shiftedCues}
        lyricsVisible={isLyricsVisible}
        playbackStore={playbackStore}
        duration={duration}
        masterBounds={resolvedMasterBounds}
        isPlaying={isPlaying}
        isLoopEnabled={isLoopEnabled}
        volume={volume}
        isMuted={isMuted}
        offsetMs={offsetMs}
        trimFadeEdges={trimFadeEdges}
        fadeInEnabled={fadeInEnabled}
        fadeInSec={fadeInSec}
        fadeOutEnabled={fadeOutEnabled}
        fadeOutSec={fadeOutSec}
        fadeMode={fadeMode}
        timelineSnapEnabled={timelineSnapEnabled}
        trackLocks={trackLocks}
        bgClips={bgClips}
        bgAssets={bgAssets}
        bgAsset={bgAsset}
        bgThumbnails={bgThumbnails}
        selectedBgClipId={selectedBgClipId ?? bgClips[0]?.id ?? null}
        titleCard={titleCard}
        titleCardTiming={titleCardTiming}
        endCard={endCard}
        endCardTiming={endCardTiming}
        onTogglePlay={onTogglePlay}
        onToggleLoop={onToggleLoop}
        onRestart={onRestart}
        onSeek={onSeek}
        onScrubStart={onScrubStart}
        onScrubEnd={onScrubEnd}
        onChangeExport={onChangeExport}
        onChangeFade={onChangeFade}
        onChangeCues={onChangeCues}
        onChangeBgClips={onChangeBgClips}
        onSelectBgClip={onSelectBgClip}
        onQuickAddBgImage={onQuickAddBgImage}
        onQuickAddBgColor={onQuickAddBgColor}
        onSplitBgAtPlayhead={onSplitBgAtPlayhead}
        onDropBgImages={onDropBgImages}
        onDropError={onDropError}
        onToggleTrackLock={onToggleTrackLock}
        onChangeTitleCard={onChangeTitleCard}
        onChangeEndCard={onChangeEndCard}
        onToggleTimelineSnap={onToggleTimelineSnap}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onChangeVolume={onChangeVolume}
        onToggleMute={onToggleMute}
        onChangeOffset={onChangeOffset}
        onInspectLayer={onInspectLayer}
        onOpenLyricsTab={onOpenLyricsTab}
      />
    </main>
  );
});
