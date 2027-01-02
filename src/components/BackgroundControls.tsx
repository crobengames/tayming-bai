import { useRef } from "react";
import { Loader2, RotateCcw, RotateCw, Trash2, Upload } from "lucide-react";
import type {
  BackgroundConfig,
  BackgroundEffect,
  BackgroundFit,
  BackgroundOverlayMode,
  MediaAsset,
} from "../shared/types";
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
  background: BackgroundConfig;
  isUploadingBg: boolean;
  onUploadBg: (file: File) => void;
  onRemoveBg: () => void;
  onChangeBackground: (patch: Partial<BackgroundConfig>) => void;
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
  background,
  isUploadingBg,
  onUploadBg,
  onRemoveBg,
  onChangeBackground,
  onDropError,
}: BackgroundControlsProps) {
  const bgInputRef = useRef<HTMLInputElement>(null);
  const bgDrop = useFileDropZone({
    kind: "background",
    disabled: isUploadingBg,
    onFile: onUploadBg,
    onError: onDropError,
  });

  const isTransformed =
    Math.abs(background.scale - 1) > 0.001 ||
    Math.abs(background.offsetX) > 0.001 ||
    Math.abs(background.offsetY) > 0.001 ||
    Math.abs(background.rotation ?? 0) > 0.001;

  const handleSelectOverlayMode = (mode: BackgroundOverlayMode) => {
    const nextOpacity =
      mode !== "none" && background.overlayOpacity <= 0 ? 0.4 : background.overlayOpacity;
    onChangeBackground({
      overlayMode: mode,
      overlayOpacity: nextOpacity,
      dimOpacity: mode === "dim" ? nextOpacity : 0,
    });
  };

  const handleChangeOverlayOpacity = (val: number) => {
    onChangeBackground({
      overlayOpacity: val,
      dimOpacity: background.overlayMode === "dim" ? val : 0,
    });
  };

  const handleSelectEffect = (effect: BackgroundEffect) => {
    const defaultIntensity = DEFAULT_INTENSITY_BY_EFFECT[effect];
    onChangeBackground({
      effect,
      ...(defaultIntensity !== undefined ? { effectIntensity: defaultIntensity } : {}),
    });
  };

  const transformBadge = (() => {
    if (!isTransformed) return "Default";
    const parts: string[] = [];
    if (Math.abs(background.scale - 1) > 0.001) parts.push(`${Math.round(background.scale * 100)}%`);
    if (Math.abs(background.rotation ?? 0) > 0.001) parts.push(`${Math.round(background.rotation ?? 0)}°`);
    if (Math.abs(background.offsetX) > 0.001 || Math.abs(background.offsetY) > 0.001) parts.push("Shifted");
    return parts.join(" · ");
  })();

  const effectBadge = (() => {
    if (background.effect === "original") return "Original";
    const opt = BACKGROUND_EFFECT_OPTIONS.find((o) => o.id === background.effect);
    const label = opt?.label ?? background.effect;
    if (background.effect === "hue-shift") return `${label} ${Math.round(background.hueDegrees)}°`;
    if (background.effect === "mosaic") return `${label} ${background.mosaicSize}px`;
    if (background.effect === "tile") return `${label} ${background.tileCount}×`;
    if (background.effect === "posterize") return `${label} ${background.posterizeLevels}`;
    if (background.effect === "mirror") return `${label}`;
    return `${label} ${Math.round(background.effectIntensity * 100)}%`;
  })();

  const overlayBadge =
    background.overlayMode === "none"
      ? "Off"
      : `${background.overlayMode === "vignette" ? "Vignette" : "Dim"} ${Math.round(
          background.overlayOpacity * 100
        )}%`;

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
        label={bgAsset ? "Drop image to replace background" : "Drop background image"}
        hint={
          background.mode === "color"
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
          if (file) onUploadBg(file);
          e.target.value = "";
        }}
      />

      {/* 1. Source & Fit (Essential — open by default) */}
      <InspectorSection
        title="Source & Fit"
        defaultOpen
        badge={background.mode === "image" && bgAsset ? `Image · ${background.fit}` : background.color}
        headerAction={
          <div className="flex overflow-hidden rounded border border-[#363636] text-[10px]">
            <button
              type="button"
              onClick={() => onChangeBackground({ mode: "color" })}
              className={`px-2 py-0.5 transition ${
                background.mode === "color"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Color
            </button>
            <button
              type="button"
              onClick={() => onChangeBackground({ mode: "image" })}
              className={`px-2 py-0.5 transition ${
                background.mode === "image"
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
            {background.mode === "image" ? "Fallback Color" : "Background Color"}
          </span>
          <ColorHexInput
            value={background.color}
            fallback="#000000"
            onChange={(color) => onChangeBackground({ color })}
            title="Background fallback color"
            swatchClassName="h-7 w-9 shrink-0 rounded"
            inputClassName="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1 font-mono text-xs text-neutral-200 focus:border-[#3771C8] focus:outline-none"
          />
        </div>

        {background.mode === "image" && (
          <div className="space-y-2.5 pt-0.5">
            {bgAsset ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-[#1a1a1a] p-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <img
                    src={bgAsset.url}
                    alt="Background preview"
                    className={`h-8 w-12 rounded object-cover transition-opacity ${
                      background.imageVisible === false ? "opacity-40" : ""
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] text-neutral-200">
                      {bgAsset.originalName}
                    </div>
                    {background.imageVisible === false && (
                      <button
                        type="button"
                        onClick={() => onChangeBackground({ imageVisible: true })}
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
                    onClick={onRemoveBg}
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
                  onClick={() => onChangeBackground({ fit })}
                  className={`rounded border px-2 py-1 capitalize transition ${
                    background.fit === fit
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

      {background.mode === "image" && (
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
                    onChangeBackground({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 })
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
              value={background.scale}
              min={BG_SCALE_MIN}
              max={BG_SCALE_MAX}
              step={0.05}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-12"
              onChange={(scale) => onChangeBackground({ scale })}
            />

            <div className="space-y-1.5">
              <SliderInput
                label="Rotation"
                value={background.rotation ?? 0}
                min={BG_ROTATION_MIN}
                max={BG_ROTATION_MAX}
                step={1}
                suffix="°"
                inputWidthClass="w-12"
                onChange={(rotation) => onChangeBackground({ rotation: Math.round(rotation) })}
              />
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    onChangeBackground({
                      rotation: stepBackgroundRotation(background.rotation ?? 0, -90),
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
                  onClick={() => onChangeBackground({ rotation: 0 })}
                  className="rounded border border-[#363636] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Reset rotation to 0°"
                >
                  0°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeBackground({
                      rotation: stepBackgroundRotation(background.rotation ?? 0, 90),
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
                value={background.offsetX}
                min={BG_OFFSET_MIN}
                max={BG_OFFSET_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(offsetX) => onChangeBackground({ offsetX })}
              />

              <SliderInput
                label="Vert (Y)"
                value={background.offsetY}
                min={BG_OFFSET_MIN}
                max={BG_OFFSET_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(offsetY) => onChangeBackground({ offsetY })}
              />
            </div>
          </InspectorSection>

          {/* 3. Image Effects (Collapsed with live badge) */}
          <InspectorSection title="Image Effects" badge={effectBadge}>
            <select
              value={background.effect}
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

            {(background.effect === "desaturate" ||
              background.effect === "sepia" ||
              background.effect === "blur" ||
              background.effect === "invert" ||
              background.effect === "high-contrast") && (
              <SliderInput
                label={background.effect === "blur" ? "Blur Amount" : "Intensity"}
                value={background.effectIntensity}
                min={0}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                onChange={(effectIntensity) => onChangeBackground({ effectIntensity })}
              />
            )}

            {background.effect === "color-tint" && (
              <div className="space-y-2">
                <ColorHexInput
                  value={background.effectColor}
                  fallback="#3771c8"
                  onChange={(effectColor) => onChangeBackground({ effectColor })}
                  title="Tint color"
                />
                <SliderInput
                  label="Strength"
                  value={background.effectIntensity}
                  min={0}
                  max={1}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={(effectIntensity) => onChangeBackground({ effectIntensity })}
                />
              </div>
            )}

            {background.effect === "hue-shift" && (
              <SliderInput
                label="Hue Angle"
                value={background.hueDegrees}
                min={0}
                max={360}
                step={5}
                suffix="°"
                onChange={(hueDegrees) => onChangeBackground({ hueDegrees: Math.round(hueDegrees) })}
              />
            )}

            {background.effect === "duotone" && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Shadows</span>
                    <ColorHexInput
                      value={background.effectColor}
                      fallback="#111122"
                      onChange={(effectColor) => onChangeBackground({ effectColor })}
                      title="Duotone shadow color"
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                      inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="block text-[10px] text-neutral-400">Highlights</span>
                    <ColorHexInput
                      value={background.effectSecondaryColor}
                      fallback="#ff6600"
                      onChange={(effectSecondaryColor) =>
                        onChangeBackground({ effectSecondaryColor })
                      }
                      title="Duotone highlight color"
                      swatchClassName="h-6 w-7 shrink-0 rounded"
                      inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    />
                  </div>
                </div>
                <SliderInput
                  label="Intensity"
                  value={background.effectIntensity}
                  min={0}
                  max={1}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={(effectIntensity) => onChangeBackground({ effectIntensity })}
                />
              </div>
            )}

            {background.effect === "mosaic" && (
              <SliderInput
                label="Block Size"
                value={background.mosaicSize}
                min={BG_MOSAIC_MIN}
                max={BG_MOSAIC_MAX}
                step={2}
                suffix="px"
                onChange={(mosaicSize) => onChangeBackground({ mosaicSize: Math.round(mosaicSize) })}
              />
            )}

            {background.effect === "mirror" && (
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {BACKGROUND_MIRROR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeBackground({ mirrorMode: opt.id })}
                    className={`rounded border py-1 transition ${
                      background.mirrorMode === opt.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 font-medium text-white"
                        : "border-[#363636] bg-[#141414] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {background.effect === "tile" && (
              <SliderInput
                label="Grid Density"
                value={background.tileCount}
                min={BG_TILE_MIN}
                max={BG_TILE_MAX}
                step={1}
                suffix={`×${background.tileCount}`}
                inputWidthClass="w-10"
                onChange={(tileCount) => onChangeBackground({ tileCount: Math.round(tileCount) })}
              />
            )}

            {background.effect === "posterize" && (
              <SliderInput
                label="Color Levels"
                value={background.posterizeLevels}
                min={BG_POSTERIZE_MIN}
                max={BG_POSTERIZE_MAX}
                step={1}
                inputWidthClass="w-11"
                onChange={(posterizeLevels) =>
                  onChangeBackground({ posterizeLevels: Math.round(posterizeLevels) })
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
                    background.overlayMode === mode.id
                      ? "bg-[#3771C8] font-medium text-white"
                      : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {background.overlayMode !== "none" && (
              <div className="space-y-2">
                <ColorHexInput
                  value={background.overlayColor}
                  fallback="#000000"
                  onChange={(overlayColor) => onChangeBackground({ overlayColor })}
                  title="Overlay color (default #000000)"
                />

                <SliderInput
                  label={
                    background.overlayMode === "vignette" ? "Vignette Strength" : "Dim Strength"
                  }
                  value={background.overlayOpacity}
                  min={0}
                  max={0.9}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  onChange={handleChangeOverlayOpacity}
                />

                {background.overlayMode === "vignette" && (
                  <SliderInput
                    label="Softness / Spread"
                    value={background.vignetteSoftness}
                    min={0.15}
                    max={0.95}
                    step={0.05}
                    displayScale={100}
                    suffix="%"
                    onChange={(vignetteSoftness) => onChangeBackground({ vignetteSoftness })}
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
