import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  normalizeExportConfig,
  normalizeTitleCardText,
  type AspectRatio,
  type LoadedPresetResponse,
  type LoadedPresetViewAssets,
  type PresetData,
  type PresetSummary,
  type SavedPresetView,
  type SavePresetPayload,
} from "../../src/shared/types.js";
import {
  ASPECT_RATIO_FILE_SUFFIX,
  ASPECT_RATIOS,
} from "../../src/shared/aspectViews.js";
import {
  BUILTIN_PRESETS,
  buildPresetSummary,
  getBuiltInPresetById,
  isBuiltInPresetId,
} from "../../src/shared/presets.js";
import { removePathSafeAsync, writeJsonAtomicAsync } from "./fsAtomic.js";
import { badRequest, notFound } from "./httpError.js";
import { getAsset } from "./mediaStore.js";
import {
  getDefaultPresetId,
  getDefaultPresetsRoot,
  getPresetsLocationInfo,
  getPresetsRoot,
  setDefaultPresetId,
  setPresetsRoot,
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

const PRESET_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const LIST_CONCURRENCY = 8;

export {
  getDefaultPresetId,
  getDefaultPresetsRoot,
  getPresetsLocationInfo,
  getPresetsRoot,
  setPresetsRoot,
};

export async function pickPresetsFolderNative(
  initialDir?: string
): Promise<{ cancelled: boolean; path?: string; supported: boolean; error?: string }> {
  return pickFolderDialog({
    initialDir: initialDir || getPresetsRoot(),
    title: "Select folder for Tayming Bai saved presets",
  });
}

function assertValidUserPresetId(id: string): string {
  const trimmed = String(id || "").trim();
  if (isBuiltInPresetId(trimmed)) {
    throw badRequest("Built-in presets are read-only.");
  }
  if (!PRESET_ID_RE.test(trimmed)) {
    throw badRequest("Invalid preset ID.");
  }
  return trimmed;
}

function getPresetDir(id: string): string {
  const validId = assertValidUserPresetId(id);
  return path.join(getPresetsRoot(), validId);
}

async function ensurePresetsRootAsync(): Promise<string> {
  const root = getPresetsRoot();
  await mkdir(root, { recursive: true });
  return root;
}

function normalizeLoadedPreset(raw: Partial<PresetData>, fallbackId: string): PresetData {
  const { resolution, aspectRatio } = normalizeExportConfig({
    resolution: raw.resolution,
    aspectRatio: raw.aspectRatio,
  });
  const fallbackView = normalizeSavedView({ customized: true });

  const partial: Partial<Record<AspectRatio, SavedPresetView>> = {};
  for (const ratio of ASPECT_RATIOS) {
    const rv = raw.views?.[ratio];
    if (rv) {
      partial[ratio] = normalizeSavedView(rv);
    }
  }
  const views = fillMissingAspectViews(partial, aspectRatio, fallbackView);

  const now = new Date().toISOString();
  return {
    id: raw.id || fallbackId,
    name: String(raw.name || "Untitled Preset").trim() || "Untitled Preset",
    description:
      typeof raw.description === "string" && raw.description.trim()
        ? raw.description.trim()
        : undefined,
    builtIn: false,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    resolution,
    aspectRatio,
    ...(raw.endCardText ? { endCardText: normalizeTitleCardText(raw.endCardText) } : {}),
    views,
  };
}

function createEmptyViewAssets(): Record<AspectRatio, LoadedPresetViewAssets> {
  return {
    "16:9": { bgAsset: null, logoAsset: null },
    "9:16": { bgAsset: null, logoAsset: null },
    "1:1": { bgAsset: null, logoAsset: null },
  };
}

export async function listPresets(): Promise<{
  presets: PresetSummary[];
  defaultPresetId: string | null;
}> {
  const root = await ensurePresetsRootAsync();
  const rawDefaultId = getDefaultPresetId();
  const entries = await readdir(root, { withFileTypes: true });
  const candidateNames = entries
    .filter((entry) => entry.isDirectory() && PRESET_ID_RE.test(entry.name))
    .map((entry) => entry.name);

  const userPresets: PresetData[] = [];
  for (let i = 0; i < candidateNames.length; i += LIST_CONCURRENCY) {
    const batch = candidateNames.slice(i, i + LIST_CONCURRENCY);
    const loaded = await Promise.all(
      batch.map(async (dirName) => {
        const jsonPath = path.join(root, dirName, "preset.json");
        if (!existsSync(jsonPath)) return null;
        try {
          const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<PresetData>;
          return normalizeLoadedPreset(raw, dirName);
        } catch {
          // Skip corrupted preset folders without breaking listing
          return null;
        }
      })
    );
    for (const item of loaded) {
      if (item) userPresets.push(item);
    }
  }

  userPresets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const validIds = new Set<string>([
    ...userPresets.map((p) => p.id),
    ...BUILTIN_PRESETS.map((p) => p.id),
  ]);
  const effectiveDefaultId = rawDefaultId && validIds.has(rawDefaultId) ? rawDefaultId : null;

  const summaries: PresetSummary[] = [
    ...userPresets.map((p) => buildPresetSummary(p, effectiveDefaultId)),
    ...BUILTIN_PRESETS.map((p) => buildPresetSummary(p, effectiveDefaultId)),
  ];

  return { presets: summaries, defaultPresetId: effectiveDefaultId };
}

export function updateDefaultPreset(presetId: string | null): string | null {
  if (!presetId || !presetId.trim()) {
    return setDefaultPresetId(null);
  }
  const trimmed = presetId.trim();
  if (isBuiltInPresetId(trimmed)) {
    if (!getBuiltInPresetById(trimmed)) {
      throw notFound("Built-in preset not found.");
    }
    return setDefaultPresetId(trimmed);
  }
  const presetDir = getPresetDir(trimmed);
  if (!existsSync(path.join(presetDir, "preset.json"))) {
    throw notFound("Preset not found.");
  }
  return setDefaultPresetId(trimmed);
}

export async function loadPreset(id: string): Promise<LoadedPresetResponse> {
  const trimmed = String(id || "").trim();
  if (isBuiltInPresetId(trimmed)) {
    const builtIn = getBuiltInPresetById(trimmed);
    if (!builtIn) {
      throw notFound("Preset not found.");
    }
    return {
      preset: builtIn,
      viewAssets: createEmptyViewAssets(),
    };
  }

  const presetDir = getPresetDir(trimmed);
  const jsonPath = path.join(presetDir, "preset.json");
  if (!existsSync(jsonPath)) {
    throw notFound("Preset not found.");
  }

  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<PresetData>;
  const preset = normalizeLoadedPreset(raw, trimmed);
  const viewAssets = await mountViewsMedia(path.join(presetDir, "media"), preset.views);

  return { preset, viewAssets };
}

export async function savePreset(
  payload: SavePresetPayload,
  existingId?: string
): Promise<LoadedPresetResponse> {
  await ensurePresetsRootAsync();
  const isUpdate = Boolean(existingId);
  const id = existingId ? assertValidUserPresetId(existingId) : `preset_${randomUUID().slice(0, 12)}`;
  const presetDir = getPresetDir(id);
  const mediaDir = path.join(presetDir, "media");
  const jsonPath = path.join(presetDir, "preset.json");

  let existingPreset: PresetData | undefined;
  if (isUpdate) {
    if (!existsSync(jsonPath)) {
      throw notFound("Preset not found.");
    }
    existingPreset = normalizeLoadedPreset(
      JSON.parse(await readFile(jsonPath, "utf8")) as Partial<PresetData>,
      id
    );
  }

  await mkdir(mediaDir, { recursive: true });

  const { resolution, aspectRatio } = normalizeExportConfig({
    resolution: payload.resolution,
    aspectRatio: payload.aspectRatio,
  });
  const includeBgImage = payload.includeBackgroundImage !== false;
  const includeLogoImage = payload.includeLogoImage !== false;

  const partialSaved: Partial<Record<AspectRatio, SavedPresetView>> = {};

  await Promise.all(
    ASPECT_RATIOS.map(async (ratio) => {
      const viewPayload = payload.views?.[ratio];
      if (!viewPayload || (!viewPayload.customized && ratio !== aspectRatio)) {
        return;
      }

      const suffix = ASPECT_RATIO_FILE_SUFFIX[ratio];
      const bgAsset = includeBgImage ? getAsset(viewPayload.background.imageAssetId) : undefined;
      const logoAsset = includeLogoImage ? getAsset(viewPayload.logo.assetId) : undefined;
      const prevMedia = existingPreset?.views?.[ratio]?.media;

      const [bgMeta, bgClipImages, logoMeta, charBgImages] = await Promise.all([
        persistMediaSlotAsync(
          mediaDir,
          `background_${suffix}`,
          bgAsset,
          prevMedia?.backgroundImage,
          includeBgImage && Boolean(bgAsset || viewPayload.background.imageAssetId)
        ),
        persistBgClipAssetsAsync(
          mediaDir,
          suffix,
          viewPayload.background,
          prevMedia?.backgroundClipImages,
          includeBgImage
        ),
        persistMediaSlotAsync(
          mediaDir,
          `logo_${suffix}`,
          logoAsset,
          prevMedia?.logoImage,
          includeLogoImage && Boolean(logoAsset || viewPayload.logo.assetId)
        ),
        persistCharBgAssetsAsync(mediaDir, suffix, viewPayload, prevMedia?.charBgImages),
      ]);

      partialSaved[ratio] = normalizeSavedView({
        customized: viewPayload.customized,
        background: includeBgImage
          ? viewPayload.background
          : {
              ...viewPayload.background,
              imageAssetId: undefined,
              ...(viewPayload.background.clips
                ? {
                    clips: viewPayload.background.clips.map((c) => ({
                      ...c,
                      imageAssetId: undefined,
                      mode: "color" as const,
                    })),
                  }
                : {}),
            },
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
    aspectRatio,
    normalizeSavedView({ customized: false })
  );

  const now = new Date().toISOString();
  const presetData: PresetData = {
    id,
    name: String(payload.name || "Untitled Preset").trim() || "Untitled Preset",
    description:
      typeof payload.description === "string" && payload.description.trim()
        ? payload.description.trim()
        : existingPreset?.description,
    builtIn: false,
    createdAt: existingPreset?.createdAt || now,
    updatedAt: now,
    resolution,
    aspectRatio,
    ...(payload.endCardText
      ? { endCardText: normalizeTitleCardText(payload.endCardText) }
      : existingPreset?.endCardText
        ? { endCardText: existingPreset.endCardText }
        : {}),
    views: savedViews,
  };

  await writeJsonAtomicAsync(jsonPath, presetData);
  await cleanupOrphanedMediaFilesAsync(
    mediaDir,
    collectViewsMediaFiles(existingPreset?.views),
    collectViewsMediaFiles(presetData.views)
  );

  const viewAssets = await mountViewsMedia(mediaDir, presetData.views);
  return { preset: presetData, viewAssets };
}

export async function renamePreset(id: string, newName: string): Promise<LoadedPresetResponse> {
  const presetDir = getPresetDir(id);
  const jsonPath = path.join(presetDir, "preset.json");
  if (!existsSync(jsonPath)) {
    throw notFound("Preset not found.");
  }

  const cleanName = String(newName || "").trim();
  if (!cleanName) {
    throw badRequest("Preset name cannot be empty.");
  }

  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<PresetData>;
  const existing = normalizeLoadedPreset(raw, id);
  const updated: PresetData = {
    ...existing,
    name: cleanName,
    updatedAt: new Date().toISOString(),
  };

  await writeJsonAtomicAsync(jsonPath, updated);
  const viewAssets = await mountViewsMedia(path.join(presetDir, "media"), updated.views);
  return { preset: updated, viewAssets };
}

export async function duplicatePreset(
  id: string,
  newName?: string
): Promise<LoadedPresetResponse> {
  await ensurePresetsRootAsync();
  const trimmed = String(id || "").trim();
  const now = new Date().toISOString();
  const newId = `preset_${randomUUID().slice(0, 12)}`;
  const destDir = getPresetDir(newId);

  if (isBuiltInPresetId(trimmed)) {
    const builtIn = getBuiltInPresetById(trimmed);
    if (!builtIn) {
      throw notFound("Preset not found.");
    }
    await mkdir(path.join(destDir, "media"), { recursive: true });
    const clonedViews = {} as Record<AspectRatio, SavedPresetView>;
    for (const ratio of ASPECT_RATIOS) {
      clonedViews[ratio] = cloneSavedView(builtIn.views[ratio], builtIn.views[ratio].customized);
    }
    const cloned: PresetData = {
      ...builtIn,
      id: newId,
      name: String(newName || `${builtIn.name} (Copy)`).trim(),
      builtIn: false,
      createdAt: now,
      updatedAt: now,
      views: clonedViews,
    };
    await writeJsonAtomicAsync(path.join(destDir, "preset.json"), cloned);
    return { preset: cloned, viewAssets: createEmptyViewAssets() };
  }

  const srcDir = getPresetDir(trimmed);
  const jsonPath = path.join(srcDir, "preset.json");
  if (!existsSync(jsonPath)) {
    throw notFound("Preset not found.");
  }

  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Partial<PresetData>;
  const src = normalizeLoadedPreset(raw, trimmed);

  await cp(srcDir, destDir, { recursive: true });

  const cloned: PresetData = {
    ...src,
    id: newId,
    name: String(newName || `${src.name} (Copy)`).trim(),
    builtIn: false,
    createdAt: now,
    updatedAt: now,
  };
  await writeJsonAtomicAsync(path.join(destDir, "preset.json"), cloned);

  const viewAssets = await mountViewsMedia(path.join(destDir, "media"), cloned.views);
  return { preset: cloned, viewAssets };
}

export async function deletePreset(id: string): Promise<boolean> {
  const validId = assertValidUserPresetId(id);
  const presetDir = getPresetDir(validId);
  if (!existsSync(presetDir)) return false;
  await removePathSafeAsync(presetDir);
  if (getDefaultPresetId() === validId) {
    setDefaultPresetId(null);
  }
  return true;
}
