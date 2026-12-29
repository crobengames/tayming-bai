import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  normalizeExportConfig,
  normalizeLyricsStyleConfig,
  normalizeVisualizerConfig,
} from "../types.js";
import {
  BG_OFFSET_MAX,
  BG_OFFSET_MIN,
  BG_ROTATION_MAX,
  BG_ROTATION_MIN,
  BG_SCALE_MAX,
  BG_SCALE_MIN,
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  computeBackgroundImageRect,
  computeRotatedBackdropSize,
  computeVignetteAlpha,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
  stepBackgroundRotation,
} from "../backgroundConfig.js";
import {
  VERTICAL_SAFE_BOTTOM,
  VERTICAL_SAFE_TOP,
  computeLogoCornerPresets,
  computeLyricsPositionPresets,
  computeVisualizerPositionPresets,
  getAspectRatioMetrics,
} from "../positionPresets.js";

describe("normalizeBackgroundConfig", () => {
  it("migrates legacy dimOpacity > 0 to overlayMode='dim' with #000000 default color", () => {
    const migrated = normalizeBackgroundConfig({
      mode: "image",
      color: "#112233",
      fit: "cover",
      dimOpacity: 0.45,
    });
    expect(migrated.overlayMode).toBe("dim");
    expect(migrated.overlayOpacity).toBe(0.45);
    expect(migrated.overlayColor).toBe("#000000");
    expect(migrated.dimOpacity).toBe(0.45);
    expect(migrated.effect).toBe("original");
    expect(migrated.scale).toBe(1);
    expect(migrated.offsetX).toBe(0);
    expect(migrated.offsetY).toBe(0);
    expect(migrated.rotation).toBe(0);
    expect(migrated.imageVisible).toBe(true);
    expect(normalizeBackgroundConfig({ mode: "image", imageVisible: false }).imageVisible).toBe(
      false
    );
    expect(normalizeLyricsStyleConfig().enabled).toBe(true);
    expect(normalizeLyricsStyleConfig({ enabled: false }).enabled).toBe(false);

    // Clones default gradient arrays (no shared mutation) and clamps numeric bounds
    const normStyle = normalizeLyricsStyleConfig({ fontSizePx: 999, outlineWidth: -5 });
    expect(normStyle.fontSizePx).toBe(200);
    expect(normStyle.outlineWidth).toBe(0);
    expect(normStyle.textGradientColors).not.toBe(DEFAULT_LYRICS_STYLE.textGradientColors);

    const normViz = normalizeVisualizerConfig({ opacity: 5, heightPct: 0.001 });
    expect(normViz.opacity).toBe(1);
    expect(normViz.heightPct).toBe(0.04);
    expect(normViz.gradientColors).not.toBe(DEFAULT_VISUALIZER_CONFIG.gradientColors);
  });

  it("clamps scale, offsets, mosaic, tile, posterize, and normalizes hex colors", () => {
    const normalized = normalizeBackgroundConfig({
      ...DEFAULT_BACKGROUND_CONFIG,
      mode: "image",
      color: "#ABC",
      overlayMode: "vignette",
      overlayColor: "invalid",
      overlayOpacity: 2.0,
      scale: 99,
      offsetX: -5,
      offsetY: 5,
      mosaicSize: 999,
      tileCount: 1,
      posterizeLevels: 99,
    });
    expect(normalized.color).toBe("#aabbcc");
    expect(normalized.overlayColor).toBe("#000000");
    expect(normalized.overlayOpacity).toBe(0.9);
    expect(normalized.dimOpacity).toBe(0);
    expect(normalized.scale).toBe(BG_SCALE_MAX);
    expect(normalized.offsetX).toBe(BG_OFFSET_MIN);
    expect(normalized.offsetY).toBe(BG_OFFSET_MAX);
    expect(normalized.mosaicSize).toBe(64);
    expect(normalized.tileCount).toBe(2);
    expect(normalized.posterizeLevels).toBe(12);

    const smallScale = normalizeBackgroundConfig({ scale: 0.01 });
    expect(smallScale.scale).toBe(BG_SCALE_MIN);

    expect(normalizeBackgroundConfig({ rotation: 450 }).rotation).toBe(BG_ROTATION_MAX);
    expect(normalizeBackgroundConfig({ rotation: -450 }).rotation).toBe(BG_ROTATION_MIN);
  });
});

