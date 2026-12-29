import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  VERTICAL_SAFE_BOTTOM,
  VERTICAL_SAFE_TOP,
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeVisualizerPositionPresets,
  getAspectRatioMetrics,
  parseHexRgb,
  type AspectRatio,
  type BackgroundConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type MediaAsset,
  type VisualizerConfig,
} from "../shared/types";
import { renderBackgroundToCanvas } from "../utils/backgroundCanvas";
import {
  applyOffset,
  findActiveCueIndex,
  findDisplayContextIndex,
  formatTimestamp,
  resolveExportTrimRange,
} from "../shared/subtitles";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../shared/lyricLayout";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
} from "../shared/lyricTimeline";

interface PreviewCanvasProps {
  audioAsset: MediaAsset | null;
  bgAsset: MediaAsset | null;
  logoAsset: MediaAsset | null;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  analyserNode: AnalyserNode | null;
  cues: LyricCue[];
  offsetMs: number;
  exportTrimStartSec?: number;
  exportTrimEndSec?: number;
  aspectRatio: AspectRatio;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeOffset: (offsetMs: number) => void;
  onChangeLogoPos: (x: number, y: number) => void;
  onChangeLyricsPos: (x: number, y: number) => void;
  onChangeVisualizerPos: (x: number, y: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onToggleBgVisible: () => void;
  onToggleLogoVisible: () => void;
  onToggleVisualizerVisible: () => void;
  onToggleLyricsVisible: () => void;
}

type DragTarget = "logo" | "lyrics" | "visualizer" | null;

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex, "#000000");
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function buildCanvasFillStyle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  visualizer: VisualizerConfig
): string | CanvasGradient {
  if (visualizer.colorMode !== "gradient" || visualizer.gradientColors.length < 2) {
    return visualizer.color || "#ff6600";
  }
  const grad =
    visualizer.gradientDirection === "vertical"
      ? ctx.createLinearGradient(0, 0, 0, h)
      : ctx.createLinearGradient(0, 0, w, 0);
  const stops = visualizer.gradientColors.slice(0, 8);
  stops.forEach((col, idx) => {
    grad.addColorStop(stops.length > 1 ? idx / (stops.length - 1) : 0, col);
  });
  return grad;
}

