import type { LyricCue, LyricWordTiming } from "./types.js";
import { round3 } from "./colorUtils.js";

const SECTION_KEYWORDS =
  "verse|pre[-\\s]?chorus|post[-\\s]?chorus|chorus|bridge|intro|outro|hook|refrain|interlude|instrumental|solo|ad[-\\s]?lib|tag|coda|drop|break|music|spoken|end|fade\\s*out";

const BRACKETED_SECTION_RE = /^\s*\[[^\]]+\]\s*$/;
const PAREN_SECTION_RE = new RegExp(
  `^\\s*\\(\\s*(?:${SECTION_KEYWORDS})(?:\\s*\\d+|\\s*x\\d+|\\s*[:\\-].*)?\\s*\\)\\s*$`,
  "i"
);
const BARE_SECTION_RE = new RegExp(`^\\s*(?:${SECTION_KEYWORDS})(?:\\s+\\d+)?\\s*:\\s*$`, "i");

export function createCueId(): string {
  return `cue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Splits raw pasted lyrics into clean sung/spoken lines, stripping section headers
 * such as [Verse], [Pre-Chorus], [Chorus], [Bridge], (Outro), and blank lines.
 */
export function stripSectionHeaders(rawText: string): string[] {
  return rawText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (BRACKETED_SECTION_RE.test(line)) return false;
      if (PAREN_SECTION_RE.test(line)) return false;
      if (BARE_SECTION_RE.test(line)) return false;
      return true;
    });
}

function sanitizeWordTimings(
  words: LyricWordTiming[] | undefined,
  cueStartSec: number,
  cueEndSec: number
): LyricWordTiming[] | undefined {
  if (!Array.isArray(words) || words.length === 0) return undefined;
  const cleaned: LyricWordTiming[] = [];
  for (const w of words) {
    const text = String(w?.text ?? "").trim();
    if (!text) continue;
    const rawStart = Number.isFinite(w.startSec) ? w.startSec : cueStartSec;
    const rawEnd = Number.isFinite(w.endSec) ? w.endSec : rawStart + 0.1;
    const startSec = round3(Math.max(cueStartSec, Math.min(cueEndSec - 0.02, rawStart)));
    const endSec = round3(Math.max(startSec + 0.02, Math.min(cueEndSec, rawEnd)));
    cleaned.push({ text, startSec, endSec });
  }
  if (cleaned.length === 0) return undefined;
  cleaned.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  for (let i = 0; i < cleaned.length - 1; i++) {
    if (cleaned[i].endSec > cleaned[i + 1].startSec) {
      cleaned[i].endSec = round3(Math.max(cleaned[i].startSec + 0.02, cleaned[i + 1].startSec));
    }
  }
  return cleaned;
}

/**
 * Shifts cues (and optional per-word timings) by global offsetMs and clamps safely to [0, maxDurationSec].
 */
export function applyOffset(
  cues: LyricCue[],
  offsetMs: number,
  maxDurationSec?: number
): LyricCue[] {
  const delta = offsetMs / 1000;
  return cues
    .map((cue) => {
      const duration = Math.max(0.2, cue.endSec - cue.startSec);
      let startSec = cue.startSec + delta;
      let endSec = cue.endSec + delta;

      if (startSec < 0) {
        startSec = 0;
        endSec = Math.max(0.2, Math.min(endSec, duration));
      }

      if (maxDurationSec !== undefined && maxDurationSec > 0) {
        if (startSec >= maxDurationSec) {
          return null;
        }
        endSec = Math.min(maxDurationSec, Math.max(startSec + 0.15, endSec));
      } else {
        endSec = Math.max(startSec + 0.15, endSec);
      }

      const nextStart = round3(startSec);
      const nextEnd = round3(endSec);
      const shiftedWords = cue.words
        ? sanitizeWordTimings(
            cue.words.map((w) => ({
              text: w.text,
              startSec: w.startSec + delta,
              endSec: w.endSec + delta,
            })),
            nextStart,
            nextEnd
          )
        : undefined;

      return {
        ...cue,
        startSec: nextStart,
        endSec: nextEnd,
        ...(shiftedWords ? { words: shiftedWords } : {}),
      };
    })
    .filter((cue): cue is LyricCue => cue !== null);
}

/**
 * Ensures cues (and optional per-word timings) are sorted, non-empty, monotonic, clamped,
 * and free of negative durations.
 */
export function sanitizeCues(
  cues: Array<{
    id?: string;
    startSec: number;
    endSec: number;
    text: string;
    words?: LyricWordTiming[];
    fontFamily?: string;
  }>,
  maxDurationSec?: number
): LyricCue[] {
  const cleaned = cues
    .map((c) => {
      const text = String(c.text ?? "")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .trim();
      const startSec = Number.isFinite(c.startSec) ? Math.max(0, c.startSec) : 0;
      const rawEnd = Number.isFinite(c.endSec) ? c.endSec : startSec + 2;
      const endSec = Math.max(startSec + 0.15, rawEnd);
      const normStart = round3(startSec);
      const normEnd = round3(endSec);
      const words = sanitizeWordTimings(c.words, normStart, normEnd);
      const fontFamily =
        typeof c.fontFamily === "string" && c.fontFamily.trim() ? c.fontFamily.trim() : undefined;
      return {
        id: c.id || createCueId(),
        startSec: normStart,
        endSec: normEnd,
        text,
        ...(words ? { words } : {}),
        ...(fontFamily ? { fontFamily } : {}),
      };
    })
    .filter((c) => c.text.length > 0)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  for (let i = 0; i < cleaned.length; i++) {
    const curr = cleaned[i];
    if (i < cleaned.length - 1) {
      const next = cleaned[i + 1];
      if (curr.endSec > next.startSec) {
        curr.endSec = round3(Math.max(curr.startSec + 0.1, next.startSec - 0.02));
      }
    }
    if (maxDurationSec !== undefined && maxDurationSec > 0) {
      curr.startSec = round3(Math.min(curr.startSec, Math.max(0, maxDurationSec - 0.15)));
      curr.endSec = round3(Math.min(maxDurationSec, Math.max(curr.startSec + 0.15, curr.endSec)));
    }
    if (curr.words) {
      const reSanitized = sanitizeWordTimings(curr.words, curr.startSec, curr.endSec);
      if (reSanitized) curr.words = reSanitized;
      else delete curr.words;
    }
  }

  return cleaned;
}

/**
 * Finds the active cue index for a given audio playback time (after offset adjustment).
 */
export function findActiveCueIndex(cues: LyricCue[], playbackSec: number): number {
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (playbackSec >= c.startSec && playbackSec < c.endSec) {
      return i;
    }
  }
  return -1;
}

/**
 * Returns the nearest cue index for 3-line preview context when paused or between lines.
 */
export function findDisplayContextIndex(cues: LyricCue[], playbackSec: number): number {
  const active = findActiveCueIndex(cues, playbackSec);
  if (active !== -1) return active;
  if (cues.length === 0) return -1;

  // Between lines: show the most recently ended cue if within 3.5s, otherwise upcoming if within 2.5s
  for (let i = cues.length - 1; i >= 0; i--) {
    if (cues[i].endSec <= playbackSec) {
      const gapSincePrev = playbackSec - cues[i].endSec;
      const next = cues[i + 1];
      if (next && next.startSec - playbackSec <= 2.5) {
        return i + 1;
      }
      if (gapSincePrev <= 3.5) {
        return i;
      }
      return -1;
    }
  }
  return cues[0].startSec - playbackSec <= 2.5 ? 0 : -1;
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalCentis = Math.round(safe * 100);
  const mins = Math.floor(totalCentis / 6000);
  const secs = Math.floor((totalCentis % 6000) / 100);
  const hundredths = totalCentis % 100;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
}

export function parseTimestamp(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Plain numeric seconds
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number.parseFloat(trimmed);
    return Number.isFinite(num) ? Math.max(0, num) : null;
  }

  // HH:MM:SS.mmm or HH:MM:SS,mmm or MM:SS.xx
  const normalized = trimmed.replace(",", ".");
  const parts = normalized.split(":");
  if (parts.length === 2) {
    const mins = Number.parseInt(parts[0], 10);
    const secs = Number.parseFloat(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && mins >= 0 && secs >= 0) {
      return mins * 60 + secs;
    }
  } else if (parts.length === 3) {
    const hrs = Number.parseInt(parts[0], 10);
    const mins = Number.parseInt(parts[1], 10);
    const secs = Number.parseFloat(parts[2]);
    if (
      Number.isFinite(hrs) &&
      Number.isFinite(mins) &&
      Number.isFinite(secs) &&
      hrs >= 0 &&
      mins >= 0 &&
      secs >= 0
    ) {
      return hrs * 3600 + mins * 60 + secs;
    }
  }

  return null;
}

/**
 * Parses SRT subtitle content into LyricCue[].
 */
export function parseSrt(content: string): LyricCue[] {
  const blocks = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split(/\n{2,}/);

  const cues: LyricCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) continue;

    let timeIdx = 0;
    if (!lines[0].includes("-->") && lines[1]?.includes("-->")) {
      timeIdx = 1;
    }
    const timeLine = lines[timeIdx];
    if (!timeLine || !timeLine.includes("-->")) continue;

    const [startRaw, endRaw] = timeLine.split("-->").map((s) => s.trim().split(/\s+/)[0]);
    const startSec = parseTimestamp(startRaw);
    const endSec = parseTimestamp(endRaw);
    if (startSec === null || endSec === null) continue;

    const text = lines.slice(timeIdx + 1).join("\n").trim();
    if (!text) continue;

    cues.push({ id: createCueId(), startSec, endSec, text });
  }

  return sanitizeCues(cues);
}

/**
 * Parses LRC synced lyrics content into LyricCue[].
 * Handles standard [mm:ss.xx], legacy colon-centisecond [mm:ss:xx], AND Enhanced LRC
 * per-word timestamps `<mm:ss.xx>word <mm:ss.xx>word`.
 */
export function parseLrc(content: string): LyricCue[] {
  const lines = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const entries: Array<{ startSec: number; rawBody: string }> = [];
  const tagRe = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g;
  const wordTagRe = /<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/g;

  for (const rawLine of lines) {
    const matches = [...rawLine.matchAll(tagRe)];
    if (matches.length === 0) continue;

    const rawBody = rawLine.replace(tagRe, "").trim();
    for (const match of matches) {
      // Convert LRC [mm:ss:xx] centisecond colon to decimal point so it isn't misparsed as HH:MM:SS
      const normalizedTag = match[1].replace(/^(\d{1,3}:\d{2}):(\d{1,3})$/, "$1.$2");
      const startSec = parseTimestamp(normalizedTag);
      if (startSec !== null) {
        entries.push({ startSec, rawBody });
      }
    }
  }

  entries.sort((a, b) => a.startSec - b.startSec);

  const cues: LyricCue[] = [];
  for (let i = 0; i < entries.length; i++) {
    const curr = entries[i];
    if (!curr.rawBody) continue; // Empty timestamp line acts as end marker for previous line
    const next = entries[i + 1];
    const defaultEndSec = next
      ? Math.max(curr.startSec + 0.3, next.startSec - 0.05)
      : curr.startSec + 4;

    const wordMatches = [...curr.rawBody.matchAll(wordTagRe)];
    if (wordMatches.length === 0) {
      cues.push({
        id: createCueId(),
        startSec: round3(curr.startSec),
        endSec: round3(defaultEndSec),
        text: curr.rawBody,
      });
      continue;
    }

    // Parse Enhanced LRC inline `<mm:ss.xx>token` pairs
    const parsedWords: Array<{ startSec: number; text: string }> = [];
    for (let w = 0; w < wordMatches.length; w++) {
      const m = wordMatches[w];
      const tagStart = m.index ?? 0;
      const contentStart = tagStart + m[0].length;
      const contentEnd = w + 1 < wordMatches.length ? (wordMatches[w + 1].index ?? curr.rawBody.length) : curr.rawBody.length;
      const normalizedWTag = m[1].replace(/^(\d{1,3}:\d{2}):(\d{1,3})$/, "$1.$2");
      const wTime = parseTimestamp(normalizedWTag);
      const tokenText = curr.rawBody.slice(contentStart, contentEnd).trim();
      if (wTime !== null) {
        parsedWords.push({ startSec: wTime, text: tokenText });
      }
    }

    const words: LyricWordTiming[] = [];
    for (let w = 0; w < parsedWords.length; w++) {
      const item = parsedWords[w];
      if (!item.text) continue; // Trailing end-timestamp marker `<mm:ss.xx>`
      const nextItem = parsedWords[w + 1];
      const wEnd = nextItem ? Math.max(item.startSec + 0.04, nextItem.startSec) : Math.max(item.startSec + 0.25, defaultEndSec);
      words.push({
        text: item.text,
        startSec: round3(item.startSec),
        endSec: round3(wEnd),
      });
    }

    const plainText = curr.rawBody.replace(wordTagRe, " ").replace(/\s+/g, " ").trim();
    if (!plainText) continue;

    const lastMarker = parsedWords[parsedWords.length - 1];
    const cueEndSec =
      lastMarker && !lastMarker.text && lastMarker.startSec > curr.startSec + 0.1
        ? lastMarker.startSec
        : words.length > 0
          ? Math.max(defaultEndSec, words[words.length - 1].endSec)
          : defaultEndSec;

    cues.push({
      id: createCueId(),
      startSec: round3(curr.startSec),
      endSec: round3(cueEndSec),
      text: plainText,
      ...(words.length > 0 ? { words } : {}),
    });
  }

  return sanitizeCues(cues);
}

/**
 * Formats cues (with optional offset) as an SRT subtitle string.
 */
export function formatSrt(cues: LyricCue[], offsetMs = 0, maxDurationSec?: number): string {
  const shifted = applyOffset(sanitizeCues(cues, maxDurationSec), offsetMs, maxDurationSec);
  return (
    shifted
      .map((cue, idx) => {
        return `${idx + 1}\n${toSrtTime(cue.startSec)} --> ${toSrtTime(cue.endSec)}\n${cue.text}`;
      })
      .join("\n\n") + (shifted.length > 0 ? "\n" : "")
  );
}

/**
 * Formats cues (with optional offset) as an LRC lyric string.
 * When cues include per-word karaoke timings, outputs Enhanced LRC (`<mm:ss.xx>word`) tags.
 */
export function formatLrc(cues: LyricCue[], offsetMs = 0, maxDurationSec?: number): string {
  const shifted = applyOffset(sanitizeCues(cues, maxDurationSec), offsetMs, maxDurationSec);
  return (
    shifted
      .map((cue) => {
        if (cue.words && cue.words.length > 0) {
          const body = cue.words
            .map((w) => `<${toLrcTime(w.startSec)}>${w.text.replace(/\s+/g, " ").trim()}`)
            .join(" ");
          const lastEnd = cue.words[cue.words.length - 1].endSec;
          return `[${toLrcTime(cue.startSec)}]${body}<${toLrcTime(Math.max(cue.endSec, lastEnd))}>`;
        }
        return `[${toLrcTime(cue.startSec)}]${cue.text.replace(/\s*\n+\s*/g, " ").trim()}`;
      })
      .join("\n") + (shifted.length > 0 ? "\n" : "")
  );
}

function toSrtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function toLrcTime(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}
