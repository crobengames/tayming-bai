import { memo, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Bookmark,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import {
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  VISUALIZER_DETAIL_OPTIONS,
  VISUALIZER_MAX_HEIGHT_PCT,
  VISUALIZER_STYLE_OPTIONS,
  type AspectRatio,
  type DisplayMode,
  type EndCardConfig,
  type LyricsStyleConfig,
  type MediaAsset,
  type PresetSummary,
  type TextAlign,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import {
  computeLyricsPositionPresets,
  computeVisualizerPositionPresets,
} from "../shared/positionPresets";
import type {
  ResolvedEndCardTiming,
  ResolvedExportDeadAir,
  ResolvedTitleCardTiming,
} from "../shared/titleCard";
import { EndCardControls } from "./EndCardControls";
import { KaraokeControls } from "./KaraokeControls";
import { SliderInput } from "./SliderInput";
import { TitleCardControls } from "./TitleCardControls";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { FontPicker } from "./ui/FontPicker";
import { PositionControls } from "./ui/PositionControls";
import { IdleEffectControls, TransitionDropdownControls } from "./ui/TextEffectsControls";

export type StyleSubTab = "lyrics" | "titleCard" | "endCard" | "visualizer";

interface StylePanelProps {
  activeSubTab: StyleSubTab;
  onChangeSubTab: (tab: StyleSubTab) => void;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard: TitleCardConfig;
  titleCardText: TitleCardText;
  titleCardTiming: ResolvedTitleCardTiming;
  endCard: EndCardConfig;
  endCardText: TitleCardText;
  endCardTiming: ResolvedEndCardTiming;
  deadAir?: ResolvedExportDeadAir;
  aspectRatio: AspectRatio;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  sampleLyricText?: string;
  previewTextMotion?: boolean;
  onTogglePreviewTextMotion?: () => void;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  presets: PresetSummary[];
  defaultPresetId: string | null;
  isApplyingPreset: boolean;
  onQuickApplyPreset: (presetId: string) => void;
  onOpenPresetsModal: (focusSave?: boolean) => void;
  onChangeStyle: (patch: Partial<LyricsStyleConfig>) => void;
  onChangeVisualizer: (patch: Partial<VisualizerConfig>) => void;
  onChangeTitleCard: (patch: Partial<TitleCardConfig>) => void;
  onChangeTitleCardText: (patch: Partial<TitleCardText>) => void;
  onFillTitleFromSongInfo: () => void;
  onMatchTitleToLyricsStyle: () => void;
  onResetTitleCard: () => void;
  onChangeEndCard: (patch: Partial<EndCardConfig>) => void;
  onChangeEndCardText: (patch: Partial<TitleCardText>) => void;
  onFillEndFromSongInfo: () => void;
  onMatchEndToTitleCardStyle: () => void;
  onMatchEndToLyricsStyle: () => void;
  onResetEndCard: () => void;
  onResetStyleAndVisualizer: () => void;
}

export const StylePanel = memo(function StylePanel({
  activeSubTab,
  onChangeSubTab,
  style,
  visualizer,
  titleCard,
  titleCardText,
  titleCardTiming,
  endCard,
  endCardText,
  endCardTiming,
  deadAir,
  aspectRatio,
  charBgAssets,
  sampleLyricText = "Your timed lyrics appear here",
  previewTextMotion = false,
  onTogglePreviewTextMotion,
  onUploadCharBgImages,
  presets,
  defaultPresetId,
  isApplyingPreset,
  onQuickApplyPreset,
  onOpenPresetsModal,
  onChangeStyle,
  onChangeVisualizer,
  onChangeTitleCard,
  onChangeTitleCardText,
  onFillTitleFromSongInfo,
  onMatchTitleToLyricsStyle,
  onResetTitleCard,
  onChangeEndCard,
  onChangeEndCardText,
  onFillEndFromSongInfo,
  onMatchEndToTitleCardStyle,
  onMatchEndToLyricsStyle,
  onResetEndCard,
  onResetStyleAndVisualizer,
}: StylePanelProps) {
  const showInactiveControls = style.displayMode !== "single";
  const isVideokeTwoLine = style.displayMode === "videoke-2line";
  const lyricsVisible = style.enabled !== false;

  const userPresets = useMemo(() => presets.filter((p) => !p.builtIn), [presets]);
  const builtInPresets = useMemo(() => presets.filter((p) => p.builtIn), [presets]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => defaultPresetId || presets[0]?.id || ""
  );

  useEffect(() => {
    if (!presets.length) return;
    if (!selectedPresetId || !presets.some((p) => p.id === selectedPresetId)) {
      setSelectedPresetId(defaultPresetId || presets[0].id);
    }
  }, [presets, defaultPresetId, selectedPresetId]);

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

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto pr-1 text-xs">
      {/* 0. Quick Preset Bar */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#262626] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Bookmark className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Preset</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenPresetsModal(true)}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-200 hover:border-[#00AA00] hover:text-white"
              title="Save current resolution, styles, visualizer, logo & background as a preset"
            >
              <Save className="h-3 w-3 text-[#00AA00]" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPresetsModal(false)}
              className="rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
              title="Manage presets & selective apply options"
            >
              Manage
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={selectedPresetId}
            onChange={(e) => setSelectedPresetId(e.target.value)}
            disabled={presets.length === 0 || isApplyingPreset}
            className="min-w-0 flex-1 rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none disabled:opacity-50"
            aria-label="Select preset"
          >
            {userPresets.length > 0 && (
              <optgroup label="My Presets">
                {userPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.isDefault ? `★ ${p.name}` : p.name} ({p.resolution} {p.aspectRatio})
                  </option>
                ))}
              </optgroup>
            )}
            {builtInPresets.length > 0 && (
              <optgroup label="Built-in Starters">
                {builtInPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.isDefault ? `★ ${p.name}` : p.name} ({p.resolution} {p.aspectRatio})
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <button
            type="button"
            disabled={!selectedPresetId || isApplyingPreset}
            onClick={() => {
              if (selectedPresetId) onQuickApplyPreset(selectedPresetId);
            }}
            className="flex shrink-0 items-center gap-1 rounded bg-[#3771C8] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2f62b0] disabled:opacity-45"
            title="Apply selected preset (undoable with Ctrl+Z)"
          >
            {isApplyingPreset && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>Apply</span>
          </button>
        </div>
      </section>

      {/* Style Sub-Tabs: Lyrics | Title | End | Visualizer */}
      <div
        className="grid grid-cols-4 gap-1 rounded-lg border border-[#434343] bg-[#1a1a1a] p-1"
        role="tablist"
        aria-label="Style sections"
      >
        {(
          [
            { id: "lyrics", label: "Lyrics", activeDot: lyricsVisible },
            { id: "titleCard", label: "Title", activeDot: Boolean(titleCard.enabled) },
            { id: "endCard", label: "End", activeDot: Boolean(endCard.enabled) },
            { id: "visualizer", label: "Visualizer", activeDot: Boolean(visualizer.enabled) },
          ] as Array<{ id: StyleSubTab; label: string; activeDot: boolean }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeSubTab === tab.id}
            onClick={() => onChangeSubTab(tab.id)}
            className={`flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition ${
              activeSubTab === tab.id
                ? "bg-[#3771C8] text-white shadow-sm"
                : "text-neutral-400 hover:bg-[#262626] hover:text-neutral-200"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                tab.activeDot
                  ? activeSubTab === tab.id
                    ? "bg-[#00FF66]"
                    : "bg-[#00AA00]"
                  : "bg-neutral-600"
              }`}
            />
            <span className="truncate">{tab.label}</span>
          </button>
        ))}
      </div>

      {activeSubTab === "titleCard" && (
        <TitleCardControls
          titleCard={titleCard}
          titleCardText={titleCardText}
          aspectRatio={aspectRatio}
          timing={titleCardTiming}
          deadAir={deadAir}
          charBgAssets={charBgAssets}
          previewTextMotion={previewTextMotion}
          onTogglePreviewTextMotion={onTogglePreviewTextMotion}
          onUploadCharBgImages={onUploadCharBgImages}
          onChangeTitleCard={onChangeTitleCard}
          onChangeTitleCardText={onChangeTitleCardText}
          onFillFromSongInfo={onFillTitleFromSongInfo}
          onMatchLyricsStyle={onMatchTitleToLyricsStyle}
          onResetTitleCard={onResetTitleCard}
        />
      )}

      {activeSubTab === "endCard" && (
        <EndCardControls
          endCard={endCard}
          endCardText={endCardText}
          aspectRatio={aspectRatio}
          timing={endCardTiming}
          deadAir={deadAir}
          charBgAssets={charBgAssets}
          previewTextMotion={previewTextMotion}
          onTogglePreviewTextMotion={onTogglePreviewTextMotion}
          onUploadCharBgImages={onUploadCharBgImages}
          onChangeEndCard={onChangeEndCard}
          onChangeEndCardText={onChangeEndCardText}
          onFillFromSongInfo={onFillEndFromSongInfo}
          onMatchTitleCardStyle={onMatchEndToTitleCardStyle}
          onMatchLyricsStyle={onMatchEndToLyricsStyle}
          onResetEndCard={onResetEndCard}
        />
      )}

      {activeSubTab === "lyrics" && (
        <>
      {/* 1. Lyrics Visibility Mode */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
            Lyrics Visibility
          </div>
          <button
            type="button"
            onClick={() => onChangeStyle({ enabled: !lyricsVisible })}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
              lyricsVisible
                ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={lyricsVisible ? "Hide lyrics/subtitles (Preview & Export)" : "Show lyrics/subtitles"}
            aria-label={lyricsVisible ? "Hide lyrics" : "Show lyrics"}
          >
            {lyricsVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{lyricsVisible ? "Visible" : "Hidden"}</span>
          </button>
        </div>
        {!lyricsVisible && (
          <div className="rounded border border-[#FF6600]/40 bg-[#FF6600]/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            Lyrics &amp; subtitles are hidden in both Preview and MP4 Export.
          </div>
        )}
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
              className={`rounded-md border px-2 py-2 text-left transition ${
                style.displayMode === mode.id
                  ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="truncate text-[11px] font-semibold">{mode.label}</div>
              <div className="text-[10px] text-neutral-400">{mode.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* 2. Transition & Still / Idle Effects */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Motion &amp; Transitions
        </div>

        <TransitionDropdownControls
          mode="lyrics"
          transitionEffect={style.transitionEffect}
          transitionMs={style.transitionMs}
          transitionOptions={style.transitionOptions}
          maxTransitionMs={1500}
          disabled={isVideokeTwoLine}
          disabledNote="Videoke 2-Line keeps Top and Bottom lines fixed in place and cross-fades cleanly between alternating cues."
          onChangeTransitionEffect={(transitionEffect) => onChangeStyle({ transitionEffect })}
          onChangeTransitionMs={(ms) => onChangeStyle({ transitionMs: ms, fadeMs: ms })}
          onChangeTransitionOptions={(transitionOptions) => onChangeStyle({ transitionOptions })}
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

        <div className="border-t border-[#363636] pt-2.5">
          <IdleEffectControls
            label="Still / Idle Effect"
            idleEffect={style.idleEffect}
            onChange={(idleEffect) => onChangeStyle({ idleEffect })}
          />
        </div>

        {onTogglePreviewTextMotion && (
          <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-[#363636] pt-2 select-none">
            <span className="text-[11px] text-neutral-300">Preview idle motion while paused</span>
            <input
              type="checkbox"
              checked={previewTextMotion}
              onChange={onTogglePreviewTextMotion}
              className="h-3.5 w-3.5 accent-[#FF6600]"
            />
          </label>
        )}
      </section>

      {/* 2b. Karaoke / Videoke Effect */}
      <KaraokeControls style={style} onChangeStyle={onChangeStyle} />

      {/* 3. Typography */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Typography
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
            className={`flex items-center gap-1.5 rounded border px-3 py-1.5 font-medium ${
              style.bold
                ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
            Bold
          </button>

          <div className="flex overflow-hidden rounded border border-[#434343]">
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
                className={`p-1.5 ${
                  style.align === id
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
                }`}
                title={`Align ${id}`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        </div>

        <SliderInput
          label="Max Text Width"
          value={style.maxWidthPct}
          min={0.4}
          max={0.94}
          step={0.02}
          displayScale={100}
          suffix="%"
          onChange={(maxWidthPct) => onChangeStyle({ maxWidthPct })}
        />

        <SliderInput
          label="Letter Spacing"
          value={style.letterSpacingPx ?? 0}
          min={-8}
          max={32}
          step={0.5}
          decimals={1}
          suffix="px"
          onChange={(letterSpacingPx) => onChangeStyle({ letterSpacingPx })}
        />

        <CharBgControls
          title="Lyrics Cutout Background"
          config={style.charBackground}
          sampleText={sampleLyricText}
          charBgAssets={charBgAssets}
          onUploadCharBgImages={onUploadCharBgImages}
          onChange={(charBackground) => onChangeStyle({ charBackground })}
        />

        <div className="border-t border-[#3b3b3b] pt-2">
          <label
            className="flex cursor-pointer items-center justify-between gap-2"
            title="Render emojis as monochrome outlines matching your text color, gradient, and stroke in both Preview and Export. Uncheck for full-color emojis."
          >
            <span className="text-[11px] font-medium text-neutral-300">
              Monochrome Emojis (Match Text)
            </span>
            <input
              type="checkbox"
              checked={style.monochromeEmoji !== false}
              onChange={(e) => onChangeStyle({ monochromeEmoji: e.target.checked })}
              className="h-4 w-4 accent-[#3771C8]"
            />
          </label>
        </div>
      </section>

      {/* 4. Lyrics Color, Stroke & Shadow */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Lyrics Color, Stroke &amp; Shadow
        </div>

        {style.karaokeEnabled ? (
          <label className="block space-y-1">
            <span className="text-[11px] text-neutral-400">Unsung Text Color</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={style.textColor}
                onChange={(e) => onChangeStyle({ textColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">{style.textColor}</span>
              <span className="ml-auto text-[10px] text-neutral-500">
                Sweeps into Sung Color above
              </span>
            </div>
          </label>
        ) : (
          <>
            <ColorFillControl
              label="Text Color"
              colorMode={style.textColorMode || "solid"}
              solidColor={style.textColor}
              gradientColors={style.textGradientColors || DEFAULT_LYRICS_STYLE.textGradientColors}
              gradientDirection={style.textGradientDirection || "horizontal"}
              defaultGradientColors={DEFAULT_LYRICS_STYLE.textGradientColors}
              onChangeMode={(mode) => onChangeStyle({ textColorMode: mode })}
              onChangeSolidColor={(hex) => onChangeStyle({ textColor: hex })}
              onChangeGradientColors={(colors) => onChangeStyle({ textGradientColors: colors })}
              onChangeGradientDirection={(dir) => onChangeStyle({ textGradientDirection: dir })}
            />

            {style.textColorMode === "gradient" && showInactiveControls && (
              <div className="text-[10px] text-neutral-400">
                Gradient applies to the active line; Prev/Next lines stay dimmed solid for readability.
              </div>
            )}
          </>
        )}

        {/* Stroke */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Stroke Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={style.outlineColor}
                onChange={(e) => onChangeStyle({ outlineColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">{style.outlineColor}</span>
            </div>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Shadow Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={style.shadowColor || "#000000"}
                onChange={(e) => onChangeStyle({ shadowColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">
                {style.shadowColor || "#000000"}
              </span>
            </div>
          </label>
        </div>

        <SliderInput
          label="Stroke Width"
          value={style.outlineWidth}
          min={0}
          max={8}
          step={0.5}
          decimals={2}
          nudgeStep={0.5}
          onChange={(outlineWidth) => onChangeStyle({ outlineWidth })}
        />

        <SliderInput
          label="Drop Shadow"
          value={style.shadowDepth}
          min={0}
          max={8}
          step={0.5}
          decimals={2}
          nudgeStep={0.5}
          onChange={(shadowDepth) => onChangeStyle({ shadowDepth })}
        />

        {/* Optional background box */}
        <div className="border-t border-[#3b3b3b] pt-2.5">
          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-[11px] font-medium text-neutral-300">Background Box</span>
            <input
              type="checkbox"
              checked={style.boxEnabled}
              onChange={(e) => onChangeStyle({ boxEnabled: e.target.checked })}
              className="h-4 w-4 accent-[#3771C8]"
            />
          </label>

          {style.boxEnabled && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={style.boxColor}
                  onChange={(e) => onChangeStyle({ boxColor: e.target.value })}
                  className="h-7 w-9 rounded"
                />
                <span className="font-mono text-[11px] text-neutral-300">{style.boxColor}</span>
              </div>
              <SliderInput
                label="Box Opacity"
                value={style.boxOpacity}
                min={0.1}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                onChange={(boxOpacity) => onChangeStyle({ boxOpacity })}
              />
            </div>
          )}
        </div>
      </section>

      {/* 5. Lyrics Position */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Lyrics Position
        </div>

        <PositionControls
          x={style.x}
          y={style.y}
          presets={lyricsPresets}
          onChange={(pos) => onChangeStyle(pos)}
        />
      </section>

      {/* Reset Lyrics */}
      <button
        type="button"
        onClick={onResetStyleAndVisualizer}
        className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-2 text-[11px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
      >
        <RotateCcw className="h-3 w-3" />
        Reset Lyrics &amp; Visualizer
      </button>
        </>
      )}

      {activeSubTab === "visualizer" && (
        <>
      {/* 6. Audio Visualizer */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Activity className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Audio Visualizer</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeVisualizer({ enabled: !visualizer.enabled })}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
              visualizer.enabled
                ? "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-200 hover:bg-[#00AA00]/30"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={visualizer.enabled ? "Hide visualizer (Preview & Export)" : "Show visualizer"}
            aria-label={visualizer.enabled ? "Hide visualizer" : "Show visualizer"}
          >
            {visualizer.enabled ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>{visualizer.enabled ? "Visible" : "Hidden"}</span>
          </button>
        </div>

        {visualizer.enabled && (
          <div className="space-y-2.5">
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
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a] hover:text-white"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-neutral-400">Visual Style</span>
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
                          : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a] hover:text-white"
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
              onChangeGradientColors={(colors) => onChangeVisualizer({ gradientColors: colors })}
              onChangeGradientDirection={(dir) => onChangeVisualizer({ gradientDirection: dir })}
            />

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

            <PositionControls
              x={visualizer.x}
              y={visualizer.y}
              presets={visualizerPresets}
              onChange={(pos) => onChangeVisualizer(pos)}
            />

            {/* Card Visibility Crossfade Toggles */}
            <div className="space-y-1.5 border-t border-[#3b3b3b] pt-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Card Visibility
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                <span className="text-[11px] text-neutral-300">Hide during Title Card</span>
                <input
                  type="checkbox"
                  checked={Boolean(visualizer.hideDuringTitleCard)}
                  onChange={(e) => onChangeVisualizer({ hideDuringTitleCard: e.target.checked })}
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
            </div>
          </div>
        )}
      </section>

      {/* Reset */}
      <button
        type="button"
        onClick={onResetStyleAndVisualizer}
        className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-2 text-[11px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
      >
        <RotateCcw className="h-3 w-3" />
        Reset Lyrics &amp; Visualizer
      </button>
        </>
      )}
    </div>
  );
});
