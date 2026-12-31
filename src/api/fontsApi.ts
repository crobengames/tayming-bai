import {
  BUNDLED_FONT_OPTIONS,
  CLASSIC_SYSTEM_FONT_OPTIONS,
  isBundledFontFamily,
  isExcludedFontFamily,
  parseGoogleFontInput,
  sanitizeCssFontFamily,
  slugifyFontFamily,
  type FontCatalogResponse,
  type FontOption,
} from "../shared/fonts";
import { isStaticWebMode } from "../runtime/environment";
import { apiFetch, apiJson, errorMessage } from "./client";

const STATIC_GOOGLE_FONTS_STORAGE_KEY = "tayming_bai_google_fonts_v1";
const SERVER_GF_STYLE_ATTR = "data-tayming-gfont-slug";
const STATIC_GF_LINK_ATTR = "data-tayming-static-gfont-slug";

interface LocalFontDataLike {
  family?: string;
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontDataLike[]>;
  }
}

export function supportsLocalFontAccess(): boolean {
  return typeof window !== "undefined" && typeof window.queryLocalFonts === "function";
}

function readStaticGoogleFontsFromStorage(): FontOption[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STATIC_GOOGLE_FONTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: FontOption[] = [];
    for (const item of parsed) {
      const family =
        typeof item === "string"
          ? item.trim()
          : item && typeof item === "object" && typeof (item as { family?: unknown }).family === "string"
            ? (item as { family: string }).family.trim()
            : "";
      if (!family || isBundledFontFamily(family)) continue;
      const key = family.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        family,
        source: "google",
        slug: slugifyFontFamily(family),
      });
    }
    out.sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: "base" }));
    return out;
  } catch {
    return [];
  }
}

function writeStaticGoogleFontsToStorage(fonts: readonly FontOption[]): void {
  if (typeof window === "undefined") return;
  try {
    const names = fonts.map((f) => f.family);
    window.localStorage.setItem(STATIC_GOOGLE_FONTS_STORAGE_KEY, JSON.stringify(names));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

/**
 * Registers `@font-face` rules for backend-cached Google Fonts served from `/api/fonts/google/...`.
 */
export function ensureServerGoogleFontFaces(fonts: readonly FontOption[]): void {
  if (typeof document === "undefined") return;
  const activeSlugs = new Set<string>();

  for (const font of fonts) {
    if (font.source !== "google" || !font.slug || !font.variants?.length) continue;
    activeSlugs.add(font.slug);

    const existing = document.head.querySelector(`style[${SERVER_GF_STYLE_ATTR}="${font.slug}"]`);
    const safeFamily = sanitizeCssFontFamily(font.family);
    const hasBold = font.variants.some((v) => v.weight === 700);
    const cssRules = font.variants
      .map((v) => {
        const weightRule = hasBold ? String(v.weight) : "400 700";
        return `@font-face {\n  font-family: "${safeFamily}";\n  src: url("${v.url}") format("${v.format ?? "truetype"}");\n  font-weight: ${weightRule};\n  font-style: normal;\n  font-display: swap;\n}`;
      })
      .join("\n");

    if (existing) {
      if (existing.textContent !== cssRules) {
        existing.textContent = cssRules;
      }
    } else {
      const styleEl = document.createElement("style");
      styleEl.setAttribute(SERVER_GF_STYLE_ATTR, font.slug);
      styleEl.textContent = cssRules;
      document.head.appendChild(styleEl);
    }
  }

  // Clean up removed Google Font style tags
  const allTags = document.head.querySelectorAll(`style[${SERVER_GF_STYLE_ATTR}]`);
  for (const el of allTags) {
    const slug = el.getAttribute(SERVER_GF_STYLE_ATTR);
    if (slug && !activeSlugs.has(slug)) {
      el.remove();
    }
  }
}

function loadStaticGoogleStylesheet(family: string, slug: string): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const existing = document.head.querySelector(
    `link[${STATIC_GF_LINK_ATTR}="${slug}"]`
  ) as HTMLLinkElement | null;
  if (existing) return Promise.resolve();

  const encoded = encodeURIComponent(family).replace(/%20/g, "+");
  const tryHref = (href: string): Promise<boolean> =>
    new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.crossOrigin = "anonymous";
      link.href = href;
      link.setAttribute(STATIC_GF_LINK_ATTR, slug);
      link.onload = () => resolve(true);
      link.onerror = () => {
        link.remove();
        resolve(false);
      };
      document.head.appendChild(link);
    });

  return (async () => {
    const okWithBold = await tryHref(
      `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`
    );
    if (okWithBold) return;
    const okRegular = await tryHref(
      `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`
    );
    if (!okRegular) {
      throw new Error(
        `Could not load "${family}" from Google Fonts. Check spelling, internet connection, or paste a fonts.google.com link.`
      );
    }
  })();
}

