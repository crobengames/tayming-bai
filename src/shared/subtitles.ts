import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  type AspectRatio,
  type ExportConfig,
  type LyricCue,
  type VideoResolution,
} from "./types.js";

const SECTION_KEYWORDS =
  "verse|pre[-\\s]?chorus|post[-\\s]?chorus|chorus|bridge|intro|outro|hook|refrain|interlude|instrumental|solo|ad[-\\s]?lib|tag|coda|drop|break|music|spoken|end|fade\\s*out";

const BRACKETED_SECTION_RE = /^\s*\[[^\]]+\]\s*$/;
const PAREN_SECTION_RE = new RegExp(`^\\s*\\(\\s*(?:${SECTION_KEYWORDS})(?:\\s*\\d+|\\s*x\\d+|\\s*[:\\-].*)?\\s*\\)\\s*$`, "i");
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

/**
 * Returns exact pixel output dimensions for the chosen resolution and aspect ratio.
 */
export function getOutputDimensions(
  resolution: VideoResolution,
  aspectRatio: AspectRatio
): { width: number; height: number } {
  const is1080 = resolution === "1080p";
  if (aspectRatio === "9:16") {
    return is1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
  }
  if (aspectRatio === "1:1") {
    return is1080 ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
  }
  return is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
}

export const MIN_EXPORT_CLIP_SEC = 0.5;
export const DEFAULT_CUSTOM_EXPORT_LENGTH_SEC = 60;

export interface ExportTrimRange {
  startSec: number;
  endSec: number;
  clipDurationSec: number;
  fullDurationSec: number;
  isTrimmed: boolean;
  trimStartActive: boolean;
  trimEndActive: boolean;
}

export interface ResolvedExportFadeConfig {
  fadeInSec: number;
  fadeOutSec: number;
  fadeAudio: boolean;
  fadeVideo: boolean;
  hasAnyFade: boolean;
}

/**
 * Resolves effective Fade In and Fade Out durations (clamped cleanly to clipDurationSec)
 * for both full-length and trimmed exports. Preserves backwards compatibility with the
 * legacy `trimFadeEdges` flag when explicit fadeInEnabled/fadeOutEnabled flags are unset.
 */
export function resolveExportFadeConfig(params: {
  exportConfig: Partial<ExportConfig>;
  trimRange: ExportTrimRange;
}): ResolvedExportFadeConfig {
  const { exportConfig, trimRange } = params;
  const clipDur = Math.max(0, trimRange.clipDurationSec);
  if (clipDur < 0.1) {
    return {
      fadeInSec: 0,
      fadeOutSec: 0,
      fadeAudio: false,
      fadeVideo: false,
      hasAnyFade: false,
    };
  }

  const hasExplicitFlags =
    typeof exportConfig.fadeInEnabled === "boolean" ||
    typeof exportConfig.fadeOutEnabled === "boolean";

  let rawIn = 0;
  let rawOut = 0;

  if (
    exportConfig.trimFadeEdges &&
    trimRange.isTrimmed &&
    !exportConfig.fadeInEnabled &&
    !exportConfig.fadeOutEnabled
  ) {
    const legacyDur = Math.min(0.4, clipDur / 3);
    if (trimRange.trimStartActive) rawIn = legacyDur;
    if (trimRange.trimEndActive) rawOut = legacyDur;
  } else if (hasExplicitFlags) {
    if (exportConfig.fadeInEnabled) {
      const requested =
        typeof exportConfig.fadeInSec === "number" && Number.isFinite(exportConfig.fadeInSec)
          ? exportConfig.fadeInSec
          : DEFAULT_FADE_DURATION_SEC;
      rawIn = Math.max(0, Math.min(MAX_FADE_DURATION_SEC, requested));
    }
    if (exportConfig.fadeOutEnabled) {
      const requested =
        typeof exportConfig.fadeOutSec === "number" && Number.isFinite(exportConfig.fadeOutSec)
          ? exportConfig.fadeOutSec
          : DEFAULT_FADE_DURATION_SEC;
      rawOut = Math.max(0, Math.min(MAX_FADE_DURATION_SEC, requested));
    }
  }

  // Prevent fade-in and fade-out from overlapping past the total clip duration
  const totalRequested = rawIn + rawOut;
  if (totalRequested > clipDur && totalRequested > 0) {
    const scale = clipDur / totalRequested;
    rawIn *= scale;
    rawOut *= scale;
  }

  const fadeInSec = rawIn >= 0.05 ? round3(rawIn) : 0;
  const fadeOutSec = rawOut >= 0.05 ? round3(rawOut) : 0;
  const hasAnyFade = fadeInSec > 0 || fadeOutSec > 0;
  const fadeAudio = hasAnyFade;
  const fadeVideo = hasAnyFade && exportConfig.fadeMode === "audio-video";

  return {
    fadeInSec,
    fadeOutSec,
    fadeAudio,
    fadeVideo,
    hasAnyFade,
  };
}

