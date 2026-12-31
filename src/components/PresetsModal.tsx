import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Database,
  Loader2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { AspectRatio, PresetApplyOptions, PresetSummary } from "../shared/types";
import { DEFAULT_PRESET_APPLY_OPTIONS } from "../shared/presets";
import { isStaticWebMode } from "../runtime/environment";
import { FolderLocationBar } from "./FolderLocationBar";
import { PresetCard } from "./PresetCard";

interface PresetsModalProps {
  open: boolean;
  focusSaveOnOpen?: boolean;
  presets: PresetSummary[];
  presetsDir: string;
  defaultPresetsDir: string;
  recentDirs: string[];
  activeRatio: AspectRatio;
  hasAnyBgImage: boolean;
  hasAnyLogoImage: boolean;
  isLoading: boolean;
  isSaving: boolean;
  isApplyingId: string | null;
  isBrowsingDir: boolean;
  onChangePresetsDir: (dir: string) => void;
  onBrowsePresetsDir: () => void;
  onResetPresetsDir: () => void;
  onSavePreset: (params: {
    name: string;
    includeBackgroundImage: boolean;
    includeLogoImage: boolean;
  }) => void;
  onOverwritePreset: (params: {
    id: string;
    name: string;
    includeBackgroundImage: boolean;
    includeLogoImage: boolean;
  }) => void;
  onApplyPreset: (id: string, options: PresetApplyOptions) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDuplicatePreset: (id: string) => void;
  onDeletePreset: (id: string) => void;
  onSetDefaultPreset: (id: string | null) => void;
  onResetToFactoryDefaults: () => void;
  onClose: () => void;
}

