import { memo } from "react";
import { Mic2 } from "lucide-react";
import {
  DEFAULT_LYRICS_STYLE,
  type KaraokeEffectMode,
  type KaraokeTimingUnit,
  type LyricsStyleConfig,
} from "../shared/types";
import { KARAOKE_COLOR_SWATCHES } from "../shared/karaoke";
import { SliderInput } from "./SliderInput";
import { ColorFillControl } from "./ui/ColorFillControl";

interface KaraokeControlsProps {
  style: LyricsStyleConfig;
  onChangeStyle: (patch: Partial<LyricsStyleConfig>) => void;
}

export const KaraokeControls = memo(function KaraokeControls({
  style,
  onChangeStyle,
}: KaraokeControlsProps) {
  const enabled = Boolean(style.karaokeEnabled);
  const mode: KaraokeEffectMode = style.karaokeMode ?? "wipe";
  const unit: KaraokeTimingUnit = style.karaokeUnit ?? "syllable";
  const highlightColor = style.karaokeHighlightColor || DEFAULT_LYRICS_STYLE.karaokeHighlightColor;
  const highlightMode = style.karaokeHighlightColorMode || "solid";
  const highlightGrad =
    style.karaokeHighlightGradientColors || DEFAULT_LYRICS_STYLE.karaokeHighlightGradientColors;
  const highlightGradDir = style.karaokeHighlightGradientDirection || "horizontal";
  const leadInMs = style.karaokeLeadInMs ?? 0;
  const countdownEnabled = Boolean(style.karaokeCountdownEnabled);
  const countdownColor = style.karaokeCountdownColor || DEFAULT_LYRICS_STYLE.karaokeCountdownColor;

  return (
    <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
          <Mic2 className="h-3.5 w-3.5 text-[#00b4ff]" />
          <span>Karaoke / Videoke Effect</span>
        </div>
        <label className="flex cursor-pointer items-center gap-1.5">
          <span className="text-[10px] font-medium text-neutral-400">
            {enabled ? "On" : "Off"}
          </span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onChangeStyle({ karaokeEnabled: e.target.checked })}
            className="h-4 w-4 accent-[#3771C8]"
            aria-label="Enable Karaoke Color Sweep"
          />
        </label>
      </div>

      {!enabled && (
        <p className="text-[10px] leading-relaxed text-neutral-400">
          Turn on for Philippine videoke-style color fill as each syllable or word is sung.
        </p>
      )}

      {enabled && (
        <div className="space-y-2.5 border-t border-[#3b3b3b] pt-2.5">
          {/* Fill Animation: Smooth Wipe vs Step Pop */}
          <div className="space-y-1">
            <span className="text-[11px] text-neutral-400">Color Animation</span>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: "wipe", label: "Smooth Wipe", desc: "Left-to-right sweep" },
                  { id: "step", label: "Step Pop", desc: "Instant highlight" },
                ] as Array<{ id: KaraokeEffectMode; label: string; desc: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeStyle({ karaokeMode: opt.id })}
                  className={`rounded border px-2 py-1.5 text-left transition ${
                    mode === opt.id
                      ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="text-[11px] font-semibold">{opt.label}</div>
                  <div className="text-[9px] text-neutral-400">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Timing Granularity: Syllables vs Words */}
          <div className="space-y-1">
            <span className="text-[11px] text-neutral-400">Timing Unit</span>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: "syllable", label: "Syllables", desc: "PH videoke standard" },
                  { id: "word", label: "Words", desc: "Word-by-word" },
                ] as Array<{ id: KaraokeTimingUnit; label: string; desc: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeStyle({ karaokeUnit: opt.id })}
                  className={`rounded border px-2 py-1.5 text-left transition ${
                    unit === opt.id
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="text-[11px] font-semibold">{opt.label}</div>
                  <div className="text-[9px] text-neutral-400">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Sung / Highlight Color (Solid or Gradient) + Quick PH Videoke Swatches */}
          <div className="space-y-2 border-t border-[#3b3b3b] pt-2">
            <ColorFillControl
              label="Sung (Highlight) Color"
              colorMode={highlightMode}
              solidColor={highlightColor}
              gradientColors={highlightGrad}
              gradientDirection={highlightGradDir}
              defaultGradientColors={DEFAULT_LYRICS_STYLE.karaokeHighlightGradientColors}
              onChangeMode={(m) => onChangeStyle({ karaokeHighlightColorMode: m })}
              onChangeSolidColor={(hex) => onChangeStyle({ karaokeHighlightColor: hex })}
              onChangeGradientColors={(colors) =>
                onChangeStyle({ karaokeHighlightGradientColors: colors })
              }
              onChangeGradientDirection={(dir) =>
                onChangeStyle({ karaokeHighlightGradientDirection: dir })
              }
            />

            <div className="space-y-1">
              <span className="text-[10px] text-neutral-400">Quick Videoke Swatches</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {KARAOKE_COLOR_SWATCHES.map((sw) => {
                  const isActive =
                    highlightMode === "solid" &&
                    highlightColor.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() =>
                        onChangeStyle({
                          karaokeHighlightColorMode: "solid",
                          karaokeHighlightColor: sw.hex,
                        })
                      }
                      title={`${sw.label} (${sw.hex})`}
                      aria-label={`Set highlight color to ${sw.label}`}
                      className={`h-5 w-5 rounded-full border-2 transition ${
                        isActive
                          ? "scale-110 border-white ring-1 ring-[#FF6600]"
                          : "border-[#1a1a1a] hover:scale-105 hover:border-neutral-300"
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Anticipation / Lead-in Offset (0ms = disabled) */}
          <div className="space-y-1 border-t border-[#3b3b3b] pt-2">
            <SliderInput
              label="Anticipation Lead-in"
              value={leadInMs}
              min={0}
              max={300}
              step={10}
              nudgeStep={10}
              suffix="ms"
              inputWidthClass="w-13"
              onChange={(ms) => onChangeStyle({ karaokeLeadInMs: Math.round(ms) })}
            />
            <div className="text-[10px] text-neutral-500">
              {leadInMs > 0
                ? `Color starts ${leadInMs}ms early so singers can anticipate each beat.`
                : "0ms (off) — color changes right on the beat."}
            </div>
          </div>

          {/* Classic Videoke Intro / Break Countdown Dots (off by default) */}
          <div className="space-y-2 border-t border-[#3b3b3b] pt-2">
            <label
              className="flex cursor-pointer items-center justify-between gap-2"
              title="Show 3-beat countdown dots (● ● ●) before vocal entries after intros or 4s+ instrumental breaks"
            >
              <span className="text-[11px] font-medium text-neutral-300">
                Intro / Break Countdown (● ● ●)
              </span>
              <input
                type="checkbox"
                checked={countdownEnabled}
                onChange={(e) => onChangeStyle({ karaokeCountdownEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#3771C8]"
              />
            </label>

            {countdownEnabled && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-400">Countdown Dot Color</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={countdownColor}
                    onChange={(e) => onChangeStyle({ karaokeCountdownColor: e.target.value })}
                    className="h-6 w-8 shrink-0 rounded"
                  />
                  <span className="font-mono text-[11px] text-neutral-300">{countdownColor}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
