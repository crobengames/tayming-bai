import { useRef } from "react";
import { Image as ImageIcon, Loader2, RotateCcw, Trash2, Upload } from "lucide-react";
import {
  BACKGROUND_EFFECT_OPTIONS,
  BACKGROUND_MIRROR_OPTIONS,
  BG_MOSAIC_MAX,
  BG_MOSAIC_MIN,
  BG_OFFSET_MAX,
  BG_OFFSET_MIN,
  BG_POSTERIZE_MAX,
  BG_POSTERIZE_MIN,
  BG_SCALE_MAX,
  BG_SCALE_MIN,
  BG_TILE_MAX,
  BG_TILE_MIN,
  type BackgroundConfig,
  type BackgroundEffect,
  type BackgroundFit,
  type BackgroundOverlayMode,
  type MediaAsset,
} from "../shared/types";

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
    Math.abs(background.offsetY) > 0.001;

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

  return (
    <section className="rounded-lg border border-[#434343] bg-[#282828] p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
          <ImageIcon className="h-3.5 w-3.5 text-[#3771C8]" />
          <span>Background</span>
        </div>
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
                  className="h-8 w-12 rounded object-cover"
                />
                <span className="truncate text-[11px] text-neutral-300">
                  {bgAsset.originalName}
                </span>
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

          {/* Image Transform (Scale + Horizontal/Vertical Reposition) */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Position &amp; Scale
              </span>
              {isTransformed && (
                <button
                  type="button"
                  onClick={() => onChangeBackground({ scale: 1, offsetX: 0, offsetY: 0 })}
                  className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                  title="Reset image scale and position"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-neutral-400">
                <span>Scale</span>
                <span className="font-mono text-neutral-200">
                  {Math.round(background.scale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={BG_SCALE_MIN}
                max={BG_SCALE_MAX}
                step={0.05}
                value={background.scale}
                onChange={(e) =>
                  onChangeBackground({ scale: Number.parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Horiz (X)</span>
                  <span className="font-mono text-neutral-200">
                    {background.offsetX > 0 ? "+" : ""}
                    {Math.round(background.offsetX * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={BG_OFFSET_MIN}
                  max={BG_OFFSET_MAX}
                  step={0.01}
                  value={background.offsetX}
                  onChange={(e) =>
                    onChangeBackground({ offsetX: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Vert (Y)</span>
                  <span className="font-mono text-neutral-200">
                    {background.offsetY > 0 ? "+" : ""}
                    {Math.round(background.offsetY * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={BG_OFFSET_MIN}
                  max={BG_OFFSET_MAX}
                  step={0.01}
                  value={background.offsetY}
                  onChange={(e) =>
                    onChangeBackground({ offsetY: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>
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
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>{background.effect === "blur" ? "Blur Amount" : "Intensity"}</span>
                  <span className="font-mono text-neutral-200">
                    {Math.round(background.effectIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={background.effectIntensity}
                  onChange={(e) =>
                    onChangeBackground({ effectIntensity: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>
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
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-400">
                    <span>Strength</span>
                    <span className="font-mono text-neutral-200">
                      {Math.round(background.effectIntensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={background.effectIntensity}
                    onChange={(e) =>
                      onChangeBackground({ effectIntensity: Number.parseFloat(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              </div>
            )}

            {background.effect === "hue-shift" && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Hue Angle</span>
                  <span className="font-mono text-neutral-200">{background.hueDegrees}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={background.hueDegrees}
                  onChange={(e) =>
                    onChangeBackground({ hueDegrees: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full"
                />
              </label>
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
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-400">
                    <span>Intensity</span>
                    <span className="font-mono text-neutral-200">
                      {Math.round(background.effectIntensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={background.effectIntensity}
                    onChange={(e) =>
                      onChangeBackground({ effectIntensity: Number.parseFloat(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              </div>
            )}

            {background.effect === "mosaic" && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Block Size</span>
                  <span className="font-mono text-neutral-200">{background.mosaicSize}px</span>
                </div>
                <input
                  type="range"
                  min={BG_MOSAIC_MIN}
                  max={BG_MOSAIC_MAX}
                  step={2}
                  value={background.mosaicSize}
                  onChange={(e) =>
                    onChangeBackground({ mosaicSize: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full"
                />
              </label>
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
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Grid Density</span>
                  <span className="font-mono text-neutral-200">
                    {background.tileCount}×{background.tileCount}
                  </span>
                </div>
                <input
                  type="range"
                  min={BG_TILE_MIN}
                  max={BG_TILE_MAX}
                  step={1}
                  value={background.tileCount}
                  onChange={(e) =>
                    onChangeBackground({ tileCount: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full"
                />
              </label>
            )}

            {background.effect === "posterize" && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Color Levels</span>
                  <span className="font-mono text-neutral-200">{background.posterizeLevels}</span>
                </div>
                <input
                  type="range"
                  min={BG_POSTERIZE_MIN}
                  max={BG_POSTERIZE_MAX}
                  step={1}
                  value={background.posterizeLevels}
                  onChange={(e) =>
                    onChangeBackground({ posterizeLevels: Number.parseInt(e.target.value, 10) })
                  }
                  className="w-full"
                />
              </label>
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

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-400">
                    <span>
                      {background.overlayMode === "vignette" ? "Vignette Strength" : "Dim Strength"}
                    </span>
                    <span className="font-mono text-neutral-200">
                      {Math.round(background.overlayOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.9}
                    step={0.05}
                    value={background.overlayOpacity}
                    onChange={(e) =>
                      handleChangeOverlayOpacity(Number.parseFloat(e.target.value))
                    }
                    className="w-full"
                  />
                </label>

                {background.overlayMode === "vignette" && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-neutral-400">
                      <span>Softness / Spread</span>
                      <span className="font-mono text-neutral-200">
                        {Math.round(background.vignetteSoftness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={0.95}
                      step={0.05}
                      value={background.vignetteSoftness}
                      onChange={(e) =>
                        onChangeBackground({ vignetteSoftness: Number.parseFloat(e.target.value) })
                      }
                      className="w-full"
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
