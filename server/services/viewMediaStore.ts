import { copyFileSync, existsSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  AspectRatio,
  LoadedProjectViewAssets,
  MediaAsset,
  SavedMediaMeta,
  SavedProjectView,
} from "../../src/shared/types.js";
import {
  normalizeLyricsStyleConfig,
  normalizeVisualizerConfig,
} from "../../src/shared/types.js";
import {
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../../src/shared/backgroundConfig.js";
import { ASPECT_RATIOS } from "../../src/shared/aspectViews.js";
import { registerExistingFile, toPublicAsset, type StoredAsset } from "./mediaStore.js";

export function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, filePath);
}

export function persistMediaSlot(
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

export function cloneSavedView(view: SavedProjectView, customized: boolean): SavedProjectView {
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

export function cleanupOrphanedMediaFiles(
  mediaDir: string,
  prevFiles: ReadonlySet<string>,
  nextFiles: ReadonlySet<string>
): void {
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

    viewAssets[ratio] = {
      bgAsset: await mountMeta(bgMeta, "image"),
      logoAsset: await mountMeta(logoMeta, "logo"),
    };
  }

  return viewAssets;
}
