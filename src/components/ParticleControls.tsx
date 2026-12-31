import { useState } from "react";
import {
  AlertTriangle,
  Dices,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  PARTICLE_COUNT_MAX,
  PARTICLE_COUNT_MIN,
  PARTICLE_EFFECT_OPTIONS,
  PARTICLE_HEAT_WARP_MAX,
  PARTICLE_HEAT_WARP_MIN,
  PARTICLE_OPACITY_MAX,
  PARTICLE_OPACITY_MIN,
  PARTICLE_SEED_MAX,
  PARTICLE_SEED_MIN,
  PARTICLE_SIZE_MAX,
  PARTICLE_SIZE_MIN,
  PARTICLE_SPEED_MAX,
  PARTICLE_SPEED_MIN,
  PARTICLE_WIND_MAX,
  PARTICLE_WIND_MIN,
  generateRandomParticleSeed,
  type ParticleColorMode,
  type ParticleEffectType,
  type ParticlesConfig,
} from "../shared/types";
import { SliderInput } from "./SliderInput";
import { ColorHexInput } from "./ui/ColorHexInput";

interface ParticleControlsProps {
  particles: ParticlesConfig;
  hasBgImageVisible: boolean;
  isPlaying: boolean;
  previewMotionWhenPaused: boolean;
  onTogglePreviewMotion: () => void;
  onChangeParticles: (patch: Partial<ParticlesConfig>) => void;
  onSelectEffect: (effect: ParticleEffectType) => void;
  onResetEffectDefaults: () => void;
}

