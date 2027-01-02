import { clampNumber, round3 } from "./colorUtils.js";
import type { LyricCue } from "./types.js";

export type InstrumentalBreakStyle =
  | "notes"
  | "dots"
  | "instrumental"
  | "rock"
  | "rap"
  | "custom";

export interface InstrumentalBreakConfig {
  enabled: boolean;
  style: InstrumentalBreakStyle;
  customText: string;
  /** Minimum vocal gap duration (seconds) required to show the indicator (2..20s). */
  minGapSec: number;
  /** Also display during long song intros before lyric #1 (off by default to avoid Title Card clutter). */
  showInIntro: boolean;
}

export const INSTRUMENTAL_BREAK_MIN_GAP = 2;
export const INSTRUMENTAL_BREAK_MAX_GAP = 20;

export const INSTRUMENTAL_BREAK_PRESETS: ReadonlyArray<{
  id: InstrumentalBreakStyle;
  label: string;
  previewText: string;
  description: string;
}> = [
  { id: "notes", label: "Music Notes", previewText: "♪ ♪ ♪", description: "Classic karaoke music notes" },
  { id: "dots", label: "Pulsing Dots", previewText: "• • •", description: "Apple Music / Spotify style dots" },
  {
    id: "instrumental",
    label: "Instrumental",
    previewText: "♫ Instrumental ♫",
    description: "Clean instrumental break label",
  },
  { id: "rock", label: "Rock Solo", previewText: "🎸 Guitar Solo 🎸", description: "Rock & band guitar break" },
  { id: "rap", label: "Rap / Beat", previewText: "🎤 Beat Break 🎤", description: "Hip-hop / rap instrumental break" },
  { id: "custom", label: "Custom", previewText: "🎵", description: "Any custom text or emoji" },
];

export const DEFAULT_INSTRUMENTAL_BREAK_CONFIG: InstrumentalBreakConfig = {
  enabled: false,
  style: "notes",
  customText: "♪ ♪ ♪",
  minGapSec: 5.0,
  showInIntro: false,
};

const VALID_STYLES = new Set<InstrumentalBreakStyle>([
  "notes",
  "dots",
  "instrumental",
  "rock",
  "rap",
  "custom",
]);

export function normalizeInstrumentalBreakConfig(
  raw?: Partial<InstrumentalBreakConfig> | null
): InstrumentalBreakConfig {
  const src = raw ?? {};
  const style: InstrumentalBreakStyle =
    src.style && VALID_STYLES.has(src.style) ? src.style : DEFAULT_INSTRUMENTAL_BREAK_CONFIG.style;
  const customText =
    typeof src.customText === "string"
      ? src.customText.slice(0, 60)
      : DEFAULT_INSTRUMENTAL_BREAK_CONFIG.customText;
  const minGapSec = Number(
    clampNumber(
      src.minGapSec ?? DEFAULT_INSTRUMENTAL_BREAK_CONFIG.minGapSec,
      INSTRUMENTAL_BREAK_MIN_GAP,
      INSTRUMENTAL_BREAK_MAX_GAP,
      DEFAULT_INSTRUMENTAL_BREAK_CONFIG.minGapSec
    ).toFixed(1)
  );
  return {
    enabled: Boolean(src.enabled),
    style,
    customText,
    minGapSec,
    showInIntro: Boolean(src.showInIntro),
  };
}

export function resolveInstrumentalBreakText(
  config?: Partial<InstrumentalBreakConfig> | null
): string {
  const normalized = normalizeInstrumentalBreakConfig(config);
  if (normalized.style === "custom") {
    const trimmed = normalized.customText.trim();
    return trimmed || "♪ ♪ ♪";
  }
  const preset = INSTRUMENTAL_BREAK_PRESETS.find((p) => p.id === normalized.style);
  return preset?.previewText ?? "♪ ♪ ♪";
}

