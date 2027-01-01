import { unlink } from "node:fs/promises";
import { Router } from "express";
import multer from "multer";
import { sanitizeFileExtension } from "../services/fsAtomic.js";
import { badRequest, notFound } from "../services/httpError.js";
import {
  deleteAsset,
  getAsset,
  getMediaDir,
  registerUploadedAsset,
  streamAssetWithRanges,
  toPublicAsset,
} from "../services/mediaStore.js";
import { serializeVisualizerTrack } from "../../src/shared/visualizerEngine.js";
import { getOrExtractVisualizerTrack } from "../services/visualizerService.js";
import {
  clampWaveformBucketCount,
  getOrExtractWaveformPeaks,
} from "../services/waveformService.js";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getMediaDir()),
  filename: (_req, file, cb) => {
    const safeExt = sanitizeFileExtension(file.originalname);
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 10)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
});

export function createMediaRouter(): Router {
  const router = Router();

  router.post("/upload", upload.single("file"), async (req, res) => {
    if (!req.file) {
      throw badRequest("No file uploaded.");
    }
    const kindParam = String(req.body?.kind || "audio");
    const kind: "audio" | "image" | "logo" | "char-bg" =
      kindParam === "image" || kindParam === "logo" || kindParam === "char-bg"
        ? kindParam
        : "audio";

    try {
      const stored = await registerUploadedAsset(req.file, kind);
      res.json(toPublicAsset(stored));
    } catch (err) {
      // Clean up orphaned multer file on registration error
      await unlink(req.file.path).catch(() => {});
      throw err;
    }
  });

  router.get("/:id/meta", (req, res) => {
    const asset = getAsset(req.params.id);
    if (!asset) {
      throw notFound("Media asset not found.");
    }
    res.json(toPublicAsset(asset));
  });

  router.get("/:id/waveform", async (req, res) => {
    const asset = getAsset(req.params.id);
    if (!asset || asset.kind !== "audio") {
      throw notFound("Audio asset not found.");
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
        error: err instanceof Error ? err.message : "Failed to extract audio waveform.",
      });
    }
  });

  router.get("/:id/visualizer", async (req, res) => {
    const asset = getAsset(req.params.id);
    if (!asset || asset.kind !== "audio") {
      throw notFound("Audio asset not found.");
    }
    try {
      const track = await getOrExtractVisualizerTrack(asset.id, asset.filePath);
      const encoded = serializeVisualizerTrack(track);
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.send(Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength));
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : "Failed to analyze audio for visualizer.",
      });
    }
  });

  router.get("/:id", (req, res) => {
    const asset = getAsset(req.params.id);
    if (!asset) {
      throw notFound("Media asset not found.");
    }
    streamAssetWithRanges(asset, req, res);
  });

  router.delete("/:id", (req, res) => {
    const deleted = deleteAsset(req.params.id);
    res.json({ deleted });
  });

  return router;
}
