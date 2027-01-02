import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "tayming-bai:timeline-dock:v1";

export const TIMELINE_DEFAULT_HEIGHT = 206;
export const TIMELINE_MIN_HEIGHT = 152;
export const TIMELINE_COLLAPSED_HEIGHT = 34;

function getMaxTimelineHeight(): number {
  if (typeof window === "undefined") return 360;
  return Math.max(240, Math.round(window.innerHeight * 0.45));
}

function clampHeight(h: number): number {
  return Math.round(Math.max(TIMELINE_MIN_HEIGHT, Math.min(getMaxTimelineHeight(), h)));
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
 * Manages the drag-resizable bottom NLE timeline dock height and collapsed state
 * inside the center column, persisted across sessions in localStorage.
 */
export function useTimelineHeight() {
  const initial = loadInitialDockState();
  const [height, setHeight] = useState<number>(initial.height);
  const [collapsed, setCollapsed] = useState<boolean>(initial.collapsed);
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
      setHeight((prev) => clampHeight(prev));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => !prev);
  }, []);

  const resetHeight = useCallback(() => {
    setCollapsed(false);
    setHeight(TIMELINE_DEFAULT_HEIGHT);
  }, []);

  const handleSplitterPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = heightRef.current;
    setIsResizing(true);
    setCollapsed(false);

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
  }, []);

  return {
    height,
    collapsed,
    isResizing,
    toggleCollapsed,
    resetHeight,
    handleSplitterPointerDown,
  };
}
