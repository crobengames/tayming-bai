import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BUNDLED_FONT_DEFINITIONS,
  BUNDLED_FONT_OPTIONS,
  getBundledFontDefinition,
  isBundledFontFamily,
  isExcludedFontFamily,
  type FontCatalogResponse,
  type FontOption,
} from "../../src/shared/fonts.js";
import { getFontsDir } from "./binaries.js";
import { listCachedGoogleFonts } from "./googleFonts.js";

export interface ParsedFontFace {
  family: string;
  assMetricScale: number;
  isRegular: boolean;
  isMonospace: boolean;
  supportsBasicLatin: boolean;
}

export interface DiscoveredSystemFont {
  family: string;
  assMetricScale: number;
  isMonospace: boolean;
  filePaths: string[];
  isUserLocal: boolean;
}

export interface StageableFontFile {
  srcPath: string;
  destFileName: string;
}

const FONT_FILE_EXTS = new Set([".ttf", ".otf", ".ttc"]);
const MAX_STAGEABLE_FONT_BYTES = 25 * 1024 * 1024;
const MAX_SCAN_DEPTH = 4;
const SCAN_CONCURRENCY = 24;

function decodeUtf16Be(buf: Buffer, start: number, length: number): string {
  if (start < 0 || length <= 0 || start + length > buf.length) return "";
  let out = "";
  const end = start + (length - (length % 2));
  for (let i = start; i < end; i += 2) {
    const code = buf.readUInt16BE(i);
    if (code === 0) continue;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function decodeMacRoman(buf: Buffer, start: number, length: number): string {
  if (start < 0 || length <= 0 || start + length > buf.length) return "";
  return buf
    .subarray(start, start + length)
    .toString("latin1")
    .replace(/\0/g, "")
    .trim();
}

function parseSingleSfntFace(buf: Buffer, sfntOffset: number): ParsedFontFace | null {
  if (sfntOffset < 0 || sfntOffset + 12 > buf.length) return null;

  const sfntVersion = buf.readUInt32BE(sfntOffset);
  // 0x00010000 = TrueType, 0x4F54544F = 'OTTO' (CFF OpenType), 0x74727565 = 'true' (Apple)
  if (sfntVersion !== 0x00010000 && sfntVersion !== 0x4f54544f && sfntVersion !== 0x74727565) {
    return null;
  }

  const numTables = buf.readUInt16BE(sfntOffset + 4);
  if (numTables === 0 || numTables > 128) return null;
  if (sfntOffset + 12 + numTables * 16 > buf.length) return null;

  let nameTable: { offset: number; length: number } | undefined;
  let headTable: { offset: number; length: number } | undefined;
  let os2Table: { offset: number; length: number } | undefined;
  let hheaTable: { offset: number; length: number } | undefined;
  let postTable: { offset: number; length: number } | undefined;

  for (let i = 0; i < numTables; i++) {
    const entryOff = sfntOffset + 12 + i * 16;
    const tag = buf.toString("ascii", entryOff, entryOff + 4);
    const offset = buf.readUInt32BE(entryOff + 8);
    const length = buf.readUInt32BE(entryOff + 12);
    if (offset + length > buf.length) continue;

    if (tag === "name") nameTable = { offset, length };
    else if (tag === "head") headTable = { offset, length };
    else if (tag === "OS/2") os2Table = { offset, length };
    else if (tag === "hhea") hheaTable = { offset, length };
    else if (tag === "post") postTable = { offset, length };
  }

  if (!nameTable || nameTable.length < 6) return null;

  // Parse `name` table for Typographic Family (ID 16) and Font Family (ID 1)
  const nameCount = buf.readUInt16BE(nameTable.offset + 2);
  const stringStorageOffset = nameTable.offset + buf.readUInt16BE(nameTable.offset + 4);

  let bestId16 = "";
  let bestId16Priority = -1;
  let bestId1 = "";
  let bestId1Priority = -1;

  for (let i = 0; i < nameCount; i++) {
    const recOff = nameTable.offset + 6 + i * 12;
    if (recOff + 12 > nameTable.offset + nameTable.length) break;

    const platformId = buf.readUInt16BE(recOff);
    const encodingId = buf.readUInt16BE(recOff + 2);
    const languageId = buf.readUInt16BE(recOff + 4);
    const nameId = buf.readUInt16BE(recOff + 6);
    if (nameId !== 1 && nameId !== 16) continue;

    const strLen = buf.readUInt16BE(recOff + 8);
    const strRelOff = buf.readUInt16BE(recOff + 10);
    const absOff = stringStorageOffset + strRelOff;

    let priority = -1;
    let decoded = "";

    if (platformId === 3 && (encodingId === 1 || encodingId === 10)) {
      priority = languageId === 0x0409 ? 100 : 60;
      decoded = decodeUtf16Be(buf, absOff, strLen);
    } else if (platformId === 0) {
      priority = 80;
      decoded = decodeUtf16Be(buf, absOff, strLen);
    } else if (platformId === 1 && encodingId === 0) {
      priority = languageId === 0 ? 40 : 20;
      decoded = decodeMacRoman(buf, absOff, strLen);
    }

    if (!decoded) continue;

    if (nameId === 16 && priority > bestId16Priority) {
      bestId16 = decoded;
      bestId16Priority = priority;
    } else if (nameId === 1 && priority > bestId1Priority) {
      bestId1 = decoded;
      bestId1Priority = priority;
    }
  }

  const family = (bestId16 || bestId1).replace(/[\r\n\t]/g, " ").trim();
  if (!family) return null;

  // Compute exact libass Fontsize metric ratio: (usWinAscent + usWinDescent) / unitsPerEm
  let unitsPerEm = 1000;
  if (headTable && headTable.length >= 20) {
    const rawUpm = buf.readUInt16BE(headTable.offset + 18);
    if (rawUpm >= 64 && rawUpm <= 16384) {
      unitsPerEm = rawUpm;
    }
  }

  let assMetricScale = 1.2;
  let isRegular = true;
  let isMonospace = false;
  let supportsBasicLatin = true;

  if (os2Table && os2Table.length >= 78) {
    const winAscent = buf.readUInt16BE(os2Table.offset + 74);
    const winDescent = buf.readUInt16BE(os2Table.offset + 76);
    if (winAscent + winDescent > 0) {
      assMetricScale = Number(
        Math.max(0.85, Math.min(2.25, (winAscent + winDescent) / unitsPerEm)).toFixed(3)
      );
    }

    const panoseProportion = buf[os2Table.offset + 35];
    if (panoseProportion === 9) {
      isMonospace = true;
    }

    const ulUnicodeRange1 = buf.readUInt32BE(os2Table.offset + 42);
    // If OS/2 populates unicode range bits (non-zero) and Basic Latin bit 0 is unset, skip symbol/non-Latin-only fonts
    if (ulUnicodeRange1 !== 0 && (ulUnicodeRange1 & 0x1) === 0) {
      supportsBasicLatin = false;
    }

    const fsSelection = buf.readUInt16BE(os2Table.offset + 62);
    // Bit 6 = REGULAR, Bit 5 = BOLD, Bit 0 = ITALIC
    isRegular = Boolean(fsSelection & 0x40) || ((fsSelection & 0x21) === 0);
  } else if (hheaTable && hheaTable.length >= 8) {
    const asc = buf.readInt16BE(hheaTable.offset + 4);
    const desc = Math.abs(buf.readInt16BE(hheaTable.offset + 6));
    if (asc + desc > 0) {
      assMetricScale = Number(
        Math.max(0.85, Math.min(2.25, (asc + desc) / unitsPerEm)).toFixed(3)
      );
    }
  }

  if (postTable && postTable.length >= 16) {
    if (buf.readUInt32BE(postTable.offset + 12) !== 0) {
      isMonospace = true;
    }
  }

  return {
    family,
    assMetricScale,
    isRegular,
    isMonospace,
    supportsBasicLatin,
  };
}

/**
 * Pure Node.js SFNT binary parser supporting single `.ttf`/`.otf` fonts and TrueType Collections (`.ttc`).
 */
export function parseFontBufferMetadata(buf: Buffer): ParsedFontFace[] {
  if (!buf || buf.length < 12) return [];

  const tag = buf.toString("ascii", 0, 4);
  if (tag === "ttcf") {
    if (buf.length < 16) return [];
    const numFonts = buf.readUInt32BE(8);
    const safeCount = Math.min(numFonts, 64);
    const faces: ParsedFontFace[] = [];
    for (let i = 0; i < safeCount; i++) {
      const ptrOff = 12 + i * 4;
      if (ptrOff + 4 > buf.length) break;
      const faceOffset = buf.readUInt32BE(ptrOff);
      const parsed = parseSingleSfntFace(buf, faceOffset);
      if (parsed) faces.push(parsed);
    }
    return faces;
  }

  const single = parseSingleSfntFace(buf, 0);
  return single ? [single] : [];
}

interface FontDirEntry {
  dir: string;
  isUserLocal: boolean;
}

export function getPlatformFontDirs(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): FontDirEntry[] {
  if (platform === "win32") {
    const winDir = env.WINDIR || "C:\\Windows";
    const localAppData = env.LOCALAPPDATA || path.join(homeDir, "AppData", "Local");
    return [
      { dir: path.join(winDir, "Fonts"), isUserLocal: false },
      { dir: path.join(localAppData, "Microsoft", "Windows", "Fonts"), isUserLocal: true },
    ];
  }
  if (platform === "darwin") {
    return [
      { dir: "/System/Library/Fonts", isUserLocal: false },
      { dir: "/Library/Fonts", isUserLocal: false },
      { dir: path.join(homeDir, "Library", "Fonts"), isUserLocal: true },
    ];
  }
  return [
    { dir: "/usr/share/fonts", isUserLocal: false },
    { dir: "/usr/local/share/fonts", isUserLocal: false },
    { dir: path.join(homeDir, ".local", "share", "fonts"), isUserLocal: true },
    { dir: path.join(homeDir, ".fonts"), isUserLocal: true },
  ];
}

async function collectFontFilesInDir(
  rootDir: string,
  isUserLocal: boolean,
  depth = 0
): Promise<Array<{ filePath: string; isUserLocal: boolean }>> {
  if (depth > MAX_SCAN_DEPTH || !existsSync(rootDir)) return [];
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: Array<{ filePath: string; isUserLocal: boolean }> = [];
  const subdirs: string[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      subdirs.push(full);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (FONT_FILE_EXTS.has(ext)) {
        found.push({ filePath: full, isUserLocal });
      }
    }
  }

  if (subdirs.length > 0 && depth < MAX_SCAN_DEPTH) {
    const nested = await Promise.all(
      subdirs.map((sub) => collectFontFilesInDir(sub, isUserLocal, depth + 1))
    );
    for (const batch of nested) {
      found.push(...batch);
    }
  }

  return found;
}

let cachedSystemFonts: Map<string, DiscoveredSystemFont> | null = null;
let inflightScan: Promise<Map<string, DiscoveredSystemFont>> | null = null;

export function resetSystemFontsCache(): void {
  cachedSystemFonts = null;
  inflightScan = null;
}

/**
 * Scans the current OS's system and per-user font directories, parsing SFNT tables directly
 * in pure Node.js (zero subprocess overhead) and caching the resulting map by lowercase family.
 */
export async function scanSystemFonts(options?: {
  refresh?: boolean;
  dirs?: FontDirEntry[];
}): Promise<Map<string, DiscoveredSystemFont>> {
  const useCustomDirs = Boolean(options?.dirs);
  if (!useCustomDirs && !options?.refresh && cachedSystemFonts) {
    return cachedSystemFonts;
  }
  if (!useCustomDirs && !options?.refresh && inflightScan) {
    return inflightScan;
  }

  const runScan = async (): Promise<Map<string, DiscoveredSystemFont>> => {
    const dirs = options?.dirs ?? getPlatformFontDirs();
    const fileLists = await Promise.all(
      dirs.map(({ dir, isUserLocal }) => collectFontFilesInDir(dir, isUserLocal))
    );
    const allFiles = fileLists.flat();

    const byLower = new Map<
      string,
      DiscoveredSystemFont & { hasRegularMetric: boolean }
    >();

    for (let i = 0; i < allFiles.length; i += SCAN_CONCURRENCY) {
      const chunk = allFiles.slice(i, i + SCAN_CONCURRENCY);
      const parsedChunk = await Promise.all(
        chunk.map(async (item) => {
          try {
            const buf = await readFile(item.filePath);
            return { item, faces: parseFontBufferMetadata(buf) };
          } catch {
            return { item, faces: [] as ParsedFontFace[] };
          }
        })
      );

      for (const { item, faces } of parsedChunk) {
        for (const face of faces) {
          if (!face.supportsBasicLatin || isExcludedFontFamily(face.family)) {
            continue;
          }
          const key = face.family.toLowerCase();
          const existing = byLower.get(key);
          if (!existing) {
            byLower.set(key, {
              family: face.family,
              assMetricScale: face.assMetricScale,
              isMonospace: face.isMonospace,
              filePaths: [item.filePath],
              isUserLocal: item.isUserLocal,
              hasRegularMetric: face.isRegular,
            });
          } else {
            if (!existing.filePaths.includes(item.filePath)) {
              existing.filePaths.push(item.filePath);
            }
            if (item.isUserLocal) {
              existing.isUserLocal = true;
            }
            if (face.isMonospace) {
              existing.isMonospace = true;
            }
            // Prefer Regular face metric over Bold/Italic when multiple files share a family
            if (!existing.hasRegularMetric && face.isRegular) {
              existing.assMetricScale = face.assMetricScale;
              existing.hasRegularMetric = true;
            }
          }
        }
      }
    }

    const clean = new Map<string, DiscoveredSystemFont>();
    for (const [key, val] of byLower) {
      clean.set(key, {
        family: val.family,
        assMetricScale: val.assMetricScale,
        isMonospace: val.isMonospace,
        filePaths: val.filePaths,
        isUserLocal: val.isUserLocal,
      });
    }
    return clean;
  };

  if (useCustomDirs) {
    return runScan();
  }

  inflightScan = runScan()
    .then((result) => {
      cachedSystemFonts = result;
      inflightScan = null;
      return result;
    })
    .catch((err) => {
      inflightScan = null;
      throw err;
    });

  return inflightScan;
}

/**
 * Returns the full font catalog for `GET /api/fonts`:
 * - `bundled`: 8 open-source SIL OFL fonts shipped with Tayming Bai
 * - `google`: user-downloaded Google Fonts cached locally for offline Preview & FFmpeg export
 * - `system`: fonts discovered on the user's OS (deduplicated against bundled & Google fonts)
 */
export async function getDiscoveredFontCatalog(refresh = false): Promise<FontCatalogResponse> {
  const [systemMap, cachedGoogle] = await Promise.all([
    scanSystemFonts({ refresh }),
    listCachedGoogleFonts(),
  ]);

  const googleLower = new Set(cachedGoogle.map((g) => g.option.family.toLowerCase()));
  const system: FontOption[] = [];

  for (const font of systemMap.values()) {
    const lower = font.family.toLowerCase();
    if (isBundledFontFamily(font.family) || googleLower.has(lower)) {
      continue;
    }
    system.push({
      family: font.family,
      source: "system",
      ...(font.isMonospace ? { isMonospace: true, category: "mono" as const } : {}),
    });
  }

  system.sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: "base" }));

  return {
    bundled: [...BUNDLED_FONT_OPTIONS],
    google: cachedGoogle.map((g) => g.option),
    system,
    source: "server",
  };
}

