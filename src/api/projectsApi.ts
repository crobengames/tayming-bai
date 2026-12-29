import type {
  LoadedProjectResponse,
  ProjectsListResponse,
  SaveProjectPayload,
} from "../shared/types";
import { apiFetch, apiJson } from "./client";

export function fetchProjectsList(): Promise<ProjectsListResponse> {
  return apiFetch<ProjectsListResponse>("/api/projects", {
    fallbackError: "Failed to load saved projects.",
  });
}

export function fetchProjectById(id: string): Promise<LoadedProjectResponse> {
  return apiFetch<LoadedProjectResponse>(`/api/projects/${encodeURIComponent(id)}`, {
    fallbackError: "Failed to open project.",
  });
}

export function saveProjectRequest(
  payload: SaveProjectPayload,
  targetId: string | null
): Promise<LoadedProjectResponse> {
  const url = targetId
    ? `/api/projects/${encodeURIComponent(targetId)}`
    : "/api/projects";
  return apiJson<LoadedProjectResponse>(url, targetId ? "PUT" : "POST", payload, {
    fallbackError: "Failed to save project.",
  });
}

export function duplicateProjectRequest(id: string): Promise<LoadedProjectResponse> {
  return apiJson<LoadedProjectResponse>(
    `/api/projects/${encodeURIComponent(id)}/duplicate`,
    "POST",
    undefined,
    { fallbackError: "Failed to duplicate project." }
  );
}

export function deleteProjectRequest(id: string): Promise<{ deleted: boolean }> {
  return apiJson<{ deleted: boolean }>(
    `/api/projects/${encodeURIComponent(id)}`,
    "DELETE",
    undefined,
    { fallbackError: "Failed to delete project." }
  );
}

export function changeProjectsDirRequest(dir: string | null): Promise<ProjectsListResponse> {
  return apiJson<ProjectsListResponse>(
    "/api/projects/location",
    "POST",
    dir === null ? { reset: true } : { projectsDir: dir },
    { fallbackError: "Failed to update save folder." }
  );
}

export function browseProjectsDirRequest(): Promise<
  Partial<ProjectsListResponse> & { cancelled?: boolean; error?: string }
> {
  return apiJson("/api/projects/browse-folder", "POST", undefined, {
    fallbackError: "Failed to open folder picker.",
  });
}
