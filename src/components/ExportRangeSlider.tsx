import { useRef, useState } from "react";
import { Lock, Play, RotateCcw, Scissors, Square, Unlock } from "lucide-react";
import { DEFAULT_FADE_DURATION_SEC, type ExportFadeMode } from "../shared/types";
import { round2 } from "../shared/colorUtils";
import { formatTimestamp } from "../shared/subtitles";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  MIN_EXPORT_CLIP_SEC,
  computeWindowRangeFromStart,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../shared/exportTiming";
import {
  HANDLE_SNAP_PX,
  isTimelineSnapActive,
  normalizeTrimRangePatch,
  resolveFadeControlProps,
  snapLockedWindowToTarget,
  snapTimeToTarget,
  snapWindowToTarget,
  type FadeConfigPatch,
  type TrimRangePatch,
} from "../shared/waveform";
import { usePlaybackTime, type PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { FadeControls } from "./FadeControls";
import { TimeInputBox } from "./TimeInputBox";
import { WaveformCanvas } from "./WaveformCanvas";
import { WaveformFadeOverlay } from "./WaveformFadeOverlay";

interface ExportPlayheadTickProps {
  playbackStore: PlaybackTimeStore;
  fullDurationSec: number;
  snapped: boolean;
}

/** Isolated playhead needle: only this tiny element subscribes to 60fps playback time. */
function ExportPlayheadTick({
  playbackStore,
  fullDurationSec,
  snapped,
}: ExportPlayheadTickProps) {
  const currentTime = usePlaybackTime(playbackStore);
  const pct =
    fullDurationSec > 0 ? Math.max(0, Math.min(100, (currentTime / fullDurationSec) * 100)) : 0;

  return (
    <div
      className={`pointer-events-none absolute top-0 bottom-0 z-10 -translate-x-1/2 transition-colors ${
        snapped
          ? "w-0.5 bg-[#FF6600] shadow-[0_0_8px_#FF6600]"
          : "w-[1.5px] bg-white/80"
      }`}
      style={{ left: `${pct}%` }}
      title={`Playhead: ${formatTimestamp(currentTime)}`}
    />
  );
}

interface ExportRangeSliderProps {
  totalDurationSec: number;
  playbackStore: PlaybackTimeStore;
  waveformPeaks?: readonly number[] | null;
  isWaveformLoading?: boolean;
  trimStartSec?: number;
  trimEndSec?: number;
  trimFadeEdges?: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  isPreviewingClip: boolean;
  isLengthLocked: boolean;
  lockedLengthSec: number;
  timelineSnapEnabled?: boolean;
  disabled?: boolean;
  onChangeRange: (patch: TrimRangePatch) => void;
  onChangeFade: (patch: FadeConfigPatch) => void;
  onChangeLengthLock: (locked: boolean, lengthSec?: number) => void;
  onEditDragStart?: () => void;
  onEditDragEnd?: () => void;
  onTogglePreviewClip: () => void;
}

type DragMode = "start" | "end" | "window" | null;

export function ExportRangeSlider({
  totalDurationSec,
  playbackStore,
  waveformPeaks = null,
  isWaveformLoading = false,
  trimStartSec,
  trimEndSec,
  trimFadeEdges = false,
  fadeInEnabled = false,
  fadeInSec = DEFAULT_FADE_DURATION_SEC,
  fadeOutEnabled = false,
  fadeOutSec = DEFAULT_FADE_DURATION_SEC,
  fadeMode = "audio",
  isPreviewingClip,
  isLengthLocked,
  lockedLengthSec,
  timelineSnapEnabled = true,
  disabled = false,
  onChangeRange,
  onChangeFade,
  onChangeLengthLock,
  onEditDragStart,
  onEditDragEnd,
  onTogglePreviewClip,
}: ExportRangeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragMode, setDragMode] = useState<DragMode>(null);
  const [snappedToPlayhead, setSnappedToPlayhead] = useState(false);
  const dragWindowRef = useRef({ offsetSec: 0, lengthSec: DEFAULT_CUSTOM_EXPORT_LENGTH_SEC });

  const range = resolveExportTrimRange({
    trimStartSec,
    trimEndSec,
    totalDurationSec,
  });

  const hasDuration = range.fullDurationSec > 0;
  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, range.fullDurationSec);

  const emitRange = (nextStart: number, nextEnd: number) => {
    if (!hasDuration) return;
    onChangeRange(normalizeTrimRangePatch(nextStart, nextEnd, range.fullDurationSec));
  };

  const emitWindowFromStart = (desiredStart: number, maxLen: number) => {
    if (!hasDuration) return;
    const win = computeWindowRangeFromStart({
      startSec: desiredStart,
      maxLengthSec: maxLen,
      totalDurationSec: range.fullDurationSec,
    });
    emitRange(win.startSec, win.endSec);
  };

  const handleToggleLengthLock = () => {
    if (!hasDuration || disabled) return;
    if (isLengthLocked) {
      onChangeLengthLock(false);
      return;
    }

    if (!range.isTrimmed) {
      const defaultLen = round2(Math.min(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC, range.fullDurationSec));
      onChangeLengthLock(true, defaultLen);
      emitWindowFromStart(0, defaultLen);
    } else {
      const currLen = round2(Math.max(minClip, range.clipDurationSec));
      onChangeLengthLock(true, currLen);
    }
  };

  const handleChangeMaxLength = (nextLen: number) => {
    if (!hasDuration || disabled) return;
    const clampedLen = round2(Math.max(minClip, Math.min(range.fullDurationSec, nextLen)));
    onChangeLengthLock(true, clampedLen);
    emitWindowFromStart(range.startSec, clampedLen);
  };

  const handleResetFull = () => {
    onChangeLengthLock(false, DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
    onChangeRange({ trimStartSec: undefined, trimEndSec: undefined });
  };

  const readTrackMetrics = (clientX: number, enableSnap: boolean) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !hasDuration) {
      return { sec: 0, thresholdSec: 0 };
    }
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return {
      sec: round2(ratio * range.fullDurationSec),
      thresholdSec: enableSnap ? (HANDLE_SNAP_PX / rect.width) * range.fullDurationSec : 0,
    };
  };

  const applyDrag = (mode: Exclude<DragMode, null>, clientX: number, shiftKey: boolean) => {
    const enableSnap = isTimelineSnapActive(timelineSnapEnabled, shiftKey);
    const { sec, thresholdSec } = readTrackMetrics(clientX, enableSnap);
    const playheadSec = playbackStore.getTime();

    if (mode === "window") {
      const desiredStart = sec - dragWindowRef.current.offsetSec;
      const len = dragWindowRef.current.lengthSec;

      if (isLengthLocked) {
        const winSnap = snapLockedWindowToTarget({
          desiredStartSec: desiredStart,
          maxLengthSec: len,
          totalDurationSec: range.fullDurationSec,
          targetSec: playheadSec,
          thresholdSec,
        });
        setSnappedToPlayhead(Boolean(winSnap.snappedEdge));
        emitWindowFromStart(winSnap.startSec, len);
      } else {
        const winSnap = snapWindowToTarget({
          desiredStartSec: desiredStart,
          windowLenSec: len,
          totalDurationSec: range.fullDurationSec,
          targetSec: playheadSec,
          thresholdSec,
        });
        setSnappedToPlayhead(Boolean(winSnap.snappedEdge));
        const clampedStart = round2(winSnap.startSec);
        emitRange(clampedStart, clampedStart + len);
      }
      return;
    }

    if (mode === "start") {
      if (isLengthLocked) {
        const winSnap = snapLockedWindowToTarget({
          desiredStartSec: sec,
          maxLengthSec: lockedLengthSec,
          totalDurationSec: range.fullDurationSec,
          targetSec: playheadSec,
          thresholdSec,
        });
        setSnappedToPlayhead(Boolean(winSnap.snappedEdge));
        emitWindowFromStart(winSnap.startSec, lockedLengthSec);
      } else {
        const snapped = snapTimeToTarget(sec, playheadSec, thresholdSec);
        const maxStart = range.endSec - minClip;
        const canUseSnap = snapped.snapped && snapped.value <= maxStart;
        const targetStart = canUseSnap ? snapped.value : sec;
        setSnappedToPlayhead(canUseSnap);
        emitRange(Math.min(targetStart, maxStart), range.endSec);
      }
      return;
    }

    // End handle resizes freely and unlocks fixed length
    if (isLengthLocked) onChangeLengthLock(false);
    const snapped = snapTimeToTarget(sec, playheadSec, thresholdSec);
    const minEnd = range.startSec + minClip;
    const canUseSnap = snapped.snapped && snapped.value >= minEnd;
    const targetEnd = canUseSnap ? snapped.value : sec;
    setSnappedToPlayhead(canUseSnap);
    emitRange(range.startSec, Math.max(targetEnd, minEnd));
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !hasDuration) return;
    e.preventDefault();
    onEditDragStart?.();
    // Never snap on a stationary pointer-down click; snapping only engages while dragging.
    const { sec } = readTrackMetrics(e.clientX, false);
    setSnappedToPlayhead(false);

    if (isLengthLocked) {
      dragWindowRef.current = { offsetSec: 0, lengthSec: lockedLengthSec };
      setDragMode("window");
      emitWindowFromStart(sec, lockedLengthSec);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const distStart = Math.abs(sec - range.startSec);
    const distEnd = Math.abs(sec - range.endSec);
    const chosen: "start" | "end" = distStart <= distEnd ? "start" : "end";
    setDragMode(chosen);
    if (chosen === "start") {
      emitRange(Math.min(sec, range.endSec - minClip), range.endSec);
    } else {
      emitRange(range.startSec, Math.max(sec, range.startSec + minClip));
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !hasDuration || (!range.isTrimmed && !isLengthLocked)) return;
    e.preventDefault();
    e.stopPropagation();
    onEditDragStart?.();
    const { sec } = readTrackMetrics(e.clientX, false);
    dragWindowRef.current = {
      offsetSec: Math.max(0, sec - range.startSec),
      lengthSec: isLengthLocked ? lockedLengthSec : range.clipDurationSec,
    };
    setDragMode("window");
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleThumbPointerDown = (
    thumb: "start" | "end",
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (disabled || !hasDuration) return;
    e.preventDefault();
    e.stopPropagation();
    onEditDragStart?.();
    if (thumb === "end" && isLengthLocked) {
      onChangeLengthLock(false);
    }
    setDragMode(thumb);
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleThumbKeyDown = (
    thumb: "start" | "end",
    e: React.KeyboardEvent<HTMLDivElement>
  ) => {
    if (disabled || !hasDuration) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    const delta = e.key === "ArrowRight" ? step : -step;
    if (thumb === "start") {
      if (isLengthLocked) {
        emitWindowFromStart(range.startSec + delta, lockedLengthSec);
      } else {
        emitRange(Math.min(range.startSec + delta, range.endSec - minClip), range.endSec);
      }
    } else {
      if (isLengthLocked) onChangeLengthLock(false);
      emitRange(range.startSec, Math.max(range.endSec + delta, range.startSec + minClip));
    }
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode || disabled || !hasDuration) return;
    applyDrag(dragMode, e.clientX, e.shiftKey);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode) return;
    setDragMode(null);
    setSnappedToPlayhead(false);
    onEditDragEnd?.();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startPct = hasDuration ? (range.startSec / range.fullDurationSec) * 100 : 0;
  const endPct = hasDuration ? (range.endSec / range.fullDurationSec) * 100 : 100;
  const fadeConfig = resolveExportFadeConfig({
    exportConfig: {
      trimFadeEdges,
      fadeInEnabled,
      fadeInSec,
      fadeOutEnabled,
      fadeOutSec,
      fadeMode,
    },
    trimRange: range,
  });
  const fadeProps = resolveFadeControlProps({
    fadeInEnabled: fadeConfig.fadeInSec > 0 && (fadeInEnabled || Boolean(trimFadeEdges)),
    fadeInSec: fadeConfig.fadeInSec > 0 ? fadeConfig.fadeInSec : fadeInSec,
    fadeOutEnabled: fadeConfig.fadeOutSec > 0 && (fadeOutEnabled || Boolean(trimFadeEdges)),
    fadeOutSec: fadeConfig.fadeOutSec > 0 ? fadeConfig.fadeOutSec : fadeOutSec,
    fadeMode,
    resolvedFade: fadeConfig,
  });
  const fadeInEndPct = hasDuration
    ? ((range.startSec + fadeConfig.fadeInSec) / range.fullDurationSec) * 100
    : 0;
  const fadeOutStartPct = hasDuration
    ? ((range.endSec - fadeConfig.fadeOutSec) / range.fullDurationSec) * 100
    : 100;
  const displayedLengthSec = isLengthLocked
    ? Math.min(lockedLengthSec, range.fullDurationSec)
    : range.clipDurationSec;

  return (
    <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#1d1d1d] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          <Scissors className="h-3.5 w-3.5 text-[#FF6600]" />
          <span>Export Length</span>
        </div>

        <div className="flex items-center gap-1.5">
          {snappedToPlayhead && (
            <span className="rounded bg-[#FF6600]/25 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#FF6600]">
              Snap
            </span>
          )}
          {hasDuration && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                range.isTrimmed
                  ? "bg-[#FF6600]/20 text-amber-200"
                  : "bg-[#2a2a2a] text-neutral-300"
              }`}
            >
              {range.isTrimmed ? "Clip" : "Full"} • {formatTimestamp(range.clipDurationSec)}
            </span>
          )}
          {(range.isTrimmed || isLengthLocked) && !disabled && (
            <button
              type="button"
              onClick={handleResetFull}
              className="flex items-center gap-0.5 rounded border border-[#434343] bg-[#262626] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              title="Reset to full audio length"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Full
            </button>
          )}
        </div>
      </div>

      {!hasDuration ? (
        <div className="text-[11px] text-neutral-500">
          Upload an audio track to set a custom Start / End or fixed Max Length (defaults to full
          length).
        </div>
      ) : (
        <>
          {/* Dual-handle waveform trim slider with draggable sliding window & playhead snap */}
          <div
            ref={trackRef}
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerUp}
            onPointerCancel={handleTrackPointerUp}
            className={`relative h-8 w-full touch-none select-none overflow-hidden rounded border border-[#353740] bg-[#18191f] ${
              disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            }`}
            title={
              timelineSnapEnabled
                ? "Drag Start/End handles or slide clip window (snaps to playhead while dragging; hold Shift to bypass)"
                : "Drag Start/End handles or slide clip window (snap off; hold Shift while dragging to snap)"
            }
          >
            <WaveformCanvas
              peaks={waveformPeaks}
              isLoading={isWaveformLoading}
              variant="trim"
              trimStartRatio={startPct / 100}
              trimEndRatio={endPct / 100}
              isTrimmed={range.isTrimmed}
            />

            {fadeConfig.hasAnyFade && (
              <WaveformFadeOverlay
                trimStartPct={startPct}
                trimEndPct={endPct}
                fadeInEndPct={fadeInEndPct}
                fadeOutStartPct={fadeOutStartPct}
                hasFadeIn={fadeConfig.fadeInSec > 0}
                hasFadeOut={fadeConfig.fadeOutSec > 0}
              />
            )}

            {range.isTrimmed && startPct > 0 && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 left-0 bg-black/45"
                style={{ width: `${startPct}%` }}
              />
            )}
            {range.isTrimmed && endPct < 100 && (
              <div
                className="pointer-events-none absolute top-0 right-0 bottom-0 bg-black/45"
                style={{ width: `${100 - endPct}%` }}
              />
            )}

            <div
              onPointerDown={handleBarPointerDown}
              style={{
                left: `${startPct}%`,
                width: `${Math.max(1, endPct - startPct)}%`,
              }}
              title={
                range.isTrimmed || isLengthLocked
                  ? timelineSnapEnabled
                    ? "Drag clip window to slide along waveform (snaps to playhead while dragging; hold Shift to bypass)"
                    : "Drag clip window to slide along waveform (snap off; hold Shift while dragging to snap)"
                  : "Full audio length"
              }
              className={`absolute top-0 bottom-0 transition-colors ${
                range.isTrimmed
                  ? dragMode === "window"
                    ? "cursor-grabbing border-y-2 border-[#ff7a22] bg-[#FF6600]/12"
                    : "cursor-grab border-y-2 border-[#FF6600]/90 bg-[#FF6600]/8 hover:bg-[#FF6600]/14"
                  : "border-y border-[#3771C8]/75"
              }`}
            />

            <ExportPlayheadTick
              playbackStore={playbackStore}
              fullDurationSec={range.fullDurationSec}
              snapped={snappedToPlayhead}
            />

            {/* Start & End vertical trim handles */}
            {(
              [
                {
                  id: "start" as const,
                  label: "Export start time",
                  pct: startPct,
                  min: 0,
                  max: Math.round(
                    isLengthLocked ? range.fullDurationSec - minClip : range.endSec - minClip
                  ),
                  now: Math.round(range.startSec),
                  title: `Start: ${formatTimestamp(range.startSec)} (${
                    timelineSnapEnabled
                      ? "snaps to playhead while dragging; hold Shift to bypass"
                      : "snap off; hold Shift while dragging to snap"
                  })`,
                },
                {
                  id: "end" as const,
                  label: "Export end time",
                  pct: endPct,
                  min: Math.round(range.startSec + minClip),
                  max: Math.round(range.fullDurationSec),
                  now: Math.round(range.endSec),
                  title: `End: ${formatTimestamp(range.endSec)} (${
                    timelineSnapEnabled
                      ? "snaps to playhead while dragging; hold Shift to bypass"
                      : "snap off; hold Shift while dragging to snap"
                  })`,
                },
              ] as const
            ).map((handle) => (
              <div
                key={handle.id}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={handle.label}
                aria-valuemin={handle.min}
                aria-valuemax={handle.max}
                aria-valuenow={handle.now}
                onPointerDown={(e) => handleThumbPointerDown(handle.id, e)}
                onKeyDown={(e) => handleThumbKeyDown(handle.id, e)}
                style={{ left: `${handle.pct}%` }}
                className={`absolute top-0 bottom-0 flex w-2.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-[2px] border border-white/85 shadow transition-colors focus:ring-1 focus:ring-white focus:outline-none ${
                  dragMode === handle.id
                    ? "z-20 bg-[#ff7a22]"
                    : range.isTrimmed
                      ? "z-10 bg-[#FF6600] hover:bg-[#ff7a22]"
                      : "z-10 bg-[#3771C8] hover:bg-[#4984dc]"
                }`}
                title={handle.title}
              >
                <span className="h-3 w-px rounded-full bg-white/85" />
              </div>
            ))}
          </div>

          {/* Max Length + Lock toggle row */}
          <div className="flex items-center justify-between gap-2 rounded border border-[#343434] bg-[#181818] px-2 py-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={handleToggleLengthLock}
              className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition disabled:opacity-50 ${
                isLengthLocked
                  ? "border-[#FF6600] bg-[#FF6600]/20 text-amber-100 hover:bg-[#FF6600]/30"
                  : "border-[#434343] bg-[#242424] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              }`}
              title={
                isLengthLocked
                  ? "Custom Length locked — moving Start slides the window (End caps at song end)"
                  : "Enable Custom Length (defaults to 00:00 → 01:00)"
              }
            >
              {isLengthLocked ? (
                <Lock className="h-3 w-3 text-[#FF6600]" />
              ) : (
                <Unlock className="h-3 w-3 text-neutral-400" />
              )}
              <span>Max Length</span>
            </button>

            <div className="flex items-center gap-1.5">
              <TimeInputBox
                label="Max export length"
                value={displayedLengthSec}
                min={minClip}
                max={range.fullDurationSec}
                nudgeSec={1}
                shiftNudgeSec={10}
                disabled={disabled}
                onCommit={handleChangeMaxLength}
              />
            </div>
          </div>

          {/* Start & End editable inputs + Playhead In / Out capture */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1 rounded border border-[#343434] bg-[#181818] px-1.5 py-1">
              <span className="text-[10px] text-neutral-400">Start</span>
              <div className="flex items-center gap-1">
                <TimeInputBox
                  label="Export start"
                  value={range.startSec}
                  min={0}
                  max={
                    isLengthLocked
                      ? Math.max(0, range.fullDurationSec - minClip)
                      : Math.max(0, range.endSec - minClip)
                  }
                  disabled={disabled}
                  onCommit={(sec) => {
                    if (isLengthLocked) {
                      emitWindowFromStart(sec, lockedLengthSec);
                    } else {
                      emitRange(sec, range.endSec);
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const nowSec = playbackStore.getTime();
                    if (isLengthLocked) {
                      emitWindowFromStart(nowSec, lockedLengthSec);
                    } else {
                      emitRange(Math.min(nowSec, range.endSec - minClip), range.endSec);
                    }
                  }}
                  className="rounded border border-[#434343] bg-[#242424] px-1 py-0.5 text-[9px] text-neutral-300 hover:border-[#FF6600] hover:text-white disabled:opacity-40"
                  title="Set Start to current playhead"
                >
                  In
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1 rounded border border-[#343434] bg-[#181818] px-1.5 py-1">
              <span className="text-[10px] text-neutral-400">End</span>
              <div className="flex items-center gap-1">
                <TimeInputBox
                  label="Export end"
                  value={range.endSec}
                  min={Math.min(range.fullDurationSec, range.startSec + minClip)}
                  max={range.fullDurationSec}
                  disabled={disabled}
                  onCommit={(sec) => {
                    if (isLengthLocked) onChangeLengthLock(false);
                    emitRange(range.startSec, sec);
                  }}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const nowSec = playbackStore.getTime();
                    if (isLengthLocked) onChangeLengthLock(false);
                    emitRange(range.startSec, Math.max(nowSec, range.startSec + minClip));
                  }}
                  className="rounded border border-[#434343] bg-[#242424] px-1 py-0.5 text-[9px] text-neutral-300 hover:border-[#FF6600] hover:text-white disabled:opacity-40"
                  title="Set End to current playhead"
                >
                  Out
                </button>
              </div>
            </div>
          </div>

          {/* Independent Fade In / Fade Out Controls */}
          <div className="space-y-2 border-t border-[#323232] pt-2">
            <FadeControls
              {...fadeProps}
              maxFadeSec={range.clipDurationSec}
              disabled={disabled}
              onChangeFade={onChangeFade}
            />

            {range.isTrimmed && (
              <button
                type="button"
                disabled={disabled}
                onClick={onTogglePreviewClip}
                className={`flex w-full items-center justify-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                  isPreviewingClip
                    ? "border-[#FF6600] bg-[#FF6600]/20 text-amber-100 hover:bg-[#FF6600]/30"
                    : "border-[#434343] bg-[#262626] text-neutral-200 hover:border-[#FF6600] hover:text-white"
                }`}
                title="Jump to Start and play only until End"
              >
                {isPreviewingClip ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop Clip</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 fill-current" />
                    <span>Preview Clip</span>
                  </>
                )}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
