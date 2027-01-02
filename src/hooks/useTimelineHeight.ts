import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "tayming-bai:timeline-dock:v1";

export const TIMELINE_DEFAULT_HEIGHT = 206;
export const TIMELINE_MIN_HEIGHT = 152;
export const TIMELINE_COLLAPSED_HEIGHT = 34;
export const TIMELINE_AUTO_COLLAPSE_HEIGHT = 620;

function readWindowHeight(): number {
  return typeof window !== "undefined" ? window.innerHeight : 900;
}

function getMaxTimelineHeight(winH = readWindowHeight()): number {
  return Math.max(240, Math.round(winH * 0.45));
}

function clampHeight(h: number, winH = readWindowHeight()): number {
  return Math.round(Math.max(TIMELINE_MIN_HEIGHT, Math.min(getMaxTimelineHeight(winH), h)));
}

interface PersistedDockState {
  height: number;
  collapsed: boolean;
}

function loadInitialDockState(): PersistedDockState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedDockState>;
      const height =
        typeof parsed.height === "number" && Number.isFinite(parsed.height)
          ? clampHeight(parsed.height)
          : TIMELINE_DEFAULT_HEIGHT;
      return {
        height,
        collapsed: Boolean(parsed.collapsed),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { height: TIMELINE_DEFAULT_HEIGHT, collapsed: false };
}

/**
 * Manages the drag-resizable bottom NLE timeline dock height, collapsed state,
 * and responsive auto-collapse/overlay auto-hide on short windows (<620px height).
 */
export function useTimelineHeight() {
  const initial = loadInitialDockState();
  const [height, setHeight] = useState<number>(initial.height);
  const [collapsed, setCollapsed] = useState<boolean>(initial.collapsed);
  const [windowHeight, setWindowHeight] = useState<number>(() => readWindowHeight());
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const heightRef = useRef(height);
  heightRef.current = height;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ height, collapsed }));
    } catch {
      // Ignore storage errors
    }
  }, [height, collapsed]);

  useEffect(() => {
    const onResize = () => {
      const nextH = readWindowHeight();
      setWindowHeight(nextH);
      setHeight((prev) => clampHeight(prev, nextH));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isAutoCollapsed = windowHeight < TIMELINE_AUTO_COLLAPSE_HEIGHT;

  // Restore docked behavior automatically once the browser becomes tall enough again
  useEffect(() => {
    if (!isAutoCollapsed && overlayOpen) {
      setOverlayOpen(false);
    }
  }, [isAutoCollapsed, overlayOpen]);

  // Escape key auto-hides the bottom timeline overlay drawer
  useEffect(() => {
    if (!isAutoCollapsed || !overlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="dialog"]')) return;
      setOverlayOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAutoCollapsed, overlayOpen]);

  const isOverlayOpen = isAutoCollapsed && overlayOpen;
  const isTracksCollapsed = isAutoCollapsed ? !overlayOpen : collapsed;
  const overlayTracksHeight = Math.max(
    144,
    Math.min(height - TIMELINE_COLLAPSED_HEIGHT, Math.max(150, windowHeight - 130))
  );

  const toggleCollapsed = useCallback(() => {
    if (isAutoCollapsed) {
      setOverlayOpen((prev) => !prev);
      return;
    }
    setCollapsed((prev) => !prev);
  }, [isAutoCollapsed]);

  const closeOverlay = useCallback(() => {
    setOverlayOpen(false);
  }, []);

  const resetHeight = useCallback(() => {
    if (isAutoCollapsed) {
      setOverlayOpen(true);
      setHeight(TIMELINE_DEFAULT_HEIGHT);
      return;
    }
    setCollapsed(false);
    setHeight(TIMELINE_DEFAULT_HEIGHT);
  }, [isAutoCollapsed]);

  const handleSplitterPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = heightRef.current;
      setIsResizing(true);
      if (isAutoCollapsed) {
        setOverlayOpen(true);
      } else {
        setCollapsed(false);
      }

      const onMove = (ev: PointerEvent) => {
        const deltaY = startY - ev.clientY;
        setHeight(clampHeight(startHeight + deltaY));
      };

      const onUp = () => {
        setIsResizing(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [isAutoCollapsed]
  );

  return {
    height,
    collapsed: isTracksCollapsed,
    isAutoCollapsed,
    isOverlayOpen,
    overlayTracksHeight,
    isResizing,
    toggleCollapsed,
    closeOverlay,
    resetHeight,
    handleSplitterPointerDown,
  };
}
