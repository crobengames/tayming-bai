import { memo, useMemo } from "react";
import type {
  CardVisualStyleConfig,
  TitleCardText,
  TitleCardTransition,
} from "../../shared/types";
import { buildLinearGradientCss, hexToRgba } from "../../shared/colorUtils";
import { ACTIVE_LINE_HEIGHT_MULT } from "../../shared/lyricLayout";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  type ResolvedCardTimingBase,
} from "../../shared/titleCard";
import { usePlaybackTime, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";

interface TitleCardOverlayProps {
  config: CardVisualStyleConfig & {
    enabled: boolean;
    transitionEffect: TitleCardTransition;
  };
  text: TitleCardText;
  timing: ResolvedCardTimingBase;
  stageSize: { width: number; height: number };
  playbackStore: PlaybackTimeStore;
  isDragging: boolean;
  zIndex: number;
  dragTitle?: string;
  onPointerDown: (e: React.PointerEvent) => void;
}

export const TitleCardOverlay = memo(function TitleCardOverlay({
  config,
  text,
  timing,
  stageSize,
  playbackStore,
  isDragging,
  zIndex,
  dragTitle = "Drag to reposition Title Card",
  onPointerDown,
}: TitleCardOverlayProps) {
  const currentTime = usePlaybackTime(playbackStore);

  const layout = useMemo(
    () =>
      computeTitleCardLayout({
        text,
        config,
        width: stageSize.width,
        height: stageSize.height,
      }),
    [text, config, stageSize.width, stageSize.height]
  );

  const textShadow = useMemo(() => {
    const scaledOutline = Math.max(0, config.outlineWidth * layout.scaleFactor);
    const scaledShadow = Math.max(0, config.shadowDepth * layout.scaleFactor);
    const parts: string[] = [];
    if (!config.boxEnabled && scaledOutline > 0) {
      const o = scaledOutline;
      const oc = config.outlineColor;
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
    if (!config.boxEnabled && scaledShadow > 0) {
      parts.push(
        `${scaledShadow}px ${scaledShadow}px ${scaledShadow * 1.4}px ${hexToRgba(config.shadowColor || "#000000", 0.7)}`
      );
    }
    return parts.join(", ");
  }, [
    layout.scaleFactor,
    config.boxEnabled,
    config.outlineWidth,
    config.outlineColor,
    config.shadowDepth,
    config.shadowColor,
  ]);

  const useTitleGradient =
    config.titleColorMode === "gradient" && (config.titleGradientColors?.length ?? 0) >= 2;

  const titleGradientCss = useMemo(
    () =>
      useTitleGradient
        ? buildLinearGradientCss(config.titleGradientColors, config.titleGradientDirection)
        : undefined,
    [useTitleGradient, config.titleGradientColors, config.titleGradientDirection]
  );

  const titleBoxStyle = useMemo(
    () =>
      config.boxEnabled
        ? {
            backgroundColor: hexToRgba(config.boxColor, config.boxOpacity),
            padding: `${Math.max(2, layout.titleFontSize * 0.14)}px ${Math.max(5, layout.titleFontSize * 0.34)}px`,
            borderRadius: `${Math.max(3, layout.titleFontSize * 0.12)}px`,
          }
        : undefined,
    [config.boxEnabled, config.boxColor, config.boxOpacity, layout.titleFontSize]
  );

  const subBoxStyle = useMemo(
    () =>
      config.boxEnabled
        ? {
            backgroundColor: hexToRgba(config.boxColor, config.boxOpacity),
            padding: `${Math.max(2, layout.subtextFontSize * 0.14)}px ${Math.max(5, layout.subtextFontSize * 0.34)}px`,
            borderRadius: `${Math.max(3, layout.subtextFontSize * 0.12)}px`,
          }
        : undefined,
    [config.boxEnabled, config.boxColor, config.boxOpacity, layout.subtextFontSize]
  );

  if (!config.enabled || !timing.shouldRender) return null;
  if (layout.titleLines.length === 0 && layout.subtextLines.length === 0) return null;

  const evaluated = evaluateTitleCardAtTime({
    timing,
    config,
    playbackSec: currentTime,
    titleFontSizePx: layout.titleFontSize,
  });

  if (!evaluated.visible) return null;

  const finalOpacity = evaluated.opacity;
  const translateY = evaluated.translateYPx;
  const scale = evaluated.scale;

  const transformOrigin =
    config.align === "left"
      ? "left center"
      : config.align === "right"
        ? "right center"
        : "center center";

  const ringClass = isDragging
    ? "ring-2 ring-[#3771C8]"
    : "hover:ring-1 hover:ring-dashed hover:ring-[#3771C8]/80";

  const hitHeightPx = Math.max(layout.titleFontSize * 1.6, layout.totalHeightPx + layout.titleFontSize * 0.45);

  const renderMainTitleSpan = (str: string) => {
    if (!useTitleGradient || !titleGradientCss) {
      return (
        <span style={titleBoxStyle} className="inline-block max-w-full whitespace-pre-line">
          {str}
        </span>
      );
    }
    return (
      <span style={titleBoxStyle} className="inline-block max-w-full whitespace-pre-line">
        <span className="relative inline-block max-w-full whitespace-pre-line">
          <span
            aria-hidden="true"
            className="whitespace-pre-line"
            style={{
              color: "transparent",
              textShadow: textShadow || "none",
            }}
          >
            {str}
          </span>
          <span
            className="pointer-events-none absolute inset-0 whitespace-pre-line"
            style={{
              backgroundImage: titleGradientCss,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              WebkitTextFillColor: "transparent",
              color: "transparent",
              textShadow: "none",
            }}
          >
            {str}
          </span>
        </span>
      </span>
    );
  };

  return (
    <div
      data-stage-overlay="card"
      onPointerDown={onPointerDown}
      style={{
        left: `${config.x * 100}%`,
        top: `${config.y * 100}%`,
        width: `${config.maxWidthPct * 100}%`,
        height: `${hitHeightPx}px`,
        textAlign: config.align,
        fontFamily: `"${config.fontFamily}", sans-serif`,
        opacity: finalOpacity,
        zIndex,
        transform: `translate(-50%, -50%) translateY(${translateY}px) scale(${scale})`,
        transformOrigin,
      }}
      className={`absolute cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
      title={dragTitle}
    >
      {layout.titleLines.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `calc(50% + ${layout.titleCenterOffsetPx}px)`,
            transform: "translateY(-50%)",
            fontSize: `${layout.titleFontSize}px`,
            fontWeight: config.titleBold ? 700 : 400,
            color: config.titleColor,
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: useTitleGradient ? "none" : textShadow,
          }}
        >
          {renderMainTitleSpan(layout.titleText)}
        </div>
      )}

      {layout.subtextLines.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `calc(50% + ${layout.subtextCenterOffsetPx}px)`,
            transform: "translateY(-50%)",
            fontSize: `${layout.subtextFontSize}px`,
            fontWeight: config.subtextBold ? 700 : 400,
            color: hexToRgba(config.subtextColor, config.subtextOpacity),
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: config.boxEnabled ? "none" : textShadow,
          }}
        >
          <span style={subBoxStyle} className="inline-block max-w-full whitespace-pre-line">
            {layout.subtextText}
          </span>
        </div>
      )}
    </div>
  );
});
