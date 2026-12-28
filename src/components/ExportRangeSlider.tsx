import { useEffect, useRef, useState } from "react";
import { Lock, Play, RotateCcw, Scissors, Square, Unlock } from "lucide-react";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  MIN_EXPORT_CLIP_SEC,
  computeWindowRangeFromStart,
  formatTimestamp,
  parseTimestamp,
  resolveExportTrimRange,
} from "../shared/subtitles";

interface TimeInputBoxProps {
  label: string;
  value: number;
  min: number;
  max: number;
  nudgeSec?: number;
  shiftNudgeSec?: number;
  disabled?: boolean;
  onChange: (sec: number) => void;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function TimeInputBox({
  label,
  value,
  min,
  max,
  nudgeSec = 0.5,
  shiftNudgeSec = 5,
  disabled,
  onChange,
}: TimeInputBoxProps) {
  const formatted = formatTimestamp(value);
  const [draft, setDraft] = useState(formatted);
  const [isEditing, setIsEditing] = useState(false);
  const initialRef = useRef(value);

  useEffect(() => {
    if (!isEditing) {
      setDraft(formatted);
    }
  }, [formatted, isEditing]);

  const clampSec = (raw: number) => round2(Math.max(min, Math.min(max, raw)));

  const commitDraft = () => {
    const parsed = parseTimestamp(draft);
    if (parsed === null) {
      setDraft(formatted);
      return;
    }
    const clamped = clampSec(parsed);
    onChange(clamped);
    setDraft(formatTimestamp(clamped));
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      disabled={disabled}
      value={draft}
      title={`${label} (MM:SS.xx or seconds; ArrowUp/Down ±${nudgeSec}s, Shift ±${shiftNudgeSec}s)`}
      onFocus={(e) => {
        initialRef.current = value;
        setIsEditing(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onBlur={() => {
        setIsEditing(false);
        commitDraft();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          setIsEditing(false);
          commitDraft();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setIsEditing(false);
          const revert = initialRef.current;
          onChange(revert);
          setDraft(formatTimestamp(revert));
          e.currentTarget.blur();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const dir = e.key === "ArrowUp" ? 1 : -1;
          const step = e.shiftKey ? shiftNudgeSec : nudgeSec;
          const parsed = parseTimestamp(draft);
          const base = parsed !== null ? parsed : value;
          const next = clampSec(base + dir * step);
          onChange(next);
          setDraft(formatTimestamp(next));
        }
      }}
      className="w-[66px] rounded border border-[#3a3a3a] bg-[#141414] px-1.5 py-0.5 text-center font-mono text-[11px] text-neutral-100 transition hover:border-[#555] focus:border-[#3771C8] focus:bg-[#111] focus:outline-none disabled:opacity-50"
    />
  );
}

export interface ExportRangeSliderProps {
  totalDurationSec: number;
  currentTime: number;
  trimStartSec?: number;
  trimEndSec?: number;
  trimFadeEdges: boolean;
  isPreviewingClip: boolean;
  disabled?: boolean;
  onChangeRange: (patch: { trimStartSec?: number; trimEndSec?: number }) => void;
  onChangeFadeEdges: (enabled: boolean) => void;
  onTogglePreviewClip: () => void;
}

type DragMode = "start" | "end" | "window" | null;

export function ExportRangeSlider({
  totalDurationSec,
  currentTime,
  trimStartSec,
  trimEndSec,
  trimFadeEdges,
  isPreviewingClip,
  disabled = false,
  onChangeRange,
  onChangeFadeEdges,
  onTogglePreviewClip,
}: ExportRangeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragMode, setDragMode] = useState<DragMode>(null);
  const [isLengthLocked, setIsLengthLocked] = useState(false);
  const [lockedLengthSec, setLockedLengthSec] = useState(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
  const dragWindowRef = useRef({ offsetSec: 0, lengthSec: DEFAULT_CUSTOM_EXPORT_LENGTH_SEC });
  const prevDurationRef = useRef(totalDurationSec);

  // Reset length lock cleanly when a different audio file loads
  useEffect(() => {
    if (Math.abs(prevDurationRef.current - totalDurationSec) > 0.05) {
      prevDurationRef.current = totalDurationSec;
      setIsLengthLocked(false);
      setLockedLengthSec(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
    }
  }, [totalDurationSec]);

  const range = resolveExportTrimRange({
    trimStartSec,
    trimEndSec,
    totalDurationSec,
  });

  const hasDuration = range.fullDurationSec > 0;
  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, range.fullDurationSec);

  const emitRange = (nextStart: number, nextEnd: number) => {
    if (!hasDuration) return;
    const clampedStart = round2(Math.max(0, Math.min(range.fullDurationSec - minClip, nextStart)));
    const clampedEnd = round2(
      Math.max(clampedStart + minClip, Math.min(range.fullDurationSec, nextEnd))
    );
    const isFullStart = clampedStart <= 0.01;
    const isFullEnd = clampedEnd >= range.fullDurationSec - 0.01;
    onChangeRange({
      trimStartSec: isFullStart ? undefined : clampedStart,
      trimEndSec: isFullEnd ? undefined : clampedEnd,
    });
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
      setIsLengthLocked(false);
      return;
    }

    if (!range.isTrimmed) {
      const defaultLen = round2(Math.min(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC, range.fullDurationSec));
      setLockedLengthSec(defaultLen);
      setIsLengthLocked(true);
      emitWindowFromStart(0, defaultLen);
    } else {
      const currLen = round2(Math.max(minClip, range.clipDurationSec));
      setLockedLengthSec(currLen);
      setIsLengthLocked(true);
    }
  };

  const handleChangeMaxLength = (nextLen: number) => {
    if (!hasDuration || disabled) return;
    const clampedLen = round2(Math.max(minClip, Math.min(range.fullDurationSec, nextLen)));
    setLockedLengthSec(clampedLen);
    setIsLengthLocked(true);
    emitWindowFromStart(range.startSec, clampedLen);
  };

  const handleResetFull = () => {
    setIsLengthLocked(false);
    setLockedLengthSec(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
    onChangeRange({ trimStartSec: undefined, trimEndSec: undefined });
  };

  const secFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !hasDuration) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return round2(ratio * range.fullDurationSec);
  };

  const applyDrag = (mode: Exclude<DragMode, null>, clientX: number) => {
    const sec = secFromClientX(clientX);
    if (mode === "window") {
      const desiredStart = sec - dragWindowRef.current.offsetSec;
      if (isLengthLocked) {
        emitWindowFromStart(desiredStart, dragWindowRef.current.lengthSec);
      } else {
        const len = dragWindowRef.current.lengthSec;
        const clampedStart = round2(
          Math.max(0, Math.min(Math.max(0, range.fullDurationSec - len), desiredStart))
        );
        emitRange(clampedStart, clampedStart + len);
      }
      return;
    }

    if (mode === "start") {
      if (isLengthLocked) {
        emitWindowFromStart(sec, lockedLengthSec);
      } else {
        emitRange(Math.min(sec, range.endSec - minClip), range.endSec);
      }
      return;
    }

    // End handle resizes freely and unlocks fixed length
    setIsLengthLocked(false);
    emitRange(range.startSec, Math.max(sec, range.startSec + minClip));
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !hasDuration) return;
    e.preventDefault();
    const sec = secFromClientX(e.clientX);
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
    applyDrag(chosen, e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !hasDuration || (!range.isTrimmed && !isLengthLocked)) return;
    e.preventDefault();
    e.stopPropagation();
    const sec = secFromClientX(e.clientX);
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
    if (thumb === "end") {
      setIsLengthLocked(false);
    }
    setDragMode(thumb);
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode || disabled || !hasDuration) return;
    applyDrag(dragMode, e.clientX);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode) return;
    setDragMode(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startPct = hasDuration ? (range.startSec / range.fullDurationSec) * 100 : 0;
  const endPct = hasDuration ? (range.endSec / range.fullDurationSec) * 100 : 100;
  const playheadPct = hasDuration
    ? Math.max(0, Math.min(100, (currentTime / range.fullDurationSec) * 100))
    : 0;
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
          {/* Dual-handle smart range slider with draggable sliding window bar */}
          <div
            ref={trackRef}
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerUp}
            onPointerCancel={handleTrackPointerUp}
            className={`relative flex h-6 touch-none select-none items-center ${
              disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            }`}
          >
            {/* Base rail */}
            <div className="relative h-2 w-full rounded-full bg-[#333]">
              {/* Highlighted range bar (draggable to slide window left/right) */}
              <div
                onPointerDown={handleBarPointerDown}
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(1, endPct - startPct)}%`,
                }}
                title={
                  range.isTrimmed || isLengthLocked
                    ? "Drag bar to slide clip window along the track"
                    : "Full audio length"
                }
                className={`absolute top-0 bottom-0 rounded-full transition-colors ${
                  range.isTrimmed
                    ? dragMode === "window"
                      ? "cursor-grabbing bg-[#ff7a22]"
                      : "cursor-grab bg-[#FF6600] hover:bg-[#ff7a22]"
                    : "bg-[#3771C8]"
                }`}
              />
            </div>

            {/* Live playhead reference tick */}
            <div
              className="pointer-events-none absolute top-1 bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-white/75"
              style={{ left: `${playheadPct}%` }}
              title={`Playhead: ${formatTimestamp(currentTime)}`}
            />

            {/* Start handle */}
            <div
              role="slider"
              aria-label="Export start time"
              aria-valuemin={0}
              aria-valuemax={Math.round(
                isLengthLocked ? range.fullDurationSec - minClip : range.endSec - minClip
              )}
              aria-valuenow={Math.round(range.startSec)}
              onPointerDown={(e) => handleThumbPointerDown("start", e)}
              style={{ left: `${startPct}%` }}
              className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow transition-transform ${
                dragMode === "start"
                  ? "z-20 scale-115 border-white bg-[#FF6600]"
                  : "z-10 border-white bg-[#FF6600] hover:scale-110"
              }`}
              title={`Start: ${formatTimestamp(range.startSec)}`}
            />

            {/* End handle */}
            <div
              role="slider"
              aria-label="Export end time"
              aria-valuemin={Math.round(range.startSec + minClip)}
              aria-valuemax={Math.round(range.fullDurationSec)}
              aria-valuenow={Math.round(range.endSec)}
              onPointerDown={(e) => handleThumbPointerDown("end", e)}
              style={{ left: `${endPct}%` }}
              className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow transition-transform ${
                dragMode === "end"
                  ? "z-20 scale-115 border-white bg-[#FF6600]"
                  : "z-10 border-white bg-[#FF6600] hover:scale-110"
              }`}
              title={`End: ${formatTimestamp(range.endSec)}`}
            />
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
                onChange={handleChangeMaxLength}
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
                  onChange={(sec) => {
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
                    if (isLengthLocked) {
                      emitWindowFromStart(currentTime, lockedLengthSec);
                    } else {
                      emitRange(Math.min(currentTime, range.endSec - minClip), range.endSec);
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
                  onChange={(sec) => {
                    setIsLengthLocked(false);
                    emitRange(range.startSec, sec);
                  }}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setIsLengthLocked(false);
                    emitRange(range.startSec, Math.max(currentTime, range.startSec + minClip));
                  }}
                  className="rounded border border-[#434343] bg-[#242424] px-1 py-0.5 text-[9px] text-neutral-300 hover:border-[#FF6600] hover:text-white disabled:opacity-40"
                  title="Set End to current playhead"
                >
                  Out
                </button>
              </div>
            </div>
          </div>

          {/* Preview Clip & Optional Edge Fade (shown when custom range is active) */}
          {range.isTrimmed && (
            <div className="flex items-center justify-between gap-2 border-t border-[#323232] pt-2">
              <button
                type="button"
                disabled={disabled}
                onClick={onTogglePreviewClip}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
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

              <label
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-300"
                title="Apply a subtle 0.4s audio fade-in/fade-out at trimmed edges"
              >
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={trimFadeEdges}
                  onChange={(e) => onChangeFadeEdges(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#FF6600]"
                />
                <span>Fade edges</span>
              </label>
            </div>
          )}
        </>
      )}
    </section>
  );
}
