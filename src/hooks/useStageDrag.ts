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
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeTitleCardPositionPresets,
  computeVisualizerPositionPresets,
} from "../shared/positionPresets";
import { computeZoomAdjustedSnapThreshold } from "../shared/previewZoom";
import { isTextInputElement } from "../utils/editorHelpers";

export type DragTarget = "logo" | "lyrics" | "visualizer" | "titleCard" | "endCard" | null;
export type SnapYTarget = "center" | "safe-top" | "safe-bottom" | null;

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
  onDragStart,
  onDragEnd,
}: UseStageDragParams) {
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapYTarget, setSnapYTarget] = useState<SnapYTarget>(null);
  const dragTargetRef = useRef<DragTarget>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartOffset = useRef({ dx: 0, dy: 0 });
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
      const current =
        target === "logo"
          ? { x: logo.x, y: logo.y }
          : target === "visualizer"
            ? { x: visualizer.x, y: visualizer.y }
            : target === "titleCard"
              ? { x: titleCard.x, y: titleCard.y }
              : target === "endCard"
                ? { x: endCard.x, y: endCard.y }
                : { x: style.x, y: style.y };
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
    [
      stageRef,
      disabled,
      logo.x,
      logo.y,
      visualizer.x,
      visualizer.y,
      style.x,
      style.y,
      titleCard.x,
      titleCard.y,
      endCard.x,
      endCard.y,
      onDragStart,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const activeTarget = dragTargetRef.current;
      if (!activeTarget) return;
      const rect = stageRectRef.current ?? stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      let nx = (e.clientX - rect.left) / rect.width - dragStartOffset.current.dx;
      let ny = (e.clientY - rect.top) / rect.height - dragStartOffset.current.dy;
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
      zoom,
      safeSnapTargets,
      onChangeLogoPos,
      onChangeVisualizerPos,
      onChangeTitleCardPos,
      onChangeEndCardPos,
      onChangeLyricsPos,
    ]
  );

  const handlePointerUp = useCallback(() => {
    const wasDragging = dragTargetRef.current !== null;
    dragTargetRef.current = null;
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
    snapX,
    snapYTarget,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  };
}
