import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BackgroundClip, MediaAsset } from "../shared/types";
import { evaluateBackgroundAtTime } from "../shared/backgroundTimeline";
import type { PlaybackTimeStore } from "./usePlaybackTimeStore";
import type { BgImageSource } from "../utils/backgroundCanvas";

const MAX_DECODED_PREVIEW_IMAGES = 3;
const MAX_PREVIEW_IMAGE_EDGE = 2560;
const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 90;

interface DecodedEntry {
  url: string;
  source: BgImageSource;
  isBitmap: boolean;
  lastUsed: number;
}

function closeDecodedEntry(entry: DecodedEntry): void {
  if (entry.isBitmap && entry.source && "close" in entry.source) {
    try {
      (entry.source as ImageBitmap).close();
    } catch {
      // Ignore already-closed bitmap
    }
  }
}

function loadHtmlImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function decodeDownscaledPreviewImage(url: string): Promise<DecodedEntry | null> {
  const img = await loadHtmlImg(url);
  if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null;

  const maxEdge = Math.max(img.naturalWidth, img.naturalHeight);
  if (typeof createImageBitmap === "function") {
    try {
      const scale = maxEdge > MAX_PREVIEW_IMAGE_EDGE ? MAX_PREVIEW_IMAGE_EDGE / maxEdge : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
      const bitmap =
        scale < 1
          ? await createImageBitmap(img, {
              resizeWidth: targetW,
              resizeHeight: targetH,
              resizeQuality: "high",
            })
          : await createImageBitmap(img);
      return { url, source: bitmap, isBitmap: true, lastUsed: performance.now() };
    } catch {
      // Fallback to HTMLImageElement if createImageBitmap fails
    }
  }

  return { url, source: img, isBitmap: false, lastUsed: performance.now() };
}

