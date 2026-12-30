import { CheckCircle2, Download, ExternalLink, Loader2, XCircle } from "lucide-react";
import { resolveExportDownloadHref } from "../api/exportApi";
import type { ExportState } from "./ExportPanel";

interface ExportResultActionsProps {
  jobId: string;
  downloadName?: string;
  downloadUrl?: string;
  savedPath?: string;
  compact?: boolean;
  onRevealExport: (filePath: string) => void;
}

function ExportResultActions({
  jobId,
  downloadName,
  downloadUrl,
  savedPath,
  compact = false,
  onRevealExport,
}: ExportResultActionsProps) {
  const href = resolveExportDownloadHref(jobId, downloadUrl);
  return (
    <div className={compact ? "mt-1.5 flex gap-1.5" : "mt-2.5 flex gap-1.5"}>
      {savedPath && (
        <button
          type="button"
          onClick={() => onRevealExport(savedPath)}
          className={`flex flex-1 items-center justify-center rounded bg-[#3771C8] font-semibold text-white hover:bg-[#2f62b0] ${
            compact ? "gap-1 px-2 py-1 text-[10px]" : "gap-1.5 px-3 py-1.5 text-xs"
          }`}
        >
          <ExternalLink className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
          Show in Folder
        </button>
      )}
      <a
        href={href}
        download={downloadName || "tayming-bai-video.mp4"}
        className={`flex items-center justify-center rounded font-medium transition ${
          savedPath
            ? "border border-[#434343] bg-[#2a2a2a] text-neutral-200 hover:border-[#3771C8] hover:text-white"
            : "flex-1 bg-[#3771C8] font-semibold text-white hover:bg-[#2f62b0]"
        } ${
          compact ? "gap-1 px-2 py-1 text-[10px]" : "gap-1.5 px-2.5 py-1.5 text-[11px]"
        }`}
        title={savedPath ? "Download another copy via browser" : "Download exported MP4"}
      >
        <Download className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
        {savedPath ? "Copy" : "Download MP4"}
      </a>
    </div>
  );
}

interface ExportProgressCardProps {
  exportState: ExportState;
  onRevealExport: (filePath: string) => void;
}

export function ExportProgressCard({ exportState, onRevealExport }: ExportProgressCardProps) {
  if (exportState.status === "idle") return null;

  const batchItems = exportState.items ?? [];
  const isMultiProgress = batchItems.length > 1;

  return (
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

      {!isMultiProgress && exportState.savedPath && exportState.status === "done" && (
        <div className="mt-2 break-all rounded border border-[#00AA00]/30 bg-[#00AA00]/10 px-2 py-1.5 font-mono text-[10px] text-emerald-200">
          Saved: {exportState.savedPath}
        </div>
      )}

      {!isMultiProgress && exportState.error && (
        <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-2 font-mono text-[10px] text-red-300">
          {exportState.error}
        </pre>
      )}

      {!isMultiProgress && exportState.status === "done" && exportState.jobId && (
        <ExportResultActions
          jobId={exportState.jobId}
          downloadName={exportState.downloadName}
          downloadUrl={exportState.downloadUrl}
          savedPath={exportState.savedPath}
          onRevealExport={onRevealExport}
        />
      )}

      {isMultiProgress && (
        <div className="mt-2.5 space-y-1.5">
          {batchItems.map((item) => (
            <div
              key={item.aspectRatio}
              className="rounded border border-[#363636] bg-[#161616] px-2 py-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {item.status === "running" && (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#FF6600]" />
                  )}
                  {item.status === "done" && (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-[#00AA00]" />
                  )}
                  {item.status === "error" && (
                    <XCircle className="h-3 w-3 shrink-0 text-red-400" />
                  )}
                  {item.status === "cancelled" && (
                    <XCircle className="h-3 w-3 shrink-0 text-neutral-500" />
                  )}
                  {item.status === "pending" && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-neutral-600" />
                  )}
                  <span className="rounded bg-[#262626] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-200">
                    {item.aspectRatio}
                  </span>
                  <span className="truncate text-[10px] text-neutral-400">
                    {item.status === "done" && item.downloadName
                      ? item.downloadName
                      : item.message}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                  {item.status === "pending"
                    ? "Queued"
                    : item.status === "cancelled"
                      ? "Cancelled"
                      : `${item.progress}%`}
                </span>
              </div>

              {item.error && (
                <pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-1.5 font-mono text-[10px] text-red-300">
                  {item.error}
                </pre>
              )}

              {item.status === "done" && item.jobId && (
                <ExportResultActions
                  jobId={item.jobId}
                  downloadName={item.downloadName}
                  downloadUrl={item.downloadUrl}
                  savedPath={item.savedPath}
                  compact
                  onRevealExport={onRevealExport}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