export interface InstrumentalBreakWindow {
  key: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface EvaluatedInstrumentalBreak {
  key: string;
  text: string;
  opacity: number;
  scale: number;
}

const BREAK_EDGE_PAD_START_SEC = 0.45;
const BREAK_EDGE_PAD_END_SEC = 0.5;
const BREAK_BEFORE_COUNTDOWN_PAD_SEC = 0.3;
const BREAK_CARD_PAD_SEC = 0.25;
const BREAK_MIN_VISIBLE_DUR_SEC = 1.0;
const BREAK_FADE_SEC = 0.45;
const BREAK_PULSE_PERIOD_SEC = 2.2;

/**
 * Computes instrumental break display windows between lyric cues (and optionally during long intros).
 * Automatically clears before karaoke countdown dots and avoids colliding with Title/End cards.
 */
export function buildInstrumentalBreakWindows(params: {
  cues: readonly LyricCue[];
  config?: Partial<InstrumentalBreakConfig> | null;
  countdownWindows?: readonly { startSec: number; endSec: number }[];
  titleCardWindow?: { startSec: number; endSec: number } | null;
  endCardWindow?: { startSec: number; endSec: number } | null;
  clipStartSec?: number;
}): InstrumentalBreakWindow[] {
  const cfg = normalizeInstrumentalBreakConfig(params.config);
  if (!cfg.enabled || params.cues.length === 0) return [];

  const text = resolveInstrumentalBreakText(cfg);
  const clipStart = params.clipStartSec ?? 0;
  const countdowns = params.countdownWindows ?? [];
  const titleWin = params.titleCardWindow ?? null;
  const endWin = params.endCardWindow ?? null;

  const candidates: Array<{ key: string; rawStart: number; rawEnd: number }> = [];

  if (cfg.showInIntro) {
    const firstStart = params.cues[0].startSec;
    if (firstStart - clipStart >= cfg.minGapSec) {
      candidates.push({
        key: "ib_intro",
        rawStart: clipStart,
        rawEnd: firstStart,
      });
    }
  }

  for (let i = 1; i < params.cues.length; i++) {
    const prevEnd = params.cues[i - 1].endSec;
    const nextStart = params.cues[i].startSec;
    if (nextStart - prevEnd >= cfg.minGapSec) {
      candidates.push({
        key: `ib_${i}`,
        rawStart: prevEnd,
        rawEnd: nextStart,
      });
    }
  }

  const out: InstrumentalBreakWindow[] = [];

  for (const cand of candidates) {
    let startSec = cand.rawStart + BREAK_EDGE_PAD_START_SEC;
    let endSec = cand.rawEnd - BREAK_EDGE_PAD_END_SEC;

    // Pull back end cleanly before any karaoke countdown window that sits inside/ends this gap
    for (const cd of countdowns) {
      if (cd.endSec >= cand.rawStart && cd.startSec <= cand.rawEnd + 0.1) {
        endSec = Math.min(endSec, cd.startSec - BREAK_BEFORE_COUNTDOWN_PAD_SEC);
      }
    }

    // Avoid overlapping active Title Card or End Card windows
    if (titleWin && titleWin.endSec > startSec && titleWin.startSec < endSec) {
      startSec = Math.max(startSec, titleWin.endSec + BREAK_CARD_PAD_SEC);
    }
    if (endWin && endWin.startSec < endSec && endWin.endSec > startSec) {
      endSec = Math.min(endSec, endWin.startSec - BREAK_CARD_PAD_SEC);
    }

    startSec = round3(startSec);
    endSec = round3(endSec);
    if (endSec - startSec < BREAK_MIN_VISIBLE_DUR_SEC) continue;

    out.push({ key: cand.key, startSec, endSec, text });
  }

  return out;
}

/**
 * Evaluates active instrumental break indicator state (smooth fade + gentle breathing pulse)
 * at a given playback timestamp.
 */
export function evaluateInstrumentalBreakAtTime(
  windows: readonly InstrumentalBreakWindow[],
  timeSec: number
): EvaluatedInstrumentalBreak | null {
  for (const w of windows) {
    if (timeSec < w.startSec || timeSec >= w.endSec) continue;

    const elapsed = timeSec - w.startSec;
    const remaining = w.endSec - timeSec;
    const fadeSec = Math.min(BREAK_FADE_SEC, (w.endSec - w.startSec) * 0.35);

    let edgeFade = 1;
    if (fadeSec > 0.01) {
      if (elapsed < fadeSec) edgeFade = Math.min(edgeFade, elapsed / fadeSec);
      if (remaining < fadeSec) edgeFade = Math.min(edgeFade, remaining / fadeSec);
    }

    // Smooth breathing pulse between 0.58 and 1.0 opacity, 0.975..1.025 scale
    const phase = (elapsed / BREAK_PULSE_PERIOD_SEC) * Math.PI * 2;
    const pulse01 = 0.5 + 0.5 * Math.sin(phase - Math.PI / 2);
    const pulseOpacity = 0.58 + 0.42 * pulse01;
    const scale = 0.975 + 0.05 * pulse01;
    const opacity = Math.max(0, Math.min(1, edgeFade * pulseOpacity));
    if (opacity <= 0.01) return null;

    return {
      key: w.key,
      text: w.text,
      opacity,
      scale,
    };
  }
  return null;
}