/**
 * Resolves exact libass Fontsize metric scales `(usWinAscent + usWinDescent) / unitsPerEm`
 * for all referenced font families across bundled OFL fonts, cached Google Fonts, and OS fonts.
 */
export async function resolveAssFontMetricScales(
  fontFamilies: readonly string[]
): Promise<Record<string, number>> {
  const unique = [...new Set(fontFamilies.map((f) => (f || "").trim()).filter(Boolean))];
  if (unique.length === 0) return {};

  const out: Record<string, number> = {};
  const needLookup: string[] = [];

  for (const fam of unique) {
    const bundled = getBundledFontDefinition(fam);
    if (bundled) {
      out[fam.toLowerCase()] = bundled.assMetricScale;
    } else {
      needLookup.push(fam);
    }
  }

  if (needLookup.length === 0) return out;

  const [cachedGoogle, systemMap] = await Promise.all([
    listCachedGoogleFonts(),
    scanSystemFonts(),
  ]);

  const googleByLower = new Map(
    cachedGoogle.map((g) => [g.option.family.toLowerCase(), g.assMetricScale])
  );

  for (const fam of needLookup) {
    const key = fam.toLowerCase();
    const gScale = googleByLower.get(key);
    if (typeof gScale === "number" && Number.isFinite(gScale)) {
      out[key] = gScale;
      continue;
    }
    const sys = systemMap.get(key);
    if (sys && Number.isFinite(sys.assMetricScale)) {
      out[key] = sys.assMetricScale;
    }
  }

  return out;
}

