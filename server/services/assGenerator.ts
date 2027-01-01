import {
  MAX_KARAOKE_LEAD_IN_MS,
  MIN_KARAOKE_LEAD_IN_MS,
  type CardVisualStyleConfig,
  type EndCardConfig,
  type KaraokeEffectMode,
  type LyricCue,
  type LyricsStyleConfig,
  type TextAlign,
  type TitleCardConfig,
  type TitleCardText,
  type TitleCardTransition,
} from "../../src/shared/types.js";
import { applyOffset, sanitizeCues } from "../../src/shared/subtitles.js";
import { clipCuesToRange } from "../../src/shared/exportTiming.js";
import {
  computeMaxCharsPerLine,
  computeNextCenterOffsetUnits,
  computePrevCenterOffsetUnits,
  wrapLyricText,
} from "../../src/shared/lyricLayout.js";
import {
  buildLyricWindows,
  buildScrollSlotTracks,
  INACTIVE_SCALE,
} from "../../src/shared/lyricTimeline.js";
import {
  buildKaraokeCountdowns,
  buildKaraokeLinesForCue,
  buildVideokeTwoLineTracks,
  type KaraokeWrappedLine,
} from "../../src/shared/karaoke.js";
import {
  computeTitleCardLayout,
  resolveEndCardTiming,
  resolveTitleCardTiming,
  shiftCuesByDelay,
  TITLE_CARD_SLIDE_OFFSET_MULT,
  TITLE_CARD_ZOOM_MIN_SCALE,
  type ResolvedCardTimingBase,
} from "../../src/shared/titleCard.js";
import {
  MONOCHROME_EMOJI_FONT_FAMILY,
  containsEmoji,
  splitEmojiRuns,
  toMonochromeEmojiText,
} from "../../src/shared/emoji.js";
import {
  getBundledFontDefinition,
  resolveCueFontFamily,
  sanitizeAssFontFamily,
} from "../../src/shared/fonts.js";

/**
 * Converts #RRGGBB and alpha opacity (0..1) into ASS hex color &HAABBGGRR.
 * Note: In ASS, alpha 00 = fully opaque, FF = fully transparent.
 */
export function hexToAssColor(hex: string, opacity = 1): string {
  const cleaned = hex.trim().replace(/^#/, "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned.padEnd(6, "0").slice(0, 6);

  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  const assAlpha = opacityToAssAlphaHex(opacity);

  return `&H${assAlpha}${b}${g}${r}`;
}

function opacityToAssAlphaHex(opacity: number): string {
  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  return Math.round((1 - clampedOpacity) * 255)
    .toString(16)
    .toUpperCase()
    .padStart(2, "0");
}

export function formatAssTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalCs = Math.round(safe * 100);
  const hrs = Math.floor(totalCs / 360000);
  const mins = Math.floor((totalCs % 360000) / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export function escapeAssText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\n/g, "\\N");
}

/**
 * Formats text for ASS subtitles. When monochromeEmoji is enabled and the string contains
 * emojis, wraps each emoji run in `{\fnNoto Emoji}...{\fn<fontFamily>}` (with VS16 stripped)
 * while leaving spaces and normal text in the primary font so spacing stays natural and
 * emojis match the browser preview's monochrome outline font 1:1.
 */
export function formatAssTextWithEmoji(
  text: string,
  fontFamily: string,
  monochromeEmoji: boolean
): string {
  if (!monochromeEmoji || !containsEmoji(text)) {
    return escapeAssText(text);
  }
  const safeFont = sanitizeAssFontFamily(fontFamily);
  return splitEmojiRuns(text)
    .map((seg) => {
      if (!seg.isEmoji) {
        return escapeAssText(seg.text);
      }
      const mono = escapeAssText(toMonochromeEmojiText(seg.text));
      return `{\\fn${MONOCHROME_EMOJI_FONT_FAMILY}}${mono}{\\fn${safeFont}}`;
    })
    .join("");
}

/**
 * Formats pre-wrapped karaoke lines into ASS karaoke override tags (`\kf` smooth wipe or `\k` step)
 * using cumulative centisecond rounding so multi-syllable lines never accumulate rounding drift.
 * Prepends an initial `{\k<preDelayCs>}` when the ASS dialogue begins earlier than the first token.
 */
