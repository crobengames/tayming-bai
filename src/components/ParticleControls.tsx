import { useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Dices,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  MAX_PARTICLE_GRADIENT_COLORS,
  PARTICLE_CATEGORY_LABELS,
  PARTICLE_COUNT_MAX,
  PARTICLE_COUNT_MIN,
  PARTICLE_EFFECT_OPTIONS,
  PARTICLE_HEAT_WARP_MAX,
  PARTICLE_HEAT_WARP_MIN,
  PARTICLE_OPACITY_MAX,
  PARTICLE_OPACITY_MIN,
  PARTICLE_PRESET_DEFAULTS,
  PARTICLE_SEED_MAX,
  PARTICLE_SEED_MIN,
  PARTICLE_SIZE_MAX,
  PARTICLE_SIZE_MIN,
  PARTICLE_SPEED_MAX,
  PARTICLE_SPEED_MIN,
  PARTICLE_WIND_MAX,
  PARTICLE_WIND_MIN,
  generateRandomParticleSeed,
  type ParticleEffectType,
  type ParticlesConfig,
} from "../shared/types";
import { SliderInput } from "./SliderInput";
import { ColorFillControl } from "./ui/ColorFillControl";
import { EmptyLayerCard, InspectorSection } from "./ui/InspectorSection";

const EXTRA_PARTICLE_GRADIENT_PRESETS = [
  { label: "Pastel", colors: ["#ffb7c5", "#fde68a", "#a8e6ff", "#d8b4fe"] },
] as const;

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

  if (!particles.enabled) {
    return (
      <EmptyLayerCard
        icon={<Sparkles className="h-4 w-4 text-[#FF6600]" />}
        title="Particles Layer is Off"
        description={`Add deterministic midground particles (${PARTICLE_EFFECT_OPTIONS.length} presets: fireflies, hearts, petals, notes, fireworks, lightning, warp & more).`}
        actionLabel="Enable Particles"
        accent="orange"
        onEnable={() => onChangeParticles({ enabled: true })}
      />
    );
  }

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

  const activeIdx = Math.max(
    0,
    PARTICLE_EFFECT_OPTIONS.findIndex((opt) => opt.id === particles.effect)
  );
  const activeEffectMeta = PARTICLE_EFFECT_OPTIONS[activeIdx] ?? PARTICLE_EFFECT_OPTIONS[0];

  const handleStepEffect = (delta: -1 | 1) => {
    const nextIdx =
      (activeIdx + delta + PARTICLE_EFFECT_OPTIONS.length) % PARTICLE_EFFECT_OPTIONS.length;
    onSelectEffect(PARTICLE_EFFECT_OPTIONS[nextIdx].id);
  };

  const effectDefaultGrad = PARTICLE_PRESET_DEFAULTS[particles.effect].gradientColors;
  const gradColors =
    particles.gradientColors && particles.gradientColors.length >= 2
      ? particles.gradientColors
      : effectDefaultGrad;

  const colorBadge =
    particles.colorMode === "preset"
      ? "Preset"
      : particles.colorMode === "solid"
        ? particles.color
        : `Gradient · ${gradColors.length}`;

  return (
    <div className="text-xs">
      {/* 1. Effect & Core Look (Essential — open by default) */}
      <InspectorSection
        title="Effect & Look"
        defaultOpen
        badge={activeEffectMeta.shortLabel}
        headerAction={
          !isPlaying ? (
            <button
              type="button"
              onClick={onTogglePreviewMotion}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                previewMotionWhenPaused
                  ? "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-200 hover:bg-[#FF6600]/30"
                  : "border-[#363636] bg-[#1a1a1a] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
              }`}
              title={
                previewMotionWhenPaused
                  ? "Stop live particle motion preview"
                  : "Preview particle motion while paused"
              }
            >
              {previewMotionWhenPaused ? (
                <Pause className="h-2.5 w-2.5" />
              ) : (
                <Play className="h-2.5 w-2.5" />
              )}
              <span>{previewMotionWhenPaused ? "Live" : "Preview"}</span>
            </button>
          ) : undefined
        }
      >
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleStepEffect(-1)}
              className="rounded border border-[#363636] bg-[#1a1a1a] p-1 text-neutral-300 transition hover:border-[#3771C8] hover:text-white"
              title="Previous particle effect"
              aria-label="Previous particle effect"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <select
              value={particles.effect}
              onChange={(e) => onSelectEffect(e.target.value as ParticleEffectType)}
              aria-label="Particle Effect Preset"
              className="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-2 py-1 text-xs font-medium text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            >
              {PARTICLE_CATEGORY_LABELS.map((cat) => (
                <optgroup key={cat.id} label={cat.label}>
                  {PARTICLE_EFFECT_OPTIONS.filter((opt) => opt.category === cat.id).map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleStepEffect(1)}
              className="rounded border border-[#363636] bg-[#1a1a1a] p-1 text-neutral-300 transition hover:border-[#3771C8] hover:text-white"
              title="Next particle effect"
              aria-label="Next particle effect"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[10px] leading-snug text-neutral-400">
            {activeEffectMeta.description}
          </p>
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
      </InspectorSection>

      {/* 2. Physics & Seed (Collapsed with live badge) */}
      <InspectorSection title="Physics & Seed" badge={`#${particles.seed}`}>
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
              className="min-w-0 flex-1 rounded border border-[#363636] bg-[#141414] px-2 py-1 font-mono text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={handleRandomizeSeed}
            className="flex shrink-0 items-center gap-1 rounded border border-[#363636] bg-[#242424] px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-[#FF6600] hover:text-white"
            title="Generate a new random seed"
          >
            <Dices className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Roll</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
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
      </InspectorSection>

      {/* 3. Color (Reuses generalized ColorFillControl!) */}
      <InspectorSection title="Color" badge={colorBadge}>
        <ColorFillControl
          label="Particle Color"
          colorMode={particles.colorMode}
          solidColor={particles.color}
          gradientColors={gradColors}
          gradientDirection={particles.gradientDirection}
          defaultGradientColors={effectDefaultGrad}
          maxStops={MAX_PARTICLE_GRADIENT_COLORS}
          allowPresetMode
          allowPerItemDirection
          extraPresets={EXTRA_PARTICLE_GRADIENT_PRESETS}
          onChangeMode={(colorMode) => onChangeParticles({ colorMode })}
          onChangeSolidColor={(color) => onChangeParticles({ color })}
          onChangeGradientColors={(next) =>
            onChangeParticles({
              gradientColors: next,
              secondaryColor: next[1] ?? particles.secondaryColor,
            })
          }
          onChangeGradientDirection={(gradientDirection) =>
            onChangeParticles({ gradientDirection })
          }
        />
      </InspectorSection>

      {/* 4. Super Heat Optional Background Heat Warp */}
      {particles.effect === "super-heat" && (
        <InspectorSection
          title="Heat Haze Warp"
          badge={
            particles.bgHeatWarp
              ? `On · ${Math.round(particles.bgHeatWarpStrength * 100)}%`
              : "Off"
          }
        >
          <div className="space-y-2 rounded-md border border-[#FF6600]/40 bg-[#FF6600]/10 p-2.5">
            <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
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
                Off by default. Warps the background image behind particles with rising heat waves —
                noticeably slower during MP4 export.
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
        </InspectorSection>
      )}

      {/* Scoped Reset */}
      <div className="pt-3">
        <button
          type="button"
          onClick={onResetEffectDefaults}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#363636] bg-[#1a1a1a] py-2 text-[11px] text-neutral-300 transition hover:border-[#FF6600] hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Reset Particle Preset
        </button>
      </div>
    </div>
  );
}
