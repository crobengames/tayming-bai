import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type {
  LoadedProjectResponse,
  ProjectData,
  ProjectsListResponse,
  ProjectSummary,
  SavedMediaMeta,
  SaveProjectPayload,
} from "../../src/shared/types.js";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
} from "../../src/shared/types.js";
import {
  getAsset,
  registerExistingFile,
  toPublicAsset,
  type StoredAsset,
} from "./mediaStore.js";

const DEFAULT_PROJECTS_ROOT = path.resolve(process.cwd(), "projects");
const DEFAULT_PREFS_PATH = path.resolve(process.cwd(), "server", "tmp", "preferences.json");
const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

interface StoredPreferences {
  projectsDir?: string;
  recentDirs?: string[];
}

function getPrefsPath(): string {
  return process.env.TAYMING_PREFS_PATH
    ? path.resolve(process.env.TAYMING_PREFS_PATH)
    : DEFAULT_PREFS_PATH;
}

function readPreferences(): StoredPreferences {
  try {
    const p = getPrefsPath();
    if (!existsSync(p)) return {};
    const parsed = JSON.parse(readFileSync(p, "utf8")) as StoredPreferences;
    return {
      projectsDir: typeof parsed.projectsDir === "string" ? parsed.projectsDir : undefined,
      recentDirs: Array.isArray(parsed.recentDirs)
        ? parsed.recentDirs.filter((d): d is string => typeof d === "string" && d.trim().length > 0)
        : [],
    };
  } catch {
    return {};
  }
}

function writePreferences(prefs: StoredPreferences): void {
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
    !dirPath || !dirPath.trim()
      ? DEFAULT_PROJECTS_ROOT
      : path.resolve(dirPath.trim());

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
    projectsDir: isDefault ? undefined : target,
    recentDirs: recent,
  });

  return getProjectsLocationInfo();
}

export async function pickFolderNative(
  initialDir?: string
): Promise<{ cancelled: boolean; path?: string; supported: boolean; error?: string }> {
  const startDir = initialDir && existsSync(initialDir) ? path.resolve(initialDir) : getProjectsRoot();

  if (process.platform === "win32") {
    const escapedStart = startDir.replace(/'/g, "''");
    const psScript = [
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
      "Add-Type -AssemblyName System.Windows.Forms;",
      "[System.Windows.Forms.Application]::EnableVisualStyles();",
      "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; WindowState = 'Minimized' };",
      "$dialog = New-Object System.Windows.Forms.OpenFileDialog;",
      "$dialog.Title = 'Select folder for Tayming Bai saved projects';",
      `$dialog.InitialDirectory = '${escapedStart}';`,
      "$dialog.ValidateNames = $false;",
      "$dialog.CheckFileExists = $false;",
      "$dialog.CheckPathExists = $true;",
      "$dialog.FileName = 'Select Folder';",
      "$dialog.Filter = 'Folders|*.this.directory';",
      "$res = $dialog.ShowDialog($owner);",
      "$owner.Dispose();",
      "if ($res -eq [System.Windows.Forms.DialogResult]::OK) {",
      "  $selected = [System.IO.Path]::GetDirectoryName($dialog.FileName);",
      "  if ([string]::IsNullOrWhiteSpace($selected)) { $selected = $dialog.FileName }",
      "  Write-Output $selected;",
      "}",
    ].join(" ");

    return new Promise((resolve) => {
      const proc = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", psScript], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      let err = "";
      proc.stdout.on("data", (c) => {
        out += c.toString();
      });
      proc.stderr.on("data", (c) => {
        err += c.toString();
      });
      proc.on("error", (e) => resolve({ cancelled: true, supported: false, error: e.message }));
      proc.on("close", (code) => {
        const chosen = out.trim();
        if (code !== 0 && !chosen) {
          resolve({ cancelled: true, supported: true, error: err.trim() || undefined });
          return;
        }
        if (!chosen) {
          resolve({ cancelled: true, supported: true });
          return;
        }
        resolve({ cancelled: false, supported: true, path: chosen });
      });
    });
  }

  if (process.platform === "darwin") {
    return new Promise((resolve) => {
      const proc = spawn(
        "osascript",
        ["-e", 'POSIX path of (choose folder with prompt "Select folder for Tayming Bai projects")'],
        { stdio: ["ignore", "pipe", "pipe"] }
      );
      let out = "";
      proc.stdout.on("data", (c) => {
        out += c.toString();
      });
      proc.on("error", (e) => resolve({ cancelled: true, supported: false, error: e.message }));
      proc.on("close", (code) => {
        const chosen = out.trim();
        if (code !== 0 || !chosen) resolve({ cancelled: true, supported: true });
        else resolve({ cancelled: false, supported: true, path: chosen });
      });
    });
  }

  return {
    cancelled: true,
    supported: false,
    error: "Native folder picker is not available on this OS. Paste or type a folder path instead.",
  };
}

function assertValidProjectId(id: string): string {
  const trimmed = String(id || "").trim();
  if (!PROJECT_ID_RE.test(trimmed)) {
    throw new Error("Invalid project ID.");
  }
  return trimmed;
}

function getProjectDir(id: string): string {
  const validId = assertValidProjectId(id);
  return path.join(getProjectsRoot(), validId);
}

function ensureProjectsRoot(): string {
  const root = getProjectsRoot();
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true });
  }
  return root;
}

