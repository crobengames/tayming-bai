import { GoogleGenAI } from "@google/genai";
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_MODEL_CHAIN,
  type AlignmentSpeed,
  type LyricCue,
  type LyricJobStage,
  type LyricWordTiming,
} from "../../src/shared/types.js";
import { sanitizeCues, stripSectionHeaders } from "../../src/shared/subtitles.js";
import type { StoredAsset } from "./mediaStore.js";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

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

export class CancelledError extends Error {
  constructor(message = "Lyric timing was cancelled.") {
    super(message);
    this.name = "CancelledError";
  }
}

export interface ProgressCallbackPayload {
  stage: LyricJobStage;
  progress: number;
  message: string;
  activeModel?: string;
  attemptIndex?: number;
  totalAttempts?: number;
  linesReceived?: number;
  totalLines?: number;
  fallbackNotice?: string;
}

export interface GeminiLyricRequest {
  asset: StoredAsset;
  languageLabel: string;
  languageBcp47?: string;
  apiKey?: string;
  model?: string;
  pastedLyrics?: string;
  existingCues?: LyricCue[];
  wordLevelTiming?: boolean;
  speed?: AlignmentSpeed;
  enableFallback?: boolean;
  signal?: AbortSignal;
  onProgress?: (update: ProgressCallbackPayload) => void;
}

export interface GeminiLyricResult {
  cues: LyricCue[];
  modelUsed: string;
  rawLineCount?: number;
}

export function buildModelFallbackChain(
  primaryModel: string | undefined,
  enableFallback: boolean,
  isAlignMode: boolean
): string[] {
  const requested = (primaryModel || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const effectivePrimary =
    isAlignMode && requested === "gemini-transcribe-1" ? DEFAULT_MODEL : requested;

  if (!enableFallback) {
    return [effectivePrimary];
  }

  const chain: string[] = [effectivePrimary];
  for (const fallback of FALLBACK_MODEL_CHAIN) {
    if (!chain.includes(fallback)) {
      chain.push(fallback);
    }
  }
  return chain;
}

export function resolveThinkingLevel(
  model: string,
  speed: AlignmentSpeed = "fast"
): "minimal" | "low" | "medium" | "high" {
  const isFlashLite = model.includes("flash-lite");
  if (speed === "accurate") return "high";
  if (speed === "balanced") return isFlashLite ? "low" : "medium";
  return isFlashLite ? "minimal" : "low";
}

export function resolveAttemptTimeoutMs(
  speed: AlignmentSpeed = "fast",
  wordLevelTiming = false
): number {
  if (wordLevelTiming) {
    return speed === "accurate" ? 150_000 : 90_000;
  }
  return speed === "accurate" ? 120_000 : 60_000;
}

const COMPLETED_CUE_RE = /"endSec"\s*:\s*-?\d/g;

export function countCompletedCueObjects(partialJson: string): number {
  const matches = partialJson.match(COMPLETED_CUE_RE);
  return matches ? matches.length : 0;
}

/**
 * Incremental O(N) cue counter that scans only newly appended text (with a small overlap window
 * so tokens split across chunk boundaries are never missed).
 */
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
      if (matchEndAbsolute > scannedUpTo) {
        totalCount++;
      }
    }
    scannedUpTo = fullText.length;
    return totalCount;
  };
}

function resolveApiKey(overrideKey?: string): string {
  const key = (overrideKey || process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    throw new Error(
      "Missing Gemini API key. Add GEMINI_API_KEY to your local .env file or enter it in the in-app Settings modal."
    );
  }
  return key;
}

function getGeminiUploadMime(mimeType: string): string {
  if (mimeType === "audio/mpeg") return "audio/mp3";
  if (mimeType === "audio/x-wav") return "audio/wav";
  if (mimeType === "audio/x-m4a") return "audio/mp4";
  return mimeType || "audio/mp3";
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  checkCancelled(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitForFileActive(
  ai: GoogleGenAI,
  fileName: string,
  signal?: AbortSignal
): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt++) {
    checkCancelled(signal);
    const info = await ai.files.get({ name: fileName });
    if (!info.state || info.state === "ACTIVE") return;
    if (info.state === "FAILED") {
      throw new Error("Gemini Files API failed to process the uploaded audio file.");
    }
    await sleepWithAbort(1200, signal);
  }
  throw new Error("Timed out waiting for Gemini Files API to process the audio file.");
}

