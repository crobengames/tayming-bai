import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type {
  ExportLocationInfo,
  PresetsLocationInfo,
  ProjectsListResponse,
} from "../../src/shared/types.js";
import { getDataRoot, getDefaultPrefsPath } from "./binaries.js";
import { writeJsonAtomicSync } from "./fsAtomic.js";
import { badRequest } from "./httpError.js";

function resolveDefaultProjectsRoot(): string {
  return path.join(getDataRoot(), "projects");
}

function resolveDefaultExportRoot(): string {
  return path.join(getDataRoot(), "exports");
}

function resolveDefaultPresetsRoot(): string {
  return path.join(getDataRoot(), "presets");
}

export interface StoredPreferences {
  projectsDir?: string;
  recentDirs?: string[];
  exportDir?: string;
  recentExportDirs?: string[];
  presetsDir?: string;
  recentPresetDirs?: string[];
  defaultPresetId?: string;
}

interface PrefsCacheEntry {
  filePath: string;
  mtimeMs: number;
  data: StoredPreferences;
}

let prefsCache: PrefsCacheEntry | null = null;

function getPrefsPath(): string {
  return process.env.TAYMING_PREFS_PATH
    ? path.resolve(process.env.TAYMING_PREFS_PATH)
    : getDefaultPrefsPath();
}

function cleanStringList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.filter((d): d is string => typeof d === "string" && d.trim().length > 0);
}

function cleanOptionalString(input: unknown): string | undefined {
  return typeof input === "string" && input.trim().length > 0 ? input.trim() : undefined;
}

function readPreferences(): StoredPreferences {
  try {
    const p = getPrefsPath();
    if (!existsSync(p)) {
      prefsCache = null;
      return {};
    }
    const stat = statSync(p);
    if (prefsCache && prefsCache.filePath === p && prefsCache.mtimeMs === stat.mtimeMs) {
      return prefsCache.data;
    }
    const parsed = JSON.parse(readFileSync(p, "utf8")) as StoredPreferences;
    const cleaned: StoredPreferences = {
      projectsDir: cleanOptionalString(parsed.projectsDir),
      recentDirs: cleanStringList(parsed.recentDirs),
      exportDir: cleanOptionalString(parsed.exportDir),
      recentExportDirs: cleanStringList(parsed.recentExportDirs),
      presetsDir: cleanOptionalString(parsed.presetsDir),
      recentPresetDirs: cleanStringList(parsed.recentPresetDirs),
      defaultPresetId: cleanOptionalString(parsed.defaultPresetId),
    };
    prefsCache = { filePath: p, mtimeMs: stat.mtimeMs, data: cleaned };
    return cleaned;
  } catch {
    return {};
  }
}

function writePreferences(prefs: StoredPreferences): void {
  const p = getPrefsPath();
  writeJsonAtomicSync(p, prefs);
  try {
    const stat = statSync(p);
    prefsCache = { filePath: p, mtimeMs: stat.mtimeMs, data: prefs };
  } catch {
    prefsCache = null;
  }
}

interface FolderPrefConfig {
  getDefaultRoot: () => string;
  envVar: string;
  dirKey: "projectsDir" | "exportDir" | "presetsDir";
  recentKey: "recentDirs" | "recentExportDirs" | "recentPresetDirs";
}

function resolveConfiguredRoot(cfg: FolderPrefConfig): string {
  const envValue = process.env[cfg.envVar];
  if (envValue && envValue.trim()) {
    return path.resolve(envValue.trim());
  }
  const prefs = readPreferences();
  const configured = prefs[cfg.dirKey];
  if (configured && configured.trim()) {
    return path.resolve(configured);
  }
  return cfg.getDefaultRoot();
}

function buildRecentFolders(cfg: FolderPrefConfig, current: string): string[] {
  const prefs = readPreferences();
  const recentSet = new Set<string>([
    current,
    cfg.getDefaultRoot(),
    ...(prefs[cfg.recentKey] ?? []).map((d) => path.resolve(d)),
  ]);
  return [...recentSet].slice(0, 6);
}

