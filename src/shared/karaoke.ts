import {
  MAX_KARAOKE_LEAD_IN_MS,
  MIN_KARAOKE_LEAD_IN_MS,
  type KaraokeEffectMode,
  type KaraokeTimingUnit,
  type LyricCue,
  type LyricWordTiming,
} from "./types.js";
import { round3 } from "./colorUtils.js";
import { ACTIVE_LINE_HEIGHT_MULT, computeBlockHeightUnits } from "./lyricLayout.js";
import { estimateTokenWeight, syllabifyWord } from "./syllabifier.js";

export const KARAOKE_COLOR_SWATCHES: ReadonlyArray<{
  id: string;
  label: string;
  hex: string;
}> = [
  { id: "videoke-blue", label: "Videoke Blue", hex: "#00b4ff" },
  { id: "gold-yellow", label: "Gold Yellow", hex: "#ffd400" },
  { id: "brand-orange", label: "Brand Orange", hex: "#ff6600" },
  { id: "magenta-pink", label: "Female Pink", hex: "#ff4da6" },
  { id: "duet-green", label: "Duet Green", hex: "#00dd55" },
  { id: "neon-purple", label: "Neon Purple", hex: "#a855f7" },
] as const;

export const VIDEOKE_GAP_THRESHOLD_SEC = 4.0;
export const VIDEOKE_EARLY_PREVIEW_SEC = 2.8;
export const VIDEOKE_POST_HOLD_SEC = 0.25;
export const VIDEOKE_LINE_HEIGHT_MULT = 1.3;
export const VIDEOKE_LANE_GAP_MULT = 0.65;
export const COUNTDOWN_MIN_INTRO_SEC = 1.5;
export const COUNTDOWN_GAP_THRESHOLD_SEC = 4.0;
export const COUNTDOWN_BEAT_SEC = 0.8;
export const COUNTDOWN_TOTAL_DOTS = 3;

export interface KaraokeToken {
  text: string;
  startSec: number;
  endSec: number;
  isWhitespace: boolean;
}

export interface KaraokeWrappedLine {
  lineIndex: number;
  text: string;
  tokens: KaraokeToken[];
  startSec: number;
  endSec: number;
}

export interface KaraokeEvaluatedToken extends KaraokeToken {
  /** 0 = completely unsung, 1 = completely sung, (0..1) = actively sweeping in wipe mode */
  progress: number;
}

export interface KaraokeEvaluatedLine {
  lineIndex: number;
  text: string;
  tokens: KaraokeEvaluatedToken[];
  /** Approximate horizontal sweep fraction [0..1] across the whole line (used for gradient masks) */
  sweepFraction: number;
}

export interface VideokeSlotTrack {
  key: string;
  cueIndex: number;
  lane: 0 | 1; // 0 = Top lane (even cues), 1 = Bottom lane (odd cues)
  cue: LyricCue;
  text: string;
  lineCount: number;
  displayStartSec: number;
  displayEndSec: number;
  singStartSec: number;
  singEndSec: number;
  yUnits: number;
  fadeInSec: number;
  fadeOutSec: number;
}

export interface EvaluatedVideokeSlot {
  key: string;
  cueIndex: number;
  lane: 0 | 1;
  cue: LyricCue;
  text: string;
  lineCount: number;
  yUnits: number;
  opacity: number;
  isSinging: boolean;
  isFinished: boolean;
}

export interface KaraokeCountdownWindow {
  key: string;
  cueIndex: number;
  startSec: number;
  endSec: number;
  beatSec: number;
  totalDots: number;
  /** Vertical center offset (in units of activeFontSize, negative = above active block) */
  yUnits: number;
}

export interface EvaluatedCountdown {
  key: string;
  activeDots: number; // 3 -> 2 -> 1
  totalDots: number;
  yUnits: number;
  opacity: number;
}

