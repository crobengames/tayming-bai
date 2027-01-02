import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_LAYER_ORDER,
  DEFAULT_LOGO_CONFIG,
  collectViewBgAssetIds,
  collectViewCharBgAssetIds,
  normalizeEndCardConfig,
  normalizeExportConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  remapViewBgAssetIds,
  remapViewCharBgAssetIds,
  type AspectRatio,
  type LoadedPresetResponse,
  type LoadedPresetViewAssets,
  type LoadedProjectResponse,
  type LoadedProjectViewAssets,
  type MediaAsset,
  type PresetData,
  type PresetSummary,
  type PresetsListResponse,
  type ProjectData,
  type ProjectSummary,
  type ProjectsListResponse,
  type SavedMediaMeta,
  type SavedPresetView,
  type SavedProjectView,
  type SavePresetPayload,
  type SaveProjectPayload,
  type SaveProjectViewPayload,
} from "../shared/types";
import { ASPECT_RATIOS } from "../shared/aspectViews";
import { normalizeBackgroundConfig, normalizeLogoConfig } from "../shared/backgroundConfig";
import { BUILTIN_PRESETS, getBuiltInPresetById, isBuiltInPresetId } from "../shared/builtInPresets";
import {
  getBrowserMediaRecord,
  hydrateBrowserMediaAsset,
  registerBrowserMediaFile,
} from "./browserMediaStore";

const DB_NAME = "tayming-bai-studio-db";
const DB_VERSION = 1;
const STORE_MEDIA = "media";
const STORE_PROJECTS = "projects";
const STORE_PRESETS = "presets";
const STORE_META = "meta";

interface StoredMediaRecord {
  id: string;
  kind: MediaAsset["kind"];
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  width?: number;
  height?: number;
  updatedAt: number;
}

interface StoredBrowserViewMediaIds {
  bgId?: string;
  bgClipIds?: string[];
  logoId?: string;
  charBgIds?: string[];
}

interface StoredBrowserProjectRecord {
  project: ProjectData;
  mediaIds: {
    audio?: string;
    backgroundImage?: string;
    logoImage?: string;
    views?: Partial<Record<AspectRatio, StoredBrowserViewMediaIds>>;
  };
}

interface StoredBrowserPresetRecord {
  preset: PresetData;
  viewMediaIds: Partial<Record<AspectRatio, StoredBrowserViewMediaIds>>;
}

