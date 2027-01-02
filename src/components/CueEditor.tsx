import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  stripMp4Extension,
  type KaraokeTimingUnit,
  type LyricCue,
  type LyricWordTiming,
} from "../shared/types";
import { round3 } from "../shared/colorUtils";
import { areCueWordsAligned } from "../shared/karaoke";
import {
  applyOffset,
  createCueId,
  formatLrc,
  formatSrt,
  formatTimestamp,
  parseTimestamp,
} from "../shared/subtitles";
import { resolveTimestampArrowStepSec, stepTimestampSec } from "../shared/timestampStep";
import { useEditableDraft } from "../hooks/useEditableDraft";
import { useActiveCueIndex, type PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { CueWordTimingDrawer } from "./CueWordTimingDrawer";
import { FontPicker } from "./ui/FontPicker";

interface CueEditorProps {
  cues: LyricCue[];
  shiftedCues?: LyricCue[];
  offsetMs: number;
  masterTimeShiftSec?: number;
  playbackStore: PlaybackTimeStore;
  duration: number;
  outputName: string;
  lyricsVisible: boolean;
  defaultFontFamily?: string;
  karaokeUnit?: KaraokeTimingUnit;
  hasAudio?: boolean;
  isProcessingLyrics?: boolean;
  onChangeCues: (cues: LyricCue[]) => void;
  onSeek: (sec: number) => void;
  onPlayFrom?: (sec: number) => void;
  onAlignWords?: () => void;
  onGoToInputs?: () => void;
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface CueTimestampInputProps {
  valueSec: number;
  title: string;
  onCommit: (sec: number) => void;
}

function CueTimestampInput({ valueSec, title, onCommit }: CueTimestampInputProps) {
  const draft = useEditableDraft<number>({
    value: valueSec,
    format: formatTimestamp,
    parse: (text) => {
      const parsed = parseTimestamp(text);
      return parsed !== null ? round3(parsed) : null;
    },
    onCommit,
  });

  return (
    <input
      type="text"
      value={draft.text}
      onFocus={(e) => {
        draft.startEditing();
        e.currentTarget.select();
      }}
      onChange={(e) => draft.setDraft(e.target.value)}
      onBlur={draft.commit}
      onKeyDown={(e) => {
        const stepDelta = resolveTimestampArrowStepSec(e);
        if (stepDelta !== null) {
          e.preventDefault();
          const base = parseTimestamp(draft.text) ?? valueSec;
          const nextSec = stepTimestampSec(base, stepDelta, 0);
          draft.setDraft(formatTimestamp(nextSec));
          onCommit(nextSec);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          draft.commit();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          draft.cancel();
          e.currentTarget.blur();
        }
      }}
      className={`w-[54px] rounded border bg-[#161616] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none ${
        draft.hasError ? "border-red-500/80" : "border-[#363636]"
      }`}
      title={`${title} (Arrow Up/Down: ±0.1s, Shift: ±1s, Alt: ±0.05s)`}
    />
  );
}

interface CueCardRowProps {
  cue: LyricCue;
  index: number;
  isActive: boolean;
  isExpanded: boolean;
  offsetMs: number;
  masterTimeShiftSec: number;
  defaultFontFamily: string;
  karaokeUnit: KaraokeTimingUnit;
  playbackStore: PlaybackTimeStore;
  activeRef?: React.RefObject<HTMLDivElement | null>;
  getRawAtPlayhead: () => number;
  onUpdateCue: (id: string, patch: Partial<LyricCue>) => void;
  onUpdateCueWords: (id: string, words: LyricWordTiming[] | undefined) => void;
  onUpdateCueFont: (id: string, fontFamily: string) => void;
  onSplitCue: (cue: LyricCue) => void;
  onDeleteCue: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onSeek: (sec: number) => void;
  onPlayFrom?: (sec: number) => void;
}

const CueCardRow = memo(function CueCardRow({
  cue,
  index,
  isActive,
  isExpanded,
  offsetMs,
  masterTimeShiftSec,
  defaultFontFamily,
  karaokeUnit,
  playbackStore,
  activeRef,
  getRawAtPlayhead,
  onUpdateCue,
  onUpdateCueWords,
  onUpdateCueFont,
  onSplitCue,
  onDeleteCue,
  onToggleExpand,
  onSeek,
  onPlayFrom,
}: CueCardRowProps) {
  const handleFontChange = useCallback(
    (fontFamily: string) => onUpdateCueFont(cue.id, fontFamily),
    [cue.id, onUpdateCueFont]
  );

  const handleWordsChange = useCallback(
    (words: LyricWordTiming[] | undefined) => onUpdateCueWords(cue.id, words),
    [cue.id, onUpdateCueWords]
  );

  const wordsAligned = areCueWordsAligned(cue.text, cue.words);

  return (
    <div
      ref={isActive ? activeRef : undefined}
      className={`rounded-md border p-2 transition ${
        isActive
          ? "border-[#FF6600] bg-[#FF6600]/12"
          : "border-white/[0.08] bg-[#242424] hover:border-white/[0.16]"
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() =>
            onSeek(Math.max(0, round3(cue.startSec + offsetMs / 1000 + masterTimeShiftSec)))
          }
          className={`shrink-0 rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
            isActive
              ? "bg-[#FF6600] text-black"
              : "bg-[#191919] text-neutral-400 hover:text-white"
          }`}
          title="Jump audio to this line"
        >
          #{index + 1}
        </button>

        <div className="flex min-w-0 items-center gap-0.5">
          <CueTimestampInput
            valueSec={cue.startSec}
            title="Start time (MM:SS.xx or seconds)"
            onCommit={(sec) =>
              onUpdateCue(cue.id, {
                startSec: sec,
                endSec: Math.max(sec + 0.2, cue.endSec),
              })
            }
          />
          <button
            type="button"
            onClick={() => {
              const rawAtPlayhead = getRawAtPlayhead();
              onUpdateCue(cue.id, {
                startSec: rawAtPlayhead,
                endSec: Math.max(rawAtPlayhead + 0.3, cue.endSec),
              });
            }}
            className="rounded border border-[#363636] bg-[#1a1a1a] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
            title="Set start time to current playhead"
          >
            In
          </button>
          <span className="text-[9px] text-neutral-600">→</span>
          <CueTimestampInput
            valueSec={cue.endSec}
            title="End time (MM:SS.xx or seconds)"
            onCommit={(sec) =>
              onUpdateCue(cue.id, {
                endSec: Math.max(cue.startSec + 0.15, sec),
              })
            }
          />
          <button
            type="button"
            onClick={() => {
              const rawAtPlayhead = getRawAtPlayhead();
              onUpdateCue(cue.id, {
                endSec: Math.max(cue.startSec + 0.2, rawAtPlayhead),
              });
            }}
            className="rounded border border-[#363636] bg-[#1a1a1a] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
            title="Set end time to current playhead"
          >
            Out
          </button>
        </div>
      </div>

      <div className="flex items-start gap-1">
        <textarea
          rows={Math.min(4, Math.max(1, cue.text.split("\n").length))}
          value={cue.text}
          onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
          title="Press Enter to insert a manual line break"
          className="flex-1 resize-none rounded border border-[#363636] bg-[#161616] px-2 py-1 text-xs leading-snug text-neutral-100 focus:border-[#3771C8] focus:outline-none"
        />
        <div className="flex shrink-0 flex-col gap-1">
          <button
            type="button"
            onClick={() => onSplitCue(cue)}
            className="rounded p-1 text-neutral-400 hover:bg-[#383838] hover:text-white"
            title="Split line in two"
          >
            <Scissors className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteCue(cue.id)}
            className="rounded p-1 text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
            title="Delete line"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Inline Word/Syllable Timing Drawer toggle & Per-Cue Font Override */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => onToggleExpand(cue.id)}
          className={`flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition ${
            wordsAligned
              ? "bg-[#3771C8]/20 text-sky-300 hover:bg-[#3771C8]/30"
              : "text-neutral-400 hover:bg-[#333] hover:text-neutral-200"
          }`}
          title="Edit per-word / syllable karaoke timing or Tap-to-Sync"
        >
          {isExpanded ? (
            <ChevronDown className="h-3 w-3" />
          ) : (
            <ChevronRight className="h-3 w-3" />
          )}
          <span>
            Karaoke: {wordsAligned ? `${cue.words?.length} custom` : "Auto"}
          </span>
        </button>

        <FontPicker
          allowInherit
          compact
          inheritLabel={`Default (${defaultFontFamily})`}
          value={cue.fontFamily ?? ""}
          onChange={handleFontChange}
          ariaLabel={`Font override for cue #${index + 1}`}
        />
      </div>

      {isExpanded && (
        <CueWordTimingDrawer
          cue={cue}
          offsetMs={offsetMs}
          masterTimeShiftSec={masterTimeShiftSec}
          karaokeUnit={karaokeUnit}
          playbackStore={playbackStore}
          onUpdateWords={handleWordsChange}
          onSeek={onSeek}
          onPlayFrom={onPlayFrom}
        />
      )}
    </div>
  );
});

export const CueEditor = memo(function CueEditor({
  cues,
  shiftedCues: providedShiftedCues,
  offsetMs,
  masterTimeShiftSec = 0,
  playbackStore,
  duration,
  outputName,
  lyricsVisible,
  defaultFontFamily = "Segoe UI",
  karaokeUnit = "syllable",
  hasAudio = false,
  isProcessingLyrics = false,
  onChangeCues,
  onSeek,
  onPlayFrom,
  onAlignWords,
  onGoToInputs,
}: CueEditorProps) {
  const [expandedCueId, setExpandedCueId] = useState<string | null>(null);
  const shifted = useMemo(
    () =>
      providedShiftedCues ??
      applyOffset(cues, offsetMs, duration > 0 ? duration : undefined),
    [providedShiftedCues, cues, offsetMs, duration]
  );
  const activeIdx = useActiveCueIndex(playbackStore, shifted);
  const activeCueId = activeIdx !== -1 ? shifted[activeIdx]?.id ?? null : null;
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeCueId && activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeCueId]);

  const cuesRef = useRef(cues);
  cuesRef.current = cues;

  const getRawAtPlayhead = useCallback(
    () => Math.max(0, round3(playbackStore.getTime() - masterTimeShiftSec - offsetMs / 1000)),
    [playbackStore, masterTimeShiftSec, offsetMs]
  );

  const updateCue = useCallback(
    (id: string, patch: Partial<LyricCue>) => {
      const next = cuesRef.current.map((c) => {
        if (c.id !== id) return c;
        const merged: LyricCue = { ...c, ...patch };
        // Clear stale word timings automatically if user edited text so words diverge
        if (
          patch.text !== undefined &&
          patch.words === undefined &&
          merged.words &&
          !areCueWordsAligned(merged.text, merged.words)
        ) {
          delete merged.words;
        }
        return merged;
      });
      // Only sort when startSec actually changed (avoids O(N log N) sort on every text keystroke)
      if (patch.startSec !== undefined) {
        next.sort((a, b) => a.startSec - b.startSec);
      }
      onChangeCues(next);
    },
    [onChangeCues]
  );

  const updateCueWords = useCallback(
    (id: string, words: LyricWordTiming[] | undefined) => {
      const next = cuesRef.current.map((c) => {
        if (c.id !== id) return c;
        if (!words || words.length === 0) {
          const { words: _dropped, ...rest } = c;
          return rest;
        }
        return { ...c, words };
      });
      onChangeCues(next);
    },
    [onChangeCues]
  );

  const updateCueFont = useCallback(
    (id: string, fontFamily: string) => {
      const trimmed = fontFamily.trim();
      const next = cuesRef.current.map((c) => {
        if (c.id !== id) return c;
        if (!trimmed) {
          const { fontFamily: _dropped, ...rest } = c;
          return rest;
        }
        return { ...c, fontFamily: trimmed };
      });
      onChangeCues(next);
    },
    [onChangeCues]
  );

  const deleteCue = useCallback(
    (id: string) => {
      onChangeCues(cuesRef.current.filter((c) => c.id !== id));
    },
    [onChangeCues]
  );

  const addCueAtPlayhead = useCallback(() => {
    const startSec = getRawAtPlayhead();
    const endSec = round3(startSec + 3);
    const newCue: LyricCue = {
      id: createCueId(),
      startSec,
      endSec,
      text: "New lyric line",
    };
    const next = [...cuesRef.current, newCue].sort((a, b) => a.startSec - b.startSec);
    onChangeCues(next);
  }, [getRawAtPlayhead, onChangeCues]);

  const splitCue = useCallback(
    (cue: LyricCue) => {
      const midTime = round3((cue.startSec + cue.endSec) / 2);
      const words = cue.text.trim().split(/\s+/);
      const midWord = Math.max(1, Math.floor(words.length / 2));
      const firstText = words.slice(0, midWord).join(" ") || cue.text;
      const secondText = words.slice(midWord).join(" ") || cue.text;

      const first: LyricCue = {
        ...cue,
        endSec: midTime,
        text: firstText,
      };
      const second: LyricCue = {
        id: createCueId(),
        startSec: midTime,
        endSec: cue.endSec,
        text: secondText,
        ...(cue.fontFamily ? { fontFamily: cue.fontFamily } : {}),
      };
      const list = cuesRef.current;
      const idx = list.findIndex((c) => c.id === cue.id);
      if (idx === -1) return;
      const copy = [...list];
      copy.splice(idx, 1, first, second);
      onChangeCues(copy);
    },
    [onChangeCues]
  );

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedCueId((prev) => (prev === id ? null : id));
  }, []);

  const safeBaseName = stripMp4Extension(outputName || "tayming-bai");

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Compact 2-Row Toolbar (fits 296px down to 260px cleanly) */}
      <div className="mb-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1 text-[11px] font-medium text-neutral-400">
            <span className="truncate">
              {cues.length} cue{cues.length === 1 ? "" : "s"}
            </span>
            {!lyricsVisible && (
              <span
                className="rounded bg-[#FF6600]/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
                title="Lyrics layer is hidden in Stage bar"
              >
                Hidden
              </span>
            )}
            {offsetMs !== 0 && (
              <span className="font-mono text-[10px] text-[#FF6600]">
                ({offsetMs > 0 ? "+" : ""}
                {offsetMs}ms)
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={cues.length === 0}
              onClick={() =>
                triggerDownload(
                  formatSrt(cues, offsetMs, duration > 0 ? duration : undefined),
                  `${safeBaseName}.srt`,
                  "text/plain;charset=utf-8"
                )
              }
              className="flex items-center gap-0.5 rounded border border-[#363636] bg-[#242424] px-1.5 py-0.5 text-[10px] text-neutral-200 transition hover:border-[#00AA00] hover:text-white disabled:opacity-40"
              title="Download SRT subtitles"
            >
              <Download className="h-2.5 w-2.5" />
              <span>SRT</span>
            </button>
            <button
              type="button"
              disabled={cues.length === 0}
              onClick={() =>
                triggerDownload(
                  formatLrc(cues, offsetMs, duration > 0 ? duration : undefined),
                  `${safeBaseName}.lrc`,
                  "text/plain;charset=utf-8"
                )
              }
              className="flex items-center gap-0.5 rounded border border-[#363636] bg-[#242424] px-1.5 py-0.5 text-[10px] text-neutral-200 transition hover:border-[#00AA00] hover:text-white disabled:opacity-40"
              title="Download LRC lyrics"
            >
              <Download className="h-2.5 w-2.5" />
              <span>LRC</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={addCueAtPlayhead}
            className="flex flex-1 items-center justify-center gap-1 rounded border border-[#363636] bg-[#242424] px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-[#3771C8] hover:text-white"
            title="Add line at current playhead"
          >
            <Plus className="h-3 w-3" />
            <span>Add Cue</span>
          </button>
          {onAlignWords && cues.length > 0 && (
            <button
              type="button"
              disabled={!hasAudio || isProcessingLyrics}
              onClick={onAlignWords}
              className="flex flex-1 items-center justify-center gap-1 rounded border border-[#3771C8]/60 bg-[#3771C8]/20 px-2 py-1 text-[11px] font-medium text-sky-200 transition hover:bg-[#3771C8]/35 disabled:cursor-not-allowed disabled:opacity-45"
              title="Use Gemini AI to detect exact per-word karaoke timestamps for all lines"
            >
              {isProcessingLyrics ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3 text-[#FF6600]" />
              )}
              <span>Sync Words</span>
            </button>
          )}
        </div>
      </div>

      {/* Cue list */}
      {cues.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/[0.12] bg-[#1a1a1a] p-5 text-center">
          <p className="text-xs font-medium text-neutral-200">No timed lyrics yet</p>
          <p className="text-[11px] leading-relaxed text-neutral-400">
            Paste lyrics, auto-generate from audio, import .SRT/.LRC in Inputs, or click Add Cue
            above.
          </p>
          {onGoToInputs && (
            <button
              type="button"
              onClick={onGoToInputs}
              className="mt-1 rounded-md border border-[#363636] bg-[#242424] px-3 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-[#3771C8] hover:text-white"
            >
              Open Inputs
            </button>
          )}
        </div>
      ) : (
        <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
          {cues.map((cue, index) => (
            <CueCardRow
              key={cue.id}
              cue={cue}
              index={index}
              isActive={activeCueId === cue.id}
              isExpanded={expandedCueId === cue.id}
              offsetMs={offsetMs}
              masterTimeShiftSec={masterTimeShiftSec}
              defaultFontFamily={defaultFontFamily}
              karaokeUnit={karaokeUnit}
              playbackStore={playbackStore}
              activeRef={activeRef}
              getRawAtPlayhead={getRawAtPlayhead}
              onUpdateCue={updateCue}
              onUpdateCueWords={updateCueWords}
              onUpdateCueFont={updateCueFont}
              onSplitCue={splitCue}
              onDeleteCue={deleteCue}
              onToggleExpand={handleToggleExpand}
              onSeek={onSeek}
              onPlayFrom={onPlayFrom}
            />
          ))}
        </div>
      )}
    </div>
  );
});