export function ParticleControls({
  particles,
  hasBgImageVisible,
  isPlaying,
  previewMotionWhenPaused,
  onTogglePreviewMotion,
  onChangeParticles,
  onSelectEffect,
  onResetEffectDefaults,
}: ParticleControlsProps) {
  const [seedDraft, setSeedDraft] = useState<string | null>(null);

  const commitSeed = (raw: string) => {
    setSeedDraft(null);
    const cleaned = raw.replace(/[^0-9]/g, "");
    if (!cleaned) return;
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(PARTICLE_SEED_MIN, Math.min(PARTICLE_SEED_MAX, parsed));
    if (clamped !== particles.seed) {
      onChangeParticles({ seed: clamped });
    }
  };

  const handleRandomizeSeed = () => {
    setSeedDraft(null);
    onChangeParticles({ seed: generateRandomParticleSeed() });
  };

  const activeEffectMeta =
    PARTICLE_EFFECT_OPTIONS.find((opt) => opt.id === particles.effect) ?? PARTICLE_EFFECT_OPTIONS[0];

  return (
    <section className="rounded-lg border border-[#434343] bg-[#282828] p-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FF6600]" />
          <span className="truncate">Particles</span>
          {particles.enabled && (
            <span className="truncate rounded bg-[#1b1b1b] px-1.5 py-0.5 text-[10px] font-medium normal-case text-neutral-300">
              {activeEffectMeta.shortLabel}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {particles.enabled && !isPlaying && (
            <button
              type="button"
              onClick={onTogglePreviewMotion}
              className={`rounded border p-1 transition ${
                previewMotionWhenPaused
                  ? "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-200 hover:bg-[#FF6600]/30"
                  : "border-[#434343] bg-[#1e1e1e] text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
              }`}
              title={
                previewMotionWhenPaused
                  ? "Stop live particle motion preview"
                  : "Preview particle motion while paused"
              }
              aria-label={
                previewMotionWhenPaused
                  ? "Stop live particle motion preview"
                  : "Preview particle motion while paused"
              }
            >
              {previewMotionWhenPaused ? (
                <Pause className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeParticles({ enabled: !particles.enabled })}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition ${
              particles.enabled
                ? "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-200 hover:bg-[#00AA00]/30"
                : "border-[#434343] bg-[#1e1e1e] text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
            }`}
            title={
              particles.enabled
                ? "Hide midground particles (Preview & Export)"
                : "Enable midground particle layer"
            }
          >
            {particles.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            <span>{particles.enabled ? "On" : "Off"}</span>
          </button>
        </div>
      </div>

      {!particles.enabled ? (
        <p className="mt-1.5 text-[11px] leading-snug text-neutral-500">
          Add seeded midground particles (fireflies, embers, rain, snow, super heat, leaves, bubbles, fireworks, fog &amp; more).
        </p>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          {/* Effect Preset Grid (2x6) */}
          <div className="grid grid-cols-2 gap-1">
            {PARTICLE_EFFECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectEffect(opt.id)}
                title={opt.description}
                className={`truncate rounded border px-2 py-1 text-[11px] font-medium transition ${
                  particles.effect === opt.id
                    ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                    : "border-[#434343] bg-[#1c1c1c] text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Seed & Randomization Box */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Seed &amp; Randomization
              </span>
              <button
                type="button"
                onClick={onResetEffectDefaults}
                className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                title="Reset sliders to defaults for this particle preset"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <label className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="shrink-0 text-[11px] text-neutral-400">Seed</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={seedDraft ?? String(particles.seed)}
                  onChange={(e) => setSeedDraft(e.target.value)}
                  onBlur={(e) => commitSeed(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      commitSeed((e.target as HTMLInputElement).value);
                      (e.target as HTMLInputElement).blur();
                    } else if (e.key === "Escape") {
                      setSeedDraft(null);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="Particle randomization seed"
                  title="Same seed reproduces the exact same particle pattern across preview and export"
                  className="min-w-0 flex-1 rounded border border-[#434343] bg-[#161616] px-2 py-1 font-mono text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={handleRandomizeSeed}
                className="flex shrink-0 items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-[#FF6600] hover:text-white"
                title="Generate a new random seed"
              >
                <Dices className="h-3.5 w-3.5 text-[#FF6600]" />
                <span>Roll</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Density"
                value={particles.count}
                min={PARTICLE_COUNT_MIN}
                max={PARTICLE_COUNT_MAX}
                step={5}
                inputWidthClass="w-11"
                onChange={(count) => onChangeParticles({ count: Math.round(count) })}
              />
              <SliderInput
                label="Speed"
                value={particles.speed}
                min={PARTICLE_SPEED_MIN}
                max={PARTICLE_SPEED_MAX}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(speed) => onChangeParticles({ speed })}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Size"
                value={particles.size}
                min={PARTICLE_SIZE_MIN}
                max={PARTICLE_SIZE_MAX}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(size) => onChangeParticles({ size })}
              />
              <SliderInput
                label="Size Spread"
                value={particles.sizeVariance}
                min={0}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(sizeVariance) => onChangeParticles({ sizeVariance })}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Wind"
                value={particles.wind}
                min={PARTICLE_WIND_MIN}
                max={PARTICLE_WIND_MAX}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(wind) => onChangeParticles({ wind })}
              />
              <SliderInput
                label="Turbulence"
                value={particles.turbulence}
                min={0}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(turbulence) => onChangeParticles({ turbulence })}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Randomness"
                value={particles.randomness}
                min={0}
                max={1}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(randomness) => onChangeParticles({ randomness })}
              />
              <SliderInput
                label="Opacity"
                value={particles.opacity}
                min={PARTICLE_OPACITY_MIN}
                max={PARTICLE_OPACITY_MAX}
                step={0.05}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(opacity) => onChangeParticles({ opacity })}
              />
            </div>

            <SliderInput
              label="Audio Reactivity"
              value={particles.audioReactivity}
              min={0}
              max={1}
              step={0.05}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-12"
              onChange={(audioReactivity) => onChangeParticles({ audioReactivity })}
            />
          </div>

          {/* Color Mode */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Color
              </span>
              <div className="flex overflow-hidden rounded border border-[#434343] text-[10px]">
                {(
                  [
                    { id: "preset", label: "Preset" },
                    { id: "solid", label: "Solid" },
                    { id: "dual", label: "Dual" },
                  ] as Array<{ id: ParticleColorMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChangeParticles({ colorMode: mode.id })}
                    className={`px-2 py-0.5 ${
                      particles.colorMode === mode.id
                        ? "bg-[#3771C8] font-medium text-white"
                        : "bg-[#161616] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {particles.colorMode === "solid" && (
              <ColorHexInput
                value={particles.color}
                fallback="#ffffff"
                onChange={(color) => onChangeParticles({ color })}
                title="Primary particle color"
              />
            )}

            {particles.colorMode === "dual" && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] text-neutral-400">Color A</span>
                  <ColorHexInput
                    value={particles.color}
                    fallback="#ffffff"
                    onChange={(color) => onChangeParticles({ color })}
                    title="Primary particle color"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-neutral-400">Color B</span>
                  <ColorHexInput
                    value={particles.secondaryColor}
                    fallback="#ff6600"
                    onChange={(secondaryColor) => onChangeParticles({ secondaryColor })}
                    title="Secondary particle color"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Super Heat Optional Background Heat Warp */}
          {particles.effect === "super-heat" && (
            <div className="space-y-2 rounded border border-[#FF6600]/40 bg-[#FF6600]/10 p-2">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-amber-100">
                  Warp Background (Heat Haze)
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(particles.bgHeatWarp)}
                  onChange={(e) => onChangeParticles({ bgHeatWarp: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#FF6600]"
                />
              </label>

              <div className="flex items-start gap-1.5 text-[10px] leading-snug text-amber-200/90">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#FF6600]" />
                <span>
                  Off by default. Warps the background image behind particles with rising heat waves — noticeably slower during MP4 export.
                </span>
              </div>

              {particles.bgHeatWarp && !hasBgImageVisible && (
                <div className="text-[10px] text-neutral-300">
                  Switch Background to Image mode to see heat-haze distortion.
                </div>
              )}

              {particles.bgHeatWarp && (
                <SliderInput
                  label="Warp Strength"
                  value={particles.bgHeatWarpStrength}
                  min={PARTICLE_HEAT_WARP_MIN}
                  max={PARTICLE_HEAT_WARP_MAX}
                  step={0.05}
                  displayScale={100}
                  suffix="%"
                  inputWidthClass="w-12"
                  onChange={(bgHeatWarpStrength) => onChangeParticles({ bgHeatWarpStrength })}
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
