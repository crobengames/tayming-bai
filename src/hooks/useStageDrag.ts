import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type {
  AspectRatio,
  EndCardConfig,
  LogoConfig,
  LyricsStyleConfig,
  MediaAsset,
  TitleCardConfig,
  VisualizerConfig,
} from "../shared/types";
import { LOGO_POS_MAX, LOGO_POS_MIN } from "../shared/backgroundConfig";
import {
  VERTICAL_SAFE_BOTTOM,
  VERTICAL_SAFE_TOP,
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeTitleCardPositionPresets,
  computeVisualizerPositionPresets,
} from "../shared/positionPresets";
import { computeZoomAdjustedSnapThreshold } from "../shared/previewZoom";
import { isTextInputElement } from "../utils/editorHelpers";

export type DragTarget =
  | "logo"
  | "lyrics"
  | "visualizer"
  | "titleCard"
  | "endCard"
  | "titleCardResize"
  | "endCardResize"
  | "titleCardSubtext"
  | "endCardSubtext"
  | null;
export type CardResizeEdge = "top" | "bottom" | "left" | "right";
export type SnapYTarget = "center" | "safe-top" | "safe-bottom" | null;

export interface CardBoundsPatch {
  x?: number;
  y?: number;
  maxWidthPct?: number;
  boxHeightMode?: "auto" | "custom";
  boxHeightPct?: number;
}

interface UseStageDragParams {
  stageRef: RefObject<HTMLDivElement | null>;
  aspectRatio: AspectRatio;
  zoom?: number;
  disabled?: boolean;
  logo: LogoConfig;
  logoAsset: MediaAsset | null;
  visualizer: VisualizerConfig;
  style: LyricsStyleConfig;
  titleCard: TitleCardConfig;
  endCard: EndCardConfig;
  onChangeLogoPos: (x: number, y: number) => void;
  onChangeLyricsPos: (x: number, y: number) => void;
  onChangeVisualizerPos: (x: number, y: number) => void;
  onChangeTitleCardPos: (x: number, y: number) => void;
  onChangeEndCardPos: (x: number, y: number) => void;
  onResizeTitleCardBounds?: (patch: CardBoundsPatch) => void;
  onResizeEndCardBounds?: (patch: CardBoundsPatch) => void;
  onMoveTitleCardSubtext?: (subtextId: string, freeX: number, freeY: number) => void;
  onMoveEndCardSubtext?: (subtextId: string, freeX: number, freeY: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

export function useStageDrag({
  stageRef,
  aspectRatio,
  zoom = 1,
  disabled = false,
  logo,
  logoAsset,
  visualizer,
  style,
  titleCard,
  endCard,
  onChangeLogoPos,
  onChangeLyricsPos,
  onChangeVisualizerPos,
  onChangeTitleCardPos,
  onChangeEndCardPos,
  onResizeTitleCardBounds,
  onResizeEndCardBounds,
  onMoveTitleCardSubtext,
  onMoveEndCardSubtext,
  onDragStart,
  onDragEnd,
}: UseStageDragParams) {
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [activeSubtextId, setActiveSubtextId] = useState<string | null>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapYTarget, setSnapYTarget] = useState<SnapYTarget>(null);
  const dragTargetRef = useRef<DragTarget>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartOffset = useRef({ dx: 0, dy: 0 });
  const resizeOriginRef = useRef<{
    edge: CardResizeEdge;
    startPointerX: number;
    startPointerY: number;
    initX: number;
    initY: number;
    initW: number;
    initH: number;
  } | null>(null);
  const freeSubtextIdRef = useRef<string | null>(null);
  const stageRectRef = useRef<DOMRect | null>(null);
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;

  // Lazily compute 9:16 safe snap bounds ONLY when dragging in 9:16 mode
  const safeSnapTargets = useMemo(() => {
    if (aspectRatio !== "9:16" || !dragTarget) return null;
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
      titleCard: findSafeY(
        computeTitleCardPositionPresets({
          aspectRatio,
          titleFontSizePx: titleCard.titleFontSizePx,
          subtextFontSizePx: titleCard.subtextFontSizePx,
          subtextGapPx: titleCard.subtextGapPx,
        })
      ),
      endCard: findSafeY(
        computeTitleCardPositionPresets({
          aspectRatio,
          titleFontSizePx: endCard.titleFontSizePx,
          subtextFontSizePx: endCard.subtextFontSizePx,
          subtextGapPx: endCard.subtextGapPx,
        })
      ),
    };
  }, [
    aspectRatio,
    dragTarget,
    logo.widthPct,
    logoAsset?.width,
    logoAsset?.height,
    visualizer.heightPct,
    style.displayMode,
    style.fontSizePx,
    titleCard.titleFontSizePx,
    titleCard.subtextFontSizePx,
    titleCard.subtextGapPx,
    endCard.titleFontSizePx,
    endCard.subtextFontSizePx,
    endCard.subtextGapPx,
  ]);

