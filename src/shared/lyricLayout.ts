import { getBundledFontDefinition } from "./fonts.js";

export const INACTIVE_SCALE = 0.78;
export const ACTIVE_LINE_HEIGHT_MULT = 1.22;
export const INACTIVE_LINE_HEIGHT_MULT = ACTIVE_LINE_HEIGHT_MULT * INACTIVE_SCALE;
export const SLOT_GAP_MULT = 0.42;

const MONOSPACE_FONTS = new Set([
  "courier new",
  "consolas",
  "lucida console",
  "menlo",
  "monaco",
  "cascadia code",
  "cascadia mono",
  "jetbrains mono",
  "fira code",
  "monospace",
]);

/**
 * Estimates average character width as a fraction of fontSizePx.
 * Kept conservative enough that balanced wrapped lines never unexpectedly
 * soft-wrap a second time inside CSS or libass containers.
 */
function getCharWidthFactor(fontFamily: string, bold: boolean): number {
  const bundled = getBundledFontDefinition(fontFamily);
  if (bundled) {
    return bold ? bundled.charWidthFactor.bold : bundled.charWidthFactor.regular;
  }
  const key = (fontFamily || "").trim().toLowerCase();
  if (MONOSPACE_FONTS.has(key)) {
    return bold ? 0.62 : 0.6;
  }
  if (key === "verdana" || key === "georgia" || key === "arial black") {
    return bold ? 0.58 : 0.54;
  }
  if (key === "impact") {
    return 0.46;
  }
  return bold ? 0.54 : 0.5;
}

/**
 * Resolution-independent character budget per line for a given aspect ratio / dimensions
 * and typography settings. Returns the exact same budget on 720p, 1080p, and any browser
 * preview stage size so Preview and FFmpeg ASS export break at identical word boundaries.
 */
export function computeMaxCharsPerLine(params: {
  width: number;
  height: number;
  fontSizePx: number;
  maxWidthPct: number;
  bold: boolean;
  fontFamily: string;
}): number {
  const safeW = Math.max(1, params.width);
  const safeH = Math.max(1, params.height);
  const shortEdge = Math.min(safeW, safeH);
  const refWidth = (safeW / shortEdge) * 1080;
  const maxWidthPx = refWidth * Math.max(0.2, Math.min(1, params.maxWidthPct));
  const safeFont = Math.max(12, params.fontSizePx);
  const charWidth = safeFont * getCharWidthFactor(params.fontFamily, params.bold);
  return Math.max(10, Math.floor(maxWidthPx / charWidth));
}

/**
 * Wraps a single paragraph (no newlines) into the minimum number of lines <= maxCharsPerLine
 * while balancing line lengths via squared-raggedness dynamic programming.
 * Never drops words and never splits individual words unless a word alone exceeds the limit.
 */
function wrapParagraphBalanced(paragraph: string, maxCharsPerLine: number): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];
  const words = trimmed.split(/\s+/);
  if (words.length <= 1 || trimmed.length <= maxCharsPerLine) {
    return [words.join(" ")];
  }

  const limit = Math.max(1, maxCharsPerLine);
  const n = words.length;

  // Prefix lengths (character count of words[i..j] joined by single spaces)
  const wordLens = words.map((w) => w.length);
  const lineLength = (i: number, j: number): number => {
    let sum = j - i; // spaces between words
    for (let k = i; k <= j; k++) sum += wordLens[k];
    return sum;
  };

  // 1. Greedy minimum line count (optimal minimum number of lines for word-wrapping)
  let minLines = 1;
  let currLen = wordLens[0];
  for (let i = 1; i < n; i++) {
    if (currLen + 1 + wordLens[i] > limit) {
      minLines += 1;
      currLen = wordLens[i];
    } else {
      currLen += 1 + wordLens[i];
    }
  }

  if (minLines === 1) {
    return [words.join(" ")];
  }

  const totalChars = lineLength(0, n - 1);
  const idealLineLen = (totalChars - (minLines - 1)) / minLines;

  // 2. DP: partition words[0..n-1] into exactly minLines lines minimizing sum((len - ideal)^2)
  // dp[l][i] = min cost to place words[0..i-1] into l lines
  const INF = Number.POSITIVE_INFINITY;
  const dp: number[][] = Array.from({ length: minLines + 1 }, () => Array(n + 1).fill(INF));
  const prevBreak: number[][] = Array.from({ length: minLines + 1 }, () => Array(n + 1).fill(-1));
  dp[0][0] = 0;

  for (let l = 1; l <= minLines; l++) {
    for (let end = l; end <= n; end++) {
      for (let start = l - 1; start < end; start++) {
        if (dp[l - 1][start] === INF) continue;
        const len = lineLength(start, end - 1);
        const isSingleWord = end - start === 1;
        if (len > limit && !isSingleWord) continue;

        const diff = len - idealLineLen;
        // Slight penalty for single-word short orphans on the final line
        const orphanPenalty =
          l === minLines && isSingleWord && wordLens[start] <= 4 && n >= 4 ? 36 : 0;
        const cost = dp[l - 1][start] + diff * diff + orphanPenalty;
        if (cost < dp[l][end]) {
          dp[l][end] = cost;
          prevBreak[l][end] = start;
        }
      }
    }
  }

  // Fallback to greedy if DP couldn't find exact partition (defensive guard)
  if (dp[minLines][n] === INF) {
    const greedy: string[] = [];
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > limit && current) {
        greedy.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) greedy.push(current);
    return greedy;
  }

  // Reconstruct balanced lines
  const result: string[] = [];
  let cursor = n;
  for (let l = minLines; l >= 1; l--) {
    const start = prevBreak[l][cursor];
    result.unshift(words.slice(start, cursor).join(" "));
    cursor = start;
  }
  return result;
}

/**
 * Wraps lyric text while honoring explicit manual line breaks (`\n`).
 * Each manual paragraph is kept separate and balanced-wrapped only if it exceeds maxCharsPerLine.
 */
export function wrapLyricText(text: string, maxCharsPerLine: number): string[] {
  const normalized = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  const paragraphs = normalized.split("\n");
  const out: string[] = [];
  for (const para of paragraphs) {
    const wrapped = wrapParagraphBalanced(para, maxCharsPerLine);
    if (wrapped.length > 0) {
      out.push(...wrapped);
    }
  }
  return out;
}

/**
 * Vertical height of a multi-line lyric block in units of activeFontSize.
 */
export function computeBlockHeightUnits(lineCount: number, scale = 1): number {
  return Math.max(1, lineCount) * ACTIVE_LINE_HEIGHT_MULT * scale;
}

/**
 * Center Y offset (in units of activeFontSize, negative = above active) for the Previous cue
 * so its bottom edge clears the top edge of the Active cue by SLOT_GAP_MULT.
 */
export function computePrevCenterOffsetUnits(activeLines: number, prevLines: number): number {
  const activeHalf = computeBlockHeightUnits(activeLines, 1) / 2;
  const prevHalf = computeBlockHeightUnits(prevLines, INACTIVE_SCALE) / 2;
  return -(activeHalf + SLOT_GAP_MULT + prevHalf);
}

/**
 * Center Y offset (in units of activeFontSize, positive = below active) for the Next cue
 * so its top edge clears the bottom edge of the Active cue by SLOT_GAP_MULT.
 */
export function computeNextCenterOffsetUnits(activeLines: number, nextLines: number): number {
  const activeHalf = computeBlockHeightUnits(activeLines, 1) / 2;
  const nextHalf = computeBlockHeightUnits(nextLines, INACTIVE_SCALE) / 2;
  return activeHalf + SLOT_GAP_MULT + nextHalf;
}
