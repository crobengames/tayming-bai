import type { PositionPreset } from "../../shared/positionPresets";
import { SliderInput } from "../SliderInput";

interface PositionControlsProps {
  x: number;
  y: number;
  min?: number;
  max?: number;
  presets: PositionPreset[];
  slidersFirst?: boolean;
  standardLayout?: "grid-3" | "flex";
  safeGridCols?: 2 | 3;
  presetHoverBorderClass?: string;
  onChange: (pos: { x?: number; y?: number }) => void;
}

export function PositionControls({
  x,
  y,
  min = 0,
  max = 1,
  presets,
  slidersFirst = false,
  standardLayout = "grid-3",
  safeGridCols = 2,
  presetHoverBorderClass = "hover:border-[#FF6600]",
  onChange,
}: PositionControlsProps) {
  const standardPresets = presets.filter((p) => !p.isSafeArea);
  const safePresets = presets.filter((p) => p.isSafeArea);

  const slidersBlock = (
    <div className="grid grid-cols-2 gap-2">
      <SliderInput
        label="Horiz (X)"
        value={x}
        min={min}
        max={max}
        step={0.01}
        displayScale={100}
        suffix="%"
        inputWidthClass="w-11"
        onChange={(nx) => onChange({ x: nx })}
      />
      <SliderInput
        label="Vert (Y)"
        value={y}
        min={min}
        max={max}
        step={0.01}
        displayScale={100}
        suffix="%"
        inputWidthClass="w-11"
        onChange={(ny) => onChange({ y: ny })}
      />
    </div>
  );

  const presetsBlock = (
    <>
      <div
        className={
          standardLayout === "flex"
            ? "flex gap-1 text-[10px]"
            : "grid grid-cols-3 gap-1 text-[10px]"
        }
      >
        {standardPresets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange({ x: preset.x, y: preset.y })}
            title={`${preset.label} (X: ${Math.round(preset.x * 100)}%, Y: ${Math.round(preset.y * 100)}%)`}
            className={`${standardLayout === "flex" ? "flex-1 " : ""}rounded border border-[#434343] bg-[#1c1c1c] py-1 text-neutral-300 ${presetHoverBorderClass} hover:text-white`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {safePresets.length > 0 && (
        <div
          className={`grid gap-1 text-[10px] ${
            safeGridCols === 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {safePresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ x: preset.x, y: preset.y })}
              title={`${preset.title || preset.label} (X: ${Math.round(preset.x * 100)}%, Y: ${Math.round(preset.y * 100)}%)`}
              className="rounded border border-[#FF6600]/45 bg-[#FF6600]/10 py-1 font-medium text-amber-200 hover:border-[#FF6600] hover:bg-[#FF6600]/20 hover:text-white"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div className="space-y-2">
      {slidersFirst ? (
        <>
          {slidersBlock}
          {presetsBlock}
        </>
      ) : (
        <>
          {presetsBlock}
          {slidersBlock}
        </>
      )}
    </div>
  );
}
