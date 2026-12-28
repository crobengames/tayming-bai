import type { LyricCue, LyricsStyleConfig, TextAlign } from "../../src/shared/types.js";
import { applyOffset, sanitizeCues } from "../../src/shared/subtitles.js";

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
  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  const assAlpha = Math.round((1 - clampedOpacity) * 255)
    .toString(16)
    .toUpperCase()
    .padStart(2, "0");

  return `&H${assAlpha}${b}${g}${r}`;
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
  if (align === "left") return 4; // middle-left anchor at \pos(x,y)
  if (align === "right") return 6; // middle-right anchor at \pos(x,y)
  return 5; // middle-center anchor at \pos(x,y)
}

function getAnchorX(width: number, style: LyricsStyleConfig): number {
  const centerX = width * style.x;
  const maxW = width * style.maxWidthPct;
  if (style.align === "left") return Math.round(Math.max(16, centerX - maxW / 2));
  if (style.align === "right") return Math.round(Math.min(width - 16, centerX + maxW / 2));
  return Math.round(centerX);
}

function wrapTextLines(text: string, maxCharsPerLine: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1 || text.length <= maxCharsPerLine) return text;

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxCharsPerLine && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  // Avoid a tiny orphan word on the second line by balancing into two even halves
  if (lines.length === 2 && lines[1].split(/\s+/).length === 1 && lines[1].length <= 4 && words.length >= 4) {
    const totalLen = text.length;
    let bestIdx = 1;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (let i = 1; i < words.length; i++) {
      const leftLen = words.slice(0, i).join(" ").length;
      const rightLen = totalLen - leftLen - 1;
      const diff = Math.abs(leftLen - rightLen);
      if (diff < bestDiff && leftLen <= maxCharsPerLine && rightLen <= maxCharsPerLine) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestDiff < Number.POSITIVE_INFINITY) {
      return `${words.slice(0, bestIdx).join(" ")}\n${words.slice(bestIdx).join(" ")}`;
    }
  }

  return lines.join("\n");
}

export interface AssOptions {
  cues: LyricCue[];
  style: LyricsStyleConfig;
  width: number;
  height: number;
  offsetMs: number;
  maxDurationSec?: number;
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file matched to output dimensions.
 */
export function generateAssSubtitle(opts: AssOptions): string {
  const { style, width, height, offsetMs, maxDurationSec } = opts;
  const cues = applyOffset(sanitizeCues(opts.cues, maxDurationSec), offsetMs, maxDurationSec);

  // Scale font size consistently relative to the short edge (1080p reference)
  const scaleFactor = Math.min(width, height) / 1080;
  const activeFontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
  const dimFontSize = Math.max(12, Math.round(activeFontSize * 0.78));
  const outlinePx = Math.max(0, Number((style.outlineWidth * scaleFactor).toFixed(2)));
  const shadowPx = Math.max(0, Number((style.shadowDepth * scaleFactor).toFixed(2)));
  const boxPadding = Math.max(6, Math.round(activeFontSize * 0.28));

  const primaryColor = hexToAssColor(style.textColor, 1);
  const dimColor = hexToAssColor(style.textColor, 0.42);
  const outlineColor = style.boxEnabled
    ? hexToAssColor(style.boxColor, style.boxOpacity)
    : hexToAssColor(style.outlineColor, 1);
  const dimOutlineColor = style.boxEnabled
    ? hexToAssColor(style.boxColor, style.boxOpacity * 0.55)
    : hexToAssColor(style.outlineColor, 0.5);
  const backColor = hexToAssColor("#000000", 0.55);

  const borderStyle = style.boxEnabled ? 3 : 1;
  const effectiveOutline = style.boxEnabled ? boxPadding : outlinePx;
  const effectiveShadow = style.boxEnabled ? 0 : shadowPx;
  const boldFlag = style.bold ? -1 : 0;
  const alignCode = getAlignmentCode(style.align);

  const anchorX = getAnchorX(width, style);
  const anchorY = Math.round(height * style.y);
  const lineSpacingY = Math.round(activeFontSize * 1.48);

  // Approximate character width for safe wrapping inside maxWidthPct
  const maxWidthPx = width * style.maxWidthPct;
  const approxCharWidth = activeFontSize * 0.49;
  const maxChars = Math.max(14, Math.floor(maxWidthPx / approxCharWidth));

  const fadeMs = Math.max(0, Math.round(style.fadeMs));
  const fadeTag = fadeMs > 0 ? `\\fad(${fadeMs},${fadeMs})` : "";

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
    `Style: Active,${style.fontFamily},${activeFontSize},${primaryColor},${primaryColor},${outlineColor},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${effectiveOutline},${effectiveShadow},${alignCode},20,20,20,1`,
    `Style: Context,${style.fontFamily},${dimFontSize},${dimColor},${dimColor},${dimOutlineColor},${backColor},0,0,0,0,100,100,0,0,${borderStyle},${Math.max(0, borderStyle === 3 ? Math.round(boxPadding * 0.7) : Number((outlinePx * 0.75).toFixed(2)))},${effectiveShadow},${alignCode},20,20,20,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const start = formatAssTime(cue.startSec);
    const end = formatAssTime(cue.endSec);

    const activeWrapped = escapeAssText(wrapTextLines(cue.text, maxChars));
    events.push(
      `Dialogue: 2,${start},${end},Active,,0,0,0,,{${fadeTag}\\pos(${anchorX},${anchorY})}${activeWrapped}`
    );

    if (style.displayMode === "three-line") {
      if (i > 0) {
        const prevText = escapeAssText(wrapTextLines(cues[i - 1].text, Math.round(maxChars * 1.18)));
        const prevY = Math.max(Math.round(dimFontSize), anchorY - lineSpacingY);
        events.push(
          `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${prevY})}${prevText}`
        );
      }
      if (i < cues.length - 1) {
        const nextText = escapeAssText(wrapTextLines(cues[i + 1].text, Math.round(maxChars * 1.18)));
        const nextY = Math.min(height - Math.round(dimFontSize), anchorY + lineSpacingY);
        events.push(
          `Dialogue: 1,${start},${end},Context,,0,0,0,,{${fadeTag}\\pos(${anchorX},${nextY})}${nextText}`
        );
      }
    }
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}
