import { round3 } from "./colorUtils.js";

export interface ArrowStepKeyEvent {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Resolves the timestamp step delta in seconds for ArrowUp / ArrowDown editing:
 * - Default: ±0.10s (100ms)
 * - Shift:   ±1.00s (1000ms)
 * - Alt:     ±0.05s (50ms)
 */
export function resolveTimestampArrowStepSec(e: ArrowStepKeyEvent): number | null {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return null;
  const dir = e.key === "ArrowUp" ? 1 : -1;
  const magnitude = e.shiftKey ? 1.0 : e.altKey ? 0.05 : 0.1;
  return dir * magnitude;
}

export function stepTimestampSec(
  currentSec: number,
  deltaSec: number,
  minSec = 0,
  maxSec = Number.POSITIVE_INFINITY
): number {
  const safeCurrent = Number.isFinite(currentSec) ? currentSec : 0;
  const clamped = Math.max(minSec, Math.min(maxSec, safeCurrent + deltaSec));
  return round3(clamped);
}
