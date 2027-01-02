import { useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Palette,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Upload,
} from "lucide-react";
import {
  MIN_BACKGROUND_CLIP_SEC,
  type BackgroundClip,
  type BackgroundClipTransition,
  type BackgroundConfig,
  type BackgroundEffect,
  type BackgroundFit,
  type BackgroundOverlayMode,
  type MediaAsset,
} from "../shared/types";
import { formatTimestamp } from "../shared/subtitles";
import { useEditableDraft } from "../hooks/useEditableDraft";
import {
  BACKGROUND_EFFECT_OPTIONS,
  BACKGROUND_MIRROR_OPTIONS,
  BG_MOSAIC_MAX,
  BG_MOSAIC_MIN,
  BG_OFFSET_MAX,
  BG_OFFSET_MIN,
  BG_POSTERIZE_MAX,
  BG_POSTERIZE_MIN,
  BG_ROTATION_MAX,
  BG_ROTATION_MIN,
  BG_SCALE_MAX,
  BG_SCALE_MIN,
  BG_TILE_MAX,
  BG_TILE_MIN,
  stepBackgroundRotation,
} from "../shared/backgroundConfig";
import { SliderInput } from "./SliderInput";
import { ColorHexInput } from "./ui/ColorHexInput";
import { FileDropOverlay } from "./ui/FileDropOverlay";
import { InspectorSection } from "./ui/InspectorSection";
import { useFileDropZone } from "../hooks/useFileDropZone";

interface BackgroundControlsProps {
  bgAsset: MediaAsset | null;
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  background: BackgroundConfig;
  bgClips?: readonly BackgroundClip[];
  selectedBgClipId?: string | null;
  canSplitBgAtPlayhead?: boolean;
  isBgTrackLocked?: boolean;
  isUploadingBg: boolean;
  onUploadBg: (file: File) => void;
  onRemoveBg: () => void;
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
  onDropError?: (message: string) => void;
}

const DEFAULT_INTENSITY_BY_EFFECT: Partial<Record<BackgroundEffect, number>> = {
  desaturate: 1,
  "color-tint": 0.55,
  duotone: 1,
  sepia: 1,
  blur: 0.35,
  invert: 1,
  "high-contrast": 0.6,
};

