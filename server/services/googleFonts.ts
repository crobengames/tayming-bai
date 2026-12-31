import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  isBundledFontFamily,
  parseGoogleFontInput,
  slugifyFontFamily,
  type FontFileVariant,
  type FontOption,
} from "../../src/shared/fonts.js";
import { getGoogleFontsCacheDir } from "./binaries.js";
import { assertSafeChildPath, removePathSafeAsync, writeJsonAtomicAsync } from "./fsAtomic.js";
import { badRequest, HttpError, notFound } from "./httpError.js";
import { parseFontBufferMetadata } from "./systemFonts.js";

export interface CachedGoogleFontRecord {
  slug: string;
  option: FontOption;
  assMetricScale: number;
  filePaths: string[];
}

interface GoogleFontMetaFile {
  slug: string;
  family: string;
  assMetricScale: number;
  isMonospace?: boolean;
  installedAt: string;
  variants: Array<{ weight: 400 | 700; fileName: string }>;
}

const GOOGLE_CSS_USER_AGENT = "TaymingBai/1.0";
const MAX_FONT_FILE_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

function isAllowedGstaticFontUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "fonts.gstatic.com") return false;
    const ext = path.extname(parsed.pathname).toLowerCase();
    return ext === ".ttf" || ext === ".otf";
  } catch {
    return false;
  }
}

interface ParsedCssVariant {
  weight: 400 | 700;
  url: string;
}

/**
 * Extracts Regular (400) and optional Bold (700) `.ttf`/`.otf` font URLs from a Google Fonts CSS2 response.
 */
export function parseGoogleCssFontUrls(css: string): ParsedCssVariant[] {
  const blocks = [...css.matchAll(/@font-face\s*\{([^}]+)\}/gi)];
  const byWeight = new Map<400 | 700, string>();

  for (const match of blocks) {
    const body = match[1];
    // Skip italic faces
    if (/font-style:\s*italic/i.test(body)) continue;

    const urlMatch = body.match(/url\(\s*['"]?(https:\/\/[^)'"\s]+)['"]?\s*\)/i);
    if (!urlMatch?.[1]) continue;
    const url = urlMatch[1];
    if (!isAllowedGstaticFontUrl(url)) continue;

    const weightMatch = body.match(/font-weight:\s*(\d+)/i);
    const rawWeight = weightMatch ? Number.parseInt(weightMatch[1], 10) : 400;
    const targetWeight: 400 | 700 = rawWeight >= 600 ? 700 : 400;

    if (!byWeight.has(targetWeight)) {
      byWeight.set(targetWeight, url);
    }
  }

  const out: ParsedCssVariant[] = [];
  const reg = byWeight.get(400);
  if (reg) out.push({ weight: 400, url: reg });
  const bold = byWeight.get(700);
  if (bold) out.push({ weight: 700, url: bold });
  return out;
}

function buildFontOptionFromMeta(meta: GoogleFontMetaFile): FontOption {
  const variants: FontFileVariant[] = meta.variants.map((v) => ({
    weight: v.weight,
    url: `/api/fonts/google/${encodeURIComponent(meta.slug)}/${encodeURIComponent(v.fileName)}`,
    format: "truetype",
  }));
  return {
    family: meta.family,
    source: "google",
    slug: meta.slug,
    ...(meta.isMonospace ? { isMonospace: true, category: "mono" as const } : {}),
    variants,
  };
}

/**
 * Lists all persistently cached Google Fonts inside `<dataRoot>/user-fonts/google`.
 */
