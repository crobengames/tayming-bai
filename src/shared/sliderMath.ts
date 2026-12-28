export interface SliderNumericBounds {
  min: number;
  max: number;
  displayScale?: number; // e.g. 100 for 0..1 -> 0..100%
  decimals?: number; // max decimal places in display value (default 0)
}

/**
 * Converts a stored model value to its formatted display string (e.g. 0.45 -> "45", 1.5 -> "1.5").
 */
export function formatSliderDisplayValue(
  value: number,
  displayScale = 1,
  decimals = 0
): string {
  const scaled = value * displayScale;
  if (!Number.isFinite(scaled)) return "0";
  const rounded = Number(scaled.toFixed(decimals));
  // Avoid displaying "-0"
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Parses a user-typed string in display units into a model value, or returns null
 * when the text is empty or an incomplete numeric prefix (such as "-" or ".").
 */
export function parseSliderDisplayText(
  text: string,
  displayScale = 1
): number | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed === "-" || trimmed === "+" || trimmed === "." || trimmed === "-.") {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return parsed / displayScale;
}

/**
 * Clamps a model value to [min, max] and rounds cleanly to avoid float noise.
 */
export function clampSliderValue(
  value: number,
  bounds: SliderNumericBounds
): number {
  const scale = bounds.displayScale ?? 1;
  const decimals = bounds.decimals ?? 0;
  const clamped = Math.max(bounds.min, Math.min(bounds.max, value));
  // Round at display precision converted back to model space
  const displayRounded = Number((clamped * scale).toFixed(decimals));
  const modelPrecision = Math.min(6, decimals + (scale >= 100 ? 4 : scale >= 10 ? 2 : 0));
  const normalized = Number((displayRounded / scale).toFixed(modelPrecision));
  return Object.is(normalized, -0) ? 0 : normalized;
}

/**
 * Nudges a model value by a delta expressed in display units (e.g., +1 or -10), clamped to [min, max].
 */
export function nudgeSliderValue(
  currentValue: number,
  displayDelta: number,
  bounds: SliderNumericBounds
): number {
  const scale = bounds.displayScale ?? 1;
  return clampSliderValue(currentValue + displayDelta / scale, bounds);
}
