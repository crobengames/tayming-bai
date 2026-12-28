import { describe, expect, it } from "vitest";
import {
  BG_OFFSET_MAX,
  BG_OFFSET_MIN,
  BG_SCALE_MAX,
  BG_SCALE_MIN,
  DEFAULT_BACKGROUND_CONFIG,
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  computeBackgroundImageRect,
  computeVignetteAlpha,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../types.js";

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
