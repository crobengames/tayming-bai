import { useMemo, useRef } from "react";
import { Eye, EyeOff, Loader2, RotateCcw, Sparkles, Trash2, Upload } from "lucide-react";
import type { AspectRatio, LogoConfig, MediaAsset } from "../shared/types";
import { LOGO_POS_MAX, LOGO_POS_MIN } from "../shared/backgroundConfig";
import { computeLogoCornerPresets } from "../shared/positionPresets";
import { SliderInput } from "./SliderInput";

interface LogoControlsProps {
  logoAsset: MediaAsset | null;
  logo: LogoConfig;
  aspectRatio: AspectRatio;
  isUploadingLogo: boolean;
  onUploadLogo: (file: File) => void;
  onRemoveLogo: () => void;
  onChangeLogo: (patch: Partial<LogoConfig>) => void;
}

export function LogoControls({
  logoAsset,
  logo,
  aspectRatio,
  isUploadingLogo,
  onUploadLogo,
  onRemoveLogo,
  onChangeLogo,
}: LogoControlsProps) {
  const logoInputRef = useRef<HTMLInputElement>(null);

  const cornerPresets = useMemo(
    () =>
      computeLogoCornerPresets({
        widthPct: logo.widthPct,
        aspectRatio,
        logoWidth: logoAsset?.width,
        logoHeight: logoAsset?.height,
      }),
    [logo.widthPct, aspectRatio, logoAsset?.width, logoAsset?.height]
  );

  const defaultTopRight = cornerPresets[1];
  const standardPresets = cornerPresets.filter((p) => !p.isSafeArea);
  const safePresets = cornerPresets.filter((p) => p.isSafeArea);

  return (
    <section className="rounded-lg border border-[#434343] bg-[#282828] p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-300">
          <Sparkles className="h-3.5 w-3.5 text-[#00AA00]" />
          <span>Logo (Optional)</span>
        </div>
        {logoAsset && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeLogo({ enabled: !logo.enabled })}
              className={`rounded border p-1 transition ${
                logo.enabled
                  ? "border-[#00AA00]/60 bg-[#00AA00]/20 text-white hover:bg-[#00AA00]/30"
                  : "border-[#434343] bg-[#1e1e1e] text-neutral-500 hover:border-[#5a5a5a] hover:text-neutral-200"
              }`}
              title={logo.enabled ? "Hide logo (Preview & Export)" : "Show logo"}
              aria-label={logo.enabled ? "Hide logo" : "Show logo"}
            >
              {logo.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onRemoveLogo}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </button>
          </div>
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
              <img
                src={logoAsset.url}
                alt="Logo"
                className={`max-h-full max-w-full object-contain transition-opacity ${
                  logo.enabled ? "" : "opacity-40"
                }`}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] text-neutral-200">{logoAsset.originalName}</div>
              {logo.enabled ? (
                <div className="text-[10px] text-neutral-500">Drag on preview or use sliders</div>
              ) : (
                <div className="text-[10px] font-medium text-[#FF6600]">
                  Hidden (Preview &amp; Export)
                </div>
              )}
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
            <SliderInput
              label="Size"
              value={logo.widthPct}
              min={0.05}
              max={0.4}
              step={0.01}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-11"
              onChange={(widthPct) => onChangeLogo({ widthPct })}
            />

            <SliderInput
              label="Opacity"
              value={logo.opacity}
              min={0.1}
              max={1}
              step={0.05}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-11"
              onChange={(opacity) => onChangeLogo({ opacity })}
            />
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
                  onChangeLogo({ x: defaultTopRight.x, y: defaultTopRight.y })
                }
                className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                title="Reset logo position to Top Right"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderInput
                label="Horiz (X)"
                value={logo.x}
                min={LOGO_POS_MIN}
                max={LOGO_POS_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(x) => onChangeLogo({ x })}
              />

              <SliderInput
                label="Vert (Y)"
                value={logo.y}
                min={LOGO_POS_MIN}
                max={LOGO_POS_MAX}
                step={0.01}
                displayScale={100}
                suffix="%"
                inputWidthClass="w-11"
                onChange={(y) => onChangeLogo({ y })}
              />
            </div>

            <div className="flex gap-1 text-[10px]">
              {standardPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChangeLogo({ x: preset.x, y: preset.y })}
                  title={`${preset.label} (X: ${Math.round(preset.x * 100)}%, Y: ${Math.round(preset.y * 100)}%)`}
                  className="flex-1 rounded border border-[#434343] bg-[#161616] py-1 text-neutral-300 hover:border-[#00AA00] hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {safePresets.length > 0 && (
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                {safePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeLogo({ x: preset.x, y: preset.y })}
                    title={`${preset.title || preset.label} (X: ${Math.round(preset.x * 100)}%, Y: ${Math.round(preset.y * 100)}%)`}
                    className="rounded border border-[#FF6600]/45 bg-[#FF6600]/10 py-1 font-medium text-amber-200 hover:border-[#FF6600] hover:bg-[#FF6600]/20 hover:text-white"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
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
