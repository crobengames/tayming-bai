import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { AspectRatio } from "../shared/types";
import {
  PREVIEW_ZOOM_DEFAULT,
  canPanAtZoom,
  clampPreviewPan,
  clampPreviewZoom,
  computeWheelZoomFactor,
  computeZoomAroundPoint,
  stepPreviewZoom,
  type PreviewPanOffset,
} from "../shared/previewZoom";

export interface PreviewZoomActions {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleHandMode: () => void;
  exitHandMode: () => boolean;
}

interface UsePreviewZoomParams {
  viewportRef: RefObject<HTMLDivElement | null>;
  stageBoxRef: RefObject<HTMLDivElement | null>;
  stageSize: { width: number; height: number };
  aspectRatio: AspectRatio;
  actionsRef?: RefObject<PreviewZoomActions | null>;
}

interface PanDragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startPanX: number;
  startPanY: number;
}

export function usePreviewZoom({
  viewportRef,
  stageBoxRef,
  stageSize,
  aspectRatio,
  actionsRef,
}: UsePreviewZoomParams) {
  const [zoom, setZoom] = useState(PREVIEW_ZOOM_DEFAULT);
  const [pan, setPan] = useState<PreviewPanOffset>({ x: 0, y: 0 });
  const [handMode, setHandMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const handModeRef = useRef(handMode);
  handModeRef.current = handMode;
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;

  const panDragRef = useRef<PanDragState | null>(null);

  const getBoundsSize = useCallback(() => {
    const boxEl = stageBoxRef.current ?? viewportRef.current;
    return {
      viewportWidth: boxEl?.clientWidth || stageSizeRef.current.width || 640,
      viewportHeight: boxEl?.clientHeight || stageSizeRef.current.height || 360,
    };
  }, [stageBoxRef, viewportRef]);

  const applyZoomState = useCallback((nextZoom: number, nextPan: PreviewPanOffset) => {
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
    if (!canPanAtZoom(nextZoom) && handModeRef.current) {
      handModeRef.current = false;
      setHandMode(false);
    }
  }, []);

  const setZoomCentered = useCallback(
    (rawNextZoom: number) => {
      const nextZoom = clampPreviewZoom(rawNextZoom);
      const { viewportWidth, viewportHeight } = getBoundsSize();
      const result = computeZoomAroundPoint({
        currentZoom: zoomRef.current,
        nextZoom,
        panX: panRef.current.x,
        panY: panRef.current.y,
        pointerOffsetX: 0,
        pointerOffsetY: 0,
        stageWidth: stageSizeRef.current.width,
        stageHeight: stageSizeRef.current.height,
        viewportWidth,
        viewportHeight,
      });
      applyZoomState(result.zoom, { x: result.panX, y: result.panY });
    },
    [applyZoomState, getBoundsSize]
  );

  const zoomIn = useCallback(() => {
    setZoomCentered(stepPreviewZoom(zoomRef.current, 1));
  }, [setZoomCentered]);

  const zoomOut = useCallback(() => {
    setZoomCentered(stepPreviewZoom(zoomRef.current, -1));
  }, [setZoomCentered]);

  const resetZoom = useCallback(() => {
    panDragRef.current = null;
    setIsPanning(false);
    handModeRef.current = false;
    setHandMode(false);
    zoomRef.current = PREVIEW_ZOOM_DEFAULT;
    panRef.current = { x: 0, y: 0 };
    setZoom(PREVIEW_ZOOM_DEFAULT);
    setPan({ x: 0, y: 0 });
  }, []);

  const toggleHandMode = useCallback(() => {
    if (!canPanAtZoom(zoomRef.current)) return;
    const next = !handModeRef.current;
    handModeRef.current = next;
    setHandMode(next);
  }, []);

  const exitHandMode = useCallback(() => {
    if (!handModeRef.current) return false;
    handModeRef.current = false;
    setHandMode(false);
    return true;
  }, []);

  // Expose imperative actions to parent (shortcuts & project-load resets) without lifting state
  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = {
      zoomIn,
      zoomOut,
      resetZoom,
      toggleHandMode,
      exitHandMode,
    };
    return () => {
      if (actionsRef.current) {
        actionsRef.current = null;
      }
    };
  }, [actionsRef, zoomIn, zoomOut, resetZoom, toggleHandMode, exitHandMode]);

  // Reset zoom & pan when switching aspect ratio views
  const prevAspectRatioRef = useRef(aspectRatio);
  useEffect(() => {
    if (prevAspectRatioRef.current !== aspectRatio) {
      prevAspectRatioRef.current = aspectRatio;
      resetZoom();
    }
  }, [aspectRatio, resetZoom]);

  // Re-clamp pan whenever stage or viewport dimensions change (e.g. window resize)
  useEffect(() => {
    const reclamp = () => {
      if (!canPanAtZoom(zoomRef.current)) return;
      const { viewportWidth, viewportHeight } = getBoundsSize();
      const clamped = clampPreviewPan({
        panX: panRef.current.x,
        panY: panRef.current.y,
        zoom: zoomRef.current,
        stageWidth: stageSizeRef.current.width,
        stageHeight: stageSizeRef.current.height,
        viewportWidth,
        viewportHeight,
      });
      if (clamped.x !== panRef.current.x || clamped.y !== panRef.current.y) {
        panRef.current = clamped;
        setPan(clamped);
      }
    };

    reclamp();
    const boxEl = stageBoxRef.current ?? viewportRef.current;
    if (!boxEl) return;
    const ro = new ResizeObserver(reclamp);
    ro.observe(boxEl);
    return () => ro.disconnect();
  }, [stageSize.width, stageSize.height, getBoundsSize, stageBoxRef, viewportRef]);

  // Non-passive wheel listener on viewport: Ctrl/Cmd+Wheel (and pinch) zooms toward cursor;
  // plain Wheel (and Shift+Wheel / trackpad scroll) pans when zoomed in.
  useEffect(() => {
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;

    const handleWheel = (e: WheelEvent) => {
      const boxEl = stageBoxRef.current ?? viewportEl;
      const boxRect = boxEl.getBoundingClientRect();
      if (boxRect.width <= 0 || boxRect.height <= 0) return;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = computeWheelZoomFactor(e.deltaY, e.deltaMode);
        const targetZoom = clampPreviewZoom(zoomRef.current * factor);
        const pointerOffsetX = e.clientX - (boxRect.left + boxRect.width / 2);
        const pointerOffsetY = e.clientY - (boxRect.top + boxRect.height / 2);

        const result = computeZoomAroundPoint({
          currentZoom: zoomRef.current,
          nextZoom: targetZoom,
          panX: panRef.current.x,
          panY: panRef.current.y,
          pointerOffsetX,
          pointerOffsetY,
          stageWidth: stageSizeRef.current.width,
          stageHeight: stageSizeRef.current.height,
          viewportWidth: boxRect.width,
          viewportHeight: boxRect.height,
        });
        applyZoomState(result.zoom, { x: result.panX, y: result.panY });
        return;
      }

      if (!canPanAtZoom(zoomRef.current)) return;

      e.preventDefault();
      const lineScale = e.deltaMode === 1 ? 28 : e.deltaMode === 2 ? 240 : 1;
      let dx = e.deltaX * lineScale;
      let dy = e.deltaY * lineScale;
      if (e.shiftKey && Math.abs(dx) < Math.abs(dy)) {
        dx = dy;
        dy = 0;
      }

      const clamped = clampPreviewPan({
        panX: panRef.current.x - dx,
        panY: panRef.current.y - dy,
        zoom: zoomRef.current,
        stageWidth: stageSizeRef.current.width,
        stageHeight: stageSizeRef.current.height,
        viewportWidth: boxRect.width,
        viewportHeight: boxRect.height,
      });
      if (clamped.x !== panRef.current.x || clamped.y !== panRef.current.y) {
        panRef.current = clamped;
        setPan(clamped);
      }
    };

    viewportEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewportEl.removeEventListener("wheel", handleWheel);
  }, [applyZoomState, stageBoxRef, viewportRef]);

  const finishPanDrag = useCallback(() => {
    const active = panDragRef.current;
    if (!active) return;
    panDragRef.current = null;
    const viewportEl = viewportRef.current;
    if (viewportEl?.hasPointerCapture?.(active.pointerId)) {
      try {
        viewportEl.releasePointerCapture(active.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    setIsPanning(false);
  }, [viewportRef]);

  // Safety net: always finish panning if pointer is released outside window or window blurs
  useEffect(() => {
    if (!isPanning) return;
    window.addEventListener("pointerup", finishPanDrag);
    window.addEventListener("pointercancel", finishPanDrag);
    window.addEventListener("blur", finishPanDrag);
    return () => {
      window.removeEventListener("pointerup", finishPanDrag);
      window.removeEventListener("pointercancel", finishPanDrag);
      window.removeEventListener("blur", finishPanDrag);
    };
  }, [isPanning, finishPanDrag]);

  const handleViewportPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!canPanAtZoom(zoomRef.current)) return;

      const isMiddleClick = e.button === 1;
      const isLeftClick = e.button === 0;
      if (!isMiddleClick && !isLeftClick) return;

      // Left-click pans in Hand mode OR on empty canvas/gutter (overlay clicks stop propagation
      // when Hand mode is off; middle-click always pans anywhere over the viewport).
      if (isLeftClick && !handModeRef.current) {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-stage-overlay]")) return;
      }

      e.preventDefault();
      panDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
      };
      setIsPanning(true);

      try {
        viewportRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic event errors
      }
    },
    [viewportRef]
  );

  const handleViewportPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const active = panDragRef.current;
      if (!active || active.pointerId !== e.pointerId) return;

      const dx = e.clientX - active.startClientX;
      const dy = e.clientY - active.startClientY;
      const { viewportWidth, viewportHeight } = getBoundsSize();
      const clamped = clampPreviewPan({
        panX: active.startPanX + dx,
        panY: active.startPanY + dy,
        zoom: zoomRef.current,
        stageWidth: stageSizeRef.current.width,
        stageHeight: stageSizeRef.current.height,
        viewportWidth,
        viewportHeight,
      });

      if (clamped.x !== panRef.current.x || clamped.y !== panRef.current.y) {
        panRef.current = clamped;
        setPan(clamped);
      }
    },
    [getBoundsSize]
  );

  const handleViewportDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!handModeRef.current && target?.closest?.("[data-stage-overlay]")) return;
      if (
        zoomRef.current !== PREVIEW_ZOOM_DEFAULT ||
        panRef.current.x !== 0 ||
        panRef.current.y !== 0
      ) {
        resetZoom();
      }
    },
    [resetZoom]
  );

  const handleViewportAuxClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 1 && canPanAtZoom(zoomRef.current)) {
      e.preventDefault();
    }
  }, []);

  const canPan = canPanAtZoom(zoom);
  const isHandPanActive = canPan && handMode;
  const isZoomModified = zoom !== PREVIEW_ZOOM_DEFAULT || pan.x !== 0 || pan.y !== 0;

  return {
    zoom,
    pan,
    handMode: isHandPanActive,
    canPan,
    isPanning,
    isZoomModified,
    zoomIn,
    zoomOut,
    setZoomPreset: setZoomCentered,
    resetZoom,
    toggleHandMode,
    handleViewportPointerDown,
    handleViewportPointerMove,
    handleViewportPointerUp: finishPanDrag,
    handleViewportDoubleClick,
    handleViewportAuxClick,
  };
}
