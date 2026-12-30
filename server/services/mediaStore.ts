import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { readdir, stat as statAsync, unlink } from "node:fs/promises";
import path from "node:path";
import type { Request, Response } from "express";
import type { MediaAsset } from "../../src/shared/types.js";
import { getFfprobePath, getTmpMediaDir } from "./binaries.js";
import { writeJsonAtomicSync } from "./fsAtomic.js";
import { invalidateVisualizerCache } from "./visualizerService.js";
import { invalidateWaveformCache } from "./waveformService.js";

const DEFAULT_TEMP_MEDIA_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StoredAsset extends MediaAsset {
  filePath: string;
  createdAt: number;
  ownedByTemp: boolean;
}

const assets = new Map<string, StoredAsset>();
/** Secondary index mapping `${kind}:${resolvedPath}` -> assetId for O(1) dedup lookups. */
const pathKindIndex = new Map<string, string>();
let hydratedManifestPath: string | null = null;
let manifestDirty = false;

function indexKey(kind: StoredAsset["kind"], filePath: string): string {
  return `${kind}:${path.resolve(filePath)}`;
}

function getManifestPath(): string {
  return process.env.TAYMING_MEDIA_MANIFEST_PATH
    ? path.resolve(process.env.TAYMING_MEDIA_MANIFEST_PATH)
    : path.join(getTmpMediaDir(), "manifest.json");
}

function saveManifest(): void {
  try {
    const manifestPath = getManifestPath();
    writeJsonAtomicSync(manifestPath, [...assets.values()]);
    manifestDirty = false;
  } catch {
    // Ignore transient manifest write errors
  }
}

export function flushManifest(): void {
  if (manifestDirty) {
    saveManifest();
  }
}

function setAssetInMemory(asset: StoredAsset): void {
  const existing = assets.get(asset.id);
  if (existing) {
    pathKindIndex.delete(indexKey(existing.kind, existing.filePath));
  }
  assets.set(asset.id, asset);
  pathKindIndex.set(indexKey(asset.kind, asset.filePath), asset.id);
}

function removeAssetFromMemory(asset: StoredAsset): void {
  assets.delete(asset.id);
  const key = indexKey(asset.kind, asset.filePath);
  if (pathKindIndex.get(key) === asset.id) {
    pathKindIndex.delete(key);
  }
}

function ensureHydrated(): void {
  const manifestPath = getManifestPath();
  if (hydratedManifestPath === manifestPath) return;
  hydratedManifestPath = manifestPath;
  assets.clear();
  pathKindIndex.clear();
  manifestDirty = false;
  if (!existsSync(manifestPath)) return;

  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return;
    let pruned = false;
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof (item as StoredAsset).id === "string" &&
        typeof (item as StoredAsset).filePath === "string" &&
        existsSync((item as StoredAsset).filePath)
      ) {
        const stored = item as StoredAsset;
        setAssetInMemory({
          ...stored,
          url: `/api/media/${stored.id}`,
        });
      } else {
        pruned = true;
      }
    }
    if (pruned) saveManifest();
  } catch {
    // Ignore malformed manifest
  }
}

export function resetMediaStoreCache(): void {
  hydratedManifestPath = null;
  assets.clear();
  pathKindIndex.clear();
  manifestDirty = false;
}

