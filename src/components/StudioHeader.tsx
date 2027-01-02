import { memo } from "react";
import {
  Bookmark,
  Download,
  Film,
  FolderOpen,
  Loader2,
  Redo2,
  Save,
  Settings,
  Undo2,
} from "lucide-react";
import type { AspectRatio, VideoResolution } from "../shared/types";
import { GITHUB_RELEASES_URL, isDesktopApp, isStaticWebMode } from "../runtime/environment";
import { AspectViewSwitcher } from "./AspectViewSwitcher";

interface StudioHeaderProps {
  resolution: VideoResolution;
  activeRatio: AspectRatio;
  customizedByRatio: Record<AspectRatio, boolean>;
  isExportRunning: boolean;
  exportProgress: number;
  activeProjectName: string | null;
  isDirty: boolean;
  saveSuccessNotice: string;
  canUndo: boolean;
  canRedo: boolean;
  isSavingProject: boolean;
  hasApiKey: boolean;
  hasAudio: boolean;
  multiExportEnabled: boolean;
  multiExportCount: number;
  onSelectAspectRatio: (ratio: AspectRatio) => void;
  onCopyViewFrom: (ratio: AspectRatio) => void;
  onResetActiveView: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenPresets: () => void;
  onOpenProjects: () => void;
  onQuickSave: () => void;
  onOpenSettings: () => void;
  onHeaderExport: () => void;
}

export const StudioHeader = memo(function StudioHeader({
  resolution,
  activeRatio,
  customizedByRatio,
  isExportRunning,
  exportProgress,
  activeProjectName,
  isDirty,
  saveSuccessNotice,
  canUndo,
  canRedo,
  isSavingProject,
  hasApiKey,
  hasAudio,
  multiExportEnabled,
  multiExportCount,
  onSelectAspectRatio,
  onCopyViewFrom,
  onResetActiveView,
  onUndo,
  onRedo,
  onOpenPresets,
  onOpenProjects,
  onQuickSave,
  onOpenSettings,
  onHeaderExport,
}: StudioHeaderProps) {
  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-[#434343] bg-[#202020] px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <img
          src={`${import.meta.env.BASE_URL}logo.webp`}
          alt="Tayming Bai"
          className="h-8 w-8 shrink-0 rounded-md object-contain"
        />
        <div className="hidden leading-tight sm:block">
          <h1 className="text-sm font-bold tracking-tight text-white">Tayming Bai</h1>
          <p className="hidden text-[10px] text-neutral-400 lg:block">
            Lyric &amp; Subtitle Video Studio
          </p>
        </div>
        <AspectViewSwitcher
          resolution={resolution}
          activeRatio={activeRatio}
          customizedByRatio={customizedByRatio}
          disabled={isExportRunning}
          onSelectRatio={onSelectAspectRatio}
          onCopyFromRatio={onCopyViewFrom}
          onResetActiveView={onResetActiveView}
        />

        {activeProjectName && (
          <span className="hidden items-center gap-1.5 rounded border border-[#434343] bg-[#181818] px-2 py-0.5 text-[11px] text-neutral-200 md:flex">
            <span className="max-w-[120px] truncate font-medium xl:max-w-[150px]">
              {activeProjectName}
            </span>
            {isDirty && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF6600]" title="Unsaved changes" />
            )}
          </span>
        )}

        {saveSuccessNotice && (
          <span className="hidden truncate rounded bg-[#00AA00]/20 px-2 py-0.5 text-[11px] font-medium text-[#00AA00] md:inline">
            {saveSuccessNotice}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <div className="flex overflow-hidden rounded-md border border-[#434343] bg-[#2b2b2b]">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="flex items-center justify-center px-2 py-1.5 text-neutral-200 transition hover:bg-[#363636] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="flex items-center justify-center border-l border-[#434343] px-2 py-1.5 text-neutral-200 transition hover:bg-[#363636] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenPresets}
          className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2 py-1.5 text-xs text-neutral-200 hover:border-[#FF6600] hover:text-white lg:px-2.5"
          title="Manage & apply studio presets"
          aria-label="Presets"
        >
          <Bookmark className="h-3.5 w-3.5 text-[#FF6600]" />
          <span className="hidden lg:inline">Presets</span>
        </button>

        <button
          type="button"
          onClick={onOpenProjects}
          className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2 py-1.5 text-xs text-neutral-200 hover:border-[#3771C8] hover:text-white lg:px-2.5"
          title="Open or manage projects"
          aria-label="Projects"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Projects</span>
        </button>

        <button
          type="button"
          disabled={isSavingProject}
          onClick={onQuickSave}
          className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition lg:px-2.5 ${
            isDirty
              ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
              : "border-[#434343] bg-[#2b2b2b] text-neutral-200 hover:border-[#3771C8] hover:text-white"
          }`}
          title="Save project (Ctrl+S)"
          aria-label="Save project"
        >
          {isSavingProject ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span className="hidden lg:inline">Save</span>
        </button>

        {isStaticWebMode() && !isDesktopApp() && (
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1.5 rounded-md border border-[#3771C8]/60 bg-[#3771C8]/15 px-2.5 py-1.5 text-xs font-medium text-blue-200 transition hover:bg-[#3771C8]/30 hover:text-white xl:flex"
            title="Download the portable multi-threaded Desktop App (FFmpeg included, works offline)"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Desktop App</span>
          </a>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2 py-1.5 text-xs text-neutral-200 hover:border-[#3771C8] hover:text-white lg:px-2.5"
          title="Studio settings & Gemini API key"
          aria-label="Settings"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Settings</span>
          {!hasApiKey && <span className="h-1.5 w-1.5 rounded-full bg-[#FF6600]" />}
        </button>

        <button
          type="button"
          onClick={onHeaderExport}
          disabled={!isExportRunning && !hasAudio}
          title={
            isExportRunning
              ? "Export in progress — click to view progress"
              : multiExportEnabled && multiExportCount > 1
                ? `Export ${multiExportCount} MP4 videos`
                : "Export MP4 video"
          }
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-45 sm:px-3 ${
            isExportRunning
              ? "bg-[#FF6600] hover:bg-[#e55b00]"
              : "bg-[#00AA00] hover:bg-[#009200]"
          }`}
        >
          {isExportRunning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span className="tabular-nums">
                {Math.max(0, Math.min(100, Math.round(exportProgress)))}%
              </span>
            </>
          ) : (
            <>
              <Film className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {multiExportEnabled && multiExportCount > 1
                  ? `Export ${multiExportCount} MP4s`
                  : "Export MP4"}
              </span>
            </>
          )}
        </button>
      </div>
    </header>
  );
});
