import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  installGoogleFont,
  listCachedGoogleFonts,
  parseGoogleCssFontUrls,
  removeCachedGoogleFont,
  resolveCachedGoogleFontFile,
} from "../googleFonts.js";

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("googleFonts service", () => {
  it("extracts only https://fonts.gstatic.com TTF/OTF URLs and ignores italics or untrusted hosts", () => {
    const css = `
      @font-face {
        font-family: 'TestFont';
        font-style: italic;
        font-weight: 400;
        src: url(https://fonts.gstatic.com/s/test/italic.ttf) format('truetype');
      }
      @font-face {
        font-family: 'TestFont';
        font-style: normal;
        font-weight: 400;
        src: url(https://evil.example/hack.ttf) format('truetype');
      }
      @font-face {
        font-family: 'TestFont';
        font-style: normal;
        font-weight: 400;
        src: url(https://fonts.gstatic.com/s/test/v1/reg.ttf) format('truetype');
      }
      @font-face {
        font-family: 'TestFont';
        font-style: normal;
        font-weight: 700;
        src: url(https://fonts.gstatic.com/s/test/v1/bold.ttf) format('truetype');
      }
    `;
    expect(parseGoogleCssFontUrls(css)).toEqual([
      { weight: 400, url: "https://fonts.gstatic.com/s/test/v1/reg.ttf" },
      { weight: 700, url: "https://fonts.gstatic.com/s/test/v1/bold.ttf" },
    ]);
  });

  it("installs, lists, serves, and removes a cached Google Font using mocked fetch", async () => {
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "tayming-gfonts-"));
    tempDirs.push(cacheDir);

    const sampleTtf = await readFile(
      path.resolve(process.cwd(), "assets", "fonts", "Fredoka-Regular.ttf")
    );
    const sampleBoldTtf = await readFile(
      path.resolve(process.cwd(), "assets", "fonts", "Fredoka-Bold.ttf")
    );

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://fonts.googleapis.com/css2?family=Custom+Demo")) {
        return new Response(
          `
          @font-face {
            font-family: 'Custom Demo';
            font-style: normal;
            font-weight: 400;
            src: url(https://fonts.gstatic.com/s/customdemo/v1/reg.ttf) format('truetype');
          }
          @font-face {
            font-family: 'Custom Demo';
            font-style: normal;
            font-weight: 700;
            src: url(https://fonts.gstatic.com/s/customdemo/v1/bold.ttf) format('truetype');
          }
          `,
          { status: 200 }
        );
      }
      if (url === "https://fonts.gstatic.com/s/customdemo/v1/reg.ttf") {
        return new Response(new Uint8Array(sampleTtf), { status: 200 });
      }
      if (url === "https://fonts.gstatic.com/s/customdemo/v1/bold.ttf") {
        return new Response(new Uint8Array(sampleBoldTtf), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const installed = await installGoogleFont("https://fonts.google.com/specimen/Custom+Demo", {
      cacheDir,
      fetchImpl: mockFetch,
    });

    // Canonical family is read from the verified SFNT binary (`Fredoka` in this test fixture)
    expect(installed.option.source).toBe("google");
    expect(installed.option.variants).toHaveLength(2);
    expect(installed.assMetricScale).toBeCloseTo(1.251, 2);

    const listed = await listCachedGoogleFonts(cacheDir);
    expect(listed).toHaveLength(1);
    expect(listed[0].slug).toBe(installed.slug);

    const resolved = resolveCachedGoogleFontFile(installed.slug, "regular.ttf", cacheDir);
    expect(resolved).toBeTruthy();
    expect(existsSync(resolved!)).toBe(true);

    // Path traversal is rejected
    expect(() => resolveCachedGoogleFontFile("../outside", "regular.ttf", cacheDir)).toThrow();
    expect(() => resolveCachedGoogleFontFile(installed.slug, "../meta.json", cacheDir)).toThrow();

    const removed = await removeCachedGoogleFont(installed.slug, cacheDir);
    expect(removed).toBe(true);
    expect(await listCachedGoogleFonts(cacheDir)).toEqual([]);
  });

  it("rejects bundled font duplicates and invalid URLs", async () => {
    const cacheDir = mkdtempSync(path.join(os.tmpdir(), "tayming-gfonts-err-"));
    tempDirs.push(cacheDir);

    await expect(installGoogleFont("Montserrat", { cacheDir })).rejects.toThrow(/already included/i);
    await expect(
      installGoogleFont("https://evil.example/specimen/Bangers", { cacheDir })
    ).rejects.toThrow(/valid Google Font/i);
  });
});
