import { memo, useMemo } from "react";
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eye,
  EyeOff,
  Flag,
  Info,
  RotateCcw,
  Sparkles,
  Wand2,
} from "lucide-react";
import {
  DEFAULT_END_CARD_CONFIG,
  resolveCardSubtexts,
  type AspectRatio,
  type CardDeadAirMode,
  type CardHeightMode,
  type CardSubtextEntryOrder,
  type CardVerticalAlign,
  type EndCardBehavior,
  type EndCardConfig,
  type MediaAsset,
  type TitleCardText,
} from "../shared/types";
import { computeTitleCardPositionPresets } from "../shared/positionPresets";
import type { ResolvedEndCardTiming, ResolvedExportDeadAir } from "../shared/titleCard";
import { SliderInput } from "./SliderInput";
import { CardSubtextsEditor } from "./ui/CardSubtextsEditor";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { FontPicker } from "./ui/FontPicker";
import { PositionControls } from "./ui/PositionControls";
import { IdleEffectControls, TransitionDropdownControls } from "./ui/TextEffectsControls";

interface EndCardControlsProps {
  endCard: EndCardConfig;
  endCardText: TitleCardText;
  aspectRatio: AspectRatio;
  timing: ResolvedEndCardTiming;
  deadAir?: ResolvedExportDeadAir;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  previewTextMotion?: boolean;
  onTogglePreviewTextMotion?: () => void;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onChangeEndCard: (patch: Partial<EndCardConfig>) => void;
  onChangeEndCardText: (patch: Partial<TitleCardText>) => void;
  onFillFromSongInfo: () => void;
  onMatchTitleCardStyle: () => void;
  onMatchLyricsStyle: () => void;
  onResetEndCard: () => void;
}

const BEHAVIOR_OPTIONS: Array<{
  id: EndCardBehavior;
  label: string;
  desc: string;
}> = [
  { id: "auto", label: "After Lyrics", desc: "Auto outro" },
  { id: "manual", label: "Manual", desc: "Last N seconds" },
];

