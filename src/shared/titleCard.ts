import { round3 } from "./colorUtils.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  wrapLyricText,
} from "./lyricLayout.js";
import type { LyricCue, TitleCardConfig, TitleCardText } from "./types.js";

/** Breathing room between Title Card finishing its exit and the first lyric appearing. */
export const TITLE_CARD_LEAD_GAP_SEC = 0.35;

/** Default fallback display duration when Auto mode is active but there are no lyrics. */
export const TITLE_CARD_FALLBACK_DURATION_SEC = 4.0;

/** Slide distance (in multiples of scaled title font size) shared by Preview CSS & ASS export. */
export const TITLE_CARD_SLIDE_OFFSET_MULT = 0.8;

/** Scale factor at start/end of Zoom transition, shared by Preview CSS & ASS export. */
export const TITLE_CARD_ZOOM_MIN_SCALE = 0.86;

export interface ResolvedTitleCardTiming {
  shouldRender: boolean;
  hasContent: boolean;
  skipped: boolean;
  skipReason?: "intro-too-short";
  availableIntroSec: number | null;
  firstCueRelSec: number | null;
  startSec: number;
  endSec: number;
  durationSec: number;
  enterSec: number;
  exitSec: number;
  overlapsLyrics: boolean;
}

export interface EvaluatedTitleCardFrame {
  visible: boolean;
  opacity: number;
  translateYPx: number;
  scale: number;
}

export interface TitleCardLayoutMetrics {
  scaleFactor: number;
  titleFontSize: number;
  subtextFontSize: number;
  titleLines: string[];
  subtextLines: string[];
  titleText: string;
  subtextText: string;
  titleBlockHeightPx: number;
  subtextBlockHeightPx: number;
  gapPx: number;
  totalHeightPx: number;
  /** Vertical offset from card center anchor (anchorY) to Main Title block center. */
  titleCenterOffsetPx: number;
  /** Vertical offset from card center anchor (anchorY) to Subtext block center. */
  subtextCenterOffsetPx: number;
}

/**
 * Resolves exact Title Card start/end window, transition durations, skip state, and
 * lyrics overlap warnings identically for both PreviewCanvas and FFmpeg/ASS export.
 *
 * When `clipStartSec` is 0 (exported clip timeline), `shiftedCues` should already be clipped
 * to the exported range. When `clipStartSec > 0` (preview with trim), `shiftedCues` are on
 * the full song timeline and cues inside `[clipStartSec, clipStartSec + clipDurationSec]` are inspected.
 */
