import { memo, useCallback, useMemo, useSyncExternalStore } from "react";
import {
  Activity,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  FileText,
  RotateCcw,
} from "lucide-react";
import {
  DEFAULT_INSTRUMENTAL_BREAK_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  INSTRUMENTAL_BREAK_MAX_GAP,
  INSTRUMENTAL_BREAK_MIN_GAP,
  INSTRUMENTAL_BREAK_PRESETS,
  VISUALIZER_DETAIL_OPTIONS,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_STYLE_OPTIONS,
  canSplitBackgroundClipAtTime,
  resolveInstrumentalBreakText,
  type AspectRatio,
  type BackgroundClip,
  type BackgroundConfig,
  type DisplayMode,
  type EndCardConfig,
  type LogoConfig,
  type LyricsStyleConfig,
  type MediaAsset,
  type ParticleEffectType,
  type ParticlesConfig,
  type TextAlign,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import { isBackgroundImageVisible } from "../shared/backgroundConfig";
import {
  computeLyricsPositionPresets,
  computeVisualizerPositionPresets,
} from "../shared/positionPresets";
import type {
  ResolvedEndCardTiming,
  ResolvedExportDeadAir,
  ResolvedTitleCardTiming,
} from "../shared/titleCard";
import type { PlaybackTimeStore } from "../hooks/usePlaybackTimeStore";
import { BackgroundControls } from "./BackgroundControls";
import { CardControls } from "./CardControls";
import { KaraokeControls } from "./KaraokeControls";
import { LogoControls } from "./LogoControls";
import { ParticleControls } from "./ParticleControls";
import { SliderInput } from "./SliderInput";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { ColorHexInput } from "./ui/ColorHexInput";
import { FontPicker } from "./ui/FontPicker";
import { EmptyLayerCard, InspectorSection } from "./ui/InspectorSection";
import { PositionControls } from "./ui/PositionControls";
import { StrokeShadowBoxControls } from "./ui/StrokeShadowBoxControls";
import { IdleEffectControls, TransitionDropdownControls } from "./ui/TextEffectsControls";

export type StyleSubTab =
  | "background"
  | "particles"
  | "logo"
  | "lyrics"
  | "titleCard"
  | "endCard"
  | "visualizer";

interface StylePanelProps {
  activeSubTab: StyleSubTab;
  onChangeSubTab: (tab: StyleSubTab) => void;
  bgAsset: MediaAsset | null;
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  logoAsset: MediaAsset | null;
  background: BackgroundConfig;
  bgClips?: readonly BackgroundClip[];
  selectedBgClipId?: string | null;
  isBgTrackLocked?: boolean;
  playbackStore: PlaybackTimeStore;
  particles: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard: TitleCardConfig;
  titleCardText: TitleCardText;
  titleCardTiming: ResolvedTitleCardTiming;
  titleCardPinPreview?: boolean;
  selectedTitleBlockId?: string | null;
  endCard: EndCardConfig;
  endCardText: TitleCardText;
  endCardTiming: ResolvedEndCardTiming;
  endCardPinPreview?: boolean;
  selectedEndBlockId?: string | null;
  deadAir?: ResolvedExportDeadAir;
  aspectRatio: AspectRatio;
  isPlaying: boolean;
  isUploadingBg: boolean;
  isUploadingLogo: boolean;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  sampleLyricText?: string;
  previewParticlesMotion: boolean;
  previewTextMotion?: boolean;
  onTogglePreviewParticlesMotion: () => void;
  onTogglePreviewTextMotion?: () => void;
  onUploadBg: (file: File) => void;
  onRemoveBg: () => void;
  onUploadLogo: (file: File) => void;
  onRemoveLogo: () => void;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onDropError?: (message: string) => void;
  onChangeBackground: (patch: Partial<BackgroundConfig>) => void;
  onSelectBgClip?: (clipId: string) => void;
  onAddBgImageClip?: (file: File) => void;
  onAddBgColorClip?: () => void;
  onSplitBgClip?: () => void;
  onSetBgClipDuration?: (clipId: string, durationSec: number) => void;
  onDeleteBgClip?: (clipId: string) => void;
  onUpdateBgClip?: (clipId: string, patch: Partial<BackgroundClip>) => void;
  onReplaceBgClipImage?: (clipId: string, file: File) => void;
  onRemoveBgClipImage?: (clipId: string) => void;
  onChangeParticles: (patch: Partial<ParticlesConfig>) => void;
  onSelectParticleEffect: (effect: ParticleEffectType) => void;
  onResetParticles: () => void;
  onChangeLogo: (patch: Partial<LogoConfig>) => void;
  onChangeStyle: (patch: Partial<LyricsStyleConfig>) => void;
  onChangeVisualizer: (patch: Partial<VisualizerConfig>) => void;
  onChangeTitleCard: (patch: Partial<TitleCardConfig>) => void;
  onChangeTitleCardText: (patch: Partial<TitleCardText>) => void;
  onSelectTitleBlock?: (blockId: string) => void;
  onToggleTitlePinPreview?: () => void;
  onJumpToTitleCard?: () => void;
  onFillTitleFromSongInfo: () => void;
  onMatchTitleToLyricsStyle: () => void;
  onResetTitleCard: () => void;
  onChangeEndCard: (patch: Partial<EndCardConfig>) => void;
  onChangeEndCardText: (patch: Partial<TitleCardText>) => void;
  onSelectEndBlock?: (blockId: string) => void;
  onToggleEndPinPreview?: () => void;
  onJumpToEndCard?: () => void;
  onFillEndFromSongInfo: () => void;
  onMatchEndToTitleCardStyle: () => void;
  onMatchEndToLyricsStyle: () => void;
  onResetEndCard: () => void;
  onResetLyricsStyle: () => void;
  onResetVisualizer: () => void;
}

const DISPLAY_MODE_LABELS: Record<DisplayMode, string> = {
  single: "Current",
  "current-next": "Curr + Next",
  "three-line": "3 Lines",
  "videoke-2line": "Videoke 2-Line",
};

function formatTransitionSummary(effect: string, ms: number): string {
  if (effect === "none") return "None";
  const label = effect
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return `${label} · ${ms}ms`;
}

export const StylePanel = memo(function StylePanel({
  activeSubTab,
  onChangeSubTab,
  bgAsset,
  bgAssets,
  logoAsset,
  background,
  bgClips,
  selectedBgClipId,
  isBgTrackLocked = false,
  playbackStore,
  particles,
  logo,
  style,
  visualizer,
  titleCard,
  titleCardText,
  titleCardTiming,
  titleCardPinPreview = true,
  selectedTitleBlockId,
  endCard,
  endCardText,
  endCardTiming,
  endCardPinPreview = true,
  selectedEndBlockId,
  deadAir,
  aspectRatio,
  isPlaying,
  isUploadingBg,
  isUploadingLogo,
  charBgAssets,
  sampleLyricText = "Your timed lyrics appear here",
  previewParticlesMotion,
  previewTextMotion = false,
  onTogglePreviewParticlesMotion,
  onTogglePreviewTextMotion,
  onUploadBg,
  onRemoveBg,
  onUploadLogo,
  onRemoveLogo,
  onUploadCharBgImages,
  onDropError,
  onChangeBackground,
  onSelectBgClip,
  onAddBgImageClip,
  onAddBgColorClip,
  onSplitBgClip,
  onSetBgClipDuration,
  onDeleteBgClip,
  onUpdateBgClip,
  onReplaceBgClipImage,
  onRemoveBgClipImage,
  onChangeParticles,
  onSelectParticleEffect,
  onResetParticles,
  onChangeLogo,
  onChangeStyle,
  onChangeVisualizer,
  onChangeTitleCard,
  onChangeTitleCardText,
  onSelectTitleBlock,
  onToggleTitlePinPreview,
  onJumpToTitleCard,
  onFillTitleFromSongInfo,
  onMatchTitleToLyricsStyle,
  onResetTitleCard,
  onChangeEndCard,
  onChangeEndCardText,
  onSelectEndBlock,
  onToggleEndPinPreview,
  onJumpToEndCard,
  onFillEndFromSongInfo,
  onMatchEndToTitleCardStyle,
  onMatchEndToLyricsStyle,
  onResetEndCard,
  onResetLyricsStyle,
  onResetVisualizer,
}: StylePanelProps) {
  const showInactiveControls = style.displayMode !== "single";
  const isVideokeTwoLine = style.displayMode === "videoke-2line";
  const lyricsVisible = style.enabled !== false;
  const hasBgImageVisible = isBackgroundImageVisible(background, Boolean(bgAsset));
  const isLogoActive = Boolean(logoAsset && logo.enabled);

  // Narrow boolean playback subscriptions (only re-render when crossing a boundary, never at 60fps)
  const getCanSplitBgSnapshot = useCallback(
    () => (bgClips ? canSplitBackgroundClipAtTime(bgClips, playbackStore.getTime()) : false),
    [bgClips, playbackStore]
  );
  const canSplitBgAtPlayhead = useSyncExternalStore(
    playbackStore.subscribe,
    getCanSplitBgSnapshot,
    getCanSplitBgSnapshot
  );

  const getOutsideTitleWindow = useCallback(() => {
    if (!titleCard.enabled) return false;
    if (!titleCardTiming.shouldRender) return true;
    const t = playbackStore.getTime();
    const pastEnd = titleCardTiming.holdAtEndBoundary
      ? t > titleCardTiming.endSec + 0.001
      : t >= titleCardTiming.endSec;
    return !(t >= titleCardTiming.startSec - 0.001 && !pastEnd);
  }, [
    titleCard.enabled,
    titleCardTiming.shouldRender,
    titleCardTiming.startSec,
    titleCardTiming.endSec,
    titleCardTiming.holdAtEndBoundary,
    playbackStore,
  ]);
  const isOutsideTitleWindow = useSyncExternalStore(
    playbackStore.subscribe,
    getOutsideTitleWindow,
    getOutsideTitleWindow
  );

  const getOutsideEndWindow = useCallback(() => {
    if (!endCard.enabled) return false;
    if (!endCardTiming.shouldRender) return true;
    const t = playbackStore.getTime();
    const pastEnd = endCardTiming.holdAtEndBoundary
      ? t > endCardTiming.endSec + 0.001
      : t >= endCardTiming.endSec;
    return !(t >= endCardTiming.startSec - 0.001 && !pastEnd);
  }, [
    endCard.enabled,
    endCardTiming.shouldRender,
    endCardTiming.startSec,
    endCardTiming.endSec,
    endCardTiming.holdAtEndBoundary,
    playbackStore,
  ]);
  const isOutsideEndWindow = useSyncExternalStore(
    playbackStore.subscribe,
    getOutsideEndWindow,
    getOutsideEndWindow
  );

  const lyricsPresets = useMemo(
    () =>
      computeLyricsPositionPresets({
        aspectRatio,
        displayMode: style.displayMode,
        fontSizePx: style.fontSizePx,
      }),
    [aspectRatio, style.displayMode, style.fontSizePx]
  );

  const visualizerPresets = useMemo(
    () =>
      computeVisualizerPositionPresets({
        aspectRatio,
        heightPct: visualizer.heightPct,
      }),
    [aspectRatio, visualizer.heightPct]
  );

  const layerRow1: Array<{ id: StyleSubTab; label: string; activeDot: boolean; title: string }> = [
    {
      id: "background",
      label: "BG",
      activeDot: true,
      title: "Background color, image, transform, effects & overlay",
    },
    {
      id: "particles",
      label: "Particles",
      activeDot: Boolean(particles.enabled),
      title: "Midground particle effects",
    },
    {
      id: "logo",
      label: "Logo",
      activeDot: isLogoActive,
      title: "Optional logo overlay",
    },
    {
      id: "lyrics",
      label: "Lyrics",
      activeDot: lyricsVisible,
      title: "Lyrics typography, motion, karaoke & position",
    },
  ];

  const layerRow2: Array<{ id: StyleSubTab; label: string; activeDot: boolean; title: string }> = [
    {
      id: "titleCard",
      label: "Title",
      activeDot: Boolean(titleCard.enabled),
      title: "Title Card intro / persistent overlay",
    },
    {
      id: "endCard",
      label: "End",
      activeDot: Boolean(endCard.enabled),
      title: "End Card outro overlay",
    },
    {
      id: "visualizer",
      label: "Viz",
      activeDot: Boolean(visualizer.enabled),
      title: "Audio Visualizer wave & bars",
    },
  ];

  const renderChip = (tab: {
    id: StyleSubTab;
    label: string;
    activeDot: boolean;
    title: string;
  }) => {
    const selected = activeSubTab === tab.id;
    return (
      <button
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={selected}
        title={tab.title}
        onClick={() => onChangeSubTab(tab.id)}
        className={`flex items-center justify-center gap-1.5 rounded-md border px-1.5 py-1.5 text-[11px] font-medium transition ${
          selected
            ? "border-[#3771C8] bg-[#3771C8] text-white shadow-sm"
            : "border-transparent bg-[#242424] text-neutral-300 hover:border-white/[0.1] hover:bg-[#2b2b2b] hover:text-white"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            tab.activeDot
              ? selected
                ? "bg-[#00FF66]"
                : "bg-[#00AA00]"
              : "bg-neutral-600"
          }`}
        />
        <span className="truncate">{tab.label}</span>
      </button>
    );
  };

  // Live summary badges for Lyrics & Visualizer accordions
  const lyricsMotionBadge = (() => {
    const base = isVideokeTwoLine
      ? `Crossfade · ${style.transitionMs}ms`
      : formatTransitionSummary(style.transitionEffect, style.transitionMs);
    const hasIdle = style.idleEffect && style.idleEffect.effect !== "none";
    return hasIdle ? `${base} + Idle` : base;
  })();

  const karaokeBadge = style.karaokeEnabled
    ? `On · ${style.karaokeMode === "step" ? "Step" : "Wipe"}`
    : "Off";

  const ibCfg = style.instrumentalBreak ?? DEFAULT_INSTRUMENTAL_BREAK_CONFIG;
  const instrumentalBreakBadge = ibCfg.enabled
    ? `${resolveInstrumentalBreakText(ibCfg).slice(0, 14)} · ${ibCfg.minGapSec}s`
    : "Off";

  const lyricsCutoutBadge = style.charBackground?.enabled
    ? style.charBackground.source === "custom"
      ? `On · ${style.charBackground.imageAssetIds.length} img`
      : "On · Cutouts"
    : "Off";

  const lyricsStrokeBadge = (() => {
    const parts: string[] = [];
    if (style.outlineWidth > 0) parts.push(`Stroke ${style.outlineWidth}`);
    if (style.shadowDepth > 0) parts.push(`Shadow ${style.shadowDepth}`);
    if (style.boxEnabled) parts.push("Box");
    return parts.length > 0 ? parts.join(" · ") : "None";
  })();

  const vizStyleLabel =
    VISUALIZER_STYLE_OPTIONS.find((v) => v.id === visualizer.style)?.label ?? visualizer.style;
  const vizCardVisBadge =
    visualizer.hideDuringTitleCard && visualizer.hideDuringEndCard
      ? "Hide Title & End"
      : visualizer.hideDuringTitleCard
        ? "Hide Title"
        : visualizer.hideDuringEndCard
          ? "Hide End"
          : "Always";

  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      {/* Sticky Compact 2-Row 7-Layer Chip Switcher */}
      <div
        className="shrink-0 space-y-1 border-b border-white/[0.08] pb-2.5"
        role="tablist"
        aria-label="Visual layers"
      >
        <div className="grid grid-cols-4 gap-1">{layerRow1.map(renderChip)}</div>
        <div className="grid grid-cols-3 gap-1">{layerRow2.map(renderChip)}</div>
      </div>

      {/* Scrollable Active Layer Body */}
      <div className="min-h-0 flex-1 overflow-y-auto pt-1.5 pr-1">
        {activeSubTab === "background" && (
          <BackgroundControls
            bgAsset={bgAsset}
            bgAssets={bgAssets}
            background={background}
            bgClips={bgClips}
            selectedBgClipId={selectedBgClipId}
            canSplitBgAtPlayhead={canSplitBgAtPlayhead}
            isBgTrackLocked={isBgTrackLocked}
            isUploadingBg={isUploadingBg}
            onUploadBg={onUploadBg}
            onRemoveBg={onRemoveBg}
            onChangeBackground={onChangeBackground}
            onSelectBgClip={onSelectBgClip}
            onAddBgImageClip={onAddBgImageClip}
            onAddBgColorClip={onAddBgColorClip}
            onSplitBgClip={onSplitBgClip}
            onSetBgClipDuration={onSetBgClipDuration}
            onDeleteBgClip={onDeleteBgClip}
            onUpdateBgClip={onUpdateBgClip}
            onReplaceBgClipImage={onReplaceBgClipImage}
            onRemoveBgClipImage={onRemoveBgClipImage}
            onDropError={onDropError}
          />
        )}

        {activeSubTab === "particles" && (
          <ParticleControls
            particles={particles}
            hasBgImageVisible={hasBgImageVisible}
            isPlaying={isPlaying}
            previewMotionWhenPaused={previewParticlesMotion}
            onTogglePreviewMotion={onTogglePreviewParticlesMotion}
            onChangeParticles={onChangeParticles}
            onSelectEffect={onSelectParticleEffect}
            onResetEffectDefaults={onResetParticles}
          />
        )}

        {activeSubTab === "logo" && (
          <LogoControls
            logoAsset={logoAsset}
            logo={logo}
            aspectRatio={aspectRatio}
            isUploadingLogo={isUploadingLogo}
            onUploadLogo={onUploadLogo}
            onRemoveLogo={onRemoveLogo}
            onChangeLogo={onChangeLogo}
            onDropError={onDropError}
          />
        )}

        {activeSubTab === "titleCard" && (
          <CardControls
            variant="title"
            config={titleCard}
            text={titleCardText}
            timing={titleCardTiming}
            deadAir={deadAir}
            aspectRatio={aspectRatio}
            charBgAssets={charBgAssets}
            isPlaying={isPlaying}
            isPinnedPreview={titleCardPinPreview}
            isOutsideWindowWhilePaused={isOutsideTitleWindow}
            selectedBlockId={selectedTitleBlockId}
            onSelectBlock={onSelectTitleBlock}
            onTogglePinPreview={onToggleTitlePinPreview}
            onJumpToCard={onJumpToTitleCard}
            previewTextMotion={previewTextMotion}
            onTogglePreviewTextMotion={onTogglePreviewTextMotion}
            onUploadCharBgImages={onUploadCharBgImages}
            onChangeConfig={onChangeTitleCard}
            onChangeText={onChangeTitleCardText}
            onFillFromSongInfo={onFillTitleFromSongInfo}
            onMatchLyricsStyle={onMatchTitleToLyricsStyle}
            onReset={onResetTitleCard}
          />
        )}

        {activeSubTab === "endCard" && (
          <CardControls
            variant="end"
            config={endCard}
            text={endCardText}
            timing={endCardTiming}
            deadAir={deadAir}
            aspectRatio={aspectRatio}
            charBgAssets={charBgAssets}
            isPlaying={isPlaying}
            isPinnedPreview={endCardPinPreview}
            isOutsideWindowWhilePaused={isOutsideEndWindow}
            selectedBlockId={selectedEndBlockId}
            onSelectBlock={onSelectEndBlock}
            onTogglePinPreview={onToggleEndPinPreview}
            onJumpToCard={onJumpToEndCard}
            previewTextMotion={previewTextMotion}
            onTogglePreviewTextMotion={onTogglePreviewTextMotion}
            onUploadCharBgImages={onUploadCharBgImages}
            onChangeConfig={onChangeEndCard}
            onChangeText={onChangeEndCardText}
            onFillFromSongInfo={onFillEndFromSongInfo}
            onMatchTitleCardStyle={onMatchEndToTitleCardStyle}
            onMatchLyricsStyle={onMatchEndToLyricsStyle}
            onReset={onResetEndCard}
          />
        )}

        {activeSubTab === "lyrics" &&
          (!lyricsVisible ? (
            <EmptyLayerCard
              icon={<FileText className="h-4 w-4 text-[#FF6600]" />}
              title="Lyrics Layer is Hidden"
              description="Timed lyrics & subtitles are currently hidden in both Preview and MP4 Export."
              actionLabel="Enable Lyrics"
              accent="orange"
              onEnable={() => onChangeStyle({ enabled: true })}
            />
          ) : (
            <div>
              {/* 1. Display Mode & Typography (Essential — open by default) */}
              <InspectorSection
                title="Display & Typography"
                defaultOpen
                badge={`${DISPLAY_MODE_LABELS[style.displayMode]} · ${style.fontSizePx}px`}
              >
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: "single", label: "Current", desc: "Active only" },
                      { id: "current-next", label: "Curr + Next", desc: "2 lines" },
                      { id: "three-line", label: "Prev + Curr + Next", desc: "3 lines" },
                      { id: "videoke-2line", label: "Videoke 2-Line", desc: "Fixed top/bot" },
                    ] as Array<{ id: DisplayMode; label: string; desc: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onChangeStyle({ displayMode: mode.id })}
                      className={`rounded-md border px-2 py-1.5 text-left transition ${
                        style.displayMode === mode.id
                          ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                          : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555]"
                      }`}
                    >
                      <div className="truncate text-[11px] font-semibold">{mode.label}</div>
                      <div className="text-[10px] text-neutral-400">{mode.desc}</div>
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <span className="block text-[11px] text-neutral-400">Font Family</span>
                  <FontPicker
                    value={style.fontFamily}
                    onChange={(fontFamily) => onChangeStyle({ fontFamily })}
                    ariaLabel="Lyrics Font Family"
                  />
                </div>

                <SliderInput
                  label="Font Size"
                  value={style.fontSizePx}
                  min={28}
                  max={96}
                  step={2}
                  suffix="px"
                  onChange={(fontSizePx) => onChangeStyle({ fontSizePx: Math.round(fontSizePx) })}
                />

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeStyle({ bold: !style.bold })}
                    className={`flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition ${
                      style.bold
                        ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                        : "border-[#363636] bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                    Bold
                  </button>

                  <div className="flex overflow-hidden rounded border border-[#363636]">
                    {(
                      [
                        { id: "left", icon: AlignLeft },
                        { id: "center", icon: AlignCenter },
                        { id: "right", icon: AlignRight },
                      ] as Array<{ id: TextAlign; icon: typeof AlignLeft }>
                    ).map(({ id, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onChangeStyle({ align: id })}
                        className={`p-1.5 transition ${
                          style.align === id
                            ? "bg-[#3771C8] text-white"
                            : "bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
                        }`}
                        title={`Align ${id}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                  </div>
                </div>

                {style.karaokeEnabled ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-neutral-400">Unsung Text Color</span>
                      <span className="text-[10px] text-neutral-500">
                        Sweeps into Sung Color
                      </span>
                    </div>
                    <ColorHexInput
                      value={style.textColor}
                      fallback="#ffffff"
                      onChange={(textColor) => onChangeStyle({ textColor })}
                      title="Unsung lyric color"
                      swatchClassName="h-7 w-9 shrink-0 rounded"
                      inputClassName="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    />
                  </div>
                ) : (
                  <>
                    <ColorFillControl
                      label="Text Color"
                      colorMode={style.textColorMode || "solid"}
                      solidColor={style.textColor}
                      gradientColors={
                        style.textGradientColors || DEFAULT_LYRICS_STYLE.textGradientColors
                      }
                      gradientDirection={style.textGradientDirection || "horizontal"}
                      defaultGradientColors={DEFAULT_LYRICS_STYLE.textGradientColors}
                      onChangeMode={(mode) => onChangeStyle({ textColorMode: mode })}
                      onChangeSolidColor={(hex) => onChangeStyle({ textColor: hex })}
                      onChangeGradientColors={(colors) =>
                        onChangeStyle({ textGradientColors: colors })
                      }
                      onChangeGradientDirection={(dir) =>
                        onChangeStyle({ textGradientDirection: dir })
                      }
                    />
                    {style.textColorMode === "gradient" && showInactiveControls && (
                      <div className="text-[10px] text-neutral-400">
                        Gradient applies to active line; Prev/Next lines stay dimmed solid.
                      </div>
                    )}
                  </>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <SliderInput
                    label="Max Width"
                    value={style.maxWidthPct}
                    min={0.4}
                    max={0.94}
                    step={0.02}
                    displayScale={100}
                    suffix="%"
                    inputWidthClass="w-11"
                    onChange={(maxWidthPct) => onChangeStyle({ maxWidthPct })}
                  />
                  <SliderInput
                    label="Letter Space"
                    value={style.letterSpacingPx ?? 0}
                    min={-8}
                    max={32}
                    step={0.5}
                    decimals={1}
                    suffix="px"
                    inputWidthClass="w-11"
                    onChange={(letterSpacingPx) => onChangeStyle({ letterSpacingPx })}
                  />
                </div>

                <label
                  className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none"
                  title="Render emojis as monochrome outlines matching your text color, gradient, and stroke in both Preview and Export."
                >
                  <span className="text-[11px] text-neutral-300">Monochrome Emojis</span>
                  <input
                    type="checkbox"
                    checked={style.monochromeEmoji !== false}
                    onChange={(e) => onChangeStyle({ monochromeEmoji: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#3771C8]"
                  />
                </label>
              </InspectorSection>

              {/* 2. Motion & Transitions (Collapsed with live badge) */}
              <InspectorSection title="Motion & Transitions" badge={lyricsMotionBadge}>
                <TransitionDropdownControls
                  mode="lyrics"
                  transitionEffect={style.transitionEffect}
                  transitionMs={style.transitionMs}
                  transitionOptions={style.transitionOptions}
                  maxTransitionMs={1500}
                  disabled={isVideokeTwoLine}
                  disabledNote="Videoke 2-Line keeps Top and Bottom lines fixed in place and cross-fades cleanly between alternating cues."
                  onChangeTransitionEffect={(transitionEffect) =>
                    onChangeStyle({ transitionEffect })
                  }
                  onChangeTransitionMs={(ms) => onChangeStyle({ transitionMs: ms, fadeMs: ms })}
                  onChangeTransitionOptions={(transitionOptions) =>
                    onChangeStyle({ transitionOptions })
                  }
                />

                {isVideokeTwoLine && (
                  <SliderInput
                    label="Crossfade Speed"
                    value={style.transitionMs}
                    min={100}
                    max={600}
                    step={20}
                    nudgeStep={10}
                    suffix="ms"
                    inputWidthClass="w-13"
                    onChange={(ms) => {
                      const rounded = Math.round(ms);
                      onChangeStyle({ transitionMs: rounded, fadeMs: rounded });
                    }}
                  />
                )}

                {showInactiveControls && (
                  <SliderInput
                    label={isVideokeTwoLine ? "Waiting Line Opacity" : "Prev / Next Opacity"}
                    value={style.inactiveOpacity}
                    min={0.2}
                    max={1}
                    step={0.05}
                    displayScale={100}
                    suffix="%"
                    onChange={(inactiveOpacity) => onChangeStyle({ inactiveOpacity })}
                  />
                )}

                <div className="border-t border-white/[0.07] pt-2.5">
                  <IdleEffectControls
                    label="Still / Idle Effect"
                    idleEffect={style.idleEffect}
                    onChange={(idleEffect) => onChangeStyle({ idleEffect })}
                  />
                </div>

                {onTogglePreviewTextMotion && (
                  <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-white/[0.07] pt-2 select-none">
                    <span className="text-[11px] text-neutral-300">
                      Preview idle motion while paused
                    </span>
                    <input
                      type="checkbox"
                      checked={previewTextMotion}
                      onChange={onTogglePreviewTextMotion}
                      className="h-3.5 w-3.5 accent-[#FF6600]"
                    />
                  </label>
                )}
              </InspectorSection>

              {/* 3. Karaoke / Videoke (Collapsed with live badge) */}
              <InspectorSection title="Karaoke / Videoke" badge={karaokeBadge}>
                <KaraokeControls style={style} onChangeStyle={onChangeStyle} />
              </InspectorSection>

              {/* 3b. Instrumental Break Indicator (Collapsed, off by default) */}
              <InspectorSection title="Instrumental Break" badge={instrumentalBreakBadge}>
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                    <span className="text-[11px] font-medium text-neutral-300">
                      Show during long vocal breaks
                    </span>
                    <input
                      type="checkbox"
                      checked={ibCfg.enabled}
                      onChange={(e) =>
                        onChangeStyle({
                          instrumentalBreak: { ...ibCfg, enabled: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#FF6600]"
                    />
                  </label>

                  {!ibCfg.enabled ? (
                    <p className="text-[10px] leading-relaxed text-neutral-400">
                      Displays a subtle pulsing indicator (music notes, dots, rock solo, rap beat
                      break, or custom emoji) when instruments play with no vocals.
                    </p>
                  ) : (
                    <div className="space-y-2.5 border-t border-white/[0.07] pt-2.5">
                      <div className="grid grid-cols-2 gap-1">
                        {INSTRUMENTAL_BREAK_PRESETS.map((preset) => {
                          const active = ibCfg.style === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={preset.description}
                              onClick={() =>
                                onChangeStyle({
                                  instrumentalBreak: { ...ibCfg, style: preset.id },
                                })
                              }
                              className={`rounded-md border px-2 py-1.5 text-left transition ${
                                active
                                  ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                                  : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555]"
                              }`}
                            >
                              <div className="truncate text-[10px] font-semibold">
                                {preset.label}
                              </div>
                              <div className="truncate text-[11px] text-neutral-400">
                                {preset.id === "custom"
                                  ? ibCfg.customText.trim() || "Custom text"
                                  : preset.previewText}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {ibCfg.style === "custom" && (
                        <label className="block space-y-1">
                          <span className="text-[11px] text-neutral-400">
                            Custom Text / Emoji
                          </span>
                          <input
                            type="text"
                            maxLength={60}
                            value={ibCfg.customText}
                            onChange={(e) =>
                              onChangeStyle({
                                instrumentalBreak: { ...ibCfg, customText: e.target.value },
                              })
                            }
                            placeholder="e.g. ♪ ♪ ♪, 🎸 Solo, 🎹..."
                            className="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
                          />
                        </label>
                      )}

                      <SliderInput
                        label="Min Break Gap"
                        value={ibCfg.minGapSec}
                        min={INSTRUMENTAL_BREAK_MIN_GAP}
                        max={INSTRUMENTAL_BREAK_MAX_GAP}
                        step={0.5}
                        decimals={1}
                        suffix="s"
                        onChange={(minGapSec) =>
                          onChangeStyle({
                            instrumentalBreak: {
                              ...ibCfg,
                              minGapSec: Number(minGapSec.toFixed(1)),
                            },
                          })
                        }
                      />

                      <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                        <span className="text-[11px] text-neutral-300">
                          Also show during long intro
                        </span>
                        <input
                          type="checkbox"
                          checked={ibCfg.showInIntro}
                          onChange={(e) =>
                            onChangeStyle({
                              instrumentalBreak: { ...ibCfg, showInIntro: e.target.checked },
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#3771C8]"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </InspectorSection>

              {/* 4. Cutout Background (Collapsed with live badge) */}
              <InspectorSection title="Cutout Background" badge={lyricsCutoutBadge}>
                <CharBgControls
                  title="Lyrics Cutout Background"
                  config={style.charBackground}
                  sampleText={sampleLyricText}
                  charBgAssets={charBgAssets}
                  onUploadCharBgImages={onUploadCharBgImages}
                  onChange={(charBackground) => onChangeStyle({ charBackground })}
                />
              </InspectorSection>

              {/* 5. Stroke, Shadow & Box (Collapsed with live badge) */}
              <InspectorSection title="Stroke, Shadow & Box" badge={lyricsStrokeBadge}>
                <StrokeShadowBoxControls values={style} onChange={onChangeStyle} />
              </InspectorSection>

              {/* 6. Position (Collapsed with live badge) */}
              <InspectorSection
                title="Position"
                badge={`${Math.round(style.x * 100)}%, ${Math.round(style.y * 100)}%`}
              >
                <PositionControls
                  x={style.x}
                  y={style.y}
                  presets={lyricsPresets}
                  onChange={(pos) => onChangeStyle(pos)}
                />
              </InspectorSection>

              {/* Scoped Reset: Lyrics Style only */}
              <div className="pt-3">
                <button
                  type="button"
                  onClick={onResetLyricsStyle}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#363636] bg-[#1a1a1a] py-2 text-[11px] text-neutral-300 transition hover:border-[#FF6600] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Lyrics Style
                </button>
              </div>
            </div>
          ))}

        {activeSubTab === "visualizer" &&
          (!visualizer.enabled ? (
            <EmptyLayerCard
              icon={<Activity className="h-4 w-4 text-[#00AA00]" />}
              title="Audio Visualizer is Off"
              description="Add a live reactive audio waveform, spectrum bars, or radial ring that responds to your track."
              actionLabel="Enable Visualizer"
              accent="green"
              onEnable={() => onChangeVisualizer({ enabled: true })}
            />
          ) : (
            <div>
              {/* 1. Style & Colors (Essential — open by default) */}
              <InspectorSection title="Style & Colors" defaultOpen badge={vizStyleLabel}>
                <div className="grid grid-cols-3 gap-1">
                  {VISUALIZER_STYLE_OPTIONS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onChangeVisualizer({ style: v.id })}
                      title={v.description}
                      className={`truncate rounded border px-1.5 py-1.5 text-[11px] font-medium transition ${
                        visualizer.style === v.id
                          ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                          : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555] hover:text-white"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-neutral-400">Visual Detail</span>
                  <div className="grid grid-cols-2 gap-1">
                    {VISUALIZER_DETAIL_OPTIONS.map((opt) => {
                      const active = (visualizer.detailMode ?? "smooth") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeVisualizer({ detailMode: opt.id })}
                          title={opt.description}
                          className={`rounded border py-1 text-[11px] font-medium transition ${
                            active
                              ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                              : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555] hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ColorFillControl
                  label="Wave Colors"
                  colorMode={visualizer.colorMode || "gradient"}
                  solidColor={visualizer.color}
                  gradientColors={visualizer.gradientColors}
                  gradientDirection={visualizer.gradientDirection}
                  defaultGradientColors={DEFAULT_VISUALIZER_CONFIG.gradientColors}
                  onChangeMode={(mode) => onChangeVisualizer({ colorMode: mode })}
                  onChangeSolidColor={(hex) => onChangeVisualizer({ color: hex })}
                  onChangeGradientColors={(colors) =>
                    onChangeVisualizer({ gradientColors: colors })
                  }
                  onChangeGradientDirection={(dir) =>
                    onChangeVisualizer({ gradientDirection: dir })
                  }
                />
              </InspectorSection>

              {/* 2. Size & Opacity */}
              <InspectorSection
                title="Size & Opacity"
                badge={`${Math.round(visualizer.widthPct * 100)}×${Math.round(
                  visualizer.heightPct * 100
                )}% · ${Math.round(visualizer.opacity * 100)}%`}
              >
                <div className="grid grid-cols-2 gap-2">
                  <SliderInput
                    label="Width"
                    value={visualizer.widthPct}
                    min={0.2}
                    max={1}
                    step={0.01}
                    displayScale={100}
                    suffix="%"
                    inputWidthClass="w-11"
                    onChange={(widthPct) => onChangeVisualizer({ widthPct })}
                  />

                  <SliderInput
                    label="Height"
                    value={visualizer.heightPct}
                    min={0.05}
                    max={VISUALIZER_MAX_HEIGHT_PCT}
                    step={0.01}
                    displayScale={100}
                    suffix="%"
                    inputWidthClass="w-11"
                    onChange={(heightPct) => onChangeVisualizer({ heightPct })}
                  />
                </div>

                <SliderInput
                  label="Opacity"
                  value={visualizer.opacity}
                  min={0.1}
                  max={1}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={(opacity) => onChangeVisualizer({ opacity })}
                />
              </InspectorSection>

              {/* 3. Position */}
              <InspectorSection
                title="Position"
                badge={`${Math.round(visualizer.x * 100)}%, ${Math.round(visualizer.y * 100)}%`}
              >
                <PositionControls
                  x={visualizer.x}
                  y={visualizer.y}
                  presets={visualizerPresets}
                  onChange={(pos) => onChangeVisualizer(pos)}
                />
              </InspectorSection>

              {/* 4. Card Visibility Crossfade */}
              <InspectorSection title="Card Visibility" badge={vizCardVisBadge}>
                <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                  <span className="text-[11px] text-neutral-300">Hide during Title Card</span>
                  <input
                    type="checkbox"
                    checked={Boolean(visualizer.hideDuringTitleCard)}
                    onChange={(e) =>
                      onChangeVisualizer({ hideDuringTitleCard: e.target.checked })
                    }
                    className="h-3.5 w-3.5 shrink-0 accent-[#FF6600]"
                  />
                </label>
                {visualizer.hideDuringTitleCard &&
                  titleCard.enabled &&
                  titleCard.behavior === "always" && (
                    <div className="text-[10px] text-amber-300/90">
                      Ignored while Title Card is set to Always Show.
                    </div>
                  )}
                <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                  <span className="text-[11px] text-neutral-300">Hide during End Card</span>
                  <input
                    type="checkbox"
                    checked={Boolean(visualizer.hideDuringEndCard)}
                    onChange={(e) => onChangeVisualizer({ hideDuringEndCard: e.target.checked })}
                    className="h-3.5 w-3.5 shrink-0 accent-[#FF6600]"
                  />
                </label>
              </InspectorSection>

              {/* Scoped Reset: Visualizer only */}
              <div className="pt-3">
                <button
                  type="button"
                  onClick={onResetVisualizer}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#363636] bg-[#1a1a1a] py-2 text-[11px] text-neutral-300 transition hover:border-[#FF6600] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Visualizer
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
});
