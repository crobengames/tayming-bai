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
import { createInitialAspectViewsSnapshot } from "../../../src/shared/aspectViews.js";
import { applyPresetToState } from "../../../src/shared/presets.js";
import { registerUploadedAsset, resetMediaStoreCache } from "../mediaStore.js";
import {
  deletePreset,
  duplicatePreset,
  getDefaultPresetId,
  getDefaultPresetsRoot,
  getPresetsLocationInfo,
  getPresetsRoot,
  listPresets,
  loadPreset,
  renamePreset,
  savePreset,
  setPresetsRoot,
  updateDefaultPreset,
} from "../presetStore.js";

const TEST_ROOT = path.resolve(process.cwd(), "server", "tmp", "test-presets-suite");
const TEST_CUSTOM_ROOT = path.resolve(process.cwd(), "server", "tmp", "test-presets-custom");
const TEST_PREFS_PATH = path.resolve(process.cwd(), "server", "tmp", "test-presets-prefs.json");
const TEST_MANIFEST_PATH = path.resolve(
  process.cwd(),
  "server",
  "tmp",
  "test-presets-media-manifest.json"
);
const TEST_FIXTURE_DIR = path.resolve(process.cwd(), "server", "tmp", "test-preset-fixtures");

describe("presetStore", () => {
  beforeAll(() => {
    rmSync(TEST_ROOT, { recursive: true, force: true });
    rmSync(TEST_CUSTOM_ROOT, { recursive: true, force: true });
    rmSync(TEST_PREFS_PATH, { force: true });
    rmSync(TEST_MANIFEST_PATH, { force: true });
    rmSync(TEST_FIXTURE_DIR, { recursive: true, force: true });
    mkdirSync(TEST_ROOT, { recursive: true });
    mkdirSync(TEST_FIXTURE_DIR, { recursive: true });
    process.env.TAYMING_PRESETS_DIR = TEST_ROOT;
    process.env.TAYMING_PREFS_PATH = TEST_PREFS_PATH;
    process.env.TAYMING_MEDIA_MANIFEST_PATH = TEST_MANIFEST_PATH;
    resetMediaStoreCache();
  });

  afterAll(() => {
    delete process.env.TAYMING_PRESETS_DIR;
    delete process.env.TAYMING_PREFS_PATH;
    delete process.env.TAYMING_MEDIA_MANIFEST_PATH;
    resetMediaStoreCache();
    rmSync(TEST_ROOT, { recursive: true, force: true });
    rmSync(TEST_CUSTOM_ROOT, { recursive: true, force: true });
    rmSync(TEST_PREFS_PATH, { force: true });
    rmSync(TEST_MANIFEST_PATH, { force: true });
    rmSync(TEST_FIXTURE_DIR, { recursive: true, force: true });
  });

  it("lists built-in presets by default and saves, loads, updates, renames, duplicates, and deletes user presets with bundled media", async () => {
    const initialList = await listPresets();
    expect(initialList.presets.length).toBe(5);
    expect(initialList.presets.every((p) => p.builtIn)).toBe(true);
    expect(initialList.defaultPresetId).toBeNull();

    const fakeBgPath = path.join(TEST_FIXTURE_DIR, "backdrop.png");
    const fakeLogoPath = path.join(TEST_FIXTURE_DIR, "brand-logo.png");
    writeFileSync(fakeBgPath, Buffer.from("FAKE_BG_PNG"));
    writeFileSync(fakeLogoPath, Buffer.from("FAKE_LOGO_PNG"));

    const uploadedBg = await registerUploadedAsset(
      {
        path: fakeBgPath,
        originalname: "backdrop.png",
        mimetype: "image/png",
        size: 11,
      } as Express.Multer.File,
      "image"
    );
    const uploadedLogo = await registerUploadedAsset(
      {
        path: fakeLogoPath,
        originalname: "brand-logo.png",
        mimetype: "image/png",
        size: 13,
      } as Express.Multer.File,
      "logo"
    );

    const saved = await savePreset({
      name: "Croben Official",
      resolution: "1080p",
      aspectRatio: "16:9",
      includeBackgroundImage: true,
      includeLogoImage: true,
      views: {
        "16:9": {
          customized: true,
          background: {
            ...DEFAULT_BACKGROUND_CONFIG,
            mode: "image",
            imageAssetId: uploadedBg.id,
            overlayMode: "vignette",
            overlayOpacity: 0.45,
          },
          logo: {
            ...DEFAULT_LOGO_CONFIG,
            enabled: true,
            assetId: uploadedLogo.id,
            widthPct: 0.14,
          },
          style: { ...DEFAULT_LYRICS_STYLE, fontSizePx: 58, transitionEffect: "scroll" },
          visualizer: { ...DEFAULT_VISUALIZER_CONFIG, style: "wave" },
        },
        "9:16": {
          customized: true,
          background: { ...DEFAULT_BACKGROUND_CONFIG, color: "#121212" },
          logo: {
            ...DEFAULT_LOGO_CONFIG,
            enabled: true,
            assetId: uploadedLogo.id,
            x: 0.5,
            y: 0.18,
          },
          style: { ...DEFAULT_LYRICS_STYLE, displayMode: "current-next", fontSizePx: 48 },
          visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        },
        "1:1": {
          customized: false,
          background: DEFAULT_BACKGROUND_CONFIG,
          logo: DEFAULT_LOGO_CONFIG,
          style: DEFAULT_LYRICS_STYLE,
          visualizer: DEFAULT_VISUALIZER_CONFIG,
        },
      },
    });

    expect(saved.preset.name).toBe("Croben Official");
    expect(saved.preset.builtIn).toBe(false);
    expect(saved.viewAssets["16:9"].bgAsset?.originalName).toBe("backdrop.png");
    expect(saved.viewAssets["16:9"].logoAsset?.originalName).toBe("brand-logo.png");
    expect(saved.viewAssets["9:16"].logoAsset?.originalName).toBe("brand-logo.png");
    expect(saved.viewAssets["9:16"].bgAsset).toBeNull();

    // Mark as default preset
    expect(updateDefaultPreset(saved.preset.id)).toBe(saved.preset.id);
    expect(getDefaultPresetId()).toBe(saved.preset.id);

    const listed = await listPresets();
    expect(listed.defaultPresetId).toBe(saved.preset.id);
    const savedSummary = listed.presets.find((p) => p.id === saved.preset.id);
    expect(savedSummary?.isDefault).toBe(true);
    expect(savedSummary?.hasBackgroundImage).toBe(true);
    expect(savedSummary?.hasLogoImage).toBe(true);
    expect(savedSummary?.customizedRatios).toEqual(["16:9", "9:16"]);

    // Rename
    const renamed = await renamePreset(saved.preset.id, "Croben Official v2");
    expect(renamed.preset.name).toBe("Croben Official v2");

    // Overwrite while stripping background image -> orphaned background_16x9.png cleaned up
    const bgFileOnDisk = path.join(TEST_ROOT, saved.preset.id, "media", "background_16x9.png");
    expect(existsSync(bgFileOnDisk)).toBe(true);

    const updated = await savePreset(
      {
        name: "Croben Official v2",
        resolution: "720p",
        aspectRatio: "9:16",
        includeBackgroundImage: false,
        includeLogoImage: true,
        views: {
          "16:9": {
            customized: true,
            background: {
              ...DEFAULT_BACKGROUND_CONFIG,
              mode: "image",
              imageAssetId: uploadedBg.id,
            },
            logo: {
              ...DEFAULT_LOGO_CONFIG,
              enabled: true,
              assetId: uploadedLogo.id,
            },
            style: DEFAULT_LYRICS_STYLE,
            visualizer: DEFAULT_VISUALIZER_CONFIG,
          },
          "9:16": {
            customized: true,
            background: DEFAULT_BACKGROUND_CONFIG,
            logo: { ...DEFAULT_LOGO_CONFIG, enabled: true, assetId: uploadedLogo.id },
            style: DEFAULT_LYRICS_STYLE,
            visualizer: DEFAULT_VISUALIZER_CONFIG,
          },
          "1:1": {
            customized: false,
            background: DEFAULT_BACKGROUND_CONFIG,
            logo: DEFAULT_LOGO_CONFIG,
            style: DEFAULT_LYRICS_STYLE,
            visualizer: DEFAULT_VISUALIZER_CONFIG,
          },
        },
      },
      saved.preset.id
    );
    expect(updated.preset.resolution).toBe("720p");
    expect(updated.viewAssets["16:9"].bgAsset).toBeNull();
    expect(updated.viewAssets["16:9"].logoAsset?.originalName).toBe("brand-logo.png");
    expect(existsSync(bgFileOnDisk)).toBe(false);

    // Duplicate user preset
    const copy = await duplicatePreset(saved.preset.id);
    expect(copy.preset.id).not.toBe(saved.preset.id);
    expect(copy.preset.name).toBe("Croben Official v2 (Copy)");
    expect(copy.viewAssets["16:9"].logoAsset?.originalName).toBe("brand-logo.png");

    // Delete original (default) -> defaultPresetId auto-clears
    expect(await deletePreset(saved.preset.id)).toBe(true);
    expect(getDefaultPresetId()).toBeNull();
    expect(await deletePreset(copy.preset.id)).toBe(true);
  });

  it("protects built-in presets from deletion/edits and allows duplicating or marking them as default", async () => {
    const loadedBuiltIn = await loadPreset("builtin:reels-safe");
    expect(loadedBuiltIn.preset.builtIn).toBe(true);
    expect(loadedBuiltIn.preset.aspectRatio).toBe("9:16");

    await expect(deletePreset("builtin:reels-safe")).rejects.toThrow(/read-only/i);
    await expect(renamePreset("builtin:reels-safe", "Hacked")).rejects.toThrow(/read-only/i);

    expect(updateDefaultPreset("builtin:reels-safe")).toBe("builtin:reels-safe");
    expect((await listPresets()).defaultPresetId).toBe("builtin:reels-safe");

    const duplicated = await duplicatePreset("builtin:reels-safe", "My Reels Copy");
    expect(duplicated.preset.builtIn).toBe(false);
    expect(duplicated.preset.name).toBe("My Reels Copy");
    expect(duplicated.preset.aspectRatio).toBe("9:16");

    expect(await deletePreset(duplicated.preset.id)).toBe(true);
    updateDefaultPreset(null);
  });

  it("supports switching presets folder location and resetting to default", () => {
    delete process.env.TAYMING_PRESETS_DIR;
    try {
      const info = setPresetsRoot(TEST_CUSTOM_ROOT);
      expect(path.resolve(info.presetsDir)).toBe(path.resolve(TEST_CUSTOM_ROOT));
      expect(path.resolve(getPresetsRoot())).toBe(path.resolve(TEST_CUSTOM_ROOT));

      const resetInfo = setPresetsRoot(null);
      expect(path.resolve(resetInfo.presetsDir)).toBe(path.resolve(getDefaultPresetsRoot()));
      expect(getPresetsLocationInfo().recentDirs).toContain(path.resolve(TEST_CUSTOM_ROOT));
    } finally {
      process.env.TAYMING_PRESETS_DIR = TEST_ROOT;
    }
  });

  it("bundles multi-background clip images in a preset and rescales clip timing to target song duration", async () => {
    const imgAPath = path.join(TEST_FIXTURE_DIR, "preset-clip-a.jpg");
    const imgBPath = path.join(TEST_FIXTURE_DIR, "preset-clip-b.jpg");
    writeFileSync(imgAPath, Buffer.from("PRESET_CLIP_A"));
    writeFileSync(imgBPath, Buffer.from("PRESET_CLIP_B"));

    const upA = await registerUploadedAsset(
      {
        path: imgAPath,
        originalname: "preset-clip-a.jpg",
        mimetype: "image/jpeg",
        size: 13,
      } as Express.Multer.File,
      "image"
    );
    const upB = await registerUploadedAsset(
      {
        path: imgBPath,
        originalname: "preset-clip-b.jpg",
        mimetype: "image/jpeg",
        size: 13,
      } as Express.Multer.File,
      "image"
    );

    const view169 = {
      customized: true,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image" as const,
        imageAssetId: upA.id,
        clips: [
          {
            ...DEFAULT_BACKGROUND_CONFIG,
            id: "pc_1",
            mode: "image" as const,
            imageAssetId: upA.id,
            startSec: 0,
            endSec: 50,
            transitionOut: "crossfade" as const,
            transitionOutMs: 700,
          },
          {
            ...DEFAULT_BACKGROUND_CONFIG,
            id: "pc_2",
            mode: "image" as const,
            imageAssetId: upB.id,
            startSec: 50,
            endSec: 100,
            transitionOut: "cut" as const,
            transitionOutMs: 500,
          },
        ],
      },
      logo: { ...DEFAULT_LOGO_CONFIG },
      style: { ...DEFAULT_LYRICS_STYLE },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG },
    };

    const saved = await savePreset({
      name: "Multi-BG Scenic",
      resolution: "1080p",
      aspectRatio: "16:9",
      includeBackgroundImage: true,
      includeLogoImage: false,
      views: {
        "16:9": view169,
        "9:16": { ...view169, customized: false },
        "1:1": { ...view169, customized: false },
      },
    });

    const loaded = await loadPreset(saved.preset.id);
    const applied = applyPresetToState(
      {
        exportConfig: { ...DEFAULT_EXPORT_CONFIG },
        views: createInitialAspectViewsSnapshot(),
      },
      loaded,
      undefined,
      200 // apply 100s preset onto a 200s song
    );

    const appliedView = applied.views["16:9"];
    expect(appliedView.background.clips).toHaveLength(2);
    expect(appliedView.background.clips?.[0].startSec).toBe(0);
    expect(appliedView.background.clips?.[0].endSec).toBe(100);
    expect(appliedView.background.clips?.[1].startSec).toBe(100);
    expect(appliedView.background.clips?.[1].endSec).toBe(200);
    const id0 = appliedView.background.clips?.[0].imageAssetId;
    const id1 = appliedView.background.clips?.[1].imageAssetId;
    expect(id0 && appliedView.bgAssets?.[id0]?.originalName).toBe("preset-clip-a.jpg");
    expect(id1 && appliedView.bgAssets?.[id1]?.originalName).toBe("preset-clip-b.jpg");

    expect(await deletePreset(saved.preset.id)).toBe(true);
  });
});
