import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  LANGUAGE_OPTIONS,
  type AlignmentSpeed,
  type LyricCue,
  type LyricJobProgress,
} from "../../src/shared/types.js";
import { CancelledError, generateOrAlignLyrics } from "./geminiService.js";
import type { StoredAsset } from "./mediaStore.js";

export interface ActiveLyricJob {
  id: string;
  controller: AbortController;
  emitter: EventEmitter;
  state: LyricJobProgress;
}

const JOB_RETENTION_MS = 5 * 60_000;
const lyricJobs = new Map<string, ActiveLyricJob>();

export function resolveLanguageInfo(languageCode = "ceb", customLanguage = "") {
  const langOption = LANGUAGE_OPTIONS.find((l) => l.code === languageCode);
  const languageLabel =
    languageCode === "custom"
      ? String(customLanguage).trim() || "Auto-detect"
      : langOption?.label || String(customLanguage || languageCode || "Cebuano (Bisaya)");
  return { languageLabel, languageBcp47: langOption?.bcp47 };
}

export function resolveSpeed(value: unknown): AlignmentSpeed {
  if (value === "balanced" || value === "accurate") return value;
  return "fast";
}

export function startLyricJob(params: {
  asset: StoredAsset;
  mode: "generate" | "align" | "align-words";
  languageCode?: string;
  customLanguage?: string;
  model?: string;
  pastedLyrics?: string;
  existingCues?: LyricCue[];
  wordLevelTiming?: boolean;
  speed?: unknown;
  enableFallback?: boolean;
  apiKey?: string;
}): ActiveLyricJob {
  const { languageLabel, languageBcp47 } = resolveLanguageInfo(
    params.languageCode,
    params.customLanguage
  );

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
    asset: params.asset,
    languageLabel,
    languageBcp47,
    apiKey: params.apiKey,
    model: params.model,
    pastedLyrics: params.mode === "align" ? String(params.pastedLyrics ?? "") : undefined,
    existingCues: params.mode === "align-words" ? params.existingCues : undefined,
    wordLevelTiming: Boolean(params.wordLevelTiming || params.mode === "align-words"),
    speed: resolveSpeed(params.speed),
    enableFallback: params.enableFallback !== false,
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
        const message = err instanceof Error ? err.message : "Failed to process lyrics with Gemini.";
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
      setTimeout(() => lyricJobs.delete(jobId), JOB_RETENTION_MS).unref();
    });

  return job;
}

export function getLyricJob(jobId: string): ActiveLyricJob | undefined {
  return lyricJobs.get(jobId);
}

export function cancelLyricJob(jobId: string): boolean {
  const job = lyricJobs.get(jobId);
  if (!job || job.state.status !== "running") return false;
  job.controller.abort(new CancelledError());
  return true;
}
