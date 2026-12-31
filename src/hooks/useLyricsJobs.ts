import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AlignmentSpeed,
  LyricCue,
  LyricJobProgress,
  MediaAsset,
} from "../shared/types";
import { parseLrc, parseSrt } from "../shared/subtitles";
import { errorMessage, type SseSubscription } from "../api/client";
import {
  cancelLyricsJob,
  startLyricsJob,
  subscribeLyricsJobProgress,
} from "../api/lyricsApi";

interface UseLyricsJobsParams {
  audioAsset: MediaAsset | null;
  languageCode: string;
  customLanguage: string;
  pastedLyrics: string;
  apiKey: string;
  model: string;
  speed: AlignmentSpeed;
  enableFallback: boolean;
  onCuesReady: (cues: LyricCue[]) => void;
  onError: (message: string) => void;
}

export function useLyricsJobs(params: UseLyricsJobsParams) {
  const [isProcessingLyrics, setIsProcessingLyrics] = useState(false);
  const [lyricsJob, setLyricsJob] = useState<LyricJobProgress | null>(null);
  const [lyricsStatusMessage, setLyricsStatusMessage] = useState("");
  const subRef = useRef<SseSubscription | null>(null);

  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    return () => {
      subRef.current?.close();
      subRef.current = null;
    };
  }, []);

  const callGeminiLyrics = useCallback(
    async (
      mode: "generate" | "align" | "align-words",
      options?: { wordLevelTiming?: boolean; existingCues?: LyricCue[] }
    ) => {
      const p = paramsRef.current;
      if (!p.audioAsset) return;
      subRef.current?.close();
      subRef.current = null;
      setIsProcessingLyrics(true);
      p.onError("");
      setLyricsStatusMessage("");
      setLyricsJob({
        jobId: "",
        status: "running",
        stage: "uploading",
        progress: 5,
        message:
          mode === "align-words"
            ? "Starting word-level karaoke sync..."
            : mode === "align"
              ? "Starting alignment job..."
              : "Starting transcription job...",
        activeModel: p.model,
      });

      try {
        const { jobId } = await startLyricsJob(
          {
            mode,
            audioAssetId: p.audioAsset.id,
            languageCode: p.languageCode,
            customLanguage: p.customLanguage,
            model: p.model,
            speed: p.speed,
            enableFallback: p.enableFallback,
            pastedLyrics: mode === "align" ? p.pastedLyrics : undefined,
            existingCues: mode === "align-words" ? options?.existingCues : undefined,
            wordLevelTiming: Boolean(options?.wordLevelTiming || mode === "align-words"),
          },
          p.apiKey
        );

      setLyricsJob((prev) =>
        prev
          ? { ...prev, jobId }
          : {
              jobId,
              status: "running",
              stage: "uploading",
              progress: 6,
              message: "Uploading audio to Gemini...",
            }
      );

      const sub = subscribeLyricsJobProgress(jobId, {
        onMessage: (payload) => {
          setLyricsJob(payload);

          if (payload.status === "done") {
            sub.close();
            subRef.current = null;
            setIsProcessingLyrics(false);
            paramsRef.current.onCuesReady(payload.cues || []);
            const fallbackSuffix = payload.fallbackNotice ? " (used fallback model)" : "";
            setLyricsStatusMessage(
              `Done! Synced ${payload.cues?.length ?? 0} lines using ${payload.modelUsed}${fallbackSuffix}. Play to verify timing.`
            );
          } else if (payload.status === "cancelled") {
            sub.close();
            subRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("Lyric timing cancelled.");
          } else if (payload.status === "error") {
            sub.close();
            subRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("");
            paramsRef.current.onError(payload.error || "Gemini lyrics request failed.");
          }
        },
        onError: () => {
          subRef.current = null;
          setIsProcessingLyrics(false);
          paramsRef.current.onError("Lost connection to the lyric timing progress stream.");
        },
      });
      subRef.current = sub;
    } catch (err) {
      setIsProcessingLyrics(false);
      setLyricsJob(null);
      setLyricsStatusMessage("");
      paramsRef.current.onError(errorMessage(err, "Failed to process lyrics with Gemini."));
    }
  }, []);

  const handleCancelLyrics = useCallback(async () => {
    const jobId = lyricsJob?.jobId;
    subRef.current?.close();
    subRef.current = null;
    setIsProcessingLyrics(false);
    setLyricsJob(null);
    setLyricsStatusMessage("Lyric timing cancelled.");
    if (jobId) {
      await cancelLyricsJob(jobId).catch(() => {});
    }
  }, [lyricsJob?.jobId]);

  const importSubtitleContent = useCallback((content: string, filename = "") => {
    const lower = filename.toLowerCase();
    let parsed: LyricCue[] = [];
    if (lower.endsWith(".lrc") || (!content.includes("-->") && /\[\d{1,3}:\d{2}/.test(content))) {
      parsed = parseLrc(content);
    } else {
      parsed = parseSrt(content);
      if (parsed.length === 0) parsed = parseLrc(content);
    }

    if (parsed.length === 0) {
      paramsRef.current.onError("No valid .SRT or .LRC timestamps found in the provided input.");
      return;
    }

    paramsRef.current.onCuesReady(parsed);
    setLyricsStatusMessage(`Imported ${parsed.length} timed lines.`);
  }, []);

  const handleImportSubtitleFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        importSubtitleContent(text, file.name);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to read subtitle file."));
      }
    },
    [importSubtitleContent]
  );

  return {
    isProcessingLyrics,
    lyricsJob,
    lyricsStatusMessage,
    setLyricsStatusMessage,
    callGeminiLyrics,
    handleCancelLyrics,
    importSubtitleContent,
    handleImportSubtitleFile,
  };
}
