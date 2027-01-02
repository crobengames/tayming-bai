import { useCallback, useEffect, useState } from "react";

export const SIDEBAR_LAYOUT_STORAGE_KEY = "tayming-bai:sidebar-layout:v1";

export const LEFT_SIDEBAR_MIN = 260;
export const LEFT_SIDEBAR_MAX = 420;
export const LEFT_SIDEBAR_DEFAULT = 296;

export const RIGHT_SIDEBAR_MIN = 320;
export const RIGHT_SIDEBAR_MAX = 480;
export const RIGHT_SIDEBAR_DEFAULT = 360;

export const LEFT_AUTO_COLLAPSE_WIDTH = 1200;
export const RIGHT_AUTO_COLLAPSE_WIDTH = 900;
export const MIN_CENTER_STUDIO_WIDTH = 540;

export interface SidebarLayoutState {
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
}

export const DEFAULT_SIDEBAR_LAYOUT: SidebarLayoutState = {
  leftOpen: true,
  rightOpen: true,
  leftWidth: LEFT_SIDEBAR_DEFAULT,
  rightWidth: RIGHT_SIDEBAR_DEFAULT,
};

export function clampSidebarWidth(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.round(Math.max(min, Math.min(max, value)));
}

/**
 * Pure responsive breakpoint evaluator.
 * Collapses Left first (<1200px or when combined docked sidebars would leave <540px center),
 * then Right (<900px or when Right alone would leave <540px center).
 */
export function computeResponsiveSidebarCollapse(params: {
  windowWidth: number;
  leftWidth: number;
  rightWidth: number;
  userLeftOpen: boolean;
  userRightOpen: boolean;
}): { leftAutoCollapsed: boolean; rightAutoCollapsed: boolean } {
  const { windowWidth, leftWidth, rightWidth, userLeftOpen, userRightOpen } = params;
  const safeW = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 1440;

  const leftAutoCollapsed =
    safeW < LEFT_AUTO_COLLAPSE_WIDTH ||
    (userLeftOpen &&
      userRightOpen &&
      safeW - leftWidth - rightWidth < MIN_CENTER_STUDIO_WIDTH) ||
    (userLeftOpen && !userRightOpen && safeW - leftWidth < MIN_CENTER_STUDIO_WIDTH);

  const rightAutoCollapsed =
    safeW < RIGHT_AUTO_COLLAPSE_WIDTH ||
    (userRightOpen && safeW - rightWidth < MIN_CENTER_STUDIO_WIDTH);

  return { leftAutoCollapsed, rightAutoCollapsed };
}

export function loadSidebarLayout(): SidebarLayoutState {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<SidebarLayoutState>;
    return {
      leftOpen: typeof parsed.leftOpen === "boolean" ? parsed.leftOpen : true,
      rightOpen: typeof parsed.rightOpen === "boolean" ? parsed.rightOpen : true,
      leftWidth: clampSidebarWidth(
        Number(parsed.leftWidth),
        LEFT_SIDEBAR_MIN,
        LEFT_SIDEBAR_MAX,
        LEFT_SIDEBAR_DEFAULT
      ),
      rightWidth: clampSidebarWidth(
        Number(parsed.rightWidth),
        RIGHT_SIDEBAR_MIN,
        RIGHT_SIDEBAR_MAX,
        RIGHT_SIDEBAR_DEFAULT
      ),
    };
  } catch {
    return DEFAULT_SIDEBAR_LAYOUT;
  }
}