describe("background rotation helpers", () => {
  it("steps rotation in 90-degree increments and wraps cleanly inside [-180, 180]", () => {
    expect(stepBackgroundRotation(0, 90)).toBe(90);
    expect(stepBackgroundRotation(90, 90)).toBe(180);
    expect(stepBackgroundRotation(180, 90)).toBe(-90);
    expect(stepBackgroundRotation(0, -90)).toBe(-90);
    expect(stepBackgroundRotation(-90, -90)).toBe(-180);
    expect(stepBackgroundRotation(-180, -90)).toBe(90);
    expect(stepBackgroundRotation(135, 90)).toBe(-135);
  });

  it("sizes rotated Blur Fill backdrop to fully cover canvas corners at 0, 45, and 90 degrees", () => {
    // 1920x1080 landscape photo rotated 90 deg on a 1080x1920 vertical canvas matches 1:1 with overscan
    const rot90 = computeRotatedBackdropSize({
      canvasW: 1080,
      canvasH: 1920,
      imageW: 1920,
      imageH: 1080,
      rotationDeg: 90,
      overscan: 1,
    });
    expect(rot90).toEqual({ drawW: 1920, drawH: 1080 });

    // At 45 deg, diagonal bounding box requires larger draw dimensions than at 0 deg on a square image
    const rot0Sq = computeRotatedBackdropSize({
      canvasW: 1080,
      canvasH: 1080,
      imageW: 1000,
      imageH: 1000,
      rotationDeg: 0,
      overscan: 1,
    });
    const rot45Sq = computeRotatedBackdropSize({
      canvasW: 1080,
      canvasH: 1080,
      imageW: 1000,
      imageH: 1000,
      rotationDeg: 45,
      overscan: 1,
    });
    expect(rot45Sq.drawW).toBeGreaterThan(rot0Sq.drawW * 1.35);
  });
});

describe("normalizeLogoConfig", () => {
  it("allows negative and overflow coordinates within [-0.5, 1.5] for padded logos", () => {
    const neg = normalizeLogoConfig({ enabled: true, x: -0.25, y: 1.35 });
    expect(neg.x).toBe(-0.25);
    expect(neg.y).toBe(1.35);

    const clamped = normalizeLogoConfig({ enabled: true, x: -3, y: 4 });
    expect(clamped.x).toBe(LOGO_POS_MIN);
    expect(clamped.y).toBe(LOGO_POS_MAX);
  });
});

