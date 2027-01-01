import { memo, useMemo, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  ChevronDown,
  ChevronRight,
  Copy,
  Maximize2,
  Plus,
  Trash2,
} from "lucide-react";
import {
  MAX_CARD_SUBTEXTS,
  cloneCardSubtextStyle,
  createDefaultSubtextStyle,
  createSubtextId,
  resolveCardSubtextStyle,
  resolveCardSubtexts,
  type AspectRatio,
  type CardSubtextStyleConfig,
  type CardSubtextTextItem,
  type CardVisualStyleConfig,
  type MediaAsset,
  type SubtextEntryTimingMode,
  type SubtextPositionMode,
  type TextAlign,
  type TitleCardText,
  type TitleCardTransition,
} from "../../shared/types";
import { computeTitleCardPositionPresets } from "../../shared/positionPresets";
import { SliderInput } from "../SliderInput";
import { CharBgControls } from "./CharBgControls";
import { ColorFillControl } from "./ColorFillControl";
import { ColorHexInput } from "./ColorHexInput";
import { FontPicker } from "./FontPicker";
import { PositionControls } from "./PositionControls";
import { IdleEffectControls, TransitionDropdownControls } from "./TextEffectsControls";

interface CardSubtextsEditorProps {
  cardConfig: CardVisualStyleConfig & {
    transitionEffect: TitleCardTransition;
    transitionMs: number;
  };
  cardText: TitleCardText;
  aspectRatio?: AspectRatio;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onChangeCardConfig: (patch: Partial<CardVisualStyleConfig>) => void;
  onChangeCardText: (patch: Partial<TitleCardText>) => void;
  placeholder?: string;
}

