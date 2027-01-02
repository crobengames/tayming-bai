import { memo, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Magnet,
  Maximize2,
  Palette,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ExportFadeMode } from "../../shared/types";
import { formatTimestamp } from "../../shared/subtitles";
import {
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  resolveFadeControlProps,
  type FadeConfigPatch,
} from "../../shared/waveform";
import type { ResolvedExportFadeConfig } from "../../shared/exportTiming";
import { useEditableDraft } from "../../hooks/useEditableDraft";
import type { PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import { FadeControls } from "../FadeControls";

interface TimelineToolbarProps {
  hasAudio: boolean;
  playbackStore: PlaybackTimeStore;
  masterDurationSec: number;
  audioClipDurationSec: number;
  isPlaying: boolean;
  isLoopEnabled: boolean;
  volume: number;
  isMuted: boolean;
  offsetMs: number;
  timelineSnapEnabled: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  resolvedFade: ResolvedExportFadeConfig;
  zoom: number;
  isTimelineCollapsed: boolean;
  onTogglePlay: () => void;
  onToggleLoop?: () => void;
  onRestart: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onToggleTimelineSnap?: () => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeOffset: (ms: number) => void;
  onQuickAddBgImage?: (file: File) => void;
  onQuickAddBgColor?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onToggleCollapseTimeline: () => void;
}

type ActivePopover = "volume" | "fade" | "offset" | "addBg" | null;

/**
 * Zero-re-render imperative master timecode readout (00:00.00 / 03:45.00).
 * Updates DOM textContent directly inside playbackStore.subscribe for 60fps smoothness.
 */
const LiveMasterTimecode = memo(function LiveMasterTimecode({
  playbackStore,
  masterDurationSec,
}: {
  playbackStore: PlaybackTimeStore;
  masterDurationSec: number;
}) {
  const curRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const sync = () => {
      if (curRef.current) {
        curRef.current.textContent = formatTimestamp(playbackStore.getTime());
      }
    };
    sync();
    return playbackStore.subscribe(sync);
  }, [playbackStore]);

  return (
    <div
      className="flex select-none items-center gap-1 rounded bg-[#141414] px-2 py-0.5 font-mono text-[11px] tabular-nums"
      title="Master Timeline playhead / total duration"
    >
      <span ref={curRef} className="font-semibold text-neutral-100">
        {formatTimestamp(playbackStore.getTime())}
      </span>
      <span className="text-neutral-600">/</span>
      <span className="text-neutral-400">{formatTimestamp(masterDurationSec)}</span>
    </div>
  );
});

/**
 * Slim 34px Transport + NLE Tools Bar sitting cleanly above the 4-track NLE Timeline.
 * Eliminates the wasted vertical chrome of the previous multi-row dock.
 */
