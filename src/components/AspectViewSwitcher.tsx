import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, RotateCcw } from "lucide-react";
import type { AspectRatio, VideoResolution } from "../shared/types";
import { ASPECT_RATIO_META, ASPECT_RATIOS } from "../shared/aspectViews";

interface AspectViewSwitcherProps {
  resolution: VideoResolution;
  activeRatio: AspectRatio;
  customizedByRatio: Record<AspectRatio, boolean>;
  disabled?: boolean;
  onSelectRatio: (ratio: AspectRatio) => void;
  onCopyFromRatio: (sourceRatio: AspectRatio) => void;
  onResetActiveView: () => void;
}

export function AspectViewSwitcher({
  resolution,
  activeRatio,
  customizedByRatio,
  disabled = false,
  onSelectRatio,
  onCopyFromRatio,
  onResetActiveView,
}: AspectViewSwitcherProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const otherRatios = ASPECT_RATIOS.filter((r) => r !== activeRatio);
  const isActiveCustomized = customizedByRatio[activeRatio];

  return (
    <div ref={containerRef} className="relative ml-2 flex items-center gap-1.5">
      <span className="rounded border border-[#434343] bg-[#262626] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
        {resolution}
      </span>

      <div
        className="flex items-center overflow-hidden rounded-md border border-[#434343] bg-[#1a1a1a]"
        role="tablist"
        aria-label="Aspect ratio views"
      >
        {ASPECT_RATIOS.map((ratio) => {
          const meta = ASPECT_RATIO_META[ratio];
          const isActive = ratio === activeRatio;
          const isCustomized = customizedByRatio[ratio];
          return (
            <button
              key={ratio}
              type="button"
              role="tab"
              aria-selected={isActive}
              disabled={disabled}
              onClick={() => onSelectRatio(ratio)}
              title={`${meta.label} ${meta.desc} (${meta.shortcut}) — ${
                isCustomized ? "Independent saved view" : "Inherits from edited view until edited"
              }`}
              className={`relative flex items-center gap-1.5 border-r border-[#333] px-2.5 py-1 font-mono text-[11px] font-medium transition last:border-r-0 disabled:cursor-not-allowed disabled:opacity-50 ${
                isActive
                  ? "bg-[#3771C8] text-white"
                  : "text-neutral-300 hover:bg-[#2a2a2a] hover:text-white"
              }`}
            >
              <span>{meta.label}</span>
              {isCustomized && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isActive ? "bg-emerald-300" : "bg-[#00AA00]"
                  }`}
                  aria-label="Independent edits"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* View Actions Popover ("Copy layout from..." / Reset view) */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`flex items-center gap-0.5 rounded-md border px-1.5 py-1 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-50 ${
          menuOpen
            ? "border-[#3771C8] bg-[#3771C8]/20 text-white"
            : "border-[#434343] bg-[#262626] text-neutral-300 hover:border-[#5a5a5a] hover:text-white"
        }`}
        title={`Copy layout into ${activeRatio} or reset this view`}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
      >
        <Copy className="h-3 w-3" />
        <ChevronDown className="h-3 w-3" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute top-full left-0 z-40 mt-1.5 w-64 rounded-lg border border-[#434343] bg-[#222222] p-1.5 text-xs shadow-2xl"
        >
          <div className="mb-1 flex items-center justify-between border-b border-[#343434] px-2 py-1.5">
            <span className="font-semibold text-white">View: {activeRatio}</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                isActiveCustomized
                  ? "bg-[#00AA00]/20 text-emerald-300"
                  : "bg-[#333] text-neutral-400"
              }`}
            >
              {isActiveCustomized ? "Independent" : "Inheriting"}
            </span>
          </div>

          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
            Copy layout &amp; images into {activeRatio}
          </div>

          {otherRatios.map((sourceRatio) => {
            const meta = ASPECT_RATIO_META[sourceRatio];
            const isSourceCustom = customizedByRatio[sourceRatio];
            return (
              <button
                key={sourceRatio}
                type="button"
                role="menuitem"
                onClick={() => {
                  onCopyFromRatio(sourceRatio);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-neutral-200 transition hover:bg-[#3771C8]/25 hover:text-white"
              >
                <span className="flex items-center gap-1.5">
                  <Copy className="h-3 w-3 text-neutral-400" />
                  <span>
                    From <span className="font-mono font-semibold">{meta.label}</span>{" "}
                    <span className="text-[10px] text-neutral-400">({meta.desc})</span>
                  </span>
                </span>
                {isSourceCustom && (
                  <span
                    className="flex items-center gap-0.5 text-[10px] text-emerald-400"
                    title="Has independent edits"
                  >
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}

          <div className="my-1 border-t border-[#343434]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onResetActiveView();
              setMenuOpen(false);
            }}
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-neutral-300 transition hover:bg-[#FF6600]/20 hover:text-amber-200"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset {activeRatio} view to defaults</span>
          </button>
        </div>
      )}
    </div>
  );
}
