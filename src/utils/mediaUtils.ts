/**
 * Shared browser-only media helpers (image element loading & linear PCM resampling)
 * reused across browser MP4 export, sprite rasterization, and client-side audio analysis.
 */

export function loadHtmlImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function resampleChannel(
  src: Float32Array,
  srcSr: number,
  dstSr: number
): Float32Array {
  if (srcSr === dstSr) return src;
  const srcLen = src.length;
  const dstLen = Math.max(1, Math.round((srcLen / srcSr) * dstSr));
  const out = new Float32Array(dstLen);
  const ratio = srcSr / dstSr;
  for (let i = 0; i < dstLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const next = Math.min(srcLen - 1, idx + 1);
    const frac = pos - idx;
    out[i] = src[idx] * (1 - frac) + src[next] * frac;
  }
  return out;
}
