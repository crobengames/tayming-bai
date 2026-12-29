import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type {
  AspectRatio,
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

export type DragTarget = "logo" | "lyrics" | "visualizer" | "titleCard" | null;
export type SnapYTarget = "center" | "safe-top" | "safe-bottom" | null;

interface UseStageDragParams {
  stageRef: RefObject<HTMLDivElement | null>;
  aspectRatio: AspectRatio;
  logo: LogoConfig;
  logoAsset: MediaAsset | null;
  visualizer: VisualizerConfig;
  style: LyricsStyleConfig;
  titleCard: TitleCardConfig;
  onChangeLogoPos: (x: number, y: number) => void;
  onChangeLyricsPos: (x: number, y: number) => void;
  onChangeVisualizerPos: (x: number, y: number) => void;
  onChangeTitleCardPos: (x: number, y: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

export function useStageDrag({
  stageRef,
  aspectRatio,
  logo,
  logoAsset,
  visualizer,
  style,
  titleCard,
  onChangeLogoPos,
  onChangeLyricsPos,
  onChangeVisualizerPos,
  onChangeTitleCardPos,
  onDragStart,
  onDragEnd,
}: UseStageDragParams) {
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapYTarget, setSnapYTarget] = useState<SnapYTarget>(null);
  const dragStartOffset = useRef({ dx: 0, dy: 0 });
  const stageRectRef = useRef<DOMRect | null>(null);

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
  ]);

  const handlePointerDown = useCallback(
    (target: Exclude<DragTarget, null>, e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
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
              : { x: style.x, y: style.y };
      dragStartOffset.current = { dx: pointerX - current.x, dy: pointerY - current.y };
      onDragStart?.();
      setDragTarget(target);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [
      stageRef,
      logo.x,
      logo.y,
      visualizer.x,
      visualizer.y,
      style.x,
      style.y,
      titleCard.x,
      titleCard.y,
      onDragStart,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragTarget) return;
      const rect = stageRectRef.current ?? stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      let nx = (e.clientX - rect.left) / rect.width - dragStartOffset.current.dx;
      let ny = (e.clientY - rect.top) / rect.height - dragStartOffset.current.dy;
      const minPos = dragTarget === "logo" ? LOGO_POS_MIN : 0;
      const maxPos = dragTarget === "logo" ? LOGO_POS_MAX : 1;
      nx = Math.max(minPos, Math.min(maxPos, nx));
      ny = Math.max(minPos, Math.min(maxPos, ny));

      const snappedX = Math.abs(nx - 0.5) < 0.025;
      if (snappedX) nx = 0.5;
      setSnapX(snappedX);

      let nextSnapY: SnapYTarget = null;
      if (Math.abs(ny - 0.5) < 0.025) {
        ny = 0.5;
        nextSnapY = "center";
      } else if (safeSnapTargets) {
        const targetBounds = safeSnapTargets[dragTarget];
        if (targetBounds.top !== undefined && Math.abs(ny - targetBounds.top) < 0.02) {
          ny = targetBounds.top;
          nextSnapY = "safe-top";
        } else if (
          targetBounds.bottom !== undefined &&
          Math.abs(ny - targetBounds.bottom) < 0.02
        ) {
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
      } else if (dragTarget === "titleCard") {
        onChangeTitleCardPos(roundedX, roundedY);
      } else {
        onChangeLyricsPos(roundedX, roundedY);
      }
    },
    [
      dragTarget,
      stageRef,
      safeSnapTargets,
      onChangeLogoPos,
      onChangeVisualizerPos,
      onChangeTitleCardPos,
      onChangeLyricsPos,
    ]
  );

  const handlePointerUp = useCallback(() => {
    if (dragTarget) {
      onDragEnd?.();
    }
    stageRectRef.current = null;
    setDragTarget(null);
    setSnapX(false);
    setSnapYTarget(null);
  }, [dragTarget, onDragEnd]);

  return {
    dragTarget,
    snapX,
    snapYTarget,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  };
}
