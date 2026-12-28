import { useEffect, useMemo, useRef, useState } from "react";
import { Film, ListMusic, Palette, Settings } from "lucide-react";
import {
  type AppServerConfig,
  type BackgroundConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricJobProgress,
  type LyricsStyleConfig,
  type MediaAsset,
} from "./shared/types";
import { parseLrc, parseSrt } from "./shared/subtitles";
import {
  loadInitialDraft,
  useClientSettings,
  useDebouncedDraftSave,
} from "./hooks/useProjectDraft";
import { MediaPanel } from "./components/MediaPanel";
import { PreviewCanvas } from "./components/PreviewCanvas";
import { CueEditor } from "./components/CueEditor";
import { StylePanel } from "./components/StylePanel";
import { ExportPanel, type ExportState } from "./components/ExportPanel";
import { SettingsModal } from "./components/SettingsModal";

type RightTab = "lyrics" | "style" | "export";

export default function App() {
  const initialDraft = useMemo(() => loadInitialDraft(), []);

  const [serverConfig, setServerConfig] = useState<AppServerConfig>({
    hasEnvApiKey: false,
    defaultModel: "gemini-helium",
    ffmpegAvailable: true,
    ffprobeAvailable: true,
  });
  const { settings, setSettings } = useClientSettings(serverConfig.defaultModel);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [audioAsset, setAudioAsset] = useState<MediaAsset | null>(null);
  const [bgAsset, setBgAsset] = useState<MediaAsset | null>(null);
  const [logoAsset, setLogoAsset] = useState<MediaAsset | null>(null);

  const [cues, setCues] = useState<LyricCue[]>(initialDraft.cues);
  const [pastedLyrics, setPastedLyrics] = useState(initialDraft.pastedLyrics);
  const [languageCode, setLanguageCode] = useState(initialDraft.languageCode);
  const [customLanguage, setCustomLanguage] = useState(initialDraft.customLanguage);
  const [background, setBackground] = useState<BackgroundConfig>(initialDraft.background);
  const [logo, setLogo] = useState<LogoConfig>(initialDraft.logo);
  const [style, setStyle] = useState<LyricsStyleConfig>(initialDraft.style);
  const [exportConfig, setExportConfig] = useState<ExportConfig>(initialDraft.exportConfig);

  const [rightTab, setRightTab] = useState<RightTab>("lyrics");
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isProcessingLyrics, setIsProcessingLyrics] = useState(false);
  const [lyricsJob, setLyricsJob] = useState<LyricJobProgress | null>(null);
  const [lyricsStatusMessage, setLyricsStatusMessage] = useState("");
  const [toastError, setToastError] = useState("");

  const [exportState, setExportState] = useState<ExportState>({
    status: "idle",
    progress: 0,
    message: "",
  });

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const lyricsEventSourceRef = useRef<EventSource | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);

  // Auto-save draft locally
  const draftSnapshot = useMemo(
    () => ({
      cues,
      pastedLyrics,
      languageCode,
      customLanguage,
      background,
      logo,
      style,
      exportConfig,
    }),
    [cues, pastedLyrics, languageCode, customLanguage, background, logo, style, exportConfig]
  );
  useDebouncedDraftSave(draftSnapshot);

  // Fetch local server config on load
  useEffect(() => {
    fetch("/api/config")
      .then((res) => res.json())
      .then((data: AppServerConfig) => setServerConfig(data))
      .catch(() => {
        setToastError("Cannot reach local backend server on port 3001. Run npm run dev.");
      });
  }, []);

  // Auto-clear toast error after 7 seconds
  useEffect(() => {
    if (!toastError) return;
    const t = window.setTimeout(() => setToastError(""), 7000);
    return () => window.clearTimeout(t);
  }, [toastError]);

  // Sync volume & mute to audio element
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = isMuted;
  }, [volume, isMuted]);

  // Spacebar play/pause shortcut when not typing in inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (!audioAsset) return;
      e.preventDefault();
      handleTogglePlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Smooth rAF time update during playback
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      if (audioRef.current) {
        setCurrentTime(audioRef.current.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const uploadMediaFile = async (file: File, kind: "audio" | "image" | "logo"): Promise<MediaAsset> => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("kind", kind);
    const res = await fetch("/api/media/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data as MediaAsset;
  };

  const handleUploadAudio = async (file: File) => {
    setIsUploadingAudio(true);
    setToastError("");
    try {
      const asset = await uploadMediaFile(file, "audio");
      setAudioAsset(asset);
      setCurrentTime(0);
      setIsPlaying(false);
      if (asset.durationSec) setDuration(asset.durationSec);
      const cleanName = file.name.replace(/\.[^.]+$/, "");
      setExportConfig((prev) => ({ ...prev, outputName: cleanName || "tayming-bai-video" }));
      setLyricsStatusMessage("Audio loaded. Paste lyrics to time or auto-generate from audio.");
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const handleUploadBg = async (file: File) => {
    setIsUploadingBg(true);
    setToastError("");
    try {
      const asset = await uploadMediaFile(file, "image");
      setBgAsset(asset);
      setBackground((prev) => ({ ...prev, mode: "image", imageAssetId: asset.id }));
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsUploadingBg(false);
    }
  };

  const handleRemoveBg = () => {
    if (bgAsset) fetch(`/api/media/${bgAsset.id}`, { method: "DELETE" }).catch(() => {});
    setBgAsset(null);
    setBackground((prev) => ({ ...prev, mode: "color", imageAssetId: undefined }));
  };

  const handleUploadLogo = async (file: File) => {
    setIsUploadingLogo(true);
    setToastError("");
    try {
      const asset = await uploadMediaFile(file, "logo");
      setLogoAsset(asset);
      setLogo((prev) => ({ ...prev, enabled: true, assetId: asset.id }));
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleRemoveLogo = () => {
    if (logoAsset) fetch(`/api/media/${logoAsset.id}`, { method: "DELETE" }).catch(() => {});
    setLogoAsset(null);
    setLogo((prev) => ({ ...prev, enabled: false, assetId: undefined }));
  };

  const callGeminiLyrics = async (mode: "generate" | "align") => {
    if (!audioAsset) return;
    lyricsEventSourceRef.current?.close();
    setIsProcessingLyrics(true);
    setToastError("");
    setLyricsStatusMessage("");
    setLyricsJob({
      jobId: "",
      status: "running",
      stage: "uploading",
      progress: 5,
      message:
        mode === "align"
          ? "Starting alignment job..."
          : "Starting transcription job...",
      activeModel: settings.model || serverConfig.defaultModel,
    });

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (settings.apiKey.trim()) {
        headers["x-gemini-api-key"] = settings.apiKey.trim();
      }
      const res = await fetch("/api/lyrics/jobs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode,
          audioAssetId: audioAsset.id,
          languageCode,
          customLanguage,
          model: settings.model || serverConfig.defaultModel,
          speed: settings.speed || "fast",
          enableFallback: settings.enableFallback !== false,
          pastedLyrics: mode === "align" ? pastedLyrics : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start Gemini lyric timing job.");

      const { jobId } = data as { jobId: string };
      setLyricsJob((prev) =>
        prev
          ? { ...prev, jobId }
          : {
              jobId,
              status: "running",
              stage: "uploading",
              progress: 6,
              message: "Uploading audio to Gemini...",
            }
      );

      const es = new EventSource(`/api/lyrics/jobs/${jobId}/progress`);
      lyricsEventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as LyricJobProgress;
          setLyricsJob(payload);

          if (payload.status === "done") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            setCues(payload.cues || []);
            setRightTab("lyrics");
            const fallbackSuffix = payload.fallbackNotice ? " (used fallback model)" : "";
            setLyricsStatusMessage(
              `Done! Synced ${payload.cues?.length ?? 0} lines using ${payload.modelUsed}${fallbackSuffix}. Play to verify timing.`
            );
          } else if (payload.status === "cancelled") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("Lyric timing cancelled.");
          } else if (payload.status === "error") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("");
            setToastError(payload.error || "Gemini lyrics request failed.");
          }
        } catch {
          // Ignore malformed event
        }
      };

      es.onerror = () => {
        es.close();
        lyricsEventSourceRef.current = null;
        setIsProcessingLyrics(false);
        setToastError("Lost connection to the lyric timing progress stream.");
      };
    } catch (err) {
      const message = (err as Error).message;
      setIsProcessingLyrics(false);
      setLyricsJob(null);
      setLyricsStatusMessage("");
      setToastError(message);
    }
  };

  const handleCancelLyrics = async () => {
    const jobId = lyricsJob?.jobId;
    lyricsEventSourceRef.current?.close();
    lyricsEventSourceRef.current = null;
    setIsProcessingLyrics(false);
    setLyricsJob(null);
    setLyricsStatusMessage("Lyric timing cancelled.");
    if (jobId) {
      await fetch(`/api/lyrics/jobs/${jobId}/cancel`, { method: "POST" }).catch(() => {});
    }
  };

  const importSubtitleContent = (content: string, filename = "") => {
    const lower = filename.toLowerCase();
    let parsed: LyricCue[] = [];
    if (lower.endsWith(".lrc") || (!content.includes("-->") && /\[\d{1,3}:\d{2}/.test(content))) {
      parsed = parseLrc(content);
    } else {
      parsed = parseSrt(content);
      if (parsed.length === 0) parsed = parseLrc(content);
    }

    if (parsed.length === 0) {
      setToastError("No valid .SRT or .LRC timestamps found in the provided input.");
      return;
    }

    setCues(parsed);
    setRightTab("lyrics");
    setLyricsStatusMessage(`Imported ${parsed.length} timed lines.`);
  };

  const handleImportSubtitleFile = async (file: File) => {
    const text = await file.text();
    importSubtitleContent(text, file.name);
  };

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch((err) => setToastError((err as Error).message));
    } else {
      el.pause();
    }
  };

  const handleSeek = (sec: number) => {
    const el = audioRef.current;
    const clamped = Math.max(0, duration > 0 ? Math.min(duration, sec) : sec);
    if (el) el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleStartExport = async () => {
    if (!audioAsset) return;
    eventSourceRef.current?.close();
    setRightTab("export");
    setExportState({ status: "running", progress: 0, message: "Preparing FFmpeg job..." });

    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioAssetId: audioAsset.id,
          background,
          logo,
          style,
          exportConfig,
          cues,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start export.");

      const { jobId, downloadName } = data as { jobId: string; downloadName: string };
      setExportState({ status: "running", progress: 0, message: "Rendering video...", jobId, downloadName });

      const es = new EventSource(`/api/export/${jobId}/progress`);
      eventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            status: ExportState["status"];
            progress: number;
            message: string;
            error?: string;
          };
          setExportState({
            status: payload.status,
            progress: payload.progress,
            message: payload.message,
            error: payload.error,
            jobId,
            downloadName,
          });
          if (payload.status !== "running") {
            es.close();
            if (payload.status === "done") {
              const a = document.createElement("a");
              a.href = `/api/export/${jobId}/download`;
              a.download = downloadName;
              a.click();
            }
          }
        } catch {
          // Ignore malformed event
        }
      };

      es.onerror = () => {
        es.close();
      };
    } catch (err) {
      setExportState({
        status: "error",
        progress: 0,
        message: "Export failed to start.",
        error: (err as Error).message,
      });
    }
  };

  const handleCancelExport = async () => {
    if (!exportState.jobId) return;
    eventSourceRef.current?.close();
    await fetch(`/api/export/${exportState.jobId}/cancel`, { method: "POST" }).catch(() => {});
    setExportState((prev) => ({
      ...prev,
      status: "cancelled",
      message: "Export cancelled.",
    }));
  };

  const hasApiKey = Boolean(serverConfig.hasEnvApiKey || settings.apiKey.trim());

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#161616] text-neutral-100">
      {/* Hidden Audio Engine */}
      <audio
        ref={audioRef}
        src={audioAsset?.url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
      />

      {/* Top Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#434343] bg-[#202020] px-4">
        <div className="flex items-center gap-2.5">
          <img src="/logo.webp" alt="Tayming Bai" className="h-8 w-8 rounded-md object-contain" />
          <div className="leading-tight">
            <h1 className="text-sm font-bold tracking-tight text-white">Tayming Bai</h1>
            <p className="text-[10px] text-neutral-400">Lyric & Subtitle Video Studio</p>
          </div>
          <span className="ml-2 rounded border border-[#434343] bg-[#2b2b2b] px-2 py-0.5 font-mono text-[10px] text-neutral-300">
            {exportConfig.resolution} • {exportConfig.aspectRatio}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2.5 py-1.5 text-xs text-neutral-200 hover:border-[#3771C8] hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
            {!hasApiKey && <span className="h-1.5 w-1.5 rounded-full bg-[#FF6600]" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setRightTab("export");
              if (audioAsset && exportState.status !== "running") {
                handleStartExport();
              }
            }}
            disabled={!audioAsset}
            className="flex items-center gap-1.5 rounded-md bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#009200] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Film className="h-3.5 w-3.5" />
            <span>Export MP4</span>
          </button>
        </div>
      </header>

      {/* Error Toast */}
      {toastError && (
        <div className="flex items-center justify-between border-b border-red-500/40 bg-red-950/80 px-4 py-2 text-xs text-red-200">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError("")}
            className="ml-4 text-[11px] font-semibold underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Studio */}
      <div className="grid min-h-0 flex-1 grid-cols-[310px_1fr_360px]">
        {/* Left: Media & Lyrics Source */}
        <MediaPanel
          audioAsset={audioAsset}
          bgAsset={bgAsset}
          logoAsset={logoAsset}
          background={background}
          logo={logo}
          languageCode={languageCode}
          customLanguage={customLanguage}
          pastedLyrics={pastedLyrics}
          isUploadingAudio={isUploadingAudio}
          isUploadingBg={isUploadingBg}
          isUploadingLogo={isUploadingLogo}
          isProcessingLyrics={isProcessingLyrics}
          lyricsJob={lyricsJob}
          lyricsStatusMessage={lyricsStatusMessage}
          hasApiKey={hasApiKey}
          onUploadAudio={handleUploadAudio}
          onUploadBg={handleUploadBg}
          onRemoveBg={handleRemoveBg}
          onUploadLogo={handleUploadLogo}
          onRemoveLogo={handleRemoveLogo}
          onChangeBackground={(patch) => setBackground((prev) => ({ ...prev, ...patch }))}
          onChangeLogo={(patch) => setLogo((prev) => ({ ...prev, ...patch }))}
          onChangeLanguage={setLanguageCode}
          onChangeCustomLanguage={setCustomLanguage}
          onChangePastedLyrics={setPastedLyrics}
          onGenerateLyrics={() => callGeminiLyrics("generate")}
          onAlignLyrics={() => callGeminiLyrics("align")}
          onCancelLyrics={handleCancelLyrics}
          onImportSubtitleFile={handleImportSubtitleFile}
          onImportSubtitleText={(txt) => importSubtitleContent(txt)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {/* Center: Interactive Preview Canvas */}
        <PreviewCanvas
          audioAsset={audioAsset}
          bgAsset={bgAsset}
          logoAsset={logoAsset}
          background={background}
          logo={logo}
          style={style}
          cues={cues}
          offsetMs={exportConfig.offsetMs}
          aspectRatio={exportConfig.aspectRatio}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          volume={volume}
          isMuted={isMuted}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onChangeVolume={(v) => {
            setVolume(v);
            if (v > 0 && isMuted) setIsMuted(false);
          }}
          onToggleMute={() => setIsMuted((m) => !m)}
          onChangeOffset={(ms) => setExportConfig((prev) => ({ ...prev, offsetMs: ms }))}
          onChangeLogoPos={(x, y) => setLogo((prev) => ({ ...prev, x, y }))}
          onChangeLyricsPos={(x, y) => setStyle((prev) => ({ ...prev, x, y }))}
        />

        {/* Right: Tabbed Inspector */}
        <aside className="flex h-full min-h-0 flex-col border-l border-[#434343] bg-[#202020]">
          <div className="grid shrink-0 grid-cols-3 border-b border-[#434343] bg-[#1b1b1b] text-xs font-medium">
            {(
              [
                { id: "lyrics", label: "Lyrics", icon: ListMusic },
                { id: "style", label: "Style", icon: Palette },
                { id: "export", label: "Export", icon: Film },
              ] as Array<{ id: RightTab; label: string; icon: typeof ListMusic }>
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setRightTab(id)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 transition ${
                  rightTab === id
                    ? "border-[#FF6600] bg-[#252525] text-white"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 p-3">
            {rightTab === "lyrics" && (
              <CueEditor
                cues={cues}
                offsetMs={exportConfig.offsetMs}
                currentTime={currentTime}
                duration={duration}
                outputName={exportConfig.outputName}
                onChangeCues={setCues}
                onSeek={handleSeek}
              />
            )}
            {rightTab === "style" && (
              <StylePanel
                style={style}
                onChangeStyle={(patch) => setStyle((prev) => ({ ...prev, ...patch }))}
              />
            )}
            {rightTab === "export" && (
              <ExportPanel
                exportConfig={exportConfig}
                cueCount={cues.length}
                hasAudio={Boolean(audioAsset)}
                ffmpegAvailable={serverConfig.ffmpegAvailable}
                exportState={exportState}
                onChangeExport={(patch) => setExportConfig((prev) => ({ ...prev, ...patch }))}
                onStartExport={handleStartExport}
                onCancelExport={handleCancelExport}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        serverConfig={serverConfig}
        settings={settings}
        onSave={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
