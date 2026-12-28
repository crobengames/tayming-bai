import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type {
  ExportConfig,
  LoadedProjectResponse,
  ProjectData,
  ProjectSummary,
  SavedMediaMeta,
  SaveProjectPayload,
} from "../../src/shared/types.js";
import {
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  getCurrentYearString,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
  stripMp4Extension,
} from "../../src/shared/types.js";
import {
  getAsset,
  registerExistingFile,
  toPublicAsset,
  type StoredAsset,
} from "./mediaStore.js";
import {
  getDefaultProjectsRoot,
  getProjectsLocationInfo,
  getProjectsRoot,
  setProjectsRoot,
} from "./preferencesStore.js";
import { pickFolderNative as pickFolderDialog } from "./nativeDialogs.js";

const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export { getDefaultProjectsRoot, getProjectsLocationInfo, getProjectsRoot, setProjectsRoot };

export async function pickFolderNative(
  initialDir?: string
): Promise<{ cancelled: boolean; path?: string; supported: boolean; error?: string }> {
  return pickFolderDialog({
    initialDir: initialDir || getProjectsRoot(),
    title: "Select folder for Tayming Bai saved projects",
  });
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
    background: (() => {
      const { imageAssetId: _bgId, ...normalizedBg } = normalizeBackgroundConfig(raw.background);
      return normalizedBg;
    })(),
    logo: (() => {
      const { assetId: _logoId, ...normalizedLogo } = normalizeLogoConfig(raw.logo);
      return normalizedLogo;
    })(),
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
    exportConfig: (() => {
      const rawExport: Partial<ExportConfig> = raw.exportConfig ?? {};
      const outputName = rawExport.outputName || DEFAULT_EXPORT_CONFIG.outputName;
      return {
        ...DEFAULT_EXPORT_CONFIG,
        ...rawExport,
        outputName,
        artist: typeof rawExport.artist === "string" ? rawExport.artist : "",
        title:
          typeof rawExport.title === "string"
            ? rawExport.title
            : stripMp4Extension(outputName),
        year:
          typeof rawExport.year === "string" ? rawExport.year : getCurrentYearString(),
      };
    })(),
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
