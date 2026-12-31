import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import {
  assertSafeChildPath,
  buildContentDispositionHeader,
  sanitizeFileExtension,
} from "../fsAtomic.js";

describe("fsAtomic security & header helpers", () => {
  it("sanitizes file extensions including bare dot edge case", () => {
    expect(sanitizeFileExtension("song.mp3")).toBe(".mp3");
    expect(sanitizeFileExtension("weird..file.")).toBe(".bin");
    expect(sanitizeFileExtension("noext")).toBe(".bin");
  });

  it("rejects path traversal in assertSafeChildPath and allows normal basenames", () => {
    const parent = "C:\\temp\\media";
    expect(assertSafeChildPath(parent, "audio.mp3")).toContain("audio.mp3");
    expect(() => assertSafeChildPath(parent, "../.env")).toThrow();
    expect(() => assertSafeChildPath(parent, "sub/audio.mp3")).toThrow();
    expect(() => assertSafeChildPath(parent, "..\\secret.txt")).toThrow();
    expect(() => assertSafeChildPath(parent, "..")).toThrow();
  });

  it("builds RFC 5987 ASCII + UTF-8 Content-Disposition headers safely for Unicode filenames", () => {
    const header = buildContentDispositionHeader('Song — 测试 "Live".mp4');
    // ASCII portion has no non-ASCII or unescaped quotes
    expect(header).toMatch(/^attachment; filename="[ -~]+"; filename\*=UTF-8''/);
    expect(header).toContain("filename*=UTF-8''Song");
    expect(header).toContain(encodeURIComponent("测试"));
  });
});

describe("Express app middleware, CORS, and validation", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp();
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("returns JSON 400 on malformed JSON body instead of Express HTML error page", async () => {
    const res = await fetch(`${baseUrl}/api/export/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ broken json",
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/json");
    const data = (await res.json()) as { error?: string };
    expect(data.error).toMatch(/invalid json/i);
  });

  it("returns JSON 404 for unknown media asset and JSON 400 for invalid export payload", async () => {
    const metaRes = await fetch(`${baseUrl}/api/media/nonexistent-id/meta`);
    expect(metaRes.status).toBe(404);
    const metaJson = (await metaRes.json()) as { error?: string };
    expect(metaJson.error).toMatch(/not found/i);

    const exportRes = await fetch(`${baseUrl}/api/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audioAssetId: "missing" }),
    });
    expect(exportRes.status).toBe(400);
    const exportJson = (await exportRes.json()) as { error?: string };
    expect(exportJson.error).toMatch(/audio/i);
  });

  it("allows localhost CORS origin and blocks untrusted third-party origins", async () => {
    const okRes = await fetch(`${baseUrl}/api/export/location`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");

    const blockedRes = await fetch(`${baseUrl}/api/export/location`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(blockedRes.status).toBe(403);
    const blockedJson = (await blockedRes.json()) as { error?: string };
    expect(blockedJson.error).toMatch(/origin not allowed/i);
  });

  it("returns bundled, google, and system font catalogs from GET /api/fonts", async () => {
    const res = await fetch(`${baseUrl}/api/fonts`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      bundled: Array<{ family: string; source: string }>;
      google: Array<{ family: string; source: string }>;
      system: Array<{ family: string; source: string }>;
      source: string;
    };
    expect(body.source).toBe("server");
    expect(body.bundled.some((f) => f.family === "Montserrat")).toBe(true);
    expect(Array.isArray(body.google)).toBe(true);
    expect(Array.isArray(body.system)).toBe(true);
  });
});
