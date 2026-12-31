import { describe, expect, it } from "vitest";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
  type LyricCue,
} from "../../../src/shared/types.js";
import {
  escapeAssText,
  formatAssTextWithEmoji,
  formatAssTime,
  generateAssSubtitle,
  generateEndCardAss,
  generateTitleCardAss,
  getAssFontMetricScale,
  hexToAssColor,
} from "../assGenerator.js";

describe("assGenerator", () => {
  it("converts hex colors to ASS &HAABBGGRR format", () => {
    expect(hexToAssColor("#3771C8", 1)).toBe("&H00C87137");
    expect(hexToAssColor("#FF6600", 1)).toBe("&H000066FF");
    expect(hexToAssColor("#000000", 0)).toBe("&HFF000000");
  });

  it("formats ASS timestamps with centiseconds", () => {
    expect(formatAssTime(0)).toBe("0:00:00.00");
    expect(formatAssTime(65.43)).toBe("0:01:05.43");
  });

  it("escapes ASS control characters safely", () => {
    expect(escapeAssText("a {b} c\nd")).toBe("a \\{b\\} c\\Nd");
  });

  it("generates single-line ASS events without context lines", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 2, endSec: 5, text: "First line" },
        { id: "2", startSec: 6, endSec: 9, text: "Second line" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "single", transitionEffect: "fade", transitionMs: 150, fadeMs: 150 },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("PlayResX: 1920");
    expect(ass).toContain("PlayResY: 1080");
    expect(ass).toContain("\\fad(150,150)");
    expect(ass).not.toContain(",Context,");
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(2);
  });

  it("generates 3-line focus ASS events with dimmed prev and next lines", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 2, endSec: 5, text: "Line One" },
        { id: "2", startSec: 6, endSec: 9, text: "Line Two" },
        { id: "3", startSec: 10, endSec: 13, text: "Line Three" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "three-line", transitionEffect: "fade" },
      width: 1080,
      height: 1920,
      offsetMs: 500,
    });
    // Cue 1: Active + Next (2), Cue 2: Prev + Active + Next (3), Cue 3: Prev + Active (2) = 7 events
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(7);
    expect(ass).toContain(",Context,");
    expect(ass).toContain("0:00:02.50,0:00:05.50");
  });

  it("generates current-next ASS events without previous lines", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 1, endSec: 3, text: "Line One" },
        { id: "2", startSec: 3.5, endSec: 6, text: "Line Two" },
        { id: "3", startSec: 6.5, endSec: 9, text: "Line Three" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "current-next", transitionEffect: "none" },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    // Cue 1: Active + Next (2), Cue 2: Active + Next (2), Cue 3: Active only (1) = 5 events
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(5);
    expect(ass).not.toContain("\\fad(");
    expect(ass).not.toContain("\\move(");
  });

  it("generates scroll-up ASS events using \\move and \\t scale/alpha tags", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 1, endSec: 3, text: "Line One" },
        { id: "2", startSec: 3.5, endSec: 6, text: "Line Two" },
      ],
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "three-line",
        transitionEffect: "scroll",
        transitionMs: 300,
        inactiveOpacity: 0.5,
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("\\move(");
    expect(ass).toContain("\\t(0,300,");
    expect(ass).toContain("\\fscx100\\fscy100");
    expect(ass).toContain(",ScrollContext,");
  });

  it("calibrates ASS Fontsize to match CSS font-size across font families", () => {
    expect(getAssFontMetricScale("Segoe UI")).toBeCloseTo(1.33, 2);
    const ass = generateAssSubtitle({
      cues: [{ id: "1", startSec: 1, endSec: 4, text: "Test size 70" }],
      style: { ...DEFAULT_LYRICS_STYLE, fontFamily: "Segoe UI", fontSizePx: 70 },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("Style: Active,Segoe UI,93,");
    expect(ass).toContain("Style: ScrollContext,Segoe UI,93,");
  });

  it("defaults to white text, black stroke, and no shadow", () => {
    expect(DEFAULT_LYRICS_STYLE.textColor).toBe("#ffffff");
    expect(DEFAULT_LYRICS_STYLE.outlineColor).toBe("#000000");
    expect(DEFAULT_LYRICS_STYLE.outlineWidth).toBeGreaterThan(0);
    expect(DEFAULT_LYRICS_STYLE.shadowDepth).toBe(0);

    const ass = generateAssSubtitle({
      cues: [{ id: "1", startSec: 1, endSec: 3, text: "Hello" }],
      style: DEFAULT_LYRICS_STYLE,
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("&H00FFFFFF,&H00FFFFFF,&H00000000,");
    expect(ass).toContain(",1,3,0,5,");
  });

  it("encodes custom shadowColor in ASS BackColour", () => {
    const ass = generateAssSubtitle({
      cues: [{ id: "1", startSec: 1, endSec: 3, text: "Shadowed" }],
      style: { ...DEFAULT_LYRICS_STYLE, shadowColor: "#3771c8", shadowDepth: 4 },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain(hexToAssColor("#3771c8", 0.7));
    expect(ass).toContain(",1,3,4,5,");
  });

  it("supports dual-pass gradient-base and gradient-mask ASS generation for fade and scroll", () => {
    const cues = [
      { id: "1", startSec: 1, endSec: 3, text: "Line One" },
      { id: "2", startSec: 3.5, endSec: 6, text: "Line Two" },
    ];
    const gradStyle = {
      ...DEFAULT_LYRICS_STYLE,
      displayMode: "three-line" as const,
      transitionEffect: "scroll" as const,
      textColorMode: "gradient" as const,
      textGradientColors: ["#3771c8", "#ff6600"],
      outlineWidth: 3,
    };

    const baseAss = generateAssSubtitle({
      cues,
      style: gradStyle,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      renderPass: "gradient-base",
    });
    expect(baseAss).toContain("Style: Active,");
    expect(baseAss).toContain("&HFF000000"); // transparent primary fill on Active
    expect(baseAss).toContain("\\1a&HFF&\\3a&H");
    expect(baseAss).toContain(",ScrollContext,");

    const maskAss = generateAssSubtitle({
      cues,
      style: gradStyle,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      renderPass: "gradient-mask",
    });
    expect(maskAss).toContain("&H00FFFFFF,&H00FFFFFF,&HFF000000,&HFF000000,");
    expect(maskAss).not.toContain(",ScrollContext,");
    expect(maskAss).not.toContain(",Context,");
    // Only the 2 active tracks appear in the mask
    expect(maskAss.match(/^Dialogue:/gm)).toHaveLength(2);
  });

  it("wraps long 9:16 cues into balanced lines and expands Prev/Next Y offsets so lines never overlap", () => {
    const cues = [
      { id: "1", startSec: 0, endSec: 3, text: "Sa matag adlaw nga ikaw akong makita sa kabuntagon" },
      { id: "2", startSec: 3.2, endSec: 6, text: "Ang akong kalibutan mas nindot ug mas hayag na gyud" },
      { id: "3", startSec: 6.2, endSec: 9, text: "Ikaw gihapon ang akong pilion hangtod sa katapusan" },
    ];

    const fadeAss = generateAssSubtitle({
      cues,
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "three-line", transitionEffect: "fade", fontSizePx: 52 },
      width: 1080,
      height: 1920,
      offsetMs: 0,
    });

    // Long cues wrap with ASS \N break
    expect(fadeAss).toContain("\\N");

    // Extract Cue 2's Active, Prev, and Next \pos(x,y) coordinates
    const cue2Lines = fadeAss
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:") && l.includes("0:00:03.20,0:00:06.00"));
    const ys = cue2Lines.map((l) => {
      const m = l.match(/\\pos\(\d+,(\d+)\)/);
      return m ? Number.parseInt(m[1], 10) : 0;
    });
    expect(ys).toHaveLength(3);
    const [activeY, prevY, nextY] = ys;
    // Active is at 50% of 1920 = 960; 2-line active + 2-line context needs > 125px center-to-center spacing
    expect(activeY).toBe(960);
    expect(activeY - prevY).toBeGreaterThan(125);
    expect(nextY - activeY).toBeGreaterThan(125);

    const scrollAss = generateAssSubtitle({
      cues,
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "three-line", transitionEffect: "scroll", fontSizePx: 52 },
      width: 1080,
      height: 1920,
      offsetMs: 0,
    });
    expect(scrollAss).toContain("\\N");
    expect(scrollAss).toContain("\\move(");
  });

  it("shifts and clamps ASS dialogue timestamps when trimStartSec/trimEndSec are provided", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "1", startSec: 5, endSec: 8, text: "Excluded early" },
        { id: "2", startSec: 18, endSec: 23, text: "Overlapping start" },
        { id: "3", startSec: 25, endSec: 29, text: "Middle line" },
        { id: "4", startSec: 40, endSec: 45, text: "Excluded late" },
      ],
      style: { ...DEFAULT_LYRICS_STYLE, displayMode: "single", transitionEffect: "none" },
      width: 1920,
      height: 1080,
      offsetMs: 0,
      maxDurationSec: 60,
      trimStartSec: 20,
      trimEndSec: 32,
    });

    expect(ass).not.toContain("Excluded early");
    expect(ass).not.toContain("Excluded late");
    expect(ass).toContain("0:00:00.00,0:00:03.00");
    expect(ass).toContain("0:00:05.00,0:00:09.00");
    expect(ass.match(/^Dialogue:/gm)).toHaveLength(2);
  });
});

