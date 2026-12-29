import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
} from "../../../src/shared/types.js";
import { registerUploadedAsset, resetMediaStoreCache } from "../mediaStore.js";
import {
  getDefaultExportRoot,
  getExportLocationInfo,
  getExportRoot,
  setExportRoot,
} from "../preferencesStore.js";
import {
  deleteProject,
  duplicateProject,
  getDefaultProjectsRoot,
  getProjectsLocationInfo,
  getProjectsRoot,
  listProjects,
  loadProject,
  saveProject,
  setProjectsRoot,
} from "../projectStore.js";

const TEST_ROOT = path.resolve(process.cwd(), "server", "tmp", "test-projects-suite");
const TEST_CUSTOM_ROOT = path.resolve(process.cwd(), "server", "tmp", "test-projects-custom");
const TEST_PREFS_PATH = path.resolve(process.cwd(), "server", "tmp", "test-prefs.json");
const TEST_MANIFEST_PATH = path.resolve(process.cwd(), "server", "tmp", "test-media-manifest.json");
const TEST_FIXTURE_DIR = path.resolve(process.cwd(), "server", "tmp", "test-project-fixtures");

describe("projectStore", () => {
  beforeAll(() => {
    rmSync(TEST_ROOT, { recursive: true, force: true });
    rmSync(TEST_CUSTOM_ROOT, { recursive: true, force: true });
    rmSync(TEST_PREFS_PATH, { force: true });
    rmSync(TEST_MANIFEST_PATH, { force: true });
    rmSync(TEST_FIXTURE_DIR, { recursive: true, force: true });
    mkdirSync(TEST_ROOT, { recursive: true });
    mkdirSync(TEST_FIXTURE_DIR, { recursive: true });
    process.env.TAYMING_PROJECTS_DIR = TEST_ROOT;
    process.env.TAYMING_PREFS_PATH = TEST_PREFS_PATH;
    process.env.TAYMING_MEDIA_MANIFEST_PATH = TEST_MANIFEST_PATH;
    resetMediaStoreCache();
  });

  afterAll(() => {
    delete process.env.TAYMING_PROJECTS_DIR;
    delete process.env.TAYMING_PREFS_PATH;
    delete process.env.TAYMING_MEDIA_MANIFEST_PATH;
    resetMediaStoreCache();
    rmSync(TEST_ROOT, { recursive: true, force: true });
    rmSync(TEST_CUSTOM_ROOT, { recursive: true, force: true });
    rmSync(TEST_PREFS_PATH, { force: true });
    rmSync(TEST_MANIFEST_PATH, { force: true });
    rmSync(TEST_FIXTURE_DIR, { recursive: true, force: true });
  });

  it("saves, lists, loads, updates, duplicates, and deletes projects with bundled media", async () => {
    const fakeAudioPath = path.join(TEST_FIXTURE_DIR, "song.mp3");
    writeFileSync(fakeAudioPath, Buffer.from("FAKE_MP3_DATA"));

    const uploadedAudio = await registerUploadedAsset(
      {
        path: fakeAudioPath,
        originalname: "Ikaw Gihapon.mp3",
        mimetype: "audio/mpeg",
        size: 13,
      } as Express.Multer.File,
      "audio"
    );

    const saved = await saveProject({
      name: "Ikaw Gihapon Lyric Video",
      languageCode: "ceb",
      customLanguage: "",
      pastedLyrics: "Sa matag adlaw",
      cues: [{ id: "c1", startSec: 1.5, endSec: 4.2, text: "Sa matag adlaw" }],
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      style: { ...DEFAULT_LYRICS_STYLE, transitionEffect: "scroll" },
      visualizer: {
        ...DEFAULT_VISUALIZER_CONFIG,
        gradientColors: ["#3771c8", "#00aa00", "#ff6600", "#ffffff"],
      },
      exportConfig: DEFAULT_EXPORT_CONFIG,
      audioAssetId: uploadedAudio.id,
    });

    expect(saved.project.name).toBe("Ikaw Gihapon Lyric Video");
    expect(saved.audioAsset?.originalName).toBe("Ikaw Gihapon.mp3");
    expect(saved.project.style.transitionEffect).toBe("scroll");
    expect(saved.project.visualizer.gradientColors).toHaveLength(4);

    // List projects
    const list = listProjects();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(saved.project.id);
    expect(list[0].cueCount).toBe(1);

    // Load project back
    const loaded = await loadProject(saved.project.id);
    expect(loaded.project.cues[0].text).toBe("Sa matag adlaw");
    expect(loaded.audioAsset?.url).toMatch(/^\/api\/media\//);

    // Update existing project
    const updated = await saveProject(
      {
        name: "Ikaw Gihapon v2",
        languageCode: "ceb",
        customLanguage: "",
        pastedLyrics: "Sa matag adlaw",
        cues: [{ id: "c1", startSec: 1.8, endSec: 4.5, text: "Sa matag adlaw (edited)" }],
        background: DEFAULT_BACKGROUND_CONFIG,
        logo: DEFAULT_LOGO_CONFIG,
        style: loaded.project.style,
        visualizer: loaded.project.visualizer,
        exportConfig: DEFAULT_EXPORT_CONFIG,
        audioAssetId: loaded.audioAsset?.id,
      },
      saved.project.id
    );
    expect(updated.project.name).toBe("Ikaw Gihapon v2");
    expect(updated.project.cues[0].text).toBe("Sa matag adlaw (edited)");

    // Duplicate project
    const copy = await duplicateProject(saved.project.id, "Ikaw Gihapon Copy");
    expect(copy.project.id).not.toBe(saved.project.id);
    expect(copy.project.name).toBe("Ikaw Gihapon Copy");
    expect(listProjects()).toHaveLength(2);

    // Delete both
    expect(deleteProject(saved.project.id)).toBe(true);
    expect(deleteProject(copy.project.id)).toBe(true);
    expect(listProjects()).toHaveLength(0);
    expect(existsSync(path.join(TEST_ROOT, saved.project.id))).toBe(false);
  });

  it("rejects invalid / path-traversal project IDs", async () => {
    await expect(loadProject("../secret")).rejects.toThrow("Invalid project ID.");
    expect(() => deleteProject("bad/id")).toThrow("Invalid project ID.");
  });

  it("preserves hidden background image, logo, visualizer, lyrics flags and 1:1 aspect ratio across save/load", async () => {
    const fakeBgPath = path.join(TEST_FIXTURE_DIR, "bg.jpg");
    const fakeLogoPath = path.join(TEST_FIXTURE_DIR, "logo.png");
    writeFileSync(fakeBgPath, Buffer.from("FAKE_JPG"));
    writeFileSync(fakeLogoPath, Buffer.from("FAKE_PNG"));

    const uploadedBg = await registerUploadedAsset(
      {
        path: fakeBgPath,
        originalname: "cover.jpg",
        mimetype: "image/jpeg",
        size: 8,
      } as Express.Multer.File,
      "image"
    );
    const uploadedLogo = await registerUploadedAsset(
      {
        path: fakeLogoPath,
        originalname: "brand.png",
        mimetype: "image/png",
        size: 8,
      } as Express.Multer.File,
      "logo"
    );

    const saved = await saveProject({
      name: "Hidden Layers 1:1",
      languageCode: "ceb",
      customLanguage: "",
      pastedLyrics: "",
      cues: [],
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        imageVisible: false,
        imageAssetId: uploadedBg.id,
      },
      logo: {
        ...DEFAULT_LOGO_CONFIG,
        enabled: false,
        assetId: uploadedLogo.id,
      },
      style: { ...DEFAULT_LYRICS_STYLE, enabled: false },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "1:1" },
    });

    const loaded = await loadProject(saved.project.id);
    expect(loaded.bgAsset?.originalName).toBe("cover.jpg");
    expect(loaded.logoAsset?.originalName).toBe("brand.png");
    expect(loaded.project.background.imageVisible).toBe(false);
    expect(loaded.project.logo.enabled).toBe(false);
    expect(loaded.project.style.enabled).toBe(false);
    expect(loaded.project.visualizer.enabled).toBe(false);
    expect(loaded.project.exportConfig.aspectRatio).toBe("1:1");

    expect(deleteProject(saved.project.id)).toBe(true);
  });

  it("remembers custom projects folder and resets cleanly to default", () => {
    const prevEnv = process.env.TAYMING_PROJECTS_DIR;
    delete process.env.TAYMING_PROJECTS_DIR;
    try {
      expect(getProjectsRoot()).toBe(getDefaultProjectsRoot());

      const updated = setProjectsRoot(TEST_CUSTOM_ROOT);
      expect(updated.projectsDir).toBe(TEST_CUSTOM_ROOT);
      expect(getProjectsRoot()).toBe(TEST_CUSTOM_ROOT);
      expect(updated.recentDirs).toContain(TEST_CUSTOM_ROOT);
      expect(updated.recentDirs).toContain(getDefaultProjectsRoot());
      expect(existsSync(TEST_CUSTOM_ROOT)).toBe(true);

      // Re-reading preferences reflects persisted choice
      expect(getProjectsLocationInfo().projectsDir).toBe(TEST_CUSTOM_ROOT);

      // Reset back to default
      const reset = setProjectsRoot(null);
      expect(reset.projectsDir).toBe(getDefaultProjectsRoot());
      expect(getProjectsRoot()).toBe(getDefaultProjectsRoot());
    } finally {
      if (prevEnv) process.env.TAYMING_PROJECTS_DIR = prevEnv;
    }
  });

  it("remembers custom export folder independently of projects folder and resets cleanly", () => {
    const prevExportEnv = process.env.TAYMING_EXPORT_DIR;
    delete process.env.TAYMING_EXPORT_DIR;
    try {
      expect(getExportRoot()).toBe(getDefaultExportRoot());

      const updated = setExportRoot(TEST_CUSTOM_ROOT);
      expect(updated.exportDir).toBe(TEST_CUSTOM_ROOT);
      expect(getExportRoot()).toBe(TEST_CUSTOM_ROOT);
      expect(getExportLocationInfo().recentExportDirs).toContain(TEST_CUSTOM_ROOT);

      const reset = setExportRoot(null);
      expect(reset.exportDir).toBe(getDefaultExportRoot());
      expect(getExportRoot()).toBe(getDefaultExportRoot());
    } finally {
      if (prevExportEnv) process.env.TAYMING_EXPORT_DIR = prevExportEnv;
    }
  });
});
