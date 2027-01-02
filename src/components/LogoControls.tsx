import { useMemo, useRef } from "react";
import { Loader2, RotateCcw, Sparkles, Trash2, Upload } from "lucide-react";
import type { AspectRatio, LogoConfig, MediaAsset } from "../shared/types";
import { LOGO_POS_MAX, LOGO_POS_MIN } from "../shared/backgroundConfig";
import { computeLogoCornerPresets } from "../shared/positionPresets";
import { SliderInput } from "./SliderInput";
import { FileDropOverlay } from "./ui/FileDropOverlay";
import { InspectorSection } from "./ui/InspectorSection";
import { PositionControls } from "./ui/PositionControls";
import { useFileDropZone } from "../hooks/useFileDropZone";

interface LogoControlsProps {
  logoAsset: MediaAsset | null;
  logo: LogoConfig;
  aspectRatio: AspectRatio;
  isUploadingLogo: boolean;
  onUploadLogo: (file: File) => void;
  onRemoveLogo: () => void;
  onChangeLogo: (patch: Partial<LogoConfig>) => void;
  onDropError?: (message: string) => void;
}

export function LogoControls({
  logoAsset,
  logo,
  aspectRatio,
  isUploadingLogo,
  onUploadLogo,
  onRemoveLogo,
  onChangeLogo,
  onDropError,
}: LogoControlsProps) {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const logoDrop = useFileDropZone({
    kind: "logo",
    disabled: isUploadingLogo,
    onFile: onUploadLogo,
    onError: onDropError,
  });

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

  return (
    <div
      {...logoDrop.dropProps}
      className={`relative rounded-md transition-colors ${
        logoDrop.isDragOver ? "ring-1 ring-[#00AA00]" : ""
      }`}
    >
      <FileDropOverlay
        active={logoDrop.isDragOver}
        accent="green"
        label={logoAsset ? "Drop image to replace logo" : "Drop optional logo"}
        hint="PNG, JPG, WEBP, GIF, BMP, AVIF"
      />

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

      {!logoAsset ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-white/[0.12] bg-[#1a1a1a] px-4 py-6 text-center">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#242424] text-[#00AA00]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-neutral-100">Optional Logo Watermark</div>
            <p className="text-[11px] leading-relaxed text-neutral-400">
              Drop a PNG or WebP logo anywhere here, then drag it directly on the preview stage.
            </p>
          </div>
          <button
            type="button"
            disabled={isUploadingLogo}
            onClick={() => logoInputRef.current?.click()}
            className="mt-1 flex items-center gap-1.5 rounded-md bg-[#00AA00] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#009200] disabled:opacity-60"
          >
            {isUploadingLogo ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{isUploadingLogo ? "Uploading..." : "Upload Logo"}</span>
          </button>
        </div>
      ) : (
        <div className="text-xs">
          {/* 1. Image & Appearance (Essential — open by default) */}
          <InspectorSection
            title="Logo & Appearance"
            defaultOpen
            badge={`${Math.round(logo.widthPct * 100)}% · ${Math.round(logo.opacity * 100)}%`}
            headerAction={
              <button
                type="button"
                onClick={onRemoveLogo}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-neutral-400 hover:bg-red-500/20 hover:text-red-400"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            }
          >
            <div className="flex items-center gap-2 rounded-md border border-white/[0.08] bg-[#1a1a1a] p-1.5">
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
                <div className="truncate text-[11px] text-neutral-200">
                  {logoAsset.originalName}
                </div>
                {logo.enabled ? (
                  <div className="text-[10px] text-neutral-500">
                    Drag on preview or adjust below
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onChangeLogo({ enabled: true })}
                    className="text-[10px] font-medium text-[#FF6600] hover:underline"
                  >
                    Hidden on stage · Click to show
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="rounded border border-[#363636] bg-[#2a2a2a] px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-[#3771C8] hover:text-white"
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
          </InspectorSection>

          {/* 2. Position (Collapsed with live badge) */}
          <InspectorSection
            title="Position"
            badge={`${Math.round(logo.x * 100)}%, ${Math.round(logo.y * 100)}%`}
            headerAction={
              <button
                type="button"
                onClick={() => onChangeLogo({ x: defaultTopRight.x, y: defaultTopRight.y })}
                className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                title="Reset logo position to Top Right"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            }
          >
            <PositionControls
              x={logo.x}
              y={logo.y}
              min={LOGO_POS_MIN}
              max={LOGO_POS_MAX}
              presets={cornerPresets}
              slidersFirst
              standardLayout="flex"
              safeGridCols={3}
              presetHoverBorderClass="hover:border-[#00AA00]"
              onChange={(pos) => onChangeLogo(pos)}
            />
          </InspectorSection>
        </div>
      )}
    </div>
  );
}
