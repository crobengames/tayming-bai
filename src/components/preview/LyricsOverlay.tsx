import { memo, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  buildInstrumentalBreakWindows,
  evaluateInstrumentalBreakAtTime,
  hasAdvancedLyricsFeatures,
  type AspectRatio,
  type InstrumentalBreakWindow,
  type LyricCue,
  type LyricsStyleConfig,
} from "../../shared/types";
import { buildLinearGradientCss, hexToRgba } from "../../shared/colorUtils";
import { getAspectRatioMetrics } from "../../shared/positionPresets";
import { computeZoomedCanvasSize } from "../../shared/previewZoom";
import { sampleParticleAudioEnergy } from "../../shared/particleEngine";
import { findActiveCueIndex, findDisplayContextIndex } from "../../shared/subtitles";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../../shared/lyricLayout";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  evaluateScrollTracksAtTime,
  INACTIVE_SCALE,
} from "../../shared/lyricTimeline";
import {
  COUNTDOWN_TOTAL_DOTS,
  VIDEOKE_LINE_HEIGHT_MULT,
  buildKaraokeCountdowns,
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  computeVideokeLaneYUnits,
  evaluateCountdownAtTime,
  evaluateKaraokeCueAtTime,
  evaluateVideokeTracksAtTime,
  type EvaluatedCountdown,
  type KaraokeWrappedLine,
} from "../../shared/karaoke";
import type { VisualizerTrackData } from "../../shared/visualizerEngine";
import { drawCountdownDots } from "../../browser/styledTextCanvas";
import { drawAdvancedTextBlock } from "../../utils/advancedTextCanvas";
import type { PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import { buildFontFamilyWithEmoji } from "../../shared/emoji";
import { resolveCueFontFamily } from "../../shared/fonts";
import { StyledTextContent, type KaraokeTextRenderProps } from "./StyledTextContent";

interface LyricsOverlayProps {
  shiftedCues: LyricCue[];
  style: LyricsStyleConfig;
  aspectRatio: AspectRatio;
  stageSize: { width: number; height: number };
  playbackStore: PlaybackTimeStore;
  isPlaying: boolean;
  previewMotionWhenPaused?: boolean;
  previewZoom?: number;
  visualizerTrack?: VisualizerTrackData | null;
  charBgImages?: Readonly<Record<string, HTMLImageElement>>;
  isDragging: boolean;
  zIndex?: number;
  audioStartSec?: number;
  audioTrimStartSec?: number;
  audioEndSec?: number;
  titleCardWindow?: { startSec: number; endSec: number } | null;
  endCardWindow?: { startSec: number; endSec: number; holdAtEnd?: boolean } | null;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
}

interface WrappedShiftedCueEntry {
  cue: LyricCue;
  lines: string[];
  lineCount: number;
  fontFamily: string;
}

interface PlaceholderLinesSet {
  prev: string[];
  active: string[];
  next: string[];
}

function computeLyricTimeState(params: {
  timeSec: number;
  shiftedCues: LyricCue[];
  isPlaying: boolean;
  titleCardWindow: { startSec: number; endSec: number } | null;
  endCardWindow: { startSec: number; endSec: number; holdAtEnd?: boolean } | null;
  karaokeCountdownEnabled: boolean;
  isVideokeTwoLine: boolean;
  placeholderLines: PlaceholderLinesSet;
  countdownWindows: ReturnType<typeof buildKaraokeCountdowns>;
}): {
  activeIdx: number;
  shouldSuppressIdle: boolean;
  previewCueIdx: number;
  isPlaceholderPreview: boolean;
  activeCountdown: EvaluatedCountdown | null;
} {
  const {
    timeSec,
    shiftedCues,
    isPlaying,
    titleCardWindow,
    endCardWindow,
    karaokeCountdownEnabled,
    isVideokeTwoLine,
    placeholderLines,
    countdownWindows,
  } = params;

  const activeIdx = findActiveCueIndex(shiftedCues, timeSec);
  const contextIdx = isPlaying ? activeIdx : findDisplayContextIndex(shiftedCues, timeSec);
  const isInsideTitleCardWindow =
    titleCardWindow !== null &&
    timeSec >= titleCardWindow.startSec - 0.001 &&
    timeSec < titleCardWindow.endSec;
  const isInsideEndCardWindow =
    endCardWindow !== null &&
    timeSec >= endCardWindow.startSec - 0.001 &&
    (endCardWindow.holdAtEnd
      ? timeSec <= endCardWindow.endSec + 0.001
      : timeSec < endCardWindow.endSec);
  const shouldSuppressIdle =
    (isInsideTitleCardWindow || isInsideEndCardWindow) && !isPlaying && activeIdx === -1;
  const previewCueIdx = shouldSuppressIdle
    ? -1
    : contextIdx !== -1
      ? contextIdx
      : shiftedCues.length > 0 && !isPlaying && timeSec === 0
        ? 0
        : -1;
  const isPlaceholderPreview = !shouldSuppressIdle && shiftedCues.length === 0 && !isPlaying;

  let activeCountdown: EvaluatedCountdown | null = null;
  if (karaokeCountdownEnabled) {
    if (isPlaceholderPreview) {
      const topUnits = isVideokeTwoLine
        ? computeVideokeLaneYUnits(0, placeholderLines.active.length) -
          (placeholderLines.active.length * VIDEOKE_LINE_HEIGHT_MULT) / 2 -
          ACTIVE_LINE_HEIGHT_MULT * 0.68
        : -(placeholderLines.active.length * ACTIVE_LINE_HEIGHT_MULT) / 2 -
          ACTIVE_LINE_HEIGHT_MULT * 0.68;
      activeCountdown = {
        key: "placeholder_cd",
        activeDots: COUNTDOWN_TOTAL_DOTS,
        totalDots: COUNTDOWN_TOTAL_DOTS,
        yUnits: topUnits,
        opacity: 0.95,
      };
    } else {
      activeCountdown = evaluateCountdownAtTime(countdownWindows, timeSec);
    }
  }

  return {
    activeIdx,
    shouldSuppressIdle,
    previewCueIdx,
    isPlaceholderPreview,
    activeCountdown,
  };
}

interface AdvancedLyricsCanvasOverlayProps {
  shiftedCues: LyricCue[];
  style: LyricsStyleConfig;
  stageSize: { width: number; height: number };
  playbackStore: PlaybackTimeStore;
  isPlaying: boolean;
  previewMotionWhenPaused: boolean;
  previewZoom: number;
  visualizerTrack: VisualizerTrackData | null;
  charBgImages?: Readonly<Record<string, HTMLImageElement>>;
  zIndex?: number;
  audioStartSec?: number;
  audioTrimStartSec?: number;
  audioEndSec?: number;
  ringClass: string;
  titleCardWindow: { startSec: number; endSec: number } | null;
  endCardWindow: { startSec: number; endSec: number; holdAtEnd?: boolean } | null;
  wrappedShiftedCues: WrappedShiftedCueEntry[];
  karaokeEnabled: boolean;
  karaokeMode: "wipe" | "step";
  karaokeCountdownEnabled: boolean;
  isVideokeTwoLine: boolean;
  karaokeLinesByCue: KaraokeWrappedLine[][];
  placeholderLines: PlaceholderLinesSet;
  placeholderKaraoke: KaraokeWrappedLine[];
  scrollTracks: ReturnType<typeof buildScrollSlotTracks>;
  videokeTracks: ReturnType<typeof buildVideokeTwoLineTracks>;
  countdownWindows: ReturnType<typeof buildKaraokeCountdowns>;
  instrumentalBreakWindows: InstrumentalBreakWindow[];
  activeFontSize: number;
  dimFontSize: number;
  scaleFactor: number;
  monochromeEmoji: boolean;
  useTextGradient: boolean;
  useKaraokeGradient: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
}

const AdvancedLyricsCanvasOverlay = memo(function AdvancedLyricsCanvasOverlay({
  shiftedCues,
  style,
  stageSize,
  playbackStore,
  isPlaying,
  previewMotionWhenPaused,
  previewZoom,
  visualizerTrack,
  charBgImages,
  zIndex,
  audioStartSec = 0,
  audioTrimStartSec = 0,
  audioEndSec,
  ringClass,
  titleCardWindow,
  endCardWindow,
  wrappedShiftedCues,
  karaokeEnabled,
  karaokeMode,
  karaokeCountdownEnabled,
  isVideokeTwoLine,
  karaokeLinesByCue,
  placeholderLines,
  placeholderKaraoke,
  scrollTracks,
  videokeTracks,
  countdownWindows,
  instrumentalBreakWindows,
  activeFontSize,
  dimFontSize,
  scaleFactor,
  monochromeEmoji,
  useTextGradient,
  useKaraokeGradient,
  onPointerDown,
  onDoubleClick,
}: AdvancedLyricsCanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const idleCfg = style.idleEffect ?? DEFAULT_TEXT_IDLE_CONFIG;
  const charBgCfg = style.charBackground ?? DEFAULT_CHAR_BACKGROUND_CONFIG;
  const transOpts = style.transitionOptions ?? DEFAULT_TEXT_TRANSITION_OPTIONS;
  const hasIdleMotion = idleCfg.effect !== "none" && idleCfg.intensity > 0.001;
  const needsBeatEnergy = idleCfg.effect === "beat-bounce" && idleCfg.intensity > 0.001;

  // Narrow boolean selector: only re-renders when entering/leaving card idle suppression while paused
  const getSuppressSnapshot = useCallback(() => {
    if (isPlaying) return false;
    const t = playbackStore.getTime();
    const aIdx = findActiveCueIndex(shiftedCues, t);
    if (aIdx !== -1) return false;
    const inTitle =
      titleCardWindow !== null &&
      t >= titleCardWindow.startSec - 0.001 &&
      t < titleCardWindow.endSec;
    const inEnd =
      endCardWindow !== null &&
      t >= endCardWindow.startSec - 0.001 &&
      (endCardWindow.holdAtEnd ? t <= endCardWindow.endSec + 0.001 : t < endCardWindow.endSec);
    return inTitle || inEnd;
  }, [isPlaying, playbackStore, shiftedCues, titleCardWindow, endCardWindow]);

  const shouldSuppressIdle = useSyncExternalStore(
    playbackStore.subscribe,
    getSuppressSnapshot,
    getSuppressSnapshot
  );

  // Imperative 60fps canvas rendering directly subscribed to playbackStore (zero React re-renders)
  useEffect(() => {
    if (shouldSuppressIdle) return;

    const paint = (evalTimeSec: number, idleClockSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { width: cw, height: ch } = computeZoomedCanvasSize({
        cssWidth: stageSize.width,
        cssHeight: stageSize.height,
        devicePixelRatio: window.devicePixelRatio || 1,
        zoom: previewZoom,
        minWidth: 64,
        minHeight: 64,
        maxWidth: 2560,
        maxHeight: 2560,
      });
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(cw / Math.max(1, stageSize.width), 0, 0, ch / Math.max(1, stageSize.height), 0, 0);
      ctx.clearRect(0, 0, stageSize.width, stageSize.height);

      const { activeIdx, previewCueIdx, isPlaceholderPreview, activeCountdown } =
        computeLyricTimeState({
          timeSec: evalTimeSec,
          shiftedCues,
          isPlaying,
          titleCardWindow,
          endCardWindow,
          karaokeCountdownEnabled,
          isVideokeTwoLine,
          placeholderLines,
          countdownWindows,
        });

      const boxW = style.maxWidthPct * stageSize.width;
      const centerX = style.x * stageSize.width;
      const anchorX =
        style.align === "left"
          ? centerX - boxW / 2
          : style.align === "right"
            ? centerX + boxW / 2
            : centerX;
      const centerY = style.y * stageSize.height;
      const scaledOutline = Math.max(0, style.outlineWidth * scaleFactor);
      const scaledShadow = Math.max(0, style.shadowDepth * scaleFactor);
      const letterSpacing = (style.letterSpacingPx ?? 0) * scaleFactor;
      const inAudioWindow =
        evalTimeSec >= audioStartSec - 0.001 &&
        (audioEndSec === undefined || evalTimeSec <= audioEndSec + 0.001);
      const sourceAudioSec = audioTrimStartSec + (evalTimeSec - audioStartSec);
      const audioEnergy =
        inAudioWindow && needsBeatEnergy && visualizerTrack
          ? sampleParticleAudioEnergy(visualizerTrack, sourceAudioSec, 1)
          : 0;

      if (activeCountdown) {
        drawCountdownDots({
          ctx,
          anchorX,
          centerY: centerY + activeCountdown.yUnits * activeFontSize,
          align: style.align,
          activeFontSize,
          activeDots: activeCountdown.activeDots,
          totalDots: activeCountdown.totalDots,
          dotColor: style.karaokeCountdownColor || "#ffd400",
          dimColor: style.textColor,
          outlineColor: style.outlineColor,
          outlineWidth: Math.max(1.5 * scaleFactor, scaledOutline),
          opacity: activeCountdown.opacity,
        });
      }

      const activeBreak =
        instrumentalBreakWindows.length > 0 && activeIdx === -1
          ? evaluateInstrumentalBreakAtTime(instrumentalBreakWindows, evalTimeSec)
          : null;
      if (activeBreak) {
        drawAdvancedTextBlock({
          ctx,
          lines: [activeBreak.text],
          anchorX,
          centerY,
          align: style.align,
          fontFamily: style.fontFamily,
          monochromeEmoji,
          fontSizePx: activeFontSize * 0.92,
          bold: style.bold,
          fillColor: style.textColor,
          gradientColors: useTextGradient ? style.textGradientColors : undefined,
          gradientDirection: style.textGradientDirection,
          opacity: activeBreak.opacity,
          outlineWidth: scaledOutline,
          outlineColor: style.outlineColor,
          shadowDepth: scaledShadow,
          shadowColor: style.shadowColor || "#000000",
          boxEnabled: style.boxEnabled,
          boxColor: style.boxColor,
          boxOpacity: style.boxOpacity,
          letterSpacingPx: letterSpacing,
          lineHeightMult: ACTIVE_LINE_HEIGHT_MULT,
          scaleFactor,
          scale: activeBreak.scale,
          transitionEffect: "none",
          transitionOptions: DEFAULT_TEXT_TRANSITION_OPTIONS,
          startSec: -1000,
          endSec: 1e9,
          enterSec: 0,
          exitSec: 0,
          playbackSec: evalTimeSec,
          holdAtEndBoundary: true,
          idleEffect: DEFAULT_TEXT_IDLE_CONFIG,
          audioEnergy: 0,
          charBackground: DEFAULT_CHAR_BACKGROUND_CONFIG,
          charBgImages,
        });
        return;
      }

      const drawCue = (opts: {
        lines: string[];
        cueIdx: number;
        cy: number;
        opacity: number;
        scale: number;
        isActive: boolean;
        startSec: number;
        endSec: number;
        enterSec: number;
        exitSec: number;
        evalT: number;
      }) => {
        const cueFont =
          opts.cueIdx >= 0 && opts.cueIdx < wrappedShiftedCues.length
            ? wrappedShiftedCues[opts.cueIdx].fontFamily
            : style.fontFamily;
        const kLines =
          opts.isActive && karaokeEnabled
            ? opts.cueIdx === -2
              ? placeholderKaraoke
              : karaokeLinesByCue[opts.cueIdx]
            : undefined;
        const evalKLines =
          kLines && kLines.length > 0
            ? evaluateKaraokeCueAtTime(kLines, opts.evalT, karaokeMode)
            : undefined;

        drawAdvancedTextBlock({
          ctx,
          lines: opts.lines,
          anchorX,
          centerY: opts.cy,
          align: style.align,
          fontFamily: cueFont,
          monochromeEmoji,
          fontSizePx: opts.isActive ? activeFontSize : dimFontSize,
          bold: opts.isActive ? style.bold : false,
          fillColor: style.textColor,
          gradientColors: opts.isActive && useTextGradient ? style.textGradientColors : undefined,
          gradientDirection: style.textGradientDirection,
          opacity: opts.opacity,
          outlineWidth: opts.isActive ? scaledOutline : 0,
          outlineColor: style.outlineColor,
          shadowDepth: opts.isActive
            ? scaledShadow
            : style.boxEnabled
              ? 0
              : 1.5 * scaleFactor,
          shadowColor: style.shadowColor || "#000000",
          boxEnabled: style.boxEnabled,
          boxColor: style.boxColor,
          boxOpacity: style.boxOpacity,
          letterSpacingPx: opts.isActive ? letterSpacing : letterSpacing * INACTIVE_SCALE,
          lineHeightMult: ACTIVE_LINE_HEIGHT_MULT,
          scaleFactor,
          scale: opts.scale,
          transitionEffect: opts.isActive ? style.transitionEffect : "none",
          transitionOptions: transOpts,
          startSec: opts.startSec,
          endSec: opts.endSec,
          enterSec: opts.enterSec,
          exitSec: opts.exitSec,
          playbackSec: idleClockSec,
          holdAtEndBoundary: true,
          idleEffect: opts.isActive ? idleCfg : DEFAULT_TEXT_IDLE_CONFIG,
          audioEnergy,
          charBackground: opts.isActive ? charBgCfg : DEFAULT_CHAR_BACKGROUND_CONFIG,
          charBgImages,
          karaokeLines: evalKLines,
          karaokeHighlightColor: style.karaokeHighlightColor || "#00b4ff",
          karaokeHighlightGradientColors: useKaraokeGradient
            ? style.karaokeHighlightGradientColors
            : undefined,
          karaokeHighlightGradientDirection: style.karaokeHighlightGradientDirection,
        });
      };

      const transSec =
        style.transitionEffect === "none" ? 0 : Math.max(0, style.transitionMs ?? style.fadeMs ?? 280) / 1000;

      if (isVideokeTwoLine) {
        const waitingOp = Math.max(0.55, style.inactiveOpacity ?? 0.85);
        const liveSlots =
          !isPlaceholderPreview && shiftedCues.length > 0
            ? evaluateVideokeTracksAtTime(videokeTracks, evalTimeSec, waitingOp)
            : [];
        if (liveSlots.length > 0) {
          for (const slot of liveSlots) {
            const cue = shiftedCues[slot.cueIndex];
            drawCue({
              lines: slot.text.split("\n"),
              cueIdx: slot.cueIndex,
              cy: centerY + slot.yUnits * activeFontSize,
              opacity: slot.opacity,
              scale: 1,
              isActive: true,
              startSec: cue?.startSec ?? -1000,
              endSec: cue?.endSec ?? 1e9,
              enterSec: 0,
              exitSec: 0,
              evalT: evalTimeSec,
            });
          }
          return;
        }
      }

      if (!isVideokeTwoLine && style.transitionEffect === "scroll" && !isPlaceholderPreview && shiftedCues.length > 0) {
        const slots = evaluateScrollTracksAtTime(scrollTracks, evalTimeSec);
        if (slots.length > 0) {
          for (const slot of slots) {
            const isAct = slot.role === "active";
            drawCue({
              lines: slot.text.split("\n"),
              cueIdx: slot.cueIndex,
              cy: centerY + slot.yUnits * activeFontSize,
              opacity: slot.opacity,
              scale: slot.scale,
              isActive: isAct,
              startSec: -1000,
              endSec: 1e9,
              enterSec: 0,
              exitSec: 0,
              evalT: evalTimeSec,
            });
          }
          return;
        }
      }

      const showPrevSlot = style.displayMode === "three-line";
      const showNextSlot = style.displayMode === "current-next" || style.displayMode === "three-line";
      const inactiveOp = style.inactiveOpacity ?? 0.42;

      const curCue = previewCueIdx >= 0 ? wrappedShiftedCues[previewCueIdx] : null;
      const actLines = isPlaceholderPreview
        ? placeholderLines.active
        : curCue
          ? curCue.lines
          : [];
      if (actLines.length === 0) return;

      const actLineCount = Math.max(1, actLines.length);
      const prevEntry = !isPlaceholderPreview && previewCueIdx > 0 ? wrappedShiftedCues[previewCueIdx - 1] : null;
      const nextEntry =
        !isPlaceholderPreview && previewCueIdx >= 0 && previewCueIdx < wrappedShiftedCues.length - 1
          ? wrappedShiftedCues[previewCueIdx + 1]
          : null;

      if (showPrevSlot && (isPlaceholderPreview || prevEntry)) {
        const pLines = isPlaceholderPreview ? placeholderLines.prev : prevEntry!.lines;
        const pOffset =
          computePrevCenterOffsetUnits(actLineCount, Math.max(1, pLines.length)) * activeFontSize;
        drawCue({
          lines: pLines,
          cueIdx: previewCueIdx - 1,
          cy: centerY + pOffset,
          opacity: inactiveOp,
          scale: 1,
          isActive: false,
          startSec: -1000,
          endSec: 1e9,
          enterSec: 0,
          exitSec: 0,
          evalT: evalTimeSec,
        });
      }

      const cueStart = isPlaceholderPreview || !curCue ? -1000 : curCue.cue.startSec;
      const cueEnd = isPlaceholderPreview || !curCue ? 1e9 : curCue.cue.endSec;
      const isLiveActiveCue = !isPlaceholderPreview && curCue && activeIdx === previewCueIdx;
      const useStaticFullReveal = !isLiveActiveCue;

      drawCue({
        lines: actLines,
        cueIdx: isPlaceholderPreview ? -2 : previewCueIdx,
        cy: centerY,
        opacity: isPlaceholderPreview ? 0.9 : 1,
        scale: 1,
        isActive: true,
        startSec: useStaticFullReveal ? -1000 : cueStart,
        endSec: useStaticFullReveal ? 1e9 : cueEnd,
        enterSec: useStaticFullReveal ? 0 : transSec,
        exitSec: useStaticFullReveal ? 0 : style.transitionEffect === "fade" || transOpts.reverseExit ? transSec : 0,
        evalT: isPlaceholderPreview
          ? 2.2
          : useStaticFullReveal && curCue
            ? curCue.cue.startSec + (curCue.cue.endSec - curCue.cue.startSec) * 0.45
            : evalTimeSec,
      });

      if (showNextSlot && (isPlaceholderPreview || nextEntry)) {
        const nLines = isPlaceholderPreview ? placeholderLines.next : nextEntry!.lines;
        const nOffset =
          computeNextCenterOffsetUnits(actLineCount, Math.max(1, nLines.length)) * activeFontSize;
        drawCue({
          lines: nLines,
          cueIdx: previewCueIdx + 1,
          cy: centerY + nOffset,
          opacity: inactiveOp,
          scale: 1,
          isActive: false,
          startSec: -1000,
          endSec: 1e9,
          enterSec: 0,
          exitSec: 0,
          evalT: evalTimeSec,
        });
      }
    };

    const tNow = playbackStore.getTime();
    paint(tNow, tNow);

    const unsubscribe = playbackStore.subscribe(() => {
      const t = playbackStore.getTime();
      paint(t, t);
    });

    if (!previewMotionWhenPaused || isPlaying || !hasIdleMotion) {
      return unsubscribe;
    }

    let rafId = 0;
    let idleOffsetSec = 0;
    let lastMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      idleOffsetSec += dt;
      const baseT = playbackStore.getTime();
      paint(baseT, baseT + idleOffsetSec);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      unsubscribe();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    shouldSuppressIdle,
    stageSize.width,
    stageSize.height,
    previewZoom,
    playbackStore,
    isPlaying,
    previewMotionWhenPaused,
    hasIdleMotion,
    needsBeatEnergy,
    visualizerTrack,
    charBgImages,
    style,
    wrappedShiftedCues,
    karaokeEnabled,
    karaokeMode,
    karaokeCountdownEnabled,
    karaokeLinesByCue,
    placeholderLines,
    placeholderKaraoke,
    scrollTracks,
    videokeTracks,
    countdownWindows,
    instrumentalBreakWindows,
    isVideokeTwoLine,
    activeFontSize,
    dimFontSize,
    scaleFactor,
    monochromeEmoji,
    useTextGradient,
    useKaraokeGradient,
    shiftedCues,
    idleCfg,
    charBgCfg,
    transOpts,
    titleCardWindow,
    endCardWindow,
  ]);

  if (shouldSuppressIdle) return null;
  const hitH = Math.max(activeFontSize * 3.8, activeFontSize * 4.5);
  return (
    <>
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ zIndex }}
      />
      <div
        data-stage-overlay="lyrics"
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        style={{
          left: `${style.x * 100}%`,
          top: `${style.y * 100}%`,
          width: `${style.maxWidthPct * 100}%`,
          height: `${hitH}px`,
          zIndex,
        }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
        title="Drag to reposition lyrics (double-click to inspect)"
      />
    </>
  );
});

