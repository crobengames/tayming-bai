import { SliderInput } from "../SliderInput";
import { ColorHexInput } from "./ColorHexInput";

interface StrokeShadowBoxValues {
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowDepth: number;
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number;
}

interface StrokeShadowBoxControlsProps {
  values: StrokeShadowBoxValues;
  onChange: (patch: Partial<StrokeShadowBoxValues>) => void;
}

/**
 * Shared Stroke, Drop Shadow, and Optional Background Box controls used by
 * Lyrics, Title Card, and End Card inspectors.
 */
export function StrokeShadowBoxControls({
  values,
  onChange,
}: StrokeShadowBoxControlsProps) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <span className="block text-[11px] text-neutral-400">Stroke Color</span>
          <ColorHexInput
            value={values.outlineColor}
            fallback="#000000"
            onChange={(outlineColor) => onChange({ outlineColor })}
            title="Stroke color"
            swatchClassName="h-6 w-7 shrink-0 rounded"
            inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#161616] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-neutral-400">Shadow Color</span>
          <ColorHexInput
            value={values.shadowColor || "#000000"}
            fallback="#000000"
            onChange={(shadowColor) => onChange({ shadowColor })}
            title="Shadow color"
            swatchClassName="h-6 w-7 shrink-0 rounded"
            inputClassName="min-w-0 flex-1 rounded border border-[#363636] bg-[#161616] px-1.5 py-1 font-mono text-[10px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
          />
        </div>
      </div>

      <SliderInput
        label="Stroke Width"
        value={values.outlineWidth}
        min={0}
        max={8}
        step={0.5}
        decimals={2}
        nudgeStep={0.5}
        onChange={(outlineWidth) => onChange({ outlineWidth })}
      />

      <SliderInput
        label="Drop Shadow"
        value={values.shadowDepth}
        min={0}
        max={8}
        step={0.5}
        decimals={2}
        nudgeStep={0.5}
        onChange={(shadowDepth) => onChange({ shadowDepth })}
      />

      <div className="border-t border-white/[0.07] pt-2.5">
        <label className="flex cursor-pointer items-center justify-between select-none">
          <span className="text-[11px] font-medium text-neutral-300">Background Box</span>
          <input
            type="checkbox"
            checked={values.boxEnabled}
            onChange={(e) => onChange({ boxEnabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#3771C8]"
          />
        </label>

        {values.boxEnabled && (
          <div className="mt-2 space-y-2">
            <ColorHexInput
              value={values.boxColor}
              fallback="#000000"
              onChange={(boxColor) => onChange({ boxColor })}
              title="Background box color"
              swatchClassName="h-6 w-8 shrink-0 rounded"
              inputClassName="w-full rounded border border-[#363636] bg-[#161616] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
            />
            <SliderInput
              label="Box Opacity"
              value={values.boxOpacity}
              min={0.1}
              max={1}
              step={0.05}
              displayScale={100}
              suffix="%"
              onChange={(boxOpacity) => onChange({ boxOpacity })}
            />
          </div>
        )}
      </div>
    </div>
  );
}
