import { Plus, Trash2 } from "lucide-react";
import { MAX_GRADIENT_COLORS, type GradientDirection } from "../../shared/types";
import { buildLinearGradientCss } from "../../shared/colorUtils";

const GRADIENT_PRESETS: ReadonlyArray<{ label: string; colors: string[] }> = [
  { label: "Brand", colors: ["#3771c8", "#00aa00", "#ff6600"] },
  { label: "Sunset", colors: ["#ff512f", "#f09819", "#ff0080"] },
  { label: "Neon", colors: ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"] },
  {
    label: "Rainbow",
    colors: ["#ff0000", "#ff7f00", "#ffff00", "#00cc00", "#0099ff", "#6633ff", "#cc33ff"],
  },
];

interface ColorFillControlProps {
  label: string;
  colorMode: "solid" | "gradient";
  solidColor: string;
  gradientColors: string[];
  gradientDirection: GradientDirection;
  defaultGradientColors: string[];
  onChangeMode: (mode: "solid" | "gradient") => void;
  onChangeSolidColor: (hex: string) => void;
  onChangeGradientColors: (colors: string[]) => void;
  onChangeGradientDirection: (dir: GradientDirection) => void;
}

export function ColorFillControl({
  label,
  colorMode,
  solidColor,
  gradientColors,
  gradientDirection,
  defaultGradientColors,
  onChangeMode,
  onChangeSolidColor,
  onChangeGradientColors,
  onChangeGradientDirection,
}: ColorFillControlProps) {
  const gradColors = gradientColors.length >= 2 ? gradientColors : defaultGradientColors;

  const updateStop = (index: number, hex: string) => {
    const next = [...gradColors];
    next[index] = hex;
    onChangeGradientColors(next);
  };

  const addStop = () => {
    if (gradColors.length >= MAX_GRADIENT_COLORS) return;
    const last = gradColors[gradColors.length - 1] || "#ff6600";
    onChangeGradientColors([...gradColors, last]);
  };

  const removeStop = (index: number) => {
    if (gradColors.length <= 2) return;
    onChangeGradientColors(gradColors.filter((_, i) => i !== index));
  };

  const previewGradientCss = buildLinearGradientCss(gradColors, gradientDirection);

  return (
    <div className="space-y-2 rounded border border-[#3b3b3b] bg-[#1d1d1d] p-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-neutral-400">{label}</span>
        <div className="flex overflow-hidden rounded border border-[#434343] text-[10px]">
          <button
            type="button"
            onClick={() => onChangeMode("solid")}
            className={`px-2 py-0.5 ${
              colorMode === "solid"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#181818] text-neutral-400"
            }`}
          >
            Solid
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("gradient")}
            className={`px-2 py-0.5 ${
              colorMode === "gradient"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#181818] text-neutral-400"
            }`}
          >
            Gradient (2–8)
          </button>
        </div>
      </div>

      {colorMode === "solid" ? (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={solidColor}
            onChange={(e) => onChangeSolidColor(e.target.value)}
            className="h-7 w-10 rounded"
          />
          <span className="font-mono text-[11px] text-neutral-300">{solidColor}</span>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className="h-3 w-full rounded border border-[#434343]"
            style={{ background: previewGradientCss }}
          />

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <div className="flex overflow-hidden rounded border border-[#434343]">
              <button
                type="button"
                onClick={() => onChangeGradientDirection("horizontal")}
                className={`px-2 py-0.5 ${
                  gradientDirection === "horizontal"
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#161616] text-neutral-400"
                }`}
              >
                Horiz
              </button>
              <button
                type="button"
                onClick={() => onChangeGradientDirection("vertical")}
                className={`px-2 py-0.5 ${
                  gradientDirection === "vertical"
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#161616] text-neutral-400"
                }`}
              >
                Vert
              </button>
            </div>

            <button
              type="button"
              disabled={gradColors.length >= MAX_GRADIENT_COLORS}
              onClick={addStop}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2 py-0.5 text-neutral-200 hover:border-[#3771C8] disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Stop ({gradColors.length}/{MAX_GRADIENT_COLORS})
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {gradColors.map((hex, idx) => (
              <div
                key={`stop-${idx}-${gradColors.length}`}
                className="flex items-center justify-between rounded border border-[#434343] bg-[#161616] p-1"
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
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {GRADIENT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeGradientColors([...preset.colors])}
                className="rounded border border-[#434343] bg-[#161616] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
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
