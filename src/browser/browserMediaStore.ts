import type { MediaAsset } from "../shared/types";
import { getAudioContextCtor } from "../utils/formatters";
import { idbDeleteMedia, idbGetMedia, idbPutMedia } from "./indexedDbStore";

type MediaKind = MediaAsset["kind"];

export interface BrowserStoredMedia {
  asset: MediaAsset;
  blob: Blob;
}

const mediaMemoryMap = new Map<string, BrowserStoredMedia>();

function makeAssetId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `media_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function probeAudioMeta(
  blob: Blob,
  objectUrl: string
): Promise<{ durationSec?: number; sampleRate?: number; channels?: number }> {
  // Fast path: HTMLAudioElement metadata for duration
  const htmlDuration = await new Promise<number | undefined>((resolve) => {
    const audio = new Audio();
    audio.preload = "metadata";
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.src = "";
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(undefined);
    }, 6000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;
      cleanup();
      resolve(d);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(undefined);
    };
    audio.src = objectUrl;
  });

  if (htmlDuration !== undefined) {
    return { durationSec: htmlDuration };
  }

  // Fallback: decode with Web Audio API
  try {
    const Ctx = getAudioContextCtor();
    const ctx = new Ctx();
    try {
      const buf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      return {
        durationSec: decoded.duration,
        sampleRate: decoded.sampleRate,
        channels: decoded.numberOfChannels,
      };
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return {};
  }
}

async function probeImageMeta(objectUrl: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve({}), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve({
        width: img.naturalWidth || undefined,
        height: img.naturalHeight || undefined,
      });
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve({});
    };
    img.src = objectUrl;
  });
}

export async function registerBrowserMediaFile(
  file: File | Blob,
  kind: MediaKind,
  opts?: { id?: string; originalName?: string; mimeType?: string }
): Promise<MediaAsset> {
  const id = opts?.id || makeAssetId();
  const originalName =
    opts?.originalName ||
    (file instanceof File && file.name ? file.name : `${kind}.${kind === "audio" ? "mp3" : "png"}`);
  const mimeType =
    opts?.mimeType ||
    file.type ||
    (kind === "audio" ? "audio/mpeg" : "image/png");

  const existing = mediaMemoryMap.get(id);
  if (existing?.asset.url.startsWith("blob:")) {
    URL.revokeObjectURL(existing.asset.url);
  }

  const objectUrl = URL.createObjectURL(file);
  const probed =
    kind === "audio"
      ? await probeAudioMeta(file, objectUrl)
      : await probeImageMeta(objectUrl);

  const asset: MediaAsset = {
    id,
    kind,
    originalName,
    mimeType,
    sizeBytes: file.size,
    url: objectUrl,
    ...probed,
  };

  mediaMemoryMap.set(id, { asset, blob: file });

  // Persist in IndexedDB so draft refreshes and saved projects can reload this asset
  await idbPutMedia({
    id,
    kind,
    originalName,
    mimeType,
    sizeBytes: file.size,
    blob: file,
    durationSec: asset.durationSec,
    sampleRate: asset.sampleRate,
    channels: asset.channels,
    width: asset.width,
    height: asset.height,
    updatedAt: Date.now(),
  }).catch(() => {});

  return asset;
}

export async function hydrateBrowserMediaAsset(id: string | undefined): Promise<MediaAsset | null> {
  if (!id) return null;
  const cached = mediaMemoryMap.get(id);
  if (cached) return cached.asset;

  const stored = await idbGetMedia(id).catch(() => null);
  if (!stored || !stored.blob) return null;

  const objectUrl = URL.createObjectURL(stored.blob);
  const asset: MediaAsset = {
    id: stored.id,
    kind: stored.kind,
    originalName: stored.originalName,
    mimeType: stored.mimeType,
    sizeBytes: stored.sizeBytes,
    url: objectUrl,
    durationSec: stored.durationSec,
    sampleRate: stored.sampleRate,
    channels: stored.channels,
    width: stored.width,
    height: stored.height,
  };

  mediaMemoryMap.set(id, { asset, blob: stored.blob });
  return asset;
}

export async function getBrowserMediaRecord(id: string | undefined): Promise<BrowserStoredMedia | null> {
  if (!id) return null;
  const cached = mediaMemoryMap.get(id);
  if (cached) return cached;
  const asset = await hydrateBrowserMediaAsset(id);
  if (!asset) return null;
  return mediaMemoryMap.get(id) ?? null;
}

export async function removeBrowserMediaAsset(id: string): Promise<void> {
  const existing = mediaMemoryMap.get(id);
  if (existing?.asset.url.startsWith("blob:")) {
    URL.revokeObjectURL(existing.asset.url);
  }
  mediaMemoryMap.delete(id);
  await idbDeleteMedia(id).catch(() => {});
}
