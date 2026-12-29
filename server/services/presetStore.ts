import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import type {
  AspectRatio,
  LoadedPresetResponse,
  LoadedPresetViewAssets,
  PresetData,
  PresetSummary,
  SavedPresetView,
  SavePresetPayload,
  VideoResolution,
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
  cleanupOrphanedMediaFiles,
  cloneSavedView,
  collectViewsMediaFiles,
  mountViewsMedia,
  normalizeSavedView,
  persistMediaSlot,
  writeJsonAtomic,
} from "./viewMediaStore.js";

const PRESET_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export {
  getDefaultPresetId,
  getDefaultPresetsRoot,
  getPresetsLocationInfo,
  getPresetsRoot,
  setDefaultPresetId,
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
    throw new Error("Built-in presets are read-only.");
  }
  if (!PRESET_ID_RE.test(trimmed)) {
    throw new Error("Invalid preset ID.");
  }
  return trimmed;
}

function getPresetDir(id: string): string {
  const validId = assertValidUserPresetId(id);
  return path.join(getPresetsRoot(), validId);
}

function ensurePresetsRoot(): string {
  const root = getPresetsRoot();
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true });
  }
  return root;
}

function normalizeResolution(raw?: string): VideoResolution {
  return raw === "720p" ? "720p" : "1080p";
}

function normalizeAspectRatio(raw?: string): AspectRatio {
  if (raw === "9:16" || raw === "1:1") return raw;
  return "16:9";
}

function normalizeLoadedPreset(raw: Partial<PresetData>, fallbackId: string): PresetData {
  const resolution = normalizeResolution(raw.resolution);
  const aspectRatio = normalizeAspectRatio(raw.aspectRatio);
  const fallbackView = normalizeSavedView({ customized: true });

  const views = {} as Record<AspectRatio, SavedPresetView>;
  const missingRatios: AspectRatio[] = [];

  for (const ratio of ASPECT_RATIOS) {
    const rv = raw.views?.[ratio];
    if (rv) {
      views[ratio] = normalizeSavedView(rv);
    } else {
      missingRatios.push(ratio);
    }
  }

  const seedSource =
    (views[aspectRatio]?.customized ? views[aspectRatio] : undefined) ??
    ASPECT_RATIOS.map((r) => views[r]).find((v) => v?.customized) ??
    views[aspectRatio] ??
    fallbackView;

  for (const ratio of missingRatios) {
    views[ratio] = cloneSavedView(seedSource, false);
  }

  const now = new Date().toISOString();
  return {
    id: raw.id || fallbackId,
    name: String(raw.name || "Untitled Preset").trim() || "Untitled Preset",
    description: typeof raw.description === "string" && raw.description.trim()
      ? raw.description.trim()
      : undefined,
    builtIn: false,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    resolution,
    aspectRatio,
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

export function listPresets(): { presets: PresetSummary[]; defaultPresetId: string | null } {
  const root = ensurePresetsRoot();
  const rawDefaultId = getDefaultPresetId();
  const entries = readdirSync(root, { withFileTypes: true });
  const userPresets: PresetData[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !PRESET_ID_RE.test(entry.name)) continue;
    const jsonPath = path.join(root, entry.name, "preset.json");
    if (!existsSync(jsonPath)) continue;

    try {
      const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<PresetData>;
      userPresets.push(normalizeLoadedPreset(raw, entry.name));
    } catch {
      // Skip corrupted preset folders without breaking listing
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
      throw new Error("Built-in preset not found.");
    }
    return setDefaultPresetId(trimmed);
  }
  const presetDir = getPresetDir(trimmed);
  if (!existsSync(path.join(presetDir, "preset.json"))) {
    throw new Error("Preset not found.");
  }
  return setDefaultPresetId(trimmed);
}

export async function loadPreset(id: string): Promise<LoadedPresetResponse> {
  const trimmed = String(id || "").trim();
  if (isBuiltInPresetId(trimmed)) {
    const builtIn = getBuiltInPresetById(trimmed);
    if (!builtIn) {
      throw new Error("Preset not found.");
    }
    return {
      preset: builtIn,
      viewAssets: createEmptyViewAssets(),
    };
  }

  const presetDir = getPresetDir(trimmed);
  const jsonPath = path.join(presetDir, "preset.json");
  if (!existsSync(jsonPath)) {
    throw new Error("Preset not found.");
  }

  const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<PresetData>;
  const preset = normalizeLoadedPreset(raw, trimmed);
  const viewAssets = await mountViewsMedia(path.join(presetDir, "media"), preset.views);

  return { preset, viewAssets };
}

export async function savePreset(
  payload: SavePresetPayload,
  existingId?: string
): Promise<LoadedPresetResponse> {
  ensurePresetsRoot();
  const isUpdate = Boolean(existingId);
  const id = existingId ? assertValidUserPresetId(existingId) : `preset_${randomUUID().slice(0, 12)}`;
  const presetDir = getPresetDir(id);
  const mediaDir = path.join(presetDir, "media");
  const jsonPath = path.join(presetDir, "preset.json");

  let existingPreset: PresetData | undefined;
  if (isUpdate) {
    if (!existsSync(jsonPath)) {
      throw new Error("Preset not found.");
    }
    existingPreset = normalizeLoadedPreset(
      JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<PresetData>,
      id
    );
  }

  mkdirSync(mediaDir, { recursive: true });

  const resolution = normalizeResolution(payload.resolution);
  const aspectRatio = normalizeAspectRatio(payload.aspectRatio);
  const includeBgImage = payload.includeBackgroundImage !== false;
  const includeLogoImage = payload.includeLogoImage !== false;

  const savedViews = {} as Record<AspectRatio, SavedPresetView>;

  for (const ratio of ASPECT_RATIOS) {
    const viewPayload = payload.views?.[ratio];
    if (!viewPayload || (!viewPayload.customized && ratio !== aspectRatio)) {
      continue;
    }

    const suffix = ASPECT_RATIO_FILE_SUFFIX[ratio];
    const bgAsset = includeBgImage ? getAsset(viewPayload.background.imageAssetId) : undefined;
    const logoAsset = includeLogoImage ? getAsset(viewPayload.logo.assetId) : undefined;
    const prevMedia = existingPreset?.views?.[ratio]?.media;

    const bgMeta = persistMediaSlot(
      mediaDir,
      `background_${suffix}`,
      bgAsset,
      prevMedia?.backgroundImage,
      includeBgImage && Boolean(bgAsset || viewPayload.background.imageAssetId)
    );
    const logoMeta = persistMediaSlot(
      mediaDir,
      `logo_${suffix}`,
      logoAsset,
      prevMedia?.logoImage,
      includeLogoImage && Boolean(logoAsset || viewPayload.logo.assetId)
    );

    const normalizedView = normalizeSavedView(
      {
        customized: viewPayload.customized,
        background: viewPayload.background,
        logo: viewPayload.logo,
        style: viewPayload.style,
        visualizer: viewPayload.visualizer,
        media:
          bgMeta || logoMeta
            ? {
                ...(bgMeta ? { backgroundImage: bgMeta } : {}),
                ...(logoMeta ? { logoImage: logoMeta } : {}),
              }
            : undefined,
      }
    );

    savedViews[ratio] = normalizedView;
  }

  const seedView = savedViews[aspectRatio]?.customized
    ? savedViews[aspectRatio]
    : (ASPECT_RATIOS.map((r) => savedViews[r]).find((v) => v?.customized) ??
      savedViews[aspectRatio] ??
      normalizeSavedView({ customized: false }));

  for (const ratio of ASPECT_RATIOS) {
    if (!savedViews[ratio]) {
      savedViews[ratio] = cloneSavedView(seedView, false);
    }
  }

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
    views: savedViews,
  };

  writeJsonAtomic(jsonPath, presetData);
  cleanupOrphanedMediaFiles(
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
    throw new Error("Preset not found.");
  }

  const cleanName = String(newName || "").trim();
  if (!cleanName) {
    throw new Error("Preset name cannot be empty.");
  }

  const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<PresetData>;
  const existing = normalizeLoadedPreset(raw, id);
  const updated: PresetData = {
    ...existing,
    name: cleanName,
    updatedAt: new Date().toISOString(),
  };

  writeJsonAtomic(jsonPath, updated);
  const viewAssets = await mountViewsMedia(path.join(presetDir, "media"), updated.views);
  return { preset: updated, viewAssets };
}

