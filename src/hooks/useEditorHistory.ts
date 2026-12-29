import { useCallback, useRef, useState } from "react";
import type {
  ExportConfig,
  LyricCue,
  MediaAsset,
} from "../shared/types";
import {
  ASPECT_RATIOS,
  type AspectViewSnapshot,
  type AspectViewsSnapshotMap,
} from "../shared/aspectViews";
import {
  canRedo,
  canUndo,
  createHistoryState,
  DEFAULT_HISTORY_MAX_DEPTH,
  pushHistory,
  redoHistory,
  replacePresentHistory,
  resetHistory,
  undoHistory,
  type HistoryState,
} from "../shared/history";

export type { AspectViewSnapshot, AspectViewsSnapshotMap };

export interface EditorSnapshot {
  audioAsset: MediaAsset | null;
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  exportConfig: ExportConfig;
  views: AspectViewsSnapshotMap;
}

export interface CommitOptions {
  coalesceKey?: string;
  coalesceWindowMs?: number;
}

function shallowOrJsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function areAspectViewsEqual(a: AspectViewSnapshot, b: AspectViewSnapshot): boolean {
  if (Object.is(a, b)) return true;
  return (
    a.customized === b.customized &&
    a.bgAsset?.id === b.bgAsset?.id &&
    a.logoAsset?.id === b.logoAsset?.id &&
    shallowOrJsonEqual(a.background, b.background) &&
    shallowOrJsonEqual(a.logo, b.logo) &&
    shallowOrJsonEqual(a.style, b.style) &&
    shallowOrJsonEqual(a.visualizer, b.visualizer)
  );
}

export function areEditorSnapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  if (Object.is(a, b)) return true;
  if (
    a.audioAsset?.id !== b.audioAsset?.id ||
    a.pastedLyrics !== b.pastedLyrics ||
    a.languageCode !== b.languageCode ||
    a.customLanguage !== b.customLanguage ||
    !shallowOrJsonEqual(a.cues, b.cues) ||
    !shallowOrJsonEqual(a.exportConfig, b.exportConfig)
  ) {
    return false;
  }
  return ASPECT_RATIOS.every((ratio) => areAspectViewsEqual(a.views[ratio], b.views[ratio]));
}

export function useEditorHistory(initialSnapshot: EditorSnapshot) {
  const [history, setHistory] = useState<HistoryState<EditorSnapshot>>(() =>
    createHistoryState(initialSnapshot)
  );
  const txStartRef = useRef<EditorSnapshot | null>(null);

  const commit = useCallback(
    (
      updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot),
      options?: CommitOptions
    ) => {
      setHistory((prev) => {
        const next = typeof updater === "function" ? updater(prev.present) : updater;
        if (txStartRef.current !== null) {
          return replacePresentHistory(prev, next);
        }
        return pushHistory(prev, next, {
          coalesceKey: options?.coalesceKey,
          coalesceWindowMs: options?.coalesceWindowMs,
          maxDepth: DEFAULT_HISTORY_MAX_DEPTH,
          isEqual: areEditorSnapshotsEqual,
        });
      });
    },
    []
  );

  const beginTransaction = useCallback(() => {
    setHistory((prev) => {
      if (txStartRef.current === null) {
        txStartRef.current = prev.present;
      }
      return prev;
    });
  }, []);

  const endTransaction = useCallback(() => {
    setHistory((prev) => {
      const startSnap = txStartRef.current;
      txStartRef.current = null;
      if (!startSnap || areEditorSnapshotsEqual(startSnap, prev.present)) {
        return prev;
      }
      const nextPast =
        prev.past.length >= DEFAULT_HISTORY_MAX_DEPTH
          ? [...prev.past.slice(prev.past.length - DEFAULT_HISTORY_MAX_DEPTH + 1), startSnap]
          : [...prev.past, startSnap];
      return {
        past: nextPast,
        present: prev.present,
        future: [],
        lastCoalesceKey: null,
        lastCommitAt: 0,
      };
    });
  }, []);

  const undo = useCallback(() => {
    txStartRef.current = null;
    setHistory((prev) => undoHistory(prev));
  }, []);

  const redo = useCallback(() => {
    txStartRef.current = null;
    setHistory((prev) => redoHistory(prev));
  }, []);

  const reset = useCallback(
    (updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)) => {
      txStartRef.current = null;
      setHistory((prev) => {
        const next = typeof updater === "function" ? updater(prev.present) : updater;
        return resetHistory(next);
      });
    },
    []
  );

  const replacePresent = useCallback(
    (updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)) => {
      setHistory((prev) => {
        const next = typeof updater === "function" ? updater(prev.present) : updater;
        return replacePresentHistory(prev, next);
      });
    },
    []
  );

  return {
    present: history.present,
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    undoCount: history.past.length,
    redoCount: history.future.length,
    commit,
    undo,
    redo,
    reset,
    replacePresent,
    beginTransaction,
    endTransaction,
  };
}
