import { useEffect, useRef, useState } from "react";
import { Play, RotateCcw, Scissors, Square } from "lucide-react";
import {
  MIN_EXPORT_CLIP_SEC,
  formatTimestamp,
  parseTimestamp,
  resolveExportTrimRange,
} from "../shared/subtitles";

interface TimeInputBoxProps {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (sec: number) => void;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function TimeInputBox({ label, value, min, max, disabled, onChange }: TimeInputBoxProps) {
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
      title={`${label} (MM:SS.xx or seconds; ArrowUp/Down ±0.5s, Shift ±5s)`}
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
          const step = e.shiftKey ? 5 : 0.5;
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
  const [activeThumb, setActiveThumb] = useState<"start" | "end" | null>(null);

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

  const secFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !hasDuration) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return round2(ratio * range.fullDurationSec);
  };

  const applyDrag = (thumb: "start" | "end", clientX: number) => {
    const sec = secFromClientX(clientX);
    if (thumb === "start") {
      emitRange(Math.min(sec, range.endSec - minClip), range.endSec);
    } else {
      emitRange(range.startSec, Math.max(sec, range.startSec + minClip));
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !hasDuration) return;
    e.preventDefault();
    const sec = secFromClientX(e.clientX);
    const distStart = Math.abs(sec - range.startSec);
    const distEnd = Math.abs(sec - range.endSec);
    const chosen: "start" | "end" = distStart <= distEnd ? "start" : "end";
    setActiveThumb(chosen);
    applyDrag(chosen, e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleThumbPointerDown = (
    thumb: "start" | "end",
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (disabled || !hasDuration) return;
    e.preventDefault();
    e.stopPropagation();
    setActiveThumb(thumb);
    trackRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeThumb || disabled || !hasDuration) return;
    applyDrag(activeThumb, e.clientX);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeThumb) return;
    setActiveThumb(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startPct = hasDuration ? (range.startSec / range.fullDurationSec) * 100 : 0;
  const endPct = hasDuration ? (range.endSec / range.fullDurationSec) * 100 : 100;
  const playheadPct = hasDuration
    ? Math.max(0, Math.min(100, (currentTime / range.fullDurationSec) * 100))
    : 0;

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
          {range.isTrimmed && !disabled && (
            <button
              type="button"
              onClick={() => onChangeRange({ trimStartSec: undefined, trimEndSec: undefined })}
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
          Upload an audio track to set a custom Start / End export range (defaults to full length).
        </div>
      ) : (
        <>
          {/* Dual-handle smart range slider */}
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
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#333]">
              {/* Selected range fill */}
              <div
                className={`absolute top-0 bottom-0 ${
                  range.isTrimmed ? "bg-[#FF6600]" : "bg-[#3771C8]"
                }`}
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(0.5, endPct - startPct)}%`,
                }}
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
              aria-valuemax={Math.round(range.endSec - minClip)}
              aria-valuenow={Math.round(range.startSec)}
              onPointerDown={(e) => handleThumbPointerDown("start", e)}
              style={{ left: `${startPct}%` }}
              className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow transition-transform ${
                activeThumb === "start"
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
                activeThumb === "end"
                  ? "z-20 scale-115 border-white bg-[#FF6600]"
                  : "z-10 border-white bg-[#FF6600] hover:scale-110"
              }`}
              title={`End: ${formatTimestamp(range.endSec)}`}
            />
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
                  max={Math.max(0, range.endSec - minClip)}
                  disabled={disabled}
                  onChange={(sec) => emitRange(sec, range.endSec)}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    emitRange(Math.min(currentTime, range.endSec - minClip), range.endSec)
                  }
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
                  onChange={(sec) => emitRange(range.startSec, sec)}
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    emitRange(range.startSec, Math.max(currentTime, range.startSec + minClip))
                  }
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
