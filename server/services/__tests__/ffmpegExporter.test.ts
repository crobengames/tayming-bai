import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
} from "../../../src/shared/types.js";
import {
  buildFfmpegArgs,
  generateGradientPpmBuffer,
  getLyricsGradientSpan,
  getVisualizerPixelSize,
} from "../ffmpegExporter.js";

describe("buildFfmpegArgs", () => {
  it("builds black solid background with NO logo or visualizer filter when both are disabled", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 120,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("color=c=0x000000:s=1920x1080:r=30:d=120.000");
    expect(res.filterComplex).not.toContain("[logo]");
    expect(res.filterComplex).not.toContain("[viz]");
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
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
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

  it("adds showfreqs bars + alphamerge gradient visualizer underneath lyrics", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      visualizerGradientFileName: "visualizer_gradient.ppm",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 60,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: DEFAULT_VISUALIZER_CONFIG,
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.args).toContain("visualizer_gradient.ppm");
    expect(res.filterComplex).toContain("showfreqs=");
    expect(res.filterComplex).toContain("alphamerge");
    expect(res.filterComplex).toContain("[withviz]ass=subtitles.ass[vout]");
  });

  it("supports showwaves wave and line styles with solid color fill", () => {
    const wave = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 45,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, style: "wave", colorMode: "solid", color: "#00aa00" },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(wave.filterComplex).toContain("showwaves=");
    expect(wave.filterComplex).toContain("mode=cline");
    expect(wave.filterComplex).toContain("color=c=0x00AA00");

    const line = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 45,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, style: "line", colorMode: "solid" },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(line.filterComplex).toContain("mode=p2p");
  });

  it("allows audio visualizer width up to 100% of video width", () => {
    const size = getVisualizerPixelSize(1920, 1080, {
      ...DEFAULT_VISUALIZER_CONFIG,
      widthPct: 1,
    });
    expect(size.vw).toBe(1920);
  });

  it("composites dual-pass gradient lyrics using alphamerge and overlay", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles_base.ass",
      lyricsGradientMaskAssFileName: "subtitles_mask.ass",
      lyricsGradientFileName: "lyrics_gradient.ppm",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.args).toContain("lyrics_gradient.ppm");
    expect(res.filterComplex).toContain("[bg]ass=subtitles_base.ass[lyricbase]");
    expect(res.filterComplex).toContain("ass=subtitles_mask.ass,format=gray[lyricmask]");
    expect(res.filterComplex).toContain("[lyricgrad][lyricmask]alphamerge[lyricfill]");
    expect(res.filterComplex).toContain("[lyricbase][lyricfill]overlay=0:0:shortest=1[vout]");
  });
});

describe("generateGradientPpmBuffer", () => {
  it("generates valid P6 PPM gradient buffers up to 8 color stops", () => {
    const colors = [
      "#ff0000",
      "#ff7700",
      "#ffff00",
      "#00ff00",
      "#00ffff",
      "#0000ff",
      "#8800ff",
      "#ff00ff",
      "#111111", // 9th color should be capped at 8
    ];
    const buf = generateGradientPpmBuffer(16, 4, colors, "horizontal");
    const header = "P6\n16 4\n255\n";
    expect(buf.subarray(0, header.length).toString("ascii")).toBe(header);
    expect(buf.length).toBe(header.length + 16 * 4 * 3);

    // First pixel is #ff0000, last pixel in row is 8th stop (#ff00ff), not 9th
    const dataOffset = header.length;
    expect([buf[dataOffset], buf[dataOffset + 1], buf[dataOffset + 2]]).toEqual([255, 0, 0]);
    const lastPixel = dataOffset + 15 * 3;
    expect([buf[lastPixel], buf[lastPixel + 1], buf[lastPixel + 2]]).toEqual([255, 0, 255]);
  });

  it("supports vertical gradient direction", () => {
    const buf = generateGradientPpmBuffer(4, 3, ["#000000", "#ffffff"], "vertical");
    const headerLen = "P6\n4 3\n255\n".length;
    // Top row is black (0,0,0), middle row is ~128, bottom row is white (255,255,255)
    expect(buf[headerLen]).toBe(0);
    const bottomRow = headerLen + 2 * 4 * 3;
    expect(buf[bottomRow]).toBe(255);
  });

  it("clamps gradient interpolation to a custom span for lyrics bounding area", () => {
    const buf = generateGradientPpmBuffer(10, 2, ["#000000", "#ffffff"], "horizontal", {
      start: 2,
      end: 7,
    });
    const headerLen = "P6\n10 2\n255\n".length;
    // Pixels <= 2 clamp to start (#000000), pixels >= 7 clamp to end (#ffffff)
    expect(buf[headerLen + 0 * 3]).toBe(0);
    expect(buf[headerLen + 2 * 3]).toBe(0);
    expect(buf[headerLen + 7 * 3]).toBe(255);
    expect(buf[headerLen + 9 * 3]).toBe(255);

    const span = getLyricsGradientSpan(1920, 1080, {
      ...DEFAULT_LYRICS_STYLE,
      x: 0.5,
      maxWidthPct: 0.5,
      textGradientDirection: "horizontal",
    });
    expect(span).toEqual({ start: 480, end: 1440 });
  });
});
