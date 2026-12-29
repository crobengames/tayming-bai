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

/**
 * Downmixes and linearly resamples an AudioBuffer to 16kHz mono PCM for client-side fallback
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
    const channels = audioBuf.numberOfChannels;
    const srcLen = audioBuf.length;
    const srcSr = audioBuf.sampleRate;

    const mono = new Float32Array(srcLen);
    if (channels <= 1) {
      mono.set(audioBuf.getChannelData(0));
    } else {
      const invCh = 1 / channels;
      for (let ch = 0; ch < channels; ch++) {
        const data = audioBuf.getChannelData(ch);
        for (let i = 0; i < srcLen; i++) {
          mono[i] += data[i] * invCh;
        }
      }
    }

    if (srcSr === VIZ_ANALYSIS_SAMPLE_RATE) {
      return analyzePcmForVisualizer(mono, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS);
    }

    const dstLen = Math.max(1, Math.round((srcLen / srcSr) * VIZ_ANALYSIS_SAMPLE_RATE));
    const resampled = new Float32Array(dstLen);
    const ratio = srcSr / VIZ_ANALYSIS_SAMPLE_RATE;
    for (let i = 0; i < dstLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const next = Math.min(srcLen - 1, idx + 1);
      const frac = pos - idx;
      resampled[i] = mono[idx] * (1 - frac) + mono[next] * frac;
    }
    return analyzePcmForVisualizer(resampled, VIZ_ANALYSIS_SAMPLE_RATE, VIZ_ANALYSIS_FPS);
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
