import { Router } from "express";
import type { SavePresetPayload } from "../../src/shared/types.js";
import {
  deletePreset,
  duplicatePreset,
  getPresetsLocationInfo,
  getPresetsRoot,
  listPresets,
  loadPreset,
  pickPresetsFolderNative,
  renamePreset,
  savePreset,
  setPresetsRoot,
  updateDefaultPreset,
} from "../services/presetStore.js";
import { registerFolderLocationRoutes } from "./folderLocation.js";

export function createPresetsRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const listed = await listPresets();
    res.json({
      ...listed,
      ...getPresetsLocationInfo(),
    });
  });

  registerFolderLocationRoutes(router, {
    bodyDirField: "presetsDir",
    setRoot: setPresetsRoot,
    pickFolder: () => pickPresetsFolderNative(getPresetsRoot()),
    getExtraPayload: () => listPresets(),
  });

  router.post("/default", async (req, res) => {
    const { presetId } = (req.body ?? {}) as { presetId?: string | null };
    updateDefaultPreset(presetId ?? null);
    const listed = await listPresets();
    res.json({
      ...listed,
      ...getPresetsLocationInfo(),
    });
  });

  router.get("/:id", async (req, res) => {
    const loaded = await loadPreset(req.params.id);
    res.json(loaded);
  });

  router.post("/", async (req, res) => {
    const payload = req.body as SavePresetPayload;
    const loaded = await savePreset(payload);
    res.json(loaded);
  });

  router.put("/:id", async (req, res) => {
    const payload = req.body as SavePresetPayload;
    const loaded = await savePreset(payload, req.params.id);
    res.json(loaded);
  });

  router.patch("/:id", async (req, res) => {
    const { name } = (req.body ?? {}) as { name?: string };
    const loaded = await renamePreset(req.params.id, name ?? "");
    res.json(loaded);
  });

  router.post("/:id/duplicate", async (req, res) => {
    const newName = typeof req.body?.name === "string" ? req.body.name : undefined;
    const loaded = await duplicatePreset(req.params.id, newName);
    res.json(loaded);
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await deletePreset(req.params.id);
    res.json({ deleted });
  });

  return router;
}
