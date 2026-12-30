import type {
  LoadedPresetResponse,
  PresetsListResponse,
  SavePresetPayload,
} from "../shared/types";
import { isStaticWebMode } from "../runtime/environment";
import {
  browserDeletePreset,
  browserDuplicatePreset,
  browserGetPreset,
  browserListPresets,
  browserRenamePreset,
  browserSavePreset,
  browserSetDefaultPresetId,
} from "../browser/indexedDbStore";
import { apiFetch, apiJson } from "./client";

export function fetchPresetsList(): Promise<PresetsListResponse> {
  if (isStaticWebMode()) {
    return browserListPresets();
  }
  return apiFetch<PresetsListResponse>("/api/presets", {
    fallbackError: "Failed to load presets.",
  });
}

export function fetchPresetById(id: string): Promise<LoadedPresetResponse> {
  if (isStaticWebMode()) {
    return browserGetPreset(id);
  }
  return apiFetch<LoadedPresetResponse>(`/api/presets/${encodeURIComponent(id)}`, {
    fallbackError: "Failed to load preset.",
  });
}

export function savePresetRequest(
  payload: SavePresetPayload,
  targetId?: string
): Promise<LoadedPresetResponse> {
  if (isStaticWebMode()) {
    return browserSavePreset(payload, targetId);
  }
  const url = targetId ? `/api/presets/${encodeURIComponent(targetId)}` : "/api/presets";
  return apiJson<LoadedPresetResponse>(url, targetId ? "PUT" : "POST", payload, {
    fallbackError: "Failed to save preset.",
  });
}

export function renamePresetRequest(id: string, name: string): Promise<LoadedPresetResponse> {
  if (isStaticWebMode()) {
    return browserRenamePreset(id, name);
  }
  return apiJson<LoadedPresetResponse>(
    `/api/presets/${encodeURIComponent(id)}`,
    "PATCH",
    { name },
    { fallbackError: "Failed to rename preset." }
  );
}

export function duplicatePresetRequest(id: string): Promise<LoadedPresetResponse> {
  if (isStaticWebMode()) {
    return browserDuplicatePreset(id);
  }
  return apiJson<LoadedPresetResponse>(
    `/api/presets/${encodeURIComponent(id)}/duplicate`,
    "POST",
    undefined,
    { fallbackError: "Failed to duplicate preset." }
  );
}

export function deletePresetRequest(id: string): Promise<{ deleted: boolean }> {
  if (isStaticWebMode()) {
    return browserDeletePreset(id);
  }
  return apiJson<{ deleted: boolean }>(
    `/api/presets/${encodeURIComponent(id)}`,
    "DELETE",
    undefined,
    { fallbackError: "Failed to delete preset." }
  );
}

export function setDefaultPresetRequest(presetId: string | null): Promise<PresetsListResponse> {
  if (isStaticWebMode()) {
    return browserSetDefaultPresetId(presetId);
  }
  return apiJson<PresetsListResponse>(
    "/api/presets/default",
    "POST",
    { presetId },
    { fallbackError: "Failed to update default preset." }
  );
}

export function changePresetsDirRequest(dir: string | null): Promise<PresetsListResponse> {
  if (isStaticWebMode()) {
    return browserListPresets();
  }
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
  if (isStaticWebMode()) {
    return Promise.resolve({ cancelled: true });
  }
  return apiJson("/api/presets/browse-folder", "POST", undefined, {
    fallbackError: "Failed to open folder picker.",
  });
}
