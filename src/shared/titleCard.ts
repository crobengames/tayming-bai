import { round3 } from "./colorUtils.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  computeMaxCharsPerLine,
  wrapLyricText,
} from "./lyricLayout.js";
import {
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  normalizeCharBackgroundConfig,
  normalizeTextIdleConfig,
  normalizeTextTransitionOptions,
  resolveCardSubtextStyle,
  resolveCardSubtexts,
  resolveEffectiveSubtextColor,
  type CardSubtextEntryOrder,
  type CardVisualStyleConfig,
  type CharBackgroundConfig,
  type EndCardConfig,
  type GradientDirection,
  type LyricCue,
  type SubtextEntryTimingMode,
  type SubtextPositionMode,
  type TextAlign,
  type TextIdleConfig,
  type TextTransitionOptions,
  type TitleCardConfig,
  type TitleCardText,
  type TitleCardTransition,
} from "./types.js";

/** Breathing room between Title Card finishing its exit and the first lyric appearing. */
export const TITLE_CARD_LEAD_GAP_SEC = 0.35;

/** Default fallback display duration when Auto mode is active but there are no lyrics. */
export const TITLE_CARD_FALLBACK_DURATION_SEC = 4.0;

/** Slide distance (in multiples of scaled title font size) shared by Preview CSS & ASS export. */
export const TITLE_CARD_SLIDE_OFFSET_MULT = 0.8;

/** Scale factor at start/end of Zoom transition, shared by Preview CSS & ASS export. */
export const TITLE_CARD_ZOOM_MIN_SCALE = 0.86;

export interface ResolvedCardTimingBase {
  shouldRender: boolean;
  hasContent: boolean;
  skipped: boolean;
  startSec: number;
  endSec: number;
  durationSec: number;
  enterSec: number;
  exitSec: number;
  overlapsLyrics: boolean;
  /** When true, keeps card visible at exact endSec (e.g., End Card holding on final frame). */
  holdAtEndBoundary?: boolean;
}

export interface ResolvedTitleCardTiming extends ResolvedCardTimingBase {
  skipReason?: "intro-too-short";
  availableIntroSec: number | null;
  firstCueRelSec: number | null;
}

export interface ResolvedEndCardTiming extends ResolvedCardTimingBase {
  skipReason?: "outro-too-short";
  availableOutroSec: number | null;
  lastCueRelEndSec: number | null;
}

export interface EvaluatedTitleCardFrame {
  visible: boolean;
  opacity: number;
  translateYPx: number;
  scale: number;
}

export interface TitleCardBlockLayout {
  id: string;
  role: "title" | "subtext";
  subtextIndex: number;
  lines: string[];
  text: string;
  fontFamily: string;
  fontSizePx: number;
  bold: boolean;
  color: string;
  colorMode: "solid" | "gradient";
  gradientColors: string[];
  gradientDirection: GradientDirection;
  opacity: number;
  letterSpacingPx: number;
  lineHeightMult: number;
  blockHeightPx: number;
  gapAbovePx: number;
  /** Vertical offset from card center anchor (anchorY) to this block's vertical center. */
  centerOffsetPx: number;
  /** Resolved horizontal alignment for this block. */
  align: TextAlign;
  /** Resolved placement mode (flow, pin-top/center/bottom, or free). */
  positionMode: SubtextPositionMode;
  /** Exact canvas pixel horizontal anchor X for drawing this block. */
  anchorXPx: number;
  /** Exact canvas pixel vertical center Y for drawing this block. */
  centerYPx: number;
  /** Normalized X (0..1) when positionMode === "free". */
  freeX: number;
  /** Normalized Y (0..1) when positionMode === "free". */
  freeY: number;
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowDepth: number;
  entryTimingMode: SubtextEntryTimingMode;
  transitionEffect: TitleCardTransition;
  transitionMs: number;
  transitionOptions: TextTransitionOptions;
  idleEffect: TextIdleConfig;
  charBackground: CharBackgroundConfig;
}

export interface ResolvedCardBlockTiming {
  enterDelaySec: number;
  enterSec: number;
  exitSec: number;
}

export interface ResolvedExportDeadAir {
  introDeadAirSec: number;
  outroDeadAirSec: number;
  naturalIntroSec: number | null;
  naturalOutroSec: number | null;
  totalOutputSec: number;
}

/**
 * Shifts all cue timestamps (and per-word karaoke timings) forward by `+delaySec`
 * when optional intro dead air prepends silence before the audio track begins.
 */