// Graceful in-memory fallback when IndexedDB is unavailable (e.g. strict private browsing / jsdom)
const memoryStores = {
  media: new Map<string, StoredMediaRecord>(),
  projects: new Map<string, StoredBrowserProjectRecord>(),
  presets: new Map<string, StoredBrowserPresetRecord>(),
  meta: new Map<string, unknown>(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: "project.id" });
        }
        if (!db.objectStoreNames.contains(STORE_PRESETS)) {
          db.createObjectStore(STORE_PRESETS, { keyPath: "preset.id" });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    const map = memoryStores[storeName as keyof typeof memoryStores] as Map<string, T>;
    return map.get(key) ?? null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  if (!db) {
    const map = memoryStores[storeName as keyof typeof memoryStores] as Map<string, T>;
    return [...map.values()];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut<T>(storeName: string, value: T, fallbackKey: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const map = memoryStores[storeName as keyof typeof memoryStores] as Map<string, T>;
    map.set(fallbackKey, value);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed."));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const map = memoryStores[storeName as keyof typeof memoryStores] as Map<string, unknown>;
    map.delete(key);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function idbPutMedia(record: StoredMediaRecord): Promise<void> {
  return idbPut(STORE_MEDIA, record, record.id);
}

export function idbGetMedia(id: string): Promise<StoredMediaRecord | null> {
  return idbGet<StoredMediaRecord>(STORE_MEDIA, id);
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function assetToSavedMeta(assetId: string | undefined): Promise<SavedMediaMeta | undefined> {
  if (!assetId) return undefined;
  const asset = await hydrateBrowserMediaAsset(assetId);
  if (!asset) return undefined;
  return {
    fileName: asset.id,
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

function stripAssetIdsFromView(view: SaveProjectViewPayload): SavedProjectView {
  const { imageAssetId: _bgId, ...background } = normalizeBackgroundConfig({
    ...DEFAULT_BACKGROUND_CONFIG,
    ...view.background,
  });
  const { assetId: _logoId, ...logo } = normalizeLogoConfig({
    ...DEFAULT_LOGO_CONFIG,
    ...view.logo,
  });
  return {
    customized: Boolean(view.customized),
    background,
    particles: normalizeParticlesConfig(view.particles),
    logo,
    style: normalizeLyricsStyleConfig(view.style),
    visualizer: normalizeVisualizerConfig(view.visualizer),
    titleCard: normalizeTitleCardConfig(view.titleCard),
    endCard: normalizeEndCardConfig(view.endCard),
    layerOrder: normalizeLayerOrder(view.layerOrder ?? DEFAULT_LAYER_ORDER),
  };
}

function buildProjectSummary(project: ProjectData): ProjectSummary {
  const customizedRatios = project.views
    ? ASPECT_RATIOS.filter((r) => Boolean(project.views?.[r]?.customized))
    : undefined;
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    cueCount: project.cues.length,
    audioName: project.media?.audio?.originalName,
    resolution: project.exportConfig.resolution,
    aspectRatio: project.exportConfig.aspectRatio,
    customizedRatios,
  };
}

const BROWSER_STORAGE_LABEL = "Browser Storage (IndexedDB)";

export async function browserListProjects(): Promise<ProjectsListResponse> {
  const records = await idbGetAll<StoredBrowserProjectRecord>(STORE_PROJECTS);
  const projects = records
    .map((r) => buildProjectSummary(r.project))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return {
    projects,
    projectsDir: BROWSER_STORAGE_LABEL,
    defaultProjectsDir: BROWSER_STORAGE_LABEL,
    recentDirs: [BROWSER_STORAGE_LABEL],
  };
}

async function hydrateProjectRecord(record: StoredBrowserProjectRecord): Promise<LoadedProjectResponse> {
  const audioAsset = await hydrateBrowserMediaAsset(record.mediaIds.audio);
  const viewAssets = {} as Record<AspectRatio, LoadedProjectViewAssets>;

  for (const ratio of ASPECT_RATIOS) {
    const ids = record.mediaIds.views?.[ratio];
    const bgClipIds = ids?.bgClipIds ?? [];
    const cbIds = ids?.charBgIds ?? [];
    const [bgAsset, logoAsset, bgClipHydrated, cbHydrated] = await Promise.all([
      hydrateBrowserMediaAsset(ids?.bgId),
      hydrateBrowserMediaAsset(ids?.logoId),
      Promise.all(bgClipIds.map((clipId) => hydrateBrowserMediaAsset(clipId))),
      Promise.all(cbIds.map((cbId) => hydrateBrowserMediaAsset(cbId))),
    ]);
    const bgAssets: Record<string, MediaAsset> = {};
    if (bgAsset) bgAssets[bgAsset.id] = bgAsset;
    bgClipHydrated.forEach((asset) => {
      if (asset) bgAssets[asset.id] = asset;
    });
    const charBgAssets: Record<string, MediaAsset> = {};
    cbHydrated.forEach((asset) => {
      if (asset) charBgAssets[asset.id] = asset;
    });
    viewAssets[ratio] = {
      bgAsset,
      ...(Object.keys(bgAssets).length > 0 ? { bgAssets } : {}),
      logoAsset,
      ...(Object.keys(charBgAssets).length > 0 ? { charBgAssets } : {}),
    };
  }

  const activeRatio = record.project.exportConfig.aspectRatio;
  const activeAssets = viewAssets[activeRatio] ?? { bgAsset: null, logoAsset: null };

  return {
    project: record.project,
    audioAsset,
    bgAsset: activeAssets.bgAsset,
    logoAsset: activeAssets.logoAsset,
    viewAssets,
  };
}

export async function browserGetProject(id: string): Promise<LoadedProjectResponse> {
  const record = await idbGet<StoredBrowserProjectRecord>(STORE_PROJECTS, id);
  if (!record) {
    throw new Error("Project not found in browser storage.");
  }
  return hydrateProjectRecord(record);
}

export async function browserSaveProject(
  payload: SaveProjectPayload,
  targetId: string | null
): Promise<LoadedProjectResponse> {
  const existing = targetId
    ? await idbGet<StoredBrowserProjectRecord>(STORE_PROJECTS, targetId)
    : null;
  const id = existing?.project.id ?? targetId ?? makeId("proj");
  const now = new Date().toISOString();
  const exportConfig = normalizeExportConfig(payload.exportConfig);
  const activeRatio = exportConfig.aspectRatio;

  const views = {} as Record<AspectRatio, SavedProjectView>;
  const viewMediaIds: Partial<Record<AspectRatio, StoredBrowserViewMediaIds>> = {};

  for (const ratio of ASPECT_RATIOS) {
    const rawView = payload.views?.[ratio] ?? {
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
    const cleaned = stripAssetIdsFromView(rawView);
    const bgId = rawView.background?.imageAssetId;
    const bgClipIds = collectViewBgAssetIds({ clips: rawView.background?.clips });
    const logoId = rawView.logo?.assetId;
    const charBgIds = collectViewCharBgAssetIds(rawView);
    const [bgMeta, logoMeta, bgClipMetas, cbMetas] = await Promise.all([
      assetToSavedMeta(bgId),
      assetToSavedMeta(logoId),
      Promise.all(bgClipIds.map((clipAssetId) => assetToSavedMeta(clipAssetId))),
      Promise.all(charBgIds.map((cbId) => assetToSavedMeta(cbId))),
    ]);
    const backgroundClipImages: Record<string, SavedMediaMeta> = {};
    bgClipIds.forEach((clipAssetId, idx) => {
      const m = bgClipMetas[idx];
      if (m) backgroundClipImages[clipAssetId] = m;
    });
    const charBgImages: Record<string, SavedMediaMeta> = {};
    charBgIds.forEach((cbId, idx) => {
      const m = cbMetas[idx];
      if (m) charBgImages[cbId] = m;
    });
    cleaned.media = {
      backgroundImage: bgMeta,
      ...(Object.keys(backgroundClipImages).length > 0 ? { backgroundClipImages } : {}),
      logoImage: logoMeta,
      ...(Object.keys(charBgImages).length > 0 ? { charBgImages } : {}),
    };
    views[ratio] = cleaned;
    viewMediaIds[ratio] = {
      bgId,
      ...(bgClipIds.length > 0 ? { bgClipIds } : {}),
      logoId,
      ...(charBgIds.length > 0 ? { charBgIds } : {}),
    };
  }

  const audioMeta = await assetToSavedMeta(payload.audioAssetId);
  const activeView = views[activeRatio];

  const project: ProjectData = {
    id,
    name: payload.name.trim() || "Untitled Project",
    createdAt: existing?.project.createdAt ?? now,
    updatedAt: now,
    languageCode: payload.languageCode,
    customLanguage: payload.customLanguage,
    pastedLyrics: payload.pastedLyrics,
    cues: payload.cues,
    titleCardText: normalizeTitleCardText(payload.titleCardText),
    endCardText: normalizeTitleCardText(payload.endCardText),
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
      audio: audioMeta,
      backgroundImage: activeView.media?.backgroundImage,
      logoImage: activeView.media?.logoImage,
    },
  };

  const record: StoredBrowserProjectRecord = {
    project,
    mediaIds: {
      audio: payload.audioAssetId,
      backgroundImage: viewMediaIds[activeRatio]?.bgId,
      logoImage: viewMediaIds[activeRatio]?.logoId,
      views: viewMediaIds,
    },
  };

  await idbPut(STORE_PROJECTS, record, id);
  return hydrateProjectRecord(record);
}

export async function browserDuplicateProject(id: string): Promise<LoadedProjectResponse> {
  const source = await idbGet<StoredBrowserProjectRecord>(STORE_PROJECTS, id);
  if (!source) throw new Error("Source project not found.");
  const now = new Date().toISOString();
  const newId = makeId("proj");
  const copy: StoredBrowserProjectRecord = {
    ...source,
    project: {
      ...source.project,
      id: newId,
      name: `${source.project.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    },
  };
  await idbPut(STORE_PROJECTS, copy, newId);
  return hydrateProjectRecord(copy);
}

export async function browserDeleteProject(id: string): Promise<{ deleted: boolean }> {
  await idbDelete(STORE_PROJECTS, id);
  return { deleted: true };
}

// --- Portable .tayming.json Project Bundle Export / Import ---

interface EncodedBundleAsset {
  id: string;
  kind: MediaAsset["kind"];
  originalName: string;
  mimeType: string;
  dataBase64: string;
}

interface TaymingProjectBundleV1 {
  format: "tayming-bai-project-bundle";
  version: 1;
  exportedAt: string;
  project: ProjectData;
  mediaIds: StoredBrowserProjectRecord["mediaIds"];
  embeddedAssets: EncodedBundleAsset[];
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function exportBrowserProjectBundle(id: string): Promise<{
  fileName: string;
  json: string;
}> {
  const record = await idbGet<StoredBrowserProjectRecord>(STORE_PROJECTS, id);
  if (!record) throw new Error("Project not found.");

  const uniqueAssetIds = new Set<string>();
  if (record.mediaIds.audio) uniqueAssetIds.add(record.mediaIds.audio);
  for (const ratio of ASPECT_RATIOS) {
    const v = record.mediaIds.views?.[ratio];
    if (v?.bgId) uniqueAssetIds.add(v.bgId);
    for (const clipId of v?.bgClipIds ?? []) uniqueAssetIds.add(clipId);
    if (v?.logoId) uniqueAssetIds.add(v.logoId);
    for (const cbId of v?.charBgIds ?? []) uniqueAssetIds.add(cbId);
  }

  const embeddedAssets: EncodedBundleAsset[] = [];
  for (const assetId of uniqueAssetIds) {
    const media = await getBrowserMediaRecord(assetId);
    if (!media) continue;
    // Cap individual embedded files at 35 MB to stay safe in browser JSON serialization
    if (media.blob.size > 35 * 1024 * 1024) continue;
    embeddedAssets.push({
      id: media.asset.id,
      kind: media.asset.kind,
      originalName: media.asset.originalName,
      mimeType: media.asset.mimeType,
      dataBase64: await blobToBase64(media.blob),
    });
  }

  const bundle: TaymingProjectBundleV1 = {
    format: "tayming-bai-project-bundle",
    version: 1,
    exportedAt: new Date().toISOString(),
    project: record.project,
    mediaIds: record.mediaIds,
    embeddedAssets,
  };

  const safeSlug = record.project.name
    .replace(/[<>:"/\\|?*]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60) || "project";

  return {
    fileName: `${safeSlug}.tayming.json`,
    json: JSON.stringify(bundle),
  };
}

export async function importBrowserProjectBundle(jsonText: string): Promise<LoadedProjectResponse> {
  const parsed = JSON.parse(jsonText) as Partial<TaymingProjectBundleV1>;
  if (parsed?.format !== "tayming-bai-project-bundle" || !parsed.project) {
    throw new Error("Invalid Tayming Bai project file (.tayming.json).");
  }

  const idMap = new Map<string, string>();
  for (const item of parsed.embeddedAssets ?? []) {
    if (!item?.id || !item?.dataBase64) continue;
    const blob = base64ToBlob(item.dataBase64, item.mimeType || "application/octet-stream");
    const newAssetId = makeId("imp");
    await registerBrowserMediaFile(blob, item.kind, {
      id: newAssetId,
      originalName: item.originalName,
      mimeType: item.mimeType,
    });
    idMap.set(item.id, newAssetId);
  }

  const remap = (oldId?: string) => (oldId ? idMap.get(oldId) : undefined);
  const idMapRecord = Object.fromEntries(idMap.entries());
  const oldMedia = parsed.mediaIds ?? {};
  const newViewMedia: Partial<Record<AspectRatio, StoredBrowserViewMediaIds>> = {};
  for (const ratio of ASPECT_RATIOS) {
    const v = oldMedia.views?.[ratio];
    if (v) {
      const mappedBgClips = (v.bgClipIds ?? [])
        .map((cid) => remap(cid))
        .filter((cid): cid is string => Boolean(cid));
      const mappedCb = (v.charBgIds ?? [])
        .map((cid) => remap(cid))
        .filter((cid): cid is string => Boolean(cid));
      newViewMedia[ratio] = {
        bgId: remap(v.bgId),
        ...(mappedBgClips.length > 0 ? { bgClipIds: mappedBgClips } : {}),
        logoId: remap(v.logoId),
        ...(mappedCb.length > 0 ? { charBgIds: mappedCb } : {}),
      };
    }
  }

  const remappedProject: ProjectData = {
    ...parsed.project,
    ...(parsed.project.views
      ? {
          views: Object.fromEntries(
            ASPECT_RATIOS.map((r) => {
              const rv = parsed.project!.views![r];
              const remapped = remapViewCharBgAssetIds(
                {
                  style: normalizeLyricsStyleConfig(rv.style),
                  titleCard: normalizeTitleCardConfig(rv.titleCard),
                  endCard: normalizeEndCardConfig(rv.endCard),
                },
                idMapRecord
              );
              const { imageAssetId: _droppedBgId, ...remappedBg } = remapViewBgAssetIds(
                normalizeBackgroundConfig(rv.background),
                idMapRecord
              );
              return [r, { ...rv, ...remapped, background: remappedBg }];
            })
          ) as Record<AspectRatio, SavedProjectView>,
        }
      : {}),
  };

  const now = new Date().toISOString();
  const newId = makeId("proj");
  const activeRatio = remappedProject.exportConfig?.aspectRatio ?? "16:9";
  const record: StoredBrowserProjectRecord = {
    project: {
      ...remappedProject,
      id: newId,
      createdAt: now,
      updatedAt: now,
    },
    mediaIds: {
      audio: remap(oldMedia.audio),
      backgroundImage: newViewMedia[activeRatio]?.bgId,
      logoImage: newViewMedia[activeRatio]?.logoId,
      views: newViewMedia,
    },
  };

  await idbPut(STORE_PROJECTS, record, newId);
  return hydrateProjectRecord(record);
}

// --- Presets (Built-in + IndexedDB User Presets) ---

async function getBrowserDefaultPresetId(): Promise<string | null> {
  const rec = await idbGet<{ key: string; value: string | null }>(STORE_META, "defaultPresetId");
  return typeof rec?.value === "string" && rec.value.trim() ? rec.value : null;
}

export async function browserSetDefaultPresetId(
  presetId: string | null
): Promise<PresetsListResponse> {
  await idbPut(
    STORE_META,
    { key: "defaultPresetId", value: presetId?.trim() || null },
    "defaultPresetId"
  );
  return browserListPresets();
}

function buildPresetSummary(preset: PresetData, defaultPresetId: string | null): PresetSummary {
  const activeView = preset.views[preset.aspectRatio] ?? preset.views["16:9"];
  const customizedRatios = ASPECT_RATIOS.filter((r) => Boolean(preset.views[r]?.customized));
  const hasBackgroundImage = ASPECT_RATIOS.some((r) => {
    const media = preset.views[r]?.media;
    return Boolean(
      media?.backgroundImage ||
        (media?.backgroundClipImages && Object.keys(media.backgroundClipImages).length > 0)
    );
  });
  const hasLogoImage = ASPECT_RATIOS.some((r) => Boolean(preset.views[r]?.media?.logoImage));
  return {
    id: preset.id,
    name: preset.name,
    description: preset.description,
    builtIn: Boolean(preset.builtIn),
    isDefault: preset.id === defaultPresetId,
    updatedAt: preset.updatedAt,
    resolution: preset.resolution,
    aspectRatio: preset.aspectRatio,
    customizedRatios,
    hasBackgroundImage,
    hasLogoImage,
    lyricsEnabled: activeView?.style?.enabled !== false,
    visualizerEnabled: Boolean(activeView?.visualizer?.enabled),
    particlesEnabled: Boolean(activeView?.particles?.enabled),
    titleCardEnabled: Boolean(activeView?.titleCard?.enabled),
    endCardEnabled: Boolean(activeView?.endCard?.enabled),
  };
}

export async function browserListPresets(): Promise<PresetsListResponse> {
  const [records, defaultPresetId] = await Promise.all([
    idbGetAll<StoredBrowserPresetRecord>(STORE_PRESETS),
    getBrowserDefaultPresetId(),
  ]);

  const userSummaries = records
    .map((r) => buildPresetSummary(r.preset, defaultPresetId))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const builtInSummaries = BUILTIN_PRESETS.map((p) => buildPresetSummary(p, defaultPresetId));

  return {
    presets: [...builtInSummaries, ...userSummaries],
    defaultPresetId,
    presetsDir: BROWSER_STORAGE_LABEL,
    defaultPresetsDir: BROWSER_STORAGE_LABEL,
    recentDirs: [BROWSER_STORAGE_LABEL],
  };
}

async function hydratePresetRecord(record: StoredBrowserPresetRecord): Promise<LoadedPresetResponse> {
  const viewAssets = {} as Record<AspectRatio, LoadedPresetViewAssets>;
  for (const ratio of ASPECT_RATIOS) {
    const ids = record.viewMediaIds[ratio];
    const bgClipIds = ids?.bgClipIds ?? [];
    const cbIds = ids?.charBgIds ?? [];
    const [bgAsset, logoAsset, bgClipHydrated, cbHydrated] = await Promise.all([
      hydrateBrowserMediaAsset(ids?.bgId),
      hydrateBrowserMediaAsset(ids?.logoId),
      Promise.all(bgClipIds.map((clipId) => hydrateBrowserMediaAsset(clipId))),
      Promise.all(cbIds.map((cbId) => hydrateBrowserMediaAsset(cbId))),
    ]);
    const bgAssets: Record<string, MediaAsset> = {};
    if (bgAsset) bgAssets[bgAsset.id] = bgAsset;
    bgClipHydrated.forEach((asset) => {
      if (asset) bgAssets[asset.id] = asset;
    });
    const charBgAssets: Record<string, MediaAsset> = {};
    cbHydrated.forEach((asset) => {
      if (asset) charBgAssets[asset.id] = asset;
    });
    viewAssets[ratio] = {
      bgAsset,
      ...(Object.keys(bgAssets).length > 0 ? { bgAssets } : {}),
      logoAsset,
      ...(Object.keys(charBgAssets).length > 0 ? { charBgAssets } : {}),
    };
  }
  return {
    preset: record.preset,
    viewAssets,
  };
}

export async function browserGetPreset(id: string): Promise<LoadedPresetResponse> {
  if (isBuiltInPresetId(id)) {
    const builtIn = getBuiltInPresetById(id);
    if (!builtIn) throw new Error("Built-in preset not found.");
    const emptyAssets: Record<AspectRatio, LoadedPresetViewAssets> = {
      "16:9": { bgAsset: null, logoAsset: null },
      "9:16": { bgAsset: null, logoAsset: null },
      "1:1": { bgAsset: null, logoAsset: null },
    };
    return { preset: builtIn, viewAssets: emptyAssets };
  }
  const record = await idbGet<StoredBrowserPresetRecord>(STORE_PRESETS, id);
  if (!record) throw new Error("Preset not found in browser storage.");
  return hydratePresetRecord(record);
}

export async function browserSavePreset(
  payload: SavePresetPayload,
  targetId?: string
): Promise<LoadedPresetResponse> {
  const existing =
    targetId && !isBuiltInPresetId(targetId)
      ? await idbGet<StoredBrowserPresetRecord>(STORE_PRESETS, targetId)
      : null;
  const id = existing?.preset.id ?? makeId("preset");
  const now = new Date().toISOString();
  const includeBg = payload.includeBackgroundImage !== false;
  const includeLogo = payload.includeLogoImage !== false;

  const views = {} as Record<AspectRatio, SavedPresetView>;
  const viewMediaIds: Partial<Record<AspectRatio, StoredBrowserViewMediaIds>> = {};

  for (const ratio of ASPECT_RATIOS) {
    const rawView = payload.views[ratio];
    const cleaned = stripAssetIdsFromView(rawView);
    if (!includeBg && cleaned.background.clips) {
      cleaned.background = {
        ...cleaned.background,
        clips: cleaned.background.clips.map((c) => ({
          ...c,
          imageAssetId: undefined,
          mode: "color",
        })),
      };
    }
    const bgId = includeBg ? rawView.background?.imageAssetId : undefined;
    const bgClipIds = includeBg ? collectViewBgAssetIds({ clips: rawView.background?.clips }) : [];
    const logoId = includeLogo ? rawView.logo?.assetId : undefined;
    const charBgIds = collectViewCharBgAssetIds(rawView);
    const [bgMeta, logoMeta, bgClipMetas, cbMetas] = await Promise.all([
      assetToSavedMeta(bgId),
      assetToSavedMeta(logoId),
      Promise.all(bgClipIds.map((clipAssetId) => assetToSavedMeta(clipAssetId))),
      Promise.all(charBgIds.map((cbId) => assetToSavedMeta(cbId))),
    ]);
    const backgroundClipImages: Record<string, SavedMediaMeta> = {};
    bgClipIds.forEach((clipAssetId, idx) => {
      const m = bgClipMetas[idx];
      if (m) backgroundClipImages[clipAssetId] = m;
    });
    const charBgImages: Record<string, SavedMediaMeta> = {};
    charBgIds.forEach((cbId, idx) => {
      const m = cbMetas[idx];
      if (m) charBgImages[cbId] = m;
    });
    cleaned.media = {
      backgroundImage: bgMeta,
      ...(Object.keys(backgroundClipImages).length > 0 ? { backgroundClipImages } : {}),
      logoImage: logoMeta,
      ...(Object.keys(charBgImages).length > 0 ? { charBgImages } : {}),
    };
    views[ratio] = cleaned;
    viewMediaIds[ratio] = {
      bgId,
      ...(bgClipIds.length > 0 ? { bgClipIds } : {}),
      logoId,
      ...(charBgIds.length > 0 ? { charBgIds } : {}),
    };
  }

  const preset: PresetData = {
    id,
    name: payload.name.trim() || "Untitled Preset",
    description: payload.description?.trim() || undefined,
    builtIn: false,
    createdAt: existing?.preset.createdAt ?? now,
    updatedAt: now,
    resolution: payload.resolution,
    aspectRatio: payload.aspectRatio,
    endCardText: payload.endCardText ? normalizeTitleCardText(payload.endCardText) : undefined,
    views,
  };

  const record: StoredBrowserPresetRecord = { preset, viewMediaIds };
  await idbPut(STORE_PRESETS, record, id);
  return hydratePresetRecord(record);
}

export async function browserRenamePreset(id: string, name: string): Promise<LoadedPresetResponse> {
  if (isBuiltInPresetId(id)) throw new Error("Built-in presets cannot be renamed.");
  const record = await idbGet<StoredBrowserPresetRecord>(STORE_PRESETS, id);
  if (!record) throw new Error("Preset not found.");
  const updated: StoredBrowserPresetRecord = {
    ...record,
    preset: {
      ...record.preset,
      name: name.trim() || record.preset.name,
      updatedAt: new Date().toISOString(),
    },
  };
  await idbPut(STORE_PRESETS, updated, id);
  return hydratePresetRecord(updated);
}

export async function browserDuplicatePreset(id: string): Promise<LoadedPresetResponse> {
  const loaded = await browserGetPreset(id);
  const sourceRec = isBuiltInPresetId(id)
    ? null
    : await idbGet<StoredBrowserPresetRecord>(STORE_PRESETS, id);
  const newId = makeId("preset");
  const now = new Date().toISOString();
  const copy: StoredBrowserPresetRecord = {
    preset: {
      ...loaded.preset,
      id: newId,
      name: `${loaded.preset.name} (Copy)`,
      builtIn: false,
      createdAt: now,
      updatedAt: now,
    },
    viewMediaIds: sourceRec?.viewMediaIds ?? {},
  };
  await idbPut(STORE_PRESETS, copy, newId);
  return hydratePresetRecord(copy);
}

export async function browserDeletePreset(id: string): Promise<{ deleted: boolean }> {
  if (isBuiltInPresetId(id)) throw new Error("Built-in presets cannot be deleted.");
  await idbDelete(STORE_PRESETS, id);
  const def = await getBrowserDefaultPresetId();
  if (def === id) {
    await idbPut(STORE_META, { key: "defaultPresetId", value: null }, "defaultPresetId");
  }
  return { deleted: true };
}
