import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ExportLocationInfo, ProjectsListResponse } from "../../src/shared/types.js";

const DEFAULT_PROJECTS_ROOT = path.resolve(process.cwd(), "projects");
const DEFAULT_EXPORT_ROOT = path.resolve(process.cwd(), "exports");
const DEFAULT_PREFS_PATH = path.resolve(process.cwd(), "server", "tmp", "preferences.json");

export interface StoredPreferences {
  projectsDir?: string;
  recentDirs?: string[];
  exportDir?: string;
  recentExportDirs?: string[];
}

function getPrefsPath(): string {
  return process.env.TAYMING_PREFS_PATH
    ? path.resolve(process.env.TAYMING_PREFS_PATH)
    : DEFAULT_PREFS_PATH;
}

function cleanStringList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.filter((d): d is string => typeof d === "string" && d.trim().length > 0);
}

export function readPreferences(): StoredPreferences {
  try {
    const p = getPrefsPath();
    if (!existsSync(p)) return {};
    const parsed = JSON.parse(readFileSync(p, "utf8")) as StoredPreferences;
    return {
      projectsDir: typeof parsed.projectsDir === "string" ? parsed.projectsDir : undefined,
      recentDirs: cleanStringList(parsed.recentDirs),
      exportDir: typeof parsed.exportDir === "string" ? parsed.exportDir : undefined,
      recentExportDirs: cleanStringList(parsed.recentExportDirs),
    };
  } catch {
    return {};
  }
}

export function writePreferences(prefs: StoredPreferences): void {
  const p = getPrefsPath();
  mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(prefs, null, 2), "utf8");
  renameSync(tmp, p);
}

export function getDefaultProjectsRoot(): string {
  return DEFAULT_PROJECTS_ROOT;
}

export function getProjectsRoot(): string {
  if (process.env.TAYMING_PROJECTS_DIR) {
    return path.resolve(process.env.TAYMING_PROJECTS_DIR);
  }
  const prefs = readPreferences();
  if (prefs.projectsDir && prefs.projectsDir.trim()) {
    return path.resolve(prefs.projectsDir);
  }
  return DEFAULT_PROJECTS_ROOT;
}

export function getProjectsLocationInfo(): Omit<ProjectsListResponse, "projects"> {
  const current = getProjectsRoot();
  const prefs = readPreferences();
  const recentSet = new Set<string>([
    current,
    DEFAULT_PROJECTS_ROOT,
    ...(prefs.recentDirs ?? []).map((d) => path.resolve(d)),
  ]);
  return {
    projectsDir: current,
    defaultProjectsDir: DEFAULT_PROJECTS_ROOT,
    recentDirs: [...recentSet].slice(0, 6),
  };
}

export function setProjectsRoot(dirPath: string | null): Omit<ProjectsListResponse, "projects"> {
  const target =
    !dirPath || !dirPath.trim() ? DEFAULT_PROJECTS_ROOT : path.resolve(dirPath.trim());

  if (existsSync(target) && !statSync(target).isDirectory()) {
    throw new Error("Selected path is a file, not a folder.");
  }
  mkdirSync(target, { recursive: true });

  const prefs = readPreferences();
  const isDefault = path.resolve(target) === path.resolve(DEFAULT_PROJECTS_ROOT);
  const recent = [
    target,
    ...(prefs.recentDirs ?? []).map((d) => path.resolve(d)).filter((d) => d !== target),
  ].slice(0, 6);

  writePreferences({
    ...prefs,
    projectsDir: isDefault ? undefined : target,
    recentDirs: recent,
  });

  return getProjectsLocationInfo();
}

export function getDefaultExportRoot(): string {
  return DEFAULT_EXPORT_ROOT;
}

export function getExportRoot(): string {
  if (process.env.TAYMING_EXPORT_DIR) {
    return path.resolve(process.env.TAYMING_EXPORT_DIR);
  }
  const prefs = readPreferences();
  if (prefs.exportDir && prefs.exportDir.trim()) {
    return path.resolve(prefs.exportDir);
  }
  return DEFAULT_EXPORT_ROOT;
}

export function getExportLocationInfo(): ExportLocationInfo {
  const current = getExportRoot();
  const prefs = readPreferences();
  const recentSet = new Set<string>([
    current,
    DEFAULT_EXPORT_ROOT,
    ...(prefs.recentExportDirs ?? []).map((d) => path.resolve(d)),
  ]);
  return {
    exportDir: current,
    defaultExportDir: DEFAULT_EXPORT_ROOT,
    recentExportDirs: [...recentSet].slice(0, 6),
  };
}

export function setExportRoot(dirPath: string | null): ExportLocationInfo {
  const target =
    !dirPath || !dirPath.trim() ? DEFAULT_EXPORT_ROOT : path.resolve(dirPath.trim());

  if (existsSync(target) && !statSync(target).isDirectory()) {
    throw new Error("Selected path is a file, not a folder.");
  }
  mkdirSync(target, { recursive: true });

  const prefs = readPreferences();
  const isDefault = path.resolve(target) === path.resolve(DEFAULT_EXPORT_ROOT);
  const recent = [
    target,
    ...(prefs.recentExportDirs ?? []).map((d) => path.resolve(d)).filter((d) => d !== target),
  ].slice(0, 6);

  writePreferences({
    ...prefs,
    exportDir: isDefault ? undefined : target,
    recentExportDirs: recent,
  });

  return getExportLocationInfo();
}
