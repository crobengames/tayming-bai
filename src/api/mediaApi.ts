import { DEFAULT_GEMINI_MODEL, type AppServerConfig, type MediaAsset } from "../shared/types";
import {
  deserializeVisualizerTrack,
  type VisualizerTrackData,
} from "../shared/visualizerEngine";
import { detectBrowserCapabilities, isStaticWebMode } from "../runtime/environment";
import { hydrateBrowserMediaAsset, registerBrowserMediaFile } from "../browser/browserMediaStore";
import { apiFetch } from "./client";

export async function fetchServerConfig(): Promise<AppServerConfig> {
  if (isStaticWebMode()) {
    const caps = await detectBrowserCapabilities();
    return {
      hasEnvApiKey: false,
      defaultModel: DEFAULT_GEMINI_MODEL,
      ffmpegAvailable: caps.mp4ExportSupported,
      ffprobeAvailable: true,
    };
  }
  return apiFetch<AppServerConfig>("/api/config", {
    fallbackError: "Cannot reach local backend server on port 3001. Run npm run dev.",
  });
}

export function uploadMediaFile(
  file: File,
  kind: "audio" | "image" | "logo" | "char-bg"
): Promise<MediaAsset> {
  if (isStaticWebMode()) {
    return registerBrowserMediaFile(file, kind);
  }
  const formData = new FormData();
  formData.append("file", file);
  formData.append("kind", kind);
  return apiFetch<MediaAsset>("/api/media/upload", {
    method: "POST",
    body: formData,
    fallbackError: "Upload failed.",
  });
}

export async function fetchMediaMeta(id: string | undefined): Promise<MediaAsset | null> {
  if (!id) return null;
  if (isStaticWebMode()) {
    return hydrateBrowserMediaAsset(id);
  }
  try {
    return await apiFetch<MediaAsset>(`/api/media/${encodeURIComponent(id)}/meta`);
  } catch {
    return null;
  }
}

export async function fetchMediaWaveform(
  assetId: string,
  buckets: number,
  signal?: AbortSignal
): Promise<number[] | null> {
  if (isStaticWebMode()) {
    // Returning null triggers the built-in browser Web Audio waveform decoder cleanly
    return null;
  }
  try {
    const data = await apiFetch<{ peaks?: number[] }>(
      `/api/media/${encodeURIComponent(assetId)}/waveform?buckets=${buckets}`,
      { signal }
    );
    return Array.isArray(data.peaks) && data.peaks.length > 0 ? data.peaks : null;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    return null;
  }
}

export async function fetchMediaVisualizerTrack(
  assetId: string,
  signal?: AbortSignal
): Promise<VisualizerTrackData | null> {
  if (isStaticWebMode()) {
    // Returning null triggers the built-in browser Web Audio visualizer analyzer cleanly
    return null;
  }
  try {
    const res = await fetch(`/api/media/${encodeURIComponent(assetId)}/visualizer`, { signal });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return deserializeVisualizerTrack(buf);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    return null;
  }
}