/**
 * Computes instantaneous audio gain and video opacity [0, 1] at a playback timestamp
 * for live preview parity with FFmpeg export fades.
 * Returns 1 when inspecting outside the trimmed range so scrubbing outside bounds stays clear.
 */
export function computeFadeGainAtTime(params: {
  timeSec: number;
  trimRange: ExportTrimRange;
  fade: ResolvedExportFadeConfig;
}): { audioGain: number; videoAlpha: number } {
  const { timeSec, trimRange, fade } = params;
  if (!fade.hasAnyFade || trimRange.clipDurationSec <= 0) {
    return { audioGain: 1, videoAlpha: 1 };
  }

  // Allow clear inspection when user scrubs strictly outside the trimmed clip
  if (timeSec < trimRange.startSec - 0.005 || timeSec > trimRange.endSec + 0.005) {
    return { audioGain: 1, videoAlpha: 1 };
  }

  const elapsed = Math.max(0, timeSec - trimRange.startSec);
  const remaining = Math.max(0, trimRange.endSec - timeSec);

  const inFactor = fade.fadeInSec > 0 ? Math.max(0, Math.min(1, elapsed / fade.fadeInSec)) : 1;
  const outFactor =
    fade.fadeOutSec > 0 ? Math.max(0, Math.min(1, remaining / fade.fadeOutSec)) : 1;
  const factor = Math.min(inFactor, outFactor);

  return {
    audioGain: fade.fadeAudio ? factor : 1,
    videoAlpha: fade.fadeVideo ? factor : 1,
  };
}

/**
 * Computes a clamped [startSec, endSec] range from a desired Start and max/target Length.
 * Never pulls Start backward and never stretches past totalDurationSec:
 * endSec = min(totalDurationSec, startSec + maxLengthSec).
 */
export function computeWindowRangeFromStart(params: {
  startSec: number;
  maxLengthSec: number;
  totalDurationSec: number;
}): { startSec: number; endSec: number } {
  const full =
    Number.isFinite(params.totalDurationSec) && params.totalDurationSec > 0
      ? round3(params.totalDurationSec)
      : 0;
  if (full <= 0) return { startSec: 0, endSec: 0 };

  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, full);
  const safeMaxLen = Math.max(
    minClip,
    Math.min(full, Number.isFinite(params.maxLengthSec) ? params.maxLengthSec : full)
  );
  const clampedStart = round3(
    Math.max(0, Math.min(full - minClip, Number.isFinite(params.startSec) ? params.startSec : 0))
  );
  const clampedEnd = round3(
    Math.min(full, Math.max(clampedStart + minClip, clampedStart + safeMaxLen))
  );
  return { startSec: clampedStart, endSec: clampedEnd };
}

/**
 * Resolves and clamps optional export start/end trim values against total audio duration.
 * Defaults cleanly to the full [0, totalDurationSec] length when unset.
 */
export function resolveExportTrimRange(params: {
  trimStartSec?: number;
  trimEndSec?: number;
  totalDurationSec: number;
}): ExportTrimRange {
  const full =
    Number.isFinite(params.totalDurationSec) && params.totalDurationSec > 0
      ? round3(params.totalDurationSec)
      : 0;

  if (full <= 0) {
    return {
      startSec: 0,
      endSec: 0,
      clipDurationSec: 0,
      fullDurationSec: 0,
      isTrimmed: false,
      trimStartActive: false,
      trimEndActive: false,
    };
  }

  const minClip = Math.min(MIN_EXPORT_CLIP_SEC, full);
  const rawStart =
    typeof params.trimStartSec === "number" && Number.isFinite(params.trimStartSec)
      ? params.trimStartSec
      : 0;
  const rawEnd =
    typeof params.trimEndSec === "number" && Number.isFinite(params.trimEndSec)
      ? params.trimEndSec
      : full;

  const startSec = round3(Math.max(0, Math.min(full - minClip, rawStart)));
  const endSec = round3(Math.max(startSec + minClip, Math.min(full, rawEnd)));
  const clipDurationSec = round3(Math.max(minClip, endSec - startSec));
  const trimStartActive = startSec > 0.01;
  const trimEndActive = endSec < full - 0.01;

  return {
    startSec,
    endSec,
    clipDurationSec,
    fullDurationSec: full,
    isTrimmed: trimStartActive || trimEndActive,
    trimStartActive,
    trimEndActive,
  };
}

