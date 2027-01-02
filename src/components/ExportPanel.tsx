import { memo, useEffect, useRef } from "react";
import { AlertTriangle, Download, Film, Info, Play, Save, Square, XCircle } from "lucide-react";
import {
  getCurrentYearString,
  stripMp4Extension,
  type AspectRatio,
  type ExportConfig,
  type VideoResolution,
} from "../shared/types";
import {
  ASPECT_RATIOS,
  buildAspectRatioOutputName,
  orderAspectRatios,
} from "../shared/aspectViews";
import { formatTimestamp } from "../shared/subtitles";
import {
  getOutputDimensions,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../shared/exportTiming";
import {
  GITHUB_RELEASES_URL,
  isStaticWebMode,
  type BrowserCapabilities,
} from "../runtime/environment";
import type { PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { ExportProgressCard } from "./ExportProgressCard";
import { ExportRangeSlider } from "./ExportRangeSlider";
import { FolderLocationBar } from "./FolderLocationBar";
import { InspectorSection } from "./ui/InspectorSection";

export interface ExportBatchItemState {
  aspectRatio: AspectRatio;
  status: "pending" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  jobId?: string;
  downloadName?: string;
  downloadUrl?: string;
  savedPath?: string;
  error?: string;
}

export interface ExportState {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  jobId?: string;
  downloadName?: string;
  downloadUrl?: string;
  savedPath?: string;
  error?: string;
  items?: ExportBatchItemState[];
}

export interface PendingOverwriteItem {
  aspectRatio: AspectRatio;
  targetPath: string;
  fileName: string;
  exists: boolean;
}

export interface PendingOverwritePrompt {
  items: PendingOverwriteItem[];
  existingItems: PendingOverwriteItem[];
}

export interface ExportScrollRequest {
  id: number;
  target: "progress" | "overwrite";
}

interface ExportPanelProps {
  exportConfig: ExportConfig;
  customizedByRatio: Record<AspectRatio, boolean>;
  multiExportEnabled: boolean;
  multiExportRatios: AspectRatio[];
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
  playbackStore: PlaybackTimeStore;
  waveformPeaks: readonly number[] | null;
  isWaveformLoading?: boolean;
  isPreviewingClip: boolean;
  isLengthLocked: boolean;
  lockedLengthSec: number;
  timelineSnapEnabled?: boolean;
  ffmpegAvailable: boolean;
  browserCapabilities?: BrowserCapabilities | null;
  exportState: ExportState;
  scrollRequest?: ExportScrollRequest | null;
  onScrollRequestHandled?: () => void;
  onChangeExport: (patch: Partial<ExportConfig>) => void;
  onChangeLengthLock: (locked: boolean, lengthSec?: number) => void;
  onEditDragStart?: () => void;
  onEditDragEnd?: () => void;
  onToggleMultiExport: (enabled: boolean) => void;
  onToggleMultiExportRatio: (ratio: AspectRatio) => void;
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

export const ExportPanel = memo(function ExportPanel({
  exportConfig,
  customizedByRatio,
  multiExportEnabled,
  multiExportRatios,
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
  playbackStore,
  waveformPeaks,
  isWaveformLoading = false,
  isPreviewingClip,
  isLengthLocked,
  lockedLengthSec,
  timelineSnapEnabled = true,
  ffmpegAvailable,
  browserCapabilities,
  exportState,
  scrollRequest,
  onScrollRequestHandled,
  onChangeExport,
  onChangeLengthLock,
  onEditDragStart,
  onEditDragEnd,
  onToggleMultiExport,
  onToggleMultiExportRatio,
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
  const overwritePromptRef = useRef<HTMLDivElement | null>(null);
  const progressCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scrollRequest) return;
    const rafId = window.requestAnimationFrame(() => {
      const targetEl =
        scrollRequest.target === "overwrite"
          ? overwritePromptRef.current ?? progressCardRef.current
          : progressCardRef.current ?? overwritePromptRef.current;
      targetEl?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      onScrollRequestHandled?.();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [scrollRequest, onScrollRequestHandled]);

  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const trimRange = resolveExportTrimRange({
    trimStartSec: exportConfig.trimStartSec,
    trimEndSec: exportConfig.trimEndSec,
    totalDurationSec: duration,
  });
  const fadeConfig = resolveExportFadeConfig({ exportConfig, trimRange });
  const isRunning = exportState.status === "running";

  const selectedRatios = multiExportEnabled
    ? orderAspectRatios(multiExportRatios)
    : [exportConfig.aspectRatio];
  const effectiveExportCount = selectedRatios.length;
  const isBatchMode = multiExportEnabled && effectiveExportCount > 0;

  const previewFileNames = selectedRatios.map((ratio) => ({
    ratio,
    fileName: `${buildAspectRatioOutputName(exportConfig.outputName, ratio, multiExportEnabled)}.mp4`,
  }));
  const cleanFileName = previewFileNames[0]?.fileName ?? "tayming-bai-video.mp4";

  const fadeSummary = (() => {
    const parts: string[] = [];
    if (fadeConfig.fadeInSec > 0) parts.push(`In ${fadeConfig.fadeInSec.toFixed(1)}s`);
    if (fadeConfig.fadeOutSec > 0) parts.push(`Out ${fadeConfig.fadeOutSec.toFixed(1)}s`);
    if (parts.length === 0) return "No fade";
    return `${parts.join(" · ")}${fadeConfig.fadeVideo ? " (A+V)" : ""}`;
  })();

  const trimBadge = trimRange.isTrimmed
    ? `${formatTimestamp(trimRange.clipDurationSec)} · ${fadeSummary}`
    : fadeConfig.fadeInSec > 0 || fadeConfig.fadeOutSec > 0
      ? `Full · ${fadeSummary}`
      : "Full length";

  const batchBadge = multiExportEnabled
    ? `${effectiveExportCount} ratio${effectiveExportCount === 1 ? "" : "s"}`
    : `${exportConfig.aspectRatio} only`;

  const summaryBadge =
    isBatchMode && effectiveExportCount > 1
      ? `${effectiveExportCount} MP4s · ${exportConfig.fps}fps`
      : `${width}×${height} · ${exportConfig.fps}fps`;

  const metadataBadge = (() => {
    const title = (exportConfig.title ?? "").trim();
    const artist = (exportConfig.artist ?? "").trim() || defaultArtist.trim();
    if (title && artist) return "Title · Artist";
    if (title) return "Title set";
    if (artist) return artist.slice(0, 16);
    return "Default";
  })();

  return (
    <div className="h-full min-h-0 space-y-3 overflow-y-auto pr-1 text-xs">
      {/* 1. Resolution */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
            Resolution
          </span>
          <span className="font-mono text-[10px] text-neutral-400">
            {exportConfig.aspectRatio} · {width}×{height}
          </span>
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
                  : "border-[#363636] bg-[#242424] text-neutral-300 hover:border-[#555]"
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

      {/* 2. Compact Clip Range & Fades Summary Strip */}
      <section className="rounded-md border border-white/[0.08] bg-[#242424] px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-200">
              <span className="font-mono">
                {duration > 0 ? formatTimestamp(trimRange.clipDurationSec) : "0:00"}
              </span>
              {trimRange.isTrimmed && (
                <span className="rounded bg-[#FF6600]/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                  {formatTimestamp(trimRange.startSec)}–{formatTimestamp(trimRange.endSec)}
                </span>
              )}
              {!trimRange.isTrimmed && (
                <span className="text-[10px] text-neutral-400">Full track</span>
              )}
            </div>
            <div className="mt-0.5 truncate text-[10px] text-neutral-400">{fadeSummary}</div>
          </div>

          <button
            type="button"
            disabled={!hasAudio || isRunning}
            onClick={onTogglePreviewClip}
            className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
              isPreviewingClip
                ? "border-[#FF6600] bg-[#FF6600]/20 text-amber-100"
                : "border-[#363636] bg-[#1a1a1a] text-neutral-200 hover:border-[#3771C8] hover:text-white"
            }`}
            title="Play only the active export clip range"
          >
            {isPreviewingClip ? (
              <>
                <Square className="h-2.5 w-2.5 fill-current" />
                Stop
              </>
            ) : (
              <>
                <Play className="h-2.5 w-2.5 fill-current" />
                Preview Clip
              </>
            )}
          </button>
        </div>
      </section>

      {/* 3. Output Folder (desktop/server mode only) */}
      {!isStaticWebMode() && (
        <FolderLocationBar
          variant="card"
          label="Output Folder"
          currentDir={exportDir}
          defaultDir={defaultExportDir}
          defaultShortLabel="exports/"
          recentDirs={recentExportDirs}
          placeholder="Select output folder..."
          isBrowsing={isBrowsingExportDir}
          disabled={isRunning}
          onChangeDir={onChangeExportDir}
          onBrowseDir={onBrowseExportDir}
          onResetDir={onResetExportDir}
        />
      )}

      {/* 4. Output Filename */}
      <div className="space-y-1">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-neutral-400">Output File Name</span>
          <div className="flex items-center rounded border border-[#363636] bg-[#141414] px-2 focus-within:border-[#3771C8]">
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
        {!isStaticWebMode() && exportDir && !multiExportEnabled && (
          <div
            className="truncate font-mono text-[10px] text-neutral-500"
            title={`${exportDir}\\${cleanFileName}`}
          >
            {exportDir}\{cleanFileName}
          </div>
        )}
        {!isStaticWebMode() && exportDir && multiExportEnabled && (
          <div className="space-y-0.5 rounded border border-white/[0.07] bg-[#181818] px-2 py-1.5 font-mono text-[10px] text-neutral-400">
            <div className="text-neutral-500">
              Saving {effectiveExportCount} file{effectiveExportCount === 1 ? "" : "s"} to{" "}
              {exportDir}:
            </div>
            {previewFileNames.map((entry) => (
              <div
                key={entry.ratio}
                className="truncate text-neutral-300"
                title={`${exportDir}\\${entry.fileName}`}
              >
                • {entry.fileName}
              </div>
            ))}
          </div>
        )}
        {isStaticWebMode() && (
          <div className="flex items-start gap-1.5 rounded border border-[#3771C8]/30 bg-[#3771C8]/10 px-2.5 py-2 text-[10px] text-blue-200/90">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
            <span>
              Renders directly in your browser and downloads to your Downloads folder (keep this tab
              open). For faster multi-threaded offline renders, use the{" "}
              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-white underline"
              >
                Portable Desktop App
              </a>
              .
            </span>
          </div>
        )}
      </div>

      {/* 5. Collapsible Advanced Export Drawers */}
      <div className="border-t border-white/[0.07]">
        {/* Multi-Aspect Batch Export */}
        <InspectorSection
          title="Multi-Aspect Batch"
          badge={batchBadge}
          defaultOpen={multiExportEnabled}
        >
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              disabled={isRunning}
              checked={multiExportEnabled}
              onChange={(e) => onToggleMultiExport(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[#3771C8]"
            />
            <span className="font-medium text-neutral-100">Export multiple aspect ratios</span>
          </label>

          {multiExportEnabled && (
            <div className="space-y-1.5 pt-0.5">
              <div className="grid grid-cols-3 gap-1.5">
                {ASPECT_RATIOS.map((ratio) => {
                  const checked = selectedRatios.includes(ratio);
                  const isOnlySelected = checked && selectedRatios.length === 1;
                  const isCustomized = customizedByRatio[ratio];
                  const dims = getOutputDimensions(exportConfig.resolution, ratio);
                  return (
                    <label
                      key={ratio}
                      title={
                        isCustomized
                          ? `${ratio} — Edited independent view`
                          : `${ratio} — Unedited (inherits layout if included)`
                      }
                      className={`flex cursor-pointer flex-col gap-0.5 rounded border px-2 py-1.5 transition select-none ${
                        checked
                          ? "border-[#3771C8]/70 bg-[#3771C8]/15 text-white"
                          : "border-[#363636] bg-[#161616] text-neutral-400 hover:border-[#555]"
                      } ${isRunning ? "pointer-events-none opacity-60" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            disabled={isRunning || isOnlySelected}
                            checked={checked}
                            onChange={() => onToggleMultiExportRatio(ratio)}
                            className="h-3 w-3 rounded accent-[#00AA00]"
                          />
                          <span className="font-mono text-[11px] font-semibold">{ratio}</span>
                        </div>
                        {isCustomized && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00AA00]"
                            title="Edited view"
                          />
                        )}
                      </div>
                      <span className="pl-4.5 font-mono text-[9px] text-neutral-400">
                        {dims.width}×{dims.height}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[10px] text-neutral-400">
                Switch active aspect ratio from the top header (Alt+1 / 2 / 3).
              </p>
            </div>
          )}
        </InspectorSection>

        {/* Trim & Fade Interactive Waveform Drawer (collapsed by default — timeline bar handles quick trims) */}
        <InspectorSection title="Trim & Fade Editor" badge={trimBadge}>
          <ExportRangeSlider
            totalDurationSec={duration}
            playbackStore={playbackStore}
            waveformPeaks={waveformPeaks}
            isWaveformLoading={isWaveformLoading}
            trimStartSec={exportConfig.trimStartSec}
            trimEndSec={exportConfig.trimEndSec}
            trimFadeEdges={Boolean(exportConfig.trimFadeEdges)}
            fadeInEnabled={Boolean(exportConfig.fadeInEnabled)}
            fadeInSec={exportConfig.fadeInSec}
            fadeOutEnabled={Boolean(exportConfig.fadeOutEnabled)}
            fadeOutSec={exportConfig.fadeOutSec}
            fadeMode={exportConfig.fadeMode}
            isPreviewingClip={isPreviewingClip}
            isLengthLocked={isLengthLocked}
            lockedLengthSec={lockedLengthSec}
            timelineSnapEnabled={timelineSnapEnabled}
            disabled={isRunning || !hasAudio}
            onChangeRange={(patch) => onChangeExport(patch)}
            onChangeFade={(patch) => onChangeExport(patch)}
            onChangeLengthLock={onChangeLengthLock}
            onEditDragStart={onEditDragStart}
            onEditDragEnd={onEditDragEnd}
            onTogglePreviewClip={onTogglePreviewClip}
          />
        </InspectorSection>

        {/* MP4 Metadata (collapsed by default) */}
        <InspectorSection title="MP4 Metadata" badge={metadataBadge}>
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
              className="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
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
                className="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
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
                className="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1.5 font-mono text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none disabled:opacity-60"
              />
            </label>
          </div>
        </InspectorSection>

        {/* Export Summary (collapsed by default) */}
        <InspectorSection title="Summary" badge={summaryBadge}>
          <div className="space-y-1.5 rounded-md border border-white/[0.07] bg-[#1a1a1a] p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-neutral-400">
                {isBatchMode && effectiveExportCount > 1 ? "Export Targets" : "Output Dimensions"}
              </span>
              <span className="font-mono font-semibold text-white">
                {isBatchMode && effectiveExportCount > 1
                  ? `${effectiveExportCount} ratios (${selectedRatios.join(", ")})`
                  : `${width} × ${height}`}
              </span>
            </div>
            {duration > 0 && (
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-neutral-400">Export Duration</span>
                <span className="font-mono text-neutral-200">
                  {formatTimestamp(trimRange.clipDurationSec)}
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
          </div>
        </InspectorSection>
      </div>

      {!ffmpegAvailable &&
        (isStaticWebMode() ? (
          <div className="space-y-2 rounded-md border border-[#FF6600]/50 bg-[#FF6600]/12 p-3 text-[11px] text-amber-100">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6600]" />
              <div className="space-y-1">
                <div className="font-semibold text-white">Browser MP4 Export Unsupported</div>
                <p className="text-amber-100/90">
                  {browserCapabilities?.headline ||
                    "Your current browser does not support WebCodecs H.264/AAC MP4 encoding. Switch to Chrome, Edge, Brave, or Safari, or download the Portable Desktop App."}
                </p>
              </div>
            </div>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2f62b0]"
            >
              <Download className="h-3.5 w-3.5" />
              Download Portable Desktop App
            </a>
          </div>
        ) : (
          <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-300">
            FFmpeg was not detected on your system PATH. Install FFmpeg to enable MP4 export.
          </div>
        ))}

      {/* Overwrite Confirmation Prompt */}
      {pendingOverwrite && !isRunning && (
        <div
          ref={overwritePromptRef}
          className="space-y-2.5 rounded-lg border border-[#FF6600]/60 bg-[#FF6600]/10 p-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6600]" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-100">
                {pendingOverwrite.existingItems.length > 1
                  ? `${pendingOverwrite.existingItems.length} files already exist`
                  : "File already exists"}
              </div>
              <div className="mt-0.5 space-y-0.5 break-all font-mono text-[10px] text-amber-200/80">
                {pendingOverwrite.existingItems.map((item) => (
                  <div key={item.aspectRatio}>{item.targetPath}</div>
                ))}
              </div>
              <div className="mt-1 text-[11px] text-neutral-300">
                Do you want to overwrite the existing MP4
                {pendingOverwrite.existingItems.length > 1 ? "s" : ""} or pick a new location?
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={onConfirmOverwrite}
              className="w-full rounded bg-[#FF6600] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e55b00]"
            >
              {pendingOverwrite.existingItems.length > 1
                ? "Overwrite Existing Files"
                : "Overwrite Existing File"}
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportSaveAs}
                className="flex items-center justify-center gap-1 rounded border border-[#363636] bg-[#2a2a2a] px-2 py-1.5 text-[11px] font-medium text-neutral-100 hover:border-[#3771C8]"
              >
                <Save className="h-3 w-3" />
                Save As...
              </button>
              <button
                type="button"
                onClick={onCancelOverwrite}
                className="rounded border border-[#363636] bg-[#1e1e1e] px-2 py-1.5 text-[11px] text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action buttons */}
      {!isRunning ? (
        <div
          className={isStaticWebMode() ? "grid grid-cols-1" : "grid grid-cols-[1fr_auto] gap-1.5"}
        >
          <button
            type="button"
            disabled={!hasAudio || !ffmpegAvailable || effectiveExportCount === 0}
            onClick={onStartExport}
            className="flex items-center justify-center gap-2 rounded-md bg-[#00AA00] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#009200] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Film className="h-4 w-4" />
            {isBatchMode && effectiveExportCount > 1
              ? `Export ${effectiveExportCount} MP4s`
              : "Export MP4"}
          </button>
          {!isStaticWebMode() && (
            <button
              type="button"
              disabled={
                !hasAudio || !ffmpegAvailable || isBrowsingExportDir || effectiveExportCount === 0
              }
              onClick={onExportSaveAs}
              className="flex items-center justify-center gap-1.5 rounded-md border border-[#363636] bg-[#242424] px-3 py-2.5 text-xs font-medium text-neutral-100 transition hover:border-[#3771C8] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
              title={
                isBatchMode && effectiveExportCount > 1
                  ? "Choose folder & base filename for batch export"
                  : "Choose exact file path & name before exporting"
              }
            >
              <Save className="h-3.5 w-3.5" />
              Save As...
            </button>
          )}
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
      <div ref={progressCardRef}>
        <ExportProgressCard exportState={exportState} onRevealExport={onRevealExport} />
      </div>
    </div>
  );
});
