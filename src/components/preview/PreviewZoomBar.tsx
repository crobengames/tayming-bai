import { memo, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Hand, Maximize2, Minus, Plus } from "lucide-react";
import {
  PREVIEW_ZOOM_DEFAULT,
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  PREVIEW_ZOOM_PRESETS,
  formatPreviewZoomPct,
} from "../../shared/previewZoom";

interface PreviewZoomBarProps {
  zoom: number;
  canPan: boolean;
  handMode: boolean;
  isZoomModified: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onSelectPreset: (zoom: number) => void;
  onResetZoom: () => void;
  onToggleHandMode: () => void;
}

const DESCENDING_PRESETS = [...PREVIEW_ZOOM_PRESETS].reverse();

export const PreviewZoomBar = memo(function PreviewZoomBar({
  zoom,
  canPan,
  handMode,
  isZoomModified,
  onZoomIn,
  onZoomOut,
  onSelectPreset,
  onResetZoom,
  onToggleHandMode,
}: PreviewZoomBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [menuOpen]);

  const atMin = zoom <= PREVIEW_ZOOM_MIN + 0.001;
  const atMax = zoom >= PREVIEW_ZOOM_MAX - 0.001;
  const zoomLabel = formatPreviewZoomPct(zoom);

  return (
    <div
      className="flex items-center gap-1"
      role="toolbar"
      aria-label="Preview zoom controls"
    >
      {/* Hand (Pan) mode toggle */}
      <button
        type="button"
        disabled={!canPan}
        onClick={onToggleHandMode}
        aria-pressed={handMode}
        title={
          canPan
            ? handMode
              ? "Hand tool active (H or Esc to exit) — drag anywhere to pan"
              : "Hand tool (H) — drag anywhere to pan without moving layers"
            : "Hand tool (H) — zoom in above 100% to pan"
        }
        className={`flex items-center justify-center rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
          handMode
            ? "border-[#3771C8] bg-[#3771C8]/25 text-blue-100 hover:bg-[#3771C8]/35"
            : "border-[#434343] bg-[#222]/90 text-neutral-300 hover:border-[#5a5a5a] hover:text-white"
        }`}
      >
        <Hand className="h-3.5 w-3.5" />
      </button>

      {/* Segmented Zoom Out / Preset Dropdown / Zoom In pill */}
      <div
        ref={menuRef}
        className="relative flex items-center rounded-md border border-[#434343] bg-[#222]/90 text-[11px]"
      >
        <button
          type="button"
          disabled={atMin}
          onClick={onZoomOut}
          title="Zoom out (- or Ctrl+-)"
          aria-label="Zoom out"
          className="flex items-center justify-center rounded-l-md px-1.5 py-1 text-neutral-300 transition hover:bg-[#303030] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Minus className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          title="Preview zoom level (Ctrl+Scroll to zoom, 0 to reset)"
          className={`flex min-w-[54px] items-center justify-center gap-0.5 border-x border-[#363636] px-1.5 py-1 font-mono font-medium tabular-nums transition ${
            isZoomModified
              ? "text-amber-200 hover:bg-[#303030] hover:text-white"
              : "text-neutral-200 hover:bg-[#303030] hover:text-white"
          }`}
        >
          <span>{zoomLabel}</span>
          <ChevronDown className="h-2.5 w-2.5 text-neutral-400" />
        </button>

        <button
          type="button"
          disabled={atMax}
          onClick={onZoomIn}
          title="Zoom in (+ or Ctrl++)"
          aria-label="Zoom in"
          className="flex items-center justify-center rounded-r-md px-1.5 py-1 text-neutral-300 transition hover:bg-[#303030] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Plus className="h-3 w-3" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute top-full right-0 z-30 mt-1.5 w-36 rounded-lg border border-[#434343] bg-[#1e1e1e] p-1 text-xs shadow-2xl"
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
              Preview Zoom
            </div>
            {DESCENDING_PRESETS.map((preset) => {
              const isSelected = Math.abs(zoom - preset) < 0.01;
              const isFit = preset === PREVIEW_ZOOM_DEFAULT;
              return (
                <button
                  key={preset}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (isFit) {
                      onResetZoom();
                    } else {
                      onSelectPreset(preset);
                    }
                    setMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left transition ${
                    isSelected
                      ? "bg-[#3771C8]/25 text-white"
                      : "text-neutral-200 hover:bg-[#2c2c2c] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    <span>{formatPreviewZoomPct(preset)}</span>
                    {isFit && <span className="font-sans text-[10px] text-neutral-400">Fit</span>}
                  </span>
                  <span className="flex items-center gap-1">
                    {isFit && <span className="font-mono text-[10px] text-neutral-500">0</span>}
                    {isSelected && <Check className="h-3 w-3 text-[#00AA00]" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Fit / Reset button */}
      <button
        type="button"
        disabled={!isZoomModified}
        onClick={onResetZoom}
        title="Reset preview to 100% Fit (0 or double-click backdrop)"
        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
          isZoomModified
            ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
            : "border-[#434343] bg-[#222]/90 text-neutral-400"
        }`}
      >
        <Maximize2 className="h-3 w-3" />
        <span>Fit</span>
      </button>
    </div>
  );
});
