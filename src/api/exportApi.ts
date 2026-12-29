import type {
  BackgroundConfig,
  EndCardConfig,
  ExportCheckResponse,
  ExportConfig,
  ExportJobProgress,
  ExportLocationInfo,
  LogoConfig,
  LyricCue,
  LyricsStyleConfig,
  OverlayLayerId,
  TitleCardConfig,
  TitleCardText,
  VisualizerConfig,
} from "../shared/types";
import { apiFetch, apiJson, openSseStream, type SseSubscription } from "./client";

export function fetchExportLocation(): Promise<ExportLocationInfo> {
  return apiFetch<ExportLocationInfo>("/api/export/location", {
    fallbackError: "Failed to load export folder.",
  });
}

export function changeExportDirRequest(dir: string | null): Promise<ExportLocationInfo> {
  return apiJson<ExportLocationInfo>(
    "/api/export/location",
    "POST",
    dir === null ? { reset: true } : { exportDir: dir },
    { fallbackError: "Failed to update export folder." }
  );
}

export function browseExportDirRequest(): Promise<
  Partial<ExportLocationInfo> & { cancelled?: boolean; error?: string }
> {
  return apiJson("/api/export/browse-folder", "POST", undefined, {
    fallbackError: "Failed to open folder picker.",
  });
}

export function checkExportTarget(params: {
  outputName: string;
  exportDir?: string;
  destinationPath?: string;
}): Promise<ExportCheckResponse> {
  return apiJson<ExportCheckResponse>("/api/export/check", "POST", params, {
    fallbackError: "Failed to check output destination.",
  });
}

export function openExportSaveAsDialog(params: {
  outputName: string;
  initialDir?: string;
}): Promise<
  Partial<ExportLocationInfo> & {
    cancelled?: boolean;
    filePath?: string;
    dir?: string;
    fileName?: string;
    outputName?: string;
    error?: string;
  }
> {
  return apiJson("/api/export/save-as", "POST", params, {
    fallbackError: "Failed to open Save As dialog.",
  });
}

export function revealExportFile(filePath: string): Promise<{ revealed?: boolean; error?: string }> {
  return apiJson<{ revealed?: boolean; error?: string }>(
    "/api/export/reveal",
    "POST",
    { filePath },
    { fallbackError: `Could not open folder for "${filePath}".` }
  );
}

export interface StartExportRequest {
  audioAssetId: string;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer?: VisualizerConfig;
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  layerOrder?: OverlayLayerId[];
  exportConfig: ExportConfig;
  cues: LyricCue[];
  exportDir?: string;
  destinationPath?: string;
}

export function startExportRequest(
  payload: StartExportRequest
): Promise<{ jobId: string; downloadName: string; targetPath?: string }> {
  return apiJson("/api/export", "POST", payload, {
    fallbackError: "Failed to start export.",
  });
}

export function fetchExportStatus(jobId: string): Promise<ExportJobProgress> {
  return apiFetch<ExportJobProgress>(`/api/export/${encodeURIComponent(jobId)}/status`, {
    cache: "no-store",
    fallbackError: "Failed to check export status.",
  });
}

export function subscribeExportProgress(
  jobId: string,
  handlers: {
    onMessage: (payload: ExportJobProgress) => void;
    onError: () => void;
  }
): SseSubscription {
  return openSseStream<ExportJobProgress>(
    `/api/export/${encodeURIComponent(jobId)}/progress`,
    handlers
  );
}

export function cancelExportRequest(jobId: string): Promise<{ cancelled: boolean }> {
  return apiJson<{ cancelled: boolean }>(
    `/api/export/${encodeURIComponent(jobId)}/cancel`,
    "POST"
  );
}