function writeProjectJsonAtomic(projectDir: string, data: ProjectData): void {
  const target = path.join(projectDir, "project.json");
  const tmp = path.join(projectDir, "project.json.tmp");
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, target);
}

function persistMediaSlot(
  mediaDir: string,
  slotPrefix: "audio" | "background" | "logo",
  asset: StoredAsset | undefined,
  previousMeta: SavedMediaMeta | undefined,
  shouldKeep: boolean
): SavedMediaMeta | undefined {
  if (!shouldKeep) {
    if (previousMeta) {
      const oldPath = path.join(mediaDir, previousMeta.fileName);
      if (existsSync(oldPath)) {
        try {
          unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    return undefined;
  }

  if (!asset) {
    return previousMeta;
  }

  const ext = path.extname(asset.originalName).replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
  const destFileName = `${slotPrefix}${ext}`;
  const destPath = path.join(mediaDir, destFileName);

  // If asset already points to this exact file on disk, reuse in place
  if (path.resolve(asset.filePath) !== path.resolve(destPath)) {
    if (previousMeta && previousMeta.fileName !== destFileName) {
      const oldPath = path.join(mediaDir, previousMeta.fileName);
      if (existsSync(oldPath)) {
        try {
          unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    copyFileSync(asset.filePath, destPath);
  }

  return {
    fileName: destFileName,
    originalName: asset.originalName,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    durationSec: asset.durationSec,
    sampleRate: asset.sampleRate,
    channels: asset.channels,
    width: asset.width,
    height: asset.height,
  };
}

function normalizeLoadedProject(raw: Partial<ProjectData>, fallbackId: string): ProjectData {
  return {
    id: raw.id || fallbackId,
    name: raw.name || "Untitled Project",
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    languageCode: raw.languageCode || DEFAULT_LANGUAGE_CODE,
    customLanguage: raw.customLanguage || "",
    pastedLyrics: raw.pastedLyrics || "",
    cues: Array.isArray(raw.cues) ? raw.cues : [],
    background: { ...DEFAULT_BACKGROUND_CONFIG, ...(raw.background ?? {}) },
    logo: { ...DEFAULT_LOGO_CONFIG, ...(raw.logo ?? {}) },
    style: {
      ...DEFAULT_LYRICS_STYLE,
      ...(raw.style ?? {}),
      textColorMode: raw.style?.textColorMode === "gradient" ? "gradient" : "solid",
      textGradientColors:
        Array.isArray(raw.style?.textGradientColors) && raw.style.textGradientColors.length >= 2
          ? raw.style.textGradientColors
          : DEFAULT_LYRICS_STYLE.textGradientColors,
      textGradientDirection:
        raw.style?.textGradientDirection === "vertical" ? "vertical" : "horizontal",
      shadowColor:
        typeof raw.style?.shadowColor === "string" && raw.style.shadowColor.trim()
          ? raw.style.shadowColor
          : DEFAULT_LYRICS_STYLE.shadowColor,
    },
    visualizer: { ...DEFAULT_VISUALIZER_CONFIG, ...(raw.visualizer ?? {}) },
    exportConfig: { ...DEFAULT_EXPORT_CONFIG, ...(raw.exportConfig ?? {}) },
    media: raw.media ?? {},
  };
}

export function listProjects(): ProjectSummary[] {
  const root = ensureProjectsRoot();
  const entries = readdirSync(root, { withFileTypes: true });
  const summaries: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !PROJECT_ID_RE.test(entry.name)) continue;
    const jsonPath = path.join(root, entry.name, "project.json");
    if (!existsSync(jsonPath)) continue;

    try {
      const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<ProjectData>;
      const proj = normalizeLoadedProject(raw, entry.name);
      summaries.push({
        id: proj.id,
        name: proj.name,
        updatedAt: proj.updatedAt,
        cueCount: proj.cues.length,
        audioName: proj.media.audio?.originalName,
        resolution: proj.exportConfig.resolution,
        aspectRatio: proj.exportConfig.aspectRatio,
      });
    } catch {
      // Skip corrupted folders without breaking listing
    }
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveProject(
  payload: SaveProjectPayload,
  existingId?: string
): Promise<LoadedProjectResponse> {
  ensureProjectsRoot();
  const isUpdate = Boolean(existingId);
  const id = existingId ? assertValidProjectId(existingId) : `proj_${randomUUID().slice(0, 12)}`;
  const projectDir = getProjectDir(id);
  const mediaDir = path.join(projectDir, "media");

  let existingProject: ProjectData | undefined;
  const jsonPath = path.join(projectDir, "project.json");
  if (isUpdate) {
    if (!existsSync(jsonPath)) {
      throw new Error("Project not found.");
    }
    existingProject = normalizeLoadedProject(
      JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<ProjectData>,
      id
    );
  }

  mkdirSync(mediaDir, { recursive: true });

  const audioAsset = getAsset(payload.audioAssetId);
  const bgAsset =
    payload.background.mode === "image" ? getAsset(payload.background.imageAssetId) : undefined;
  const logoAsset = payload.logo.enabled ? getAsset(payload.logo.assetId) : undefined;

  const audioMeta = persistMediaSlot(
    mediaDir,
    "audio",
    audioAsset,
    existingProject?.media.audio,
    Boolean(audioAsset || payload.audioAssetId)
  );
  const bgMeta = persistMediaSlot(
    mediaDir,
    "background",
    bgAsset,
    existingProject?.media.backgroundImage,
    payload.background.mode === "image" && Boolean(bgAsset || payload.background.imageAssetId)
  );
  const logoMeta = persistMediaSlot(
    mediaDir,
    "logo",
    logoAsset,
    existingProject?.media.logoImage,
    payload.logo.enabled && Boolean(logoAsset || payload.logo.assetId)
  );

  const now = new Date().toISOString();
  const { imageAssetId: _bgId, ...cleanBg } = payload.background;
  const { assetId: _logoId, ...cleanLogo } = payload.logo;

  const projectData: ProjectData = {
    id,
    name: String(payload.name || "Untitled Project").trim() || "Untitled Project",
    createdAt: existingProject?.createdAt || now,
    updatedAt: now,
    languageCode: payload.languageCode || DEFAULT_LANGUAGE_CODE,
    customLanguage: payload.customLanguage || "",
    pastedLyrics: payload.pastedLyrics || "",
    cues: Array.isArray(payload.cues) ? payload.cues : [],
    background: cleanBg,
    logo: cleanLogo,
    style: payload.style,
    visualizer: payload.visualizer,
    exportConfig: payload.exportConfig,
    media: {
      ...(audioMeta ? { audio: audioMeta } : {}),
      ...(bgMeta ? { backgroundImage: bgMeta } : {}),
      ...(logoMeta ? { logoImage: logoMeta } : {}),
    },
  };

  writeProjectJsonAtomic(projectDir, projectData);
  return mountProjectMedia(projectDir, projectData);
}

async function mountProjectMedia(
  projectDir: string,
  projectData: ProjectData
): Promise<LoadedProjectResponse> {
  const mediaDir = path.join(projectDir, "media");
  let mountedAudio = null;
  let mountedBg = null;
  let mountedLogo = null;

  if (projectData.media.audio) {
    const p = path.join(mediaDir, projectData.media.audio.fileName);
    if (existsSync(p)) {
      const stored = await registerExistingFile({
        filePath: p,
        originalName: projectData.media.audio.originalName,
        mimeType: projectData.media.audio.mimeType,
        kind: "audio",
        existingInfo: projectData.media.audio,
      });
      mountedAudio = toPublicAsset(stored);
    }
  }

  if (projectData.media.backgroundImage) {
    const p = path.join(mediaDir, projectData.media.backgroundImage.fileName);
    if (existsSync(p)) {
      const stored = await registerExistingFile({
        filePath: p,
        originalName: projectData.media.backgroundImage.originalName,
        mimeType: projectData.media.backgroundImage.mimeType,
        kind: "image",
        existingInfo: projectData.media.backgroundImage,
      });
      mountedBg = toPublicAsset(stored);
    }
  }

  if (projectData.media.logoImage) {
    const p = path.join(mediaDir, projectData.media.logoImage.fileName);
    if (existsSync(p)) {
      const stored = await registerExistingFile({
        filePath: p,
        originalName: projectData.media.logoImage.originalName,
        mimeType: projectData.media.logoImage.mimeType,
        kind: "logo",
        existingInfo: projectData.media.logoImage,
      });
      mountedLogo = toPublicAsset(stored);
    }
  }

  return {
    project: projectData,
    audioAsset: mountedAudio,
    bgAsset: mountedBg,
    logoAsset: mountedLogo,
  };
}

export async function loadProject(id: string): Promise<LoadedProjectResponse> {
  const projectDir = getProjectDir(id);
  const jsonPath = path.join(projectDir, "project.json");
  if (!existsSync(jsonPath)) {
    throw new Error("Project not found.");
  }

  const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<ProjectData>;
  const projectData = normalizeLoadedProject(raw, id);
  return mountProjectMedia(projectDir, projectData);
}

export async function duplicateProject(
  id: string,
  newName?: string
): Promise<LoadedProjectResponse> {
  const srcDir = getProjectDir(id);
  const jsonPath = path.join(srcDir, "project.json");
  if (!existsSync(jsonPath)) {
    throw new Error("Project not found.");
  }

  const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<ProjectData>;
  const src = normalizeLoadedProject(raw, id);

  const newId = `proj_${randomUUID().slice(0, 12)}`;
  const destDir = getProjectDir(newId);
  cpSync(srcDir, destDir, { recursive: true });

  const now = new Date().toISOString();
  const cloned: ProjectData = {
    ...src,
    id: newId,
    name: String(newName || `${src.name} (Copy)`).trim(),
    createdAt: now,
    updatedAt: now,
  };
  writeProjectJsonAtomic(destDir, cloned);
  return mountProjectMedia(destDir, cloned);
}

export function deleteProject(id: string): boolean {
  const projectDir = getProjectDir(id);
  if (!existsSync(projectDir)) return false;
  rmSync(projectDir, { recursive: true, force: true });
  return true;
}