/**
 * Fast Canvas 2D baseline-width probe used in Static Web mode to detect which classic OS fonts
 * are actually installed on the user's device without triggering any permission prompts.
 */
export function detectInstalledClassicFonts(): FontOption[] {
  if (typeof document === "undefined") {
    return CLASSIC_SYSTEM_FONT_OPTIONS.map((family) => ({ family, source: "system" as const }));
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return CLASSIC_SYSTEM_FONT_OPTIONS.map((family) => ({ family, source: "system" as const }));
  }

  const sample = "mmmmmmmmmmlli10MW@#&";
  const baselines = ["monospace", "sans-serif", "serif"] as const;
  const baseWidths = baselines.map((base) => {
    ctx.font = `72px ${base}`;
    return ctx.measureText(sample).width;
  });

  const installed: FontOption[] = [];
  for (const family of CLASSIC_SYSTEM_FONT_OPTIONS) {
    if (isBundledFontFamily(family) || isExcludedFontFamily(family)) continue;
    const safe = sanitizeCssFontFamily(family);
    let detected = false;
    for (let i = 0; i < baselines.length; i++) {
      ctx.font = `72px "${safe}", ${baselines[i]}`;
      const w = ctx.measureText(sample).width;
      if (Math.abs(w - baseWidths[i]) > 0.25) {
        detected = true;
        break;
      }
    }
    if (detected) {
      installed.push({ family, source: "system" });
    }
  }

  // Fallback to classic defaults if canvas fingerprinting protection blocks width differences
  if (installed.length === 0) {
    return CLASSIC_SYSTEM_FONT_OPTIONS.slice(0, 8).map((family) => ({
      family,
      source: "system" as const,
    }));
  }

  installed.sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: "base" }));
  return installed;
}

export async function fetchFontCatalog(options?: {
  refresh?: boolean;
}): Promise<FontCatalogResponse> {
  if (!isStaticWebMode()) {
    const query = options?.refresh ? "?refresh=true" : "";
    const catalog = await apiFetch<FontCatalogResponse>(`/api/fonts${query}`, {
      fallbackError: "Failed to load system fonts.",
    });
    ensureServerGoogleFontFaces(catalog.google);
    return catalog;
  }

  const savedGoogle = readStaticGoogleFontsFromStorage();
  for (const gf of savedGoogle) {
    if (gf.slug) {
      void loadStaticGoogleStylesheet(gf.family, gf.slug).catch(() => {});
    }
  }

  return {
    bundled: [...BUNDLED_FONT_OPTIONS],
    google: savedGoogle,
    system: detectInstalledClassicFonts(),
    source: "probe",
  };
}

/**
 * Invokes Chromium's Local Font Access API (`window.queryLocalFonts`) on user gesture
 * in Static Web mode to discover all fonts installed on the user's device.
 */
