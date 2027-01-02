import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEBAR_LAYOUT,
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MAX,
  LEFT_SIDEBAR_MIN,
  RIGHT_SIDEBAR_DEFAULT,
  RIGHT_SIDEBAR_MAX,
  RIGHT_SIDEBAR_MIN,
  clampSidebarWidth,
  computeResponsiveSidebarCollapse,
} from "../useSidebarLayout";

describe("useSidebarLayout helpers", () => {
  it("clamps sidebar widths within configured min/max bounds", () => {
    expect(clampSidebarWidth(100, LEFT_SIDEBAR_MIN, LEFT_SIDEBAR_MAX, LEFT_SIDEBAR_DEFAULT)).toBe(
      LEFT_SIDEBAR_MIN
    );
    expect(clampSidebarWidth(999, LEFT_SIDEBAR_MIN, LEFT_SIDEBAR_MAX, LEFT_SIDEBAR_DEFAULT)).toBe(
      LEFT_SIDEBAR_MAX
    );
    expect(
      clampSidebarWidth(340.6, RIGHT_SIDEBAR_MIN, RIGHT_SIDEBAR_MAX, RIGHT_SIDEBAR_DEFAULT)
    ).toBe(341);
  });

  it("falls back cleanly on NaN or Infinity", () => {
    expect(clampSidebarWidth(Number.NaN, 260, 420, 296)).toBe(296);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY, 320, 480, 360)).toBe(360);
    expect(DEFAULT_SIDEBAR_LAYOUT).toEqual({
      leftOpen: true,
      rightOpen: true,
      leftWidth: LEFT_SIDEBAR_DEFAULT,
      rightWidth: RIGHT_SIDEBAR_DEFAULT,
    });
  });

  it("auto-collapses Left first (<1200px or tight center), then Right (<900px)", () => {
    // Wide desktop: both docked
    expect(
      computeResponsiveSidebarCollapse({
        windowWidth: 1280,
        leftWidth: LEFT_SIDEBAR_DEFAULT,
        rightWidth: RIGHT_SIDEBAR_DEFAULT,
        userLeftOpen: true,
        userRightOpen: true,
      })
    ).toEqual({ leftAutoCollapsed: false, rightAutoCollapsed: false });

    // Medium width (<1200px): Left collapses first, Right stays docked
    expect(
      computeResponsiveSidebarCollapse({
        windowWidth: 1080,
        leftWidth: LEFT_SIDEBAR_DEFAULT,
        rightWidth: RIGHT_SIDEBAR_DEFAULT,
        userLeftOpen: true,
        userRightOpen: true,
      })
    ).toEqual({ leftAutoCollapsed: true, rightAutoCollapsed: false });

    // Narrow width (<900px): both Left and Right collapse into overlay mode
    expect(
      computeResponsiveSidebarCollapse({
        windowWidth: 820,
        leftWidth: LEFT_SIDEBAR_DEFAULT,
        rightWidth: RIGHT_SIDEBAR_DEFAULT,
        userLeftOpen: true,
        userRightOpen: true,
      })
    ).toEqual({ leftAutoCollapsed: true, rightAutoCollapsed: true });

    // Custom wide sidebars at 1280px (420 + 480 = 900 -> center 380 < 540): Left auto-collapses
    expect(
      computeResponsiveSidebarCollapse({
        windowWidth: 1280,
        leftWidth: LEFT_SIDEBAR_MAX,
        rightWidth: RIGHT_SIDEBAR_MAX,
        userLeftOpen: true,
        userRightOpen: true,
      })
    ).toEqual({ leftAutoCollapsed: true, rightAutoCollapsed: false });
  });
});
