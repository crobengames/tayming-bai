import { describe, expect, it } from "vitest";
import { formatTimestamp } from "../subtitles";
import { resolveTimestampArrowStepSec, stepTimestampSec } from "../timestampStep";

describe("timestampStep", () => {
  it("resolves default, Shift, and Alt arrow step magnitudes", () => {
    expect(resolveTimestampArrowStepSec({ key: "ArrowUp" })).toBe(0.1);
    expect(resolveTimestampArrowStepSec({ key: "ArrowDown" })).toBe(-0.1);
    expect(resolveTimestampArrowStepSec({ key: "ArrowUp", shiftKey: true })).toBe(1.0);
    expect(resolveTimestampArrowStepSec({ key: "ArrowDown", shiftKey: true })).toBe(-1.0);
    expect(resolveTimestampArrowStepSec({ key: "ArrowUp", altKey: true })).toBe(0.05);
    expect(resolveTimestampArrowStepSec({ key: "ArrowDown", altKey: true })).toBe(-0.05);
    expect(resolveTimestampArrowStepSec({ key: "Enter" })).toBeNull();
  });

  it("clamps stepped timestamps cleanly and rounds to 3 decimals", () => {
    expect(stepTimestampSec(0.05, -0.1, 0)).toBe(0);
    expect(stepTimestampSec(1.2, 0.1, 0)).toBe(1.3);
    expect(stepTimestampSec(9.95, 0.1, 0, 10)).toBe(10);
    // Avoid IEEE-754 centisecond floor jitter (12.1 -> "00:12.10", never "00:12.09")
    expect(formatTimestamp(stepTimestampSec(12.0, 0.1, 0))).toBe("00:12.10");
  });
});
