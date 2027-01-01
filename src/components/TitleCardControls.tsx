import { memo, useMemo } from "react";
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eye,
  EyeOff,
  Info,
  RotateCcw,
  Sparkles,
  Type,
  Wand2,
} from "lucide-react";
import {
  DEFAULT_TITLE_CARD_CONFIG,
  isAdvancedTransition,
  resolveCardSubtexts,
  type AspectRatio,
  type CardDeadAirMode,
  type CardHeightMode,
  type CardSubtextEntryOrder,
  type CardVerticalAlign,
  type MediaAsset,
  type TitleCardBehavior,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import { computeTitleCardPositionPresets } from "../shared/positionPresets";
import type { ResolvedExportDeadAir, ResolvedTitleCardTiming } from "../shared/titleCard";
import { SliderInput } from "./SliderInput";
import { CardSubtextsEditor } from "./ui/CardSubtextsEditor";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { FontPicker } from "./ui/FontPicker";
import { PositionControls } from "./ui/PositionControls";
import { IdleEffectControls, TransitionDropdownControls } from "./ui/TextEffectsControls";

interface TitleCardControlsProps {
  titleCard: TitleCardConfig;
  titleCardText: TitleCardText;
  aspectRatio: AspectRatio;
  timing: ResolvedTitleCardTiming;
  deadAir?: ResolvedExportDeadAir;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  previewTextMotion?: boolean;
  onTogglePreviewTextMotion?: () => void;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onChangeTitleCard: (patch: Partial<TitleCardConfig>) => void;
  onChangeTitleCardText: (patch: Partial<TitleCardText>) => void;
  onFillFromSongInfo: () => void;
  onMatchLyricsStyle: () => void;
  onResetTitleCard: () => void;
}

const BEHAVIOR_OPTIONS: Array<{
  id: TitleCardBehavior;
  label: string;
  desc: string;
}> = [
  { id: "auto", label: "Before Lyrics", desc: "Auto intro" },
  { id: "manual", label: "Manual", desc: "Set duration" },
  { id: "always", label: "Always Show", desc: "Full video" },
];

export const TitleCardControls = memo(function TitleCardControls({
  titleCard,
  titleCardText,
  aspectRatio,
  timing,
  deadAir,
  charBgAssets,
  previewTextMotion = false,
  onTogglePreviewTextMotion,
  onUploadCharBgImages,
  onChangeTitleCard,
  onChangeTitleCardText,
  onFillFromSongInfo,
  onMatchLyricsStyle,
  onResetTitleCard,
}: TitleCardControlsProps) {
  const subtexts = useMemo(() => resolveCardSubtexts(titleCardText), [titleCardText]);
  const positionPresets = useMemo(
    () =>
      computeTitleCardPositionPresets({
        aspectRatio,
        titleFontSizePx: titleCard.titleFontSizePx,
        subtextFontSizePx: titleCard.subtextFontSizePx,
        subtextGapPx: titleCard.subtextGapPx,
        hasSubtext: subtexts.some((s) => s.text.trim().length > 0),
      }),
    [
      aspectRatio,
      titleCard.titleFontSizePx,
      titleCard.subtextFontSizePx,
      titleCard.subtextGapPx,
      subtexts,
    ]
  );

  const isVisible = Boolean(titleCard.enabled);

  return (
    <div className="space-y-3.5 text-xs">
      {/* 1. Visibility & Master Toggle */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Type className="h-3.5 w-3.5 text-[#3771C8]" />
            <span>Title Card</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeTitleCard({ enabled: !isVisible })}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
              isVisible
                ? "border-[#3771C8]/70 bg-[#3771C8]/20 text-blue-100 hover:bg-[#3771C8]/30"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={
              isVisible
                ? "Hide title card (Preview & Export)"
                : "Enable optional title card (Preview & Export)"
            }
          >
            {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{isVisible ? "Visible" : "Hidden"}</span>
          </button>
        </div>

        {!isVisible && (
          <p className="text-[11px] leading-relaxed text-neutral-400">
            Optional intro or persistent title overlay with a main title and subtext. Enable above
            to display it in Preview and MP4 Export.
          </p>
        )}
      </section>

      {isVisible && (
        <>
          {/* 2. Content (Song-level text shared across aspect ratios) */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Content
              </div>
              <button
                type="button"
                onClick={onFillFromSongInfo}
                className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Fill Main Title and Subtext from Export Song Title & Artist"
              >
                <Sparkles className="h-3 w-3 text-[#FF6600]" />
                <span>Fill from Song Info</span>
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-300">Main Title</span>
              <textarea
                rows={2}
                value={titleCardText.title}
                onChange={(e) => onChangeTitleCardText({ title: e.target.value })}
                placeholder="Song title..."
                className="w-full resize-y rounded border border-[#434343] bg-[#1a1a1a] px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
              />
            </label>

            {!timing.hasContent && (
              <div className="flex items-start gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] px-2.5 py-1.5 text-[11px] text-neutral-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
                <span>Enter a Main Title or add a Subtext to render the Title Card on export.</span>
              </div>
            )}
          </section>

          {/* 3. Behavior, Timing & Transitions */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              Timing &amp; Behavior
            </div>

            <div className="grid grid-cols-3 gap-1">
              {BEHAVIOR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTitleCard({ behavior: opt.id })}
                  className={`rounded-md border px-2 py-1.5 text-left transition ${
                    titleCard.behavior === opt.id
                      ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="truncate text-[11px] font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-neutral-400">{opt.desc}</div>
                </button>
              ))}
            </div>

            {titleCard.behavior === "auto" && (
              <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
                <SliderInput
                  label="Min Display Time"
                  value={titleCard.minDurationSec}
                  min={0.5}
                  max={10}
                  step={0.5}
                  decimals={1}
                  suffix="s"
                  onChange={(minDurationSec) =>
                    onChangeTitleCard({ minDurationSec: Number(minDurationSec.toFixed(2)) })
                  }
                />

                <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none">
                  <span className="text-[11px] text-neutral-300">
                    Hide if intro before lyrics is too short
                  </span>
                  <input
                    type="checkbox"
                    checked={titleCard.skipIfIntroTooShort}
                    onChange={(e) => onChangeTitleCard({ skipIfIntroTooShort: e.target.checked })}
                    className="h-3.5 w-3.5 shrink-0 accent-[#3771C8]"
                  />
                </label>

                {timing.firstCueRelSec !== null ? (
                  <div className="text-[10px] text-neutral-400">
                    First lyric at <span className="font-mono text-neutral-200">{timing.firstCueRelSec.toFixed(1)}s</span>
                    {timing.shouldRender ? (
                      <>
                        {" "}• Title exits by{" "}
                        <span className="font-mono text-neutral-200">
                          {timing.durationSec.toFixed(1)}s
                        </span>
                      </>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[10px] text-neutral-400">
                    No active lyrics in clip — defaults to {timing.durationSec.toFixed(1)}s intro.
                  </div>
                )}
              </div>
            )}

            {titleCard.behavior === "manual" && (
              <div className="space-y-1.5 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
                <SliderInput
                  label="Display Duration"
                  value={titleCard.manualDurationSec}
                  min={0.5}
                  max={30}
                  step={0.5}
                  decimals={1}
                  suffix="s"
                  onChange={(manualDurationSec) =>
                    onChangeTitleCard({ manualDurationSec: Number(manualDurationSec.toFixed(2)) })
                  }
                />
              </div>
            )}

            {titleCard.behavior === "always" && (
              <div className="rounded border border-[#3a3a3a] bg-[#1e1e1e] px-2.5 py-1.5 text-[10px] text-neutral-400">
                Stays visible for the entire video. Drag or use Position Presets below to place it
                clear of your lyrics.
              </div>
            )}

            {/* Optional Silent Dead Air Before Music */}
            {titleCard.behavior !== "always" && (
              <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-neutral-300">
                    Dead Air Before Music
                  </span>
                  <span className="text-[10px] text-neutral-500">Optional</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: "none", label: "Off", desc: "Default" },
                      { id: "auto-fit", label: "Auto-Fit", desc: "Only needed" },
                      { id: "fixed", label: "Fixed", desc: "Set silence" },
                    ] as Array<{ id: CardDeadAirMode; label: string; desc: string }>
                  ).map((opt) => {
                    const active = (titleCard.introDeadAirMode ?? "none") === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeTitleCard({ introDeadAirMode: opt.id })}
                        className={`rounded border px-1.5 py-1 text-left transition ${
                          active
                            ? "border-[#3771C8] bg-[#3771C8]/20 text-white"
                            : "border-[#434343] bg-[#161616] text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
                        }`}
                      >
                        <div className="truncate text-[10px] font-semibold">{opt.label}</div>
                        <div className="truncate text-[9px] text-neutral-400">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {titleCard.introDeadAirMode === "fixed" && (
                  <SliderInput
                    label="Silent Intro"
                    value={titleCard.introDeadAirSec ?? 3.0}
                    min={0.5}
                    max={15}
                    step={0.5}
                    decimals={1}
                    suffix="s"
                    onChange={(introDeadAirSec) =>
                      onChangeTitleCard({ introDeadAirSec: Number(introDeadAirSec.toFixed(2)) })
                    }
                  />
                )}

                {titleCard.introDeadAirMode && titleCard.introDeadAirMode !== "none" && deadAir && (
                  <div className="text-[10px] text-neutral-400">
                    {deadAir.introDeadAirSec > 0.01 ? (
                      <>
                        Adds{" "}
                        <span className="font-mono text-emerald-300">
                          +{deadAir.introDeadAirSec.toFixed(2)}s
                        </span>{" "}
                        silent dead air before music so the Title Card fits cleanly.
                      </>
                    ) : (
                      <>0.0s dead air needed — your song&apos;s natural intro already fits the card.</>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Skipped notice */}
            {timing.skipped && timing.skipReason === "intro-too-short" && (
              <div className="flex items-start gap-2 rounded border border-[#3771C8]/50 bg-[#3771C8]/15 px-2.5 py-2 text-[11px] text-blue-100">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Title Card skipped (short intro)</div>
                  <div className="text-[10px] text-blue-200/90">
                    Available intro ({(timing.availableIntroSec ?? 0).toFixed(1)}s) is shorter than
                    Min Display Time ({titleCard.minDurationSec.toFixed(1)}s). Uncheck &ldquo;Hide
                    if intro is too short&rdquo; or switch to Manual / Always Show to display it.
                  </div>
                </div>
              </div>
            )}

            {/* Overlap warning */}
            {timing.overlapsLyrics && !timing.skipped && (
              <div className="flex items-start gap-2 rounded border border-amber-500/60 bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <div className="space-y-0.5">
                  <div className="font-semibold">Overlaps with lyrics</div>
                  <div className="text-[10px] text-amber-200/90">
                    The title card stays visible after lyric #1 begins
                    {timing.firstCueRelSec !== null
                      ? ` (${timing.firstCueRelSec.toFixed(1)}s)`
                      : ""}
                    . Reposition it away from lyrics or shorten its exit timing if you want them
                    separated.
                  </div>
                </div>
              </div>
            )}

            {/* Transitions & Still / Idle Effect */}
            <div className="space-y-2.5 border-t border-[#3b3b3b] pt-2.5">
              <TransitionDropdownControls
                mode="card"
                transitionEffect={titleCard.transitionEffect}
                transitionMs={titleCard.transitionMs}
                transitionOptions={titleCard.transitionOptions}
                onChangeTransitionEffect={(nextEff) =>
                  onChangeTitleCard({
                    transitionEffect: nextEff,
                    ...(isAdvancedTransition(nextEff) ? { animateIn: true } : {}),
                  })
                }
                onChangeTransitionMs={(transitionMs) => onChangeTitleCard({ transitionMs })}
                onChangeTransitionOptions={(transitionOptions) =>
                  onChangeTitleCard({ transitionOptions })
                }
                extraBottomSlot={
                  <div className="space-y-2">
                    {titleCard.transitionEffect !== "none" && (
                      <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                        <span className="text-[11px] text-neutral-300">Animate in at start</span>
                        <input
                          type="checkbox"
                          checked={titleCard.animateIn}
                          onChange={(e) => onChangeTitleCard({ animateIn: e.target.checked })}
                          className="h-3.5 w-3.5 accent-[#3771C8]"
                        />
                      </label>
                    )}

                    {/* Subtext Entry Sequencing */}
                    <div className="space-y-1.5 border-t border-[#343434] pt-2">
                      <span className="block text-[11px] font-medium text-neutral-300">
                        Subtext Entry Order
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            { id: "together", label: "With Title" },
                            { id: "sequential", label: "One After Another" },
                          ] as Array<{ id: CardSubtextEntryOrder; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onChangeTitleCard({
                                subtextEntryOrder: opt.id,
                                ...(opt.id === "sequential" && titleCard.transitionEffect !== "none"
                                  ? { animateIn: true }
                                  : {}),
                              })
                            }
                            className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                              (titleCard.subtextEntryOrder ?? "together") === opt.id
                                ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                                : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {titleCard.subtextEntryOrder === "sequential" && (
                        <SliderInput
                          label="Pause Between"
                          value={titleCard.subtextSequenceGapMs ?? 0}
                          min={-500}
                          max={2000}
                          step={50}
                          nudgeStep={25}
                          suffix="ms"
                          inputWidthClass="w-14"
                          onChange={(subtextSequenceGapMs) =>
                            onChangeTitleCard({
                              subtextSequenceGapMs: Math.round(subtextSequenceGapMs),
                            })
                          }
                        />
                      )}
                    </div>
                  </div>
                }
              />

              <div className="border-t border-[#343434] pt-2.5">
                <IdleEffectControls
                  label="Main Title Still / Idle Effect"
                  idleEffect={titleCard.idleEffect}
                  onChange={(idleEffect) => onChangeTitleCard({ idleEffect })}
                />
              </div>

              {onTogglePreviewTextMotion && (
                <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-[#343434] pt-2 select-none">
                  <span className="text-[11px] text-neutral-300">Preview idle motion while paused</span>
                  <input
                    type="checkbox"
                    checked={previewTextMotion}
                    onChange={onTogglePreviewTextMotion}
                    className="h-3.5 w-3.5 accent-[#FF6600]"
                  />
                </label>
              )}
            </div>
          </section>

          {/* 4. Typography & Layout */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Typography
              </div>
              <button
                type="button"
                onClick={onMatchLyricsStyle}
                className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Copy font, colors, stroke, shadow, and box from Lyrics Style"
              >
                <Wand2 className="h-3 w-3 text-[#3771C8]" />
                <span>Match Lyrics Style</span>
              </button>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-neutral-400">Font Family</span>
              <FontPicker
                value={titleCard.fontFamily}
                onChange={(fontFamily) => onChangeTitleCard({ fontFamily })}
                ariaLabel="Title Card Font Family"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-400">Alignment</span>
              <div className="flex overflow-hidden rounded border border-[#434343]">
                {(
                  [
                    { id: "left", icon: AlignLeft },
                    { id: "center", icon: AlignCenter },
                    { id: "right", icon: AlignRight },
                  ] as const
                ).map(({ id, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeTitleCard({ align: id })}
                    className={`p-1.5 ${
                      titleCard.align === id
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
              value={titleCard.maxWidthPct}
              min={0.35}
              max={0.95}
              step={0.02}
              displayScale={100}
              suffix="%"
              onChange={(maxWidthPct) => onChangeTitleCard({ maxWidthPct })}
            />

            <label
              className="flex cursor-pointer items-center justify-between gap-2"
              title="Render emojis as monochrome outlines matching your text color, gradient, and stroke in both Preview and Export. Uncheck for full-color emojis."
            >
              <span className="text-[11px] font-medium text-neutral-300">
                Monochrome Emojis (Match Text)
              </span>
              <input
                type="checkbox"
                checked={titleCard.monochromeEmoji !== false}
                onChange={(e) => onChangeTitleCard({ monochromeEmoji: e.target.checked })}
                className="h-4 w-4 accent-[#3771C8]"
              />
            </label>

            {/* Main Title Styling */}
            <div className="space-y-2 border-t border-[#3b3b3b] pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-neutral-200">Main Title</span>
                <button
                  type="button"
                  onClick={() => onChangeTitleCard({ titleBold: !titleCard.titleBold })}
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                    titleCard.titleBold
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  <Bold className="h-3 w-3" />
                  Bold
                </button>
              </div>

              <SliderInput
                label="Title Size"
                value={titleCard.titleFontSizePx}
                min={28}
                max={140}
                step={2}
                suffix="px"
                onChange={(titleFontSizePx) =>
                  onChangeTitleCard({ titleFontSizePx: Math.round(titleFontSizePx) })
                }
              />

              <ColorFillControl
                label="Title Color"
                colorMode={titleCard.titleColorMode || "solid"}
                solidColor={titleCard.titleColor}
                gradientColors={
                  titleCard.titleGradientColors || DEFAULT_TITLE_CARD_CONFIG.titleGradientColors
                }
                gradientDirection={titleCard.titleGradientDirection || "horizontal"}
                defaultGradientColors={DEFAULT_TITLE_CARD_CONFIG.titleGradientColors}
                onChangeMode={(mode) => onChangeTitleCard({ titleColorMode: mode })}
                onChangeSolidColor={(hex) => onChangeTitleCard({ titleColor: hex })}
                onChangeGradientColors={(colors) =>
                  onChangeTitleCard({ titleGradientColors: colors })
                }
                onChangeGradientDirection={(dir) =>
                  onChangeTitleCard({ titleGradientDirection: dir })
                }
              />

              <div className="grid grid-cols-2 gap-2">
                <SliderInput
                  label="Letter Space"
                  value={titleCard.titleLetterSpacingPx ?? 0}
                  min={-8}
                  max={32}
                  step={0.5}
                  decimals={1}
                  suffix="px"
                  inputWidthClass="w-11"
                  onChange={(titleLetterSpacingPx) => onChangeTitleCard({ titleLetterSpacingPx })}
                />
                <SliderInput
                  label="Line Height"
                  value={titleCard.titleLineHeightMult ?? 1.22}
                  min={0.85}
                  max={1.8}
                  step={0.02}
                  decimals={2}
                  suffix="x"
                  inputWidthClass="w-11"
                  onChange={(titleLineHeightMult) => onChangeTitleCard({ titleLineHeightMult })}
                />
              </div>

              <CharBgControls
                title="Main Title Cutout Background"
                config={titleCard.charBackground}
                sampleText={titleCardText.title}
                charBgAssets={charBgAssets}
                onUploadCharBgImages={onUploadCharBgImages}
                onChange={(charBackground) => onChangeTitleCard({ charBackground })}
              />
            </div>

            {/* Multiple Subtexts (Independent Size, Spacing, Color, Effects & Cutouts) */}
            <div className="border-t border-[#3b3b3b] pt-2.5">
              <CardSubtextsEditor
                cardConfig={titleCard}
                cardText={titleCardText}
                aspectRatio={aspectRatio}
                charBgAssets={charBgAssets}
                onUploadCharBgImages={onUploadCharBgImages}
                onChangeCardConfig={(patch) => onChangeTitleCard(patch)}
                onChangeCardText={onChangeTitleCardText}
                placeholder="Artist name, album, or subtitle..."
              />
            </div>
          </section>

          {/* 5. Stroke, Shadow & Box */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              Stroke, Shadow &amp; Box
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Stroke Color</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={titleCard.outlineColor}
                    onChange={(e) => onChangeTitleCard({ outlineColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">
                    {titleCard.outlineColor}
                  </span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Shadow Color</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={titleCard.shadowColor || "#000000"}
                    onChange={(e) => onChangeTitleCard({ shadowColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">
                    {titleCard.shadowColor || "#000000"}
                  </span>
                </div>
              </label>
            </div>

            <SliderInput
              label="Stroke Width"
              value={titleCard.outlineWidth}
              min={0}
              max={8}
              step={0.5}
              decimals={2}
              nudgeStep={0.5}
              onChange={(outlineWidth) => onChangeTitleCard({ outlineWidth })}
            />

            <SliderInput
              label="Drop Shadow"
              value={titleCard.shadowDepth}
              min={0}
              max={8}
              step={0.5}
              decimals={2}
              nudgeStep={0.5}
              onChange={(shadowDepth) => onChangeTitleCard({ shadowDepth })}
            />

            <div className="border-t border-[#3b3b3b] pt-2.5">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-300">Background Box</span>
                <input
                  type="checkbox"
                  checked={titleCard.boxEnabled}
                  onChange={(e) => onChangeTitleCard({ boxEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#3771C8]"
                />
              </label>

              {titleCard.boxEnabled && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={titleCard.boxColor}
                      onChange={(e) => onChangeTitleCard({ boxColor: e.target.value })}
                      className="h-7 w-9 rounded"
                    />
                    <span className="font-mono text-[11px] text-neutral-300">
                      {titleCard.boxColor}
                    </span>
                  </div>
                  <SliderInput
                    label="Box Opacity"
                    value={titleCard.boxOpacity}
                    min={0.1}
                    max={1}
                    step={0.05}
                    displayScale={100}
                    suffix="%"
                    onChange={(boxOpacity) => onChangeTitleCard({ boxOpacity })}
                  />
                </div>
              )}
            </div>
          </section>

          {/* 6. Position & Card Bounds */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Position &amp; Bounds
              </div>
              <button
                type="button"
                onClick={() =>
                  aspectRatio === "9:16"
                    ? onChangeTitleCard({
                        boxHeightMode: "custom",
                        boxHeightPct: 0.6,
                        maxWidthPct: 0.88,
                        x: 0.5,
                        y: 0.45,
                      })
                    : onChangeTitleCard({
                        boxHeightMode: "custom",
                        boxHeightPct: 0.84,
                        maxWidthPct: 0.88,
                        x: 0.5,
                        y: 0.5,
                      })
                }
                className="rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Expand Card Bounds to frame full content area for top/bottom subtext pinning"
              >
                {aspectRatio === "9:16" ? "Fit 9:16 Safe" : "Full Frame"}
              </button>
            </div>

            {/* Card Height Mode & Vertical Alignment */}
            <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-neutral-300">Card Height</span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: "auto", label: "Auto" },
                      { id: "custom", label: "Custom" },
                    ] as Array<{ id: CardHeightMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeTitleCard({ boxHeightMode: m.id })}
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                        (titleCard.boxHeightMode ?? "auto") === m.id
                          ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {titleCard.boxHeightMode === "custom" && (
                <>
                  <SliderInput
                    label="Height"
                    value={titleCard.boxHeightPct ?? 0.75}
                    min={0.15}
                    max={0.95}
                    step={0.01}
                    displayScale={100}
                    suffix="%"
                    onChange={(boxHeightPct) => onChangeTitleCard({ boxHeightPct })}
                  />

                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">
                      Vertical Align (Flow Blocks)
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: "top", label: "Top" },
                          { id: "center", label: "Center" },
                          { id: "bottom", label: "Bottom" },
                          { id: "space-between", label: "Spread" },
                        ] as Array<{ id: CardVerticalAlign; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeTitleCard({ verticalAlign: opt.id })}
                          className={`rounded border py-1 text-[10px] font-medium transition ${
                            (titleCard.verticalAlign ?? "center") === opt.id
                              ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                              : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="text-[10px] text-neutral-500">
                Tip: Hover the card on the preview and drag its edges to resize bounds directly.
              </div>
            </div>

            <PositionControls
              x={titleCard.x}
              y={titleCard.y}
              presets={positionPresets}
              onChange={(pos) => onChangeTitleCard(pos)}
            />
          </section>

          {/* Reset */}
          <button
            type="button"
            onClick={onResetTitleCard}
            className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-2 text-[11px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Title Card Style
          </button>
        </>
      )}
    </div>
  );
});
