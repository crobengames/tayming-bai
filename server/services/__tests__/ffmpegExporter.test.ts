import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_TITLE_CARD_CONFIG,
  DEFAULT_VISUALIZER_CONFIG,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_STYLE_OPTIONS,
  getCurrentYearString,
} from "../../../src/shared/types.js";
import {
  BACKGROUND_EFFECT_OPTIONS,
  BACKGROUND_MIRROR_OPTIONS,
  computeVignetteAlpha,
} from "../../../src/shared/backgroundConfig.js";
import { parseHexRgb } from "../../../src/shared/colorUtils.js";
import { buildBackgroundFilterGraph, generateVignettePgmBuffer } from "../backgroundFilters.js";
import { getFfmpegPath, isBinaryAvailable } from "../binaries.js";
import {
  buildFfmpegArgs,
  generateGradientPpmBuffer,
  getLyricsGradientSpan,
  getTitleCardGradientSpan,
  getVisualizerGradientSpan,
  getVisualizerPixelSize,
  resolveExportTargetPath,
  saveExportFileAtomically,
  startExportJob,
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
    expect(res.args).toContain("-map_metadata");
    expect(res.args).toContain("-1");
    expect(res.args.some((a) => a.startsWith("artist="))).toBe(false);
    expect(res.args).toContain(`title=${DEFAULT_EXPORT_CONFIG.outputName}`);
    expect(res.args).toContain(`date=${getCurrentYearString()}`);
  });

  it("builds exact 1:1 square dimensions for 1080p (1080x1080) and 720p (720x720)", () => {
    const sq1080 = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 45,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, resolution: "1080p", aspectRatio: "1:1" },
    });
    expect(sq1080.filterComplex).toContain("color=c=0x000000:s=1080x1080:r=30:d=45.000");

    const sq720 = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 45,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, resolution: "720p", aspectRatio: "1:1" },
    });
    expect(sq720.filterComplex).toContain("color=c=0x000000:s=720x720:r=30:d=45.000");
  });

  it("hides background image when imageVisible is false and skips ASS filter when lyrics are hidden", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      vignetteMaskFileName: "vignette_mask.pgm",
      logoImagePath: "logo.png",
      assFileName: undefined,
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        imageVisible: false,
        color: "#112233",
        overlayMode: "vignette",
        overlayOpacity: 0.6,
      },
      logo: { ...DEFAULT_LOGO_CONFIG, enabled: false },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.args).not.toContain("bg.jpg");
    expect(res.args).not.toContain("vignette_mask.pgm");
    expect(res.args).not.toContain("logo.png");
    expect(res.filterComplex).toContain("color=c=0x112233:s=1920x1080:r=30:d=30.000");
    expect(res.filterComplex).not.toContain("ass=");
    expect(res.outputLabel).toBe("[bg]");
    expect(res.args).toContain("[bg]");
  });

  it("strips inherited audio metadata by default and applies custom artist, title, and year tags", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 60,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        artist: "Croben",
        title: "Ikaw Gihapon",
        year: "2026",
      },
    });
    const mapMetaIdx = res.args.indexOf("-map_metadata");
    expect(mapMetaIdx).toBeGreaterThan(-1);
    expect(res.args[mapMetaIdx + 1]).toBe("-1");
    expect(res.args).toContain("artist=Croben");
    expect(res.args).toContain("title=Ikaw Gihapon");
    expect(res.args).toContain("date=2026");

    const cleared = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 60,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        artist: "",
        title: "",
        year: "",
      },
    });
    expect(cleared.args).not.toContain("-metadata");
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
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        color: "#000000",
        fit: "blur-fill",
        dimOpacity: 0.4,
        overlayMode: "dim",
        overlayColor: "#000000",
        overlayOpacity: 0.4,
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
    expect(res.filterComplex).not.toContain("drawbox");
    expect(res.filterComplex).toContain("color=c=0x000000:s=720x1280:r=1:d=1,format=rgba,colorchannelmixer=aa=0.400[dimfill]");
    expect(res.filterComplex).toContain("[dimbase][dimfill]overlay=0:0:shortest=1,format=yuv420p[bgoverlay]");
    expect(res.filterComplex).toContain("[bgloop]ass=subtitles.ass[withlyrics]");
    expect(res.filterComplex).toContain("[withlyrics][logo]overlay=x=W*(0.8500)-w/2:y=H*(0.1500)-h/2");
    expect(res.outputLabel).toBe("[withlogo]");
  });

  it("supports image contain mode with fallback pad color", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.png",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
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

  it("adds piped grayscale visualizer mask + alphamerge gradient underneath lyrics", () => {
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
    expect(res.args).toContain("pipe:0");
    expect(res.args).toContain("rawvideo");
    expect(res.args).toContain("gray");
    expect(res.args).toContain("visualizer_gradient.ppm");
    expect(res.filterComplex).toContain("[1:v]format=gray[vizmask]");
    expect(res.filterComplex).toContain("[vizfill][vizmask]alphamerge");
    expect(res.filterComplex).toContain("[withviz]ass=subtitles.ass[vout]");
  });

  it("supports all 9 visualizer styles with solid color fill via piped grayscale mask", () => {
    for (const opt of VISUALIZER_STYLE_OPTIONS) {
      const res = buildFfmpegArgs({
        audioPath: "song.mp3",
        assFileName: "subtitles.ass",
        outputFileName: "output.mp4",
        durationSec: 45,
        background: DEFAULT_BACKGROUND_CONFIG,
        logo: DEFAULT_LOGO_CONFIG,
        visualizer: {
          ...DEFAULT_VISUALIZER_CONFIG,
          style: opt.id,
          colorMode: "solid",
          color: "#00aa00",
        },
        exportConfig: DEFAULT_EXPORT_CONFIG,
      });
      expect(res.args).toContain("pipe:0");
      expect(res.filterComplex).toContain("[1:v]format=gray[vizmask]");
      expect(res.filterComplex).toContain("color=c=0x00AA00");
      expect(res.filterComplex).toContain("[vizfill][vizmask]alphamerge");
    }
  });

  it("allows audio visualizer width up to 100% and height up to 85% of video dimensions", () => {
    const size = getVisualizerPixelSize(1920, 1080, {
      ...DEFAULT_VISUALIZER_CONFIG,
      widthPct: 1,
      heightPct: VISUALIZER_MAX_HEIGHT_PCT,
    });
    expect(size.vw).toBe(1920);
    expect(size.vh).toBe(918);

    // Radial Ring spans gradient tightly across centered circle diameter instead of full box width
    const radialHorizSpan = getVisualizerGradientSpan(1200, 200, {
      style: "radial",
      gradientDirection: "horizontal",
    });
    expect(radialHorizSpan).toEqual({ start: 504, end: 696 });

    const radialVertSpan = getVisualizerGradientSpan(200, 800, {
      style: "radial",
      gradientDirection: "vertical",
    });
    expect(radialVertSpan).toEqual({ start: 304, end: 496 });

    expect(
      getVisualizerGradientSpan(1200, 200, {
        style: "bars",
        gradientDirection: "horizontal",
      })
    ).toBeUndefined();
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

  it("supports negative and overflow logo positions for padded logos", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      logoImagePath: "logo.png",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: {
        enabled: true,
        x: -0.25,
        y: 1.25,
        widthPct: 0.15,
        opacity: 1,
      },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("[logo]overlay=x=W*(-0.2500)-w/2:y=H*(1.2500)-h/2");
  });

  it("supports colored dim overlay and colored vignette overlay via PGM mask", () => {
    const coloredDim = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        overlayMode: "dim",
        overlayColor: "#3771C8",
        overlayOpacity: 0.5,
      },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(coloredDim.filterComplex).not.toContain("drawbox");
    expect(coloredDim.filterComplex).toContain(
      "color=c=0x3771C8:s=1920x1080:r=1:d=1,format=rgba,colorchannelmixer=aa=0.500[dimfill]"
    );
    expect(coloredDim.filterComplex).toContain(
      "[dimbase][dimfill]overlay=0:0:shortest=1,format=yuv420p[bgoverlay]"
    );

    const vignette = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      vignetteMaskFileName: "vignette_mask.pgm",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        overlayMode: "vignette",
        overlayColor: "#FF6600",
        overlayOpacity: 0.65,
        vignetteSoftness: 0.6,
      },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(vignette.args).toContain("vignette_mask.pgm");
    expect(vignette.filterComplex).toContain("color=c=0xFF6600");
    expect(vignette.filterComplex).toContain("[vigfill][vigmask]alphamerge[vig]");
    expect(vignette.filterComplex).toContain("[vig]overlay=0:0:shortest=1");
  });

  it("supports background image scale (25%-500%) and X/Y reposition across fit modes", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      backgroundImageWidth: 1000,
      backgroundImageHeight: 1000,
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        fit: "blur-fill",
        scale: 2.5,
        offsetX: -0.25,
        offsetY: 0.15,
      },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("gblur=sigma=28");
    expect(res.filterComplex).toContain("scale=2700:2700");
    expect(res.filterComplex).toContain("[bgbase][bgfg]overlay=x=-870:y=-648");
  });

  it("supports background image rotation (-180..180 deg) on foreground and Blur Fill backdrop", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      backgroundImageWidth: 1920,
      backgroundImageHeight: 1080,
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        fit: "blur-fill",
        rotation: 90,
      },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        aspectRatio: "9:16",
      },
    });
    // Both Blur Fill backdrop and foreground image rotate by 90 deg (1.570796 rad)
    expect(res.filterComplex).toContain("rotate=1.570796:ow=1080:oh=1920");
    expect(res.filterComplex).toContain("gblur=sigma=28");
    expect(res.filterComplex).toContain(
      "format=rgba,rotate=1.570796:ow=rotw(1.570796):oh=roth(1.570796):c=none"
    );
    expect(res.filterComplex).toContain("[bgbase][bgfg]overlay=x='540-w/2':y='960-h/2'");
  });

  it("generates valid FFmpeg filter graphs for all 13 background effects and 4 mirror modes", () => {
    for (const opt of BACKGROUND_EFFECT_OPTIONS) {
      const res = buildFfmpegArgs({
        audioPath: "song.mp3",
        backgroundImagePath: "bg.jpg",
        assFileName: "subtitles.ass",
        outputFileName: "output.mp4",
        durationSec: 15,
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: "image",
          effect: opt.id,
          effectIntensity: 0.75,
          effectColor: "#3771c8",
          effectSecondaryColor: "#ff6600",
          hueDegrees: 120,
          mosaicSize: 20,
          tileCount: 3,
          posterizeLevels: 4,
        },
        logo: DEFAULT_LOGO_CONFIG,
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        exportConfig: DEFAULT_EXPORT_CONFIG,
      });
      expect(res.filterComplex).toContain("ass=subtitles.ass[vout]");
      if (opt.id !== "original") {
        expect(res.filterComplex).toContain("[bgefx]");
      }
    }

    for (const m of BACKGROUND_MIRROR_OPTIONS) {
      const res = buildFfmpegArgs({
        audioPath: "song.mp3",
        backgroundImagePath: "bg.jpg",
        assFileName: "subtitles.ass",
        outputFileName: "output.mp4",
        durationSec: 15,
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: "image",
          effect: "mirror",
          mirrorMode: m.id,
        },
        logo: DEFAULT_LOGO_CONFIG,
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        exportConfig: DEFAULT_EXPORT_CONFIG,
      });
      expect(res.filterComplex).toContain("[bgefx]");
    }
  });

  it("trims audio with atrim/asetpts, pipes visualizer mask, and applies optional edge fades", () => {
    const trimmedWithViz = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 180,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: DEFAULT_VISUALIZER_CONFIG,
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        trimStartSec: 45,
        trimEndSec: 75,
        trimFadeEdges: false,
      },
    });
    expect(trimmedWithViz.filterComplex).toContain("d=30.000");
    expect(trimmedWithViz.filterComplex).toContain(
      "[0:a:0]atrim=start=45.000:end=75.000,asetpts=PTS-STARTPTS[aout]"
    );
    expect(trimmedWithViz.args).toContain("pipe:0");
    expect(trimmedWithViz.filterComplex).toContain("[1:v]format=gray[vizmask]");
    expect(trimmedWithViz.filterComplex).not.toContain("afade=");
    expect(trimmedWithViz.args).toContain("[aout]");
    expect(trimmedWithViz.args).not.toContain("0:a:0");

    const trimmedWithFade = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 180,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        trimStartSec: 45,
        trimEndSec: 75,
        trimFadeEdges: true,
      },
    });
    expect(trimmedWithFade.filterComplex).toContain(
      "[0:a:0]atrim=start=45.000:end=75.000,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.400,afade=t=out:st=29.600:d=0.400[aout]"
    );
    expect(trimmedWithFade.args).toContain("[aout]");
  });

  it("applies independent fade-in/out for full-length audio-only and audio-video exports", () => {
    const fullAudioOnly = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 120,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        fadeInEnabled: true,
        fadeInSec: 2,
        fadeOutEnabled: true,
        fadeOutSec: 3.5,
        fadeMode: "audio",
      },
    });
    expect(fullAudioOnly.filterComplex).toContain(
      "[0:a:0]afade=t=in:st=0:d=2.000,afade=t=out:st=116.500:d=3.500[aout]"
    );
    expect(fullAudioOnly.filterComplex).not.toContain("[vfaded]");
    expect(fullAudioOnly.filterComplex).not.toContain("[vout]fade=");
    expect(fullAudioOnly.outputLabel).toBe("[vout]");

    const trimmedAudioVideo = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 120,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        trimStartSec: 20,
        trimEndSec: 50,
        fadeInEnabled: true,
        fadeInSec: 1.5,
        fadeOutEnabled: true,
        fadeOutSec: 2.5,
        fadeMode: "audio-video",
      },
    });
    expect(trimmedAudioVideo.filterComplex).toContain(
      "[0:a:0]atrim=start=20.000:end=50.000,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=1.500,afade=t=out:st=27.500:d=2.500[aout]"
    );
    expect(trimmedAudioVideo.filterComplex).toContain(
      "[vout]fade=t=in:st=0:d=1.500,fade=t=out:st=27.500:d=2.500[vfaded]"
    );
    expect(trimmedAudioVideo.outputLabel).toBe("[vfaded]");
    expect(trimmedAudioVideo.args).toContain("[vfaded]");
  });
});

