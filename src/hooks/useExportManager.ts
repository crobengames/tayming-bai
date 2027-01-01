import { useCallback, useEffect, useRef, useState } from "react";
import {
  getCurrentYearString,
  stripMp4Extension,
  type AspectRatio,
  type ExportConfig,
  type ExportJobProgress,
  type ExportLocationInfo,
  type LyricCue,
  type MediaAsset,
  type TitleCardText,
} from "../shared/types";
import {
  buildAspectRatioOutputName,
  getDefaultMultiExportRatios,
  orderAspectRatios,
  stripAspectRatioSuffix,
  type AspectViewSnapshot,
  type AspectViewsSnapshotMap,
} from "../shared/aspectViews";
import { ApiError, errorMessage, type SseSubscription } from "../api/client";
import { isStaticWebMode } from "../runtime/environment";
import {
  browseExportDirRequest,
  cancelExportRequest,
  changeExportDirRequest,
  checkExportTarget,
  fetchExportStatus,
  openExportSaveAsDialog,
  revealExportFile,
  startExportRequest,
  subscribeExportProgress,
} from "../api/exportApi";
import type {
  ExportBatchItemState,
  ExportState,
  PendingOverwriteItem,
  PendingOverwritePrompt,
} from "../components/ExportPanel";
import {
  EXPORT_CANCEL_TOAST_AUTO_DISMISS_MS,
  shouldAutoDismissExportToast,
} from "../utils/exportNotification";

interface UseExportManagerParams {
  audioAsset: MediaAsset | null;
  cues: LyricCue[];
  titleCardText: TitleCardText;
  endCardText: TitleCardText;
  exportConfig: ExportConfig;
  views: AspectViewsSnapshotMap;
  defaultArtist: string;
  onUpdateOutputName: (name: string) => void;
  onActivateExportTab: () => void;
  onExportStarted?: () => void;
  onOverwritePrompted?: () => void;
  onError: (msg: string) => void;
}

