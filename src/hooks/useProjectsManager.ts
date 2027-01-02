import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import {
  normalizeTitleCardText,
  type ExportConfig,
  type LoadedPresetResponse,
  type LoadedProjectResponse,
  type LyricCue,
  type ProjectsListResponse,
  type ProjectSummary,
  type TitleCardText,
} from "../shared/types";
import {
  ASPECT_RATIOS,
  createInitialAspectViewsSnapshot,
  type AspectViewsSnapshotMap,
} from "../shared/aspectViews";
import { deepEqual } from "../shared/deepEqual";
import { applyPresetToState, DEFAULT_PRESET_APPLY_OPTIONS } from "../shared/presets";
import { errorMessage } from "../api/client";
import {
  exportBrowserProjectBundle,
  importBrowserProjectBundle,
} from "../browser/indexedDbStore";
import {
  browseProjectsDirRequest,
  changeProjectsDirRequest,
  deleteProjectRequest,
  duplicateProjectRequest,
  fetchProjectById,
  fetchProjectsList,
  saveProjectRequest,
} from "../api/projectsApi";
import {
  buildViewsFromLoadedProject,
  serializeViewsForSave,
} from "../utils/editorHelpers";
import { areAspectViewsEqual, type EditorSnapshot } from "./useEditorHistory";
import { DEFAULT_DRAFT } from "./useProjectDraft";

interface SavedProjectComparable {
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  titleCardText: TitleCardText;
  endCardText: TitleCardText;
  exportConfig: ExportConfig;
  audioId: string | null;
  views: AspectViewsSnapshotMap;
}

function areSavedProjectComparablesEqual(
  a: SavedProjectComparable,
  b: SavedProjectComparable
): boolean {
  if (
    a.audioId !== b.audioId ||
    a.pastedLyrics !== b.pastedLyrics ||
    a.languageCode !== b.languageCode ||
    a.customLanguage !== b.customLanguage ||
    !deepEqual(a.titleCardText, b.titleCardText) ||
    !deepEqual(a.endCardText, b.endCardText) ||
    !deepEqual(a.exportConfig, b.exportConfig) ||
    !deepEqual(a.cues, b.cues)
  ) {
    return false;
  }
  for (const ratio of ASPECT_RATIOS) {
    if (!areAspectViewsEqual(a.views[ratio], b.views[ratio])) return false;
  }
  return true;
}