function saveSidebarLayout(state: SidebarLayoutState): void {
  try {
    window.localStorage.setItem(SIDEBAR_LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function readWindowWidth(): number {
  return typeof window !== "undefined" ? window.innerWidth : 1440;
}

export function useSidebarLayout() {
  const [layout, setLayout] = useState<SidebarLayoutState>(() => loadSidebarLayout());
  const [windowWidth, setWindowWidth] = useState<number>(() => readWindowWidth());
  const [activeOverlay, setActiveOverlay] = useState<"left" | "right" | null>(null);
  const [resizingSide, setResizingSide] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    saveSidebarLayout(layout);
  }, [layout]);

  useEffect(() => {
    const onResize = () => {
      setWindowWidth(readWindowWidth());
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const { leftAutoCollapsed, rightAutoCollapsed } = computeResponsiveSidebarCollapse({
    windowWidth,
    leftWidth: layout.leftWidth,
    rightWidth: layout.rightWidth,
    userLeftOpen: layout.leftOpen,
    userRightOpen: layout.rightOpen,
  });

  // Clear transient overlay flag automatically when the browser widens past that sidebar's threshold
  useEffect(() => {
    if (activeOverlay === "left" && !leftAutoCollapsed) {
      setActiveOverlay(null);
    } else if (activeOverlay === "right" && !rightAutoCollapsed) {
      setActiveOverlay(null);
    }
  }, [activeOverlay, leftAutoCollapsed, rightAutoCollapsed]);

  // Escape key auto-hides open overlay drawers (without stealing Escape from open modal dialogs)
  useEffect(() => {
    if (!activeOverlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="dialog"]')) return;
      setActiveOverlay(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeOverlay]);

  const leftOpen = leftAutoCollapsed ? activeOverlay === "left" : layout.leftOpen;
  const rightOpen = rightAutoCollapsed ? activeOverlay === "right" : layout.rightOpen;
  const leftIsOverlay = leftAutoCollapsed;
  const rightIsOverlay = rightAutoCollapsed;

  // Clamp overlay drawer widths on very small viewports so they never overflow off-screen
  const effectiveLeftWidth = leftIsOverlay
    ? Math.min(layout.leftWidth, Math.max(240, windowWidth - 40))
    : layout.leftWidth;
  const effectiveRightWidth = rightIsOverlay
    ? Math.min(layout.rightWidth, Math.max(260, windowWidth - 40))
    : layout.rightWidth;

  const toggleLeft = useCallback(() => {
    if (leftAutoCollapsed) {
      setActiveOverlay((prev) => (prev === "left" ? null : "left"));
      return;
    }
    setLayout((prev) => ({ ...prev, leftOpen: !prev.leftOpen }));
  }, [leftAutoCollapsed]);

  const toggleRight = useCallback(() => {
    if (rightAutoCollapsed) {
      setActiveOverlay((prev) => (prev === "right" ? null : "right"));
      return;
    }
    setLayout((prev) => ({ ...prev, rightOpen: !prev.rightOpen }));
  }, [rightAutoCollapsed]);

  const openLeft = useCallback(() => {
    if (leftAutoCollapsed) {
      setActiveOverlay("left");
      return;
    }
    setLayout((prev) => (prev.leftOpen ? prev : { ...prev, leftOpen: true }));
  }, [leftAutoCollapsed]);

  const openRight = useCallback(() => {
    if (rightAutoCollapsed) {
      setActiveOverlay("right");
      return;
    }
    setLayout((prev) => (prev.rightOpen ? prev : { ...prev, rightOpen: true }));
  }, [rightAutoCollapsed]);

  const closeOverlays = useCallback(() => {
    setActiveOverlay(null);
  }, []);

  const resetLeftWidth = useCallback(() => {
    setLayout((prev) => ({ ...prev, leftWidth: LEFT_SIDEBAR_DEFAULT }));
  }, []);

  const resetRightWidth = useCallback(() => {
    setLayout((prev) => ({ ...prev, rightWidth: RIGHT_SIDEBAR_DEFAULT }));
  }, []);

  const startResize = useCallback(
    (side: "left" | "right", startClientX: number, initialWidth: number) => {
      setResizingSide(side);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const handlePointerMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startClientX;
        if (side === "left") {
          const next = clampSidebarWidth(
            initialWidth + dx,
            LEFT_SIDEBAR_MIN,
            LEFT_SIDEBAR_MAX,
            LEFT_SIDEBAR_DEFAULT
          );
          setLayout((prev) => (prev.leftWidth === next ? prev : { ...prev, leftWidth: next }));
        } else {
          const next = clampSidebarWidth(
            initialWidth - dx,
            RIGHT_SIDEBAR_MIN,
            RIGHT_SIDEBAR_MAX,
            RIGHT_SIDEBAR_DEFAULT
          );
          setLayout((prev) => (prev.rightWidth === next ? prev : { ...prev, rightWidth: next }));
        }
      };

      const finish = () => {
        setResizingSide(null);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
      };

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    []
  );

  const handleLeftSplitterPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startResize("left", e.clientX, layout.leftWidth);
    },
    [layout.leftWidth, startResize]
  );

  const handleRightSplitterPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startResize("right", e.clientX, layout.rightWidth);
    },
    [layout.rightWidth, startResize]
  );

  return {
    leftOpen,
    rightOpen,
    leftIsOverlay,
    rightIsOverlay,
    hasOpenOverlay: (leftIsOverlay && leftOpen) || (rightIsOverlay && rightOpen),
    leftWidth: effectiveLeftWidth,
    rightWidth: effectiveRightWidth,
    resizingSide,
    toggleLeft,
    toggleRight,
    openLeft,
    openRight,
    closeOverlays,
    resetLeftWidth,
    resetRightWidth,
    handleLeftSplitterPointerDown,
    handleRightSplitterPointerDown,
  };
}