export function useExportManager(params: UseExportManagerParams) {
  const [exportState, setExportState] = useState<ExportState>({
    status: "idle",
    progress: 0,
    message: "",
  });
  const [multiExportEnabled, setMultiExportEnabled] = useState(false);
  const [multiExportRatios, setMultiExportRatios] = useState<AspectRatio[]>([
    "16:9",
    "9:16",
    "1:1",
  ]);
  const [exportDir, setExportDir] = useState("");
  const [defaultExportDir, setDefaultExportDir] = useState("");
  const [recentExportDirs, setRecentExportDirs] = useState<string[]>([]);
  const [isBrowsingExportDir, setIsBrowsingExportDir] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwritePrompt | null>(null);
  const [exportToastVisible, setExportToastVisible] = useState(false);

  const sseSubRef = useRef<SseSubscription | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const batchCancelledRef = useRef(false);
  const activeBatchJobIdRef = useRef<string | null>(null);
  const prevExportStatusRef = useRef<ExportState["status"]>("idle");
  const toastDismissTimerRef = useRef<number | null>(null);

  const paramsRef = useRef(params);
  paramsRef.current = params;

  const stateRef = useRef({
    exportDir,
    multiExportEnabled,
    multiExportRatios,
    exportState,
  });
  stateRef.current = {
    exportDir,
    multiExportEnabled,
    multiExportRatios,
    exportState,
  };

  const stopExportWatchers = useCallback(() => {
    sseSubRef.current?.close();
    sseSubRef.current = null;
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const clearToastDismissTimer = useCallback(() => {
    if (toastDismissTimerRef.current !== null) {
      window.clearTimeout(toastDismissTimerRef.current);
      toastDismissTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopExportWatchers();
      clearToastDismissTimer();
    };
  }, [clearToastDismissTimer, stopExportWatchers]);

  // Show the floating export toast whenever an export starts or reaches a terminal state;
  // auto-dismiss only on manual cancellation while keeping done/error sticky until dismissed.
  useEffect(() => {
    const prevStatus = prevExportStatusRef.current;
    const nextStatus = exportState.status;
    prevExportStatusRef.current = nextStatus;

    if (nextStatus === "idle") {
      clearToastDismissTimer();
      setExportToastVisible(false);
      return;
    }

    if (prevStatus !== nextStatus) {
      clearToastDismissTimer();
      setExportToastVisible(true);
      if (shouldAutoDismissExportToast(nextStatus)) {
        toastDismissTimerRef.current = window.setTimeout(() => {
          toastDismissTimerRef.current = null;
          setExportToastVisible(false);
        }, EXPORT_CANCEL_TOAST_AUTO_DISMISS_MS);
      }
    }
  }, [clearToastDismissTimer, exportState.status]);

  const dismissExportToast = useCallback(() => {
    clearToastDismissTimer();
    setExportToastVisible(false);
  }, [clearToastDismissTimer]);

  const showExportToast = useCallback(() => {
    if (stateRef.current.exportState.status === "idle") return;
    clearToastDismissTimer();
    setExportToastVisible(true);
  }, [clearToastDismissTimer]);

  const applyExportLocationInfo = useCallback((info: ExportLocationInfo) => {
    if (info.exportDir) setExportDir(info.exportDir);
    if (info.defaultExportDir) setDefaultExportDir(info.defaultExportDir);
    if (Array.isArray(info.recentExportDirs)) setRecentExportDirs(info.recentExportDirs);
  }, []);

  const clearExportUi = useCallback(() => {
    setMultiExportEnabled(false);
    setPendingOverwrite(null);
    if (stateRef.current.exportState.status !== "running") {
      clearToastDismissTimer();
      setExportToastVisible(false);
    }
  }, [clearToastDismissTimer]);

  const handleToggleMultiExport = useCallback((enabled: boolean) => {
    setPendingOverwrite(null);
    setMultiExportEnabled(enabled);
    if (enabled) {
      const p = paramsRef.current;
      setMultiExportRatios(getDefaultMultiExportRatios(p.views, p.exportConfig.aspectRatio));
    }
  }, []);

  const handleToggleMultiExportRatio = useCallback((ratio: AspectRatio) => {
    setPendingOverwrite(null);
    setMultiExportRatios((prev) => {
      const exists = prev.includes(ratio);
      if (exists) {
        if (prev.length <= 1) return prev;
        return orderAspectRatios(prev.filter((r) => r !== ratio));
      }
      return orderAspectRatios([...prev, ratio]);
    });
  }, []);

  const handleChangeExportDir = useCallback(
    async (dir: string | null) => {
      paramsRef.current.onError("");
      setPendingOverwrite(null);
      try {
        const data = await changeExportDirRequest(dir);
        applyExportLocationInfo(data);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to update export folder."));
      }
    },
    [applyExportLocationInfo]
  );

  const handleBrowseExportDir = useCallback(async () => {
    setIsBrowsingExportDir(true);
    paramsRef.current.onError("");
    setPendingOverwrite(null);
    try {
      const data = await browseExportDirRequest();
      if (data.error) {
        paramsRef.current.onError(data.error);
      } else if (!data.cancelled) {
        applyExportLocationInfo(data as ExportLocationInfo);
      }
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to open folder picker."));
    } finally {
      setIsBrowsingExportDir(false);
    }
  }, [applyExportLocationInfo]);

  const runSingleExportJob = useCallback(
    (jobParams: {
      aspectRatio: AspectRatio;
      outputName: string;
      destinationPath?: string;
      targetExportDir?: string;
      view: AspectViewSnapshot;
      baseExportConfig: ExportConfig;
      onProgressUpdate: (item: ExportBatchItemState) => void;
    }): Promise<ExportBatchItemState> => {
      const {
        aspectRatio,
        outputName,
        destinationPath,
        targetExportDir,
        view,
        baseExportConfig,
        onProgressUpdate,
      } = jobParams;

      return new Promise((resolve) => {
        void (async () => {
          const p = paramsRef.current;
          if (!p.audioAsset) {
            const failed: ExportBatchItemState = {
              aspectRatio,
              status: "error",
              progress: 0,
              message: "Audio file is missing.",
              error: "Please upload an audio file first.",
            };
            onProgressUpdate(failed);
            resolve(failed);
            return;
          }

          stopExportWatchers();
          let finished = false;
          const finish = (finalState: ExportBatchItemState) => {
            if (finished) return;
            finished = true;
            stopExportWatchers();
            if (activeBatchJobIdRef.current === finalState.jobId) {
              activeBatchJobIdRef.current = null;
            }
            onProgressUpdate(finalState);
            resolve(finalState);
          };

          try {
            const effectiveExportConfig: ExportConfig = {
              ...baseExportConfig,
              aspectRatio,
              outputName,
              artist: (baseExportConfig.artist ?? "").trim() || p.defaultArtist.trim(),
              title:
                typeof baseExportConfig.title === "string"
                  ? baseExportConfig.title.trim()
                  : stripMp4Extension(baseExportConfig.outputName),
              year:
                typeof baseExportConfig.year === "string"
                  ? baseExportConfig.year.trim()
                  : getCurrentYearString(),
            };

            const { jobId, downloadName, targetPath } = await startExportRequest({
              audioAssetId: p.audioAsset.id,
              background: view.background,
              particles: view.particles,
              logo: view.logo,
              style: view.style,
              visualizer: view.visualizer,
              titleCard: view.titleCard,
              titleCardText: p.titleCardText,
              endCard: view.endCard,
              endCardText: p.endCardText,
              layerOrder: view.layerOrder,
              exportConfig: effectiveExportConfig,
              cues: p.cues,
              exportDir: targetExportDir || stateRef.current.exportDir || undefined,
              destinationPath,
              charBgAssets: view.charBgAssets,
            });

            activeBatchJobIdRef.current = jobId;

            if (batchCancelledRef.current) {
              await cancelExportRequest(jobId).catch(() => {});
              finish({
                aspectRatio,
                status: "cancelled",
                progress: 0,
                message: "Export cancelled.",
                jobId,
                downloadName,
                savedPath: targetPath,
              });
              return;
            }

            onProgressUpdate({
              aspectRatio,
              status: "running",
              progress: 0,
              message: "Rendering video...",
              jobId,
              downloadName,
              savedPath: targetPath,
            });

            const applyProgressPayload = (payload: ExportJobProgress) => {
              const nextItem: ExportBatchItemState = {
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
                onProgressUpdate(nextItem);
              }
            };

            const startStatusPollingFallback = () => {
              if (finished || pollTimerRef.current !== null) return;
              let consecutiveFailures = 0;

              const pollOnce = async () => {
                if (finished) {
                  stopExportWatchers();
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
              pollTimerRef.current = window.setInterval(() => {
                void pollOnce();
              }, 1500);
            };

            const sub = subscribeExportProgress(jobId, {
              onMessage: applyProgressPayload,
              onError: () => {
                if (sseSubRef.current === sub) {
                  sseSubRef.current = null;
                }
                if (!finished) {
                  startStatusPollingFallback();
                }
              },
            });
            sseSubRef.current = sub;
          } catch (err) {
            finish({
              aspectRatio,
              status: "error",
              progress: 0,
              message: "Export failed to start.",
              error: errorMessage(err, "Failed to start export."),
            });
          }
        })();
      });
    },
    [stopExportWatchers]
  );

  const executeExportBatch = useCallback(
    async (
      planItems: Array<{
        aspectRatio: AspectRatio;
        outputName: string;
        targetPath?: string;
      }>,
      overrideExportDir?: string
    ) => {
      const p = paramsRef.current;
      if (!p.audioAsset || planItems.length === 0) return;
      stopExportWatchers();
      setPendingOverwrite(null);
      p.onActivateExportTab();
      p.onExportStarted?.();
      clearToastDismissTimer();
      setExportToastVisible(true);
      batchCancelledRef.current = false;
      activeBatchJobIdRef.current = null;

      const viewsSnapshot = p.views;
      const baseExportConfig = p.exportConfig;
      const total = planItems.length;
      const isMulti = total > 1;

      const batchItems: ExportBatchItemState[] = planItems.map((item) => ({
        aspectRatio: item.aspectRatio,
        status: "pending",
        progress: 0,
        message: "Queued...",
        savedPath: item.targetPath,
      }));

      const syncBatchState = (
        activeIdx: number,
        overallStatus: ExportState["status"],
        overrideMessage?: string
      ) => {
        const sumProgress = batchItems.reduce(
          (acc, it) => acc + (it.status === "done" ? 100 : it.progress),
          0
        );
        const overallProgress = Math.min(100, Math.round(sumProgress / total));
        const activeItem = batchItems[Math.min(activeIdx, total - 1)];

        if (!isMulti) {
          setExportState({
            status: overallStatus,
            progress: activeItem.progress,
            message: overrideMessage ?? activeItem.message,
            jobId: activeItem.jobId,
            downloadName: activeItem.downloadName,
            downloadUrl: activeItem.downloadUrl,
            savedPath: activeItem.savedPath,
            error: activeItem.error,
            items: [...batchItems],
          });
        } else {
          const defaultMsg =
            overallStatus === "running"
              ? `Exporting ${activeIdx + 1}/${total} (${activeItem.aspectRatio})...`
              : overrideMessage || activeItem.message;
          setExportState({
            status: overallStatus,
            progress: overallProgress,
            message: overrideMessage ?? defaultMsg,
            jobId: activeItem.jobId,
            downloadName: activeItem.downloadName,
            downloadUrl: activeItem.downloadUrl,
            savedPath: activeItem.savedPath,
            error: batchItems.find((i) => i.error)?.error,
            items: [...batchItems],
          });
        }
      };

      syncBatchState(
        0,
        "running",
        isMulti
          ? `Preparing ${total} aspect-ratio exports...`
          : isStaticWebMode()
            ? "Preparing browser MP4 export..."
            : "Preparing FFmpeg job..."
      );

      for (let i = 0; i < total; i++) {
        if (batchCancelledRef.current) {
          batchItems[i] = {
            ...batchItems[i],
            status: "cancelled",
            message: "Export cancelled.",
          };
          continue;
        }

        const plan = planItems[i];
        const finalItem = await runSingleExportJob({
          aspectRatio: plan.aspectRatio,
          outputName: plan.outputName,
          destinationPath: plan.targetPath,
          targetExportDir: overrideExportDir,
          view: viewsSnapshot[plan.aspectRatio],
          baseExportConfig,
          onProgressUpdate: (updated) => {
            batchItems[i] = updated;
            if (!batchCancelledRef.current) {
              syncBatchState(i, "running");
            }
          },
        });
        batchItems[i] = finalItem;

        if (finalItem.status === "cancelled" || batchCancelledRef.current) {
          batchCancelledRef.current = true;
          for (let j = i + 1; j < total; j++) {
            batchItems[j] = {
              ...batchItems[j],
              status: "cancelled",
              message: "Export cancelled.",
            };
          }
          break;
        }
      }

      if (batchCancelledRef.current) {
        syncBatchState(total - 1, "cancelled", "Export cancelled.");
        return;
      }

      const doneCount = batchItems.filter((it) => it.status === "done").length;
      const errorCount = batchItems.filter((it) => it.status === "error").length;

      if (!isMulti) {
        const only = batchItems[0];
        syncBatchState(
          0,
          only.status === "done" ? "done" : only.status === "cancelled" ? "cancelled" : "error",
          only.message
        );
        return;
      }

      if (errorCount === 0 && doneCount === total) {
        syncBatchState(total - 1, "done", `Exported ${doneCount} of ${total} videos!`);
      } else if (doneCount > 0) {
        syncBatchState(
          total - 1,
          "error",
          `Exported ${doneCount} of ${total} videos (${errorCount} failed).`
        );
      } else {
        syncBatchState(total - 1, "error", "Batch export failed.");
      }
    },
    [runSingleExportJob, stopExportWatchers]
  );

  const checkTargetsAndExport = useCallback(
    async (opts: { baseOutputName: string; targetDir?: string }) => {
      const p = paramsRef.current;
      const st = stateRef.current;
      const ratiosToExport = st.multiExportEnabled
        ? orderAspectRatios(st.multiExportRatios)
        : [p.exportConfig.aspectRatio];
      if (ratiosToExport.length === 0) return;

      const checkedItems: PendingOverwriteItem[] = await Promise.all(
        ratiosToExport.map(async (ratio) => {
          const outputName = buildAspectRatioOutputName(
            opts.baseOutputName,
            ratio,
            st.multiExportEnabled
          );
          const checkData = await checkExportTarget({
            outputName,
            exportDir: opts.targetDir || st.exportDir || undefined,
          });
          return {
            aspectRatio: ratio,
            targetPath: checkData.targetPath,
            fileName: checkData.fileName,
            exists: checkData.exists,
          };
        })
      );

      const existingItems = checkedItems.filter((item) => item.exists);
      if (existingItems.length > 0) {
        setPendingOverwrite({
          items: checkedItems,
          existingItems,
        });
        p.onOverwritePrompted?.();
        return;
      }

      await executeExportBatch(
        checkedItems.map((item) => ({
          aspectRatio: item.aspectRatio,
          outputName: stripMp4Extension(item.fileName),
          targetPath: item.targetPath,
        })),
        opts.targetDir
      );
    },
    [executeExportBatch]
  );

  const handleStartExport = useCallback(async () => {
    const p = paramsRef.current;
    if (!p.audioAsset) return;
    p.onActivateExportTab();
    p.onError("");
    try {
      await checkTargetsAndExport({
        baseOutputName: p.exportConfig.outputName,
        targetDir: stateRef.current.exportDir || undefined,
      });
    } catch (err) {
      p.onError(errorMessage(err, "Failed to start export."));
    }
  }, [checkTargetsAndExport]);

  const handleExportSaveAs = useCallback(async () => {
    const p = paramsRef.current;
    const st = stateRef.current;
    if (!p.audioAsset) return;
    setIsBrowsingExportDir(true);
    p.onError("");
    try {
      const data = await openExportSaveAsDialog({
        outputName: p.exportConfig.outputName,
        initialDir: st.exportDir || undefined,
      });
      if (data.error) {
        p.onError(data.error);
        return;
      }
      if (data.cancelled || !data.filePath) {
        return;
      }
      applyExportLocationInfo(data as ExportLocationInfo);
      const chosenBaseName =
        typeof data.outputName === "string" && data.outputName.trim()
          ? st.multiExportEnabled
            ? stripAspectRatioSuffix(data.outputName)
            : data.outputName
          : p.exportConfig.outputName;

      if (chosenBaseName.trim()) {
        p.onUpdateOutputName(chosenBaseName);
      }

      if (!st.multiExportEnabled) {
        await executeExportBatch(
          [
            {
              aspectRatio: p.exportConfig.aspectRatio,
              outputName: stripMp4Extension(data.fileName || chosenBaseName),
              targetPath: data.filePath,
            },
          ],
          data.dir
        );
      } else {
        await checkTargetsAndExport({
          baseOutputName: chosenBaseName,
          targetDir: data.dir,
        });
      }
    } catch (err) {
      p.onError(errorMessage(err, "Failed to open Save As dialog."));
    } finally {
      setIsBrowsingExportDir(false);
    }
  }, [applyExportLocationInfo, checkTargetsAndExport, executeExportBatch]);

  const handleConfirmOverwrite = useCallback(() => {
    if (!pendingOverwrite) return;
    void executeExportBatch(
      pendingOverwrite.items.map((item) => ({
        aspectRatio: item.aspectRatio,
        outputName: stripMp4Extension(item.fileName),
        targetPath: item.targetPath,
      }))
    );
  }, [executeExportBatch, pendingOverwrite]);

  const handleRevealExport = useCallback(async (filePath: string) => {
    try {
      const data = await revealExportFile(filePath);
      if (data.revealed === false) {
        paramsRef.current.onError(data.error || `Could not open folder for "${filePath}".`);
      }
    } catch (err) {
      paramsRef.current.onError(
        errorMessage(err, "Could not reach the local server to open the export folder.")
      );
    }
  }, []);

  const handleCancelExport = useCallback(async () => {
    batchCancelledRef.current = true;
    const jobIdToCancel = activeBatchJobIdRef.current || stateRef.current.exportState.jobId;
    stopExportWatchers();
    if (jobIdToCancel) {
      await cancelExportRequest(jobIdToCancel).catch(() => {});
    }
    setExportState((prev) => ({
      ...prev,
      status: "cancelled",
      message: "Export cancelled.",
      items: prev.items?.map((item) =>
        item.status === "running" || item.status === "pending"
          ? { ...item, status: "cancelled", message: "Export cancelled." }
          : item
      ),
    }));
  }, [stopExportWatchers]);

  return {
    exportState,
    exportToastVisible,
    multiExportEnabled,
    multiExportRatios,
    exportDir,
    defaultExportDir,
    recentExportDirs,
    isBrowsingExportDir,
    pendingOverwrite,
    setPendingOverwrite,
    dismissExportToast,
    showExportToast,
    applyExportLocationInfo,
    clearExportUi,
    handleToggleMultiExport,
    handleToggleMultiExportRatio,
    handleChangeExportDir,
    handleBrowseExportDir,
    handleStartExport,
    handleExportSaveAs,
    handleConfirmOverwrite,
    handleRevealExport,
    handleCancelExport,
  };
}
