import type { ExportBatchItemState, ExportState } from "../components/ExportPanel";

export const EXPORT_CANCEL_TOAST_AUTO_DISMISS_MS = 4000;

export interface ExportToastSummary {
  status: "running" | "done" | "error" | "cancelled";
  title: string;
  subtitle: string;
  detailPath?: string;
  errorText?: string;
  progress: number;
  isMulti: boolean;
  doneCount: number;
  totalCount: number;
  primaryRevealPath?: string;
  primaryDownloadUrl?: string;
  primaryDownloadName?: string;
  batchItems: ExportBatchItemState[];
}

function getFileBasename(filePath: string): string {
  const parts = filePath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || filePath;
}

export function shouldAutoDismissExportToast(status: ExportState["status"]): boolean {
  return status === "cancelled";
}

export function buildExportToastSummary(exportState: ExportState): ExportToastSummary | null {
  if (exportState.status === "idle") return null;

  const batchItems = exportState.items ?? [];
  const isMulti = batchItems.length > 1;
  const totalCount = isMulti ? batchItems.length : 1;
  const doneItems = batchItems.filter((item) => item.status === "done");
  const doneCount = isMulti ? doneItems.length : exportState.status === "done" ? 1 : 0;
  const progress = Math.max(0, Math.min(100, Math.round(exportState.progress || 0)));

  const primaryRevealPath = isMulti
    ? doneItems.find((item) => Boolean(item.savedPath))?.savedPath ??
      (exportState.status === "done" ? exportState.savedPath : undefined)
    : exportState.status === "done"
      ? exportState.savedPath
      : undefined;

  const primaryDownloadItem = isMulti ? doneItems.find((item) => Boolean(item.downloadUrl)) : undefined;
  const primaryDownloadUrl = isMulti
    ? primaryDownloadItem?.downloadUrl
    : exportState.status === "done"
      ? exportState.downloadUrl
      : undefined;
  const primaryDownloadName = isMulti
    ? primaryDownloadItem?.downloadName
    : exportState.downloadName;

  if (exportState.status === "running") {
    if (isMulti) {
      const runningIdx = batchItems.findIndex((item) => item.status === "running");
      const activeIdx = runningIdx >= 0 ? runningIdx : Math.min(doneItems.length, totalCount - 1);
      const activeItem = batchItems[activeIdx];
      return {
        status: "running",
        title: activeItem
          ? `Exporting ${activeIdx + 1}/${totalCount} (${activeItem.aspectRatio})...`
          : exportState.message || "Exporting videos...",
        subtitle:
          activeItem?.downloadName ||
          activeItem?.message ||
          exportState.message ||
          "Rendering video...",
        progress,
        isMulti,
        doneCount,
        totalCount,
        batchItems,
      };
    }

    const baseMsg = exportState.message || "Rendering video...";
    return {
      status: "running",
      title: "Exporting MP4...",
      subtitle: exportState.downloadName ? `${exportState.downloadName} • ${baseMsg}` : baseMsg,
      progress,
      isMulti,
      doneCount,
      totalCount,
      batchItems,
    };
  }

  if (exportState.status === "done") {
    if (isMulti) {
      return {
        status: "done",
        title: "Batch Export Complete",
        subtitle: exportState.message || `Exported ${doneCount} of ${totalCount} videos!`,
        progress: 100,
        isMulti,
        doneCount,
        totalCount,
        primaryRevealPath,
        batchItems,
      };
    }

    const fileName =
      exportState.downloadName ||
      (exportState.savedPath ? getFileBasename(exportState.savedPath) : "Your MP4 video is ready.");
    return {
      status: "done",
      title: "Export Complete",
      subtitle: fileName,
      detailPath: exportState.savedPath,
      progress: 100,
      isMulti,
      doneCount,
      totalCount,
      primaryRevealPath,
      primaryDownloadUrl,
      primaryDownloadName,
      batchItems,
    };
  }

  if (exportState.status === "error") {
    const partialBatch = isMulti && doneCount > 0;
    return {
      status: "error",
      title: partialBatch ? "Batch Export Incomplete" : "Export Failed",
      subtitle:
        exportState.message ||
        (partialBatch
          ? `Exported ${doneCount} of ${totalCount} videos.`
          : "An error occurred while exporting."),
      errorText: exportState.error,
      progress,
      isMulti,
      doneCount,
      totalCount,
      primaryRevealPath: partialBatch ? primaryRevealPath : undefined,
      batchItems,
    };
  }

  return {
    status: "cancelled",
    title: "Export Cancelled",
    subtitle: exportState.message || "Export was cancelled.",
    progress,
    isMulti,
    doneCount,
    totalCount,
    batchItems,
  };
}
