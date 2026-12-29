import { useEffect, useState } from "react";
import type { MediaAsset } from "../shared/types";
import { WAVEFORM_BUCKET_COUNT, computeWaveformPeaksFromPcm } from "../shared/waveform";
import { fetchMediaWaveform } from "../api/mediaApi";
import { getAudioContextCtor } from "../utils/formatters";

const MAX_CLIENT_CACHE = 16;
const clientWaveformCache = new Map<string, number[]>();

function cacheClientPeaks(assetId: string, peaks: number[]): void {
  if (clientWaveformCache.has(assetId)) {
    clientWaveformCache.delete(assetId);
  } else if (clientWaveformCache.size >= MAX_CLIENT_CACHE) {
    const oldest = clientWaveformCache.keys().next().value;
    if (oldest !== undefined) clientWaveformCache.delete(oldest);
  }
  clientWaveformCache.set(assetId, peaks);
}

async function decodePeaksInBrowser(url: string, signal: AbortSignal): Promise<number[]> {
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
    // Pass arrayBuf directly without .slice(0) to avoid doubling peak RAM on large WAV/FLAC files
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const channels = audioBuf.numberOfChannels;
    const length = audioBuf.length;

    if (channels <= 1) {
      return computeWaveformPeaksFromPcm(audioBuf.getChannelData(0), WAVEFORM_BUCKET_COUNT);
    }

    // Mix down multi-channel audio to mono for consistent peak visualization
    const mono = new Float32Array(length);
    const invChannels = 1 / channels;
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += data[i] * invChannels;
      }
    }
    return computeWaveformPeaksFromPcm(mono, WAVEFORM_BUCKET_COUNT);
  } finally {
    await ctx.close().catch(() => {});
  }
}

interface AudioWaveformState {
  peaks: number[] | null;
  isLoading: boolean;
}

export function useAudioWaveform(audioAsset: MediaAsset | null): AudioWaveformState {
  const assetId = audioAsset?.id ?? null;
  const assetUrl = audioAsset?.url ?? null;

  const [state, setState] = useState<AudioWaveformState>(() => {
    if (!assetId) return { peaks: null, isLoading: false };
    const cached = clientWaveformCache.get(assetId);
    return cached ? { peaks: cached, isLoading: false } : { peaks: null, isLoading: true };
  });

  useEffect(() => {
    if (!assetId || !assetUrl) {
      setState((prev) =>
        prev.peaks === null && !prev.isLoading ? prev : { peaks: null, isLoading: false }
      );
      return;
    }

    const cached = clientWaveformCache.get(assetId);
    if (cached) {
      setState((prev) =>
        prev.peaks === cached && !prev.isLoading ? prev : { peaks: cached, isLoading: false }
      );
      return;
    }

    const controller = new AbortController();
    setState((prev) =>
      prev.peaks === null && prev.isLoading ? prev : { peaks: null, isLoading: true }
    );

    const load = async () => {
      try {
        const serverPeaks = await fetchMediaWaveform(
          assetId,
          WAVEFORM_BUCKET_COUNT,
          controller.signal
        );
        if (serverPeaks) {
          cacheClientPeaks(assetId, serverPeaks);
          if (!controller.signal.aborted) {
            setState({ peaks: serverPeaks, isLoading: false });
          }
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        // Fall through to browser Web Audio decode fallback
      }

      try {
        const fallbackPeaks = await decodePeaksInBrowser(assetUrl, controller.signal);
        cacheClientPeaks(assetId, fallbackPeaks);
        if (!controller.signal.aborted) {
          setState({ peaks: fallbackPeaks, isLoading: false });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setState({ peaks: null, isLoading: false });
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
