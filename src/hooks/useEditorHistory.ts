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

/**
 * Zero-allocation recursive structural equality comparator for plain JSON-like editor configs.
 * Short-circuits on the first differing primitive instead of serializing full JSON strings.
 */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  let definedCountA = 0;
  for (const key in objA) {
    if (!Object.prototype.hasOwnProperty.call(objA, key)) continue;
    const valA = objA[key];
    if (valA === undefined) continue;
    definedCountA++;
    if (!deepEqual(valA, objB[key])) return false;
  }
  let definedCountB = 0;
  for (const key in objB) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) continue;
    if (objB[key] !== undefined) definedCountB++;
  }
  return definedCountA === definedCountB;
}

export function areAspectViewsEqual(a: AspectViewSnapshot, b: AspectViewSnapshot): boolean {
  if (Object.is(a, b)) return true;
  return (
    a.customized === b.customized &&
    a.bgAsset?.id === b.bgAsset?.id &&
    a.logoAsset?.id === b.logoAsset?.id &&
    deepEqual(a.background, b.background) &&
    deepEqual(a.particles, b.particles) &&
    deepEqual(a.logo, b.logo) &&
    deepEqual(a.style, b.style) &&
    deepEqual(a.visualizer, b.visualizer) &&
    deepEqual(a.titleCard, b.titleCard) &&
    deepEqual(a.endCard, b.endCard) &&
    deepEqual(a.layerOrder, b.layerOrder)
  );
}

function areEditorSnapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  if (Object.is(a, b)) return true;
  if (
    a.audioAsset?.id !== b.audioAsset?.id ||
    a.pastedLyrics !== b.pastedLyrics ||
    a.languageCode !== b.languageCode ||
    a.customLanguage !== b.customLanguage ||
    !deepEqual(a.titleCardText, b.titleCardText) ||
    !deepEqual(a.endCardText, b.endCardText) ||
    !deepEqual(a.cues, b.cues) ||
    !deepEqual(a.exportConfig, b.exportConfig)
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
