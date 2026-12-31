import { describe, expect, it } from "vitest";
import { DEFAULT_LYRICS_STYLE, normalizeLyricsStyleConfig, type LyricCue } from "../types";
import { syllabifyWord } from "../syllabifier";
import {
  VIDEOKE_LANE_GAP_MULT,
  VIDEOKE_LINE_HEIGHT_MULT,
  areCueWordsAligned,
  buildKaraokeCountdowns,
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  computeVideokeLaneYUnits,
  estimateWordTimings,
  evaluateCountdownAtTime,
  evaluateKaraokeCueAtTime,
  evaluateVideokeTracksAtTime,
} from "../karaoke";

describe("syllabifyWord", () => {
  it("syllabifies Cebuano and Tagalog words phonetically while preserving ng digraph and hiatus", () => {
    expect(syllabifyWord("higugma")).toEqual(["hi", "gug", "ma"]);
    expect(syllabifyWord("salamat")).toEqual(["sa", "la", "mat"]);
    expect(syllabifyWord("kaibigan")).toEqual(["ka", "i", "bi", "gan"]);
    expect(syllabifyWord("paalam")).toEqual(["pa", "a", "lam"]);
    expect(syllabifyWord("bangon")).toEqual(["ba", "ngon"]);
    expect(syllabifyWord("pag-ibig")).toEqual(["pag-", "i", "big"]);
    expect(syllabifyWord("kalibutan")).toEqual(["ka", "li", "bu", "tan"]);
  });

  it("handles English words, silent trailing e, punctuation, and emojis verbatim", () => {
    expect(syllabifyWord("love")).toEqual(["love"]);
    expect(syllabifyWord("shine")).toEqual(["shine"]);
    expect(syllabifyWord("little")).toEqual(["lit", "tle"]);
    expect(syllabifyWord("video")).toEqual(["vi", "de", "o"]);
    expect(syllabifyWord("forever,")).toEqual(["fo", "re", "ver,"]);
    expect(syllabifyWord("🎶higugma!")).toEqual(["🎶", "hi", "gug", "ma!"]);

    // Strict concatenation invariant across diverse inputs
    const samples = [
      "Higugmaon",
      "ma-ngi-ta",
      "don't",
      "wa'y",
      "(Chorus)",
      "\"Salamat!\"",
      "🔥🎉",
      "beautiful",
      "together",
    ];
    for (const w of samples) {
      expect(syllabifyWord(w).join("")).toBe(w);
    }
  });
});

