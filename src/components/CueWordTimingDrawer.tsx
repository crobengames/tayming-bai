import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Hand, RotateCcw, Split, Square } from "lucide-react";
import type { KaraokeTimingUnit, LyricCue, LyricWordTiming } from "../shared/types";
import { round3 } from "../shared/colorUtils";
import {
  areCueWordsAligned,
  estimateWordTimings,
  subdivideWordToSyllables,
} from "../shared/karaoke";
import { formatTimestamp, parseTimestamp } from "../shared/subtitles";
import { resolveTimestampArrowStepSec, stepTimestampSec } from "../shared/timestampStep";
import { useEditableDraft } from "../hooks/useEditableDraft";
import type { PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";

interface CueWordTimingDrawerProps {
  cue: LyricCue;
  offsetMs: number;
  masterTimeShiftSec?: number;
  karaokeUnit: KaraokeTimingUnit;
  playbackStore: PlaybackTimeStore;
  onUpdateWords: (words: LyricWordTiming[] | undefined) => void;
  onSeek: (sec: number) => void;
  onPlayFrom?: (sec: number) => void;
}

function TokenTimeInput({
  valueSec,
  title,
  onCommit,
}: {
  valueSec: number;
  title: string;
  onCommit: (sec: number) => void;
}) {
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
        draft.hasError ? "border-red-500/80" : "border-[#3c3c3c]"
      }`}
      title={title}
    />
  );
}

export const CueWordTimingDrawer = memo(function CueWordTimingDrawer({
  cue,
  offsetMs,
  masterTimeShiftSec = 0,
  karaokeUnit,
  playbackStore,
  onUpdateWords,
  onSeek,
  onPlayFrom,
}: CueWordTimingDrawerProps) {
  const hasCustomWords = areCueWordsAligned(cue.text, cue.words);

  const tokens = useMemo<LyricWordTiming[]>(() => {
    if (hasCustomWords && cue.words) return cue.words;
    const est = estimateWordTimings(cue.text, cue.startSec, cue.endSec);
    return karaokeUnit === "syllable" ? est.flatMap((w) => subdivideWordToSyllables(w)) : est;
  }, [hasCustomWords, cue.words, cue.text, cue.startSec, cue.endSec, karaokeUnit]);

  const [tapActive, setTapActive] = useState(false);
  const [tapIndex, setTapIndex] = useState(0);
  const [tapBuffer, setTapBuffer] = useState<LyricWordTiming[]>([]);

  const getRawAtPlayhead = useCallback(
    () => Math.max(0, round3(playbackStore.getTime() - masterTimeShiftSec - offsetMs / 1000)),
    [playbackStore, masterTimeShiftSec, offsetMs]
  );

  const commitTokens = useCallback(
    (next: LyricWordTiming[]) => {
      const normalized = next.map((tok, idx) => {
        const clampedStart = round3(Math.max(cue.startSec, Math.min(cue.endSec - 0.02, tok.startSec)));
        const nextTok = next[idx + 1];
        const maxEnd = nextTok ? Math.max(clampedStart + 0.02, nextTok.startSec) : cue.endSec;
        const clampedEnd = round3(
          Math.max(clampedStart + 0.02, Math.min(Math.max(cue.endSec, maxEnd), tok.endSec))
        );
        return {
          text: tok.text,
          startSec: clampedStart,
          endSec: clampedEnd,
        };
      });
      onUpdateWords(normalized);
    },
    [cue.startSec, cue.endSec, onUpdateWords]
  );

  const handleEditToken = (idx: number, patch: Partial<LyricWordTiming>) => {
    const next = tokens.map((tok, i) => (i === idx ? { ...tok, ...patch } : tok));
    commitTokens(next);
  };

  const handleSplitToSyllables = () => {
    const baseWords = hasCustomWords && cue.words ? cue.words : estimateWordTimings(cue.text, cue.startSec, cue.endSec);
    const split = baseWords.flatMap((w) => subdivideWordToSyllables(w));
    commitTokens(split);
  };

  const startTapSync = () => {
    if (tokens.length === 0) return;
    setTapBuffer(tokens.map((t) => ({ ...t })));
    setTapIndex(0);
    setTapActive(true);
    const prerollSec = Math.max(
      0,
      round3(cue.startSec + offsetMs / 1000 + masterTimeShiftSec - 1.0)
    );
    if (onPlayFrom) {
      onPlayFrom(prerollSec);
    } else {
      onSeek(prerollSec);
    }
  };

  const stopTapSync = useCallback(() => {
    setTapActive(false);
    setTapIndex(0);
  }, []);

  const recordTapBeat = useCallback(() => {
    const nowRaw = getRawAtPlayhead();
    setTapBuffer((prev) => {
      if (tapIndex >= prev.length) return prev;
      const copy = prev.map((t) => ({ ...t }));
      const clampedNow = round3(Math.max(cue.startSec, Math.min(cue.endSec - 0.02, nowRaw)));

      copy[tapIndex].startSec = clampedNow;
      if (tapIndex > 0) {
        copy[tapIndex - 1].endSec = Math.max(
          round3(copy[tapIndex - 1].startSec + 0.03),
          clampedNow
        );
      }

      const nextIdx = tapIndex + 1;
      if (nextIdx >= copy.length) {
        copy[tapIndex].endSec = Math.max(round3(clampedNow + 0.05), cue.endSec);
        // Commit outside setState reducer via microtask
        queueMicrotask(() => {
          onUpdateWords(copy);
          setTapActive(false);
          setTapIndex(0);
        });
      } else {
        copy[tapIndex].endSec = Math.max(round3(clampedNow + 0.05), copy[nextIdx].startSec);
        setTapIndex(nextIdx);
      }
      return copy;
    });
  }, [cue.startSec, cue.endSec, getRawAtPlayhead, onUpdateWords, tapIndex]);

  // Capture Space / Escape exclusively while Tap-to-Sync is active so studio shortcuts don't conflict
  useEffect(() => {
    if (!tapActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        e.stopPropagation();
        recordTapBeat();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stopTapSync();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [tapActive, recordTapBeat, stopTapSync]);

  const activeList = tapActive ? tapBuffer : tokens;

  return (
    <div className="mt-2 space-y-2 rounded border border-[#3a3a3a] bg-[#181818] p-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
          {hasCustomWords ? `Custom (${tokens.length} tokens)` : `Auto-estimated (${tokens.length})`}
        </span>
        <div className="flex items-center gap-1">
          {!tapActive ? (
            <button
              type="button"
              onClick={startTapSync}
              className="flex items-center gap-1 rounded border border-[#FF6600]/60 bg-[#FF6600]/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-[#FF6600]/25"
              title="Play from 1s before this line and tap Space on each syllable/word beat"
            >
              <Hand className="h-3 w-3" />
              <span>Tap Sync</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={recordTapBeat}
                className="flex items-center gap-1 rounded bg-[#FF6600] px-2 py-0.5 text-[10px] font-bold text-black hover:bg-[#ff7a1f]"
                title="Click or press Space on each beat"
              >
                <span>
                  Tap "{activeList[tapIndex]?.text ?? ""}" ({tapIndex + 1}/{activeList.length})
                </span>
              </button>
              <button
                type="button"
                onClick={stopTapSync}
                className="flex items-center gap-0.5 rounded border border-[#434343] bg-[#242424] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:text-white"
                title="Cancel Tap Sync (Esc)"
              >
                <Square className="h-2.5 w-2.5" />
                <span>Stop</span>
              </button>
            </>
          )}

          {!tapActive && (
            <>
              <button
                type="button"
                onClick={handleSplitToSyllables}
                className="flex items-center gap-0.5 rounded border border-[#434343] bg-[#242424] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Split words into editable phonetic syllables"
              >
                <Split className="h-2.5 w-2.5" />
                <span>Syllables</span>
              </button>
              {hasCustomWords && (
                <button
                  type="button"
                  onClick={() => onUpdateWords(undefined)}
                  className="flex items-center gap-0.5 rounded border border-[#434343] bg-[#242424] px-1.5 py-0.5 text-[10px] text-neutral-400 hover:border-red-400/60 hover:text-red-300"
                  title="Clear custom token timings and return to automatic estimation"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>Auto</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {tapActive && (
        <div className="rounded border border-[#FF6600]/40 bg-[#FF6600]/10 px-2 py-1 text-[10px] text-amber-200">
          Tap <kbd className="rounded bg-black/40 px-1 font-mono">Space</kbd> on each highlighted
          beat (<kbd className="rounded bg-black/40 px-1 font-mono">Esc</kbd> to cancel).
        </div>
      )}

      <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
        {activeList.map((tok, idx) => {
          const isTapCurrent = tapActive && idx === tapIndex;
          const isTapDone = tapActive && idx < tapIndex;
          return (
            <div
              key={`${idx}_${tok.text}`}
              className={`flex items-center justify-between gap-1.5 rounded border px-1.5 py-1 text-[10px] ${
                isTapCurrent
                  ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                  : isTapDone
                    ? "border-[#00AA00]/40 bg-[#00AA00]/10 text-emerald-200"
                    : "border-[#2e2e2e] bg-[#202020] text-neutral-200"
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  onSeek(Math.max(0, round3(tok.startSec + offsetMs / 1000 + masterTimeShiftSec)))
                }
                className="min-w-0 flex-1 truncate text-left font-medium hover:text-[#FF6600]"
                title="Jump playhead to this token"
              >
                {tok.text}
              </button>

              {!tapActive && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <TokenTimeInput
                    valueSec={tok.startSec}
                    title="Token start time"
                    onCommit={(sec) =>
                      handleEditToken(idx, {
                        startSec: sec,
                        endSec: Math.max(sec + 0.03, tok.endSec),
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const raw = getRawAtPlayhead();
                      handleEditToken(idx, {
                        startSec: raw,
                        endSec: Math.max(raw + 0.04, tok.endSec),
                      });
                    }}
                    className="rounded border border-[#3c3c3c] bg-[#161616] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
                    title="Set token start to current playhead"
                  >
                    In
                  </button>
                  <span className="text-neutral-600">→</span>
                  <TokenTimeInput
                    valueSec={tok.endSec}
                    title="Token end time"
                    onCommit={(sec) =>
                      handleEditToken(idx, {
                        endSec: Math.max(tok.startSec + 0.03, sec),
                      })
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});
