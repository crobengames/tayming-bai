import { useEffect, useRef, useState } from "react";
import {
  clampSliderValue,
  formatSliderDisplayValue,
  nudgeSliderValue,
  parseSliderDisplayText,
} from "../shared/sliderMath";

export interface SliderInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Multiply model value by this factor for display/typing (e.g. 100 for percentages). */
  displayScale?: number;
  /** Number of decimal places allowed when formatting/rounding display values (default 0). */
  decimals?: number;
  /** Fine increment in display units used for ArrowUp/ArrowDown nudging (default 1). */
  nudgeStep?: number;
  /** Unit suffix shown right after the inline number box (e.g. "%", "px", "ms", "°"). */
  suffix?: string;
  /** Width class for the inline numeric box (default "w-12"). */
  inputWidthClass?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function SliderInput({
  label,
  value,
  min,
  max,
  step,
  displayScale = 1,
  decimals = 0,
  nudgeStep = 1,
  suffix = "",
  inputWidthClass = "w-12",
  disabled = false,
  onChange,
}: SliderInputProps) {
  const formatted = formatSliderDisplayValue(value, displayScale, decimals);
  const [draft, setDraft] = useState(formatted);
  const [isEditing, setIsEditing] = useState(false);
  const initialValueRef = useRef(value);

  // Keep draft synced with external changes (slider drag, presets, project load) when not typing
  useEffect(() => {
    if (!isEditing) {
      setDraft(formatted);
    }
  }, [formatted, isEditing]);

  const bounds = { min, max, displayScale, decimals };

  const commitDraft = () => {
    const parsed = parseSliderDisplayText(draft, displayScale);
    if (parsed === null) {
      setDraft(formatted);
      return;
    }
    const clamped = clampSliderValue(parsed, bounds);
    onChange(clamped);
    setDraft(formatSliderDisplayValue(clamped, displayScale, decimals));
  };

  return (
    <div className="block space-y-1">
      <div className="flex items-center justify-between gap-1.5 text-[11px] text-neutral-400">
        <span className="truncate">{label}</span>
        <div className="flex shrink-0 items-center gap-0.5">
          <input
            type="text"
            inputMode={decimals > 0 || min < 0 ? "decimal" : "numeric"}
            aria-label={label}
            disabled={disabled}
            value={draft}
            onFocus={(e) => {
              initialValueRef.current = value;
              setIsEditing(true);
              e.currentTarget.select();
            }}
            onChange={(e) => {
              const nextText = e.target.value;
              setDraft(nextText);
              const parsed = parseSliderDisplayText(nextText, displayScale);
              if (parsed !== null && parsed >= min && parsed <= max) {
                onChange(clampSliderValue(parsed, bounds));
              }
            }}
            onBlur={() => {
              setIsEditing(false);
              commitDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setIsEditing(false);
                commitDraft();
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setIsEditing(false);
                const revertVal = initialValueRef.current;
                onChange(revertVal);
                setDraft(formatSliderDisplayValue(revertVal, displayScale, decimals));
                e.currentTarget.blur();
              } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const dir = e.key === "ArrowUp" ? 1 : -1;
                const delta = dir * nudgeStep * (e.shiftKey ? 10 : 1);
                const parsed = parseSliderDisplayText(draft, displayScale);
                const base = parsed !== null ? parsed : value;
                const next = nudgeSliderValue(base, delta, bounds);
                onChange(next);
                setDraft(formatSliderDisplayValue(next, displayScale, decimals));
              }
            }}
            className={`${inputWidthClass} rounded border border-[#3a3a3a] bg-[#161616] px-1 py-0.5 text-right font-mono text-[11px] text-neutral-100 transition hover:border-[#555] focus:border-[#3771C8] focus:bg-[#111] focus:outline-none disabled:opacity-50`}
          />
          {suffix && <span className="font-mono text-[10px] text-neutral-400">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="w-full"
      />
    </div>
  );
}
