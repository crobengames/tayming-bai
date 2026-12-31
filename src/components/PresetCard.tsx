import {
  Check,
  Copy,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { PresetSummary } from "../shared/types";
import { formatUpdatedAt } from "../utils/formatters";

interface PresetCardProps {
  preset: PresetSummary;
  isRenaming: boolean;
  renameValue: string;
  isConfirmingDelete: boolean;
  isConfirmingOverwrite: boolean;
  isApplying: boolean;
  isSaving: boolean;
  canApply: boolean;
  onChangeRenameValue: (value: string) => void;
  onSubmitRename: (id: string, name: string) => void;
  onCancelRename: () => void;
  onStartRename: (preset: PresetSummary) => void;
  onRequestDelete: (id: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (id: string) => void;
  onRequestOverwrite: (id: string) => void;
  onCancelOverwrite: () => void;
  onConfirmOverwrite: (preset: PresetSummary) => void;
  onApply: (id: string) => void;
  onToggleDefault: (preset: PresetSummary) => void;
  onDuplicate: (id: string) => void;
}

export function PresetCard({
  preset,
  isRenaming,
  renameValue,
  isConfirmingDelete,
  isConfirmingOverwrite,
  isApplying,
  isSaving,
  canApply,
  onChangeRenameValue,
  onSubmitRename,
  onCancelRename,
  onStartRename,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onRequestOverwrite,
  onCancelOverwrite,
  onConfirmOverwrite,
  onApply,
  onToggleDefault,
  onDuplicate,
}: PresetCardProps) {
  return (
    <div
      className={`rounded-lg border p-3 transition ${
        preset.isDefault
          ? "border-[#FF6600]/65 bg-[#FF6600]/8"
          : "border-[#434343] bg-[#2a2a2a] hover:border-[#5a5a5a]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {isRenaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = renameValue.trim();
                if (!clean) return;
                onSubmitRename(preset.id, clean);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
                value={renameValue}
                onChange={(e) => onChangeRenameValue(e.target.value)}
                className="min-w-0 flex-1 rounded border border-[#3771C8] bg-[#161616] px-2 py-0.5 text-xs text-white focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-[#00AA00] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#009200]"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onCancelRename}
                className="rounded border border-[#434343] bg-[#1e1e1e] px-2 py-0.5 text-[11px] text-neutral-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-white">{preset.name}</span>
              {preset.isDefault && (
                <span className="flex items-center gap-0.5 rounded bg-[#FF6600]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                  <Star className="h-2.5 w-2.5 fill-[#FF6600] text-[#FF6600]" />
                  Default
                </span>
              )}
              {preset.builtIn && (
                <span className="rounded bg-[#383838] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-neutral-300">
                  Built-in
                </span>
              )}
            </div>
          )}

          {preset.description && (
            <p className="mt-0.5 text-[11px] text-neutral-400">{preset.description}</p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="rounded border border-[#434343] bg-[#1c1c1c] px-1.5 py-0.5 font-mono text-neutral-200">
              {preset.resolution} •{" "}
              {preset.customizedRatios.length > 1
                ? preset.customizedRatios.join(" + ")
                : preset.aspectRatio}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                preset.lyricsEnabled
                  ? "border-[#3771C8]/40 bg-[#3771C8]/15 text-blue-200"
                  : "border-[#434343] bg-[#1c1c1c] text-neutral-500"
              }`}
            >
              {preset.lyricsEnabled ? "Lyrics On" : "Lyrics Hidden"}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                preset.visualizerEnabled
                  ? "border-[#00AA00]/40 bg-[#00AA00]/15 text-emerald-200"
                  : "border-[#434343] bg-[#1c1c1c] text-neutral-500"
              }`}
            >
              {preset.visualizerEnabled ? "Visualizer On" : "Visualizer Off"}
            </span>
            {preset.particlesEnabled && (
              <span className="rounded border border-[#FF6600]/40 bg-[#FF6600]/15 px-1.5 py-0.5 text-amber-200">
                Particles On
              </span>
            )}
            {preset.titleCardEnabled && (
              <span className="rounded border border-[#FF6600]/40 bg-[#FF6600]/15 px-1.5 py-0.5 text-amber-200">
                Title Card On
              </span>
            )}
            {preset.endCardEnabled && (
              <span className="rounded border border-[#00AA00]/40 bg-[#00AA00]/15 px-1.5 py-0.5 text-emerald-200">
                End Card On
              </span>
            )}
            {preset.hasLogoImage && (
              <span className="flex items-center gap-1 rounded border border-[#00AA00]/40 bg-[#00AA00]/10 px-1.5 py-0.5 text-emerald-200">
                <Sparkles className="h-2.5 w-2.5" />
                Logo img
              </span>
            )}
            {preset.hasBackgroundImage && (
              <span className="flex items-center gap-1 rounded border border-[#3771C8]/40 bg-[#3771C8]/10 px-1.5 py-0.5 text-blue-200">
                <ImageIcon className="h-2.5 w-2.5" />
                BG img
              </span>
            )}
            {!preset.builtIn && (
              <span className="text-neutral-500">• {formatUpdatedAt(preset.updatedAt)}</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isConfirmingDelete ? (
            <>
              <button
                type="button"
                onClick={() => onConfirmDelete(preset.id)}
                className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={onCancelDelete}
                className="rounded border border-[#434343] bg-[#1e1e1e] px-2 py-1 text-[11px] text-neutral-300"
              >
                Cancel
              </button>
            </>
          ) : isConfirmingOverwrite ? (
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => onConfirmOverwrite(preset)}
                className="rounded bg-[#FF6600] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#e55b00] disabled:opacity-50"
              >
                Overwrite
              </button>
              <button
                type="button"
                onClick={onCancelOverwrite}
                className="rounded border border-[#434343] bg-[#1e1e1e] px-2 py-1 text-[11px] text-neutral-300"
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={!canApply || isApplying}
                onClick={() => onApply(preset.id)}
                className="flex items-center gap-1 rounded bg-[#3771C8] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#2f62b0] disabled:cursor-not-allowed disabled:opacity-45"
                title="Apply preset (undoable with Ctrl+Z)"
              >
                {isApplying && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Apply</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleDefault(preset)}
                className={`rounded border p-1.5 transition ${
                  preset.isDefault
                    ? "border-[#FF6600]/60 bg-[#FF6600]/20 text-[#FF6600] hover:bg-[#FF6600]/30"
                    : "border-[#434343] bg-[#1e1e1e] text-neutral-400 hover:border-[#FF6600]/60 hover:text-amber-200"
                }`}
                title={
                  preset.isDefault
                    ? "Unset Default Preset (New Blank will use factory defaults)"
                    : "Set as Default Preset for New Blank projects"
                }
              >
                <Star className={`h-3.5 w-3.5 ${preset.isDefault ? "fill-[#FF6600]" : ""}`} />
              </button>

              {!preset.builtIn && (
                <>
                  <button
                    type="button"
                    onClick={() => onRequestOverwrite(preset.id)}
                    className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-300 hover:border-[#FF6600] hover:text-amber-200"
                    title="Update preset with current studio settings"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartRename(preset)}
                    className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                    title="Rename preset"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => onDuplicate(preset.id)}
                className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                title={preset.builtIn ? "Save editable copy to My Presets" : "Duplicate preset"}
              >
                <Copy className="h-3.5 w-3.5" />
              </button>

              {!preset.builtIn && (
                <button
                  type="button"
                  onClick={() => onRequestDelete(preset.id)}
                  className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-400 hover:border-red-500/60 hover:text-red-400"
                  title="Delete preset"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