export function shiftCuesByDelay(cues: readonly LyricCue[], delaySec: number): LyricCue[] {
  if (!Number.isFinite(delaySec) || delaySec <= 0.0005) {
    return [...cues];
  }
  return cues.map((cue) => ({
    ...cue,
    startSec: round3(cue.startSec + delaySec),
    endSec: round3(cue.endSec + delaySec),
    ...(cue.words
      ? {
          words: cue.words.map((w) => ({
            ...w,
            startSec: round3(w.startSec + delaySec),
            endSec: round3(w.endSec + delaySec),
          })),
        }
      : {}),
  }));
}

/**
 * Computes optional silent padding ("dead air") before music (Title Card) and after music (End Card).
 * - Default mode `"none"` returns 0s (current behavior).
 * - `"auto-fit"` adds ONLY the required silence needed so the card displays for its target duration
 *   without overlapping the first/last lyric (returns 0s when natural intro/outro already fits).
 * - `"fixed"` always adds the user-configured silence duration.
 */
export function resolveExportDeadAir(params: {
  titleCard?: Partial<TitleCardConfig> | null;
  titleCardText?: Partial<TitleCardText> | null;
  endCard?: Partial<EndCardConfig> | null;
  endCardText?: Partial<TitleCardText> | null;
  shiftedCues: readonly LyricCue[];
  clipStartSec: number;
  clipAudioDurationSec: number;
  lyricsEnabled: boolean;
  /** Explicit NLE Audio clip start on Master Time (overrides automatic Title Card intro dead air when set). */
  audioStartSec?: number;
  /** Explicit NLE Master Timeline duration (extends outro dead air when longer than audio + card dead air). */
  masterDurationSec?: number;
}): ResolvedExportDeadAir {
  const {
    titleCard,
    titleCardText,
    endCard,
    endCardText,
    shiftedCues,
    clipStartSec,
    clipAudioDurationSec,
    lyricsEnabled,
    audioStartSec,
    masterDurationSec,
  } = params;

  const safeStart = Math.max(0, Number.isFinite(clipStartSec) ? clipStartSec : 0);
  const safeAudioDur =
    Number.isFinite(clipAudioDurationSec) && clipAudioDurationSec > 0
      ? round3(clipAudioDurationSec)
      : 0;
  const clipEnd = safeStart + safeAudioDur;

  let firstCueRelSec: number | null = null;
  let lastCueRelEndSec: number | null = null;
  if (lyricsEnabled && safeAudioDur > 0) {
    for (const cue of shiftedCues) {
      if (cue.endSec <= safeStart + 0.05 || cue.startSec >= clipEnd - 0.05) continue;
      const relStart = round3(Math.max(0, cue.startSec - safeStart));
      const relEnd = round3(Math.min(safeAudioDur, Math.max(0, cue.endSec - safeStart)));
      if (firstCueRelSec === null || relStart < firstCueRelSec) firstCueRelSec = relStart;
      if (lastCueRelEndSec === null || relEnd > lastCueRelEndSec) lastCueRelEndSec = relEnd;
    }
  }

  const naturalIntroSec =
    firstCueRelSec !== null ? round3(Math.max(0, firstCueRelSec - TITLE_CARD_LEAD_GAP_SEC)) : null;
  const naturalOutroSec =
    lastCueRelEndSec !== null
      ? round3(Math.max(0, safeAudioDur - lastCueRelEndSec - TITLE_CARD_LEAD_GAP_SEC))
      : null;

  const titleSubs = resolveCardSubtexts(titleCardText);
  const titleHasContent = Boolean(
    titleCardText?.title?.trim() || titleSubs.some((s) => s.text.trim().length > 0)
  );
  let introDeadAirSec = 0;
  if (
    titleCard?.enabled &&
    titleHasContent &&
    titleCard.behavior !== "always" &&
    titleCard.introDeadAirMode &&
    titleCard.introDeadAirMode !== "none"
  ) {
    if (titleCard.introDeadAirMode === "fixed") {
      introDeadAirSec = round3(
        Math.max(0, Math.min(15, Number(titleCard.introDeadAirSec ?? 3.0) || 0))
      );
    } else if (titleCard.introDeadAirMode === "auto-fit") {
      const desiredSec =
        titleCard.behavior === "manual"
          ? Math.max(0.5, Number(titleCard.manualDurationSec ?? 4.0) || 4.0)
          : Math.max(0.5, Number(titleCard.minDurationSec ?? 2.0) || 2.0);
      if (naturalIntroSec !== null) {
        introDeadAirSec = round3(Math.max(0, Math.min(30, desiredSec - naturalIntroSec)));
      } else if (safeAudioDur > 0 && safeAudioDur < desiredSec) {
        introDeadAirSec = round3(Math.max(0, Math.min(30, desiredSec - safeAudioDur)));
      }
    }
  }

  const endSubs = resolveCardSubtexts(endCardText);
  const endHasContent = Boolean(
    endCardText?.title?.trim() || endSubs.some((s) => s.text.trim().length > 0)
  );
  let outroDeadAirSec = 0;
  if (
    endCard?.enabled &&
    endHasContent &&
    endCard.outroDeadAirMode &&
    endCard.outroDeadAirMode !== "none"
  ) {
    if (endCard.outroDeadAirMode === "fixed") {
      outroDeadAirSec = round3(
        Math.max(0, Math.min(15, Number(endCard.outroDeadAirSec ?? 3.0) || 0))
      );
    } else if (endCard.outroDeadAirMode === "auto-fit") {
      const desiredSec =
        endCard.behavior === "manual"
          ? Math.max(0.5, Number(endCard.manualDurationSec ?? 4.0) || 4.0)
          : Math.max(0.5, Number(endCard.minDurationSec ?? 2.0) || 2.0);
      if (naturalOutroSec !== null) {
        outroDeadAirSec = round3(Math.max(0, Math.min(30, desiredSec - naturalOutroSec)));
      } else if (safeAudioDur > 0 && safeAudioDur < desiredSec) {
        outroDeadAirSec = round3(Math.max(0, Math.min(30, desiredSec - safeAudioDur)));
      }
    }
  }

  if (typeof audioStartSec === "number" && Number.isFinite(audioStartSec) && audioStartSec >= 0) {
    introDeadAirSec = round3(Math.max(0, Math.min(3600, audioStartSec)));
  }

  if (
    typeof masterDurationSec === "number" &&
    Number.isFinite(masterDurationSec) &&
    masterDurationSec > 0
  ) {
    const audioEnd = round3(introDeadAirSec + safeAudioDur);
    const minTotal = round3(audioEnd + outroDeadAirSec);
    if (masterDurationSec > minTotal) {
      outroDeadAirSec = round3(masterDurationSec - audioEnd);
    }
  }

  return {
    introDeadAirSec,
    outroDeadAirSec,
    naturalIntroSec,
    naturalOutroSec,
    totalOutputSec: round3(safeAudioDur + introDeadAirSec + outroDeadAirSec),
  };
}