function updateConfiguredRoot(cfg: FolderPrefConfig, dirPath: string | null): void {
  const defaultRoot = cfg.getDefaultRoot();
  const target = !dirPath || !dirPath.trim() ? defaultRoot : path.resolve(dirPath.trim());

  if (existsSync(target) && !statSync(target).isDirectory()) {
    throw badRequest("Selected path is a file, not a folder.");
  }
  mkdirSync(target, { recursive: true });

  const prefs = readPreferences();
  const isDefault = path.resolve(target) === path.resolve(defaultRoot);
  const recent = [
    target,
    ...(prefs[cfg.recentKey] ?? []).map((d) => path.resolve(d)).filter((d) => d !== target),
  ].slice(0, 6);

  writePreferences({
    ...prefs,
    [cfg.dirKey]: isDefault ? undefined : target,
    [cfg.recentKey]: recent,
  });
}

const PROJECTS_FOLDER_CFG: FolderPrefConfig = {
  getDefaultRoot: resolveDefaultProjectsRoot,
  envVar: "TAYMING_PROJECTS_DIR",
  dirKey: "projectsDir",
  recentKey: "recentDirs",
};

const EXPORT_FOLDER_CFG: FolderPrefConfig = {
  getDefaultRoot: resolveDefaultExportRoot,
  envVar: "TAYMING_EXPORT_DIR",
  dirKey: "exportDir",
  recentKey: "recentExportDirs",
};

const PRESETS_FOLDER_CFG: FolderPrefConfig = {
  getDefaultRoot: resolveDefaultPresetsRoot,
  envVar: "TAYMING_PRESETS_DIR",
  dirKey: "presetsDir",
  recentKey: "recentPresetDirs",
};

// Projects folder preferences
export function getDefaultProjectsRoot(): string {
  return resolveDefaultProjectsRoot();
}

export function getProjectsRoot(): string {
  return resolveConfiguredRoot(PROJECTS_FOLDER_CFG);
}

export function getProjectsLocationInfo(): Omit<ProjectsListResponse, "projects"> {
  const current = getProjectsRoot();
  return {
    projectsDir: current,
    defaultProjectsDir: resolveDefaultProjectsRoot(),
    recentDirs: buildRecentFolders(PROJECTS_FOLDER_CFG, current),
  };
}

export function setProjectsRoot(dirPath: string | null): Omit<ProjectsListResponse, "projects"> {
  updateConfiguredRoot(PROJECTS_FOLDER_CFG, dirPath);
  return getProjectsLocationInfo();
}

// Export folder preferences
export function getDefaultExportRoot(): string {
  return resolveDefaultExportRoot();
}

export function getExportRoot(): string {
  return resolveConfiguredRoot(EXPORT_FOLDER_CFG);
}

export function getExportLocationInfo(): ExportLocationInfo {
  const current = getExportRoot();
  return {
    exportDir: current,
    defaultExportDir: resolveDefaultExportRoot(),
    recentExportDirs: buildRecentFolders(EXPORT_FOLDER_CFG, current),
  };
}

export function setExportRoot(dirPath: string | null): ExportLocationInfo {
  updateConfiguredRoot(EXPORT_FOLDER_CFG, dirPath);
  return getExportLocationInfo();
}

// Presets folder & default preset preferences
export function getDefaultPresetsRoot(): string {
  return resolveDefaultPresetsRoot();
}

export function getPresetsRoot(): string {
  return resolveConfiguredRoot(PRESETS_FOLDER_CFG);
}

export function getPresetsLocationInfo(): PresetsLocationInfo {
  const current = getPresetsRoot();
  return {
    presetsDir: current,
    defaultPresetsDir: resolveDefaultPresetsRoot(),
    recentDirs: buildRecentFolders(PRESETS_FOLDER_CFG, current),
  };
}

export function setPresetsRoot(dirPath: string | null): PresetsLocationInfo {
  updateConfiguredRoot(PRESETS_FOLDER_CFG, dirPath);
  return getPresetsLocationInfo();
}

export function getDefaultPresetId(): string | null {
  return readPreferences().defaultPresetId ?? null;
}

export function setDefaultPresetId(presetId: string | null): string | null {
  const prefs = readPreferences();
  const clean = cleanOptionalString(presetId);
  writePreferences({
    ...prefs,
    defaultPresetId: clean,
  });
  return clean ?? null;
}
