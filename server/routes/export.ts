import { createReadStream, existsSync, statSync } from "node:fs";
import { Router } from "express";
import {
  collectViewBgAssetIds,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../../src/shared/types.js";
import type { ColorEmojiOverlaySprites } from "../../src/shared/colorEmojiSprites.js";
import {
  cancelExportJob,
  cleanupJobDirAsync,
  getExportJob,
  resolveExportTargetPath,
  startExportJob,
} from "../services/ffmpegExporter.js";
import { buildContentDispositionHeader } from "../services/fsAtomic.js";
import { badRequest, notFound } from "../services/httpError.js";
import { getAsset } from "../services/mediaStore.js";
import {
  pickFolderNative as pickNativeFolderDialog,
  pickSaveFileNative,
  revealFileInExplorer,
} from "../services/nativeDialogs.js";
import {
  getExportLocationInfo,
  getExportRoot,
  setExportRoot,
} from "../services/preferencesStore.js";
import { registerFolderLocationRoutes } from "./folderLocation.js";
import { streamJobProgress } from "./sse.js";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function createExportRouter(): Router {
  const router = Router();

  router.get("/location", (_req, res) => {
    res.json(getExportLocationInfo());
  });

  registerFolderLocationRoutes(router, {
    bodyDirField: "exportDir",
    setRoot: setExportRoot,
    pickFolder: () =>
      pickNativeFolderDialog({
        initialDir: getExportRoot(),
        title: "Select export folder for MP4 videos",
      }),
  });

  router.post("/save-as", async (req, res) => {
    const { outputName, initialDir } = (req.body ?? {}) as {
      outputName?: string;
      initialDir?: string;
    };
    const resolved = resolveExportTargetPath({
      exportDir: initialDir || getExportRoot(),
      outputName: outputName || "tayming-bai-video",
    });
    const picked = await pickSaveFileNative({
      initialDir: resolved.dir,
      defaultFileName: resolved.fileName,
      title: "Save Exported MP4 Video",
    });
    if (!picked.cancelled && picked.filePath) {
      const target = resolveExportTargetPath({
        exportDir: resolved.dir,
        outputName: resolved.fileName,
        explicitPath: picked.filePath,
      });
      const locationInfo = setExportRoot(target.dir);
      res.json({
        cancelled: false,
        supported: picked.supported,
        filePath: target.targetPath,
        dir: target.dir,
        fileName: target.fileName,
        outputName: target.fileName.replace(/\.mp4$/i, ""),
        ...locationInfo,
      });
      return;
    }
    res.json({
      cancelled: true,
      supported: picked.supported,
      error: picked.error,
    });
  });

  router.post("/check", (req, res) => {
    const { outputName, exportDir, destinationPath } = (req.body ?? {}) as {
      outputName?: string;
      exportDir?: string;
      destinationPath?: string;
    };
    const resolved = resolveExportTargetPath({
      exportDir: exportDir || getExportRoot(),
      outputName: outputName || "tayming-bai-video",
      explicitPath: destinationPath,
    });
    res.json({
      targetPath: resolved.targetPath,
      dir: resolved.dir,
      fileName: resolved.fileName,
      exists: existsSync(resolved.targetPath),
    });
  });

  router.post("/reveal", (req, res) => {
    const { filePath } = (req.body ?? {}) as { filePath?: string };
    if (!filePath || typeof filePath !== "string") {
      throw badRequest("Missing filePath.");
    }
    const revealed = revealFileInExplorer(filePath);
    res.json({ revealed });
  });

  router.post("/", async (req, res) => {
    if (!isPlainObject(req.body)) {
      throw badRequest("Invalid export request body.");
    }

    const {
      audioAssetId,
      background,
      particles,
      logo,
      style,
      visualizer,
      titleCard,
      titleCardText,
      endCard,
      endCardText,
      layerOrder,
      exportConfig,
      cues,
      destinationPath,
      exportDir,
      colorEmojiSprites,
    } = req.body as {
      audioAssetId?: string;
      background?: BackgroundConfig;
      particles?: ParticlesConfig;
      logo?: LogoConfig;
      style?: LyricsStyleConfig;
      visualizer?: VisualizerConfig;
      titleCard?: TitleCardConfig;
      titleCardText?: TitleCardText;
      endCard?: EndCardConfig;
      endCardText?: TitleCardText;
      layerOrder?: OverlayLayerId[];
      exportConfig?: ExportConfig;
      cues?: LyricCue[];
      destinationPath?: string;
      exportDir?: string;
      colorEmojiSprites?: ColorEmojiOverlaySprites;
    };

    const audio = getAsset(audioAssetId);
    if (!audio || audio.kind !== "audio") {
      throw badRequest("Audio file is missing. Please re-upload your audio.");
    }
    if (!isPlainObject(background) || !isPlainObject(logo) || !isPlainObject(style) || !isPlainObject(exportConfig)) {
      throw badRequest("Missing required export configuration (background, logo, style, exportConfig).");
    }

    const backgroundImage =
      background.mode === "image" && background.imageVisible !== false
        ? getAsset(background.imageAssetId)
        : undefined;
    const backgroundClipAssets: Record<string, NonNullable<ReturnType<typeof getAsset>>> = {};
    for (const bgId of collectViewBgAssetIds(background)) {
      const asset = getAsset(bgId);
      if (asset) backgroundClipAssets[bgId] = asset;
    }
    const logoImage = logo.enabled ? getAsset(logo.assetId) : undefined;

    const resolvedTarget = resolveExportTargetPath({
      exportDir: exportDir || getExportRoot(),
      outputName: exportConfig.outputName || "tayming-bai-video",
      explicitPath: destinationPath,
    });

    const job = await startExportJob({
      audio,
      backgroundImage,
      backgroundClipAssets,
      logoImage,
      background,
      particles: isPlainObject(particles) ? particles : undefined,
      logo,
      style,
      visualizer: isPlainObject(visualizer) ? visualizer : undefined,
      titleCard: isPlainObject(titleCard) ? titleCard : undefined,
      titleCardText: isPlainObject(titleCardText) ? titleCardText : undefined,
      endCard: isPlainObject(endCard) ? endCard : undefined,
      endCardText: isPlainObject(endCardText) ? endCardText : undefined,
      layerOrder: Array.isArray(layerOrder) ? layerOrder : undefined,
      exportConfig,
      cues: Array.isArray(cues) ? cues : [],
      destinationPath: resolvedTarget.targetPath,
      colorEmojiSprites: isPlainObject(colorEmojiSprites)
        ? (colorEmojiSprites as ColorEmojiOverlaySprites)
        : undefined,
    });

    res.json({
      jobId: job.id,
      status: job.status,
      downloadName: job.downloadName,
      targetPath: resolvedTarget.targetPath,
    });
  });

  router.get("/:jobId/status", (req, res) => {
    const job = getExportJob(req.params.jobId);
    if (!job) {
      throw notFound("Export job not found.");
    }
    res.json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      message: job.message,
      savedPath: job.savedPath,
      downloadName: job.downloadName,
      error: job.error,
    });
  });

  router.get("/:jobId/progress", (req, res) => {
    const job = getExportJob(req.params.jobId);
    if (!job) {
      throw notFound("Export job not found.");
    }
    streamJobProgress({
      req,
      res,
      emitter: job.emitter,
      initialPayload: {
        status: job.status,
        progress: job.progress,
        message: job.message,
        savedPath: job.savedPath,
        error: job.error,
      },
    });
  });

  router.post("/:jobId/cancel", (req, res) => {
    const cancelled = cancelExportJob(req.params.jobId);
    res.json({ cancelled });
  });

  router.get("/:jobId/download", (req, res) => {
    const job = getExportJob(req.params.jobId);
    const fileToServe =
      job?.savedPath && existsSync(job.savedPath)
        ? job.savedPath
        : job?.outputPath && existsSync(job.outputPath)
          ? job.outputPath
          : null;

    if (!job || job.status !== "done" || !fileToServe) {
      throw notFound("Export file is not ready.");
    }

    const stat = statSync(fileToServe);
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", buildContentDispositionHeader(job.downloadName));

    const stream = createReadStream(fileToServe);
    const destroyStream = () => {
      if (!stream.destroyed) stream.destroy();
    };
    res.once("close", destroyStream);
    stream.once("error", () => {
      destroyStream();
      if (!res.headersSent) {
        res.status(500).json({ error: "Failed to stream export file." });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    stream.once("close", () => {
      if (!job.savedPath) {
        setTimeout(() => void cleanupJobDirAsync(job.jobDir), 60_000).unref();
      }
    });
    stream.pipe(res);
  });

  return router;
}