/**
 * Resolves `.ttf`/`.otf` font files that should be staged into `jobDir/fonts/` for FFmpeg `libass`
 * (`:fontsdir=fonts`):
 * - All active bundled OFL font files from `bundledFontsDir`
 * - All active cached Google Font files from `<dataRoot>/user-fonts/google/`
 * - Any active per-user system fonts (e.g. `%LOCALAPPDATA%\Microsoft\Windows\Fonts`, `~/Library/Fonts`,
 *   `~/.local/share/fonts`) so libass renders them reliably even if fontconfig only indexes global dirs.
 */
export async function resolveStageableFontFiles(
  fontFamilies: readonly string[],
  bundledFontsDir: string = getFontsDir()
): Promise<StageableFontFile[]> {
  const unique = [...new Set(fontFamilies.map((f) => (f || "").trim()).filter(Boolean))];
  if (unique.length === 0) return [];

  const staged: StageableFontFile[] = [];
  const usedDestNames = new Set<string>();
  const remaining: string[] = [];

  const addFile = (srcPath: string, preferredName: string) => {
    if (!existsSync(srcPath)) return;
    let safeName = preferredName.replace(/[^A-Za-z0-9._-]/g, "_");
    if (!safeName) safeName = "font.ttf";
    let candidate = safeName;
    let counter = 1;
    while (usedDestNames.has(candidate.toLowerCase())) {
      const ext = path.extname(safeName);
      const base = path.basename(safeName, ext);
      candidate = `${base}_${counter++}${ext}`;
    }
    usedDestNames.add(candidate.toLowerCase());
    staged.push({ srcPath, destFileName: candidate });
  };

  for (const fam of unique) {
    const bundled = getBundledFontDefinition(fam);
    if (bundled) {
      for (const file of bundled.files) {
        addFile(path.join(bundledFontsDir, file), file);
      }
    } else {
      remaining.push(fam);
    }
  }

  if (remaining.length === 0) return staged;

  const [cachedGoogle, systemMap] = await Promise.all([
    listCachedGoogleFonts(),
    scanSystemFonts(),
  ]);

  const googleByLower = new Map(
    cachedGoogle.map((g) => [g.option.family.toLowerCase(), g])
  );

  for (const fam of remaining) {
    const key = fam.toLowerCase();
    const gEntry = googleByLower.get(key);
    if (gEntry) {
      for (const filePath of gEntry.filePaths) {
        addFile(filePath, `gf_${gEntry.slug}_${path.basename(filePath)}`);
      }
      continue;
    }

    const sys = systemMap.get(key);
    if (sys && sys.isUserLocal) {
      for (const filePath of sys.filePaths) {
        try {
          const info = await stat(filePath);
          if (info.size > 0 && info.size <= MAX_STAGEABLE_FONT_BYTES) {
            addFile(filePath, `usr_${path.basename(filePath)}`);
          }
        } catch {
          // Ignore unreadable user font files
        }
      }
    }
  }

  return staged;
}

export function getBundledFontFileNames(): string[] {
  return BUNDLED_FONT_DEFINITIONS.flatMap((d) => [...d.files]);
}
