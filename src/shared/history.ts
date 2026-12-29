export const DEFAULT_HISTORY_MAX_DEPTH = 100;
export const DEFAULT_COALESCE_WINDOW_MS = 600;

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastCoalesceKey: string | null;
  lastCommitAt: number;
}

export interface PushHistoryOptions<T> {
  coalesceKey?: string;
  coalesceWindowMs?: number;
  now?: number;
  maxDepth?: number;
  isEqual?: (a: T, b: T) => boolean;
}

export function createHistoryState<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

export function pushHistory<T>(
  state: HistoryState<T>,
  next: T,
  options: PushHistoryOptions<T> = {}
): HistoryState<T> {
  const isEqual = options.isEqual ?? Object.is;
  if (isEqual(state.present, next)) {
    return state;
  }

  const maxDepth = Math.max(1, options.maxDepth ?? DEFAULT_HISTORY_MAX_DEPTH);
  const coalesceKey = options.coalesceKey ?? null;
  const coalesceWindowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;
  const now = options.now ?? Date.now();

  if (
    coalesceKey !== null &&
    state.past.length > 0 &&
    state.lastCoalesceKey === coalesceKey &&
    now - state.lastCommitAt <= coalesceWindowMs
  ) {
    const preCoalesce = state.past[state.past.length - 1];
    if (isEqual(preCoalesce, next)) {
      return {
        past: state.past.slice(0, -1),
        present: next,
        future: [],
        lastCoalesceKey: null,
        lastCommitAt: 0,
      };
    }
    return {
      past: state.past,
      present: next,
      future: [],
      lastCoalesceKey: coalesceKey,
      lastCommitAt: now,
    };
  }

  const nextPast =
    state.past.length >= maxDepth
      ? [...state.past.slice(state.past.length - maxDepth + 1), state.present]
      : [...state.past, state.present];

  return {
    past: nextPast,
    present: next,
    future: [],
    lastCoalesceKey: coalesceKey,
    lastCommitAt: coalesceKey !== null ? now : 0,
  };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const [next, ...restFuture] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: restFuture,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function replacePresentHistory<T>(state: HistoryState<T>, next: T): HistoryState<T> {
  return {
    ...state,
    present: next,
  };
}

export function resetHistory<T>(next: T): HistoryState<T> {
  return createHistoryState(next);
}
