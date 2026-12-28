import { describe, expect, it } from "vitest";
import {
  clampSliderValue,
  formatSliderDisplayValue,
  nudgeSliderValue,
  parseSliderDisplayText,
} from "../sliderMath.js";

describe("sliderMath", () => {
  it("formats model values cleanly into display strings without -0", () => {
    expect(formatSliderDisplayValue(0.45, 100, 0)).toBe("45");
    expect(formatSliderDisplayValue(-0.25, 100, 0)).toBe("-25");
    expect(formatSliderDisplayValue(-0.0001, 100, 0)).toBe("0");
    expect(formatSliderDisplayValue(2.5, 1, 1)).toBe("2.5");
    expect(formatSliderDisplayValue(280, 1, 0)).toBe("280");
  });

  it("parses valid numbers and returns null for intermediate typing states", () => {
    expect(parseSliderDisplayText("", 100)).toBeNull();
    expect(parseSliderDisplayText("-", 100)).toBeNull();
    expect(parseSliderDisplayText(".", 1)).toBeNull();
    expect(parseSliderDisplayText("-.", 1)).toBeNull();
    expect(parseSliderDisplayText("abc", 1)).toBeNull();
    expect(parseSliderDisplayText("33", 100)).toBeCloseTo(0.33, 6);
    expect(parseSliderDisplayText("-42", 100)).toBeCloseTo(-0.42, 6);
    expect(parseSliderDisplayText("1.25", 1)).toBeCloseTo(1.25, 6);
  });

  it("clamps strictly to min/max while preserving fine typed precision", () => {
    const pctBounds = { min: -0.5, max: 1.5, displayScale: 100, decimals: 0 };
    expect(clampSliderValue(0.33, pctBounds)).toBe(0.33);
    expect(clampSliderValue(-2, pctBounds)).toBe(-0.5);
    expect(clampSliderValue(3, pctBounds)).toBe(1.5);

    const strokeBounds = { min: 0, max: 8, displayScale: 1, decimals: 2 };
    expect(clampSliderValue(1.25, strokeBounds)).toBe(1.25);
    expect(clampSliderValue(12, strokeBounds)).toBe(8);
  });

  it("nudges values in display units with clamping", () => {
    const bounds = { min: 0.25, max: 5, displayScale: 100, decimals: 0 };
    expect(nudgeSliderValue(1, 1, bounds)).toBe(1.01);
    expect(nudgeSliderValue(1, 10, bounds)).toBe(1.1);
    expect(nudgeSliderValue(0.28, -10, bounds)).toBe(0.25);
    expect(nudgeSliderValue(4.95, 10, bounds)).toBe(5);
  });
});
