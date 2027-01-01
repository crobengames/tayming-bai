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
  type CardVisualStyleConfig,
  type CharBackgroundConfig,
  type EndCardConfig,
  type GradientDirection,
  type LyricCue,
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
  transitionEffect: TitleCardTransition;
  transitionMs: number;
  transitionOptions: TextTransitionOptions;
  idleEffect: TextIdleConfig;
  charBackground: CharBackgroundConfig;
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

  const safeStart = Math.max(0, Number.isFinite(clipStartSec) ? clipStartSec : 0);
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

  const safeStart = Math.max(0, Number.isFinite(clipStartSec) ? clipStartSec : 0);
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

  if (config.behavior === "manual") {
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

  const transSec =
    config.transitionEffect === "none" ? 0 : Math.max(0, config.transitionMs) / 1000;
  const enterSec =
    durationSec > 0
      ? round3(Math.min(transSec, durationSec * (config.animateOut ? 0.45 : 0.85)))
      : 0;
  const exitSec =
    config.animateOut && durationSec > 0 ? round3(Math.min(transSec, durationSec * 0.45)) : 0;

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
    holdAtEndBoundary: !config.animateOut,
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
    const gapAbovePx = blocks.length > 0 ? st.gapPx * scaleFactor : 0;

    blocks.push({
      id: subItem.id,
      role: "subtext",
      subtextIndex: idx,
      lines,
      text: lines.join("\n"),
      fontFamily: subFontFamily,
      fontSizePx: subSizePx,
      bold: st.bold,
      color: st.color,
      colorMode: st.colorMode,
      gradientColors: st.gradientColors,
      gradientDirection: st.gradientDirection,
      opacity: st.opacity,
      letterSpacingPx: st.letterSpacingPx * scaleFactor,
      lineHeightMult,
      blockHeightPx,
      gapAbovePx,
      centerOffsetPx: 0,
      transitionEffect:
        st.transitionMode === "custom" ? st.transitionEffect : cardTransitionEffect,
      transitionMs: st.transitionMode === "custom" ? st.transitionMs : cardTransitionMs,
      transitionOptions:
        st.transitionMode === "custom" ? st.transitionOptions : cardTransitionOptions,
      idleEffect: st.idleMode === "custom" ? st.idleEffect : cardIdleEffect,
      charBackground: st.charBgMode === "custom" ? st.charBackground : cardCharBg,
    });
  }

  let totalHeightPx = 0;
  for (let i = 0; i < blocks.length; i++) {
    totalHeightPx += blocks[i].gapAbovePx + blocks[i].blockHeightPx;
  }
  totalHeightPx = Math.max(0, totalHeightPx);

  let cursorY = -totalHeightPx / 2;
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    cursorY += blk.gapAbovePx;
    blk.centerOffsetPx = cursorY + blk.blockHeightPx / 2;
    cursorY += blk.blockHeightPx;
  }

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
    blocks,
  };
}
