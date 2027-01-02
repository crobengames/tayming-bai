import { memo, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  hasAdvancedCardFeatures,
  type CardVisualStyleConfig,
  type TitleCardText,
  type TitleCardTransition,
} from "../../shared/types";
import { buildLinearGradientCss, hexToRgba } from "../../shared/colorUtils";
import { ACTIVE_LINE_HEIGHT_MULT } from "../../shared/lyricLayout";
import { computeZoomedCanvasSize } from "../../shared/previewZoom";
import { sampleParticleAudioEnergy } from "../../shared/particleEngine";
import {
  computeTitleCardLayout,
  evaluateTitleCardAtTime,
  type ResolvedCardTimingBase,
} from "../../shared/titleCard";
import type { VisualizerTrackData } from "../../shared/visualizerEngine";
import { drawAdvancedCard } from "../../utils/advancedTextCanvas";
import type { CardResizeEdge } from "../../hooks/useStageDrag";
import { usePlaybackTime, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import { buildFontFamilyWithEmoji } from "../../shared/emoji";
import { StyledTextContent } from "./StyledTextContent";

interface TitleCardOverlayProps {
  config: CardVisualStyleConfig & {
    enabled: boolean;
    transitionEffect: TitleCardTransition;
    transitionMs: number;
  };
  text: TitleCardText;
  timing: ResolvedCardTimingBase;
  stageSize: { width: number; height: number };
  playbackStore: PlaybackTimeStore;
  isPlaying?: boolean;
  previewMotionWhenPaused?: boolean;
  previewZoom?: number;
  visualizerTrack?: VisualizerTrackData | null;
  charBgImages?: Readonly<Record<string, HTMLImageElement>>;
  isDragging: boolean;
  isResizing?: boolean;
  activeFreeSubtextId?: string | null;
  zIndex: number;
  audioStartSec?: number;
  audioTrimStartSec?: number;
  audioEndSec?: number;
  forcePinPreview?: boolean;
  /** Temporarily hides this card while the sibling card is paused-pinned for editing. */
  suppressedBySiblingPin?: boolean;
  dragTitle?: string;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onResizePointerDown?: (edge: CardResizeEdge, boxHeightPx: number, e: React.PointerEvent) => void;
  onFreeSubtextPointerDown?: (
    subtextId: string,
    freeX: number,
    freeY: number,
    e: React.PointerEvent
  ) => void;
}

interface DomCardOverlayContentProps {
  config: TitleCardOverlayProps["config"];
  timing: ResolvedCardTimingBase;
  layout: ReturnType<typeof computeTitleCardLayout>;
  playbackStore: PlaybackTimeStore;
  forcePinPreview?: boolean;
  hitHeightPx: number;
  fontFamilyCss: string;
  monochromeEmoji: boolean;
  useTitleGradient: boolean;
  titleGradientCss?: string;
  titleBoxStyle?: React.CSSProperties;
  subBoxStyle?: React.CSSProperties;
  textShadow: string;
  zIndex: number;
  ringClass: string;
  dragTitle: string;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  resizeHandles: React.ReactNode;
}

const DomCardOverlayContent = memo(function DomCardOverlayContent({
  config,
  timing,
  layout,
  playbackStore,
  forcePinPreview = false,
  hitHeightPx,
  fontFamilyCss,
  monochromeEmoji,
  useTitleGradient,
  titleGradientCss,
  titleBoxStyle,
  subBoxStyle,
  textShadow,
  zIndex,
  ringClass,
  dragTitle,
  onPointerDown,
  onDoubleClick,
  resizeHandles,
}: DomCardOverlayContentProps) {
  const currentTime = usePlaybackTime(playbackStore);
  const evaluated = forcePinPreview
    ? { visible: true, opacity: 1, translateYPx: 0, scale: 1 }
    : evaluateTitleCardAtTime({
        timing,
        config,
        playbackSec: currentTime,
        titleFontSizePx: layout.titleFontSize,
      });

  if (!evaluated.visible) return null;

  const firstSubBlock = layout.blocks.find((b) => b.role === "subtext");
  const effectiveSubColor = firstSubBlock?.color ?? config.titleColor;

  const transformOrigin =
    config.align === "left"
      ? "left center"
      : config.align === "right"
        ? "right center"
        : "center center";

  return (
    <div
      data-stage-overlay="card"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      style={{
        left: `${config.x * 100}%`,
        top: `${config.y * 100}%`,
        width: `${config.maxWidthPct * 100}%`,
        height: `${hitHeightPx}px`,
        textAlign: config.align,
        fontFamily: fontFamilyCss,
        opacity: evaluated.opacity,
        zIndex,
        transform: `translate(-50%, -50%) translateY(${evaluated.translateYPx}px) scale(${evaluated.scale})`,
        transformOrigin,
      }}
      className={`group/card absolute cursor-grab touch-none rounded px-2 active:cursor-grabbing ${ringClass}`}
      title={dragTitle}
    >
      {resizeHandles}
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
          <StyledTextContent
            text={layout.titleText}
            monochromeEmoji={monochromeEmoji}
            boxStyle={titleBoxStyle}
            gradientCss={useTitleGradient ? titleGradientCss : undefined}
            textShadow={textShadow}
          />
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
            color: hexToRgba(effectiveSubColor, config.subtextOpacity),
            lineHeight: ACTIVE_LINE_HEIGHT_MULT,
            whiteSpace: "pre-line",
            textShadow: config.boxEnabled ? "none" : textShadow,
          }}
        >
          <StyledTextContent
            text={layout.subtextText}
            monochromeEmoji={monochromeEmoji}
            boxStyle={subBoxStyle}
          />
        </div>
      )}
    </div>
  );
});

