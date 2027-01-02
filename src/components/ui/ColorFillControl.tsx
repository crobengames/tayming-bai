import { Plus, Trash2 } from "lucide-react";
import {
  MAX_GRADIENT_COLORS,
  type GradientDirection,
  type ParticleColorMode,
  type ParticleGradientDirection,
} from "../../shared/types";
import { buildLinearGradientCss } from "../../shared/colorUtils";
import { ColorHexInput } from "./ColorHexInput";

export const GRADIENT_PRESETS: ReadonlyArray<{ label: string; colors: string[] }> = [
  { label: "Brand", colors: ["#3771c8", "#00aa00", "#ff6600"] },
  { label: "Sunset", colors: ["#ff512f", "#f09819", "#ff0080"] },
  { label: "Neon", colors: ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"] },
  {
    label: "Rainbow",
    colors: ["#ff0000", "#ff7f00", "#ffff00", "#00cc00", "#0099ff", "#6633ff", "#cc33ff"],
  },
];

interface ColorFillControlProps<
  TMode extends string = "solid" | "gradient",
  TDir extends string = GradientDirection,
> {
  label: string;
  colorMode: TMode;
  solidColor: string;
  gradientColors: string[];
  gradientDirection: TDir;
  defaultGradientColors: string[];
  maxStops?: number;
  allowPresetMode?: boolean;
  presetLabel?: string;
  allowPerItemDirection?: boolean;
  extraPresets?: ReadonlyArray<{ label: string; colors: readonly string[] }>;
  onChangeMode: (mode: TMode) => void;
  onChangeSolidColor: (hex: string) => void;
  onChangeGradientColors: (colors: string[]) => void;
  onChangeGradientDirection: (dir: TDir) => void;
}

export function ColorFillControl<
  TMode extends "solid" | "gradient" | ParticleColorMode = "solid" | "gradient",
  TDir extends GradientDirection | ParticleGradientDirection = GradientDirection,
>({
  label,
  colorMode,
  solidColor,
  gradientColors,
  gradientDirection,
  defaultGradientColors,
  maxStops = MAX_GRADIENT_COLORS,
  allowPresetMode = false,
  presetLabel = "Preset",
  allowPerItemDirection = false,
  extraPresets,
  onChangeMode,
  onChangeSolidColor,
  onChangeGradientColors,
  onChangeGradientDirection,
}: ColorFillControlProps<TMode, TDir>) {
  const gradColors = gradientColors.length >= 2 ? gradientColors : defaultGradientColors;

  const updateStop = (index: number, hex: string) => {
    const next = [...gradColors];
    next[index] = hex;
    onChangeGradientColors(next);
  };

  const addStop = () => {
    if (gradColors.length >= maxStops) return;
    const last = gradColors[gradColors.length - 1] || "#ff6600";
    onChangeGradientColors([...gradColors, last]);
  };

  const removeStop = (index: number) => {
    if (gradColors.length <= 2) return;
    onChangeGradientColors(gradColors.filter((_, i) => i !== index));
  };

  const previewGradientCss = buildLinearGradientCss(
    gradColors,
    gradientDirection === "vertical" ? "vertical" : "horizontal"
  );

  const presets = extraPresets ? [...GRADIENT_PRESETS, ...extraPresets] : GRADIENT_PRESETS;

  const modeButtons: Array<{ id: string; label: string }> = allowPresetMode
    ? [
        { id: "preset", label: presetLabel },
        { id: "solid", label: "Solid" },
        { id: "gradient", label: "Gradient" },
      ]
    : [
        { id: "solid", label: "Solid" },
        { id: "gradient", label: "Gradient" },
      ];

  const dirButtons: Array<{ id: string; label: string; title: string }> = allowPerItemDirection
    ? [
        { id: "vertical", label: "Vert", title: "Map gradient top-to-bottom across the stage" },
        { id: "horizontal", label: "Horiz", title: "Map gradient left-to-right across the stage" },
        {
          id: "per-particle",
          label: "Per-Item",
          title: "Assign each particle a seeded color along the gradient",
        },
      ]
    : [
        { id: "horizontal", label: "Horiz", title: "Horizontal gradient" },
        { id: "vertical", label: "Vert", title: "Vertical gradient" },
      ];

  return (
    <div className="space-y-2 rounded-md border border-white/[0.08] bg-[#1a1a1a] p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-neutral-400">{label}</span>
        <div className="flex overflow-hidden rounded border border-[#363636] text-[10px]">
          {modeButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => onChangeMode(btn.id as TMode)}
              className={`px-2 py-0.5 transition ${
                colorMode === btn.id
                  ? "bg-[#3771C8] font-medium text-white"
                  : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {colorMode === "solid" && (
        <ColorHexInput
          value={solidColor}
          fallback="#ffffff"
          onChange={onChangeSolidColor}
          title={label}
          placeholder="#ffffff"
          swatchClassName="h-7 w-9 shrink-0 rounded"
          inputClassName="w-full rounded border border-[#363636] bg-[#141414] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
        />
      )}

      {colorMode === "gradient" && (
        <div className="space-y-2">
          <div
            className="h-2.5 w-full rounded border border-[#363636]"
            style={{ background: previewGradientCss }}
          />

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <div className="flex overflow-hidden rounded border border-[#363636]">
              {dirButtons.map((dir) => (
                <button
                  key={dir.id}
                  type="button"
                  title={dir.title}
                  onClick={() => onChangeGradientDirection(dir.id as TDir)}
                  className={`px-1.5 py-0.5 transition ${
                    gradientDirection === dir.id
                      ? "bg-[#3771C8] text-white"
                      : "bg-[#151515] text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {dir.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={gradColors.length >= maxStops}
              onClick={addStop}
              className="flex items-center gap-0.5 rounded border border-[#363636] bg-[#242424] px-1.5 py-0.5 text-neutral-200 hover:border-[#3771C8] disabled:opacity-40"
              title="Add gradient color stop"
            >
              <Plus className="h-3 w-3" />
              <span>
                {gradColors.length}/{maxStops}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {gradColors.map((hex, idx) => (
              <div
                key={`stop-${idx}-${gradColors.length}`}
                className="flex items-center justify-between rounded border border-[#363636] bg-[#141414] p-0.5"
              >
                <input
                  type="color"
                  value={hex}
                  onChange={(e) => updateStop(idx, e.target.value)}
                  className="h-5 w-7 rounded"
                  title={`Gradient stop #${idx + 1}`}
                />
                {gradColors.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeStop(idx)}
                    className="p-0.5 text-neutral-500 hover:text-red-400"
                    title="Remove stop"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeGradientColors([...preset.colors])}
                className="rounded border border-[#363636] bg-[#141414] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
