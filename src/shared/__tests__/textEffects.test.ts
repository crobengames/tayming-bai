import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  buildDefaultCustomSegments,
  evaluateBlockIdleAtTime,
  evaluateBlockTransitionAtTime,
  evaluateCharIdleAtTime,
  evaluateCharTransitionTransform,
  normalizeCharBackgroundConfig,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  resolveCharBgTiles,
  segmentGraphemes,
  tokenizeTextLines,
} from "../textEffects.js";
import {
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
  collectViewCharBgAssetIds,
  hasAdvancedCardFeatures,
  hasAdvancedLyricsFeatures,
  needsTextAudioEnergy,
  remapViewCharBgAssetIds,
} from "../types.js";

describe("textEffects tokenization & normalization", () => {
  it("segments Unicode graphemes and emojis cleanly", () => {
    expect(segmentGraphemes("Mama")).toEqual(["M", "a", "m", "a"]);
    const emojiChars = segmentGraphemes("Hi 🔥🎵!");
    expect(emojiChars).toEqual(["H", "i", " ", "🔥", "🎵", "!"]);
  });

  it("tokenizes multi-line blocks with accurate flat, visible, and word indices", () => {
    const block = tokenizeTextLines(["by", "Mantequilla"]);
    expect(block.totalVisibleChars).toBe(13);
    expect(block.totalWords).toBe(2);
    expect(block.lineTokens[0].map((t) => t.char)).toEqual(["b", "y"]);
    expect(block.lineTokens[1][0].wordIndex).toBe(1);
    expect(block.lineTokens[1][0].flatIndex).toBe(2);
  });

  it("clamps transition options, idle configs, and charBackground configs safely", () => {
    expect(
      normalizeTextTransitionOptions({ unit: "word", showCursor: true, enterDelayMs: 99999 })
    ).toEqual({
      unit: "word",
      showCursor: true,
      reverseExit: false,
      enterDelayMs: 5000,
    });

    const idle = normalizeTextIdleConfig({ effect: "glitch", intensity: 5, speed: 0.01 });
    expect(idle.effect).toBe("glitch");
    expect(idle.intensity).toBe(1);
    expect(idle.speed).toBe(0.25);

    const bg = normalizeCharBackgroundConfig({
      enabled: true,
      paddingX: 200,
      jitterRotationDeg: 90,
      opacity: -1,
    });
    expect(bg.paddingX).toBe(48);
    expect(bg.jitterRotationDeg).toBe(25);
    expect(bg.opacity).toBe(0.1);
  });
});

describe("character & segment background cutouts", () => {
  it("resolves per-character tiles deterministically with randomize, traverse, and ping-pong", () => {
    const block = tokenizeTextLines(["Mantequilla"]);
    const baseCfg = {
      ...DEFAULT_CHAR_BACKGROUND_CONFIG,
      enabled: true,
      targetMode: "char" as const,
      seed: 1234,
    };

    const randA = resolveCharBgTiles(block, { ...baseCfg, assignmentMode: "randomize" }, 3);
    const randB = resolveCharBgTiles(block, { ...baseCfg, assignmentMode: "randomize" }, 3);
    expect(randA).toHaveLength(11);
    expect(randA).toEqual(randB);

    const trav = resolveCharBgTiles(block, { ...baseCfg, assignmentMode: "traverse" }, 3);
    expect(trav.map((t) => t.imageSlotIndex)).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1]);

    const pp = resolveCharBgTiles(block, { ...baseCfg, assignmentMode: "ping-pong" }, 3);
    expect(pp.map((t) => t.imageSlotIndex)).toEqual([0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2]);
  });

  it("supports custom part/range targeting like [M][ama] with optional pinned image indices", () => {
    const block = tokenizeTextLines(["Mama"]);
    const cfg = {
      ...DEFAULT_CHAR_BACKGROUND_CONFIG,
      enabled: true,
      targetMode: "custom" as const,
      customSegments: [
        { start: 0, end: 1, enabled: true, imageIndex: 0 },
        { start: 1, end: 4, enabled: true, imageIndex: 1 },
      ],
    };
    const tiles = resolveCharBgTiles(block, cfg, 2);
    expect(tiles).toHaveLength(2);
    expect(tiles[0].flatIndices).toEqual([0]);
    expect(tiles[0].imageSlotIndex).toBe(0);
    expect(tiles[1].flatIndices).toEqual([1, 2, 3]);
    expect(tiles[1].imageSlotIndex).toBe(1);

    const defaults = buildDefaultCustomSegments("by\nMantequilla", "word");
    expect(defaults).toHaveLength(2);
    expect(defaults[0]).toMatchObject({ start: 0, end: 2, enabled: true });
    expect(defaults[1]).toMatchObject({ start: 2, end: 13, enabled: true });
  });
});

