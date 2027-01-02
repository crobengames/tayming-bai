import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  needsTextAudioEnergy,
  normalizeEndCardConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  resolveBackgroundClips,
  type BackgroundClip,
  type BackgroundClipTransition,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../../src/shared/types.js";
import type { ColorEmojiOverlaySprites } from "../../src/shared/colorEmojiSprites.js";
import { MONOCHROME_EMOJI_FONT_FILE } from "../../src/shared/emoji.js";
import { clipCuesToRange, type ExportTrimRange } from "../../src/shared/exportTiming.js";
import { resolveCueFontFamily } from "../../src/shared/fonts.js";
import { computeMaxCharsPerLine, wrapLyricText } from "../../src/shared/lyricLayout.js";
import type { VisualizerTrackData } from "../../src/shared/visualizerEngine.js";
import {
  renderAdvancedEndCardOverlayMovie,
  renderAdvancedLyricsOverlayMovie,
  renderAdvancedTitleCardOverlayMovie,
} from "./advancedTextOverlayService.js";
import {
  generateAssSubtitle,
  generateEndCardAss,
  generateTitleCardAss,
} from "./assGenerator.js";
import {
  buildBackgroundFilterGraph,
  generateVignettePgmBuffer,
} from "./backgroundFilters.js";
import { getFfmpegPath, getFilterComplexScriptFlag, getFontsDir } from "./binaries.js";
import {
  renderEndCardColorOverlayMovie,
  renderLyricsColorOverlayMovie,
  renderTitleCardColorOverlayMovie,
  type RenderedColorOverlayMovie,
} from "./colorTextOverlayService.js";
import {
  generateGradientPpmBuffer,
  getLyricsGradientSpan,
  getTitleCardGradientSpan,
  getVisualizerGradientSpan,
  getVisualizerPixelSize,
} from "./ffmpegFilterGraph.js";
import type { StoredAsset } from "./mediaStore.js";
import {
  resolveAssFontMetricScales,
  resolveStageableFontFiles,
} from "./systemFonts.js";
import { getOrExtractVisualizerTrack } from "./visualizerService.js";

export interface PreparedCardOverlayAssets {
  assFileName?: string;
  gradientMaskAssFileName?: string;
  gradientFileName?: string;
  colorOverlay?: RenderedColorOverlayMovie;
}

export interface PreparedBgClipFrame {
  fileName: string;
  startSec: number;
  endSec: number;
  transitionOut: BackgroundClipTransition;
  transitionOutMs: number;
  hasVisibleImage: boolean;
}

export interface PreparedExportOverlays {
  vizTrack: VisualizerTrackData | null;
  assFileName?: string;
  lyricsGradientMaskAssFileName?: string;
  lyricsGradientFileName?: string;
  lyricsColorOverlay?: RenderedColorOverlayMovie;
  visualizerGradientFileName?: string;
  titleCard: PreparedCardOverlayAssets;
  endCard: PreparedCardOverlayAssets;
  fontsDirName?: string;
  vignetteMaskFileName?: string;
  preparedBgClips?: PreparedBgClipFrame[];
}