export const TitleCardOverlay = memo(function TitleCardOverlay({
  config,
  text,
  timing,
  stageSize,
  playbackStore,
  isPlaying = false,
  previewMotionWhenPaused = false,
  previewZoom = 1,
  visualizerTrack = null,
  charBgImages,
  isDragging,
  isResizing = false,
  activeFreeSubtextId = null,
  zIndex,
  audioStartSec = 0,
  audioTrimStartSec = 0,
  audioEndSec,
  forcePinPreview = false,
  suppressedBySiblingPin = false,
  dragTitle = "Drag to reposition Title Card",
  onPointerDown,
  onDoubleClick,
  onResizePointerDown,
  onFreeSubtextPointerDown,
}: TitleCardOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Narrow boolean subscription: re-renders only when entering/exiting the card's timing window
  const getWindowSnapshot = useCallback(() => {
    if (!config.enabled || !timing.shouldRender) return false;
    const t = playbackStore.getTime();
    const pastEnd = timing.holdAtEndBoundary ? t > timing.endSec + 0.001 : t >= timing.endSec;
    return t >= timing.startSec - 0.001 && !pastEnd;
  }, [config.enabled, timing.shouldRender, timing.startSec, timing.endSec, timing.holdAtEndBoundary, playbackStore]);

  const isInTimingWindow = useSyncExternalStore(
    playbackStore.subscribe,
    getWindowSnapshot,
    getWindowSnapshot
  );

  const isPinnedOutsideWindow = Boolean(
    forcePinPreview && !isPlaying && config.enabled && !isInTimingWindow
  );
  const shouldDisplayCard = Boolean(
    !suppressedBySiblingPin &&
      config.enabled &&
      ((timing.shouldRender && isInTimingWindow) || isPinnedOutsideWindow)
  );

  const useAdvancedCanvas = useMemo(
    () => hasAdvancedCardFeatures(config, text),
    [config, text]
  );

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

  const needsAudioEnergy = useMemo(() => {
    return layout.blocks.some(
      (b) => b.idleEffect.effect === "beat-bounce" && b.idleEffect.intensity > 0.001
    );
  }, [layout.blocks]);

  const hasAnyIdleMotion = useMemo(() => {
    return layout.blocks.some(
      (b) => b.idleEffect.effect !== "none" && b.idleEffect.intensity > 0.001
    );
  }, [layout.blocks]);

  // Imperative 60fps Canvas render effect subscribed directly to playbackStore (zero React re-renders)
  useEffect(() => {
    if (!useAdvancedCanvas || !shouldDisplayCard) return;
    if (layout.blocks.length === 0) return;

    const effectiveTiming: ResolvedCardTimingBase = isPinnedOutsideWindow
      ? {
          ...timing,
          shouldRender: true,
          startSec: -1000,
          endSec: 1e9,
          enterSec: 0,
          exitSec: 0,
          holdAtEndBoundary: true,
        }
      : timing;

    const paint = (evalTimeSec: number) => {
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

      const scaleX = cw / Math.max(1, stageSize.width);
      const scaleY = ch / Math.max(1, stageSize.height);
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.clearRect(0, 0, stageSize.width, stageSize.height);

      const inSilentDeadAir =
        isPinnedOutsideWindow ||
        evalTimeSec < audioStartSec - 0.001 ||
        (audioEndSec !== undefined
          ? evalTimeSec > audioEndSec + 0.001
          : visualizerTrack
            ? evalTimeSec > visualizerTrack.durationSec
            : false);
      const sourceAudioSec = audioTrimStartSec + (evalTimeSec - audioStartSec);
      const audioEnergy =
        !inSilentDeadAir && needsAudioEnergy && visualizerTrack
          ? sampleParticleAudioEnergy(visualizerTrack, sourceAudioSec, 1)
          : 0;

      drawAdvancedCard({
        ctx,
        config,
        timing: effectiveTiming,
        layout,
        width: stageSize.width,
        height: stageSize.height,
        playbackSec: evalTimeSec,
        audioEnergy,
        charBgImages,
      });
    };

    paint(playbackStore.getTime());

    const unsubscribe = playbackStore.subscribe(() => {
      paint(playbackStore.getTime());
    });

    if (!previewMotionWhenPaused || isPlaying || !hasAnyIdleMotion) {
      return unsubscribe;
    }

    let rafId = 0;
    let idleOffsetSec = 0;
    let lastMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      idleOffsetSec += dt;
      const baseTime = playbackStore.getTime();
      const clampedPreviewTime =
        isPinnedOutsideWindow
          ? baseTime
          : baseTime >= timing.startSec && baseTime <= timing.endSec
            ? Math.min(timing.endSec - 0.01, Math.max(timing.startSec, baseTime))
            : baseTime;
      if (
        isPinnedOutsideWindow ||
        (clampedPreviewTime >= timing.startSec - 0.001 &&
          clampedPreviewTime <= timing.endSec + 0.001)
      ) {
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const scaleX = canvas.width / Math.max(1, stageSize.width);
            const scaleY = canvas.height / Math.max(1, stageSize.height);
            ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
            ctx.clearRect(0, 0, stageSize.width, stageSize.height);
            const loopTiming: ResolvedCardTimingBase = {
              ...timing,
              shouldRender: true,
              startSec: -1000,
              endSec: 1e9,
              enterSec: 0,
              exitSec: 0,
              holdAtEndBoundary: true,
            };
            drawAdvancedCard({
              ctx,
              config,
              timing: loopTiming,
              layout,
              width: stageSize.width,
              height: stageSize.height,
              playbackSec: baseTime + idleOffsetSec,
              audioEnergy: 0,
              charBgImages,
            });
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      unsubscribe();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    useAdvancedCanvas,
    shouldDisplayCard,
    isPinnedOutsideWindow,
    config,
    timing,
    layout,
    stageSize.width,
    stageSize.height,
    previewZoom,
    playbackStore,
    isPlaying,
    previewMotionWhenPaused,
    hasAnyIdleMotion,
    needsAudioEnergy,
    visualizerTrack,
    charBgImages,
  ]);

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

  const monochromeEmoji = config.monochromeEmoji !== false;
  const fontFamilyCss = useMemo(
    () => buildFontFamilyWithEmoji(config.fontFamily, monochromeEmoji),
    [config.fontFamily, monochromeEmoji]
  );

  const freeBlocks = useMemo(
    () => layout.blocks.filter((b) => b.positionMode === "free"),
    [layout.blocks]
  );

  if (!shouldDisplayCard) return null;
  if (layout.blocks.length === 0) return null;

  const isCustomHeight = config.boxHeightMode === "custom";
  const ringClass =
    isDragging || isResizing
      ? "ring-2 ring-[#3771C8]"
      : isCustomHeight
        ? "ring-1 ring-dashed ring-[#3771C8]/45 hover:ring-[#3771C8]/90"
        : "hover:ring-1 hover:ring-dashed hover:ring-[#3771C8]/80";

  const hitHeightPx = isCustomHeight
    ? Math.max(24, layout.boxHeightPx)
    : Math.max(layout.titleFontSize * 1.6, layout.totalHeightPx + layout.titleFontSize * 0.45);

  const renderResizeHandles = () => {
    if (!onResizePointerDown) return null;
    const gripVis = isResizing || isDragging ? "opacity-100" : "opacity-0 group-hover/card:opacity-100";
    return (
      <>
        <div
          onPointerDown={(e) => onResizePointerDown("top", hitHeightPx, e)}
          className={`absolute -top-1.5 right-4 left-4 z-10 flex h-3 cursor-ns-resize items-center justify-center ${gripVis} transition-opacity`}
          title="Drag to resize card top bound (hold Alt for symmetric)"
        >
          <span className="h-1 w-9 rounded-full bg-[#3771C8] shadow" />
        </div>
        <div
          onPointerDown={(e) => onResizePointerDown("bottom", hitHeightPx, e)}
          className={`absolute right-4 -bottom-1.5 left-4 z-10 flex h-3 cursor-ns-resize items-center justify-center ${gripVis} transition-opacity`}
          title="Drag to resize card bottom bound (hold Alt for symmetric)"
        >
          <span className="h-1 w-9 rounded-full bg-[#3771C8] shadow" />
        </div>
        <div
          onPointerDown={(e) => onResizePointerDown("left", hitHeightPx, e)}
          className={`absolute top-4 bottom-4 -left-1.5 z-10 flex w-3 cursor-ew-resize items-center justify-center ${gripVis} transition-opacity`}
          title="Drag to resize card left bound (hold Alt for symmetric)"
        >
          <span className="h-9 w-1 rounded-full bg-[#3771C8] shadow" />
        </div>
        <div
          onPointerDown={(e) => onResizePointerDown("right", hitHeightPx, e)}
          className={`absolute top-4 -right-1.5 bottom-4 z-10 flex w-3 cursor-ew-resize items-center justify-center ${gripVis} transition-opacity`}
          title="Drag to resize card right bound (hold Alt for symmetric)"
        >
          <span className="h-9 w-1 rounded-full bg-[#3771C8] shadow" />
        </div>
      </>
    );
  };

  if (useAdvancedCanvas) {
    return (
      <>
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
          style={{ zIndex }}
        />
        <div
          data-stage-overlay="card"
          onPointerDown={onPointerDown}
          onDoubleClick={onDoubleClick}
          style={{
            left: `${config.x * 100}%`,
            top: `${config.y * 100}%`,
            width: `${config.maxWidthPct * 100}%`,
            height: `${hitHeightPx}px`,
            zIndex,
            transform: "translate(-50%, -50%)",
          }}
          className={`group/card absolute cursor-grab touch-none rounded active:cursor-grabbing ${ringClass}`}
          title={dragTitle}
        >
          {renderResizeHandles()}
        </div>
        {freeBlocks.map((blk) => {
          const isSubDragging = activeFreeSubtextId === blk.id;
          const subHitH = Math.max(24, blk.blockHeightPx + blk.fontSizePx * 0.35);
          const estW = Math.min(
            layout.boxWidthPx,
            Math.max(
              blk.fontSizePx * 2.5,
              Math.max(...blk.lines.map((l) => l.length)) * blk.fontSizePx * 0.62 + 24
            )
          );
          const tx =
            blk.align === "left"
              ? "translate(0%, -50%)"
              : blk.align === "right"
                ? "translate(-100%, -50%)"
                : "translate(-50%, -50%)";
          return (
            <div
              key={blk.id}
              data-stage-overlay="card-subtext"
              onPointerDown={(e) =>
                onFreeSubtextPointerDown?.(blk.id, blk.freeX, blk.freeY, e)
              }
              style={{
                left: `${blk.freeX * 100}%`,
                top: `${blk.freeY * 100}%`,
                width: `${estW}px`,
                height: `${subHitH}px`,
                zIndex: zIndex + 1,
                transform: tx,
              }}
              className={`absolute cursor-grab touch-none rounded active:cursor-grabbing ${
                isSubDragging
                  ? "ring-2 ring-[#FF6600]"
                  : "hover:ring-1 hover:ring-dashed hover:ring-[#FF6600]/85"
              }`}
              title={`Drag to move Subtext #${blk.subtextIndex + 1}`}
            />
          );
        })}
      </>
    );
  }

  return (
    <DomCardOverlayContent
      config={config}
      timing={timing}
      layout={layout}
      playbackStore={playbackStore}
      forcePinPreview={isPinnedOutsideWindow}
      hitHeightPx={hitHeightPx}
      fontFamilyCss={fontFamilyCss}
      monochromeEmoji={monochromeEmoji}
      useTitleGradient={useTitleGradient}
      titleGradientCss={titleGradientCss}
      titleBoxStyle={titleBoxStyle}
      subBoxStyle={subBoxStyle}
      textShadow={textShadow}
      zIndex={zIndex}
      ringClass={ringClass}
      dragTitle={dragTitle}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      resizeHandles={renderResizeHandles()}
    />
  );
});
