import type {
  LoadedPresetResponse,
  PresetsListResponse,
  SavePresetPayload,
} from "../shared/types";
import { apiFetch, apiJson } from "./client";

export function fetchPresetsList(): Promise<PresetsListResponse> {
  return apiFetch<PresetsListResponse>("/api/presets", {
    fallbackError: "Failed to load presets.",
  });
}

export function fetchPresetById(id: string): Promise<LoadedPresetResponse> {
  return apiFetch<LoadedPresetResponse>(`/api/presets/${encodeURIComponent(id)}`, {
    fallbackError: "Failed to load preset.",
  });
}

export function savePresetRequest(
  payload: SavePresetPayload,
  targetId?: string
): Promise<LoadedPresetResponse> {
  const url = targetId ? `/api/presets/${encodeURIComponent(targetId)}` : "/api/presets";
  return apiJson<LoadedPresetResponse>(url, targetId ? "PUT" : "POST", payload, {
    fallbackError: "Failed to save preset.",
  });
}

export function renamePresetRequest(id: string, name: string): Promise<LoadedPresetResponse> {
  return apiJson<LoadedPresetResponse>(
    `/api/presets/${encodeURIComponent(id)}`,
    "PATCH",
    { name },
    { fallbackError: "Failed to rename preset." }
  );
}

export function duplicatePresetRequest(id: string): Promise<LoadedPresetResponse> {
  return apiJson<LoadedPresetResponse>(
    `/api/presets/${encodeURIComponent(id)}/duplicate`,
    "POST",
    undefined,
    { fallbackError: "Failed to duplicate preset." }
  );
}

export function deletePresetRequest(id: string): Promise<{ deleted: boolean }> {
  return apiJson<{ deleted: boolean }>(
    `/api/presets/${encodeURIComponent(id)}`,
    "DELETE",
    undefined,
    { fallbackError: "Failed to delete preset." }
  );
}

export function setDefaultPresetRequest(presetId: string | null): Promise<PresetsListResponse> {
  return apiJson<PresetsListResponse>(
    "/api/presets/default",
    "POST",
    { presetId },
    { fallbackError: "Failed to update default preset." }
  );
}

export function changePresetsDirRequest(dir: string | null): Promise<PresetsListResponse> {
  return apiJson<PresetsListResponse>(
    "/api/presets/location",
    "POST",
    dir === null ? { reset: true } : { presetsDir: dir },
    { fallbackError: "Failed to update presets folder." }
  );
}

export function browsePresetsDirRequest(): Promise<
  Partial<PresetsListResponse> & { cancelled?: boolean; error?: string }
> {
  return apiJson("/api/presets/browse-folder", "POST", undefined, {
    fallbackError: "Failed to open folder picker.",
  });
}
