import { memo } from "react";
import { Shuffle } from "lucide-react";
import {
  CARD_TRANSITION_GROUPS,
  DEFAULT_TEXT_IDLE_CONFIG,
  DEFAULT_TEXT_TRANSITION_OPTIONS,
  LYRICS_TRANSITION_GROUPS,
  TEXT_IDLE_EFFECT_OPTIONS,
  generateRandomEffectSeed,
  isKineticTransition,
  type CardTransitionEffect,
  type LyricsTransitionEffect,
  type TextIdleConfig,
  type TextIdleEffect,
  type TextTransitionOptions,
} from "../../shared/textEffects";
import { SliderInput } from "../SliderInput";

interface TransitionDropdownControlsProps<T extends CardTransitionEffect | LyricsTransitionEffect> {
  mode: "card" | "lyrics";
  transitionEffect: T;
  transitionMs: number;
  transitionOptions?: TextTransitionOptions;
  maxTransitionMs?: number;
  showEnterDelay?: boolean;
  disabled?: boolean;
  disabledNote?: string;
  extraBottomSlot?: React.ReactNode;
  onChangeTransitionEffect: (effect: T) => void;
  onChangeTransitionMs: (ms: number) => void;
  onChangeTransitionOptions: (next: TextTransitionOptions) => void;
}

export function TransitionDropdownControls<
  T extends CardTransitionEffect | LyricsTransitionEffect,
>({
  mode,
  transitionEffect,
  transitionMs,
  transitionOptions = DEFAULT_TEXT_TRANSITION_OPTIONS,
  maxTransitionMs = 2000,
  showEnterDelay = false,
  disabled = false,
  disabledNote,
  extraBottomSlot,
  onChangeTransitionEffect,
  onChangeTransitionMs,
  onChangeTransitionOptions,
}: TransitionDropdownControlsProps<T>) {
  const groups = mode === "card" ? CARD_TRANSITION_GROUPS : LYRICS_TRANSITION_GROUPS;
  const kinetic = isKineticTransition(transitionEffect);
  const isTypewriter = transitionEffect === "typewriter";

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-neutral-300">Transition Effect</span>
        {disabled && disabledNote ? (
          <div className="text-[10px] leading-relaxed text-neutral-400">{disabledNote}</div>
        ) : (
          <select
            value={transitionEffect}
            onChange={(e) => onChangeTransitionEffect(e.target.value as T)}
            className="w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#FF6600] focus:outline-none"
            aria-label="Transition Effect"
          >
            {groups.map((grp) => (
              <optgroup key={grp.group} label={grp.group}>
                {grp.options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </div>

      {!disabled && transitionEffect !== "none" && (
        <SliderInput
          label={kinetic ? "Entry Duration" : "Transition Speed"}
          value={transitionMs}
          min={100}
          max={maxTransitionMs}
          step={50}
          nudgeStep={25}
          suffix="ms"
          inputWidthClass="w-14"
          onChange={(ms) => onChangeTransitionMs(Math.round(ms))}
        />
      )}

      {!disabled && kinetic && (
        <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1d1d1d] p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-neutral-400">Animate By</span>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: "char", label: "Character" },
                  { id: "word", label: "Word" },
                ] as const
              ).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() =>
                    onChangeTransitionOptions({ ...transitionOptions, unit: u.id })
                  }
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                    transitionOptions.unit === u.id
                      ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                      : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>

          {isTypewriter && (
            <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
              <span className="text-[11px] text-neutral-300">Show Blinking Cursor (|)</span>
              <input
                type="checkbox"
                checked={Boolean(transitionOptions.showCursor)}
                onChange={(e) =>
                  onChangeTransitionOptions({
                    ...transitionOptions,
                    showCursor: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 accent-[#3771C8]"
              />
            </label>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
            <span className="text-[11px] text-neutral-300">
              {isTypewriter ? "Backspace on Exit" : "Reverse Stagger on Exit"}
            </span>
            <input
              type="checkbox"
              checked={Boolean(transitionOptions.reverseExit)}
              onChange={(e) =>
                onChangeTransitionOptions({
                  ...transitionOptions,
                  reverseExit: e.target.checked,
                })
              }
              className="h-3.5 w-3.5 accent-[#3771C8]"
            />
          </label>
        </div>
      )}

      {showEnterDelay && (
        <SliderInput
          label="Entry Delay"
          value={transitionOptions.enterDelayMs ?? 0}
          min={0}
          max={4000}
          step={50}
          nudgeStep={25}
          suffix="ms"
          inputWidthClass="w-14"
          onChange={(enterDelayMs) =>
            onChangeTransitionOptions({
              ...transitionOptions,
              enterDelayMs: Math.round(enterDelayMs),
            })
          }
        />
      )}

      {extraBottomSlot}
    </div>
  );
}

interface IdleEffectControlsProps {
  idleEffect?: TextIdleConfig;
  label?: string;
  onChange: (next: TextIdleConfig) => void;
}

export const IdleEffectControls = memo(function IdleEffectControls({
  idleEffect = DEFAULT_TEXT_IDLE_CONFIG,
  label = "Still / Idle Effect",
  onChange,
}: IdleEffectControlsProps) {
  const activeOption =
    TEXT_IDLE_EFFECT_OPTIONS.find((o) => o.id === idleEffect.effect) ??
    TEXT_IDLE_EFFECT_OPTIONS[0];
  const isActive = idleEffect.effect !== "none";
  const usesSeed =
    idleEffect.effect === "glitch" ||
    idleEffect.effect === "shake" ||
    idleEffect.effect === "zine-wobble" ||
    idleEffect.effect === "flicker";

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-neutral-300">{label}</span>
        <select
          value={idleEffect.effect}
          onChange={(e) =>
            onChange({
              ...idleEffect,
              effect: e.target.value as TextIdleEffect,
            })
          }
          className="w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
          aria-label={label}
        >
          {TEXT_IDLE_EFFECT_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        {isActive && (
          <div className="text-[10px] text-neutral-400">{activeOption.description}</div>
        )}
      </div>

      {isActive && (
        <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#1d1d1d] p-2">
          <SliderInput
            label="Intensity"
            value={idleEffect.intensity}
            min={0.05}
            max={1}
            step={0.05}
            displayScale={100}
            suffix="%"
            onChange={(intensity) => onChange({ ...idleEffect, intensity })}
          />

          <SliderInput
            label="Speed"
            value={idleEffect.speed}
            min={0.25}
            max={3}
            step={0.05}
            decimals={2}
            suffix="x"
            onChange={(speed) => onChange({ ...idleEffect, speed })}
          />

          {activeOption.supportsScope && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-400">Apply Motion</span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: "char", label: "Per Char" },
                    { id: "block", label: "Whole Line" },
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => onChange({ ...idleEffect, scope: sc.id })}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                      idleEffect.scope === sc.id
                        ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                        : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {usesSeed && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] text-neutral-400">
                Pattern Seed <span className="font-mono text-neutral-300">#{idleEffect.seed}</span>
              </span>
              <button
                type="button"
                onClick={() => onChange({ ...idleEffect, seed: generateRandomEffectSeed() })}
                className="flex items-center gap-1 rounded border border-[#434343] bg-[#161616] px-2 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              >
                <Shuffle className="h-2.5 w-2.5" />
                <span>Reroll</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