export async function requestBrowserLocalFonts(
  existingGoogleFonts: readonly FontOption[] = []
): Promise<FontOption[]> {
  if (!supportsLocalFontAccess() || !window.queryLocalFonts) {
    throw new Error("This browser does not support automatic local font listing.");
  }

  const entries = await window.queryLocalFonts();
  const googleLower = new Set(existingGoogleFonts.map((f) => f.family.toLowerCase()));
  const byLower = new Map<string, FontOption>();

  for (const entry of entries) {
    const fam = typeof entry?.family === "string" ? entry.family.trim() : "";
    if (!fam || isExcludedFontFamily(fam) || isBundledFontFamily(fam)) continue;
    const key = fam.toLowerCase();
    if (googleLower.has(key) || byLower.has(key)) continue;
    byLower.set(key, { family: fam, source: "system" });
  }

  return [...byLower.values()].sort((a, b) =>
    a.family.localeCompare(b.family, undefined, { sensitivity: "base" })
  );
}

/**
 * Adds a Google Font by name or `fonts.google.com/specimen/...` URL:
 * - Server/Desktop: downloads & caches `.ttf` locally via `POST /api/fonts/google` (works offline!)
 * - Static Web: injects Google Fonts `<link>` stylesheet and persists name in `localStorage`.
 */
export async function addGoogleFont(rawInput: string): Promise<FontOption> {
  const family = parseGoogleFontInput(rawInput);
  if (!family) {
    throw new Error(
      "Enter a valid Google Font name (e.g. Bangers, Lora) or paste a fonts.google.com link."
    );
  }
  if (isBundledFontFamily(family)) {
    throw new Error(`"${family}" is already included in Built-in Fonts.`);
  }

  if (!isStaticWebMode()) {
    const res = await apiJson<{ font: FontOption }>("/api/fonts/google", "POST", {
      query: rawInput.trim(),
    }, {
      fallbackError: `Could not download "${family}" from Google Fonts.`,
    });
    ensureServerGoogleFontFaces([res.font]);
    if (typeof document !== "undefined" && "fonts" in document) {
      const safe = sanitizeCssFontFamily(res.font.family);
      await Promise.all([
        document.fonts.load(`400 32px "${safe}"`).catch(() => []),
        document.fonts.load(`700 32px "${safe}"`).catch(() => []),
      ]);
    }
    return res.font;
  }

  const slug = slugifyFontFamily(family);
  if (!slug) {
    throw new Error("Could not derive a valid Google Font identifier.");
  }

  try {
    await loadStaticGoogleStylesheet(family, slug);
    if (typeof document !== "undefined" && "fonts" in document) {
      const safe = sanitizeCssFontFamily(family);
      await document.fonts.load(`400 32px "${safe}"`);
    }
  } catch (err) {
    const link = document.head.querySelector(`link[${STATIC_GF_LINK_ATTR}="${slug}"]`);
    link?.remove();
    throw new Error(
      errorMessage(
        err,
        `Could not load "${family}" from Google Fonts. Check spelling or internet connection.`
      )
    );
  }

  const option: FontOption = { family, source: "google", slug };
  const existing = readStaticGoogleFontsFromStorage();
  if (!existing.some((f) => f.family.toLowerCase() === family.toLowerCase())) {
    const next = [...existing, option].sort((a, b) =>
      a.family.localeCompare(b.family, undefined, { sensitivity: "base" })
    );
    writeStaticGoogleFontsToStorage(next);
  }
  return option;
}

export async function removeGoogleFont(slug: string, family: string): Promise<void> {
  if (!isStaticWebMode()) {
    await apiFetch(`/api/fonts/google/${encodeURIComponent(slug)}`, {
      method: "DELETE",
      fallbackError: `Failed to remove "${family}".`,
    });
    if (typeof document !== "undefined") {
      document.head.querySelector(`style[${SERVER_GF_STYLE_ATTR}="${slug}"]`)?.remove();
    }
    return;
  }

  const existing = readStaticGoogleFontsFromStorage();
  const next = existing.filter(
    (f) => f.slug !== slug && f.family.toLowerCase() !== family.toLowerCase()
  );
  writeStaticGoogleFontsToStorage(next);
  if (typeof document !== "undefined") {
    document.head.querySelector(`link[${STATIC_GF_LINK_ATTR}="${slug}"]`)?.remove();
  }
}