interface ClassicLyricsDomOverlayProps {
  shiftedCues: LyricCue[];
  style: LyricsStyleConfig;
  playbackStore: PlaybackTimeStore;
  isPlaying: boolean;
  zIndex?: number;
  ringClass: string;
  titleCardWindow: { startSec: number; endSec: number } | null;
  endCardWindow: { startSec: number; endSec: number; holdAtEnd?: boolean } | null;
  wrappedShiftedCues: WrappedShiftedCueEntry[];
  karaokeEnabled: boolean;
  karaokeCountdownEnabled: boolean;
  isVideokeTwoLine: boolean;
  placeholderLines: PlaceholderLinesSet;
  scrollTracks: ReturnType<typeof buildScrollSlotTracks>;
  videokeTracks: ReturnType<typeof buildVideokeTwoLineTracks>;
  countdownWindows: ReturnType<typeof buildKaraokeCountdowns>;
  instrumentalBreakWindows: InstrumentalBreakWindow[];
  activeFontSize: number;
  dimFontSize: number;
  fontFamilyCss: string;
  textShadow: string;
  useTextGradient: boolean;
  getCueFontFamilyCss: (cueIdx: number) => string | undefined;
  renderActiveTextSpan: (
    text: string,
    cueIdx: number,
    evalTimeSec: number,
    preserveSpaces?: boolean
  ) => React.ReactNode;
  renderContextTextSpan: (text: string, preserveSpaces?: boolean) => React.ReactNode;
  renderCountdownOverlay: (cd: EvaluatedCountdown | null) => React.ReactNode;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
}