describe("generateTitleCardAss", () => {
  const cues: LyricCue[] = [{ id: "1", startSec: 6.0, endSec: 9.0, text: "First lyric" }];
  const text = { title: "Ikaw Gihapon", subtext: "Acoustic Session" };

  it("returns null when disabled, empty, or skipped due to short intro", () => {
    expect(
      generateTitleCardAss({
        config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: false },
        text,
        cues,
        lyricsEnabled: true,
        width: 1920,
        height: 1080,
        offsetMs: 0,
        clipDurationSec: 30,
      })
    ).toBeNull();

    expect(
      generateTitleCardAss({
        config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true },
        text: { title: "  ", subtext: "" },
        cues,
        lyricsEnabled: true,
        width: 1920,
        height: 1080,
        offsetMs: 0,
        clipDurationSec: 30,
      })
    ).toBeNull();

    expect(
      generateTitleCardAss({
        config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, minDurationSec: 2.0, skipIfIntroTooShort: true },
        text,
        cues: [{ id: "1", startSec: 1.0, endSec: 4.0, text: "Immediate" }],
        lyricsEnabled: true,
        width: 1920,
        height: 1080,
        offsetMs: 0,
        clipDurationSec: 30,
      })
    ).toBeNull();
  });

  it("emits fade-out Main Title & Subtext events timed before lyric #1", () => {
    const ass = generateTitleCardAss({
      config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, transitionEffect: "fade", transitionMs: 500 },
      text,
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
    });
    expect(ass).not.toBeNull();
    expect(ass).toContain("Style: TitleMain,");
    expect(ass).toContain("Style: TitleSub,");
    expect(ass).toContain("0:00:00.00,0:00:05.65,TitleMain");
    expect(ass).toContain("0:00:00.00,0:00:05.65,TitleSub");
    expect(ass).toContain("\\fad(0,500)");
    expect(ass).toContain("Ikaw Gihapon");
    expect(ass).toContain("Acoustic Session");
  });

  it("supports slide-up (two-segment when animateIn is true) and zoom transitions", () => {
    const slideAss = generateTitleCardAss({
      config: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        enabled: true,
        transitionEffect: "slide-up",
        animateIn: true,
        transitionMs: 400,
      },
      text: { title: "Slide Title", subtext: "" },
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
    });
    expect(slideAss).not.toBeNull();
    expect(slideAss!.match(/^Dialogue:/gm)).toHaveLength(2);
    expect(slideAss).toContain("\\move(");
    expect(slideAss).toContain("\\fad(400,0)");
    expect(slideAss).toContain("\\fad(0,400)");

    const zoomAss = generateTitleCardAss({
      config: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        enabled: true,
        transitionEffect: "zoom",
        animateIn: true,
        transitionMs: 400,
      },
      text: { title: "Zoom Title", subtext: "" },
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
    });
    expect(zoomAss).toContain("\\fscx86\\fscy86\\t(0,400,\\fscx100\\fscy100)");
    expect(zoomAss).toContain("\\fscx86\\fscy86)");
  });

  it("supports dual-pass gradient compositing (base keeps subtext + stroke, mask has main title only)", () => {
    const baseAss = generateTitleCardAss({
      config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, titleColorMode: "gradient" },
      text,
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
      renderPass: "gradient-base",
    });
    const maskAss = generateTitleCardAss({
      config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, titleColorMode: "gradient" },
      text,
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
      renderPass: "gradient-mask",
    });
    expect(baseAss).toContain("\\1a&HFF&");
    expect(baseAss).toContain("Acoustic Session");
    expect(maskAss).toContain("Ikaw Gihapon");
    expect(maskAss).not.toContain("Acoustic Session");
  });
});

