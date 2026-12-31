import { GoogleGenAI } from "@google/genai";
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_MODEL_CHAIN,
  LANGUAGE_OPTIONS,
  type AlignmentSpeed,
  type LyricCue,
  type LyricJobProgress,
  type LyricWordTiming,
} from "../shared/types";
import { sanitizeCues, stripSectionHeaders } from "../shared/subtitles";
import type { SseSubscription } from "../api/client";
import type { StartLyricsJobPayload } from "../api/lyricsApi";
import { getBrowserMediaRecord } from "./browserMediaStore";

const INLINE_AUDIO_LIMIT_BYTES = 18 * 1024 * 1024; // 18 MB inline base64 threshold

const CUES_JSON_SCHEMA = {
  type: "object",
  properties: {
    cues: {
      type: "array",
      description: "Ordered list of timed lyric or subtitle lines matching the audio.",
      items: {
        type: "object",
        properties: {
          startSec: {
            type: "number",
            description: "Exact start time in seconds when the singer or speaker begins this line.",
          },
          endSec: {
            type: "number",
            description: "Exact end time in seconds when the singer or speaker finishes this line.",
          },
          text: {
            type: "string",
            description: "The lyric or subtitle line text.",
          },
        },
        required: ["startSec", "endSec", "text"],
      },
    },
  },
  required: ["cues"],
};

const CUES_WITH_WORDS_JSON_SCHEMA = {
  type: "object",
  properties: {
    cues: {
      type: "array",
      description:
        "Ordered list of timed lyric lines with per-word timestamps using compact keys {t, s, e}.",
      items: {
        type: "object",
        properties: {
          startSec: {
            type: "number",
            description: "Exact start time in seconds when the singer begins this line.",
          },
          endSec: {
            type: "number",
            description: "Exact end time in seconds when the singer finishes this line.",
          },
          text: {
            type: "string",
            description: "The full lyric line text.",
          },
          words: {
            type: "array",
            description: "Ordered word timestamps for every word in this line.",
            items: {
              type: "object",
              properties: {
                t: { type: "string", description: "Exact word text." },
                s: { type: "number", description: "Word start time in seconds." },
                e: { type: "number", description: "Word end time in seconds." },
              },
              required: ["t", "s", "e"],
            },
          },
        },
        required: ["startSec", "endSec", "text", "words"],
      },
    },
  },
  required: ["cues"],
};

interface BrowserLyricJob {
  id: string;
  controller: AbortController;
  latest: LyricJobProgress;
  listeners: Set<(payload: LyricJobProgress) => void>;
}

const activeJobs = new Map<string, BrowserLyricJob>();

function normalizeUploadMime(mimeType: string): string {
  if (mimeType === "audio/mpeg") return "audio/mp3";
  if (mimeType === "audio/x-wav") return "audio/wav";
  if (mimeType === "audio/x-m4a") return "audio/mp4";
  return mimeType || "audio/mp3";
}

