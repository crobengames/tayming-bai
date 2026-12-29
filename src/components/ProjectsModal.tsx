import { useEffect, useState } from "react";
import {
  Copy,
  FilePlus2,
  Folder,
  FolderOpen,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { ProjectSummary } from "../shared/types";

interface ProjectsModalProps {
  open: boolean;
  projects: ProjectSummary[];
  projectsDir: string;
  defaultProjectsDir: string;
  recentDirs: string[];
  activeProjectId: string | null;
  activeProjectName: string | null;
  isLoading: boolean;
  isSaving: boolean;
  isBrowsingDir: boolean;
  suggestedSaveName: string;
  onChangeProjectsDir: (dir: string) => void;
  onBrowseProjectsDir: () => void;
  onResetProjectsDir: () => void;
  onSaveAs: (name: string) => void;
  onOpenProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onNewProject: () => void;
  onClose: () => void;
}

function formatUpdatedAt(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function ProjectsModal({
  open,
  projects,
  projectsDir,
  defaultProjectsDir,
  recentDirs,
  activeProjectId,
  activeProjectName,
  isLoading,
  isSaving,
  isBrowsingDir,
  suggestedSaveName,
  onChangeProjectsDir,
  onBrowseProjectsDir,
  onResetProjectsDir,
  onSaveAs,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onNewProject,
  onClose,
}: ProjectsModalProps) {
  const [saveAsName, setSaveAsName] = useState(suggestedSaveName || "My Lyric Video");
  const [dirInput, setDirInput] = useState(projectsDir);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSaveAsName(suggestedSaveName || "My Lyric Video");
      setDirInput(projectsDir);
      setConfirmDeleteId(null);
    }
  }, [open, suggestedSaveName, projectsDir]);

  if (!open) return null;

  const isCustomDir =
    Boolean(projectsDir && defaultProjectsDir) &&
    projectsDir.toLowerCase() !== defaultProjectsDir.toLowerCase();
  const dirChanged = dirInput.trim() !== "" && dirInput.trim() !== projectsDir;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-[#434343] bg-[#242424] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#434343] px-4 py-3">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-[#3771C8]" />
            <h2 className="text-sm font-semibold text-white">Saved Projects</h2>
            {activeProjectName && (
              <span className="rounded bg-[#333] px-2 py-0.5 text-[10px] text-neutral-300">
                Open: {activeProjectName}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onNewProject();
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#2c2c2c] px-2.5 py-1 text-[11px] font-medium text-neutral-200 hover:border-[#FF6600] hover:text-white"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New Blank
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

        {/* Save Folder Selector */}
        <div className="space-y-2 border-b border-[#434343] bg-[#1a1a1a] px-4 py-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              <Folder className="h-3.5 w-3.5 text-[#FF6600]" />
              <span>Save Location</span>
            </div>
            {isCustomDir && (
              <button
                type="button"
                onClick={onResetProjectsDir}
                className="flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                title="Reset to default projects folder"
              >
                <RotateCcw className="h-3 w-3" />
                Use Default
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={dirInput}
              onChange={(e) => setDirInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && dirChanged) {
                  e.preventDefault();
                  onChangeProjectsDir(dirInput.trim());
                }
              }}
              placeholder="Folder path for saved projects..."
              className="min-w-0 flex-1 rounded border border-[#434343] bg-[#141414] px-2.5 py-1.5 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none"
            />
            {dirChanged && (
              <button
                type="button"
                onClick={() => onChangeProjectsDir(dirInput.trim())}
                className="shrink-0 rounded bg-[#3771C8] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2f62b0]"
              >
                Apply
              </button>
            )}
            <button
              type="button"
              disabled={isBrowsingDir}
              onClick={onBrowseProjectsDir}
              className="flex shrink-0 items-center gap-1 rounded border border-[#434343] bg-[#2a2a2a] px-2.5 py-1.5 text-[11px] font-medium text-neutral-100 hover:border-[#3771C8] hover:text-white disabled:opacity-50"
              title="Choose folder on your computer"
            >
              {isBrowsingDir ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" />
              )}
              <span>Browse...</span>
            </button>
          </div>

          {recentDirs.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="text-[10px] text-neutral-500">Recent:</span>
              {recentDirs.map((dir) => {
                const isCurrent = dir.toLowerCase() === projectsDir.toLowerCase();
                const isDef = dir.toLowerCase() === defaultProjectsDir.toLowerCase();
                const shortName = isDef
                  ? "Default (projects/)"
                  : dir.split(/[\\/]/).filter(Boolean).slice(-2).join("\\") || dir;
                return (
                  <button
                    key={dir}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => onChangeProjectsDir(dir)}
                    title={dir}
                    className={`max-w-[180px] truncate rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                      isCurrent
                        ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200"
                        : "border-[#383838] bg-[#222] text-neutral-400 hover:border-[#555] hover:text-neutral-200"
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Save As bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!saveAsName.trim() || isSaving) return;
            onSaveAs(saveAsName.trim());
          }}
          className="flex items-center gap-2 border-b border-[#434343] bg-[#1e1e1e] px-4 py-3"
        >
          <input
            type="text"
            value={saveAsName}
            onChange={(e) => setSaveAsName(e.target.value)}
            placeholder="Project name..."
            className="flex-1 rounded border border-[#434343] bg-[#161616] px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!saveAsName.trim() || isSaving}
            className="flex items-center gap-1.5 rounded bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#009200] disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{activeProjectId ? "Save As Copy" : "Save Project"}</span>
          </button>
        </form>

        {/* Project list */}
        <div className="flex-1 space-y-2 overflow-y-auto p-4 text-xs">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin text-[#3771C8]" />
              <span>Loading saved projects...</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#434343] bg-[#1b1b1b] p-8 text-center">
              <p className="font-medium text-neutral-300">No saved projects in this folder</p>
              <p className="mt-1 text-[11px] text-neutral-500">
                Save your current workspace above or choose another folder above to open existing
                projects.
              </p>
            </div>
          ) : (
            projects.map((proj) => {
              const isActive = proj.id === activeProjectId;
              const isConfirming = confirmDeleteId === proj.id;

              return (
                <div
                  key={proj.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border p-3 transition ${
                    isActive
                      ? "border-[#3771C8] bg-[#3771C8]/12"
                      : "border-[#434343] bg-[#2a2a2a] hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-white">{proj.name}</span>
                      {isActive && (
                        <span className="rounded bg-[#3771C8] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                          Open
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                      <span>{proj.audioName || "No audio"}</span>
                      <span>•</span>
                      <span>{proj.cueCount} cues</span>
                      <span>•</span>
                      <span className="font-mono">
                        {proj.resolution}{" "}
                        {proj.customizedRatios && proj.customizedRatios.length > 1
                          ? proj.customizedRatios.join(" + ")
                          : proj.aspectRatio}
                      </span>
                      <span>•</span>
                      <span>{formatUpdatedAt(proj.updatedAt)}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteProject(proj.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-[#434343] bg-[#1e1e1e] px-2 py-1 text-[11px] text-neutral-300"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj.id)}
                          className="rounded bg-[#3771C8] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#2f62b0]"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateProject(proj.id)}
                          className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                          title="Duplicate project"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-400 hover:border-red-500/60 hover:text-red-400"
                          title="Delete project"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
