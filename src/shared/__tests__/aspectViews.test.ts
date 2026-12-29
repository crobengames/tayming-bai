import { describe, expect, it } from "vitest";
import {
  buildAspectRatioOutputName,
  copyAspectView,
  createInitialAspectViewsSnapshot,
  getCustomizedRatios,
  getDefaultMultiExportRatios,
  orderAspectRatios,
  resetAspectViewToDefaults,
  stripAspectRatioSuffix,
  switchActiveAspectView,
  updateActiveAspectView,
} from "../aspectViews";
import type { MediaAsset } from "../types";

const SAMPLE_BG_169: MediaAsset = {
  id: "bg-169",
  originalName: "landscape.jpg",
  mimeType: "image/jpeg",
  sizeBytes: 1024,
  kind: "image",
  url: "/api/media/bg-169",
};

const SAMPLE_BG_916: MediaAsset = {
  id: "bg-916",
  originalName: "portrait.jpg",
  mimeType: "image/jpeg",
  sizeBytes: 2048,
  kind: "image",
  url: "/api/media/bg-916",
};

const SAMPLE_LOGO: MediaAsset = {
  id: "logo-1",
  originalName: "brand.png",
  mimeType: "image/png",
  sizeBytes: 512,
  kind: "logo",
  url: "/api/media/logo-1",
};

