import { describe, expect, it } from "vitest";
import {
  formatUnsupportedDropError,
  getLowercaseExtension,
  hasDraggedFiles,
  isAcceptedDropFile,
  isVideoFile,
  pickDroppedFile,
  pickDroppedFiles,
} from "../fileDrop";

describe("fileDrop helpers", () => {
  it("extracts lowercase file extensions safely", () => {
    expect(getLowercaseExtension("Song.MP3")).toBe(".mp3");
    expect(getLowercaseExtension("my.track.LRC")).toBe(".lrc");
    expect(getLowercaseExtension(".env")).toBe("");
    expect(getLowercaseExtension("noextension")).toBe("");
    expect(getLowercaseExtension("trailingdot.")).toBe("");
  });

  it("detects file drags while ignoring internal text drags", () => {
    expect(hasDraggedFiles({ types: ["Files"] })).toBe(true);
    expect(hasDraggedFiles({ types: ["text/plain", "Files"] })).toBe(true);
    expect(hasDraggedFiles({ types: ["text/plain", "text/html"] })).toBe(false);
    expect(hasDraggedFiles({ types: [] })).toBe(false);
    expect(hasDraggedFiles(null)).toBe(false);
  });

  it("validates audio files by MIME and extension", () => {
    expect(isAcceptedDropFile({ name: "song.mp3", type: "audio/mpeg" }, "audio")).toBe(true);
    expect(isAcceptedDropFile({ name: "track.FLAC", type: "" }, "audio")).toBe(true);
    expect(isAcceptedDropFile({ name: "voice.m4a", type: "audio/x-m4a" }, "audio")).toBe(true);
    expect(isAcceptedDropFile({ name: "clip.webm", type: "video/webm" }, "audio")).toBe(true);
    expect(isAcceptedDropFile({ name: "cover.png", type: "image/png" }, "audio")).toBe(false);
    expect(isAcceptedDropFile({ name: "lyrics.srt", type: "text/plain" }, "audio")).toBe(false);
    expect(isAcceptedDropFile({ name: "video.mp4", type: "video/mp4" }, "audio")).toBe(false);
  });

  it("validates raster image files for background and logo while rejecting SVG and non-images", () => {
    for (const kind of ["background", "logo"] as const) {
      expect(isAcceptedDropFile({ name: "cover.png", type: "image/png" }, kind)).toBe(true);
      expect(isAcceptedDropFile({ name: "photo.JPG", type: "image/jpeg" }, kind)).toBe(true);
      expect(isAcceptedDropFile({ name: "logo.webp", type: "" }, kind)).toBe(true);
      expect(isAcceptedDropFile({ name: "art.avif", type: "image/avif" }, kind)).toBe(true);
      expect(isAcceptedDropFile({ name: "vector.svg", type: "image/svg+xml" }, kind)).toBe(false);
      expect(isAcceptedDropFile({ name: "vector.svg", type: "" }, kind)).toBe(false);
      expect(isAcceptedDropFile({ name: "song.mp3", type: "audio/mpeg" }, kind)).toBe(false);
      expect(isAcceptedDropFile({ name: "subs.srt", type: "" }, kind)).toBe(false);
    }
  });

  it("validates subtitle files strictly to .srt, .lrc, and .txt", () => {
    expect(isAcceptedDropFile({ name: "song.srt", type: "" }, "subtitle")).toBe(true);
    expect(isAcceptedDropFile({ name: "song.LRC", type: "text/plain" }, "subtitle")).toBe(true);
    expect(isAcceptedDropFile({ name: "subs.txt", type: "text/plain" }, "subtitle")).toBe(true);
    expect(isAcceptedDropFile({ name: "subs.srt", type: "application/x-subrip" }, "subtitle")).toBe(
      true
    );
    expect(isAcceptedDropFile({ name: "notes.md", type: "text/plain" }, "subtitle")).toBe(false);
    expect(isAcceptedDropFile({ name: "data.json", type: "application/json" }, "subtitle")).toBe(
      false
    );
    expect(isAcceptedDropFile({ name: "fake.srt", type: "image/png" }, "subtitle")).toBe(false);
  });

  it("picks the first matching file in multi-file drops and reports clear errors when none match", () => {
    expect(pickDroppedFile([], "audio")).toEqual({ status: "empty" });

    const mixed = [
      { name: "cover.png", type: "image/png" },
      { name: "song.wav", type: "audio/wav" },
      { name: "lyrics.srt", type: "" },
    ];
    expect(pickDroppedFile(mixed, "audio")).toEqual({
      status: "ok",
      file: mixed[1],
    });
    expect(pickDroppedFile(mixed, "background")).toEqual({
      status: "ok",
      file: mixed[0],
    });
    expect(pickDroppedFile(mixed, "subtitle")).toEqual({
      status: "ok",
      file: mixed[2],
    });

    const singleBad = pickDroppedFile([{ name: "doc.pdf", type: "application/pdf" }], "logo");
    expect(singleBad).toEqual({
      status: "invalid",
      rejectedFileName: "doc.pdf",
      error: formatUnsupportedDropError("logo", "doc.pdf", 1),
    });

    const multiBad = pickDroppedFile(
      [
        { name: "a.pdf", type: "application/pdf" },
        { name: "b.zip", type: "application/zip" },
      ],
      "subtitle"
    );
    expect(multiBad.status).toBe("invalid");
    if (multiBad.status === "invalid") {
      expect(multiBad.error).toContain("2 dropped files");
      expect(multiBad.error).toContain(".SRT, .LRC, or .TXT");
    }
  });

  it("blocks video files on background drops and supports multi-image filtering with warnings", () => {
    expect(isVideoFile({ name: "clip.mp4", type: "video/mp4" })).toBe(true);
    expect(isVideoFile({ name: "movie.MOV", type: "" })).toBe(true);
    expect(isVideoFile({ name: "photo.png", type: "image/png" })).toBe(false);
    expect(isAcceptedDropFile({ name: "clip.mp4", type: "video/mp4" }, "background")).toBe(false);
    expect(isAcceptedDropFile({ name: "movie.mkv", type: "" }, "background")).toBe(false);

    const videoOnly = pickDroppedFiles(
      [{ name: "intro.mp4", type: "video/mp4" }],
      "background"
    );
    expect(videoOnly.accepted).toHaveLength(0);
    expect(videoOnly.hasRejectedVideo).toBe(true);
    expect(videoOnly.error).toContain("Video files aren't supported");

    const mixed = pickDroppedFiles(
      [
        { name: "bg1.jpg", type: "image/jpeg" },
        { name: "bad.mp4", type: "video/mp4" },
        { name: "bg2.webp", type: "image/webp" },
      ],
      "background"
    );
    expect(mixed.accepted.map((f) => f.name)).toEqual(["bg1.jpg", "bg2.webp"]);
    expect(mixed.rejected.map((f) => f.name)).toEqual(["bad.mp4"]);
    expect(mixed.hasRejectedVideo).toBe(true);
    expect(mixed.error).toContain("Skipped 1");
  });
});
