export type FontCategory = "sans" | "serif" | "display" | "script" | "mono";
export type FontSource = "bundled" | "google" | "system";

export interface FontFileVariant {
  weight: 400 | 700;
  url: string;
  format?: "truetype";
}

export interface FontOption {
  family: string;
  source: FontSource;
  category?: FontCategory;
  slug?: string;
  isMonospace?: boolean;
  /** Served local font URLs for backend-cached Google Fonts so the browser can register @font-face. */
  variants?: FontFileVariant[];
}

export interface FontCatalogResponse {
  bundled: FontOption[];
  google: FontOption[];
  system: FontOption[];
  source: "server" | "local-font-access" | "probe";
}

export interface BundledFontDefinition {
  family: string;
  category: FontCategory;
  /** Static TTF files inside assets/fonts/ (Regular + optional Bold). */
  files: readonly string[];
  /** Exact (usWinAscent + usWinDescent) / unitsPerEm ratio for 1:1 libass height parity. */
  assMetricScale: number;
  charWidthFactor: { regular: number; bold: number };
}

/**
 * Curated SIL OFL 1.1 open-source fonts bundled in `assets/fonts/`.
 * Always available offline across Desktop, Local Server, and Static Web builds.
 */
export const BUNDLED_FONT_DEFINITIONS: readonly BundledFontDefinition[] = [
  {
    family: "Montserrat",
    category: "sans",
    files: ["Montserrat-Regular.ttf", "Montserrat-Bold.ttf"],
    assMetricScale: 1.562,
    charWidthFactor: { regular: 0.56, bold: 0.6 },
  },
  {
    family: "Poppins",
    category: "sans",
    files: ["Poppins-Regular.ttf", "Poppins-Bold.ttf"],
    assMetricScale: 1.762,
    charWidthFactor: { regular: 0.55, bold: 0.59 },
  },
  {
    family: "Inter",
    category: "sans",
    files: ["Inter-Regular.ttf", "Inter-Bold.ttf"],
    assMetricScale: 1.43,
    charWidthFactor: { regular: 0.52, bold: 0.56 },
  },
  {
    family: "Oswald",
    category: "display",
    files: ["Oswald-Regular.ttf", "Oswald-Bold.ttf"],
    assMetricScale: 1.702,
    charWidthFactor: { regular: 0.43, bold: 0.46 },
  },
  {
    family: "Bebas Neue",
    category: "display",
    files: ["BebasNeue-Regular.ttf"],
    assMetricScale: 1.3,
    charWidthFactor: { regular: 0.43, bold: 0.45 },
  },
  {
    family: "Playfair Display",
    category: "serif",
    files: ["PlayfairDisplay-Regular.ttf", "PlayfairDisplay-Bold.ttf"],
    assMetricScale: 1.41,
    charWidthFactor: { regular: 0.52, bold: 0.56 },
  },
  {
    family: "Fredoka",
    category: "display",
    files: ["Fredoka-Regular.ttf", "Fredoka-Bold.ttf"],
    assMetricScale: 1.251,
    charWidthFactor: { regular: 0.53, bold: 0.57 },
  },
  {
    family: "Pacifico",
    category: "script",
    files: ["Pacifico-Regular.ttf"],
    assMetricScale: 1.935,
    charWidthFactor: { regular: 0.5, bold: 0.52 },
  },
] as const;

export const BUNDLED_FONT_OPTIONS: readonly FontOption[] = BUNDLED_FONT_DEFINITIONS.map((def) => ({
  family: def.family,
  source: "bundled",
  category: def.category,
}));

const BUNDLED_BY_LOWER = new Map<string, BundledFontDefinition>(
  BUNDLED_FONT_DEFINITIONS.map((def) => [def.family.toLowerCase(), def])
);

/**
 * Curated cross-platform classic OS fonts used as fallback / Canvas probe list in Static Web mode.
 */
export const CLASSIC_SYSTEM_FONT_OPTIONS: readonly string[] = [
  "Segoe UI",
  "Arial",
  "Trebuchet MS",
  "Verdana",
  "Georgia",
  "Calibri",
  "Impact",
  "Courier New",
  "Tahoma",
  "Times New Roman",
  "Consolas",
  "Cambria",
  "Candara",
  "Corbel",
  "Bahnschrift",
  "Franklin Gothic Medium",
  "Century Gothic",
  "Comic Sans MS",
  "Palatino Linotype",
  "Garamond",
  "Lucida Console",
  "Arial Black",
  "Helvetica Neue",
  "Avenir Next",
  "Menlo",
  "Ubuntu",
  "DejaVu Sans",
  "Liberation Sans",
] as const;

/**
 * Quick suggestions shown in the "+ Add from Google Fonts" panel (any other Google Font
 * can also be typed by name or pasted via a fonts.google.com/specimen/... URL).
 */
