import { useCallback, useEffect, useState } from "react";

export const SIDEBAR_LAYOUT_STORAGE_KEY = "tayming-bai:sidebar-layout:v1";

export const LEFT_SIDEBAR_MIN = 260;
export const LEFT_SIDEBAR_MAX = 420;
export const LEFT_SIDEBAR_DEFAULT = 296;

export const RIGHT_SIDEBAR_MIN = 320;
export const RIGHT_SIDEBAR_MAX = 480;
export const RIGHT_SIDEBAR_DEFAULT = 360;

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

export function useSidebarLayout() {
  const [layout, setLayout] = useState<SidebarLayoutState>(() => loadSidebarLayout());
  const [resizingSide, setResizingSide] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    saveSidebarLayout(layout);
  }, [layout]);

  const toggleLeft = useCallback(() => {
    setLayout((prev) => ({ ...prev, leftOpen: !prev.leftOpen }));
  }, []);

  const toggleRight = useCallback(() => {
    setLayout((prev) => ({ ...prev, rightOpen: !prev.rightOpen }));
  }, []);

  const openLeft = useCallback(() => {
    setLayout((prev) => (prev.leftOpen ? prev : { ...prev, leftOpen: true }));
  }, []);

  const openRight = useCallback(() => {
    setLayout((prev) => (prev.rightOpen ? prev : { ...prev, rightOpen: true }));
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
    leftOpen: layout.leftOpen,
    rightOpen: layout.rightOpen,
    leftWidth: layout.leftWidth,
    rightWidth: layout.rightWidth,
    resizingSide,
    toggleLeft,
    toggleRight,
    openLeft,
    openRight,
    resetLeftWidth,
    resetRightWidth,
    handleLeftSplitterPointerDown,
    handleRightSplitterPointerDown,
  };
}
