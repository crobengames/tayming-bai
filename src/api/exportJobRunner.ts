import type { AspectRatio, ExportJobProgress } from "../shared/types";
import { ApiError, type SseSubscription } from "./client";
import { fetchExportStatus, subscribeExportProgress } from "./exportApi";

export interface ExportJobOutcome {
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

export interface WatchExportJobHandle {
  stop: () => void;
  done: Promise<ExportJobOutcome>;
}

/**
 * Watches an active export job via Server-Sent Events with automatic polling fallback
 * if SSE drops, returning a cancellable handle + terminal outcome promise.
 */
export function watchExportJob(params: {
  jobId: string;
  aspectRatio: AspectRatio;
  downloadName?: string;
  targetPath?: string;
  onUpdate: (item: ExportJobOutcome) => void;
}): WatchExportJobHandle {
  const { jobId, aspectRatio, downloadName, targetPath, onUpdate } = params;
  let sseSub: SseSubscription | null = null;
  let pollTimer: number | null = null;
  let finished = false;
  let resolveDone!: (outcome: ExportJobOutcome) => void;

  const done = new Promise<ExportJobOutcome>((resolve) => {
    resolveDone = resolve;
  });

  const stopWatchers = () => {
    if (sseSub) {
      sseSub.close();
      sseSub = null;
    }
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const finish = (outcome: ExportJobOutcome) => {
    if (finished) return;
    finished = true;
    stopWatchers();
    onUpdate(outcome);
    resolveDone(outcome);
  };

  const applyProgressPayload = (payload: ExportJobProgress) => {
    const nextItem: ExportJobOutcome = {
      aspectRatio,
      status: payload.status,
      progress: payload.progress,
      message: payload.message || "",
      savedPath: payload.savedPath ?? targetPath,
      downloadUrl: payload.downloadUrl,
      error: payload.error,
      jobId,
      downloadName: payload.downloadName || downloadName,
    };
    if (payload.status !== "running") {
      finish(nextItem);
    } else {
      onUpdate(nextItem);
    }
  };

  const startStatusPollingFallback = () => {
    if (finished || pollTimer !== null) return;
    let consecutiveFailures = 0;

    const pollOnce = async () => {
      if (finished) {
        stopWatchers();
        return;
      }
      try {
        const payload = await fetchExportStatus(jobId);
        consecutiveFailures = 0;
        applyProgressPayload(payload);
        return;
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          finish({
            aspectRatio,
            status: "error",
            progress: 0,
            message: "Export session was lost.",
            error:
              "The local server restarted before export finished. Please try exporting again.",
            jobId,
            downloadName,
            savedPath: targetPath,
          });
          return;
        }
        consecutiveFailures += 1;
      }
      if (consecutiveFailures >= 20) {
        finish({
          aspectRatio,
          status: "error",
          progress: 0,
          message: "Lost connection to local server.",
          error: "Could not reconnect to the local export server on port 3001.",
          jobId,
          downloadName,
          savedPath: targetPath,
        });
      }
    };

    void pollOnce();
    pollTimer = window.setInterval(() => {
      void pollOnce();
    }, 1500);
  };

  const sub = subscribeExportProgress(jobId, {
    onMessage: applyProgressPayload,
    onError: () => {
      if (sseSub === sub) sseSub = null;
      if (!finished) startStatusPollingFallback();
    },
  });
  sseSub = sub;

  return {
    stop: stopWatchers,
    done,
  };
}
