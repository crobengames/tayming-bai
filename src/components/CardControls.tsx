import { memo, useMemo } from "react";
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Flag,
  Info,
  RotateCcw,
  Sparkles,
  Type,
  Wand2,
} from "lucide-react";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_TITLE_CARD_CONFIG,
  isAdvancedTransition,
  resolveCardSubtexts,
  type AspectRatio,
  type CardDeadAirMode,
  type CardHeightMode,
  type CardSubtextEntryOrder,
  type CardVerticalAlign,
  type EndCardBehavior,
  type EndCardConfig,
  type MediaAsset,
  type TitleCardBehavior,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import { formatTimestamp } from "../shared/subtitles";
import { computeTitleCardPositionPresets } from "../shared/positionPresets";
import type {
  ResolvedEndCardTiming,
  ResolvedExportDeadAir,
  ResolvedTitleCardTiming,
} from "../shared/titleCard";
import { SliderInput } from "./SliderInput";
import { CardSubtextsEditor } from "./ui/CardSubtextsEditor";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { FontPicker } from "./ui/FontPicker";
import { EmptyLayerCard, InspectorSection } from "./ui/InspectorSection";
import { PositionControls } from "./ui/PositionControls";
import { StrokeShadowBoxControls } from "./ui/StrokeShadowBoxControls";
import { IdleEffectControls, TransitionDropdownControls } from "./ui/TextEffectsControls";

const TITLE_BEHAVIOR_OPTIONS: Array<{
  id: TitleCardBehavior;
  label: string;
  desc: string;
}> = [
  { id: "auto", label: "Before Lyrics", desc: "Auto intro" },
  { id: "manual", label: "Manual", desc: "Set duration" },
  { id: "always", label: "Always Show", desc: "Full video" },
];

const END_BEHAVIOR_OPTIONS: Array<{
  id: EndCardBehavior;
  label: string;
  desc: string;
}> = [
  { id: "auto", label: "After Lyrics", desc: "Auto outro" },
  { id: "manual", label: "Manual", desc: "Last N seconds" },
];

type CardControlsBaseProps = {
  aspectRatio: AspectRatio;
  deadAir?: ResolvedExportDeadAir;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  previewTextMotion?: boolean;
  onTogglePreviewTextMotion?: () => void;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onChangeText: (patch: Partial<TitleCardText>) => void;
  onFillFromSongInfo: () => void;
  onMatchLyricsStyle: () => void;
  onReset: () => void;
};

type TitleCardVariantProps = CardControlsBaseProps & {
  variant: "title";
  config: TitleCardConfig;
  text: TitleCardText;
  timing: ResolvedTitleCardTiming;
  onChangeConfig: (patch: Partial<TitleCardConfig>) => void;
  onMatchTitleCardStyle?: never;
};

type EndCardVariantProps = CardControlsBaseProps & {
  variant: "end";
  config: EndCardConfig;
  text: TitleCardText;
  timing: ResolvedEndCardTiming;
  onChangeConfig: (patch: Partial<EndCardConfig>) => void;
  onMatchTitleCardStyle: () => void;
};

export type CardControlsProps = TitleCardVariantProps | EndCardVariantProps;

function formatTransitionLabel(effect: string, ms: number): string {
  if (effect === "none") return "None";
  const label = effect
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return `${label} · ${ms}ms`;
}

