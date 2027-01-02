import { memo, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  RotateCcw,
} from "lucide-react";
import {
  DEFAULT_LAYER_ORDER,
  OVERLAY_LAYER_META,
  type OverlayLayerId,
} from "../../shared/types";
import type { StyleSubTab } from "../StylePanel";

interface LayerVisibilityBarProps {
  hasBgAsset: boolean;
  hasLogoAsset: boolean;
  isBgImageVisible: boolean;
  isParticlesVisible: boolean;
  isLogoVisible: boolean;
  isVisualizerVisible: boolean;
  isLyricsVisible: boolean;
  isTitleCardVisible: boolean;
  isEndCardVisible: boolean;
  layerOrder: OverlayLayerId[];
  activeStyleLayer?: StyleSubTab | null;
  onInspectLayer?: (layer: StyleSubTab) => void;
  onToggleBgVisible: () => void;
  onToggleParticlesVisible: () => void;
  onToggleLogoVisible: () => void;
  onToggleVisualizerVisible: () => void;
  onToggleLyricsVisible: () => void;
  onToggleTitleCardVisible: () => void;
  onToggleEndCardVisible: () => void;
  onChangeLayerOrder: (nextOrder: OverlayLayerId[]) => void;
}

export const LayerVisibilityBar = memo(function LayerVisibilityBar({
  hasBgAsset,
  hasLogoAsset,
  isBgImageVisible,
  isParticlesVisible,
  isLogoVisible,
  isVisualizerVisible,
  isLyricsVisible,
  isTitleCardVisible,
  isEndCardVisible,
  layerOrder,
  activeStyleLayer = null,
  onInspectLayer,
  onToggleBgVisible,
  onToggleParticlesVisible,
  onToggleLogoVisible,
  onToggleVisualizerVisible,
  onToggleLyricsVisible,
  onToggleTitleCardVisible,
  onToggleEndCardVisible,
  onChangeLayerOrder,
}: LayerVisibilityBarProps) {
  const [orderOpen, setOrderOpen] = useState(false);
  const [draggedId, setDraggedId] = useState<OverlayLayerId | null>(null);
  const [dragOverId, setDragOverId] = useState<OverlayLayerId | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!orderOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOrderOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOrderOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [orderOpen]);

  const layers: ReadonlyArray<{
    id: StyleSubTab;
    label: string;
    visible: boolean;
    eyeDisabled: boolean;
    onToggleEye: () => void;
    activeClass: string;
    eyeTitle: string;
  }> = [
    {
      id: "background",
      label: "BG",
      visible: isBgImageVisible,
      eyeDisabled: !hasBgAsset,
      onToggleEye: onToggleBgVisible,
      activeClass: "border-[#3771C8]/60 bg-[#3771C8]/20 text-blue-100",
      eyeTitle: !hasBgAsset
        ? "Upload a background image to toggle image visibility"
        : isBgImageVisible
          ? "Hide background image (Preview & Export)"
          : "Show background image",
    },
    {
      id: "particles",
      label: "Particles",
      visible: isParticlesVisible,
      eyeDisabled: false,
      onToggleEye: onToggleParticlesVisible,
      activeClass: "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-100",
      eyeTitle: isParticlesVisible
        ? "Hide midground particles (Preview & Export)"
        : "Show midground particles (Preview & Export)",
    },
    {
      id: "logo",
      label: "Logo",
      visible: isLogoVisible,
      eyeDisabled: !hasLogoAsset,
      onToggleEye: onToggleLogoVisible,
      activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100",
      eyeTitle: !hasLogoAsset
        ? "Upload a logo first"
        : isLogoVisible
          ? "Hide logo (Preview & Export)"
          : "Show logo",
    },
    {
      id: "visualizer",
      label: "Visualizer",
      visible: isVisualizerVisible,
      eyeDisabled: false,
      onToggleEye: onToggleVisualizerVisible,
      activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100",
      eyeTitle: isVisualizerVisible
        ? "Hide audio visualizer (Preview & Export)"
        : "Show audio visualizer",
    },
    {
      id: "lyrics",
      label: "Lyrics",
      visible: isLyricsVisible,
      eyeDisabled: false,
      onToggleEye: onToggleLyricsVisible,
      activeClass: "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-100",
      eyeTitle: isLyricsVisible
        ? "Hide lyrics & subtitles (Preview & Export)"
        : "Show lyrics & subtitles",
    },
    {
      id: "titleCard",
      label: "Title",
      visible: isTitleCardVisible,
      eyeDisabled: false,
      onToggleEye: onToggleTitleCardVisible,
      activeClass: "border-[#3771C8]/70 bg-[#3771C8]/25 text-blue-100",
      eyeTitle: isTitleCardVisible
        ? "Hide title card (Preview & Export)"
        : "Show title card (Preview & Export)",
    },
    {
      id: "endCard",
      label: "End",
      visible: isEndCardVisible,
      eyeDisabled: false,
      onToggleEye: onToggleEndCardVisible,
      activeClass: "border-[#00AA00]/65 bg-[#00AA00]/20 text-emerald-100",
      eyeTitle: isEndCardVisible
        ? "Hide end card (Preview & Export)"
        : "Show end card (Preview & Export)",
    },
  ];

  // Display top-to-bottom in the Order popover (highest z-index first, matching layer stacks)
  const topToBottom = [...layerOrder].reverse();

  const isCustomOrder =
    layerOrder.length !== DEFAULT_LAYER_ORDER.length ||
    layerOrder.some((id, idx) => id !== DEFAULT_LAYER_ORDER[idx]);

  const isOverlayActive = (id: OverlayLayerId): boolean => {
    if (id === "particles") return isParticlesVisible;
    if (id === "logo") return isLogoVisible;
    if (id === "visualizer") return isVisualizerVisible;
    if (id === "lyrics") return isLyricsVisible;
    if (id === "titleCard") return isTitleCardVisible;
    return isEndCardVisible;
  };

  const commitTopToBottom = (nextTopToBottom: OverlayLayerId[]) => {
    onChangeLayerOrder([...nextTopToBottom].reverse());
  };

  const moveItem = (indexInDisplay: number, delta: -1 | 1) => {
    const targetIdx = indexInDisplay + delta;
    if (targetIdx < 0 || targetIdx >= topToBottom.length) return;
    const next = [...topToBottom];
    const [moved] = next.splice(indexInDisplay, 1);
    next.splice(targetIdx, 0, moved);
    commitTopToBottom(next);
  };

  const handleDropOn = (targetId: OverlayLayerId) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const fromIdx = topToBottom.indexOf(draggedId);
    const toIdx = topToBottom.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const next = [...topToBottom];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitTopToBottom(next);
    setDraggedId(null);
    setDragOverId(null);
  };

  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="toolbar"
      aria-label="Layer visibility and order"
    >
      {layers.map((layer) => {
        const isInspected = activeStyleLayer === layer.id;
        return (
          <div
            key={layer.id}
            className={`flex items-center overflow-hidden rounded-md border text-[11px] font-medium transition ${
              layer.visible
                ? layer.activeClass
                : "border-white/[0.1] bg-[#202020]/90 text-neutral-400"
            } ${isInspected ? "ring-1 ring-[#FF6600]/80" : ""}`}
          >
            <button
              type="button"
              disabled={layer.eyeDisabled}
              onClick={layer.onToggleEye}
              title={layer.eyeTitle}
              aria-label={layer.eyeTitle}
              className="flex items-center justify-center py-1 pl-1.5 pr-1 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {layer.visible ? (
                <Eye className="h-3 w-3 shrink-0" />
              ) : (
                <EyeOff className="h-3 w-3 shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onInspectLayer?.(layer.id)}
              title={`Inspect ${layer.label} settings in Style panel`}
              className="py-1 pl-0.5 pr-2 transition hover:bg-white/[0.08] hover:text-white"
            >
              {layer.label}
            </button>
          </div>
        );
      })}

      {/* Layer Render Order Popover */}
      <div ref={popoverRef} className="relative">
        <button
          type="button"
          onClick={() => setOrderOpen((v) => !v)}
          title="Change overlay render order (Preview & Export)"
          aria-expanded={orderOpen}
          className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
            orderOpen || isCustomOrder
              ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-100 hover:bg-[#FF6600]/25"
              : "border-white/[0.1] bg-[#202020]/90 text-neutral-300 hover:border-white/[0.2] hover:text-white"
          }`}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>Order</span>
        </button>

        {orderOpen && (
          <div className="absolute top-full left-0 mt-1.5 w-56 rounded-lg border border-white/[0.12] bg-[#1e1e1e] p-2.5 text-xs shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-300">
                Render Order (Top → Bottom)
              </span>
              {isCustomOrder && (
                <button
                  type="button"
                  onClick={() => onChangeLayerOrder([...DEFAULT_LAYER_ORDER])}
                  className="flex items-center gap-0.5 text-[10px] text-[#3771C8] hover:underline"
                  title="Reset to default render order"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  Reset
                </button>
              )}
            </div>

            <div className="space-y-1">
              {topToBottom.map((id, idx) => {
                const active = isOverlayActive(id);
                const isOver = dragOverId === id && draggedId !== id;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedId(id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverId !== id) setDragOverId(id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropOn(id);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverId(null);
                    }}
                    className={`flex items-center justify-between gap-1.5 rounded border px-2 py-1.5 transition select-none ${
                      isOver
                        ? "border-[#FF6600] bg-[#FF6600]/15"
                        : draggedId === id
                          ? "border-[#3771C8] bg-[#2a2a2a] opacity-60"
                          : "border-[#3a3a3a] bg-[#262626] hover:border-[#555]"
                    }`}
                  >
                    <div className="flex min-w-0 cursor-grab items-center gap-1.5 active:cursor-grabbing">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          active ? "bg-[#00AA00]" : "bg-neutral-600"
                        }`}
                        title={active ? "Layer visible" : "Layer hidden"}
                      />
                      <span
                        className={`truncate text-[11px] font-medium ${
                          active ? "text-neutral-100" : "text-neutral-400"
                        }`}
                      >
                        {OVERLAY_LAYER_META[id].label}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className="rounded p-0.5 text-neutral-400 hover:bg-[#333] hover:text-white disabled:opacity-30"
                        title="Bring forward"
                        aria-label={`Move ${OVERLAY_LAYER_META[id].label} up`}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === topToBottom.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className="rounded p-0.5 text-neutral-400 hover:bg-[#333] hover:text-white disabled:opacity-30"
                        title="Send backward"
                        aria-label={`Move ${OVERLAY_LAYER_META[id].label} down`}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Background pinned at bottom */}
              <div className="flex items-center justify-between rounded border border-dashed border-[#363636] bg-[#181818] px-2 py-1 text-[10px] text-neutral-500">
                <span>Background</span>
                <span>Base layer</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