function normalizeTokenComparison(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Strips punctuation and normalizes quotes/dashes for tolerant alignment comparison
 * so Gemini word timestamps are still honored when punctuation (`,`, `.`, `!`, `?`, quotes)
 * is omitted or formatted differently inside `cue.words`.
 */
function normalizeAlnumForComparison(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();
}

function tokensMatchTolerantly(a: string, b: string): boolean {
  const alnumA = normalizeAlnumForComparison(a);
  const alnumB = normalizeAlnumForComparison(b);
  if (alnumA.length > 0 || alnumB.length > 0) {
    return alnumA === alnumB;
  }
  return normalizeTokenComparison(a) === normalizeTokenComparison(b);
}

/**
 * Checks whether a cue's optional custom `words` array matches the words in `cue.text`
 * (tolerating punctuation differences such as commas/periods omitted by AI aligners).
 * If the user edited `cue.text` manually so actual words diverge, returns false so the karaoke
 * engine falls back cleanly to auto-estimated timings instead of rendering mismatched text.
 */
export function areCueWordsAligned(text: string, words?: LyricWordTiming[]): boolean {
  if (!Array.isArray(words) || words.length === 0) return false;
  const textWords = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (textWords.length === 0) return false;

  // Case 1: 1-to-1 word match (punctuation-tolerant)
  if (words.length === textWords.length) {
    const exactOrTolerant = words.every((w, idx) => tokensMatchTolerantly(w.text, textWords[idx]));
    if (exactOrTolerant) return true;
  }

  // Case 2: Custom syllable-level or split-hyphen tokens (joining alphanumerics matches text)
  const joinedWordsAlnum = normalizeAlnumForComparison(words.map((w) => w.text).join(""));
  const joinedTextAlnum = normalizeAlnumForComparison(text);
  if (joinedWordsAlnum.length > 0 && joinedWordsAlnum === joinedTextAlnum) {
    return true;
  }

  const joinedWords = normalizeTokenComparison(words.map((w) => w.text).join("")).replace(/\s+/g, "");
  const joinedText = normalizeTokenComparison(text).replace(/\s+/g, "");
  return joinedWords.length > 0 && joinedWords === joinedText;
}

/**
 * Distributes [startSec, endSec] across all whitespace-delimited words in `text`,
 * weighted by phonetic syllable count and punctuation pauses.
 */
export function estimateWordTimings(
  text: string,
  startSec: number,
  endSec: number
): LyricWordTiming[] {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];

  const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const safeEnd = Math.max(safeStart + 0.05, Number.isFinite(endSec) ? endSec : safeStart + 1);
  const totalDur = safeEnd - safeStart;

  const weights = words.map((w) => {
    const syls = syllabifyWord(w);
    return syls.reduce((acc, s) => acc + estimateTokenWeight(s), 0);
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || words.length;

  const out: LyricWordTiming[] = [];
  let cursor = safeStart;
  for (let i = 0; i < words.length; i++) {
    const dur = (weights[i] / totalWeight) * totalDur;
    const nextEnd = i === words.length - 1 ? safeEnd : round3(Math.min(safeEnd, cursor + dur));
    out.push({
      text: words[i],
      startSec: round3(cursor),
      endSec: Math.max(round3(cursor + 0.02), nextEnd),
    });
    cursor = nextEnd;
  }
  return out;
}

/**
 * Subdivides a single timed word into phonetic syllable tokens across [word.startSec, word.endSec].
 */
export function subdivideWordToSyllables(word: LyricWordTiming): LyricWordTiming[] {
  const syls = syllabifyWord(word.text);
  if (syls.length <= 1) {
    return [{ ...word }];
  }

  const start = Math.max(0, word.startSec);
  const end = Math.max(start + 0.02, word.endSec);
  const totalDur = end - start;
  const weights = syls.map((s) => estimateTokenWeight(s));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || syls.length;

  const out: LyricWordTiming[] = [];
  let cursor = start;
  for (let i = 0; i < syls.length; i++) {
    const dur = (weights[i] / totalWeight) * totalDur;
    const nextEnd = i === syls.length - 1 ? end : round3(Math.min(end, cursor + dur));
    out.push({
      text: syls[i],
      startSec: round3(cursor),
      endSec: Math.max(round3(cursor + 0.01), nextEnd),
    });
    cursor = nextEnd;
  }
  return out;
}

/**
 * Resolves timed tokens for a cue (respecting custom `cue.words` when aligned,
 * re-attaching original cue punctuation on 1-to-1 word matches, or estimating cleanly
 * from `[cue.startSec, cue.endSec]`), then expands into per-word or per-syllable timed units.
 */
export function resolveCueKaraokeUnits(
  cue: LyricCue,
  unit: KaraokeTimingUnit
): LyricWordTiming[] {
  const hasAlignedCustom = areCueWordsAligned(cue.text, cue.words);

  if (hasAlignedCustom && cue.words) {
    const textWords = cue.text
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const isOneToOneWordMatch =
      cue.words.length === textWords.length &&
      cue.words.every((w, idx) => tokensMatchTolerantly(w.text, textWords[idx]));
    const isAlreadySyllableSplit = cue.words.length > textWords.length;

    // Re-attach exact display text (including punctuation & capitalization) on 1-to-1 word matches
    const normalizedCustom = cue.words.map((w, idx) => ({
      text: isOneToOneWordMatch ? textWords[idx] : w.text,
      startSec: round3(Math.max(0, w.startSec)),
      endSec: round3(Math.max(w.startSec + 0.02, w.endSec)),
    }));

    if (unit === "word" || isAlreadySyllableSplit) {
      return normalizedCustom;
    }

    return normalizedCustom.flatMap((w) => subdivideWordToSyllables(w));
  }

  const estimatedWords = estimateWordTimings(cue.text, cue.startSec, cue.endSec);
  if (unit === "word") {
    return estimatedWords;
  }
  return estimatedWords.flatMap((w) => subdivideWordToSyllables(w));
}

/**
 * Maps a cue's karaoke units onto pre-wrapped display lines (`wrapLyricText`) while preserving
 * exact characters, spaces, and line breaks, and applying the signed `leadInMs` timing shift
 * (`+` = earlier anticipation, `-` = delayed later).
 */
export function buildKaraokeLinesForCue(params: {
  cue: LyricCue;
  wrappedLines: string[];
  unit: KaraokeTimingUnit;
  leadInMs?: number;
}): KaraokeWrappedLine[] {
  const { cue, wrappedLines, unit } = params;
  if (wrappedLines.length === 0) return [];

  const leadInSec =
    Math.max(MIN_KARAOKE_LEAD_IN_MS, Math.min(MAX_KARAOKE_LEAD_IN_MS, params.leadInMs ?? 0)) /
    1000;
  const rawUnits = resolveCueKaraokeUnits(cue, unit);

  // Build flat stream of character-aligned karaoke tokens by walking each wrapped line
  // and matching consecutive timed units onto the non-whitespace runs of that line.
  const units = rawUnits.map((u) => {
    const startSec = round3(Math.max(0, u.startSec - leadInSec));
    const endSec = round3(Math.max(startSec + 0.02, u.endSec - leadInSec));
    return {
      text: u.text,
      startSec,
      endSec,
    };
  });

  let unitIdx = 0;
  let unitCharOffset = 0;

  const result: KaraokeWrappedLine[] = [];

  for (let lineIndex = 0; lineIndex < wrappedLines.length; lineIndex++) {
    const lineText = wrappedLines[lineIndex];
    const tokens: KaraokeToken[] = [];
    let pos = 0;

    while (pos < lineText.length) {
      // Capture whitespace run cleanly and bind it to the end of the previous token
      if (/\s/.test(lineText[pos])) {
        let wsEnd = pos + 1;
        while (wsEnd < lineText.length && /\s/.test(lineText[wsEnd])) {
          wsEnd++;
        }
        const wsText = lineText.slice(pos, wsEnd);
        const prev = tokens[tokens.length - 1];
        const wsTime = prev ? prev.endSec : Math.max(0, cue.startSec - leadInSec);
        tokens.push({
          text: wsText,
          startSec: wsTime,
          endSec: wsTime,
          isWhitespace: true,
        });
        pos = wsEnd;
        continue;
      }

      // Advance past any fully consumed units
      while (unitIdx < units.length && unitCharOffset >= units[unitIdx].text.length) {
        unitIdx++;
        unitCharOffset = 0;
      }

      if (unitIdx >= units.length) {
        // Defensive tail fallback if line has extra trailing punctuation/characters
        const rest = lineText.slice(pos);
        const prev = tokens[tokens.length - 1];
        const tEnd = prev ? prev.endSec : round3(Math.max(0, cue.endSec - leadInSec));
        tokens.push({
          text: rest,
          startSec: Math.max(0, round3(tEnd - 0.02)),
          endSec: tEnd,
          isWhitespace: false,
        });
        break;
      }

      const currUnit = units[unitIdx];
      const remainingUnitText = currUnit.text.slice(unitCharOffset);

      // If cue text contains punctuation (e.g. hyphen or comma) omitted in sub-word custom units,
      // absorb it onto adjacent timing without shifting subsequent character alignment.
      const lineCh = lineText[pos];
      const unitCh = remainingUnitText[0];
      if (
        unitCh &&
        lineCh.toLowerCase() !== unitCh.toLowerCase() &&
        !/[\p{L}\p{N}]/u.test(lineCh) &&
        /[\p{L}\p{N}]/u.test(unitCh)
      ) {
        const prev = tokens[tokens.length - 1];
        const punctTime = prev ? prev.endSec : currUnit.startSec;
        tokens.push({
          text: lineCh,
          startSec: punctTime,
          endSec: punctTime,
          isWhitespace: false,
        });
        pos += 1;
        continue;
      }

      // Find end of current non-whitespace word in lineText
      let wordEnd = pos;
      while (wordEnd < lineText.length && !/\s/.test(lineText[wordEnd])) {
        wordEnd++;
      }
      const remainingLineRun = lineText.slice(pos, wordEnd);

      // Consume up to the smaller of remainingUnitText or remainingLineRun
      const takeLen = Math.min(remainingUnitText.length, remainingLineRun.length);
      const chunk = lineText.slice(pos, pos + takeLen);

      const fullLen = Math.max(1, currUnit.text.length);
      const fracStart = unitCharOffset / fullLen;
      const fracEnd = (unitCharOffset + takeLen) / fullLen;
      const uDur = Math.max(0.01, currUnit.endSec - currUnit.startSec);

      tokens.push({
        text: chunk,
        startSec: round3(currUnit.startSec + uDur * fracStart),
        endSec: round3(
          Math.max(currUnit.startSec + uDur * fracStart + 0.01, currUnit.startSec + uDur * fracEnd)
        ),
        isWhitespace: false,
      });

      pos += takeLen;
      unitCharOffset += takeLen;
    }

    const nonWs = tokens.filter((t) => !t.isWhitespace);
    const lineStart = nonWs.length > 0 ? nonWs[0].startSec : Math.max(0, cue.startSec - leadInSec);
    const lineEnd =
      nonWs.length > 0
        ? nonWs[nonWs.length - 1].endSec
        : Math.max(lineStart + 0.05, cue.endSec - leadInSec);

    result.push({
      lineIndex,
      text: lineText,
      tokens,
      startSec: lineStart,
      endSec: lineEnd,
    });
  }

  return result;
}

/**
 * Evaluates a single wrapped karaoke line at a playback timestamp for either
 * smooth left-to-right `wipe` or discrete `step` highlighting.
 */
export function evaluateKaraokeLineAtTime(
  line: KaraokeWrappedLine,
  playbackSec: number,
  mode: KaraokeEffectMode
): KaraokeEvaluatedLine {
  const totalChars = Math.max(1, line.text.length);
  let sweptChars = 0;

  const evaluatedTokens: KaraokeEvaluatedToken[] = line.tokens.map((tok) => {
    let progress = 0;
    if (playbackSec >= tok.endSec) {
      progress = 1;
    } else if (playbackSec >= tok.startSec) {
      if (mode === "step") {
        progress = 1;
      } else {
        const dur = Math.max(0.001, tok.endSec - tok.startSec);
        progress = Math.max(0, Math.min(1, (playbackSec - tok.startSec) / dur));
      }
    }

    sweptChars += tok.text.length * progress;
    return {
      ...tok,
      progress,
    };
  });

  return {
    lineIndex: line.lineIndex,
    text: line.text,
    tokens: evaluatedTokens,
    sweepFraction: Math.max(0, Math.min(1, sweptChars / totalChars)),
  };
}

/**
 * Evaluates all wrapped karaoke lines of a cue at a given playback timestamp.
 */
export function evaluateKaraokeCueAtTime(
  lines: KaraokeWrappedLine[],
  playbackSec: number,
  mode: KaraokeEffectMode
): KaraokeEvaluatedLine[] {
  return lines.map((line) => evaluateKaraokeLineAtTime(line, playbackSec, mode));
}

/**
 * Computes fixed Top/Bottom center offsets (in units of activeFontSize) anchored strictly
 * on opposite sides of the horizontal midline (y = 0):
 * - Top lane (lane 0) bottom edge always sits at `-VIDEOKE_LANE_GAP_MULT / 2`
 * - Bottom lane (lane 1) top edge always sits at `+VIDEOKE_LANE_GAP_MULT / 2`
 *
 * This mathematically guarantees Top and Bottom lanes NEVER overlap regardless of
 * line count (1, 2, 3, or 4+ wrapped lines) or which partner cue is currently paired with them.
 */
export function computeVideokeLaneYUnits(lane: 0 | 1, laneLineCount: number): number {
  const blockH = Math.max(1, laneLineCount) * VIDEOKE_LINE_HEIGHT_MULT;
  const offset = VIDEOKE_LANE_GAP_MULT / 2 + blockH / 2;
  return lane === 0 ? -offset : offset;
}

/**
 * Builds deterministic fixed Top/Bottom alternating slot tracks for `displayMode === "videoke-2line"`.
 * - Each musical phrase resets its first cue to Top lane (lane 0), then alternates Top (0) / Bottom (1).
 * - After intros or long instrumental breaks (>= 4s), both the first cue and its partner appear
 *   early (up to 2.8s before vocal entry) so the singer can read ahead.
 * - Enforces a strict non-overlap invariant per lane: at any timestamp, at most one cue is
 *   visible in Top lane and at most one cue is visible in Bottom lane.
 */
export function buildVideokeTwoLineTracks(
  wrappedCues: Array<{ cue: LyricCue; lineCount: number }>,
  transitionMs = 240
): VideokeSlotTrack[] {
  if (wrappedCues.length === 0) return [];

  const fadeSecBase = Math.max(0.08, Math.min(0.45, transitionMs / 1000));
  const n = wrappedCues.length;

  // Determine phrase boundaries (gaps > VIDEOKE_GAP_THRESHOLD_SEC start a fresh phrase)
  const startsNewPhrase: boolean[] = new Array(n).fill(false);
  const phrasePos: number[] = new Array(n).fill(0);
  const lanes: Array<0 | 1> = new Array(n).fill(0);
  startsNewPhrase[0] = true;
  phrasePos[0] = 0;
  lanes[0] = 0;

  for (let i = 1; i < n; i++) {
    const gap = wrappedCues[i].cue.startSec - wrappedCues[i - 1].cue.endSec;
    if (gap > VIDEOKE_GAP_THRESHOLD_SEC) {
      startsNewPhrase[i] = true;
      phrasePos[i] = 0;
    } else {
      phrasePos[i] = phrasePos[i - 1] + 1;
    }
    lanes[i] = phrasePos[i] % 2 === 0 ? 0 : 1;
  }

  const tracks: VideokeSlotTrack[] = [];

  for (let i = 0; i < n; i++) {
    const curr = wrappedCues[i];
    const lane = lanes[i];
    const prevSameLaneIdx =
      phrasePos[i] >= 2 ? i - 2 : -1;
    const nextSameLaneIdx =
      i + 2 < n && !startsNewPhrase[i + 1] && !startsNewPhrase[i + 2] ? i + 2 : -1;
    const prevSameLane = prevSameLaneIdx >= 0 ? wrappedCues[prevSameLaneIdx] : null;
    const nextSameLane = nextSameLaneIdx >= 0 ? wrappedCues[nextSameLaneIdx] : null;
    const nextCue = i + 1 < n && !startsNewPhrase[i + 1] ? wrappedCues[i + 1] : null;
    const prevCue = i > 0 ? wrappedCues[i - 1] : null;

    // 1. Determine displayStartSec (when this cue becomes visible in its fixed lane)
    let displayStartSec: number;
    if (startsNewPhrase[i]) {
      const earliestAllowed = prevCue ? prevCue.cue.endSec + VIDEOKE_POST_HOLD_SEC + 0.15 : 0;
      displayStartSec = Math.max(earliestAllowed, curr.cue.startSec - VIDEOKE_EARLY_PREVIEW_SEC);
    } else if (phrasePos[i] === 1) {
      // Second line of a fresh phrase appears alongside the first line for advance reading
      const firstOfPhrase = wrappedCues[i - 1];
      const beforePhrase = i >= 2 ? wrappedCues[i - 2] : null;
      const earliestAllowed = beforePhrase
        ? beforePhrase.cue.endSec + VIDEOKE_POST_HOLD_SEC + 0.15
        : 0;
      displayStartSec = Math.max(
        earliestAllowed,
        firstOfPhrase.cue.startSec - VIDEOKE_EARLY_PREVIEW_SEC
      );
    } else if (prevSameLane) {
      // Swap into this lane shortly after the previous cue in the SAME lane finished
      const afterPrevLane = prevSameLane.cue.endSec + VIDEOKE_POST_HOLD_SEC;
      displayStartSec = Math.min(curr.cue.startSec, afterPrevLane);
    } else {
      displayStartSec = Math.max(0, curr.cue.startSec - VIDEOKE_EARLY_PREVIEW_SEC);
    }

    // 2. Determine displayEndSec (when this cue leaves its lane)
    const phraseEndsHere = i === n - 1 || startsNewPhrase[i + 1];
    const partnerEndsPhrase = Boolean(nextCue && (i + 1 === n - 1 || startsNewPhrase[i + 2]));
    let displayEndSec: number;

    if (phraseEndsHere) {
      displayEndSec = curr.cue.endSec + Math.max(VIDEOKE_POST_HOLD_SEC, 0.4);
    } else if (nextSameLane) {
      // Hold briefly after finishing so completed color reads cleanly, then hand lane to i+2
      const desiredSwap = curr.cue.endSec + VIDEOKE_POST_HOLD_SEC;
      displayEndSec = Math.max(curr.cue.endSec, Math.min(nextSameLane.cue.startSec, desiredSwap));
    } else if (partnerEndsPhrase && nextCue) {
      displayEndSec = Math.max(
        curr.cue.endSec + VIDEOKE_POST_HOLD_SEC,
        Math.min(nextCue.cue.endSec + 0.4, curr.cue.endSec + 0.6)
      );
    } else {
      displayEndSec = curr.cue.endSec + VIDEOKE_POST_HOLD_SEC;
    }

    if (displayEndSec <= displayStartSec + 0.05) {
      displayEndSec = displayStartSec + 0.15;
    }

    const yUnits = computeVideokeLaneYUnits(lane, curr.lineCount);

    tracks.push({
      key: `vk_${lane}_${i}`,
      cueIndex: i,
      lane,
      cue: curr.cue,
      text: curr.cue.text,
      lineCount: curr.lineCount,
      displayStartSec: round3(displayStartSec),
      displayEndSec: round3(displayEndSec),
      singStartSec: curr.cue.startSec,
      singEndSec: curr.cue.endSec,
      yUnits,
      fadeInSec: 0,
      fadeOutSec: 0,
    });
  }

  // 3. Enforce strict per-lane non-overlap invariant & compute safe fade durations
  const lastTrackByLane: [VideokeSlotTrack | null, VideokeSlotTrack | null] = [null, null];
  for (const tr of tracks) {
    const prevInLane = lastTrackByLane[tr.lane];
    if (prevInLane && prevInLane.displayEndSec > tr.displayStartSec) {
      const boundary = round3(Math.max(prevInLane.singEndSec, Math.min(tr.singStartSec, tr.displayStartSec)));
      prevInLane.displayEndSec = Math.min(prevInLane.displayEndSec, boundary);
      if (tr.displayStartSec < prevInLane.displayEndSec) {
        tr.displayStartSec = prevInLane.displayEndSec;
      }
      if (tr.displayEndSec <= tr.displayStartSec + 0.05) {
        tr.displayEndSec = round3(tr.displayStartSec + 0.15);
      }
    }
    lastTrackByLane[tr.lane] = tr;
  }

  for (const tr of tracks) {
    const dur = Math.max(0.05, tr.displayEndSec - tr.displayStartSec);
    tr.fadeInSec = round3(Math.min(fadeSecBase, dur * 0.35));
    tr.fadeOutSec = round3(Math.min(fadeSecBase * 0.85, dur * 0.3));
  }

  return tracks;
}

/**
 * Evaluates all visible Top/Bottom videoke slots at a given playback timestamp.
 */
export function evaluateVideokeTracksAtTime(
  tracks: VideokeSlotTrack[],
  playbackSec: number,
  waitingOpacity = 0.85
): EvaluatedVideokeSlot[] {
  const out: EvaluatedVideokeSlot[] = [];
  const waitOp = Math.max(0.35, Math.min(1, waitingOpacity));

  for (const tr of tracks) {
    if (playbackSec < tr.displayStartSec || playbackSec >= tr.displayEndSec) continue;

    let fadeFactor = 1;
    const elapsed = playbackSec - tr.displayStartSec;
    if (tr.fadeInSec > 0 && elapsed < tr.fadeInSec) {
      fadeFactor = Math.min(fadeFactor, Math.max(0, elapsed / tr.fadeInSec));
    }
    const remaining = tr.displayEndSec - playbackSec;
    if (tr.fadeOutSec > 0 && remaining < tr.fadeOutSec) {
      fadeFactor = Math.min(fadeFactor, Math.max(0, remaining / tr.fadeOutSec));
    }

    const isSinging = playbackSec >= tr.singStartSec && playbackSec < tr.singEndSec;
    const isFinished = playbackSec >= tr.singEndSec;
    const baseOpacity = isSinging || isFinished ? 1 : waitOp;
    const opacity = Math.max(0, Math.min(1, baseOpacity * fadeFactor));
    if (opacity <= 0.005) continue;

    out.push({
      key: tr.key,
      cueIndex: tr.cueIndex,
      lane: tr.lane,
      cue: tr.cue,
      text: tr.text,
      lineCount: tr.lineCount,
      yUnits: tr.yUnits,
      opacity,
      isSinging,
      isFinished,
    });
  }

  return out;
}

/**
 * Computes classic Philippine videoke 3-beat countdown windows (`● ● ●` -> `● ●` -> `●`)
 * before vocal entry after song intros (>= 1.5s) and long instrumental breaks (>= 4.0s).
 */
export function buildKaraokeCountdowns(
  wrappedCues: Array<{ cue: LyricCue; lineCount: number }>,
  options?: {
    displayMode?: "single" | "current-next" | "three-line" | "videoke-2line";
    leadInMs?: number;
  }
): KaraokeCountdownWindow[] {
  if (wrappedCues.length === 0) return [];

  const mode = options?.displayMode ?? "three-line";
  const leadInSec =
    Math.max(MIN_KARAOKE_LEAD_IN_MS, Math.min(MAX_KARAOKE_LEAD_IN_MS, options?.leadInMs ?? 0)) /
    1000;
  const windows: KaraokeCountdownWindow[] = [];

  for (let i = 0; i < wrappedCues.length; i++) {
    const curr = wrappedCues[i];
    const targetEnd = round3(Math.max(0, curr.cue.startSec - leadInSec));

    let availableGap: number;
    if (i === 0) {
      availableGap = targetEnd;
      if (availableGap < COUNTDOWN_MIN_INTRO_SEC) continue;
    } else {
      const prev = wrappedCues[i - 1];
      availableGap = targetEnd - prev.cue.endSec;
      if (availableGap < COUNTDOWN_GAP_THRESHOLD_SEC) continue;
    }

    const desiredTotal = COUNTDOWN_BEAT_SEC * COUNTDOWN_TOTAL_DOTS; // 2.4s
    const totalDur = Math.min(desiredTotal, Math.max(COUNTDOWN_MIN_INTRO_SEC, availableGap - 0.3));
    const beatSec = round3(totalDur / COUNTDOWN_TOTAL_DOTS);
    const startSec = round3(Math.max(0, targetEnd - beatSec * COUNTDOWN_TOTAL_DOTS));

    if (targetEnd - startSec < 0.6) continue;

    // Position dots cleanly above the upcoming active line (or above Top lane in videoke-2line)
    let topEdgeUnits: number;
    if (mode === "videoke-2line") {
      const lane0Center = computeVideokeLaneYUnits(0, curr.lineCount);
      topEdgeUnits = lane0Center - (Math.max(1, curr.lineCount) * VIDEOKE_LINE_HEIGHT_MULT) / 2;
    } else {
      topEdgeUnits = -computeBlockHeightUnits(curr.lineCount, 1) / 2;
    }
    const yUnits = round3(topEdgeUnits - ACTIVE_LINE_HEIGHT_MULT * 0.68);

    windows.push({
      key: `cd_${i}`,
      cueIndex: i,
      startSec,
      endSec: targetEnd,
      beatSec,
      totalDots: COUNTDOWN_TOTAL_DOTS,
      yUnits,
    });
  }

  return windows;
}

/**
 * Evaluates whether a countdown indicator is active at `playbackSec` and how many dots remain lit.
 */
export function evaluateCountdownAtTime(
  windows: KaraokeCountdownWindow[],
  playbackSec: number
): EvaluatedCountdown | null {
  for (const win of windows) {
    if (playbackSec < win.startSec || playbackSec >= win.endSec) continue;

    const elapsed = playbackSec - win.startSec;
    const beatIdx = Math.min(win.totalDots - 1, Math.floor(elapsed / Math.max(0.05, win.beatSec)));
    const activeDots = Math.max(1, win.totalDots - beatIdx);

    // Gentle fade-in over first 0.18s so dots don't pop harshly
    const fadeIn = Math.min(1, elapsed / 0.18);
    return {
      key: win.key,
      activeDots,
      totalDots: win.totalDots,
      yUnits: win.yUnits,
      opacity: Math.max(0, Math.min(1, fadeIn)),
    };
  }
  return null;
}
