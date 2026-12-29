import "dotenv/config";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import multer from "multer";
import type {
  AlignmentSpeed,
  AppServerConfig,
  BackgroundConfig,
  ExportConfig,
  LogoConfig,
  LyricCue,
  LyricJobProgress,
  LyricsStyleConfig,
  SavePresetPayload,
  SaveProjectPayload,
  VisualizerConfig,
} from "../src/shared/types.js";
import { LANGUAGE_OPTIONS } from "../src/shared/types.js";
import {
  checkBinaryAvailable,
  deleteAsset,
  getAsset,
  getMediaDir,
  registerUploadedAsset,
  streamAssetWithRanges,
  toPublicAsset,
} from "./services/mediaStore.js";
import {
  clampWaveformBucketCount,
  getOrExtractWaveformPeaks,
} from "./services/waveformService.js";
import { CancelledError, generateOrAlignLyrics } from "./services/geminiService.js";
import {
  cancelExportJob,
  cleanupJobDir,
  getExportJob,
  resolveExportTargetPath,
  startExportJob,
} from "./services/ffmpegExporter.js";
import {
  getExportLocationInfo,
  getExportRoot,
  setExportRoot,
} from "./services/preferencesStore.js";
import {
  pickFolderNative as pickNativeFolderDialog,
  pickSaveFileNative,
  revealFileInExplorer,
} from "./services/nativeDialogs.js";
import {
  deleteProject,
  duplicateProject,
  getProjectsLocationInfo,
  getProjectsRoot,
  listProjects,
  loadProject,
  pickFolderNative,
  saveProject,
  setProjectsRoot,
} from "./services/projectStore.js";
import {
  deletePreset,
  duplicatePreset,
  getPresetsLocationInfo,
  getPresetsRoot,
  listPresets,
  loadPreset,
  pickPresetsFolderNative,
  renamePreset,
  savePreset,
  setPresetsRoot,
  updateDefaultPreset,
} from "./services/presetStore.js";

const app = express();
const PORT = Number.parseInt(process.env.PORT || "3001", 10);

app.use(cors());
app.use(express.json({ limit: "10mb" }));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getMediaDir()),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 10)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
});

app.get("/api/config", async (_req, res) => {
  const [ffmpegAvailable, ffprobeAvailable] = await Promise.all([
    checkBinaryAvailable("ffmpeg"),
    checkBinaryAvailable("ffprobe"),
  ]);
  const config: AppServerConfig = {
    hasEnvApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    defaultModel: process.env.GEMINI_MODEL || "gemini-helium",
    ffmpegAvailable,
    ffprobeAvailable,
  };
  res.json(config);
});

app.post("/api/media/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded." });
      return;
    }
    const kindParam = String(req.body?.kind || "audio");
    const kind: "audio" | "image" | "logo" =
      kindParam === "image" || kindParam === "logo" ? kindParam : "audio";

    const stored = await registerUploadedAsset(req.file, kind);
    res.json(toPublicAsset(stored));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Upload failed." });
  }
});

app.get("/api/media/:id/meta", (req, res) => {
  const asset = getAsset(req.params.id);
  if (!asset) {
    res.status(404).json({ error: "Media asset not found." });
    return;
  }
  res.json(toPublicAsset(asset));
});

app.get("/api/media/:id/waveform", async (req, res) => {
  const asset = getAsset(req.params.id);
  if (!asset || asset.kind !== "audio") {
    res.status(404).json({ error: "Audio asset not found." });
    return;
  }
  const bucketCount = clampWaveformBucketCount(req.query.buckets);
  try {
    const peaks = await getOrExtractWaveformPeaks(asset.id, asset.filePath, bucketCount);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.json({
      assetId: asset.id,
      bucketCount: peaks.length,
      durationSec: asset.durationSec,
      peaks,
    });
  } catch (err) {
    res.status(503).json({
      error: (err as Error).message || "Failed to extract audio waveform.",
    });
  }
});