interface UseProjectsManagerParams {
  initialActiveProjectId: string | null;
  initialActiveProjectName: string | null;
  editor: EditorSnapshot;
  resetEditorHistory: (updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)) => void;
  replaceEditorPresent: (
    updater: EditorSnapshot | ((prev: EditorSnapshot) => EditorSnapshot)
  ) => void;
  defaultPresetId: string | null;
  loadDefaultPresetCached: (id: string) => Promise<LoadedPresetResponse | null>;
  onResetPlayback: (durationSec?: number) => void;
  onProjectSwitched?: () => void;
  onSchedulePlaybackRestore: () => void;
  onClearExportUi: () => void;
  onLyricsStatus: (msg: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

function buildComparableFromLoadedProject(
  loaded: LoadedProjectResponse
): SavedProjectComparable {
  const loadedViews = buildViewsFromLoadedProject(loaded);
  return {
    cues: loaded.project.cues || [],
    pastedLyrics: loaded.project.pastedLyrics || "",
    languageCode: loaded.project.languageCode || DEFAULT_DRAFT.languageCode,
    customLanguage: loaded.project.customLanguage || "",
    titleCardText: normalizeTitleCardText(loaded.project.titleCardText),
    endCardText: normalizeTitleCardText(loaded.project.endCardText),
    exportConfig: loaded.project.exportConfig,
    audioId: loaded.audioAsset?.id ?? null,
    views: loadedViews,
  };
}

export function useProjectsManager(params: UseProjectsManagerParams) {
  const [activeProjectId, setActiveProjectId] = useState<string | null>(
    params.initialActiveProjectId
  );
  const [activeProjectName, setActiveProjectName] = useState<string | null>(
    params.initialActiveProjectName
  );
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<ProjectSummary[]>([]);
  const [projectsDir, setProjectsDir] = useState("");
  const [defaultProjectsDir, setDefaultProjectsDir] = useState("");
  const [recentProjectDirs, setRecentProjectDirs] = useState<string[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isBrowsingDir, setIsBrowsingDir] = useState(false);
  const [lastSavedComparable, setLastSavedComparable] = useState<SavedProjectComparable | null>(
    null
  );

  const paramsRef = useRef(params);
  paramsRef.current = params;

  const { editor } = params;
  const deferredEditor = useDeferredValue(editor);

  const isDirty = useMemo(() => {
    if (!activeProjectId || !lastSavedComparable) {
      return Boolean(
        editor.audioAsset ||
          editor.cues.length > 0 ||
          editor.pastedLyrics.trim() ||
          editor.titleCardText.title.trim() ||
          editor.titleCardText.subtext.trim() ||
          editor.endCardText.title.trim() ||
          editor.endCardText.subtext.trim() ||
          ASPECT_RATIOS.some((r) => editor.views[r].customized)
      );
    }
    return !areSavedProjectComparablesEqual(
      {
        cues: deferredEditor.cues,
        pastedLyrics: deferredEditor.pastedLyrics,
        languageCode: deferredEditor.languageCode,
        customLanguage: deferredEditor.customLanguage,
        titleCardText: deferredEditor.titleCardText,
        endCardText: deferredEditor.endCardText,
        exportConfig: deferredEditor.exportConfig,
        audioId: deferredEditor.audioAsset?.id ?? null,
        views: deferredEditor.views,
      },
      lastSavedComparable
    );
  }, [
    activeProjectId,
    lastSavedComparable,
    deferredEditor,
    editor.audioAsset,
    editor.cues.length,
    editor.pastedLyrics,
    editor.titleCardText.title,
    editor.titleCardText.subtext,
    editor.endCardText.title,
    editor.endCardText.subtext,
    editor.views,
  ]);

  const applyProjectsListResponse = useCallback((data: ProjectsListResponse) => {
    setSavedProjects(data.projects || []);
    if (data.projectsDir) setProjectsDir(data.projectsDir);
    if (data.defaultProjectsDir) setDefaultProjectsDir(data.defaultProjectsDir);
    if (Array.isArray(data.recentDirs)) setRecentProjectDirs(data.recentDirs);
  }, []);

  const refreshProjectsList = useCallback(async () => {
    setIsLoadingProjects(true);
    try {
      const data = await fetchProjectsList();
      applyProjectsListResponse(data);
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to load saved projects."));
    } finally {
      setIsLoadingProjects(false);
    }
  }, [applyProjectsListResponse]);

  const markProjectHydrated = useCallback((loaded: LoadedProjectResponse) => {
    setActiveProjectId(loaded.project.id);
    setActiveProjectName(loaded.project.name);
    setLastSavedComparable(buildComparableFromLoadedProject(loaded));
  }, []);

  const clearActiveProject = useCallback(() => {
    setActiveProjectId(null);
    setActiveProjectName(null);
    setLastSavedComparable(null);
  }, []);

  const handleChangeProjectsDir = useCallback(
    async (dir: string | null) => {
      setIsLoadingProjects(true);
      paramsRef.current.onError("");
      try {
        const data = await changeProjectsDirRequest(dir);
        applyProjectsListResponse(data);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to update save folder."));
      } finally {
        setIsLoadingProjects(false);
      }
    },
    [applyProjectsListResponse]
  );

  const handleBrowseProjectsDir = useCallback(async () => {
    setIsBrowsingDir(true);
    paramsRef.current.onError("");
    try {
      const data = await browseProjectsDirRequest();
      if (data.error) {
        paramsRef.current.onError(data.error);
      } else if (!data.cancelled) {
        applyProjectsListResponse(data as ProjectsListResponse);
      }
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to open folder picker."));
    } finally {
      setIsBrowsingDir(false);
    }
  }, [applyProjectsListResponse]);

  const applyLoadedProject = useCallback((loaded: LoadedProjectResponse) => {
    const p = paramsRef.current;
    const { project, audioAsset: a } = loaded;
    setActiveProjectId(project.id);
    setActiveProjectName(project.name);
    p.onClearExportUi();

    const nextViews = buildViewsFromLoadedProject(loaded);
    p.resetEditorHistory({
      audioAsset: a,
      cues: project.cues || [],
      pastedLyrics: project.pastedLyrics || "",
      languageCode: project.languageCode || DEFAULT_DRAFT.languageCode,
      customLanguage: project.customLanguage || "",
      titleCardText: normalizeTitleCardText(project.titleCardText),
      endCardText: normalizeTitleCardText(project.endCardText),
      exportConfig: project.exportConfig,
      views: nextViews,
    });
    p.onResetPlayback(a?.durationSec || 0);
    p.onProjectSwitched?.();
    p.onLyricsStatus(`Loaded project "${project.name}".`);
    setLastSavedComparable(buildComparableFromLoadedProject(loaded));
  }, []);

  const applySavedProject = useCallback((loaded: LoadedProjectResponse) => {
    const p = paramsRef.current;
    const { project, audioAsset: a } = loaded;
    const audioUrlChanged = (a?.url ?? null) !== (p.editor.audioAsset?.url ?? null);

    if (audioUrlChanged && a) {
      p.onSchedulePlaybackRestore();
    }

    setActiveProjectId(project.id);
    setActiveProjectName(project.name);

    const nextViews = buildViewsFromLoadedProject(loaded);
    p.replaceEditorPresent((prev) => ({
      ...prev,
      audioAsset: audioUrlChanged || a?.id !== prev.audioAsset?.id ? a : prev.audioAsset,
      views: nextViews,
    }));

    setLastSavedComparable(buildComparableFromLoadedProject(loaded));
  }, []);

  const persistProjectToServer = useCallback(
    async (name: string, targetId: string | null) => {
      const p = paramsRef.current;
      const e = p.editor;
      const activeView = e.views[e.exportConfig.aspectRatio];
      setIsSavingProject(true);
      p.onError("");
      try {
        const loaded = await saveProjectRequest(
          {
            name,
            languageCode: e.languageCode,
            customLanguage: e.customLanguage,
            pastedLyrics: e.pastedLyrics,
            cues: e.cues,
            titleCardText: e.titleCardText,
            endCardText: e.endCardText,
            background: activeView.background,
            particles: activeView.particles,
            logo: activeView.logo,
            style: activeView.style,
            visualizer: activeView.visualizer,
            titleCard: activeView.titleCard,
            endCard: activeView.endCard,
            layerOrder: activeView.layerOrder,
            exportConfig: e.exportConfig,
            views: serializeViewsForSave(e.views),
            audioAssetId: e.audioAsset?.id,
          },
          targetId
        );
        applySavedProject(loaded);
        p.onNotice(`Saved "${loaded.project.name}"`);
        void refreshProjectsList();
        setProjectsOpen(false);
      } catch (err) {
        p.onError(errorMessage(err, "Failed to save project."));
      } finally {
        setIsSavingProject(false);
      }
    },
    [applySavedProject, refreshProjectsList]
  );

  const handleQuickSave = useCallback(async () => {
    if (isSavingProject) return;
    if (activeProjectId && activeProjectName) {
      await persistProjectToServer(activeProjectName, activeProjectId);
    } else {
      void refreshProjectsList();
      setProjectsOpen(true);
    }
  }, [activeProjectId, activeProjectName, isSavingProject, persistProjectToServer, refreshProjectsList]);

  const handleOpenProject = useCallback(
    async (id: string) => {
      setIsLoadingProjects(true);
      paramsRef.current.onError("");
      try {
        const loaded = await fetchProjectById(id);
        applyLoadedProject(loaded);
        setProjectsOpen(false);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to open project."));
      } finally {
        setIsLoadingProjects(false);
      }
    },
    [applyLoadedProject]
  );

  const handleDuplicateProject = useCallback(
    async (id: string) => {
      paramsRef.current.onError("");
      try {
        const loaded = await duplicateProjectRequest(id);
        void refreshProjectsList();
        paramsRef.current.onNotice(`Duplicated "${loaded.project.name}"`);
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to duplicate project."));
      }
    },
    [refreshProjectsList]
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      paramsRef.current.onError("");
      try {
        await deleteProjectRequest(id);
        if (activeProjectId === id) {
          clearActiveProject();
        }
        void refreshProjectsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to delete project."));
      }
    },
    [activeProjectId, clearActiveProject, refreshProjectsList]
  );

  const handleNewBlankProject = useCallback(async () => {
    const p = paramsRef.current;
    clearActiveProject();
    p.onClearExportUi();

    const blankBase: EditorSnapshot = {
      audioAsset: null,
      cues: [] as LyricCue[],
      pastedLyrics: "",
      languageCode: DEFAULT_DRAFT.languageCode,
      customLanguage: "",
      titleCardText: { ...DEFAULT_DRAFT.titleCardText },
      endCardText: { ...DEFAULT_DRAFT.endCardText },
      exportConfig: { ...DEFAULT_DRAFT.exportConfig },
      views: createInitialAspectViewsSnapshot(),
    };

    p.resetEditorHistory(blankBase);
    p.onResetPlayback(0);
    p.onProjectSwitched?.();
    p.onLyricsStatus("");

    if (p.defaultPresetId) {
      const loaded = await p.loadDefaultPresetCached(p.defaultPresetId);
      if (loaded) {
        p.resetEditorHistory({
          ...blankBase,
          ...applyPresetToState(blankBase, loaded, DEFAULT_PRESET_APPLY_OPTIONS),
        });
        p.onNotice(`New project using "${loaded.preset.name}"`);
      }
    }
  }, [clearActiveProject]);

  const handleExportProjectFile = useCallback(async (id: string) => {
    paramsRef.current.onError("");
    try {
      const { fileName, json } = await exportBrowserProjectBundle(id);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      paramsRef.current.onNotice(`Exported "${fileName}"`);
    } catch (err) {
      paramsRef.current.onError(errorMessage(err, "Failed to export project file."));
    }
  }, []);

  const handleImportProjectFile = useCallback(
    async (file: File) => {
      paramsRef.current.onError("");
      try {
        const text = await file.text();
        const loaded = await importBrowserProjectBundle(text);
        applyLoadedProject(loaded);
        setProjectsOpen(false);
        void refreshProjectsList();
      } catch (err) {
        paramsRef.current.onError(errorMessage(err, "Failed to import project file."));
      }
    },
    [applyLoadedProject, refreshProjectsList]
  );

  return {
    activeProjectId,
    activeProjectName,
    projectsOpen,
    setProjectsOpen,
    savedProjects,
    projectsDir,
    defaultProjectsDir,
    recentProjectDirs,
    isLoadingProjects,
    isSavingProject,
    isBrowsingDir,
    isDirty,
    refreshProjectsList,
    markProjectHydrated,
    clearActiveProject,
    handleChangeProjectsDir,
    handleBrowseProjectsDir,
    persistProjectToServer,
    handleQuickSave,
    handleOpenProject,
    handleDuplicateProject,
    handleDeleteProject,
    handleExportProjectFile,
    handleImportProjectFile,
    handleNewBlankProject,
  };
}
