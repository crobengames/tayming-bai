import { Router } from "express";
import { badRequest, notFound } from "../services/httpError.js";
import {
  cancelLyricJob,
  getLyricJob,
  startLyricJob,
} from "../services/lyricJobManager.js";
import { getAsset } from "../services/mediaStore.js";
import { streamJobProgress } from "./sse.js";

export function createLyricsRouter(): Router {
  const router = Router();

  router.post("/jobs", (req, res) => {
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
      throw badRequest("Please upload an audio file first.");
    }

    if (mode === "align" && (!pastedLyrics || !String(pastedLyrics).trim())) {
      throw badRequest("Please paste lyrics to align before running alignment.");
    }

    const apiKey =
      typeof req.headers["x-gemini-api-key"] === "string"
        ? req.headers["x-gemini-api-key"]
        : undefined;

    const job = startLyricJob({
      asset,
      mode: mode === "align" ? "align" : "generate",
      languageCode,
      customLanguage,
      model,
      pastedLyrics,
      speed,
      enableFallback,
      apiKey,
    });

    res.json({ jobId: job.id, status: "running" });
  });

  router.get("/jobs/:jobId/progress", (req, res) => {
    const job = getLyricJob(req.params.jobId);
    if (!job) {
      throw notFound("Lyric job not found.");
    }
    streamJobProgress({
      req,
      res,
      emitter: job.emitter,
      initialPayload: job.state,
    });
  });

  router.post("/jobs/:jobId/cancel", (req, res) => {
    const cancelled = cancelLyricJob(req.params.jobId);
    res.json({ cancelled });
  });

  return router;
}
