import { memo, useCallback, useSyncExternalStore } from "react";
import { Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { ExportFadeMode, LyricCue, MediaAsset } from "../../shared/types";
import { resolveRestartTargetSec, type ExportTrimRange } from "../../shared/exportTiming";
import type { FadeConfigPatch, TrimRangePatch } from "../../shared/waveform";
import { useEditableDraft } from "../../hooks/useEditableDraft";
import { useActiveCueIndex, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import { WaveformSeekBar } from "../WaveformSeekBar";

interface TransportBarProps {
  audioAsset: MediaAsset | null;
  waveformPeaks: readonly number[] | null;
  isWaveformLoading: boolean;
  shiftedCues: LyricCue[];
  playbackStore: PlaybackTimeStore;
  duration: number;
  isPlaying: boolean;
  isLoopEnabled?: boolean;
  isStoppedAtTrimEnd?: boolean;
  volume: number;
  isMuted: boolean;
  offsetMs: number;
  exportTrimRange: ExportTrimRange;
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
  onTogglePlay: () => void;
  onToggleLoop?: () => void;
  onRestart: () => void;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeTrimRange?: (patch: TrimRangePatch) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeLengthLock?: (locked: boolean, lengthSec?: number) => void;
  onToggleTimelineSnap?: () => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeOffset: (offsetMs: number) => void;
}

export const TransportBar = memo(function TransportBar({
  audioAsset,
  waveformPeaks,
  isWaveformLoading,
  shiftedCues,
  playbackStore,
  duration,
  isPlaying,
  isLoopEnabled = false,
  isStoppedAtTrimEnd = false,
  volume,
  isMuted,
  offsetMs,
  exportTrimRange,
  exportTrimStartSec,
  exportTrimEndSec,
  trimFadeEdges,
  fadeInEnabled,
  fadeInSec,
  fadeOutEnabled,
  fadeOutSec,
  fadeMode,
  isLengthLocked,
  lockedLengthSec,
  timelineSnapEnabled = true,
  onTogglePlay,
  onToggleLoop,
  onRestart,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeTrimRange,
  onChangeFade,
  onChangeLengthLock,
  onToggleTimelineSnap,
  onDragStart,
  onDragEnd,
  onChangeVolume,
  onToggleMute,
  onChangeOffset,
}: TransportBarProps) {
  const activeIdx = useActiveCueIndex(playbackStore, shiftedCues);
  const getRestartTargetSnapshot = useCallback(
    () =>
      resolveRestartTargetSec({
        currentTimeSec: playbackStore.getTime(),
        trimRange: exportTrimRange,
        stoppedAtTrimEnd: isStoppedAtTrimEnd,
      }) > 0.01,
    [playbackStore, exportTrimRange, isStoppedAtTrimEnd]
  );
  const restartTargetsTrimStart = useSyncExternalStore(
    playbackStore.subscribe,
    getRestartTargetSnapshot,
    getRestartTargetSnapshot
  );

  // Draft-backed text input so typing "-" for negative lyric offsets works smoothly
  const offsetDraft = useEditableDraft<number>({
    value: offsetMs,
    format: (v) => String(v),
    parse: (text) => {
      const trimmed = text.trim();
      if (!trimmed) return 0;
      if (!/^[+-]?\d+$/.test(trimmed)) return null;
      const parsed = Number.parseInt(trimmed, 10);
      return Number.isFinite(parsed) ? parsed : null;
    },
    onCommit: onChangeOffset,
  });

  return (
    <div className="border-t border-[#434343] bg-[#202020] px-4 py-3">
      <WaveformSeekBar
        audioAsset={audioAsset}
        peaks={waveformPeaks}
        isWaveformLoading={isWaveformLoading}
        shiftedCues={shiftedCues}
        activeCueIdx={activeIdx}
        playbackStore={playbackStore}
        duration={duration}
        isPlaying={isPlaying}
        exportTrimStartSec={exportTrimStartSec}
        exportTrimEndSec={exportTrimEndSec}
        trimFadeEdges={trimFadeEdges}
        fadeInEnabled={fadeInEnabled}
        fadeInSec={fadeInSec}
        fadeOutEnabled={fadeOutEnabled}
        fadeOutSec={fadeOutSec}
        fadeMode={fadeMode}
        isLengthLocked={isLengthLocked}
        lockedLengthSec={lockedLengthSec}
        timelineSnapEnabled={timelineSnapEnabled}
        onSeek={onSeek}
        onScrubStart={onScrubStart}
        onScrubEnd={onScrubEnd}
        onChangeTrimRange={onChangeTrimRange}
        onChangeFade={onChangeFade}
        onChangeLengthLock={onChangeLengthLock}
        onToggleTimelineSnap={onToggleTimelineSnap}
        onEditDragStart={onDragStart}
        onEditDragEnd={onDragEnd}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!audioAsset}
            onClick={onTogglePlay}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#3771C8] text-white transition hover:bg-[#2f62b0] disabled:cursor-not-allowed disabled:opacity-40"
            title="Play / Pause (Space)"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>

          <button
            type="button"
            disabled={!audioAsset}
            onClick={onRestart}
            className="flex h-8 w-8 items-center justify-center rounded border border-[#434343] bg-[#2c2c2c] text-neutral-300 hover:text-white disabled:opacity-40"
            title={restartTargetsTrimStart ? "Restart at Trim Start" : "Restart at 00:00"}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {onToggleLoop && (
            <button
              type="button"
              disabled={!audioAsset}
              onClick={onToggleLoop}
              aria-pressed={isLoopEnabled}
              className={`flex h-8 w-8 items-center justify-center rounded border transition disabled:opacity-40 ${
                isLoopEnabled
                  ? "border-[#FF6600]/70 bg-[#FF6600]/20 text-[#FF6600]"
                  : "border-[#434343] bg-[#2c2c2c] text-neutral-400 hover:text-white"
              }`}
              title={isLoopEnabled ? "Auto-repeat ON (click to turn off)" : "Auto-repeat OFF (click to loop playback)"}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
          )}

          <div className="ml-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              className="text-neutral-400 hover:text-white"
              title="Mute / Unmute"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number.parseFloat(e.target.value))}
              className="w-20"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-[#434343] bg-[#282828] px-2.5 py-1">
          <span className="text-[11px] font-medium text-neutral-400">Lyric Offset</span>
          <button
            type="button"
            onClick={() => onChangeOffset(offsetMs - 100)}
            className="rounded border border-[#434343] bg-[#1c1c1c] px-1.5 py-0.5 text-[11px] text-neutral-300 hover:text-white"
          >
            -100ms
          </button>
          <input
            type="text"
            inputMode="numeric"
            value={offsetDraft.text}
            onFocus={(e) => {
              offsetDraft.startEditing();
              e.currentTarget.select();
            }}
            onChange={(e) => offsetDraft.setDraft(e.target.value)}
            onBlur={offsetDraft.commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                offsetDraft.commit();
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.preventDefault();
                offsetDraft.cancel();
                e.currentTarget.blur();
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                const next = offsetMs + 50;
                onChangeOffset(next);
                offsetDraft.setDraft(String(next));
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                const next = offsetMs - 50;
                onChangeOffset(next);
                offsetDraft.setDraft(String(next));
              }
            }}
            aria-label="Lyric offset in milliseconds"
            className={`w-18 rounded border bg-[#1a1a1a] px-1.5 py-0.5 text-center font-mono text-xs text-[#FF6600] focus:border-[#FF6600] focus:outline-none ${
              offsetDraft.hasError ? "border-red-500/80" : "border-[#434343]"
            }`}
          />
          <span className="text-[11px] text-neutral-500">ms</span>
          <button
            type="button"
            onClick={() => onChangeOffset(offsetMs + 100)}
            className="rounded border border-[#434343] bg-[#1c1c1c] px-1.5 py-0.5 text-[11px] text-neutral-300 hover:text-white"
          >
            +100ms
          </button>
          {offsetMs !== 0 && (
            <button
              type="button"
              onClick={() => onChangeOffset(0)}
              className="text-[10px] text-neutral-400 hover:text-white"
            >
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
