import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  type AspectRatio,
  type ExportConfig,
  type LyricCue,
  type VideoResolution,
} from "./types.js";
import { round3 } from "./colorUtils.js";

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
      const clippedWords = cue.words
        ? cue.words
            .map((w) => {
              const ws = round3(Math.max(nextStart, Math.min(nextEnd - 0.02, w.startSec - safeStart)));
              const we = round3(Math.max(ws + 0.02, Math.min(nextEnd, w.endSec - safeStart)));
              return { text: w.text, startSec: ws, endSec: we };
            })
        : undefined;
      return {
        ...cue,
        startSec: nextStart,
        endSec: nextEnd,
        ...(clippedWords && clippedWords.length > 0 ? { words: clippedWords } : {}),
      };
    })
    .filter((cue): cue is LyricCue => cue !== null);
}