export async function listCachedGoogleFonts(
  cacheDir: string = getGoogleFontsCacheDir()
): Promise<CachedGoogleFontRecord[]> {
  if (!existsSync(cacheDir)) return [];

  let entries;
  try {
    entries = await readdir(cacheDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const records: CachedGoogleFontRecord[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const slugDir = path.join(cacheDir, entry.name);
    const metaPath = path.join(slugDir, "meta.json");
    if (!existsSync(metaPath)) continue;

    try {
      const raw = await readFile(metaPath, "utf8");
      const meta = JSON.parse(raw) as GoogleFontMetaFile;
      if (!meta?.family || !meta?.slug || !Array.isArray(meta.variants)) continue;

      const validVariants: Array<{ weight: 400 | 700; fileName: string }> = [];
      const filePaths: string[] = [];
      for (const v of meta.variants) {
        if (!v?.fileName || (v.weight !== 400 && v.weight !== 700)) continue;
        const resolved = assertSafeChildPath(slugDir, v.fileName);
        if (existsSync(resolved)) {
          validVariants.push({ weight: v.weight, fileName: v.fileName });
          filePaths.push(resolved);
        }
      }
      if (validVariants.length === 0) continue;

      const cleanMeta: GoogleFontMetaFile = { ...meta, variants: validVariants };
      records.push({
        slug: cleanMeta.slug,
        option: buildFontOptionFromMeta(cleanMeta),
        assMetricScale: Number.isFinite(cleanMeta.assMetricScale) ? cleanMeta.assMetricScale : 1.25,
        filePaths,
      });
    } catch {
      // Ignore corrupt cache entries
    }
  }

  records.sort((a, b) =>
    a.option.family.localeCompare(b.option.family, undefined, { sensitivity: "base" })
  );
  return records;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads and caches a Google Font family (Regular + optional Bold `.ttf`) locally so it works
 * offline in both browser Preview and FFmpeg/libass MP4 export.
 */
export async function installGoogleFont(
  rawInput: string,
  options?: {
    cacheDir?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<CachedGoogleFontRecord> {
  const familyInput = parseGoogleFontInput(rawInput);
  if (!familyInput) {
    throw badRequest(
      "Enter a valid Google Font name (e.g. Bangers, Lora) or paste a fonts.google.com link."
    );
  }

  if (isBundledFontFamily(familyInput)) {
    throw badRequest(`"${familyInput}" is already included in Built-in Fonts.`);
  }

  const cacheDir = options?.cacheDir ?? getGoogleFontsCacheDir();
  const fetchImpl = options?.fetchImpl ?? fetch;

  const encodedFamily = encodeURIComponent(familyInput).replace(/%20/g, "+");
  const candidateCssUrls = [
    `https://fonts.googleapis.com/css2?family=${encodedFamily}:wght@400;700`,
    `https://fonts.googleapis.com/css2?family=${encodedFamily}`,
  ];

  let cssText = "";
  let lastStatus = 0;

  for (const cssUrl of candidateCssUrls) {
    let res: Response;
    try {
      res = await fetchWithTimeout(fetchImpl, cssUrl, {
        headers: { "User-Agent": GOOGLE_CSS_USER_AGENT },
      });
    } catch {
      throw new HttpError(
        503,
        "Unable to reach Google Fonts (offline or network blocked). Built-in and System fonts remain available."
      );
    }

    lastStatus = res.status;
    if (res.ok) {
      cssText = await res.text();
      break;
    }
    if (res.status !== 400 && res.status !== 404) {
      throw new HttpError(502, `Google Fonts returned HTTP ${res.status}.`);
    }
  }

  if (!cssText) {
    throw notFound(
      `Could not find "${familyInput}" on Google Fonts (HTTP ${lastStatus || 404}). Check spelling or paste the fonts.google.com link.`
    );
  }

  const variants = parseGoogleCssFontUrls(cssText);
  if (variants.length === 0) {
    throw new HttpError(
      502,
      `Google Fonts did not return a compatible TrueType/OpenType file for "${familyInput}".`
    );
  }

  // Download and validate every TTF/OTF variant strictly from fonts.gstatic.com
  const downloaded: Array<{
    weight: 400 | 700;
    ext: string;
    buf: Buffer;
    parsedFamily: string;
    assMetricScale: number;
    isMonospace: boolean;
  }> = [];

  for (const variant of variants) {
    if (!isAllowedGstaticFontUrl(variant.url)) {
      throw new HttpError(502, "Blocked unexpected font download host.");
    }

    let fontRes: Response;
    try {
      fontRes = await fetchWithTimeout(fetchImpl, variant.url);
    } catch {
      throw new HttpError(503, `Failed to download font binary for "${familyInput}".`);
    }
    if (!fontRes.ok) {
      throw new HttpError(502, `Failed to download font file (HTTP ${fontRes.status}).`);
    }

    const buf = Buffer.from(await fontRes.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_FONT_FILE_BYTES) {
      throw new HttpError(502, `Downloaded font file size is invalid for "${familyInput}".`);
    }

    const faces = parseFontBufferMetadata(buf);
    if (faces.length === 0) {
      throw new HttpError(502, `Downloaded file for "${familyInput}" is not a valid TTF/OTF font.`);
    }

    const ext = path.extname(new URL(variant.url).pathname).toLowerCase() === ".otf" ? ".otf" : ".ttf";
    downloaded.push({
      weight: variant.weight,
      ext,
      buf,
      parsedFamily: faces[0].family,
      assMetricScale: faces[0].assMetricScale,
      isMonospace: faces[0].isMonospace,
    });
  }

  const canonicalFamily = downloaded[0].parsedFamily || familyInput;
  const slug = slugifyFontFamily(canonicalFamily);
  if (!slug) {
    throw badRequest("Could not derive a valid font identifier.");
  }

  const slugDir = assertSafeChildPath(cacheDir, slug);
  await mkdir(slugDir, { recursive: true });

  const metaVariants: Array<{ weight: 400 | 700; fileName: string }> = [];
  const filePaths: string[] = [];

  for (const item of downloaded) {
    const fileName = item.weight === 700 ? `bold${item.ext}` : `regular${item.ext}`;
    const destPath = assertSafeChildPath(slugDir, fileName);
    await writeFile(destPath, item.buf);
    metaVariants.push({ weight: item.weight, fileName });
    filePaths.push(destPath);
  }

  const regularItem = downloaded.find((d) => d.weight === 400) ?? downloaded[0];
  const meta: GoogleFontMetaFile = {
    slug,
    family: canonicalFamily,
    assMetricScale: regularItem.assMetricScale,
    ...(downloaded.some((d) => d.isMonospace) ? { isMonospace: true } : {}),
    installedAt: new Date().toISOString(),
    variants: metaVariants,
  };

  await writeJsonAtomicAsync(path.join(slugDir, "meta.json"), meta);

  return {
    slug,
    option: buildFontOptionFromMeta(meta),
    assMetricScale: meta.assMetricScale,
    filePaths,
  };
}

/**
 * Removes a cached Google Font directory safely.
 */
export async function removeCachedGoogleFont(
  slug: string,
  cacheDir: string = getGoogleFontsCacheDir()
): Promise<boolean> {
  const slugDir = assertSafeChildPath(cacheDir, slug);
  if (!existsSync(slugDir)) return false;
  await removePathSafeAsync(slugDir);
  return true;
}

/**
 * Resolves a cached Google Font binary path safely for HTTP serving.
 */
export function resolveCachedGoogleFontFile(
  slug: string,
  fileName: string,
  cacheDir: string = getGoogleFontsCacheDir()
): string | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext !== ".ttf" && ext !== ".otf") {
    throw badRequest("Unsupported font file extension.");
  }
  const slugDir = assertSafeChildPath(cacheDir, slug);
  const filePath = assertSafeChildPath(slugDir, fileName);
  return existsSync(filePath) ? filePath : null;
}
