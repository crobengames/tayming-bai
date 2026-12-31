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
  normalizeEndCardConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeVisualizerConfig,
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
  registerExistingFile,
  toPublicAsset,
  type StoredAsset,
} from "./mediaStore.js";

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
  return {
    customized,
    background: { ...view.background },
    particles: normalizeParticlesConfig(view.particles),
    logo: { ...view.logo },
    style: {
      ...view.style,
      textGradientColors: [...view.style.textGradientColors],
    },
    visualizer: {
      ...view.visualizer,
      gradientColors: [...view.visualizer.gradientColors],
    },
    titleCard: {
      ...normalizedTitleCard,
      titleGradientColors: [...normalizedTitleCard.titleGradientColors],
    },
    endCard: {
      ...normalizedEndCard,
      titleGradientColors: [...normalizedEndCard.titleGradientColors],
    },
    layerOrder: normalizeLayerOrder(view.layerOrder),
    media: view.media
      ? {
          ...(view.media.backgroundImage
            ? { backgroundImage: { ...view.media.backgroundImage } }
            : {}),
          ...(view.media.logoImage ? { logoImage: { ...view.media.logoImage } } : {}),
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
  const logoMeta = rawView?.media?.logoImage ?? fallbackMedia?.logoImage;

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
      bgMeta || logoMeta
        ? {
            ...(bgMeta ? { backgroundImage: bgMeta } : {}),
            ...(logoMeta ? { logoImage: logoMeta } : {}),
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
    if (v?.media?.logoImage?.fileName) files.add(v.media.logoImage.fileName);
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
    kind: "image" | "logo"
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

      const [bgAsset, logoAsset] = await Promise.all([
        mountMeta(bgMeta, "image"),
        mountMeta(logoMeta, "logo"),
      ]);
      viewAssets[ratio] = { bgAsset, logoAsset };
    })
  );

  flushManifest();
  return viewAssets;
}
