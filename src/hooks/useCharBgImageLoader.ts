import { useEffect, useRef, useState } from "react";
import type { MediaAsset } from "../shared/types";

/**
 * Loads and caches HTMLImageElement instances for all character-background MediaAssets
 * in the active aspect view so Live Preview renders custom cutout PNGs immediately with zero flicker.
 */
export function useCharBgImageLoader(
  assets: Readonly<Record<string, MediaAsset>> | undefined
): Readonly<Record<string, HTMLImageElement>> {
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  const urlCacheRef = useRef<Map<string, { url: string; img: HTMLImageElement }>>(new Map());

  useEffect(() => {
    const entries = Object.entries(assets ?? {});
    if (entries.length === 0) {
      setImages((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    let cancelled = false;
    const syncState = () => {
      if (cancelled) return;
      const next: Record<string, HTMLImageElement> = {};
      for (const [id, asset] of entries) {
        const cached = urlCacheRef.current.get(id);
        if (cached && cached.url === asset.url && cached.img.complete && cached.img.naturalWidth > 0) {
          next[id] = cached.img;
        }
      }
      setImages((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[k] === next[k])
        ) {
          return prev;
        }
        return next;
      });
    };

    for (const [id, asset] of entries) {
      const existing = urlCacheRef.current.get(id);
      if (existing && existing.url === asset.url) continue;

      const img = new Image();
      img.crossOrigin = "anonymous";
      urlCacheRef.current.set(id, { url: asset.url, img });
      img.onload = syncState;
      img.onerror = syncState;
      img.src = asset.url;
    }

    // Prune removed asset IDs from cache
    const activeIds = new Set(entries.map(([id]) => id));
    for (const cachedId of urlCacheRef.current.keys()) {
      if (!activeIds.has(cachedId)) {
        urlCacheRef.current.delete(cachedId);
      }
    }

    syncState();

    return () => {
      cancelled = true;
    };
  }, [assets]);

  return images;
}
