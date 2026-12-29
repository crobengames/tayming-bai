import { memo } from "react";
import { Eye, EyeOff } from "lucide-react";

interface LayerVisibilityBarProps {
  hasBgAsset: boolean;
  hasLogoAsset: boolean;
  isBgImageVisible: boolean;
  isLogoVisible: boolean;
  isVisualizerVisible: boolean;
  isLyricsVisible: boolean;
  onToggleBgVisible: () => void;
  onToggleLogoVisible: () => void;
  onToggleVisualizerVisible: () => void;
  onToggleLyricsVisible: () => void;
}

export const LayerVisibilityBar = memo(function LayerVisibilityBar({
  hasBgAsset,
  hasLogoAsset,
  isBgImageVisible,
  isLogoVisible,
  isVisualizerVisible,
  isLyricsVisible,
  onToggleBgVisible,
  onToggleLogoVisible,
  onToggleVisualizerVisible,
  onToggleLyricsVisible,
}: LayerVisibilityBarProps) {
  const layers = [
    {
      id: "bg",
      label: "BG",
      visible: isBgImageVisible,
      disabled: !hasBgAsset,
      onClick: onToggleBgVisible,
      activeClass: "border-[#3771C8]/60 bg-[#3771C8]/20 text-blue-100 hover:bg-[#3771C8]/30",
      title: !hasBgAsset
        ? "Upload a background image first"
        : isBgImageVisible
          ? "Hide background image (Preview & Export)"
          : "Show background image",
    },
    {
      id: "logo",
      label: "Logo",
      visible: isLogoVisible,
      disabled: !hasLogoAsset,
      onClick: onToggleLogoVisible,
      activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100 hover:bg-[#00AA00]/30",
      title: !hasLogoAsset
        ? "Upload a logo first"
        : isLogoVisible
          ? "Hide logo (Preview & Export)"
          : "Show logo",
    },
    {
      id: "visualizer",
      label: "Visualizer",
      visible: isVisualizerVisible,
      disabled: false,
      onClick: onToggleVisualizerVisible,
      activeClass: "border-[#00AA00]/60 bg-[#00AA00]/20 text-emerald-100 hover:bg-[#00AA00]/30",
      title: isVisualizerVisible
        ? "Hide audio visualizer (Preview & Export)"
        : "Show audio visualizer",
    },
    {
      id: "lyrics",
      label: "Lyrics",
      visible: isLyricsVisible,
      disabled: false,
      onClick: onToggleLyricsVisible,
      activeClass: "border-[#FF6600]/60 bg-[#FF6600]/20 text-amber-100 hover:bg-[#FF6600]/30",
      title: isLyricsVisible
        ? "Hide lyrics & subtitles (Preview & Export)"
        : "Show lyrics & subtitles",
    },
  ] as const;

  return (
    <div
      className="absolute top-2.5 left-3 z-20 flex flex-wrap items-center gap-1"
      role="toolbar"
      aria-label="Layer visibility"
    >
      {layers.map((layer) => (
        <button
          key={layer.id}
          type="button"
          disabled={layer.disabled}
          onClick={layer.onClick}
          title={layer.title}
          className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
            layer.visible
              ? layer.activeClass
              : "border-[#434343] bg-[#222]/90 text-neutral-400 hover:border-[#5a5a5a] hover:text-neutral-200"
          }`}
        >
          {layer.visible ? (
            <Eye className="h-3 w-3 shrink-0" />
          ) : (
            <EyeOff className="h-3 w-3 shrink-0" />
          )}
          <span>{layer.label}</span>
        </button>
      ))}
    </div>
  );
});