export function resolveTitleCardTiming(params: {
  config: TitleCardConfig;
  text: TitleCardText;
  shiftedCues: readonly LyricCue[];
  clipStartSec: number;
  clipDurationSec: number;
  lyricsEnabled: boolean;
  lyricsStyleY?: number;
}): ResolvedTitleCardTiming {
  const {
    config,
    text,
    shiftedCues,
    clipStartSec,
    clipDurationSec,
    lyricsEnabled,
    lyricsStyleY,
  } = params;

  const safeStart = Math.max(0, Number.isFinite(clipStartSec) ? clipStartSec : 0);
  const safeClipDur =
    Number.isFinite(clipDurationSec) && clipDurationSec > 0
      ? round3(clipDurationSec)
      : Math.max(TITLE_CARD_FALLBACK_DURATION_SEC, config.manualDurationSec, config.minDurationSec);
  const clipEnd = safeStart + safeClipDur;

  const hasContent = Boolean(text.title.trim() || text.subtext.trim());

  let firstCueRelSec: number | null = null;
  if (lyricsEnabled) {
    for (const cue of shiftedCues) {
      if (cue.endSec <= safeStart + 0.05 || cue.startSec >= clipEnd - 0.05) continue;
      const rel = round3(Math.max(0, cue.startSec - safeStart));
      if (firstCueRelSec === null || rel < firstCueRelSec) {
        firstCueRelSec = rel;
      }
    }
  }

  const availableIntroSec =
    firstCueRelSec !== null ? round3(Math.max(0, firstCueRelSec - TITLE_CARD_LEAD_GAP_SEC)) : null;

  let skipped = false;
  let skipReason: "intro-too-short" | undefined;
  let durationSec = 0;
  let overlapsLyrics = false;

  if (config.behavior === "always") {
    durationSec = safeClipDur;
    overlapsLyrics =
      firstCueRelSec !== null &&
      (lyricsStyleY === undefined || Math.abs(config.y - lyricsStyleY) < 0.24);
  } else if (config.behavior === "manual") {
    durationSec = round3(Math.min(safeClipDur, Math.max(0.5, config.manualDurationSec)));
    overlapsLyrics = firstCueRelSec !== null && durationSec > firstCueRelSec - 0.05;
  } else {
    // behavior === "auto" ("Before Lyrics")
    if (firstCueRelSec === null) {
      durationSec = round3(
        Math.min(safeClipDur, Math.max(config.minDurationSec, TITLE_CARD_FALLBACK_DURATION_SEC))
      );
    } else if (availableIntroSec !== null && availableIntroSec < config.minDurationSec) {
      if (config.skipIfIntroTooShort) {
        skipped = true;
        skipReason = "intro-too-short";
        durationSec = 0;
      } else {
        durationSec = round3(Math.min(safeClipDur, Math.max(0.5, config.minDurationSec)));
        overlapsLyrics = durationSec > firstCueRelSec - 0.05;
      }
    } else {
      durationSec = round3(Math.min(safeClipDur, availableIntroSec ?? safeClipDur));
    }
  }

  const transSec = config.transitionEffect === "none" ? 0 : Math.max(0, config.transitionMs) / 1000;
  const enterSec =
    config.animateIn && durationSec > 0
      ? round3(Math.min(transSec, durationSec * 0.45))
      : 0;
  const exitSec =
    config.behavior !== "always" && durationSec > 0
      ? round3(Math.min(transSec, durationSec * (config.animateIn ? 0.45 : 0.85)))
      : 0;

  const shouldRender = Boolean(config.enabled && hasContent && !skipped && durationSec >= 0.05);

  return {
    shouldRender,
    hasContent,
    skipped,
    skipReason,
    availableIntroSec,
    firstCueRelSec,
    startSec: round3(safeStart),
    endSec: round3(safeStart + durationSec),
    durationSec,
    enterSec,
    exitSec,
    overlapsLyrics,
  };
}

/**
 * Evaluates instantaneous Title Card opacity, Y translation, and scale at a given playback time.
 * Uses linear ramp matching libass `\move`, `\fad`, and `\t` for 1:1 preview/export parity.
 */
export function evaluateTitleCardAtTime(params: {
  timing: ResolvedTitleCardTiming;
  config: TitleCardConfig;
  playbackSec: number;
  titleFontSizePx: number;
}): EvaluatedTitleCardFrame {
  const { timing, config, playbackSec, titleFontSizePx } = params;
  if (!timing.shouldRender) {
    return { visible: false, opacity: 0, translateYPx: 0, scale: 1 };
  }
  if (playbackSec < timing.startSec - 0.001 || playbackSec >= timing.endSec) {
    return { visible: false, opacity: 0, translateYPx: 0, scale: 1 };
  }

  const elapsed = Math.max(0, playbackSec - timing.startSec);
  const remaining = Math.max(0, timing.endSec - playbackSec);

  const inProgress =
    timing.enterSec > 0 ? Math.max(0, Math.min(1, elapsed / timing.enterSec)) : 1;
  const outProgress =
    timing.exitSec > 0 ? Math.max(0, Math.min(1, 1 - remaining / timing.exitSec)) : 0;

  let opacity = 1;
  let translateYPx = 0;
  let scale = 1;

  if (config.transitionEffect !== "none") {
    opacity = Math.min(inProgress, 1 - outProgress);
  }

  const slideDist = titleFontSizePx * TITLE_CARD_SLIDE_OFFSET_MULT;

  if (config.transitionEffect === "slide-up") {
    if (inProgress < 1) {
      translateYPx += (1 - inProgress) * slideDist;
    }
    if (outProgress > 0) {
      translateYPx -= outProgress * slideDist;
    }
  } else if (config.transitionEffect === "slide-down") {
    if (inProgress < 1) {
      translateYPx -= (1 - inProgress) * slideDist;
    }
    if (outProgress > 0) {
      translateYPx += outProgress * slideDist;
    }
  } else if (config.transitionEffect === "zoom") {
    if (inProgress < 1) {
      scale *= TITLE_CARD_ZOOM_MIN_SCALE + (1 - TITLE_CARD_ZOOM_MIN_SCALE) * inProgress;
    }
    if (outProgress > 0) {
      scale *= 1 - (1 - TITLE_CARD_ZOOM_MIN_SCALE) * outProgress;
    }
  }

  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  return {
    visible: clampedOpacity > 0.005,
    opacity: clampedOpacity,
    translateYPx,
    scale,
  };
}