/**
 * Resolves exact per-block entry delay, entry duration, and exit duration for all blocks
 * on a Title Card or End Card, supporting simultaneous ("together") and chained sequential
 * ("after-previous") subtext animation identically in Preview, Browser Export, and FFmpeg Export.
 */
export function resolveCardBlockTimings(params: {
  blocks: ReadonlyArray<{
    role: "title" | "subtext";
    entryTimingMode?: SubtextEntryTimingMode;
    transitionEffect: TitleCardTransition;
    transitionMs: number;
    transitionOptions: TextTransitionOptions;
  }>;
  timing: ResolvedCardTimingBase;
  subtextEntryOrder?: CardSubtextEntryOrder;
  subtextSequenceGapMs?: number;
}): ResolvedCardBlockTiming[] {
  const {
    blocks,
    timing,
    subtextEntryOrder = "together",
    subtextSequenceGapMs = 0,
  } = params;

  const seqGapSec = (subtextSequenceGapMs ?? 0) / 1000;
  const maxEntryWindow = Math.max(0.05, timing.durationSec - timing.exitSec * 0.85);
  const rawResults: ResolvedCardBlockTiming[] = [];

  let prevEnterEndSec = 0;

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const transSec =
      blk.transitionEffect === "none" ? 0 : Math.max(0, blk.transitionMs) / 1000;
    const exitSec =
      timing.exitSec > 0 ? Math.min(transSec, timing.durationSec * 0.85) : 0;

    if (blk.role === "title") {
      const enterDelaySec = Math.max(0, (blk.transitionOptions.enterDelayMs ?? 0) / 1000);
      const enterSec =
        timing.enterSec > 0 ? Math.min(transSec, timing.durationSec * 0.85) : 0;
      rawResults.push({ enterDelaySec, enterSec, exitSec });
      prevEnterEndSec = enterDelaySec + enterSec;
      continue;
    }

    const mode: SubtextEntryTimingMode = blk.entryTimingMode ?? "match-card";
    const effectiveMode =
      mode === "match-card"
        ? subtextEntryOrder === "sequential"
          ? "after-previous"
          : "together"
        : mode;

    let enterDelaySec = 0;
    if (effectiveMode === "after-previous") {
      enterDelaySec = Math.max(0, prevEnterEndSec + seqGapSec);
    } else if (effectiveMode === "custom-delay") {
      enterDelaySec = Math.max(0, (blk.transitionOptions.enterDelayMs ?? 0) / 1000);
    } else {
      enterDelaySec = 0;
    }

    const wantsEnter =
      timing.enterSec > 0 ||
      effectiveMode === "after-previous" ||
      enterDelaySec > 0 ||
      blk.transitionEffect !== "none";
    const enterSec =
      wantsEnter && blk.transitionEffect !== "none"
        ? Math.min(transSec, timing.durationSec * 0.85)
        : 0;

    rawResults.push({ enterDelaySec, enterSec, exitSec });
    prevEnterEndSec = Math.max(prevEnterEndSec, enterDelaySec + enterSec);
  }

  // If chained sequential entry exceeds the card's available display window, compress proportionally
  const maxEnd = rawResults.reduce((m, r) => Math.max(m, r.enterDelaySec + r.enterSec), 0);
  if (maxEnd > maxEntryWindow && maxEnd > 0.05) {
    const compress = maxEntryWindow / maxEnd;
    return rawResults.map((r) => ({
      enterDelaySec: round3(r.enterDelaySec * compress),
      enterSec: round3(r.enterSec * compress),
      exitSec: r.exitSec,
    }));
  }

  return rawResults.map((r) => ({
    enterDelaySec: round3(r.enterDelaySec),
    enterSec: round3(r.enterSec),
    exitSec: round3(r.exitSec),
  }));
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
  /** Vertical offset from card center anchor (anchorY) to primary Subtext block center. */
  subtextCenterOffsetPx: number;
  /** Card bounding box geometry in canvas pixels (centered on config.x, config.y). */
  boxLeftPx: number;
  boxTopPx: number;
  boxWidthPx: number;
  boxHeightPx: number;
  /** Full ordered list of visible blocks (Main Title + all non-empty Subtexts). */
  blocks: TitleCardBlockLayout[];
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

  const safeStart = Number.isFinite(clipStartSec) ? round3(clipStartSec) : 0;
  const safeClipDur =
    Number.isFinite(clipDurationSec) && clipDurationSec > 0
      ? round3(clipDurationSec)
      : Math.max(TITLE_CARD_FALLBACK_DURATION_SEC, config.manualDurationSec, config.minDurationSec);
  const clipEnd = safeStart + safeClipDur;

  const subtexts = resolveCardSubtexts(text);
  const hasContent = Boolean(text.title.trim() || subtexts.some((s) => s.text.trim().length > 0));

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
  let startRelSec = 0;
  let durationSec = 0;
  let overlapsLyrics = false;

  if (config.behavior === "always") {
    durationSec = safeClipDur;
    overlapsLyrics =
      firstCueRelSec !== null &&
      (lyricsStyleY === undefined || Math.abs(config.y - lyricsStyleY) < 0.24);
  } else if (config.behavior === "custom") {
    const fallbackDur = Math.min(safeClipDur, Math.max(0.5, config.manualDurationSec));
    const rawStart =
      typeof config.customStartSec === "number" && Number.isFinite(config.customStartSec)
        ? config.customStartSec
        : 0;
    const rawEnd =
      typeof config.customEndSec === "number" && Number.isFinite(config.customEndSec)
        ? config.customEndSec
        : rawStart + fallbackDur;
    startRelSec = round3(Math.max(0, Math.min(Math.max(0, safeClipDur - 0.25), rawStart)));
    const clampedEnd = round3(Math.max(startRelSec + 0.25, Math.min(safeClipDur, rawEnd)));
    durationSec = round3(Math.max(0, clampedEnd - startRelSec));
    if (lyricsEnabled) {
      const winStart = safeStart + startRelSec;
      const winEnd = winStart + durationSec;
      overlapsLyrics = shiftedCues.some(
        (c) => c.endSec > winStart + 0.05 && c.startSec < winEnd - 0.05
      );
    }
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
    (config.animateIn || (config.behavior === "custom" && startRelSec > 0.05)) && durationSec > 0
      ? round3(Math.min(transSec, durationSec * 0.45))
      : 0;
  const exitSec =
    config.behavior !== "always" && durationSec > 0
      ? round3(
          Math.min(
            transSec,
            durationSec * (enterSec > 0 ? 0.45 : 0.85)
          )
        )
      : 0;

  const shouldRender = Boolean(config.enabled && hasContent && !skipped && durationSec >= 0.05);

  return {
    shouldRender,
    hasContent,
    skipped,
    skipReason,
    availableIntroSec,
    firstCueRelSec,
    startSec: round3(safeStart + startRelSec),
    endSec: round3(safeStart + startRelSec + durationSec),
    durationSec,
    enterSec,
    exitSec,
    overlapsLyrics,
  };
}