describe("karaoke timing & evaluation", () => {
  it("keeps all karaoke defaults disabled off by default in DEFAULT_LYRICS_STYLE and normalizer", () => {
    expect(DEFAULT_LYRICS_STYLE.karaokeEnabled).toBe(false);
    expect(DEFAULT_LYRICS_STYLE.karaokeLeadInMs).toBe(0);
    expect(DEFAULT_LYRICS_STYLE.karaokeCountdownEnabled).toBe(false);
    expect(DEFAULT_LYRICS_STYLE.displayMode).toBe("three-line");

    const legacyNormalized = normalizeLyricsStyleConfig({ textColor: "#ffffff" });
    expect(legacyNormalized.karaokeEnabled).toBe(false);
    expect(legacyNormalized.karaokeMode).toBe("wipe");
    expect(legacyNormalized.karaokeUnit).toBe("syllable");
    expect(legacyNormalized.karaokeLeadInMs).toBe(0);
    expect(legacyNormalized.karaokeCountdownEnabled).toBe(false);
  });

  it("auto-estimates monotonic word timings with punctuation weighting", () => {
    const words = estimateWordTimings("Ikaw, ang akong kalibutan.", 10, 14);
    expect(words).toHaveLength(4);
    expect(words[0].startSec).toBeCloseTo(10, 2);
    expect(words[words.length - 1].endSec).toBeCloseTo(14, 2);
    for (let i = 1; i < words.length; i++) {
      expect(words[i].startSec).toBeGreaterThanOrEqual(words[i - 1].startSec);
    }
  });

  it("uses custom cue.words when aligned and falls back to auto-estimation when cue.text diverges", () => {
    const cueWithWords: LyricCue = {
      id: "c1",
      startSec: 2,
      endSec: 6,
      text: "Ikaw gihapon",
      words: [
        { text: "Ikaw", startSec: 2.0, endSec: 3.0 },
        { text: "gihapon", startSec: 3.2, endSec: 5.8 },
      ],
    };

    expect(areCueWordsAligned(cueWithWords.text, cueWithWords.words)).toBe(true);

    const wordLines = buildKaraokeLinesForCue({
      cue: cueWithWords,
      wrappedLines: ["Ikaw gihapon"],
      unit: "word",
    });
    expect(wordLines[0].tokens.map((t) => t.text).join("")).toBe("Ikaw gihapon");
    const nonWs = wordLines[0].tokens.filter((t) => !t.isWhitespace);
    expect(nonWs[0]).toMatchObject({ text: "Ikaw", startSec: 2, endSec: 3 });
    expect(nonWs[1]).toMatchObject({ text: "gihapon", startSec: 3.2, endSec: 5.8 });

    // Syllable mode subdivides "gihapon" within its exact [3.2, 5.8] window
    const sylLines = buildKaraokeLinesForCue({
      cue: cueWithWords,
      wrappedLines: ["Ikaw gihapon"],
      unit: "syllable",
    });
    expect(sylLines[0].tokens.map((t) => t.text).join("")).toBe("Ikaw gihapon");
    const gihaponSyls = sylLines[0].tokens.filter(
      (t) => !t.isWhitespace && t.startSec >= 3.19
    );
    expect(gihaponSyls.length).toBeGreaterThanOrEqual(3);
    expect(gihaponSyls[0].startSec).toBeCloseTo(3.2, 2);
    expect(gihaponSyls[gihaponSyls.length - 1].endSec).toBeCloseTo(5.8, 2);

    // Edited text diverges from stale words -> gracefully auto-estimates
    const editedCue: LyricCue = { ...cueWithWords, text: "Salamat kaayo bai" };
    expect(areCueWordsAligned(editedCue.text, editedCue.words)).toBe(false);
    const fallbackLines = buildKaraokeLinesForCue({
      cue: editedCue,
      wrappedLines: ["Salamat kaayo bai"],
      unit: "word",
    });
    expect(fallbackLines[0].tokens.map((t) => t.text).join("")).toBe("Salamat kaayo bai");
  });

  it("evaluates smooth wipe vs discrete step highlight and applies anticipation lead-in", () => {
    const cue: LyricCue = {
      id: "c2",
      startSec: 10,
      endSec: 12,
      text: "Hello world",
      words: [
        { text: "Hello", startSec: 10, endSec: 11 },
        { text: "world", startSec: 11, endSec: 12 },
      ],
    };

    const lines = buildKaraokeLinesForCue({
      cue,
      wrappedLines: ["Hello world"],
      unit: "word",
      leadInMs: 100, // shifts 0.1s earlier -> Hello is [9.9, 10.9], world is [10.9, 11.9]
    });

    // At 10.4s: halfway through "Hello" in wipe mode, fully lit in step mode
    const wipeAt104 = evaluateKaraokeCueAtTime(lines, 10.4, "wipe");
    expect(wipeAt104[0].tokens[0].progress).toBeCloseTo(0.5, 2);
    expect(wipeAt104[0].tokens[2].progress).toBe(0);

    const stepAt104 = evaluateKaraokeCueAtTime(lines, 10.4, "step");
    expect(stepAt104[0].tokens[0].progress).toBe(1);
    expect(stepAt104[0].tokens[2].progress).toBe(0);

    // At 9.95s (50ms BEFORE nominal cue start 10.0s), anticipation has already started coloring!
    const anticipation = evaluateKaraokeCueAtTime(lines, 9.95, "wipe");
    expect(anticipation[0].tokens[0].progress).toBeCloseTo(0.05, 2);

    // Negative leadInMs (-400 = +400ms later delay) delays the sweep cleanly when running too ahead
    const delayedLines = buildKaraokeLinesForCue({
      cue,
      wrappedLines: ["Hello world"],
      unit: "word",
      leadInMs: -400, // shifts 0.4s later -> Hello is [10.4, 11.4], world is [11.4, 12.4]
    });
    expect(evaluateKaraokeCueAtTime(delayedLines, 10.2, "wipe")[0].tokens[0].progress).toBe(0);
    expect(evaluateKaraokeCueAtTime(delayedLines, 10.9, "wipe")[0].tokens[0].progress).toBeCloseTo(
      0.5,
      2
    );
  });

  it("honors Gemini word timestamps even when punctuation is omitted or hyphenated words are split", () => {
    const punctuatedCue: LyricCue = {
      id: "p1",
      startSec: 1.0,
      endSec: 4.0,
      text: '"Salamat," pag-ibig ko!',
      words: [
        { text: "Salamat", startSec: 1.0, endSec: 2.0 },
        { text: "pag-ibig", startSec: 2.1, endSec: 3.2 },
        { text: "ko", startSec: 3.3, endSec: 4.0 },
      ],
    };
    expect(areCueWordsAligned(punctuatedCue.text, punctuatedCue.words)).toBe(true);

    const lines = buildKaraokeLinesForCue({
      cue: punctuatedCue,
      wrappedLines: ['"Salamat," pag-ibig ko!'],
      unit: "word",
    });
    // Exact original punctuation preserved, exact Gemini timings honored
    expect(lines[0].tokens.map((t) => t.text).join("")).toBe('"Salamat," pag-ibig ko!');
    const nonWs = lines[0].tokens.filter((t) => !t.isWhitespace);
    expect(nonWs[0]).toMatchObject({ text: '"Salamat,"', startSec: 1.0, endSec: 2.0 });
    expect(nonWs[1]).toMatchObject({ text: "pag-ibig", startSec: 2.1, endSec: 3.2 });
    expect(nonWs[2]).toMatchObject({ text: "ko!", startSec: 3.3, endSec: 4.0 });

    // Split hyphenated token from Gemini (2 words for 1 hyphenated word)
    const splitHyphenCue: LyricCue = {
      id: "p2",
      startSec: 1.0,
      endSec: 3.0,
      text: "pag-ibig!",
      words: [
        { text: "pag", startSec: 1.0, endSec: 1.6 },
        { text: "ibig", startSec: 1.7, endSec: 2.9 },
      ],
    };
    expect(areCueWordsAligned(splitHyphenCue.text, splitHyphenCue.words)).toBe(true);
    const splitLines = buildKaraokeLinesForCue({
      cue: splitHyphenCue,
      wrappedLines: ["pag-ibig!"],
      unit: "word",
    });
    expect(splitLines[0].tokens.map((t) => t.text).join("")).toBe("pag-ibig!");
    expect(splitLines[0].tokens.find((t) => t.text === "ibig")).toMatchObject({
      startSec: 1.7,
      endSec: 2.9,
    });
  });
});

