import { memo, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Info,
  Maximize2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Wand2,
} from "lucide-react";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_TITLE_CARD_CONFIG,
  MAX_CARD_SUBTEXTS,
  cloneCardSubtextStyle,
  createDefaultSubtextStyle,
  createSubtextId,
  isAdvancedTransition,
  resolveCardSubtextStyle,
  resolveCardSubtexts,
  resolveEffectiveSubtextColor,
  type AspectRatio,
  type CardDeadAirMode,
  type CardHeightMode,
  type CardSubtextEntryOrder,
  type CardSubtextStyleConfig,
  type CardSubtextTextItem,
  type CardVerticalAlign,
  type CardVisualStyleConfig,
  type EndCardBehavior,
  type EndCardConfig,
  type MediaAsset,
  type SubtextEntryTimingMode,
  type SubtextPositionMode,
  type TextAlign,
  type TitleCardBehavior,
  type TitleCardConfig,
  type TitleCardText,
} from "../shared/types";
import { buildLinearGradientCss } from "../shared/colorUtils";
import { formatTimestamp } from "../shared/subtitles";
import { computeTitleCardPositionPresets } from "../shared/positionPresets";
import type {
  ResolvedEndCardTiming,
  ResolvedExportDeadAir,
  ResolvedTitleCardTiming,
} from "../shared/titleCard";
import { SliderInput } from "./SliderInput";
import { CharBgControls } from "./ui/CharBgControls";
import { ColorFillControl } from "./ui/ColorFillControl";
import { ColorHexInput } from "./ui/ColorHexInput";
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
  isPlaying?: boolean;
  isPinnedPreview?: boolean;
  isOutsideWindowWhilePaused?: boolean;
  selectedBlockId?: string | null;
  onSelectBlock?: (blockId: string) => void;
  onTogglePinPreview?: () => void;
  onJumpToCard?: () => void;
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
    isPlaying = false,
    isPinnedPreview = true,
    isOutsideWindowWhilePaused = false,
    selectedBlockId,
    onSelectBlock,
    onTogglePinPreview,
    onJumpToCard,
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
  const [localTargetId, setLocalTargetId] = useState<string>("title");

  // Sync external selection (e.g. clicking a free subtext on the canvas stage)
  useEffect(() => {
    if (selectedBlockId) {
      setLocalTargetId(selectedBlockId);
    }
  }, [selectedBlockId]);

  const activeTargetId = useMemo(() => {
    if (localTargetId === "title") return "title";
    return subtexts.some((s) => s.id === localTargetId) ? localTargetId : "title";
  }, [localTargetId, subtexts]);

  const selectTarget = (id: string) => {
    setLocalTargetId(id);
    onSelectBlock?.(id);
  };

  const activeSubIdx = useMemo(
    () => (activeTargetId === "title" ? -1 : subtexts.findIndex((s) => s.id === activeTargetId)),
    [activeTargetId, subtexts]
  );
  const activeSubItem = activeSubIdx >= 0 ? subtexts[activeSubIdx] : null;
  const activeSubStyle = useMemo(
    () =>
      activeSubItem && activeSubIdx >= 0
        ? resolveCardSubtextStyle(config, activeSubItem.id, activeSubIdx)
        : null,
    [activeSubItem, activeSubIdx, config]
  );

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

  const freePosPresets = useMemo(
    () =>
      computeTitleCardPositionPresets({
        aspectRatio,
        titleFontSizePx: activeSubStyle?.fontSizePx ?? config.subtextFontSizePx,
        subtextFontSizePx: activeSubStyle?.fontSizePx ?? config.subtextFontSizePx,
        subtextGapPx: 0,
        hasSubtext: false,
      }),
    [aspectRatio, activeSubStyle?.fontSizePx, config.subtextFontSizePx]
  );

  const patchConfig = (patch: Partial<TitleCardConfig> & Partial<EndCardConfig>) => {
    if (props.variant === "title") {
      props.onChangeConfig(patch);
    } else {
      props.onChangeConfig(patch);
    }
  };

  // --- Subtext CRUD helpers (inline in Content + unified target styling) ---
  const ensureStyleList = (): CardSubtextStyleConfig[] =>
    subtexts.map((item, idx) => resolveCardSubtextStyle(config, item.id, idx));

  const commitSubtexts = (
    nextItems: CardSubtextTextItem[],
    nextStyles?: CardSubtextStyleConfig[]
  ) => {
    onChangeText({
      subtext: nextItems[0]?.text ?? "",
      subtexts: nextItems,
    });
    if (nextStyles) {
      const first = nextStyles[0];
      const firstEff = first ? resolveEffectiveSubtextColor(config, first) : null;
      patchConfig({
        subtextStyles: nextStyles,
        ...(first && firstEff
          ? {
              subtextFontSizePx: first.fontSizePx,
              subtextBold: first.bold,
              subtextColor: firstEff.color,
              subtextOpacity: first.opacity,
              subtextGapPx: first.gapPx,
            }
          : {}),
      });
    }
  };

  const handleAddSubtext = () => {
    if (subtexts.length >= MAX_CARD_SUBTEXTS) return;
    const newId = createSubtextId(subtexts.length);
    const nextItems: CardSubtextTextItem[] = [...subtexts, { id: newId, text: "" }];
    const currentStyles = ensureStyleList();
    const newStyle = createDefaultSubtextStyle(newId, config);
    commitSubtexts(nextItems, [...currentStyles, newStyle]);
    selectTarget(newId);
  };

  const handleDuplicateSubtext = (idx: number) => {
    if (subtexts.length >= MAX_CARD_SUBTEXTS) return;
    const srcItem = subtexts[idx];
    const currentStyles = ensureStyleList();
    const srcStyle = currentStyles[idx];
    const newId = createSubtextId(subtexts.length);
    const nextItems = [...subtexts];
    nextItems.splice(idx + 1, 0, { id: newId, text: srcItem.text });
    const nextStyles = [...currentStyles];
    nextStyles.splice(idx + 1, 0, { ...cloneCardSubtextStyle(srcStyle), id: newId });
    commitSubtexts(nextItems, nextStyles);
    selectTarget(newId);
  };

  const handleDeleteSubtext = (idx: number) => {
    const removed = subtexts[idx];
    const nextItems = subtexts.filter((_, i) => i !== idx);
    const nextStyles = ensureStyleList().filter((_, i) => i !== idx);
    commitSubtexts(nextItems, nextStyles);
    if (activeTargetId === removed?.id) {
      selectTarget(nextItems[Math.max(0, idx - 1)]?.id ?? "title");
    }
  };

  const handleMoveSubtext = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= subtexts.length) return;
    const nextItems = [...subtexts];
    [nextItems[idx], nextItems[target]] = [nextItems[target], nextItems[idx]];
    const nextStyles = ensureStyleList();
    [nextStyles[idx], nextStyles[target]] = [nextStyles[target], nextStyles[idx]];
    commitSubtexts(nextItems, nextStyles);
  };

  const handleUpdateSubtextText = (idx: number, value: string) => {
    const nextItems = subtexts.map((it, i) => (i === idx ? { ...it, text: value } : it));
    commitSubtexts(nextItems);
  };

  const handleUpdateSubtextStyle = (
    idx: number,
    patch: Partial<CardSubtextStyleConfig>,
    cardPatch?: Partial<CardVisualStyleConfig>
  ) => {
    const nextStyles = ensureStyleList().map((st, i) =>
      i === idx ? { ...st, ...patch } : st
    );
    const first = nextStyles[0];
    const firstEff = first ? resolveEffectiveSubtextColor(config, first) : null;
    patchConfig({
      ...cardPatch,
      subtextStyles: nextStyles,
      ...(idx === 0 && first && firstEff
        ? {
            subtextFontSizePx: first.fontSizePx,
            subtextBold: first.bold,
            subtextColor: firstEff.color,
            subtextOpacity: first.opacity,
            subtextGapPx: first.gapPx,
          }
        : {}),
    });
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

  const subPlaceholder = isTitle
    ? "Artist name, album, or subtitle..."
    : "Subscribe, channel link, or credits...";

  const showOutsideWindowBar =
    !isPlaying &&
    isOutsideWindowWhilePaused &&
    (!isTitle || props.config.behavior !== "always") &&
    Boolean(onTogglePinPreview || onJumpToCard);

  const renderTimingSection = () => (
    <InspectorSection title="Card Timing & Dead Air" badge={timingBadge}>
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
                  Adds <span className="font-mono text-emerald-300">+{deadAirSec.toFixed(2)}s</span>{" "}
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
  );

  const subEffColor = activeSubStyle
    ? resolveEffectiveSubtextColor(config, activeSubStyle)
    : null;
  const subTitlePreviewStyle: React.CSSProperties | undefined =
    subEffColor && subEffColor.colorSource === "match-title"
      ? subEffColor.colorMode === "gradient"
        ? {
            background: buildLinearGradientCss(
              subEffColor.gradientColors,
              subEffColor.gradientDirection
            ),
          }
        : { backgroundColor: subEffColor.color }
      : undefined;

  return (
    <div className="text-xs">
      {/* Auto-Pin Preview Banner when paused outside the card's time window */}
      {showOutsideWindowBar && (
        <div
          className={`mb-2 flex items-center justify-between gap-1.5 rounded-md border px-2 py-1.5 text-[10px] ${
            isPinnedPreview
              ? isTitle
                ? "border-[#3771C8]/60 bg-[#3771C8]/15 text-blue-100"
                : "border-[#00AA00]/60 bg-[#00AA00]/15 text-emerald-100"
              : "border-white/[0.1] bg-[#1a1a1a] text-neutral-300"
          }`}
        >
          <span className="truncate font-medium">
            {isPinnedPreview
              ? `Previewing ${isTitle ? "Title" : "End"} Card (paused)`
              : `Hidden at playhead (${formatTimestamp(timing.startSec)}–${formatTimestamp(timing.endSec)})`}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {onTogglePinPreview && (
              <button
                type="button"
                onClick={onTogglePinPreview}
                className="flex items-center gap-1 rounded border border-white/[0.15] bg-[#1c1c1c] px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-white/30 hover:text-white"
                title={
                  isPinnedPreview
                    ? "Hide paused preview (follow playhead timing)"
                    : "Pin card on preview while paused"
                }
              >
                {isPinnedPreview ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}
                <span>{isPinnedPreview ? "Hide" : "Pin"}</span>
              </button>
            )}
            {onJumpToCard && timing.shouldRender && (
              <button
                type="button"
                onClick={onJumpToCard}
                className="flex items-center gap-0.5 rounded border border-[#FF6600]/60 bg-[#FF6600]/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-100 hover:bg-[#FF6600]/35"
                title={`Seek playhead to ${formatTimestamp(timing.startSec)}`}
              >
                <Play className="h-2.5 w-2.5" />
                <span>Jump</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1. Unified Content: Main Title + Inline Subtexts right together */}
      <InspectorSection
        title="Content"
        defaultOpen
        badge={
          subtexts.length > 0
            ? `Title + ${subtexts.length} sub`
            : text.title.trim()
              ? text.title.trim().slice(0, 16)
              : "Empty"
        }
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
        {/* Main Title Block */}
        <div
          onClick={() => selectTarget("title")}
          className={`space-y-1 rounded-md border p-2 transition ${
            activeTargetId === "title"
              ? "border-[#3771C8]/80 bg-[#1a2230]/50"
              : "border-[#323232] bg-[#181818] hover:border-[#484848]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-neutral-200">
              {isTitle ? "Main Title" : "Main Heading"}
            </span>
            <span
              className={`rounded px-1.5 py-px text-[9px] font-semibold ${
                activeTargetId === "title"
                  ? "bg-[#3771C8] text-white"
                  : "bg-[#252525] text-neutral-400"
              }`}
            >
              {activeTargetId === "title" ? "Styling" : "Style"}
            </span>
          </div>
          <textarea
            rows={2}
            value={text.title}
            onFocus={() => selectTarget("title")}
            onChange={(e) => onChangeText({ title: e.target.value })}
            placeholder={isTitle ? "Song title..." : "Thanks for watching!"}
            className="w-full resize-y rounded border border-[#363636] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
          />
        </div>

        {/* Inline Subtexts List */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
              Subtexts ({subtexts.length}/{MAX_CARD_SUBTEXTS})
            </span>
            <button
              type="button"
              disabled={subtexts.length >= MAX_CARD_SUBTEXTS}
              onClick={handleAddSubtext}
              className="flex items-center gap-1 rounded border border-[#3771C8]/70 bg-[#3771C8]/20 px-2 py-0.5 text-[10px] font-semibold text-blue-100 hover:bg-[#3771C8]/35 disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              <span>Add Subtext</span>
            </button>
          </div>

          {subtexts.map((item, idx) => {
            const isSelected = activeTargetId === item.id;
            return (
              <div
                key={item.id}
                onClick={() => selectTarget(item.id)}
                className={`space-y-1 rounded-md border p-2 transition ${
                  isSelected
                    ? "border-[#FF6600]/80 bg-[#2a1f16]/55"
                    : "border-[#323232] bg-[#181818] hover:border-[#484848]"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[#141414] px-1.5 py-px font-mono text-[9px] text-neutral-300">
                      Sub #{idx + 1}
                    </span>
                    <span
                      className={`rounded px-1.5 py-px text-[9px] font-semibold ${
                        isSelected
                          ? "bg-[#FF6600] text-black"
                          : "bg-[#252525] text-neutral-400"
                      }`}
                    >
                      {isSelected ? "Styling" : "Style"}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveSubtext(idx, -1)}
                      className="rounded p-0.5 text-neutral-400 hover:bg-[#333] hover:text-white disabled:opacity-30"
                      title="Move up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === subtexts.length - 1}
                      onClick={() => handleMoveSubtext(idx, 1)}
                      className="rounded p-0.5 text-neutral-400 hover:bg-[#333] hover:text-white disabled:opacity-30"
                      title="Move down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={subtexts.length >= MAX_CARD_SUBTEXTS}
                      onClick={() => handleDuplicateSubtext(idx)}
                      className="rounded p-0.5 text-neutral-400 hover:bg-[#333] hover:text-white disabled:opacity-30"
                      title="Duplicate subtext"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSubtext(idx)}
                      className="rounded p-0.5 text-neutral-400 hover:bg-red-500/20 hover:text-red-300"
                      title="Delete subtext"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <textarea
                  rows={1}
                  value={item.text}
                  onFocus={() => selectTarget(item.id)}
                  onChange={(e) => handleUpdateSubtextText(idx, e.target.value)}
                  placeholder={subPlaceholder}
                  className="w-full resize-y rounded border border-[#363636] bg-[#141414] px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#FF6600] focus:outline-none"
                />
              </div>
            );
          })}
        </div>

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

      {/* Unified Target Selector Strip (switches all style sections below between Main Title & Subtexts) */}
      {subtexts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-white/[0.08] bg-[#191919] px-1 py-2">
          <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
            Style:
          </span>
          <button
            type="button"
            onClick={() => selectTarget("title")}
            className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
              activeTargetId === "title"
                ? "border-[#3771C8] bg-[#3771C8] text-white"
                : "border-[#343434] bg-[#222] text-neutral-300 hover:border-white/25 hover:text-white"
            }`}
          >
            {isTitle ? "Main Title" : "Heading"}
          </button>
          {subtexts.map((item, idx) => {
            const active = activeTargetId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTarget(item.id)}
                className={`max-w-[110px] truncate rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                  active
                    ? "border-[#FF6600] bg-[#FF6600] text-black"
                    : "border-[#343434] bg-[#222] text-neutral-300 hover:border-[#FF6600]/60 hover:text-white"
                }`}
                title={item.text.trim() || `Subtext #${idx + 1}`}
              >
                Sub #{idx + 1}
              </button>
            );
          })}
        </div>
      )}

      {/* === BRANCH A: MAIN TITLE / HEADING STYLE SECTIONS === */}
      {activeTargetId === "title" && (
        <>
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

          {renderTimingSection()}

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

          <InspectorSection title="Stroke, Shadow & Box" badge={strokeBadge}>
            <StrokeShadowBoxControls values={config} onChange={(patch) => patchConfig(patch)} />
          </InspectorSection>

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
        </>
      )}

      {/* === BRANCH B: SELECTED SUBTEXT STYLE SECTIONS (Same clean layout, Match Title defaults) === */}
      {activeSubItem && activeSubStyle && subEffColor && (
        <>
          <InspectorSection
            title={`Sub #${activeSubIdx + 1} Typography & Color`}
            defaultOpen
            badge={`${activeSubStyle.fontSizePx}px · ${
              subEffColor.colorSource === "match-title" ? "Match Title" : "Custom"
            }`}
          >
            {/* Font Override */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-400">Font</span>
                <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-neutral-300 select-none">
                  <input
                    type="checkbox"
                    checked={!activeSubStyle.fontFamily}
                    onChange={(e) =>
                      handleUpdateSubtextStyle(activeSubIdx, {
                        fontFamily: e.target.checked ? undefined : config.fontFamily,
                      })
                    }
                    className="h-3 w-3 accent-[#3771C8]"
                  />
                  <span>Match Card Font</span>
                </label>
              </div>
              {activeSubStyle.fontFamily && (
                <FontPicker
                  value={activeSubStyle.fontFamily}
                  onChange={(fontFamily) =>
                    handleUpdateSubtextStyle(activeSubIdx, { fontFamily })
                  }
                  ariaLabel={`Subtext ${activeSubIdx + 1} Font Family`}
                />
              )}
            </div>

            {/* Size + Same as Title + Bold */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSubtextStyle(activeSubIdx, {
                      fontSizePx: config.titleFontSizePx,
                    })
                  }
                  className="flex items-center gap-1 rounded border border-[#434343] bg-[#161616] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title={`Set subtext size to match Main Title (${config.titleFontSizePx}px)`}
                >
                  <Maximize2 className="h-2.5 w-2.5 text-[#3771C8]" />
                  <span>Same as Title ({config.titleFontSizePx}px)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSubtextStyle(activeSubIdx, { bold: !activeSubStyle.bold })
                  }
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                    activeSubStyle.bold
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  <Bold className="h-3 w-3" />
                  <span>Bold</span>
                </button>
              </div>

              <SliderInput
                label="Size"
                value={activeSubStyle.fontSizePx}
                min={16}
                max={140}
                step={2}
                suffix="px"
                onChange={(fontSizePx) =>
                  handleUpdateSubtextStyle(activeSubIdx, { fontSizePx: Math.round(fontSizePx) })
                }
              />
            </div>

            {/* Live Match Title / Custom Color Control */}
            <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-400">Color</span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: "match-title", label: "Match Title" },
                      { id: "custom", label: "Custom" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        handleUpdateSubtextStyle(activeSubIdx, {
                          colorSource: m.id,
                          ...(m.id === "custom"
                            ? {
                                color: subEffColor.color,
                                colorMode: subEffColor.colorMode,
                                gradientColors: [...subEffColor.gradientColors],
                                gradientDirection: subEffColor.gradientDirection,
                              }
                            : {}),
                        })
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                        subEffColor.colorSource === m.id
                          ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {subEffColor.colorSource === "match-title" ? (
                <div className="flex items-center gap-2 rounded border border-white/[0.07] bg-[#161616] px-2 py-1.5 text-[10px] text-neutral-400">
                  <span
                    className="h-4 w-7 shrink-0 rounded border border-white/20"
                    style={subTitlePreviewStyle}
                  />
                  <span>
                    Tracking {isTitle ? "Title" : "Heading"}{" "}
                    {subEffColor.colorMode === "gradient" ? "gradient" : subEffColor.color}
                  </span>
                </div>
              ) : (
                <ColorFillControl
                  label="Custom Fill"
                  colorMode={activeSubStyle.colorMode}
                  solidColor={activeSubStyle.color}
                  gradientColors={activeSubStyle.gradientColors}
                  gradientDirection={activeSubStyle.gradientDirection}
                  defaultGradientColors={config.titleGradientColors}
                  onChangeMode={(colorMode) =>
                    handleUpdateSubtextStyle(activeSubIdx, { colorSource: "custom", colorMode })
                  }
                  onChangeSolidColor={(color) =>
                    handleUpdateSubtextStyle(activeSubIdx, { colorSource: "custom", color })
                  }
                  onChangeGradientColors={(gradientColors) =>
                    handleUpdateSubtextStyle(activeSubIdx, {
                      colorSource: "custom",
                      gradientColors,
                    })
                  }
                  onChangeGradientDirection={(gradientDirection) =>
                    handleUpdateSubtextStyle(activeSubIdx, {
                      colorSource: "custom",
                      gradientDirection,
                    })
                  }
                />
              )}
            </div>

            <SliderInput
              label="Opacity"
              value={activeSubStyle.opacity}
              min={0.2}
              max={1}
              step={0.05}
              displayScale={100}
              suffix="%"
              onChange={(opacity) => handleUpdateSubtextStyle(activeSubIdx, { opacity })}
            />

            {/* Spacing */}
            <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
              {activeSubStyle.positionMode !== "free" && (
                <SliderInput
                  label="Gap Above"
                  value={activeSubStyle.gapPx}
                  min={-32}
                  max={96}
                  step={1}
                  suffix="px"
                  onChange={(gapPx) =>
                    handleUpdateSubtextStyle(activeSubIdx, { gapPx: Math.round(gapPx) })
                  }
                />
              )}
              <div className="grid grid-cols-2 gap-2">
                <SliderInput
                  label="Letter Space"
                  value={activeSubStyle.letterSpacingPx}
                  min={-8}
                  max={32}
                  step={0.5}
                  decimals={1}
                  suffix="px"
                  inputWidthClass="w-11"
                  onChange={(letterSpacingPx) =>
                    handleUpdateSubtextStyle(activeSubIdx, { letterSpacingPx })
                  }
                />
                <SliderInput
                  label="Line Height"
                  value={activeSubStyle.lineHeightMult}
                  min={0.85}
                  max={1.8}
                  step={0.02}
                  decimals={2}
                  suffix="x"
                  inputWidthClass="w-11"
                  onChange={(lineHeightMult) =>
                    handleUpdateSubtextStyle(activeSubIdx, { lineHeightMult })
                  }
                />
              </div>
            </div>
          </InspectorSection>

          <InspectorSection
            title="Placement & Alignment"
            badge={activeSubStyle.positionMode ?? "flow"}
          >
            <div className="space-y-1">
              <span className="block text-[10px] text-neutral-400">Position Mode</span>
              <select
                value={activeSubStyle.positionMode ?? "flow"}
                onChange={(e) => {
                  const nextMode = e.target.value as SubtextPositionMode;
                  const isPin =
                    nextMode === "pin-top" ||
                    nextMode === "pin-center" ||
                    nextMode === "pin-bottom";
                  const autoExpandCardBounds: Partial<CardVisualStyleConfig> | undefined =
                    isPin && config.boxHeightMode !== "custom"
                      ? {
                          boxHeightMode: "custom",
                          boxHeightPct: aspectRatio === "9:16" ? 0.6 : 0.8,
                          ...(aspectRatio === "9:16" ? { y: 0.45 } : {}),
                        }
                      : undefined;
                  handleUpdateSubtextStyle(
                    activeSubIdx,
                    { positionMode: nextMode },
                    autoExpandCardBounds
                  );
                }}
                className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
                aria-label={`Subtext ${activeSubIdx + 1} Position Mode`}
              >
                <option value="flow">Flow (Stack with Title)</option>
                <option value="pin-top">Pin to Top of Card Bounds</option>
                <option value="pin-center">Pin to Center of Card Bounds</option>
                <option value="pin-bottom">Pin to Bottom of Card Bounds</option>
                <option value="free">Free Position (Draggable X / Y)</option>
              </select>
            </div>

            <div className="space-y-1">
              <span className="block text-[10px] text-neutral-400">Horizontal Align</span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: "match-card", label: "Match", icon: null },
                    { id: "left", label: "Left", icon: AlignLeft },
                    { id: "center", label: "Center", icon: AlignCenter },
                    { id: "right", label: "Right", icon: AlignRight },
                  ] as Array<{
                    id: TextAlign | "match-card";
                    label: string;
                    icon: typeof AlignLeft | null;
                  }>
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = (activeSubStyle.alignOverride ?? "match-card") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        handleUpdateSubtextStyle(activeSubIdx, { alignOverride: opt.id })
                      }
                      className={`flex items-center justify-center gap-1 rounded border py-1 text-[10px] font-medium transition ${
                        active
                          ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                      }`}
                      title={`Horizontal align: ${opt.label}`}
                    >
                      {Icon ? <Icon className="h-3 w-3" /> : <span>{opt.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {activeSubStyle.positionMode === "free" && (
              <div className="space-y-1.5 rounded border border-[#383838] bg-[#181818] p-2">
                <PositionControls
                  x={activeSubStyle.freeX ?? 0.5}
                  y={activeSubStyle.freeY ?? 0.82}
                  presets={freePosPresets}
                  onChange={(pos) =>
                    handleUpdateSubtextStyle(activeSubIdx, {
                      ...(pos.x !== undefined ? { freeX: pos.x } : {}),
                      ...(pos.y !== undefined ? { freeY: pos.y } : {}),
                    })
                  }
                />
                <div className="text-[10px] text-neutral-500">
                  Tip: Drag this subtext directly on the preview canvas.
                </div>
              </div>
            )}
          </InspectorSection>

          <InspectorSection
            title="Motion & Entry Timing"
            badge={
              activeSubStyle.transitionMode === "custom"
                ? formatTransitionLabel(
                    activeSubStyle.transitionEffect,
                    activeSubStyle.transitionMs
                  )
                : "Match Title"
            }
          >
            <div className="space-y-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Entry Timing
              </span>
              <select
                value={activeSubStyle.entryTimingMode ?? "match-card"}
                onChange={(e) =>
                  handleUpdateSubtextStyle(activeSubIdx, {
                    entryTimingMode: e.target.value as SubtextEntryTimingMode,
                  })
                }
                className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 text-[11px] text-neutral-100 focus:border-[#FF6600] focus:outline-none"
                aria-label={`Subtext ${activeSubIdx + 1} Entry Timing`}
              >
                <option value="match-card">
                  Follow Card (
                  {config.subtextEntryOrder === "sequential"
                    ? "One After Another"
                    : "Together with Title"}
                  )
                </option>
                <option value="together">Show Together with Title</option>
                <option value="after-previous">Wait for Previous to Finish</option>
                <option value="custom-delay">Custom Delay (ms)</option>
              </select>
            </div>

            {activeSubStyle.entryTimingMode === "custom-delay" && (
              <SliderInput
                label="Entry Delay"
                value={activeSubStyle.transitionOptions.enterDelayMs ?? 0}
                min={0}
                max={5000}
                step={50}
                nudgeStep={25}
                suffix="ms"
                inputWidthClass="w-14"
                onChange={(enterDelayMs) =>
                  handleUpdateSubtextStyle(activeSubIdx, {
                    transitionOptions: {
                      ...activeSubStyle.transitionOptions,
                      enterDelayMs: Math.round(enterDelayMs),
                    },
                  })
                }
              />
            )}

            <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Transition
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "match-title", label: "Match Title" },
                    { id: "custom", label: "Custom" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      handleUpdateSubtextStyle(activeSubIdx, { transitionMode: m.id })
                    }
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      activeSubStyle.transitionMode === m.id
                        ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {activeSubStyle.transitionMode === "custom" && (
              <TransitionDropdownControls
                mode="card"
                transitionEffect={activeSubStyle.transitionEffect}
                transitionMs={activeSubStyle.transitionMs}
                transitionOptions={activeSubStyle.transitionOptions}
                showEnterDelay={activeSubStyle.entryTimingMode !== "custom-delay"}
                onChangeTransitionEffect={(transitionEffect) =>
                  handleUpdateSubtextStyle(activeSubIdx, { transitionEffect })
                }
                onChangeTransitionMs={(transitionMs) =>
                  handleUpdateSubtextStyle(activeSubIdx, { transitionMs })
                }
                onChangeTransitionOptions={(transitionOptions) =>
                  handleUpdateSubtextStyle(activeSubIdx, { transitionOptions })
                }
              />
            )}

            <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Still / Idle Effect
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "match-title", label: "Match Title" },
                    { id: "custom", label: "Custom" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleUpdateSubtextStyle(activeSubIdx, { idleMode: m.id })}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      activeSubStyle.idleMode === m.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {activeSubStyle.idleMode === "custom" && (
              <IdleEffectControls
                label="Subtext Idle Effect"
                idleEffect={activeSubStyle.idleEffect}
                onChange={(idleEffect) =>
                  handleUpdateSubtextStyle(activeSubIdx, { idleEffect })
                }
              />
            )}
          </InspectorSection>

          <InspectorSection
            title="Stroke & Shadow"
            badge={
              activeSubStyle.strokeShadowMode === "custom" ? "Custom" : "Match Title"
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Source
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "match-title", label: "Match Title" },
                    { id: "custom", label: "Custom" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      handleUpdateSubtextStyle(activeSubIdx, { strokeShadowMode: m.id })
                    }
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      (activeSubStyle.strokeShadowMode ?? "match-title") === m.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {activeSubStyle.strokeShadowMode === "custom" && (
              <div className="space-y-2 rounded border border-[#383838] bg-[#181818] p-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Stroke Color</span>
                    <ColorHexInput
                      value={activeSubStyle.outlineColor ?? config.outlineColor}
                      fallback="#000000"
                      onChange={(outlineColor) =>
                        handleUpdateSubtextStyle(activeSubIdx, { outlineColor })
                      }
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Shadow Color</span>
                    <ColorHexInput
                      value={activeSubStyle.shadowColor ?? config.shadowColor ?? "#000000"}
                      fallback="#000000"
                      onChange={(shadowColor) =>
                        handleUpdateSubtextStyle(activeSubIdx, { shadowColor })
                      }
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                    />
                  </div>
                </div>
                <SliderInput
                  label="Stroke Width"
                  value={activeSubStyle.outlineWidth ?? config.outlineWidth}
                  min={0}
                  max={8}
                  step={0.5}
                  decimals={2}
                  nudgeStep={0.5}
                  onChange={(outlineWidth) =>
                    handleUpdateSubtextStyle(activeSubIdx, { outlineWidth })
                  }
                />
                <SliderInput
                  label="Drop Shadow"
                  value={activeSubStyle.shadowDepth ?? config.shadowDepth}
                  min={0}
                  max={8}
                  step={0.5}
                  decimals={2}
                  nudgeStep={0.5}
                  onChange={(shadowDepth) =>
                    handleUpdateSubtextStyle(activeSubIdx, { shadowDepth })
                  }
                />
              </div>
            )}
          </InspectorSection>

          <InspectorSection
            title="Cutout Background"
            badge={activeSubStyle.charBgMode === "custom" ? "Custom" : "Match Title"}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Source
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "match-title", label: "Match Title" },
                    { id: "custom", label: "Custom" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleUpdateSubtextStyle(activeSubIdx, { charBgMode: m.id })}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      activeSubStyle.charBgMode === m.id
                        ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {activeSubStyle.charBgMode === "custom" && (
              <CharBgControls
                title={`Subtext #${activeSubIdx + 1} Cutout Background`}
                config={activeSubStyle.charBackground}
                sampleText={activeSubItem.text}
                charBgAssets={charBgAssets}
                onUploadCharBgImages={onUploadCharBgImages}
                onChange={(charBackground) =>
                  handleUpdateSubtextStyle(activeSubIdx, { charBackground })
                }
              />
            )}
          </InspectorSection>

          {renderTimingSection()}
        </>
      )}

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
