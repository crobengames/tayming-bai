import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  FileAudio,
  FileText,
  Loader2,
  Music,
  Sparkles,
  Upload,
  Wand2,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_GEMINI_MODEL,
  LANGUAGE_OPTIONS,
  type AspectRatio,
  type BackgroundConfig,
  type LogoConfig,
  type LyricJobProgress,
  type MediaAsset,
  type ParticleEffectType,
  type ParticlesConfig,
} from "../shared/types";
import { isBackgroundImageVisible } from "../shared/backgroundConfig";
import { formatTimestamp, stripSectionHeaders } from "../shared/subtitles";
import { BackgroundControls } from "./BackgroundControls";
import { LogoControls } from "./LogoControls";
import { ParticleControls } from "./ParticleControls";
import { FileDropOverlay } from "./ui/FileDropOverlay";
import { useFileDropZone } from "../hooks/useFileDropZone";

type LyricsSourceTab = "generate" | "paste" | "import";

interface MediaPanelProps {
  audioAsset: MediaAsset | null;
  bgAsset: MediaAsset | null;
  logoAsset: MediaAsset | null;
  background: BackgroundConfig;
  particles: ParticlesConfig;
  logo: LogoConfig;
  aspectRatio: AspectRatio;
  isPlaying: boolean;
  previewParticlesMotion: boolean;
  languageCode: string;
  customLanguage: string;
  pastedLyrics: string;
  isUploadingAudio: boolean;
  isUploadingBg: boolean;
  isUploadingLogo: boolean;
  isProcessingLyrics: boolean;
  lyricsJob: LyricJobProgress | null;
  lyricsStatusMessage: string;
  hasApiKey: boolean;
  hasCues: boolean;
  onUploadAudio: (file: File) => void;
  onUploadBg: (file: File) => void;
  onRemoveBg: () => void;
  onUploadLogo: (file: File) => void;
  onRemoveLogo: () => void;
  onChangeBackground: (patch: Partial<BackgroundConfig>) => void;
  onChangeParticles: (patch: Partial<ParticlesConfig>) => void;
  onSelectParticleEffect: (effect: ParticleEffectType) => void;
  onResetParticles: () => void;
  onTogglePreviewParticlesMotion: () => void;
  onChangeLogo: (patch: Partial<LogoConfig>) => void;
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
}