export function PresetsModal({
  open,
  focusSaveOnOpen = false,
  presets,
  presetsDir,
  defaultPresetsDir,
  recentDirs,
  activeRatio,
  hasAnyBgImage,
  hasAnyLogoImage,
  isLoading,
  isSaving,
  isApplyingId,
  isBrowsingDir,
  onChangePresetsDir,
  onBrowsePresetsDir,
  onResetPresetsDir,
  onSavePreset,
  onOverwritePreset,
  onApplyPreset,
  onRenamePreset,
  onDuplicatePreset,
  onDeletePreset,
  onSetDefaultPreset,
  onResetToFactoryDefaults,
  onClose,
}: PresetsModalProps) {
  const [newName, setNewName] = useState("");
  const [includeBgImage, setIncludeBgImage] = useState(true);
  const [includeLogoImage, setIncludeLogoImage] = useState(true);

  const [applyOptionsOpen, setApplyOptionsOpen] = useState(false);
  const [applyOptions, setApplyOptions] = useState<PresetApplyOptions>(DEFAULT_PRESET_APPLY_OPTIONS);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const saveInputRef = useRef<HTMLInputElement>(null);
  const latestImageFlagsRef = useRef({ hasAnyBgImage, hasAnyLogoImage });
  latestImageFlagsRef.current = { hasAnyBgImage, hasAnyLogoImage };

  // Reset form/confirmation state ONLY when the modal opens (not when applying a preset changes image flags)
  useEffect(() => {
    if (!open) return;
    setNewName("");
    setIncludeBgImage(latestImageFlagsRef.current.hasAnyBgImage);
    setIncludeLogoImage(latestImageFlagsRef.current.hasAnyLogoImage);
    setRenamingId(null);
    setConfirmOverwriteId(null);
    setConfirmDeleteId(null);
    if (!focusSaveOnOpen) return;
    const focusTimer = window.setTimeout(() => saveInputRef.current?.focus(), 40);
    return () => window.clearTimeout(focusTimer);
  }, [open, focusSaveOnOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (renamingId) {
          setRenamingId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, renamingId, onClose]);

  if (!open) return null;

  const userPresets = presets.filter((p) => !p.builtIn);
  const builtInPresets = presets.filter((p) => p.builtIn);

  const anySectionSelected =
    applyOptions.applyResolution ||
    applyOptions.applyLyrics ||
    Boolean(applyOptions.applyTitleCard) ||
    Boolean(applyOptions.applyEndCard) ||
    applyOptions.applyVisualizer ||
    applyOptions.applyParticles !== false ||
    applyOptions.applyLogo ||
    applyOptions.applyBackground;

  const isDefaultApplyOptions =
    applyOptions.scope === "all" &&
    applyOptions.applyResolution &&
    applyOptions.applyLyrics &&
    applyOptions.applyTitleCard !== false &&
    applyOptions.applyEndCard !== false &&
    applyOptions.applyVisualizer &&
    applyOptions.applyParticles !== false &&
    applyOptions.applyLogo &&
    applyOptions.applyBackground &&
    applyOptions.applyBundledImages;

  const activeSectionsCount = [
    applyOptions.applyResolution,
    applyOptions.applyLyrics,
    Boolean(applyOptions.applyTitleCard),
    Boolean(applyOptions.applyEndCard),
    applyOptions.applyVisualizer,
    applyOptions.applyParticles !== false,
    applyOptions.applyLogo,
    applyOptions.applyBackground,
  ].filter(Boolean).length;

  const applySummaryLabel = isDefaultApplyOptions
    ? "All Views • All Sections"
    : `${applyOptions.scope === "current" ? `${activeRatio} Only` : "All Views"} • ${activeSectionsCount}/8 Sections${
        !applyOptions.applyBundledImages ? " • Keep Images" : ""
      }`;

  const renderCard = (preset: PresetSummary) => (
    <PresetCard
      key={preset.id}
      preset={preset}
      isRenaming={renamingId === preset.id}
      renameValue={renameValue}
      isConfirmingDelete={confirmDeleteId === preset.id}
      isConfirmingOverwrite={confirmOverwriteId === preset.id}
      isApplying={isApplyingId === preset.id}
      isSaving={isSaving}
      canApply={anySectionSelected}
      onChangeRenameValue={setRenameValue}
      onSubmitRename={(id, clean) => {
        onRenamePreset(id, clean);
        setRenamingId(null);
      }}
      onCancelRename={() => setRenamingId(null)}
      onStartRename={(p) => {
        setConfirmDeleteId(null);
        setConfirmOverwriteId(null);
        setRenamingId(p.id);
        setRenameValue(p.name);
      }}
      onRequestDelete={(id) => {
        setConfirmOverwriteId(null);
        setConfirmDeleteId(id);
      }}
      onCancelDelete={() => setConfirmDeleteId(null)}
      onConfirmDelete={(id) => {
        onDeletePreset(id);
        setConfirmDeleteId(null);
      }}
      onRequestOverwrite={(id) => {
        setConfirmDeleteId(null);
        setConfirmOverwriteId(id);
      }}
      onCancelOverwrite={() => setConfirmOverwriteId(null)}
      onConfirmOverwrite={(p) => {
        onOverwritePreset({
          id: p.id,
          name: p.name,
          includeBackgroundImage: hasAnyBgImage && includeBgImage,
          includeLogoImage: hasAnyLogoImage && includeLogoImage,
        });
        setConfirmOverwriteId(null);
      }}
      onApply={(id) => onApplyPreset(id, applyOptions)}
      onToggleDefault={(p) => onSetDefaultPreset(p.isDefault ? null : p.id)}
      onDuplicate={onDuplicatePreset}
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-[#434343] bg-[#242424] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#434343] px-4 py-3">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[#FF6600]" />
            <h2 className="text-sm font-semibold text-white">Studio Presets</h2>
            <span className="rounded bg-[#333] px-2 py-0.5 text-[10px] text-neutral-300">
              {userPresets.length} saved • {builtInPresets.length} built-in
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onResetToFactoryDefaults();
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#2c2c2c] px-2.5 py-1 text-[11px] font-medium text-neutral-200 hover:border-[#FF6600] hover:text-white"
              title="Reset resolution, lyrics style, visualizer, logo & background to factory defaults (undoable)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Factory Defaults
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-neutral-400 hover:bg-[#333] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Presets Folder Location Selector */}
        {isStaticWebMode() ? (
          <div className="flex items-center gap-2 border-b border-[#434343] bg-[#1b1b1b] px-4 py-2 text-[11px] text-neutral-400">
            <Database className="h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
            <span>Custom presets are saved locally in this browser (IndexedDB).</span>
          </div>
        ) : (
          <FolderLocationBar
            label="Presets Folder"
            currentDir={presetsDir}
            defaultDir={defaultPresetsDir}
            defaultShortLabel="presets/"
            recentDirs={recentDirs}
            placeholder="Folder path for saved presets..."
            isBrowsing={isBrowsingDir}
            onChangeDir={onChangePresetsDir}
            onBrowseDir={onBrowsePresetsDir}
            onResetDir={onResetPresetsDir}
          />
        )}

        {/* Save Current Studio as Preset */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = newName.trim();
            if (!clean || isSaving) return;
            onSavePreset({
              name: clean,
              includeBackgroundImage: hasAnyBgImage && includeBgImage,
              includeLogoImage: hasAnyLogoImage && includeLogoImage,
            });
            setNewName("");
          }}
          className="space-y-2 border-b border-[#434343] bg-[#1e1e1e] px-4 py-3 text-xs"
        >
          <div className="flex items-center gap-2">
            <input
              ref={saveInputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Save current resolution, styles, visualizer, logo & background as..."
              className="flex-1 rounded border border-[#434343] bg-[#161616] px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newName.trim() || isSaving}
              className="flex shrink-0 items-center gap-1.5 rounded bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#009200] disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>Save Preset</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-300">
            <label
              className={`flex items-center gap-1.5 select-none ${
                hasAnyLogoImage ? "cursor-pointer" : "cursor-not-allowed opacity-45"
              }`}
              title={
                hasAnyLogoImage
                  ? "Bundle current logo image file inside this preset"
                  : "No logo image is currently loaded"
              }
            >
              <input
                type="checkbox"
                disabled={!hasAnyLogoImage}
                checked={hasAnyLogoImage && includeLogoImage}
                onChange={(e) => setIncludeLogoImage(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#00AA00]"
              />
              <span>Bundle logo image</span>
            </label>

            <label
              className={`flex items-center gap-1.5 select-none ${
                hasAnyBgImage ? "cursor-pointer" : "cursor-not-allowed opacity-45"
              }`}
              title={
                hasAnyBgImage
                  ? "Bundle current background image file inside this preset"
                  : "No background image is currently loaded"
              }
            >
              <input
                type="checkbox"
                disabled={!hasAnyBgImage}
                checked={hasAnyBgImage && includeBgImage}
                onChange={(e) => setIncludeBgImage(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#3771C8]"
              />
              <span>Bundle background image</span>
            </label>

            <span className="text-[10px] text-neutral-500">
              Captures all 16:9, 9:16 &amp; 1:1 views
            </span>
          </div>
        </form>

        {/* Selective Apply Options Collapsible Strip */}
        <div className="border-b border-[#434343] bg-[#1c1c1c] px-4 py-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setApplyOptionsOpen((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-200 hover:text-white"
            >
              {applyOptionsOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
              )}
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#3771C8]" />
              <span>Apply Options</span>
              <span className="rounded border border-[#3a3a3a] bg-[#262626] px-1.5 py-0.5 text-[10px] text-neutral-300">
                {applySummaryLabel}
              </span>
            </button>

            {!isDefaultApplyOptions && (
              <button
                type="button"
                onClick={() => setApplyOptions(DEFAULT_PRESET_APPLY_OPTIONS)}
                className="text-[10px] text-[#3771C8] hover:underline"
              >
                Reset options
              </button>
            )}
          </div>

          {applyOptionsOpen && (
            <div className="mt-2.5 space-y-2.5 border-t border-[#303030] pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                  Target:
                </span>
                <div className="flex overflow-hidden rounded border border-[#434343] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setApplyOptions((prev) => ({ ...prev, scope: "all" }))}
                    className={`px-2.5 py-1 ${
                      applyOptions.scope === "all"
                        ? "bg-[#3771C8] font-medium text-white"
                        : "bg-[#161616] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    All Views (16:9, 9:16, 1:1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyOptions((prev) => ({ ...prev, scope: "current" }))}
                    className={`px-2.5 py-1 ${
                      applyOptions.scope === "current"
                        ? "bg-[#3771C8] font-medium text-white"
                        : "bg-[#161616] text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    Current View Only ({activeRatio})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-neutral-200">
                {(
                  [
                    { key: "applyResolution", label: "Resolution & Ratio" },
                    { key: "applyLyrics", label: "Lyrics Style" },
                    { key: "applyTitleCard", label: "Title Card" },
                    { key: "applyEndCard", label: "End Card" },
                    { key: "applyVisualizer", label: "Visualizer" },
                    { key: "applyParticles", label: "Particles" },
                    { key: "applyLogo", label: "Logo" },
                    { key: "applyBackground", label: "Background" },
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="flex cursor-pointer items-center gap-1.5 select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(applyOptions[item.key])}
                      onChange={(e) =>
                        setApplyOptions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="h-3.5 w-3.5 rounded accent-[#3771C8]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              {(applyOptions.applyLogo || applyOptions.applyBackground) && (
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-300 select-none">
                  <input
                    type="checkbox"
                    checked={applyOptions.applyBundledImages}
                    onChange={(e) =>
                      setApplyOptions((prev) => ({
                        ...prev,
                        applyBundledImages: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 rounded accent-[#FF6600]"
                  />
                  <span>
                    Apply preset&apos;s bundled logo/background images (uncheck to keep your
                    current images)
                  </span>
                </label>
              )}

              {!anySectionSelected && (
                <div className="text-[11px] text-amber-300">
                  Select at least one section above to apply a preset.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Preset Lists */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#3771C8]" />
              <span>Loading presets...</span>
            </div>
          ) : (
            <>
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                    My Presets ({userPresets.length})
                  </h3>
                  <span className="text-[10px] text-neutral-500">
                    Star a preset to auto-apply on New Blank projects
                  </span>
                </div>

                {userPresets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#434343] bg-[#1b1b1b] p-5 text-center">
                    <p className="font-medium text-neutral-300">No saved presets in this folder</p>
                    <p className="mt-1 text-[11px] text-neutral-500">
                      Save your current studio setup above, or copy a built-in starter below.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">{userPresets.map(renderCard)}</div>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                  Built-in Starters ({builtInPresets.length})
                </h3>
                <div className="space-y-2">{builtInPresets.map(renderCard)}</div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
