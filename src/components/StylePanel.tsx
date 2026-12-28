import {
  Activity,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  FONT_OPTIONS,
  MAX_GRADIENT_COLORS,
  type DisplayMode,
  type GradientDirection,
  type LyricsStyleConfig,
  type TextAlign,
  type TransitionEffect,
  type VisualizerConfig,
  type VisualizerStyle,
} from "../shared/types";

interface StylePanelProps {
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  onChangeStyle: (patch: Partial<LyricsStyleConfig>) => void;
  onChangeVisualizer: (patch: Partial<VisualizerConfig>) => void;
}

const GRADIENT_PRESETS: Array<{ label: string; colors: string[] }> = [
  { label: "Brand", colors: ["#3771c8", "#00aa00", "#ff6600"] },
  { label: "Sunset", colors: ["#ff512f", "#f09819", "#ff0080"] },
  { label: "Neon", colors: ["#00f5d4", "#00bbf9", "#9b5de5", "#f15bb5"] },
  {
    label: "Rainbow",
    colors: ["#ff0000", "#ff7f00", "#ffff00", "#00cc00", "#0099ff", "#6633ff", "#cc33ff"],
  },
];

interface ColorFillControlProps {
  label: string;
  colorMode: "solid" | "gradient";
  solidColor: string;
  gradientColors: string[];
  gradientDirection: GradientDirection;
  defaultGradientColors: string[];
  onChangeMode: (mode: "solid" | "gradient") => void;
  onChangeSolidColor: (hex: string) => void;
  onChangeGradientColors: (colors: string[]) => void;
  onChangeGradientDirection: (dir: GradientDirection) => void;
}