const ClassicLyricsDomOverlay = memo(function ClassicLyricsDomOverlay({
  shiftedCues,
  style,
  playbackStore,
  isPlaying,
  zIndex,
  ringClass,
  titleCardWindow,
  endCardWindow,
  wrappedShiftedCues,
  karaokeEnabled,
  karaokeCountdownEnabled,
  isVideokeTwoLine,
  placeholderLines,
  scrollTracks,
  videokeTracks,
  countdownWindows,
  instrumentalBreakWindows,
  activeFontSize,
  dimFontSize,
  fontFamilyCss,
  textShadow,
  useTextGradient,
  getCueFontFamilyCss,
  renderActiveTextSpan,
  renderContextTextSpan,
  renderCountdownOverlay,
  onPointerDown,
  onDoubleClick,
}: ClassicLyricsDomOverlayProps) {
  const needsContinuousTime =
    karaokeEnabled ||
    karaokeCountdownEnabled ||
    instrumentalBreakWindows.length > 0 ||
    isVideokeTwoLine ||
    style.transitionEffect === "fade" ||
    style.transitionEffect === "scroll";

  // When static (transitionEffect === "none" and no karaoke), subscribe only to discrete cue/window transitions (~0.3Hz)
  const getTimeOrDiscreteKey = useCallback(() => {
    const t = playbackStore.getTime();
    if (needsContinuousTime) return t;
    const st = computeLyricTimeState({
      timeSec: t,
      shiftedCues,
      isPlaying,
      titleCardWindow,
      endCardWindow,
      karaokeCountdownEnabled: false,
      isVideokeTwoLine: false,
      placeholderLines,
      countdownWindows,
    });
    return `${st.activeIdx}|${st.previewCueIdx}|${st.shouldSuppressIdle ? 1 : 0}|${st.isPlaceholderPreview ? 1 : 0}`;
  }, [
    needsContinuousTime,
    playbackStore,
    shiftedCues,
    isPlaying,
    titleCardWindow,
    endCardWindow,
    placeholderLines,
    countdownWindows,
  ]);

  useSyncExternalStore(playbackStore.subscribe, getTimeOrDiscreteKey, getTimeOrDiscreteKey);
  const currentTime = playbackStore.getTime();

  const { activeIdx, previewCueIdx, isPlaceholderPreview, activeCountdown } =
    computeLyricTimeState({
      timeSec: currentTime,
      shiftedCues,
      isPlaying,
      titleCardWindow,
      endCardWindow,
      karaokeCountdownEnabled,
      isVideokeTwoLine,
      placeholderLines,
      countdownWindows,
    });

  const activeBreak =
    instrumentalBreakWindows.length > 0 && activeIdx === -1
      ? evaluateInstrumentalBreakAtTime(instrumentalBreakWindows, currentTime)
      : null;

  if (activeBreak) {
    return (
      <div
        data-stage-overlay="lyrics"
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        style={{
          left: `${style.x * 100}%`,
          top: `${style.y * 100}%`,
          width: `${style.maxWidthPct * 100}%`,
          height: `${activeFontSize * 2.4}px`,
          textAlign: style.align,
          fontFamily: fontFamilyCss,
          zIndex,
        }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
        title="Drag to reposition lyrics (double-click to inspect)"
      >
        {renderCountdownOverlay(activeCountdown)}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: "50%",
            transform: `translateY(-50%) scale(${activeBreak.scale})`,
            fontSize: `${activeFontSize * 0.92}px`,
            fontWeight: style.bold ? 700 : 400,
            color: style.textColor,
            opacity: activeBreak.opacity,
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            textShadow: useTextGradient ? "none" : textShadow,
          }}
        >
          {renderActiveTextSpan(activeBreak.text, -1, currentTime)}
        </div>
      </div>
    );
  }

  // Classic Philippine 2-Line Alternating Videoke Layout
  if (isVideokeTwoLine) {
    const waitingOp = Math.max(0.55, style.inactiveOpacity ?? 0.85);
    const liveSlots =
      !isPlaceholderPreview && shiftedCues.length > 0
        ? evaluateVideokeTracksAtTime(videokeTracks, currentTime, waitingOp)
        : [];

    const useStaticVideokePreview =
      isPlaceholderPreview || (liveSlots.length === 0 && !isPlaying && previewCueIdx !== -1);

    if (!useStaticVideokePreview) {
      if (liveSlots.length === 0 && !activeCountdown) return null;

      const maxHalfExtentUnits = liveSlots.reduce(
        (max, s) => Math.max(max, Math.abs(s.yUnits) + (s.lineCount * VIDEOKE_LINE_HEIGHT_MULT) / 2),
        2.2
      );
      const liveHitHeight = Math.max(activeFontSize * 4.4, maxHalfExtentUnits * 2 * activeFontSize);

      return (
        <div
          data-stage-overlay="lyrics"
          onPointerDown={onPointerDown}
          onDoubleClick={onDoubleClick}
          style={{
            left: `${style.x * 100}%`,
            top: `${style.y * 100}%`,
            width: `${style.maxWidthPct * 100}%`,
            height: `${liveHitHeight}px`,
            textAlign: style.align,
            fontFamily: fontFamilyCss,
            zIndex,
          }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
          title="Drag to reposition lyrics"
        >
          {renderCountdownOverlay(activeCountdown)}
          {liveSlots.map((slot) => (
            <div
              key={slot.key}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: `calc(50% + ${slot.yUnits * activeFontSize}px)`,
                transform: "translateY(-50%)",
                fontFamily: getCueFontFamilyCss(slot.cueIndex),
                fontSize: `${activeFontSize}px`,
                fontWeight: style.bold ? 700 : 400,
                color: style.textColor,
                opacity: slot.opacity,
                lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                whiteSpace: "pre",
                textShadow: karaokeEnabled || useTextGradient ? "none" : textShadow,
              }}
            >
              {renderActiveTextSpan(slot.text, slot.cueIndex, currentTime, true)}
            </div>
          ))}
        </div>
      );
    }

    // Static / placeholder preview for videoke-2line
    const topIdx = isPlaceholderPreview ? -2 : previewCueIdx;
    const botIdx = isPlaceholderPreview
      ? -3
      : previewCueIdx !== -1 && previewCueIdx + 1 < wrappedShiftedCues.length
        ? previewCueIdx + 1
        : -1;
    const topText = isPlaceholderPreview
      ? placeholderLines.active.join("\n")
      : topIdx >= 0
        ? wrappedShiftedCues[topIdx].cue.text
        : "";
    const botText = isPlaceholderPreview
      ? placeholderLines.next.join("\n")
      : botIdx >= 0
        ? wrappedShiftedCues[botIdx].cue.text
        : "";

    if (!topText && !botText && !activeCountdown) return null;

    const topLines = isPlaceholderPreview
      ? Math.max(1, placeholderLines.active.length)
      : topIdx >= 0
        ? wrappedShiftedCues[topIdx].lineCount
        : 1;
    const botLines = isPlaceholderPreview
      ? Math.max(1, placeholderLines.next.length)
      : botIdx >= 0
        ? wrappedShiftedCues[botIdx].lineCount
        : 1;
    const topYUnits = computeVideokeLaneYUnits(0, topLines);
    const botYUnits = computeVideokeLaneYUnits(1, botLines);
    const topY = topYUnits * activeFontSize;
    const botY = botYUnits * activeFontSize;
    const staticHalfUnits = Math.max(
      Math.abs(topYUnits) + (topLines * VIDEOKE_LINE_HEIGHT_MULT) / 2,
      Math.abs(botYUnits) + (botLines * VIDEOKE_LINE_HEIGHT_MULT) / 2
    );
    const staticHitHeight = Math.max(activeFontSize * 4.4, staticHalfUnits * 2 * activeFontSize);

    const sampleEvalTime = isPlaceholderPreview
      ? 2.2
      : topIdx >= 0
        ? currentTime >= wrappedShiftedCues[topIdx].cue.startSec
          ? currentTime
          : wrappedShiftedCues[topIdx].cue.startSec +
            (wrappedShiftedCues[topIdx].cue.endSec - wrappedShiftedCues[topIdx].cue.startSec) * 0.45
        : currentTime;

    return (
      <div
        data-stage-overlay="lyrics"
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        style={{
          left: `${style.x * 100}%`,
          top: `${style.y * 100}%`,
          width: `${style.maxWidthPct * 100}%`,
          height: `${staticHitHeight}px`,
          textAlign: style.align,
          fontFamily: fontFamilyCss,
          opacity: isPlaceholderPreview ? 0.92 : 1,
          zIndex,
        }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
        title="Drag to reposition lyrics"
      >
        {renderCountdownOverlay(activeCountdown)}
        {topText && (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: `calc(50% + ${topY}px)`,
              transform: "translateY(-50%)",
              fontFamily: getCueFontFamilyCss(topIdx),
              fontSize: `${activeFontSize}px`,
              fontWeight: style.bold ? 700 : 400,
              color: style.textColor,
              lineHeight: ACTIVE_LINE_HEIGHT_MULT,
              whiteSpace: "pre",
              textShadow: karaokeEnabled || useTextGradient ? "none" : textShadow,
            }}
          >
            {renderActiveTextSpan(topText, topIdx, sampleEvalTime, true)}
          </div>
        )}
        {botText && (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: `calc(50% + ${botY}px)`,
              transform: "translateY(-50%)",
              fontFamily: getCueFontFamilyCss(botIdx),
              fontSize: `${activeFontSize}px`,
              fontWeight: style.bold ? 700 : 400,
              color: style.textColor,
              opacity: waitingOp,
              lineHeight: ACTIVE_LINE_HEIGHT_MULT,
              whiteSpace: "pre",
              textShadow: textShadow,
            }}
          >
            {renderContextTextSpan(botText, true)}
          </div>
        )}
      </div>
    );
  }

  // Standard modes: single, current-next, three-line
  const transitionMs = style.transitionMs ?? style.fadeMs ?? 280;
  let fadeAlpha = 1;
  if (style.transitionEffect === "fade" && activeIdx !== -1 && transitionMs > 0) {
    const cue = shiftedCues[activeIdx];
    const fadeSec = transitionMs / 1000;
    const sinceStart = currentTime - cue.startSec;
    const untilEnd = cue.endSec - currentTime;
    if (sinceStart < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, sinceStart / fadeSec));
    if (untilEnd < fadeSec) fadeAlpha = Math.min(fadeAlpha, Math.max(0, untilEnd / fadeSec));
  }

  const showPrevSlot = style.displayMode === "three-line";
  const showNextSlot = style.displayMode === "current-next" || style.displayMode === "three-line";
  const inactiveOp = style.inactiveOpacity ?? 0.42;

  const activeText = isPlaceholderPreview
    ? placeholderLines.active.join("\n")
    : previewCueIdx !== -1
      ? wrappedShiftedCues[previewCueIdx].cue.text
      : "";
  const activeLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderLines.active.length)
    : previewCueIdx !== -1
      ? wrappedShiftedCues[previewCueIdx].lineCount
      : 1;

  const prevText = isPlaceholderPreview
    ? placeholderLines.prev.join("\n")
    : previewCueIdx > 0
      ? wrappedShiftedCues[previewCueIdx - 1].cue.text
      : "";
  const prevLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderLines.prev.length)
    : previewCueIdx > 0
      ? wrappedShiftedCues[previewCueIdx - 1].lineCount
      : 1;

  const nextText = isPlaceholderPreview
    ? placeholderLines.next.join("\n")
    : previewCueIdx !== -1 && previewCueIdx < wrappedShiftedCues.length - 1
      ? wrappedShiftedCues[previewCueIdx + 1].cue.text
      : "";
  const nextLineCount = isPlaceholderPreview
    ? Math.max(1, placeholderLines.next.length)
    : previewCueIdx !== -1 && previewCueIdx < wrappedShiftedCues.length - 1
      ? wrappedShiftedCues[previewCueIdx + 1].lineCount
      : 1;

  const prevCenterOffsetPx =
    computePrevCenterOffsetUnits(activeLineCount, prevLineCount) * activeFontSize;
  const nextCenterOffsetPx =
    computeNextCenterOffsetUnits(activeLineCount, nextLineCount) * activeFontSize;

  const staticHitHeightPx = Math.max(
    activeFontSize * (activeLineCount * ACTIVE_LINE_HEIGHT_MULT + 1.2),
    (showPrevSlot
      ? Math.abs(prevCenterOffsetPx) + prevLineCount * dimFontSize * ACTIVE_LINE_HEIGHT_MULT * 0.6
      : 0) +
      (showNextSlot
        ? Math.abs(nextCenterOffsetPx) + nextLineCount * dimFontSize * ACTIVE_LINE_HEIGHT_MULT * 0.6
        : 0) +
      activeFontSize * 0.8
  );

  const evaluatedScrollSlots =
    style.transitionEffect === "scroll" && !isPlaceholderPreview && shiftedCues.length > 0
      ? evaluateScrollTracksAtTime(scrollTracks, currentTime)
      : [];

  const useStaticPreviewInScroll =
    style.transitionEffect === "scroll" &&
    (isPlaceholderPreview ||
      (evaluatedScrollSlots.length === 0 && !isPlaying && previewCueIdx !== -1));

  if (style.transitionEffect === "scroll" && !useStaticPreviewInScroll) {
    if (evaluatedScrollSlots.length === 0 && !activeCountdown) return null;

    return (
      <div
        data-stage-overlay="lyrics"
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        style={{
          left: `${style.x * 100}%`,
          top: `${style.y * 100}%`,
          width: `${style.maxWidthPct * 100}%`,
          height: `${Math.max(activeFontSize * 5.2, staticHitHeightPx)}px`,
          textAlign: style.align,
          fontFamily: fontFamilyCss,
          zIndex,
        }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
        title="Drag to reposition lyrics"
      >
        {renderCountdownOverlay(activeCountdown)}
        {evaluatedScrollSlots.map((slot) => {
          const isActive = slot.role === "active";
          const slotCueIdx = slot.cueIndex;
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
                fontFamily: getCueFontFamilyCss(slotCueIdx),
                fontSize: `${activeFontSize}px`,
                fontWeight: style.bold && isActive ? 700 : 400,
                color: style.textColor,
                opacity: slot.opacity,
                lineHeight: ACTIVE_LINE_HEIGHT_MULT,
                whiteSpace: "pre-line",
                textShadow:
                  isActive && (useTextGradient || karaokeEnabled)
                    ? "none"
                    : isActive
                      ? textShadow
                      : style.boxEnabled
                        ? "none"
                        : "0 1px 4px rgba(0,0,0,0.6)",
              }}
            >
              {isActive
                ? renderActiveTextSpan(slot.text, slotCueIdx, currentTime)
                : renderContextTextSpan(slot.text)}
            </div>
          );
        })}
      </div>
    );
  }

  if (!activeText && !prevText && !nextText && !activeCountdown) return null;

  const staticActiveCueIdx = isPlaceholderPreview ? -2 : previewCueIdx;
  const staticEvalTime = isPlaceholderPreview
    ? 2.2
    : previewCueIdx >= 0 && !isPlaying && currentTime < wrappedShiftedCues[previewCueIdx].cue.startSec
      ? wrappedShiftedCues[previewCueIdx].cue.startSec +
        (wrappedShiftedCues[previewCueIdx].cue.endSec -
          wrappedShiftedCues[previewCueIdx].cue.startSec) *
          0.45
      : currentTime;

  return (
    <div
      data-stage-overlay="lyrics"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      style={{
        left: `${style.x * 100}%`,
        top: `${style.y * 100}%`,
        width: `${style.maxWidthPct * 100}%`,
        height: `${staticHitHeightPx}px`,
        textAlign: style.align,
        fontFamily: fontFamilyCss,
        opacity: isPlaceholderPreview ? 0.85 : fadeAlpha,
        zIndex,
      }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
      title="Drag to reposition lyrics"
    >
      {renderCountdownOverlay(activeCountdown)}

      {showPrevSlot && prevText && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `calc(50% + ${prevCenterOffsetPx}px)`,
            transform: "translateY(-50%)",
            fontFamily: isPlaceholderPreview ? undefined : getCueFontFamilyCss(previewCueIdx - 1),
            fontSize: `${dimFontSize}px`,
            color: hexToRgba(style.textColor, inactiveOp),
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: style.boxEnabled ? "none" : "0 1px 4px rgba(0,0,0,0.6)",
          }}
        >
          {renderContextTextSpan(prevText)}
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
            fontFamily: isPlaceholderPreview ? undefined : getCueFontFamilyCss(previewCueIdx),
            fontSize: `${activeFontSize}px`,
            fontWeight: style.bold ? 700 : 400,
            color: style.textColor,
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: useTextGradient || karaokeEnabled ? "none" : textShadow,
          }}
        >
          {renderActiveTextSpan(activeText, staticActiveCueIdx, staticEvalTime)}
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
            fontFamily: isPlaceholderPreview ? undefined : getCueFontFamilyCss(previewCueIdx + 1),
            fontSize: `${dimFontSize}px`,
            color: hexToRgba(style.textColor, inactiveOp),
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: style.boxEnabled ? "none" : "0 1px 4px rgba(0,0,0,0.6)",
          }}
        >
          {renderContextTextSpan(nextText)}
        </div>
      )}
    </div>
  );
});

