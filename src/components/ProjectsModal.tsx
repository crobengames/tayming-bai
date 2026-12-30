import { useEffect, useRef, useState } from "react";
import {
  Copy,
  Database,
  Download,
  FilePlus2,
  FolderOpen,
  Loader2,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ProjectSummary } from "../shared/types";
import { isStaticWebMode } from "../runtime/environment";
import { formatUpdatedAt } from "../utils/formatters";
import { FolderLocationBar } from "./FolderLocationBar";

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
  onExportProjectFile?: (id: string) => void;
  onImportProjectFile?: (file: File) => void;
  onNewProject: () => void;
  onClose: () => void;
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
  onExportProjectFile,
  onImportProjectFile,
  onNewProject,
  onClose,
}: ProjectsModalProps) {
  const [saveAsName, setSaveAsName] = useState(suggestedSaveName || "My Lyric Video");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const staticMode = isStaticWebMode();

  useEffect(() => {
    if (open) {
      setSaveAsName(suggestedSaveName || "My Lyric Video");
      setConfirmDeleteId(null);
    }
  }, [open, suggestedSaveName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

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

        {/* Save Folder Selector (server/desktop) or Browser Storage bar (static web) */}
        {staticMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#434343] bg-[#1b1b1b] px-4 py-2 text-[11px] text-neutral-400">
            <div className="flex items-center gap-2">
              <Database className="h-3.5 w-3.5 shrink-0 text-[#3771C8]" />
              <span>Saved in this browser (IndexedDB). Export `.tayming.json` to back up.</span>
            </div>
            {onImportProjectFile && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.tayming.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportProjectFile(file);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center gap-1 rounded border border-[#434343] bg-[#262626] px-2 py-1 text-[11px] font-medium text-neutral-200 hover:border-[#3771C8] hover:text-white"
                >
                  <Upload className="h-3 w-3" />
                  Import File
                </button>
              </>
            )}
          </div>
        ) : (
          <FolderLocationBar
            label="Save Location"
            currentDir={projectsDir}
            defaultDir={defaultProjectsDir}
            defaultShortLabel="projects/"
            recentDirs={recentDirs}
            placeholder="Folder path for saved projects..."
            isBrowsing={isBrowsingDir}
            onChangeDir={onChangeProjectsDir}
            onBrowseDir={onBrowseProjectsDir}
            onResetDir={onResetProjectsDir}
          />
        )}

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
                        {staticMode && onExportProjectFile && (
                          <button
                            type="button"
                            onClick={() => onExportProjectFile(proj.id)}
                            className="rounded border border-[#434343] bg-[#1e1e1e] p-1.5 text-neutral-300 hover:border-[#3771C8] hover:text-white"
                            title="Export project backup (.tayming.json)"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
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
