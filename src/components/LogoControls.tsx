import { useRef } from "react";
import { Loader2, RotateCcw, Sparkles, Trash2, Upload } from "lucide-react";
import {
  DEFAULT_LOGO_CONFIG,
  LOGO_POS_MAX,
  LOGO_POS_MIN,
  type LogoConfig,
  type MediaAsset,
} from "../shared/types";

interface LogoControlsProps {
  logoAsset: MediaAsset | null;
  logo: LogoConfig;
  isUploadingLogo: boolean;
  onUploadLogo: (file: File) => void;
  onRemoveLogo: () => void;
  onChangeLogo: (patch: Partial<LogoConfig>) => void;
}

export function LogoControls({
  logoAsset,
  logo,
  isUploadingLogo,
  onUploadLogo,
  onRemoveLogo,
  onChangeLogo,
}: LogoControlsProps) {
  const logoInputRef = useRef<HTMLInputElement>(null);

  return (
    <section className="rounded-lg border border-[#434343] bg-[#282828] p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
          <Sparkles className="h-3.5 w-3.5 text-[#00AA00]" />
          <span>Logo (Optional)</span>
        </div>
        {logoAsset && (
          <button
            type="button"
            onClick={onRemoveLogo}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
          >
            <Trash2 className="h-3 w-3" />
            Remove
          </button>
        )}
      </div>

      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUploadLogo(file);
          e.target.value = "";
        }}
      />

      {logoAsset ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 rounded border border-[#434343] bg-[#1d1d1d] p-1.5">
            <div className="checkerboard-bg flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded">
              <img src={logoAsset.url} alt="Logo" className="max-h-full max-w-full object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] text-neutral-200">{logoAsset.originalName}</div>
              <div className="text-[10px] text-neutral-500">Drag on preview or use sliders</div>
            </div>
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="rounded border border-[#434343] bg-[#303030] px-1.5 py-0.5 text-[10px] text-neutral-200 hover:bg-[#3a3a3a]"
            >
              Replace
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-neutral-400">
                <span>Size</span>
                <span className="font-mono text-neutral-200">{Math.round(logo.widthPct * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.4}
                step={0.01}
                value={logo.widthPct}
                onChange={(e) => onChangeLogo({ widthPct: Number.parseFloat(e.target.value) })}
                className="w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-neutral-400">
                <span>Opacity</span>
                <span className="font-mono text-neutral-200">{Math.round(logo.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={logo.opacity}
                onChange={(e) => onChangeLogo({ opacity: Number.parseFloat(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>

          {/* Position sliders (supports negative & >100% for padded logos) */}
          <div className="space-y-2 rounded border border-[#3a3a3a] bg-[#202020] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                Position (Allows Overflow)
              </span>
              <button
                type="button"
                onClick={() =>
                  onChangeLogo({ x: DEFAULT_LOGO_CONFIG.x, y: DEFAULT_LOGO_CONFIG.y })
                }
                className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                title="Reset logo position"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Horiz (X)</span>
                  <span className="font-mono text-neutral-200">{Math.round(logo.x * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={LOGO_POS_MIN}
                  max={LOGO_POS_MAX}
                  step={0.01}
                  value={logo.x}
                  onChange={(e) => onChangeLogo({ x: Number.parseFloat(e.target.value) })}
                  className="w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Vert (Y)</span>
                  <span className="font-mono text-neutral-200">{Math.round(logo.y * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={LOGO_POS_MIN}
                  max={LOGO_POS_MAX}
                  step={0.01}
                  value={logo.y}
                  onChange={(e) => onChangeLogo({ y: Number.parseFloat(e.target.value) })}
                  className="w-full"
                />
              </label>
            </div>

            <div className="flex gap-1 text-[10px]">
              {[
                { label: "Top L", x: 0.1, y: 0.12 },
                { label: "Top R", x: 0.9, y: 0.12 },
                { label: "Center", x: 0.5, y: 0.5 },
                { label: "Bot L", x: 0.1, y: 0.88 },
                { label: "Bot R", x: 0.9, y: 0.88 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onChangeLogo({ x: preset.x, y: preset.y })}
                  className="flex-1 rounded border border-[#434343] bg-[#161616] py-1 text-neutral-300 hover:border-[#00AA00] hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={isUploadingLogo}
          onClick={() => logoInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-[#555] bg-[#1e1e1e] py-2 text-xs text-neutral-300 hover:border-[#00AA00] hover:text-white"
        >
          {isUploadingLogo ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          <span>{isUploadingLogo ? "Uploading..." : "Add optional logo (PNG/WEBP)"}</span>
        </button>
      )}
    </section>
  );
}
