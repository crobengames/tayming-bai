import { memo, useMemo } from "react";
import type { AspectRatio, LyricCue, LyricsStyleConfig } from "../../shared/types";
import { buildLinearGradientCss, hexToRgba } from "../../shared/colorUtils";
import { getAspectRatioMetrics } from "../../shared/positionPresets";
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
import { usePlaybackTime, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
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
  isDragging: boolean;
  zIndex?: number;
  titleCardWindow?: { startSec: number; endSec: number } | null;
  endCardWindow?: { startSec: number; endSec: number; holdAtEnd?: boolean } | null;
  onPointerDown: (e: React.PointerEvent) => void;
}

export const LyricsOverlay = memo(function LyricsOverlay({
  shiftedCues,
  style,
  aspectRatio,
  stageSize,
  playbackStore,
  isPlaying,
  isDragging,
  zIndex,
  titleCardWindow = null,
  endCardWindow = null,
  onPointerDown,
}: LyricsOverlayProps) {
  const currentTime = usePlaybackTime(playbackStore);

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
    evalTimeSec = currentTime,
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

  const activeIdx = findActiveCueIndex(shiftedCues, currentTime);
  const contextIdx = isPlaying ? activeIdx : findDisplayContextIndex(shiftedCues, currentTime);
  const isInsideTitleCardWindow =
    titleCardWindow !== null &&
    currentTime >= titleCardWindow.startSec - 0.001 &&
    currentTime < titleCardWindow.endSec;
  const isInsideEndCardWindow =
    endCardWindow !== null &&
    currentTime >= endCardWindow.startSec - 0.001 &&
    (endCardWindow.holdAtEnd
      ? currentTime <= endCardWindow.endSec + 0.001
      : currentTime < endCardWindow.endSec);
  const shouldSuppressIdle =
    (isInsideTitleCardWindow || isInsideEndCardWindow) && !isPlaying && activeIdx === -1;
  const previewCueIdx = shouldSuppressIdle
    ? -1
    : contextIdx !== -1
      ? contextIdx
      : shiftedCues.length > 0 && !isPlaying && currentTime === 0
        ? 0
        : -1;
  const isPlaceholderPreview = !shouldSuppressIdle && shiftedCues.length === 0 && !isPlaying;

  const activeCountdown: EvaluatedCountdown | null = useMemo(() => {
    if (!karaokeCountdownEnabled) return null;
    if (isPlaceholderPreview) {
      const topUnits = isVideokeTwoLine
        ? computeVideokeLaneYUnits(0, placeholderLines.active.length) -
          (placeholderLines.active.length * VIDEOKE_LINE_HEIGHT_MULT) / 2 -
          ACTIVE_LINE_HEIGHT_MULT * 0.68
        : -(placeholderLines.active.length * ACTIVE_LINE_HEIGHT_MULT) / 2 -
          ACTIVE_LINE_HEIGHT_MULT * 0.68;
      return {
        key: "placeholder_cd",
        activeDots: COUNTDOWN_TOTAL_DOTS,
        totalDots: COUNTDOWN_TOTAL_DOTS,
        yUnits: topUnits,
        opacity: 0.95,
      };
    }
    return evaluateCountdownAtTime(countdownWindows, currentTime);
  }, [
    karaokeCountdownEnabled,
    isPlaceholderPreview,
    isVideokeTwoLine,
    placeholderLines.active.length,
    placeholderLines.next.length,
    countdownWindows,
    currentTime,
  ]);

  const ringClass = isDragging
    ? "ring-2 ring-[#FF6600]"
    : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60";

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
    const botIdx =
      isPlaceholderPreview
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
