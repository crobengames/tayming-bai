import { CheckCircle2, Download, Film, Loader2, XCircle } from "lucide-react";
import {
  type AspectRatio,
  type ExportConfig,
  type VideoResolution,
} from "../shared/types";
import { getOutputDimensions } from "../shared/subtitles";

export interface ExportState {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  progress: number;
  message: string;
  jobId?: string;
  downloadName?: string;
  error?: string;
}

interface ExportPanelProps {
  exportConfig: ExportConfig;
  cueCount: number;
  hasAudio: boolean;
  ffmpegAvailable: boolean;
  exportState: ExportState;
  onChangeExport: (patch: Partial<ExportConfig>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

export function ExportPanel({
  exportConfig,
  cueCount,
  hasAudio,
  ffmpegAvailable,
  exportState,
  onChangeExport,
  onStartExport,
  onCancelExport,
}: ExportPanelProps) {
  const { width, height } = getOutputDimensions(exportConfig.resolution, exportConfig.aspectRatio);
  const isRunning = exportState.status === "running";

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
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: "16:9", label: "16:9", desc: "YouTube / Landscape" },
              { id: "9:16", label: "9:16", desc: "Reels / TikTok / Shorts" },
            ] as Array<{ id: AspectRatio; label: string; desc: string }>
          ).map((ratio) => (
            <button
              key={ratio.id}
              type="button"
              disabled={isRunning}
              onClick={() => onChangeExport({ aspectRatio: ratio.id })}
              className={`rounded-md border px-3 py-2 text-left transition ${
                exportConfig.aspectRatio === ratio.id
                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="font-semibold">{ratio.label}</div>
              <div className="text-[10px] text-neutral-400">{ratio.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Summary card */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Output Dimensions</span>
          <span className="font-mono font-semibold text-white">
            {width} × {height}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Format & Codec</span>
          <span className="font-mono text-neutral-200">MP4 • H.264 + AAC</span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Frame Rate</span>
          <span className="font-mono text-neutral-200">{exportConfig.fps} fps</span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Timed Cues</span>
          <span className="font-mono text-neutral-200">{cueCount}</span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-400">Global Offset</span>
          <span className="font-mono text-[#FF6600]">
            {exportConfig.offsetMs >= 0 ? "+" : ""}
            {exportConfig.offsetMs}ms
          </span>
        </div>
      </section>

      {/* Filename */}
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
          <span className="text-[11px] font-mono text-neutral-500">.mp4</span>
        </div>
      </label>

      {!ffmpegAvailable && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] text-red-300">
          FFmpeg was not detected on your system PATH. Install FFmpeg to enable MP4 export.
        </div>
      )}

      {/* Action button */}
      {!isRunning ? (
        <button
          type="button"
          disabled={!hasAudio || !ffmpegAvailable}
          onClick={onStartExport}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-[#00AA00] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#009200] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Film className="h-4 w-4" />
          Export MP4 Video
        </button>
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

          {exportState.error && (
            <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-2 font-mono text-[10px] text-red-300">
              {exportState.error}
            </pre>
          )}

          {exportState.status === "done" && exportState.jobId && (
            <a
              href={`/api/export/${exportState.jobId}/download`}
              download={exportState.downloadName || "tayming-bai-video.mp4"}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2f62b0]"
            >
              <Download className="h-3.5 w-3.5" />
              Download MP4 Again
            </a>
          )}
        </div>
      )}
    </div>
  );
}