export function BackgroundControls({
  bgAsset,
  bgAssets,
  background,
  bgClips,
  selectedBgClipId,
  canSplitBgAtPlayhead = false,
  isBgTrackLocked = false,
  isUploadingBg,
  onUploadBg,
  onRemoveBg,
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
  onDropError,
}: BackgroundControlsProps) {
  const bgInputRef = useRef<HTMLInputElement>(null);
  const addClipFileInputRef = useRef<HTMLInputElement>(null);

  const clips = bgClips && bgClips.length > 0 ? bgClips : null;
  const activeClipIdx = clips
    ? Math.max(
        0,
        selectedBgClipId ? clips.findIndex((c) => c.id === selectedBgClipId) : 0
      )
    : -1;
  const activeClip = clips && activeClipIdx >= 0 ? clips[activeClipIdx] : null;
  const activeClipDurationSec = activeClip
    ? Math.max(MIN_BACKGROUND_CLIP_SEC, Number((activeClip.endSec - activeClip.startSec).toFixed(2)))
    : 0;

  const durationDraft = useEditableDraft<number>({
    value: activeClipDurationSec,
    format: (v) => v.toFixed(2),
    parse: (raw) => {
      const cleaned = raw.trim().replace(/s$/i, "");
      if (!cleaned) return null;
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num < MIN_BACKGROUND_CLIP_SEC) return null;
      return Number(num.toFixed(2));
    },
    onCommit: (nextDur) => {
      if (activeClip && onSetBgClipDuration) {
        onSetBgClipDuration(activeClip.id, nextDur);
      }
    },
  });

  // Active target config & asset (either selected clip in sequence, or top-level BackgroundConfig)
  const targetBg: BackgroundConfig = activeClip ? { ...activeClip } : background;
  const targetBgAsset: MediaAsset | null = activeClip
    ? (activeClip.imageAssetId
        ? bgAssets?.[activeClip.imageAssetId] ??
          (bgAsset?.id === activeClip.imageAssetId ? bgAsset : null)
        : null)
    : bgAsset;

  const patchTargetBg = (patch: Partial<BackgroundClip>) => {
    if (activeClip && onUpdateBgClip) {
      onUpdateBgClip(activeClip.id, patch);
    } else {
      onChangeBackground(patch);
    }
  };

  const handleUploadTargetBg = (file: File) => {
    if (activeClip && onReplaceBgClipImage) {
      onReplaceBgClipImage(activeClip.id, file);
    } else {
      onUploadBg(file);
    }
  };

  const handleRemoveTargetBg = () => {
    if (activeClip && onRemoveBgClipImage) {
      onRemoveBgClipImage(activeClip.id);
    } else {
      onRemoveBg();
    }
  };

  const bgDrop = useFileDropZone({
    kind: "background",
    disabled: isUploadingBg,
    onFile: handleUploadTargetBg,
    onError: onDropError,
  });

  const isTransformed =
    Math.abs(targetBg.scale - 1) > 0.001 ||
    Math.abs(targetBg.offsetX) > 0.001 ||
    Math.abs(targetBg.offsetY) > 0.001 ||
    Math.abs(targetBg.rotation ?? 0) > 0.001;

  const handleSelectOverlayMode = (mode: BackgroundOverlayMode) => {
    const nextOpacity =
      mode !== "none" && targetBg.overlayOpacity <= 0 ? 0.4 : targetBg.overlayOpacity;
    patchTargetBg({
      overlayMode: mode,
      overlayOpacity: nextOpacity,
      dimOpacity: mode === "dim" ? nextOpacity : 0,
    });
  };

  const handleChangeOverlayOpacity = (val: number) => {
    patchTargetBg({
      overlayOpacity: val,
      dimOpacity: targetBg.overlayMode === "dim" ? val : 0,
    });
  };

  const handleSelectEffect = (effect: BackgroundEffect) => {
    const defaultIntensity = DEFAULT_INTENSITY_BY_EFFECT[effect];
    patchTargetBg({
      effect,
      ...(defaultIntensity !== undefined ? { effectIntensity: defaultIntensity } : {}),
    });
  };

  const transformBadge = (() => {
    if (!isTransformed) return "Default";
    const parts: string[] = [];
    if (Math.abs(targetBg.scale - 1) > 0.001) parts.push(`${Math.round(targetBg.scale * 100)}%`);
    if (Math.abs(targetBg.rotation ?? 0) > 0.001) parts.push(`${Math.round(targetBg.rotation ?? 0)}°`);
    if (Math.abs(targetBg.offsetX) > 0.001 || Math.abs(targetBg.offsetY) > 0.001) parts.push("Shifted");
    return parts.join(" · ");
  })();

  const effectBadge = (() => {
    if (targetBg.effect === "original") return "Original";
    const opt = BACKGROUND_EFFECT_OPTIONS.find((o) => o.id === targetBg.effect);
    const label = opt?.label ?? targetBg.effect;
    if (targetBg.effect === "hue-shift") return `${label} ${Math.round(targetBg.hueDegrees)}°`;
    if (targetBg.effect === "mosaic") return `${label} ${targetBg.mosaicSize}px`;
    if (targetBg.effect === "tile") return `${label} ${targetBg.tileCount}×`;
    if (targetBg.effect === "posterize") return `${label} ${targetBg.posterizeLevels}`;
    if (targetBg.effect === "mirror") return `${label}`;
    return `${label} ${Math.round(targetBg.effectIntensity * 100)}%`;
  })();

  const overlayBadge =
    targetBg.overlayMode === "none"
      ? "Off"
      : `${targetBg.overlayMode === "vignette" ? "Vignette" : "Dim"} ${Math.round(
          targetBg.overlayOpacity * 100
        )}%`;

  const hasNextClip = Boolean(clips && activeClipIdx >= 0 && activeClipIdx < clips.length - 1);

  return (
    <div
      {...bgDrop.dropProps}
      className={`relative rounded-md transition-colors ${
        bgDrop.isDragOver ? "ring-1 ring-[#3771C8]" : ""
      }`}
    >
      <FileDropOverlay
        active={bgDrop.isDragOver}
        accent="blue"
        label={targetBgAsset ? "Drop image to replace clip background" : "Drop background image"}
        hint={
          targetBg.mode === "color"
            ? "Switches to Image mode • PNG, JPG, WEBP"
            : "PNG, JPG, WEBP, GIF, BMP, AVIF"
        }
      />

      <input
        ref={bgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadTargetBg(file);
          e.target.value = "";
        }}
      />

      <input
        ref={addClipFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && onAddBgImageClip) onAddBgImageClip(file);
          e.target.value = "";
        }}
      />

      {/* Selected Background Clip Bar (multi-clip sequencing controls — 2 compact rows, zero truncation) */}
      {clips && (
        <div className="mb-2 space-y-1.5 rounded-md border border-white/[0.08] bg-[#1a1a1a] p-2">
          {/* Row 1: Clip navigation & exact timing range */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              {clips.length > 1 && onSelectBgClip && (
                <>
                  <button
                    type="button"
                    disabled={activeClipIdx <= 0}
                    onClick={() => onSelectBgClip(clips[activeClipIdx - 1].id)}
                    className="rounded border border-[#343434] bg-[#242424] p-0.5 text-neutral-300 hover:text-white disabled:opacity-35"
                    title="Previous background clip"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={activeClipIdx >= clips.length - 1}
                    onClick={() => onSelectBgClip(clips[activeClipIdx + 1].id)}
                    className="rounded border border-[#343434] bg-[#242424] p-0.5 text-neutral-300 hover:text-white disabled:opacity-35"
                    title="Next background clip"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </>
              )}
              <span className="shrink-0 font-mono text-[11px] font-semibold text-neutral-100">
                Clip {activeClipIdx + 1} / {clips.length}
              </span>
            </div>

            {activeClip && (
              <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                {formatTimestamp(activeClip.startSec)} – {formatTimestamp(activeClip.endSec)}
              </span>
            )}
          </div>

          {/* Row 2: Quick clip actions */}
          <div className="flex items-center gap-1">
            {onAddBgImageClip && (
              <button
                type="button"
                disabled={isUploadingBg}
                onClick={() => addClipFileInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1 rounded border border-[#3771C8]/60 bg-[#3771C8]/20 px-1.5 py-1 text-[10px] font-medium text-sky-200 hover:bg-[#3771C8]/35 disabled:opacity-40"
                title="Add another background image clip"
              >
                <ImagePlus className="h-3 w-3" />
                <span>+ Image</span>
              </button>
            )}
            {onAddBgColorClip && (
              <button
                type="button"
                onClick={onAddBgColorClip}
                className="flex flex-1 items-center justify-center gap-1 rounded border border-[#363636] bg-[#242424] px-1.5 py-1 text-[10px] text-neutral-200 hover:border-[#FF6600] hover:text-white"
                title="Add a solid color background clip"
              >
                <Palette className="h-3 w-3" />
                <span>+ Color</span>
              </button>
            )}
            {onSplitBgClip && (
              <button
                type="button"
                disabled={!canSplitBgAtPlayhead || isBgTrackLocked}
                onClick={onSplitBgClip}
                className="flex items-center gap-1 rounded border border-[#363636] bg-[#242424] px-2 py-1 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                title={
                  isBgTrackLocked
                    ? "Unlock BG track on timeline to split"
                    : canSplitBgAtPlayhead
                      ? "Split clip at current playhead"
                      : "Move playhead inside a background clip (not at 0:00 or clip edge) to split"
                }
                aria-label="Split clip at current playhead"
              >
                <Scissors className="h-3 w-3" />
                <span>Split</span>
              </button>
            )}
            {clips.length > 1 && activeClip && onDeleteBgClip && (
              <button
                type="button"
                onClick={() => onDeleteBgClip(activeClip.id)}
                className="rounded border border-[#363636] bg-[#242424] p-1 text-neutral-400 hover:border-red-500/60 hover:text-red-300"
                title="Delete selected background clip"
                aria-label="Delete selected background clip"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Per-Clip Fine Duration Control (rolling neighbor seam) */}
          {activeClip && onSetBgClipDuration && (
            <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1.5">
              <span className="text-[10px] text-neutral-400">Duration</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onSetBgClipDuration(
                      activeClip.id,
                      Math.max(MIN_BACKGROUND_CLIP_SEC, Number((activeClipDurationSec - 0.5).toFixed(2)))
                    )
                  }
                  className="rounded border border-[#363636] bg-[#242424] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Decrease duration by 0.5s"
                >
                  -0.5s
                </button>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={durationDraft.text}
                    onFocus={(e) => {
                      durationDraft.startEditing();
                      e.currentTarget.select();
                    }}
                    onChange={(e) => durationDraft.setDraft(e.target.value)}
                    onBlur={durationDraft.commit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        durationDraft.commit();
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        durationDraft.cancel();
                        e.currentTarget.blur();
                      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault();
                        const step = e.shiftKey ? 1.0 : e.ctrlKey || e.metaKey ? 0.01 : 0.1;
                        const delta = e.key === "ArrowUp" ? step : -step;
                        const nextDur = Math.max(
                          MIN_BACKGROUND_CLIP_SEC,
                          Number((activeClipDurationSec + delta).toFixed(2))
                        );
                        onSetBgClipDuration(activeClip.id, nextDur);
                        durationDraft.setDraft(nextDur.toFixed(2));
                      }
                    }}
                    aria-label="Selected background clip duration in seconds"
                    title="Type duration in seconds or use ArrowUp/Down (0.1s, Shift 1s, Ctrl 0.01s)"
                    className={`w-16 rounded border bg-[#141414] py-0.5 pr-4 pl-1.5 text-right font-mono text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none ${
                      durationDraft.hasError ? "border-red-500/80" : "border-[#363636]"
                    }`}
                  />
                  <span className="pointer-events-none absolute right-1.5 font-mono text-[10px] text-neutral-500">
                    s
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSetBgClipDuration(
                      activeClip.id,
                      Number((activeClipDurationSec + 0.5).toFixed(2))
                    )
                  }
                  className="rounded border border-[#363636] bg-[#242424] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Increase duration by 0.5s"
                >
                  +0.5s
                </button>
              </div>
            </div>
          )}

          {/* Outgoing Transition Control (Cut vs Crossfade) when another clip follows */}
          {hasNextClip && activeClip && onUpdateBgClip && (
            <div className="space-y-1.5 border-t border-white/[0.06] pt-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-neutral-400">Transition Out</span>
                <div className="flex overflow-hidden rounded border border-[#363636] text-[10px]">
                  {(["cut", "crossfade"] as BackgroundClipTransition[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateBgClip(activeClip.id, { transitionOut: mode })}
                      className={`px-2 py-0.5 capitalize transition ${
                        activeClip.transitionOut === mode
                          ? "bg-[#FF6600] font-semibold text-black"
                          : "bg-[#141414] text-neutral-400 hover:text-white"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              {activeClip.transitionOut === "crossfade" && (
                <SliderInput
                  label="Crossfade"
                  value={activeClip.transitionOutMs}
                  min={100}
                  max={2000}
                  step={50}
                  suffix="ms"
                  onChange={(transitionOutMs) =>
                    onUpdateBgClip(activeClip.id, { transitionOutMs: Math.round(transitionOutMs) })
                  }
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* 1. Source & Fit (Essential — open by default) */}
      <InspectorSection
        title="Source & Fit"
        defaultOpen
        badge={targetBg.mode === "image" && targetBgAsset ? `Image · ${targetBg.fit}` : targetBg.color}
        headerAction={
          <div className="flex overflow-hidden rounded border border-[#363636] text-[10px]">
            <button
              type="button"
              onClick={() => patchTargetBg({ mode: "color" })}
              className={`px-2 py-0.5 transition ${
                targetBg.mode === "color"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Color
            </button>
            <button
              type="button"
              onClick={() => patchTargetBg({ mode: "image" })}
              className={`px-2 py-0.5 transition ${
                targetBg.mode === "image"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Image
            </button>
          </div>
        }
      >
        <div className="space-y-1">
          <span className="block text-[11px] text-neutral-400">
            {targetBg.mode === "image" ? "Fallback Color" : "Background Color"}
          </span>
          <ColorHexInput
            value={targetBg.color}
            fallback="#000000"
            onChange={(color) => patchTargetBg({ color })}
            title="Background fallback color"
            swatchClassName="h-7 w-9 shrink-0 rounded"
            inputClassName="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1 font-mono text-xs text-neutral-200 focus:border-[#3771C8] focus:outline-none"
          />
        </div>

        {targetBg.mode === "image" && (
          <div className="space-y-2.5 pt-0.5">
            {targetBgAsset ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#1a1a1a] p-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <img
                    src={targetBgAsset.url}
                    alt="Background preview"
                    className={`h-8 w-12 rounded object-cover transition-opacity ${
                      targetBg.imageVisible === false ? "opacity-40" : ""
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] text-neutral-200">
                      {targetBgAsset.originalName}
                    </div>
                    {targetBg.imageVisible === false && (
                      <button
                        type="button"
                        onClick={() => patchTargetBg({ imageVisible: true })}
                        className="text-[10px] font-medium text-[#FF6600] hover:underline"
                      >
                        Hidden on stage · Click to show
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => bgInputRef.current?.click()}
                    className="rounded border border-[#363636] bg-[#2a2a2a] px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-[#3771C8] hover:text-white"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveTargetBg}
                    className="rounded p-1 text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
                    title="Remove background image"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isUploadingBg}
                onClick={() => bgInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[#4a4a4a] bg-[#1a1a1a] py-2.5 text-xs text-neutral-300 transition hover:border-[#3771C8] hover:text-white"
              >
                {isUploadingBg ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{isUploadingBg ? "Uploading..." : "Click or drop background image"}</span>
              </button>
            )}

            <div className="grid grid-cols-3 gap-1 text-[11px]">
              {(["cover", "contain", "blur-fill"] as BackgroundFit[]).map((fit) => (
                <button
                  key={fit}
                  type="button"
                  onClick={() => patchTargetBg({ fit })}
                  className={`rounded border px-2 py-1 capitalize transition ${
                    targetBg.fit === fit
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#363636] bg-[#1a1a1a] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {fit === "blur-fill" ? "Blur Fill" : fit}
                </button>
              ))}
            </div>
          </div>
        )}
      </InspectorSection>

      {targetBg.mode === "image" && (
        <>
          {/* 2. Transform (Collapsed with live badge) */}
          <InspectorSection
            title="Transform"
            badge={transformBadge}
            headerAction={
              isTransformed ? (
                <button
                  type="button"
                  onClick={() =>
                    patchTargetBg({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 })
                  }
                  className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                  title="Reset image scale, rotation, and position"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              ) : undefined
            }
          >
            <SliderInput
              label="Scale"
              value={targetBg.scale}
              min={BG_SCALE_MIN}
              max={BG_SCALE_MAX}
              step={0.05}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-12"
              onChange={(scale) => patchTargetBg({ scale })}
            />

            <div className="space-y-1.5">
              <SliderInput
                label="Rotation"
                value={targetBg.rotation ?? 0}
                min={BG_ROTATION_MIN}
                max={BG_ROTATION_MAX}
                step={1}
                suffix="°"
                inputWidthClass="w-12"
                onChange={(rotation) => patchTargetBg({ rotation: Math.round(rotation) })}
              />
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    patchTargetBg({
                      rotation: stepBackgroundRotation(targetBg.rotation ?? 0, -90),
                    })
                  }
                  className="flex items-center justify-center gap-1 rounded border border-[#363636] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Rotate 90° counter-clockwise"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  -90°
                </button>
                <button
                  type="button"
                  onClick={() => patchTargetBg({ rotation: 0 })}
                  className="rounded border border-[#363636] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Reset rotation to 0°"
                >
                  0°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchTargetBg({
                      rotation: stepBackgroundRotation(targetBg.rotation ?? 0, 90),
                    })
                  }
                  className="flex items-center justify-center gap-1 rounded border border-[#363636] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Rotate 90° clockwise"
                >
                  <RotateCw className="h-2.5 w-2.5" />
                  +90°
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Horiz (X)"
                value={targetBg.offsetX}
                min={BG_OFFSET_MIN}
                max={BG_OFFSET_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(offsetX) => patchTargetBg({ offsetX })}
              />

              <SliderInput
                label="Vert (Y)"
                value={targetBg.offsetY}
                min={BG_OFFSET_MIN}
                max={BG_OFFSET_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(offsetY) => patchTargetBg({ offsetY })}
              />
            </div>
          </InspectorSection>

          {/* 3. Image Effects (Collapsed with live badge) */}
          <InspectorSection title="Image Effects" badge={effectBadge}>
            <select
              value={targetBg.effect}
              onChange={(e) => handleSelectEffect(e.target.value as BackgroundEffect)}
              aria-label="Background Image Effect"
              className="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            >
              {BACKGROUND_EFFECT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {(targetBg.effect === "desaturate" ||
              targetBg.effect === "sepia" ||
              targetBg.effect === "blur" ||
              targetBg.effect === "invert" ||
              targetBg.effect === "high-contrast") && (
              <SliderInput
                label={targetBg.effect === "blur" ? "Blur Amount" : "Intensity"}
                value={targetBg.effectIntensity}
                min={0}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                onChange={(effectIntensity) => patchTargetBg({ effectIntensity })}
              />
            )}

            {targetBg.effect === "color-tint" && (
              <div className="space-y-2">
                <ColorHexInput
                  value={targetBg.effectColor}
                  fallback="#3771c8"
                  onChange={(effectColor) => patchTargetBg({ effectColor })}
                  title="Tint color"
                />
                <SliderInput
                  label="Strength"
                  value={targetBg.effectIntensity}
                  min={0}
                  max={1}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={(effectIntensity) => patchTargetBg({ effectIntensity })}
                />
              </div>
            )}

            {targetBg.effect === "hue-shift" && (
              <SliderInput
                label="Hue Angle"
                value={targetBg.hueDegrees}
                min={0}
                max={360}
                step={5}
                suffix="°"
                onChange={(hueDegrees) => patchTargetBg({ hueDegrees: Math.round(hueDegrees) })}
              />
            )}

            {targetBg.effect === "duotone" && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Shadows</span>
                    <ColorHexInput
                      value={targetBg.effectColor}
                      fallback="#111122"
                      onChange={(effectColor) => patchTargetBg({ effectColor })}
                      title="Duotone shadow color"
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                      inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Highlights</span>
                    <ColorHexInput
                      value={targetBg.effectSecondaryColor}
                      fallback="#ff6600"
                      onChange={(effectSecondaryColor) =>
                        patchTargetBg({ effectSecondaryColor })
                      }
                      title="Duotone highlight color"
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                      inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    />
                  </div>
                </div>
                <SliderInput
                  label="Intensity"
                  value={targetBg.effectIntensity}
                  min={0}
                  max={1}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={(effectIntensity) => patchTargetBg({ effectIntensity })}
                />
              </div>
            )}

            {targetBg.effect === "mosaic" && (
              <SliderInput
                label="Block Size"
                value={targetBg.mosaicSize}
                min={BG_MOSAIC_MIN}
                max={BG_MOSAIC_MAX}
                step={2}
                suffix="px"
                onChange={(mosaicSize) => patchTargetBg({ mosaicSize: Math.round(mosaicSize) })}
              />
            )}

            {targetBg.effect === "mirror" && (
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {BACKGROUND_MIRROR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchTargetBg({ mirrorMode: opt.id })}
                    className={`rounded border py-1 transition ${
                      targetBg.mirrorMode === opt.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 font-medium text-white"
                        : "border-[#363636] bg-[#141414] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {targetBg.effect === "tile" && (
              <SliderInput
                label="Grid Density"
                value={targetBg.tileCount}
                min={BG_TILE_MIN}
                max={BG_TILE_MAX}
                step={1}
                suffix={`×${targetBg.tileCount}`}
                inputWidthClass="w-10"
                onChange={(tileCount) => patchTargetBg({ tileCount: Math.round(tileCount) })}
              />
            )}

            {targetBg.effect === "posterize" && (
              <SliderInput
                label="Color Levels"
                value={targetBg.posterizeLevels}
                min={BG_POSTERIZE_MIN}
                max={BG_POSTERIZE_MAX}
                step={1}
                inputWidthClass="w-11"
                onChange={(posterizeLevels) =>
                  patchTargetBg({ posterizeLevels: Math.round(posterizeLevels) })
                }
              />
            )}
          </InspectorSection>

          {/* 4. Overlay (Collapsed with live badge) */}
          <InspectorSection title="Overlay" badge={overlayBadge}>
            <div className="grid grid-cols-3 overflow-hidden rounded border border-[#363636] text-[11px]">
              {(
                [
                  { id: "none", label: "None" },
                  { id: "dim", label: "Dim" },
                  { id: "vignette", label: "Vignette" },
                ] as Array<{ id: BackgroundOverlayMode; label: string }>
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => handleSelectOverlayMode(mode.id)}
                  className={`py-1 transition ${
                    targetBg.overlayMode === mode.id
                      ? "bg-[#3771C8] font-medium text-white"
                      : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {targetBg.overlayMode !== "none" && (
              <div className="space-y-2">
                <ColorHexInput
                  value={targetBg.overlayColor}
                  fallback="#000000"
                  onChange={(overlayColor) => patchTargetBg({ overlayColor })}
                  title="Overlay color (default #000000)"
                />

                <SliderInput
                  label={
                    targetBg.overlayMode === "vignette" ? "Vignette Strength" : "Dim Strength"
                  }
                  value={targetBg.overlayOpacity}
                  min={0}
                  max={0.9}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={handleChangeOverlayOpacity}
                />

                {targetBg.overlayMode === "vignette" && (
                  <SliderInput
                    label="Softness / Spread"
                    value={targetBg.vignetteSoftness}
                    min={0.15}
                    max={0.95}
                    step={0.05}
                    displayScale={100}
                    suffix="%"
                    onChange={(vignetteSoftness) => patchTargetBg({ vignetteSoftness })}
                  />
                )}
              </div>
            )}
          </InspectorSection>
        </>
      )}
    </div>
  );
}