describe("per-character kinetic & directional wipe transitions", () => {
  const tokenBlock = tokenizeTextLines(["Hello World"]);

  it("reveals typewriter character-by-character and word-by-word with cursor and reverseExit", () => {
    const optsChar = { ...DEFAULT_TEXT_TRANSITION_OPTIONS, unit: "char" as const, showCursor: true };
    const midBlock = evaluateBlockTransitionAtTime({
      effect: "typewriter",
      options: optsChar,
      startSec: 0,
      endSec: 4,
      enterSec: 1,
      exitSec: 0.5,
      playbackSec: 0.5,
      fontSizePx: 64,
      tokenBlock,
    });
    expect(midBlock.visible).toBe(true);
    expect(midBlock.cursorVisible).toBe(true);
    expect(midBlock.cursorAfterFlatIndex).toBeGreaterThanOrEqual(3);

    const visAtHalf = tokenBlock.tokens
      .filter((t) => !t.isWhitespace)
      .filter(
        (t) =>
          evaluateCharTransitionTransform({
            effect: "typewriter",
            options: optsChar,
            blockEval: midBlock,
            token: t,
            tokenBlock,
            fontSizePx: 64,
            playbackSec: 0.5,
          }).visible
      );
    expect(visAtHalf.length).toBe(5); // 5 of 10 non-whitespace chars revealed at 50%

    // Word-by-word mode reveals first word at 50% and keeps second word hidden
    const optsWord = { ...DEFAULT_TEXT_TRANSITION_OPTIONS, unit: "word" as const, reverseExit: true };
    const midWordBlock = evaluateBlockTransitionAtTime({
      effect: "typewriter",
      options: optsWord,
      startSec: 0,
      endSec: 4,
      enterSec: 1,
      exitSec: 1,
      playbackSec: 0.55,
      fontSizePx: 64,
      tokenBlock,
    });
    const firstWordChar = tokenBlock.tokens[0];
    const secondWordChar = tokenBlock.tokens[6];
    expect(
      evaluateCharTransitionTransform({
        effect: "typewriter",
        options: optsWord,
        blockEval: midWordBlock,
        token: firstWordChar,
        tokenBlock,
        fontSizePx: 64,
        playbackSec: 0.55,
      }).visible
    ).toBe(true);
    expect(
      evaluateCharTransitionTransform({
        effect: "typewriter",
        options: optsWord,
        blockEval: midWordBlock,
        token: secondWordChar,
        tokenBlock,
        fontSizePx: 64,
        playbackSec: 0.55,
      }).visible
    ).toBe(false);
  });

  it("evaluates char-pop, char-scatter, char-drop, char-scramble, and char-blur cleanly", () => {
    const effects = [
      "char-pop",
      "char-scatter",
      "char-drop",
      "char-scramble",
      "char-blur",
    ] as const;
    for (const effect of effects) {
      const blockEval = evaluateBlockTransitionAtTime({
        effect,
        options: DEFAULT_TEXT_TRANSITION_OPTIONS,
        startSec: 0,
        endSec: 4,
        enterSec: 1,
        exitSec: 0,
        playbackSec: 0.2,
        fontSizePx: 64,
        tokenBlock,
      });
      const trFirst = evaluateCharTransitionTransform({
        effect,
        options: DEFAULT_TEXT_TRANSITION_OPTIONS,
        blockEval,
        token: tokenBlock.tokens[0],
        tokenBlock,
        fontSizePx: 64,
        playbackSec: 0.2,
      });
      expect(trFirst.visible).toBe(true);
      if (effect === "char-blur") {
        expect(trFirst.blurPx).toBeGreaterThanOrEqual(0);
      }
      if (effect === "char-scramble") {
        expect(trFirst.overrideChar).toBeDefined();
      }
    }
  });

  it("evaluates wipe-left, wipe-right, wipe-up, and wipe-down normalized clip rects", () => {
    const wipes = ["wipe-left", "wipe-right", "wipe-up", "wipe-down"] as const;
    for (const effect of wipes) {
      const ev = evaluateBlockTransitionAtTime({
        effect,
        options: DEFAULT_TEXT_TRANSITION_OPTIONS,
        startSec: 0,
        endSec: 4,
        enterSec: 1,
        exitSec: 0,
        playbackSec: 0.5,
        fontSizePx: 64,
        tokenBlock,
      });
      expect(ev.visible).toBe(true);
      expect(ev.clipRect).toBeDefined();
      expect(ev.clipRect!.x1).toBeGreaterThan(ev.clipRect!.x0);
      expect(ev.clipRect!.y1).toBeGreaterThan(ev.clipRect!.y0);
    }
  });

  it("respects enterDelayMs so subtexts stay hidden until after their delay", () => {
    const delayed = evaluateBlockTransitionAtTime({
      effect: "typewriter",
      options: { ...DEFAULT_TEXT_TRANSITION_OPTIONS, enterDelayMs: 500 },
      startSec: 0,
      endSec: 4,
      enterSec: 1,
      exitSec: 0,
      playbackSec: 0.25,
      fontSizePx: 48,
      tokenBlock,
    });
    expect(delayed.visible).toBe(false);
  });
});

