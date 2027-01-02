import { spawnSync } from "node:child_process";
import path from "node:path";

export type FilterComplexScriptFlag = "-/filter_complex" | "-filter_complex_script";

const binaryAvailableCache = new Map<string, boolean>();
const filterComplexFlagCache = new Map<string, FilterComplexScriptFlag>();

/** Checks whether a CLI binary (e.g. ffmpeg/ffprobe) is executable (cached per path). */
export function isBinaryAvailable(binPath: string): boolean {
  const cached = binaryAvailableCache.get(binPath);
  if (cached !== undefined) return cached;
  const res = spawnSync(binPath, ["-version"], { stdio: "ignore" });
  const ok = !res.error && res.status === 0;
  binaryAvailableCache.set(binPath, ok);
  return ok;
}

/**
 * Returns the FFmpeg flag to read a complex filtergraph from a file:
 * - FFmpeg 7.0+ (including 8.x/9.x, which removed `-filter_complex_script`): `-/filter_complex`
 * - Legacy FFmpeg 4.x–6.x: `-filter_complex_script`
 */
export function getFilterComplexScriptFlag(ffmpegBin = getFfmpegPath()): FilterComplexScriptFlag {
  const cached = filterComplexFlagCache.get(ffmpegBin);
  if (cached) return cached;

  let flag: FilterComplexScriptFlag = "-/filter_complex";
  try {
    const res = spawnSync(ffmpegBin, ["-version"], { encoding: "utf8" });
    const firstLine = (res.stdout || "").split(/\r?\n/)[0] || "";
    const match = firstLine.match(/ffmpeg version\s+n?(\d+)\./i);
    if (match) {
      const major = Number.parseInt(match[1], 10);
      if (Number.isFinite(major) && major > 0 && major < 7) {
        flag = "-filter_complex_script";
      }
    }
  } catch {
    // Default to modern -/filter_complex
  }

  filterComplexFlagCache.set(ffmpegBin, flag);
  return flag;
}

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
