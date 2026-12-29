import {
  DEFAULT_FADE_DURATION_SEC,
  MAX_FADE_DURATION_SEC,
  MIN_FADE_DURATION_SEC,
  type ExportConfig,
  type ExportFadeMode,
} from "../shared/types";

export type FadeConfigPatch = Partial<
  Pick<
    ExportConfig,
    "fadeInEnabled" | "fadeInSec" | "fadeOutEnabled" | "fadeOutSec" | "fadeMode" | "trimFadeEdges"
  >
>;

export interface FadeControlsProps {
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
  const clamped = Math.max(MIN_FADE_DURATION_SEC, Math.min(upper, val));
  return Math.round(clamped * 10) / 10;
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

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        {/* Fade In */}
        <div
          className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 transition ${
            fadeInEnabled
              ? "border-[#FF6600]/60 bg-[#FF6600]/10"
              : "border-[#343434] bg-[#181818]"
          }`}
        >
          <label className="flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={fadeInEnabled}
              onChange={(e) =>
                onChangeFade({
                  fadeInEnabled: e.target.checked,
                  fadeInSec: fadeInSec || DEFAULT_FADE_DURATION_SEC,
                  trimFadeEdges: false,
                })
              }
              className="h-3.5 w-3.5 accent-[#FF6600]"
            />
            <span className="text-[10px] font-medium text-neutral-200">Fade In</span>
          </label>
          <div className="flex items-center gap-0.5">
            <input
              type="number"
              aria-label="Fade in duration in seconds"
              min={MIN_FADE_DURATION_SEC}
              max={Number(safeMax.toFixed(1))}
              step={0.1}
              disabled={disabled || !fadeInEnabled}
              value={Number((fadeInSec || DEFAULT_FADE_DURATION_SEC).toFixed(1))}
              onChange={(e) => {
                const parsed = Number.parseFloat(e.target.value);
                if (!Number.isFinite(parsed)) return;
                onChangeFade({
                  fadeInEnabled: true,
                  fadeInSec: clampFadeSec(parsed, safeMax),
                  trimFadeEdges: false,
                });
              }}
              className="w-11 rounded border border-[#3a3a3a] bg-[#121212] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-100 focus:border-[#FF6600] focus:outline-none disabled:opacity-40"
            />
            <span className="text-[9px] text-neutral-500">s</span>
          </div>
        </div>

        {/* Fade Out */}
        <div
          className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 transition ${
            fadeOutEnabled
              ? "border-[#FF6600]/60 bg-[#FF6600]/10"
              : "border-[#343434] bg-[#181818]"
          }`}
        >
          <label className="flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={fadeOutEnabled}
              onChange={(e) =>
                onChangeFade({
                  fadeOutEnabled: e.target.checked,
                  fadeOutSec: fadeOutSec || DEFAULT_FADE_DURATION_SEC,
                  trimFadeEdges: false,
                })
              }
              className="h-3.5 w-3.5 accent-[#FF6600]"
            />
            <span className="text-[10px] font-medium text-neutral-200">Fade Out</span>
          </label>
          <div className="flex items-center gap-0.5">
            <input
              type="number"
              aria-label="Fade out duration in seconds"
              min={MIN_FADE_DURATION_SEC}
              max={Number(safeMax.toFixed(1))}
              step={0.1}
              disabled={disabled || !fadeOutEnabled}
              value={Number((fadeOutSec || DEFAULT_FADE_DURATION_SEC).toFixed(1))}
              onChange={(e) => {
                const parsed = Number.parseFloat(e.target.value);
                if (!Number.isFinite(parsed)) return;
                onChangeFade({
                  fadeOutEnabled: true,
                  fadeOutSec: clampFadeSec(parsed, safeMax),
                  trimFadeEdges: false,
                });
              }}
              className="w-11 rounded border border-[#3a3a3a] bg-[#121212] px-1 py-0.5 text-center font-mono text-[10px] text-neutral-100 focus:border-[#FF6600] focus:outline-none disabled:opacity-40"
            />
            <span className="text-[9px] text-neutral-500">s</span>
          </div>
        </div>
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
