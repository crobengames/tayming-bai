import { existsSync } from "node:fs";
import { copyFile, unlink } from "node:fs/promises";
import path from "node:path";
import type {
  AspectRatio,
  LoadedProjectViewAssets,
  MediaAsset,
  SavedMediaMeta,
  SavedProjectView,
} from "../../src/shared/types.js";
import {
  cloneCardSubtextStyle,
  cloneCharBackgroundConfig,
  collectViewBgAssetIds,
  collectViewCharBgAssetIds,
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeVisualizerConfig,
  remapViewBgAssetIds,
  remapViewCharBgAssetIds,
} from "../../src/shared/types.js";
import {
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../../src/shared/backgroundConfig.js";
import { ASPECT_RATIOS } from "../../src/shared/aspectViews.js";
import {
  assertSafeChildPath,
  sanitizeFileExtension,
} from "./fsAtomic.js";
import {
  flushManifest,
  getAsset,
  registerExistingFile,
  toPublicAsset,
  type StoredAsset,
} from "./mediaStore.js";

/**
 * Persists all multi-background clip images referenced by an aspect view into `mediaDir`.
 */
export async function persistBgClipAssetsAsync(
  mediaDir: string,
  suffix: string,
  background: { clips?: SavedProjectView["background"]["clips"] } | undefined,
  previousMap?: Record<string, SavedMediaMeta>,
  includeImages = true
): Promise<Record<string, SavedMediaMeta> | undefined> {
  if (!includeImages || !Array.isArray(background?.clips) || background.clips.length === 0) {
    return undefined;
  }
  const ids = collectViewBgAssetIds({ clips: background.clips });
  if (ids.length === 0) return undefined;

  const out: Record<string, SavedMediaMeta> = {};
  await Promise.all(
    ids.map(async (assetId, idx) => {
      const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || `bgc${idx}`;
      const stored = getAsset(assetId);
      const prevMeta = previousMap?.[assetId];
      const saved = await persistMediaSlotAsync(
        mediaDir,
        `bgclip_${suffix}_${safeId}`,
        stored,
        prevMeta,
        Boolean(stored || prevMeta)
      );
      if (saved) {
        out[assetId] = saved;
      }
    })
  );

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Persists all custom character-background cutout images referenced by an aspect view into `mediaDir`.
 */
export async function persistCharBgAssetsAsync(
  mediaDir: string,
  suffix: string,
  view: {
    style?: SavedProjectView["style"];
    titleCard?: SavedProjectView["titleCard"];
    endCard?: SavedProjectView["endCard"];
  },
  previousMap?: Record<string, SavedMediaMeta>
): Promise<Record<string, SavedMediaMeta> | undefined> {
  const ids = collectViewCharBgAssetIds(view);
  if (ids.length === 0) return undefined;

  const out: Record<string, SavedMediaMeta> = {};
  await Promise.all(
    ids.map(async (assetId, idx) => {
      const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || `cb${idx}`;
      const stored = getAsset(assetId);
      const prevMeta = previousMap?.[assetId];
      const saved = await persistMediaSlotAsync(
        mediaDir,
        `charbg_${suffix}_${safeId}`,
        stored,
        prevMeta,
        Boolean(stored || prevMeta)
      );
      if (saved) {
        out[assetId] = saved;
      }
    })
  );

  return Object.keys(out).length > 0 ? out : undefined;
}

export async function persistMediaSlotAsync(
  mediaDir: string,
  slotPrefix: string,
  asset: StoredAsset | undefined,
  previousMeta: SavedMediaMeta | undefined,
  shouldKeep: boolean
): Promise<SavedMediaMeta | undefined> {
  if (!shouldKeep) {
    return undefined;
  }

  if (!asset) {
    return previousMeta;
  }

  const ext = sanitizeFileExtension(asset.originalName);
  const destFileName = `${slotPrefix}${ext}`;
  const destPath = assertSafeChildPath(mediaDir, destFileName);

  // If asset already points to this exact file on disk, reuse in place
  if (path.resolve(asset.filePath) !== path.resolve(destPath)) {
    await copyFile(asset.filePath, destPath);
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

export function cloneSavedView(view: SavedProjectView, customized: boolean): SavedProjectView {
  const normalizedTitleCard = normalizeTitleCardConfig(view.titleCard);
  const normalizedEndCard = normalizeEndCardConfig(view.endCard);
  const normalizedStyle = normalizeLyricsStyleConfig(view.style);
  const clonedBgClipImages = view.media?.backgroundClipImages
    ? Object.fromEntries(
        Object.entries(view.media.backgroundClipImages).map(([k, m]) => [k, { ...m }])
      )
    : undefined;
  const clonedCharBgImages = view.media?.charBgImages
    ? Object.fromEntries(
        Object.entries(view.media.charBgImages).map(([k, m]) => [k, { ...m }])
      )
    : undefined;
  return {
    customized,
    background: {
      ...view.background,
      ...(Array.isArray(view.background.clips)
        ? { clips: view.background.clips.map((c) => ({ ...c })) }
        : {}),
    },
    particles: normalizeParticlesConfig(view.particles),
    logo: { ...view.logo },
    style: {
      ...normalizedStyle,
      textGradientColors: [...normalizedStyle.textGradientColors],
      karaokeHighlightGradientColors: [...normalizedStyle.karaokeHighlightGradientColors],
      charBackground: normalizedStyle.charBackground
        ? cloneCharBackgroundConfig(normalizedStyle.charBackground)
        : undefined,
    },
    visualizer: {
      ...view.visualizer,
      gradientColors: [...view.visualizer.gradientColors],
    },
    titleCard: {
      ...normalizedTitleCard,
      titleGradientColors: [...normalizedTitleCard.titleGradientColors],
      charBackground: normalizedTitleCard.charBackground
        ? cloneCharBackgroundConfig(normalizedTitleCard.charBackground)
        : undefined,
      subtextStyles: (normalizedTitleCard.subtextStyles ?? []).map(cloneCardSubtextStyle),
    },
    endCard: {
      ...normalizedEndCard,
      titleGradientColors: [...normalizedEndCard.titleGradientColors],
      charBackground: normalizedEndCard.charBackground
        ? cloneCharBackgroundConfig(normalizedEndCard.charBackground)
        : undefined,
      subtextStyles: (normalizedEndCard.subtextStyles ?? []).map(cloneCardSubtextStyle),
    },
    layerOrder: normalizeLayerOrder(view.layerOrder),
    media: view.media
      ? {
          ...(view.media.backgroundImage
            ? { backgroundImage: { ...view.media.backgroundImage } }
            : {}),
          ...(clonedBgClipImages ? { backgroundClipImages: clonedBgClipImages } : {}),
          ...(view.media.logoImage ? { logoImage: { ...view.media.logoImage } } : {}),
          ...(clonedCharBgImages ? { charBgImages: clonedCharBgImages } : {}),
        }
      : undefined,
  };
}

export function normalizeSavedView(
  rawView: Partial<SavedProjectView> | undefined,
  fallbackMedia?: { backgroundImage?: SavedMediaMeta; logoImage?: SavedMediaMeta }
): SavedProjectView {
  const { imageAssetId: _bgId, ...normalizedBg } = normalizeBackgroundConfig(rawView?.background);
  const { assetId: _logoId, ...normalizedLogo } = normalizeLogoConfig(rawView?.logo);
  const bgMeta = rawView?.media?.backgroundImage ?? fallbackMedia?.backgroundImage;
  const bgClipImages =
    rawView?.media?.backgroundClipImages &&
    Object.keys(rawView.media.backgroundClipImages).length > 0
      ? rawView.media.backgroundClipImages
      : undefined;
  const logoMeta = rawView?.media?.logoImage ?? fallbackMedia?.logoImage;
  const charBgImages =
    rawView?.media?.charBgImages && Object.keys(rawView.media.charBgImages).length > 0
      ? rawView.media.charBgImages
      : undefined;

  return {
    customized: Boolean(rawView?.customized),
    background: normalizedBg,
    particles: normalizeParticlesConfig(rawView?.particles),
    logo: normalizedLogo,
    style: normalizeLyricsStyleConfig(rawView?.style),
    visualizer: normalizeVisualizerConfig(rawView?.visualizer),
    titleCard: normalizeTitleCardConfig(rawView?.titleCard),
    endCard: normalizeEndCardConfig(rawView?.endCard),
    layerOrder: normalizeLayerOrder(rawView?.layerOrder),
    media:
      bgMeta || bgClipImages || logoMeta || charBgImages
        ? {
            ...(bgMeta ? { backgroundImage: bgMeta } : {}),
            ...(bgClipImages ? { backgroundClipImages: bgClipImages } : {}),
            ...(logoMeta ? { logoImage: logoMeta } : {}),
            ...(charBgImages ? { charBgImages } : {}),
          }
        : undefined,
  };
}

/**
 * Fills any missing aspect-ratio views by cloning from the best available seed view
 * (active customized view -> first customized view -> active view -> fallback).
 */
export function fillMissingAspectViews(
  partial: Partial<Record<AspectRatio, SavedProjectView>>,
  activeRatio: AspectRatio,
  fallbackView: SavedProjectView
): Record<AspectRatio, SavedProjectView> {
  const seedSource =
    (partial[activeRatio]?.customized ? partial[activeRatio] : undefined) ??
    ASPECT_RATIOS.map((r) => partial[r]).find((v) => v?.customized) ??
    partial[activeRatio] ??
    fallbackView;

  const result = {} as Record<AspectRatio, SavedProjectView>;
  for (const ratio of ASPECT_RATIOS) {
    result[ratio] = partial[ratio] ?? cloneSavedView(seedSource, false);
  }
  return result;
}

export function collectViewsMediaFiles(
  views?: Partial<Record<AspectRatio, SavedProjectView>>
): Set<string> {
  const files = new Set<string>();
  if (!views) return files;
  for (const ratio of ASPECT_RATIOS) {
    const v = views[ratio];
    if (v?.media?.backgroundImage?.fileName) files.add(v.media.backgroundImage.fileName);
    if (v?.media?.backgroundClipImages) {
      for (const meta of Object.values(v.media.backgroundClipImages)) {
        if (meta?.fileName) files.add(meta.fileName);
      }
    }
    if (v?.media?.logoImage?.fileName) files.add(v.media.logoImage.fileName);
    if (v?.media?.charBgImages) {
      for (const meta of Object.values(v.media.charBgImages)) {
        if (meta?.fileName) files.add(meta.fileName);
      }
    }
  }
  return files;
}

export async function cleanupOrphanedMediaFilesAsync(
  mediaDir: string,
  prevFiles: ReadonlySet<string>,
  nextFiles: ReadonlySet<string>
): Promise<void> {
  const deletions: Promise<void>[] = [];
  for (const oldFile of prevFiles) {
    if (nextFiles.has(oldFile)) continue;
    let oldPath: string;
    try {
      oldPath = assertSafeChildPath(mediaDir, oldFile);
    } catch {
      continue;
    }
    if (existsSync(oldPath)) {
      deletions.push(unlink(oldPath).catch(() => {}));
    }
  }
  if (deletions.length > 0) {
    await Promise.all(deletions);
  }
}

export async function mountViewsMedia(
  mediaDir: string,
  views: Record<AspectRatio, SavedProjectView>,
  fallbackActive?: {
    activeRatio: AspectRatio;
    backgroundImage?: SavedMediaMeta;
    logoImage?: SavedMediaMeta;
  }
): Promise<Record<AspectRatio, LoadedProjectViewAssets>> {
  const mountedPromises = new Map<string, Promise<MediaAsset | null>>();

  const mountMeta = (
    meta: SavedMediaMeta | undefined,
    kind: "image" | "logo" | "char-bg"
  ): Promise<MediaAsset | null> => {
    if (!meta) return Promise.resolve(null);
    const cacheKey = `${kind}:${meta.fileName}`;
    const existing = mountedPromises.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
      const safePath = assertSafeChildPath(mediaDir, meta.fileName);
      if (!existsSync(safePath)) return null;

      const stored = await registerExistingFile({
        filePath: safePath,
        originalName: meta.originalName,
        mimeType: meta.mimeType,
        kind,
        existingInfo: meta,
        deferSave: true,
      });
      return toPublicAsset(stored);
    })();

    mountedPromises.set(cacheKey, promise);
    return promise;
  };

  const viewAssets = {} as Record<AspectRatio, LoadedProjectViewAssets>;
  await Promise.all(
    ASPECT_RATIOS.map(async (ratio) => {
      const v = views[ratio];
      const bgMeta =
        v?.media?.backgroundImage ??
        (fallbackActive && ratio === fallbackActive.activeRatio
          ? fallbackActive.backgroundImage
          : undefined);
      const logoMeta =
        v?.media?.logoImage ??
        (fallbackActive && ratio === fallbackActive.activeRatio
          ? fallbackActive.logoImage
          : undefined);

      const bgClipEntries = Object.entries(v?.media?.backgroundClipImages ?? {});
      const charBgEntries = Object.entries(v?.media?.charBgImages ?? {});
      const [bgAsset, logoAsset, mountedBgClips, mountedCharBgs] = await Promise.all([
        mountMeta(bgMeta, "image"),
        mountMeta(logoMeta, "logo"),
        Promise.all(bgClipEntries.map(([, meta]) => mountMeta(meta, "image"))),
        Promise.all(charBgEntries.map(([, meta]) => mountMeta(meta, "char-bg"))),
      ]);

      const bgAssets: Record<string, MediaAsset> = {};
      const bgIdRemap: Record<string, string> = {};
      if (bgAsset) {
        bgAssets[bgAsset.id] = bgAsset;
      }
      bgClipEntries.forEach(([savedId], idx) => {
        const mounted = mountedBgClips[idx];
        if (mounted) {
          bgAssets[mounted.id] = mounted;
          bgIdRemap[savedId] = mounted.id;
        }
      });

      if (Object.keys(bgIdRemap).length > 0 && v) {
        const remappedBg = remapViewBgAssetIds(
          normalizeBackgroundConfig(v.background),
          bgIdRemap
        );
        const { imageAssetId: _droppedBgId, ...savedBg } = remappedBg;
        v.background = savedBg;
      }

      const charBgAssets: Record<string, MediaAsset> = {};
      const idRemap: Record<string, string> = {};
      charBgEntries.forEach(([savedId], idx) => {
        const mounted = mountedCharBgs[idx];
        if (mounted) {
          charBgAssets[mounted.id] = mounted;
          idRemap[savedId] = mounted.id;
        }
      });

      if (Object.keys(idRemap).length > 0 && v) {
        const remapped = remapViewCharBgAssetIds(
          {
            style: v.style,
            titleCard: normalizeTitleCardConfig(v.titleCard),
            endCard: normalizeEndCardConfig(v.endCard),
          },
          idRemap
        );
        v.style = remapped.style;
        v.titleCard = remapped.titleCard;
        v.endCard = remapped.endCard;
      }

      viewAssets[ratio] = {
        bgAsset,
        ...(Object.keys(bgAssets).length > 0 ? { bgAssets } : {}),
        logoAsset,
        ...(Object.keys(charBgAssets).length > 0 ? { charBgAssets } : {}),
      };
    })
  );

  flushManifest();
  return viewAssets;
}
