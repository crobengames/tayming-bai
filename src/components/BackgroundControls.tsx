import { useRef } from "react";
import { Eye, EyeOff, Image as ImageIcon, Loader2, RotateCcw, RotateCw, Trash2, Upload } from "lucide-react";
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

interface BackgroundControlsProps {
  bgAsset: MediaAsset | null;
  background: BackgroundConfig;
  isUploadingBg: boolean;
  onUploadBg: (file: File) => void;
  onRemoveBg: () => void;
  onChangeBackground: (patch: Partial<BackgroundConfig>) => void;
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
}: BackgroundControlsProps) {
  const bgInputRef = useRef<HTMLInputElement>(null);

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

  const isImageVisible = Boolean(
    bgAsset && background.mode === "image" && background.imageVisible !== false
  );

  const handleToggleImageVisible = () => {
    if (!bgAsset) return;
    if (isImageVisible) {
      onChangeBackground({ imageVisible: false });
    } else {
      onChangeBackground({ mode: "image", imageVisible: true });
    }
  };

  return (
    <section className="rounded-lg border border-[#434343] bg-[#282828] p-3">
      <div className="mb-2 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
          <ImageIcon className="h-3.5 w-3.5 text-[#3771C8]" />
          <span>Background</span>
        </div>
        <div className="flex items-center gap-1.5">
          {bgAsset && (
            <button
              type="button"
              onClick={handleToggleImageVisible}
              className={`rounded border p-1 transition ${
                isImageVisible
                  ? "border-[#3771C8]/60 bg-[#3771C8]/20 text-white hover:bg-[#3771C8]/30"
                  : "border-[#434343] bg-[#1e1e1e] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
              }`}
              title={isImageVisible ? "Hide background image (Preview & Export)" : "Show background image"}
              aria-label={isImageVisible ? "Hide background image" : "Show background image"}
            >
              {isImageVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
          )}
          <div className="flex overflow-hidden rounded border border-[#434343] text-[11px]">
            <button
              type="button"
              onClick={() => onChangeBackground({ mode: "color" })}
              className={`px-2 py-0.5 ${
                background.mode === "color"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Color
            </button>
            <button
              type="button"
              onClick={() => onChangeBackground({ mode: "image" })}
              className={`px-2 py-0.5 ${
                background.mode === "image"
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Image
            </button>
          </div>
        </div>
      </div>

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

      <div className="flex items-center gap-2">
        <input
          type="color"
          value={background.color}
          onChange={(e) => onChangeBackground({ color: e.target.value })}
          className="h-8 w-10 shrink-0 rounded"
          title="Background fallback color"
        />
        <input
          type="text"
          value={background.color}
          onChange={(e) => onChangeBackground({ color: e.target.value })}
          className="w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1 font-mono text-xs text-neutral-200 focus:border-[#3771C8] focus:outline-none"
          placeholder="#000000"
        />
      </div>

      {background.mode === "image" && (
        <div className="mt-2.5 space-y-3">
          {bgAsset ? (
            <div className="flex items-center justify-between gap-2 rounded border border-[#434343] bg-[#1d1d1d] p-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <img
                  src={bgAsset.url}
                  alt="Background preview"
                  className={`h-8 w-12 rounded object-cover transition-opacity ${
                    background.imageVisible === false ? "opacity-40" : ""
                  }`}
                />
                <div className="min-w-0">
                  <div className="truncate text-[11px] text-neutral-300">
                    {bgAsset.originalName}
                  </div>
                  {background.imageVisible === false && (
                    <div className="text-[10px] font-medium text-[#FF6600]">
                      Hidden (using solid color)
                    </div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => bgInputRef.current?.click()}
                  className="rounded border border-[#434343] bg-[#303030] px-1.5 py-0.5 text-[10px] text-neutral-200 hover:bg-[#3a3a3a]"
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
              className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-[#555] bg-[#1e1e1e] py-2 text-xs text-neutral-300 hover:border-[#3771C8] hover:text-white"
            >
              {isUploadingBg ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{isUploadingBg ? "Uploading..." : "Upload background image"}</span>
            </button>
          )}

          {/* Fit Mode */}
          <div className="grid grid-cols-3 gap-1 text-[11px]">
            {(["cover", "contain", "blur-fill"] as BackgroundFit[]).map((fit) => (
              <button
                key={fit}
                type="button"
                onClick={() => onChangeBackground({ fit })}
                className={`rounded border px-2 py-1 capitalize ${
                  background.fit === fit
                    ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                    : "border-[#434343] bg-[#1e1e1e] text-neutral-400 hover:text-neutral-200"
                }`}
              >
                {fit === "blur-fill" ? "Blur Fill" : fit}
              </button>
            ))}
          </div>

          {/* Image Transform (Scale, Rotation & Horizontal/Vertical Reposition) */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Transform
              </span>
              {isTransformed && (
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
              )}
            </div>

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
                  className="flex items-center justify-center gap-1 rounded border border-[#434343] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  title="Rotate 90° counter-clockwise"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  -90°
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBackground({ rotation: 0 })}
                  className="rounded border border-[#434343] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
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
                  className="flex items-center justify-center gap-1 rounded border border-[#434343] bg-[#161616] py-1 text-neutral-300 hover:border-[#3771C8] hover:text-white"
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
          </div>

          {/* Image Effect Dropdown + Contextual Controls */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Image Effect
              </span>
              <select
                value={background.effect}
                onChange={(e) => handleSelectEffect(e.target.value as BackgroundEffect)}
                className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
              >
                {BACKGROUND_EFFECT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Effect-specific contextual controls */}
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
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={background.effectColor}
                    onChange={(e) => onChangeBackground({ effectColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                    title="Tint color"
                  />
                  <input
                    type="text"
                    value={background.effectColor}
                    onChange={(e) => onChangeBackground({ effectColor: e.target.value })}
                    className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                  />
                </div>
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
                  <label className="block space-y-1">
                    <span className="text-[10px] text-neutral-400">Shadows</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={background.effectColor}
                        onChange={(e) => onChangeBackground({ effectColor: e.target.value })}
                        className="h-6 w-8 shrink-0 rounded"
                      />
                      <span className="truncate font-mono text-[10px] text-neutral-300">
                        {background.effectColor}
                      </span>
                    </div>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-neutral-400">Highlights</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={background.effectSecondaryColor}
                        onChange={(e) =>
                          onChangeBackground({ effectSecondaryColor: e.target.value })
                        }
                        className="h-6 w-8 shrink-0 rounded"
                      />
                      <span className="truncate font-mono text-[10px] text-neutral-300">
                        {background.effectSecondaryColor}
                      </span>
                    </div>
                  </label>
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
                    className={`rounded border py-1 ${
                      background.mirrorMode === opt.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 font-medium text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-neutral-200"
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
          </div>

          {/* Overlay: None / Dim / Vignette + Color Picker */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Overlay
              </span>
              <div className="flex overflow-hidden rounded border border-[#434343] text-[10px]">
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
                    className={`px-2 py-0.5 ${
                      background.overlayMode === mode.id
                        ? "bg-[#3771C8] font-medium text-white"
                        : "bg-[#161616] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {background.overlayMode !== "none" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={background.overlayColor}
                    onChange={(e) => onChangeBackground({ overlayColor: e.target.value })}
                    className="h-7 w-9 shrink-0 rounded"
                    title="Overlay color (default #000000)"
                  />
                  <input
                    type="text"
                    value={background.overlayColor}
                    onChange={(e) => onChangeBackground({ overlayColor: e.target.value })}
                    className="w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
                    placeholder="#000000"
                  />
                </div>

                <SliderInput
                  label={background.overlayMode === "vignette" ? "Vignette Strength" : "Dim Strength"}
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
          </div>
        </div>
      )}
    </section>
  );
}
