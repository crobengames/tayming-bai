import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  FileAudio,
  FileText,
  Loader2,
  Music,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_GEMINI_MODEL,
  LANGUAGE_OPTIONS,
  type LyricJobProgress,
  type MediaAsset,
} from "../shared/types";
import { formatTimestamp, stripSectionHeaders } from "../shared/subtitles";
import { FileDropOverlay } from "./ui/FileDropOverlay";
import { useFileDropZone } from "../hooks/useFileDropZone";

type LyricsSourceTab = "generate" | "paste" | "import";

interface MediaPanelProps {
  audioAsset: MediaAsset | null;
  languageCode: string;
  customLanguage: string;
  pastedLyrics: string;
  isUploadingAudio: boolean;
  isProcessingLyrics: boolean;
  isExportRunning?: boolean;
  lyricsJob: LyricJobProgress | null;
  lyricsStatusMessage: string;
  hasApiKey: boolean;
  hasCues: boolean;
  cueCount?: number;
  onUploadAudio: (file: File) => void;
  onRemoveAudio?: () => void;
  onChangeLanguage: (code: string) => void;
  onChangeCustomLanguage: (value: string) => void;
  onChangePastedLyrics: (value: string) => void;
  onGenerateLyrics: (wordLevelTiming?: boolean) => void;
  onAlignLyrics: (wordLevelTiming?: boolean) => void;
  onCancelLyrics: () => void;
  onImportSubtitleFile: (file: File) => void;
  onImportSubtitleText: (text: string) => void;
  onDropError: (message: string) => void;
  onOpenSettings: () => void;
  onViewLyrics?: () => void;
}