export const TimelineToolbar = memo(function TimelineToolbar({
  hasAudio,
  playbackStore,
  masterDurationSec,
  audioClipDurationSec,
  isPlaying,
  isLoopEnabled,
  volume,
  isMuted,
  offsetMs,
  timelineSnapEnabled,
  fadeInEnabled,
  fadeInSec,
  fadeOutEnabled,
  fadeOutSec,
  fadeMode,
  resolvedFade,
  zoom,
  isTimelineCollapsed,
  onTogglePlay,
  onToggleLoop,
  onRestart,
  onChangeVolume,
  onToggleMute,
  onToggleTimelineSnap,
  onChangeFade,
  onChangeOffset,
  onQuickAddBgImage,
  onQuickAddBgColor,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onToggleCollapseTimeline,
}: TimelineToolbarProps) {
  const [openPopover, setOpenPopover] = useState<ActivePopover>(null);
  const [toolbarWidth, setToolbarWidth] = useState(720);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  // Adapt control labels cleanly to container width so buttons never collide or bleed
  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setToolbarWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCompact = toolbarWidth < 600;
  const isTight = toolbarWidth < 460;

  // Close open popover on outside pointerdown or Escape
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPopover(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openPopover]);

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

  const fadeProps = resolveFadeControlProps({
    fadeInEnabled,
    fadeInSec,
    fadeOutEnabled,
    fadeOutSec,
    fadeMode,
    resolvedFade,
  });
  const hasAnyFade = resolvedFade.hasAnyFade;
  const fadeLabel = hasAnyFade
    ? `${resolvedFade.fadeInSec > 0 ? `I:${resolvedFade.fadeInSec.toFixed(1)}` : ""}${
        resolvedFade.fadeInSec > 0 && resolvedFade.fadeOutSec > 0 ? " " : ""
      }${resolvedFade.fadeOutSec > 0 ? `O:${resolvedFade.fadeOutSec.toFixed(1)}` : ""}`
    : "Fade";

  const canPlay = hasAudio || masterDurationSec > 0.05;
  const togglePopover = (key: ActivePopover) =>
    setOpenPopover((prev) => (prev === key ? null : key));

  return (
    <div
      ref={toolbarRef}
      className={`relative flex h-[34px] min-w-0 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#1c1c1c] text-[11px] select-none ${
        isCompact ? "gap-1 px-1.5" : "gap-2 px-2.5"
      }`}
    >
      <input
        ref={bgFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && onQuickAddBgImage) {
            onQuickAddBgImage(file);
          }
          e.target.value = "";
        }}
      />

      {/* LEFT: Transport + Timecode + Compact Volume */}
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          disabled={!canPlay}
          onClick={onTogglePlay}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#3771C8] text-white transition hover:bg-[#2f62b0] disabled:cursor-not-allowed disabled:opacity-40"
          title="Play / Pause (Space)"
          aria-label={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="ml-0.5 h-3 w-3" />}
        </button>

        <button
          type="button"
          disabled={!canPlay}
          onClick={onRestart}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-white/[0.1] bg-[#262626] text-neutral-300 transition hover:border-white/[0.2] hover:text-white disabled:opacity-40"
          title="Restart at 00:00"
          aria-label="Restart"
        >
          <RotateCcw className="h-3 w-3" />
        </button>

        {onToggleLoop && (
          <button
            type="button"
            disabled={!canPlay}
            onClick={onToggleLoop}
            aria-pressed={isLoopEnabled}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border transition disabled:opacity-40 ${
              isLoopEnabled
                ? "border-[#FF6600]/75 bg-[#FF6600]/20 text-[#FF6600]"
                : "border-white/[0.1] bg-[#262626] text-neutral-400 hover:border-white/[0.2] hover:text-white"
            }`}
            title={isLoopEnabled ? "Auto-repeat ON" : "Auto-repeat OFF (loop playback)"}
            aria-label="Toggle Loop Playback"
          >
            <Repeat className="h-3 w-3" />
          </button>
        )}

        <LiveMasterTimecode playbackStore={playbackStore} masterDurationSec={masterDurationSec} />

        {/* Compact Mute + Volume Popover */}
        <div className="relative flex shrink-0 items-center">
          <button
            type="button"
            onClick={isTight ? () => togglePopover("volume") : onToggleMute}
            className={`flex h-6 w-6 items-center justify-center border border-white/[0.1] bg-[#252525] text-neutral-300 hover:text-white ${
              isTight ? "rounded" : "rounded-l"
            }`}
            title={
              isTight
                ? `Volume ${Math.round((isMuted ? 0 : volume) * 100)}% (click to adjust)`
                : isMuted || volume === 0
                  ? "Unmute"
                  : "Mute"
            }
            aria-label={isTight ? "Adjust Volume" : "Toggle Mute"}
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="h-3.5 w-3.5 text-neutral-500" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
          {!isTight && (
            <button
              type="button"
              onClick={() => togglePopover("volume")}
              className={`flex h-6 items-center rounded-r border border-l-0 px-1 font-mono text-[10px] transition ${
                openPopover === "volume"
                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                  : "border-white/[0.1] bg-[#222222] text-neutral-400 hover:text-neutral-200"
              }`}
              title="Adjust Volume"
              aria-label="Volume Slider"
            >
              {Math.round((isMuted ? 0 : volume) * 100)}%
            </button>
          )}

          {openPopover === "volume" && (
            <div className="absolute bottom-full left-0 z-40 mb-1.5 flex w-40 items-center gap-2 rounded-md border border-[#434343] bg-[#202020] px-2.5 py-2 shadow-xl">
              <button
                type="button"
                onClick={onToggleMute}
                className="text-neutral-400 hover:text-white"
                title="Mute / Unmute"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => onChangeVolume(Number.parseFloat(e.target.value))}
                className="flex-1"
                aria-label="Playback Volume"
              />
              <span className="w-7 text-right font-mono text-[10px] text-neutral-300">
                {Math.round((isMuted ? 0 : volume) * 100)}%
              </span>
            </div>
          )}
        </div>
      </div>

      {/* CENTER: Snap, Fade Popover, Offset Popover, + BG */}
      <div className="flex min-w-0 shrink-0 items-center gap-1">
        {onToggleTimelineSnap && (
          <button
            type="button"
            onClick={onToggleTimelineSnap}
            aria-pressed={timelineSnapEnabled}
            aria-label="Toggle Magnetic Snapping"
            className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition ${
              timelineSnapEnabled
                ? "border-[#FF6600]/65 bg-[#FF6600]/15 text-amber-200"
                : "border-white/[0.1] bg-[#252525] text-neutral-400 hover:text-neutral-200"
            }`}
            title={
              timelineSnapEnabled
                ? "Magnetic Snapping ON (hold Shift while dragging to temporarily bypass)"
                : "Magnetic Snapping OFF (hold Shift while dragging to temporarily snap)"
            }
          >
            <Magnet className="h-3 w-3 shrink-0" />
            {!isCompact && <span>Snap</span>}
          </button>
        )}

        {/* Fade Popover */}
        {onChangeFade && (
          <div className="relative">
            <button
              type="button"
              disabled={!hasAudio}
              onClick={() => togglePopover("fade")}
              aria-label="Fade In and Out"
              className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition disabled:opacity-40 ${
                openPopover === "fade" || hasAnyFade
                  ? "border-[#FF6600]/65 bg-[#FF6600]/15 text-amber-200"
                  : "border-white/[0.1] bg-[#252525] text-neutral-300 hover:border-white/[0.2] hover:text-white"
              }`}
              title="Audio / Video Fade In & Fade Out"
            >
              <SlidersHorizontal className="h-3 w-3 shrink-0" />
              {(!isCompact || hasAnyFade) && <span className="font-mono">{fadeLabel}</span>}
            </button>

            {openPopover === "fade" && (
              <div className="absolute bottom-full left-1/2 z-40 mb-1.5 w-64 -translate-x-1/2 rounded-md border border-[#434343] bg-[#202020] p-2.5 shadow-xl">
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                  <span>Clip Fade In / Out</span>
                  {hasAnyFade && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeFade({
                          fadeInEnabled: false,
                          fadeOutEnabled: false,
                          trimFadeEdges: false,
                        })
                      }
                      className="font-normal normal-case text-neutral-400 hover:text-white"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <FadeControls
                  {...fadeProps}
                  maxFadeSec={Math.max(0.5, audioClipDurationSec)}
                  disabled={!hasAudio}
                  onChangeFade={onChangeFade}
                />
              </div>
            )}
          </div>
        )}

        {/* Lyric Offset Compact Pill + Popover */}
        {!isTight && (
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover("offset")}
              className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition ${
                offsetMs !== 0 || openPopover === "offset"
                  ? "border-[#FF6600]/70 bg-[#FF6600]/18 text-amber-200"
                  : "border-white/[0.1] bg-[#252525] text-neutral-300 hover:border-white/[0.2] hover:text-white"
              }`}
              title="Global Lyric Timing Offset (ms)"
            >
              <span>{isCompact ? "Off" : "Offset"}</span>
              {offsetMs !== 0 && (
                <span className="font-mono text-[#FF6600]">
                  {offsetMs > 0 ? `+${offsetMs}` : offsetMs}ms
                </span>
              )}
            </button>

          {openPopover === "offset" && (
            <div className="absolute bottom-full left-1/2 z-40 mb-1.5 w-60 -translate-x-1/2 space-y-2 rounded-md border border-[#434343] bg-[#202020] p-2.5 shadow-xl">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold uppercase tracking-wide text-neutral-400">
                  Global Lyric Offset
                </span>
                {offsetMs !== 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeOffset(0)}
                    className="text-neutral-400 hover:text-white"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChangeOffset(offsetMs - 100)}
                  className="rounded border border-[#3a3a3a] bg-[#161616] px-1.5 py-1 text-[10px] text-neutral-300 hover:text-white"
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
                  className={`w-16 flex-1 rounded border bg-[#141414] px-1.5 py-1 text-center font-mono text-xs text-[#FF6600] focus:border-[#FF6600] focus:outline-none ${
                    offsetDraft.hasError ? "border-red-500/80" : "border-[#3a3a3a]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => onChangeOffset(offsetMs + 100)}
                  className="rounded border border-[#3a3a3a] bg-[#161616] px-1.5 py-1 text-[10px] text-neutral-300 hover:text-white"
                >
                  +100ms
                </button>
              </div>
            </div>
          )}
          </div>
        )}

        {/* + BG Quick Add Button + Menu */}
        {(onQuickAddBgImage || onQuickAddBgColor) && (
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover("addBg")}
              className={`flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition ${
                openPopover === "addBg"
                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                  : "border-white/[0.1] bg-[#252525] text-neutral-200 hover:border-[#3771C8] hover:text-white"
              }`}
              title="Add another background image or solid color clip at playhead"
            >
              <Plus className="h-3 w-3 text-[#3771C8]" />
              <span>BG</span>
            </button>

            {openPopover === "addBg" && (
              <div className="absolute bottom-full left-1/2 z-40 mb-1.5 w-40 -translate-x-1/2 space-y-1 rounded-md border border-[#434343] bg-[#202020] p-1.5 shadow-xl">
                {onQuickAddBgImage && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPopover(null);
                      bgFileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-neutral-200 hover:bg-[#3771C8]/25 hover:text-white"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[#3771C8]" />
                    <span>Add Image Clip</span>
                  </button>
                )}
                {onQuickAddBgColor && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPopover(null);
                      onQuickAddBgColor();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-neutral-200 hover:bg-[#3771C8]/25 hover:text-white"
                  >
                    <Palette className="h-3.5 w-3.5 text-[#FF6600]" />
                    <span>Add Color Clip</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* RIGHT: Timeline Zoom + Collapse/Expand Toggle */}
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center overflow-hidden rounded border border-white/[0.1] bg-[#222222]">
          <button
            type="button"
            disabled={zoom <= WAVEFORM_MIN_ZOOM + 1e-4}
            onClick={onZoomOut}
            className="flex h-6 w-6 items-center justify-center text-neutral-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-35"
            title="Zoom out timeline"
            aria-label="Zoom out timeline"
          >
            <ZoomOut className="h-3 w-3" />
          </button>
          {!isTight && (
            <span className="min-w-[30px] text-center font-mono text-[10px] text-neutral-300">
              {zoom.toFixed(zoom < 2 && zoom !== 1 ? 1 : 0)}×
            </span>
          )}
          <button
            type="button"
            disabled={zoom >= WAVEFORM_MAX_ZOOM - 1e-4}
            onClick={onZoomIn}
            className="flex h-6 w-6 items-center justify-center text-neutral-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-35"
            title="Zoom in timeline (or Ctrl+Wheel)"
            aria-label="Zoom in timeline"
          >
            <ZoomIn className="h-3 w-3" />
          </button>
          {zoom > WAVEFORM_MIN_ZOOM + 1e-4 && (
            <button
              type="button"
              onClick={onResetZoom}
              className="flex h-6 items-center border-l border-white/[0.08] px-1.5 text-[10px] text-neutral-300 hover:bg-white/[0.06] hover:text-white"
              title="Fit full timeline"
            >
              <Maximize2 className="h-2.5 w-2.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapseTimeline}
          className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.1] bg-[#252525] text-neutral-400 transition hover:border-white/[0.2] hover:text-white"
          title={isTimelineCollapsed ? "Expand timeline tracks" : "Collapse timeline tracks"}
          aria-label={isTimelineCollapsed ? "Expand timeline tracks" : "Collapse timeline tracks"}
        >
          {isTimelineCollapsed ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
});