/**
 * Resolves exact End Card start/end window, transition durations, skip state, and
 * lyrics overlap warnings identically for both PreviewCanvas and FFmpeg/ASS export.
 */
export function resolveEndCardTiming(params: {
  config: EndCardConfig;
  text: TitleCardText;
  shiftedCues: readonly LyricCue[];
  clipStartSec: number;
  clipDurationSec: number;
  lyricsEnabled: boolean;
}): ResolvedEndCardTiming {
  const { config, text, shiftedCues, clipStartSec, clipDurationSec, lyricsEnabled } = params;

  const safeStart = Number.isFinite(clipStartSec) ? round3(clipStartSec) : 0;
  const safeClipDur =
    Number.isFinite(clipDurationSec) && clipDurationSec > 0
      ? round3(clipDurationSec)
      : Math.max(TITLE_CARD_FALLBACK_DURATION_SEC, config.manualDurationSec, config.minDurationSec);
  const clipEnd = safeStart + safeClipDur;

  const subtexts = resolveCardSubtexts(text);
  const hasContent = Boolean(text.title.trim() || subtexts.some((s) => s.text.trim().length > 0));

  let lastCueRelEndSec: number | null = null;
  if (lyricsEnabled) {
    for (const cue of shiftedCues) {
      if (cue.endSec <= safeStart + 0.05 || cue.startSec >= clipEnd - 0.05) continue;
      const relEnd = round3(Math.min(safeClipDur, Math.max(0, cue.endSec - safeStart)));
      if (lastCueRelEndSec === null || relEnd > lastCueRelEndSec) {
        lastCueRelEndSec = relEnd;
      }
    }
  }

  const availableOutroSec =
    lastCueRelEndSec !== null
      ? round3(Math.max(0, safeClipDur - lastCueRelEndSec - TITLE_CARD_LEAD_GAP_SEC))
      : null;

  let skipped = false;
  let skipReason: "outro-too-short" | undefined;
  let startRelSec = safeClipDur;
  let durationSec = 0;
  let overlapsLyrics = false;

  if (config.behavior === "custom") {
    const fallbackDur = Math.min(safeClipDur, Math.max(0.5, config.manualDurationSec));
    const rawStart =
      typeof config.customStartSec === "number" && Number.isFinite(config.customStartSec)
        ? config.customStartSec
        : Math.max(0, safeClipDur - fallbackDur);
    const rawEnd =
      typeof config.customEndSec === "number" && Number.isFinite(config.customEndSec)
        ? config.customEndSec
        : Math.min(safeClipDur, rawStart + fallbackDur);
    startRelSec = round3(Math.max(0, Math.min(Math.max(0, safeClipDur - 0.25), rawStart)));
    const clampedEnd = round3(Math.max(startRelSec + 0.25, Math.min(safeClipDur, rawEnd)));
    durationSec = round3(Math.max(0, clampedEnd - startRelSec));
    if (lyricsEnabled) {
      const winStart = safeStart + startRelSec;
      const winEnd = winStart + durationSec;
      overlapsLyrics = shiftedCues.some(
        (c) => c.endSec > winStart + 0.05 && c.startSec < winEnd - 0.05
      );
    }
  } else if (config.behavior === "manual") {
    durationSec = round3(Math.min(safeClipDur, Math.max(0.5, config.manualDurationSec)));
    startRelSec = round3(Math.max(0, safeClipDur - durationSec));
    overlapsLyrics = lastCueRelEndSec !== null && startRelSec < lastCueRelEndSec + 0.05;
  } else {
    // behavior === "auto" ("After Lyrics")
    if (lastCueRelEndSec === null) {
      durationSec = round3(
        Math.min(safeClipDur, Math.max(config.minDurationSec, TITLE_CARD_FALLBACK_DURATION_SEC))
      );
      startRelSec = round3(Math.max(0, safeClipDur - durationSec));
    } else if (availableOutroSec !== null && availableOutroSec < config.minDurationSec) {
      if (config.skipIfOutroTooShort) {
        skipped = true;
        skipReason = "outro-too-short";
        durationSec = 0;
        startRelSec = safeClipDur;
      } else {
        durationSec = round3(Math.min(safeClipDur, Math.max(0.5, config.minDurationSec)));
        startRelSec = round3(Math.max(0, safeClipDur - durationSec));
        overlapsLyrics = startRelSec < lastCueRelEndSec + 0.05;
      }
    } else {
      startRelSec = round3(Math.min(safeClipDur, lastCueRelEndSec + TITLE_CARD_LEAD_GAP_SEC));
      durationSec = round3(Math.max(0, safeClipDur - startRelSec));
    }
  }

  const reachesEnd = startRelSec + durationSec >= safeClipDur - 0.05;
  const shouldExit = config.animateOut || (config.behavior === "custom" && !reachesEnd);
  const transSec =
    config.transitionEffect === "none" ? 0 : Math.max(0, config.transitionMs) / 1000;
  const enterSec =
    durationSec > 0
      ? round3(Math.min(transSec, durationSec * (shouldExit ? 0.45 : 0.85)))
      : 0;
  const exitSec =
    shouldExit && durationSec > 0 ? round3(Math.min(transSec, durationSec * 0.45)) : 0;

  const shouldRender = Boolean(config.enabled && hasContent && !skipped && durationSec >= 0.05);

  return {
    shouldRender,
    hasContent,
    skipped,
    skipReason,
    availableOutroSec,
    lastCueRelEndSec,
    startSec: round3(safeStart + startRelSec),
    endSec: round3(safeStart + startRelSec + durationSec),
    durationSec,
    enterSec,
    exitSec,
    overlapsLyrics,
    holdAtEndBoundary: !shouldExit,
  };
}

