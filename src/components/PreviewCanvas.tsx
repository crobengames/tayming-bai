import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  type AspectRatio,
  type BackgroundConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type MediaAsset,
} from "../shared/types";
import {
  applyOffset,
  findActiveCueIndex,
  findDisplayContextIndex,
  formatTimestamp,
} from "../shared/subtitles";

interface PreviewCanvasProps {
  audioAsset: MediaAsset | null;
  bgAsset: MediaAsset | null;
  logoAsset: MediaAsset | null;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  cues: LyricCue[];
  offsetMs: number;
  aspectRatio: AspectRatio;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeOffset: (offsetMs: number) => void;
  onChangeLogoPos: (x: number, y: number) => void;
  onChangeLyricsPos: (x: number, y: number) => void;
}

type DragTarget = "logo" | "lyrics" | null;

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.trim().replace(/^#/, "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned.padEnd(6, "0").slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16) || 0;
  const g = Number.parseInt(full.slice(2, 4), 16) || 0;
  const b = Number.parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function PreviewCanvas({
  audioAsset,
  bgAsset,
  logoAsset,
  background,
  logo,
  style,
  cues,
  offsetMs,
  aspectRatio,
  currentTime,
  duration,
  isPlaying,
  volume,
  isMuted,
  onTogglePlay,
  onSeek,
  onChangeVolume,
  onToggleMute,
  onChangeOffset,
  onChangeLogoPos,
  onChangeLyricsPos,
}: PreviewCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 640, height: 360 });
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);
  const dragStartOffset = useRef({ dx: 0, dy: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({ width: el.clientWidth || 640, height: el.clientHeight || 360 });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspectRatio]);

  const shiftedCues = applyOffset(cues, offsetMs, duration > 0 ? duration : undefined);
  const activeIdx = findActiveCueIndex(shiftedCues, currentTime);
  const contextIdx = isPlaying ? activeIdx : findDisplayContextIndex(shiftedCues, currentTime);

  const previewCueIdx =
    contextIdx !== -1
      ? contextIdx
      : shiftedCues.length > 0 && !isPlaying && currentTime === 0
        ? 0
        : -1;

  const isPlaceholderPreview = shiftedCues.length === 0 && !isPlaying;

  // Compute CSS text scale matching FFmpeg PlayRes short edge (1080p reference)
  const shortEdge = Math.min(stageSize.width, stageSize.height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, style.fontSizePx * scaleFactor);
  const dimFontSize = Math.max(8, activeFontSize * 0.78);
  const scaledOutline = Math.max(0, style.outlineWidth * scaleFactor);
  const scaledShadow = Math.max(0, style.shadowDepth * scaleFactor);

  // Build crisp text-shadow matching ASS outline + drop shadow
  const textShadowParts: string[] = [];
  if (!style.boxEnabled && scaledOutline > 0) {
    const o = scaledOutline;
    const oc = style.outlineColor;
    textShadowParts.push(
      `-${o}px -${o}px 0 ${oc}`,
      `${o}px -${o}px 0 ${oc}`,
      `-${o}px ${o}px 0 ${oc}`,
      `${o}px ${o}px 0 ${oc}`,
      `0 -${o}px 0 ${oc}`,
      `0 ${o}px 0 ${oc}`,
      `-${o}px 0 0 ${oc}`,
      `${o}px 0 0 ${oc}`
    );
  }
  if (!style.boxEnabled && scaledShadow > 0) {
    textShadowParts.push(`${scaledShadow}px ${scaledShadow}px ${scaledShadow * 1.4}px rgba(0,0,0,0.65)`);
  }
  const textShadow = textShadowParts.join(", ");

  const boxStyle = style.boxEnabled
    ? {
        backgroundColor: hexToRgba(style.boxColor, style.boxOpacity),
        padding: `${Math.max(2, activeFontSize * 0.14)}px ${Math.max(5, activeFontSize * 0.34)}px`,
        borderRadius: `${Math.max(3, activeFontSize * 0.12)}px`,
      }
    : undefined;

  // Fade opacity calculation for active cue
  let fadeAlpha = 1;
  if (activeIdx !== -1 && style.fadeMs > 0) {
    const cue = shiftedCues[activeIdx];
    const fadeSec = style.fadeMs / 1000;
    const sinceStart = currentTime - cue.startSec;
    const untilEnd = cue.endSec - currentTime;
    if (sinceStart < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, sinceStart / fadeSec));
    if (untilEnd < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, untilEnd / fadeSec));
  } else if (previewCueIdx !== -1 && activeIdx === -1 && isPlaying) {
    fadeAlpha = 0;
  }

  const handlePointerDown = (target: Exclude<DragTarget, null>, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointerX = (e.clientX - rect.left) / rect.width;
    const pointerY = (e.clientY - rect.top) / rect.height;
    const current = target === "logo" ? { x: logo.x, y: logo.y } : { x: style.x, y: style.y };
    dragStartOffset.current = { dx: pointerX - current.x, dy: pointerY - current.y };
    setDragTarget(target);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragTarget) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;

    let nx = (e.clientX - rect.left) / rect.width - dragStartOffset.current.dx;
    let ny = (e.clientY - rect.top) / rect.height - dragStartOffset.current.dy;
    nx = Math.max(0.04, Math.min(0.96, nx));
    ny = Math.max(0.05, Math.min(0.95, ny));

    const snappedX = Math.abs(nx - 0.5) < 0.025;
    const snappedY = Math.abs(ny - 0.5) < 0.025;
    if (snappedX) nx = 0.5;
    if (snappedY) ny = 0.5;
    setSnapX(snappedX);
    setSnapY(snappedY);

    if (dragTarget === "logo") {
      onChangeLogoPos(Number(nx.toFixed(4)), Number(ny.toFixed(4)));
    } else {
      onChangeLyricsPos(Number(nx.toFixed(4)), Number(ny.toFixed(4)));
    }
  };

  const handlePointerUp = () => {
    setDragTarget(null);
    setSnapX(false);
    setSnapY(false);
  };

  const hasBgImage = background.mode === "image" && Boolean(bgAsset?.url);
  const activeText = isPlaceholderPreview
    ? "Your timed lyrics appear here"
    : previewCueIdx !== -1
      ? shiftedCues[previewCueIdx].text
      : "";
  const prevText = isPlaceholderPreview
    ? "Previous line (dimmed)"
    : previewCueIdx > 0
      ? shiftedCues[previewCueIdx - 1].text
      : "";
  const nextText = isPlaceholderPreview
    ? "Next line (dimmed)"
    : previewCueIdx !== -1 && previewCueIdx < shiftedCues.length - 1
      ? shiftedCues[previewCueIdx + 1].text
      : "";

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-[#161616]">
      {/* Canvas viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-5">
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            backgroundColor: background.color || "#000000",
            aspectRatio: aspectRatio === "9:16" ? "9 / 16" : "16 / 9",
          }}
          className={`relative select-none overflow-hidden rounded-lg border border-[#434343] shadow-2xl ${
            aspectRatio === "9:16" ? "h-full max-h-full w-auto max-w-full" : "w-full max-w-4xl"
          }`}
        >
          {/* Background image modes */}
          {hasBgImage && bgAsset && background.fit === "blur-fill" && (
            <>
              <img
                src={bgAsset.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-xl"
              />
              <img
                src={bgAsset.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
            </>
          )}
          {hasBgImage && bgAsset && background.fit !== "blur-fill" && (
            <img
              src={bgAsset.url}
              alt=""
              draggable={false}
              className={`pointer-events-none absolute inset-0 h-full w-full ${
                background.fit === "contain" ? "object-contain" : "object-cover"
              }`}
            />
          )}

          {/* Dim overlay */}
          {hasBgImage && background.dimOpacity > 0 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{ backgroundColor: `rgba(0,0,0,${background.dimOpacity})` }}
            />
          )}

          {/* Snap guides while dragging */}
          {dragTarget && snapX && (
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-[#FF6600]/90" />
          )}
          {dragTarget && snapY && (
            <div className="pointer-events-none absolute right-0 left-0 top-1/2 h-px -translate-y-1/2 bg-[#FF6600]/90" />
          )}

          {/* Optional draggable Logo */}
          {logo.enabled && logoAsset && (
            <div
              onPointerDown={(e) => handlePointerDown("logo", e)}
              style={{
                left: `${logo.x * 100}%`,
                top: `${logo.y * 100}%`,
                width: `${logo.widthPct * 100}%`,
                opacity: logo.opacity,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none transition-shadow active:cursor-grabbing ${
                dragTarget === "logo"
                  ? "ring-2 ring-[#00AA00]"
                  : "hover:ring-1 hover:ring-[#00AA00]/70"
              }`}
              title="Drag to move logo"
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
          {(activeText || prevText || nextText) && (
            <div
              onPointerDown={(e) => handlePointerDown("lyrics", e)}
              style={{
                left: `${style.x * 100}%`,
                top: `${style.y * 100}%`,
                width: `${style.maxWidthPct * 100}%`,
                textAlign: style.align,
                fontFamily: `"${style.fontFamily}", sans-serif`,
                opacity: isPlaceholderPreview ? 0.85 : fadeAlpha,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 py-1 active:cursor-grabbing ${
                dragTarget === "lyrics"
                  ? "ring-2 ring-[#FF6600]"
                  : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60"
              }`}
              title="Drag to reposition lyrics"
            >
              {style.displayMode === "three-line" && (
                <div
                  style={{
                    fontSize: `${dimFontSize}px`,
                    color: hexToRgba(style.textColor, 0.44),
                    lineHeight: 1.25,
                    minHeight: `${dimFontSize * 1.25}px`,
                    marginBottom: `${Math.max(2, activeFontSize * 0.18)}px`,
                    textShadow: style.boxEnabled ? "none" : `0 1px 4px rgba(0,0,0,0.6)`,
                  }}
                >
                  {prevText && <span style={boxStyle}>{prevText}</span>}
                </div>
              )}

              {activeText && (
                <div
                  style={{
                    fontSize: `${activeFontSize}px`,
                    fontWeight: style.bold ? 700 : 400,
                    color: style.textColor,
                    lineHeight: 1.2,
                    textShadow,
                  }}
                >
                  <span style={boxStyle}>{activeText}</span>
                </div>
              )}

              {style.displayMode === "three-line" && (
                <div
                  style={{
                    fontSize: `${dimFontSize}px`,
                    color: hexToRgba(style.textColor, 0.44),
                    lineHeight: 1.25,
                    minHeight: `${dimFontSize * 1.25}px`,
                    marginTop: `${Math.max(2, activeFontSize * 0.18)}px`,
                    textShadow: style.boxEnabled ? "none" : `0 1px 4px rgba(0,0,0,0.6)`,
                  }}
                >
                  {nextText && <span style={boxStyle}>{nextText}</span>}
                </div>
              )}
            </div>
          )}

          {/* Subtle helper hint when empty */}
          {!audioAsset && (
            <div className="pointer-events-none absolute top-3 left-3 rounded bg-black/60 px-2.5 py-1 text-[11px] text-neutral-300 backdrop-blur-sm">
              Upload audio on the left to begin • Drag text/logo to position
            </div>
          )}
        </div>
      </div>

      {/* Transport & Global Offset Bar */}
      <div className="border-t border-[#434343] bg-[#202020] px-4 py-3">
        {/* Seek bar */}
        <div className="mb-2.5 flex items-center gap-3">
          <span className="w-16 font-mono text-xs text-neutral-300">
            {formatTimestamp(currentTime)}
          </span>
          <div className="relative flex flex-1 items-center">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#3a3a3a]">
              <div
                className="h-full bg-[#FF6600] transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.05}
              value={Math.min(currentTime, duration || 1)}
              disabled={!audioAsset}
              onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </div>
          <span className="w-16 text-right font-mono text-xs text-neutral-400">
            {formatTimestamp(duration)}
          </span>
        </div>

        {/* Controls row */}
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
              onClick={() => onSeek(0)}
              className="flex h-8 w-8 items-center justify-center rounded border border-[#434343] bg-[#2c2c2c] text-neutral-300 hover:text-white disabled:opacity-40"
              title="Restart"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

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

          {/* Global Offset Control */}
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
              type="number"
              step={50}
              value={offsetMs}
              onChange={(e) => onChangeOffset(Number.parseInt(e.target.value, 10) || 0)}
              className="w-18 rounded border border-[#434343] bg-[#1a1a1a] px-1.5 py-0.5 text-center font-mono text-xs text-[#FF6600] focus:border-[#FF6600] focus:outline-none"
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
    </main>
  );
}
