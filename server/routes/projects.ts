import { Router } from "express";
import type { SaveProjectPayload } from "../../src/shared/types.js";
import {
  deleteProject,
  duplicateProject,
  getProjectsLocationInfo,
  getProjectsRoot,
  listProjects,
  loadProject,
  pickFolderNative,
  saveProject,
  setProjectsRoot,
} from "../services/projectStore.js";
import { registerFolderLocationRoutes } from "./folderLocation.js";

export function createProjectsRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const projects = await listProjects();
    res.json({
      projects,
      ...getProjectsLocationInfo(),
    });
  });

  registerFolderLocationRoutes(router, {
    bodyDirField: "projectsDir",
    setRoot: setProjectsRoot,
    pickFolder: () => pickFolderNative(getProjectsRoot()),
    getExtraPayload: async () => ({ projects: await listProjects() }),
  });

  router.get("/:id", async (req, res) => {
    const loaded = await loadProject(req.params.id);
    res.json(loaded);
  });

  router.post("/", async (req, res) => {
    const payload = req.body as SaveProjectPayload;
    const loaded = await saveProject(payload);
    res.json(loaded);
  });

  router.put("/:id", async (req, res) => {
    const payload = req.body as SaveProjectPayload;
    const loaded = await saveProject(payload, req.params.id);
    res.json(loaded);
  });

  router.post("/:id/duplicate", async (req, res) => {
    const newName = typeof req.body?.name === "string" ? req.body.name : undefined;
    const loaded = await duplicateProject(req.params.id, newName);
    res.json(loaded);
  });

  router.delete("/:id", async (req, res) => {
    const deleted = await deleteProject(req.params.id);
    res.json({ deleted });
  });

  return router;
}