export const MediaPanel = memo(function MediaPanel({
  audioAsset,
  languageCode,
  customLanguage,
  pastedLyrics,
  isUploadingAudio,
  isProcessingLyrics,
  isExportRunning = false,
  lyricsJob,
  lyricsStatusMessage,
  hasApiKey,
  hasCues,
  cueCount,
  onUploadAudio,
  onRemoveAudio,
  onChangeLanguage,
  onChangeCustomLanguage,
  onChangePastedLyrics,
  onGenerateLyrics,
  onAlignLyrics,
  onCancelLyrics,
  onImportSubtitleFile,
  onImportSubtitleText,
  onDropError,
  onOpenSettings,
  onViewLyrics,
}: MediaPanelProps) {
  const [sourceTab, setSourceTab] = useState<LyricsSourceTab>("paste");
  const [importText, setImportText] = useState("");
  const [wordLevelTiming, setWordLevelTiming] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);

  const handleDropSubtitle = useCallback(
    (file: File) => {
      setSourceTab("import");
      onImportSubtitleFile(file);
    },
    [onImportSubtitleFile]
  );

  const audioDrop = useFileDropZone({
    kind: "audio",
    disabled: isUploadingAudio || isExportRunning,
    onFile: onUploadAudio,
    onError: onDropError,
  });

  const subtitleDrop = useFileDropZone({
    kind: "subtitle",
    disabled: isProcessingLyrics,
    onFile: handleDropSubtitle,
    onError: onDropError,
  });

  useEffect(() => {
    if (!isProcessingLyrics) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [isProcessingLyrics]);

  const formatElapsed = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const cleanedLineCount = useMemo(
    () => stripSectionHeaders(pastedLyrics).length,
    [pastedLyrics]
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto pr-0.5">
      {/* 1. Audio Track */}
        <section
          {...audioDrop.dropProps}
          className={`relative shrink-0 rounded-lg border bg-[#242424] p-3 transition-colors ${
            audioDrop.isDragOver ? "border-[#3771C8]" : "border-white/[0.08]"
          }`}
        >
          <FileDropOverlay
            active={audioDrop.isDragOver}
            accent="blue"
            label={audioAsset ? "Drop audio to replace track" : "Drop audio file"}
            hint="MP3, WAV, M4A, OGG, FLAC, AAC"
          />
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Music className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Audio Track</span>
          </div>

          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadAudio(file);
              e.target.value = "";
            }}
          />

          {audioAsset ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-[#00AA00]/40 bg-[#00AA00]/10 px-2.5 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-100">
                  <FileAudio className="h-3.5 w-3.5 shrink-0 text-[#00AA00]" />
                  <span className="truncate">{audioAsset.originalName}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-neutral-400">
                  {audioAsset.durationSec
                    ? formatTimestamp(audioAsset.durationSec)
                    : "Duration unknown"}
                  {" • "}
                  {(audioAsset.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={isUploadingAudio || isProcessingLyrics || isExportRunning}
                  onClick={() => audioInputRef.current?.click()}
                  className="rounded border border-[#363636] bg-[#2c2c2c] px-2 py-1 text-[11px] font-medium text-neutral-200 hover:border-[#3771C8] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Change
                </button>
                {onRemoveAudio && (
                  <button
                    type="button"
                    disabled={isUploadingAudio || isProcessingLyrics || isExportRunning}
                    onClick={onRemoveAudio}
                    className="rounded border border-[#363636] bg-[#2c2c2c] p-1 text-neutral-400 transition hover:border-red-500/70 hover:bg-red-500/15 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                    title="Remove audio track (keeps lyrics, BG clips & styles; Ctrl+Z to undo)"
                    aria-label="Remove audio track"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={isUploadingAudio}
              onClick={() => audioInputRef.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-[#4a4a4a] bg-[#1a1a1a] px-3 py-4 text-center transition hover:border-[#3771C8] hover:bg-[#3771C8]/10 disabled:opacity-60"
            >
              {isUploadingAudio ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#3771C8]" />
              ) : (
                <Upload className="h-5 w-5 text-[#3771C8]" />
              )}
              <span className="text-xs font-medium text-neutral-200">
                {isUploadingAudio ? "Uploading audio..." : "Click or drop audio file"}
              </span>
              <span className="text-[11px] text-neutral-500">MP3, WAV, M4A, OGG, FLAC, AAC</span>
            </button>
          )}
        </section>

        {/* 2. Lyrics / Subtitle Source */}
        <section
          {...subtitleDrop.dropProps}
          className={`relative flex min-h-0 flex-1 flex-col rounded-lg border bg-[#242424] p-3 transition-colors ${
            subtitleDrop.isDragOver ? "border-[#00AA00]" : "border-white/[0.08]"
          }`}
        >
          <FileDropOverlay
            active={subtitleDrop.isDragOver}
            accent="green"
            label={hasCues ? "Drop .SRT or .LRC to replace lyrics" : "Drop .SRT or .LRC file"}
            hint="Imports timed subtitles (.SRT, .LRC, .TXT)"
          />
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
              <FileText className="h-3.5 w-3.5 text-[#FF6600]" />
              <span>Lyrics Source</span>
            </div>
            {!hasApiKey && sourceTab !== "import" && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[10px] font-medium text-[#FF6600] hover:underline"
              >
                Add API Key
              </button>
            )}
          </div>

          {/* Language dropdown (default: Cebuano) */}
          <label className="mb-2.5 block space-y-1">
            <span className="text-[11px] font-medium text-neutral-400">Language</span>
            <select
              value={languageCode}
              onChange={(e) => onChangeLanguage(e.target.value)}
              className="w-full rounded border border-[#363636] bg-[#161616] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {languageCode === "custom" && (
            <input
              type="text"
              value={customLanguage}
              onChange={(e) => onChangeCustomLanguage(e.target.value)}
              placeholder="e.g., Waray, Bicolano, Portuguese..."
              className="mb-2.5 w-full rounded border border-[#363636] bg-[#161616] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            />
          )}

          {/* Mode Tabs */}
          <div className="mb-2.5 grid grid-cols-3 overflow-hidden rounded-md border border-[#363636] text-[11px]">
            <button
              type="button"
              onClick={() => setSourceTab("paste")}
              className={`py-1.5 transition ${
                sourceTab === "paste"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Paste &amp; Time
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("generate")}
              className={`py-1.5 transition ${
                sourceTab === "generate"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Auto-Gen
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("import")}
              className={`py-1.5 transition ${
                sourceTab === "import"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              .SRT/.LRC
            </button>
          </div>

          {sourceTab === "paste" && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <textarea
                value={pastedLyrics}
                onChange={(e) => onChangePastedLyrics(e.target.value)}
                placeholder={
                  "Paste your lyrics here...\n[Verse] and [Chorus] headers are stripped automatically."
                }
                className="min-h-[150px] flex-1 resize-none rounded border border-[#363636] bg-[#161616] p-2.5 text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
              />
              <div className="flex items-center justify-between text-[11px] text-neutral-400">
                <span>
                  {cleanedLineCount} lyric line{cleanedLineCount === 1 ? "" : "s"} detected
                </span>
                {pastedLyrics && (
                  <button
                    type="button"
                    onClick={() => onChangePastedLyrics("")}
                    className="text-neutral-500 hover:text-neutral-300"
                  >
                    Clear
                  </button>
                )}
              </div>
              <label
                className="flex cursor-pointer items-center justify-between gap-2 rounded border border-white/[0.07] bg-[#1a1a1a] px-2.5 py-1.5 text-[11px] text-neutral-300 select-none"
                title="Ask Gemini for per-word timestamps to sharpen Karaoke color sweep rhythm (slightly slower)"
              >
                <span>Word-level timing (Karaoke)</span>
                <input
                  type="checkbox"
                  checked={wordLevelTiming}
                  onChange={(e) => setWordLevelTiming(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#3771C8]"
                />
              </label>
              <button
                type="button"
                disabled={!audioAsset || cleanedLineCount === 0 || isProcessingLyrics}
                onClick={() => onAlignLyrics(wordLevelTiming)}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#3771C8] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#2f62b0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessingLyrics ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                <span>{isProcessingLyrics ? "Aligning lyrics..." : "Time Pasted Lyrics"}</span>
              </button>
            </div>
          )}

          {sourceTab === "generate" && (
            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] leading-relaxed text-neutral-400">
                Gemini listens to your uploaded audio and automatically transcribes and times every
                sung or spoken line in the selected language.
              </p>
              <label
                className="flex cursor-pointer items-center justify-between gap-2 rounded border border-white/[0.07] bg-[#1a1a1a] px-2.5 py-1.5 text-[11px] text-neutral-300 select-none"
                title="Ask Gemini for per-word timestamps to sharpen Karaoke color sweep rhythm (slightly slower)"
              >
                <span>Word-level timing (Karaoke)</span>
                <input
                  type="checkbox"
                  checked={wordLevelTiming}
                  onChange={(e) => setWordLevelTiming(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#3771C8]"
                />
              </label>
              <button
                type="button"
                disabled={!audioAsset || isProcessingLyrics}
                onClick={() => onGenerateLyrics(wordLevelTiming)}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#3771C8] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#2f62b0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessingLyrics ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{isProcessingLyrics ? "Generating..." : "Generate Timed Lyrics"}</span>
              </button>
            </div>
          )}

          {sourceTab === "import" && (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <input
                ref={subInputRef}
                type="file"
                accept=".srt,.lrc,.txt"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportSubtitleFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isProcessingLyrics}
                onClick={() => subInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-[#4a4a4a] bg-[#1a1a1a] py-2 text-xs text-neutral-200 transition hover:border-[#00AA00] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Click or drop .SRT or .LRC file</span>
              </button>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Or paste .srt / .lrc content here..."
                className="min-h-[120px] flex-1 resize-none rounded border border-[#363636] bg-[#161616] p-2.5 font-mono text-[11px] text-neutral-200 placeholder:text-neutral-500 focus:border-[#00AA00] focus:outline-none"
              />
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={() => {
                  onImportSubtitleText(importText);
                  setImportText("");
                }}
                className="w-full rounded-md bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#009200] disabled:opacity-50"
              >
                Load Timed Subtitles
              </button>
            </div>
          )}

          {isProcessingLyrics && lyricsJob && (
            <div className="mt-2.5 space-y-2 rounded-md border border-[#3771C8]/50 bg-[#1a2230] p-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5 font-medium text-neutral-100">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#FF6600]" />
                  <span className="truncate">{lyricsJob.message}</span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-neutral-300">
                  {formatElapsed(elapsedSec)}
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2e3a4e]">
                <div
                  className="h-full bg-[#FF6600] transition-[width] duration-300"
                  style={{ width: `${Math.max(6, Math.min(100, lyricsJob.progress || 8))}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[10px] text-neutral-400">
                <span className="truncate font-mono">
                  {lyricsJob.activeModel || DEFAULT_GEMINI_MODEL}
                  {lyricsJob.attemptIndex && lyricsJob.totalAttempts && lyricsJob.totalAttempts > 1
                    ? ` (${lyricsJob.attemptIndex}/${lyricsJob.totalAttempts})`
                    : ""}
                </span>
                <span className="font-mono text-neutral-300">{lyricsJob.progress}%</span>
              </div>

              {lyricsJob.fallbackNotice && (
                <div className="flex items-start gap-1.5 rounded border border-[#FF6600]/40 bg-[#FF6600]/10 px-2 py-1 text-[10px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#FF6600]" />
                  <span>{lyricsJob.fallbackNotice}</span>
                </div>
              )}

              <button
                type="button"
                onClick={onCancelLyrics}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-red-500/40 bg-red-500/15 py-1 text-[11px] font-semibold text-red-200 transition hover:bg-red-500/25"
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancel Timing
              </button>
            </div>
          )}

          {!isProcessingLyrics && lyricsStatusMessage && (
            <div className="mt-2 space-y-1.5 rounded border border-white/[0.08] bg-[#1a1a1a] px-2.5 py-2 text-[11px] text-neutral-300">
              <div>{lyricsStatusMessage}</div>
              {hasCues && onViewLyrics && (
                <button
                  type="button"
                  onClick={onViewLyrics}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF6600] transition hover:text-amber-300"
                >
                  <span>
                    View {cueCount && cueCount > 0 ? `${cueCount} ` : ""}in Lyrics
                  </span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </section>
    </div>
  );
});