export const CardControls = memo(function CardControls(props: CardControlsProps) {
  const {
    variant,
    config,
    text,
    timing,
    aspectRatio,
    deadAir,
    charBgAssets,
    previewTextMotion = false,
    onTogglePreviewTextMotion,
    onUploadCharBgImages,
    onChangeText,
    onFillFromSongInfo,
    onMatchLyricsStyle,
    onReset,
  } = props;

  const isTitle = variant === "title";
  const subtexts = useMemo(() => resolveCardSubtexts(text), [text]);
  const nonEmptySubtextCount = useMemo(
    () => subtexts.filter((s) => s.text.trim().length > 0).length,
    [subtexts]
  );

  const positionPresets = useMemo(
    () =>
      computeTitleCardPositionPresets({
        aspectRatio,
        titleFontSizePx: config.titleFontSizePx,
        subtextFontSizePx: config.subtextFontSizePx,
        subtextGapPx: config.subtextGapPx,
        hasSubtext: nonEmptySubtextCount > 0,
      }),
    [
      aspectRatio,
      config.titleFontSizePx,
      config.subtextFontSizePx,
      config.subtextGapPx,
      nonEmptySubtextCount,
    ]
  );

  const patchConfig = (patch: Partial<TitleCardConfig> & Partial<EndCardConfig>) => {
    if (props.variant === "title") {
      props.onChangeConfig(patch);
    } else {
      props.onChangeConfig(patch);
    }
  };

  if (!config.enabled) {
    return (
      <EmptyLayerCard
        icon={
          isTitle ? (
            <Type className="h-4 w-4 text-[#3771C8]" />
          ) : (
            <Flag className="h-4 w-4 text-[#00AA00]" />
          )
        }
        title={isTitle ? "Title Card is Off" : "End Card is Off"}
        description={
          isTitle
            ? "Add an intro or persistent title overlay with a main title, multiple subtexts, and kinetic transitions."
            : "Add an outro card after your lyrics finish (e.g. channel CTA or credits). Reusable across presets."
        }
        actionLabel={isTitle ? "Enable Title Card" : "Enable End Card"}
        accent={isTitle ? "blue" : "green"}
        onEnable={() => patchConfig({ enabled: true })}
      />
    );
  }

  const defaultGradientColors = isTitle
    ? DEFAULT_TITLE_CARD_CONFIG.titleGradientColors
    : DEFAULT_END_CARD_CONFIG.titleGradientColors;

  const deadAirMode: CardDeadAirMode = isTitle
    ? (props.config.introDeadAirMode ?? "none")
    : (props.config.outroDeadAirMode ?? "none");
  const deadAirSec = isTitle
    ? (deadAir?.introDeadAirSec ?? 0)
    : (deadAir?.outroDeadAirSec ?? 0);

  const timingBadge = (() => {
    if (isTitle && props.config.behavior === "always") return "Always";
    if (config.behavior === "custom") {
      return `Custom · ${formatTimestamp(timing.startSec)}–${formatTimestamp(timing.endSec)}`;
    }
    const base =
      config.behavior === "auto"
        ? `${isTitle ? "Intro" : "Outro"} · ${timing.durationSec.toFixed(1)}s`
        : `Manual · ${config.manualDurationSec.toFixed(1)}s`;
    if (deadAirMode !== "none" && deadAirSec > 0.01) {
      return `${base} · +${deadAirSec.toFixed(1)}s`;
    }
    return base;
  })();

  const motionBadge = (() => {
    const trans = formatTransitionLabel(config.transitionEffect, config.transitionMs);
    const hasIdle = config.idleEffect && config.idleEffect.effect !== "none";
    return hasIdle ? `${trans} + Idle` : trans;
  })();

  const strokeBadge = (() => {
    const parts: string[] = [];
    if (config.outlineWidth > 0) parts.push(`Stroke ${config.outlineWidth}`);
    if (config.shadowDepth > 0) parts.push(`Shadow ${config.shadowDepth}`);
    if (config.boxEnabled) parts.push("Box");
    return parts.length > 0 ? parts.join(" · ") : "None";
  })();

  const cutoutBadge = config.charBackground?.enabled
    ? config.charBackground.source === "custom"
      ? `On · ${config.charBackground.imageAssetIds.length} img`
      : "On · Cutouts"
    : "Off";

  const posBadge =
    config.boxHeightMode === "custom"
      ? `${Math.round(config.x * 100)}%, ${Math.round(config.y * 100)}% · Box ${Math.round((config.boxHeightPct ?? 0.75) * 100)}%`
      : `${Math.round(config.x * 100)}%, ${Math.round(config.y * 100)}%`;

  return (
    <div className="text-xs">
      {/* 1. Content (Essential — open by default) */}
      <InspectorSection
        title="Content"
        defaultOpen
        badge={text.title.trim() ? text.title.trim().slice(0, 18) : "Empty"}
        headerAction={
          <button
            type="button"
            onClick={onFillFromSongInfo}
            className="flex items-center gap-1 rounded border border-[#363636] bg-[#1a1a1a] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
            title="Fill main heading and subtext from Export Song Title & Artist"
          >
            <Sparkles className="h-3 w-3 text-[#FF6600]" />
            <span>From Song Info</span>
          </button>
        }
      >
        <label className="block space-y-1">
          <span className="text-[11px] text-neutral-400">
            {isTitle ? "Main Title" : "Main Heading"}
          </span>
          <textarea
            rows={2}
            value={text.title}
            onChange={(e) => onChangeText({ title: e.target.value })}
            placeholder={isTitle ? "Song title..." : "Thanks for watching!"}
            className="w-full resize-y rounded border border-[#363636] bg-[#141414] px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
          />
        </label>

        {!timing.hasContent && (
          <div className="flex items-start gap-1.5 rounded border border-white/[0.08] bg-[#1a1a1a] px-2.5 py-1.5 text-[11px] text-neutral-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
            <span>
              Enter a {isTitle ? "Main Title" : "Main Heading"} or add a Subtext to render the{" "}
              {isTitle ? "Title Card" : "End Card"} on export.
            </span>
          </div>
        )}
      </InspectorSection>

      {/* 2. Typography (Essential — open by default) */}
      <InspectorSection
        title="Typography"
        defaultOpen
        badge={`${config.fontFamily} · ${config.titleFontSizePx}px`}
        headerAction={
          <div className="flex items-center gap-1">
            {props.variant === "end" && (
              <button
                type="button"
                onClick={props.onMatchTitleCardStyle}
                className="flex items-center gap-1 rounded border border-[#363636] bg-[#1a1a1a] px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title="Copy typography, colors, stroke, shadow, box & position from Title Card"
              >
                <Wand2 className="h-2.5 w-2.5 text-[#3771C8]" />
                <span>Title</span>
              </button>
            )}
            <button
              type="button"
              onClick={onMatchLyricsStyle}
              className="flex items-center gap-1 rounded border border-[#363636] bg-[#1a1a1a] px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#FF6600] hover:text-white"
              title="Copy font, colors, stroke, shadow, and box from Lyrics Style"
            >
              <Wand2 className="h-2.5 w-2.5 text-[#FF6600]" />
              <span>Lyrics</span>
            </button>
          </div>
        }
      >
        <div className="space-y-1">
          <span className="block text-[11px] text-neutral-400">Font Family</span>
          <FontPicker
            value={config.fontFamily}
            onChange={(fontFamily) => patchConfig({ fontFamily })}
            ariaLabel={isTitle ? "Title Card Font Family" : "End Card Font Family"}
          />
        </div>

        <SliderInput
          label={isTitle ? "Title Size" : "Heading Size"}
          value={config.titleFontSizePx}
          min={28}
          max={140}
          step={2}
          suffix="px"
          onChange={(titleFontSizePx) =>
            patchConfig({ titleFontSizePx: Math.round(titleFontSizePx) })
          }
        />

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => patchConfig({ titleBold: !config.titleBold })}
            className={`flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition ${
              config.titleBold
                ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                : "border-[#363636] bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <Bold className="h-3 w-3" />
            Bold
          </button>

          <div className="flex overflow-hidden rounded border border-[#363636]">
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
                onClick={() => patchConfig({ align: id })}
                className={`p-1.5 transition ${
                  config.align === id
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

        <ColorFillControl
          label={isTitle ? "Title Color" : "Heading Color"}
          colorMode={config.titleColorMode || "solid"}
          solidColor={config.titleColor}
          gradientColors={config.titleGradientColors || defaultGradientColors}
          gradientDirection={config.titleGradientDirection || "horizontal"}
          defaultGradientColors={defaultGradientColors}
          onChangeMode={(mode) => patchConfig({ titleColorMode: mode })}
          onChangeSolidColor={(hex) => patchConfig({ titleColor: hex })}
          onChangeGradientColors={(colors) => patchConfig({ titleGradientColors: colors })}
          onChangeGradientDirection={(dir) => patchConfig({ titleGradientDirection: dir })}
        />

        <SliderInput
          label="Max Text Width"
          value={config.maxWidthPct}
          min={0.35}
          max={0.95}
          step={0.02}
          displayScale={100}
          suffix="%"
          onChange={(maxWidthPct) => patchConfig({ maxWidthPct })}
        />

        <div className="grid grid-cols-2 gap-2">
          <SliderInput
            label="Letter Space"
            value={config.titleLetterSpacingPx ?? 0}
            min={-8}
            max={32}
            step={0.5}
            decimals={1}
            suffix="px"
            inputWidthClass="w-11"
            onChange={(titleLetterSpacingPx) => patchConfig({ titleLetterSpacingPx })}
          />
          <SliderInput
            label="Line Height"
            value={config.titleLineHeightMult ?? 1.22}
            min={0.85}
            max={1.8}
            step={0.02}
            decimals={2}
            suffix="x"
            inputWidthClass="w-11"
            onChange={(titleLineHeightMult) => patchConfig({ titleLineHeightMult })}
          />
        </div>

        <label
          className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none"
          title="Render emojis as monochrome outlines matching your text color, gradient, and stroke in both Preview and Export."
        >
          <span className="text-[11px] text-neutral-300">Monochrome Emojis</span>
          <input
            type="checkbox"
            checked={config.monochromeEmoji !== false}
            onChange={(e) => patchConfig({ monochromeEmoji: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#3771C8]"
          />
        </label>
      </InspectorSection>

      {/* 3. Subtexts (Collapsed with count badge) */}
      <InspectorSection
        title="Subtexts"
        badge={
          nonEmptySubtextCount > 0
            ? `${nonEmptySubtextCount} item${nonEmptySubtextCount === 1 ? "" : "s"}`
            : "None"
        }
      >
        <CardSubtextsEditor
          cardConfig={config}
          cardText={text}
          aspectRatio={aspectRatio}
          charBgAssets={charBgAssets}
          onUploadCharBgImages={onUploadCharBgImages}
          onChangeCardConfig={(patch) => patchConfig(patch)}
          onChangeCardText={onChangeText}
          placeholder={
            isTitle
              ? "Artist name, album, or subtitle..."
              : "Subscribe, channel link, or credits..."
          }
        />
      </InspectorSection>

      {/* 4. Timing & Dead Air (Collapsed with live timing badge) */}
      <InspectorSection title="Timing & Dead Air" badge={timingBadge}>
        {props.variant === "title" ? (
          <div className="grid grid-cols-3 gap-1">
            {TITLE_BEHAVIOR_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => props.onChangeConfig({ behavior: opt.id })}
                className={`rounded-md border px-2 py-1.5 text-left transition ${
                  props.config.behavior === opt.id
                    ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                    : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555]"
                }`}
              >
                <div className="truncate text-[11px] font-semibold">{opt.label}</div>
                <div className="text-[10px] text-neutral-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1">
            {END_BEHAVIOR_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => props.onChangeConfig({ behavior: opt.id })}
                className={`rounded-md border px-2 py-1.5 text-left transition ${
                  props.config.behavior === opt.id
                    ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                    : "border-[#363636] bg-[#1a1a1a] text-neutral-300 hover:border-[#555]"
                }`}
              >
                <div className="truncate text-[11px] font-semibold">{opt.label}</div>
                <div className="text-[10px] text-neutral-400">{opt.desc}</div>
              </button>
            ))}
          </div>
        )}

        {config.behavior === "auto" && (
          <div className="space-y-2 rounded-md border border-white/[0.07] bg-[#1a1a1a] p-2">
            <SliderInput
              label="Min Display Time"
              value={config.minDurationSec}
              min={0.5}
              max={10}
              step={0.5}
              decimals={1}
              suffix="s"
              onChange={(minDurationSec) =>
                patchConfig({ minDurationSec: Number(minDurationSec.toFixed(2)) })
              }
            />

            {props.variant === "title" ? (
              <>
                <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none">
                  <span className="text-[11px] text-neutral-300">
                    Hide if intro before lyrics is too short
                  </span>
                  <input
                    type="checkbox"
                    checked={props.config.skipIfIntroTooShort}
                    onChange={(e) =>
                      props.onChangeConfig({ skipIfIntroTooShort: e.target.checked })
                    }
                    className="h-3.5 w-3.5 shrink-0 accent-[#3771C8]"
                  />
                </label>

                {props.timing.firstCueRelSec !== null ? (
                  <div className="text-[10px] text-neutral-400">
                    First lyric at{" "}
                    <span className="font-mono text-neutral-200">
                      {props.timing.firstCueRelSec.toFixed(1)}s
                    </span>
                    {props.timing.shouldRender && (
                      <>
                        {" "}• Title exits by{" "}
                        <span className="font-mono text-neutral-200">
                          {props.timing.durationSec.toFixed(1)}s
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="text-[10px] text-neutral-400">
                    No active lyrics in clip — defaults to {props.timing.durationSec.toFixed(1)}s
                    intro.
                  </div>
                )}
              </>
            ) : (
              <>
                <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 select-none">
                  <span className="text-[11px] text-neutral-300">
                    Hide if outro after lyrics is too short
                  </span>
                  <input
                    type="checkbox"
                    checked={props.config.skipIfOutroTooShort}
                    onChange={(e) =>
                      props.onChangeConfig({ skipIfOutroTooShort: e.target.checked })
                    }
                    className="h-3.5 w-3.5 shrink-0 accent-[#3771C8]"
                  />
                </label>

                {props.timing.lastCueRelEndSec !== null ? (
                  <div className="text-[10px] text-neutral-400">
                    Last lyric ends at{" "}
                    <span className="font-mono text-neutral-200">
                      {props.timing.lastCueRelEndSec.toFixed(1)}s
                    </span>
                    {props.timing.shouldRender && (
                      <>
                        {" "}• Shows for{" "}
                        <span className="font-mono text-neutral-200">
                          {props.timing.durationSec.toFixed(1)}s
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="text-[10px] text-neutral-400">
                    No active lyrics in clip — defaults to last{" "}
                    {props.timing.durationSec.toFixed(1)}s.
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {config.behavior === "custom" && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[#FF6600]/50 bg-[#FF6600]/10 px-2.5 py-2 text-[10px]">
            <div className="space-y-0.5">
              <div className="font-semibold text-amber-200">Custom (Timeline)</div>
              <div className="font-mono text-neutral-300">
                {formatTimestamp(timing.startSec)} → {formatTimestamp(timing.endSec)} (
                {timing.durationSec.toFixed(1)}s)
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                patchConfig({
                  behavior: "auto",
                  customStartSec: undefined,
                  customEndSec: undefined,
                })
              }
              className="rounded border border-white/[0.15] bg-[#1c1c1c] px-2 py-1 text-[10px] font-medium text-neutral-200 hover:border-[#3771C8] hover:text-white"
            >
              Reset to Auto
            </button>
          </div>
        )}

        {config.behavior === "manual" && (
          <div className="rounded-md border border-white/[0.07] bg-[#1a1a1a] p-2">
            <SliderInput
              label={isTitle ? "Display Duration" : "Last N Seconds"}
              value={config.manualDurationSec}
              min={0.5}
              max={30}
              step={0.5}
              decimals={1}
              suffix="s"
              onChange={(manualDurationSec) =>
                patchConfig({ manualDurationSec: Number(manualDurationSec.toFixed(2)) })
              }
            />
          </div>
        )}

        {isTitle && props.config.behavior === "always" && (
          <div className="rounded-md border border-white/[0.07] bg-[#1a1a1a] px-2.5 py-1.5 text-[10px] text-neutral-400">
            Stays visible for the entire video. Drag or use Position Presets below to place it clear
            of your lyrics.
          </div>
        )}

        {/* Silent Dead Air */}
        {(!isTitle || props.config.behavior !== "always") && (
          <div className="space-y-2 rounded-md border border-white/[0.07] bg-[#1a1a1a] p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-neutral-300">
                {isTitle ? "Dead Air Before Music" : "Dead Air After Music"}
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
                const active = deadAirMode === opt.id;
                const activeAccent = isTitle
                  ? "border-[#3771C8] bg-[#3771C8]/20 text-white"
                  : "border-[#00AA00] bg-[#00AA00]/20 text-white";
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      props.variant === "title"
                        ? props.onChangeConfig({ introDeadAirMode: opt.id })
                        : props.onChangeConfig({ outroDeadAirMode: opt.id })
                    }
                    className={`rounded border px-1.5 py-1 text-left transition ${
                      active
                        ? activeAccent
                        : "border-[#363636] bg-[#141414] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
                    }`}
                  >
                    <div className="truncate text-[10px] font-semibold">{opt.label}</div>
                    <div className="truncate text-[9px] text-neutral-400">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {deadAirMode === "fixed" && (
              <SliderInput
                label={isTitle ? "Silent Intro" : "Silent Outro"}
                value={
                  props.variant === "title"
                    ? (props.config.introDeadAirSec ?? 3.0)
                    : (props.config.outroDeadAirSec ?? 3.0)
                }
                min={0.5}
                max={15}
                step={0.5}
                decimals={1}
                suffix="s"
                onChange={(sec) => {
                  const rounded = Number(sec.toFixed(2));
                  if (props.variant === "title") {
                    props.onChangeConfig({ introDeadAirSec: rounded });
                  } else {
                    props.onChangeConfig({ outroDeadAirSec: rounded });
                  }
                }}
              />
            )}

            {deadAirMode !== "none" && deadAir && (
              <div className="text-[10px] text-neutral-400">
                {deadAirSec > 0.01 ? (
                  <>
                    Adds{" "}
                    <span className="font-mono text-emerald-300">+{deadAirSec.toFixed(2)}s</span>{" "}
                    silent dead air {isTitle ? "before" : "after"} music so the{" "}
                    {isTitle ? "Title Card" : "End Card"} fits cleanly.
                  </>
                ) : (
                  <>
                    0.0s dead air needed — your song&apos;s natural {isTitle ? "intro" : "outro"}{" "}
                    already fits the card.
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Skipped / Overlap notices */}
        {props.variant === "title" &&
          props.timing.skipped &&
          props.timing.skipReason === "intro-too-short" && (
            <div className="flex items-start gap-2 rounded border border-[#3771C8]/50 bg-[#3771C8]/15 px-2.5 py-2 text-[11px] text-blue-100">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
              <div className="space-y-0.5">
                <div className="font-semibold">Title Card skipped (short intro)</div>
                <div className="text-[10px] text-blue-200/90">
                  Available intro ({(props.timing.availableIntroSec ?? 0).toFixed(1)}s) is shorter
                  than Min Display Time ({props.config.minDurationSec.toFixed(1)}s).
                </div>
              </div>
            </div>
          )}

        {props.variant === "end" &&
          props.timing.skipped &&
          props.timing.skipReason === "outro-too-short" && (
            <div className="flex items-start gap-2 rounded border border-[#3771C8]/50 bg-[#3771C8]/15 px-2.5 py-2 text-[11px] text-blue-100">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
              <div className="space-y-0.5">
                <div className="font-semibold">End Card skipped (short outro)</div>
                <div className="text-[10px] text-blue-200/90">
                  Available outro ({(props.timing.availableOutroSec ?? 0).toFixed(1)}s) is shorter
                  than Min Display Time ({props.config.minDurationSec.toFixed(1)}s).
                </div>
              </div>
            </div>
          )}

        {timing.overlapsLyrics && !timing.skipped && (
          <div className="flex items-start gap-2 rounded border border-amber-500/60 bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div className="space-y-0.5">
              <div className="font-semibold">Overlaps with lyrics</div>
              <div className="text-[10px] text-amber-200/90">
                {props.variant === "title"
                  ? `Stays visible after lyric #1 begins${
                      props.timing.firstCueRelSec !== null
                        ? ` (${props.timing.firstCueRelSec.toFixed(1)}s)`
                        : ""
                    }. Reposition or shorten duration to separate.`
                  : `Appears before the final lyric ends${
                      props.timing.lastCueRelEndSec !== null
                        ? ` (${props.timing.lastCueRelEndSec.toFixed(1)}s)`
                        : ""
                    }. Reposition or shorten duration to separate.`}
              </div>
            </div>
          </div>
        )}
      </InspectorSection>

      {/* 5. Motion & Transitions */}
      <InspectorSection title="Motion & Transitions" badge={motionBadge}>
        <TransitionDropdownControls
          mode="card"
          transitionEffect={config.transitionEffect}
          transitionMs={config.transitionMs}
          transitionOptions={config.transitionOptions}
          onChangeTransitionEffect={(nextEff) =>
            props.variant === "title"
              ? props.onChangeConfig({
                  transitionEffect: nextEff,
                  ...(isAdvancedTransition(nextEff) ? { animateIn: true } : {}),
                })
              : props.onChangeConfig({ transitionEffect: nextEff })
          }
          onChangeTransitionMs={(transitionMs) => patchConfig({ transitionMs })}
          onChangeTransitionOptions={(transitionOptions) => patchConfig({ transitionOptions })}
          extraBottomSlot={
            <div className="space-y-2">
              {config.transitionEffect !== "none" &&
                (props.variant === "title" ? (
                  <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                    <span className="text-[11px] text-neutral-300">Animate in at start</span>
                    <input
                      type="checkbox"
                      checked={props.config.animateIn}
                      onChange={(e) => props.onChangeConfig({ animateIn: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#3771C8]"
                    />
                  </label>
                ) : (
                  <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                    <span className="text-[11px] text-neutral-300">Animate out at end</span>
                    <input
                      type="checkbox"
                      checked={props.config.animateOut}
                      onChange={(e) => props.onChangeConfig({ animateOut: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#3771C8]"
                    />
                  </label>
                ))}

              <div className="space-y-1.5 border-t border-white/[0.07] pt-2">
                <span className="block text-[11px] font-medium text-neutral-300">
                  Subtext Entry Order
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: "together", label: isTitle ? "With Title" : "With Heading" },
                      { id: "sequential", label: "One After Another" },
                    ] as Array<{ id: CardSubtextEntryOrder; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        props.variant === "title"
                          ? props.onChangeConfig({
                              subtextEntryOrder: opt.id,
                              ...(opt.id === "sequential" && config.transitionEffect !== "none"
                                ? { animateIn: true }
                                : {}),
                            })
                          : props.onChangeConfig({ subtextEntryOrder: opt.id })
                      }
                      className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                        (config.subtextEntryOrder ?? "together") === opt.id
                          ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                          : "border-[#363636] bg-[#141414] text-neutral-400 hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {config.subtextEntryOrder === "sequential" && (
                  <SliderInput
                    label="Pause Between"
                    value={config.subtextSequenceGapMs ?? 0}
                    min={-500}
                    max={2000}
                    step={50}
                    nudgeStep={25}
                    suffix="ms"
                    inputWidthClass="w-14"
                    onChange={(subtextSequenceGapMs) =>
                      patchConfig({ subtextSequenceGapMs: Math.round(subtextSequenceGapMs) })
                    }
                  />
                )}
              </div>
            </div>
          }
        />

        <div className="border-t border-white/[0.07] pt-2.5">
          <IdleEffectControls
            label={isTitle ? "Main Title Still / Idle Effect" : "Main Heading Still / Idle Effect"}
            idleEffect={config.idleEffect}
            onChange={(idleEffect) => patchConfig({ idleEffect })}
          />
        </div>

        {onTogglePreviewTextMotion && (
          <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-white/[0.07] pt-2 select-none">
            <span className="text-[11px] text-neutral-300">Preview idle motion while paused</span>
            <input
              type="checkbox"
              checked={previewTextMotion}
              onChange={onTogglePreviewTextMotion}
              className="h-3.5 w-3.5 accent-[#FF6600]"
            />
          </label>
        )}
      </InspectorSection>

      {/* 6. Cutout Background */}
      <InspectorSection title="Cutout Background" badge={cutoutBadge}>
        <CharBgControls
          title={isTitle ? "Main Title Cutout" : "Main Heading Cutout"}
          config={config.charBackground}
          sampleText={text.title}
          charBgAssets={charBgAssets}
          onUploadCharBgImages={onUploadCharBgImages}
          onChange={(charBackground) => patchConfig({ charBackground })}
        />
      </InspectorSection>

      {/* 7. Stroke, Shadow & Box */}
      <InspectorSection title="Stroke, Shadow & Box" badge={strokeBadge}>
        <StrokeShadowBoxControls values={config} onChange={(patch) => patchConfig(patch)} />
      </InspectorSection>

      {/* 8. Position & Bounds */}
      <InspectorSection
        title="Position & Bounds"
        badge={posBadge}
        headerAction={
          <button
            type="button"
            onClick={() =>
              aspectRatio === "9:16"
                ? patchConfig({
                    boxHeightMode: "custom",
                    boxHeightPct: 0.6,
                    maxWidthPct: 0.88,
                    x: 0.5,
                    y: 0.45,
                  })
                : patchConfig({
                    boxHeightMode: "custom",
                    boxHeightPct: 0.84,
                    maxWidthPct: 0.88,
                    x: 0.5,
                    y: 0.5,
                  })
            }
            className="rounded border border-[#363636] bg-[#1a1a1a] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
            title="Expand Card Bounds to frame full content area for top/bottom subtext pinning"
          >
            {aspectRatio === "9:16" ? "Fit 9:16" : "Full Frame"}
          </button>
        }
      >
        <div className="space-y-2 rounded-md border border-white/[0.07] bg-[#1a1a1a] p-2">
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
                  onClick={() => patchConfig({ boxHeightMode: m.id })}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                    (config.boxHeightMode ?? "auto") === m.id
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#363636] bg-[#141414] text-neutral-400 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {config.boxHeightMode === "custom" && (
            <>
              <SliderInput
                label="Height"
                value={config.boxHeightPct ?? 0.75}
                min={0.15}
                max={0.95}
                step={0.01}
                displayScale={100}
                suffix="%"
                onChange={(boxHeightPct) => patchConfig({ boxHeightPct })}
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
                      onClick={() => patchConfig({ verticalAlign: opt.id })}
                      className={`rounded border py-1 text-[10px] font-medium transition ${
                        (config.verticalAlign ?? "center") === opt.id
                          ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                          : "border-[#363636] bg-[#141414] text-neutral-400 hover:text-white"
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
            Hover the card on the preview and drag its edges to resize bounds directly.
          </div>
        </div>

        <PositionControls
          x={config.x}
          y={config.y}
          presets={positionPresets}
          onChange={(pos) => patchConfig(pos)}
        />
      </InspectorSection>

      {/* Scoped Reset */}
      <div className="pt-3">
        <button
          type="button"
          onClick={onReset}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#363636] bg-[#1a1a1a] py-2 text-[11px] text-neutral-300 transition hover:border-[#FF6600] hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          {isTitle ? "Reset Title Card Style" : "Reset End Card Style"}
        </button>
      </div>
    </div>
  );
});
