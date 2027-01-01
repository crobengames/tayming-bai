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
  MediaAsset,
  OverlayLayerId,
  ParticlesConfig,
  TitleCardConfig,
  TitleCardText,
  VisualizerConfig,
} from "../shared/types";
import type { ColorEmojiOverlaySprites } from "../shared/colorEmojiSprites";
import { isStaticWebMode } from "../runtime/environment";
import { buildColorEmojiOverlaySprites } from "../browser/colorEmojiSpriteRenderer";
import {
  cancelBrowserExport,
  getBrowserExportDownloadUrl,
  getBrowserExportStatus,
  sanitizeBrowserDownloadName,
  startBrowserExport,
  subscribeBrowserExportProgress,
} from "../browser/browserMp4Exporter";
import { apiFetch, apiJson, openSseStream, type SseSubscription } from "./client";

const BROWSER_DOWNLOADS_LABEL = "Browser Downloads";

export function fetchExportLocation(): Promise<ExportLocationInfo> {
  if (isStaticWebMode()) {
    return Promise.resolve({
      exportDir: BROWSER_DOWNLOADS_LABEL,
      defaultExportDir: BROWSER_DOWNLOADS_LABEL,
      recentExportDirs: [BROWSER_DOWNLOADS_LABEL],
    });
  }
  return apiFetch<ExportLocationInfo>("/api/export/location", {
    fallbackError: "Failed to load export folder.",
  });
}

export function changeExportDirRequest(dir: string | null): Promise<ExportLocationInfo> {
  if (isStaticWebMode()) {
    return fetchExportLocation();
  }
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
  if (isStaticWebMode()) {
    return Promise.resolve({ cancelled: true });
  }
  return apiJson("/api/export/browse-folder", "POST", undefined, {
    fallbackError: "Failed to open folder picker.",
  });
}

export function checkExportTarget(params: {
  outputName: string;
  exportDir?: string;
  destinationPath?: string;
}): Promise<ExportCheckResponse> {
  if (isStaticWebMode()) {
    const fileName = sanitizeBrowserDownloadName(params.outputName);
    return Promise.resolve({
      targetPath: fileName,
      exists: false,
      fileName,
      dir: BROWSER_DOWNLOADS_LABEL,
    });
  }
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
  if (isStaticWebMode()) {
    return Promise.resolve({ cancelled: true });
  }
  return apiJson("/api/export/save-as", "POST", params, {
    fallbackError: "Failed to open Save As dialog.",
  });
}

export function revealExportFile(filePath: string): Promise<{ revealed?: boolean; error?: string }> {
  if (isStaticWebMode()) {
    return Promise.resolve({ revealed: false });
  }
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
  particles?: ParticlesConfig;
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
  colorEmojiSprites?: ColorEmojiOverlaySprites;
  /** Optional client-only lookup map used when pre-rendering cutout sprites before POST /api/export. */
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
}

export async function startExportRequest(
  payload: StartExportRequest
): Promise<{ jobId: string; downloadName: string; targetPath?: string }> {
  if (isStaticWebMode()) {
    return startBrowserExport(payload);
  }
  const { charBgAssets, ...wirePayload } = payload;
  const colorEmojiSprites =
    wirePayload.colorEmojiSprites ??
    (await buildColorEmojiOverlaySprites({
      style: wirePayload.style,
      cues: wirePayload.cues,
      titleCard: wirePayload.titleCard,
      titleCardText: wirePayload.titleCardText,
      endCard: wirePayload.endCard,
      endCardText: wirePayload.endCardText,
      exportConfig: wirePayload.exportConfig,
      charBgAssets,
    }));
  const body = colorEmojiSprites ? { ...wirePayload, colorEmojiSprites } : wirePayload;
  return apiJson("/api/export", "POST", body, {
    fallbackError: "Failed to start export.",
  });
}

export function fetchExportStatus(jobId: string): Promise<ExportJobProgress> {
  if (isStaticWebMode()) {
    return Promise.resolve(getBrowserExportStatus(jobId));
  }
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
  if (isStaticWebMode()) {
    return subscribeBrowserExportProgress(jobId, handlers);
  }
  return openSseStream<ExportJobProgress>(
    `/api/export/${encodeURIComponent(jobId)}/progress`,
    handlers
  );
}

export function cancelExportRequest(jobId: string): Promise<{ cancelled: boolean }> {
  if (isStaticWebMode()) {
    return cancelBrowserExport(jobId);
  }
  return apiJson<{ cancelled: boolean }>(
    `/api/export/${encodeURIComponent(jobId)}/cancel`,
    "POST"
  );
}

export function resolveExportDownloadHref(jobId: string, explicitDownloadUrl?: string): string {
  if (explicitDownloadUrl) return explicitDownloadUrl;
  if (isStaticWebMode()) {
    return getBrowserExportDownloadUrl(jobId) || "#";
  }
  return `/api/export/${encodeURIComponent(jobId)}/download`;
}