export function parseCuesFromJsonText(text: string, durationSec?: number): LyricCue[] {
  const trimmed = text.trim();
  const jsonText = trimmed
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
        if (parsedWords.length > 0) {
          words = parsedWords;
        }
      }

      return { startSec, endSec, text: lineText, ...(words ? { words } : {}) };
    })
    .filter((c) => c.text.length > 0 && Number.isFinite(c.startSec) && Number.isFinite(c.endSec));

  return sanitizeCues(mapped, durationSec);
}

function parseOffsetSeconds(offset?: string): number | null {
  if (!offset) return null;
  const cleaned = offset.trim().replace(/s$/i, "");
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : null;
}

interface WordLike {
  text: string;
  startSec: number;
  endSec: number;
}

export function groupWordsIntoCues(words: WordLike[], maxDurationSec?: number): LyricCue[] {
  if (words.length === 0) return [];
  const cues: Array<{
    startSec: number;
    endSec: number;
    text: string;
    words?: LyricWordTiming[];
  }> = [];
  let current: WordLike[] = [];

  const flush = () => {
    if (current.length === 0) return;
    const text = current
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+([,.;!?])/g, "$1")
      .trim();
    if (text) {
      cues.push({
        startSec: current[0].startSec,
        endSec: Math.max(current[0].startSec + 0.3, current[current.length - 1].endSec),
        text,
        words: current.map((w) => ({
          text: w.text,
          startSec: w.startSec,
          endSec: Math.max(w.startSec + 0.03, w.endSec),
        })),
      });
    }
    current = [];
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const gap = word.startSec - prev.endSec;
      const charCount = current.map((w) => w.text).join(" ").length + 1 + word.text.length;
      const lineDuration = word.endSec - current[0].startSec;
      const endsSentence = /[.!?]$/.test(prev.text);

      if (
        gap >= 0.7 ||
        charCount > 48 ||
        lineDuration >= 5.5 ||
        (endsSentence && current.length >= 3)
      ) {
        flush();
      }
    }
    current.push(word);
  }
  flush();

  return sanitizeCues(cues, maxDurationSec);
}

interface TranscribeInteractionResponse {
  steps?: Array<{
    type?: string;
    content?: Array<{ annotations?: Array<Record<string, unknown>> }>;
  }>;
}

interface StreamDeltaEvent {
  event_type?: string;
  delta?: { type?: string; text?: string };
}

function extractStreamDeltaText(event: unknown): string | null {
  const e = event as StreamDeltaEvent;
  if (e?.event_type === "step.delta" && e.delta?.type === "text" && e.delta.text) {
    return e.delta.text;
  }
  return null;
}

async function transcribeWithDedicatedModel(
  apiKey: string,
  uploadedUri: string,
  uploadMime: string,
  languageBcp47: string | undefined,
  durationSec: number | undefined,
  signal: AbortSignal
): Promise<LyricCue[]> {
  const aiBeta = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta" },
  });

  const transcriptionConfig: Record<string, unknown> = {
    mode: {
      type: "verbatim",
      timestamp_granularities: ["word"],
    },
  };
  if (languageBcp47) {
    transcriptionConfig.language_codes = [languageBcp47];
  }

  const interaction = (await aiBeta.interactions.create(
    {
      model: "gemini-transcribe-1",
      input: [
        {
          type: "audio",
          uri: uploadedUri,
          mime_type: uploadMime,
        } as never,
      ],
      generation_config: {
        transcription_config: transcriptionConfig,
      } as never,
    },
    { signal }
  )) as unknown as TranscribeInteractionResponse;

  const words: WordLike[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const content of step.content ?? []) {
      for (const ann of content.annotations ?? []) {
        if (ann.type !== "word_info") continue;
        const startSec = parseOffsetSeconds(ann.start_offset as string | undefined);
        const endSec = parseOffsetSeconds(ann.end_offset as string | undefined);
        const text = String(ann.text ?? "").trim();
        if (text && startSec !== null && endSec !== null) {
          words.push({ text, startSec, endSec });
        }
      }
    }
  }

  if (words.length > 0) {
    return groupWordsIntoCues(words, durationSec);
  }

  throw new Error("gemini-transcribe-1 did not return word timestamps for this audio.");
}

