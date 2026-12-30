export type MediaDropKind = "audio" | "background" | "logo" | "subtitle";

export interface FileLike {
  name: string;
  type: string;
}

export interface DataTransferLike {
  types?: ArrayLike<string> | readonly string[] | null;
}

export type DropFileResult<T extends FileLike = File> =
  | { status: "empty" }
  | { status: "ok"; file: T }
  | { status: "invalid"; error: string; rejectedFileName: string };

const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".flac",
  ".aac",
  ".opus",
  ".webm",
]);

const RASTER_IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".avif",
]);

const SUBTITLE_EXTENSIONS = new Set([".srt", ".lrc", ".txt"]);

const KIND_LABELS: Record<MediaDropKind, { noun: string; expected: string }> = {
  audio: {
    noun: "audio file",
    expected: "MP3, WAV, M4A, OGG, FLAC, or AAC",
  },
  background: {
    noun: "background image",
    expected: "PNG, JPG, WEBP, GIF, BMP, or AVIF",
  },
  logo: {
    noun: "logo image",
    expected: "PNG, JPG, WEBP, GIF, BMP, or AVIF",
  },
  subtitle: {
    noun: "subtitle file",
    expected: ".SRT, .LRC, or .TXT",
  },
};

export function getLowercaseExtension(filename: string): string {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1) return "";
  return trimmed.slice(dot).toLowerCase();
}

/**
 * Returns true when a drag event carries OS files (ignoring internal text/element drags).
 */
export function hasDraggedFiles(dataTransfer: DataTransferLike | null | undefined): boolean {
  const types = dataTransfer?.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === "Files") return true;
  }
  return false;
}

export function isAcceptedDropFile(file: FileLike, kind: MediaDropKind): boolean {
  const ext = getLowercaseExtension(file.name);
  const mime = (file.type || "").trim().toLowerCase();

  if (kind === "audio") {
    if (mime.startsWith("audio/")) return true;
    if (AUDIO_EXTENSIONS.has(ext)) {
      if (!mime || mime === "application/octet-stream") return true;
      if (ext === ".webm" && mime === "video/webm") return true;
      if (ext === ".ogg" && mime === "video/ogg") return true;
    }
    return false;
  }

  if (kind === "background" || kind === "logo") {
    if (ext === ".svg" || mime === "image/svg+xml") return false;
    if (mime.startsWith("image/")) return true;
    if (RASTER_IMAGE_EXTENSIONS.has(ext)) {
      return !mime || mime === "application/octet-stream";
    }
    return false;
  }

  // subtitle: require .srt, .lrc, or .txt extension (avoid accepting arbitrary text/code files)
  if (!SUBTITLE_EXTENSIONS.has(ext)) return false;
  if (mime.startsWith("audio/") || mime.startsWith("video/") || mime.startsWith("image/")) {
    return false;
  }
  return true;
}

export function formatUnsupportedDropError(
  kind: MediaDropKind,
  fileName: string,
  totalDropped = 1
): string {
  const { noun, expected } = KIND_LABELS[kind];
  if (totalDropped > 1) {
    return `None of the ${totalDropped} dropped files is a supported ${noun}. Drop ${expected}.`;
  }
  const safeName = fileName.trim() || "this file";
  return `Unsupported ${noun} "${safeName}". Drop ${expected}.`;
}

/**
 * Selects the first dropped file that matches `kind`, or returns a descriptive error.
 */
export function pickDroppedFile<T extends FileLike>(
  files: ArrayLike<T> | null | undefined,
  kind: MediaDropKind
): DropFileResult<T> {
  if (!files || files.length === 0) {
    return { status: "empty" };
  }

  for (let i = 0; i < files.length; i += 1) {
    const candidate = files[i];
    if (candidate && isAcceptedDropFile(candidate, kind)) {
      return { status: "ok", file: candidate };
    }
  }

  const first = files[0];
  const rejectedFileName = first?.name ?? "";
  return {
    status: "invalid",
    rejectedFileName,
    error: formatUnsupportedDropError(kind, rejectedFileName, files.length),
  };
}