export function formatAssKaraokeText(params: {
  karaokeLines: KaraokeWrappedLine[];
  mode: KaraokeEffectMode;
  dialogueStartSec: number;
  fontFamily: string;
  monochromeEmoji: boolean;
}): string {
  const { karaokeLines, mode, dialogueStartSec, fontFamily, monochromeEmoji } = params;
  const kTag = mode === "step" ? "\\k" : "\\kf";
  let prevCs = 0;
  let emittedAny = false;
  const lineStrings: string[] = [];

  for (const line of karaokeLines) {
    let lineOut = "";
    for (const tok of line.tokens) {
      const escapedTok = formatAssTextWithEmoji(tok.text, fontFamily, monochromeEmoji);
      if (tok.isWhitespace) {
        lineOut += escapedTok;
        continue;
      }

      const startCs = Math.max(prevCs, Math.round((tok.startSec - dialogueStartSec) * 100));
      if (!emittedAny && startCs > 0) {
        // Hold unsung SecondaryColour cleanly until first syllable begins
        lineOut += `{\\k${startCs}}`;
        prevCs = startCs;
      } else if (emittedAny && startCs > prevCs) {
        // Pause briefly between tokens (e.g. mid-line breath or punctuation pause)
        lineOut += `{\\k${startCs - prevCs}}`;
        prevCs = startCs;
      }

      const endCs = Math.max(prevCs + 1, Math.round((tok.endSec - dialogueStartSec) * 100));
      const durCs = Math.max(1, endCs - prevCs);
      prevCs = endCs;
      emittedAny = true;

      lineOut += `{${kTag}${durCs}}${escapedTok}`;
    }
    lineStrings.push(lineOut);
  }

  return lineStrings.join("\\N");
}

function getAlignmentCode(align: TextAlign): number {
  if (align === "left") return 4;
  if (align === "right") return 6;
  return 5;
}

function getAnchorXFromBox(
  width: number,
  x: number,
  maxWidthPct: number,
  align: TextAlign
): number {
  const centerX = width * x;
  const maxW = width * maxWidthPct;
  if (align === "left") return Math.round(Math.max(16, centerX - maxW / 2));
  if (align === "right") return Math.round(Math.min(width - 16, centerX + maxW / 2));
  return Math.round(centerX);
}

function getAnchorX(width: number, style: LyricsStyleConfig): number {
  return getAnchorXFromBox(width, style.x, style.maxWidthPct, style.align);
}

/**
 * libass / VSFilter interprets ASS Fontsize as total cell height (WinAscent + WinDescent),
 * whereas CSS font-size is the em-square height. Multiplying CSS px by each font's
 * (WinAscent + WinDescent) / UnitsPerEm ratio makes exported lyrics match the browser preview 1:1.
 */
const ASS_FONT_METRIC_SCALE: Record<string, number> = {
  "segoe ui": 1.33,
  arial: 1.12,
  "arial black": 1.41,
  "trebuchet ms": 1.16,
  verdana: 1.22,
  georgia: 1.14,
  calibri: 1.22,
  cambria: 1.17,
  candara: 1.22,
  corbel: 1.22,
  consolas: 1.17,
  tahoma: 1.21,
  "times new roman": 1.15,
  "comic sans ms": 1.39,
  impact: 1.22,
  "courier new": 1.13,
};

export function getAssFontMetricScale(
  fontFamily: string,
  dynamicScales?: Readonly<Record<string, number>>
): number {
  const key = (fontFamily || "").trim().toLowerCase();
  if (key && dynamicScales && typeof dynamicScales[key] === "number" && Number.isFinite(dynamicScales[key])) {
    return dynamicScales[key];
  }
  const bundled = getBundledFontDefinition(fontFamily);
  if (bundled) {
    return bundled.assMetricScale;
  }
  return ASS_FONT_METRIC_SCALE[key] ?? 1.2;
}

export type AssRenderPass = "full" | "gradient-base" | "gradient-mask";