function buildFallbackChain(
  primaryModel: string | undefined,
  enableFallback: boolean,
  isAlignMode: boolean
): string[] {
  const requested = (primaryModel || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const effectivePrimary =
    isAlignMode && requested === "gemini-transcribe-1" ? DEFAULT_GEMINI_MODEL : requested;
  if (!enableFallback) return [effectivePrimary];
  const chain: string[] = [effectivePrimary];
  for (const fallback of FALLBACK_MODEL_CHAIN) {
    if (!chain.includes(fallback)) chain.push(fallback);
  }
  return chain;
}

function resolveThinkingLevel(
  model: string,
  speed: AlignmentSpeed = "fast"
): "minimal" | "low" | "medium" | "high" {
  const isFlashLite = model.includes("flash-lite");
  if (speed === "accurate") return "high";
  if (speed === "balanced") return isFlashLite ? "low" : "medium";
  return isFlashLite ? "minimal" : "low";
}

function resolveLanguage(code: string, customLanguage: string): { label: string; bcp47?: string } {
  if (code === "custom") {
    return { label: customLanguage.trim() || "Auto-detect" };
  }
  const found = LANGUAGE_OPTIONS.find((opt) => opt.code === code);
  return { label: found?.label || "Cebuano (Bisaya)", bcp47: found?.bcp47 };
}

function buildLyricPrompt(params: {
  languageLabel: string;
  durationSec?: number;
  pastedLyrics?: string;
  existingCues?: LyricCue[];
  isAlignMode: boolean;
  wordLevelTiming: boolean;
}): { prompt: string; rawLineCount?: number } {
  const {
    languageLabel,
    durationSec,
    pastedLyrics,
    existingCues,
    isAlignMode,
    wordLevelTiming,
  } = params;
  const durationNote = durationSec
    ? `Total audio duration is EXACTLY ${durationSec.toFixed(2)} seconds (${Math.floor(durationSec / 60)}m ${(durationSec % 60).toFixed(1)}s). Every timestamp must be between 0 and ${durationSec.toFixed(2)}.`
    : "Keep all timestamps accurate relative to the start of the audio file.";
  const langInstruction =
    languageLabel && languageLabel !== "Auto-detect"
      ? `The primary language of the audio is ${languageLabel}.`
      : "Detect the language(s) spoken or sung automatically.";

  const wordRules = wordLevelTiming
    ? [
        '- For EVERY cue, also populate "words": [{ "t": string, "s": number, "e": number }] with exact per-word start (`s`) and end (`e`) seconds matching when each word is sung.',
        "- Keep every word inside [startSec, endSec], strictly monotonic (s < e), matching the exact wording of `text`.",
      ]
    : [];

  const schemaNote = wordLevelTiming
    ? '- Return valid JSON matching the required schema: { "cues": [{ "startSec": number, "endSec": number, "text": string, "words": [{ "t": string, "s": number, "e": number }] }] }.'
    : '- Return valid JSON matching the required schema: { "cues": [{ "startSec": number, "endSec": number, "text": string }] }.';

  if (existingCues && existingCues.length > 0) {
    const numbered = existingCues
      .map(
        (c, i) =>
          `${i + 1}. [${c.startSec.toFixed(2)}s -> ${c.endSec.toFixed(2)}s] ${c.text.replace(/\s*\n+\s*/g, " ")}`
      )
      .join("\n");
    return {
      rawLineCount: existingCues.length,
      prompt: [
        "You are an expert karaoke word-level audio-to-lyric forced aligner.",
        langInstruction,
        durationNote,
        "",
        "Task: Listen carefully to the entire audio track and produce accurate per-word karaoke timestamps for EVERY line below, using the existing line time windows as a guide.",
        "",
        "Critical rules:",
        "- Preserve the exact wording, spelling, and line order of all provided lines (do NOT rewrite or translate).",
        "- For EVERY line, return every word in order in `words: [{ t, s, e }]` with decimal seconds reflecting true sung rhythm.",
        "- Strictly monotonic timestamps with startSec <= first word s and last word e <= endSec.",
        schemaNote,
        "",
        `Lines to word-sync (${existingCues.length} total):`,
        numbered,
      ].join("\n"),
    };
  }

  if (isAlignMode && pastedLyrics) {
    const lines = stripSectionHeaders(pastedLyrics);
    if (lines.length === 0) {
      throw new Error(
        "No lyric lines found after stripping section headers like [Verse] and [Chorus]."
      );
    }
    const numberedLines = lines.map((line, i) => `${i + 1}. ${line}`).join("\n");
    return {
      rawLineCount: lines.length,
      prompt: [
        "You are an expert audio-to-lyric forced aligner.",
        langInstruction,
        durationNote,
        "",
        "Task: Listen carefully to the entire audio track and align EVERY SINGLE lyric line below to the exact timestamp (in seconds) when the singer or speaker starts and finishes singing/speaking that line.",
        "",
        "Critical rules:",
        "- Preserve the exact wording and spelling of each provided line (do NOT rewrite or translate).",
        "- Output all lines in exact order, accounting for instrumental intros, pauses, choruses, bridges, and outros.",
        "- Do NOT start line 1 at 0.0 unless singing/speaking genuinely starts at 0.0. Detect the true vocal entry time.",
        "- Return decimal seconds (e.g. 14.35, 18.90), strictly monotonic with startSec < endSec.",
        ...wordRules,
        schemaNote,
        "",
        `Lines to align (${lines.length} total):`,
        numberedLines,
      ].join("\n"),
    };
  }

  return {
    prompt: [
      "You are an expert song lyric and subtitle transcriber.",
      langInstruction,
      durationNote,
      "",
      "Task: Listen carefully to the entire audio track and transcribe every sung or spoken phrase into clean, readable subtitle/lyric lines with exact startSec and endSec timestamps in seconds.",
      "",
      "Critical rules:",
      "- Transcribe in the original spoken/sung language accurately (never translate).",
      "- Do NOT include section labels like [Verse], [Chorus], (music), or [Instrumental] as cues.",
      "- Detect the true vocal entry time for each line; do not invent lyrics during instrumental sections.",
      "- Keep each line concise (roughly 3–12 words) so it displays cleanly as a video subtitle.",
      "- Use decimal seconds (e.g. 12.40, 16.85), strictly monotonic with startSec < endSec.",
      ...wordRules,
      schemaNote,
    ].join("\n"),
  };
}

function parseCuesFromJsonText(text: string, durationSec?: number): LyricCue[] {
  const jsonText = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(jsonText);
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.cues)
      ? parsed.cues
      : [];
  const mapped = rawList
    .map((item) => {
      const obj = item as Record<string, unknown>;
      const startSec = Number(obj?.startSec ?? obj?.start ?? 0);
      const endSec = Number(obj?.endSec ?? obj?.end ?? startSec + 2);
      const lineText = String(obj?.text ?? obj?.line ?? "").trim();

      let words: LyricWordTiming[] | undefined;
      if (Array.isArray(obj?.words) && obj.words.length > 0) {
        const parsedWords: LyricWordTiming[] = [];
        for (const rw of obj.words) {
          const wObj = rw as Record<string, unknown>;
          const wText = String(wObj?.t ?? wObj?.text ?? "").trim();
          const wStart = Number(wObj?.s ?? wObj?.startSec ?? wObj?.start);
          const wEnd = Number(wObj?.e ?? wObj?.endSec ?? wObj?.end);
          if (wText && Number.isFinite(wStart) && Number.isFinite(wEnd)) {
            parsedWords.push({ text: wText, startSec: wStart, endSec: wEnd });
          }
        }
        if (parsedWords.length > 0) words = parsedWords;
      }

      return { startSec, endSec, text: lineText, ...(words ? { words } : {}) };
    })
    .filter((c) => c.text.length > 0 && Number.isFinite(c.startSec) && Number.isFinite(c.endSec));
  return sanitizeCues(mapped, durationSec);
}

