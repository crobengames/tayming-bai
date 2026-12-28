import { describe, expect, it } from "vitest";
import { buildWindowsExplorerRevealArgs } from "../nativeDialogs.js";

describe("nativeDialogs", () => {
  it("quotes only the file path (not /select,) for Windows Explorer reveal with spaces", () => {
    const args = buildWindowsExplorerRevealArgs(
      "D:\\Projects\\Antigravity Videos\\Tayming Bai\\exports\\Ikaw Gihapon 1st try.mp4",
      false
    );
    expect(args).toEqual([
      '/select,"D:\\Projects\\Antigravity Videos\\Tayming Bai\\exports\\Ikaw Gihapon 1st try.mp4"',
    ]);
  });

  it("normalizes forward slashes and handles directory fallback cleanly", () => {
    const args = buildWindowsExplorerRevealArgs("D:/Projects/Tayming Bai/exports", true);
    expect(args).toEqual(['"D:\\Projects\\Tayming Bai\\exports"']);
  });
});
