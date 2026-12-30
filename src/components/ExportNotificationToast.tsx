import { memo } from "react";
import { CheckCircle2, Download, ExternalLink, Film, Loader2, X, XCircle } from "lucide-react";
import type { ExportState } from "./ExportPanel";
import { buildExportToastSummary } from "../utils/exportNotification";

interface ExportNotificationToastProps {
  visible: boolean;
  exportState: ExportState;
  onDismiss: () => void;
  onCancelExport: () => void;
  onRevealExport: (filePath: string) => void;
  onViewInExport: () => void;
}

export const ExportNotificationToast = memo(function ExportNotificationToast({
  visible,
  exportState,
  onDismiss,
  onCancelExport,
  onRevealExport,
  onViewInExport,
}: ExportNotificationToastProps) {
  if (!visible) return null;
  const summary = buildExportToastSummary(exportState);
  if (!summary) return null;

  const isRunning = summary.status === "running";
  const isDone = summary.status === "done";
  const isError = summary.status === "error";
  const isCancelled = summary.status === "cancelled";

  const borderClass = isDone
    ? "border-[#00AA00]/70"
    : isError
      ? "border-red-500/70"
      : isRunning
        ? "border-[#FF6600]/70"
        : "border-[#555]";

  const accentBgClass = isDone
    ? "bg-[#00AA00]/12"
    : isError
      ? "bg-red-500/12"
      : isRunning
        ? "bg-[#FF6600]/12"
        : "bg-[#2a2a2a]";

  return (
    <div
      role="status"
      aria-live={isError ? "assertive" : "polite"}
      className={`fixed top-15 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-[#1d1d1d]/95 text-xs shadow-2xl backdrop-blur-md transition-all ${borderClass}`}
    >
      {/* Header row */}
      <div className={`flex items-start justify-between gap-2 px-3.5 py-2.5 ${accentBgClass}`}>
        <div className="flex min-w-0 items-center gap-2">
          {isRunning && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#FF6600]" />}
          {isDone && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00AA00]" />}
          {isError && <XCircle className="h-4 w-4 shrink-0 text-red-400" />}
          {isCancelled && <XCircle className="h-4 w-4 shrink-0 text-neutral-400" />}
          <span className="truncate font-semibold text-white">{summary.title}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isRunning && (
            <span className="font-mono text-[11px] font-semibold tabular-nums text-[#FF6600]">
              {summary.progress}%
            </span>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded p-0.5 text-neutral-400 transition hover:bg-white/10 hover:text-white"
            title={isRunning ? "Hide toast (export continues in background)" : "Dismiss notification"}
            aria-label={isRunning ? "Hide export toast" : "Dismiss notification"}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-2.5 px-3.5 py-3">
        <div className="truncate text-[11px] text-neutral-200" title={summary.subtitle}>
          {summary.subtitle}
        </div>

        {/* Live progress bar while running */}
        {isRunning && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#333]">
            <div
              className="h-full bg-[#FF6600] transition-[width] duration-200"
              style={{ width: `${summary.progress}%` }}
            />
          </div>
        )}

        {/* Saved path for single export completion */}
        {isDone && !summary.isMulti && summary.detailPath && (
          <div
            className="truncate rounded border border-[#00AA00]/30 bg-[#00AA00]/10 px-2 py-1 font-mono text-[10px] text-emerald-200"
            title={summary.detailPath}
          >
            {summary.detailPath}
          </div>
        )}

        {/* Ratio status pills for multi-ratio batch */}
        {summary.isMulti && (isRunning || isDone || isError) && (
          <div className="flex flex-wrap gap-1.5">
            {summary.batchItems.map((item) => (
              <span
                key={item.aspectRatio}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                  item.status === "done"
                    ? "border-[#00AA00]/40 bg-[#00AA00]/15 text-emerald-200"
                    : item.status === "running"
                      ? "border-[#FF6600]/50 bg-[#FF6600]/15 text-amber-200"
                      : item.status === "error"
                        ? "border-red-500/40 bg-red-500/15 text-red-200"
                        : "border-[#3a3a3a] bg-[#252525] text-neutral-400"
                }`}
              >
                {item.status === "done" && <CheckCircle2 className="h-2.5 w-2.5 text-[#00AA00]" />}
                {item.status === "running" && (
                  <Loader2 className="h-2.5 w-2.5 animate-spin text-[#FF6600]" />
                )}
                {item.status === "error" && <XCircle className="h-2.5 w-2.5 text-red-400" />}
                <span>{item.aspectRatio}</span>
              </span>
            ))}
          </div>
        )}

        {/* Error snippet */}
        {isError && summary.errorText && (
          <div className="max-h-16 overflow-auto rounded bg-black/40 px-2 py-1.5 font-mono text-[10px] whitespace-pre-wrap text-red-300">
            {summary.errorText}
          </div>
        )}

        {/* Footer action buttons */}
        {isRunning && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={onViewInExport}
              className="flex flex-1 items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#262626] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-[#3771C8] hover:text-white"
            >
              <Film className="h-3 w-3" />
              View Progress
            </button>
            <button
              type="button"
              onClick={onCancelExport}
              className="flex items-center justify-center gap-1 rounded border border-red-500/50 bg-red-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-red-300 transition hover:bg-red-500/25"
            >
              <XCircle className="h-3 w-3" />
              Cancel
            </button>
          </div>
        )}

        {isDone && (
          <div className="flex items-center gap-1.5 pt-0.5">
            {summary.primaryRevealPath && (
              <button
                type="button"
                onClick={() => onRevealExport(summary.primaryRevealPath!)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#2f62b0]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Show in Folder
              </button>
            )}
            {!summary.primaryRevealPath && summary.primaryDownloadUrl && (
              <a
                href={summary.primaryDownloadUrl}
                download={summary.primaryDownloadName || "tayming-bai-video.mp4"}
                className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#2f62b0]"
              >
                <Download className="h-3.5 w-3.5" />
                Download MP4
              </a>
            )}
            {summary.isMulti && (
              <button
                type="button"
                onClick={onViewInExport}
                className="flex items-center justify-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-[#3771C8] hover:text-white"
              >
                View All
              </button>
            )}
            {!summary.primaryRevealPath && !summary.primaryDownloadUrl && !summary.isMulti && (
              <button
                type="button"
                onClick={onDismiss}
                className="flex flex-1 items-center justify-center rounded border border-[#434343] bg-[#2a2a2a] px-3 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:text-white"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {isError && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={onViewInExport}
              className="flex flex-1 items-center justify-center gap-1.5 rounded bg-[#3771C8] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#2f62b0]"
            >
              View in Export
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="rounded border border-[#434343] bg-[#2a2a2a] px-2.5 py-1.5 text-[11px] font-medium text-neutral-300 transition hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