describe("computeBackgroundImageRect", () => {
  it("computes cover and contain rects accurately with scale and offset", () => {
    // 1000x1000 square image in 1920x1080 landscape canvas
    const cover = computeBackgroundImageRect({
      canvasW: 1920,
      canvasH: 1080,
      imageW: 1000,
      imageH: 1000,
      fit: "cover",
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(cover).toEqual({ drawW: 1920, drawH: 1920, drawX: 0, drawY: -420 });

    const containZoomed = computeBackgroundImageRect({
      canvasW: 1920,
      canvasH: 1080,
      imageW: 1000,
      imageH: 1000,
      fit: "contain",
      scale: 0.5,
      offsetX: -0.25,
      offsetY: 0.25,
    });
    expect(containZoomed.drawW).toBe(540);
    expect(containZoomed.drawH).toBe(540);
    expect(containZoomed.drawX).toBe(Math.round((1920 - 540) / 2 - 480));
    expect(containZoomed.drawY).toBe(Math.round((1080 - 540) / 2 + 270));
  });
});

describe("computeVignetteAlpha", () => {
  it("keeps the center transparent and ramps smoothly to strength at the corners", () => {
    expect(computeVignetteAlpha(0, 0.55, 0.7)).toBe(0);
    expect(computeVignetteAlpha(1, 0.55, 0.7)).toBeGreaterThan(0.65);
    expect(computeVignetteAlpha(1, 0.55, 0.7)).toBeLessThanOrEqual(0.7);
    expect(computeVignetteAlpha(0.6, 0.9, 0.8)).toBeGreaterThan(
      computeVignetteAlpha(0.6, 0.2, 0.8)
    );
  });
});

describe("computeLogoCornerPresets", () => {
  it("matches exact corner percentages for a 9% square logo on 16:9 (5%/95% X, 9%/91% Y)", () => {
    const presets = computeLogoCornerPresets({
      widthPct: 0.09,
      aspectRatio: "16:9",
      logoWidth: 500,
      logoHeight: 500,
    });
    const byId = Object.fromEntries(presets.map((p) => [p.id, p]));
    expect(Math.round(byId["top-left"].x * 100)).toBe(5);
    expect(Math.round(byId["top-left"].y * 100)).toBe(9);
    expect(Math.round(byId["top-right"].x * 100)).toBe(95);
    expect(Math.round(byId["top-right"].y * 100)).toBe(9);
    expect(Math.round(byId["bottom-left"].x * 100)).toBe(5);
    expect(Math.round(byId["bottom-left"].y * 100)).toBe(91);
    expect(Math.round(byId["bottom-right"].x * 100)).toBe(95);
    expect(Math.round(byId["bottom-right"].y * 100)).toBe(91);
    expect(byId.center).toMatchObject({ x: 0.5, y: 0.5 });
  });

  it("adapts corner presets to non-square logos and 9:16 vertical aspect ratio", () => {
    const wide = computeLogoCornerPresets({
      widthPct: 0.09,
      aspectRatio: "16:9",
      logoWidth: 800,
      logoHeight: 400, // 2:1 landscape logo -> half the vertical height
    });
    const wideTopL = wide.find((p) => p.id === "top-left")!;
    expect(Math.round(wideTopL.x * 100)).toBe(5);
    expect(Math.round(wideTopL.y * 100)).toBe(5);

    const vertical = computeLogoCornerPresets({
      widthPct: 0.12,
      aspectRatio: "9:16",
      logoWidth: 500,
      logoHeight: 500,
    });
    const vertTopL = vertical.find((p) => p.id === "top-left")!;
    const vertBotR = vertical.find((p) => p.id === "bottom-right")!;
    expect(vertTopL.y).toBeLessThan(vertTopL.x); // taller frame means smaller vertical %
    expect(vertBotR.x).toBeCloseTo(1 - vertTopL.x, 4);
    expect(vertBotR.y).toBeCloseTo(1 - vertTopL.y, 4);
  });

  it("adds centered 9:16 Safe Top & Safe Bot presets for Logo, Visualizer, and Lyrics inside [0.15, 0.75]", () => {
    // 16:9 has no safe-area presets
    const logo169 = computeLogoCornerPresets({ widthPct: 0.12, aspectRatio: "16:9" });
    expect(logo169.some((p) => p.isSafeArea)).toBe(false);
    expect(
      computeVisualizerPositionPresets({ aspectRatio: "16:9", heightPct: 0.12 }).some((p) => p.isSafeArea)
    ).toBe(false);
    expect(
      computeLyricsPositionPresets({
        aspectRatio: "16:9",
        displayMode: "three-line",
        fontSizePx: 52,
      }).some((p) => p.isSafeArea)
    ).toBe(false);

    // 9:16 Logo safe presets include all 6 anchors (Top L/C/R + Bot L/C/R) within [0.15, 0.75]
    const logo916 = computeLogoCornerPresets({
      widthPct: 0.16,
      aspectRatio: "9:16",
      logoWidth: 500,
      logoHeight: 500,
    });
    const byId = Object.fromEntries(logo916.map((p) => [p.id, p]));
    const logoHalfH = (0.16 * (9 / 16)) / 2;
    expect(logo916.filter((p) => p.isSafeArea)).toHaveLength(6);
    expect(byId["safe-top-left"].x).toBe(byId["top-left"].x);
    expect(byId["safe-top-right"].x).toBe(byId["top-right"].x);
    expect(byId["safe-bottom-left"].x).toBe(byId["bottom-left"].x);
    expect(byId["safe-bottom-right"].x).toBe(byId["bottom-right"].x);
    expect(byId["safe-top"].x).toBe(0.5);
    expect(byId["safe-bottom"].x).toBe(0.5);
    expect(byId["safe-top-left"].y).toBe(byId["safe-top"].y);
    expect(byId["safe-top-right"].y).toBe(byId["safe-top"].y);
    expect(byId["safe-bottom-left"].y).toBe(byId["safe-bottom"].y);
    expect(byId["safe-bottom-right"].y).toBe(byId["safe-bottom"].y);
    expect(byId["safe-top"].y - logoHalfH).toBeGreaterThanOrEqual(VERTICAL_SAFE_TOP);
    expect(byId["safe-bottom"].y + logoHalfH).toBeLessThanOrEqual(VERTICAL_SAFE_BOTTOM);

    // 9:16 Visualizer safe presets keep visualizer outer edges strictly within [0.15, 0.75]
    const viz916 = computeVisualizerPositionPresets({ aspectRatio: "9:16", heightPct: 0.14 });
    const vizSafeTop = viz916.find((p) => p.id === "safe-top")!;
    const vizSafeBot = viz916.find((p) => p.id === "safe-bottom")!;
    expect(vizSafeTop.x).toBe(0.5);
    expect(vizSafeBot.x).toBe(0.5);
    expect(vizSafeTop.y - 0.07).toBeGreaterThanOrEqual(VERTICAL_SAFE_TOP);
    expect(vizSafeBot.y + 0.07).toBeLessThanOrEqual(VERTICAL_SAFE_BOTTOM);

    // 9:16 Lyrics safe presets adapt to displayMode (three-line needs more inset than single)
    const lyricsSingle = computeLyricsPositionPresets({
      aspectRatio: "9:16",
      displayMode: "single",
      fontSizePx: 52,
    });
    const lyricsThree = computeLyricsPositionPresets({
      aspectRatio: "9:16",
      displayMode: "three-line",
      fontSizePx: 52,
    });
    const singleTop = lyricsSingle.find((p) => p.id === "safe-top")!;
    const threeTop = lyricsThree.find((p) => p.id === "safe-top")!;
    const singleBot = lyricsSingle.find((p) => p.id === "safe-bottom")!;
    const threeBot = lyricsThree.find((p) => p.id === "safe-bottom")!;
    expect(threeTop.x).toBe(0.5);
    expect(threeTop.y).toBeGreaterThan(singleTop.y);
    expect(threeBot.y).toBeLessThan(singleBot.y);
    expect(singleTop.y).toBeGreaterThan(VERTICAL_SAFE_TOP);
    expect(singleBot.y).toBeLessThan(VERTICAL_SAFE_BOTTOM);
  });

  it("computes symmetric 1:1 square metrics and corner presets without 9:16 safe-area presets", () => {
    expect(getAspectRatioMetrics("1:1")).toEqual({
      numericAspect: 1,
      cssAspectRatio: "1 / 1",
      refWidth: 1080,
      refHeight: 1080,
      isVertical: false,
    });
    expect(normalizeExportConfig({ aspectRatio: "1:1" }).aspectRatio).toBe("1:1");

    const logoSquare = computeLogoCornerPresets({
      widthPct: 0.12,
      aspectRatio: "1:1",
      logoWidth: 500,
      logoHeight: 500,
    });
    expect(logoSquare.some((p) => p.isSafeArea)).toBe(false);
    const byId = Object.fromEntries(logoSquare.map((p) => [p.id, p]));
    expect(byId["top-left"].x).toBeCloseTo(byId["top-left"].y, 4);
    expect(byId["bottom-right"].x).toBeCloseTo(1 - byId["top-left"].x, 4);
    expect(byId["bottom-right"].y).toBeCloseTo(1 - byId["top-left"].y, 4);
    expect(
      computeVisualizerPositionPresets({ aspectRatio: "1:1", heightPct: 0.12 }).some(
        (p) => p.isSafeArea
      )
    ).toBe(false);
    expect(
      computeLyricsPositionPresets({
        aspectRatio: "1:1",
        displayMode: "three-line",
        fontSizePx: 52,
      }).some((p) => p.isSafeArea)
    ).toBe(false);
  });
});