async function bakeSingleBgClipPng(params: {
  jobDir: string;
  clipIndex: number;
  clip: BackgroundClip;
  clipAsset?: StoredAsset;
  width: number;
  height: number;
  isCancelled: () => boolean;
  onProcess: (proc: ChildProcess) => void;
}): Promise<PreparedBgClipFrame> {
  const { jobDir, clipIndex, clip, clipAsset, width, height, isCancelled, onProcess } = params;
  const outFileName = `bg_clip_${clipIndex}.png`;
  const hasClipImg = Boolean(clip.mode === "image" && clip.imageVisible !== false && clipAsset);
  let vigFileName: string | undefined;

  if (hasClipImg && clip.overlayMode === "vignette" && clip.overlayOpacity > 0) {
    vigFileName = `bg_clip_vig_${clipIndex}.pgm`;
    const vigBuf = generateVignettePgmBuffer(
      width,
      height,
      clip.overlayOpacity,
      clip.vignetteSoftness
    );
    await writeFile(path.join(jobDir, vigFileName), vigBuf);
  }

  if (isCancelled()) throw new Error("Export cancelled.");

  const args: string[] = ["-y"];
  let bgInputIdx = -1;
  let vigInputIdx = -1;
  let nextIdx = 0;
  if (hasClipImg && clipAsset) {
    bgInputIdx = nextIdx++;
    args.push("-i", clipAsset.filePath);
  }
  if (vigFileName) {
    vigInputIdx = nextIdx++;
    args.push("-i", vigFileName);
  }

  const graph = buildBackgroundFilterGraph({
    hasBgImage: hasClipImg,
    bgInputIdx,
    vignetteMaskInputIdx: vigInputIdx,
    width,
    height,
    fps: 1,
    durationSec: 1,
    background: clip,
    imageWidth: clipAsset?.width,
    imageHeight: clipAsset?.height,
    singleFrame: true,
    padPrefix: `c${clipIndex}_`,
  });

  const filterScriptName = `bg_clip_${clipIndex}.filter.txt`;
  await writeFile(path.join(jobDir, filterScriptName), graph.filters.join(";"), "utf8");

  const ffmpegBin = getFfmpegPath();
  args.push(
    getFilterComplexScriptFlag(ffmpegBin),
    filterScriptName,
    "-map",
    `[${graph.outputLabel}]`,
    "-frames:v",
    "1",
    "-update",
    "1",
    outFileName
  );

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegBin, args, { cwd: jobDir, stdio: ["ignore", "ignore", "pipe"] });
    onProcess(proc);
    let stderrTail = "";
    proc.stderr.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1200);
    });
    proc.once("error", reject);
    proc.once("close", (code) => {
      if (isCancelled()) {
        reject(new Error("Export cancelled."));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Failed to pre-render background clip #${clipIndex + 1} (exit ${code}): ${stderrTail.trim()}`
          )
        );
      }
    });
  });

  return {
    fileName: outFileName,
    startSec: clip.startSec,
    endSec: clip.endSec,
    transitionOut: clip.transitionOut,
    transitionOutMs: clip.transitionOutMs,
    hasVisibleImage: hasClipImg,
  };
}

