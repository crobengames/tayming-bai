import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import type { MediaAsset } from "../../src/shared/types.js";
import { invalidateWaveformCache } from "./waveformService.js";

const TMP_MEDIA_DIR = path.resolve(process.cwd(), "server", "tmp", "media");

export interface StoredAsset extends MediaAsset {
  filePath: string;
  createdAt: number;
  ownedByTemp: boolean;
}

const assets = new Map<string, StoredAsset>();
let hydratedManifestPath: string | null = null;

function getManifestPath(): string {
  return process.env.TAYMING_MEDIA_MANIFEST_PATH
    ? path.resolve(process.env.TAYMING_MEDIA_MANIFEST_PATH)
    : path.join(TMP_MEDIA_DIR, "manifest.json");
}

function saveManifest(): void {
  try {
    const manifestPath = getManifestPath();
    mkdirSync(path.dirname(manifestPath), { recursive: true });
    const tmpPath = `${manifestPath}.tmp`;
    const entries = [...assets.values()];
    writeFileSync(tmpPath, JSON.stringify(entries, null, 2), "utf8");
    renameSync(tmpPath, manifestPath);
  } catch {
    // Ignore transient manifest write errors
  }
}

function ensureHydrated(): void {
  const manifestPath = getManifestPath();
  if (hydratedManifestPath === manifestPath) return;
  hydratedManifestPath = manifestPath;
  assets.clear();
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
        assets.set(stored.id, {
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
}

export function ensureMediaDir(): void {
  if (!existsSync(TMP_MEDIA_DIR)) {
    mkdirSync(TMP_MEDIA_DIR, { recursive: true });
  }
}

export function getMediaDir(): string {
  ensureMediaDir();
  return TMP_MEDIA_DIR;
}

interface ProbeInfo {
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  width?: number;
  height?: number;
}

export async function probeMedia(filePath: string, kind: "audio" | "image" | "logo"): Promise<ProbeInfo> {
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

    const proc = spawn("ffprobe", args, { stdio: ["ignore", "pipe", "pipe"] });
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

function normalizeMimeType(originalName: string, providedMime: string, kind: "audio" | "image" | "logo"): string {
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
  assets.set(id, asset);
  saveManifest();
  return asset;
}

export async function registerExistingFile(params: {
  filePath: string;
  originalName: string;
  mimeType?: string;
  kind: "audio" | "image" | "logo";
  existingInfo?: ProbeInfo;
}): Promise<StoredAsset> {
  ensureHydrated();
  const resolvedPath = path.resolve(params.filePath);
  const stat = statSync(resolvedPath);
  const info =
    params.existingInfo &&
    (params.existingInfo.durationSec !== undefined || params.existingInfo.width !== undefined)
      ? params.existingInfo
      : await probeMedia(resolvedPath, params.kind);
  const mimeType = normalizeMimeType(params.originalName, params.mimeType || "", params.kind);

  // Reuse existing asset ID when the same file & kind are already mounted
  // so saving an active project does not force <audio src> to reload.
  let existingId: string | undefined;
  for (const existing of assets.values()) {
    if (existing.kind === params.kind && path.resolve(existing.filePath) === resolvedPath) {
      existingId = existing.id;
      break;
    }
  }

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
  assets.set(id, asset);
  saveManifest();
  return asset;
}

export function getAsset(id: string | undefined): StoredAsset | undefined {
  if (!id) return undefined;
  ensureHydrated();
  const asset = assets.get(id);
  if (!asset) return undefined;
  if (!existsSync(asset.filePath)) {
    assets.delete(id);
    saveManifest();
    return undefined;
  }
  return asset;
}

export function deleteAsset(id: string): boolean {
  ensureHydrated();
  const asset = assets.get(id);
  if (!asset) return false;
  assets.delete(id);
  invalidateWaveformCache(id);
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

export function toPublicAsset(asset: StoredAsset): MediaAsset {
  const { filePath: _filePath, createdAt: _createdAt, ownedByTemp: _ownedByTemp, ...pub } = asset;
  return pub;
}

export function streamAssetWithRanges(asset: StoredAsset, req: Request, res: Response): void {
  const stat = statSync(asset.filePath);
  const total = stat.size;
  const range = req.headers.range;

  res.setHeader("Content-Type", asset.mimeType);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "private, max-age=3600");

  if (!range) {
    res.setHeader("Content-Length", total);
    res.status(200);
    createReadStream(asset.filePath).pipe(res);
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
  createReadStream(asset.filePath, { start, end }).pipe(res);
}
