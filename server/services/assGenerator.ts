import type { LyricCue, LyricsStyleConfig, TextAlign } from "../../src/shared/types.js";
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

function getAlignmentCode(align: TextAlign): number {
  if (align === "left") return 4;
  if (align === "right") return 6;
  return 5;
}

function getAnchorX(width: number, style: LyricsStyleConfig): number {
  const centerX = width * style.x;
  const maxW = width * style.maxWidthPct;
  if (style.align === "left") return Math.round(Math.max(16, centerX - maxW / 2));
  if (style.align === "right") return Math.round(Math.min(width - 16, centerX + maxW / 2));
  return Math.round(centerX);
}

/**
 * libass / VSFilter interprets ASS Fontsize as total cell height (WinAscent + WinDescent),
 * whereas CSS font-size is the em-square height. Multiplying CSS px by each font's
 * (WinAscent + WinDescent) / UnitsPerEm ratio makes exported lyrics match the browser preview 1:1.
 */
const ASS_FONT_METRIC_SCALE: Record<string, number> = {
  "segoe ui": 1.33,
  arial: 1.12,
  "trebuchet ms": 1.16,
  verdana: 1.22,
  georgia: 1.14,
  calibri: 1.22,
  impact: 1.22,
  "courier new": 1.13,
};

export function getAssFontMetricScale(fontFamily: string): number {
  return ASS_FONT_METRIC_SCALE[(fontFamily || "").trim().toLowerCase()] ?? 1.2;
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
  renderPass?: AssRenderPass;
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
  const cues = hasTrim
    ? clipCuesToRange(
        fullShifted,
        opts.trimStartSec ?? 0,
        opts.trimEndSec ??
          maxDurationSec ??
          fullShifted.reduce((max, c) => Math.max(max, c.endSec), 0)
      )
    : fullShifted;

  const scaleFactor = Math.min(width, height) / 1080;
  const activeFontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
  const dimFontSize = Math.max(12, Math.round(activeFontSize * INACTIVE_SCALE));
  const fontMetricScale = getAssFontMetricScale(style.fontFamily);
  const assActiveFontSize = Math.max(16, Math.round(activeFontSize * fontMetricScale));
  const assDimFontSize = Math.max(12, Math.round(dimFontSize * fontMetricScale));
  const outlinePx = Math.max(0, Number((style.outlineWidth * scaleFactor).toFixed(2)));
  const shadowPx = Math.max(0, Number((style.shadowDepth * scaleFactor).toFixed(2)));
  const boxPadding = Math.max(6, Math.round(activeFontSize * 0.28));

  const inactiveOp = Math.max(0.15, Math.min(0.85, style.inactiveOpacity ?? 0.42));
  const transitionEffect = style.transitionEffect ?? "fade";
  const transitionMs = Math.max(0, Math.round(style.transitionMs ?? style.fadeMs ?? 280));

  const solidPrimaryColor = hexToAssColor(style.textColor, 1);
  const activePrimaryColor = isGradientMask
    ? hexToAssColor("#FFFFFF", 1)
    : isGradientBase
      ? hexToAssColor("#000000", 0)
      : solidPrimaryColor;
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

  const borderStyle = isGradientMask ? 1 : style.boxEnabled ? 3 : 1;
  const effectiveOutline = isGradientMask ? 0 : style.boxEnabled ? boxPadding : outlinePx;
  const effectiveShadow = isGradientMask ? 0 : style.boxEnabled ? 0 : shadowPx;
  const boldFlag = style.bold ? -1 : 0;
  const alignCode = getAlignmentCode(style.align);
  const hasBaseActiveDecoration = style.boxEnabled || outlinePx > 0 || shadowPx > 0;

  const anchorX = getAnchorX(width, style);
  const anchorY = Math.round(height * style.y);

  const maxChars = computeMaxCharsPerLine({
    width,
    height,
    fontSizePx: style.fontSizePx,
    maxWidthPct: style.maxWidthPct,
    bold: style.bold,
    fontFamily: style.fontFamily,
  });

  // Pre-wrap every cue once so line breaks stay identical across Next -> Active -> Prev
  const wrappedCues = cues.map((cue) => {
    const lines = wrapLyricText(cue.text, maxChars);
    return {
      cue: { ...cue, text: lines.join("\n") },
      lineCount: Math.max(1, lines.length),
    };
  });
  const lineCounts = wrappedCues.map((w) => w.lineCount);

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
    `Style: Active,${style.fontFamily},${assActiveFontSize},${activePrimaryColor},${activePrimaryColor},${outlineColor},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${effectiveOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: ScrollContext,${style.fontFamily},${assActiveFontSize},${solidPrimaryColor},${solidPrimaryColor},${outlineColor},${backColor},0,0,0,0,100,100,0,0,${borderStyle},${effectiveOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: Context,${style.fontFamily},${assDimFontSize},${dimColor},${dimColor},${dimOutlineColor},${backColor},0,0,0,0,100,100,0,0,${borderStyle},${Math.max(0, borderStyle === 3 ? Math.round(boxPadding * 0.7) : Number((outlinePx * 0.75).toFixed(2)))},${effectiveShadow},${alignCode},20,20,20,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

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
      const wrapped = escapeAssText(tr.text);

      const moveTag =
        y1 === y2 ? `\\pos(${anchorX},${y2})` : `\\move(${anchorX},${y1},${anchorX},${y2},0,${animMs})`;

      let transformTag: string;
      if (isGradientBase && isActiveTrack) {
        // Keep primary fill transparent (\1a&HFF&) while animating stroke/box (\3a) & shadow (\4a)
        transformTag =
          scale1 === scale2 && alpha1 === alpha2
            ? `\\fscx${scale2}\\fscy${scale2}\\1a&HFF&\\3a&H${alpha2}&\\4a&H${alpha2}&`
            : `\\fscx${scale1}\\fscy${scale1}\\1a&HFF&\\3a&H${alpha1}&\\4a&H${alpha1}&\\t(0,${animMs},\\fscx${scale2}\\fscy${scale2}\\3a&H${alpha2}&\\4a&H${alpha2}&)`;
      } else {
        transformTag =
          scale1 === scale2 && alpha1 === alpha2
            ? `\\fscx${scale2}\\fscy${scale2}\\alpha&H${alpha2}&`
            : `\\fscx${scale1}\\fscy${scale1}\\alpha&H${alpha1}&\\t(0,${animMs},\\fscx${scale2}\\fscy${scale2}\\alpha&H${alpha2}&)`;
      }

      const styleName = isActiveTrack ? "Active" : "ScrollContext";
      events.push(
        `Dialogue: ${layer},${start},${end},${styleName},,0,0,0,,{${fadTag}${moveTag}${transformTag}}${wrapped}`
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
      const activeWrapped = escapeAssText(curr.cue.text);
      events.push(
        `Dialogue: 2,${start},${end},Active,,0,0,0,,{${fadeTag}\\pos(${anchorX},${anchorY})}${activeWrapped}`
      );
    }

    if (showPrev && i > 0) {
      const prev = wrappedCues[i - 1];
      const prevText = escapeAssText(prev.cue.text);
      const prevOffsetY = computePrevCenterOffsetUnits(curr.lineCount, prev.lineCount) * activeFontSize;
      const prevY = Math.max(Math.round(dimFontSize), Math.round(anchorY + prevOffsetY));
      events.push(
        `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${prevY})}${prevText}`
      );
    }
    if (showNext && i < wrappedCues.length - 1) {
      const next = wrappedCues[i + 1];
      const nextText = escapeAssText(next.cue.text);
      const nextOffsetY = computeNextCenterOffsetUnits(curr.lineCount, next.lineCount) * activeFontSize;
      const nextY = Math.min(height - Math.round(dimFontSize), Math.round(anchorY + nextOffsetY));
      events.push(
        `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${nextY})}${nextText}`
      );
    }
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}