export async function duplicatePreset(
  id: string,
  newName?: string
): Promise<LoadedPresetResponse> {
  ensurePresetsRoot();
  const trimmed = String(id || "").trim();
  const now = new Date().toISOString();
  const newId = `preset_${randomUUID().slice(0, 12)}`;
  const destDir = getPresetDir(newId);

  if (isBuiltInPresetId(trimmed)) {
    const builtIn = getBuiltInPresetById(trimmed);
    if (!builtIn) {
      throw new Error("Preset not found.");
    }
    mkdirSync(path.join(destDir, "media"), { recursive: true });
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
    writeJsonAtomic(path.join(destDir, "preset.json"), cloned);
    return { preset: cloned, viewAssets: createEmptyViewAssets() };
  }

  const srcDir = getPresetDir(trimmed);
  const jsonPath = path.join(srcDir, "preset.json");
  if (!existsSync(jsonPath)) {
    throw new Error("Preset not found.");
  }

  const raw = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<PresetData>;
  const src = normalizeLoadedPreset(raw, trimmed);

  cpSync(srcDir, destDir, { recursive: true });

  const cloned: PresetData = {
    ...src,
    id: newId,
    name: String(newName || `${src.name} (Copy)`).trim(),
    builtIn: false,
    createdAt: now,
    updatedAt: now,
  };
  writeJsonAtomic(path.join(destDir, "preset.json"), cloned);

  const viewAssets = await mountViewsMedia(path.join(destDir, "media"), cloned.views);
  return { preset: cloned, viewAssets };
}

export function deletePreset(id: string): boolean {
  const validId = assertValidUserPresetId(id);
  const presetDir = getPresetDir(validId);
  if (!existsSync(presetDir)) return false;
  rmSync(presetDir, { recursive: true, force: true });
  if (getDefaultPresetId() === validId) {
    setDefaultPresetId(null);
  }
  return true;
}