  const liveCoordsRef = useRef({ logo, visualizer, style, titleCard, endCard });
  liveCoordsRef.current = { logo, visualizer, style, titleCard, endCard };

  const handlePointerDown = useCallback(
    (target: Exclude<DragTarget, null>, e: React.PointerEvent) => {
      // Allow middle-click pan or Hand-tool pan to bubble to the preview viewport
      if (disabled || e.button !== 0) return;

      e.preventDefault();
      e.stopPropagation();

      // e.preventDefault() suppresses default browser focus changes, so explicitly blur any
      // active text input/textarea so Ctrl+Z reaches Studio Undo after dragging on the stage.
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && isTextInputElement(activeEl)) {
        activeEl.blur();
      }

      const stageEl = stageRef.current;
      const rect = stageEl?.getBoundingClientRect();
      if (!stageEl || !rect || rect.width <= 0 || rect.height <= 0) return;
      stageRectRef.current = rect;

      const pointerX = (e.clientX - rect.left) / rect.width;
      const pointerY = (e.clientY - rect.top) / rect.height;
      const live = liveCoordsRef.current;
      const current =
        target === "logo"
          ? { x: live.logo.x, y: live.logo.y }
          : target === "visualizer"
            ? { x: live.visualizer.x, y: live.visualizer.y }
            : target === "titleCard"
              ? { x: live.titleCard.x, y: live.titleCard.y }
              : target === "endCard"
                ? { x: live.endCard.x, y: live.endCard.y }
                : { x: live.style.x, y: live.style.y };
      dragStartOffset.current = { dx: pointerX - current.x, dy: pointerY - current.y };

      if (!dragTargetRef.current) {
        onDragStart?.();
      }
      dragTargetRef.current = target;
      activePointerIdRef.current = e.pointerId;
      setDragTarget(target);

      // Capture on the persistent stage container (never on ephemeral child overlays that can unmount mid-drag)
      try {
        stageEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable (e.g. synthetic test events)
      }
    },
    [stageRef, disabled, onDragStart]
  );

  const handleCardResizePointerDown = useCallback(
    (
      card: "titleCard" | "endCard",
      edge: CardResizeEdge,
      currentBoxHeightPx: number,
      e: React.PointerEvent
    ) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && isTextInputElement(activeEl)) {
        activeEl.blur();
      }

      const stageEl = stageRef.current;
      const rect = stageEl?.getBoundingClientRect();
      if (!stageEl || !rect || rect.width <= 0 || rect.height <= 0) return;
      stageRectRef.current = rect;

      const live = liveCoordsRef.current;
      const cfg = card === "titleCard" ? live.titleCard : live.endCard;
      const initH =
        cfg.boxHeightMode === "custom"
          ? cfg.boxHeightPct ?? 0.75
          : Math.max(0.15, Math.min(0.95, currentBoxHeightPx / (rect.height / Math.max(0.1, zoom))));

      resizeOriginRef.current = {
        edge,
        startPointerX: (e.clientX - rect.left) / rect.width,
        startPointerY: (e.clientY - rect.top) / rect.height,
        initX: cfg.x,
        initY: cfg.y,
        initW: cfg.maxWidthPct,
        initH,
      };

      const nextTarget: DragTarget = card === "titleCard" ? "titleCardResize" : "endCardResize";
      if (!dragTargetRef.current) {
        onDragStart?.();
      }
      dragTargetRef.current = nextTarget;
      activePointerIdRef.current = e.pointerId;
      setDragTarget(nextTarget);
      try {
        stageEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    },
    [disabled, stageRef, zoom, onDragStart]
  );

  const handleFreeSubtextPointerDown = useCallback(
    (
      card: "titleCard" | "endCard",
      subtextId: string,
      curFreeX: number,
      curFreeY: number,
      e: React.PointerEvent
    ) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && isTextInputElement(activeEl)) {
        activeEl.blur();
      }

      const stageEl = stageRef.current;
      const rect = stageEl?.getBoundingClientRect();
      if (!stageEl || !rect || rect.width <= 0 || rect.height <= 0) return;
      stageRectRef.current = rect;

      const pointerX = (e.clientX - rect.left) / rect.width;
      const pointerY = (e.clientY - rect.top) / rect.height;
      dragStartOffset.current = { dx: pointerX - curFreeX, dy: pointerY - curFreeY };
      freeSubtextIdRef.current = subtextId;

      const nextTarget: DragTarget = card === "titleCard" ? "titleCardSubtext" : "endCardSubtext";
      if (!dragTargetRef.current) {
        onDragStart?.();
      }
      dragTargetRef.current = nextTarget;
      activePointerIdRef.current = e.pointerId;
      setDragTarget(nextTarget);
      setActiveSubtextId(subtextId);
      try {
        stageEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    },
    [disabled, stageRef, onDragStart]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const activeTarget = dragTargetRef.current;
      if (!activeTarget) return;
      const rect = stageRectRef.current ?? stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      const pointerX = (e.clientX - rect.left) / rect.width;
      const pointerY = (e.clientY - rect.top) / rect.height;

      // Edge-anchored Card Bounds resize (Alt key resizes symmetrically around center)
      if (activeTarget === "titleCardResize" || activeTarget === "endCardResize") {
        const origin = resizeOriginRef.current;
        if (!origin) return;
        const emitResize =
          activeTarget === "titleCardResize" ? onResizeTitleCardBounds : onResizeEndCardBounds;
        if (!emitResize) return;

        const safeSnapThreshold = computeZoomAdjustedSnapThreshold(0.02, zoom);
        const dx = pointerX - origin.startPointerX;
        const dy = pointerY - origin.startPointerY;
        const symmetric = e.altKey;

        if (origin.edge === "bottom" || origin.edge === "top") {
          let nextSnapY: SnapYTarget = null;
          let targetEdgeY =
            origin.edge === "bottom"
              ? origin.initY + origin.initH / 2 + dy
              : origin.initY - origin.initH / 2 + dy;

          if (aspectRatio === "9:16") {
            if (Math.abs(targetEdgeY - VERTICAL_SAFE_TOP) < safeSnapThreshold) {
              targetEdgeY = VERTICAL_SAFE_TOP;
              nextSnapY = "safe-top";
            } else if (Math.abs(targetEdgeY - VERTICAL_SAFE_BOTTOM) < safeSnapThreshold) {
              targetEdgeY = VERTICAL_SAFE_BOTTOM;
              nextSnapY = "safe-bottom";
            }
          }
          setSnapYTarget(nextSnapY);
          setSnapX(false);

          if (symmetric) {
            const halfH = Math.abs(targetEdgeY - origin.initY);
            const newH = Number(Math.max(0.15, Math.min(0.95, halfH * 2)).toFixed(4));
            emitResize({ boxHeightMode: "custom", boxHeightPct: newH });
          } else if (origin.edge === "bottom") {
            const topEdge = origin.initY - origin.initH / 2;
            const clampedBottom = Math.max(topEdge + 0.15, Math.min(1, targetEdgeY));
            const newH = Number(Math.max(0.15, Math.min(0.95, clampedBottom - topEdge)).toFixed(4));
            const newY = Number(Math.max(0, Math.min(1, topEdge + newH / 2)).toFixed(4));
            emitResize({ boxHeightMode: "custom", boxHeightPct: newH, y: newY });
          } else {
            const bottomEdge = origin.initY + origin.initH / 2;
            const clampedTop = Math.min(bottomEdge - 0.15, Math.max(0, targetEdgeY));
            const newH = Number(Math.max(0.15, Math.min(0.95, bottomEdge - clampedTop)).toFixed(4));
            const newY = Number(Math.max(0, Math.min(1, bottomEdge - newH / 2)).toFixed(4));
            emitResize({ boxHeightMode: "custom", boxHeightPct: newH, y: newY });
          }
        } else {
          setSnapX(false);
          setSnapYTarget(null);
          if (symmetric) {
            const deltaW = origin.edge === "right" ? dx * 2 : -dx * 2;
            const newW = Number(Math.max(0.25, Math.min(0.95, origin.initW + deltaW)).toFixed(4));
            emitResize({ maxWidthPct: newW });
          } else if (origin.edge === "right") {
            const leftEdge = origin.initX - origin.initW / 2;
            const rightEdge = Math.max(leftEdge + 0.25, Math.min(1, origin.initX + origin.initW / 2 + dx));
            const newW = Number(Math.max(0.25, Math.min(0.95, rightEdge - leftEdge)).toFixed(4));
            const newX = Number(Math.max(0, Math.min(1, leftEdge + newW / 2)).toFixed(4));
            emitResize({ maxWidthPct: newW, x: newX });
          } else {
            const rightEdge = origin.initX + origin.initW / 2;
            const leftEdge = Math.min(rightEdge - 0.25, Math.max(0, origin.initX - origin.initW / 2 + dx));
            const newW = Number(Math.max(0.25, Math.min(0.95, rightEdge - leftEdge)).toFixed(4));
            const newX = Number(Math.max(0, Math.min(1, rightEdge - newW / 2)).toFixed(4));
            emitResize({ maxWidthPct: newW, x: newX });
          }
        }
        return;
      }

      // Free-positioned Subtext drag
      if (activeTarget === "titleCardSubtext" || activeTarget === "endCardSubtext") {
        const subId = freeSubtextIdRef.current;
        if (!subId) return;
        let nx = Math.max(0, Math.min(1, pointerX - dragStartOffset.current.dx));
        let ny = Math.max(0, Math.min(1, pointerY - dragStartOffset.current.dy));
        const centerSnapThreshold = computeZoomAdjustedSnapThreshold(0.025, zoom);
        const safeSnapThreshold = computeZoomAdjustedSnapThreshold(0.02, zoom);

        const snappedX = Math.abs(nx - 0.5) < centerSnapThreshold;
        if (snappedX) nx = 0.5;
        setSnapX(snappedX);

        let nextSnapY: SnapYTarget = null;
        if (Math.abs(ny - 0.5) < centerSnapThreshold) {
          ny = 0.5;
          nextSnapY = "center";
        } else if (aspectRatio === "9:16") {
          if (Math.abs(ny - VERTICAL_SAFE_TOP) < safeSnapThreshold) {
            ny = VERTICAL_SAFE_TOP;
            nextSnapY = "safe-top";
          } else if (Math.abs(ny - VERTICAL_SAFE_BOTTOM) < safeSnapThreshold) {
            ny = VERTICAL_SAFE_BOTTOM;
            nextSnapY = "safe-bottom";
          }
        }
        setSnapYTarget(nextSnapY);

        const rx = Number(nx.toFixed(4));
        const ry = Number(ny.toFixed(4));
        if (activeTarget === "titleCardSubtext") {
          onMoveTitleCardSubtext?.(subId, rx, ry);
        } else {
          onMoveEndCardSubtext?.(subId, rx, ry);
        }
        return;
      }

      let nx = pointerX - dragStartOffset.current.dx;
      let ny = pointerY - dragStartOffset.current.dy;
      const minPos = activeTarget === "logo" ? LOGO_POS_MIN : 0;
      const maxPos = activeTarget === "logo" ? LOGO_POS_MAX : 1;
      nx = Math.max(minPos, Math.min(maxPos, nx));
      ny = Math.max(minPos, Math.min(maxPos, ny));

      const centerSnapThreshold = computeZoomAdjustedSnapThreshold(0.025, zoom);
      const safeSnapThreshold = computeZoomAdjustedSnapThreshold(0.02, zoom);

      const snappedX = Math.abs(nx - 0.5) < centerSnapThreshold;
      if (snappedX) nx = 0.5;
      setSnapX(snappedX);

      let nextSnapY: SnapYTarget = null;
      if (Math.abs(ny - 0.5) < centerSnapThreshold) {
        ny = 0.5;
        nextSnapY = "center";
      } else if (safeSnapTargets) {
        const targetBounds = safeSnapTargets[activeTarget];
        if (
          targetBounds.top !== undefined &&
          Math.abs(ny - targetBounds.top) < safeSnapThreshold
        ) {
          ny = targetBounds.top;
          nextSnapY = "safe-top";
        } else if (
          targetBounds.bottom !== undefined &&
          Math.abs(ny - targetBounds.bottom) < safeSnapThreshold
        ) {
          ny = targetBounds.bottom;
          nextSnapY = "safe-bottom";
        }
      }
      setSnapYTarget(nextSnapY);

      const roundedX = Number(nx.toFixed(4));
      const roundedY = Number(ny.toFixed(4));

      if (activeTarget === "logo") {
        onChangeLogoPos(roundedX, roundedY);
      } else if (activeTarget === "visualizer") {
        onChangeVisualizerPos(roundedX, roundedY);
      } else if (activeTarget === "titleCard") {
        onChangeTitleCardPos(roundedX, roundedY);
      } else if (activeTarget === "endCard") {
        onChangeEndCardPos(roundedX, roundedY);
      } else {
        onChangeLyricsPos(roundedX, roundedY);
      }
    },
    [
      stageRef,
      aspectRatio,
      zoom,
      safeSnapTargets,
      onChangeLogoPos,
      onChangeVisualizerPos,
      onChangeTitleCardPos,
      onChangeEndCardPos,
      onChangeLyricsPos,
      onResizeTitleCardBounds,
      onResizeEndCardBounds,
      onMoveTitleCardSubtext,
      onMoveEndCardSubtext,
    ]
  );

  const handlePointerUp = useCallback(() => {
    const wasDragging = dragTargetRef.current !== null;
    dragTargetRef.current = null;
    resizeOriginRef.current = null;
    freeSubtextIdRef.current = null;
    const pointerId = activePointerIdRef.current;
    activePointerIdRef.current = null;
    if (pointerId !== null && stageRef.current?.hasPointerCapture?.(pointerId)) {
      try {
        stageRef.current.releasePointerCapture(pointerId);
      } catch {
        // Ignore release errors
      }
    }
    stageRectRef.current = null;
    setDragTarget(null);
    setActiveSubtextId(null);
    setSnapX(false);
    setSnapYTarget(null);
    if (wasDragging) {
      onDragEndRef.current?.();
    }
  }, [stageRef]);

  // Safety net: ensure a drag transaction always closes on window pointerup/cancel/blur or unmount
  useEffect(() => {
    if (!dragTarget) return;
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    window.addEventListener("blur", handlePointerUp);
    return () => {
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      window.removeEventListener("blur", handlePointerUp);
    };
  }, [dragTarget, handlePointerUp]);

  useEffect(() => {
    return () => {
      if (dragTargetRef.current !== null) {
        dragTargetRef.current = null;
        onDragEndRef.current?.();
      }
    };
  }, []);

  return {
    dragTarget,
    activeSubtextId,
    snapX,
    snapYTarget,
    handlePointerDown,
    handleCardResizePointerDown,
    handleFreeSubtextPointerDown,
    handlePointerMove,
    handlePointerUp,
  };
}