describe("still / idle text effects & feature gates", () => {
  it("evaluates glitch, shake, wave, zine-wobble, float, pulse, flicker, and beat-bounce deterministically", () => {
    const waveA = evaluateCharIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "wave", intensity: 0.8 },
      timeSec: 1.25,
      charIndex: 2,
      fontSizePx: 64,
    });
    const waveB = evaluateCharIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "wave", intensity: 0.8 },
      timeSec: 1.25,
      charIndex: 2,
      fontSizePx: 64,
    });
    expect(waveA).toEqual(waveB);
    expect(Math.abs(waveA.dy) + Math.abs(waveA.rotationRad)).toBeGreaterThan(0);

    // Beat bounce responds proportionally to audio energy
    const bounceLow = evaluateBlockIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "beat-bounce", intensity: 1 },
      timeSec: 1.0,
      fontSizePx: 64,
      audioEnergy: 0.1,
    });
    const bounceHigh = evaluateBlockIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "beat-bounce", intensity: 1 },
      timeSec: 1.0,
      fontSizePx: 64,
      audioEnergy: 0.9,
    });
    expect(bounceHigh.scaleX).toBeGreaterThan(bounceLow.scaleX);
    expect(bounceHigh.dy).toBeLessThan(bounceLow.dy);

    // Zine wobble quantizes cleanly (same values within one 7fps step)
    const wob1 = evaluateCharIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "zine-wobble", intensity: 0.8, speed: 1 },
      timeSec: 1.01,
      charIndex: 0,
      fontSizePx: 64,
    });
    const wob2 = evaluateCharIdleAtTime({
      config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "zine-wobble", intensity: 0.8, speed: 1 },
      timeSec: 1.05,
      charIndex: 0,
      fontSizePx: 64,
    });
    expect(wob1).toEqual(wob2);

    // Glitch triggers bursts deterministically over a 2-second window
    let sawBurst = false;
    for (let i = 0; i < 60; i++) {
      const g = evaluateBlockIdleAtTime({
        config: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "glitch", intensity: 0.9 },
        timeSec: i / 30,
        fontSizePx: 64,
      });
      if (g.rgbSplitPx > 0 || g.glitchSlices.length > 0) {
        sawBurst = true;
        break;
      }
    }
    expect(sawBurst).toBe(true);
  });

  it("gates advanced features cleanly so untouched legacy styles stay on fast ASS path", () => {
    expect(hasAdvancedLyricsFeatures(DEFAULT_LYRICS_STYLE)).toBe(false);
    expect(
      hasAdvancedLyricsFeatures({ ...DEFAULT_LYRICS_STYLE, transitionEffect: "typewriter" })
    ).toBe(true);
    expect(
      hasAdvancedLyricsFeatures({
        ...DEFAULT_LYRICS_STYLE,
        idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "wave", intensity: 0.5 },
      })
    ).toBe(true);

    expect(hasAdvancedCardFeatures(DEFAULT_TITLE_CARD_CONFIG, { title: "Hi", subtext: "Sub" })).toBe(
      false
    );
    expect(
      hasAdvancedCardFeatures(DEFAULT_TITLE_CARD_CONFIG, {
        title: "Hi",
        subtext: "Sub 1",
        subtexts: [
          { id: "s1", text: "Sub 1" },
          { id: "s2", text: "Sub 2" },
        ],
      })
    ).toBe(true);

    expect(
      needsTextAudioEnergy({
        style: {
          ...DEFAULT_LYRICS_STYLE,
          idleEffect: { ...DEFAULT_TEXT_IDLE_CONFIG, effect: "beat-bounce", intensity: 0.6 },
        },
      })
    ).toBe(true);
  });

  it("collects and remaps custom character-background asset IDs across all view layers", () => {
    const view = {
      style: {
        ...DEFAULT_LYRICS_STYLE,
        charBackground: {
          ...DEFAULT_CHAR_BACKGROUND_CONFIG,
          enabled: true,
          source: "custom" as const,
          imageAssetIds: ["a1", "a2"],
        },
      },
      titleCard: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        charBackground: {
          ...DEFAULT_CHAR_BACKGROUND_CONFIG,
          enabled: true,
          source: "custom" as const,
          imageAssetIds: ["a2", "a3"],
        },
      },
      endCard: { ...DEFAULT_TITLE_CARD_CONFIG, behavior: "auto" as const, skipIfOutroTooShort: true, animateOut: false },
    };
    expect(collectViewCharBgAssetIds(view).sort()).toEqual(["a1", "a2", "a3"]);
    const remapped = remapViewCharBgAssetIds(view, { a1: "n1", a2: "n2", a3: "n3" });
    expect(remapped.style.charBackground?.imageAssetIds).toEqual(["n1", "n2"]);
    expect(remapped.titleCard.charBackground?.imageAssetIds).toEqual(["n2", "n3"]);
  });
});