app.get("/api/media/:id", (req, res) => {
  const asset = getAsset(req.params.id);
  if (!asset) {
    res.status(404).json({ error: "Media asset not found." });
    return;
  }
  streamAssetWithRanges(asset, req, res);
});

app.delete("/api/media/:id", (req, res) => {
  const deleted = deleteAsset(req.params.id);
  res.json({ deleted });
});

interface ActiveLyricJob {
  id: string;
  controller: AbortController;
  emitter: EventEmitter;
  state: LyricJobProgress;
}

const lyricJobs = new Map<string, ActiveLyricJob>();

function resolveLanguageInfo(languageCode = "ceb", customLanguage = "") {
  const langOption = LANGUAGE_OPTIONS.find((l) => l.code === languageCode);
  const languageLabel =
    languageCode === "custom"
      ? String(customLanguage).trim() || "Auto-detect"
      : langOption?.label || String(customLanguage || languageCode || "Cebuano (Bisaya)");
  return { languageLabel, languageBcp47: langOption?.bcp47 };
}

function resolveSpeed(value: unknown): AlignmentSpeed {
  if (value === "balanced" || value === "accurate") return value;
  return "fast";
}

app.post("/api/lyrics/jobs", (req, res) => {
  const {
    mode = "generate",
    audioAssetId,
    languageCode = "ceb",
    customLanguage = "",
    model,
    pastedLyrics,
    speed,
    enableFallback = true,
  } = req.body ?? {};

  const asset = getAsset(audioAssetId);
  if (!asset || asset.kind !== "audio") {
    res.status(400).json({ error: "Please upload an audio file first." });
    return;
  }

  if (mode === "align" && (!pastedLyrics || !String(pastedLyrics).trim())) {
    res.status(400).json({ error: "Please paste lyrics to align before running alignment." });
    return;
  }

  const { languageLabel, languageBcp47 } = resolveLanguageInfo(languageCode, customLanguage);
  const apiKey =
    typeof req.headers["x-gemini-api-key"] === "string"
      ? req.headers["x-gemini-api-key"]
      : undefined;

  const jobId = randomUUID();
  const controller = new AbortController();
  const emitter = new EventEmitter();

  const job: ActiveLyricJob = {
    id: jobId,
    controller,
    emitter,
    state: {
      jobId,
      status: "running",
      stage: "uploading",
      progress: 5,
      message: "Starting Gemini lyric timing...",
    },
  };
  lyricJobs.set(jobId, job);

  const emitState = (next: LyricJobProgress) => {
    job.state = next;
    emitter.emit("progress", next);
  };

  void generateOrAlignLyrics({
    asset,
    languageLabel,
    languageBcp47,
    apiKey,
    model,
    pastedLyrics: mode === "align" ? String(pastedLyrics) : undefined,
    speed: resolveSpeed(speed),
    enableFallback: enableFallback !== false,
    signal: controller.signal,
    onProgress: (update) => {
      if (job.state.status !== "running") return;
      emitState({
        jobId,
        status: "running",
        ...update,
      });
    },
  })
    .then((result) => {
      emitState({
        jobId,
        status: "done",
        stage: "done",
        progress: 100,
        message: `Synced ${result.cues.length} lines with ${result.modelUsed}.`,
        activeModel: result.modelUsed,
        modelUsed: result.modelUsed,
        cues: result.cues,
        linesReceived: result.cues.length,
        totalLines: result.rawLineCount,
        fallbackNotice: job.state.fallbackNotice,
      });
    })
    .catch((err) => {
      if (err instanceof CancelledError || controller.signal.aborted) {
        emitState({
          jobId,
          status: "cancelled",
          stage: "cancelled",
          progress: job.state.progress,
          message: "Lyric timing cancelled.",
          activeModel: job.state.activeModel,
        });
      } else {
        const message = (err as Error).message || "Failed to process lyrics with Gemini.";
        emitState({
          jobId,
          status: "error",
          stage: "error",
          progress: job.state.progress,
          message: "Lyric timing failed.",
          activeModel: job.state.activeModel,
          fallbackNotice: job.state.fallbackNotice,
          error: message,
        });
      }
    })
    .finally(() => {
      setTimeout(() => lyricJobs.delete(jobId), 5 * 60_000).unref();
    });

  res.json({ jobId, status: "running" });
});

