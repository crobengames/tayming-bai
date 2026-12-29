import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, RotateCcw, SlidersHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  MIN_FADE_DURATION_SEC,
  type ExportFadeMode,
  type LyricCue,
  type MediaAsset,
} from "../shared/types";
import { findActiveCueIndex, formatTimestamp } from "../shared/subtitles";
import {
  MIN_EXPORT_CLIP_SEC,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../shared/exportTiming";
import {
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  computeAutoFollowViewStart,
  snapTimeToTarget,
  stepZoomLevel,
  timeToViewportRatio,
  viewportRatioToTime,
  zoomAroundAnchor,
  type WaveformViewport,
} from "../shared/waveform";
import { WaveformCanvas } from "./WaveformCanvas";
import { WaveformFadeOverlay } from "./WaveformFadeOverlay";
import { FadeControls, type FadeConfigPatch } from "./FadeControls";

const HANDLE_SNAP_PX = 8;

interface WaveformSeekBarProps {
  audioAsset: MediaAsset | null;
  peaks: readonly number[] | null;
  isWaveformLoading?: boolean;
  shiftedCues: LyricCue[];
  activeCueIdx: number;
  currentTime: number;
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
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeTrimRange?: (patch: { trimStartSec?: number; trimEndSec?: number }) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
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

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function WaveformSeekBar({
  audioAsset,
  peaks,
  isWaveformLoading = false,
  shiftedCues,
  activeCueIdx,
  currentTime,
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
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeTrimRange,
  onChangeFade,
  onEditDragStart,
  onEditDragEnd,
}: WaveformSeekBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollbarRef = useRef<HTMLDivElement>(null);
  const fadePopoverRef = useRef<HTMLDivElement>(null);

  const [viewport, setViewport] = useState<WaveformViewport>(() => clampViewport(1, 0));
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

  // Reset zoom & popover whenever the loaded audio track changes
  useEffect(() => {
    setViewport(clampViewport(1, 0));
    setHoverInfo(null);
    setFadePopoverOpen(false);
  }, [audioAsset?.id]);

  // Close Fade popover on outside click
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

  // Smooth auto-follow while playing at zoom > 1
  useEffect(() => {
    if (!isPlaying || !hasAudio || !isZoomed || dragMode !== null || isPanning) return;
    const playheadRatio = duration > 0 ? currentTime / duration : 0;
    setViewport((prev) => {
      const nextStart = computeAutoFollowViewStart(playheadRatio, prev);
      if (Math.abs(nextStart - prev.viewStart) < 1e-5) return prev;
      return clampViewport(prev.zoom, nextStart);
    });
  }, [currentTime, duration, hasAudio, isPlaying, isZoomed, dragMode, isPanning]);

  // Native non-passive wheel listener: Ctrl+Wheel zooms anchored at cursor; Shift+Wheel / deltaX pans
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

      if (viewport.zoom > WAVEFORM_MIN_ZOOM + 1e-4 && (e.shiftKey || Math.abs(e.deltaX) > 0)) {
        e.preventDefault();
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const span = viewport.viewEnd - viewport.viewStart;
        const panShift = (rawDelta / 600) * span;
        setViewport((prev) => clampViewport(prev.zoom, prev.viewStart + panShift));
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasAudio, viewport.zoom, viewport.viewStart, viewport.viewEnd]);

  const displayTime = isScrubbing ? scrubTime : currentTime;
  const playheadTrackRatio = hasAudio ? Math.max(0, Math.min(1, displayTime / duration)) : 0;
  const playheadViewportRatio = hasAudio
    ? timeToViewportRatio(displayTime, viewport, duration)
    : 0;
  const isPlayheadVisible = playheadViewportRatio >= -0.005 && playheadViewportRatio <= 1.005;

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

  const trimStartTrackRatio =
    hasAudio ? exportTrimRange.startSec / exportTrimRange.fullDurationSec : 0;
  const trimEndTrackRatio =
    hasAudio ? exportTrimRange.endSec / exportTrimRange.fullDurationSec : 1;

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

  const computeLocalRatio = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const getSnapThresholdSec = (bypassSnap: boolean): number => {
    if (bypassSnap || !hasAudio) return 0;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const visibleDurationSec = (viewport.viewEnd - viewport.viewStart) * duration;
    return (HANDLE_SNAP_PX / rect.width) * visibleDurationSec;
  };

  const emitTrimRange = (nextStart: number, nextEnd: number) => {
    if (!onChangeTrimRange || !hasAudio) return;
    const clampedStart = round2(
      Math.max(0, Math.min(exportTrimRange.fullDurationSec - minClip, nextStart))
    );
    const clampedEnd = round2(
      Math.max(clampedStart + minClip, Math.min(exportTrimRange.fullDurationSec, nextEnd))
    );
    const isFullStart = clampedStart <= 0.01;
    const isFullEnd = clampedEnd >= exportTrimRange.fullDurationSec - 0.01;
    onChangeTrimRange({
      trimStartSec: isFullStart ? undefined : clampedStart,
      trimEndSec: isFullEnd ? undefined : clampedEnd,
    });
  };

  const buildHoverInfo = (clientX: number): HoverInfo | null => {
    if (!hasAudio) return null;
    const localRatio = computeLocalRatio(clientX);
    const timeSec = viewportRatioToTime(localRatio, viewport, duration);
    const cueIdx = findActiveCueIndex(shiftedCues, timeSec);
    const cueText = cueIdx !== -1 ? shiftedCues[cueIdx].text.replace(/\s+/g, " ").trim() : null;
    return { localRatio, timeSec, cueIdx, cueText };
  };

  const getZoomButtonAnchor = (): number => {
    if (!hasAudio) return 0.5;
    if (playheadViewportRatio >= 0 && playheadViewportRatio <= 1) {
      return playheadViewportRatio;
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
    clientX: number,
    shiftKey: boolean
  ) => {
    const localRatio = computeLocalRatio(clientX);
    const sec = viewportRatioToTime(localRatio, viewport, duration);
    const thresholdSec = getSnapThresholdSec(shiftKey);

    if (mode === "scrub") {
      setScrubTime(sec);
      onSeek(sec);
      return;
    }

    if (mode === "trim-start") {
      const snapped = snapTimeToTarget(sec, currentTime, thresholdSec);
      const maxStart = exportTrimRange.endSec - minClip;
      const canSnap = snapped.snapped && snapped.value <= maxStart;
      setSnappedToPlayhead(canSnap);
      emitTrimRange(Math.min(canSnap ? snapped.value : sec, maxStart), exportTrimRange.endSec);
      return;
    }

    if (mode === "trim-end") {
      const snapped = snapTimeToTarget(sec, currentTime, thresholdSec);
      const minEnd = exportTrimRange.startSec + minClip;
      const canSnap = snapped.snapped && snapped.value >= minEnd;
      setSnappedToPlayhead(canSnap);
      emitTrimRange(exportTrimRange.startSec, Math.max(canSnap ? snapped.value : sec, minEnd));
      return;
    }

    if (mode === "fade-in" && onChangeFade) {
      const maxFade = Math.min(
        MAX_FADE_DURATION_SEC,
        Math.max(0, exportTrimRange.clipDurationSec - fadeConfig.fadeOutSec)
      );
      const snappedPlayhead = snapTimeToTarget(sec, currentTime, thresholdSec);
      let targetSec = sec;
      let didSnapPlayhead = false;
      if (
        snappedPlayhead.snapped &&
        snappedPlayhead.value >= exportTrimRange.startSec &&
        snappedPlayhead.value <= exportTrimRange.startSec + maxFade
      ) {
        targetSec = snappedPlayhead.value;
        didSnapPlayhead = true;
      }
      setSnappedToPlayhead(didSnapPlayhead);

      let dur = Math.max(0, Math.min(maxFade, targetSec - exportTrimRange.startSec));
      if (!didSnapPlayhead && !shiftKey && dur > 0) {
        const halfSec = Math.round(dur * 2) / 2;
        if (Math.abs(dur - halfSec) <= Math.min(0.12, thresholdSec * 0.6)) {
          dur = halfSec;
        }
      }

      if (dur < MIN_FADE_DURATION_SEC) {
        onChangeFade({ fadeInEnabled: false, trimFadeEdges: false });
      } else {
        onChangeFade({
          fadeInEnabled: true,
          fadeInSec: Math.max(MIN_FADE_DURATION_SEC, round1(dur)),
          trimFadeEdges: false,
        });
      }
      return;
    }

    if (mode === "fade-out" && onChangeFade) {
      const maxFade = Math.min(
        MAX_FADE_DURATION_SEC,
        Math.max(0, exportTrimRange.clipDurationSec - fadeConfig.fadeInSec)
      );
      const snappedPlayhead = snapTimeToTarget(sec, currentTime, thresholdSec);
      let targetSec = sec;
      let didSnapPlayhead = false;
      if (
        snappedPlayhead.snapped &&
        snappedPlayhead.value <= exportTrimRange.endSec &&
        snappedPlayhead.value >= exportTrimRange.endSec - maxFade
      ) {
        targetSec = snappedPlayhead.value;
        didSnapPlayhead = true;
      }
      setSnappedToPlayhead(didSnapPlayhead);

      let dur = Math.max(0, Math.min(maxFade, exportTrimRange.endSec - targetSec));
      if (!didSnapPlayhead && !shiftKey && dur > 0) {
        const halfSec = Math.round(dur * 2) / 2;
        if (Math.abs(dur - halfSec) <= Math.min(0.12, thresholdSec * 0.6)) {
          dur = halfSec;
        }
      }

      if (dur < MIN_FADE_DURATION_SEC) {
        onChangeFade({ fadeOutEnabled: false, trimFadeEdges: false });
      } else {
        onChangeFade({
          fadeOutEnabled: true,
          fadeOutSec: Math.max(MIN_FADE_DURATION_SEC, round1(dur)),
          trimFadeEdges: false,
        });
      }
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    e.preventDefault();
    const localRatio = computeLocalRatio(e.clientX);
    const targetSec = viewportRatioToTime(localRatio, viewport, duration);
    setDragMode("scrub");
    setScrubTime(targetSec);
    setHoverInfo(buildHoverInfo(e.clientX));
    onScrubStart?.();
    onSeek(targetSec);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const startHandleDrag = (
    mode: Exclude<TrackDragMode, null | "scrub">,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!hasAudio) return;
    e.preventDefault();
    e.stopPropagation();
    setDragMode(mode);
    onEditDragStart?.();
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    setHoverInfo(buildHoverInfo(e.clientX));
    if (!dragMode) return;
    applyActiveDrag(dragMode, e.clientX, e.shiftKey);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode) return;
    const finishedMode = dragMode;
    setDragMode(null);
    setSnappedToPlayhead(false);

    if (finishedMode === "scrub") {
      const localRatio = computeLocalRatio(e.clientX);
      const targetSec = viewportRatioToTime(localRatio, viewport, duration);
      setScrubTime(targetSec);
      if (onScrubEnd) {
        onScrubEnd(targetSec);
      } else {
        onSeek(targetSec);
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

  // Slim horizontal scrollbar handlers (active when zoom > 1)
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
    hasAudio && Boolean(onChangeTrimRange) && trimStartViewportRatio >= -0.02 && trimStartViewportRatio <= 1.02;
  const showTrimEndHandle =
    hasAudio && Boolean(onChangeTrimRange) && trimEndViewportRatio >= -0.02 && trimEndViewportRatio <= 1.02;
  const showFadeInHandle =
    hasAudio && Boolean(onChangeFade) && fadeInEndViewportRatio >= -0.02 && fadeInEndViewportRatio <= 1.02;
  const showFadeOutHandle =
    hasAudio && Boolean(onChangeFade) && fadeOutStartViewportRatio >= -0.02 && fadeOutStartViewportRatio <= 1.02;

  const fadeSummaryLabel = (() => {
    if (!fadeConfig.hasAnyFade) return "Fade";
    const parts: string[] = [];
    if (fadeConfig.fadeInSec > 0) parts.push(`In ${fadeConfig.fadeInSec.toFixed(1)}s`);
    if (fadeConfig.fadeOutSec > 0) parts.push(`Out ${fadeConfig.fadeOutSec.toFixed(1)}s`);
    return parts.join(" • ");
  })();

  // Floating tooltip content (context-aware for dragging trim/fade handles vs scrubbing/hovering)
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
          <span className="font-mono text-xs text-neutral-200">
            {formatTimestamp(displayTime)}
          </span>

          {hasAudio && onChangeTrimRange && (
            <div className="flex items-center gap-1 rounded border border-[#383838] bg-[#181818] px-1 py-0.5">
              <button
                type="button"
                onClick={() =>
                  emitTrimRange(
                    Math.min(currentTime, exportTrimRange.endSec - minClip),
                    exportTrimRange.endSec
                  )
                }
                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white"
                title="Set Trim Start (In) to current playhead"
              >
                In
              </button>
              <button
                type="button"
                onClick={() =>
                  emitTrimRange(
                    exportTrimRange.startSec,
                    Math.max(currentTime, exportTrimRange.startSec + minClip)
                  )
                }
                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 transition hover:bg-[#2a2a2a] hover:text-white"
                title="Set Trim End (Out) to current playhead"
              >
                Out
              </button>
              {exportTrimRange.isTrimmed && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeTrimRange({ trimStartSec: undefined, trimEndSec: undefined })
                  }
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
                    <span className="text-[9px] text-neutral-500">
                      Or drag waveform corners
                    </span>
                  </div>
                  <FadeControls
                    fadeInEnabled={fadeConfig.fadeInSec > 0 && (fadeInEnabled || Boolean(trimFadeEdges))}
                    fadeInSec={fadeConfig.fadeInSec > 0 ? fadeConfig.fadeInSec : fadeInSec}
                    fadeOutEnabled={
                      fadeConfig.fadeOutSec > 0 && (fadeOutEnabled || Boolean(trimFadeEdges))
                    }
                    fadeOutSec={fadeConfig.fadeOutSec > 0 ? fadeConfig.fadeOutSec : fadeOutSec}
                    fadeMode={fadeMode}
                    maxFadeSec={exportTrimRange.clipDurationSec}
                    onChangeFade={onChangeFade}
                  />
                </div>
              )}
            </div>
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

          <span className="font-mono text-xs text-neutral-400">
            {formatTimestamp(duration)}
          </span>
        </div>
      </div>

      {/* Main ~44px mirrored waveform seek bar */}
      <div className="relative">
        {/* Hover / Scrub / Drag Floating Tooltip */}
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
          role="slider"
          aria-label="Audio seek position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(displayTime)}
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
          {/* Mirrored Vertical-Bar Waveform Canvas */}
          <WaveformCanvas
            peaks={peaks}
            isLoading={isWaveformLoading}
            variant="seek"
            viewStartRatio={viewport.viewStart}
            viewEndRatio={viewport.viewEnd}
            playheadRatio={playheadTrackRatio}
            trimStartRatio={trimStartTrackRatio}
            trimEndRatio={trimEndTrackRatio}
            isTrimmed={exportTrimRange.isTrimmed}
            bottomPaddingPx={hasCueLane ? 6 : 0}
          />

          {/* Diagonal Fade In & Fade Out Ramp Overlay */}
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

          {/* Export Trim Outside Shading */}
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

          {/* Subtle Lyric Cue Regions Lane (Bottom Edge) */}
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
                      isActive
                        ? "bg-[#FF6600]/90"
                        : isHovered
                          ? "bg-white/55"
                          : "bg-white/22"
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Hover Ghost Hairline */}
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
              aria-label="Trim start handle"
              aria-valuemin={0}
              aria-valuemax={Math.round(exportTrimRange.endSec - minClip)}
              aria-valuenow={Math.round(exportTrimRange.startSec)}
              onPointerDown={(e) => startHandleDrag("trim-start", e)}
              style={{
                left: `${Math.max(0, Math.min(100, trimStartPct))}%`,
              }}
              className={`group/trimstart absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize ${
                trimStartPct <= 1 ? "translate-x-0" : "-translate-x-1/2"
              }`}
              title={`Drag to trim Start (${formatTimestamp(exportTrimRange.startSec)}) • Snaps to playhead (hold Shift to bypass)`}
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
              aria-label="Trim end handle"
              aria-valuemin={Math.round(exportTrimRange.startSec + minClip)}
              aria-valuemax={Math.round(exportTrimRange.fullDurationSec)}
              aria-valuenow={Math.round(exportTrimRange.endSec)}
              onPointerDown={(e) => startHandleDrag("trim-end", e)}
              style={{
                left: `${Math.max(0, Math.min(100, trimEndPct))}%`,
              }}
              className={`group/trimend absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize ${
                trimEndPct >= 99 ? "-translate-x-full" : "-translate-x-1/2"
              }`}
              title={`Drag to trim End (${formatTimestamp(exportTrimRange.endSec)}) • Snaps to playhead (hold Shift to bypass)`}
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

          {/* Draggable Top-Corner Fade In Handle (inboard of Start bracket) */}
          {showFadeInHandle && (
            <div
              role="slider"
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
              className={`absolute top-0 z-25 flex h-3.5 w-3.5 -translate-x-1/2 cursor-ew-resize items-start justify-center transition-opacity ${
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

          {/* Draggable Top-Corner Fade Out Handle (inboard of End bracket) */}
          {showFadeOutHandle && (
            <div
              role="slider"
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
              className={`absolute top-0 z-25 flex h-3.5 w-3.5 -translate-x-1/2 cursor-ew-resize items-start justify-center transition-opacity ${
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
          {hasAudio && isPlayheadVisible && (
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
          {/* Mini playhead reference pip on scrollbar */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-[#FF6600]"
            style={{ left: `${playheadTrackRatio * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
