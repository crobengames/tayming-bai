import type { AspectRatio, DisplayMode } from "./types.js";
import { clampNumber } from "./colorUtils.js";
import {
  ACTIVE_LINE_HEIGHT_MULT,
  INACTIVE_LINE_HEIGHT_MULT,
  SLOT_GAP_MULT,
} from "./lyricLayout.js";
import { VIDEOKE_LANE_GAP_MULT, VIDEOKE_LINE_HEIGHT_MULT } from "./karaoke.js";

/** Vertical (9:16) safe-area boundaries clearing Reels / TikTok / Shorts top & bottom UI chrome. */
export const VERTICAL_SAFE_TOP = 0.15;
export const VERTICAL_SAFE_BOTTOM = 0.75;
const VERTICAL_SAFE_PAD = 0.005;

export interface AspectRatioMetrics {
  numericAspect: number;
  cssAspectRatio: string;
  refWidth: number;
  refHeight: number;
  isVertical: boolean;
}

export function getAspectRatioMetrics(aspectRatio: AspectRatio): AspectRatioMetrics {
  if (aspectRatio === "9:16") {
    return {
      numericAspect: 9 / 16,
      cssAspectRatio: "9 / 16",
      refWidth: 1080,
      refHeight: 1920,
      isVertical: true,
    };
  }
  if (aspectRatio === "1:1") {
    return {
      numericAspect: 1,
      cssAspectRatio: "1 / 1",
      refWidth: 1080,
      refHeight: 1080,
      isVertical: false,
    };
  }
  return {
    numericAspect: 16 / 9,
    cssAspectRatio: "16 / 9",
    refWidth: 1920,
    refHeight: 1080,
    isVertical: false,
  };
}

export interface PositionPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  isSafeArea?: boolean;
  title?: string;
}

export interface LogoCornerPreset extends PositionPreset {
  id:
    | "top-left"
    | "top-right"
    | "center"
    | "bottom-left"
    | "bottom-right"
    | "safe-top-left"
    | "safe-top"
    | "safe-top-right"
    | "safe-bottom-left"
    | "safe-bottom"
    | "safe-bottom-right";
}

/**
 * Computes scale- and aspect-ratio-aware corner presets for the logo overlay so the logo's
 * outer edge sits cleanly inside each corner with a uniform ~0.89% short-edge (~10px at 1080p) margin.
 * In 9:16 vertical mode, also appends Safe Top and Safe Bot presets centered horizontally inside
 * [VERTICAL_SAFE_TOP, VERTICAL_SAFE_BOTTOM].
 */
