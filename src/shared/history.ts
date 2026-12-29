export const DEFAULT_HISTORY_MAX_DEPTH = 100;
export const DEFAULT_COALESCE_WINDOW_MS = 600;

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastCoalesceKey: string | null;
  lastCommitAt: number;
  /** Snapshot captured at beginHistoryTransaction; kept in pure state for React StrictMode safety. */
  transactionStart: T | null;
}

export interface PushHistoryOptions<T> {
  coalesceKey?: string;
  coalesceWindowMs?: number;
  now?: number;
  maxDepth?: number;
  isEqual?: (a: T, b: T) => boolean;
}

export interface EndTransactionOptions<T> {
  maxDepth?: number;
  isEqual?: (a: T, b: T) => boolean;
}

function appendToPast<T>(past: T[], item: T, maxDepth: number): T[] {
  const safeMax = Math.max(1, maxDepth);
  return past.length >= safeMax
    ? [...past.slice(past.length - safeMax + 1), item]
    : [...past, item];
}

export function createHistoryState<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    lastCoalesceKey: null,
    lastCommitAt: 0,
    transactionStart: null,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return (
    state.past.length > 0 ||
    (state.transactionStart !== null && !Object.is(state.transactionStart, state.present))
  );
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

export function beginHistoryTransaction<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.transactionStart !== null) {
    return state;
  }
  return {
    ...state,
    transactionStart: state.present,
  };
}

export function endHistoryTransaction<T>(
  state: HistoryState<T>,
  options: EndTransactionOptions<T> = {}
): HistoryState<T> {
  const startSnap = state.transactionStart;
  if (startSnap === null) {
    return state;
  }
  const isEqual = options.isEqual ?? Object.is;
  if (isEqual(startSnap, state.present)) {
    return {
      ...state,
      transactionStart: null,
    };
  }
  const maxDepth = Math.max(1, options.maxDepth ?? DEFAULT_HISTORY_MAX_DEPTH);
  return {
    past: appendToPast(state.past, startSnap, maxDepth),
    present: state.present,
    future: [],
    lastCoalesceKey: null,
    lastCommitAt: 0,
    transactionStart: null,
  };
}

export function pushHistory<T>(
  state: HistoryState<T>,
  next: T,
  options: PushHistoryOptions<T> = {}
): HistoryState<T> {
  if (state.transactionStart !== null) {
    return replacePresentHistory(state, next);
  }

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
        transactionStart: null,
      };
    }
    return {
      past: state.past,
      present: next,
      future: [],
      lastCoalesceKey: coalesceKey,
      lastCommitAt: now,
      transactionStart: null,
    };
  }

  return {
    past: appendToPast(state.past, state.present, maxDepth),
    present: next,
    future: [],
    lastCoalesceKey: coalesceKey,
    lastCommitAt: coalesceKey !== null ? now : 0,
    transactionStart: null,
  };
}

export function undoHistory<T>(
  state: HistoryState<T>,
  isEqual: (a: T, b: T) => boolean = Object.is
): HistoryState<T> {
  // If an in-flight transaction has modified present, undo reverts cleanly to transactionStart first
  if (state.transactionStart !== null && !isEqual(state.transactionStart, state.present)) {
    return {
      past: state.past,
      present: state.transactionStart,
      future: [state.present, ...state.future],
      lastCoalesceKey: null,
      lastCommitAt: 0,
      transactionStart: null,
    };
  }
  if (state.past.length === 0) {
    return state.transactionStart !== null ? { ...state, transactionStart: null } : state;
  }
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    lastCoalesceKey: null,
    lastCommitAt: 0,
    transactionStart: null,
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) {
    return state.transactionStart !== null ? { ...state, transactionStart: null } : state;
  }
  const [next, ...restFuture] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: restFuture,
    lastCoalesceKey: null,
    lastCommitAt: 0,
    transactionStart: null,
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
