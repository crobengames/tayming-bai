import { mkdtempSync, copyFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  getDiscoveredFontCatalog,
  parseFontBufferMetadata,
  resolveAssFontMetricScales,
  resolveStageableFontFiles,
  scanSystemFonts,
} from "../systemFonts.js";

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("systemFonts SFNT parser & scanner", () => {
  it("parses family names and exact OS/2 metric scales from bundled TTF files", async () => {
    const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
    const montserratBuf = await readFile(path.join(fontsDir, "Montserrat-Regular.ttf"));
    const montserrat = parseFontBufferMetadata(montserratBuf);
    expect(montserrat).toHaveLength(1);
    expect(montserrat[0].family).toBe("Montserrat");
    expect(montserrat[0].assMetricScale).toBeCloseTo(1.562, 2);
    expect(montserrat[0].supportsBasicLatin).toBe(true);

    const pacificoBuf = await readFile(path.join(fontsDir, "Pacifico-Regular.ttf"));
    const pacifico = parseFontBufferMetadata(pacificoBuf);
    expect(pacifico).toHaveLength(1);
    expect(pacifico[0].family).toBe("Pacifico");
    expect(pacifico[0].assMetricScale).toBeCloseTo(1.935, 2);
  });

  it("handles malformed or empty buffers gracefully without throwing", () => {
    expect(parseFontBufferMetadata(Buffer.alloc(0))).toEqual([]);
    expect(parseFontBufferMetadata(Buffer.from("not a font file"))).toEqual([]);
    expect(parseFontBufferMetadata(Buffer.from("ttcf\x00\x01\x00\x00\x00\x00\x00\x05"))).toEqual(
      []
    );
  });

  it("scans a custom font directory, excludes Noto Emoji, and marks user-local fonts", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "tayming-sysfonts-"));
    tempDirs.push(dir);
    const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
    copyFileSync(path.join(fontsDir, "Fredoka-Regular.ttf"), path.join(dir, "Fredoka-Regular.ttf"));
    copyFileSync(path.join(fontsDir, "Fredoka-Bold.ttf"), path.join(dir, "Fredoka-Bold.ttf"));
    copyFileSync(path.join(fontsDir, "NotoEmoji.ttf"), path.join(dir, "NotoEmoji.ttf"));

    const map = await scanSystemFonts({
      dirs: [{ dir, isUserLocal: true }],
    });
    expect(map.has("fredoka")).toBe(true);
    expect(map.has("noto emoji")).toBe(false);
    const fredoka = map.get("fredoka")!;
    expect(fredoka.filePaths).toHaveLength(2);
    expect(fredoka.isUserLocal).toBe(true);
    expect(fredoka.assMetricScale).toBeCloseTo(1.251, 2);
  });

  it("resolves stageable bundled OFL font files and metric scales", async () => {
    const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
    const staged = await resolveStageableFontFiles(["Montserrat", "Pacifico"], fontsDir);
    const names = staged.map((s) => s.destFileName);
    expect(names).toContain("Montserrat-Regular.ttf");
    expect(names).toContain("Montserrat-Bold.ttf");
    expect(names).toContain("Pacifico-Regular.ttf");

    const scales = await resolveAssFontMetricScales(["Montserrat", "Pacifico"]);
    expect(scales["montserrat"]).toBeCloseTo(1.562, 2);
    expect(scales["pacifico"]).toBeCloseTo(1.935, 2);
  });

  it("returns deduplicated bundled and system catalogs without internal emoji fonts", async () => {
    const catalog = await getDiscoveredFontCatalog(false);
    expect(catalog.source).toBe("server");
    expect(catalog.bundled.length).toBeGreaterThanOrEqual(8);
    const bundledLower = new Set(catalog.bundled.map((f) => f.family.toLowerCase()));
    for (const sys of catalog.system) {
      expect(bundledLower.has(sys.family.toLowerCase())).toBe(false);
      expect(sys.family.toLowerCase()).not.toBe("noto emoji");
    }
  });
});
