import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  MIN_FADE_DURATION_SEC,
  type ExportFadeMode,
} from "../shared/types";
import { round1 } from "../shared/colorUtils";
import type { FadeConfigPatch } from "../shared/waveform";
import { useEditableDraft } from "../hooks/useEditableDraft";

export type { FadeConfigPatch };

interface FadeControlsProps {
  fadeInEnabled: boolean;
  fadeInSec: number;
  fadeOutEnabled: boolean;
  fadeOutSec: number;
  fadeMode: ExportFadeMode;
  maxFadeSec: number;
  disabled?: boolean;
  onChangeFade: (patch: FadeConfigPatch) => void;
}

function clampFadeSec(val: number, maxSec: number): number {
  const upper = Math.max(MIN_FADE_DURATION_SEC, Math.min(MAX_FADE_DURATION_SEC, maxSec));
  return round1(Math.max(MIN_FADE_DURATION_SEC, Math.min(upper, val)));
}

interface FadeSideControlProps {
  label: string;
  ariaLabel: string;
  enabled: boolean;
  seconds: number;
  maxAllowedSec: number;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
  onCommitSec: (sec: number) => void;
}

function FadeSideControl({
  label,
  ariaLabel,
  enabled,
  seconds,
  maxAllowedSec,
  disabled,
  onToggle,
  onCommitSec,
}: FadeSideControlProps) {
  const displayValue = seconds || DEFAULT_FADE_DURATION_SEC;

  const draft = useEditableDraft<number>({
    value: displayValue,
    format: (v) => v.toFixed(1),
    parse: (text) => {
      const parsed = Number.parseFloat(text.trim());
      if (!Number.isFinite(parsed)) return null;
      return clampFadeSec(parsed, maxAllowedSec);
    },
    onCommit: onCommitSec,
  });

  return (
    <div
      className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 transition ${
        enabled ? "border-[#FF6600]/60 bg-[#FF6600]/10" : "border-[#343434] bg-[#181818]"
      }`}
    >
      <label className="flex cursor-pointer items-center gap-1.5 select-none">
        <input
          type="checkbox"
          disabled={disabled}
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="h-3.5 w-3.5 accent-[#FF6600]"
        />
        <span className="text-[10px] font-medium text-neutral-200">{label}</span>
      </label>
      <div className="flex items-center gap-0.5">
        <input
          type="text"
          inputMode="decimal"
          aria-label={ariaLabel}
          disabled={disabled || !enabled}
          value={draft.text}
          onFocus={(e) => {
            draft.startEditing();
            e.currentTarget.select();
          }}
          onChange={(e) => draft.setDraft(e.target.value)}
          onBlur={draft.commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              draft.commit();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              draft.cancel();
              e.currentTarget.blur();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const step = e.shiftKey ? 0.5 : 0.1;
              const delta = e.key === "ArrowUp" ? step : -step;
              const base = Number.parseFloat(draft.text);
              const next = clampFadeSec((Number.isFinite(base) ? base : displayValue) + delta, maxAllowedSec);
              onCommitSec(next);
              draft.setDraft(next.toFixed(1));
            }
          }}
          className="w-11 rounded border border-[#3a3a3a] bg-[#121212] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-100 focus:border-[#FF6600] focus:outline-none disabled:opacity-40"
        />
        <span className="text-[9px] text-neutral-500">s</span>
      </div>
    </div>
  );
}

export function FadeControls({
  fadeInEnabled,
  fadeInSec,
  fadeOutEnabled,
  fadeOutSec,
  fadeMode,
  maxFadeSec,
  disabled = false,
  onChangeFade,
}: FadeControlsProps) {
  const safeMax = Math.max(MIN_FADE_DURATION_SEC, Math.min(MAX_FADE_DURATION_SEC, maxFadeSec));
  const anyEnabled = fadeInEnabled || fadeOutEnabled;

  // Mutual budget clamping so fadeInSec + fadeOutSec never silently exceeds clip duration
  const maxFadeIn = fadeOutEnabled
    ? Math.max(MIN_FADE_DURATION_SEC, safeMax - fadeOutSec)
    : safeMax;
  const maxFadeOut = fadeInEnabled
    ? Math.max(MIN_FADE_DURATION_SEC, safeMax - fadeInSec)
    : safeMax;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <FadeSideControl
          label="Fade In"
          ariaLabel="Fade in duration in seconds"
          enabled={fadeInEnabled}
          seconds={fadeInSec}
          maxAllowedSec={maxFadeIn}
          disabled={disabled}
          onToggle={(checked) =>
            onChangeFade({
              fadeInEnabled: checked,
              fadeInSec: clampFadeSec(fadeInSec || DEFAULT_FADE_DURATION_SEC, maxFadeIn),
              trimFadeEdges: false,
            })
          }
          onCommitSec={(sec) =>
            onChangeFade({
              fadeInEnabled: true,
              fadeInSec: sec,
              trimFadeEdges: false,
            })
          }
        />

        <FadeSideControl
          label="Fade Out"
          ariaLabel="Fade out duration in seconds"
          enabled={fadeOutEnabled}
          seconds={fadeOutSec}
          maxAllowedSec={maxFadeOut}
          disabled={disabled}
          onToggle={(checked) =>
            onChangeFade({
              fadeOutEnabled: checked,
              fadeOutSec: clampFadeSec(fadeOutSec || DEFAULT_FADE_DURATION_SEC, maxFadeOut),
              trimFadeEdges: false,
            })
          }
          onCommitSec={(sec) =>
            onChangeFade({
              fadeOutEnabled: true,
              fadeOutSec: sec,
              trimFadeEdges: false,
            })
          }
        />
      </div>

      {/* Fade Target Mode: Audio Only (default) vs Audio + Video */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-neutral-400">Fade Applies To</span>
        <div
          className={`grid grid-cols-2 overflow-hidden rounded border border-[#3a3a3a] bg-[#141414] text-[10px] ${
            !anyEnabled ? "opacity-55" : ""
          }`}
        >
          {(
            [
              { id: "audio", label: "Audio Only" },
              { id: "audio-video", label: "Audio + Video" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              onClick={() => onChangeFade({ fadeMode: opt.id })}
              className={`px-2 py-0.5 font-medium transition ${
                fadeMode === opt.id
                  ? "bg-[#3771C8] text-white"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
