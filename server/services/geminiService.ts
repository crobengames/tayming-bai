import { GoogleGenAI } from "@google/genai";
import type { LyricCue } from "../../src/shared/types.js";
import { sanitizeCues, stripSectionHeaders } from "../../src/shared/subtitles.js";
import type { StoredAsset } from "./mediaStore.js";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-helium";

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

export interface GeminiLyricRequest {
  asset: StoredAsset;
  languageLabel: string;
  languageBcp47?: string;
  apiKey?: string;
  model?: string;
  pastedLyrics?: string;
}

export interface GeminiLyricResult {
  cues: LyricCue[];
  modelUsed: string;
  rawLineCount?: number;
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
  // Gemini accepts audio/mp3 or audio/mpeg; normalize common types cleanly.
  if (mimeType === "audio/mpeg") return "audio/mp3";
  if (mimeType === "audio/x-wav") return "audio/wav";
  if (mimeType === "audio/x-m4a") return "audio/mp4";
  return mimeType || "audio/mp3";
}

async function waitForFileActive(ai: GoogleGenAI, fileName: string): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const info = await ai.files.get({ name: fileName });
    if (!info.state || info.state === "ACTIVE") return;
    if (info.state === "FAILED") {
      throw new Error("Gemini Files API failed to process the uploaded audio file.");
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Timed out waiting for Gemini Files API to process the audio file.");
}

function parseCuesFromJsonText(text: string, durationSec?: number): LyricCue[] {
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
      return { startSec, endSec, text: lineText };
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

function groupWordsIntoCues(words: WordLike[], maxDurationSec?: number): LyricCue[] {
  if (words.length === 0) return [];
  const cues: Array<{ startSec: number; endSec: number; text: string }> = [];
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

      if (gap >= 0.7 || charCount > 48 || lineDuration >= 5.5 || (endsSentence && current.length >= 3)) {
        flush();
      }
    }
    current.push(word);
  }
  flush();

  return sanitizeCues(cues, maxDurationSec);
}

async function transcribeWithDedicatedModel(
  ai: GoogleGenAI,
  uploadedUri: string,
  uploadMime: string,
  languageBcp47: string | undefined,
  durationSec?: number
): Promise<LyricCue[]> {
  const transcriptionConfig: Record<string, unknown> = {
    mode: {
      type: "verbatim",
      timestamp_granularities: ["word"],
    },
  };
  if (languageBcp47) {
    transcriptionConfig.language_codes = [languageBcp47];
  }

  const interaction = await ai.interactions.create({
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
  });

  const words: WordLike[] = [];
  const steps = (interaction as unknown as { steps?: Array<{ type?: string; content?: Array<{ annotations?: Array<Record<string, unknown>> }> }> }).steps ?? [];
  for (const step of steps) {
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

  throw new Error(
    "gemini-transcribe-1 did not return word timestamps for this audio. Try switching the model to gemini-helium in Settings."
  );
}

export async function generateOrAlignLyrics(req: GeminiLyricRequest): Promise<GeminiLyricResult> {
  const apiKey = resolveApiKey(req.apiKey);
  const requestedModel = (req.model || DEFAULT_MODEL).trim();
  const isTranscribeModel = requestedModel === "gemini-transcribe-1";
  const isAlignMode = Boolean(req.pastedLyrics && req.pastedLyrics.trim().length > 0);
  const effectiveModel = isAlignMode && isTranscribeModel ? DEFAULT_MODEL : requestedModel;
  const durationSec = req.asset.durationSec;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: effectiveModel === "gemini-transcribe-1" ? { apiVersion: "v1beta" } : undefined,
  });

  const uploadMime = getGeminiUploadMime(req.asset.mimeType);
  const uploaded = await ai.files.upload({
    file: req.asset.filePath,
    config: { mimeType: uploadMime },
  });

  try {
    if (!uploaded.uri || !uploaded.name) {
      throw new Error("Gemini Files API upload succeeded without returning a file URI.");
    }
    await waitForFileActive(ai, uploaded.name);

    if (effectiveModel === "gemini-transcribe-1" && !isAlignMode) {
      const cues = await transcribeWithDedicatedModel(
        ai,
        uploaded.uri,
        uploaded.mimeType || uploadMime,
        req.languageBcp47,
        durationSec
      );
      return { cues, modelUsed: effectiveModel };
    }

    const durationNote = durationSec
      ? `Total audio duration is EXACTLY ${durationSec.toFixed(2)} seconds (${Math.floor(durationSec / 60)}m ${(durationSec % 60).toFixed(1)}s). Every timestamp must be between 0 and ${durationSec.toFixed(2)}.`
      : "Keep all timestamps accurate relative to the start of the audio file.";

    const langInstruction =
      req.languageLabel && req.languageLabel !== "Auto-detect"
        ? `The primary language of the audio is ${req.languageLabel}.`
        : "Detect the language(s) spoken or sung automatically.";

    let prompt: string;
    let rawLineCount: number | undefined;

    if (isAlignMode && req.pastedLyrics) {
      const lines = stripSectionHeaders(req.pastedLyrics);
      if (lines.length === 0) {
        throw new Error("No lyric lines found after stripping section headers like [Verse] and [Chorus].");
      }
      rawLineCount = lines.length;
      const numberedLines = lines.map((line, i) => `${i + 1}. ${line}`).join("\n");

      prompt = [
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
        "- Return valid JSON matching the required schema: { \"cues\": [{ \"startSec\": number, \"endSec\": number, \"text\": string }] }.",
        "",
        `Lines to align (${lines.length} total):`,
        numberedLines,
      ].join("\n");
    } else {
      prompt = [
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
        "- Return valid JSON matching the required schema: { \"cues\": [{ \"startSec\": number, \"endSec\": number, \"text\": string }] }.",
      ].join("\n");
    }

    const interaction = await ai.interactions.create({
      model: effectiveModel,
      input: [
        { type: "text", text: prompt },
        {
          type: "audio",
          uri: uploaded.uri,
          mime_type: uploaded.mimeType || uploadMime,
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: CUES_JSON_SCHEMA,
      },
    });

    const outputText = interaction.output_text ?? "";
    if (!outputText.trim()) {
      throw new Error("Gemini returned an empty response for this audio file.");
    }

    const cues = parseCuesFromJsonText(outputText, durationSec);
    if (cues.length === 0) {
      throw new Error("No timed lyric cues could be parsed from the Gemini response.");
    }

    return { cues, modelUsed: effectiveModel, rawLineCount };
  } finally {
    if (uploaded.name) {
      await ai.files.delete({ name: uploaded.name }).catch(() => {
        // Ignore deletion errors so original error/result is preserved
      });
    }
  }
}
