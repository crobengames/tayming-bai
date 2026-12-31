import path from "node:path";
import { Router } from "express";
import { badRequest, notFound } from "../services/httpError.js";
import {
  installGoogleFont,
  removeCachedGoogleFont,
  resolveCachedGoogleFontFile,
} from "../services/googleFonts.js";
import { getDiscoveredFontCatalog } from "../services/systemFonts.js";

export function createFontsRouter(): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const refresh = req.query.refresh === "true" || req.query.refresh === "1";
    const catalog = await getDiscoveredFontCatalog(refresh);
    res.json(catalog);
  });

  router.post("/google", async (req, res) => {
    const body = (req.body ?? {}) as { query?: unknown; family?: unknown };
    const raw = typeof body.query === "string" ? body.query : typeof body.family === "string" ? body.family : "";
    if (!raw.trim()) {
      throw badRequest("Please enter a Google Font name or fonts.google.com link.");
    }
    const installed = await installGoogleFont(raw);
    res.status(201).json({ font: installed.option });
  });

  router.delete("/google/:slug", async (req, res) => {
    const slug = req.params.slug;
    const removed = await removeCachedGoogleFont(slug);
    if (!removed) {
      throw notFound("Cached Google Font not found.");
    }
    res.status(204).end();
  });

  router.get("/google/:slug/:file", (req, res) => {
    const filePath = resolveCachedGoogleFontFile(req.params.slug, req.params.file);
    if (!filePath) {
      throw notFound("Font file not found.");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader("Content-Type", ext === ".otf" ? "font/otf" : "font/ttf");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.sendFile(filePath);
  });

  return router;
}