/**
 * Computes exact wrapped lines and vertical center offsets for Main Title + optional Subtext
 * at any output/stage resolution so Browser Preview and FFmpeg ASS match 1:1.
 */
export function computeTitleCardLayout(params: {
  text: TitleCardText;
  config: TitleCardConfig;
  width: number;
  height: number;
}): TitleCardLayoutMetrics {
  const { text, config, width, height } = params;
  const shortEdge = Math.max(1, Math.min(width, height));
  const scaleFactor = shortEdge / 1080;

  const titleFontSize = Math.max(12, config.titleFontSizePx * scaleFactor);
  const subtextFontSize = Math.max(10, config.subtextFontSizePx * scaleFactor);

  const titleMaxChars = computeMaxCharsPerLine({
    width,
    height,
    fontSizePx: config.titleFontSizePx,
    maxWidthPct: config.maxWidthPct,
    bold: config.titleBold,
    fontFamily: config.fontFamily,
  });
  const subtextMaxChars = computeMaxCharsPerLine({
    width,
    height,
    fontSizePx: config.subtextFontSizePx,
    maxWidthPct: config.maxWidthPct,
    bold: config.subtextBold,
    fontFamily: config.fontFamily,
  });

  const titleLines = text.title.trim() ? wrapLyricText(text.title, titleMaxChars) : [];
  const subtextLines = text.subtext.trim() ? wrapLyricText(text.subtext, subtextMaxChars) : [];

  const titleBlockHeightPx =
    titleLines.length > 0 ? titleLines.length * titleFontSize * ACTIVE_LINE_HEIGHT_MULT : 0;
  const subtextBlockHeightPx =
    subtextLines.length > 0 ? subtextLines.length * subtextFontSize * ACTIVE_LINE_HEIGHT_MULT : 0;
  const gapPx =
    titleLines.length > 0 && subtextLines.length > 0 ? config.subtextGapPx * scaleFactor : 0;

  const totalHeightPx = titleBlockHeightPx + gapPx + subtextBlockHeightPx;

  const titleCenterOffsetPx =
    titleLines.length > 0 ? -totalHeightPx / 2 + titleBlockHeightPx / 2 : 0;
  const subtextCenterOffsetPx =
    subtextLines.length > 0 ? totalHeightPx / 2 - subtextBlockHeightPx / 2 : 0;

  return {
    scaleFactor,
    titleFontSize,
    subtextFontSize,
    titleLines,
    subtextLines,
    titleText: titleLines.join("\n"),
    subtextText: subtextLines.join("\n"),
    titleBlockHeightPx,
    subtextBlockHeightPx,
    gapPx,
    totalHeightPx,
    titleCenterOffsetPx,
    subtextCenterOffsetPx,
  };
}