function prepareCardOverlay(params: {
  variant: "title" | "end";
  jobDir: string;
  config?: TitleCardConfig | EndCardConfig;
  text?: TitleCardText;
  cues: LyricCue[];
  lyricsEnabled: boolean;
  colorEmojiSprites?: ColorEmojiOverlaySprites;
  width: number;
  height: number;
  fps: number;
  offsetMs: number;
  progressDurationSec: number;
  audioClipDurationSec: number;
  introDeadAirSec: number;
  fullDurationSec: number;
  trimRange: ExportTrimRange;
  fontMetricScales: Readonly<Record<string, number>>;
  needsBeatAudio: boolean;
  vizTrackPromise: Promise<VisualizerTrackData | null>;
  isCancelled: () => boolean;
  onProcess: (proc: ChildProcess) => void;
  pendingWrites: Promise<void>[];
}): PreparedCardOverlayAssets {
  const result: PreparedCardOverlayAssets = {};
  if (!params.config?.enabled) return result;

  const isTitle = params.variant === "title";
  const prefix = isTitle ? "title_card" : "end_card";
  const normalizedCard = isTitle
    ? normalizeTitleCardConfig(params.config as TitleCardConfig)
    : normalizeEndCardConfig(params.config as EndCardConfig);
  const normalizedText = normalizeTitleCardText(params.text);
  const trimOpts = params.trimRange.isTrimmed
    ? { trimStartSec: params.trimRange.startSec, trimEndSec: params.trimRange.endSec }
    : {};

  const advancedBundle = isTitle
    ? params.colorEmojiSprites?.advancedTitleCard
    : params.colorEmojiSprites?.advancedEndCard;
  const colorSprites = isTitle
    ? params.colorEmojiSprites?.titleCard
    : params.colorEmojiSprites?.endCard;

  if (advancedBundle) {
    params.pendingWrites.push(
      (params.needsBeatAudio ? params.vizTrackPromise : Promise.resolve(null)).then(
        async (resolvedTrack) => {
          if (params.isCancelled()) return;
          const movie = isTitle
            ? await renderAdvancedTitleCardOverlayMovie({
                jobDir: params.jobDir,
                fileName: `${prefix}_advanced.mov`,
                config: normalizedCard as TitleCardConfig,
                text: normalizedText,
                cues: params.cues,
                lyricsEnabled: params.lyricsEnabled,
                bundle: advancedBundle,
                width: params.width,
                height: params.height,
                fps: params.fps,
                offsetMs: params.offsetMs,
                clipDurationSec: params.progressDurationSec,
                audioClipDurationSec: params.audioClipDurationSec,
                introDeadAirSec: params.introDeadAirSec,
                maxDurationSec: params.fullDurationSec,
                ...trimOpts,
                visualizerTrack: resolvedTrack,
                isCancelled: params.isCancelled,
                onProcess: params.onProcess,
              })
            : await renderAdvancedEndCardOverlayMovie({
                jobDir: params.jobDir,
                fileName: `${prefix}_advanced.mov`,
                config: normalizedCard as EndCardConfig,
                text: normalizedText,
                cues: params.cues,
                lyricsEnabled: params.lyricsEnabled,
                bundle: advancedBundle,
                width: params.width,
                height: params.height,
                fps: params.fps,
                offsetMs: params.offsetMs,
                clipDurationSec: params.progressDurationSec,
                audioClipDurationSec: params.audioClipDurationSec,
                introDeadAirSec: params.introDeadAirSec,
                maxDurationSec: params.fullDurationSec,
                ...trimOpts,
                visualizerTrack: resolvedTrack,
                isCancelled: params.isCancelled,
                onProcess: params.onProcess,
              });
          if (movie) result.colorOverlay = movie;
        }
      )
    );
    return result;
  }

  if (normalizedCard.monochromeEmoji === false && colorSprites) {
    params.pendingWrites.push(
      (isTitle
        ? renderTitleCardColorOverlayMovie({
            jobDir: params.jobDir,
            fileName: `${prefix}_color.mov`,
            config: normalizedCard as TitleCardConfig,
            text: normalizedText,
            cues: params.cues,
            lyricsEnabled: params.lyricsEnabled,
            sprites: colorSprites,
            width: params.width,
            height: params.height,
            fps: params.fps,
            offsetMs: params.offsetMs,
            clipDurationSec: params.progressDurationSec,
            introDeadAirSec: params.introDeadAirSec,
            maxDurationSec: params.fullDurationSec,
            ...trimOpts,
            isCancelled: params.isCancelled,
            onProcess: params.onProcess,
          })
        : renderEndCardColorOverlayMovie({
            jobDir: params.jobDir,
            fileName: `${prefix}_color.mov`,
            config: normalizedCard as EndCardConfig,
            text: normalizedText,
            cues: params.cues,
            lyricsEnabled: params.lyricsEnabled,
            sprites: colorSprites,
            width: params.width,
            height: params.height,
            fps: params.fps,
            offsetMs: params.offsetMs,
            clipDurationSec: params.progressDurationSec,
            introDeadAirSec: params.introDeadAirSec,
            maxDurationSec: params.fullDurationSec,
            ...trimOpts,
            isCancelled: params.isCancelled,
            onProcess: params.onProcess,
          })
      ).then((movie) => {
        if (movie) result.colorOverlay = movie;
      })
    );
    return result;
  }

  const useGradient =
    normalizedCard.titleColorMode === "gradient" &&
    normalizedCard.titleGradientColors.length >= 2 &&
    Boolean(normalizedText.title.trim());

  const genAss = (renderPass: "full" | "gradient-base" | "gradient-mask") =>
    isTitle
      ? generateTitleCardAss({
          config: normalizedCard as TitleCardConfig,
          text: normalizedText,
          cues: params.cues,
          lyricsEnabled: params.lyricsEnabled,
          width: params.width,
          height: params.height,
          offsetMs: params.offsetMs,
          clipDurationSec: params.progressDurationSec,
          introDeadAirSec: params.introDeadAirSec,
          maxDurationSec: params.fullDurationSec,
          ...trimOpts,
          renderPass,
          fontMetricScales: params.fontMetricScales,
        })
      : generateEndCardAss({
          config: normalizedCard as EndCardConfig,
          text: normalizedText,
          cues: params.cues,
          lyricsEnabled: params.lyricsEnabled,
          width: params.width,
          height: params.height,
          offsetMs: params.offsetMs,
          clipDurationSec: params.progressDurationSec,
          introDeadAirSec: params.introDeadAirSec,
          maxDurationSec: params.fullDurationSec,
          ...trimOpts,
          renderPass,
          fontMetricScales: params.fontMetricScales,
        });

  const baseAss = genAss(useGradient ? "gradient-base" : "full");
  if (!baseAss) return result;

  result.assFileName = useGradient ? `${prefix}_base.ass` : `${prefix}.ass`;
  params.pendingWrites.push(writeFile(path.join(params.jobDir, result.assFileName), baseAss, "utf8"));

  if (useGradient) {
    const maskAss = genAss("gradient-mask");
    if (maskAss) {
      result.gradientMaskAssFileName = `${prefix}_mask.ass`;
      params.pendingWrites.push(
        writeFile(path.join(params.jobDir, result.gradientMaskAssFileName), maskAss, "utf8")
      );
      result.gradientFileName = `${prefix}_gradient.ppm`;
      const span = getTitleCardGradientSpan(params.width, params.height, normalizedCard, normalizedText);
      const ppm = generateGradientPpmBuffer(
        params.width,
        params.height,
        normalizedCard.titleGradientColors,
        normalizedCard.titleGradientDirection,
        span
      );
      params.pendingWrites.push(writeFile(path.join(params.jobDir, result.gradientFileName), ppm));
    }
  }

  return result;
}

