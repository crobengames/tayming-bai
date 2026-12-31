import { existsSync } from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { createConfigRouter } from "./routes/config.js";
import { createExportRouter } from "./routes/export.js";
import { createFontsRouter } from "./routes/fonts.js";
import { createLyricsRouter } from "./routes/lyrics.js";
import { createMediaRouter } from "./routes/media.js";
import { createPresetsRouter } from "./routes/presets.js";
import { createProjectsRouter } from "./routes/projects.js";
import { HttpError } from "./services/httpError.js";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
];

export function resolveAllowedOrigins(): string[] | "*" {
  const envRaw = process.env.CORS_ORIGIN?.trim();
  if (!envRaw) {
    return DEFAULT_ALLOWED_ORIGINS;
  }
  if (envRaw === "*") {
    return "*";
  }
  return envRaw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export interface CreateAppOptions {
  clientDistDir?: string;
  extraAllowedOrigins?: string[];
  allowAnyLoopbackOrigin?: boolean;
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const baseAllowed = resolveAllowedOrigins();
  const extra = options.extraAllowedOrigins ?? [];
  const allowedOrigins: string[] | "*" =
    baseAllowed === "*" ? "*" : [...new Set([...baseAllowed, ...extra])];

  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no Origin header (same-origin, direct navigation, local scripts)
        if (!origin || allowedOrigins === "*") {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        if (options.allowAnyLoopbackOrigin && isLoopbackOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(new HttpError(403, `Origin not allowed by CORS policy: ${origin}`));
      },
    })
  );

  app.use(express.json({ limit: "32mb" }));

  // Domain API routers
  app.use("/api/config", createConfigRouter());
  app.use("/api/fonts", createFontsRouter());
  app.use("/api/media", createMediaRouter());
  app.use("/api/lyrics", createLyricsRouter());
  app.use("/api/projects", createProjectsRouter());
  app.use("/api/presets", createPresetsRouter());
  app.use("/api/export", createExportRouter());

  // Serve built frontend in production / Desktop App mode
  const clientDistDir = options.clientDistDir
    ? path.resolve(options.clientDistDir)
    : path.resolve(process.cwd(), "dist", "client");
  if (existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(clientDistDir, "index.html"));
    });
  }

  // Express 5 centralized JSON error middleware
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    if (err instanceof multer.MulterError) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Uploaded file exceeds the 200 MB limit."
          : err.message || "File upload error.";
      res.status(status).json({ error: msg });
      return;
    }

    const bodyErr = err as { status?: number; statusCode?: number; type?: string; message?: string };
    if (bodyErr?.type === "entity.parse.failed" || (err instanceof SyntaxError && bodyErr?.status === 400)) {
      res.status(400).json({ error: "Invalid JSON request body." });
      return;
    }
    if (bodyErr?.type === "entity.too.large" || bodyErr?.status === 413) {
      res.status(413).json({ error: "Request payload too large." });
      return;
    }

    const status =
      typeof bodyErr?.statusCode === "number" && bodyErr.statusCode >= 400 && bodyErr.statusCode < 600
        ? bodyErr.statusCode
        : 500;
    const message =
      err instanceof Error && err.message ? err.message : "Internal server error.";
    res.status(status).json({ error: message });
  });

  return app;
}
