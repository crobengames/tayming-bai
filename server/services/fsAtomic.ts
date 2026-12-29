import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { badRequest } from "./httpError.js";

export const TRANSIENT_FS_CODES = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries an async filesystem operation on transient Windows lock errors
 * (e.g. Explorer thumbnails, antivirus scans, concurrent test handles).
 */
export async function retryFsOp<T>(op: () => Promise<T>, maxAttempts = 8): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === maxAttempts) {
        throw err;
      }
      await delay(Math.min(1500, 100 * attempt));
    }
  }
  throw lastErr;
}

function makeUniqueTempPath(filePath: string): string {
  return `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
}

/**
 * Atomically writes formatted JSON via a unique temporary file + Windows-safe rename retry.
 */
export async function writeJsonAtomicAsync(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = makeUniqueTempPath(filePath);
  const content = JSON.stringify(data, null, 2);
  try {
    await writeFile(tmpPath, content, "utf8");
    await retryFsOp(() => rename(tmpPath, filePath));
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Synchronous atomic JSON write with unique temp suffix and Windows lock fallback.
 * Used only by lightweight config/manifest stores that expose sync APIs.
 */
export function writeJsonAtomicSync(filePath: string, data: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = makeUniqueTempPath(filePath);
  const content = JSON.stringify(data, null, 2);
  try {
    writeFileSync(tmpPath, content, "utf8");
    let renamed = false;
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        renameSync(tmpPath, filePath);
        renamed = true;
        break;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (!code || !TRANSIENT_FS_CODES.has(code) || attempt === 6) {
          // Final fallback: write directly to target if rename is momentarily blocked on Windows
          if (code && TRANSIENT_FS_CODES.has(code)) {
            writeFileSync(filePath, content, "utf8");
            renamed = true;
            break;
          }
          throw err;
        }
      }
    }
    if (!renamed) {
      writeFileSync(filePath, content, "utf8");
    }
  } finally {
    if (existsSync(tmpPath)) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup errors
      }
    }
  }
}

export async function removePathSafeAsync(targetPath: string, maxAttempts = 6): Promise<void> {
  if (!existsSync(targetPath)) return;
  await retryFsOp(() => rm(targetPath, { recursive: true, force: true }), maxAttempts);
}

/**
 * Extracts a safe file extension (e.g. ".mp3"), guarding against invalid chars or bare ".".
 */
export function sanitizeFileExtension(originalName: string): string {
  const cleaned = path.extname(originalName || "").replace(/[^a-zA-Z0-9.]/g, "");
  return cleaned.length > 1 && cleaned.startsWith(".") ? cleaned : ".bin";
}

/**
 * Validates that `fileName` is a single safe basename inside `parentDir` with no traversal segments.
 * Returns the resolved child path guaranteed to reside inside `path.resolve(parentDir)`.
 */
export function assertSafeChildPath(parentDir: string, fileName: string): string {
  const raw = String(fileName || "").trim();
  if (
    !raw ||
    raw === "." ||
    raw === ".." ||
    raw.includes("/") ||
    raw.includes("\\") ||
    raw.includes("\0") ||
    path.basename(raw) !== raw
  ) {
    throw badRequest("Invalid media file name.");
  }

  const resolvedParent = path.resolve(parentDir);
  const resolvedChild = path.resolve(resolvedParent, raw);
  const relative = path.relative(resolvedParent, resolvedChild);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw badRequest("Media file path escapes allowed directory.");
  }

  return resolvedChild;
}

/**
 * Builds an RFC 5987 safe Content-Disposition header supporting Unicode filenames
 * without throwing Node's ERR_INVALID_CHAR on non-ASCII characters or quotes.
 */
export function buildContentDispositionHeader(downloadName: string): string {
  const cleanName = String(downloadName || "tayming-bai-video.mp4")
    .replace(/[\r\n\0]/g, "")
    .trim() || "tayming-bai-video.mp4";
  const asciiFallback =
    cleanName
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_")
      .trim() || "tayming-bai-video.mp4";
  const encoded = encodeURIComponent(cleanName).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
