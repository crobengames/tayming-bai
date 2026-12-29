import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import type { LyricCue, MediaAsset } from "../shared/types";
import {
  findActiveCueIndex,
  formatTimestamp,
  resolveExportTrimRange,
} from "../shared/subtitles";
import {
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  computeAutoFollowViewStart,
  stepZoomLevel,
  timeToViewportRatio,
  viewportRatioToTime,
  zoomAroundAnchor,
  type WaveformViewport,
} from "../shared/waveform";
import { WaveformCanvas } from "./WaveformCanvas";

export interface WaveformSeekBarProps {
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
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
}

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
  onSeek,
  onScrubStart,
  onScrubEnd,
}: WaveformSeekBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollbarRef = useRef<HTMLDivElement>(null);

  const [viewport, setViewport] = useState<WaveformViewport>(() => clampViewport(1, 0));
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panDragRef = useRef({ startClientX: 0, startViewStart: 0 });

  const hasAudio = Boolean(audioAsset && duration > 0);
  const isZoomed = viewport.zoom > WAVEFORM_MIN_ZOOM + 1e-4;

  // Reset zoom to full view whenever the loaded audio track changes
  useEffect(() => {
    setViewport(clampViewport(1, 0));
    setHoverInfo(null);
  }, [audioAsset?.id]);

  // Smooth auto-follow while playing at zoom > 1
  useEffect(() => {
    if (!isPlaying || !hasAudio || !isZoomed || isScrubbing || isPanning) return;
    const playheadRatio = duration > 0 ? currentTime / duration : 0;
    setViewport((prev) => {
      const nextStart = computeAutoFollowViewStart(playheadRatio, prev);
      if (Math.abs(nextStart - prev.viewStart) < 1e-5) return prev;
      return clampViewport(prev.zoom, nextStart);
    });
  }, [currentTime, duration, hasAudio, isPlaying, isZoomed, isScrubbing, isPanning]);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    e.preventDefault();
    const localRatio = computeLocalRatio(e.clientX);
    const targetSec = viewportRatioToTime(localRatio, viewport, duration);
    setIsScrubbing(true);
    setScrubTime(targetSec);
    setHoverInfo(buildHoverInfo(e.clientX));
    onScrubStart?.();
    onSeek(targetSec);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasAudio) return;
    const info = buildHoverInfo(e.clientX);
    setHoverInfo(info);
    if (!isScrubbing || !info) return;
    setScrubTime(info.timeSec);
    onSeek(info.timeSec);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    const localRatio = computeLocalRatio(e.clientX);
    const targetSec = viewportRatioToTime(localRatio, viewport, duration);
    setIsScrubbing(false);
    setScrubTime(targetSec);
    if (onScrubEnd) {
      onScrubEnd(targetSec);
    } else {
      onSeek(targetSec);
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

  const tooltipAnchorPct = hoverInfo
    ? Math.max(6, Math.min(94, hoverInfo.localRatio * 100))
    : 0;
  const hasCueLane = shiftedCues.length > 0;

  return (
    <div className="mb-2.5 space-y-1.5">
      {/* Compact timestamp & zoom controls header */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-neutral-200">
          {formatTimestamp(displayTime)}
        </span>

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
        {/* Hover / Scrub Floating Tooltip */}
        {hoverInfo && hasAudio && (
          <div
            style={{ left: `${tooltipAnchorPct}%` }}
            className="pointer-events-none absolute -top-7 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded border border-[#4a4a4a] bg-[#121318]/95 px-2 py-0.5 shadow-lg backdrop-blur-sm"
          >
            <span className="font-mono text-[10px] font-semibold text-[#FF6600]">
              {formatTimestamp(hoverInfo.timeSec)}
            </span>
            {hoverInfo.cueText && (
              <>
                <span className="h-2.5 w-px bg-[#444]" />
                <span className="max-w-[240px] truncate text-[10px] text-neutral-200">
                  {hoverInfo.cueText}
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
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!isScrubbing) setHoverInfo(null);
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

          {/* Export Trim Outside Shading & Brand Green Bracket Markers */}
          {hasAudio && exportTrimRange.isTrimmed && (
            <>
              {trimStartViewportRatio > 0 && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 left-0 bg-black/35"
                  style={{ width: `${Math.min(100, trimStartViewportRatio * 100)}%` }}
                />
              )}
              {trimEndViewportRatio < 1 && (
                <div
                  className="pointer-events-none absolute top-0 right-0 bottom-0 bg-black/35"
                  style={{ width: `${Math.min(100, (1 - trimEndViewportRatio) * 100)}%` }}
                />
              )}
              {trimStartViewportRatio >= 0 && trimStartViewportRatio <= 1 && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-[1.5px] bg-[#00AA00]"
                  style={{ left: `${trimStartViewportRatio * 100}%` }}
                  title={`Export Start: ${formatTimestamp(exportTrimRange.startSec)}`}
                >
                  <div className="absolute top-0 left-0 h-[2px] w-1.5 bg-[#00AA00]" />
                  <div className="absolute bottom-0 left-0 h-[2px] w-1.5 bg-[#00AA00]" />
                </div>
              )}
              {trimEndViewportRatio >= 0 && trimEndViewportRatio <= 1 && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-[1.5px] -translate-x-full bg-[#00AA00]"
                  style={{ left: `${trimEndViewportRatio * 100}%` }}
                  title={`Export End: ${formatTimestamp(exportTrimRange.endSec)}`}
                >
                  <div className="absolute top-0 right-0 h-[2px] w-1.5 bg-[#00AA00]" />
                  <div className="absolute right-0 bottom-0 h-[2px] w-1.5 bg-[#00AA00]" />
                </div>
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
          {hoverInfo && hasAudio && !isScrubbing && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-white/45"
              style={{ left: `${hoverInfo.localRatio * 100}%` }}
            />
          )}

          {/* Brand Orange Vertical Playhead Line */}
          {hasAudio && isPlayheadVisible && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 -translate-x-1/2 bg-[#FF6600] shadow-[0_0_6px_rgba(255,102,0,0.65)]"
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
