import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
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
import { useEditableDraft } from "../hooks/useEditableDraft";
import { useActiveCueIndex, type PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { CueWordTimingDrawer } from "./CueWordTimingDrawer";
import { FontPicker } from "./ui/FontPicker";

interface CueEditorProps {
  cues: LyricCue[];
  offsetMs: number;
  playbackStore: PlaybackTimeStore;
  duration: number;
  outputName: string;
  lyricsVisible: boolean;
  defaultFontFamily?: string;
  karaokeUnit?: KaraokeTimingUnit;
  hasAudio?: boolean;
  isProcessingLyrics?: boolean;
  onToggleLyricsVisible: () => void;
  onChangeCues: (cues: LyricCue[]) => void;
  onSeek: (sec: number) => void;
  onPlayFrom?: (sec: number) => void;
  onAlignWords?: () => void;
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
      className={`w-16 rounded border bg-[#191919] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none ${
        draft.hasError ? "border-red-500/80" : "border-[#434343]"
      }`}
      title={title}
    />
  );
}

export const CueEditor = memo(function CueEditor({
  cues,
  offsetMs,
  playbackStore,
  duration,
  outputName,
  lyricsVisible,
  defaultFontFamily = "Segoe UI",
  karaokeUnit = "syllable",
  hasAudio = false,
  isProcessingLyrics = false,
  onToggleLyricsVisible,
  onChangeCues,
  onSeek,
  onPlayFrom,
  onAlignWords,
}: CueEditorProps) {
  const [expandedCueId, setExpandedCueId] = useState<string | null>(null);
  const shifted = useMemo(
    () => applyOffset(cues, offsetMs, duration > 0 ? duration : undefined),
    [cues, offsetMs, duration]
  );
  const activeIdx = useActiveCueIndex(playbackStore, shifted);
  const activeCueId = activeIdx !== -1 ? shifted[activeIdx]?.id ?? null : null;
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeCueId && activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeCueId]);

  const getRawAtPlayhead = () =>
    Math.max(0, round3(playbackStore.getTime() - offsetMs / 1000));

  const updateCue = (id: string, patch: Partial<LyricCue>) => {
    const next = cues
      .map((c) => {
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
      })
      .sort((a, b) => a.startSec - b.startSec);
    onChangeCues(next);
  };

  const updateCueWords = (id: string, words: LyricWordTiming[] | undefined) => {
    const next = cues.map((c) => {
      if (c.id !== id) return c;
      if (!words || words.length === 0) {
        const { words: _dropped, ...rest } = c;
        return rest;
      }
      return { ...c, words };
    });
    onChangeCues(next);
  };

  const updateCueFont = (id: string, fontFamily: string) => {
    const trimmed = fontFamily.trim();
    const next = cues.map((c) => {
      if (c.id !== id) return c;
      if (!trimmed) {
        const { fontFamily: _dropped, ...rest } = c;
        return rest;
      }
      return { ...c, fontFamily: trimmed };
    });
    onChangeCues(next);
  };

  const deleteCue = (id: string) => {
    onChangeCues(cues.filter((c) => c.id !== id));
  };

  const addCueAtPlayhead = () => {
    const startSec = getRawAtPlayhead();
    const endSec = round3(startSec + 3);
    const newCue: LyricCue = {
      id: createCueId(),
      startSec,
      endSec,
      text: "New lyric line",
    };
    const next = [...cues, newCue].sort((a, b) => a.startSec - b.startSec);
    onChangeCues(next);
  };

  const splitCue = (cue: LyricCue) => {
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
    const idx = cues.findIndex((c) => c.id === cue.id);
    if (idx === -1) return;
    const copy = [...cues];
    copy.splice(idx, 1, first, second);
    onChangeCues(copy);
  };

  const safeBaseName = stripMp4Extension(outputName || "tayming-bai");

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-neutral-400">
          {cues.length} cue{cues.length === 1 ? "" : "s"}
          {offsetMs !== 0 && (
            <span className="ml-1.5 text-[#FF6600]">
              ({offsetMs > 0 ? "+" : ""}
              {offsetMs}ms offset)
            </span>
          )}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleLyricsVisible}
            className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] transition ${
              lyricsVisible
                ? "border-[#FF6600]/50 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
                : "border-[#434343] bg-[#1e1e1e] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={lyricsVisible ? "Hide lyrics/subtitles (Preview & Export)" : "Show lyrics/subtitles"}
            aria-label={lyricsVisible ? "Hide lyrics" : "Show lyrics"}
          >
            {lyricsVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={addCueAtPlayhead}
            className="flex items-center gap-1 rounded border border-[#434343] bg-[#2c2c2c] px-2 py-1 text-[11px] text-neutral-200 hover:border-[#3771C8] hover:text-white"
            title="Add line at current playhead"
          >
            <Plus className="h-3 w-3" />
            Add
          </button>
          {onAlignWords && cues.length > 0 && (
            <button
              type="button"
              disabled={!hasAudio || isProcessingLyrics}
              onClick={onAlignWords}
              className="flex items-center gap-1 rounded border border-[#3771C8]/60 bg-[#3771C8]/20 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-[#3771C8]/35 disabled:cursor-not-allowed disabled:opacity-45"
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
            className="flex items-center gap-1 rounded border border-[#434343] bg-[#2c2c2c] px-2 py-1 text-[11px] text-neutral-200 hover:border-[#00AA00] disabled:opacity-40"
            title="Download SRT subtitles"
          >
            <Download className="h-3 w-3" />
            SRT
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
            className="flex items-center gap-1 rounded border border-[#434343] bg-[#2c2c2c] px-2 py-1 text-[11px] text-neutral-200 hover:border-[#00AA00] disabled:opacity-40"
            title="Download LRC lyrics"
          >
            <Download className="h-3 w-3" />
            LRC
          </button>
        </div>
      </div>

      {/* Cue list */}
      {cues.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[#434343] bg-[#1b1b1b] p-5 text-center">
          <p className="text-xs font-medium text-neutral-300">No timed lyrics yet</p>
          <p className="mt-1 text-[11px] text-neutral-500">
            Paste lyrics, auto-generate from audio, import .SRT/.LRC, or click Add above.
          </p>
        </div>
      ) : (
        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          {cues.map((cue, index) => {
            const isActive = activeCueId === cue.id;

            return (
              <div
                key={cue.id}
                ref={isActive ? activeRef : undefined}
                className={`rounded-md border p-2 transition ${
                  isActive
                    ? "border-[#FF6600] bg-[#FF6600]/12"
                    : "border-[#434343] bg-[#272727] hover:border-[#5a5a5a]"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSeek(Math.max(0, cue.startSec + offsetMs / 1000))}
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      isActive
                        ? "bg-[#FF6600] text-black"
                        : "bg-[#1c1c1c] text-neutral-400 hover:text-white"
                    }`}
                    title="Jump audio to this line"
                  >
                    #{index + 1}
                  </button>

                  <div className="flex items-center gap-1">
                    <CueTimestampInput
                      valueSec={cue.startSec}
                      title="Start time (MM:SS.xx or seconds)"
                      onCommit={(sec) =>
                        updateCue(cue.id, {
                          startSec: sec,
                          endSec: Math.max(sec + 0.2, cue.endSec),
                        })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const rawAtPlayhead = getRawAtPlayhead();
                        updateCue(cue.id, {
                          startSec: rawAtPlayhead,
                          endSec: Math.max(rawAtPlayhead + 0.3, cue.endSec),
                        });
                      }}
                      className="rounded border border-[#434343] bg-[#1e1e1e] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
                      title="Set start time to current playhead"
                    >
                      In
                    </button>
                    <span className="text-[10px] text-neutral-600">→</span>
                    <CueTimestampInput
                      valueSec={cue.endSec}
                      title="End time (MM:SS.xx or seconds)"
                      onCommit={(sec) =>
                        updateCue(cue.id, {
                          endSec: Math.max(cue.startSec + 0.15, sec),
                        })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const rawAtPlayhead = getRawAtPlayhead();
                        updateCue(cue.id, {
                          endSec: Math.max(cue.startSec + 0.2, rawAtPlayhead),
                        });
                      }}
                      className="rounded border border-[#434343] bg-[#1e1e1e] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
                      title="Set end time to current playhead"
                    >
                      Out
                    </button>
                  </div>
                </div>

                <div className="flex items-start gap-1.5">
                  <textarea
                    rows={Math.min(4, Math.max(1, cue.text.split("\n").length))}
                    value={cue.text}
                    onChange={(e) => updateCue(cue.id, { text: e.target.value })}
                    title="Press Enter to insert a manual line break"
                    className="flex-1 resize-none rounded border border-[#3d3d3d] bg-[#1a1a1a] px-2 py-1 text-xs leading-snug text-neutral-100 focus:border-[#3771C8] focus:outline-none"
                  />
                  <div className="flex shrink-0 flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => splitCue(cue)}
                      className="rounded p-1 text-neutral-400 hover:bg-[#383838] hover:text-white"
                      title="Split line in two"
                    >
                      <Scissors className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCue(cue.id)}
                      className="rounded p-1 text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
                      title="Delete line"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Inline Word/Syllable Timing Drawer toggle & Per-Cue Font Override */}
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCueId((prev) => (prev === cue.id ? null : cue.id))
                    }
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
                      areCueWordsAligned(cue.text, cue.words)
                        ? "bg-[#3771C8]/20 text-sky-300 hover:bg-[#3771C8]/30"
                        : "text-neutral-400 hover:bg-[#333] hover:text-neutral-200"
                    }`}
                    title="Edit per-word / syllable karaoke timing or Tap-to-Sync"
                  >
                    {expandedCueId === cue.id ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                    <span>
                      Karaoke Timing:{" "}
                      {areCueWordsAligned(cue.text, cue.words)
                        ? `${cue.words?.length} custom`
                        : "Auto"}
                    </span>
                  </button>

                  <FontPicker
                    allowInherit
                    compact
                    inheritLabel={`Default (${defaultFontFamily})`}
                    value={cue.fontFamily ?? ""}
                    onChange={(fontFamily) => updateCueFont(cue.id, fontFamily)}
                    ariaLabel={`Font override for cue #${index + 1}`}
                  />
                </div>

                {expandedCueId === cue.id && (
                  <CueWordTimingDrawer
                    cue={cue}
                    offsetMs={offsetMs}
                    karaokeUnit={karaokeUnit}
                    playbackStore={playbackStore}
                    onUpdateWords={(words) => updateCueWords(cue.id, words)}
                    onSeek={onSeek}
                    onPlayFrom={onPlayFrom}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
