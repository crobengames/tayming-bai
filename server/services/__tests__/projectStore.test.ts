import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LAYER_ORDER,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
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
    const list = await listProjects();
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
    expect(await listProjects()).toHaveLength(2);

    // Delete both
    expect(await deleteProject(saved.project.id)).toBe(true);
    expect(await deleteProject(copy.project.id)).toBe(true);
    expect(await listProjects()).toHaveLength(0);
    expect(existsSync(path.join(TEST_ROOT, saved.project.id))).toBe(false);
  });

  it("rejects invalid / path-traversal project IDs and crafted media filenames", async () => {
    await expect(loadProject("../secret")).rejects.toThrow("Invalid project ID.");
    await expect(deleteProject("bad/id")).rejects.toThrow("Invalid project ID.");

    // Crafted project.json with path-traversal media fileName must be rejected
    const craftedId = "proj_traversal_test";
    const craftedDir = path.join(TEST_ROOT, craftedId);
    mkdirSync(path.join(craftedDir, "media"), { recursive: true });
    writeFileSync(
      path.join(craftedDir, "project.json"),
      JSON.stringify({
        id: craftedId,
        name: "Crafted",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        languageCode: "ceb",
        customLanguage: "",
        pastedLyrics: "",
        cues: [],
        background: DEFAULT_BACKGROUND_CONFIG,
        logo: DEFAULT_LOGO_CONFIG,
        style: DEFAULT_LYRICS_STYLE,
        visualizer: DEFAULT_VISUALIZER_CONFIG,
        exportConfig: DEFAULT_EXPORT_CONFIG,
        media: {
          audio: {
            fileName: "../../.env",
            originalName: "secret.mp3",
            mimeType: "audio/mpeg",
            sizeBytes: 10,
          },
        },
      }),
      "utf8"
    );
    await expect(loadProject(craftedId)).rejects.toThrow(/Invalid media file name/i);
    expect(await deleteProject(craftedId)).toBe(true);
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

    expect(await deleteProject(saved.project.id)).toBe(true);
  });

  it("persists and reloads 3 independent aspect-ratio views with isolated media and supports legacy project.json", async () => {
    const bg169Path = path.join(TEST_FIXTURE_DIR, "bg-169.jpg");
    const bg916Path = path.join(TEST_FIXTURE_DIR, "bg-916.jpg");
    const logo11Path = path.join(TEST_FIXTURE_DIR, "logo-11.png");
    writeFileSync(bg169Path, Buffer.from("FAKE_169_JPG"));
    writeFileSync(bg916Path, Buffer.from("FAKE_916_JPG"));
    writeFileSync(logo11Path, Buffer.from("FAKE_11_PNG"));

    const upBg169 = await registerUploadedAsset(
      {
        path: bg169Path,
        originalname: "wide.jpg",
        mimetype: "image/jpeg",
        size: 12,
      } as Express.Multer.File,
      "image"
    );
    const upBg916 = await registerUploadedAsset(
      {
        path: bg916Path,
        originalname: "tall.jpg",
        mimetype: "image/jpeg",
        size: 12,
      } as Express.Multer.File,
      "image"
    );
    const upLogo11 = await registerUploadedAsset(
      {
        path: logo11Path,
        originalname: "square-logo.png",
        mimetype: "image/png",
        size: 11,
      } as Express.Multer.File,
      "logo"
    );

    const view169 = {
      customized: true,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image" as const,
        imageVisible: true,
        imageAssetId: upBg169.id,
        scale: 1.2,
      },
      logo: { ...DEFAULT_LOGO_CONFIG },
      style: { ...DEFAULT_LYRICS_STYLE, fontSizePx: 64, y: 0.45 },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, y: 0.88 },
      titleCard: { ...DEFAULT_TITLE_CARD_CONFIG, enabled: true, transitionEffect: "slide-up" as const },
      endCard: { ...DEFAULT_END_CARD_CONFIG, enabled: true, transitionEffect: "zoom" as const },
      layerOrder: ["visualizer", "logo", "lyrics", "titleCard", "endCard"] as typeof DEFAULT_LAYER_ORDER[number][],
    };
    const view916 = {
      customized: true,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image" as const,
        imageVisible: true,
        imageAssetId: upBg916.id,
        scale: 1.5,
      },
      logo: { ...DEFAULT_LOGO_CONFIG },
      style: { ...DEFAULT_LYRICS_STYLE, fontSizePx: 42, y: 0.62 },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
    };
    const view11 = {
      customized: true,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "color" as const, color: "#123456" },
      logo: { ...DEFAULT_LOGO_CONFIG, enabled: true, assetId: upLogo11.id, x: 0.5, y: 0.2 },
      style: { ...DEFAULT_LYRICS_STYLE, fontSizePx: 50, y: 0.55 },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, style: "wave" as const },
    };

    const saved = await saveProject({
      name: "Three Views Project",
      languageCode: "ceb",
      customLanguage: "",
      pastedLyrics: "Line 1",
      cues: [{ id: "c1", startSec: 0, endSec: 2, text: "Line 1" }],
      titleCardText: { title: "Ikaw Gihapon", subtext: "Live" },
      endCardText: { title: "Thanks for watching!", subtext: "Subscribe" },
      background: view169.background,
      logo: view169.logo,
      style: view169.style,
      visualizer: view169.visualizer,
      titleCard: view169.titleCard,
      endCard: view169.endCard,
      layerOrder: view169.layerOrder,
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "16:9" },
      views: {
        "16:9": view169,
        "9:16": view916,
        "1:1": view11,
      },
    });

    const summaries = await listProjects();
    const summary = summaries.find((p) => p.id === saved.project.id);
    expect(summary?.customizedRatios).toEqual(["16:9", "9:16", "1:1"]);

    const loaded = await loadProject(saved.project.id);
    expect(loaded.viewAssets?.["16:9"].bgAsset?.originalName).toBe("wide.jpg");
    expect(loaded.viewAssets?.["9:16"].bgAsset?.originalName).toBe("tall.jpg");
    expect(loaded.viewAssets?.["1:1"].bgAsset).toBeNull();
    expect(loaded.viewAssets?.["1:1"].logoAsset?.originalName).toBe("square-logo.png");
    expect(loaded.project.views?.["16:9"].style.fontSizePx).toBe(64);
    expect(loaded.project.views?.["9:16"].style.fontSizePx).toBe(42);
    expect(loaded.project.views?.["9:16"].visualizer.enabled).toBe(false);
    expect(loaded.project.views?.["1:1"].background.color).toBe("#123456");
    expect(loaded.project.titleCardText).toEqual({ title: "Ikaw Gihapon", subtext: "Live" });
    expect(loaded.project.endCardText).toEqual({
      title: "Thanks for watching!",
      subtext: "Subscribe",
    });
    expect(loaded.project.views?.["16:9"].titleCard?.enabled).toBe(true);
    expect(loaded.project.views?.["16:9"].titleCard?.transitionEffect).toBe("slide-up");
    expect(loaded.project.views?.["16:9"].endCard?.enabled).toBe(true);
    expect(loaded.project.views?.["16:9"].endCard?.transitionEffect).toBe("zoom");
    expect(loaded.project.views?.["16:9"].layerOrder).toEqual([
      "particles",
      "visualizer",
      "logo",
      "lyrics",
      "titleCard",
      "endCard",
    ]);
    expect(loaded.project.views?.["9:16"].titleCard?.enabled).toBe(false);
    expect(loaded.project.views?.["9:16"].endCard?.enabled).toBe(false);
    expect(loaded.project.views?.["9:16"].layerOrder).toEqual([...DEFAULT_LAYER_ORDER]);

    // Removing 16:9's background image on update must NOT affect 9:16's saved image
    await saveProject(
      {
        name: "Three Views Project",
        languageCode: "ceb",
        customLanguage: "",
        pastedLyrics: "Line 1",
        cues: [{ id: "c1", startSec: 0, endSec: 2, text: "Line 1" }],
        background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "color" },
        logo: view169.logo,
        style: view169.style,
        visualizer: view169.visualizer,
        exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "16:9" },
        views: {
          "16:9": {
            ...view169,
            background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "color" },
          },
          "9:16": {
            ...view916,
            background: {
              ...view916.background,
              imageAssetId: loaded.viewAssets?.["9:16"].bgAsset?.id,
            },
          },
          "1:1": {
            ...view11,
            logo: {
              ...view11.logo,
              assetId: loaded.viewAssets?.["1:1"].logoAsset?.id,
            },
          },
        },
      },
      saved.project.id
    );

    const reloaded = await loadProject(saved.project.id);
    expect(reloaded.viewAssets?.["16:9"].bgAsset).toBeNull();
    expect(reloaded.viewAssets?.["9:16"].bgAsset?.originalName).toBe("tall.jpg");
    expect(reloaded.viewAssets?.["1:1"].logoAsset?.originalName).toBe("square-logo.png");

    // Duplicating preserves all 3 views
    const dup = await duplicateProject(saved.project.id, "Three Views Copy");
    expect(dup.viewAssets?.["9:16"].bgAsset?.originalName).toBe("tall.jpg");
    expect(dup.viewAssets?.["1:1"].logoAsset?.originalName).toBe("square-logo.png");

    // Legacy project.json without `views` loads cleanly and seeds siblings
    const legacyId = "proj_legacy_test";
    const legacyDir = path.join(TEST_ROOT, legacyId);
    mkdirSync(path.join(legacyDir, "media"), { recursive: true });
    writeFileSync(path.join(legacyDir, "media", "background.jpg"), Buffer.from("LEGACY_BG"));
    writeFileSync(
      path.join(legacyDir, "project.json"),
      JSON.stringify({
        id: legacyId,
        name: "Legacy Project",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        languageCode: "ceb",
        customLanguage: "",
        pastedLyrics: "",
        cues: [],
        background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image" },
        logo: DEFAULT_LOGO_CONFIG,
        style: { ...DEFAULT_LYRICS_STYLE, fontSizePx: 58 },
        visualizer: DEFAULT_VISUALIZER_CONFIG,
        exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "9:16" },
        media: {
          backgroundImage: {
            fileName: "background.jpg",
            originalName: "legacy-bg.jpg",
            mimeType: "image/jpeg",
            sizeBytes: 9,
          },
        },
      }),
      "utf8"
    );

    const legacyLoaded = await loadProject(legacyId);
    expect(legacyLoaded.project.views?.["9:16"].customized).toBe(true);
    expect(legacyLoaded.project.views?.["16:9"].customized).toBe(false);
    expect(legacyLoaded.project.views?.["1:1"].customized).toBe(false);
    expect(legacyLoaded.viewAssets?.["9:16"].bgAsset?.originalName).toBe("legacy-bg.jpg");
    expect(legacyLoaded.viewAssets?.["16:9"].bgAsset?.originalName).toBe("legacy-bg.jpg");
    expect(legacyLoaded.project.views?.["16:9"].style.fontSizePx).toBe(58);

    expect(await deleteProject(saved.project.id)).toBe(true);
    expect(await deleteProject(dup.project.id)).toBe(true);
    expect(await deleteProject(legacyId)).toBe(true);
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

  it("persists multi-background clip images, remaps IDs on load, and cleans up orphaned clips", async () => {
    const img1Path = path.join(TEST_FIXTURE_DIR, "clip-one.jpg");
    const img2Path = path.join(TEST_FIXTURE_DIR, "clip-two.jpg");
    writeFileSync(img1Path, Buffer.from("FAKE_CLIP_ONE"));
    writeFileSync(img2Path, Buffer.from("FAKE_CLIP_TWO"));

    const up1 = await registerUploadedAsset(
      {
        path: img1Path,
        originalname: "clip-one.jpg",
        mimetype: "image/jpeg",
        size: 13,
      } as Express.Multer.File,
      "image"
    );
    const up2 = await registerUploadedAsset(
      {
        path: img2Path,
        originalname: "clip-two.jpg",
        mimetype: "image/jpeg",
        size: 13,
      } as Express.Multer.File,
      "image"
    );

    const multiBg = {
      ...DEFAULT_BACKGROUND_CONFIG,
      mode: "image" as const,
      imageAssetId: up1.id,
      clips: [
        {
          ...DEFAULT_BACKGROUND_CONFIG,
          id: "bgc_1",
          mode: "image" as const,
          imageAssetId: up1.id,
          startSec: 0,
          endSec: 15,
          transitionOut: "crossfade" as const,
          transitionOutMs: 800,
        },
        {
          ...DEFAULT_BACKGROUND_CONFIG,
          id: "bgc_2",
          mode: "image" as const,
          imageAssetId: up2.id,
          startSec: 15,
          endSec: 30,
          transitionOut: "cut" as const,
          transitionOutMs: 500,
        },
      ],
    };

    const saved = await saveProject({
      name: "Multi BG Project",
      languageCode: "ceb",
      customLanguage: "",
      pastedLyrics: "",
      cues: [],
      background: multiBg,
      logo: { ...DEFAULT_LOGO_CONFIG },
      style: { ...DEFAULT_LYRICS_STYLE },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        aspectRatio: "16:9",
        audioStartSec: 3.5,
        masterDurationSec: 35,
      },
    });

    const loaded = await loadProject(saved.project.id);
    expect(loaded.project.exportConfig.audioStartSec).toBe(3.5);
    expect(loaded.project.exportConfig.masterDurationSec).toBe(35);

    const loadedClips = loaded.project.views?.["16:9"].background.clips ?? [];
    expect(loadedClips).toHaveLength(2);
    expect(loadedClips[0].transitionOut).toBe("crossfade");
    expect(loadedClips[0].transitionOutMs).toBe(800);

    const bgAssets = loaded.viewAssets?.["16:9"].bgAssets ?? {};
    const c1Asset = loadedClips[0].imageAssetId ? bgAssets[loadedClips[0].imageAssetId] : undefined;
    const c2Asset = loadedClips[1].imageAssetId ? bgAssets[loadedClips[1].imageAssetId] : undefined;
    expect(c1Asset?.originalName).toBe("clip-one.jpg");
    expect(c2Asset?.originalName).toBe("clip-two.jpg");

    const clip2FileName = loaded.project.views?.["16:9"].media?.backgroundClipImages?.[up2.id]?.fileName;

    // Update removing clip 2 -> orphaned clip 2 file should be cleaned from disk
    await saveProject(
      {
        name: "Multi BG Project",
        languageCode: "ceb",
        customLanguage: "",
        pastedLyrics: "",
        cues: [],
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: "image",
          imageAssetId: c1Asset?.id,
          clips: [loadedClips[0]],
        },
        logo: { ...DEFAULT_LOGO_CONFIG },
        style: { ...DEFAULT_LYRICS_STYLE },
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG },
        exportConfig: { ...DEFAULT_EXPORT_CONFIG, aspectRatio: "16:9" },
      },
      saved.project.id
    );

    if (clip2FileName) {
      expect(
        existsSync(path.join(TEST_ROOT, saved.project.id, "media", clip2FileName))
      ).toBe(false);
    }

    expect(await deleteProject(saved.project.id)).toBe(true);
  });
});