export function computeLogoCornerPresets(params: {
  widthPct: number;
  aspectRatio: AspectRatio;
  logoWidth?: number;
  logoHeight?: number;
}): LogoCornerPreset[] {
  const widthPct = clampNumber(params.widthPct, 0.04, 0.5, 0.12);
  const { numericAspect: videoAspect, isVertical } = getAspectRatioMetrics(params.aspectRatio);
  const logoAspect =
    params.logoWidth && params.logoHeight && params.logoWidth > 0 && params.logoHeight > 0
      ? params.logoHeight / params.logoWidth
      : 1;

  // Uniform physical edge margin (~9.6px on 1080p regardless of aspect ratio)
  const shortEdgeMargin = 0.005 * (16 / 9);
  const marginX = videoAspect < 1 ? shortEdgeMargin : shortEdgeMargin / videoAspect;
  const marginY = videoAspect < 1 ? shortEdgeMargin * videoAspect : shortEdgeMargin;

  const halfW = widthPct / 2;
  const halfH = (widthPct * videoAspect * logoAspect) / 2;

  const xLeft = Number(Math.min(0.5, Math.max(0, halfW + marginX)).toFixed(4));
  const xRight = Number((1 - xLeft).toFixed(4));
  const yTop = Number(Math.min(0.5, Math.max(0, halfH + marginY)).toFixed(4));
  const yBottom = Number((1 - yTop).toFixed(4));

  const presets: LogoCornerPreset[] = [
    { id: "top-left", label: "Top L", x: xLeft, y: yTop },
    { id: "top-right", label: "Top R", x: xRight, y: yTop },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom-left", label: "Bot L", x: xLeft, y: yBottom },
    { id: "bottom-right", label: "Bot R", x: xRight, y: yBottom },
  ];

  if (isVertical) {
    const safeTopY = Number(
      Math.min(0.5, Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + halfH + marginY)).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(0.5, Math.min(VERTICAL_SAFE_BOTTOM, VERTICAL_SAFE_BOTTOM - halfH - marginY)).toFixed(4)
    );
    presets.push(
      {
        id: "safe-top-left",
        label: "Safe Top L",
        x: xLeft,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Top Left — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-top-right",
        label: "Safe Top R",
        x: xRight,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Top Right — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom-left",
        label: "Safe Bot L",
        x: xLeft,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Bottom Left — clears 9:16 bottom UI (25%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      },
      {
        id: "safe-bottom-right",
        label: "Safe Bot R",
        x: xRight,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Bottom Right — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

/**
 * Computes position presets for the Audio Visualizer.
 * In 9:16, appends element-height-aware Safe Top and Safe Bot centered presets.
 */
export function computeVisualizerPositionPresets(params: {
  aspectRatio: AspectRatio;
  heightPct: number;
}): PositionPreset[] {
  const presets: PositionPreset[] = [
    { id: "top", label: "Top", x: 0.5, y: 0.14 },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom", label: "Bottom", x: 0.5, y: 0.88 },
  ];

  if (params.aspectRatio === "9:16") {
    const halfH = clampNumber(params.heightPct, 0.04, 0.85, 0.12) / 2;
    const safeTopY = Number(
      Math.min(0.5, Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + halfH + VERTICAL_SAFE_PAD)).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(
        0.5,
        Math.min(VERTICAL_SAFE_BOTTOM, VERTICAL_SAFE_BOTTOM - halfH - VERTICAL_SAFE_PAD)
      ).toFixed(4)
    );
    presets.push(
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

/**
 * Computes position presets for the Lyrics block.
 * In 9:16, appends Safe Top and Safe Bot centered presets sized to keep the full active +
 * context block (accounting for displayMode, fontSizePx, and 2-line wrapping) strictly inside
 * [VERTICAL_SAFE_TOP, VERTICAL_SAFE_BOTTOM].
 */
export function computeLyricsPositionPresets(params: {
  aspectRatio: AspectRatio;
  displayMode: DisplayMode;
  fontSizePx: number;
  activeLines?: number;
  contextLines?: number;
}): PositionPreset[] {
  const presets: PositionPreset[] = [
    { id: "top", label: "Top", x: 0.5, y: 0.18 },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom", label: "Bottom", x: 0.5, y: 0.8 },
  ];

  if (params.aspectRatio === "9:16") {
    const refHeight = 1920;
    const fontPx = clampNumber(params.fontSizePx, 20, 120, 52);
    const activeLines = Math.max(1, params.activeLines ?? 2);
    const contextLines = Math.max(1, params.contextLines ?? 2);

    const activeHalfPx = (activeLines * ACTIVE_LINE_HEIGHT_MULT * fontPx) / 2;
    const contextExtraPx =
      SLOT_GAP_MULT * fontPx + contextLines * INACTIVE_LINE_HEIGHT_MULT * fontPx;
    const videokeHalfPx =
      activeLines * VIDEOKE_LINE_HEIGHT_MULT * fontPx + (VIDEOKE_LANE_GAP_MULT * fontPx) / 2;

    const topExtentPx =
      params.displayMode === "videoke-2line"
        ? videokeHalfPx
        : params.displayMode === "three-line"
          ? activeHalfPx + contextExtraPx
          : activeHalfPx;
    const bottomExtentPx =
      params.displayMode === "videoke-2line"
        ? videokeHalfPx
        : params.displayMode === "single"
          ? activeHalfPx
          : activeHalfPx + contextExtraPx;

    const safeTopY = Number(
      Math.min(
        0.5,
        Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + topExtentPx / refHeight + VERTICAL_SAFE_PAD)
      ).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(
        0.5,
        Math.min(
          VERTICAL_SAFE_BOTTOM,
          VERTICAL_SAFE_BOTTOM - bottomExtentPx / refHeight - VERTICAL_SAFE_PAD
        )
      ).toFixed(4)
    );

    presets.push(
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}

/**
 * Computes position presets for the Title Card block.
 * In 9:16, appends Safe Top and Safe Bot centered presets sized to keep the full title +
 * subtext block strictly inside [VERTICAL_SAFE_TOP, VERTICAL_SAFE_BOTTOM].
 */
export function computeTitleCardPositionPresets(params: {
  aspectRatio: AspectRatio;
  titleFontSizePx: number;
  subtextFontSizePx: number;
  subtextGapPx: number;
  hasSubtext?: boolean;
  extraSubtextHeightPx?: number;
}): PositionPreset[] {
  const presets: PositionPreset[] = [
    { id: "top", label: "Top", x: 0.5, y: 0.16 },
    { id: "center", label: "Center", x: 0.5, y: 0.5 },
    { id: "bottom", label: "Bottom", x: 0.5, y: 0.82 },
  ];

  if (params.aspectRatio === "9:16") {
    const refHeight = 1920;
    const titleFontPx = clampNumber(params.titleFontSizePx, 20, 200, 64);
    const subFontPx = clampNumber(params.subtextFontSizePx, 14, 200, 34);
    const gapPx = clampNumber(params.subtextGapPx, -32, 96, 14);
    const includeSub = params.hasSubtext !== false;

    const totalPx =
      titleFontPx * ACTIVE_LINE_HEIGHT_MULT * 1.4 +
      (includeSub ? Math.max(0, gapPx) + subFontPx * ACTIVE_LINE_HEIGHT_MULT : 0) +
      Math.max(0, params.extraSubtextHeightPx ?? 0);
    const halfPx = totalPx / 2;

    const safeTopY = Number(
      Math.min(
        0.5,
        Math.max(VERTICAL_SAFE_TOP, VERTICAL_SAFE_TOP + halfPx / refHeight + VERTICAL_SAFE_PAD)
      ).toFixed(4)
    );
    const safeBotY = Number(
      Math.max(
        0.5,
        Math.min(
          VERTICAL_SAFE_BOTTOM,
          VERTICAL_SAFE_BOTTOM - halfPx / refHeight - VERTICAL_SAFE_PAD
        )
      ).toFixed(4)
    );

    presets.push(
      {
        id: "safe-top",
        label: "Safe Top",
        x: 0.5,
        y: safeTopY,
        isSafeArea: true,
        title: "Safe Center Top — clears 9:16 top UI (15%)",
      },
      {
        id: "safe-bottom",
        label: "Safe Bot",
        x: 0.5,
        y: safeBotY,
        isSafeArea: true,
        title: "Safe Center Bottom — clears 9:16 bottom UI (25%)",
      }
    );
  }

  return presets;
}
