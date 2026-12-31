import { useCallback, useState } from "react";
import type { ExportConfig, LyricCue, MediaAsset, TitleCardText } from "../shared/types";
import {
  ASPECT_RATIOS,
  type AspectViewSnapshot,
  type AspectViewsSnapshotMap,
} from "../shared/aspectViews";
import {
  beginHistoryTransaction,
  canRedo,
  canUndo,
  createHistoryState,
  DEFAULT_HISTORY_MAX_DEPTH,
  endHistoryTransaction,
  pushHistory,
  redoHistory,
  replacePresentHistory,
  resetHistory,
  undoHistory,
  type HistoryState,
} from "../shared/history";

export interface EditorSnapshot {
  audioAsset: MediaAsset | null;
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  titleCardText: TitleCardText;
  endCardText: TitleCardText;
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

export function areAspectViewsEqual(a: AspectViewSnapshot, b: AspectViewSnapshot): boolean {
  if (Object.is(a, b)) return true;
  return (
    a.customized === b.customized &&
    a.bgAsset?.id === b.bgAsset?.id &&
    a.logoAsset?.id === b.logoAsset?.id &&
    shallowOrJsonEqual(a.background, b.background) &&
    shallowOrJsonEqual(a.particles, b.particles) &&
    shallowOrJsonEqual(a.logo, b.logo) &&
    shallowOrJsonEqual(a.style, b.style) &&
    shallowOrJsonEqual(a.visualizer, b.visualizer) &&
    shallowOrJsonEqual(a.titleCard, b.titleCard) &&
    shallowOrJsonEqual(a.endCard, b.endCard) &&
    shallowOrJsonEqual(a.layerOrder, b.layerOrder)
  );
}

function areEditorSnapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  if (Object.is(a, b)) return true;
  if (
    a.audioAsset?.id !== b.audioAsset?.id ||
    a.pastedLyrics !== b.pastedLyrics ||
    a.languageCode !== b.languageCode ||
    a.customLanguage !== b.customLanguage ||
    !shallowOrJsonEqual(a.titleCardText, b.titleCardText) ||
    !shallowOrJsonEqual(a.endCardText, b.endCardText) ||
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

  const commit = useCallback(
    (
      updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot),
      options?: CommitOptions
    ) => {
      setHistory((prev) => {
        const next = typeof updater === "function" ? updater(prev.present) : updater;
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
    setHistory((prev) => beginHistoryTransaction(prev));
  }, []);

  const endTransaction = useCallback(() => {
    setHistory((prev) =>
      endHistoryTransaction(prev, {
        maxDepth: DEFAULT_HISTORY_MAX_DEPTH,
        isEqual: areEditorSnapshotsEqual,
      })
    );
  }, []);

  const undo = useCallback(() => {
    setHistory((prev) => undoHistory(prev, areEditorSnapshotsEqual));
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => redoHistory(prev));
  }, []);

  const reset = useCallback(
    (updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)) => {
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
    commit,
    undo,
    redo,
    reset,
    replacePresent,
    beginTransaction,
    endTransaction,
  };
}