/**
 * Prepares all per-job auxiliary files (ASS scripts, gradient PPMs, vignette PGM,
 * staged fonts, color/advanced RGBA overlay movies, and optional visualizer track)
 * inside `jobDir` while checking cancellation and registering child FFmpeg processes.
 */
export async function prepareExportOverlays(params: {
  jobDir: string;
  audio: StoredAsset;
  backgroundImage?: StoredAsset;
  backgroundClipAssets?: Readonly<Record<string, StoredAsset>>;
  normalizedBg: BackgroundConfig;
  normalizedParticles: ParticlesConfig;
  style: LyricsStyleConfig;
  visualizer?: VisualizerConfig;
  titleCard?: TitleCardConfig;
  titleCardText?: TitleCardText;
  endCard?: EndCardConfig;
  endCardText?: TitleCardText;
  exportConfig: ExportConfig;
  cues: LyricCue[];
  colorEmojiSprites?: ColorEmojiOverlaySprites;
  width: number;
  height: number;
  fps: number;
  fullDurationSec: number;
  trimRange: ExportTrimRange;
  audioClipDurationSec: number;
  introDeadAirSec: number;
  progressDurationSec: number;
  isCancelled: () => boolean;
  onProcess: (proc: ChildProcess) => void;
}): Promise<PreparedExportOverlays> {
  const {
    jobDir,
    audio,
    backgroundImage,
    backgroundClipAssets,
    normalizedBg,
    normalizedParticles,
    style,
    visualizer,
    titleCard,
    titleCardText,
    endCard,
    endCardText,
    exportConfig,
    cues,
    colorEmojiSprites,
    width,
    height,
    fps,
    fullDurationSec,
    trimRange,
    audioClipDurationSec,
    introDeadAirSec,
    progressDurationSec,
    isCancelled,
    onProcess,
  } = params;

  const lyricsEnabled = style.enabled !== false;
  const trimOpts = trimRange.isTrimmed
    ? { trimStartSec: trimRange.startSec, trimEndSec: trimRange.endSec }
    : {};

  const useAdvancedLyricsOverlay = lyricsEnabled && Boolean(colorEmojiSprites?.advancedLyrics);
  const useColorLyricsOverlay =
    !useAdvancedLyricsOverlay &&
    lyricsEnabled &&
    style.monochromeEmoji === false &&
    Boolean(colorEmojiSprites?.lyrics);
  const useLyricsGradient =
    lyricsEnabled &&
    !useAdvancedLyricsOverlay &&
    !useColorLyricsOverlay &&
    (style.karaokeEnabled
      ? style.karaokeHighlightColorMode === "gradient" &&
        (style.karaokeHighlightGradientColors?.length ?? 0) >= 2
      : style.textColorMode === "gradient" && (style.textGradientColors?.length ?? 0) >= 2);

  const assFileName =
    lyricsEnabled && !useColorLyricsOverlay && !useAdvancedLyricsOverlay
      ? useLyricsGradient
        ? "subtitles_base.ass"
        : "subtitles.ass"
      : undefined;

  const allUsedFontFamilies: string[] = [];
  if (lyricsEnabled) {
    allUsedFontFamilies.push(style.fontFamily);
    for (const cue of cues) {
      if (cue.fontFamily?.trim()) allUsedFontFamilies.push(cue.fontFamily.trim());
    }
  }
  if (titleCard?.enabled && titleCard.fontFamily) allUsedFontFamilies.push(titleCard.fontFamily);
  if (endCard?.enabled && endCard.fontFamily) allUsedFontFamilies.push(endCard.fontFamily);

  const fontMetricScales =
    allUsedFontFamilies.length > 0 ? await resolveAssFontMetricScales(allUsedFontFamilies) : {};

  if (isCancelled()) throw new Error("Export cancelled.");

  const pendingWrites: Promise<void>[] = [];
  let lyricsColorOverlay: RenderedColorOverlayMovie | undefined;

  const hasParticles = normalizedParticles.enabled;
  const hasVisualizer = Boolean(visualizer?.enabled);
  const needsBeatAudio = needsTextAudioEnergy({ style, titleCard, endCard });
  const needsVizTrack =
    hasVisualizer ||
    (hasParticles && normalizedParticles.audioReactivity > 0.001) ||
    needsBeatAudio;
  const vizTrackPromise = needsVizTrack
    ? getOrExtractVisualizerTrack(audio.id, audio.filePath)
    : Promise.resolve(null);

  if (useAdvancedLyricsOverlay && colorEmojiSprites?.advancedLyrics) {
    const bundle = colorEmojiSprites.advancedLyrics;
    pendingWrites.push(
      (needsBeatAudio ? vizTrackPromise : Promise.resolve(null)).then(async (resolvedTrack) => {
        if (isCancelled()) return;
        const movie = await renderAdvancedLyricsOverlayMovie({
          jobDir,
          fileName: "lyrics_advanced.mov",
          cues,
          style,
          bundle,
          width,
          height,
          fps,
          offsetMs: exportConfig.offsetMs,
          clipDurationSec: progressDurationSec,
          audioClipDurationSec,
          introDeadAirSec,
          maxDurationSec: fullDurationSec,
          ...trimOpts,
          visualizerTrack: resolvedTrack,
          isCancelled,
          onProcess,
        });
        if (movie) lyricsColorOverlay = movie;
      })
    );
  } else if (useColorLyricsOverlay && colorEmojiSprites?.lyrics) {
    const sprites = colorEmojiSprites.lyrics;
    pendingWrites.push(
      renderLyricsColorOverlayMovie({
        jobDir,
        fileName: "lyrics_color.mov",
        cues,
        style,
        sprites,
        width,
        height,
        fps,
        offsetMs: exportConfig.offsetMs,
        clipDurationSec: progressDurationSec,
        introDeadAirSec,
        maxDurationSec: fullDurationSec,
        ...trimOpts,
        isCancelled,
        onProcess,
      }).then((movie) => {
        if (movie) lyricsColorOverlay = movie;
      })
    );
  } else if (lyricsEnabled && assFileName) {
    const assContent = generateAssSubtitle({
      cues,
      style,
      width,
      height,
      offsetMs: exportConfig.offsetMs,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...trimOpts,
      renderPass: useLyricsGradient ? "gradient-base" : "full",
      fontMetricScales,
    });
    pendingWrites.push(writeFile(path.join(jobDir, assFileName), assContent, "utf8"));
  }

  let lyricsGradientMaskAssFileName: string | undefined;
  let lyricsGradientFileName: string | undefined;
  if (useLyricsGradient) {
    lyricsGradientMaskAssFileName = "subtitles_mask.ass";
    const maskAssContent = generateAssSubtitle({
      cues,
      style,
      width,
      height,
      offsetMs: exportConfig.offsetMs,
      introDeadAirSec,
      maxDurationSec: fullDurationSec,
      ...trimOpts,
      renderPass: "gradient-mask",
      fontMetricScales,
    });
    pendingWrites.push(
      writeFile(path.join(jobDir, lyricsGradientMaskAssFileName), maskAssContent, "utf8")
    );

    lyricsGradientFileName = "lyrics_gradient.ppm";
    const effectiveCues = trimRange.isTrimmed
      ? clipCuesToRange(cues, trimRange.startSec, trimRange.endSec)
      : cues;
    const maxActiveLines = effectiveCues.reduce((max, c) => {
      const cueMaxChars = computeMaxCharsPerLine({
        width,
        height,
        fontSizePx: style.fontSizePx,
        maxWidthPct: style.maxWidthPct,
        bold: style.bold,
        fontFamily: resolveCueFontFamily(c, style.fontFamily),
      });
      return Math.max(max, wrapLyricText(c.text, cueMaxChars).length);
    }, 1);
    const span = getLyricsGradientSpan(width, height, style, maxActiveLines);
    const lyricGradColors = style.karaokeEnabled
      ? style.karaokeHighlightGradientColors
      : style.textGradientColors;
    const lyricGradDir = style.karaokeEnabled
      ? style.karaokeHighlightGradientDirection || "horizontal"
      : style.textGradientDirection || "horizontal";
    const lyricPpm = generateGradientPpmBuffer(width, height, lyricGradColors, lyricGradDir, span);
    pendingWrites.push(writeFile(path.join(jobDir, lyricsGradientFileName), lyricPpm));
  }

  let visualizerGradientFileName: string | undefined;
  if (
    visualizer?.enabled &&
    visualizer.colorMode === "gradient" &&
    (visualizer.gradientColors?.length ?? 0) >= 2
  ) {
    const normalizedViz = normalizeVisualizerConfig(visualizer);
    const { vw, vh } = getVisualizerPixelSize(width, height, normalizedViz);
    const vizSpan = getVisualizerGradientSpan(vw, vh, normalizedViz);
    visualizerGradientFileName = "visualizer_gradient.ppm";
    const ppmBuf = generateGradientPpmBuffer(
      vw,
      vh,
      normalizedViz.gradientColors,
      normalizedViz.gradientDirection,
      vizSpan
    );
    pendingWrites.push(writeFile(path.join(jobDir, visualizerGradientFileName), ppmBuf));
  }

  const sharedCardArgs = {
    jobDir,
    cues,
    lyricsEnabled,
    colorEmojiSprites,
    width,
    height,
    fps,
    offsetMs: exportConfig.offsetMs,
    progressDurationSec,
    audioClipDurationSec,
    introDeadAirSec,
    fullDurationSec,
    trimRange,
    fontMetricScales,
    needsBeatAudio,
    vizTrackPromise,
    isCancelled,
    onProcess,
    pendingWrites,
  };

  const preparedTitleCard = prepareCardOverlay({
    ...sharedCardArgs,
    variant: "title",
    config: titleCard,
    text: titleCardText,
  });
  const preparedEndCard = prepareCardOverlay({
    ...sharedCardArgs,
    variant: "end",
    config: endCard,
    text: endCardText,
  });

  // Stage bundled monochrome Noto Emoji font + active bundled OFL, Google, & user-local fonts
  let fontsDirName: string | undefined;
  const usesAnyAss = Boolean(
    assFileName || preparedTitleCard.assFileName || preparedEndCard.assFileName
  );
  if (usesAnyAss) {
    const fontsRoot = getFontsDir();
    const filesToStage: Array<{ srcPath: string; destFileName: string }> = [];
    const monoFontSrc = path.join(fontsRoot, MONOCHROME_EMOJI_FONT_FILE);
    if (existsSync(monoFontSrc)) {
      filesToStage.push({ srcPath: monoFontSrc, destFileName: MONOCHROME_EMOJI_FONT_FILE });
    }
    const extraFonts = await resolveStageableFontFiles(allUsedFontFamilies, fontsRoot);
    for (const item of extraFonts) {
      if (item.destFileName.toLowerCase() !== MONOCHROME_EMOJI_FONT_FILE.toLowerCase()) {
        filesToStage.push(item);
      }
    }
    if (filesToStage.length > 0) {
      fontsDirName = "fonts";
      const jobFontsDir = path.join(jobDir, fontsDirName);
      pendingWrites.push(
        mkdir(jobFontsDir, { recursive: true }).then(async () => {
          await Promise.all(
            filesToStage.map((f) => copyFile(f.srcPath, path.join(jobFontsDir, f.destFileName)))
          );
        })
      );
    }
  }

  const resolvedBgClips = resolveBackgroundClips(normalizedBg, progressDurationSec);
  const usesMultiBgSequence =
    resolvedBgClips.length > 1 ||
    (resolvedBgClips.length === 1 && resolvedBgClips[0].startSec > 0.01);

  let preparedBgClips: PreparedBgClipFrame[] | undefined;
  if (usesMultiBgSequence) {
    const baked: PreparedBgClipFrame[] = new Array(resolvedBgClips.length);
    const BATCH_SIZE = 4;
    pendingWrites.push(
      (async () => {
        for (let start = 0; start < resolvedBgClips.length; start += BATCH_SIZE) {
          if (isCancelled()) throw new Error("Export cancelled.");
          const slice = resolvedBgClips.slice(start, start + BATCH_SIZE);
          const results = await Promise.all(
            slice.map((clip, offset) => {
              const clipIdx = start + offset;
              const assetId = clip.imageAssetId;
              const clipAsset = assetId
                ? backgroundClipAssets?.[assetId] ??
                  (backgroundImage?.id === assetId ? backgroundImage : undefined)
                : undefined;
              return bakeSingleBgClipPng({
                jobDir,
                clipIndex: clipIdx,
                clip,
                clipAsset,
                width,
                height,
                isCancelled,
                onProcess,
              });
            })
          );
          results.forEach((res, offset) => {
            baked[start + offset] = res;
          });
        }
        preparedBgClips = baked;
      })()
    );
  }

  let vignetteMaskFileName: string | undefined;
  if (
    !usesMultiBgSequence &&
    normalizedBg.mode === "image" &&
    normalizedBg.imageVisible &&
    Boolean(backgroundImage) &&
    normalizedBg.overlayMode === "vignette" &&
    normalizedBg.overlayOpacity > 0
  ) {
    vignetteMaskFileName = "vignette_mask.pgm";
    const vigBuf = generateVignettePgmBuffer(
      width,
      height,
      normalizedBg.overlayOpacity,
      normalizedBg.vignetteSoftness
    );
    pendingWrites.push(writeFile(path.join(jobDir, vignetteMaskFileName), vigBuf));
  }

  const [, vizTrack] = await Promise.all([Promise.all(pendingWrites), vizTrackPromise]);
  if (isCancelled()) throw new Error("Export cancelled.");

  return {
    vizTrack,
    assFileName,
    lyricsGradientMaskAssFileName,
    lyricsGradientFileName,
    lyricsColorOverlay,
    visualizerGradientFileName,
    titleCard: preparedTitleCard,
    endCard: preparedEndCard,
    fontsDirName,
    vignetteMaskFileName,
    preparedBgClips,
  };
}