/**
 * Evaluates instantaneous card opacity, Y translation, and scale at a given playback time.
 * Shared identically by Title Card and End Card for 1:1 preview/export parity.
 */
export function evaluateTitleCardAtTime(params: {
  timing: ResolvedCardTimingBase;
  config: { transitionEffect: TitleCardTransition };
  playbackSec: number;
  titleFontSizePx: number;
}): EvaluatedTitleCardFrame {
  const { timing, config, playbackSec, titleFontSizePx } = params;
  if (!timing.shouldRender) {
    return { visible: false, opacity: 0, translateYPx: 0, scale: 1 };
  }
  const pastEnd = timing.holdAtEndBoundary
    ? playbackSec > timing.endSec + 0.001
    : playbackSec >= timing.endSec;
  if (playbackSec < timing.startSec - 0.001 || pastEnd) {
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
  config: CardVisualStyleConfig & {
    transitionEffect?: TitleCardTransition;
    transitionMs?: number;
  };
  width: number;
  height: number;
}): TitleCardLayoutMetrics {
  const { text, config, width, height } = params;
  const shortEdge = Math.max(1, Math.min(width, height));
  const scaleFactor = shortEdge / 1080;

  const titleFontSize = Math.max(12, config.titleFontSizePx * scaleFactor);
  const subtextFontSize = Math.max(10, config.subtextFontSizePx * scaleFactor);
  const titleLineHeightMult = config.titleLineHeightMult ?? ACTIVE_LINE_HEIGHT_MULT;
  const titleLetterSpacingPx = (config.titleLetterSpacingPx ?? 0) * scaleFactor;
  const cardTransitionEffect: TitleCardTransition = config.transitionEffect ?? "fade";
  const cardTransitionMs = config.transitionMs ?? 500;
  const cardTransitionOptions = normalizeTextTransitionOptions(
    config.transitionOptions ?? DEFAULT_TEXT_TRANSITION_OPTIONS
  );
  const cardIdleEffect = normalizeTextIdleConfig(config.idleEffect ?? DEFAULT_TEXT_IDLE_CONFIG);
  const cardCharBg = normalizeCharBackgroundConfig(
    config.charBackground ?? DEFAULT_CHAR_BACKGROUND_CONFIG
  );

  const titleMaxChars = computeMaxCharsPerLine({
    width,
    height,
    fontSizePx: config.titleFontSizePx,
    maxWidthPct: config.maxWidthPct,
    bold: config.titleBold,
    fontFamily: config.fontFamily,
  });

  const titleLines = text.title.trim() ? wrapLyricText(text.title, titleMaxChars) : [];
  const titleBlockHeightPx =
    titleLines.length > 0 ? titleLines.length * titleFontSize * titleLineHeightMult : 0;

  const rawSubtexts = resolveCardSubtexts(text);
  const blocks: TitleCardBlockLayout[] = [];

  if (titleLines.length > 0) {
    blocks.push({
      id: "title",
      role: "title",
      subtextIndex: -1,
      lines: titleLines,
      text: titleLines.join("\n"),
      fontFamily: config.fontFamily,
      fontSizePx: titleFontSize,
      bold: config.titleBold,
      color: config.titleColor,
      colorMode: config.titleColorMode || "solid",
      gradientColors: config.titleGradientColors || ["#3771c8", "#00aa00", "#ff6600"],
      gradientDirection: config.titleGradientDirection || "horizontal",
      opacity: 1,
      letterSpacingPx: titleLetterSpacingPx,
      lineHeightMult: titleLineHeightMult,
      blockHeightPx: titleBlockHeightPx,
      gapAbovePx: 0,
      centerOffsetPx: 0,
      align: config.align,
      positionMode: "flow",
      anchorXPx: 0,
      centerYPx: 0,
      freeX: config.x,
      freeY: config.y,
      outlineColor: config.outlineColor,
      outlineWidth: config.outlineWidth,
      shadowColor: config.shadowColor || "#000000",
      shadowDepth: config.shadowDepth,
      entryTimingMode: "together",
      transitionEffect: cardTransitionEffect,
      transitionMs: cardTransitionMs,
      transitionOptions: cardTransitionOptions,
      idleEffect: cardIdleEffect,
      charBackground: cardCharBg,
    });
  }

  for (let idx = 0; idx < rawSubtexts.length; idx++) {
    const subItem = rawSubtexts[idx];
    if (!subItem.text.trim()) continue;
    const st = resolveCardSubtextStyle(config, subItem.id, idx);
    const effColor = resolveEffectiveSubtextColor(config, st);
    const subFontFamily = st.fontFamily || config.fontFamily;
    const subSizePx = Math.max(10, st.fontSizePx * scaleFactor);
    const subMaxChars = computeMaxCharsPerLine({
      width,
      height,
      fontSizePx: st.fontSizePx,
      maxWidthPct: config.maxWidthPct,
      bold: st.bold,
      fontFamily: subFontFamily,
    });
    const lines = wrapLyricText(subItem.text, subMaxChars);
    if (lines.length === 0) continue;

    const lineHeightMult = st.lineHeightMult || ACTIVE_LINE_HEIGHT_MULT;
    const blockHeightPx = lines.length * subSizePx * lineHeightMult;
    const gapAbovePx = st.gapPx * scaleFactor;
    const useCustomStroke = st.strokeShadowMode === "custom";
    const resolvedAlign: TextAlign =
      st.alignOverride && st.alignOverride !== "match-card" ? st.alignOverride : config.align;
    const positionMode: SubtextPositionMode = st.positionMode ?? "flow";
    const freeX = st.freeX ?? 0.5;
    const freeY = st.freeY ?? 0.82;

    blocks.push({
      id: subItem.id,
      role: "subtext",
      subtextIndex: idx,
      lines,
      text: lines.join("\n"),
      fontFamily: subFontFamily,
      fontSizePx: subSizePx,
      bold: st.bold,
      color: effColor.color,
      colorMode: effColor.colorMode,
      gradientColors: effColor.gradientColors,
      gradientDirection: effColor.gradientDirection,
      opacity: st.opacity,
      letterSpacingPx: st.letterSpacingPx * scaleFactor,
      lineHeightMult,
      blockHeightPx,
      gapAbovePx,
      centerOffsetPx: 0,
      align: resolvedAlign,
      positionMode,
      anchorXPx: 0,
      centerYPx: 0,
      freeX,
      freeY,
      outlineColor: useCustomStroke ? (st.outlineColor ?? config.outlineColor) : config.outlineColor,
      outlineWidth: useCustomStroke ? (st.outlineWidth ?? config.outlineWidth) : config.outlineWidth,
      shadowColor: useCustomStroke
        ? (st.shadowColor ?? config.shadowColor ?? "#000000")
        : (config.shadowColor || "#000000"),
      shadowDepth: useCustomStroke ? (st.shadowDepth ?? config.shadowDepth) : config.shadowDepth,
      entryTimingMode: st.entryTimingMode ?? "match-card",
      transitionEffect:
        st.transitionMode === "custom" ? st.transitionEffect : cardTransitionEffect,
      transitionMs: st.transitionMode === "custom" ? st.transitionMs : cardTransitionMs,
      transitionOptions:
        st.transitionMode === "custom"
          ? st.transitionOptions
          : {
              ...cardTransitionOptions,
              enterDelayMs: st.transitionOptions.enterDelayMs ?? 0,
            },
      idleEffect: st.idleMode === "custom" ? st.idleEffect : cardIdleEffect,
      charBackground: st.charBgMode === "custom" ? st.charBackground : cardCharBg,
    });
  }

  const baseX = config.x * width;
  const baseY = config.y * height;
  const boxWidthPx = Math.max(24, config.maxWidthPct * width);
  const boxLeftPx = baseX - boxWidthPx / 2;
  const boxRightPx = baseX + boxWidthPx / 2;
  const boxAnchorX = (a: TextAlign): number =>
    a === "left" ? boxLeftPx : a === "right" ? boxRightPx : baseX;

  const flowBlocks = blocks.filter((b) => b.positionMode === "flow");
  const pinTopBlocks = blocks.filter((b) => b.positionMode === "pin-top");
  const pinCenterBlocks = blocks.filter((b) => b.positionMode === "pin-center");
  const pinBottomBlocks = blocks.filter((b) => b.positionMode === "pin-bottom");
  const freeBlocks = blocks.filter((b) => b.positionMode === "free");

  const measureStackHeight = (list: TitleCardBlockLayout[]): number => {
    let h = 0;
    for (let i = 0; i < list.length; i++) {
      h += (i === 0 ? 0 : list[i].gapAbovePx) + list[i].blockHeightPx;
    }
    return Math.max(0, h);
  };

  // Preserve exact gapAbovePx=0 on first block in flow stack for backwards-compatible callers/tests
  if (flowBlocks.length > 0) {
    flowBlocks[0].gapAbovePx = 0;
  }
  const flowHeightPx = measureStackHeight(flowBlocks);
  const pinTopHeightPx = measureStackHeight(pinTopBlocks);
  const pinCenterHeightPx = measureStackHeight(pinCenterBlocks);
  const pinBottomHeightPx = measureStackHeight(pinBottomBlocks);

  const useCustomHeight = config.boxHeightMode === "custom";
  const boxHeightPx = useCustomHeight
    ? Math.max(24, (config.boxHeightPct ?? 0.75) * height)
    : Math.max(flowHeightPx, pinTopHeightPx, pinCenterHeightPx, pinBottomHeightPx);
  const boxTopPx = baseY - boxHeightPx / 2;
  const boxBottomPx = baseY + boxHeightPx / 2;

  const placeStack = (list: TitleCardBlockLayout[], startY: number) => {
    let cursorY = startY;
    for (let i = 0; i < list.length; i++) {
      const blk = list[i];
      if (i > 0) cursorY += blk.gapAbovePx;
      blk.anchorXPx = boxAnchorX(blk.align);
      blk.centerYPx = cursorY + blk.blockHeightPx / 2;
      blk.centerOffsetPx = blk.centerYPx - baseY;
      cursorY += blk.blockHeightPx;
    }
  };

  // Position Flow blocks inside Card Box
  if (flowBlocks.length > 0) {
    const vAlign = useCustomHeight ? (config.verticalAlign ?? "center") : "center";
    if (vAlign === "top") {
      placeStack(flowBlocks, boxTopPx);
    } else if (vAlign === "bottom") {
      placeStack(flowBlocks, boxBottomPx - flowHeightPx);
    } else if (vAlign === "space-between" && flowBlocks.length > 1) {
      const pureBlocksH = flowBlocks.reduce((acc, b) => acc + b.blockHeightPx, 0);
      const evenGap = (boxHeightPx - pureBlocksH) / (flowBlocks.length - 1);
      let cursorY = boxTopPx;
      for (let i = 0; i < flowBlocks.length; i++) {
        const blk = flowBlocks[i];
        blk.anchorXPx = boxAnchorX(blk.align);
        blk.centerYPx = cursorY + blk.blockHeightPx / 2;
        blk.centerOffsetPx = blk.centerYPx - baseY;
        cursorY += blk.blockHeightPx + evenGap;
      }
    } else {
      placeStack(flowBlocks, baseY - flowHeightPx / 2);
    }
  }

  // Position Pinned blocks cleanly against Card Box edges / center
  if (pinTopBlocks.length > 0) {
    placeStack(pinTopBlocks, boxTopPx);
  }
  if (pinCenterBlocks.length > 0) {
    placeStack(pinCenterBlocks, baseY - pinCenterHeightPx / 2);
  }
  if (pinBottomBlocks.length > 0) {
    placeStack(pinBottomBlocks, boxBottomPx - pinBottomHeightPx);
  }

  // Position Free blocks independently on the full frame
  for (const blk of freeBlocks) {
    blk.anchorXPx = blk.freeX * width;
    blk.centerYPx = blk.freeY * height;
    blk.centerOffsetPx = blk.centerYPx - baseY;
  }

  const totalHeightPx = boxHeightPx;
  const titleBlock = blocks.find((b) => b.role === "title");
  const firstSubBlock = blocks.find((b) => b.role === "subtext");
  const subtextLines = firstSubBlock ? firstSubBlock.lines : [];
  const subtextBlockHeightPx = firstSubBlock ? firstSubBlock.blockHeightPx : 0;
  const gapPx = titleBlock && firstSubBlock ? firstSubBlock.gapAbovePx : 0;

  return {
    scaleFactor,
    titleFontSize,
    subtextFontSize: firstSubBlock ? firstSubBlock.fontSizePx : subtextFontSize,
    titleLines,
    subtextLines,
    titleText: titleLines.join("\n"),
    subtextText: subtextLines.join("\n"),
    titleBlockHeightPx,
    subtextBlockHeightPx,
    gapPx,
    totalHeightPx,
    titleCenterOffsetPx: titleBlock ? titleBlock.centerOffsetPx : 0,
    subtextCenterOffsetPx: firstSubBlock ? firstSubBlock.centerOffsetPx : 0,
    boxLeftPx,
    boxTopPx,
    boxWidthPx,
    boxHeightPx,
    blocks,
  };
}