app.get("/api/lyrics/jobs/:jobId/progress", (req, res) => {
  const job = lyricJobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Lyric job not found." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (payload: LyricJobProgress) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send(job.state);

  if (job.state.status !== "running") {
    res.end();
    return;
  }

  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(keepAlive);
      return;
    }
    res.write(": keepalive\n\n");
  }, 10_000);
  keepAlive.unref();

  const cleanup = () => {
    clearInterval(keepAlive);
    job.emitter.off("progress", onProgress);
  };

  const onProgress = (payload: LyricJobProgress) => {
    send(payload);
    if (payload.status !== "running") {
      cleanup();
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  };

  job.emitter.on("progress", onProgress);
  req.on("close", cleanup);
});

app.post("/api/lyrics/jobs/:jobId/cancel", (req, res) => {
  const job = lyricJobs.get(req.params.jobId);
  if (!job || job.state.status !== "running") {
    res.json({ cancelled: false });
    return;
  }
  job.controller.abort(new CancelledError());
  res.json({ cancelled: true });
});

app.get("/api/projects", (_req, res) => {
  try {
    res.json({
      projects: listProjects(),
      ...getProjectsLocationInfo(),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to list projects." });
  }
});

app.post("/api/projects/location", (req, res) => {
  try {
    const { projectsDir, reset } = (req.body ?? {}) as { projectsDir?: string; reset?: boolean };
    const info = setProjectsRoot(reset ? null : (projectsDir ?? null));
    res.json({
      projects: listProjects(),
      ...info,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Invalid projects folder." });
  }
});

app.post("/api/projects/browse-folder", async (_req, res) => {
  try {
    const picked = await pickFolderNative(getProjectsRoot());
    if (!picked.cancelled && picked.path) {
      const info = setProjectsRoot(picked.path);
      res.json({
        cancelled: false,
        supported: picked.supported,
        projects: listProjects(),
        ...info,
      });
      return;
    }
    res.json({
      cancelled: true,
      supported: picked.supported,
      error: picked.error,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to open folder picker." });
  }
});

app.get("/api/projects/:id", async (req, res) => {
  try {
    const loaded = await loadProject(req.params.id);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to load project.";
    res.status(msg.includes("Invalid") ? 400 : 404).json({ error: msg });
  }
});

app.post("/api/projects", async (req, res) => {
  try {
    const payload = req.body as SaveProjectPayload;
    const loaded = await saveProject(payload);
    res.json(loaded);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Failed to save project." });
  }
});

app.put("/api/projects/:id", async (req, res) => {
  try {
    const payload = req.body as SaveProjectPayload;
    const loaded = await saveProject(payload, req.params.id);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to update project.";
    res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
  }
});

app.post("/api/projects/:id/duplicate", async (req, res) => {
  try {
    const newName = typeof req.body?.name === "string" ? req.body.name : undefined;
    const loaded = await duplicateProject(req.params.id, newName);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to duplicate project.";
    res.status(msg.includes("Invalid") ? 400 : 404).json({ error: msg });
  }
});

app.delete("/api/projects/:id", (req, res) => {
  try {
    const deleted = deleteProject(req.params.id);
    res.json({ deleted });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Failed to delete project." });
  }
});

// ── Presets API ──────────────────────────────────────────────────────────────

app.get("/api/presets", (_req, res) => {
  try {
    res.json({
      ...listPresets(),
      ...getPresetsLocationInfo(),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to list presets." });
  }
});

app.post("/api/presets/location", (req, res) => {
  try {
    const { presetsDir, reset } = (req.body ?? {}) as { presetsDir?: string; reset?: boolean };
    const info = setPresetsRoot(reset ? null : (presetsDir ?? null));
    res.json({
      ...listPresets(),
      ...info,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Invalid presets folder." });
  }
});

app.post("/api/presets/browse-folder", async (_req, res) => {
  try {
    const picked = await pickPresetsFolderNative(getPresetsRoot());
    if (!picked.cancelled && picked.path) {
      const info = setPresetsRoot(picked.path);
      res.json({
        cancelled: false,
        supported: picked.supported,
        ...listPresets(),
        ...info,
      });
      return;
    }
    res.json({
      cancelled: true,
      supported: picked.supported,
      error: picked.error,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to open folder picker." });
  }
});

app.post("/api/presets/default", (req, res) => {
  try {
    const { presetId } = (req.body ?? {}) as { presetId?: string | null };
    updateDefaultPreset(presetId ?? null);
    res.json({
      ...listPresets(),
      ...getPresetsLocationInfo(),
    });
  } catch (err) {
    const msg = (err as Error).message || "Failed to update default preset.";
    res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
  }
});

app.get("/api/presets/:id", async (req, res) => {
  try {
    const loaded = await loadPreset(req.params.id);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to load preset.";
    res.status(msg.includes("Invalid") ? 400 : 404).json({ error: msg });
  }
});

app.post("/api/presets", async (req, res) => {
  try {
    const payload = req.body as SavePresetPayload;
    const loaded = await savePreset(payload);
    res.json(loaded);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Failed to save preset." });
  }
});

app.put("/api/presets/:id", async (req, res) => {
  try {
    const payload = req.body as SavePresetPayload;
    const loaded = await savePreset(payload, req.params.id);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to update preset.";
    res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
  }
});

app.patch("/api/presets/:id", async (req, res) => {
  try {
    const { name } = (req.body ?? {}) as { name?: string };
    const loaded = await renamePreset(req.params.id, name ?? "");
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to rename preset.";
    res.status(msg.includes("not found") ? 404 : 400).json({ error: msg });
  }
});

app.post("/api/presets/:id/duplicate", async (req, res) => {
  try {
    const newName = typeof req.body?.name === "string" ? req.body.name : undefined;
    const loaded = await duplicatePreset(req.params.id, newName);
    res.json(loaded);
  } catch (err) {
    const msg = (err as Error).message || "Failed to duplicate preset.";
    res.status(msg.includes("Invalid") ? 400 : 404).json({ error: msg });
  }
});

app.delete("/api/presets/:id", (req, res) => {
  try {
    const deleted = deletePreset(req.params.id);
    res.json({ deleted });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Failed to delete preset." });
  }
});

app.get("/api/export/location", (_req, res) => {
  try {
    res.json(getExportLocationInfo());
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to read export location." });
  }
});

app.post("/api/export/location", (req, res) => {
  try {
    const { exportDir, reset } = (req.body ?? {}) as { exportDir?: string; reset?: boolean };
    const info = setExportRoot(reset ? null : (exportDir ?? null));
    res.json(info);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Invalid export folder." });
  }
});

app.post("/api/export/browse-folder", async (_req, res) => {
  try {
    const picked = await pickNativeFolderDialog({
      initialDir: getExportRoot(),
      title: "Select export folder for MP4 videos",
    });
    if (!picked.cancelled && picked.path) {
      const info = setExportRoot(picked.path);
      res.json({
        cancelled: false,
        supported: picked.supported,
        ...info,
      });
      return;
    }
    res.json({
      cancelled: true,
      supported: picked.supported,
      error: picked.error,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to open folder picker." });
  }
});

app.post("/api/export/save-as", async (req, res) => {
  try {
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
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to open Save As dialog." });
  }
});

app.post("/api/export/check", (req, res) => {
  try {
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
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || "Failed to check export destination." });
  }
});

app.post("/api/export/reveal", (req, res) => {
  try {
    const { filePath } = (req.body ?? {}) as { filePath?: string };
    if (!filePath || typeof filePath !== "string") {
      res.status(400).json({ error: "Missing filePath." });
      return;
    }
    const revealed = revealFileInExplorer(filePath);
    res.json({ revealed });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to open file location." });
  }
});

app.post("/api/export", (req, res) => {
  try {
    const {
      audioAssetId,
      background,
      logo,
      style,
      visualizer,
      exportConfig,
      cues,
      destinationPath,
      exportDir,
    } = req.body as {
      audioAssetId: string;
      background: BackgroundConfig;
      logo: LogoConfig;
      style: LyricsStyleConfig;
      visualizer?: VisualizerConfig;
      exportConfig: ExportConfig;
      cues: LyricCue[];
      destinationPath?: string;
      exportDir?: string;
    };

    const audio = getAsset(audioAssetId);
    if (!audio || audio.kind !== "audio") {
      res.status(400).json({ error: "Audio file is missing. Please re-upload your audio." });
      return;
    }

    const backgroundImage =
      background?.mode === "image" && background?.imageVisible !== false
        ? getAsset(background.imageAssetId)
        : undefined;
    const logoImage = logo?.enabled ? getAsset(logo.assetId) : undefined;

    const resolvedTarget = resolveExportTargetPath({
      exportDir: exportDir || getExportRoot(),
      outputName: exportConfig?.outputName || "tayming-bai-video",
      explicitPath: destinationPath,
    });

    const job = startExportJob({
      audio,
      backgroundImage,
      logoImage,
      background,
      logo,
      style,
      visualizer,
      exportConfig,
      cues: Array.isArray(cues) ? cues : [],
      destinationPath: resolvedTarget.targetPath,
    });

    res.json({
      jobId: job.id,
      status: job.status,
      downloadName: job.downloadName,
      targetPath: resolvedTarget.targetPath,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || "Failed to start export." });
  }
});

app.get("/api/export/:jobId/status", (req, res) => {
  const job = getExportJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Export job not found." });
    return;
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

app.get("/api/export/:jobId/progress", (req, res) => {
  const job = getExportJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Export job not found." });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (payload: Record<string, unknown>) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send({
    status: job.status,
    progress: job.progress,
    message: job.message,
    savedPath: job.savedPath,
    error: job.error,
  });

  if (job.status !== "running") {
    res.end();
    return;
  }

  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(keepAlive);
      return;
    }
    res.write(": keepalive\n\n");
  }, 10_000);
  keepAlive.unref();

  const cleanup = () => {
    clearInterval(keepAlive);
    job.emitter.off("progress", onProgress);
  };

  const onProgress = (payload: Record<string, unknown>) => {
    send(payload);
    if (payload.status !== "running") {
      cleanup();
      if (!res.writableEnded && !res.destroyed) res.end();
    }
  };

  job.emitter.on("progress", onProgress);
  req.on("close", cleanup);
});

app.post("/api/export/:jobId/cancel", (req, res) => {
  const cancelled = cancelExportJob(req.params.jobId);
  res.json({ cancelled });
});

app.get("/api/export/:jobId/download", (req, res) => {
  const job = getExportJob(req.params.jobId);
  const fileToServe =
    job?.savedPath && existsSync(job.savedPath)
      ? job.savedPath
      : job?.outputPath && existsSync(job.outputPath)
        ? job.outputPath
        : null;

  if (!job || job.status !== "done" || !fileToServe) {
    res.status(404).json({ error: "Export file is not ready." });
    return;
  }

  const stat = statSync(fileToServe);
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Content-Length", stat.size);
  res.setHeader("Content-Disposition", `attachment; filename="${job.downloadName}"`);

  const stream = createReadStream(fileToServe);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to stream export file." });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  stream.on("close", () => {
    if (!job.savedPath) {
      setTimeout(() => cleanupJobDir(job.jobDir), 60_000).unref();
    }
  });
  stream.pipe(res);
});

// Serve built frontend in production mode (`npm run start`)
const clientDistDir = path.resolve(process.cwd(), "dist", "client");
if (existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDistDir, "index.html"));
  });
}

const server = app.listen(PORT, () => {
  console.log(`Tayming Bai server running at http://localhost:${PORT}`);
});
// Prevent Node's 5-minute default requestTimeout from dropping long FFmpeg SSE streams
server.requestTimeout = 0;
server.headersTimeout = 60_000;
server.keepAliveTimeout = 120_000;
