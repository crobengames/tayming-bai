import { useEffect, useRef } from "react";
import { Download, Eye, EyeOff, Plus, Scissors, Trash2 } from "lucide-react";
import { stripMp4Extension, type LyricCue } from "../shared/types";
import {
  applyOffset,
  createCueId,
  findActiveCueIndex,
  formatLrc,
  formatSrt,
  formatTimestamp,
  parseTimestamp,
} from "../shared/subtitles";

interface CueEditorProps {
  cues: LyricCue[];
  offsetMs: number;
  currentTime: number;
  duration: number;
  outputName: string;
  lyricsVisible: boolean;
  onToggleLyricsVisible: () => void;
  onChangeCues: (cues: LyricCue[]) => void;
  onSeek: (sec: number) => void;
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

export function CueEditor({
  cues,
  offsetMs,
  currentTime,
  duration,
  outputName,
  lyricsVisible,
  onToggleLyricsVisible,
  onChangeCues,
  onSeek,
}: CueEditorProps) {
  const shifted = applyOffset(cues, offsetMs, duration > 0 ? duration : undefined);
  const activeIdx = findActiveCueIndex(shifted, currentTime);
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIdx]);

  const updateCue = (id: string, patch: Partial<LyricCue>) => {
    onChangeCues(cues.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const deleteCue = (id: string) => {
    onChangeCues(cues.filter((c) => c.id !== id));
  };

  const addCueAtPlayhead = () => {
    const startSec = Math.max(0, Number((currentTime - offsetMs / 1000).toFixed(3)));
    const endSec = Math.max(startSec + 0.5, Number((startSec + 3).toFixed(3)));
    const next: LyricCue = { id: createCueId(), startSec, endSec, text: "New lyric line" };
    onChangeCues([...cues, next].sort((a, b) => a.startSec - b.startSec));
  };

  const splitCue = (cue: LyricCue) => {
    const midTime = Number(((cue.startSec + cue.endSec) / 2).toFixed(3));
    const explicitLines = cue.text
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    let firstText: string;
    let secondText: string;
    if (explicitLines.length >= 2) {
      firstText = explicitLines[0];
      secondText = explicitLines.slice(1).join("\n");
    } else {
      const words = cue.text.trim().split(/\s+/);
      const mid = Math.max(1, Math.floor(words.length / 2));
      firstText = words.slice(0, mid).join(" ");
      secondText = words.slice(mid).join(" ") || "...";
    }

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
            const isActive = shifted[activeIdx]?.id === cue.id;
            const rawAtPlayhead = Math.max(0, Number((currentTime - offsetMs / 1000).toFixed(3)));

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
                    <input
                      type="text"
                      defaultValue={formatTimestamp(cue.startSec)}
                      key={`start-${cue.id}-${cue.startSec}`}
                      onBlur={(e) => {
                        const parsed = parseTimestamp(e.target.value);
                        if (parsed !== null) {
                          updateCue(cue.id, {
                            startSec: Number(parsed.toFixed(3)),
                            endSec: Math.max(parsed + 0.2, cue.endSec),
                          });
                        }
                      }}
                      className="w-16 rounded border border-[#434343] bg-[#191919] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                      title="Start time (MM:SS.xx or seconds)"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateCue(cue.id, {
                          startSec: rawAtPlayhead,
                          endSec: Math.max(rawAtPlayhead + 0.3, cue.endSec),
                        })
                      }
                      className="rounded border border-[#434343] bg-[#1e1e1e] px-1 py-0.5 text-[9px] text-neutral-400 hover:border-[#FF6600] hover:text-white"
                      title="Set start time to current playhead"
                    >
                      In
                    </button>
                    <span className="text-[10px] text-neutral-600">→</span>
                    <input
                      type="text"
                      defaultValue={formatTimestamp(cue.endSec)}
                      key={`end-${cue.id}-${cue.endSec}`}
                      onBlur={(e) => {
                        const parsed = parseTimestamp(e.target.value);
                        if (parsed !== null) {
                          updateCue(cue.id, {
                            endSec: Math.max(cue.startSec + 0.15, Number(parsed.toFixed(3))),
                          });
                        }
                      }}
                      className="w-16 rounded border border-[#434343] bg-[#191919] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                      title="End time (MM:SS.xx or seconds)"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateCue(cue.id, {
                          endSec: Math.max(cue.startSec + 0.2, rawAtPlayhead),
                        })
                      }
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
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
