import type { AlignmentSpeed, LyricCue, LyricJobProgress } from "../shared/types";
import { isStaticWebMode } from "../runtime/environment";
import {
  cancelBrowserLyricsJob,
  startBrowserLyricsJob,
  subscribeBrowserLyricsJob,
} from "../browser/browserGeminiService";
import { apiJson, openSseStream, type SseSubscription } from "./client";

export interface StartLyricsJobPayload {
  mode: "generate" | "align" | "align-words";
  audioAssetId: string;
  languageCode: string;
  customLanguage: string;
  model: string;
  speed: AlignmentSpeed;
  enableFallback: boolean;
  pastedLyrics?: string;
  existingCues?: LyricCue[];
  wordLevelTiming?: boolean;
}

export function startLyricsJob(
  payload: StartLyricsJobPayload,
  apiKey?: string
): Promise<{ jobId: string; status: string }> {
  if (isStaticWebMode()) {
    return startBrowserLyricsJob(payload, apiKey);
  }
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers["x-gemini-api-key"] = apiKey.trim();
  }
  return apiJson<{ jobId: string; status: string }>("/api/lyrics/jobs", "POST", payload, {
    headers,
    fallbackError: "Failed to start Gemini lyric timing job.",
  });
}

export function subscribeLyricsJobProgress(
  jobId: string,
  handlers: {
    onMessage: (payload: LyricJobProgress) => void;
    onError: () => void;
  }
): SseSubscription {
  if (isStaticWebMode()) {
    return subscribeBrowserLyricsJob(jobId, handlers);
  }
  return openSseStream<LyricJobProgress>(
    `/api/lyrics/jobs/${encodeURIComponent(jobId)}/progress`,
    handlers
  );
}

export function cancelLyricsJob(jobId: string): Promise<{ cancelled: boolean }> {
  if (isStaticWebMode()) {
    return cancelBrowserLyricsJob(jobId);
  }
  return apiJson<{ cancelled: boolean }>(
    `/api/lyrics/jobs/${encodeURIComponent(jobId)}/cancel`,
    "POST"
  );
}