describe("videoke 2-line alternating layout & countdown dots", () => {
  const cues: LyricCue[] = [
    { id: "1", startSec: 5.0, endSec: 8.0, text: "Line one top" },
    { id: "2", startSec: 8.2, endSec: 11.0, text: "Line two bottom" },
    { id: "3", startSec: 11.3, endSec: 14.0, text: "Line three top" },
    { id: "4", startSec: 20.0, endSec: 23.0, text: "After long instrumental break" },
  ];
  const wrapped = cues.map((cue) => ({ cue, lineCount: 1 }));

  it("assigns alternating Top/Bottom fixed lanes with early verse preview and resets new phrases to Top", () => {
    const tracks = buildVideokeTwoLineTracks(wrapped, 240);
    // Cue 3 starts a new phrase after a 6s instrumental break, so it resets cleanly to Top lane (0)
    expect(tracks.map((t) => t.lane)).toEqual([0, 1, 0, 0]);

    // At 3.0s (2s before cue 1 starts at 5.0s), BOTH Line 1 (Top) and Line 2 (Bottom) are visible
    const previewSlots = evaluateVideokeTracksAtTime(tracks, 3.0);
    expect(previewSlots).toHaveLength(2);
    expect(previewSlots[0].cueIndex).toBe(0);
    expect(previewSlots[0].lane).toBe(0);
    expect(previewSlots[0].isSinging).toBe(false);
    expect(previewSlots[1].cueIndex).toBe(1);
    expect(previewSlots[1].lane).toBe(1);

    // At 9.0s while Line 2 is singing on Bottom, Top has swapped to Line 3 ready ahead of time
    const midVerseSlots = evaluateVideokeTracksAtTime(tracks, 9.0);
    expect(midVerseSlots.map((s) => s.cueIndex).sort()).toEqual([1, 2]);
    const singing = midVerseSlots.find((s) => s.cueIndex === 1)!;
    expect(singing.isSinging).toBe(true);
  });

  it("never overlaps Top and Bottom lanes vertically or temporally when all cues wrap to 3 lines or mix 1..3 lines", () => {
    const allThreeWrapped = [
      { cue: { id: "a", startSec: 3.0, endSec: 6.0, text: "L1\nL2\nL3" }, lineCount: 3 },
      { cue: { id: "b", startSec: 6.1, endSec: 9.0, text: "L1\nL2\nL3" }, lineCount: 3 },
      { cue: { id: "c", startSec: 9.1, endSec: 12.0, text: "L1\nL2\nL3" }, lineCount: 3 },
      { cue: { id: "d", startSec: 12.1, endSec: 15.0, text: "L1\nL2\nL3" }, lineCount: 3 },
    ];
    const mixedWrapped = [
      { cue: { id: "m1", startSec: 3.0, endSec: 5.0, text: "Short" }, lineCount: 1 },
      { cue: { id: "m2", startSec: 5.05, endSec: 8.0, text: "L1\nL2\nL3" }, lineCount: 3 },
      { cue: { id: "m3", startSec: 8.05, endSec: 11.0, text: "L1\nL2\nL3" }, lineCount: 3 },
      { cue: { id: "m4", startSec: 11.05, endSec: 13.0, text: "Short" }, lineCount: 1 },
    ];

    for (const dataset of [allThreeWrapped, mixedWrapped]) {
      const tracks = buildVideokeTwoLineTracks(dataset, 240);

      // Sample every 50ms across the entire song to verify strict spatial & temporal separation
      for (let t = 0; t <= 16; t += 0.05) {
        const slots = evaluateVideokeTracksAtTime(tracks, t);
        const topSlots = slots.filter((s) => s.lane === 0);
        const botSlots = slots.filter((s) => s.lane === 1);
        expect(topSlots.length).toBeLessThanOrEqual(1);
        expect(botSlots.length).toBeLessThanOrEqual(1);

        if (topSlots.length === 1 && botSlots.length === 1) {
          const top = topSlots[0];
          const bot = botSlots[0];
          // Check clearance even under Segoe UI ASS metric height (1.33x)
          const topBottomEdge = top.yUnits + (top.lineCount * 1.33) / 2;
          const botTopEdge = bot.yUnits - (bot.lineCount * 1.33) / 2;
          expect(botTopEdge - topBottomEdge).toBeGreaterThan(0.4);
        }
      }
    }

    // Verify exact midline anchoring
    expect(computeVideokeLaneYUnits(0, 3) + (3 * VIDEOKE_LINE_HEIGHT_MULT) / 2).toBeCloseTo(
      -VIDEOKE_LANE_GAP_MULT / 2,
      5
    );
    expect(computeVideokeLaneYUnits(1, 3) - (3 * VIDEOKE_LINE_HEIGHT_MULT) / 2).toBeCloseTo(
      VIDEOKE_LANE_GAP_MULT / 2,
      5
    );
  });

  it("builds 3-beat countdown windows before song intro and after >=4s instrumental breaks", () => {
    const windows = buildKaraokeCountdowns(wrapped, { displayMode: "videoke-2line" });
    expect(windows).toHaveLength(2); // Before cue 0 (5s intro) and cue 3 (6s break)
    expect(windows[0].cueIndex).toBe(0);
    expect(windows[0].endSec).toBeCloseTo(5.0, 2);
    expect(windows[1].cueIndex).toBe(3);
    expect(windows[1].endSec).toBeCloseTo(20.0, 2);

    // Evaluate 3 -> 2 -> 1 countdown progression
    expect(evaluateCountdownAtTime(windows, 2.8)?.activeDots).toBe(3);
    expect(evaluateCountdownAtTime(windows, 3.6)?.activeDots).toBe(2);
    expect(evaluateCountdownAtTime(windows, 4.5)?.activeDots).toBe(1);
    expect(evaluateCountdownAtTime(windows, 5.1)).toBeNull();
  });
});
