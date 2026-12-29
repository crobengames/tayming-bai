import type { Router } from "express";
import type { FolderPickResult } from "../services/nativeDialogs.js";

/**
 * Registers the shared `POST /location` and `POST /browse-folder` endpoints
 * used consistently by Projects, Presets, and Export routers.
 */
export function registerFolderLocationRoutes<TInfo extends object, TExtra extends object = object>(
  router: Router,
  options: {
    bodyDirField: string;
    setRoot: (dir: string | null) => TInfo;
    pickFolder: () => Promise<FolderPickResult>;
    getExtraPayload?: () => Promise<TExtra> | TExtra;
  }
): void {
  router.post("/location", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reset = Boolean(body.reset);
    const rawDir = typeof body[options.bodyDirField] === "string"
      ? (body[options.bodyDirField] as string)
      : null;

    const info = options.setRoot(reset ? null : rawDir);
    const extra = options.getExtraPayload ? await options.getExtraPayload() : ({} as TExtra);
    res.json({ ...extra, ...info });
  });

  router.post("/browse-folder", async (_req, res) => {
    const picked = await options.pickFolder();
    if (!picked.cancelled && picked.path) {
      const info = options.setRoot(picked.path);
      const extra = options.getExtraPayload ? await options.getExtraPayload() : ({} as TExtra);
      res.json({
        cancelled: false,
        supported: picked.supported,
        ...extra,
        ...info,
      });
      return;
    }
    res.json({
      cancelled: true,
      supported: picked.supported,
      error: picked.error,
    });
  });
}
