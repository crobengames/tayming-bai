import { describe, expect, it } from "vitest";
import {
  buildModelFallbackChain,
  countCompletedCueObjects,
  resolveAttemptTimeoutMs,
  resolveThinkingLevel,
} from "../geminiService.js";

describe("geminiService fallback & speed helpers", () => {
  it("builds default fallback chain gemini-helium -> gemini-4-hydrogen -> gemini-3.5-flash-lite", () => {
    expect(buildModelFallbackChain("gemini-helium", true, true)).toEqual([
      "gemini-helium",
      "gemini-4-hydrogen",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("prepends custom primary model without duplicating chain entries", () => {
    expect(buildModelFallbackChain("gemini-4-neon", true, false)).toEqual([
      "gemini-4-neon",
      "gemini-helium",
      "gemini-4-hydrogen",
      "gemini-3.5-flash-lite",
    ]);
    expect(buildModelFallbackChain("gemini-4-hydrogen", true, true)).toEqual([
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("returns only primary model when fallback is disabled", () => {
    expect(buildModelFallbackChain("gemini-helium", false, true)).toEqual(["gemini-helium"]);
  });

  it("replaces gemini-transcribe-1 with gemini-helium in pasted-lyrics align mode", () => {
    expect(buildModelFallbackChain("gemini-transcribe-1", true, true)).toEqual([
      "gemini-helium",
      "gemini-4-hydrogen",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("resolves thinking_level appropriately per model and speed preset", () => {
    expect(resolveThinkingLevel("gemini-helium", "fast")).toBe("low");
    expect(resolveThinkingLevel("gemini-4-hydrogen", "fast")).toBe("low");
    expect(resolveThinkingLevel("gemini-3.5-flash-lite", "fast")).toBe("minimal");

    expect(resolveThinkingLevel("gemini-helium", "balanced")).toBe("medium");
    expect(resolveThinkingLevel("gemini-3.5-flash-lite", "balanced")).toBe("low");

    expect(resolveThinkingLevel("gemini-helium", "accurate")).toBe("high");
    expect(resolveThinkingLevel("gemini-3.5-flash-lite", "accurate")).toBe("high");
  });

  it("resolves per-model attempt timeout (60s fast/balanced, 120s accurate)", () => {
    expect(resolveAttemptTimeoutMs("fast")).toBe(60_000);
    expect(resolveAttemptTimeoutMs("balanced")).toBe(60_000);
    expect(resolveAttemptTimeoutMs("accurate")).toBe(120_000);
  });

  it("counts completed cue objects accurately from partial streamed JSON", () => {
    const partial = `{"cues":[{"startSec":1.2,"endSec":3.4,"text":"Line 1"},{"startSec":3.5,"endSec":6.1,"text":"Line 2"},{"startSec":6.5,"endS`;
    expect(countCompletedCueObjects(partial)).toBe(2);
    expect(countCompletedCueObjects("{")).toBe(0);
  });
});
