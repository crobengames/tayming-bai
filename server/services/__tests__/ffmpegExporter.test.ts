import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
} from "../../../src/shared/types.js";
import { buildFfmpegArgs } from "../ffmpegExporter.js";

describe("buildFfmpegArgs", () => {
  it("builds black solid background with NO logo filter when logo is disabled", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 120,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("color=c=0x000000:s=1920x1080:r=30:d=120.000");
    expect(res.filterComplex).not.toContain("[logo]");
    expect(res.filterComplex).not.toContain("drawbox");
    expect(res.filterComplex).toContain("[bg]ass=subtitles.ass[vout]");
    expect(res.args).toContain("0:a:0"); // Explicitly maps audio, ignoring embedded mjpeg cover art
  });

  it("includes image blur-fill, dim overlay, and logo overlay when all provided", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      logoImagePath: "logo.webp",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 60,
      background: {
        mode: "image",
        color: "#000000",
        fit: "blur-fill",
        dimOpacity: 0.4,
      },
      logo: {
        enabled: true,
        x: 0.85,
        y: 0.15,
        widthPct: 0.12,
        opacity: 0.9,
      },
      exportConfig: {
        resolution: "720p",
        aspectRatio: "9:16",
        fps: 30,
        offsetMs: 0,
        outputName: "reel",
      },
    });
    expect(res.filterComplex).toContain("scale=720:1280");
    expect(res.filterComplex).toContain("gblur=sigma=28");
    expect(res.filterComplex).toContain("drawbox=x=0:y=0:w=iw:h=ih:color=black@0.400:t=fill");
    expect(res.filterComplex).toContain("[logo]overlay=x=W*0.8500-w/2:y=H*0.1500-h/2");
    expect(res.filterComplex).toContain("[withlogo]ass=subtitles.ass[vout]");
  });

  it("supports image contain mode with fallback pad color", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.png",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        mode: "image",
        color: "#3771C8",
        fit: "contain",
        dimOpacity: 0,
      },
      logo: DEFAULT_LOGO_CONFIG,
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("force_original_aspect_ratio=decrease");
    expect(res.filterComplex).toContain("color=0x3771C8");
  });
});
