import { useEffect, useState } from "react";
import type { MediaAsset } from "../shared/types";
import {
  VIZ_ANALYSIS_FPS,
  VIZ_ANALYSIS_SAMPLE_RATE,
  analyzePcmForVisualizer,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";
import { fetchMediaVisualizerTrack } from "../api/mediaApi";
import { getAudioContextCtor } from "../utils/formatters";

const MAX_CLIENT_CACHE = 8;
const clientVisualizerCache = new Map<string, VisualizerTrackData>();

function cacheClientTrack(assetId: string, track: VisualizerTrackData): void {
  if (clientVisualizerCache.has(assetId)) {
    clientVisualizerCache.delete(assetId);
  } else if (clientVisualizerCache.size >= MAX_CLIENT_CACHE) {
    const oldest = clientVisualizerCache.keys().next().value;
    if (oldest !== undefined) clientVisualizerCache.delete(oldest);
  }
  clientVisualizerCache.set(assetId, track);
}

function resampleChannel(src: Float32Array, srcSr: number, dstSr: number): Float32Array {
  if (srcSr === dstSr) return src;
  const srcLen = src.length;
  const dstLen = Math.max(1, Math.round((srcLen / srcSr) * dstSr));
  const out = new Float32Array(dstLen);
  const ratio = srcSr / dstSr;
  for (let i = 0; i < dstLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const next = Math.min(srcLen - 1, idx + 1);
    const frac = pos - idx;
    out[i] = src[idx] * (1 - frac) + src[next] * frac;
  }
  return out;
}

/**
 * Decodes stereo/mono audio in browser and linearly resamples to 16kHz for client-side fallback
 * when server FFmpeg extraction is unavailable.
 */
async function analyzeVisualizerInBrowser(
  url: string,
  signal: AbortSignal
): Promise<VisualizerTrackData> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch audio (${res.status})`);
  }
  const arrayBuf = await res.arrayBuffer();
  if (signal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const Ctx = getAudioContextCtor();
  const ctx = new Ctx();
  try {
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const srcSr = audioBuf.sampleRate;
    const leftSrc = audioBuf.getChannelData(0);
    const left = resampleChannel(leftSrc, srcSr, VIZ_ANALYSIS_SAMPLE_RATE);
    if (audioBuf.numberOfChannels <= 1) {
      return analyzePcmForVisualizer(left, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS);
    }
    const rightSrc = audioBuf.getChannelData(1);
    const right = resampleChannel(rightSrc, srcSr, VIZ_ANALYSIS_SAMPLE_RATE);
    return analyzePcmForVisualizer(left, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS, right);
  } finally {
    await ctx.close().catch(() => {});
  }
}

interface AudioVisualizerDataState {
  track: VisualizerTrackData | null;
  isLoading: boolean;
}

export function useAudioVisualizerData(
  audioAsset: MediaAsset | null
): AudioVisualizerDataState {
  const assetId = audioAsset?.id ?? null;
  const assetUrl = audioAsset?.url ?? null;

  const [state, setState] = useState<AudioVisualizerDataState>(() => {
    if (!assetId) return { track: null, isLoading: false };
    const cached = clientVisualizerCache.get(assetId);
    return cached ? { track: cached, isLoading: false } : { track: null, isLoading: true };
  });

  useEffect(() => {
    if (!assetId || !assetUrl) {
      setState((prev) =>
        prev.track === null && !prev.isLoading ? prev : { track: null, isLoading: false }
      );
      return;
    }

    const cached = clientVisualizerCache.get(assetId);
    if (cached) {
      setState((prev) =>
        prev.track === cached && !prev.isLoading ? prev : { track: cached, isLoading: false }
      );
      return;
    }

    const controller = new AbortController();
    setState((prev) =>
      prev.track === null && prev.isLoading ? prev : { track: null, isLoading: true }
    );

    const load = async () => {
      try {
        const serverTrack = await fetchMediaVisualizerTrack(assetId, controller.signal);
        if (serverTrack) {
          cacheClientTrack(assetId, serverTrack);
          if (!controller.signal.aborted) {
            setState({ track: serverTrack, isLoading: false });
          }
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }

      try {
        const fallbackTrack = await analyzeVisualizerInBrowser(assetUrl, controller.signal);
        cacheClientTrack(assetId, fallbackTrack);
        if (!controller.signal.aborted) {
          setState({ track: fallbackTrack, isLoading: false });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setState({ track: null, isLoading: false });
        }
      }
    };

    void load();
    return () => {
      controller.abort();
    };
  }, [assetId, assetUrl]);

  return state;
}
