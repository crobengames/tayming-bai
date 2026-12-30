import { describe, expect, it } from "vitest";
import {
  PREVIEW_PAN_EDGE_MARGIN_PX,
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  canPanAtZoom,
  clampPreviewPan,
  clampPreviewZoom,
  computeWheelZoomFactor,
  computeZoomAdjustedSnapThreshold,
  computeZoomAroundPoint,
  computeZoomedCanvasSize,
  formatPreviewZoomPct,
  stepPreviewZoom,
} from "../previewZoom.js";

describe("previewZoom", () => {
  it("clamps zoom values cleanly and snaps near-1.0 values to Fit", () => {
    expect(clampPreviewZoom(0.1)).toBe(PREVIEW_ZOOM_MIN);
    expect(clampPreviewZoom(10)).toBe(PREVIEW_ZOOM_MAX);
    expect(clampPreviewZoom(Number.NaN)).toBe(1);
    expect(clampPreviewZoom(-2)).toBe(1);
    expect(clampPreviewZoom(1.003)).toBe(1);
    expect(clampPreviewZoom(0.997)).toBe(1);
    expect(clampPreviewZoom(2.25)).toBe(2.25);
  });

  it("steps cleanly through zoom presets in both directions", () => {
    expect(stepPreviewZoom(1, 1)).toBe(1.5);
    expect(stepPreviewZoom(1.5, 1)).toBe(2);
    expect(stepPreviewZoom(2, 1)).toBe(3);
    expect(stepPreviewZoom(3, 1)).toBe(4);
    expect(stepPreviewZoom(4, 1)).toBe(4);

    expect(stepPreviewZoom(1, -1)).toBe(0.75);
    expect(stepPreviewZoom(0.75, -1)).toBe(0.5);
    expect(stepPreviewZoom(0.5, -1)).toBe(0.5);

    // Non-preset intermediate values jump to the next clear preset
    expect(stepPreviewZoom(1.2, 1)).toBe(1.5);
    expect(stepPreviewZoom(1.2, -1)).toBe(1);
    expect(stepPreviewZoom(1.01, 1)).toBe(1.5);
    expect(stepPreviewZoom(1.49, -1)).toBe(1);
  });

  it("only allows panning when zoomed above 100%", () => {
    expect(canPanAtZoom(0.5)).toBe(false);
    expect(canPanAtZoom(0.75)).toBe(false);
    expect(canPanAtZoom(1)).toBe(false);
    expect(canPanAtZoom(1.0005)).toBe(false);
    expect(canPanAtZoom(1.05)).toBe(true);
    expect(canPanAtZoom(2)).toBe(true);
  });

  it("auto-centers pan at <= 100% and clamps pan bounds when zoomed in", () => {
    // At 100% or zoomed out, pan always snaps to (0, 0)
    expect(
      clampPreviewPan({
        panX: 120,
        panY: -80,
        zoom: 1,
        stageWidth: 800,
        stageHeight: 450,
        viewportWidth: 840,
        viewportHeight: 500,
      })
    ).toEqual({ x: 0, y: 0 });

    expect(
      clampPreviewPan({
        panX: 50,
        panY: 50,
        zoom: 0.75,
        stageWidth: 800,
        stageHeight: 450,
        viewportWidth: 840,
        viewportHeight: 500,
      })
    ).toEqual({ x: 0, y: 0 });

    // At 200%, scaled stage is 1600x900 inside 800x450 viewport -> overflow half is 400x225 + margin
    const clamped = clampPreviewPan({
      panX: 999,
      panY: -999,
      zoom: 2,
      stageWidth: 800,
      stageHeight: 450,
      viewportWidth: 800,
      viewportHeight: 450,
    });
    expect(clamped).toEqual({
      x: 400 + PREVIEW_PAN_EDGE_MARGIN_PX,
      y: -(225 + PREVIEW_PAN_EDGE_MARGIN_PX),
    });

    // Vertical 9:16 stage at 150%: scaled width still fits horizontally, only vertical pans
    const verticalClamped = clampPreviewPan({
      panX: 150,
      panY: 200,
      zoom: 1.5,
      stageWidth: 270,
      stageHeight: 480,
      viewportWidth: 800,
      viewportHeight: 480,
    });
    expect(verticalClamped).toEqual({
      x: 0,
      y: 120 + PREVIEW_PAN_EDGE_MARGIN_PX,
    });
  });

  it("anchors the stage point under the pointer when zooming around a cursor", () => {
    // Pointer is +100px right, -50px up from viewport center; zooming 1x -> 2x
    const result = computeZoomAroundPoint({
      currentZoom: 1,
      nextZoom: 2,
      panX: 0,
      panY: 0,
      pointerOffsetX: 100,
      pointerOffsetY: -50,
      stageWidth: 800,
      stageHeight: 450,
      viewportWidth: 800,
      viewportHeight: 450,
    });
    expect(result.zoom).toBe(2);
    expect(result.panX).toBeCloseTo(-100, 5);
    expect(result.panY).toBeCloseTo(50, 5);

    // Zooming back to 100% re-centers automatically
    const backToFit = computeZoomAroundPoint({
      currentZoom: 2,
      nextZoom: 1,
      panX: result.panX,
      panY: result.panY,
      pointerOffsetX: 100,
      pointerOffsetY: -50,
      stageWidth: 800,
      stageHeight: 450,
      viewportWidth: 800,
      viewportHeight: 450,
    });
    expect(backToFit).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });

  it("computes smooth wheel zoom factors and handles line/page modes", () => {
    expect(computeWheelZoomFactor(0)).toBe(1);
    expect(computeWheelZoomFactor(-100, 0)).toBeGreaterThan(1);
    expect(computeWheelZoomFactor(100, 0)).toBeLessThan(1);
    // Clamps extreme deltas so a huge flick never explodes
    expect(computeWheelZoomFactor(-5000, 0)).toBeCloseTo(computeWheelZoomFactor(-180, 0), 6);
    expect(computeWheelZoomFactor(-3, 1)).toBeGreaterThan(1);
  });

  it("scales drag snap threshold inversely with zoom above 100%", () => {
    expect(computeZoomAdjustedSnapThreshold(0.025, 1)).toBeCloseTo(0.025, 6);
    expect(computeZoomAdjustedSnapThreshold(0.025, 0.5)).toBeCloseTo(0.025, 6);
    expect(computeZoomAdjustedSnapThreshold(0.025, 2)).toBeCloseTo(0.0125, 6);
    expect(computeZoomAdjustedSnapThreshold(0.025, 4)).toBeCloseTo(0.00625, 6);
  });

  it("scales zoomed canvas backing resolution within safe bounds", () => {
    expect(
      computeZoomedCanvasSize({
        cssWidth: 640,
        cssHeight: 360,
        devicePixelRatio: 1,
        zoom: 1,
        maxWidth: 2560,
        maxHeight: 2560,
      })
    ).toEqual({ width: 640, height: 360 });

    expect(
      computeZoomedCanvasSize({
        cssWidth: 640,
        cssHeight: 360,
        devicePixelRatio: 1,
        zoom: 3,
        maxWidth: 2560,
        maxHeight: 2560,
      })
    ).toEqual({ width: 1920, height: 1080 });

    // Respects max cap while preserving aspect ratio
    expect(
      computeZoomedCanvasSize({
        cssWidth: 1000,
        cssHeight: 562.5,
        devicePixelRatio: 2,
        zoom: 4,
        maxWidth: 2560,
        maxHeight: 2560,
      })
    ).toEqual({ width: 2560, height: 1440 });
  });

  it("formats zoom percentages cleanly", () => {
    expect(formatPreviewZoomPct(0.5)).toBe("50%");
    expect(formatPreviewZoomPct(1)).toBe("100%");
    expect(formatPreviewZoomPct(1.5)).toBe("150%");
    expect(formatPreviewZoomPct(4)).toBe("400%");
  });
});