/**
 * Shifts cues into a trimmed [startSec, endSec] clip window starting at t=0.
 * Cues overlapping either boundary are clamped cleanly so active lyrics aren't dropped.
 */
export function clipCuesToRange(
  cues: LyricCue[],
  startSec: number,
  endSec: number
): LyricCue[] {
  const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const safeEnd = Math.max(safeStart, Number.isFinite(endSec) ? endSec : safeStart);
  const clipDuration = safeEnd - safeStart;
  if (clipDuration <= 0.05) return [];

  return cues
    .map((cue) => {
      if (cue.endSec <= safeStart + 0.05 || cue.startSec >= safeEnd - 0.05) {
        return null;
      }
      const nextStart = round3(Math.max(0, cue.startSec - safeStart));
      const nextEnd = round3(Math.min(clipDuration, cue.endSec - safeStart));
      if (nextEnd - nextStart < 0.08) return null;
      return {
        ...cue,
        startSec: nextStart,
        endSec: nextEnd,
      };
    })
    .filter((cue): cue is LyricCue => cue !== null);
}

/**
 * Shifts cues by global offsetMs and clamps safely to [0, maxDurationSec].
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

      return {
        ...cue,
        startSec: round3(startSec),
        endSec: round3(endSec),
      };
    })
    .filter((cue): cue is LyricCue => cue !== null);
}

/**
 * Ensures cues are sorted, non-empty, monotonic, clamped, and free of negative durations.
 */
export function sanitizeCues(
  cues: Array<{ id?: string; startSec: number; endSec: number; text: string }>,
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
      return {
        id: c.id || createCueId(),
        startSec: round3(startSec),
        endSec: round3(endSec),
        text,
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

  // Between lines: show the most recently ended cue if within 4s, otherwise upcoming if within 2s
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
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe - Math.floor(safe)) * 100);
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
 */
export function parseLrc(content: string): LyricCue[] {
  const lines = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n");

  const entries: Array<{ startSec: number; text: string }> = [];
  const tagRe = /\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g;

  for (const rawLine of lines) {
    const matches = [...rawLine.matchAll(tagRe)];
    if (matches.length === 0) continue;

    const text = rawLine.replace(tagRe, "").trim();
    for (const match of matches) {
      const startSec = parseTimestamp(match[1].replace(":", ":"));
      if (startSec !== null) {
        entries.push({ startSec, text });
      }
    }
  }

  entries.sort((a, b) => a.startSec - b.startSec);

  const cues: LyricCue[] = [];
  for (let i = 0; i < entries.length; i++) {
    const curr = entries[i];
    if (!curr.text) continue; // Empty timestamp line acts as end marker for previous line
    const next = entries[i + 1];
    const endSec = next ? Math.max(curr.startSec + 0.3, next.startSec - 0.05) : curr.startSec + 4;
    cues.push({
      id: createCueId(),
      startSec: round3(curr.startSec),
      endSec: round3(endSec),
      text: curr.text,
    });
  }

  return sanitizeCues(cues);
}

/**
 * Formats cues (with optional offset) as an SRT subtitle string.
 */
export function formatSrt(cues: LyricCue[], offsetMs = 0, maxDurationSec?: number): string {
  const shifted = applyOffset(sanitizeCues(cues, maxDurationSec), offsetMs, maxDurationSec);
  return shifted
    .map((cue, idx) => {
      return `${idx + 1}\n${toSrtTime(cue.startSec)} --> ${toSrtTime(cue.endSec)}\n${cue.text}`;
    })
    .join("\n\n") + (shifted.length > 0 ? "\n" : "");
}

/**
 * Formats cues (with optional offset) as an LRC lyric string.
 */
export function formatLrc(cues: LyricCue[], offsetMs = 0, maxDurationSec?: number): string {
  const shifted = applyOffset(sanitizeCues(cues, maxDurationSec), offsetMs, maxDurationSec);
  return shifted
    .map((cue) => `[${toLrcTime(cue.startSec)}]${cue.text.replace(/\s*\n+\s*/g, " ").trim()}`)
    .join("\n") + (shifted.length > 0 ? "\n" : "");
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

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}