describe("generateEndCardAss", () => {
  const cues: LyricCue[] = [{ id: "1", startSec: 2.0, endSec: 20.0, text: "Final lyric" }];
  const text = { title: "Thanks for watching!", subtext: "Like & Subscribe" };

  it("returns null when disabled, empty, or skipped due to short outro", () => {
    expect(
      generateEndCardAss({
        config: { ...DEFAULT_END_CARD_CONFIG, enabled: false },
        text,
        cues,
        lyricsEnabled: true,
        width: 1920,
        height: 1080,
        offsetMs: 0,
        clipDurationSec: 30,
      })
    ).toBeNull();

    expect(
      generateEndCardAss({
        config: { ...DEFAULT_END_CARD_CONFIG, enabled: true, minDurationSec: 2.0, skipIfOutroTooShort: true },
        text,
        cues: [{ id: "1", startSec: 20.0, endSec: 28.8, text: "Late final lyric" }],
        lyricsEnabled: true,
        width: 1920,
        height: 1080,
        offsetMs: 0,
        clipDurationSec: 30,
      })
    ).toBeNull();
  });

  it("emits fade-in End Card events after last lyric and supports animateOut slide-up", () => {
    const ass = generateEndCardAss({
      config: { ...DEFAULT_END_CARD_CONFIG, enabled: true, transitionEffect: "fade", transitionMs: 500 },
      text,
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
    });
    expect(ass).not.toBeNull();
    expect(ass).toContain("; Generated by Tayming Bai (End Card)");
    expect(ass).toContain("0:00:20.35,0:00:30.00,TitleMain");
    expect(ass).toContain("0:00:20.35,0:00:30.00,TitleSub");
    expect(ass).toContain("\\fad(500,0)");
    expect(ass).toContain("Thanks for watching!");

    const slideOut = generateEndCardAss({
      config: {
        ...DEFAULT_END_CARD_CONFIG,
        enabled: true,
        transitionEffect: "slide-up",
        animateOut: true,
        transitionMs: 400,
      },
      text: { title: "Subscribe", subtext: "" },
      cues,
      lyricsEnabled: true,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 30,
    });
    expect(slideOut).not.toBeNull();
    expect(slideOut!.match(/^Dialogue:/gm)).toHaveLength(2);
    expect(slideOut).toContain("\\fad(400,0)");
    expect(slideOut).toContain("\\fad(0,400)");
  });

  it("wraps emojis with monochrome Noto Emoji font tags when monochromeEmoji is enabled", () => {
    expect(formatAssTextWithEmoji("sa 😉 ❤️", "Segoe UI", true)).toBe(
      "sa {\\fnNoto Emoji}😉{\\fnSegoe UI} {\\fnNoto Emoji}❤{\\fnSegoe UI}"
    );
    expect(formatAssTextWithEmoji("sa 😉", "Segoe UI", false)).toBe("sa 😉");

    const ass = generateAssSubtitle({
      cues: [{ id: "1", startSec: 1, endSec: 4, text: "Makaingon sa 😉" }],
      style: { ...DEFAULT_LYRICS_STYLE, fontFamily: "Segoe UI", monochromeEmoji: true },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(ass).toContain("Makaingon sa {\\fnNoto Emoji}😉{\\fnSegoe UI}");

    const titleAss = generateTitleCardAss({
      config: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, fontFamily: "Arial", monochromeEmoji: true },
      text: { title: "Title 🔥", subtext: "Sub ❤️" },
      cues: [],
      lyricsEnabled: false,
      width: 1920,
      height: 1080,
      offsetMs: 0,
      clipDurationSec: 10,
    });
    expect(titleAss).toContain("Title {\\fnNoto Emoji}🔥{\\fnArial}");
    expect(titleAss).toContain("Sub {\\fnNoto Emoji}❤{\\fnArial}");
  });
});

describe("generateAssSubtitle karaoke & videoke modes", () => {
  const cues: LyricCue[] = [
    {
      id: "k1",
      startSec: 5.0,
      endSec: 8.0,
      text: "Ikaw gihapon",
      words: [
        { text: "Ikaw", startSec: 5.0, endSec: 6.0 },
        { text: "gihapon", startSec: 6.0, endSec: 8.0 },
      ],
    },
    {
      id: "k2",
      startSec: 8.3,
      endSec: 11.0,
      text: "Ang akong kalibutan",
    },
  ];

  it("emits ASS \\kf smooth wipe tags and maps PrimaryColour=sung, SecondaryColour=unsung", () => {
    const ass = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "single",
        transitionEffect: "none",
        textColor: "#ffffff",
        karaokeEnabled: true,
        karaokeMode: "wipe",
        karaokeUnit: "word",
        karaokeHighlightColor: "#00b4ff",
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });

    // PrimaryColour = &H00FFB400 (#00b4ff), SecondaryColour = &H00FFFFFF (#ffffff)
    expect(ass).toContain("&H00FFB400,&H00FFFFFF,");
    expect(ass).toContain("{\\kf100}Ikaw {\\kf200}gihapon");

    // Delayed karaoke offset (karaokeLeadInMs = -300 -> +300ms later) emits 30cs pre-delay {\k30}
    const delayedAss = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "single",
        transitionEffect: "none",
        karaokeEnabled: true,
        karaokeMode: "wipe",
        karaokeUnit: "word",
        karaokeLeadInMs: -300,
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(delayedAss).toContain("{\\k30}{\\kf100}Ikaw {\\kf200}gihapon");
  });

  it("emits ASS \\k step tags in syllable mode and supports dual-pass gradient karaoke masks", () => {
    const stepAss = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "single",
        transitionEffect: "none",
        karaokeEnabled: true,
        karaokeMode: "step",
        karaokeUnit: "syllable",
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });
    expect(stepAss).toMatch(/\{\\k\d+\}gi\{\\k\d+\}ha\{\\k\d+\}pon/);

    const baseAss = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "single",
        transitionEffect: "none",
        karaokeEnabled: true,
        karaokeMode: "wipe",
        karaokeHighlightColorMode: "gradient",
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
      renderPass: "gradient-base",
    });
    const maskAss = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "single",
        transitionEffect: "none",
        karaokeEnabled: true,
        karaokeMode: "wipe",
        karaokeHighlightColorMode: "gradient",
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
      renderPass: "gradient-mask",
    });

    // Base keeps solid unsung text without \kf tags; Mask uses transparent SecondaryColour (&HFF000000) + \kf
    expect(baseAss).not.toContain("\\kf");
    expect(baseAss).toContain("Ikaw gihapon");
    expect(maskAss).toContain("&H00FFFFFF,&HFF000000,");
    expect(maskAss).toContain("\\kf");
  });

  it("emits fixed 2-line videoke alternating dialogues with pre-delay \\k and 3-beat countdown dots", () => {
    const ass = generateAssSubtitle({
      cues,
      style: {
        ...DEFAULT_LYRICS_STYLE,
        displayMode: "videoke-2line",
        karaokeEnabled: true,
        karaokeMode: "wipe",
        karaokeUnit: "word",
        karaokeCountdownEnabled: true,
        karaokeCountdownColor: "#ffd400",
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });

    // Countdown 3 -> 2 -> 1 events before 5.0s intro
    expect(ass).toContain(",Countdown,,0,0,0,,{\\fad(160,0)\\pos(");
    expect(ass).toContain("● ● ●");
    expect(ass).toContain("● ●");
    // Early-preview dialogue prepends {\k...} pre-delay before the first {\kf...} token
    expect(ass).toMatch(/\{\\k\d+\}\{\\kf100\}Ikaw/);
  });

  it("emits metric-scaled per-cue font overrides (\\fn + \\fs) and preserves monochrome emoji font switching", () => {
    const ass = generateAssSubtitle({
      cues: [
        { id: "c1", startSec: 1, endSec: 3, text: "Default font line" },
        { id: "c2", startSec: 3.5, endSec: 6, text: "Custom 🔥 line", fontFamily: "Pacifico" },
        { id: "c3", startSec: 6.5, endSec: 9, text: "Back to default" },
      ],
      style: {
        ...DEFAULT_LYRICS_STYLE,
        fontFamily: "Montserrat",
        fontSizePx: 50,
        displayMode: "three-line",
        transitionEffect: "scroll",
        monochromeEmoji: true,
      },
      width: 1920,
      height: 1080,
      offsetMs: 0,
    });

    // Default style uses Montserrat with its bundled metric scale (1.562 * 50 = 78)
    expect(ass).toContain("Style: Active,Montserrat,78,");
    // Overridden cue emits Pacifico with its own exact metric scale (1.935 * 50 = 97)
    expect(ass).toContain("\\fnPacifico\\fs97");
    // Monochrome emoji switches to Noto Emoji and returns cleanly to Pacifico (NOT Montserrat)
    expect(ass).toContain("{\\fnNoto Emoji}🔥{\\fnPacifico}");
  });

  it("sanitizes unsafe delimiter characters in font names and applies dynamic metric scale overrides", () => {
    expect(getAssFontMetricScale("Montserrat")).toBeCloseTo(1.562, 3);
    expect(getAssFontMetricScale("CustomFont", { customfont: 1.48 })).toBe(1.48);

    const ass = generateAssSubtitle({
      cues: [{ id: "1", startSec: 0, endSec: 2, text: "Test", fontFamily: "Weird,Font{1}" }],
      style: { ...DEFAULT_LYRICS_STYLE, fontFamily: "Bad,Base{0}", displayMode: "single", transitionEffect: "none" },
      width: 1920,
      height: 1080,
      offsetMs: 0,
      fontMetricScales: { "weirdfont1": 1.5 },
    });

    expect(ass).toContain("Style: Active,BadBase0,");
    expect(ass).toContain("\\fnWeirdFont1\\fs");
  });
});