describe("aspectViews state helpers", () => {
  it("seeds unedited views from edited view without locking them on peek, then isolates once edited", () => {
    let views = createInitialAspectViewsSnapshot();
    expect(getCustomizedRatios(views)).toEqual([]);

    // 1. Edit 16:9: upload BG image, logo, and change font size
    views = updateActiveAspectView(views, "16:9", (v) => ({
      ...v,
      bgAsset: SAMPLE_BG_169,
      logoAsset: SAMPLE_LOGO,
      background: { ...v.background, mode: "image", imageAssetId: SAMPLE_BG_169.id },
      logo: { ...v.logo, enabled: true, assetId: SAMPLE_LOGO.id, x: 0.85, y: 0.15 },
      style: { ...v.style, fontSizePx: 64, y: 0.45 },
    }));

    expect(getCustomizedRatios(views)).toEqual(["16:9"]);
    // Unedited 9:16 and 1:1 mirror 16:9 while remaining unedited
    expect(views["9:16"].customized).toBe(false);
    expect(views["9:16"].bgAsset?.id).toBe("bg-169");
    expect(views["9:16"].style.fontSizePx).toBe(64);
    expect(views["1:1"].customized).toBe(false);
    expect(views["1:1"].logoAsset?.id).toBe("logo-1");

    // 2. Peek at 9:16 without editing, then go back to 16:9 and tweak textColor
    views = switchActiveAspectView(views, "16:9", "9:16");
    expect(views["9:16"].customized).toBe(false);

    views = switchActiveAspectView(views, "9:16", "16:9");
    views = updateActiveAspectView(views, "16:9", (v) => ({
      ...v,
      style: { ...v.style, textColor: "#ff6600" },
    }));
    // Because 9:16 wasn't edited yet, it stays fresh with 16:9
    expect(views["9:16"].style.textColor).toBe("#ff6600");

    // 3. Switch to 9:16 and edit it (different bg image + lyrics position)
    views = switchActiveAspectView(views, "16:9", "9:16");
    views = updateActiveAspectView(views, "9:16", (v) => ({
      ...v,
      bgAsset: SAMPLE_BG_916,
      background: { ...v.background, mode: "image", imageAssetId: SAMPLE_BG_916.id },
      style: { ...v.style, y: 0.72, fontSizePx: 44 },
    }));

    expect(getCustomizedRatios(views)).toEqual(["16:9", "9:16"]);
    // 16:9 must be completely unaffected
    expect(views["16:9"].bgAsset?.id).toBe("bg-169");
    expect(views["16:9"].style.y).toBe(0.45);
    expect(views["16:9"].style.fontSizePx).toBe(64);

    // 4. Switch back to 16:9 and edit again -> must NOT affect 9:16
    views = switchActiveAspectView(views, "9:16", "16:9");
    views = updateActiveAspectView(views, "16:9", (v) => ({
      ...v,
      style: { ...v.style, fontSizePx: 72 },
      visualizer: { ...v.visualizer, enabled: false },
    }));

    expect(views["16:9"].style.fontSizePx).toBe(72);
    expect(views["16:9"].visualizer.enabled).toBe(false);
    // 9:16 stays completely isolated!
    expect(views["9:16"].bgAsset?.id).toBe("bg-916");
    expect(views["9:16"].style.fontSizePx).toBe(44);
    expect(views["9:16"].visualizer.enabled).toBe(true);

    // 5. Switching from 9:16 to unedited 1:1 seeds 1:1 from 9:16
    views = switchActiveAspectView(views, "9:16", "1:1");
    expect(views["1:1"].customized).toBe(false);
    expect(views["1:1"].bgAsset?.id).toBe("bg-916");
    expect(views["1:1"].style.fontSizePx).toBe(44);
  });

  it("supports explicit copyAspectView and resetAspectViewToDefaults without affecting customized siblings", () => {
    let views = createInitialAspectViewsSnapshot();
    views = updateActiveAspectView(views, "16:9", (v) => ({
      ...v,
      bgAsset: SAMPLE_BG_169,
      background: { ...v.background, mode: "image", imageAssetId: SAMPLE_BG_169.id },
      style: { ...v.style, fontSizePx: 60 },
    }));
    views = updateActiveAspectView(views, "9:16", (v) => ({
      ...v,
      bgAsset: SAMPLE_BG_916,
      background: { ...v.background, mode: "image", imageAssetId: SAMPLE_BG_916.id },
      style: { ...v.style, fontSizePx: 40 },
    }));

    // Copy 16:9 into 1:1
    views = copyAspectView(views, "16:9", "1:1");
    expect(views["1:1"].customized).toBe(true);
    expect(views["1:1"].bgAsset?.id).toBe("bg-169");
    expect(views["1:1"].style.fontSizePx).toBe(60);
    // 9:16 untouched
    expect(views["9:16"].bgAsset?.id).toBe("bg-916");

    // Reset 1:1 back to defaults -> keeps customized=true because 16:9 & 9:16 are customized
    views = resetAspectViewToDefaults(views, "1:1");
    expect(views["1:1"].customized).toBe(true);
    expect(views["1:1"].bgAsset).toBeNull();
    expect(views["1:1"].style.fontSizePx).toBe(52);
    // Siblings unaffected
    expect(views["16:9"].style.fontSizePx).toBe(60);
    expect(views["9:16"].style.fontSizePx).toBe(40);
  });

  it("builds clean single and multi-export filenames and strips aspect suffixes cleanly", () => {
    expect(buildAspectRatioOutputName("My Song.mp4", "16:9", false)).toBe("My Song");
    expect(buildAspectRatioOutputName("My Song.mp4", "16:9", true)).toBe("My Song_16x9");
    expect(buildAspectRatioOutputName("My Song", "9:16", true)).toBe("My Song_9x16");
    expect(buildAspectRatioOutputName("My Song", "1:1", true)).toBe("My Song_1x1");
    expect(buildAspectRatioOutputName("", "9:16", true)).toBe("tayming-bai-video_9x16");

    expect(stripAspectRatioSuffix("My Song_16x9.mp4")).toBe("My Song");
    expect(stripAspectRatioSuffix("My Song_9x16")).toBe("My Song");
    expect(stripAspectRatioSuffix("My Song_1x1.MP4")).toBe("My Song");
    expect(stripAspectRatioSuffix("My Song")).toBe("My Song");

    expect(orderAspectRatios(["1:1", "16:9", "9:16", "16:9"])).toEqual(["16:9", "9:16", "1:1"]);
  });

  it("defaults multi-export selection to edited ratios only, falling back to active ratio when none edited", () => {
    let views = createInitialAspectViewsSnapshot();
    expect(getDefaultMultiExportRatios(views, "16:9")).toEqual(["16:9"]);
    expect(getDefaultMultiExportRatios(views, "9:16")).toEqual(["9:16"]);

    views = updateActiveAspectView(views, "16:9", (v) => ({
      ...v,
      style: { ...v.style, fontSizePx: 60 },
    }));
    expect(getDefaultMultiExportRatios(views, "9:16")).toEqual(["16:9"]);

    views = updateActiveAspectView(views, "9:16", (v) => ({
      ...v,
      style: { ...v.style, fontSizePx: 44 },
    }));
    expect(getDefaultMultiExportRatios(views, "1:1")).toEqual(["16:9", "9:16"]);
  });
});