export const CardSubtextsEditor = memo(function CardSubtextsEditor({
  cardConfig,
  cardText,
  aspectRatio = "16:9",
  charBgAssets,
  onUploadCharBgImages,
  onChangeCardConfig,
  onChangeCardText,
  placeholder = "Artist name, subtitle, or extra line...",
}: CardSubtextsEditorProps) {
  const subtexts = resolveCardSubtexts(cardText);
  const [expandedId, setExpandedId] = useState<string | null>(() => subtexts[0]?.id ?? null);
  const freePosPresets = useMemo(
    () =>
      computeTitleCardPositionPresets({
        aspectRatio,
        titleFontSizePx: cardConfig.subtextFontSizePx,
        subtextFontSizePx: cardConfig.subtextFontSizePx,
        subtextGapPx: 0,
        hasSubtext: false,
      }),
    [aspectRatio, cardConfig.subtextFontSizePx]
  );

  const commitSubtexts = (
    nextItems: CardSubtextTextItem[],
    nextStyles?: CardSubtextStyleConfig[]
  ) => {
    onChangeCardText({
      subtext: nextItems[0]?.text ?? "",
      subtexts: nextItems,
    });
    if (nextStyles) {
      const first = nextStyles[0];
      onChangeCardConfig({
        subtextStyles: nextStyles,
        ...(first
          ? {
              subtextFontSizePx: first.fontSizePx,
              subtextBold: first.bold,
              subtextColor: first.color,
              subtextOpacity: first.opacity,
              subtextGapPx: first.gapPx,
            }
          : {}),
      });
    }
  };

  const ensureStyleList = (): CardSubtextStyleConfig[] =>
    subtexts.map((item, idx) => resolveCardSubtextStyle(cardConfig, item.id, idx));

  const handleAddSubtext = () => {
    if (subtexts.length >= MAX_CARD_SUBTEXTS) return;
    const newId = createSubtextId(subtexts.length);
    const nextItems: CardSubtextTextItem[] = [...subtexts, { id: newId, text: "" }];
    const currentStyles = ensureStyleList();
    const newStyle = createDefaultSubtextStyle(newId, cardConfig);
    commitSubtexts(nextItems, [...currentStyles, newStyle]);
    setExpandedId(newId);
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
    setExpandedId(newId);
  };

  const handleDeleteSubtext = (idx: number) => {
    const removed = subtexts[idx];
    const nextItems = subtexts.filter((_, i) => i !== idx);
    const nextStyles = ensureStyleList().filter((_, i) => i !== idx);
    commitSubtexts(nextItems, nextStyles);
    if (expandedId === removed?.id) {
      setExpandedId(nextItems[Math.max(0, idx - 1)]?.id ?? null);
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

  const handleUpdateText = (idx: number, value: string) => {
    const nextItems = subtexts.map((it, i) => (i === idx ? { ...it, text: value } : it));
    commitSubtexts(nextItems);
  };

  const handleUpdateStyle = (
    idx: number,
    patch: Partial<CardSubtextStyleConfig>,
    cardPatch?: Partial<CardVisualStyleConfig>
  ) => {
    const nextStyles = ensureStyleList().map((st, i) =>
      i === idx ? { ...st, ...patch } : st
    );
    const first = nextStyles[0];
    onChangeCardConfig({
      ...cardPatch,
      subtextStyles: nextStyles,
      ...(idx === 0 && first
        ? {
            subtextFontSizePx: first.fontSizePx,
            subtextBold: first.bold,
            subtextColor: first.color,
            subtextOpacity: first.opacity,
            subtextGapPx: first.gapPx,
          }
        : {}),
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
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

      {subtexts.length === 0 ? (
        <div className="rounded border border-dashed border-[#434343] bg-[#1a1a1a] px-2.5 py-2 text-[11px] text-neutral-400">
          No subtexts yet. Click <span className="text-blue-200">+ Add Subtext</span> to add one or
          more subtitles with independent size, spacing, effects, or cutout backgrounds.
        </div>
      ) : (
        <div className="space-y-2">
          {subtexts.map((item, idx) => {
            const st = resolveCardSubtextStyle(cardConfig, item.id, idx);
            const isOpen = expandedId === item.id;
            const preview = item.text.trim() || "(Empty subtext)";

            return (
              <div
                key={item.id}
                className="overflow-hidden rounded-md border border-[#434343] bg-[#1f1f1f]"
              >
                {/* Accordion Header */}
                <div className="flex items-center gap-1 bg-[#242424] px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : item.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                    )}
                    <span className="shrink-0 rounded bg-[#161616] px-1.5 py-0.5 font-mono text-[9px] text-neutral-300">
                      #{idx + 1}
                    </span>
                    <span className="truncate text-[11px] font-medium text-neutral-200">
                      {preview}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-neutral-500">
                      {st.fontSizePx}px
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5 pl-1">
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

                {/* Expanded Subtext Controls */}
                {isOpen && (
                  <div className="space-y-2.5 border-t border-[#363636] p-2.5">
                    <textarea
                      rows={2}
                      value={item.text}
                      onChange={(e) => handleUpdateText(idx, e.target.value)}
                      placeholder={placeholder}
                      className="w-full resize-y rounded border border-[#434343] bg-[#161616] px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
                    />

                    {/* Font Family Override */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-neutral-400">Font</span>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-neutral-300">
                          <input
                            type="checkbox"
                            checked={!st.fontFamily}
                            onChange={(e) =>
                              handleUpdateStyle(idx, {
                                fontFamily: e.target.checked ? undefined : cardConfig.fontFamily,
                              })
                            }
                            className="h-3 w-3 accent-[#3771C8]"
                          />
                          <span>Match Card Font</span>
                        </label>
                      </div>
                      {st.fontFamily && (
                        <FontPicker
                          value={st.fontFamily}
                          onChange={(fontFamily) => handleUpdateStyle(idx, { fontFamily })}
                          ariaLabel={`Subtext ${idx + 1} Font Family`}
                        />
                      )}
                    </div>

                    {/* Size (full title range 16..140px + Same as Title shortcut) & Bold */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateStyle(idx, { fontSizePx: cardConfig.titleFontSizePx })
                          }
                          className="flex items-center gap-1 rounded border border-[#434343] bg-[#161616] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                          title={`Set subtext size to match Main Title (${cardConfig.titleFontSizePx}px)`}
                        >
                          <Maximize2 className="h-2.5 w-2.5 text-[#3771C8]" />
                          <span>Same as Title ({cardConfig.titleFontSizePx}px)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateStyle(idx, { bold: !st.bold })}
                          className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                            st.bold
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
                        value={st.fontSizePx}
                        min={16}
                        max={140}
                        step={2}
                        suffix="px"
                        onChange={(fontSizePx) =>
                          handleUpdateStyle(idx, { fontSizePx: Math.round(fontSizePx) })
                        }
                      />
                    </div>

                    {/* Color / Gradient Fill & Opacity */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateStyle(idx, {
                              colorMode: cardConfig.titleColorMode || "solid",
                              color: cardConfig.titleColor,
                              gradientColors: [...cardConfig.titleGradientColors],
                              gradientDirection: cardConfig.titleGradientDirection,
                              opacity: 1,
                            })
                          }
                          className="rounded border border-[#434343] bg-[#161616] px-2 py-0.5 text-[10px] font-medium text-neutral-300 hover:border-[#3771C8] hover:text-white"
                          title="Match Main Title color fill and set Opacity to 100%"
                        >
                          Match Title Color (100%)
                        </button>
                      </div>
                      <ColorFillControl
                        label="Color"
                        colorMode={st.colorMode}
                        solidColor={st.color}
                        gradientColors={st.gradientColors}
                        gradientDirection={st.gradientDirection}
                        defaultGradientColors={cardConfig.titleGradientColors}
                        onChangeMode={(colorMode) => handleUpdateStyle(idx, { colorMode })}
                        onChangeSolidColor={(color) => handleUpdateStyle(idx, { color })}
                        onChangeGradientColors={(gradientColors) =>
                          handleUpdateStyle(idx, { gradientColors })
                        }
                        onChangeGradientDirection={(gradientDirection) =>
                          handleUpdateStyle(idx, { gradientDirection })
                        }
                      />
                    </div>

                    <SliderInput
                      label="Opacity"
                      value={st.opacity}
                      min={0.2}
                      max={1}
                      step={0.05}
                      displayScale={100}
                      suffix="%"
                      onChange={(opacity) => handleUpdateStyle(idx, { opacity })}
                    />

                    {/* Per-Subtext Stroke & Shadow */}
                    <div className="space-y-2 border-t border-[#333] pt-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                          Stroke &amp; Shadow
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
                              onClick={() => handleUpdateStyle(idx, { strokeShadowMode: m.id })}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                (st.strokeShadowMode ?? "match-title") === m.id
                                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                                  : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {st.strokeShadowMode === "custom" && (
                        <div className="space-y-2 rounded border border-[#383838] bg-[#181818] p-2">
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="block text-[10px] text-neutral-400">Stroke Color</span>
                              <ColorHexInput
                                value={st.outlineColor ?? cardConfig.outlineColor}
                                fallback="#000000"
                                onChange={(outlineColor) =>
                                  handleUpdateStyle(idx, { outlineColor })
                                }
                                swatchClassName="h-6 w-7 shrink-0 rounded"
                              />
                            </div>
                            <div className="space-y-1">
                              <span className="block text-[10px] text-neutral-400">Shadow Color</span>
                              <ColorHexInput
                                value={st.shadowColor ?? cardConfig.shadowColor ?? "#000000"}
                                fallback="#000000"
                                onChange={(shadowColor) => handleUpdateStyle(idx, { shadowColor })}
                                swatchClassName="h-6 w-7 shrink-0 rounded"
                              />
                            </div>
                          </div>
                          <SliderInput
                            label="Stroke Width"
                            value={st.outlineWidth ?? cardConfig.outlineWidth}
                            min={0}
                            max={8}
                            step={0.5}
                            decimals={2}
                            nudgeStep={0.5}
                            onChange={(outlineWidth) => handleUpdateStyle(idx, { outlineWidth })}
                          />
                          <SliderInput
                            label="Drop Shadow"
                            value={st.shadowDepth ?? cardConfig.shadowDepth}
                            min={0}
                            max={8}
                            step={0.5}
                            decimals={2}
                            nudgeStep={0.5}
                            onChange={(shadowDepth) => handleUpdateStyle(idx, { shadowDepth })}
                          />
                        </div>
                      )}
                    </div>

                    {/* Placement & Horizontal Alignment */}
                    <div className="space-y-2 border-t border-[#333] pt-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Placement &amp; Alignment
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10px] text-neutral-400">Position Mode</span>
                        <select
                          value={st.positionMode ?? "flow"}
                          onChange={(e) => {
                            const nextMode = e.target.value as SubtextPositionMode;
                            const isPin =
                              nextMode === "pin-top" ||
                              nextMode === "pin-center" ||
                              nextMode === "pin-bottom";
                            const autoExpandCardBounds: Partial<CardVisualStyleConfig> | undefined =
                              isPin && cardConfig.boxHeightMode !== "custom"
                                ? {
                                    boxHeightMode: "custom",
                                    boxHeightPct: aspectRatio === "9:16" ? 0.6 : 0.8,
                                    ...(aspectRatio === "9:16" ? { y: 0.45 } : {}),
                                  }
                                : undefined;
                            handleUpdateStyle(idx, { positionMode: nextMode }, autoExpandCardBounds);
                          }}
                          className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
                          aria-label={`Subtext ${idx + 1} Position Mode`}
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
                            const active = (st.alignOverride ?? "match-card") === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleUpdateStyle(idx, { alignOverride: opt.id })}
                                className={`flex items-center justify-center gap-1 rounded border py-1 text-[10px] font-medium transition ${
                                  active
                                    ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                                    : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                                }`}
                                title={`Horizontal align: ${opt.label}`}
                              >
                                {Icon && <Icon className="h-3 w-3" />}
                                {!Icon && <span>{opt.label}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {st.positionMode === "free" && (
                        <div className="space-y-1.5 rounded border border-[#383838] bg-[#181818] p-2">
                          <PositionControls
                            x={st.freeX ?? 0.5}
                            y={st.freeY ?? 0.82}
                            presets={freePosPresets}
                            onChange={(pos) =>
                              handleUpdateStyle(idx, {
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
                    </div>

                    {/* Spacing Controls: Gap Above (allows negative overlap!), Letter Spacing, Line Height */}
                    <div className="space-y-1.5 border-t border-[#333] pt-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Spacing
                      </div>
                      {st.positionMode !== "free" && (
                        <SliderInput
                          label="Gap Above"
                          value={st.gapPx}
                          min={-32}
                          max={96}
                          step={1}
                          suffix="px"
                          onChange={(gapPx) => handleUpdateStyle(idx, { gapPx: Math.round(gapPx) })}
                        />
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <SliderInput
                          label="Letter Space"
                          value={st.letterSpacingPx}
                          min={-8}
                          max={32}
                          step={0.5}
                          decimals={1}
                          suffix="px"
                          inputWidthClass="w-11"
                          onChange={(letterSpacingPx) =>
                            handleUpdateStyle(idx, { letterSpacingPx })
                          }
                        />
                        <SliderInput
                          label="Line Height"
                          value={st.lineHeightMult}
                          min={0.85}
                          max={1.8}
                          step={0.02}
                          decimals={2}
                          suffix="x"
                          inputWidthClass="w-11"
                          onChange={(lineHeightMult) => handleUpdateStyle(idx, { lineHeightMult })}
                        />
                      </div>
                    </div>

                    {/* Entry Timing & Transition Override */}
                    <div className="space-y-2 border-t border-[#333] pt-2">
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                          Entry Timing
                        </span>
                        <select
                          value={st.entryTimingMode ?? "match-card"}
                          onChange={(e) =>
                            handleUpdateStyle(idx, {
                              entryTimingMode: e.target.value as SubtextEntryTimingMode,
                            })
                          }
                          className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 text-[11px] text-neutral-100 focus:border-[#FF6600] focus:outline-none"
                          aria-label={`Subtext ${idx + 1} Entry Timing`}
                        >
                          <option value="match-card">
                            Follow Card ({cardConfig.subtextEntryOrder === "sequential" ? "One After Another" : "Together with Title"})
                          </option>
                          <option value="together">Show Together with Title</option>
                          <option value="after-previous">Wait for Previous to Finish</option>
                          <option value="custom-delay">Custom Delay (ms)</option>
                        </select>
                      </div>

                      {st.entryTimingMode === "custom-delay" && (
                        <SliderInput
                          label="Entry Delay"
                          value={st.transitionOptions.enterDelayMs ?? 0}
                          min={0}
                          max={5000}
                          step={50}
                          nudgeStep={25}
                          suffix="ms"
                          inputWidthClass="w-14"
                          onChange={(enterDelayMs) =>
                            handleUpdateStyle(idx, {
                              transitionOptions: {
                                ...st.transitionOptions,
                                enterDelayMs: Math.round(enterDelayMs),
                              },
                            })
                          }
                        />
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                          Entry / Transition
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
                              onClick={() => handleUpdateStyle(idx, { transitionMode: m.id })}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                st.transitionMode === m.id
                                  ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                                  : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {st.transitionMode === "custom" && (
                        <TransitionDropdownControls
                          mode="card"
                          transitionEffect={st.transitionEffect}
                          transitionMs={st.transitionMs}
                          transitionOptions={st.transitionOptions}
                          showEnterDelay={st.entryTimingMode !== "custom-delay"}
                          onChangeTransitionEffect={(transitionEffect) =>
                            handleUpdateStyle(idx, { transitionEffect })
                          }
                          onChangeTransitionMs={(transitionMs) =>
                            handleUpdateStyle(idx, { transitionMs })
                          }
                          onChangeTransitionOptions={(transitionOptions) =>
                            handleUpdateStyle(idx, { transitionOptions })
                          }
                        />
                      )}
                    </div>

                    {/* Still / Idle Effect Override */}
                    <div className="space-y-1.5 border-t border-[#333] pt-2">
                      <div className="flex items-center justify-between gap-2">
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
                              onClick={() => handleUpdateStyle(idx, { idleMode: m.id })}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                st.idleMode === m.id
                                  ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                                  : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {st.idleMode === "custom" && (
                        <IdleEffectControls
                          label="Subtext Idle Effect"
                          idleEffect={st.idleEffect}
                          onChange={(idleEffect) => handleUpdateStyle(idx, { idleEffect })}
                        />
                      )}
                    </div>

                    {/* Character Cutout Background Override */}
                    <div className="space-y-1.5 border-t border-[#333] pt-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                          Character Background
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
                              onClick={() => handleUpdateStyle(idx, { charBgMode: m.id })}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                                st.charBgMode === m.id
                                  ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                                  : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {st.charBgMode === "custom" && (
                        <CharBgControls
                          title={`Subtext #${idx + 1} Cutout Background`}
                          config={st.charBackground}
                          sampleText={item.text}
                          charBgAssets={charBgAssets}
                          onUploadCharBgImages={onUploadCharBgImages}
                          onChange={(charBackground) => handleUpdateStyle(idx, { charBackground })}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