export const EndCardControls = memo(function EndCardControls({
  endCard,
  endCardText,
  aspectRatio,
  timing,
  deadAir,
  charBgAssets,
  previewTextMotion = false,
  onTogglePreviewTextMotion,
  onUploadCharBgImages,
  onChangeEndCard,
  onChangeEndCardText,
  onFillFromSongInfo,
  onMatchTitleCardStyle,
  onMatchLyricsStyle,
  onResetEndCard,
}: EndCardControlsProps) {
  const subtexts = useMemo(() => resolveCardSubtexts(endCardText), [endCardText]);
  const positionPresets = useMemo(
    () =>
      computeTitleCardPositionPresets({
        aspectRatio,
        titleFontSizePx: endCard.titleFontSizePx,
        subtextFontSizePx: endCard.subtextFontSizePx,
        subtextGapPx: endCard.subtextGapPx,
        hasSubtext: subtexts.some((s) => s.text.trim().length > 0),
      }),
    [
      aspectRatio,
      endCard.titleFontSizePx,
      endCard.subtextFontSizePx,
      endCard.subtextGapPx,
      subtexts,
    ]
  );

  const isVisible = Boolean(endCard.enabled);

  return (
    <div className="space-y-3.5 text-xs">
      {/* 1. Visibility & Master Toggle */}
      <section className="space-y-2 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Flag className="h-3.5 w-3.5 text-[#00AA00]" />
            <span>End Card</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeEndCard({ enabled: !isVisible })}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
              isVisible
                ? "border-[#00AA00]/70 bg-[#00AA00]/20 text-emerald-100 hover:bg-[#00AA00]/30"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={
              isVisible
                ? "Hide end card (Preview & Export)"
                : "Enable optional end card (Preview & Export)"
            }
          >
            {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{isVisible ? "Visible" : "Hidden"}</span>
          </button>
        </div>

        {!isVisible && (
          <p className="text-[11px] leading-relaxed text-neutral-400">
            Optional outro card shown after your lyrics finish (e.g. channel CTA or credits).
            Saved with Presets so you can reuse your outro across songs.
          </p>
        )}
      </section>

      {isVisible && (
        <>
          {/* 2. Content (Saved per project & reusable in Presets) */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Content
              </div>
              <button
                type="button"
                onClick={onFillFromSongInfo}
                className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Fill Main Heading and Subtext from Export Song Title & Artist"
              >
                <Sparkles className="h-3 w-3 text-[#FF6600]" />
                <span>Fill from Song Info</span>
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-neutral-300">Main Heading</span>
              <textarea
                rows={2}
                value={endCardText.title}
                onChange={(e) => onChangeEndCardText({ title: e.target.value })}
                placeholder="Thanks for watching!"
                className="w-full resize-y rounded border border-[#434343] bg-[#1a1a1a] px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
              />
            </label>

            {!timing.hasContent && (
              <div className="flex items-start gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] px-2.5 py-1.5 text-[11px] text-neutral-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
                <span>Enter a Main Heading or add a Subtext to render the End Card on export.</span>
              </div>
            )}
          </section>

          {/* 3. Timing, Behavior & Transitions */}
          <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              Timing &amp; Behavior
            </div>

            <div className="grid grid-cols-2 gap-1">
              {BEHAVIOR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeEndCard({ behavior: opt.id })}
                  className={`rounded-md border px-2 py-1.5 text-left transition ${
                    endCard.behavior === opt.id
                      ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="truncate text-[11px] font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-neutral-400">{opt.desc}</div>
                </button>
              ))}
            </div>

            {endCard.behavior === "auto" && (
              <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
                <SliderInput
                  label="Min Display Time"
                  value={endCard.minDurationSec}
                  min={0.5}
                  max={10}
                  step={0.5}
                  decimals={1}
                  suffix="s"
                  onChange={(minDurationSec) =>
                    onChangeEndCard({ minDurationSec: Number(minDurationSec.toFixed(2)) })
                  }
                />

                <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none">
                  <span className="text-[11px] text-neutral-300">
                    Hide if outro after lyrics is too short
                  </span>
                  <input
                    type="checkbox"
                    checked={endCard.skipIfOutroTooShort}
                    onChange={(e) => onChangeEndCard({ skipIfOutroTooShort: e.target.checked })}
                    className="h-3.5 w-3.5 shrink-0 accent-[#3771C8]"
                  />
                </label>

                {timing.lastCueRelEndSec !== null ? (
                  <div className="text-[10px] text-neutral-400">
                    Last lyric ends at{" "}
                    <span className="font-mono text-neutral-200">
                      {timing.lastCueRelEndSec.toFixed(1)}s
                    </span>
                    {timing.shouldRender ? (
                      <>
                        {" "}• End card shows for{" "}
                        <span className="font-mono text-neutral-200">
                          {timing.durationSec.toFixed(1)}s
                        </span>
                      </>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[10px] text-neutral-400">
                    No active lyrics in clip — defaults to last {timing.durationSec.toFixed(1)}s.
                  </div>
                )}
              </div>
            )}

            {endCard.behavior === "manual" && (
              <div className="space-y-1.5 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
                <SliderInput
                  label="Last N Seconds"
                  value={endCard.manualDurationSec}
                  min={0.5}
                  max={30}
                  step={0.5}
                  decimals={1}
                  suffix="s"
                  onChange={(manualDurationSec) =>
                    onChangeEndCard({ manualDurationSec: Number(manualDurationSec.toFixed(2)) })
                  }
                />
              </div>
            )}

            {/* Optional Silent Dead Air After Music */}
            <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1e1e1e] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-neutral-300">
                  Dead Air After Music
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
                  const active = (endCard.outroDeadAirMode ?? "none") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeEndCard({ outroDeadAirMode: opt.id })}
                      className={`rounded border px-1.5 py-1 text-left transition ${
                        active
                          ? "border-[#00AA00] bg-[#00AA00]/20 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
                      }`}
                    >
                      <div className="truncate text-[10px] font-semibold">{opt.label}</div>
                      <div className="truncate text-[9px] text-neutral-400">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>

              {endCard.outroDeadAirMode === "fixed" && (
                <SliderInput
                  label="Silent Outro"
                  value={endCard.outroDeadAirSec ?? 3.0}
                  min={0.5}
                  max={15}
                  step={0.5}
                  decimals={1}
                  suffix="s"
                  onChange={(outroDeadAirSec) =>
                    onChangeEndCard({ outroDeadAirSec: Number(outroDeadAirSec.toFixed(2)) })
                  }
                />
              )}

              {endCard.outroDeadAirMode && endCard.outroDeadAirMode !== "none" && deadAir && (
                <div className="text-[10px] text-neutral-400">
                  {deadAir.outroDeadAirSec > 0.01 ? (
                    <>
                      Adds{" "}
                      <span className="font-mono text-emerald-300">
                        +{deadAir.outroDeadAirSec.toFixed(2)}s
                      </span>{" "}
                      silent dead air after music so the End Card fits cleanly.
                    </>
                  ) : (
                    <>0.0s dead air needed — your song&apos;s natural outro already fits the card.</>
                  )}
                </div>
              )}
            </div>

            {/* Skipped notice */}
            {timing.skipped && timing.skipReason === "outro-too-short" && (
              <div className="flex items-start gap-2 rounded border border-[#3771C8]/50 bg-[#3771C8]/15 px-2.5 py-2 text-[11px] text-blue-100">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
                <div className="space-y-0.5">
                  <div className="font-semibold">End Card skipped (short outro)</div>
                  <div className="text-[10px] text-blue-200/90">
                    Available outro ({(timing.availableOutroSec ?? 0).toFixed(1)}s) is shorter than
                    Min Display Time ({endCard.minDurationSec.toFixed(1)}s). Uncheck &ldquo;Hide if
                    outro is too short&rdquo; or switch to Manual to display it.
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
                    The end card appears before the final lyric ends
                    {timing.lastCueRelEndSec !== null
                      ? ` (${timing.lastCueRelEndSec.toFixed(1)}s)`
                      : ""}
                    . Reposition it away from lyrics or shorten its duration if you want them
                    separated.
                  </div>
                </div>
              </div>
            )}

            {/* Transitions & Still / Idle Effect */}
            <div className="space-y-2.5 border-t border-[#3b3b3b] pt-2.5">
              <TransitionDropdownControls
                mode="card"
                transitionEffect={endCard.transitionEffect}
                transitionMs={endCard.transitionMs}
                transitionOptions={endCard.transitionOptions}
                onChangeTransitionEffect={(transitionEffect) =>
                  onChangeEndCard({ transitionEffect })
                }
                onChangeTransitionMs={(transitionMs) => onChangeEndCard({ transitionMs })}
                onChangeTransitionOptions={(transitionOptions) =>
                  onChangeEndCard({ transitionOptions })
                }
                extraBottomSlot={
                  <div className="space-y-2">
                    {endCard.transitionEffect !== "none" && (
                      <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                        <span className="text-[11px] text-neutral-300">Animate out at end</span>
                        <input
                          type="checkbox"
                          checked={endCard.animateOut}
                          onChange={(e) => onChangeEndCard({ animateOut: e.target.checked })}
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
                            { id: "together", label: "With Heading" },
                            { id: "sequential", label: "One After Another" },
                          ] as Array<{ id: CardSubtextEntryOrder; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeEndCard({ subtextEntryOrder: opt.id })}
                            className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                              (endCard.subtextEntryOrder ?? "together") === opt.id
                                ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                                : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {endCard.subtextEntryOrder === "sequential" && (
                        <SliderInput
                          label="Pause Between"
                          value={endCard.subtextSequenceGapMs ?? 0}
                          min={-500}
                          max={2000}
                          step={50}
                          nudgeStep={25}
                          suffix="ms"
                          inputWidthClass="w-14"
                          onChange={(subtextSequenceGapMs) =>
                            onChangeEndCard({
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
                  label="Main Heading Still / Idle Effect"
                  idleEffect={endCard.idleEffect}
                  onChange={(idleEffect) => onChangeEndCard({ idleEffect })}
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
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Typography
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onMatchTitleCardStyle}
                  className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Copy typography, colors, stroke, shadow, box & position from Title Card"
                >
                  <Wand2 className="h-2.5 w-2.5 text-[#3771C8]" />
                  <span>Match Title</span>
                </button>
                <button
                  type="button"
                  onClick={onMatchLyricsStyle}
                  className="flex items-center gap-1 rounded border border-[#434343] bg-[#1c1c1c] px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#FF6600] hover:text-white"
                  title="Copy font, colors, stroke, shadow, and box from Lyrics Style"
                >
                  <Wand2 className="h-2.5 w-2.5 text-[#FF6600]" />
                  <span>Match Lyrics</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-neutral-400">Font Family</span>
              <FontPicker
                value={endCard.fontFamily}
                onChange={(fontFamily) => onChangeEndCard({ fontFamily })}
                ariaLabel="End Card Font Family"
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
                    onClick={() => onChangeEndCard({ align: id })}
                    className={`p-1.5 ${
                      endCard.align === id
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
              value={endCard.maxWidthPct}
              min={0.35}
              max={0.95}
              step={0.02}
              displayScale={100}
              suffix="%"
              onChange={(maxWidthPct) => onChangeEndCard({ maxWidthPct })}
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
                checked={endCard.monochromeEmoji !== false}
                onChange={(e) => onChangeEndCard({ monochromeEmoji: e.target.checked })}
                className="h-4 w-4 accent-[#3771C8]"
              />
            </label>

            {/* Main Heading Styling */}
            <div className="space-y-2 border-t border-[#3b3b3b] pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-neutral-200">Main Heading</span>
                <button
                  type="button"
                  onClick={() => onChangeEndCard({ titleBold: !endCard.titleBold })}
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                    endCard.titleBold
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  <Bold className="h-3 w-3" />
                  Bold
                </button>
              </div>

              <SliderInput
                label="Heading Size"
                value={endCard.titleFontSizePx}
                min={28}
                max={140}
                step={2}
                suffix="px"
                onChange={(titleFontSizePx) =>
                  onChangeEndCard({ titleFontSizePx: Math.round(titleFontSizePx) })
                }
              />

              <ColorFillControl
                label="Heading Color"
                colorMode={endCard.titleColorMode || "solid"}
                solidColor={endCard.titleColor}
                gradientColors={
                  endCard.titleGradientColors || DEFAULT_END_CARD_CONFIG.titleGradientColors
                }
                gradientDirection={endCard.titleGradientDirection || "horizontal"}
                defaultGradientColors={DEFAULT_END_CARD_CONFIG.titleGradientColors}
                onChangeMode={(mode) => onChangeEndCard({ titleColorMode: mode })}
                onChangeSolidColor={(hex) => onChangeEndCard({ titleColor: hex })}
                onChangeGradientColors={(colors) =>
                  onChangeEndCard({ titleGradientColors: colors })
                }
                onChangeGradientDirection={(dir) =>
                  onChangeEndCard({ titleGradientDirection: dir })
                }
              />

              <div className="grid grid-cols-2 gap-2">
                <SliderInput
                  label="Letter Space"
                  value={endCard.titleLetterSpacingPx ?? 0}
                  min={-8}
                  max={32}
                  step={0.5}
                  decimals={1}
                  suffix="px"
                  inputWidthClass="w-11"
                  onChange={(titleLetterSpacingPx) => onChangeEndCard({ titleLetterSpacingPx })}
                />
                <SliderInput
                  label="Line Height"
                  value={endCard.titleLineHeightMult ?? 1.22}
                  min={0.85}
                  max={1.8}
                  step={0.02}
                  decimals={2}
                  suffix="x"
                  inputWidthClass="w-11"
                  onChange={(titleLineHeightMult) => onChangeEndCard({ titleLineHeightMult })}
                />
              </div>

              <CharBgControls
                title="Main Heading Cutout Background"
                config={endCard.charBackground}
                sampleText={endCardText.title}
                charBgAssets={charBgAssets}
                onUploadCharBgImages={onUploadCharBgImages}
                onChange={(charBackground) => onChangeEndCard({ charBackground })}
              />
            </div>

            {/* Multiple Subtexts (Independent Size, Spacing, Color, Effects & Cutouts) */}
            <div className="border-t border-[#3b3b3b] pt-2.5">
              <CardSubtextsEditor
                cardConfig={endCard}
                cardText={endCardText}
                aspectRatio={aspectRatio}
                charBgAssets={charBgAssets}
                onUploadCharBgImages={onUploadCharBgImages}
                onChangeCardConfig={(patch) => onChangeEndCard(patch)}
                onChangeCardText={onChangeEndCardText}
                placeholder="Like & Subscribe • Channel or credits..."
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
                    value={endCard.outlineColor}
                    onChange={(e) => onChangeEndCard({ outlineColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">
                    {endCard.outlineColor}
                  </span>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-neutral-400">Shadow Color</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={endCard.shadowColor || "#000000"}
                    onChange={(e) => onChangeEndCard({ shadowColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">
                    {endCard.shadowColor || "#000000"}
                  </span>
                </div>
              </label>
            </div>

            <SliderInput
              label="Stroke Width"
              value={endCard.outlineWidth}
              min={0}
              max={8}
              step={0.5}
              decimals={2}
              nudgeStep={0.5}
              onChange={(outlineWidth) => onChangeEndCard({ outlineWidth })}
            />

            <SliderInput
              label="Drop Shadow"
              value={endCard.shadowDepth}
              min={0}
              max={8}
              step={0.5}
              decimals={2}
              nudgeStep={0.5}
              onChange={(shadowDepth) => onChangeEndCard({ shadowDepth })}
            />

            <div className="border-t border-[#3b3b3b] pt-2.5">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-300">Background Box</span>
                <input
                  type="checkbox"
                  checked={endCard.boxEnabled}
                  onChange={(e) => onChangeEndCard({ boxEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#3771C8]"
                />
              </label>

              {endCard.boxEnabled && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={endCard.boxColor}
                      onChange={(e) => onChangeEndCard({ boxColor: e.target.value })}
                      className="h-7 w-9 rounded"
                    />
                    <span className="font-mono text-[11px] text-neutral-300">
                      {endCard.boxColor}
                    </span>
                  </div>
                  <SliderInput
                    label="Box Opacity"
                    value={endCard.boxOpacity}
                    min={0.1}
                    max={1}
                    step={0.05}
                    displayScale={100}
                    suffix="%"
                    onChange={(boxOpacity) => onChangeEndCard({ boxOpacity })}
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
                    ? onChangeEndCard({
                        boxHeightMode: "custom",
                        boxHeightPct: 0.6,
                        maxWidthPct: 0.88,
                        x: 0.5,
                        y: 0.45,
                      })
                    : onChangeEndCard({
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
                      onClick={() => onChangeEndCard({ boxHeightMode: m.id })}
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                        (endCard.boxHeightMode ?? "auto") === m.id
                          ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {endCard.boxHeightMode === "custom" && (
                <>
                  <SliderInput
                    label="Height"
                    value={endCard.boxHeightPct ?? 0.75}
                    min={0.15}
                    max={0.95}
                    step={0.01}
                    displayScale={100}
                    suffix="%"
                    onChange={(boxHeightPct) => onChangeEndCard({ boxHeightPct })}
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
                          onClick={() => onChangeEndCard({ verticalAlign: opt.id })}
                          className={`rounded border py-1 text-[10px] font-medium transition ${
                            (endCard.verticalAlign ?? "center") === opt.id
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
              x={endCard.x}
              y={endCard.y}
              presets={positionPresets}
              onChange={(pos) => onChangeEndCard(pos)}
            />
          </section>

          {/* Reset */}
          <button
            type="button"
            onClick={onResetEndCard}
            className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-2 text-[11px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Reset End Card Style
          </button>
        </>
      )}
    </div>
  );
});