export const LyricsOverlay = memo(function LyricsOverlay({
  shiftedCues,
  style,
  aspectRatio,
  stageSize,
  playbackStore,
  isPlaying,
  previewMotionWhenPaused = false,
  previewZoom = 1,
  visualizerTrack = null,
  charBgImages,
  isDragging,
  zIndex,
  audioStartSec = 0,
  audioTrimStartSec = 0,
  audioEndSec,
  titleCardWindow = null,
  endCardWindow = null,
  onPointerDown,
  onDoubleClick,
}: LyricsOverlayProps) {
  const useAdvancedCanvas = useMemo(() => hasAdvancedLyricsFeatures(style), [style]);

  const karaokeEnabled = Boolean(style.karaokeEnabled);
  const karaokeMode = style.karaokeMode ?? "wipe";
  const karaokeUnit = style.karaokeUnit ?? "syllable";
  const karaokeLeadInMs = style.karaokeLeadInMs ?? 0;
  const karaokeCountdownEnabled = karaokeEnabled && Boolean(style.karaokeCountdownEnabled);
  const isVideokeTwoLine = style.displayMode === "videoke-2line";

  const { refWidth, refHeight } = getAspectRatioMetrics(aspectRatio);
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
        const cueFont = resolveCueFontFamily(cue, style.fontFamily);
        const cueMaxChars =
          cueFont.toLowerCase() === style.fontFamily.toLowerCase()
            ? maxCharsPerLine
            : computeMaxCharsPerLine({
                width: refWidth,
                height: refHeight,
                fontSizePx: style.fontSizePx,
                maxWidthPct: style.maxWidthPct,
                bold: style.bold,
                fontFamily: cueFont,
              });
        const lines = wrapLyricText(cue.text, cueMaxChars);
        return {
          cue: { ...cue, text: lines.join("\n") },
          lines,
          lineCount: Math.max(1, lines.length),
          fontFamily: cueFont,
        };
      }),
    [
      shiftedCues,
      maxCharsPerLine,
      refWidth,
      refHeight,
      style.fontSizePx,
      style.maxWidthPct,
      style.bold,
      style.fontFamily,
    ]
  );

  const karaokeLinesByCue = useMemo<KaraokeWrappedLine[][]>(() => {
    if (!karaokeEnabled) return [];
    return wrappedShiftedCues.map((entry) =>
      buildKaraokeLinesForCue({
        cue: entry.cue,
        wrappedLines: entry.lines,
        unit: karaokeUnit,
        leadInMs: karaokeLeadInMs,
      })
    );
  }, [karaokeEnabled, wrappedShiftedCues, karaokeUnit, karaokeLeadInMs]);

  const scrollTracks = useMemo(() => {
    if (isVideokeTwoLine || style.transitionEffect !== "scroll") return [];
    const windows = buildLyricWindows(wrappedShiftedCues.map((w) => w.cue));
    return buildScrollSlotTracks(
      windows,
      style.displayMode,
      style.transitionMs ?? style.fadeMs ?? 280,
      style.inactiveOpacity ?? 0.42,
      wrappedShiftedCues.map((w) => w.lineCount)
    );
  }, [
    isVideokeTwoLine,
    wrappedShiftedCues,
    style.transitionEffect,
    style.displayMode,
    style.transitionMs,
    style.fadeMs,
    style.inactiveOpacity,
  ]);

  const videokeTracks = useMemo(() => {
    if (!isVideokeTwoLine) return [];
    return buildVideokeTwoLineTracks(
      wrappedShiftedCues,
      style.transitionMs ?? style.fadeMs ?? 240
    );
  }, [isVideokeTwoLine, wrappedShiftedCues, style.transitionMs, style.fadeMs]);

  const countdownWindows = useMemo(() => {
    if (!karaokeCountdownEnabled) return [];
    return buildKaraokeCountdowns(wrappedShiftedCues, {
      displayMode: style.displayMode,
      leadInMs: karaokeLeadInMs,
    });
  }, [karaokeCountdownEnabled, wrappedShiftedCues, style.displayMode, karaokeLeadInMs]);

  const instrumentalBreakWindows = useMemo(() => {
    if (!style.instrumentalBreak?.enabled) return [];
    return buildInstrumentalBreakWindows({
      cues: shiftedCues,
      config: style.instrumentalBreak,
      countdownWindows,
      titleCardWindow,
      endCardWindow,
      clipStartSec: 0,
    });
  }, [
    style.instrumentalBreak,
    shiftedCues,
    countdownWindows,
    titleCardWindow,
    endCardWindow,
  ]);

  const placeholderLines = useMemo(
    () => ({
      active: wrapLyricText("Your timed lyrics appear here", maxCharsPerLine),
      prev: wrapLyricText("Previous line (dimmed)", maxCharsPerLine),
      next: wrapLyricText("Upcoming line (ready to sing)", maxCharsPerLine),
    }),
    [maxCharsPerLine]
  );

  const placeholderKaraoke = useMemo<KaraokeWrappedLine[]>(() => {
    if (!karaokeEnabled) return [];
    return buildKaraokeLinesForCue({
      cue: {
        id: "__placeholder__",
        startSec: 0,
        endSec: 4,
        text: placeholderLines.active.join(" "),
      },
      wrappedLines: placeholderLines.active,
      unit: karaokeUnit,
      leadInMs: 0,
    });
  }, [karaokeEnabled, placeholderLines.active, karaokeUnit]);

  // Compute CSS text scale matching FFmpeg PlayRes short edge (1080p reference)
  const shortEdge = Math.min(stageSize.width, stageSize.height);
  const scaleFactor = shortEdge / 1080;
  const activeFontSize = Math.max(10, style.fontSizePx * scaleFactor);
  const dimFontSize = Math.max(8, activeFontSize * INACTIVE_SCALE);

  const textShadow = useMemo(() => {
    const scaledOutline = Math.max(0, style.outlineWidth * scaleFactor);
    const scaledShadow = Math.max(0, style.shadowDepth * scaleFactor);
    const parts: string[] = [];
    if (!style.boxEnabled && scaledOutline > 0) {
      const o = scaledOutline;
      const oc = style.outlineColor;
      parts.push(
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
      parts.push(
        `${scaledShadow}px ${scaledShadow}px ${scaledShadow * 1.4}px ${hexToRgba(style.shadowColor || "#000000", 0.7)}`
      );
    }
    return parts.join(", ");
  }, [
    scaleFactor,
    style.boxEnabled,
    style.outlineWidth,
    style.outlineColor,
    style.shadowDepth,
    style.shadowColor,
  ]);

  const useTextGradient =
    !karaokeEnabled &&
    style.textColorMode === "gradient" &&
    (style.textGradientColors?.length ?? 0) >= 2;

  const textGradientCss = useMemo(
    () =>
      useTextGradient
        ? buildLinearGradientCss(style.textGradientColors, style.textGradientDirection)
        : undefined,
    [useTextGradient, style.textGradientColors, style.textGradientDirection]
  );

  const useKaraokeGradient =
    karaokeEnabled &&
    style.karaokeHighlightColorMode === "gradient" &&
    (style.karaokeHighlightGradientColors?.length ?? 0) >= 2;

  const karaokeHighlightGradientCss = useMemo(
    () =>
      useKaraokeGradient
        ? buildLinearGradientCss(
            style.karaokeHighlightGradientColors,
            style.karaokeHighlightGradientDirection
          )
        : undefined,
    [
      useKaraokeGradient,
      style.karaokeHighlightGradientColors,
      style.karaokeHighlightGradientDirection,
    ]
  );

  const boxStyle = useMemo(
    () =>
      style.boxEnabled
        ? {
            backgroundColor: hexToRgba(style.boxColor, style.boxOpacity),
            padding: `${Math.max(2, activeFontSize * 0.14)}px ${Math.max(5, activeFontSize * 0.34)}px`,
            borderRadius: `${Math.max(3, activeFontSize * 0.12)}px`,
          }
        : undefined,
    [style.boxEnabled, style.boxColor, style.boxOpacity, activeFontSize]
  );

  const monochromeEmoji = style.monochromeEmoji !== false;
  const fontFamilyCss = useMemo(
    () => buildFontFamilyWithEmoji(style.fontFamily, monochromeEmoji),
    [style.fontFamily, monochromeEmoji]
  );
  const getCueFontFamilyCss = (cueIdx: number): string | undefined => {
    if (cueIdx < 0 || cueIdx >= wrappedShiftedCues.length) return undefined;
    const cueFont = wrappedShiftedCues[cueIdx].fontFamily;
    if (cueFont.toLowerCase() === style.fontFamily.toLowerCase()) return undefined;
    return buildFontFamilyWithEmoji(cueFont, monochromeEmoji);
  };

  const buildKaraokeRenderProps = (
    cueIdx: number,
    evalTimeSec: number
  ): KaraokeTextRenderProps | undefined => {
    if (!karaokeEnabled) return undefined;
    const kLines = cueIdx === -2 ? placeholderKaraoke : karaokeLinesByCue[cueIdx];
    if (!kLines || kLines.length === 0) return undefined;
    return {
      lines: evaluateKaraokeCueAtTime(kLines, evalTimeSec, karaokeMode),
      highlightColor: style.karaokeHighlightColor || "#00b4ff",
      highlightGradientCss: karaokeHighlightGradientCss,
    };
  };

  const renderActiveTextSpan = (
    text: string,
    cueIdx = -1,
    evalTimeSec = 0,
    preserveExplicitLines = false
  ) => (
    <StyledTextContent
      text={text}
      monochromeEmoji={monochromeEmoji}
      boxStyle={boxStyle}
      gradientCss={useTextGradient ? textGradientCss : undefined}
      textShadow={textShadow}
      karaoke={buildKaraokeRenderProps(cueIdx, evalTimeSec)}
      preserveExplicitLines={preserveExplicitLines}
    />
  );

  const renderContextTextSpan = (text: string, preserveExplicitLines = false) => (
    <StyledTextContent
      text={text}
      monochromeEmoji={monochromeEmoji}
      boxStyle={boxStyle}
      preserveExplicitLines={preserveExplicitLines}
    />
  );

  const renderCountdownOverlay = (cd: EvaluatedCountdown | null) => {
    if (!cd) return null;
    const dotSize = Math.max(6, Math.round(activeFontSize * 0.28));
    const dotGap = Math.max(4, Math.round(dotSize * 0.75));
    const justify =
      style.align === "left"
        ? "flex-start"
        : style.align === "right"
          ? "flex-end"
          : "center";
    const borderPx = Math.max(1, Math.round(Math.max(1.5, style.outlineWidth * 0.65) * scaleFactor));
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: `calc(50% + ${cd.yUnits * activeFontSize}px)`,
          transform: "translateY(-50%)",
          display: "flex",
          justifyContent: justify,
          alignItems: "center",
          gap: `${dotGap}px`,
          opacity: cd.opacity,
        }}
      >
        {Array.from({ length: cd.totalDots }, (_, idx) => {
          const isLit = idx < cd.activeDots;
          return (
            <span
              key={idx}
              style={{
                width: `${dotSize}px`,
                height: `${dotSize}px`,
                borderRadius: "9999px",
                backgroundColor: isLit
                  ? style.karaokeCountdownColor || "#ffd400"
                  : hexToRgba(style.textColor, 0.22),
                border: `${borderPx}px solid ${style.outlineColor || "#000000"}`,
                boxShadow: isLit
                  ? `0 0 ${Math.round(dotSize * 0.55)}px ${hexToRgba(style.karaokeCountdownColor || "#ffd400", 0.65)}`
                  : "none",
              }}
            />
          );
        })}
      </div>
    );
  };

  const ringClass = isDragging
    ? "ring-2 ring-[#FF6600]"
    : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60";

  if (useAdvancedCanvas) {
    return (
      <AdvancedLyricsCanvasOverlay
        shiftedCues={shiftedCues}
        style={style}
        stageSize={stageSize}
        playbackStore={playbackStore}
        isPlaying={isPlaying}
        previewMotionWhenPaused={previewMotionWhenPaused}
        previewZoom={previewZoom}
        visualizerTrack={visualizerTrack}
        charBgImages={charBgImages}
        zIndex={zIndex}
        audioStartSec={audioStartSec}
        audioTrimStartSec={audioTrimStartSec}
        audioEndSec={audioEndSec}
        ringClass={ringClass}
        titleCardWindow={titleCardWindow}
        endCardWindow={endCardWindow}
        wrappedShiftedCues={wrappedShiftedCues}
        karaokeEnabled={karaokeEnabled}
        karaokeMode={karaokeMode}
        karaokeCountdownEnabled={karaokeCountdownEnabled}
        isVideokeTwoLine={isVideokeTwoLine}
        karaokeLinesByCue={karaokeLinesByCue}
        placeholderLines={placeholderLines}
        placeholderKaraoke={placeholderKaraoke}
        scrollTracks={scrollTracks}
        videokeTracks={videokeTracks}
        countdownWindows={countdownWindows}
        instrumentalBreakWindows={instrumentalBreakWindows}
        activeFontSize={activeFontSize}
        dimFontSize={dimFontSize}
        scaleFactor={scaleFactor}
        monochromeEmoji={monochromeEmoji}
        useTextGradient={useTextGradient}
        useKaraokeGradient={useKaraokeGradient}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      />
    );
  }

  return (
    <ClassicLyricsDomOverlay
      shiftedCues={shiftedCues}
      style={style}
      playbackStore={playbackStore}
      isPlaying={isPlaying}
      zIndex={zIndex}
      ringClass={ringClass}
      titleCardWindow={titleCardWindow}
      endCardWindow={endCardWindow}
      wrappedShiftedCues={wrappedShiftedCues}
      karaokeEnabled={karaokeEnabled}
      karaokeCountdownEnabled={karaokeCountdownEnabled}
      isVideokeTwoLine={isVideokeTwoLine}
      placeholderLines={placeholderLines}
      scrollTracks={scrollTracks}
      videokeTracks={videokeTracks}
      countdownWindows={countdownWindows}
      instrumentalBreakWindows={instrumentalBreakWindows}
      activeFontSize={activeFontSize}
      dimFontSize={dimFontSize}
      fontFamilyCss={fontFamilyCss}
      textShadow={textShadow}
      useTextGradient={useTextGradient}
      getCueFontFamilyCss={getCueFontFamilyCss}
      renderActiveTextSpan={renderActiveTextSpan}
      renderContextTextSpan={renderContextTextSpan}
      renderCountdownOverlay={renderCountdownOverlay}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    />
  );
});
