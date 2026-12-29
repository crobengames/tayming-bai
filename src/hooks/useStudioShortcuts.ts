import { useEffect, useRef } from "react";
import type { AspectRatio } from "../shared/types";
import { isRangeSliderElement, isTextInputElement } from "../utils/editorHelpers";

interface StudioShortcutsParams {
  modalsOpen: boolean;
  hasAudio: boolean;
  getCurrentTime: () => number;
  isMuted: boolean;
  onQuickSave: () => void;
  onSelectAspectRatio: (ratio: AspectRatio) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onAdjustVolume: (delta: number) => void;
}

/**
 * Registers global studio keyboard shortcuts ONCE on mount via a stable ref-backed listener,
 * avoiding window listener churn during 60fps playback.
 */
export function useStudioShortcuts(params: StudioShortcutsParams): void {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const p = paramsRef.current;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        p.onQuickSave();
        return;
      }

      if (p.modalsOpen) return;

      // Alt+1 / Alt+2 / Alt+3: switch aspect-ratio view (16:9 / 9:16 / 1:1)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.code === "Digit1") {
          e.preventDefault();
          p.onSelectAspectRatio("16:9");
          return;
        }
        if (e.code === "Digit2") {
          e.preventDefault();
          p.onSelectAspectRatio("9:16");
          return;
        }
        if (e.code === "Digit3") {
          e.preventDefault();
          p.onSelectAspectRatio("1:1");
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (isTextInputElement(target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            p.onRedo();
          } else {
            p.onUndo();
          }
          return;
        }
        if (key === "y" && !e.shiftKey) {
          e.preventDefault();
          p.onRedo();
          return;
        }
      }

      if (e.code === "Space") {
        if (!p.hasAudio) return;
        e.preventDefault();
        p.onTogglePlay();
        return;
      }

      if (isRangeSliderElement(target)) return;

      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (!p.hasAudio) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 3 : -3;
        p.onSeek(p.getCurrentTime() + delta);
        return;
      }

      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        p.onAdjustVolume(e.key === "ArrowUp" ? 0.05 : -0.05);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