function ColorFillControl({
  label,
  colorMode,
  solidColor,
  gradientColors,
  gradientDirection,
  defaultGradientColors,
  onChangeMode,
  onChangeSolidColor,
  onChangeGradientColors,
  onChangeGradientDirection,
}: ColorFillControlProps) {
  const gradColors =
    gradientColors.length >= 2 ? gradientColors : defaultGradientColors;

  const updateStop = (index: number, hex: string) => {
    const next = [...gradColors];
    next[index] = hex;
    onChangeGradientColors(next);
  };

  const addStop = () => {
    if (gradColors.length >= MAX_GRADIENT_COLORS) return;
    const last = gradColors[gradColors.length - 1] || "#ff6600";
    onChangeGradientColors([...gradColors, last]);
  };

  const removeStop = (index: number) => {
    if (gradColors.length <= 2) return;
    onChangeGradientColors(gradColors.filter((_, i) => i !== index));
  };

  const previewGradientCss =
    gradientDirection === "vertical"
      ? `linear-gradient(to bottom, ${gradColors.join(", ")})`
      : `linear-gradient(to right, ${gradColors.join(", ")})`;

  return (
    <div className="space-y-2 rounded border border-[#3b3b3b] bg-[#1d1d1d] p-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-neutral-400">{label}</span>
        <div className="flex overflow-hidden rounded border border-[#434343] text-[10px]">
          <button
            type="button"
            onClick={() => onChangeMode("solid")}
            className={`px-2 py-0.5 ${
              colorMode === "solid"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#181818] text-neutral-400"
            }`}
          >
            Solid
          </button>
          <button
            type="button"
            onClick={() => onChangeMode("gradient")}
            className={`px-2 py-0.5 ${
              colorMode === "gradient"
                ? "bg-[#3771C8] font-medium text-white"
                : "bg-[#181818] text-neutral-400"
            }`}
          >
            Gradient (2–8)
          </button>
        </div>
      </div>

      {colorMode === "solid" ? (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={solidColor}
            onChange={(e) => onChangeSolidColor(e.target.value)}
            className="h-7 w-10 rounded"
          />
          <span className="font-mono text-[11px] text-neutral-300">{solidColor}</span>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className="h-3 w-full rounded border border-[#434343]"
            style={{ background: previewGradientCss }}
          />

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <div className="flex overflow-hidden rounded border border-[#434343]">
              <button
                type="button"
                onClick={() => onChangeGradientDirection("horizontal")}
                className={`px-2 py-0.5 ${
                  gradientDirection === "horizontal"
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#161616] text-neutral-400"
                }`}
              >
                Horiz
              </button>
              <button
                type="button"
                onClick={() => onChangeGradientDirection("vertical")}
                className={`px-2 py-0.5 ${
                  gradientDirection === "vertical"
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#161616] text-neutral-400"
                }`}
              >
                Vert
              </button>
            </div>

            <button
              type="button"
              disabled={gradColors.length >= MAX_GRADIENT_COLORS}
              onClick={addStop}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2 py-0.5 text-neutral-200 hover:border-[#3771C8] disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Stop ({gradColors.length}/{MAX_GRADIENT_COLORS})
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {gradColors.map((hex, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded border border-[#434343] bg-[#161616] p-1"
              >
                <input
                  type="color"
                  value={hex}
                  onChange={(e) => updateStop(idx, e.target.value)}
                  className="h-5 w-7 rounded"
                  title={`Gradient stop #${idx + 1}`}
                />
                {gradColors.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeStop(idx)}
                    className="p-0.5 text-neutral-500 hover:text-red-400"
                    title="Remove stop"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {GRADIENT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChangeGradientColors(preset.colors)}
                className="rounded border border-[#434343] bg-[#161616] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface PositionControlsProps {
  x: number;
  y: number;
  presets: Array<{ label: string; x: number; y: number }>;
  onChange: (pos: { x?: number; y?: number }) => void;
}

function PositionControls({ x, y, presets, onChange }: PositionControlsProps) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1 text-[10px]">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange({ x: preset.x, y: preset.y })}
            className="rounded border border-[#434343] bg-[#1c1c1c] py-1 text-neutral-300 hover:border-[#FF6600] hover:text-white"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Horizontal (X)</span>
            <span className="font-mono text-neutral-200">{Math.round(x * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={x}
            onChange={(e) => onChange({ x: Number.parseFloat(e.target.value) })}
            className="w-full"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Vertical (Y)</span>
            <span className="font-mono text-neutral-200">{Math.round(y * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={y}
            onChange={(e) => onChange({ y: Number.parseFloat(e.target.value) })}
            className="w-full"
          />
        </label>
      </div>
    </div>
  );
}

export function StylePanel({
  style,
  visualizer,
  onChangeStyle,
  onChangeVisualizer,
}: StylePanelProps) {
  const showInactiveControls = style.displayMode !== "single";

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto pr-1 text-xs">
      {/* 1. Lyrics Visibility Mode */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Lyrics Visibility
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: "single", label: "Current", desc: "Active only" },
              { id: "current-next", label: "Curr + Next", desc: "2 lines" },
              { id: "three-line", label: "Prev + Curr + Next", desc: "3 lines" },
            ] as Array<{ id: DisplayMode; label: string; desc: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeStyle({ displayMode: mode.id })}
              className={`rounded-md border px-2 py-2 text-left transition ${
                style.displayMode === mode.id
                  ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="truncate text-[11px] font-semibold">{mode.label}</div>
              <div className="text-[10px] text-neutral-400">{mode.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* 2. Transition Effect */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Transition Effect
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: "scroll", label: "Scroll Up" },
              { id: "fade", label: "Fade" },
              { id: "none", label: "None" },
            ] as Array<{ id: TransitionEffect; label: string }>
          ).map((eff) => (
            <button
              key={eff.id}
              type="button"
              onClick={() => onChangeStyle({ transitionEffect: eff.id })}
              className={`rounded border py-1.5 text-[11px] font-medium transition ${
                style.transitionEffect === eff.id
                  ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                  : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:text-white"
              }`}
            >
              {eff.label}
            </button>
          ))}
        </div>

        {style.transitionEffect !== "none" && (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-neutral-400">
              <span>Transition Speed</span>
              <span className="font-mono text-neutral-200">{style.transitionMs}ms</span>
            </div>
            <input
              type="range"
              min={100}
              max={600}
              step={20}
              value={style.transitionMs}
              onChange={(e) => {
                const ms = Number.parseInt(e.target.value, 10);
                onChangeStyle({ transitionMs: ms, fadeMs: ms });
              }}
              className="w-full"
            />
          </label>
        )}

        {showInactiveControls && (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-neutral-400">
              <span>Prev / Next Opacity</span>
              <span className="font-mono text-neutral-200">
                {Math.round(style.inactiveOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={0.75}
              step={0.05}
              value={style.inactiveOpacity}
              onChange={(e) =>
                onChangeStyle({ inactiveOpacity: Number.parseFloat(e.target.value) })
              }
              className="w-full"
            />
          </label>
        )}
      </section>

      {/* 3. Typography */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Typography
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] text-neutral-400">Font Family</span>
          <select
            value={style.fontFamily}
            onChange={(e) => onChangeStyle({ fontFamily: e.target.value })}
            className="w-full rounded border border-[#434343] bg-[#1a1a1a] px-2 py-1.5 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
          >
            {FONT_OPTIONS.map((font) => (
              <option key={font} value={font} style={{ fontFamily: font }}>
                {font}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Font Size</span>
            <span className="font-mono text-neutral-200">{style.fontSizePx}px</span>
          </div>
          <input
            type="range"
            min={28}
            max={96}
            step={2}
            value={style.fontSizePx}
            onChange={(e) => onChangeStyle({ fontSizePx: Number.parseInt(e.target.value, 10) })}
            className="w-full"
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onChangeStyle({ bold: !style.bold })}
            className={`flex items-center gap-1.5 rounded border px-3 py-1.5 font-medium ${
              style.bold
                ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                : "border-[#434343] bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
            Bold
          </button>

          <div className="flex overflow-hidden rounded border border-[#434343]">
            {(
              [
                { id: "left", icon: AlignLeft },
                { id: "center", icon: AlignCenter },
                { id: "right", icon: AlignRight },
              ] as Array<{ id: TextAlign; icon: typeof AlignLeft }>
            ).map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeStyle({ align: id })}
                className={`p-1.5 ${
                  style.align === id
                    ? "bg-[#3771C8] text-white"
                    : "bg-[#1c1c1c] text-neutral-400 hover:text-neutral-200"
                }`}
                title={`Align ${id}`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Max Text Width</span>
            <span className="font-mono text-neutral-200">{Math.round(style.maxWidthPct * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.4}
            max={0.94}
            step={0.02}
            value={style.maxWidthPct}
            onChange={(e) => onChangeStyle({ maxWidthPct: Number.parseFloat(e.target.value) })}
            className="w-full"
          />
        </label>
      </section>

      {/* 4. Lyrics Color, Stroke & Shadow */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Lyrics Color, Stroke &amp; Shadow
        </div>

        <ColorFillControl
          label="Text Color"
          colorMode={style.textColorMode || "solid"}
          solidColor={style.textColor}
          gradientColors={style.textGradientColors || DEFAULT_LYRICS_STYLE.textGradientColors}
          gradientDirection={style.textGradientDirection || "horizontal"}
          defaultGradientColors={DEFAULT_LYRICS_STYLE.textGradientColors}
          onChangeMode={(mode) => onChangeStyle({ textColorMode: mode })}
          onChangeSolidColor={(hex) => onChangeStyle({ textColor: hex })}
          onChangeGradientColors={(colors) => onChangeStyle({ textGradientColors: colors })}
          onChangeGradientDirection={(dir) => onChangeStyle({ textGradientDirection: dir })}
        />

        {style.textColorMode === "gradient" && showInactiveControls && (
          <div className="text-[10px] text-neutral-400">
            Gradient applies to the active line; Prev/Next lines stay dimmed solid for readability.
          </div>
        )}

        {/* Stroke */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Stroke Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={style.outlineColor}
                onChange={(e) => onChangeStyle({ outlineColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">{style.outlineColor}</span>
            </div>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Shadow Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={style.shadowColor || "#000000"}
                onChange={(e) => onChangeStyle({ shadowColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">
                {style.shadowColor || "#000000"}
              </span>
            </div>
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Stroke Width</span>
            <span className="font-mono text-neutral-200">{style.outlineWidth}</span>
          </div>
          <input
            type="range"
            min={0}
            max={8}
            step={0.5}
            value={style.outlineWidth}
            onChange={(e) => onChangeStyle({ outlineWidth: Number.parseFloat(e.target.value) })}
            className="w-full"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Drop Shadow</span>
            <span className="font-mono text-neutral-200">
              {style.shadowDepth === 0 ? "Off" : style.shadowDepth}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={8}
            step={0.5}
            value={style.shadowDepth}
            onChange={(e) => onChangeStyle({ shadowDepth: Number.parseFloat(e.target.value) })}
            className="w-full"
          />
        </label>

        {/* Optional background box */}
        <div className="border-t border-[#3b3b3b] pt-2.5">
          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-[11px] font-medium text-neutral-300">Background Box</span>
            <input
              type="checkbox"
              checked={style.boxEnabled}
              onChange={(e) => onChangeStyle({ boxEnabled: e.target.checked })}
              className="h-4 w-4 accent-[#3771C8]"
            />
          </label>

          {style.boxEnabled && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={style.boxColor}
                  onChange={(e) => onChangeStyle({ boxColor: e.target.value })}
                  className="h-7 w-9 rounded"
                />
                <span className="font-mono text-[11px] text-neutral-300">{style.boxColor}</span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Box Opacity</span>
                  <span className="font-mono text-neutral-200">
                    {Math.round(style.boxOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={style.boxOpacity}
                  onChange={(e) =>
                    onChangeStyle({ boxOpacity: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>
            </div>
          )}
        </div>
      </section>

      {/* 5. Lyrics Position */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Lyrics Position
        </div>

        <PositionControls
          x={style.x}
          y={style.y}
          presets={[
            { label: "Top", x: 0.5, y: 0.18 },
            { label: "Center", x: 0.5, y: 0.5 },
            { label: "Bottom", x: 0.5, y: 0.8 },
          ]}
          onChange={(pos) => onChangeStyle(pos)}
        />
      </section>

      {/* 6. Audio Visualizer */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-300">
            <Activity className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Audio Visualizer</span>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
            <span className={visualizer.enabled ? "text-[#00AA00]" : "text-neutral-500"}>
              {visualizer.enabled ? "On" : "Off"}
            </span>
            <input
              type="checkbox"
              checked={visualizer.enabled}
              onChange={(e) => onChangeVisualizer({ enabled: e.target.checked })}
              className="h-4 w-4 accent-[#00AA00]"
            />
          </label>
        </div>

        {visualizer.enabled && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: "bars", label: "Bars" },
                  { id: "wave", label: "Wave" },
                  { id: "line", label: "Line" },
                ] as Array<{ id: VisualizerStyle; label: string }>
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onChangeVisualizer({ style: v.id })}
                  className={`rounded border py-1 text-[11px] font-medium ${
                    visualizer.style === v.id
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#1c1c1c] text-neutral-300 hover:text-white"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <ColorFillControl
              label="Wave Colors"
              colorMode={visualizer.colorMode || "gradient"}
              solidColor={visualizer.color}
              gradientColors={visualizer.gradientColors}
              gradientDirection={visualizer.gradientDirection}
              defaultGradientColors={DEFAULT_VISUALIZER_CONFIG.gradientColors}
              onChangeMode={(mode) => onChangeVisualizer({ colorMode: mode })}
              onChangeSolidColor={(hex) => onChangeVisualizer({ color: hex })}
              onChangeGradientColors={(colors) => onChangeVisualizer({ gradientColors: colors })}
              onChangeGradientDirection={(dir) => onChangeVisualizer({ gradientDirection: dir })}
            />

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Width</span>
                  <span className="font-mono text-neutral-200">
                    {Math.round(visualizer.widthPct * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.01}
                  value={visualizer.widthPct}
                  onChange={(e) =>
                    onChangeVisualizer({ widthPct: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Height</span>
                  <span className="font-mono text-neutral-200">
                    {Math.round(visualizer.heightPct * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.35}
                  step={0.01}
                  value={visualizer.heightPct}
                  onChange={(e) =>
                    onChangeVisualizer({ heightPct: Number.parseFloat(e.target.value) })
                  }
                  className="w-full"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-neutral-400">
                <span>Opacity</span>
                <span className="font-mono text-neutral-200">
                  {Math.round(visualizer.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={visualizer.opacity}
                onChange={(e) =>
                  onChangeVisualizer({ opacity: Number.parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </label>

            <PositionControls
              x={visualizer.x}
              y={visualizer.y}
              presets={[
                { label: "Top", x: 0.5, y: 0.14 },
                { label: "Center", x: 0.5, y: 0.5 },
                { label: "Bottom", x: 0.5, y: 0.88 },
              ]}
              onChange={(pos) => onChangeVisualizer(pos)}
            />
          </div>
        )}
      </section>

      {/* Reset */}
      <button
        type="button"
        onClick={() => {
          onChangeStyle(DEFAULT_LYRICS_STYLE);
          onChangeVisualizer(DEFAULT_VISUALIZER_CONFIG);
        }}
        className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-2 text-[11px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
      >
        <RotateCcw className="h-3 w-3" />
        Reset Style &amp; Visualizer
      </button>
    </div>
  );
}
