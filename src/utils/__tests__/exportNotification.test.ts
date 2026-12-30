import { describe, expect, it } from "vitest";
import {
  buildExportToastSummary,
  shouldAutoDismissExportToast,
} from "../exportNotification";

describe("exportNotification helpers", () => {
  it("returns null when export state is idle", () => {
    expect(
      buildExportToastSummary({
        status: "idle",
        progress: 0,
        message: "",
      })
    ).toBeNull();
  });

  it("auto-dismisses only on manual cancel while keeping done and error sticky", () => {
    expect(shouldAutoDismissExportToast("cancelled")).toBe(true);
    expect(shouldAutoDismissExportToast("done")).toBe(false);
    expect(shouldAutoDismissExportToast("error")).toBe(false);
    expect(shouldAutoDismissExportToast("running")).toBe(false);
    expect(shouldAutoDismissExportToast("idle")).toBe(false);
  });

  it("summarizes single-video running, done, error, and cancelled states", () => {
    const running = buildExportToastSummary({
      status: "running",
      progress: 42.6,
      message: "Rendering video...",
      downloadName: "Ikaw Gihapon.mp4",
    });
    expect(running).not.toBeNull();
    expect(running!.title).toBe("Exporting MP4...");
    expect(running!.subtitle).toBe("Ikaw Gihapon.mp4 • Rendering video...");
    expect(running!.progress).toBe(43);
    expect(running!.isMulti).toBe(false);
    expect(running!.primaryRevealPath).toBeUndefined();

    const done = buildExportToastSummary({
      status: "done",
      progress: 100,
      message: "Export complete!",
      downloadName: "Ikaw Gihapon.mp4",
      savedPath: "D:\\Exports\\Ikaw Gihapon.mp4",
    });
    expect(done!.title).toBe("Export Complete");
    expect(done!.subtitle).toBe("Ikaw Gihapon.mp4");
    expect(done!.detailPath).toBe("D:\\Exports\\Ikaw Gihapon.mp4");
    expect(done!.primaryRevealPath).toBe("D:\\Exports\\Ikaw Gihapon.mp4");
    expect(done!.doneCount).toBe(1);

    const err = buildExportToastSummary({
      status: "error",
      progress: 18,
      message: "FFmpeg exited with code 1.",
      error: "Invalid argument",
    });
    expect(err!.title).toBe("Export Failed");
    expect(err!.errorText).toBe("Invalid argument");
    expect(err!.primaryRevealPath).toBeUndefined();

    const cancelled = buildExportToastSummary({
      status: "cancelled",
      progress: 30,
      message: "Export cancelled.",
    });
    expect(cancelled!.title).toBe("Export Cancelled");
    expect(cancelled!.subtitle).toBe("Export cancelled.");
  });

  it("summarizes multi-aspect-ratio batch running, done, and partial failures", () => {
    const batchRunning = buildExportToastSummary({
      status: "running",
      progress: 50,
      message: "Exporting 2/3 (9:16)...",
      items: [
        {
          aspectRatio: "16:9",
          status: "done",
          progress: 100,
          message: "Done",
          downloadName: "song_16x9.mp4",
          savedPath: "D:\\Exports\\song_16x9.mp4",
        },
        {
          aspectRatio: "9:16",
          status: "running",
          progress: 50,
          message: "Rendering...",
          downloadName: "song_9x16.mp4",
        },
        {
          aspectRatio: "1:1",
          status: "pending",
          progress: 0,
          message: "Queued...",
        },
      ],
    });
    expect(batchRunning!.isMulti).toBe(true);
    expect(batchRunning!.title).toBe("Exporting 2/3 (9:16)...");
    expect(batchRunning!.subtitle).toBe("song_9x16.mp4");
    expect(batchRunning!.doneCount).toBe(1);
    expect(batchRunning!.totalCount).toBe(3);

    const batchDone = buildExportToastSummary({
      status: "done",
      progress: 100,
      message: "Exported 2 of 2 videos!",
      items: [
        {
          aspectRatio: "16:9",
          status: "done",
          progress: 100,
          message: "Done",
          savedPath: "D:\\Exports\\song_16x9.mp4",
        },
        {
          aspectRatio: "9:16",
          status: "done",
          progress: 100,
          message: "Done",
          savedPath: "D:\\Exports\\song_9x16.mp4",
        },
      ],
    });
    expect(batchDone!.title).toBe("Batch Export Complete");
    expect(batchDone!.primaryRevealPath).toBe("D:\\Exports\\song_16x9.mp4");
    expect(batchDone!.doneCount).toBe(2);

    const partialError = buildExportToastSummary({
      status: "error",
      progress: 50,
      message: "Exported 1 of 2 videos (1 failed).",
      error: "Disk full",
      items: [
        {
          aspectRatio: "16:9",
          status: "done",
          progress: 100,
          message: "Done",
          savedPath: "D:\\Exports\\song_16x9.mp4",
        },
        {
          aspectRatio: "9:16",
          status: "error",
          progress: 0,
          message: "Failed",
          error: "Disk full",
        },
      ],
    });
    expect(partialError!.title).toBe("Batch Export Incomplete");
    expect(partialError!.primaryRevealPath).toBe("D:\\Exports\\song_16x9.mp4");
    expect(partialError!.errorText).toBe("Disk full");
  });
});