function renderThumbnailDataUrl(source: BgImageSource): string | null {
  if (!source) return null;
  const srcW = "naturalWidth" in source ? source.naturalWidth : source.width;
  const srcH = "naturalHeight" in source ? source.naturalHeight : source.height;
  if (srcW <= 0 || srcH <= 0) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const scale = Math.max(THUMB_WIDTH / srcW, THUMB_HEIGHT / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const drawX = (THUMB_WIDTH - drawW) / 2;
    const drawY = (THUMB_HEIGHT - drawH) / 2;
    ctx.drawImage(source, drawX, drawY, drawW, drawH);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

interface UseBgClipImagesParams {
  bgAsset: MediaAsset | null;
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  clips: readonly BackgroundClip[];
  playbackStore: PlaybackTimeStore;
}

/**
 * Manages a bounded 3-clip LRU window of downscaled ImageBitmaps for 60fps multi-background
 * preview playback + lightweight 160x90 timeline thumbnail data URLs.
 */
export function useBgClipImages({
  bgAsset,
  bgAssets,
  clips,
  playbackStore,
}: UseBgClipImagesParams) {
  const [imageVersion, setImageVersion] = useState(0);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});

  const cacheRef = useRef<Map<string, DecodedEntry>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const thumbInFlightRef = useRef<Set<string>>(new Set());
  const thumbnailsRef = useRef<Record<string, string>>({});
  const unmountedRef = useRef(false);

  // Build assetId -> url lookup map (combining bgAssets and legacy bgAsset)
  const urlByAssetId = useMemo(() => {
    const map = new Map<string, string>();
    if (bgAssets) {
      for (const [id, asset] of Object.entries(bgAssets)) {
        if (asset?.url) map.set(id, asset.url);
      }
    }
    if (bgAsset?.id && bgAsset.url) {
      map.set(bgAsset.id, bgAsset.url);
    }
    return map;
  }, [bgAsset, bgAssets]);

  const urlByAssetIdRef = useRef(urlByAssetId);
  urlByAssetIdRef.current = urlByAssetId;

  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const evictLruIfNeeded = useCallback((protectedIds: ReadonlySet<string>) => {
    const cache = cacheRef.current;
    while (cache.size > MAX_DECODED_PREVIEW_IMAGES) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [key, entry] of cache.entries()) {
        if (protectedIds.has(key)) continue;
        if (entry.lastUsed < oldestTime) {
          oldestTime = entry.lastUsed;
          oldestKey = key;
        }
      }
      if (!oldestKey) break;
      const evicted = cache.get(oldestKey);
      if (evicted) closeDecodedEntry(evicted);
      cache.delete(oldestKey);
    }
  }, []);

  const ensureDecoded = useCallback(
    (assetId: string | undefined, protectedIds: ReadonlySet<string>) => {
      if (!assetId) return;
      const url = urlByAssetIdRef.current.get(assetId);
      if (!url) return;

      const cache = cacheRef.current;
      const existing = cache.get(assetId);
      if (existing && existing.url === url) {
        existing.lastUsed = performance.now();
        return;
      }
      if (existing && existing.url !== url) {
        closeDecodedEntry(existing);
        cache.delete(assetId);
      }

      if (inFlightRef.current.has(assetId)) return;

      const promise = decodeDownscaledPreviewImage(url)
        .then((decoded) => {
          inFlightRef.current.delete(assetId);
          if (!decoded) return;
          if (unmountedRef.current || urlByAssetIdRef.current.get(assetId) !== url) {
            closeDecodedEntry(decoded);
            return;
          }
          cache.set(assetId, decoded);
          evictLruIfNeeded(protectedIds);

          if (!thumbnailsRef.current[assetId]) {
            const thumb = renderThumbnailDataUrl(decoded.source);
            if (thumb) {
              thumbnailsRef.current = { ...thumbnailsRef.current, [assetId]: thumb };
              setThumbnails(thumbnailsRef.current);
            }
          }
          setImageVersion((v) => v + 1);
        })
        .catch(() => {
          inFlightRef.current.delete(assetId);
        });

      inFlightRef.current.set(assetId, promise);
    },
    [evictLruIfNeeded]
  );

  /** Prewarms the active clip and next clip (1s lookahead) into the 3-slot LRU window. */
  const prewarmForTime = useCallback(
    (masterTimeSec: number) => {
      const currentClips = clipsRef.current;
      if (currentClips.length === 0) return;

      const evalNow = evaluateBackgroundAtTime(currentClips, masterTimeSec);
      const evalAhead = evaluateBackgroundAtTime(currentClips, masterTimeSec + 1.25);

      const protectedIds = new Set<string>();
      const toWarm: string[] = [];

      const pushClip = (clip: BackgroundClip | null | undefined) => {
        if (!clip || clip.mode !== "image" || !clip.imageVisible || !clip.imageAssetId) return;
        if (!protectedIds.has(clip.imageAssetId)) {
          protectedIds.add(clip.imageAssetId);
          toWarm.push(clip.imageAssetId);
        }
      };

      pushClip(evalNow?.primary);
      pushClip(evalNow?.secondary);
      pushClip(evalAhead?.primary);
      pushClip(evalAhead?.secondary);

      if (evalNow && evalNow.primaryIndex + 1 < currentClips.length) {
        pushClip(currentClips[evalNow.primaryIndex + 1]);
      }

      for (const id of toWarm) {
        ensureDecoded(id, protectedIds);
      }
    },
    [ensureDecoded]
  );

  // Prewarm immediately when clips or asset map changes
  useEffect(() => {
    prewarmForTime(playbackStore.getTime());
  }, [clips, urlByAssetId, playbackStore, prewarmForTime]);

  // Generate lightweight 160x90 timeline thumbnails for any clip assets not yet thumbnailed
  useEffect(() => {
    const uniqueImageIds = new Set<string>();
    for (const clip of clips) {
      if (clip.mode === "image" && clip.imageAssetId && urlByAssetId.has(clip.imageAssetId)) {
        uniqueImageIds.add(clip.imageAssetId);
      }
    }

    let cancelled = false;
    for (const assetId of uniqueImageIds) {
      if (thumbnailsRef.current[assetId] || thumbInFlightRef.current.has(assetId)) continue;
      const url = urlByAssetId.get(assetId);
      if (!url) continue;

      const cached = cacheRef.current.get(assetId);
      if (cached && cached.url === url) {
        const thumb = renderThumbnailDataUrl(cached.source);
        if (thumb && !cancelled) {
          thumbnailsRef.current = { ...thumbnailsRef.current, [assetId]: thumb };
          setThumbnails(thumbnailsRef.current);
        }
        continue;
      }

      thumbInFlightRef.current.add(assetId);
      void loadHtmlImg(url).then((img) => {
        thumbInFlightRef.current.delete(assetId);
        if (cancelled || unmountedRef.current || !img) return;
        const thumb = renderThumbnailDataUrl(img);
        if (thumb) {
          thumbnailsRef.current = { ...thumbnailsRef.current, [assetId]: thumb };
          setThumbnails(thumbnailsRef.current);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [clips, urlByAssetId]);

  // Dispose all ImageBitmaps cleanly on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      for (const entry of cacheRef.current.values()) {
        closeDecodedEntry(entry);
      }
      cacheRef.current.clear();
      inFlightRef.current.clear();
    };
  }, []);

  const getClipImage = useCallback((assetId: string | undefined): BgImageSource => {
    if (!assetId) return null;
    const entry = cacheRef.current.get(assetId);
    if (!entry) return null;
    const expectedUrl = urlByAssetIdRef.current.get(assetId);
    if (expectedUrl && entry.url !== expectedUrl) return null;
    entry.lastUsed = performance.now();
    return entry.source;
  }, []);

  return {
    getClipImage,
    prewarmForTime,
    thumbnails,
    imageVersion,
  };
}
