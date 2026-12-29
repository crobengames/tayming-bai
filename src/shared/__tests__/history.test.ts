import { describe, expect, it } from "vitest";
import {
  beginHistoryTransaction,
  canRedo,
  canUndo,
  createHistoryState,
  endHistoryTransaction,
  pushHistory,
  redoHistory,
  replacePresentHistory,
  resetHistory,
  undoHistory,
} from "../history";

describe("history state manager", () => {
  it("pushes, undoes, redoes, and clears future on new edits", () => {
    let state = createHistoryState({ count: 0 });
    expect(canUndo(state)).toBe(false);
    expect(canRedo(state)).toBe(false);

    state = pushHistory(state, { count: 1 });
    state = pushHistory(state, { count: 2 });
    expect(state.present).toEqual({ count: 2 });
    expect(canUndo(state)).toBe(true);
    expect(canRedo(state)).toBe(false);

    state = undoHistory(state);
    expect(state.present).toEqual({ count: 1 });
    expect(canRedo(state)).toBe(true);

    state = undoHistory(state);
    expect(state.present).toEqual({ count: 0 });
    expect(canUndo(state)).toBe(false);

    // Extra undo on empty past is a safe no-op
    expect(undoHistory(state)).toBe(state);

    state = redoHistory(state);
    expect(state.present).toEqual({ count: 1 });

    // Branching with a new push clears redo future
    state = pushHistory(state, { count: 99 });
    expect(state.present).toEqual({ count: 99 });
    expect(canRedo(state)).toBe(false);
    expect(state.past).toEqual([{ count: 0 }, { count: 1 }]);
  });

  it("ignores identical no-op commits and enforces maxDepth", () => {
    const isEqual = (a: { v: number }, b: { v: number }) => a.v === b.v;
    let state = createHistoryState({ v: 0 });
    const unchanged = pushHistory(state, { v: 0 }, { isEqual });
    expect(unchanged).toBe(state);

    for (let i = 1; i <= 5; i++) {
      state = pushHistory(state, { v: i }, { maxDepth: 3, isEqual });
    }
    expect(state.present).toEqual({ v: 5 });
    expect(state.past).toEqual([{ v: 2 }, { v: 3 }, { v: 4 }]);
  });

  it("coalesces rapid edits with the same coalesceKey into a single undo step", () => {
    const isEqual = (a: { size: number }, b: { size: number }) => a.size === b.size;
    let state = createHistoryState({ size: 50 });

    state = pushHistory(state, { size: 52 }, { coalesceKey: "fontSize", now: 1000, isEqual });
    state = pushHistory(state, { size: 56 }, { coalesceKey: "fontSize", now: 1150, isEqual });
    state = pushHistory(state, { size: 64 }, { coalesceKey: "fontSize", now: 1300, isEqual });

    expect(state.present).toEqual({ size: 64 });
    expect(state.past).toEqual([{ size: 50 }]);

    // After coalescing window expires, a new undo entry is created
    state = pushHistory(state, { size: 70 }, { coalesceKey: "fontSize", now: 2500, isEqual });
    expect(state.past).toEqual([{ size: 50 }, { size: 64 }]);

    // Different coalesceKey also creates a new entry immediately
    state = pushHistory(state, { size: 72 }, { coalesceKey: "other", now: 2550, isEqual });
    expect(state.past).toEqual([{ size: 50 }, { size: 64 }, { size: 70 }]);
  });

  it("pops redundant undo entry when coalesced edits return to pre-edit value", () => {
    const isEqual = (a: { x: number }, b: { x: number }) => a.x === b.x;
    let state = createHistoryState({ x: 10 });

    state = pushHistory(state, { x: 20 }, { coalesceKey: "slider", now: 1000, isEqual });
    expect(state.past).toEqual([{ x: 10 }]);

    state = pushHistory(state, { x: 10 }, { coalesceKey: "slider", now: 1200, isEqual });
    expect(state.present).toEqual({ x: 10 });
    expect(state.past).toEqual([]);
  });

  it("supports replacePresentHistory without altering stacks and resetHistory to clear stacks", () => {
    let state = createHistoryState({ label: "a" });
    state = pushHistory(state, { label: "b" });
    state = undoHistory(state);

    const replaced = replacePresentHistory(state, { label: "a-synced" });
    expect(replaced.present).toEqual({ label: "a-synced" });
    expect(replaced.past).toEqual(state.past);
    expect(replaced.future).toEqual(state.future);

    const reset = resetHistory({ label: "fresh" });
    expect(reset.present).toEqual({ label: "fresh" });
    expect(canUndo(reset)).toBe(false);
    expect(canRedo(reset)).toBe(false);
  });

  it("groups drag transactions cleanly and stays pure under React StrictMode double-invocation", () => {
    const isEqual = (a: { x: number }, b: { x: number }) => a.x === b.x;
    let state = createHistoryState({ x: 10 });

    const begun1 = beginHistoryTransaction(state);
    const begun2 = beginHistoryTransaction(state);
    expect(begun1).toEqual(begun2);
    state = begun2;

    state = pushHistory(state, { x: 25 }, { isEqual });
    state = pushHistory(state, { x: 50 }, { isEqual });
    expect(state.present).toEqual({ x: 50 });
    expect(state.past).toEqual([]);

    const ended1 = endHistoryTransaction(state, { isEqual });
    const ended2 = endHistoryTransaction(state, { isEqual });
    expect(ended1).toEqual(ended2);
    state = ended2;

    expect(state.transactionStart).toBeNull();
    expect(state.present).toEqual({ x: 50 });
    expect(state.past).toEqual([{ x: 10 }]);

    state = undoHistory(state);
    expect(state.present).toEqual({ x: 10 });

    state = beginHistoryTransaction(state);
    state = pushHistory(state, { x: 40 }, { isEqual });
    state = pushHistory(state, { x: 10 }, { isEqual });
    state = endHistoryTransaction(state, { isEqual });
    expect(state.past).toEqual([]);
    expect(state.transactionStart).toBeNull();
  });

  it("reverts an in-flight uncommitted drag transaction cleanly on undoHistory", () => {
    const isEqual = (a: { x: number }, b: { x: number }) => a.x === b.x;
    let state = createHistoryState({ x: 10 });

    state = beginHistoryTransaction(state);
    state = pushHistory(state, { x: 75 }, { isEqual });
    expect(canUndo(state)).toBe(true);

    // Undo triggered before endHistoryTransaction restores pre-drag snapshot
    state = undoHistory(state, isEqual);
    expect(state.present).toEqual({ x: 10 });
    expect(state.transactionStart).toBeNull();
    expect(canRedo(state)).toBe(true);

    state = redoHistory(state);
    expect(state.present).toEqual({ x: 75 });
  });
});
