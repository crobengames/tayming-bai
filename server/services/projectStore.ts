import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type {
  AspectRatio,
  LoadedProjectResponse,
  MediaAsset,
  ProjectData,
  ProjectSummary,
  SavedProjectView,
  SaveProjectPayload,
  SaveProjectViewPayload,
} from "../../src/shared/types.js";
import {
  DEFAULT_LANGUAGE_CODE,
  normalizeExportConfig,
  normalizeTitleCardText,
} from "../../src/shared/types.js";
import {
  ASPECT_RATIO_FILE_SUFFIX,
  ASPECT_RATIOS,
} from "../../src/shared/aspectViews.js";
import {
  assertSafeChildPath,
  removePathSafeAsync,
  writeJsonAtomicAsync,
} from "./fsAtomic.js";
import { badRequest, notFound } from "./httpError.js";
import {
  flushManifest,
  getAsset,
  registerExistingFile,
  toPublicAsset,
} from "./mediaStore.js";
import {
  getDefaultProjectsRoot,
  getProjectsLocationInfo,
  getProjectsRoot,
  setProjectsRoot,
} from "./preferencesStore.js";
import { pickFolderNative as pickFolderDialog } from "./nativeDialogs.js";
import {
  cleanupOrphanedMediaFilesAsync,
  cloneSavedView,
  collectViewsMediaFiles,
  fillMissingAspectViews,
  mountViewsMedia,
  normalizeSavedView,
  persistBgClipAssetsAsync,
  persistCharBgAssetsAsync,
  persistMediaSlotAsync,
} from "./viewMediaStore.js";

const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const LIST_CONCURRENCY = 8;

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
    throw badRequest("Invalid project ID.");
  }
  return trimmed;
}

function getProjectDir(id: string): string {
  const validId = assertValidProjectId(id);
  return path.join(getProjectsRoot(), validId);
}

async function ensureProjectsRootAsync(): Promise<string> {
  const root = getProjectsRoot();
  await mkdir(root, { recursive: true });
  return root;
}

function collectProjectMediaFiles(project?: ProjectData): Set<string> {
  const files = collectViewsMediaFiles(project?.views);
  if (!project) return files;
  if (project.media?.audio?.fileName) files.add(project.media.audio.fileName);
  if (project.media?.backgroundImage?.fileName) files.add(project.media.backgroundImage.fileName);
  if (project.media?.logoImage?.fileName) files.add(project.media.logoImage.fileName);
  return files;
}