function ensureMediaDir(): string {
  const dir = getTmpMediaDir();
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getMediaDir(): string {
  return ensureMediaDir();
}

interface ProbeInfo {
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  width?: number;
  height?: number;
}

async function probeMedia(filePath: string, kind: "audio" | "image" | "logo"): Promise<ProbeInfo> {
  return new Promise((resolve) => {
    const args =
      kind === "audio"
        ? [
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "format=duration:stream=sample_rate,channels",
            "-of",
            "json",
            filePath,
          ]
        : [
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "json",
            filePath,
          ];

    const proc = spawn(getFfprobePath(), args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    proc.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    proc.on("error", () => resolve({}));
    proc.on("close", (code) => {
      if (code !== 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        if (kind === "audio") {
          const duration = Number.parseFloat(parsed?.format?.duration);
          const stream = parsed?.streams?.[0];
          const sampleRate = Number.parseInt(stream?.sample_rate, 10);
          const channels = Number.parseInt(stream?.channels, 10);
          resolve({
            durationSec: Number.isFinite(duration) ? duration : undefined,
            sampleRate: Number.isFinite(sampleRate) ? sampleRate : undefined,
            channels: Number.isFinite(channels) ? channels : undefined,
          });
        } else {
          const stream = parsed?.streams?.[0];
          const width = Number.parseInt(stream?.width, 10);
          const height = Number.parseInt(stream?.height, 10);
          resolve({
            width: Number.isFinite(width) ? width : undefined,
            height: Number.isFinite(height) ? height : undefined,
          });
        }
      } catch {
        resolve({});
      }
    });
  });
}

export function checkBinaryAvailable(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(bin, ["-version"], { stdio: "ignore" });
    proc.on("error", () => resolve(false));
    proc.on("close", (code) => resolve(code === 0));
  });
}

function normalizeMimeType(
  originalName: string,
  providedMime: string,
  kind: "audio" | "image" | "logo"
): string {
  const ext = path.extname(originalName).toLowerCase();
  if (kind === "audio") {
    const map: Record<string, string> = {
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".flac": "audio/flac",
      ".opus": "audio/opus",
      ".webm": "audio/webm",
    };
    return map[ext] || (providedMime.startsWith("audio/") ? providedMime : "audio/mpeg");
  }
  const imgMap: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
  };
  return imgMap[ext] || (providedMime.startsWith("image/") ? providedMime : "image/png");
}

export async function registerUploadedAsset(
  file: Express.Multer.File,
  kind: "audio" | "image" | "logo"
): Promise<StoredAsset> {
  ensureHydrated();
  const id = randomUUID();
  const info = await probeMedia(file.path, kind);
  const mimeType = normalizeMimeType(file.originalname, file.mimetype, kind);
  const asset: StoredAsset = {
    id,
    originalName: file.originalname,
    mimeType,
    sizeBytes: file.size,
    kind,
    url: `/api/media/${id}`,
    filePath: file.path,
    createdAt: Date.now(),
    ownedByTemp: true,
    ...info,
  };
  setAssetInMemory(asset);
  saveManifest();
  return asset;
}

export async function registerExistingFile(params: {
  filePath: string;
  originalName: string;
  mimeType?: string;
  kind: "audio" | "image" | "logo";
  existingInfo?: ProbeInfo;
  deferSave?: boolean;
}): Promise<StoredAsset> {
  ensureHydrated();
  const resolvedPath = path.resolve(params.filePath);
  const stat = await statAsync(resolvedPath);
  const info =
    params.existingInfo &&
    (params.existingInfo.durationSec !== undefined || params.existingInfo.width !== undefined)
      ? params.existingInfo
      : await probeMedia(resolvedPath, params.kind);
  const mimeType = normalizeMimeType(params.originalName, params.mimeType || "", params.kind);

  // Reuse existing asset ID in O(1) when the same file & kind are already mounted
  // so saving an active project does not force <audio src> to reload.
  const existingId = pathKindIndex.get(indexKey(params.kind, resolvedPath));

  const id = existingId || randomUUID();
  const asset: StoredAsset = {
    id,
    originalName: params.originalName,
    mimeType,
    sizeBytes: stat.size,
    kind: params.kind,
    url: `/api/media/${id}`,
    filePath: resolvedPath,
    createdAt: Date.now(),
    ownedByTemp: false,
    ...info,
  };
  setAssetInMemory(asset);
  if (params.deferSave) {
    manifestDirty = true;
  } else {
    saveManifest();
  }
  return asset;
}

export function getAsset(id: string | undefined): StoredAsset | undefined {
  if (!id) return undefined;
  ensureHydrated();
  const asset = assets.get(id);
  if (!asset) return undefined;
  if (!existsSync(asset.filePath)) {
    removeAssetFromMemory(asset);
    saveManifest();
    return undefined;
  }
  return asset;
}