describe("generateVignettePgmBuffer & resolveExportTargetPath", () => {
  it("generates a valid P5 PGM vignette mask that is transparent at center and opaque at corners", () => {
    const buf = generateVignettePgmBuffer(20, 10, 0.8, 0.55);
    const header = "P5\n20 10\n255\n";
    expect(buf.subarray(0, header.length).toString("ascii")).toBe(header);
    expect(buf.length).toBe(header.length + 20 * 10);

    const dataOffset = header.length;
    const cornerVal = buf[dataOffset]; // (0, 0)
    const centerVal = buf[dataOffset + 5 * 20 + 10]; // center
    expect(centerVal).toBe(0);
    expect(cornerVal).toBeGreaterThan(150);
  });

  it("resolves export destination path cleanly with .mp4 extension", () => {
    const videosDir = path.resolve("test-videos");
    const customDir = path.resolve("test-custom");

    const fromDir = resolveExportTargetPath({
      exportDir: videosDir,
      outputName: "My Song: Live?",
    });
    expect(fromDir.fileName).toBe("My Song- Live-.mp4");
    expect(fromDir.targetPath.endsWith("My Song- Live-.mp4")).toBe(true);

    const fromExplicit = resolveExportTargetPath({
      exportDir: videosDir,
      outputName: "ignored",
      explicitPath: path.join(customDir, "final_cut"),
    });
    expect(fromExplicit.fileName).toBe("final_cut.mp4");
  });

  it("saves export file atomically without leaving temp files behind", async () => {
    const baseDir = path.resolve(process.cwd(), "server", "tmp", "test-atomic-save");
    rmSync(baseDir, { recursive: true, force: true });
    mkdirSync(baseDir, { recursive: true });
    try {
      const src = path.join(baseDir, "output.mp4");
      const dst = path.join(baseDir, "nested", "final.mp4");
      writeFileSync(src, "mp4-binary-payload", "utf8");

      await saveExportFileAtomically(src, dst);
      expect(existsSync(dst)).toBe(true);
      expect(readFileSync(dst, "utf8")).toBe("mp4-binary-payload");
    } finally {
      rmSync(baseDir, { recursive: true, force: true });
    }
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

    const vert1 = getLyricsGradientSpan(
      1080,
      1920,
      { ...DEFAULT_LYRICS_STYLE, y: 0.5, fontSizePx: 52, textGradientDirection: "vertical" },
      1
    );
    const vert2 = getLyricsGradientSpan(
      1080,
      1920,
      { ...DEFAULT_LYRICS_STYLE, y: 0.5, fontSizePx: 52, textGradientDirection: "vertical" },
      2
    );
    expect(vert2.end - vert2.start).toBeGreaterThan((vert1.end - vert1.start) * 1.8);
  });

  it("matches naive pixel-by-pixel reference bit-for-bit for horizontal and vertical gradients", () => {
    const naiveGradient = (
      width: number,
      height: number,
      colors: string[],
      direction: "horizontal" | "vertical",
      span?: { start: number; end: number }
    ): Buffer => {
      const stops = colors.map((c) => parseHexRgb(c, "#ffffff"));
      const header = Buffer.from(`P6\n${width} ${height}\n255\n`, "ascii");
      const pixels = Buffer.alloc(width * height * 3);
      const axisSize = direction === "vertical" ? height : width;
      const start = span ? Math.max(0, Math.min(axisSize - 1, span.start)) : 0;
      const end = span ? Math.max(start + 1, Math.min(axisSize - 1, span.end)) : Math.max(1, axisSize - 1);
      const spanLen = Math.max(1, end - start);

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const coord = direction === "vertical" ? y : x;
          const t = Math.max(0, Math.min(1, (coord - start) / spanLen));
          const scaled = t * (stops.length - 1);
          const idx = Math.min(stops.length - 2, Math.floor(scaled));
          const frac = scaled - idx;
          const a = stops[idx];
          const b = stops[idx + 1];
          const off = (y * width + x) * 3;
          pixels[off] = Math.round(a[0] + (b[0] - a[0]) * frac);
          pixels[off + 1] = Math.round(a[1] + (b[1] - a[1]) * frac);
          pixels[off + 2] = Math.round(a[2] + (b[2] - a[2]) * frac);
        }
      }
      return Buffer.concat([header, pixels]);
    };

    const palette = ["#3771c8", "#00aa00", "#ff6600"];
    const cases: Array<[number, number, "horizontal" | "vertical", { start: number; end: number }?]> = [
      [32, 18, "horizontal"],
      [31, 17, "horizontal", { start: 5, end: 24 }],
      [32, 18, "vertical"],
      [25, 29, "vertical", { start: 3, end: 21 }],
    ];

    for (const [w, h, dir, span] of cases) {
      const optimized = generateGradientPpmBuffer(w, h, palette, dir, span);
      const reference = naiveGradient(w, h, palette, dir, span);
      expect(Buffer.compare(optimized, reference)).toBe(0);
    }
  });

  it("matches naive pixel-by-pixel reference bit-for-bit for 4-way symmetric vignette masks (even and odd dimensions)", () => {
    const naiveVignette = (
      width: number,
      height: number,
      strength: number,
      softness: number
    ): Buffer => {
      const header = Buffer.from(`P5\n${width} ${height}\n255\n`, "ascii");
      const pixels = Buffer.alloc(width * height);
      const halfW = width / 2;
      const halfH = height / 2;
      for (let y = 0; y < height; y++) {
        const dy = (y + 0.5 - halfH) / halfH;
        for (let x = 0; x < width; x++) {
          const dx = (x + 0.5 - halfW) / halfW;
          const normDist = Math.sqrt(dx * dx + dy * dy) / Math.SQRT2;
          const alpha = computeVignetteAlpha(normDist, softness, strength);
          pixels[y * width + x] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        }
      }
      return Buffer.concat([header, pixels]);
    };

    const cases: Array<[number, number, number, number]> = [
      [64, 36, 0.72, 0.55],
      [63, 47, 0.85, 0.35],
      [120, 120, 0.5, 0.8],
      [3, 5, 1.0, 0.2],
    ];

    for (const [w, h, strength, softness] of cases) {
      const optimized = generateVignettePgmBuffer(w, h, strength, softness);
      const reference = naiveVignette(w, h, strength, softness);
      expect(Buffer.compare(optimized, reference)).toBe(0);
    }
  });

  it("composites Logo on top of End Card, Title Card, Lyrics, and Visualizer by default, and respects custom layerOrder", () => {
    const defaultRes = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      logoImagePath: "logo.png",
      assFileName: "subtitles.ass",
      titleCardAssFileName: "title_card.ass",
      endCardAssFileName: "end_card.ass",
      outputFileName: "output.mp4",
      durationSec: 45,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image" },
      logo: { ...DEFAULT_LOGO_CONFIG, enabled: true },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: true, colorMode: "solid" },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    const fc = defaultRes.filterComplex;
    expect(fc).toContain("[bgloop]");
    expect(fc).toContain("[withviz]ass=subtitles.ass[withlyrics]");
    expect(fc).toContain("[withlyrics]ass=title_card.ass[withtitle]");
    expect(fc).toContain("[withtitle]ass=end_card.ass[withend]");
    expect(fc).toContain("[withend][logo]overlay=");
    expect(fc).toContain("eof_action=repeat");
    expect(defaultRes.outputLabel).toBe("[withlogo]");

    // Custom order: Logo -> Visualizer -> Lyrics -> Title Card -> End Card (End Card on top, Logo uses single-frame fast path)
    const customRes = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      logoImagePath: "logo.png",
      assFileName: "subtitles.ass",
      titleCardAssFileName: "title_card.ass",
      endCardAssFileName: "end_card.ass",
      layerOrder: ["logo", "visualizer", "lyrics", "titleCard", "endCard"],
      outputFileName: "output.mp4",
      durationSec: 45,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image" },
      logo: { ...DEFAULT_LOGO_CONFIG, enabled: true },
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: true, colorMode: "solid" },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    const cfc = customRes.filterComplex;
    expect(cfc).toContain("[withlogo]");
    expect(cfc).toContain("[withviz]ass=subtitles.ass[withlyrics]");
    expect(cfc).toContain("[withlyrics]ass=title_card.ass[withtitle]");
    expect(cfc).toContain("[withtitle]ass=end_card.ass[vout]");
    expect(customRes.outputLabel).toBe("[vout]");
  });

  it("supports dual-pass gradient compositing for Title Card and End Card", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      titleCardAssFileName: "title_card_base.ass",
      titleCardGradientMaskAssFileName: "title_card_mask.ass",
      titleCardGradientFileName: "title_card_gradient.ppm",
      endCardAssFileName: "end_card_base.ass",
      endCardGradientMaskAssFileName: "end_card_mask.ass",
      endCardGradientFileName: "end_card_gradient.ppm",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("ass=title_card_base.ass[titlebase]");
    expect(res.filterComplex).toContain("ass=title_card_mask.ass,format=gray[titlemask]");
    expect(res.filterComplex).toContain("[titlegrad][titlemask]alphamerge[titlefill]");
    expect(res.filterComplex).toContain("[titlebase][titlefill]overlay=0:0:shortest=1[withtitle]");
    expect(res.filterComplex).toContain("[withtitle]ass=end_card_base.ass[endbase]");
    expect(res.filterComplex).toContain("ass=end_card_mask.ass,format=gray[endmask]");
    expect(res.filterComplex).toContain("[endgrad][endmask]alphamerge[endfill]");
    expect(res.filterComplex).toContain("[endbase][endfill]overlay=0:0:shortest=1[vout]");

    const span = getTitleCardGradientSpan(
      1920,
      1080,
      { ...DEFAULT_TITLE_CARD_CONFIG, titleGradientDirection: "vertical" },
      { title: "Main Title", subtext: "Subtext" }
    );
    expect(span.end).toBeGreaterThan(span.start);
  });

  it("passes relative fontsdir to ASS filters when bundled fonts are staged", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      fontsDirName: "fonts",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });
    expect(res.filterComplex).toContain("[bg]ass=subtitles.ass:fontsdir=fonts[vout]");
  });

  it("composites color emoji overlay movies for lyrics, title card, and end card", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      lyricsColorOverlay: {
        fileName: "lyrics_color.mov",
        x: 200,
        y: 400,
        width: 1520,
        height: 280,
        startSec: 0,
        endSec: 30,
      },
      titleCardColorOverlay: {
        fileName: "title_card_color.mov",
        x: 300,
        y: 360,
        width: 1320,
        height: 240,
        startSec: 0,
        endSec: 3.5,
      },
      endCardColorOverlay: {
        fileName: "end_card_color.mov",
        x: 300,
        y: 360,
        width: 1320,
        height: 240,
        startSec: 25.0,
        endSec: 30,
      },
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(res.args).toContain("lyrics_color.mov");
    expect(res.args).toContain("title_card_color.mov");
    expect(res.args).toContain("-itsoffset");
    expect(res.args).toContain("25.000");
    expect(res.args).toContain("end_card_color.mov");
    expect(res.filterComplex).toContain("overlay=x=200:y=400:eof_action=pass[withlyrics]");
    expect(res.filterComplex).toContain(
      "overlay=x=300:y=360:eof_action=pass:enable='between(t,0.000,3.500)'[withtitle]"
    );
    expect(res.filterComplex).toContain(
      "overlay=x=300:y=360:eof_action=pass:enable='between(t,25.000,30.000)'[vout]"
    );
  });

  it("composites midground particles overlay in user-defined layerOrder and wires optional Super Heat displace warp", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      backgroundImagePath: "bg.jpg",
      backgroundImageWidth: 1920,
      backgroundImageHeight: 1080,
      particlesOverlayFileName: "particles_overlay.mov",
      heatWarpMaps: {
        xMapFileName: "heat_xmap.mov",
        yMapFileName: "heat_ymap.mov",
        mapW: 160,
        mapH: 90,
      },
      assFileName: "subtitles.ass",
      layerOrder: ["particles", "lyrics", "visualizer", "titleCard", "endCard", "logo"],
      outputFileName: "output.mp4",
      durationSec: 20,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image", imageVisible: true },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(res.args).toContain("particles_overlay.mov");
    expect(res.args).toContain("-stream_loop");
    expect(res.args).toContain("heat_xmap.mov");
    expect(res.args).toContain("heat_ymap.mov");
    expect(res.filterComplex).toContain("displace=edge=smear,format=yuv420p[bgwarped]");
    expect(res.filterComplex).toContain(
      "[bgwarped][4:v]overlay=0:0:eof_action=pass,format=yuv420p[withparticles]"
    );
    expect(res.filterComplex).toContain("[withparticles]ass=subtitles.ass[vout]");

    // Verify custom ordering puts particles above lyrics when reordered
    const reordered = buildFfmpegArgs({
      audioPath: "song.mp3",
      particlesOverlayFileName: "particles_overlay.mov",
      assFileName: "subtitles.ass",
      layerOrder: ["lyrics", "particles", "visualizer", "titleCard", "endCard", "logo"],
      outputFileName: "output.mp4",
      durationSec: 20,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(reordered.filterComplex).not.toContain("displace=edge=smear");
    expect(reordered.filterComplex).toContain("[bg]ass=subtitles.ass[withlyrics]");
    expect(reordered.filterComplex).toContain(
      "[withlyrics][1:v]overlay=0:0:eof_action=pass,format=yuv420p[vout]"
    );

    // Single-pass direct RGBA pipe streaming at half-res with bilinear upscale when visualizer is off
    const piped = buildFfmpegArgs({
      audioPath: "song.mp3",
      particlesPipe: { renderW: 960, renderH: 540 },
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 20,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(piped.args).toContain("rgba");
    expect(piped.args).toContain("960x540");
    expect(piped.args).toContain("pipe:0");
    expect(piped.filterComplex).toContain("[1:v]scale=1920:1080:flags=bilinear[particlesfull]");
    expect(piped.filterComplex).toContain(
      "[bg][particlesfull]overlay=0:0:shortest=1,format=yuv420p[withparticles]"
    );
  });

  it("wires adelay and apad audio stages and extends output duration when intro/outro dead air is active", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      introDeadAirSec: 2.5,
      outroDeadAirSec: 1.5,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    // Video duration is extended by 2.5 + 1.5 = 4.0s -> 34.000s
    expect(res.filterComplex).toContain("color=c=0x000000:s=1920x1080:r=30:d=34.000");
    // Audio applies adelay + apad + atrim and maps [aout]
    expect(res.filterComplex).toContain(
      "[0:a:0]adelay=2500:all=1,apad=pad_dur=1.500,atrim=duration=34.000,asetpts=PTS-STARTPTS[aout]"
    );
    expect(res.args).toContain("[aout]");
    expect(res.args).not.toContain("0:a:0");
  });

  it("isolates pad labels via padPrefix and builds multi-BG xfade/concat graphs with -filter_complex_script and heat warp", () => {
    const prefixed = buildBackgroundFilterGraph({
      hasBgImage: true,
      bgInputIdx: 0,
      vignetteMaskInputIdx: -1,
      width: 1280,
      height: 720,
      fps: 1,
      durationSec: 1,
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        mode: "image",
        effect: "duotone",
        effectIntensity: 0.6,
        overlayMode: "dim",
        overlayOpacity: 0.4,
      },
      singleFrame: true,
      padPrefix: "c2_",
    });
    expect(prefixed.outputLabel).toBe("c2_bgoverlay");
    expect(prefixed.filters.join(";")).toContain("[c2_dtorig][c2_dtsrc]");
    expect(prefixed.filters.join(";")).toContain("[c2_dimbase][c2_dimfill]");

    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      preparedBgClips: [
        {
          fileName: "bg_clip_0.png",
          startSec: 0,
          endSec: 10,
          transitionOut: "crossfade",
          transitionOutMs: 1000,
          hasVisibleImage: true,
        },
        {
          fileName: "bg_clip_1.png",
          startSec: 10,
          endSec: 20,
          transitionOut: "cut",
          transitionOutMs: 500,
          hasVisibleImage: true,
        },
        {
          fileName: "bg_clip_2.png",
          startSec: 20,
          endSec: 30,
          transitionOut: "cut",
          transitionOutMs: 500,
          hasVisibleImage: false,
        },
      ],
      filterComplexScriptFileName: "filter_complex.txt",
      heatWarpMaps: {
        xMapFileName: "heat_xmap.mov",
        yMapFileName: "heat_ymap.mov",
        mapW: 160,
        mapH: 90,
      },
      assFileName: "subtitles.ass",
      outputFileName: "output.mp4",
      durationSec: 30,
      background: DEFAULT_BACKGROUND_CONFIG,
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(res.args).toContain("-/filter_complex");
    expect(res.args).toContain("filter_complex.txt");
    expect(res.args).not.toContain("-filter_complex");
    expect(res.args).toContain("bg_clip_0.png");
    expect(res.args).toContain("bg_clip_1.png");
    expect(res.args).toContain("bg_clip_2.png");
    expect(res.filterComplex).toContain(
      "[bgseg0][bgseg1]xfade=transition=fade:duration=1.0000:offset=9.0000,settb=1/30[bgst1]"
    );
    expect(res.filterComplex).toContain(
      "[bgst1][bgseg2]concat=n=2:v=1:a=0,settb=1/30[bgseq_raw]"
    );
    expect(res.filterComplex).toContain("[bgseq]format=gbrp[bgprewarp]");
    expect(res.filterComplex).toContain("displace=edge=smear,format=yuv420p[bgwarped]");
    expect(res.filterComplex).toContain("[bgwarped]ass=subtitles.ass[vout]");
  });

  it("exports a real 2-clip multi-background crossfade MP4 end-to-end with FFmpeg", async () => {
    if (!isBinaryAvailable(getFfmpegPath())) return;

    const fixtureDir = path.resolve(process.cwd(), "server", "tmp", "test-multi-bg-export");
    rmSync(fixtureDir, { recursive: true, force: true });
    mkdirSync(fixtureDir, { recursive: true });

    try {
      const audioPath = path.join(fixtureDir, "tone.wav");
      const genAudio = spawnSync(
        getFfmpegPath(),
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=2.0",
          "-ar",
          "44100",
          "-ac",
          "2",
          audioPath,
        ],
        { stdio: "ignore" }
      );
      expect(genAudio.status).toBe(0);

      const img1Path = path.join(fixtureDir, "bg1.ppm");
      const img2Path = path.join(fixtureDir, "bg2.ppm");
      writeFileSync(img1Path, generateGradientPpmBuffer(64, 36, ["#3771c8", "#1a3a6a"], "horizontal"));
      writeFileSync(img2Path, generateGradientPpmBuffer(64, 36, ["#ff6600", "#00aa00"], "vertical"));

      const destMp4 = path.join(fixtureDir, "multi_bg_out.mp4");
      const job = await startExportJob({
        audio: {
          id: "aud_test_mbg",
          kind: "audio",
          originalName: "tone.wav",
          mimeType: "audio/wav",
          sizeBytes: statSync(audioPath).size,
          filePath: audioPath,
          durationSec: 2.0,
        },
        backgroundClipAssets: {
          bg_1: {
            id: "bg_1",
            kind: "image",
            originalName: "bg1.ppm",
            mimeType: "image/x-portable-pixmap",
            sizeBytes: statSync(img1Path).size,
            filePath: img1Path,
            width: 64,
            height: 36,
          },
          bg_2: {
            id: "bg_2",
            kind: "image",
            originalName: "bg2.ppm",
            mimeType: "image/x-portable-pixmap",
            sizeBytes: statSync(img2Path).size,
            filePath: img2Path,
            width: 64,
            height: 36,
          },
        },
        background: {
          ...DEFAULT_BACKGROUND_CONFIG,
          mode: "image",
          imageAssetId: "bg_1",
          clips: [
            {
              ...DEFAULT_BACKGROUND_CONFIG,
              id: "clip_0",
              mode: "image",
              imageAssetId: "bg_1",
              startSec: 0,
              endSec: 1.25,
              transitionOut: "crossfade",
              transitionOutMs: 400,
              overlayMode: "dim",
              overlayOpacity: 0.2,
            },
            {
              ...DEFAULT_BACKGROUND_CONFIG,
              id: "clip_1",
              mode: "image",
              imageAssetId: "bg_2",
              startSec: 1.25,
              endSec: 2.5,
              transitionOut: "cut",
              transitionOutMs: 500,
              effect: "sepia",
              effectIntensity: 0.5,
            },
          ],
        },
        logo: DEFAULT_LOGO_CONFIG,
        style: DEFAULT_LYRICS_STYLE,
        visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
        exportConfig: {
          ...DEFAULT_EXPORT_CONFIG,
          resolution: "720p",
          aspectRatio: "16:9",
          audioStartSec: 0.5,
          outputName: "multi_bg_out",
        },
        cues: [{ id: "c1", startSec: 0.2, endSec: 1.5, text: "Multi-BG Crossfade!" }],
        destinationPath: destMp4,
      });

      await new Promise<void>((resolve, reject) => {
        const doneCheck = () => {
          if (job.status === "done") resolve();
          else if (job.status === "error" || job.status === "cancelled") {
            reject(new Error(job.error || job.message));
          }
        };
        job.emitter.on("progress", doneCheck);
        doneCheck();
      });

      expect(existsSync(destMp4)).toBe(true);
      expect(statSync(destMp4).size).toBeGreaterThan(5000);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  }, 20000);

  it("fills trailing duration with fallback background color when BG sequence ends before song end", () => {
    const res = buildFfmpegArgs({
      audioPath: "song.mp3",
      preparedBgClips: [
        {
          fileName: "bg_clip_0.png",
          startSec: 0,
          endSec: 10,
          transitionOut: "cut",
          transitionOutMs: 500,
          hasVisibleImage: true,
        },
      ],
      outputFileName: "output.mp4",
      durationSec: 30,
      background: { ...DEFAULT_BACKGROUND_CONFIG, mode: "image", color: "#224466" },
      logo: DEFAULT_LOGO_CONFIG,
      visualizer: { ...DEFAULT_VISUALIZER_CONFIG, enabled: false },
      exportConfig: DEFAULT_EXPORT_CONFIG,
    });

    expect(res.filterComplex).toContain("color=c=0x224466:s=1920x1080:r=30:d=20.0000");
    expect(res.filterComplex).toContain("[bgseg0][bgseg1]concat=n=2:v=1:a=0");
  });
});
