import { useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Dices,
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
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
  type ParticleColorMode,
  type ParticleEffectType,
  type ParticleGradientDirection,
  type ParticlesConfig,
} from "../shared/types";
import { buildLinearGradientCss } from "../shared/colorUtils";
import { SliderInput } from "./SliderInput";
import { ColorHexInput } from "./ui/ColorHexInput";

const PARTICLE_GRADIENT_PRESETS: ReadonlyArray<{ label: string; colors: string[] }> = [
  { label: "Brand", colors: ["#3771c8", "#00aa00", "#ff6600"] },
  { label: "Sunset", colors: ["#ff512f", "#f09819", "#ff0080"] },
  { label: "Neon", colors: ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"] },
  { label: "Pastel", colors: ["#ffb7c5", "#fde68a", "#a8e6ff", "#d8b4fe"] },
  {
    label: "Rainbow",
    colors: ["#ff0000", "#ff7f00", "#ffff00", "#00cc00", "#0099ff", "#6633ff", "#cc33ff"],
  },
];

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

  const updateGradStop = (idx: number, hex: string) => {
    const next = [...gradColors];
    next[idx] = hex;
    onChangeParticles({ gradientColors: next, secondaryColor: next[1] ?? particles.secondaryColor });
  };

  const addGradStop = () => {
    if (gradColors.length >= MAX_PARTICLE_GRADIENT_COLORS) return;
    const last = gradColors[gradColors.length - 1] || "#ff6600";
    onChangeParticles({ gradientColors: [...gradColors, last] });
  };

  const removeGradStop = (idx: number) => {
    if (gradColors.length <= 2) return;
    const next = gradColors.filter((_, i) => i !== idx);
    onChangeParticles({ gradientColors: next, secondaryColor: next[1] ?? particles.secondaryColor });
  };

  const previewGradientCss = buildLinearGradientCss(
    gradColors,
    particles.gradientDirection === "vertical" ? "vertical" : "horizontal"
  );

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
          Add seeded midground particles ({PARTICLE_EFFECT_OPTIONS.length} presets: fireflies, hearts, petals, notes, fireworks, lightning, warp &amp; more).
        </p>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          {/* Categorized Effect Selector + Quick Cycle */}
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleStepEffect(-1)}
                className="rounded border border-[#434343] bg-[#1c1c1c] p-1 text-neutral-300 transition hover:border-[#3771C8] hover:text-white"
                title="Previous particle effect"
                aria-label="Previous particle effect"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <select
                value={particles.effect}
                onChange={(e) => onSelectEffect(e.target.value as ParticleEffectType)}
                aria-label="Particle Effect Preset"
                className="min-w-0 flex-1 rounded border border-[#434343] bg-[#161616] px-2 py-1 text-xs font-medium text-neutral-100 focus:border-[#3771C8] focus:outline-none"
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
                className="rounded border border-[#434343] bg-[#1c1c1c] p-1 text-neutral-300 transition hover:border-[#3771C8] hover:text-white"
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

          {/* Color Mode: Preset | Solid | Multi-Stop Gradient */}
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
                    { id: "gradient", label: "Gradient" },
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

            {particles.colorMode === "gradient" && (
              <div className="space-y-2">
                <div
                  className="h-2.5 w-full rounded border border-[#434343]"
                  style={{ background: previewGradientCss }}
                />

                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <div className="flex overflow-hidden rounded border border-[#434343]">
                    {(
                      [
                        { id: "vertical", label: "Vert" },
                        { id: "horizontal", label: "Horiz" },
                        { id: "per-particle", label: "Per-Item" },
                      ] as Array<{ id: ParticleGradientDirection; label: string }>
                    ).map((dir) => (
                      <button
                        key={dir.id}
                        type="button"
                        onClick={() => onChangeParticles({ gradientDirection: dir.id })}
                        title={
                          dir.id === "vertical"
                            ? "Map gradient top-to-bottom across the stage"
                            : dir.id === "horizontal"
                              ? "Map gradient left-to-right across the stage"
                              : "Assign each particle a seeded color along the gradient"
                        }
                        className={`px-1.5 py-0.5 ${
                          particles.gradientDirection === dir.id
                            ? "bg-[#3771C8] text-white"
                            : "bg-[#161616] text-neutral-400 hover:text-neutral-200"
                        }`}
                      >
                        {dir.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={gradColors.length >= MAX_PARTICLE_GRADIENT_COLORS}
                    onClick={addGradStop}
                    className="flex items-center gap-0.5 rounded border border-[#434343] bg-[#2a2a2a] px-1.5 py-0.5 text-neutral-200 hover:border-[#3771C8] disabled:opacity-40"
                    title="Add gradient color stop"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    <span>
                      {gradColors.length}/{MAX_PARTICLE_GRADIENT_COLORS}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {gradColors.map((hex, idx) => (
                    <div
                      key={`pstop-${idx}-${gradColors.length}`}
                      className="flex items-center justify-between rounded border border-[#434343] bg-[#161616] p-0.5"
                    >
                      <input
                        type="color"
                        value={hex}
                        onChange={(e) => updateGradStop(idx, e.target.value)}
                        className="h-5 w-7 rounded"
                        title={`Gradient stop #${idx + 1}`}
                      />
                      {gradColors.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeGradStop(idx)}
                          className="p-0.5 text-neutral-500 hover:text-red-400"
                          title="Remove gradient stop"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1">
                  {PARTICLE_GRADIENT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        onChangeParticles({
                          gradientColors: [...preset.colors],
                          secondaryColor: preset.colors[1],
                        })
                      }
                      className="rounded border border-[#434343] bg-[#161616] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
                    >
                      {preset.label}
                    </button>
                  ))}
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
