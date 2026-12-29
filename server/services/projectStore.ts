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
  AspectRatio,
  LoadedProjectResponse,
  LoadedProjectViewAssets,
  MediaAsset,
  ProjectData,
  ProjectSummary,
  SavedMediaMeta,
  SavedProjectView,
  SaveProjectPayload,
  SaveProjectViewPayload,
} from "../../src/shared/types.js";
import {
  DEFAULT_LANGUAGE_CODE,
  normalizeBackgroundConfig,
  normalizeExportConfig,
  normalizeLogoConfig,
  normalizeLyricsStyleConfig,
  normalizeVisualizerConfig,
} from "../../src/shared/types.js";
import {
  ASPECT_RATIO_FILE_SUFFIX,
  ASPECT_RATIOS,
} from "../../src/shared/aspectViews.js";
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
  slotPrefix: string,
  asset: StoredAsset | undefined,
  previousMeta: SavedMediaMeta | undefined,
  shouldKeep: boolean
): SavedMediaMeta | undefined {
  if (!shouldKeep) {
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

function collectProjectMediaFiles(project?: ProjectData): Set<string> {
  const files = new Set<string>();
  if (!project) return files;
  if (project.media?.audio?.fileName) files.add(project.media.audio.fileName);
  if (project.media?.backgroundImage?.fileName) files.add(project.media.backgroundImage.fileName);
  if (project.media?.logoImage?.fileName) files.add(project.media.logoImage.fileName);
  if (project.views) {
    for (const ratio of ASPECT_RATIOS) {
      const v = project.views[ratio];
      if (v?.media?.backgroundImage?.fileName) files.add(v.media.backgroundImage.fileName);
      if (v?.media?.logoImage?.fileName) files.add(v.media.logoImage.fileName);
    }
  }
  return files;
}

function cloneSavedView(view: SavedProjectView, customized: boolean): SavedProjectView {
  return {
    customized,
    background: { ...view.background },
    logo: { ...view.logo },
    style: {
      ...view.style,
      textGradientColors: [...view.style.textGradientColors],
    },
    visualizer: {
      ...view.visualizer,
      gradientColors: [...view.visualizer.gradientColors],
    },
    media: view.media
      ? {
          ...(view.media.backgroundImage ? { backgroundImage: { ...view.media.backgroundImage } } : {}),
          ...(view.media.logoImage ? { logoImage: { ...view.media.logoImage } } : {}),
        }
      : undefined,
  };
}

function normalizeSavedView(
  rawView: Partial<SavedProjectView> | undefined,
  fallbackMedia?: { backgroundImage?: SavedMediaMeta; logoImage?: SavedMediaMeta }
): SavedProjectView {
  const { imageAssetId: _bgId, ...normalizedBg } = normalizeBackgroundConfig(rawView?.background);
  const { assetId: _logoId, ...normalizedLogo } = normalizeLogoConfig(rawView?.logo);
  const bgMeta = rawView?.media?.backgroundImage ?? fallbackMedia?.backgroundImage;
  const logoMeta = rawView?.media?.logoImage ?? fallbackMedia?.logoImage;

  return {
    customized: Boolean(rawView?.customized),
    background: normalizedBg,
    logo: normalizedLogo,
    style: normalizeLyricsStyleConfig(rawView?.style),
    visualizer: normalizeVisualizerConfig(rawView?.visualizer),
    media:
      bgMeta || logoMeta
        ? {
            ...(bgMeta ? { backgroundImage: bgMeta } : {}),
            ...(logoMeta ? { logoImage: logoMeta } : {}),
          }
        : undefined,
  };
}

function normalizeLoadedProject(raw: Partial<ProjectData>, fallbackId: string): ProjectData {
  const exportConfig = normalizeExportConfig(raw.exportConfig);
  const activeRatio = exportConfig.aspectRatio;
  const topLevelView = normalizeSavedView(
    {
      customized: true,
      background: raw.background,
      logo: raw.logo,
      style: raw.style,
      visualizer: raw.visualizer,
      media: {
        backgroundImage: raw.media?.backgroundImage,
        logoImage: raw.media?.logoImage,
      },
    }
  );

  let views: Record<AspectRatio, SavedProjectView>;
  if (raw.views && typeof raw.views === "object") {
    const partial = {} as Record<AspectRatio, SavedProjectView>;
    const missingRatios: AspectRatio[] = [];
    for (const ratio of ASPECT_RATIOS) {
      const rv = raw.views[ratio];
      if (rv) {
        partial[ratio] = normalizeSavedView(
          rv,
          ratio === activeRatio
            ? {
                backgroundImage: raw.media?.backgroundImage,
                logoImage: raw.media?.logoImage,
              }
            : undefined
        );
      } else {
        missingRatios.push(ratio);
      }
    }

    const seedSource =
      (partial[activeRatio]?.customized ? partial[activeRatio] : undefined) ??
      ASPECT_RATIOS.map((r) => partial[r]).find((v) => v?.customized) ??
      partial[activeRatio] ??
      topLevelView;

    for (const ratio of missingRatios) {
      partial[ratio] = cloneSavedView(seedSource, false);
    }
    views = partial;
  } else {
    // Legacy project without `views`: active ratio holds the saved view, siblings mirror it unedited
    views = {
      "16:9": cloneSavedView(topLevelView, activeRatio === "16:9"),
      "9:16": cloneSavedView(topLevelView, activeRatio === "9:16"),
      "1:1": cloneSavedView(topLevelView, activeRatio === "1:1"),
    };
  }

  const activeView = views[activeRatio];

  return {
    id: raw.id || fallbackId,
    name: raw.name || "Untitled Project",
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    languageCode: raw.languageCode || DEFAULT_LANGUAGE_CODE,
    customLanguage: raw.customLanguage || "",
    pastedLyrics: raw.pastedLyrics || "",
    cues: Array.isArray(raw.cues) ? raw.cues : [],
    background: activeView.background,
    logo: activeView.logo,
    style: activeView.style,
    visualizer: activeView.visualizer,
    exportConfig,
    views,
    media: {
      ...(raw.media?.audio ? { audio: raw.media.audio } : {}),
      ...(activeView.media?.backgroundImage
        ? { backgroundImage: activeView.media.backgroundImage }
        : {}),
      ...(activeView.media?.logoImage ? { logoImage: activeView.media.logoImage } : {}),
    },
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
      const customizedRatios = ASPECT_RATIOS.filter((r) => proj.views?.[r]?.customized);
      summaries.push({
        id: proj.id,
        name: proj.name,
        updatedAt: proj.updatedAt,
        cueCount: proj.cues.length,
        audioName: proj.media.audio?.originalName,
        resolution: proj.exportConfig.resolution,
        aspectRatio: proj.exportConfig.aspectRatio,
        customizedRatios,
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

  const exportConfig = normalizeExportConfig(payload.exportConfig);
  const activeRatio = exportConfig.aspectRatio;

  const audioAsset = getAsset(payload.audioAssetId);
  const audioMeta = persistMediaSlot(
    mediaDir,
    "audio",
    audioAsset,
    existingProject?.media.audio,
    Boolean(audioAsset || payload.audioAssetId)
  );

  // Build incoming per-view payloads (falling back to top-level fields if caller omitted `views`)
  const incomingViews = {} as Record<AspectRatio, SaveProjectViewPayload>;
  for (const ratio of ASPECT_RATIOS) {
    const rawView = payload.views?.[ratio];
    if (rawView) {
      incomingViews[ratio] = rawView;
    } else {
      incomingViews[ratio] = {
        customized: ratio === activeRatio,
        background: payload.background,
        logo: payload.logo,
        style: payload.style,
        visualizer: payload.visualizer,
      };
    }
  }

  // Persist isolated media files for each customized view (plus the active view)
  const savedViews = {} as Record<AspectRatio, SavedProjectView>;
  for (const ratio of ASPECT_RATIOS) {
    const viewPayload = incomingViews[ratio];
    if (!viewPayload.customized && ratio !== activeRatio) {
      continue;
    }

    const suffix = ASPECT_RATIO_FILE_SUFFIX[ratio];
    const bgAsset = getAsset(viewPayload.background.imageAssetId);
    const logoAsset = getAsset(viewPayload.logo.assetId);
    const prevViewMedia = existingProject?.views?.[ratio]?.media;
    const fallbackPrevBg =
      prevViewMedia?.backgroundImage ??
      (ratio === existingProject?.exportConfig.aspectRatio
        ? existingProject?.media.backgroundImage
        : undefined);
    const fallbackPrevLogo =
      prevViewMedia?.logoImage ??
      (ratio === existingProject?.exportConfig.aspectRatio
        ? existingProject?.media.logoImage
        : undefined);

    const bgMeta = persistMediaSlot(
      mediaDir,
      `background_${suffix}`,
      bgAsset,
      fallbackPrevBg,
      Boolean(bgAsset || viewPayload.background.imageAssetId)
    );
    const logoMeta = persistMediaSlot(
      mediaDir,
      `logo_${suffix}`,
      logoAsset,
      fallbackPrevLogo,
      Boolean(logoAsset || viewPayload.logo.assetId)
    );

    const { imageAssetId: _bgId, ...cleanBg } = viewPayload.background;
    const { assetId: _logoId, ...cleanLogo } = viewPayload.logo;
    savedViews[ratio] = {
      customized: viewPayload.customized,
      background: cleanBg,
      logo: cleanLogo,
      style: viewPayload.style,
      visualizer: viewPayload.visualizer,
      media:
        bgMeta || logoMeta
          ? {
              ...(bgMeta ? { backgroundImage: bgMeta } : {}),
              ...(logoMeta ? { logoImage: logoMeta } : {}),
            }
          : undefined,
    };
  }

  // Unedited non-active views inherit from the active view (or first customized view)
  const seedView = savedViews[activeRatio]?.customized
    ? savedViews[activeRatio]
    : (ASPECT_RATIOS.map((r) => savedViews[r]).find((v) => v?.customized) ??
      savedViews[activeRatio]);

  for (const ratio of ASPECT_RATIOS) {
    if (!savedViews[ratio]) {
      savedViews[ratio] = cloneSavedView(seedView, false);
    }
  }

  const activeSavedView = savedViews[activeRatio];
  const now = new Date().toISOString();

  const projectData: ProjectData = {
    id,
    name: String(payload.name || "Untitled Project").trim() || "Untitled Project",
    createdAt: existingProject?.createdAt || now,
    updatedAt: now,
    languageCode: payload.languageCode || DEFAULT_LANGUAGE_CODE,
    customLanguage: payload.customLanguage || "",
    pastedLyrics: payload.pastedLyrics || "",
    cues: Array.isArray(payload.cues) ? payload.cues : [],
    background: activeSavedView.background,
    logo: activeSavedView.logo,
    style: activeSavedView.style,
    visualizer: activeSavedView.visualizer,
    exportConfig,
    views: savedViews,
    media: {
      ...(audioMeta ? { audio: audioMeta } : {}),
      ...(activeSavedView.media?.backgroundImage
        ? { backgroundImage: activeSavedView.media.backgroundImage }
        : {}),
      ...(activeSavedView.media?.logoImage ? { logoImage: activeSavedView.media.logoImage } : {}),
    },
  };

  writeProjectJsonAtomic(projectDir, projectData);

  // Clean up any previously saved media files that are no longer referenced by any view
  const prevFiles = collectProjectMediaFiles(existingProject);
  const nextFiles = collectProjectMediaFiles(projectData);
  for (const oldFile of prevFiles) {
    if (!nextFiles.has(oldFile)) {
      const oldPath = path.join(mediaDir, oldFile);
      if (existsSync(oldPath)) {
        try {
          unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  return mountProjectMedia(projectDir, projectData);
}

async function mountProjectMedia(
  projectDir: string,
  projectData: ProjectData
): Promise<LoadedProjectResponse> {
  const mediaDir = path.join(projectDir, "media");
  let mountedAudio: MediaAsset | null = null;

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

  const mountedCache = new Map<string, MediaAsset>();
  const mountMeta = async (
    meta: SavedMediaMeta | undefined,
    kind: "image" | "logo"
  ): Promise<MediaAsset | null> => {
    if (!meta) return null;
    const cacheKey = `${kind}:${meta.fileName}`;
    const cached = mountedCache.get(cacheKey);
    if (cached) return cached;

    const p = path.join(mediaDir, meta.fileName);
    if (!existsSync(p)) return null;

    const stored = await registerExistingFile({
      filePath: p,
      originalName: meta.originalName,
      mimeType: meta.mimeType,
      kind,
      existingInfo: meta,
    });
    const pub = toPublicAsset(stored);
    mountedCache.set(cacheKey, pub);
    return pub;
  };

  const viewAssets = {} as Record<AspectRatio, LoadedProjectViewAssets>;
  for (const ratio of ASPECT_RATIOS) {
    const v = projectData.views?.[ratio];
    const bgMeta =
      v?.media?.backgroundImage ??
      (ratio === projectData.exportConfig.aspectRatio
        ? projectData.media.backgroundImage
        : undefined);
    const logoMeta =
      v?.media?.logoImage ??
      (ratio === projectData.exportConfig.aspectRatio ? projectData.media.logoImage : undefined);

    viewAssets[ratio] = {
      bgAsset: await mountMeta(bgMeta, "image"),
      logoAsset: await mountMeta(logoMeta, "logo"),
    };
  }

  const activeAssets = viewAssets[projectData.exportConfig.aspectRatio];

  return {
    project: projectData,
    audioAsset: mountedAudio,
    bgAsset: activeAssets?.bgAsset ?? null,
    logoAsset: activeAssets?.logoAsset ?? null,
    viewAssets,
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
