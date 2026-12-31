import path from "node:path";

/**
 * Resolves the FFmpeg executable path.
 * Honors `TAYMING_FFMPEG_PATH` (set by the portable Desktop App when bundling FFmpeg)
 * and falls back to `"ffmpeg"` on the system PATH.
 */
export function getFfmpegPath(): string {
  const custom = process.env.TAYMING_FFMPEG_PATH?.trim();
  return custom ? path.resolve(custom) : "ffmpeg";
}

/**
 * Resolves the FFprobe executable path.
 * Honors `TAYMING_FFPROBE_PATH` (set by the portable Desktop App when bundling FFprobe)
 * and falls back to `"ffprobe"` on the system PATH.
 */
export function getFfprobePath(): string {
  const custom = process.env.TAYMING_FFPROBE_PATH?.trim();
  return custom ? path.resolve(custom) : "ffprobe";
}

/**
 * Resolves the root directory for user data (`projects/`, `exports/`, `presets/`).
 * Honors `TAYMING_DATA_DIR` (used by portable Electron builds so data lives beside the exe
 * instead of inside a read-only installation folder), falling back to `process.cwd()`.
 */
export function getDataRoot(): string {
  const custom = process.env.TAYMING_DATA_DIR?.trim();
  return custom ? path.resolve(custom) : process.cwd();
}

/**
 * Resolves the root directory for ephemeral runtime storage (`media/`, `jobs/`, `preferences.json`).
 * Honors `TAYMING_TMP_DIR`, then `<TAYMING_DATA_DIR>/tmp`, falling back to `<cwd>/server/tmp`.
 */
export function getTmpRoot(): string {
  const customTmp = process.env.TAYMING_TMP_DIR?.trim();
  if (customTmp) return path.resolve(customTmp);
  const customData = process.env.TAYMING_DATA_DIR?.trim();
  if (customData) return path.join(path.resolve(customData), "tmp");
  return path.resolve(process.cwd(), "server", "tmp");
}

export function getTmpMediaDir(): string {
  return path.join(getTmpRoot(), "media");
}

export function getTmpJobsDir(): string {
  return path.join(getTmpRoot(), "jobs");
}

export function getDefaultPrefsPath(): string {
  return path.join(getTmpRoot(), "preferences.json");
}

/**
 * Resolves the bundled fonts directory (containing open-source NotoEmoji.ttf & bundled OFL fonts).
 * Honors `TAYMING_FONTS_DIR` (set by the packaged Desktop App) and falls back to `<cwd>/assets/fonts`.
 */
export function getFontsDir(): string {
  const custom = process.env.TAYMING_FONTS_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.resolve(process.cwd(), "assets", "fonts");
}

/**
 * Resolves the persistent directory for user-downloaded Google Fonts (`.ttf` + `meta.json`).
 * Lives inside `<dataRoot>/user-fonts/google` so downloaded fonts survive restarts and work offline
 * in both portable Desktop builds and local dev sessions.
 */
export function getGoogleFontsCacheDir(): string {
  const custom = process.env.TAYMING_GOOGLE_FONTS_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.join(getDataRoot(), "user-fonts", "google");
}
