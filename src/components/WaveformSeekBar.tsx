import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Magnet, Maximize2, RotateCcw, SlidersHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  type ExportFadeMode,
  type LyricCue,
  type MediaAsset,
} from "../shared/types";
import { findActiveCueIndex, formatTimestamp } from "../shared/subtitles";
import {
  MIN_EXPORT_CLIP_SEC,
  computeWindowRangeFromStart,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../shared/exportTiming";
import {
  HANDLE_SNAP_PX,
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  computeAutoFollowViewStart,
  computeSnappedFadeDrag,
  isTimelineSnapActive,
  normalizeTrimRangePatch,
  resolveFadeControlProps,
  snapLockedWindowToTarget,
  snapTimeToTarget,
  stepZoomLevel,
  timeToViewportRatio,
  viewportRatioToTime,
  zoomAroundAnchor,
  type FadeConfigPatch,
  type TrimRangePatch,
  type WaveformViewport,
} from "../shared/waveform";
import { usePlaybackTime, type PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { FadeControls } from "./FadeControls";
import { WaveformCanvas } from "./WaveformCanvas";
import { WaveformFadeOverlay } from "./WaveformFadeOverlay";

interface WaveformSeekBarProps {
  audioAsset: MediaAsset | null;
  peaks: readonly number[] | null;
  isWaveformLoading?: boolean;
  shiftedCues: LyricCue[];
  activeCueIdx: number;
  playbackStore: PlaybackTimeStore;
  duration: number;
  isPlaying: boolean;
  exportTrimStartSec?: number;
  exportTrimEndSec?: number;
  trimFadeEdges?: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  isLengthLocked?: boolean;
  lockedLengthSec?: number;
  timelineSnapEnabled?: boolean;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeTrimRange?: (patch: TrimRangePatch) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeLengthLock?: (locked: boolean, lengthSec?: number) => void;
  onToggleTimelineSnap?: () => void;
  onEditDragStart?: () => void;
  onEditDragEnd?: () => void;
}

type TrackDragMode = "scrub" | "trim-start" | "trim-end" | "fade-in" | "fade-out" | null;

interface HoverInfo {
  localRatio: number;
  timeSec: number;
  cueIdx: number;
  cueText: string | null;
}

function formatZoomLabel(zoom: number): string {
  const rounded = Math.round(zoom * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}x` : `${rounded.toFixed(1)}x`;
}

/** Isolated 60fps leaf readout so WaveformSeekBar does not re-render on every playback tick. */
const SeekTimeReadout = memo(function SeekTimeReadout({
  playbackStore,
  overrideTimeSec,
}: {
  playbackStore: PlaybackTimeStore;
  overrideTimeSec: number | null;
}) {
  const storeTime = usePlaybackTime(playbackStore);
  const displayTime = overrideTimeSec !== null ? overrideTimeSec : storeTime;
  return (
    <span
      className={`font-mono text-xs ${
        displayTime < -0.005 ? "text-blue-300" : "text-neutral-200"
      }`}
    >
      {displayTime < -0.005 ? `-${formatTimestamp(-displayTime)}` : formatTimestamp(displayTime)}
    </span>
  );
});

/** Isolated 60fps playhead vertical needle. */
const WaveformPlayheadLine = memo(function WaveformPlayheadLine({
  playbackStore,
  overrideTimeSec,
  viewport,
  duration,
  snappedToPlayhead,
}: {
  playbackStore: PlaybackTimeStore;
  overrideTimeSec: number | null;
  viewport: WaveformViewport;
  duration: number;
  snappedToPlayhead: boolean;
}) {
  const storeTime = usePlaybackTime(playbackStore);
  const displayTime = overrideTimeSec !== null ? overrideTimeSec : storeTime;
  const playheadViewportRatio = timeToViewportRatio(displayTime, viewport, duration);
  if (playheadViewportRatio < -0.005 || playheadViewportRatio > 1.005) return null;
  return (
    <div
      className={`pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 -translate-x-1/2 bg-[#FF6600] transition-shadow ${
        snappedToPlayhead
          ? "shadow-[0_0_10px_#FF6600,0_0_4px_#ffffff]"
          : "shadow-[0_0_6px_rgba(255,102,0,0.65)]"
      }`}
      style={{ left: `${Math.max(0, Math.min(100, playheadViewportRatio * 100))}%` }}
    >
      <div className="absolute top-0 left-1/2 h-1.5 w-2 -translate-x-1/2 rounded-b-[2px] bg-[#FF6600]" />
    </div>
  );
});

/** Isolated 60fps playhead indicator inside the zoomed pan scrollbar. */
const ZoomScrollbarPlayhead = memo(function ZoomScrollbarPlayhead({
  playbackStore,
  overrideTimeSec,
  duration,
}: {
  playbackStore: PlaybackTimeStore;
  overrideTimeSec: number | null;
  duration: number;
}) {
  const storeTime = usePlaybackTime(playbackStore);
  const displayTime = overrideTimeSec !== null ? overrideTimeSec : storeTime;
  const ratio = duration > 0 ? Math.max(0, Math.min(1, displayTime / duration)) : 0;
  return (
    <div
      className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-[#FF6600]"
      style={{ left: `${ratio * 100}%` }}
    />
  );
});

export const WaveformSeekBar = memo(function WaveformSeekBar({
  audioAsset,
  peaks,
  isWaveformLoading = false,
  shiftedCues,
  activeCueIdx,
  playbackStore,
  duration,
  isPlaying,
  exportTrimStartSec,
  exportTrimEndSec,
  trimFadeEdges,
  fadeInEnabled = false,
  fadeInSec = DEFAULT_FADE_DURATION_SEC,
  fadeOutEnabled = false,
  fadeOutSec = DEFAULT_FADE_DURATION_SEC,
  fadeMode = "audio",
  isLengthLocked = false,
  lockedLengthSec = 60,
  timelineSnapEnabled = true,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeTrimRange,
  onChangeFade,
  onChangeLengthLock,
  onToggleTimelineSnap,
  onEditDragStart,
  onEditDragEnd,
}: WaveformSeekBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollbarRef = useRef<HTMLDivElement>(null);
  const fadePopoverRef = useRef<HTMLDivElement>(null);

  const [viewport, setViewport] = useState<WaveformViewport>(() => clampViewport(1, 0));
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const [dragMode, setDragMode] = useState<TrackDragMode>(null);
  const [scrubTime, setScrubTime] = useState(0);
  const [snappedToPlayhead, setSnappedToPlayhead] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [fadePopoverOpen, setFadePopoverOpen] = useState(false);
  const panDragRef = useRef({ startClientX: 0, startViewStart: 0 });

  const hasAudio = Boolean(audioAsset && duration > 0);
  const isZoomed = viewport.zoom > WAVEFORM_MIN_ZOOM + 1e-4;
  const isScrubbing = dragMode === "scrub";

  useEffect(() => {
    setViewport(clampViewport(1, 0));
    setHoverInfo(null);
    setFadePopoverOpen(false);
  }, [audioAsset?.id]);

  useEffect(() => {
    if (!fadePopoverOpen) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      if (fadePopoverRef.current && !fadePopoverRef.current.contains(e.target as Node)) {
        setFadePopoverOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDownOutside);
    return () => window.removeEventListener("pointerdown", onPointerDownOutside);
  }, [fadePopoverOpen]);

  // Smooth auto-follow while playing at zoom > 1 (subscribed directly so no React re-renders unless panning)
  useEffect(() => {
    if (!isPlaying || !hasAudio || !isZoomed || dragMode !== null || isPanning) return;
    const syncAutoFollow = () => {
      const playheadRatio = duration > 0 ? playbackStore.getTime() / duration : 0;
      setViewport((prev) => {
        const nextStart = computeAutoFollowViewStart(playheadRatio, prev);
        if (Math.abs(nextStart - prev.viewStart) < 1e-5) return prev;
        return clampViewport(prev.zoom, nextStart);
      });
    };
    syncAutoFollow();
    return playbackStore.subscribe(syncAutoFollow);
  }, [playbackStore, duration, hasAudio, isPlaying, isZoomed, dragMode, isPanning]);

  // Native non-passive wheel listener registered stably via viewportRef (no listener thrashing)
  useEffect(() => {
    const el = trackRef.current;
    if (!el || !hasAudio) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const anchorRatio =
          rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
        const factor = e.deltaY < 0 ? 1.28 : 1 / 1.28;
        setViewport((prev) => zoomAroundAnchor(prev, prev.zoom * factor, anchorRatio));
        return;
      }

      const vp = viewportRef.current;
      if (vp.zoom > WAVEFORM_MIN_ZOOM + 1e-4 && (e.shiftKey || Math.abs(e.deltaX) > 0)) {
        e.preventDefault();
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const span = vp.viewEnd - vp.viewStart;
        const panShift = (rawDelta / 600) * span;
        setViewport((prev) => clampViewport(prev.zoom, prev.viewStart + panShift));
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasAudio]);

  const overrideTimeSec = isScrubbing ? scrubTime : null;

  const exportTrimRange = resolveExportTrimRange({
    trimStartSec: exportTrimStartSec,
    trimEndSec: exportTrimEndSec,
    totalDurationSec: duration,
  });
  const fadeConfig = resolveExportFadeConfig({
    exportConfig: {
      trimFadeEdges,
      fadeInEnabled,
      fadeInSec,
      fadeOutEnabled,
      fadeOutSec,
      fadeMode,
    },
    trimRange: exportTrimRange,
  });
  const fadeProps = resolveFadeControlProps({
    fadeInEnabled: fadeConfig.fadeInSec > 0 && (fadeInEnabled || Boolean(trimFadeEdges)),
    fadeInSec: fadeConfig.fadeInSec > 0 ? fadeConfig.fadeInSec : fadeInSec,
    fadeOutEnabled: fadeConfig.fadeOutSec > 0 && (fadeOutEnabled || Boolean(trimFadeEdges)),
    fadeOutSec: fadeConfig.fadeOutSec > 0 ? fadeConfig.fadeOutSec : fadeOutSec,
    fadeMode,
    resolvedFade: fadeConfig,
  });

  const trimStartTrackRatio = hasAudio
    ? exportTrimRange.startSec / exportTrimRange.fullDurationSec
    : 0;
  const trimEndTrackRatio = hasAudio
    ? exportTrimRange.endSec / exportTrimRange.fullDurationSec
    : 1;

  const trimStartViewportRatio = hasAudio
    ? timeToViewportRatio(exportTrimRange.startSec, viewport, duration)
    : 0;
  const trimEndViewportRatio = hasAudio
    ? timeToViewportRatio(exportTrimRange.endSec, viewport, duration)
    : 1;

  const fadeInEndSec = exportTrimRange.startSec + fadeConfig.fadeInSec;
  const fadeOutStartSec = exportTrimRange.endSec - fadeConfig.fadeOutSec;
  const fadeInEndViewportRatio = hasAudio
    ? timeToViewportRatio(fadeInEndSec, viewport, duration)
    : 0;
  const fadeOutStartViewportRatio = hasAudio
    ? timeToViewportRatio(fadeOutStartSec, viewport, duration)
    : 1;

  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, exportTrimRange.fullDurationSec);

  const visibleCues = useMemo(() => {
    if (!hasAudio || shiftedCues.length === 0) return [];
    const viewStartSec = viewport.viewStart * duration;
    const viewEndSec = viewport.viewEnd * duration;
    const viewSpanSec = Math.max(1e-6, viewEndSec - viewStartSec);

    const items: Array<{
      id: string;
      index: number;
      leftPct: number;
      widthPct: number;
    }> = [];

    for (let i = 0; i < shiftedCues.length; i++) {
      const cue = shiftedCues[i];
      if (cue.endSec < viewStartSec || cue.startSec > viewEndSec) continue;
      const clampedStart = Math.max(viewStartSec, cue.startSec);
      const clampedEnd = Math.min(viewEndSec, cue.endSec);
      const leftPct = ((clampedStart - viewStartSec) / viewSpanSec) * 100;
      const widthPct = Math.max(0.35, ((clampedEnd - clampedStart) / viewSpanSec) * 100);
      items.push({ id: cue.id, index: i, leftPct, widthPct });
    }
    return items;
  }, [hasAudio, shiftedCues, viewport.viewStart, viewport.viewEnd, duration]);

  /** Reads track rect ONCE per pointer event and derives ratio, time, and snap threshold together. */
  const readPointerPosition = (clientX: number, enableSnap: boolean) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !hasAudio) {
      return { localRatio: 0, timeSec: 0, thresholdSec: 0 };
    }
    const localRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const timeSec = viewportRatioToTime(localRatio, viewport, duration);
    const visibleDurationSec = (viewport.viewEnd - viewport.viewStart) * duration;
    const thresholdSec = enableSnap ? (HANDLE_SNAP_PX / rect.width) * visibleDurationSec : 0;
    return { localRatio, timeSec, thresholdSec };
  };

  const emitTrimRange = (nextStart: number, nextEnd: number) => {
    if (!onChangeTrimRange || !hasAudio) return;
    onChangeTrimRange(normalizeTrimRangePatch(nextStart, nextEnd, exportTrimRange.fullDurationSec));
  };

  const emitWindowFromStart = (desiredStart: number) => {
    if (!onChangeTrimRange || !hasAudio) return;
    const win = computeWindowRangeFromStart({
      startSec: desiredStart,
      maxLengthSec: lockedLengthSec,
      totalDurationSec: exportTrimRange.fullDurationSec,
    });
    emitTrimRange(win.startSec, win.endSec);
  };

  const buildHoverFromPos = (localRatio: number, timeSec: number): HoverInfo | null => {
    if (!hasAudio) return null;
    const cueIdx = findActiveCueIndex(shiftedCues, timeSec);
    const cueText = cueIdx !== -1 ? shiftedCues[cueIdx].text.replace(/\s+/g, " ").trim() : null;
    return { localRatio, timeSec, cueIdx, cueText };
  };

  const getZoomButtonAnchor = (): number => {
    if (!hasAudio) return 0.5;
    const t = isScrubbing ? scrubTime : playbackStore.getTime();
    const ratio = timeToViewportRatio(t, viewport, duration);
    if (ratio >= 0 && ratio <= 1) {
      return ratio;
    }
    return 0.5;
  };

  const handleZoomStep = (direction: 1 | -1) => {
    if (!hasAudio) return;
    setViewport((prev) =>
      zoomAroundAnchor(prev, stepZoomLevel(prev.zoom, direction), getZoomButtonAnchor())
    );
  };

  const handleFitFullView = () => {
    setViewport(clampViewport(1, 0));
  };

  const applyActiveDrag = (
    mode: Exclude<TrackDragMode, null>,
    sec: number,
    thresholdSec: number
  ) => {
    if (mode === "scrub") {
      setScrubTime(sec);
      onSeek(sec);
      return;
    }

    if (mode === "trim-start") {
      const liveTime = playbackStore.getTime();
      if (isLengthLocked) {
        const winSnap = snapLockedWindowToTarget({
          desiredStartSec: sec,
          maxLengthSec: lockedLengthSec,
          totalDurationSec: exportTrimRange.fullDurationSec,
          targetSec: liveTime,
          thresholdSec,
        });
        setSnappedToPlayhead(Boolean(winSnap.snappedEdge));
        emitWindowFromStart(winSnap.startSec);
      } else {
        const snapped = snapTimeToTarget(sec, liveTime, thresholdSec);
        const maxStart = exportTrimRange.endSec - minClip;
        const canSnap = snapped.snapped && snapped.value <= maxStart;
        setSnappedToPlayhead(canSnap);
        const targetStart = Math.min(canSnap ? snapped.value : sec, maxStart);
        emitTrimRange(targetStart, exportTrimRange.endSec);
      }
      return;
    }

    if (mode === "trim-end") {
      const liveTime = playbackStore.getTime();
      if (isLengthLocked) onChangeLengthLock?.(false);
      const snapped = snapTimeToTarget(sec, liveTime, thresholdSec);
      const minEnd = exportTrimRange.startSec + minClip;
      const canSnap = snapped.snapped && snapped.value >= minEnd;
      setSnappedToPlayhead(canSnap);
      emitTrimRange(exportTrimRange.startSec, Math.max(canSnap ? snapped.value : sec, minEnd));
      return;
    }

    if ((mode === "fade-in" || mode === "fade-out") && onChangeFade) {
      const side = mode === "fade-in" ? "in" : "out";
      const result = computeSnappedFadeDrag({
        side,
        rawTimeSec: sec,
        trimStartSec: exportTrimRange.startSec,
        trimEndSec: exportTrimRange.endSec,
        clipDurationSec: exportTrimRange.clipDurationSec,
        playheadSec: playbackStore.getTime(),
        snapThresholdSec: thresholdSec,
        otherFadeSec: side === "in" ? fadeConfig.fadeOutSec : fadeConfig.fadeInSec,
      });
      setSnappedToPlayhead(result.snapped);
      onChangeFade(result.patch);
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    e.preventDefault();
    const { localRatio, timeSec } = readPointerPosition(e.clientX, false);
    setDragMode("scrub");
    setScrubTime(timeSec);
    setHoverInfo(buildHoverFromPos(localRatio, timeSec));
    onScrubStart?.();
    onSeek(timeSec);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const startHandleDrag = (
    mode: Exclude<TrackDragMode, null | "scrub">,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!hasAudio) return;
    e.preventDefault();
    e.stopPropagation();
    if (mode === "trim-end" && isLengthLocked) {
      onChangeLengthLock?.(false);
    }
    setDragMode(mode);
    onEditDragStart?.();
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    const enableSnap = isTimelineSnapActive(timelineSnapEnabled, e.shiftKey);
    const { localRatio, timeSec, thresholdSec } = readPointerPosition(e.clientX, enableSnap);
    setHoverInfo(buildHoverFromPos(localRatio, timeSec));
    if (!dragMode) return;
    applyActiveDrag(dragMode, timeSec, thresholdSec);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode) return;
    const finishedMode = dragMode;
    setDragMode(null);
    setSnappedToPlayhead(false);

    if (finishedMode === "scrub") {
      const { timeSec } = readPointerPosition(e.clientX, false);
      setScrubTime(timeSec);
      if (onScrubEnd) {
        onScrubEnd(timeSec);
      } else {
        onSeek(timeSec);
      }
    } else {
      onEditDragEnd?.();
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    e.currentTarget.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      handleZoomStep(1);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      handleZoomStep(-1);
    } else if (e.key === "0") {
      e.preventDefault();
      handleFitFullView();
    }
  };

  const handleScrollbarTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZoomed) return;
    e.preventDefault();
    const rect = scrollbarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const span = viewport.viewEnd - viewport.viewStart;
    const nextVp = clampViewport(viewport.zoom, clickRatio - span / 2);
    setViewport(nextVp);
    panDragRef.current = { startClientX: e.clientX, startViewStart: nextVp.viewStart };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleScrollbarThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZoomed) return;
    e.preventDefault();
    e.stopPropagation();
    panDragRef.current = { startClientX: e.clientX, startViewStart: viewport.viewStart };
    setIsPanning(true);
    scrollbarRef.current?.setPointerCapture(e.pointerId);
  };

  const handleScrollbarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    const rect = scrollbarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const deltaRatio = (e.clientX - panDragRef.current.startClientX) / rect.width;
    setViewport((prev) =>
      clampViewport(prev.zoom, panDragRef.current.startViewStart + deltaRatio)
    );
  };

  const handleScrollbarPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    setIsPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const hasCueLane = shiftedCues.length > 0;
  const trimStartPct = trimStartViewportRatio * 100;
  const trimEndPct = trimEndViewportRatio * 100;
  const fadeInEndPct = fadeInEndViewportRatio * 100;
  const fadeOutStartPct = fadeOutStartViewportRatio * 100;

  const showTrimStartHandle =
    hasAudio &&
    Boolean(onChangeTrimRange) &&
    trimStartViewportRatio >= -0.02 &&
    trimStartViewportRatio <= 1.02;
  const showTrimEndHandle =
    hasAudio &&
    Boolean(onChangeTrimRange) &&
    trimEndViewportRatio >= -0.02 &&
    trimEndViewportRatio <= 1.02;
  const showFadeInHandle =
    hasAudio &&
    Boolean(onChangeFade) &&
    fadeInEndViewportRatio >= -0.02 &&
    fadeInEndViewportRatio <= 1.02;
  const showFadeOutHandle =
    hasAudio &&
    Boolean(onChangeFade) &&
    fadeOutStartViewportRatio >= -0.02 &&
    fadeOutStartViewportRatio <= 1.02;

  const fadeSummaryLabel = (() => {
    if (!fadeConfig.hasAnyFade) return "Fade";
    const parts: string[] = [];
    if (fadeConfig.fadeInSec > 0) parts.push(`In ${fadeConfig.fadeInSec.toFixed(1)}s`);
    if (fadeConfig.fadeOutSec > 0) parts.push(`Out ${fadeConfig.fadeOutSec.toFixed(1)}s`);
    return parts.join(" • ");
  })();

  const activeTooltip = (() => {
    if (!hasAudio) return null;
    if (dragMode === "trim-start") {
      return {
        anchorPct: Math.max(6, Math.min(94, trimStartPct)),
        primary: `Trim Start ${formatTimestamp(exportTrimRange.startSec)}`,
        secondary: snappedToPlayhead ? "Snapped" : null,
      };
    }
    if (dragMode === "trim-end") {
      return {
        anchorPct: Math.max(6, Math.min(94, trimEndPct)),
        primary: `Trim End ${formatTimestamp(exportTrimRange.endSec)}`,
        secondary: snappedToPlayhead ? "Snapped" : null,
      };
    }
    if (dragMode === "fade-in") {
      return {
        anchorPct: Math.max(6, Math.min(94, fadeInEndPct)),
        primary:
          fadeConfig.fadeInSec > 0 ? `Fade In ${fadeConfig.fadeInSec.toFixed(1)}s` : "Fade In Off",
        secondary: snappedToPlayhead ? "Snapped" : null,
      };
    }
    if (dragMode === "fade-out") {
      return {
        anchorPct: Math.max(6, Math.min(94, fadeOutStartPct)),
        primary:
          fadeConfig.fadeOutSec > 0
            ? `Fade Out ${fadeConfig.fadeOutSec.toFixed(1)}s`
            : "Fade Out Off",
        secondary: snappedToPlayhead ? "Snapped" : null,
      };
    }
    if (hoverInfo) {
      return {
        anchorPct: Math.max(6, Math.min(94, hoverInfo.localRatio * 100)),
        primary: formatTimestamp(hoverInfo.timeSec),
        secondary: hoverInfo.cueText,
      };
    }
    return null;
  })();

  return (
    <div className="mb-2.5 space-y-1.5">
      {/* Compact timestamp, Trim/Fade quick controls, & Zoom controls header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SeekTimeReadout playbackStore={playbackStore} overrideTimeSec={overrideTimeSec} />

          {hasAudio && onChangeTrimRange && (
            <div className="flex items-center gap-1 rounded border border-[#383838] bg-[#181818] px-1 py-0.5">
              <button
                type="button"
                onClick={() => {
                  const clamped = Math.max(0, Math.min(duration, playbackStore.getTime()));
                  if (isLengthLocked) {
                    emitWindowFromStart(clamped);
                  } else {
                    emitTrimRange(
                      Math.min(clamped, exportTrimRange.endSec - minClip),
                      exportTrimRange.endSec
                    );
                  }
                }}
                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white"
                title="Set Trim Start (In) to current playhead"
              >
                In
              </button>
              <button
                type="button"
                onClick={() => {
                  const clamped = Math.max(0, Math.min(duration, playbackStore.getTime()));
                  if (isLengthLocked) onChangeLengthLock?.(false);
                  emitTrimRange(
                    exportTrimRange.startSec,
                    Math.max(clamped, exportTrimRange.startSec + minClip)
                  );
                }}
                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white"
                title="Set Trim End (Out) to current playhead"
              >
                Out
              </button>
              {(exportTrimRange.isTrimmed || isLengthLocked) && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeLengthLock?.(false);
                    onChangeTrimRange({ trimStartSec: undefined, trimEndSec: undefined });
                  }}
                  className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-emerald-300 transition hover:bg-[#00AA00]/20 hover:text-emerald-100"
                  title="Reset Start & End trim to full song"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Full</span>
                </button>
              )}
            </div>
          )}

          {hasAudio && onChangeFade && (
            <div ref={fadePopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setFadePopoverOpen((v) => !v)}
                className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                  fadeConfig.hasAnyFade || fadePopoverOpen
                    ? "border-[#FF6600]/65 bg-[#FF6600]/15 text-amber-100 hover:bg-[#FF6600]/25"
                    : "border-[#383838] bg-[#181818] text-neutral-300 hover:border-[#555] hover:text-white"
                }`}
                title="Configure Fade In / Fade Out duration and Audio / Video fade mode"
              >
                <SlidersHorizontal className="h-2.5 w-2.5" />
                <span>{fadeSummaryLabel}</span>
                {fadeConfig.fadeVideo && (
                  <span className="rounded bg-[#3771C8]/40 px-1 text-[9px] text-blue-100">
                    A+V
                  </span>
                )}
              </button>

              {fadePopoverOpen && (
                <div className="absolute bottom-full left-0 z-40 mb-1.5 w-[272px] rounded-lg border border-[#4a4a4a] bg-[#1c1d23] p-2.5 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-300">
                      Fade In &amp; Fade Out
                    </span>
                    <span className="text-[9px] text-neutral-500">Or drag waveform corners</span>
                  </div>
                  <FadeControls
                    {...fadeProps}
                    maxFadeSec={exportTrimRange.clipDurationSec}
                    onChangeFade={onChangeFade}
                  />
                </div>
              )}
            </div>
          )}
          {hasAudio && onToggleTimelineSnap && (
            <button
              type="button"
              onClick={onToggleTimelineSnap}
              aria-pressed={timelineSnapEnabled}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                timelineSnapEnabled
                  ? "border-[#FF6600]/65 bg-[#FF6600]/15 text-amber-100 hover:bg-[#FF6600]/25"
                  : "border-[#383838] bg-[#181818] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
              }`}
              title={
                timelineSnapEnabled
                  ? "Timeline snap to playhead is ON (click to disable; hold Shift while dragging to bypass)"
                  : "Timeline snap to playhead is OFF (click to enable; hold Shift while dragging to temporarily snap)"
              }
            >
              <Magnet className="h-2.5 w-2.5" />
              <span>Snap</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasAudio && (
            <div
              className="flex items-center gap-1 rounded border border-[#383838] bg-[#181818] px-1 py-0.5"
              aria-label="Waveform zoom controls"
            >
              <button
                type="button"
                disabled={viewport.zoom <= WAVEFORM_MIN_ZOOM + 1e-4}
                onClick={() => handleZoomStep(-1)}
                className="flex h-5 w-5 items-center justify-center rounded text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                title="Zoom out waveform (Ctrl+Scroll down)"
                aria-label="Zoom out waveform"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <span className="min-w-[30px] text-center font-mono text-[10px] text-neutral-300">
                {formatZoomLabel(viewport.zoom)}
              </span>
              <button
                type="button"
                disabled={viewport.zoom >= WAVEFORM_MAX_ZOOM - 1e-4}
                onClick={() => handleZoomStep(1)}
                className="flex h-5 w-5 items-center justify-center rounded text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                title="Zoom in waveform (Ctrl+Scroll up)"
                aria-label="Zoom in waveform"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <div className="mx-0.5 h-3 w-px bg-[#343434]" />
              <button
                type="button"
                disabled={!isZoomed}
                onClick={handleFitFullView}
                className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10px] font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                  isZoomed
                    ? "bg-[#3771C8]/25 text-blue-100 hover:bg-[#3771C8]/40"
                    : "text-neutral-400"
                }`}
                title="Full view — fit entire song (1x)"
                aria-label="Reset waveform zoom to full view"
              >
                <Maximize2 className="h-2.5 w-2.5" />
                <span>Fit</span>
              </button>
            </div>
          )}

          <span className="font-mono text-xs text-neutral-400">{formatTimestamp(duration)}</span>
        </div>
      </div>

      {/* Main ~44px mirrored waveform seek bar (role="group" avoids invalid nested ARIA sliders) */}
      <div className="relative">
        {activeTooltip && (
          <div
            style={{ left: `${activeTooltip.anchorPct}%` }}
            className="pointer-events-none absolute -top-7 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded border border-[#4a4a4a] bg-[#121318]/95 px-2 py-0.5 shadow-lg backdrop-blur-sm"
          >
            <span className="font-mono text-[10px] font-semibold text-[#FF6600]">
              {activeTooltip.primary}
            </span>
            {activeTooltip.secondary && (
              <>
                <span className="h-2.5 w-px bg-[#444]" />
                <span className="max-w-[240px] truncate text-[10px] text-neutral-200">
                  {activeTooltip.secondary}
                </span>
              </>
            )}
          </div>
        )}

        <div
          ref={trackRef}
          role="group"
          aria-label="Audio waveform timeline"
          tabIndex={hasAudio ? 0 : -1}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={handleTrackPointerUp}
          onPointerLeave={() => {
            if (!dragMode) setHoverInfo(null);
          }}
          onKeyDown={handleKeyDown}
          className={`group relative h-11 w-full touch-none select-none overflow-hidden rounded-md border bg-[#18191f] transition-colors focus:border-[#3771C8] focus:outline-none ${
            hasAudio
              ? "cursor-pointer border-[#353740] hover:border-[#4b4e5a]"
              : "cursor-not-allowed border-[#2c2c2c] opacity-55"
          }`}
        >
          <WaveformCanvas
            peaks={peaks}
            isLoading={isWaveformLoading}
            variant="seek"
            viewStartRatio={viewport.viewStart}
            viewEndRatio={viewport.viewEnd}
            playbackStore={playbackStore}
            duration={duration}
            overrideTimeSec={overrideTimeSec}
            trimStartRatio={trimStartTrackRatio}
            trimEndRatio={trimEndTrackRatio}
            isTrimmed={exportTrimRange.isTrimmed}
            bottomPaddingPx={hasCueLane ? 6 : 0}
          />

          {hasAudio && fadeConfig.hasAnyFade && (
            <WaveformFadeOverlay
              trimStartPct={trimStartPct}
              trimEndPct={trimEndPct}
              fadeInEndPct={fadeInEndPct}
              fadeOutStartPct={fadeOutStartPct}
              hasFadeIn={fadeConfig.fadeInSec > 0}
              hasFadeOut={fadeConfig.fadeOutSec > 0}
              bottomInsetPx={hasCueLane ? 6 : 0}
            />
          )}

          {hasAudio && exportTrimRange.isTrimmed && (
            <>
              {trimStartViewportRatio > 0 && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 left-0 bg-black/40"
                  style={{ width: `${Math.min(100, trimStartPct)}%` }}
                />
              )}
              {trimEndViewportRatio < 1 && (
                <div
                  className="pointer-events-none absolute top-0 right-0 bottom-0 bg-black/40"
                  style={{ width: `${Math.min(100, (1 - trimEndViewportRatio) * 100)}%` }}
                />
              )}
            </>
          )}

          {hasAudio && hasCueLane && (
            <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-1.5 border-t border-white/5 bg-black/25">
              {visibleCues.map((cue) => {
                const isActive = cue.index === activeCueIdx;
                const isHovered = hoverInfo?.cueIdx === cue.index;
                return (
                  <div
                    key={cue.id}
                    style={{
                      left: `${cue.leftPct}%`,
                      width: `${cue.widthPct}%`,
                    }}
                    className={`absolute top-px bottom-px rounded-[1px] transition-colors ${
                      isActive ? "bg-[#FF6600]/90" : isHovered ? "bg-white/55" : "bg-white/22"
                    }`}
                  />
                );
              })}
            </div>
          )}

          {hoverInfo && hasAudio && !dragMode && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-white/45"
              style={{ left: `${hoverInfo.localRatio * 100}%` }}
            />
          )}

          {/* Draggable Trim Start Bracket Handle */}
          {showTrimStartHandle && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Trim start handle"
              aria-valuemin={0}
              aria-valuemax={Math.round(exportTrimRange.endSec - minClip)}
              aria-valuenow={Math.round(exportTrimRange.startSec)}
              onPointerDown={(e) => startHandleDrag("trim-start", e)}
              style={{ left: `${Math.max(0, Math.min(100, trimStartPct))}%` }}
              className={`group/trimstart absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize focus:outline-none ${
                trimStartPct <= 1 ? "translate-x-0" : "-translate-x-1/2"
              }`}
              title={`Drag to trim Start (${formatTimestamp(exportTrimRange.startSec)}) • ${
                timelineSnapEnabled
                  ? "Snaps to playhead while dragging (hold Shift to bypass)"
                  : "Snap off (hold Shift while dragging to snap)"
              }`}
            >
              <div
                className={`absolute top-0 bottom-0 transition-all ${
                  trimStartPct <= 1 ? "left-0" : "left-1/2 -translate-x-1/2"
                } ${
                  dragMode === "trim-start"
                    ? "w-[3px] bg-[#00cc44]"
                    : exportTrimRange.trimStartActive
                      ? "w-[2px] bg-[#00AA00] group-hover/trimstart:w-[3px] group-hover/trimstart:bg-[#00cc44]"
                      : "w-[2px] bg-[#00AA00]/55 opacity-60 group-hover:opacity-100 group-hover/trimstart:w-[3px] group-hover/trimstart:bg-[#00cc44]"
                }`}
              >
                <div className="absolute top-0 left-0 h-[2px] w-2 bg-current" />
                <div className="absolute bottom-0 left-0 h-[2px] w-2 bg-current" />
              </div>
            </div>
          )}

          {/* Draggable Trim End Bracket Handle */}
          {showTrimEndHandle && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Trim end handle"
              aria-valuemin={Math.round(exportTrimRange.startSec + minClip)}
              aria-valuemax={Math.round(exportTrimRange.fullDurationSec)}
              aria-valuenow={Math.round(exportTrimRange.endSec)}
              onPointerDown={(e) => startHandleDrag("trim-end", e)}
              style={{ left: `${Math.max(0, Math.min(100, trimEndPct))}%` }}
              className={`group/trimend absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize focus:outline-none ${
                trimEndPct >= 99 ? "-translate-x-full" : "-translate-x-1/2"
              }`}
              title={`Drag to trim End (${formatTimestamp(exportTrimRange.endSec)}) • ${
                timelineSnapEnabled
                  ? "Snaps to playhead while dragging (hold Shift to bypass)"
                  : "Snap off (hold Shift while dragging to snap)"
              }`}
            >
              <div
                className={`absolute top-0 bottom-0 transition-all ${
                  trimEndPct >= 99 ? "right-0" : "left-1/2 -translate-x-1/2"
                } ${
                  dragMode === "trim-end"
                    ? "w-[3px] bg-[#00cc44]"
                    : exportTrimRange.trimEndActive
                      ? "w-[2px] bg-[#00AA00] group-hover/trimend:w-[3px] group-hover/trimend:bg-[#00cc44]"
                      : "w-[2px] bg-[#00AA00]/55 opacity-60 group-hover:opacity-100 group-hover/trimend:w-[3px] group-hover/trimend:bg-[#00cc44]"
                }`}
              >
                <div className="absolute top-0 right-0 h-[2px] w-2 bg-current" />
                <div className="absolute right-0 bottom-0 h-[2px] w-2 bg-current" />
              </div>
            </div>
          )}

          {/* Draggable Top-Corner Fade In Handle */}
          {showFadeInHandle && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Fade in duration handle"
              aria-valuemin={0}
              aria-valuemax={Math.round(MAX_FADE_DURATION_SEC * 10)}
              aria-valuenow={Math.round(fadeConfig.fadeInSec * 10)}
              onPointerDown={(e) => startHandleDrag("fade-in", e)}
              style={{
                left:
                  fadeConfig.fadeInSec > 0
                    ? `${Math.max(0.8, Math.min(99.2, fadeInEndPct))}%`
                    : `calc(${Math.max(0, Math.min(96, trimStartPct))}% + 10px)`,
              }}
              className={`absolute top-0 z-25 flex h-3.5 w-3.5 -translate-x-1/2 cursor-ew-resize items-start justify-center transition-opacity focus:opacity-100 focus:outline-none ${
                fadeConfig.fadeInSec > 0 || dragMode === "fade-in"
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-85 hover:!opacity-100"
              }`}
              title={
                fadeConfig.fadeInSec > 0
                  ? `Drag Fade In (${fadeConfig.fadeInSec.toFixed(1)}s) • Drag left to turn off`
                  : "Drag right to add Fade In"
              }
            >
              <span
                className={`mt-0.5 h-2.5 w-2.5 rounded-full border shadow transition-transform ${
                  dragMode === "fade-in"
                    ? "scale-125 border-white bg-[#FF6600]"
                    : fadeConfig.fadeInSec > 0
                      ? "border-amber-100 bg-[#f59e0b] hover:scale-115"
                      : "border-amber-200/80 bg-[#2b2d38] hover:scale-115 hover:bg-[#f59e0b]"
                }`}
              />
            </div>
          )}

          {/* Draggable Top-Corner Fade Out Handle */}
          {showFadeOutHandle && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Fade out duration handle"
              aria-valuemin={0}
              aria-valuemax={Math.round(MAX_FADE_DURATION_SEC * 10)}
              aria-valuenow={Math.round(fadeConfig.fadeOutSec * 10)}
              onPointerDown={(e) => startHandleDrag("fade-out", e)}
              style={{
                left:
                  fadeConfig.fadeOutSec > 0
                    ? `${Math.max(0.8, Math.min(99.2, fadeOutStartPct))}%`
                    : `calc(${Math.max(4, Math.min(100, trimEndPct))}% - 10px)`,
              }}
              className={`absolute top-0 z-25 flex h-3.5 w-3.5 -translate-x-1/2 cursor-ew-resize items-start justify-center transition-opacity focus:opacity-100 focus:outline-none ${
                fadeConfig.fadeOutSec > 0 || dragMode === "fade-out"
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-85 hover:!opacity-100"
              }`}
              title={
                fadeConfig.fadeOutSec > 0
                  ? `Drag Fade Out (${fadeConfig.fadeOutSec.toFixed(1)}s) • Drag right to turn off`
                  : "Drag left to add Fade Out"
              }
            >
              <span
                className={`mt-0.5 h-2.5 w-2.5 rounded-full border shadow transition-transform ${
                  dragMode === "fade-out"
                    ? "scale-125 border-white bg-[#FF6600]"
                    : fadeConfig.fadeOutSec > 0
                      ? "border-amber-100 bg-[#f59e0b] hover:scale-115"
                      : "border-amber-200/80 bg-[#2b2d38] hover:scale-115 hover:bg-[#f59e0b]"
                }`}
              />
            </div>
          )}

          {/* Brand Orange Vertical Playhead Line */}
          {hasAudio && (
            <WaveformPlayheadLine
              playbackStore={playbackStore}
              overrideTimeSec={overrideTimeSec}
              viewport={viewport}
              duration={duration}
              snappedToPlayhead={snappedToPlayhead}
            />
          )}
        </div>
      </div>

      {/* Slim Horizontal Pan Scrollbar (shown only when zoomed > 1x) */}
      {hasAudio && isZoomed && (
        <div
          ref={scrollbarRef}
          onPointerDown={handleScrollbarTrackPointerDown}
          onPointerMove={handleScrollbarPointerMove}
          onPointerUp={handleScrollbarPointerUp}
          onPointerCancel={handleScrollbarPointerUp}
          className="relative h-2 w-full cursor-pointer touch-none select-none rounded-full bg-[#15161b] ring-1 ring-[#30323a]"
          title="Drag to pan zoomed waveform (or Shift+Scroll)"
        >
          <div
            onPointerDown={handleScrollbarThumbPointerDown}
            style={{
              left: `${viewport.viewStart * 100}%`,
              width: `${Math.max(4, (viewport.viewEnd - viewport.viewStart) * 100)}%`,
            }}
            className={`absolute top-0 bottom-0 rounded-full transition-colors ${
              isPanning
                ? "cursor-grabbing bg-[#3771C8]"
                : "cursor-grab bg-[#4d5364] hover:bg-[#3771C8]/90"
            }`}
          />
          <ZoomScrollbarPlayhead
            playbackStore={playbackStore}
            overrideTimeSec={overrideTimeSec}
            duration={duration}
          />
        </div>
      )}
    </div>
  );
});