export function deleteAsset(id: string): boolean {
  ensureHydrated();
  const asset = assets.get(id);
  if (!asset) return false;
  removeAssetFromMemory(asset);
  invalidateWaveformCache(id);
  invalidateVisualizerCache(id);
  if (asset.ownedByTemp) {
    try {
      if (existsSync(asset.filePath)) unlinkSync(asset.filePath);
    } catch {
      // Ignore cleanup errors
    }
  }
  saveManifest();
  return true;
}

/**
 * Startup garbage collector for orphaned temporary uploads older than `maxAgeMs` (default 7 days).
 * Preserves recent unsaved drafts and never touches project/preset-owned media files.
 */
export async function pruneOrphanedTempAssets(
  maxAgeMs = DEFAULT_TEMP_MEDIA_TTL_MS
): Promise<number> {
  ensureHydrated();
  const cutoff = Date.now() - maxAgeMs;
  let removedCount = 0;

  // 1. Prune expired ownedByTemp manifest entries
  for (const asset of [...assets.values()]) {
    if (!asset.ownedByTemp) continue;
    if (asset.createdAt >= cutoff) continue;
    removeAssetFromMemory(asset);
    invalidateWaveformCache(asset.id);
    invalidateVisualizerCache(asset.id);
    if (existsSync(asset.filePath)) {
      await unlink(asset.filePath).catch(() => {});
    }
    removedCount++;
  }
  if (removedCount > 0) {
    saveManifest();
  }

  // 2. Sweep any untracked leftover files in tmp media dir older than maxAgeMs
  const tmpMediaDir = getTmpMediaDir();
  if (!existsSync(tmpMediaDir)) return removedCount;
  const trackedPaths = new Set<string>([...assets.values()].map((a) => path.resolve(a.filePath)));
  const manifestResolved = path.resolve(getManifestPath());

  try {
    const entries = await readdir(tmpMediaDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.resolve(tmpMediaDir, entry.name);
      if (fullPath === manifestResolved || trackedPaths.has(fullPath)) continue;
      if (entry.name.endsWith(".tmp")) {
        await unlink(fullPath).catch(() => {});
        removedCount++;
        continue;
      }
      try {
        const st = await statAsync(fullPath);
        if (st.mtimeMs < cutoff) {
          await unlink(fullPath).catch(() => {});
          removedCount++;
        }
      } catch {
        // Ignore stat errors on already-removed files
      }
    }
  } catch {
    // Ignore sweep errors
  }

  return removedCount;
}

export function toPublicAsset(asset: StoredAsset): MediaAsset {
  const { filePath: _filePath, createdAt: _createdAt, ownedByTemp: _ownedByTemp, ...pub } = asset;
  return pub;
}

function pipeReadStreamSafely(
  stream: ReturnType<typeof createReadStream>,
  res: Response
): void {
  const destroyStream = () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };
  res.once("close", destroyStream);
  stream.once("error", () => {
    destroyStream();
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to stream media file." });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  stream.pipe(res);
}

export function streamAssetWithRanges(asset: StoredAsset, req: Request, res: Response): void {
  let stat: ReturnType<typeof statSync>;
  try {
    stat = statSync(asset.filePath);
  } catch {
    res.status(404).json({ error: "Media file no longer exists on disk." });
    return;
  }

  const total = stat.size;
  const range = req.headers.range;

  res.setHeader("Content-Type", asset.mimeType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "private, max-age=3600");

  if (!range) {
    res.setHeader("Content-Length", total);
    res.status(200);
    pipeReadStreamSafely(createReadStream(asset.filePath), res);
    return;
  }

  const parts = range.replace(/bytes=/, "").split("-");
  let start: number;
  let end: number;
  if (parts[0] === "" && parts[1]) {
    const suffixLen = Number.parseInt(parts[1], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  } else {
    start = Number.parseInt(parts[0], 10);
    end = parts[1] ? Number.parseInt(parts[1], 10) : total - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start >= total || end >= total || start > end) {
    res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
    return;
  }

  const chunkSize = end - start + 1;
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
  res.setHeader("Content-Length", chunkSize);
  pipeReadStreamSafely(createReadStream(asset.filePath, { start, end }), res);
}