const COMPLETED_CUE_RE = /"endSec"\s*:\s*-?\d/g;

function createIncrementalCueCounter() {
  const OVERLAP = 20;
  let scannedUpTo = 0;
  let totalCount = 0;
  return (fullText: string): number => {
    const startIdx = Math.max(0, scannedUpTo - OVERLAP);
    const slice = fullText.slice(startIdx);
    COMPLETED_CUE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = COMPLETED_CUE_RE.exec(slice)) !== null) {
      const matchEndAbsolute = startIdx + match.index + match[0].length;
      if (matchEndAbsolute > scannedUpTo) totalCount++;
    }
    scannedUpTo = fullText.length;
    return totalCount;
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to encode audio."));
    reader.readAsDataURL(blob);
  });
}

function emitJob(job: BrowserLyricJob, next: LyricJobProgress): void {
  job.latest = next;
  for (const listener of job.listeners) {
    listener(next);
  }
}

async function runBrowserGeminiJob(
  job: BrowserLyricJob,
  payload: StartLyricsJobPayload,
  apiKey: string
): Promise<void> {
  const signal = job.controller.signal;
  const record = await getBrowserMediaRecord(payload.audioAssetId);
  if (!record) {
    emitJob(job, {
      jobId: job.id,
      status: "error",
      stage: "error",
      progress: 0,
      message: "Audio file not found in browser memory. Please reload the audio track.",
      error: "Audio file not found in browser memory.",
    });
    return;
  }

  const ai = new GoogleGenAI({ apiKey });
  const mimeType = normalizeUploadMime(record.asset.mimeType);
  const { label: languageLabel } = resolveLanguage(payload.languageCode, payload.customLanguage);
  const isAlignMode = payload.mode === "align" || payload.mode === "align-words";
  const wordLevelTiming = Boolean(payload.wordLevelTiming || payload.mode === "align-words");

  let uploadedFileName: string | null = null;
  let audioInputBlock: Record<string, unknown>;

  try {
    const { prompt, rawLineCount } = buildLyricPrompt({
      languageLabel,
      durationSec: record.asset.durationSec,
      pastedLyrics: payload.pastedLyrics,
      existingCues: payload.mode === "align-words" ? payload.existingCues : undefined,
      isAlignMode,
      wordLevelTiming,
    });

    if (record.blob.size <= INLINE_AUDIO_LIMIT_BYTES) {
      emitJob(job, {
        jobId: job.id,
        status: "running",
        stage: "uploading",
        progress: 12,
        message: "Preparing audio for Gemini API...",
        activeModel: payload.model,
      });
      const base64 = await blobToBase64(record.blob);
      audioInputBlock = {
        type: "audio",
        data: base64,
        mime_type: mimeType,
      };
    } else {
      emitJob(job, {
        jobId: job.id,
        status: "running",
        stage: "uploading",
        progress: 10,
        message: "Uploading large audio to Gemini Files API...",
        activeModel: payload.model,
      });
      const uploaded = await ai.files.upload({
        file: record.blob,
        config: { mimeType },
      });
      uploadedFileName = uploaded.name ?? null;
      if (!uploaded.uri) {
        throw new Error("Gemini Files API did not return a file URI.");
      }
      audioInputBlock = {
        type: "audio",
        uri: uploaded.uri,
        mime_type: mimeType,
      };
    }

    if (signal.aborted) {
      emitJob(job, {
        jobId: job.id,
        status: "cancelled",
        stage: "cancelled",
        progress: 0,
        message: "Lyric timing cancelled.",
      });
      return;
    }

    const models = buildFallbackChain(payload.model, payload.enableFallback, isAlignMode);
    let lastError = "Gemini lyric timing failed.";
    let fallbackNotice: string | undefined;

    for (let idx = 0; idx < models.length; idx++) {
      if (signal.aborted) break;
      const model = models[idx];
      if (model === "gemini-transcribe-1" && !uploadedFileName) {
        // Dedicated transcription model expects uploaded URI; skip cleanly to next multimodal model
        continue;
      }

      emitJob(job, {
        jobId: job.id,
        status: "running",
        stage: "analyzing",
        progress: 18,
        message: `Listening with ${model}...`,
        activeModel: model,
        attemptIndex: idx + 1,
        totalAttempts: models.length,
        fallbackNotice,
      });

      const attemptController = new AbortController();
      const timeoutMs = wordLevelTiming
        ? payload.speed === "accurate"
          ? 150_000
          : 90_000
        : payload.speed === "accurate"
          ? 120_000
          : 60_000;
      const onParentAbort = () => attemptController.abort();
      signal.addEventListener("abort", onParentAbort, { once: true });
      const timer = window.setTimeout(() => attemptController.abort(), timeoutMs);

      try {
        const stream = await ai.interactions.create(
          {
            model,
            input: [
              { type: "text", text: prompt },
              audioInputBlock as never,
            ],
            generation_config: {
              thinking_level: resolveThinkingLevel(model, payload.speed),
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: wordLevelTiming ? CUES_WITH_WORDS_JSON_SCHEMA : CUES_JSON_SCHEMA,
            },
            stream: true,
          },
          { signal: attemptController.signal }
        );

        let fullText = "";
        let lastReported = -1;
        const countLines = createIncrementalCueCounter();

        for await (const event of stream) {
          if (signal.aborted) break;
          const e = event as { event_type?: string; delta?: { type?: string; text?: string } };
          if (e?.event_type !== "step.delta" || e.delta?.type !== "text" || !e.delta.text) {
            continue;
          }
          fullText += e.delta.text;
          const linesReceived = countLines(fullText);
          if (linesReceived !== lastReported) {
            lastReported = linesReceived;
            const pct =
              rawLineCount && rawLineCount > 0
                ? Math.min(95, 22 + Math.round((linesReceived / rawLineCount) * 73))
                : Math.min(92, 22 + Math.round((1 - Math.exp(-linesReceived / 18)) * 70));
            emitJob(job, {
              jobId: job.id,
              status: "running",
              stage: "streaming",
              progress: pct,
              message:
                rawLineCount && rawLineCount > 0
                  ? `Syncing lines: ${Math.min(linesReceived, rawLineCount)} / ${rawLineCount}`
                  : linesReceived > 0
                    ? `Transcribing lines: ${linesReceived} synced...`
                    : `Receiving timed cues from ${model}...`,
              activeModel: model,
              attemptIndex: idx + 1,
              totalAttempts: models.length,
              linesReceived,
              totalLines: rawLineCount,
              fallbackNotice,
            });
          }
        }

        if (signal.aborted) {
          emitJob(job, {
            jobId: job.id,
            status: "cancelled",
            stage: "cancelled",
            progress: 0,
            message: "Lyric timing cancelled.",
          });
          return;
        }

        const cues = parseCuesFromJsonText(fullText, record.asset.durationSec);
        if (cues.length === 0) {
          throw new Error(`No timed lyric cues could be parsed from ${model}.`);
        }

        emitJob(job, {
          jobId: job.id,
          status: "done",
          stage: "done",
          progress: 100,
          message: `Synced ${cues.length} lines with ${model}.`,
          activeModel: model,
          modelUsed: model,
          cues,
          fallbackNotice,
        });
        return;
      } catch (err) {
        if (signal.aborted) {
          emitJob(job, {
            jobId: job.id,
            status: "cancelled",
            stage: "cancelled",
            progress: 0,
            message: "Lyric timing cancelled.",
          });
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        lastError = `${model}: ${msg}`;
        if (idx < models.length - 1) {
          fallbackNotice = `${model} failed (${msg.slice(0, 80)}); trying ${models[idx + 1]}...`;
        }
      } finally {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", onParentAbort);
      }
    }

    emitJob(job, {
      jobId: job.id,
      status: "error",
      stage: "error",
      progress: 0,
      message: lastError,
      error: lastError,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini lyric timing failed.";
    emitJob(job, {
      jobId: job.id,
      status: "error",
      stage: "error",
      progress: 0,
      message: msg,
      error: msg,
    });
  } finally {
    // Mandatory Gemini Files API cleanup
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

export async function startBrowserLyricsJob(
  payload: StartLyricsJobPayload,
  apiKey?: string
): Promise<{ jobId: string; status: string }> {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    throw new Error(
      "Add your free Gemini API key in Settings to use AI lyrics generation & alignment (or import an .SRT / .LRC file with no key needed)."
    );
  }

  const jobId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `lyric_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const job: BrowserLyricJob = {
    id: jobId,
    controller: new AbortController(),
    latest: {
      jobId,
      status: "running",
      stage: "uploading",
      progress: 5,
      message: "Starting browser Gemini lyric job...",
      activeModel: payload.model,
    },
    listeners: new Set(),
  };

  activeJobs.set(jobId, job);
  void runBrowserGeminiJob(job, payload, trimmedKey);
  return { jobId, status: "running" };
}

export function subscribeBrowserLyricsJob(
  jobId: string,
  handlers: {
    onMessage: (payload: LyricJobProgress) => void;
    onError: () => void;
  }
): SseSubscription {
  const job = activeJobs.get(jobId);
  if (!job) {
    window.setTimeout(() => handlers.onError(), 0);
    return { close: () => {} };
  }

  const listener = (payload: LyricJobProgress) => {
    handlers.onMessage(payload);
    if (payload.status !== "running") {
      job.listeners.delete(listener);
    }
  };
  job.listeners.add(listener);
  window.setTimeout(() => {
    if (job.listeners.has(listener) || job.latest.status !== "running") {
      handlers.onMessage(job.latest);
    }
  }, 0);

  return {
    close: () => {
      job.listeners.delete(listener);
    },
  };
}

export async function cancelBrowserLyricsJob(jobId: string): Promise<{ cancelled: boolean }> {
  const job = activeJobs.get(jobId);
  if (!job) return { cancelled: false };
  job.controller.abort();
  return { cancelled: true };
}
