import { describe, expect, it } from "vitest";
import {
  buildModelFallbackChain,
  createIncrementalCueCounter,
  groupWordsIntoCues,
  parseCuesFromJsonText,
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

  it("resolves per-model attempt timeout (60s/120s standard, 90s/150s word-level karaoke)", () => {
    expect(resolveAttemptTimeoutMs("fast")).toBe(60_000);
    expect(resolveAttemptTimeoutMs("balanced")).toBe(60_000);
    expect(resolveAttemptTimeoutMs("accurate")).toBe(120_000);
    expect(resolveAttemptTimeoutMs("fast", true)).toBe(90_000);
    expect(resolveAttemptTimeoutMs("accurate", true)).toBe(150_000);
  });

  it("counts completed cue objects accurately from partial streamed JSON even with compact word timings", () => {
    const partial = `{"cues":[{"startSec":1.2,"endSec":3.4,"text":"Line 1","words":[{"t":"Line","s":1.2,"e":2.1},{"t":"1","s":2.1,"e":3.4}]},{"startSec":3.5,"endSec":6.1,"text":"Line 2"},{"startSec":6.5,"endS`;
    const counter = createIncrementalCueCounter();
    expect(counter("{")).toBe(0);
    // Stream in chunks including splitting across "endSec" boundary
    const mid = partial.indexOf('"endSec":6.1') + 4;
    expect(counter(partial.slice(0, mid))).toBe(1);
    expect(counter(partial)).toBe(2);
    expect(createIncrementalCueCounter()("{")).toBe(0);
  });

  it("parses compact {t, s, e} word timings from Gemini JSON and preserves word_info in groupWordsIntoCues", () => {
    const json = JSON.stringify({
      cues: [
        {
          startSec: 2.0,
          endSec: 4.5,
          text: "Ikaw gihapon",
          words: [
            { t: "Ikaw", s: 2.0, e: 3.0 },
            { t: "gihapon", s: 3.1, e: 4.5 },
          ],
        },
      ],
    });
    const parsed = parseCuesFromJsonText(json, 30);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].words).toEqual([
      { text: "Ikaw", startSec: 2.0, endSec: 3.0 },
      { text: "gihapon", startSec: 3.1, endSec: 4.5 },
    ]);

    const grouped = groupWordsIntoCues(
      [
        { text: "Maayong", startSec: 1.0, endSec: 1.6 },
        { text: "buntag", startSec: 1.65, endSec: 2.3 },
      ],
      30
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0].text).toBe("Maayong buntag");
    expect(grouped[0].words).toHaveLength(2);
    expect(grouped[0].words?.[1]).toMatchObject({ text: "buntag", startSec: 1.65, endSec: 2.3 });
  });
});
