export const PREVIEW_ZOOM_MIN = 0.5;
export const PREVIEW_ZOOM_MAX = 4;
export const PREVIEW_ZOOM_DEFAULT = 1;
export const PREVIEW_ZOOM_PRESETS = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const;

/** Zoom threshold above which panning is enabled (guards against float drift near 1.0). */
export const PREVIEW_ZOOM_PAN_EPSILON = 0.001;

/** Extra edge margin (CSS px) when zoomed in so stage borders remain comfortably visible. */
export const PREVIEW_PAN_EDGE_MARGIN_PX = 24;

export interface PreviewPanOffset {
  x: number;
  y: number;
}

export interface ClampPreviewPanParams {
  panX: number;
  panY: number;
  zoom: number;
  stageWidth: number;
  stageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  edgeMarginPx?: number;
}

export interface ZoomAroundPointParams {
  currentZoom: number;
  nextZoom: number;
  panX: number;
  panY: number;
  /** Pointer X offset from viewport center in CSS pixels. */
  pointerOffsetX: number;
  /** Pointer Y offset from viewport center in CSS pixels. */
  pointerOffsetY: number;
  stageWidth: number;
  stageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface ZoomTransformResult {
  zoom: number;
  panX: number;
  panY: number;
}

/**
 * Clamps a preview zoom multiplier to [PREVIEW_ZOOM_MIN, PREVIEW_ZOOM_MAX], snapping very
 * close values to 1.0 so wheel zooming lands cleanly on Fit (100%).
 */
export function clampPreviewZoom(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return PREVIEW_ZOOM_DEFAULT;
  const clamped = Math.max(PREVIEW_ZOOM_MIN, Math.min(PREVIEW_ZOOM_MAX, zoom));
  if (Math.abs(clamped - PREVIEW_ZOOM_DEFAULT) < 0.005) {
    return PREVIEW_ZOOM_DEFAULT;
  }
  return Number(clamped.toFixed(4));
}

/**
 * Returns true when the preview is zoomed in beyond 100% Fit and can be panned.
 */
export function canPanAtZoom(zoom: number): boolean {
  return Number.isFinite(zoom) && zoom > PREVIEW_ZOOM_DEFAULT + PREVIEW_ZOOM_PAN_EPSILON;
}

/**
 * Steps to the next zoom preset above or below `currentZoom`.
 */
export function stepPreviewZoom(currentZoom: number, direction: 1 | -1): number {
  const safeZoom = clampPreviewZoom(currentZoom);
  const tolerance = 0.015;

  if (direction > 0) {
    for (const preset of PREVIEW_ZOOM_PRESETS) {
      if (preset > safeZoom + tolerance) {
        return preset;
      }
    }
    return PREVIEW_ZOOM_MAX;
  }

  for (let i = PREVIEW_ZOOM_PRESETS.length - 1; i >= 0; i -= 1) {
    const preset = PREVIEW_ZOOM_PRESETS[i];
    if (preset < safeZoom - tolerance) {
      return preset;
    }
  }
  return PREVIEW_ZOOM_MIN;
}

/**
 * Converts a wheel / trackpad pinch event delta into a smooth multiplicative zoom factor.
 * Negative deltaY zooms in (> 1); positive deltaY zooms out (< 1).
 */
export function computeWheelZoomFactor(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  // Normalize DOM_DELTA_LINE (1) and DOM_DELTA_PAGE (2) to approximate CSS pixels
  const pxDelta =
    deltaMode === 1 ? deltaY * 28 : deltaMode === 2 ? deltaY * 240 : deltaY;
  // Cap per-event delta so high-velocity scroll wheels feel smooth and controlled
  const clampedDelta = Math.max(-180, Math.min(180, pxDelta));
  return Math.exp(-clampedDelta * 0.0025);
}

/**
 * Clamps pan offsets so the stage auto-centers at <= 100% zoom and can never be dragged
 * off-screen when zoomed in.
 */
export function clampPreviewPan({
  panX,
  panY,
  zoom,
  stageWidth,
  stageHeight,
  viewportWidth,
  viewportHeight,
  edgeMarginPx = PREVIEW_PAN_EDGE_MARGIN_PX,
}: ClampPreviewPanParams): PreviewPanOffset {
  const safeZoom = clampPreviewZoom(zoom);
  if (!canPanAtZoom(safeZoom)) {
    return { x: 0, y: 0 };
  }

  const safeStageW = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 0;
  const safeStageH = Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 0;
  const safeViewportW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  const safeViewportH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const margin = Math.max(0, Number.isFinite(edgeMarginPx) ? edgeMarginPx : 0);

  const scaledW = safeStageW * safeZoom;
  const scaledH = safeStageH * safeZoom;

  const maxPanX = scaledW > safeViewportW ? (scaledW - safeViewportW) / 2 + margin : 0;
  const maxPanY = scaledH > safeViewportH ? (scaledH - safeViewportH) / 2 + margin : 0;

  const safeX = Number.isFinite(panX) ? panX : 0;
  const safeY = Number.isFinite(panY) ? panY : 0;

  const clampedX = Math.max(-maxPanX, Math.min(maxPanX, safeX));
  const clampedY = Math.max(-maxPanY, Math.min(maxPanY, safeY));

  return {
    x: Object.is(clampedX, -0) ? 0 : clampedX,
    y: Object.is(clampedY, -0) ? 0 : clampedY,
  };
}

/**
 * Computes the next zoom and pan so the stage point beneath the pointer stays anchored
 * during wheel/pinch zooming, then clamps pan to valid viewport bounds.
 */
export function computeZoomAroundPoint({
  currentZoom,
  nextZoom,
  panX,
  panY,
  pointerOffsetX,
  pointerOffsetY,
  stageWidth,
  stageHeight,
  viewportWidth,
  viewportHeight,
}: ZoomAroundPointParams): ZoomTransformResult {
  const safeCurrent = clampPreviewZoom(currentZoom);
  const safeNext = clampPreviewZoom(nextZoom);

  if (safeNext === safeCurrent) {
    const clamped = clampPreviewPan({
      panX,
      panY,
      zoom: safeNext,
      stageWidth,
      stageHeight,
      viewportWidth,
      viewportHeight,
    });
    return { zoom: safeNext, panX: clamped.x, panY: clamped.y };
  }

  const ratio = safeNext / safeCurrent;
  const rawPanX = pointerOffsetX - ratio * (pointerOffsetX - panX);
  const rawPanY = pointerOffsetY - ratio * (pointerOffsetY - panY);

  const clamped = clampPreviewPan({
    panX: rawPanX,
    panY: rawPanY,
    zoom: safeNext,
    stageWidth,
    stageHeight,
    viewportWidth,
    viewportHeight,
  });

  return {
    zoom: safeNext,
    panX: clamped.x,
    panY: clamped.y,
  };
}

/**
 * Scales normalized drag snap thresholds inversely with zoom (> 100%) so snapping keeps
 * a consistent screen-pixel feel for fine micro-positioning when zoomed in.
 */
export function computeZoomAdjustedSnapThreshold(baseThreshold: number, zoom: number): number {
  const safeBase = Number.isFinite(baseThreshold) && baseThreshold > 0 ? baseThreshold : 0;
  const safeZoom = clampPreviewZoom(zoom);
  return safeBase / Math.max(1, safeZoom);
}

/**
 * Computes an effective canvas backing DPR that scales with preview zoom while respecting
 * a safe maximum backing pixel dimension.
 */
export function computeZoomedCanvasSize(params: {
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
  zoom: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth: number;
  maxHeight: number;
  maxEffectiveDpr?: number;
}): { width: number; height: number } {
  const {
    cssWidth,
    cssHeight,
    devicePixelRatio,
    zoom,
    minWidth = 64,
    minHeight = 64,
    maxWidth,
    maxHeight,
    maxEffectiveDpr = 4,
  } = params;

  const baseDpr = Math.min(2, Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1));
  const zoomBoost = Math.max(1, clampPreviewZoom(zoom));
  const effectiveDpr = Math.min(maxEffectiveDpr, baseDpr * zoomBoost);

  let w = Math.max(minWidth, Math.round(cssWidth * effectiveDpr));
  let h = Math.max(minHeight, Math.round(cssHeight * effectiveDpr));

  if (w > maxWidth || h > maxHeight) {
    const downscale = Math.min(maxWidth / w, maxHeight / h);
    w = Math.max(minWidth, Math.round(w * downscale));
    h = Math.max(minHeight, Math.round(h * downscale));
  }

  return { width: w, height: h };
}

export function formatPreviewZoomPct(zoom: number): string {
  return `${Math.round(clampPreviewZoom(zoom) * 100)}%`;
}