export const MediaPanel = memo(function MediaPanel({
  audioAsset,
  bgAsset,
  logoAsset,
  background,
  particles,
  logo,
  aspectRatio,
  isPlaying,
  previewParticlesMotion,
  languageCode,
  customLanguage,
  pastedLyrics,
  isUploadingAudio,
  isUploadingBg,
  isUploadingLogo,
  isProcessingLyrics,
  lyricsJob,
  lyricsStatusMessage,
  hasApiKey,
  hasCues,
  onUploadAudio,
  onUploadBg,
  onRemoveBg,
  onUploadLogo,
  onRemoveLogo,
  onChangeBackground,
  onChangeParticles,
  onSelectParticleEffect,
  onResetParticles,
  onTogglePreviewParticlesMotion,
  onChangeLogo,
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
    disabled: isUploadingAudio,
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
    <aside className="flex h-full flex-col gap-3 overflow-y-auto border-r border-[#434343] bg-[#202020] p-3">
      {/* 1. Audio Input */}
      <section
        {...audioDrop.dropProps}
        className={`relative rounded-lg border bg-[#282828] p-3 transition-colors ${
          audioDrop.isDragOver ? "border-[#3771C8]" : "border-[#434343]"
        }`}
      >
        <FileDropOverlay
          active={audioDrop.isDragOver}
          accent="blue"
          label={audioAsset ? "Drop audio to replace track" : "Drop audio file"}
          hint="MP3, WAV, M4A, OGG, FLAC, AAC"
        />
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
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
                {audioAsset.durationSec ? formatTimestamp(audioAsset.durationSec) : "Duration unknown"}
                {" • "}
                {(audioAsset.sizeBytes / (1024 * 1024)).toFixed(1)} MB
              </div>
            </div>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="shrink-0 rounded border border-[#434343] bg-[#333] px-2 py-1 text-[11px] font-medium text-neutral-200 hover:bg-[#3d3d3d]"
            >
              Change
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isUploadingAudio}
            onClick={() => audioInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-[#555] bg-[#1e1e1e] px-3 py-4 text-center transition hover:border-[#3771C8] hover:bg-[#3771C8]/10 disabled:opacity-60"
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

      {/* 2. Background */}
      <BackgroundControls
        bgAsset={bgAsset}
        background={background}
        isUploadingBg={isUploadingBg}
        onUploadBg={onUploadBg}
        onRemoveBg={onRemoveBg}
        onChangeBackground={onChangeBackground}
        onDropError={onDropError}
      />

      {/* 2b. Midground Particle Effects */}
      <ParticleControls
        particles={particles}
        hasBgImageVisible={isBackgroundImageVisible(background, Boolean(bgAsset))}
        isPlaying={isPlaying}
        previewMotionWhenPaused={previewParticlesMotion}
        onTogglePreviewMotion={onTogglePreviewParticlesMotion}
        onChangeParticles={onChangeParticles}
        onSelectEffect={onSelectParticleEffect}
        onResetEffectDefaults={onResetParticles}
      />

      {/* 3. Optional Logo */}
      <LogoControls
        logoAsset={logoAsset}
        logo={logo}
        aspectRatio={aspectRatio}
        isUploadingLogo={isUploadingLogo}
        onUploadLogo={onUploadLogo}
        onRemoveLogo={onRemoveLogo}
        onChangeLogo={onChangeLogo}
        onDropError={onDropError}
      />

      {/* 4. Lyrics / Subtitle Source */}
      <section
        {...subtitleDrop.dropProps}
        className={`relative flex flex-1 flex-col rounded-lg border bg-[#282828] p-3 transition-colors ${
          subtitleDrop.isDragOver ? "border-[#00AA00]" : "border-[#434343]"
        }`}
      >
        <FileDropOverlay
          active={subtitleDrop.isDragOver}
          accent="green"
          label={hasCues ? "Drop .SRT or .LRC to replace lyrics" : "Drop .SRT or .LRC file"}
          hint="Imports timed subtitles (.SRT, .LRC, .TXT)"
        />
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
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
            className="w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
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
            className="mb-2.5 w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
          />
        )}

        {/* Mode Tabs */}
        <div className="mb-2.5 grid grid-cols-3 overflow-hidden rounded border border-[#434343] text-[11px]">
          <button
            type="button"
            onClick={() => setSourceTab("paste")}
            className={`py-1.5 ${
              sourceTab === "paste"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            Paste & Time
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("generate")}
            className={`py-1.5 ${
              sourceTab === "generate"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            Auto-Gen
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("import")}
            className={`py-1.5 ${
              sourceTab === "import"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            .SRT/.LRC
          </button>
        </div>

        {sourceTab === "paste" && (
          <div className="flex flex-1 flex-col gap-2">
            <textarea
              value={pastedLyrics}
              onChange={(e) => onChangePastedLyrics(e.target.value)}
              placeholder={"Paste your lyrics here...\n[Verse] and [Chorus] headers are stripped automatically."}
              className="min-h-[120px] flex-1 resize-none rounded border border-[#434343] bg-[#1a1a1a] p-2 text-xs leading-relaxed text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
            />
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>{cleanedLineCount} lyric line{cleanedLineCount === 1 ? "" : "s"} detected</span>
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
              className="flex cursor-pointer items-center justify-between gap-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] px-2 py-1.5 text-[11px] text-neutral-300"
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
              className="flex cursor-pointer items-center justify-between gap-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] px-2 py-1.5 text-[11px] text-neutral-300"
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
          <div className="flex flex-1 flex-col gap-2">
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
              className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-[#555] bg-[#1e1e1e] py-2 text-xs text-neutral-200 hover:border-[#00AA00] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Click or drop .SRT or .LRC file</span>
            </button>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Or paste .srt / .lrc content here..."
              className="min-h-[90px] flex-1 resize-none rounded border border-[#434343] bg-[#1a1a1a] p-2 font-mono text-[11px] text-neutral-200 placeholder:text-neutral-500 focus:border-[#00AA00] focus:outline-none"
            />
            <button
              type="button"
              disabled={!importText.trim()}
              onClick={() => {
                onImportSubtitleText(importText);
                setImportText("");
              }}
              className="w-full rounded-md bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#009200] disabled:opacity-50"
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
          <div className="mt-2 rounded border border-[#434343] bg-[#1d1d1d] px-2 py-1.5 text-[11px] text-neutral-300">
            {lyricsStatusMessage}
          </div>
        )}
      </section>
    </aside>
  );
});
