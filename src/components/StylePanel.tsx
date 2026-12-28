import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  RotateCcw,
} from "lucide-react";
import {
  DEFAULT_LYRICS_STYLE,
  FONT_OPTIONS,
  type DisplayMode,
  type LyricsStyleConfig,
  type TextAlign,
} from "../shared/types";

interface StylePanelProps {
  style: LyricsStyleConfig;
  onChangeStyle: (patch: Partial<LyricsStyleConfig>) => void;
}

export function StylePanel({ style, onChangeStyle }: StylePanelProps) {
  return (
    <div className="space-y-4 overflow-y-auto pr-1 text-xs">
      {/* Display Mode */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Display Mode
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: "single", label: "Single Line", desc: "Classic subtitle" },
              { id: "three-line", label: "3-Line Focus", desc: "Prev / Active / Next" },
            ] as Array<{ id: DisplayMode; label: string; desc: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeStyle({ displayMode: mode.id })}
              className={`rounded-md border px-2.5 py-2 text-left transition ${
                style.displayMode === mode.id
                  ? "border-[#FF6600] bg-[#FF6600]/15 text-white"
                  : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a]"
              }`}
            >
              <div className="font-semibold">{mode.label}</div>
              <div className="text-[10px] text-neutral-400">{mode.desc}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Typography */}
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

      {/* Colors, Outline & Shadow */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Color & Readability
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Text Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={style.textColor}
                onChange={(e) => onChangeStyle({ textColor: e.target.value })}
                className="h-7 w-9 shrink-0 rounded"
              />
              <span className="font-mono text-[11px] text-neutral-300">{style.textColor}</span>
            </div>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-neutral-400">Outline Color</span>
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
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Outline Width</span>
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
            <span className="font-mono text-neutral-200">{style.shadowDepth}</span>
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
                  min={0.15}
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

      {/* Motion & Position */}
      <section className="space-y-2.5 rounded-lg border border-[#434343] bg-[#262626] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          Motion & Position
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Fade Transition</span>
            <span className="font-mono text-neutral-200">{style.fadeMs}ms</span>
          </div>
          <input
            type="range"
            min={0}
            max={500}
            step={20}
            value={style.fadeMs}
            onChange={(e) => onChangeStyle({ fadeMs: Number.parseInt(e.target.value, 10) })}
            className="w-full"
          />
        </label>

        <div className="grid grid-cols-3 gap-1 text-[10px]">
          {[
            { label: "Top", x: 0.5, y: 0.18 },
            { label: "Center", x: 0.5, y: 0.5 },
            { label: "Bottom", x: 0.5, y: 0.8 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeStyle({ x: preset.x, y: preset.y })}
              className="rounded border border-[#434343] bg-[#1c1c1c] py-1.5 text-neutral-300 hover:border-[#FF6600] hover:text-white"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onChangeStyle(DEFAULT_LYRICS_STYLE)}
          className="flex w-full items-center justify-center gap-1.5 rounded border border-[#434343] bg-[#1c1c1c] py-1.5 text-[11px] text-neutral-300 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Reset Style & Position
        </button>
      </section>
    </div>
  );
}
