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
});
