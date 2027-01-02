import { useEffect, useState } from "react";
import type { MediaAsset } from "../shared/types";
import type { VisualizerTrackData } from "../shared/visualizerEngine";
import { fetchMediaVisualizerTrack } from "../api/mediaApi";
import {
  analyzeAudioBufferForVisualizer,
  decodeBrowserAudioShared,
  getCachedVisualizerTrack,
  setCachedVisualizerTrack,
} from "../browser/sharedAudioDecoder";

interface AudioVisualizerDataState {
  track: VisualizerTrackData | null;
  isLoading: boolean;
}

/**
 * Loads deterministic 30fps visualizer FFT/waveform data lazily when `enabled` is true.
 * Shares the decoded AudioBuffer and Web Worker FFT cache with waveform extraction and browser export.
 */
export function useAudioVisualizerData(
  audioAsset: MediaAsset | null,
  enabled = true
): AudioVisualizerDataState {
  const assetId = audioAsset?.id ?? null;
  const assetUrl = audioAsset?.url ?? null;

  const [state, setState] = useState<AudioVisualizerDataState>(() => {
    if (!assetId || !enabled) return { track: null, isLoading: false };
    const cached = getCachedVisualizerTrack(assetId);
    return cached ? { track: cached, isLoading: false } : { track: null, isLoading: true };
  });

  useEffect(() => {
    if (!assetId || !assetUrl) {
      setState((prev) =>
        prev.track === null && !prev.isLoading ? prev : { track: null, isLoading: false }
      );
      return;
    }

    const cached = getCachedVisualizerTrack(assetId);
    if (cached) {
      setState((prev) =>
        prev.track === cached && !prev.isLoading ? prev : { track: cached, isLoading: false }
      );
      return;
    }

    if (!enabled) {
      setState((prev) =>
        prev.track === null && !prev.isLoading ? prev : { track: null, isLoading: false }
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
          setCachedVisualizerTrack(assetId, serverTrack);
          if (!controller.signal.aborted) {
            setState({ track: serverTrack, isLoading: false });
          }
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }

      try {
        const audioBuf = await decodeBrowserAudioShared(assetId, assetUrl, controller.signal);
        if (controller.signal.aborted) return;
        const fallbackTrack = await analyzeAudioBufferForVisualizer(audioBuf, controller.signal);
        setCachedVisualizerTrack(assetId, fallbackTrack);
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
  }, [assetId, assetUrl, enabled]);

  return state;
}