function summarizeError(err: unknown, timedOut: boolean, timeoutMs: number): string {
  if (timedOut) {
    return `timed out after ${Math.round(timeoutMs / 1000)}s`;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("429") || /quota|rate.?limit/i.test(msg)) return "rate-limited (429)";
  if (msg.includes("503") || /overloaded|unavailable/i.test(msg)) return "temporarily overloaded (503)";
  if (msg.includes("404")) return "model unavailable (404)";
  return msg.length > 90 ? `${msg.slice(0, 87)}...` : msg;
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
        "Task: Listen carefully to the entire audio track and produce accurate per-word karaoke timestamps for EVERY line below, using the existing line time windows as a guide (and refining line startSec/endSec slightly if needed to match the true vocal rhythm).",
        "",
        "Critical rules:",
        "- Preserve the exact wording, spelling, and line order of all provided lines (do NOT rewrite or translate).",
        "- For EVERY line, return every word in order in `words: [{ t, s, e }]` with decimal seconds reflecting true sung rhythm (held notes get longer duration, quick pickups get shorter duration).",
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

async function streamInteractionAttempt(params: {
  ai: GoogleGenAI;
  model: string;
  prompt: string;
  wordLevelTiming: boolean;
  uploadedUri: string;
  mimeType: string;
  speed: AlignmentSpeed;
  durationSec?: number;
  rawLineCount?: number;
  attemptIndex: number;
  totalAttempts: number;
  fallbackNotice?: string;
  userSignal?: AbortSignal;
  attemptSignal: AbortSignal;
  onProgress?: (update: ProgressCallbackPayload) => void;
}): Promise<LyricCue[]> {
  const {
    ai,
    model,
    prompt,
    wordLevelTiming,
    uploadedUri,
    mimeType,
    speed,
    durationSec,
    rawLineCount,
    attemptIndex,
    totalAttempts,
    fallbackNotice,
    userSignal,
    attemptSignal,
    onProgress,
  } = params;

  const thinkingLevel = resolveThinkingLevel(model, speed);
  const stream = await ai.interactions.create(
    {
      model,
      input: [
        { type: "text", text: prompt },
        {
          type: "audio",
          uri: uploadedUri,
          mime_type: mimeType,
        },
      ],
      generation_config: {
        thinking_level: thinkingLevel,
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: wordLevelTiming ? CUES_WITH_WORDS_JSON_SCHEMA : CUES_JSON_SCHEMA,
      },
      stream: true,
    },
    { signal: attemptSignal }
  );

  let fullText = "";
  let lastReportedLines = -1;
  let sawOutput = false;
  const countLines = createIncrementalCueCounter();

  for await (const event of stream) {
    checkCancelled(userSignal);
    const deltaText = extractStreamDeltaText(event);
    if (!deltaText) continue;

    fullText += deltaText;
    const linesReceived = countLines(fullText);

    if (!sawOutput || linesReceived !== lastReportedLines) {
      sawOutput = true;
      lastReportedLines = linesReceived;

      const pct =
        rawLineCount && rawLineCount > 0
          ? Math.min(95, 22 + Math.round((linesReceived / rawLineCount) * 73))
          : Math.min(92, 22 + Math.round((1 - Math.exp(-linesReceived / 18)) * 70));

      const statusMsg =
        rawLineCount && rawLineCount > 0
          ? `Syncing lines: ${Math.min(linesReceived, rawLineCount)} / ${rawLineCount}`
          : linesReceived > 0
            ? `Transcribing lines: ${linesReceived} synced...`
            : `Receiving timed cues from ${model}...`;

      onProgress?.({
        stage: "streaming",
        progress: pct,
        message: statusMsg,
        activeModel: model,
        attemptIndex,
        totalAttempts,
        linesReceived,
        totalLines: rawLineCount,
        fallbackNotice,
      });
    }
  }

  if (!fullText.trim()) {
    throw new Error(`${model} returned an empty response.`);
  }

  const cues = parseCuesFromJsonText(fullText, durationSec);
  if (cues.length === 0) {
    throw new Error(`No timed lyric cues could be parsed from ${model}.`);
  }

  return cues;
}

export async function generateOrAlignLyrics(req: GeminiLyricRequest): Promise<GeminiLyricResult> {
  const apiKey = resolveApiKey(req.apiKey);
  const speed: AlignmentSpeed = req.speed || "fast";
  const enableFallback = req.enableFallback !== false;
  const hasExistingCues = Boolean(req.existingCues && req.existingCues.length > 0);
  const isAlignMode =
    hasExistingCues || Boolean(req.pastedLyrics && req.pastedLyrics.trim().length > 0);
  const wordLevelTiming = Boolean(req.wordLevelTiming || hasExistingCues);
  const durationSec = req.asset.durationSec;

  const modelChain = buildModelFallbackChain(req.model, enableFallback, isAlignMode);
  const timeoutMs = resolveAttemptTimeoutMs(speed, wordLevelTiming);
  const { prompt, rawLineCount } = buildLyricPrompt({
    languageLabel: req.languageLabel,
    durationSec,
    pastedLyrics: req.pastedLyrics,
    existingCues: req.existingCues,
    isAlignMode,
    wordLevelTiming,
  });

  checkCancelled(req.signal);

  const ai = new GoogleGenAI({ apiKey });
  const uploadMime = getGeminiUploadMime(req.asset.mimeType);

  req.onProgress?.({
    stage: "uploading",
    progress: 8,
    message: "Uploading audio to Gemini...",
    activeModel: modelChain[0],
    attemptIndex: 1,
    totalAttempts: modelChain.length,
    totalLines: rawLineCount,
  });

  const uploaded = await ai.files.upload({
    file: req.asset.filePath,
    config: { mimeType: uploadMime },
  });

  try {
    if (!uploaded.uri || !uploaded.name) {
      throw new Error("Gemini Files API upload succeeded without returning a file URI.");
    }

    req.onProgress?.({
      stage: "uploading",
      progress: 14,
      message: "Preparing uploaded audio...",
      activeModel: modelChain[0],
      attemptIndex: 1,
      totalAttempts: modelChain.length,
      totalLines: rawLineCount,
    });

    await waitForFileActive(ai, uploaded.name, req.signal);

    const attemptErrors: string[] = [];
    let lastFallbackNotice: string | undefined;

    for (let i = 0; i < modelChain.length; i++) {
      checkCancelled(req.signal);

      const currentModel = modelChain[i];
      const attemptIndex = i + 1;
      const attemptController = new AbortController();
      let timedOut = false;

      const onUserAbort = () => attemptController.abort(new CancelledError());
      req.signal?.addEventListener("abort", onUserAbort, { once: true });

      const timer = setTimeout(() => {
        timedOut = true;
        attemptController.abort(new Error(`Timeout after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);

      req.onProgress?.({
        stage: "analyzing",
        progress: 18,
        message: `Listening with ${currentModel}...`,
        activeModel: currentModel,
        attemptIndex,
        totalAttempts: modelChain.length,
        linesReceived: 0,
        totalLines: rawLineCount,
        fallbackNotice: lastFallbackNotice,
      });

      try {
        const effectiveMime = uploaded.mimeType || uploadMime;
        const cues =
          currentModel === "gemini-transcribe-1" && !isAlignMode
            ? await transcribeWithDedicatedModel(
                apiKey,
                uploaded.uri,
                effectiveMime,
                req.languageBcp47,
                durationSec,
                attemptController.signal
              )
            : await streamInteractionAttempt({
                ai,
                model: currentModel,
                prompt,
                wordLevelTiming,
                uploadedUri: uploaded.uri,
                mimeType: effectiveMime,
                speed,
                durationSec,
                rawLineCount,
                attemptIndex,
                totalAttempts: modelChain.length,
                fallbackNotice: lastFallbackNotice,
                userSignal: req.signal,
                attemptSignal: attemptController.signal,
                onProgress: req.onProgress,
              });

        return { cues, modelUsed: currentModel, rawLineCount };
      } catch (err) {
        if (req.signal?.aborted) {
          throw new CancelledError();
        }

        const summary = summarizeError(err, timedOut, timeoutMs);
        attemptErrors.push(`${currentModel}: ${summary}`);

        const nextModel = modelChain[i + 1];
        if (nextModel) {
          lastFallbackNotice = `${currentModel} ${summary} — switching to ${nextModel} (${attemptIndex + 1}/${modelChain.length})`;
          req.onProgress?.({
            stage: "fallback",
            progress: 16,
            message: lastFallbackNotice,
            activeModel: nextModel,
            attemptIndex: attemptIndex + 1,
            totalAttempts: modelChain.length,
            linesReceived: 0,
            totalLines: rawLineCount,
            fallbackNotice: lastFallbackNotice,
          });
          continue;
        }
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener("abort", onUserAbort);
      }
    }

    throw new Error(`All Gemini models failed: ${attemptErrors.join(" | ")}`);
  } finally {
    if (uploaded.name) {
      await ai.files.delete({ name: uploaded.name }).catch(() => {
        // Ignore deletion errors so original error/result is preserved
      });
    }
  }
}
