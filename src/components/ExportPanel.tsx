import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Folder,
  FolderOpen,
  Loader2,
  RotateCcw,
  Save,
  XCircle,
} from "lucide-react";
import {
  getCurrentYearString,
  stripMp4Extension,
  type AspectRatio,
  type ExportConfig,
  type VideoResolution,
} from "../shared/types";
import {
  formatTimestamp,
  getOutputDimensions,
  resolveExportTrimRange,
} from "../shared/subtitles";
import { ExportRangeSlider } from "./ExportRangeSlider";

export interface ExportState {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  jobId?: string;
  downloadName?: string;
  savedPath?: string;
  error?: string;
}

export interface PendingOverwritePrompt {
  targetPath: string;
  fileName: string;
}

interface ExportPanelProps {
  exportConfig: ExportConfig;
  defaultArtist: string;
  exportDir: string;
  defaultExportDir: string;
  recentExportDirs: string[];
  isBrowsingExportDir: boolean;
  pendingOverwrite: PendingOverwritePrompt | null;
  cueCount: number;
  lyricsVisible: boolean;
  hasAudio: boolean;
  duration: number;
  currentTime: number;
  isPreviewingClip: boolean;
  ffmpegAvailable: boolean;
  exportState: ExportState;
  onChangeExport: (patch: Partial<ExportConfig>) => void;
  onTogglePreviewClip: () => void;
  onChangeExportDir: (dir: string) => void;
  onBrowseExportDir: () => void;
  onResetExportDir: () => void;
  onStartExport: () => void;
  onExportSaveAs: () => void;
  onConfirmOverwrite: () => void;
  onCancelOverwrite: () => void;
  onCancelExport: () => void;
  onRevealExport: (filePath: string) => void;
}