export interface AssOptions {
  cues: LyricCue[];
  style: LyricsStyleConfig;
  width: number;
  height: number;
  offsetMs: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  renderPass?: AssRenderPass;
  /** Optional dynamically parsed `(usWinAscent + usWinDescent) / unitsPerEm` scales keyed by lowercase family. */
  fontMetricScales?: Readonly<Record<string, number>>;
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file matched to output dimensions,
 * supporting Single / Current+Next / 3-Line visibility modes, Fade / Scroll-Up / None transitions,
 * optional Start/End clip trimming, and dual-pass gradient compositing.
 */
export function generateAssSubtitle(opts: AssOptions): string {
  const { style, width, height, offsetMs, maxDurationSec } = opts;
  const renderPass: AssRenderPass = opts.renderPass ?? "full";
  const isGradientBase = renderPass === "gradient-base";
  const isGradientMask = renderPass === "gradient-mask";
  const fullShifted = applyOffset(sanitizeCues(opts.cues, maxDurationSec), offsetMs, maxDurationSec);
  const hasTrim =
    typeof opts.trimStartSec === "number" || typeof opts.trimEndSec === "number";
  const clippedCues = hasTrim
    ? clipCuesToRange(
        fullShifted,
        opts.trimStartSec ?? 0,
        opts.trimEndSec ??
          maxDurationSec ??
          fullShifted.reduce((max, c) => Math.max(max, c.endSec), 0)
      )
    : fullShifted;
  const cues =
    opts.introDeadAirSec && opts.introDeadAirSec > 0
      ? shiftCuesByDelay(clippedCues, opts.introDeadAirSec)
      : clippedCues;

  const scaleFactor = Math.min(width, height) / 1080;
  const activeFontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
  const dimFontSize = Math.max(12, Math.round(activeFontSize * INACTIVE_SCALE));
  const safeDefaultFont = sanitizeAssFontFamily(style.fontFamily);
  const fontMetricScales = opts.fontMetricScales;
  const fontMetricScale = getAssFontMetricScale(safeDefaultFont, fontMetricScales);
  const assActiveFontSize = Math.max(16, Math.round(activeFontSize * fontMetricScale));
  const assDimFontSize = Math.max(12, Math.round(dimFontSize * fontMetricScale));
  const outlinePx = Math.max(0, Number((style.outlineWidth * scaleFactor).toFixed(2)));
  const shadowPx = Math.max(0, Number((style.shadowDepth * scaleFactor).toFixed(2)));
  const boxPadding = Math.max(6, Math.round(activeFontSize * 0.28));

  const inactiveOp = Math.max(0.15, Math.min(0.85, style.inactiveOpacity ?? 0.42));
  const transitionEffect = style.transitionEffect ?? "scroll";
  const transitionMs = Math.max(0, Math.round(style.transitionMs ?? style.fadeMs ?? 280));
  const monochromeEmoji = style.monochromeEmoji !== false;
  const karaokeEnabled = Boolean(style.karaokeEnabled);
  const karaokeMode: KaraokeEffectMode = style.karaokeMode === "step" ? "step" : "wipe";
  const karaokeUnit = style.karaokeUnit === "word" ? "word" : "syllable";
  const karaokeLeadInMs = Math.max(
    MIN_KARAOKE_LEAD_IN_MS,
    Math.min(MAX_KARAOKE_LEAD_IN_MS, style.karaokeLeadInMs ?? 0)
  );
  const karaokeCountdownEnabled = karaokeEnabled && Boolean(style.karaokeCountdownEnabled);
  const isVideokeTwoLine = style.displayMode === "videoke-2line";

  const solidPrimaryColor = hexToAssColor(style.textColor, 1);
  const karaokeSungColor = hexToAssColor(style.karaokeHighlightColor || "#00b4ff", 1);
  const activePrimaryColor = isGradientMask
    ? hexToAssColor("#FFFFFF", 1)
    : isGradientBase
      ? karaokeEnabled
        ? solidPrimaryColor
        : hexToAssColor("#000000", 0)
      : karaokeEnabled
        ? karaokeSungColor
        : solidPrimaryColor;
  const activeSecondaryColor = isGradientMask
    ? karaokeEnabled
      ? hexToAssColor("#000000", 0) // Fully transparent unsung mask so gradient only reveals on sung sweep
      : hexToAssColor("#FFFFFF", 1)
    : isGradientBase
      ? activePrimaryColor
      : karaokeEnabled
        ? solidPrimaryColor // Unsung color before \kf / \k sweeps into PrimaryColour
        : activePrimaryColor;
  const dimColor = hexToAssColor(style.textColor, inactiveOp);
  const outlineColor = isGradientMask
    ? hexToAssColor("#000000", 0)
    : style.boxEnabled
      ? hexToAssColor(style.boxColor, style.boxOpacity)
      : hexToAssColor(style.outlineColor, 1);
  const dimOutlineColor = style.boxEnabled
    ? hexToAssColor(style.boxColor, style.boxOpacity * 0.55)
    : hexToAssColor(style.outlineColor, 0.5);
  const backColor = isGradientMask
    ? hexToAssColor("#000000", 0)
    : hexToAssColor(style.shadowColor || "#000000", 0.7);
  const countdownColor = hexToAssColor(style.karaokeCountdownColor || "#ffd400", 1);
  const countdownOutlineColor = hexToAssColor(style.outlineColor || "#000000", 1);
  const assCountdownFontSize = Math.max(12, Math.round(assActiveFontSize * 0.55));

  const borderStyle = isGradientMask ? 1 : style.boxEnabled ? 3 : 1;
  const effectiveOutline = isGradientMask ? 0 : style.boxEnabled ? boxPadding : outlinePx;
  const effectiveShadow = isGradientMask ? 0 : style.boxEnabled ? 0 : shadowPx;
  const boldFlag = style.bold ? -1 : 0;
  const alignCode = getAlignmentCode(style.align);
  const hasBaseActiveDecoration = karaokeEnabled || style.boxEnabled || outlinePx > 0 || shadowPx > 0;

  const anchorX = getAnchorX(width, style);
  const anchorY = Math.round(height * style.y);

  // Pre-wrap every cue using its resolved font family so line breaks stay identical across Preview & Export
  const wrappedCues = cues.map((cue) => {
    const cueFont = sanitizeAssFontFamily(resolveCueFontFamily(cue, safeDefaultFont));
    const maxChars = computeMaxCharsPerLine({
      width,
      height,
      fontSizePx: style.fontSizePx,
      maxWidthPct: style.maxWidthPct,
      bold: style.bold,
      fontFamily: cueFont,
    });
    const lines = wrapLyricText(cue.text, maxChars);
    return {
      cue: { ...cue, text: lines.join("\n") },
      lines,
      lineCount: Math.max(1, lines.length),
      fontFamily: cueFont,
    };
  });
  const lineCounts = wrappedCues.map((w) => w.lineCount);
  const karaokeLinesByCue = karaokeEnabled
    ? wrappedCues.map((entry) =>
        buildKaraokeLinesForCue({
          cue: entry.cue,
          wrappedLines: entry.lines,
          unit: karaokeUnit,
          leadInMs: karaokeLeadInMs,
        })
      )
    : [];

  const getCueFont = (cueIdx: number): string =>
    cueIdx >= 0 && cueIdx < wrappedCues.length ? wrappedCues[cueIdx].fontFamily : safeDefaultFont;

  const getCueFontOverrideTag = (cueIdx: number, cssSizePx: number): string => {
    const cueFont = getCueFont(cueIdx);
    if (cueFont.toLowerCase() === safeDefaultFont.toLowerCase()) {
      return "";
    }
    const cueMetricScale = getAssFontMetricScale(cueFont, fontMetricScales);
    const cueAssSize = Math.max(12, Math.round(cssSizePx * cueMetricScale));
    return `\\fn${cueFont}\\fs${cueAssSize}`;
  };

  const formatActiveDialogueText = (cueIdx: number, fallbackText: string, dialogueStartSec: number): string => {
    const cueFont = getCueFont(cueIdx);
    // In gradient-base pass with karaoke, draw solid unsung base text without \kf tags
    if (!karaokeEnabled || isGradientBase || cueIdx < 0 || cueIdx >= karaokeLinesByCue.length) {
      return formatAssTextWithEmoji(fallbackText, cueFont, monochromeEmoji);
    }
    return formatAssKaraokeText({
      karaokeLines: karaokeLinesByCue[cueIdx],
      mode: karaokeMode,
      dialogueStartSec,
      fontFamily: cueFont,
      monochromeEmoji,
    });
  };

  const header = [
    "[Script Info]",
    "; Generated by Tayming Bai",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Active,${safeDefaultFont},${assActiveFontSize},${activePrimaryColor},${activeSecondaryColor},${outlineColor},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${effectiveOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: ScrollContext,${safeDefaultFont},${assActiveFontSize},${solidPrimaryColor},${solidPrimaryColor},${outlineColor},${backColor},0,0,0,0,100,100,0,0,${borderStyle},${effectiveOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: Context,${safeDefaultFont},${assDimFontSize},${dimColor},${dimColor},${dimOutlineColor},${backColor},0,0,0,0,100,100,0,0,${borderStyle},${Math.max(0, borderStyle === 3 ? Math.round(boxPadding * 0.7) : Number((outlinePx * 0.75).toFixed(2)))},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: Countdown,${safeDefaultFont},${assCountdownFontSize},${countdownColor},${countdownColor},${countdownOutlineColor},${backColor},-1,0,0,0,100,100,4,0,1,${Math.max(1, Number((outlinePx * 0.65).toFixed(2)))},${Math.max(1, Number((shadowPx * 0.65).toFixed(2)))},${alignCode},20,20,20,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  // Optional Philippine videoke 3-beat countdown dots (skipped in gradient-mask pass)
  if (karaokeCountdownEnabled && !isGradientMask) {
    const countdowns = buildKaraokeCountdowns(wrappedCues, {
      displayMode: style.displayMode,
      leadInMs: karaokeLeadInMs,
    });
    for (const cd of countdowns) {
      const cdY = Math.max(16, Math.min(height - 16, Math.round(anchorY + cd.yUnits * activeFontSize)));
      for (let beat = 0; beat < cd.totalDots; beat++) {
        const segStart = cd.startSec + beat * cd.beatSec;
        const segEnd = beat === cd.totalDots - 1 ? cd.endSec : cd.startSec + (beat + 1) * cd.beatSec;
        if (segEnd <= segStart + 0.02) continue;
        const litCount = cd.totalDots - beat;
        const dots = Array.from({ length: litCount }, () => "●").join(" ");
        const fad = beat === 0 ? "\\fad(160,0)" : "";
        events.push(
          `Dialogue: 3,${formatAssTime(segStart)},${formatAssTime(segEnd)},Countdown,,0,0,0,,{${fad}\\pos(${anchorX},${cdY})}${dots}`
        );
      }
    }
  }

  // Classic 2-Line Alternating Videoke Layout
  if (isVideokeTwoLine) {
    const tracks = buildVideokeTwoLineTracks(wrappedCues, transitionMs);
    for (const tr of tracks) {
      if (isGradientBase && !hasBaseActiveDecoration) continue;

      const start = formatAssTime(tr.displayStartSec);
      const end = formatAssTime(tr.displayEndSec);
      const yPos = Math.max(16, Math.min(height - 16, Math.round(anchorY + tr.yUnits * activeFontSize)));
      const fadeInMs = Math.round(tr.fadeInSec * 1000);
      const fadeOutMs = Math.round(tr.fadeOutSec * 1000);
      const fadTag = fadeInMs > 0 || fadeOutMs > 0 ? `\\fad(${fadeInMs},${fadeOutMs})` : "";
      const fontOverrideTag = getCueFontOverrideTag(tr.cueIndex, activeFontSize);
      const body = formatActiveDialogueText(tr.cueIndex, tr.text, tr.displayStartSec);
      const layer = tr.lane === 0 ? 2 : 1;

      events.push(
        `Dialogue: ${layer},${start},${end},Active,,0,0,0,,{${fadTag}\\pos(${anchorX},${yPos})${fontOverrideTag}}${body}`
      );
    }

    return `${header.join("\n")}\n${events.join("\n")}\n`;
  }

  if (transitionEffect === "scroll") {
    const windows = buildLyricWindows(wrappedCues.map((w) => w.cue));
    const tracks = buildScrollSlotTracks(
      windows,
      style.displayMode,
      transitionMs,
      inactiveOp,
      lineCounts
    );

    for (const tr of tracks) {
      const isActiveTrack = tr.role === "active";
      if (isGradientMask && !isActiveTrack) continue;
      if (isGradientBase && isActiveTrack && !hasBaseActiveDecoration) continue;

      const start = formatAssTime(tr.startSec);
      const end = formatAssTime(tr.endSec);
      const animMs = Math.max(1, Math.round(tr.animDurSec * 1000));
      const y1 = Math.max(16, Math.min(height - 16, Math.round(anchorY + tr.fromYUnits * activeFontSize)));
      const y2 = Math.max(16, Math.min(height - 16, Math.round(anchorY + tr.toYUnits * activeFontSize)));

      const scale1 = Math.round(tr.fromScale * 100);
      const scale2 = Math.round(tr.toScale * 100);
      const alpha1 = opacityToAssAlphaHex(tr.fromOpacity);
      const alpha2 = opacityToAssAlphaHex(tr.toOpacity);

      const fadeInMs = Math.round(tr.fadeInSec * 1000);
      const fadeOutMs = Math.round(tr.fadeOutSec * 1000);
      const fadTag = fadeInMs > 0 || fadeOutMs > 0 ? `\\fad(${fadeInMs},${fadeOutMs})` : "";

      const layer = isActiveTrack ? 2 : tr.role === "context" ? 1 : 0;
      const cueIdx = tr.cueIndex;
      const cueFont = getCueFont(cueIdx);
      const fontOverrideTag = getCueFontOverrideTag(cueIdx, activeFontSize);
      const wrapped = isActiveTrack
        ? formatActiveDialogueText(cueIdx, tr.text, tr.startSec)
        : formatAssTextWithEmoji(tr.text, cueFont, monochromeEmoji);

      const moveTag =
        y1 === y2 ? `\\pos(${anchorX},${y2})` : `\\move(${anchorX},${y1},${anchorX},${y2},0,${animMs})`;

      let transformTag: string;
      if (isGradientBase && isActiveTrack && !karaokeEnabled) {
        // Keep primary fill transparent (\1a&HFF&) while animating stroke/box (\3a) & shadow (\4a)
        transformTag =
          scale1 === scale2 && alpha1 === alpha2
            ? `\\fscx${scale2}\\fscy${scale2}\\1a&HFF&\\3a&H${alpha2}&\\4a&H${alpha2}&`
            : `\\fscx${scale1}\\fscy${scale1}\\1a&HFF&\\3a&H${alpha1}&\\4a&H${alpha1}&\\t(0,${animMs},\\fscx${scale2}\\fscy${scale2}\\3a&H${alpha2}&\\4a&H${alpha2}&)`;
      } else if (isGradientMask && isActiveTrack && karaokeEnabled) {
        // In karaoke gradient mask, keep SecondaryAlpha (\2a) fully transparent (&HFF&) while animating \1a & scale
        transformTag =
          scale1 === scale2 && alpha1 === alpha2
            ? `\\fscx${scale2}\\fscy${scale2}\\1a&H${alpha2}&\\2a&HFF&`
            : `\\fscx${scale1}\\fscy${scale1}\\1a&H${alpha1}&\\2a&HFF&\\t(0,${animMs},\\fscx${scale2}\\fscy${scale2}\\1a&H${alpha2}&)`;
      } else {
        transformTag =
          scale1 === scale2 && alpha1 === alpha2
            ? `\\fscx${scale2}\\fscy${scale2}\\alpha&H${alpha2}&`
            : `\\fscx${scale1}\\fscy${scale1}\\alpha&H${alpha1}&\\t(0,${animMs},\\fscx${scale2}\\fscy${scale2}\\alpha&H${alpha2}&)`;
      }

      const styleName = isActiveTrack ? "Active" : "ScrollContext";
      events.push(
        `Dialogue: ${layer},${start},${end},${styleName},,0,0,0,,{${fadTag}${moveTag}${fontOverrideTag}${transformTag}}${wrapped}`
      );
    }

    return `${header.join("\n")}\n${events.join("\n")}\n`;
  }

  // Fade or None mode
  const fadeTag = transitionEffect === "fade" && transitionMs > 0 ? `\\fad(${transitionMs},${transitionMs})` : "";
  const showPrev = !isGradientMask && style.displayMode === "three-line";
  const showNext =
    !isGradientMask && (style.displayMode === "current-next" || style.displayMode === "three-line");

  for (let i = 0; i < wrappedCues.length; i++) {
    const curr = wrappedCues[i];
    const start = formatAssTime(curr.cue.startSec);
    const end = formatAssTime(curr.cue.endSec);

    if (!isGradientBase || hasBaseActiveDecoration) {
      const activeWrapped = formatActiveDialogueText(i, curr.cue.text, curr.cue.startSec);
      const activeFontTag = getCueFontOverrideTag(i, activeFontSize);
      events.push(
        `Dialogue: 2,${start},${end},Active,,0,0,0,,{${fadeTag}\\pos(${anchorX},${anchorY})${activeFontTag}}${activeWrapped}`
      );
    }

    if (showPrev && i > 0) {
      const prev = wrappedCues[i - 1];
      const prevText = formatAssTextWithEmoji(prev.cue.text, prev.fontFamily, monochromeEmoji);
      const prevFontTag = getCueFontOverrideTag(i - 1, dimFontSize);
      const prevOffsetY = computePrevCenterOffsetUnits(curr.lineCount, prev.lineCount) * activeFontSize;
      const prevY = Math.max(Math.round(dimFontSize), Math.round(anchorY + prevOffsetY));
      events.push(
        `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${prevY})${prevFontTag}}${prevText}`
      );
    }
    if (showNext && i < wrappedCues.length - 1) {
      const next = wrappedCues[i + 1];
      const nextText = formatAssTextWithEmoji(next.cue.text, next.fontFamily, monochromeEmoji);
      const nextFontTag = getCueFontOverrideTag(i + 1, dimFontSize);
      const nextOffsetY = computeNextCenterOffsetUnits(curr.lineCount, next.lineCount) * activeFontSize;
      const nextY = Math.min(height - Math.round(dimFontSize), Math.round(anchorY + nextOffsetY));
      events.push(
        `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${nextY})${nextFontTag}}${nextText}`
      );
    }
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}

export interface TitleCardAssOptions {
  config: TitleCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  width: number;
  height: number;
  offsetMs: number;
  clipDurationSec: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  renderPass?: AssRenderPass;
  fontMetricScales?: Readonly<Record<string, number>>;
}

export interface EndCardAssOptions {
  config: EndCardConfig;
  text: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  width: number;
  height: number;
  offsetMs: number;
  clipDurationSec: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
  renderPass?: AssRenderPass;
  fontMetricScales?: Readonly<Record<string, number>>;
}

function buildTitleCardEventsForBlock(params: {
  layer: number;
  styleName: string;
  escapedText: string;
  anchorX: number;
  targetY: number;
  slideDistPx: number;
  startSec: number;
  endSec: number;
  enterSec: number;
  exitSec: number;
  transitionEffect: TitleCardTransition;
  transparentPrimaryFill: boolean;
}): string[] {
  const {
    layer,
    styleName,
    escapedText,
    anchorX,
    targetY,
    slideDistPx,
    startSec,
    endSec,
    enterSec,
    exitSec,
    transitionEffect,
    transparentPrimaryFill,
  } = params;

  const durSec = Math.max(0.05, endSec - startSec);
  const durMs = Math.max(1, Math.round(durSec * 1000));
  const enterMs = Math.max(0, Math.round(enterSec * 1000));
  const exitMs = Math.max(0, Math.round(exitSec * 1000));
  const fillPrefix = transparentPrimaryFill ? "\\1a&HFF&" : "";
  const startStr = formatAssTime(startSec);
  const endStr = formatAssTime(endSec);

  if (transitionEffect === "none" || (enterMs === 0 && exitMs === 0)) {
    return [
      `Dialogue: ${layer},${startStr},${endStr},${styleName},,0,0,0,,{${fillPrefix}\\pos(${anchorX},${targetY})}${escapedText}`,
    ];
  }

  if (transitionEffect === "fade") {
    return [
      `Dialogue: ${layer},${startStr},${endStr},${styleName},,0,0,0,,{${fillPrefix}\\fad(${enterMs},${exitMs})\\pos(${anchorX},${targetY})}${escapedText}`,
    ];
  }

  if (transitionEffect === "zoom") {
    const minScale = Math.round(TITLE_CARD_ZOOM_MIN_SCALE * 100);
    const parts: string[] = [fillPrefix, `\\fad(${enterMs},${exitMs})`, `\\pos(${anchorX},${targetY})`];
    if (enterMs > 0) {
      parts.push(`\\fscx${minScale}\\fscy${minScale}\\t(0,${enterMs},\\fscx100\\fscy100)`);
    }
    if (exitMs > 0) {
      const exitStartMs = Math.max(enterMs, durMs - exitMs);
      parts.push(`\\t(${exitStartMs},${durMs},\\fscx${minScale}\\fscy${minScale})`);
    }
    return [
      `Dialogue: ${layer},${startStr},${endStr},${styleName},,0,0,0,,{${parts.join("")}}${escapedText}`,
    ];
  }

  // slide-up or slide-down
  const dirSign = transitionEffect === "slide-up" ? 1 : -1;
  const enterFromY = Math.round(targetY + dirSign * slideDistPx);
  const exitToY = Math.round(targetY - dirSign * slideDistPx);

  // If both enter & exit slide are active, split cleanly at midpoint so each event has one \move
  if (enterMs > 0 && exitMs > 0) {
    const midSec = Number(((startSec + endSec) / 2).toFixed(3));
    const midStr = formatAssTime(midSec);
    const seg2DurMs = Math.max(1, Math.round((endSec - midSec) * 1000));
    const seg2ExitStartMs = Math.max(0, seg2DurMs - exitMs);

    return [
      `Dialogue: ${layer},${startStr},${midStr},${styleName},,0,0,0,,{${fillPrefix}\\fad(${enterMs},0)\\move(${anchorX},${enterFromY},${anchorX},${targetY},0,${enterMs})}${escapedText}`,
      `Dialogue: ${layer},${midStr},${endStr},${styleName},,0,0,0,,{${fillPrefix}\\fad(0,${exitMs})\\move(${anchorX},${targetY},${anchorX},${exitToY},${seg2ExitStartMs},${seg2DurMs})}${escapedText}`,
    ];
  }

  if (enterMs > 0) {
    return [
      `Dialogue: ${layer},${startStr},${endStr},${styleName},,0,0,0,,{${fillPrefix}\\fad(${enterMs},0)\\move(${anchorX},${enterFromY},${anchorX},${targetY},0,${enterMs})}${escapedText}`,
    ];
  }

  const exitStartMs = Math.max(0, durMs - exitMs);
  return [
    `Dialogue: ${layer},${startStr},${endStr},${styleName},,0,0,0,,{${fillPrefix}\\fad(0,${exitMs})\\move(${anchorX},${targetY},${anchorX},${exitToY},${exitStartMs},${durMs})}${escapedText}`,
  ];
}

function resolveClipCuesForCard(opts: {
  cues: LyricCue[];
  offsetMs: number;
  maxDurationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  introDeadAirSec?: number;
}): LyricCue[] {
  const fullShifted = applyOffset(
    sanitizeCues(opts.cues, opts.maxDurationSec),
    opts.offsetMs,
    opts.maxDurationSec
  );
  const hasTrim =
    typeof opts.trimStartSec === "number" || typeof opts.trimEndSec === "number";
  const clipped = hasTrim
    ? clipCuesToRange(
        fullShifted,
        opts.trimStartSec ?? 0,
        opts.trimEndSec ??
          opts.maxDurationSec ??
          fullShifted.reduce((max, c) => Math.max(max, c.endSec), 0)
      )
    : fullShifted;
  return opts.introDeadAirSec && opts.introDeadAirSec > 0
    ? shiftCuesByDelay(clipped, opts.introDeadAirSec)
    : clipped;
}

function renderCardAssDocument(params: {
  commentLabel: string;
  config: CardVisualStyleConfig & { transitionEffect: TitleCardTransition };
  text: TitleCardText;
  timing: ResolvedCardTimingBase;
  width: number;
  height: number;
  renderPass: AssRenderPass;
  fontMetricScales?: Readonly<Record<string, number>>;
}): string | null {
  const { commentLabel, config, text, timing, width, height, renderPass, fontMetricScales } = params;
  if (!timing.shouldRender) {
    return null;
  }

  const isGradientBase = renderPass === "gradient-base";
  const isGradientMask = renderPass === "gradient-mask";

  const layout = computeTitleCardLayout({
    text,
    config,
    width,
    height,
  });

  if (layout.titleLines.length === 0 && layout.subtextLines.length === 0) {
    return null;
  }

  const safeCardFont = sanitizeAssFontFamily(config.fontFamily);
  const fontMetricScale = getAssFontMetricScale(safeCardFont, fontMetricScales);
  const assTitleFontSize = Math.max(16, Math.round(layout.titleFontSize * fontMetricScale));
  const assSubFontSize = Math.max(12, Math.round(layout.subtextFontSize * fontMetricScale));
  const outlinePx = Math.max(0, Number((config.outlineWidth * layout.scaleFactor).toFixed(2)));
  const shadowPx = Math.max(0, Number((config.shadowDepth * layout.scaleFactor).toFixed(2)));
  const titleBoxPadding = Math.max(6, Math.round(layout.titleFontSize * 0.24));
  const subBoxPadding = Math.max(5, Math.round(layout.subtextFontSize * 0.24));

  const titlePrimaryColor = isGradientMask
    ? hexToAssColor("#FFFFFF", 1)
    : isGradientBase
      ? hexToAssColor("#000000", 0)
      : hexToAssColor(config.titleColor, 1);

  const subPrimaryColor = hexToAssColor(config.subtextColor, config.subtextOpacity);

  const outlineColor = isGradientMask
    ? hexToAssColor("#000000", 0)
    : config.boxEnabled
      ? hexToAssColor(config.boxColor, config.boxOpacity)
      : hexToAssColor(config.outlineColor, 1);

  const subOutlineColor = config.boxEnabled
    ? hexToAssColor(config.boxColor, config.boxOpacity)
    : hexToAssColor(config.outlineColor, config.subtextOpacity);

  const backColor = isGradientMask
    ? hexToAssColor("#000000", 0)
    : hexToAssColor(config.shadowColor || "#000000", 0.7);

  const borderStyle = isGradientMask ? 1 : config.boxEnabled ? 3 : 1;
  const effectiveTitleOutline = isGradientMask
    ? 0
    : config.boxEnabled
      ? titleBoxPadding
      : outlinePx;
  const effectiveSubOutline = config.boxEnabled
    ? subBoxPadding
    : Number((outlinePx * 0.85).toFixed(2));
  const effectiveShadow = isGradientMask ? 0 : config.boxEnabled ? 0 : shadowPx;

  const titleBoldFlag = config.titleBold ? -1 : 0;
  const subBoldFlag = config.subtextBold ? -1 : 0;
  const alignCode = getAlignmentCode(config.align);
  const hasBaseDecoration = config.boxEnabled || outlinePx > 0 || shadowPx > 0;

  const anchorX = getAnchorXFromBox(width, config.x, config.maxWidthPct, config.align);
  const anchorY = Math.round(height * config.y);
  const slideDistPx = layout.titleFontSize * TITLE_CARD_SLIDE_OFFSET_MULT;
  const monochromeEmoji = config.monochromeEmoji !== false;

  const header = [
    "[Script Info]",
    `; Generated by Tayming Bai (${commentLabel})`,
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: TitleMain,${safeCardFont},${assTitleFontSize},${titlePrimaryColor},${titlePrimaryColor},${outlineColor},${backColor},${titleBoldFlag},0,0,0,100,100,0,0,${borderStyle},${effectiveTitleOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: TitleSub,${safeCardFont},${assSubFontSize},${subPrimaryColor},${subPrimaryColor},${subOutlineColor},${backColor},${subBoldFlag},0,0,0,100,100,0,0,${config.boxEnabled ? 3 : 1},${effectiveSubOutline},${config.boxEnabled ? 0 : shadowPx},${alignCode},20,20,20,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  if (layout.titleLines.length > 0 && (!isGradientBase || hasBaseDecoration)) {
    const titleY = Math.max(
      16,
      Math.min(height - 16, Math.round(anchorY + layout.titleCenterOffsetPx))
    );
    events.push(
      ...buildTitleCardEventsForBlock({
        layer: 2,
        styleName: "TitleMain",
        escapedText: formatAssTextWithEmoji(layout.titleText, safeCardFont, monochromeEmoji),
        anchorX,
        targetY: titleY,
        slideDistPx,
        startSec: timing.startSec,
        endSec: timing.endSec,
        enterSec: timing.enterSec,
        exitSec: timing.exitSec,
        transitionEffect: config.transitionEffect,
        transparentPrimaryFill: isGradientBase,
      })
    );
  }

  if (!isGradientMask && layout.subtextLines.length > 0) {
    const subY = Math.max(
      16,
      Math.min(height - 16, Math.round(anchorY + layout.subtextCenterOffsetPx))
    );
    events.push(
      ...buildTitleCardEventsForBlock({
        layer: 1,
        styleName: "TitleSub",
        escapedText: formatAssTextWithEmoji(layout.subtextText, safeCardFont, monochromeEmoji),
        anchorX,
        targetY: subY,
        slideDistPx,
        startSec: timing.startSec,
        endSec: timing.endSec,
        enterSec: timing.enterSec,
        exitSec: timing.exitSec,
        transitionEffect: config.transitionEffect,
        transparentPrimaryFill: false,
      })
    );
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file for the optional Title Card
 * (Main Title + optional Subtext) with 1:1 layout, transitions, timing, and dual-pass
 * gradient support matching the live browser preview.
 * Returns null when the Title Card should not render (disabled, empty, or skipped).
 */
export function generateTitleCardAss(opts: TitleCardAssOptions): string | null {
  const clipCues = resolveClipCuesForCard(opts);
  const timing = resolveTitleCardTiming({
    config: opts.config,
    text: opts.text,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: opts.clipDurationSec,
    lyricsEnabled: opts.lyricsEnabled,
  });

  return renderCardAssDocument({
    commentLabel: "Title Card",
    config: opts.config,
    text: opts.text,
    timing,
    width: opts.width,
    height: opts.height,
    renderPass: opts.renderPass ?? "full",
    fontMetricScales: opts.fontMetricScales,
  });
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file for the optional End Card
 * (Main Heading + optional Subtext) timed cleanly to the outro with 1:1 preview parity.
 * Returns null when the End Card should not render (disabled, empty, or skipped).
 */
export function generateEndCardAss(opts: EndCardAssOptions): string | null {
  const clipCues = resolveClipCuesForCard(opts);
  const timing = resolveEndCardTiming({
    config: opts.config,
    text: opts.text,
    shiftedCues: clipCues,
    clipStartSec: 0,
    clipDurationSec: opts.clipDurationSec,
    lyricsEnabled: opts.lyricsEnabled,
  });

  return renderCardAssDocument({
    commentLabel: "End Card",
    config: opts.config,
    text: opts.text,
    timing,
    width: opts.width,
    height: opts.height,
    renderPass: opts.renderPass ?? "full",
    fontMetricScales: opts.fontMetricScales,
  });
}