function normalizeLoadedProject(raw: Partial<ProjectData>, fallbackId: string): ProjectData {
  const exportConfig = normalizeExportConfig(raw.exportConfig);
  const activeRatio = exportConfig.aspectRatio;
  const topLevelView = normalizeSavedView({
    customized: true,
    background: raw.background,
    particles: raw.particles,
    logo: raw.logo,
    style: raw.style,
    visualizer: raw.visualizer,
    titleCard: raw.titleCard,
    endCard: raw.endCard,
    layerOrder: raw.layerOrder,
    media: {
      backgroundImage: raw.media?.backgroundImage,
      logoImage: raw.media?.logoImage,
    },
  });

  let views: Record<AspectRatio, SavedProjectView>;
  if (raw.views && typeof raw.views === "object") {
    const partial: Partial<Record<AspectRatio, SavedProjectView>> = {};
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
      }
    }
    views = fillMissingAspectViews(partial, activeRatio, topLevelView);
  } else {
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
    titleCardText: normalizeTitleCardText(raw.titleCardText),
    endCardText: normalizeTitleCardText(raw.endCardText),
    background: activeView.background,
    particles: activeView.particles,
    logo: activeView.logo,
    style: activeView.style,
    visualizer: activeView.visualizer,
    titleCard: activeView.titleCard,
    endCard: activeView.endCard,
    layerOrder: activeView.layerOrder,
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

function extractProjectSummary(raw: Partial<ProjectData>, fallbackId: string): ProjectSummary {
  const exportConfig = normalizeExportConfig(raw.exportConfig);
  const activeRatio = exportConfig.aspectRatio;
  const customizedRatios =
    raw.views && typeof raw.views === "object"
      ? ASPECT_RATIOS.filter((r) => Boolean(raw.views?.[r]?.customized))
      : [activeRatio];

  return {
    id: raw.id || fallbackId,
    name: raw.name || "Untitled Project",
    updatedAt: raw.updatedAt || new Date().toISOString(),
    cueCount: Array.isArray(raw.cues) ? raw.cues.length : 0,
    audioName: raw.media?.audio?.originalName,
    resolution: exportConfig.resolution,
    aspectRatio: activeRatio,
    customizedRatios,
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const root = await ensureProjectsRootAsync();
  const entries = await readdir(root, { withFileTypes: true });
  const candidateNames = entries
    .filter((entry) => entry.isDirectory() && PROJECT_ID_RE.test(entry.name))
    .map((entry) => entry.name);

  const summaries: ProjectSummary[] = [];
  for (let i = 0; i < candidateNames.length; i += LIST_CONCURRENCY) {
    const batch = candidateNames.slice(i, i + LIST_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (dirName) => {
        const jsonPath = path.join(root, dirName, "project.json");
        if (!existsSync(jsonPath)) return null;
        try {
          const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<ProjectData>;
          return extractProjectSummary(raw, dirName);
        } catch {
          // Skip corrupted folders without breaking listing
          return null;
        }
      })
    );
    for (const item of results) {
      if (item) summaries.push(item);
    }
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveProject(
  payload: SaveProjectPayload,
  existingId?: string
): Promise<LoadedProjectResponse> {
  await ensureProjectsRootAsync();
  const isUpdate = Boolean(existingId);
  const id = existingId ? assertValidProjectId(existingId) : `proj_${randomUUID().slice(0, 12)}`;
  const projectDir = getProjectDir(id);
  const mediaDir = path.join(projectDir, "media");
  const jsonPath = path.join(projectDir, "project.json");

  let existingProject: ProjectData | undefined;
  if (isUpdate) {
    if (!existsSync(jsonPath)) {
      throw notFound("Project not found.");
    }
    existingProject = normalizeLoadedProject(
      JSON.parse(await readFile(jsonPath, "utf8")) as Partial<ProjectData>,
      id
    );
  }

  await mkdir(mediaDir, { recursive: true });

  const exportConfig = normalizeExportConfig(payload.exportConfig);
  const activeRatio = exportConfig.aspectRatio;

  const audioAsset = getAsset(payload.audioAssetId);
  const audioMeta = await persistMediaSlotAsync(
    mediaDir,
    "audio",
    audioAsset,
    existingProject?.media.audio,
    Boolean(audioAsset || payload.audioAssetId)
  );

  const incomingViews = {} as Record<AspectRatio, SaveProjectViewPayload>;
  for (const ratio of ASPECT_RATIOS) {
    const rawView = payload.views?.[ratio];
    incomingViews[ratio] = rawView ?? {
      customized: ratio === activeRatio,
      background: payload.background,
      particles: payload.particles,
      logo: payload.logo,
      style: payload.style,
      visualizer: payload.visualizer,
      titleCard: payload.titleCard,
      endCard: payload.endCard,
      layerOrder: payload.layerOrder,
    };
  }

  const partialSaved: Partial<Record<AspectRatio, SavedProjectView>> = {};
  await Promise.all(
    ASPECT_RATIOS.map(async (ratio) => {
      const viewPayload = incomingViews[ratio];
      if (!viewPayload.customized && ratio !== activeRatio) {
        return;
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

      const [bgMeta, bgClipImages, logoMeta, charBgImages] = await Promise.all([
        persistMediaSlotAsync(
          mediaDir,
          `background_${suffix}`,
          bgAsset,
          fallbackPrevBg,
          Boolean(bgAsset || viewPayload.background.imageAssetId)
        ),
        persistBgClipAssetsAsync(
          mediaDir,
          suffix,
          viewPayload.background,
          prevViewMedia?.backgroundClipImages,
          true
        ),
        persistMediaSlotAsync(
          mediaDir,
          `logo_${suffix}`,
          logoAsset,
          fallbackPrevLogo,
          Boolean(logoAsset || viewPayload.logo.assetId)
        ),
        persistCharBgAssetsAsync(mediaDir, suffix, viewPayload, prevViewMedia?.charBgImages),
      ]);

      partialSaved[ratio] = normalizeSavedView({
        customized: viewPayload.customized,
        background: viewPayload.background,
        particles: viewPayload.particles,
        logo: viewPayload.logo,
        style: viewPayload.style,
        visualizer: viewPayload.visualizer,
        titleCard: viewPayload.titleCard,
        endCard: viewPayload.endCard,
        layerOrder: viewPayload.layerOrder,
        media:
          bgMeta || bgClipImages || logoMeta || charBgImages
            ? {
                ...(bgMeta ? { backgroundImage: bgMeta } : {}),
                ...(bgClipImages ? { backgroundClipImages: bgClipImages } : {}),
                ...(logoMeta ? { logoImage: logoMeta } : {}),
                ...(charBgImages ? { charBgImages } : {}),
              }
            : undefined,
      });
    })
  );

  const savedViews = fillMissingAspectViews(
    partialSaved,
    activeRatio,
    normalizeSavedView({ customized: false })
  );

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
    titleCardText: normalizeTitleCardText(payload.titleCardText),
    endCardText: normalizeTitleCardText(payload.endCardText),
    background: activeSavedView.background,
    particles: activeSavedView.particles,
    logo: activeSavedView.logo,
    style: activeSavedView.style,
    visualizer: activeSavedView.visualizer,
    titleCard: activeSavedView.titleCard,
    endCard: activeSavedView.endCard,
    layerOrder: activeSavedView.layerOrder,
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

  await writeJsonAtomicAsync(jsonPath, projectData);
  await cleanupOrphanedMediaFilesAsync(
    mediaDir,
    collectProjectMediaFiles(existingProject),
    collectProjectMediaFiles(projectData)
  );

  return mountProjectMedia(projectDir, projectData);
}

async function mountProjectMedia(
  projectDir: string,
  projectData: ProjectData
): Promise<LoadedProjectResponse> {
  const mediaDir = path.join(projectDir, "media");
  let mountedAudio: MediaAsset | null = null;

  if (projectData.media.audio) {
    const safeAudioPath = assertSafeChildPath(mediaDir, projectData.media.audio.fileName);
    if (existsSync(safeAudioPath)) {
      const stored = await registerExistingFile({
        filePath: safeAudioPath,
        originalName: projectData.media.audio.originalName,
        mimeType: projectData.media.audio.mimeType,
        kind: "audio",
        existingInfo: projectData.media.audio,
        deferSave: true,
      });
      mountedAudio = toPublicAsset(stored);
    }
  }

  const viewAssets = await mountViewsMedia(mediaDir, projectData.views!, {
    activeRatio: projectData.exportConfig.aspectRatio,
    backgroundImage: projectData.media.backgroundImage,
    logoImage: projectData.media.logoImage,
  });
  flushManifest();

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
    throw notFound("Project not found.");
  }

  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<ProjectData>;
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
    throw notFound("Project not found.");
  }

  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<ProjectData>;
  const src = normalizeLoadedProject(raw, id);

  const newId = `proj_${randomUUID().slice(0, 12)}`;
  const destDir = getProjectDir(newId);
  await cp(srcDir, destDir, { recursive: true });

  const now = new Date().toISOString();
  const cloned: ProjectData = {
    ...src,
    id: newId,
    name: String(newName || `${src.name} (Copy)`).trim(),
    createdAt: now,
    updatedAt: now,
  };
  await writeJsonAtomicAsync(path.join(destDir, "project.json"), cloned);
  return mountProjectMedia(destDir, cloned);
}

export async function deleteProject(id: string): Promise<boolean> {
  const projectDir = getProjectDir(id);
  if (!existsSync(projectDir)) return false;
  await removePathSafeAsync(projectDir);
  return true;
}