export function PreviewCanvas({
  audioAsset,
  bgAsset,
  logoAsset,
  background,
  logo,
  style,
  visualizer,
  analyserNode,
  cues,
  offsetMs,
  exportTrimStartSec,
  exportTrimEndSec,
  aspectRatio,
  currentTime,
  duration,
  isPlaying,
  volume,
  isMuted,
  onTogglePlay,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeVolume,
  onToggleMute,
  onChangeOffset,
  onChangeLogoPos,
  onChangeLyricsPos,
  onChangeVisualizerPos,
  onDragStart,
  onDragEnd,
  onToggleBgVisible,
  onToggleLogoVisible,
  onToggleVisualizerVisible,
  onToggleLyricsVisible,
}: PreviewCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const vizCanvasRef = useRef<HTMLCanvasElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const [loadedBgImg, setLoadedBgImg] = useState<HTMLImageElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 640, height: 360 });
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapYTarget, setSnapYTarget] = useState<"center" | "safe-top" | "safe-bottom" | null>(null);
  const [showSafeArea, setShowSafeArea] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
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

  // Load background image HTMLImageElement whenever bgAsset URL changes
  useEffect(() => {
    if (background.mode !== "image" || !bgAsset?.url) {
      setLoadedBgImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!cancelled) setLoadedBgImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setLoadedBgImg(null);
    };
    img.src = bgAsset.url;
    return () => {
      cancelled = true;
    };
  }, [background.mode, bgAsset?.url]);

  // Render background image, transform, effect, and dim/vignette overlay onto Canvas2D
  useEffect(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(64, Math.round(stageSize.width * dpr));
    const h = Math.max(64, Math.round(stageSize.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    renderBackgroundToCanvas(canvas, loadedBgImg, background);
  }, [loadedBgImg, background, stageSize]);

  // Live Web Audio Visualizer + static idle preview
  useEffect(() => {
    if (!visualizer.enabled) return;
    const canvas = vizCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const freqBuf = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;
    const timeBuf = analyserNode ? new Uint8Array(analyserNode.fftSize) : null;

    const drawFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(40, Math.round(rect.width * dpr));
      const h = Math.max(16, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);
      const fill = buildCanvasFillStyle(ctx, w, h, visualizer);
      ctx.fillStyle = fill;
      ctx.strokeStyle = fill;

      const hasLiveSignal = Boolean(isPlaying && analyserNode && freqBuf && timeBuf);

      if (visualizer.style === "bars") {
        const barCount = 48;
        const gap = Math.max(1 * dpr, (w / barCount) * 0.28);
        const barWidth = Math.max(1.5 * dpr, (w - gap * (barCount - 1)) / barCount);

        if (hasLiveSignal && analyserNode && freqBuf) {
          analyserNode.getByteFrequencyData(freqBuf);
        }

        for (let i = 0; i < barCount; i++) {
          let norm = 0.14;
          if (hasLiveSignal && freqBuf) {
            // Log-like frequency mapping
            const frac = i / (barCount - 1);
            const binIdx = Math.min(
              freqBuf.length - 1,
              Math.floor(Math.pow(frac, 1.75) * (freqBuf.length * 0.65))
            );
            norm = Math.max(0.06, Math.sqrt(freqBuf[binIdx] / 255));
          } else {
            // Stylized idle preview wave
            norm = 0.18 + 0.55 * Math.abs(Math.sin(i * 0.34 + 0.8) * Math.cos(i * 0.13));
          }

          const barH = Math.max(2 * dpr, norm * h * 0.92);
          const x = i * (barWidth + gap);
          const y = h - barH;
          ctx.fillRect(x, y, barWidth, barH);
        }
      } else if (visualizer.style === "wave") {
        const cols = 64;
        const stepW = w / cols;
        if (hasLiveSignal && analyserNode && timeBuf) {
          analyserNode.getByteTimeDomainData(timeBuf);
        }
        const midY = h / 2;
        for (let i = 0; i < cols; i++) {
          let amp = 0.2;
          if (hasLiveSignal && timeBuf) {
            const idx = Math.min(timeBuf.length - 1, Math.floor((i / cols) * timeBuf.length));
            amp = Math.min(1, Math.abs(timeBuf[idx] - 128) / 96);
          } else {
            amp = 0.16 + 0.52 * Math.abs(Math.sin(i * 0.28) * Math.cos(i * 0.11));
          }
          const barH = Math.max(2 * dpr, amp * h * 0.92);
          ctx.fillRect(i * stepW + stepW * 0.15, midY - barH / 2, Math.max(1, stepW * 0.7), barH);
        }
      } else {
        // Smooth line
        if (hasLiveSignal && analyserNode && timeBuf) {
          analyserNode.getByteTimeDomainData(timeBuf);
        }
        const pts = 96;
        ctx.lineWidth = Math.max(1.5 * dpr, h * 0.045);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
          const x = (i / (pts - 1)) * w;
          let normY = 0;
          if (hasLiveSignal && timeBuf) {
            const idx = Math.min(timeBuf.length - 1, Math.floor((i / pts) * timeBuf.length));
            normY = (timeBuf[idx] - 128) / 128;
          } else {
            normY = 0.45 * Math.sin(i * 0.25) * Math.sin((i / pts) * Math.PI);
          }
          const y = h / 2 + normY * (h * 0.42);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (isPlaying && analyserNode) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    visualizer.enabled,
    visualizer.style,
    visualizer.color,
    visualizer.colorMode,
    visualizer.gradientColors,
    visualizer.gradientDirection,
    visualizer.widthPct,
    visualizer.heightPct,
    stageSize,
    isPlaying,
    analyserNode,
  ]);

  const shiftedCues = useMemo(
    () => applyOffset(cues, offsetMs, duration > 0 ? duration : undefined),
    [cues, offsetMs, duration]
  );

  const aspectMetrics = getAspectRatioMetrics(aspectRatio);
  const { refWidth, refHeight } = aspectMetrics;
  const maxCharsPerLine = useMemo(
    () =>
      computeMaxCharsPerLine({
        width: refWidth,
        height: refHeight,
        fontSizePx: style.fontSizePx,
        maxWidthPct: style.maxWidthPct,
        bold: style.bold,
        fontFamily: style.fontFamily,
      }),
    [refWidth, refHeight, style.fontSizePx, style.maxWidthPct, style.bold, style.fontFamily]
  );

  const wrappedShiftedCues = useMemo(
    () =>
      shiftedCues.map((cue) => {
        const lines = wrapLyricText(cue.text, maxCharsPerLine);
        return {
          cue: { ...cue, text: lines.join("\n") },
          lineCount: Math.max(1, lines.length),
        };
      }),
    [shiftedCues, maxCharsPerLine]
  );

  const scrollTracks = useMemo(() => {
    if (style.transitionEffect !== "scroll") return [];
    const windows = buildLyricWindows(wrappedShiftedCues.map((w) => w.cue));
    return buildScrollSlotTracks(
      windows,
      style.displayMode,
      style.transitionMs ?? style.fadeMs ?? 280,
      style.inactiveOpacity ?? 0.42,
      wrappedShiftedCues.map((w) => w.lineCount)
    );
  }, [
    wrappedShiftedCues,
    style.transitionEffect,
    style.displayMode,
    style.transitionMs,
    style.fadeMs,
    style.inactiveOpacity,
  ]);

  const safeSnapTargets = useMemo(() => {
    if (aspectRatio !== "9:16") return null;
    const findSafeY = (presets: Array<{ id: string; y: number }>) => ({
      top: presets.find((p) => p.id === "safe-top")?.y,
      bottom: presets.find((p) => p.id === "safe-bottom")?.y,
    });
    return {
      logo: findSafeY(
        computeLogoCornerPresets({
          widthPct: logo.widthPct,
          aspectRatio,
          logoWidth: logoAsset?.width,
          logoHeight: logoAsset?.height,
        })
      ),
      visualizer: findSafeY(
        computeVisualizerPositionPresets({
          aspectRatio,
          heightPct: visualizer.heightPct,
        })
      ),
      lyrics: findSafeY(
        computeLyricsPositionPresets({
          aspectRatio,
          displayMode: style.displayMode,
          fontSizePx: style.fontSizePx,
        })
      ),
    };
  }, [
    aspectRatio,
    logo.widthPct,
    logoAsset?.width,
    logoAsset?.height,
    visualizer.heightPct,
    style.displayMode,
    style.fontSizePx,
  ]);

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
  const dimFontSize = Math.max(8, activeFontSize * INACTIVE_SCALE);
  const scaledOutline = Math.max(0, style.outlineWidth * scaleFactor);
  const scaledShadow = Math.max(0, style.shadowDepth * scaleFactor);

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
    textShadowParts.push(
      `${scaledShadow}px ${scaledShadow}px ${scaledShadow * 1.4}px ${hexToRgba(style.shadowColor || "#000000", 0.7)}`
    );
  }
  const textShadow = textShadowParts.join(", ");

  const useTextGradient =
    style.textColorMode === "gradient" && (style.textGradientColors?.length ?? 0) >= 2;
  const textGradientCss = useTextGradient
    ? style.textGradientDirection === "vertical"
      ? `linear-gradient(to bottom, ${style.textGradientColors.slice(0, 8).join(", ")})`
      : `linear-gradient(to right, ${style.textGradientColors.slice(0, 8).join(", ")})`
    : undefined;

  const renderActiveTextSpan = (text: string) => {
    if (!useTextGradient || !textGradientCss) {
      return (
        <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
          {text}
        </span>
      );
    }
    return (
      <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
        <span className="relative inline-block max-w-full whitespace-pre-line">
          <span
            aria-hidden="true"
            className="whitespace-pre-line"
            style={{
              color: "transparent",
              textShadow: textShadow || "none",
            }}
          >
            {text}
          </span>
          <span
            className="pointer-events-none absolute inset-0 whitespace-pre-line"
            style={{
              backgroundImage: textGradientCss,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              WebkitTextFillColor: "transparent",
              color: "transparent",
              textShadow: "none",
            }}
          >
            {text}
          </span>
        </span>
      </span>
    );
  };

  const boxStyle = style.boxEnabled
    ? {
        backgroundColor: hexToRgba(style.boxColor, style.boxOpacity),
        padding: `${Math.max(2, activeFontSize * 0.14)}px ${Math.max(5, activeFontSize * 0.34)}px`,
        borderRadius: `${Math.max(3, activeFontSize * 0.12)}px`,
      }
    : undefined;

  const transitionMs = style.transitionMs ?? style.fadeMs ?? 280;
  let fadeAlpha = 1;
  if (style.transitionEffect === "fade") {
    if (activeIdx !== -1 && transitionMs > 0) {
      const cue = shiftedCues[activeIdx];
      const fadeSec = transitionMs / 1000;
      const sinceStart = currentTime - cue.startSec;
      const untilEnd = cue.endSec - currentTime;
      if (sinceStart < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, sinceStart / fadeSec));
      if (untilEnd < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, untilEnd / fadeSec));
    } else if (previewCueIdx !== -1 && activeIdx === -1 && isPlaying) {
      fadeAlpha = 0;
    }
  } else if (style.transitionEffect === "none" && activeIdx === -1 && isPlaying) {
    fadeAlpha = 0;
  }

  const handlePointerDown = (target: Exclude<DragTarget, null>, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointerX = (e.clientX - rect.left) / rect.width;
    const pointerY = (e.clientY - rect.top) / rect.height;
    const current =
      target === "logo"
        ? { x: logo.x, y: logo.y }
        : target === "visualizer"
          ? { x: visualizer.x, y: visualizer.y }
          : { x: style.x, y: style.y };
    dragStartOffset.current = { dx: pointerX - current.x, dy: pointerY - current.y };
    onDragStart?.();
    setDragTarget(target);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragTarget) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;

    let nx = (e.clientX - rect.left) / rect.width - dragStartOffset.current.dx;
    let ny = (e.clientY - rect.top) / rect.height - dragStartOffset.current.dy;
    const minPos = dragTarget === "logo" ? LOGO_POS_MIN : 0;
    const maxPos = dragTarget === "logo" ? LOGO_POS_MAX : 1;
    nx = Math.max(minPos, Math.min(maxPos, nx));
    ny = Math.max(minPos, Math.min(maxPos, ny));

    const snappedX = Math.abs(nx - 0.5) < 0.025;
    if (snappedX) nx = 0.5;
    setSnapX(snappedX);

    let nextSnapY: "center" | "safe-top" | "safe-bottom" | null = null;
    if (Math.abs(ny - 0.5) < 0.025) {
      ny = 0.5;
      nextSnapY = "center";
    } else if (safeSnapTargets) {
      const targetBounds = safeSnapTargets[dragTarget];
      if (targetBounds.top !== undefined && Math.abs(ny - targetBounds.top) < 0.02) {
        ny = targetBounds.top;
        nextSnapY = "safe-top";
      } else if (targetBounds.bottom !== undefined && Math.abs(ny - targetBounds.bottom) < 0.02) {
        ny = targetBounds.bottom;
        nextSnapY = "safe-bottom";
      }
    }
    setSnapYTarget(nextSnapY);

    const roundedX = Number(nx.toFixed(4));
    const roundedY = Number(ny.toFixed(4));

    if (dragTarget === "logo") {
      onChangeLogoPos(roundedX, roundedY);
    } else if (dragTarget === "visualizer") {
      onChangeVisualizerPos(roundedX, roundedY);
    } else {
      onChangeLyricsPos(roundedX, roundedY);
    }
  };

  const handlePointerUp = () => {
    if (dragTarget) {
      onDragEnd?.();
    }
    setDragTarget(null);
    setSnapX(false);
    setSnapYTarget(null);
  };

  const showPrevSlot = style.displayMode === "three-line";
  const showNextSlot = style.displayMode === "current-next" || style.displayMode === "three-line";
  const inactiveOp = style.inactiveOpacity ?? 0.42;

  const placeholderActiveLines = isPlaceholderPreview
    ? wrapLyricText("Your timed lyrics appear here", maxCharsPerLine)
    : [];
  const placeholderPrevLines = isPlaceholderPreview
    ? wrapLyricText("Previous line (dimmed)", maxCharsPerLine)
    : [];
  const placeholderNextLines = isPlaceholderPreview
    ? wrapLyricText("Upcoming line (dimmed)", maxCharsPerLine)
    : [];

  const activeText = isPlaceholderPreview
    ? placeholderActiveLines.join("\n")
    : previewCueIdx !== -1
      ? wrappedShiftedCues[previewCueIdx].cue.text
      : "";
  const activeLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderActiveLines.length)
    : previewCueIdx !== -1
      ? wrappedShiftedCues[previewCueIdx].lineCount
      : 1;

  const prevText = isPlaceholderPreview
    ? placeholderPrevLines.join("\n")
    : previewCueIdx > 0
      ? wrappedShiftedCues[previewCueIdx - 1].cue.text
      : "";
  const prevLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderPrevLines.length)
    : previewCueIdx > 0
      ? wrappedShiftedCues[previewCueIdx - 1].lineCount
      : 1;

  const nextText = isPlaceholderPreview
    ? placeholderNextLines.join("\n")
    : previewCueIdx !== -1 && previewCueIdx < wrappedShiftedCues.length - 1
      ? wrappedShiftedCues[previewCueIdx + 1].cue.text
      : "";
  const nextLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderNextLines.length)
    : previewCueIdx !== -1 && previewCueIdx < wrappedShiftedCues.length - 1
      ? wrappedShiftedCues[previewCueIdx + 1].lineCount
      : 1;

  const prevCenterOffsetPx =
    computePrevCenterOffsetUnits(activeLineCount, prevLineCount) * activeFontSize;
  const nextCenterOffsetPx =
    computeNextCenterOffsetUnits(activeLineCount, nextLineCount) * activeFontSize;

  const staticHitHeightPx = Math.max(
    activeFontSize * (activeLineCount * ACTIVE_LINE_HEIGHT_MULT + 1.2),
    (showPrevSlot ? Math.abs(prevCenterOffsetPx) + prevLineCount * dimFontSize * ACTIVE_LINE_HEIGHT_MULT * 0.6 : 0) +
      (showNextSlot ? Math.abs(nextCenterOffsetPx) + nextLineCount * dimFontSize * ACTIVE_LINE_HEIGHT_MULT * 0.6 : 0) +
      activeFontSize * 0.8
  );

  const evaluatedScrollSlots =
    style.transitionEffect === "scroll" && !isPlaceholderPreview && shiftedCues.length > 0
      ? evaluateScrollTracksAtTime(scrollTracks, currentTime)
      : [];

  // When paused on Scroll Up outside active windows (e.g. t=0 intro), show preview cue cleanly
  const useStaticPreviewInScroll =
    style.transitionEffect === "scroll" &&
    (isPlaceholderPreview || (evaluatedScrollSlots.length === 0 && !isPlaying && previewCueIdx !== -1));

  const displayTime = isScrubbing ? scrubTime : currentTime;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;
  const exportTrimRange = resolveExportTrimRange({
    trimStartSec: exportTrimStartSec,
    trimEndSec: exportTrimEndSec,
    totalDurationSec: duration,
  });
  const trimStartPct =
    duration > 0 ? (exportTrimRange.startSec / exportTrimRange.fullDurationSec) * 100 : 0;
  const trimEndPct =
    duration > 0 ? (exportTrimRange.endSec / exportTrimRange.fullDurationSec) * 100 : 100;

  const computeTimeFromPointer = (clientX: number): number => {
    const rect = seekBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * duration).toFixed(3));
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!audioAsset || duration <= 0) return;
    e.preventDefault();
    const targetSec = computeTimeFromPointer(e.clientX);
    setIsScrubbing(true);
    setScrubTime(targetSec);
    onScrubStart?.();
    onSeek(targetSec);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing || !audioAsset || duration <= 0) return;
    const targetSec = computeTimeFromPointer(e.clientX);
    setScrubTime(targetSec);
    onSeek(targetSec);
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    const targetSec = computeTimeFromPointer(e.clientX);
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

  const isBgImageVisible = Boolean(
    bgAsset && background.mode === "image" && background.imageVisible !== false
  );
  const isLogoVisible = Boolean(logoAsset && logo.enabled);
  const isVisualizerVisible = Boolean(visualizer.enabled);
  const isLyricsVisible = style.enabled !== false;

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-[#161616]">
      {/* Canvas viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-5 pt-11 pb-5">
        {/* Compact Layer Visibility Strip (Preview & Export) */}
        <div
          className="absolute top-2.5 left-3 z-20 flex flex-wrap items-center gap-1"
          role="toolbar"
          aria-label="Layer visibility"
        >
          {(
            [
              {
                id: "bg",
                label: "BG",
                visible: isBgImageVisible,
                disabled: !bgAsset,
                onClick: onToggleBgVisible,
                activeClass: "border-[#3771C8]/60 bg-[#3771C8]/20 text-blue-100 hover:bg-[#3771C8]/30",
                title: !bgAsset
                  ? "Upload a background image first"
                  : isBgImageVisible
                    ? "Hide background image (Preview & Export)"
                    : "Show background image",
              },
              {
                id: "logo",
                label: "Logo",
                visible: isLogoVisible,
                disabled: !logoAsset,
                onClick: onToggleLogoVisible,
                activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100 hover:bg-[#00AA00]/30",
                title: !logoAsset
                  ? "Upload a logo first"
                  : isLogoVisible
                    ? "Hide logo (Preview & Export)"
                    : "Show logo",
              },
              {
                id: "visualizer",
                label: "Visualizer",
                visible: isVisualizerVisible,
                disabled: false,
                onClick: onToggleVisualizerVisible,
                activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100 hover:bg-[#00AA00]/30",
                title: isVisualizerVisible
                  ? "Hide audio visualizer (Preview & Export)"
                  : "Show audio visualizer",
              },
              {
                id: "lyrics",
                label: "Lyrics",
                visible: isLyricsVisible,
                disabled: false,
                onClick: onToggleLyricsVisible,
                activeClass: "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-100 hover:bg-[#FF6600]/30",
                title: isLyricsVisible
                  ? "Hide lyrics & subtitles (Preview & Export)"
                  : "Show lyrics & subtitles",
              },
            ] as const
          ).map((layer) => (
            <button
              key={layer.id}
              type="button"
              disabled={layer.disabled}
              onClick={layer.onClick}
              title={layer.title}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                layer.visible
                  ? layer.activeClass
                  : "border-[#434343] bg-[#222]/90 text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
              }`}
            >
              {layer.visible ? (
                <Eye className="h-3 w-3 shrink-0" />
              ) : (
                <EyeOff className="h-3 w-3 shrink-0" />
              )}
              <span>{layer.label}</span>
            </button>
          ))}
        </div>

        {aspectRatio === "9:16" && (
          <button
            type="button"
            onClick={() => setShowSafeArea((v) => !v)}
            className={`absolute top-2.5 right-3 z-20 flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              showSafeArea
                ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
                : "border-[#434343] bg-[#222]/90 text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title="Toggle 9:16 vertical safe-area guide (preview only — never exported)"
          >
            {showSafeArea ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>Safe Area</span>
          </button>
        )}

        <div
          className="flex h-full w-full items-center justify-center"
          style={{ containerType: "size" }}
        >
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              backgroundColor: background.color || "#000000",
              aspectRatio: aspectMetrics.cssAspectRatio,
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

          {/* Optional draggable Audio Visualizer (rendered below lyrics) */}
          {visualizer.enabled && (
            <div
              onPointerDown={(e) => handlePointerDown("visualizer", e)}
              style={{
                left: `${visualizer.x * 100}%`,
                top: `${visualizer.y * 100}%`,
                width: `${visualizer.widthPct * 100}%`,
                height: `${visualizer.heightPct * 100}%`,
                opacity: visualizer.opacity,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded active:cursor-grabbing ${
                dragTarget === "visualizer"
                  ? "ring-2 ring-[#3771C8]"
                  : "hover:ring-1 hover:ring-dashed hover:ring-[#3771C8]/70"
              }`}
              title="Drag to move audio visualizer"
            >
              <canvas ref={vizCanvasRef} className="pointer-events-none block h-full w-full" />
            </div>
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
          {isLyricsVisible &&
            (style.transitionEffect === "scroll" && !useStaticPreviewInScroll ? (
            <div
              onPointerDown={(e) => handlePointerDown("lyrics", e)}
              style={{
                left: `${style.x * 100}%`,
                top: `${style.y * 100}%`,
                width: `${style.maxWidthPct * 100}%`,
                height: `${Math.max(activeFontSize * 5.2, staticHitHeightPx)}px`,
                textAlign: style.align,
                fontFamily: `"${style.fontFamily}", sans-serif`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${
                dragTarget === "lyrics"
                  ? "ring-2 ring-[#FF6600]"
                  : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60"
              }`}
              title="Drag to reposition lyrics"
            >
              {evaluatedScrollSlots.map((slot) => {
                const isActive = slot.role === "active";
                return (
                  <div
                    key={slot.key}
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: `calc(50% + ${slot.yUnits * activeFontSize}px)`,
                      transform: `translateY(-50%) scale(${slot.scale})`,
                      transformOrigin:
                        style.align === "left"
                          ? "left center"
                          : style.align === "right"
                            ? "right center"
                            : "center center",
                      fontSize: `${activeFontSize}px`,
                      fontWeight: style.bold && isActive ? 700 : 400,
                      color: style.textColor,
                      opacity: slot.opacity,
                      lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                      whiteSpace: "pre-line",
                      textShadow:
                        isActive && useTextGradient
                          ? "none"
                          : isActive
                            ? textShadow
                            : style.boxEnabled
                              ? "none"
                              : "0 1px 4px rgba(0,0,0,0.6)",
                    }}
                  >
                    {isActive ? (
                      renderActiveTextSpan(slot.text)
                    ) : (
                      <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
                        {slot.text}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            (activeText || prevText || nextText) && (
              <div
                onPointerDown={(e) => handlePointerDown("lyrics", e)}
                style={{
                  left: `${style.x * 100}%`,
                  top: `${style.y * 100}%`,
                  width: `${style.maxWidthPct * 100}%`,
                  height: `${staticHitHeightPx}px`,
                  textAlign: style.align,
                  fontFamily: `"${style.fontFamily}", sans-serif`,
                  opacity: isPlaceholderPreview ? 0.85 : fadeAlpha,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${
                  dragTarget === "lyrics"
                    ? "ring-2 ring-[#FF6600]"
                    : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60"
                }`}
                title="Drag to reposition lyrics"
              >
                {showPrevSlot && prevText && (
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: `calc(50% + ${prevCenterOffsetPx}px)`,
                      transform: "translateY(-50%)",
                      fontSize: `${dimFontSize}px`,
                      color: hexToRgba(style.textColor, inactiveOp),
                      lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                      whiteSpace: "pre-line",
                      textShadow: style.boxEnabled ? "none" : "0 1px 4px rgba(0,0,0,0.6)",
                    }}
                  >
                    <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
                      {prevText}
                    </span>
                  </div>
                )}

                {activeText && (
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: "50%",
                      transform: "translateY(-50%)",
                      fontSize: `${activeFontSize}px`,
                      fontWeight: style.bold ? 700 : 400,
                      color: style.textColor,
                      lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                      whiteSpace: "pre-line",
                      textShadow: useTextGradient ? "none" : textShadow,
                    }}
                  >
                    {renderActiveTextSpan(activeText)}
                  </div>
                )}

                {showNextSlot && nextText && (
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: `calc(50% + ${nextCenterOffsetPx}px)`,
                      transform: "translateY(-50%)",
                      fontSize: `${dimFontSize}px`,
                      color: hexToRgba(style.textColor, inactiveOp),
                      lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                      whiteSpace: "pre-line",
                      textShadow: style.boxEnabled ? "none" : "0 1px 4px rgba(0,0,0,0.6)",
                    }}
                  >
                    <span style={boxStyle} className="inline-block max-w-full whitespace-pre-line">
                      {nextText}
                    </span>
                  </div>
                )}
              </div>
            )
          ))}

          {/* 9:16 Vertical Safe Area Overlay (preview-only — never exported) */}
          {aspectRatio === "9:16" &&
            (showSafeArea || snapYTarget === "safe-top" || snapYTarget === "safe-bottom") && (
              <>
                <div
                  style={{ height: `${VERTICAL_SAFE_TOP * 100}%` }}
                  className={`pointer-events-none absolute top-0 right-0 left-0 z-10 flex items-end justify-center pb-1 transition-colors ${
                    snapYTarget === "safe-top"
                      ? "border-b-2 border-[#FF6600] bg-[#FF6600]/15"
                      : "border-b border-dashed border-amber-400/55 bg-black/25"
                  }`}
                >
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide ${
                      snapYTarget === "safe-top"
                        ? "bg-[#FF6600] text-black"
                        : "bg-black/55 text-amber-200/80"
                    }`}
                  >
                    SAFE TOP ({Math.round(VERTICAL_SAFE_TOP * 100)}%)
                  </span>
                </div>

                <div
                  style={{ height: `${(1 - VERTICAL_SAFE_BOTTOM) * 100}%` }}
                  className={`pointer-events-none absolute right-0 bottom-0 left-0 z-10 flex items-start justify-center pt-1 transition-colors ${
                    snapYTarget === "safe-bottom"
                      ? "border-t-2 border-[#FF6600] bg-[#FF6600]/15"
                      : "border-t border-dashed border-amber-400/55 bg-black/25"
                  }`}
                >
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide ${
                      snapYTarget === "safe-bottom"
                        ? "bg-[#FF6600] text-black"
                        : "bg-black/55 text-amber-200/80"
                    }`}
                  >
                    SAFE BOTTOM ({Math.round((1 - VERTICAL_SAFE_BOTTOM) * 100)}%)
                  </span>
                </div>
              </>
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

      {/* Transport & Global Offset Bar */}
      <div className="border-t border-[#434343] bg-[#202020] px-4 py-3">
        {/* Seek bar (exact pointer-capture track) */}
        <div className="mb-2.5 flex items-center gap-3">
          <span className="w-16 font-mono text-xs text-neutral-300">
            {formatTimestamp(displayTime)}
          </span>
          <div
            ref={seekBarRef}
            role="slider"
            aria-label="Audio seek position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(displayTime)}
            tabIndex={audioAsset ? 0 : -1}
            onPointerDown={handleSeekPointerDown}
            onPointerMove={handleSeekPointerMove}
            onPointerUp={handleSeekPointerUp}
            onPointerCancel={handleSeekPointerUp}
            className={`group relative flex h-5 flex-1 touch-none select-none items-center ${
              audioAsset ? "cursor-pointer" : "cursor-not-allowed opacity-50"
            }`}
          >
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#3a3a3a] group-hover:h-2">
              {exportTrimRange.isTrimmed && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 bg-[#3771C8]/55"
                  style={{
                    left: `${trimStartPct}%`,
                    width: `${Math.max(0.5, trimEndPct - trimStartPct)}%`,
                  }}
                />
              )}
              <div
                className="relative h-full bg-[#FF6600]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {audioAsset && exportTrimRange.isTrimmed && (
              <>
                <div
                  className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-[#3771C8] shadow"
                  style={{ left: `${trimStartPct}%` }}
                  title={`Export Start: ${formatTimestamp(exportTrimRange.startSec)}`}
                />
                <div
                  className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-[#3771C8] shadow"
                  style={{ left: `${trimEndPct}%` }}
                  title={`Export End: ${formatTimestamp(exportTrimRange.endSec)}`}
                />
              </>
            )}
            {audioAsset && (
              <div
                className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-[#FF6600] shadow transition-transform ${
                  isScrubbing ? "scale-115" : "scale-0 group-hover:scale-100"
                }`}
                style={{ left: `${progressPct}%` }}
              />
            )}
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
