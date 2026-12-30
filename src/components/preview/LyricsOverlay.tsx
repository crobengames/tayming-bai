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
import { usePlaybackTime, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";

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

  const placeholderLines = useMemo(
    () => ({
      active: wrapLyricText("Your timed lyrics appear here", maxCharsPerLine),
      prev: wrapLyricText("Previous line (dimmed)", maxCharsPerLine),
      next: wrapLyricText("Upcoming line (dimmed)", maxCharsPerLine),
    }),
    [maxCharsPerLine]
  );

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
    style.textColorMode === "gradient" && (style.textGradientColors?.length ?? 0) >= 2;

  const textGradientCss = useMemo(
    () =>
      useTextGradient
        ? buildLinearGradientCss(style.textGradientColors, style.textGradientDirection)
        : undefined,
    [useTextGradient, style.textGradientColors, style.textGradientDirection]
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

  const ringClass = isDragging
    ? "ring-2 ring-[#FF6600]"
    : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/60";

  if (style.transitionEffect === "scroll" && !useStaticPreviewInScroll) {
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
          fontFamily: `"${style.fontFamily}", sans-serif`,
          zIndex,
        }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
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
    );
  }

  if (!activeText && !prevText && !nextText) return null;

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
        fontFamily: `"${style.fontFamily}", sans-serif`,
        opacity: isPlaceholderPreview ? 0.85 : fadeAlpha,
        zIndex,
      }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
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
  );
});