export const POPULAR_GOOGLE_FONT_SUGGESTIONS: readonly string[] = [
  "Bangers",
  "Permanent Marker",
  "Lora",
  "Merriweather",
  "Roboto",
  "Roboto Slab",
  "Raleway",
  "Nunito",
  "Quicksand",
  "Anton",
  "Archivo Black",
  "Cinzel",
  "Dancing Script",
  "Great Vibes",
  "Caveat",
  "Shadows Into Light",
  "Righteous",
  "Bungee",
  "Press Start 2P",
  "Kanit",
  "Rubik",
  "DM Sans",
  "Space Grotesk",
  "Syne",
  "Outfit",
  "Plus Jakarta Sans",
  "Cormorant Garamond",
  "Abril Fatface",
  "Lobster",
  "Satisfy",
] as const;

/**
 * Internal emoji, icon, and pure dingbat font families excluded from primary text font lists
 * so users never accidentally pick unreadable icon glyphs or break emoji fallback.
 */
export const EXCLUDED_FONT_FAMILIES: ReadonlySet<string> = new Set([
  "noto emoji",
  "segoe ui emoji",
  "apple color emoji",
  "noto color emoji",
  "segoe mdl2 assets",
  "segoe fluent icons",
  "hololens mdl2 assets",
  "marlett",
  "wingdings",
  "wingdings 2",
  "wingdings 3",
  "webdings",
  "symbol",
  "mt extra",
  "bookshelf symbol 7",
  "ms outlook",
  "ms reference specialty",
  "zapf dingbats",
  "apple symbols",
]);

export function isExcludedFontFamily(family: string): boolean {
  const trimmed = family.trim();
  if (!trimmed || trimmed.startsWith(".") || trimmed.startsWith("@")) return true;
  return EXCLUDED_FONT_FAMILIES.has(trimmed.toLowerCase());
}

export function getBundledFontDefinition(fontFamily: string): BundledFontDefinition | undefined {
  return BUNDLED_BY_LOWER.get((fontFamily || "").trim().toLowerCase());
}

export function isBundledFontFamily(fontFamily: string): boolean {
  return getBundledFontDefinition(fontFamily) !== undefined;
}

/**
 * Strips quotes, backslashes, and control characters so arbitrary system/Google font names
 * can be safely interpolated inside CSS `font-family` and Canvas 2D `ctx.font`.
 */
export function sanitizeCssFontFamily(fontFamily: string, fallback = "Segoe UI"): string {
  const cleaned = String(fontFamily ?? "")
    .replace(/[\r\n\t"\\;]/g, "")
    .trim();
  return cleaned || fallback;
}

/**
 * Strips ASS style/tag delimiter characters (`\r`, `\n`, `,`, `{`, `}`) so arbitrary font names
 * never corrupt `[V4+ Styles]` lines or `{\fn...}` override blocks.
 */
export function sanitizeAssFontFamily(fontFamily: string, fallback = "Segoe UI"): string {
  const cleaned = String(fontFamily ?? "")
    .replace(/[\r\n\t,{}]/g, "")
    .trim();
  return cleaned || fallback;
}

/**
 * Resolves the effective font family for a cue, falling back to the global Lyrics style font.
 */
export function resolveCueFontFamily(
  cue: { fontFamily?: string } | undefined | null,
  defaultFontFamily: string
): string {
  const override = typeof cue?.fontFamily === "string" ? cue.fontFamily.trim() : "";
  return override || defaultFontFamily || "Segoe UI";
}

/**
 * Generates a filesystem- and URL-safe lowercase slug for caching a Google Font family.
 */
export function slugifyFontFamily(family: string): string {
  return family
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Parses user input for adding a Google Font. Accepts either:
 * - Plain font name: `"Permanent Marker"`, `"Press Start 2P"`
 * - Specimen URL: `"https://fonts.google.com/specimen/Permanent+Marker"`
 * - CSS2 URL: `"https://fonts.googleapis.com/css2?family=Permanent+Marker:wght@400;700&display=swap"`
 *
 * Returns a cleaned family name or `null` if invalid/unsupported.
 */
export function parseGoogleFontInput(rawInput: string): string | null {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) return null;

  let candidate = trimmed;

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }
      const host = parsed.hostname.toLowerCase();
      if (host === "fonts.google.com") {
        const specimenMatch = parsed.pathname.match(/\/(?:noto\/)?specimen\/([^/?#]+)/i);
        if (!specimenMatch?.[1]) return null;
        candidate = decodeURIComponent(specimenMatch[1]).replace(/\+/g, " ");
      } else if (host === "fonts.googleapis.com") {
        const familyParam = parsed.searchParams.get("family");
        if (!familyParam) return null;
        candidate = familyParam.split(":")[0].replace(/\+/g, " ");
      } else {
        return null;
      }
    } catch {
      return null;
    }
  } else if (/[\/\\]/.test(trimmed)) {
    return null;
  } else {
    candidate = candidate.replace(/\+/g, " ");
  }

  // Strip optional `:wght@...` suffix if user pasted `Family:wght@400;700`
  candidate = candidate.split(":")[0].replace(/\s+/g, " ").trim();

  // Only allow safe Latin font family characters (letters, digits, spaces, hyphens, ampersands, periods, apostrophes)
  if (
    candidate.length < 2 ||
    candidate.length > 80 ||
    !/^[A-Za-z0-9][A-Za-z0-9 .'\-&]*$/.test(candidate)
  ) {
    return null;
  }

  return candidate;
}