export function ExportPanel({
  exportConfig,
  defaultArtist,
  exportDir,
  defaultExportDir,
  recentExportDirs,
  isBrowsingExportDir,
  pendingOverwrite,
  cueCount,
  lyricsVisible,
  hasAudio,
  duration,
  currentTime,
  isPreviewingClip,
  ffmpegAvailable,
  exportState,
  onChangeExport,
  onTogglePreviewClip,
  onChangeExportDir,
  onBrowseExportDir,
  onResetExportDir,
  onStartExport,
  onExportSaveAs,
  onConfirmOverwrite,
  onCancelOverwrite,
  onCancelExport,
  onRevealExport,
}: ExportPanelProps) {
  const [dirInput, setDirInput] = useState(exportDir);

  useEffect(() => {
    setDirInput(exportDir);
  }, [exportDir]);

  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const trimRange = resolveExportTrimRange({
    trimStartSec: exportConfig.trimStartSec,
    trimEndSec: exportConfig.trimEndSec,
    totalDurationSec: duration,
  });
  const isRunning = exportState.status === "running";
  const isCustomDir =
    Boolean(exportDir && defaultExportDir) &&
    exportDir.toLowerCase() !== defaultExportDir.toLowerCase();
  const dirChanged = dirInput.trim() !== "" && dirInput.trim() !== exportDir;

  const cleanFileName = `${(exportConfig.outputName || "tayming-bai-video").replace(/\.mp4$/i, "").trim() || "tayming-bai-video"}.mp4`;

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto pr-1 text-xs">
      {/* Resolution */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Resolution
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(["720p", "1080p"] as VideoResolution[]).map((res) => (
            <button
              key={res}
              type="button"
              disabled={isRunning}
              onClick={() => onChangeExport({ resolution: res })}
              className={`rounded-md border px-3 py-2 text-left transition ${
                exportConfig.resolution === res
                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="font-semibold">{res}</div>
              <div className="text-[10px] text-neutral-400">
                {res === "1080p" ? "Full HD (Default)" : "Standard HD"}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Aspect Ratio */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Aspect Ratio
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: "16:9", label: "16:9", desc: "Landscape" },
              { id: "9:16", label: "9:16", desc: "Reels / Shorts" },
              { id: "1:1", label: "1:1", desc: "Square / Social" },
            ] as Array<{ id: AspectRatio; label: string; desc: string }>
          ).map((ratio) => (
            <button
              key={ratio.id}
              type="button"
              disabled={isRunning}
              onClick={() => onChangeExport({ aspectRatio: ratio.id })}
              className={`rounded-md border px-2.5 py-2 text-left transition ${
                exportConfig.aspectRatio === ratio.id
                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="font-semibold">{ratio.label}</div>
              <div className="truncate text-[10px] text-neutral-400">{ratio.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Export Length (Start / End trim slider; defaults to full length) */}
      <ExportRangeSlider
        totalDurationSec={duration}
        currentTime={currentTime}
        trimStartSec={exportConfig.trimStartSec}
        trimEndSec={exportConfig.trimEndSec}
        trimFadeEdges={Boolean(exportConfig.trimFadeEdges)}
        isPreviewingClip={isPreviewingClip}
        disabled={isRunning || !hasAudio}
        onChangeRange={(patch) => onChangeExport(patch)}
        onChangeFadeEdges={(trimFadeEdges) => onChangeExport({ trimFadeEdges })}
        onTogglePreviewClip={onTogglePreviewClip}
      />

      {/* Summary card */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Output Dimensions</span>
          <span className="font-mono font-semibold text-white">
            {width} × {height}
          </span>
        </div>
        {duration > 0 && (
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-neutral-400">Export Duration</span>
            <span className="font-mono text-neutral-200">
              {formatTimestamp(trimRange.clipDurationSec)}
              {trimRange.isTrimmed && (
                <span className="ml-1 text-[#FF6600]">
                  ({formatTimestamp(trimRange.startSec)}–{formatTimestamp(trimRange.endSec)})
                </span>
              )}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Format &amp; Codec</span>
          <span className="font-mono text-neutral-200">MP4 • H.264 + AAC</span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Frame Rate</span>
          <span className="font-mono text-neutral-200">{exportConfig.fps} fps</span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Timed Cues</span>
          <span className="font-mono text-neutral-200">
            {cueCount}
            {!lyricsVisible && (
              <span className="ml-1.5 rounded bg-[#FF6600]/20 px-1 py-0.5 font-sans text-[10px] font-medium text-amber-200">
                Hidden
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Global Offset</span>
          <span className="font-mono text-[#FF6600]">
            {exportConfig.offsetMs >= 0 ? "+" : ""}
            {exportConfig.offsetMs}ms
          </span>
        </div>
      </section>

      {/* Save Folder Location */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#1d1d1d] p-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
            <Folder className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Output Folder</span>
          </div>
          {isCustomDir && !isRunning && (
            <button
              type="button"
              onClick={onResetExportDir}
              className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
              title="Reset to default exports folder"
            >
              <RotateCcw className="h-3 w-3" />
              Default
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            disabled={isRunning}
            value={dirInput}
            onChange={(e) => setDirInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && dirChanged) {
                e.preventDefault();
                onChangeExportDir(dirInput.trim());
              }
            }}
            placeholder="Select output folder..."
            className="min-w-0 flex-1 rounded border border-[#434343] bg-[#141414] px-2 py-1.5 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
          />
          {dirChanged && !isRunning && (
            <button
              type="button"
              onClick={() => onChangeExportDir(dirInput.trim())}
              className="shrink-0 rounded bg-[#3771C8] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2f62b0]"
            >
              Apply
            </button>
          )}
          <button
            type="button"
            disabled={isRunning || isBrowsingExportDir}
            onClick={onBrowseExportDir}
            className="flex shrink-0 items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2 py-1.5 text-[11px] font-medium text-neutral-100 hover:border-[#3771C8] hover:text-white disabled:opacity-50"
            title="Choose export folder in File Explorer"
          >
            {isBrowsingExportDir ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderOpen className="h-3.5 w-3.5" />
            )}
            <span>Browse</span>
          </button>
        </div>

        {recentExportDirs.length > 1 && !isRunning && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <span className="text-[10px] text-neutral-500">Recent:</span>
            {recentExportDirs.map((dir) => {
              const isCurrent = dir.toLowerCase() === exportDir.toLowerCase();
              const isDef = dir.toLowerCase() === defaultExportDir.toLowerCase();
              const shortName = isDef
                ? "Default (exports/)"
                : dir.split(/[\\/]/).filter(Boolean).slice(-2).join("\\") || dir;
              return (
                <button
                  key={dir}
                  type="button"
                  disabled={isCurrent}
                  onClick={() => onChangeExportDir(dir)}
                  title={dir}
                  className={`max-w-[155px] truncate rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                    isCurrent
                      ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200"
                      : "border-[#383838] bg-[#222] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
                  }`}
                >
                  {shortName}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Filename */}
      <div className="space-y-1">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-neutral-400">Output File Name</span>
          <div className="flex items-center rounded border border-[#434343] bg-[#1a1a1a] px-2">
            <input
              type="text"
              disabled={isRunning}
              value={exportConfig.outputName}
              onChange={(e) => onChangeExport({ outputName: e.target.value })}
              className="w-full bg-transparent py-1.5 text-xs text-neutral-100 focus:outline-none"
              placeholder="tayming-bai-video"
            />
            <span className="font-mono text-[11px] text-neutral-500">.mp4</span>
          </div>
        </label>
        {exportDir && (
          <div className="truncate font-mono text-[10px] text-neutral-500" title={`${exportDir}\\${cleanFileName}`}>
            Will save to: {exportDir}\{cleanFileName}
          </div>
        )}
      </div>

      {/* MP4 Metadata (inherited audio tags are stripped by default) */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#1d1d1d] p-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          MP4 Metadata
        </div>
        <label className="block space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-neutral-400">Title</span>
            {(exportConfig.title ?? "").trim() !== stripMp4Extension(exportConfig.outputName) &&
              !isRunning && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeExport({ title: stripMp4Extension(exportConfig.outputName) })
                  }
                  className="text-[10px] text-[#3771C8] hover:underline"
                >
                  Match file name
                </button>
              )}
          </div>
          <input
            type="text"
            disabled={isRunning}
            value={exportConfig.title ?? ""}
            onChange={(e) => onChangeExport({ title: e.target.value })}
            placeholder={stripMp4Extension(exportConfig.outputName) || "Blank (optional)"}
            className="w-full rounded border border-[#434343] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
          />
        </label>
        <div className="grid grid-cols-[1fr_84px] gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-neutral-400">Contributing Artist</span>
            <input
              type="text"
              disabled={isRunning}
              value={exportConfig.artist ?? ""}
              onChange={(e) => onChangeExport({ artist: e.target.value })}
              placeholder={
                defaultArtist.trim()
                  ? `Default: ${defaultArtist.trim()}`
                  : "Blank (tags stripped)"
              }
              className="w-full rounded border border-[#434343] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-neutral-400">Year</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              disabled={isRunning}
              value={exportConfig.year ?? ""}
              onChange={(e) => onChangeExport({ year: e.target.value })}
              placeholder={getCurrentYearString()}
              className="w-full rounded border border-[#434343] bg-[#141414] px-2 py-1.5 font-mono text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
            />
          </label>
        </div>
      </section>

      {!ffmpegAvailable && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-300">
          FFmpeg was not detected on your system PATH. Install FFmpeg to enable MP4 export.
        </div>
      )}

      {/* Overwrite Confirmation Prompt */}
      {pendingOverwrite && !isRunning && (
        <div className="space-y-2.5 rounded-lg border border-[#FF6600]/60 bg-[#FF6600]/10 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6600]" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-100">File already exists</div>
              <div className="mt-0.5 break-all font-mono text-[10px] text-amber-200/80">
                {pendingOverwrite.targetPath}
              </div>
              <div className="mt-1 text-[11px] text-neutral-300">
                Do you want to overwrite the existing MP4 or pick a new location?
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={onConfirmOverwrite}
              className="w-full rounded bg-[#FF6600] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e55b00]"
            >
              Overwrite Existing File
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportSaveAs}
                className="flex items-center justify-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2 py-1.5 text-[11px] font-medium text-neutral-100 hover:border-[#3771C8]"
              >
                <Save className="h-3 w-3" />
                Save As...
              </button>
              <button
                type="button"
                onClick={onCancelOverwrite}
                className="rounded border border-[#434343] bg-[#1e1e1e] px-2 py-1.5 text-[11px] text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action buttons */}
      {!isRunning ? (
        <div className="grid grid-cols-[1fr_auto] gap-1.5">
          <button
            type="button"
            disabled={!hasAudio || !ffmpegAvailable}
            onClick={onStartExport}
            className="flex items-center justify-center gap-2 rounded-md bg-[#00AA00] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#009200] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Film className="h-4 w-4" />
            Export MP4
          </button>
          <button
            type="button"
            disabled={!hasAudio || !ffmpegAvailable || isBrowsingExportDir}
            onClick={onExportSaveAs}
            className="flex items-center justify-center gap-1.5 rounded-md border border-[#434343] bg-[#2a2a2a] px-3 py-2.5 text-xs font-medium text-neutral-100 transition hover:border-[#3771C8] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            title="Choose exact file path & name before exporting"
          >
            <Save className="h-3.5 w-3.5" />
            Save As...
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onCancelExport}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-red-500/50 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/25"
        >
          <XCircle className="h-4 w-4" />
          Cancel Export
        </button>
      )}

      {/* Progress / Status */}
      {exportState.status !== "idle" && (
        <div className="rounded-lg border border-[#434343] bg-[#1e1e1e] p-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-medium text-neutral-200">
              {exportState.status === "running" && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF6600]" />
              )}
              {exportState.status === "done" && (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00AA00]" />
              )}
              {exportState.status === "error" && <XCircle className="h-3.5 w-3.5 text-red-400" />}
              {exportState.message}
            </span>
            <span className="font-mono text-neutral-400">{exportState.progress}%</span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-[#333]">
            <div
              className={`h-full transition-[width] duration-200 ${
                exportState.status === "done"
                  ? "bg-[#00AA00]"
                  : exportState.status === "error"
                    ? "bg-red-500"
                    : "bg-[#FF6600]"
              }`}
              style={{ width: `${exportState.progress}%` }}
            />
          </div>

          {exportState.savedPath && exportState.status === "done" && (
            <div className="mt-2 break-all rounded border border-[#00AA00]/30 bg-[#00AA00]/10 px-2 py-1.5 font-mono text-[10px] text-emerald-200">
              Saved: {exportState.savedPath}
            </div>
          )}

          {exportState.error && (
            <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-2 font-mono text-[10px] text-red-300">
              {exportState.error}
            </pre>
          )}

          {exportState.status === "done" && exportState.jobId && (
            <div className="mt-2.5 flex gap-1.5">
              {exportState.savedPath && (
                <button
                  type="button"
                  onClick={() => onRevealExport(exportState.savedPath!)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2f62b0]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Show in Folder
                </button>
              )}
              <a
                href={`/api/export/${exportState.jobId}/download`}
                download={exportState.downloadName || "tayming-bai-video.mp4"}
                className="flex items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#2a2a2a] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 hover:border-[#3771C8] hover:text-white"
                title="Download another copy via browser"
              >
                <Download className="h-3.5 w-3.5" />
                Copy
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
