import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, ListMusic, Music, Palette, PanelLeftClose, PanelRightClose } from "lucide-react";
import {
  DEFAULT_GEMINI_MODEL,
  needsTextAudioEnergy,
  resolveBackgroundClips,
  type AppServerConfig,
  type BackgroundClip,
  type LyricCue,
} from "./shared/types";
import {
  ASPECT_RATIOS,
  updateActiveAspectView,
  type AspectViewBase,
  type AspectViewSnapshot,
  type AspectViewsMap,
} from "./shared/aspectViews";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  resolveClipCues,
  resolveExportTrimRange,
  resolveMasterTimeline,
  type MasterTimelineBounds,
} from "./shared/exportTiming";
import { applyOffset } from "./shared/subtitles";
import {
  resolveEndCardTiming,
  resolveExportDeadAir,
  resolveTitleCardTiming,
  shiftCuesByDelay,
} from "./shared/titleCard";
import type { BrowserCapabilities } from "./runtime/environment";
import { buildViewsFromDraft, patchExportConfig } from "./utils/editorHelpers";
import {
  hasSavedDraft,
  loadInitialDraft,
  useClientSettings,
  useDebouncedDraftSave,
  useTimelineSnapPreference,
  useTimelineTrackLocks,
} from "./hooks/useProjectDraft";
import { useEditorHistory, type CommitOptions } from "./hooks/useEditorHistory";
import { useAudioPlayback } from "./hooks/useAudioPlayback";
import { useAudioVisualizerData } from "./hooks/useAudioVisualizerData";
import { useAudioWaveform } from "./hooks/useAudioWaveform";
import { useAvailableFonts } from "./hooks/useAvailableFonts";
import { useCardActions } from "./hooks/useCardActions";
import { useEditorActions } from "./hooks/useEditorActions";
import { useExportManager } from "./hooks/useExportManager";
import { useWindowFileDropGuard } from "./hooks/useFileDropZone";
import { useLyricsJobs } from "./hooks/useLyricsJobs";
import { useMediaUploads } from "./hooks/useMediaUploads";
import { usePresetsManager } from "./hooks/usePresetsManager";
import type { PreviewZoomActions } from "./hooks/usePreviewZoom";
import { useProjectsManager } from "./hooks/useProjectsManager";
import { useSidebarLayout } from "./hooks/useSidebarLayout";
import { useStudioBootHydration } from "./hooks/useStudioBootHydration";
import { useStudioShortcuts } from "./hooks/useStudioShortcuts";
import { BrowserSupportBanner } from "./components/BrowserSupportBanner";
import { CueEditor } from "./components/CueEditor";
import { ExportNotificationToast } from "./components/ExportNotificationToast";
import { ExportPanel, type ExportScrollRequest } from "./components/ExportPanel";
import { MediaPanel } from "./components/MediaPanel";
import { PresetsModal } from "./components/PresetsModal";
import { PreviewCanvas } from "./components/PreviewCanvas";
import { ProjectsModal } from "./components/ProjectsModal";
import { SettingsModal } from "./components/SettingsModal";
import { StudioHeader } from "./components/StudioHeader";
import { StylePanel, type StyleSubTab } from "./components/StylePanel";

type LeftTab = "inputs" | "lyrics";
type RightTab = "style" | "export";

const LEFT_TABS: Array<{ id: LeftTab; label: string; icon: typeof Music }> = [
  { id: "inputs", label: "Inputs", icon: Music },
  { id: "lyrics", label: "Lyrics", icon: ListMusic },
];

const RIGHT_TABS: Array<{ id: RightTab; label: string; icon: typeof Palette }> = [
  { id: "style", label: "Style", icon: Palette },
  { id: "export", label: "Export", icon: Film },
];

export default function App() {
  useAvailableFonts();
  const hadInitialDraft = useMemo(() => hasSavedDraft(), []);
  const initialDraft = useMemo(() => loadInitialDraft(), []);

  const [serverConfig, setServerConfig] = useState<AppServerConfig>({
    hasEnvApiKey: false,
    defaultModel: DEFAULT_GEMINI_MODEL,
    ffmpegAvailable: true,
    ffprobeAvailable: true,
  });
  const [browserCapabilities, setBrowserCapabilities] = useState<BrowserCapabilities | null>(null);
  const [browserBannerDismissed, setBrowserBannerDismissed] = useState(false);
  const { settings, setSettings } = useClientSettings(serverConfig.defaultModel);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTab>("inputs");
  const [rightTab, setRightTab] = useState<RightTab>("style");
  const [styleSubTab, setStyleSubTab] = useState<StyleSubTab>("lyrics");
  const [toastError, setToastError] = useState("");
  const [saveSuccessNotice, setSaveSuccessNotice] = useState("");
  const [exportScrollRequest, setExportScrollRequest] = useState<ExportScrollRequest | null>(null);
  const exportScrollIdRef = useRef(0);
  const previewZoomActionsRef = useRef<PreviewZoomActions | null>(null);

  const [previewParticlesMotion, setPreviewParticlesMotion] = useState(false);
  const [previewTextMotion, setPreviewTextMotion] = useState(false);
  const [selectedBgClipId, setSelectedBgClipId] = useState<string | null>(null);
  const [selectedTitleBlockId, setSelectedTitleBlockId] = useState<string>("title");
  const [selectedEndBlockId, setSelectedEndBlockId] = useState<string>("title");
  const [titleCardPinPreview, setTitleCardPinPreview] = useState(true);
  const [endCardPinPreview, setEndCardPinPreview] = useState(true);

  const [isLengthLocked, setIsLengthLocked] = useState(false);
  const [lockedLengthSec, setLockedLengthSec] = useState(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
  const { timelineSnapEnabled, toggleTimelineSnap } = useTimelineSnapPreference();
  const { trackLocks, toggleTrackLock } = useTimelineTrackLocks();
  const sidebarLayout = useSidebarLayout();

  const [isHydratingMedia, setIsHydratingMedia] = useState(
    Boolean(
      initialDraft.audioAssetId ||
        initialDraft.activeProjectId ||
        ASPECT_RATIOS.some(
          (r) =>
            initialDraft.views[r].background.imageAssetId || initialDraft.views[r].logo.assetId
        )
    )
  );

  const {
    present: editor,
    canUndo,
    canRedo,
    commit: commitEditor,
    undo: handleUndo,
    redo: handleRedo,
    reset: resetEditorHistory,
    replacePresent: replaceEditorPresent,
    beginTransaction: beginHistoryTransaction,
    endTransaction: endHistoryTransaction,
  } = useEditorHistory({
    audioAsset: null,
    cues: initialDraft.cues,
    pastedLyrics: initialDraft.pastedLyrics,
    languageCode: initialDraft.languageCode,
    customLanguage: initialDraft.customLanguage,
    titleCardText: initialDraft.titleCardText,
    endCardText: initialDraft.endCardText,
    exportConfig: initialDraft.exportConfig,
    views: buildViewsFromDraft(initialDraft.views),
  });

  const editorRef = useRef(editor);
  editorRef.current = editor;

  const {
    audioAsset,
    cues,
    pastedLyrics,
    languageCode,
    customLanguage,
    titleCardText,
    endCardText,
    exportConfig,
    views,
  } = editor;
  const activeView = views[exportConfig.aspectRatio];
  const {
    bgAsset,
    bgAssets,
    logoAsset,
    charBgAssets,
    background,
    particles,
    logo,
    style,
    visualizer,
    titleCard,
    endCard,
    layerOrder,
  } = activeView;

  const commitActiveView = useCallback(
    (
      updater: (prevView: AspectViewSnapshot) => AspectViewSnapshot,
      options?: CommitOptions
    ) => {
      commitEditor(
        (prev) => ({
          ...prev,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, updater),
        }),
        options
      );
    },
    [commitEditor]
  );

  useEffect(() => {
    setIsLengthLocked(false);
  }, [audioAsset?.id]);

  useEffect(() => {
    if (!toastError) return;
    const t = window.setTimeout(() => setToastError(""), 7000);
    return () => window.clearTimeout(t);
  }, [toastError]);

  useEffect(() => {
    if (!saveSuccessNotice) return;
    const t = window.setTimeout(() => setSaveSuccessNotice(""), 3000);
    return () => window.clearTimeout(t);
  }, [saveSuccessNotice]);

  // Playback engine & audio analysis (Master Timeline Timebase)
  const masterBoundsRef = useRef<MasterTimelineBounds>(
    resolveMasterTimeline({
      trimRange: resolveExportTrimRange({ totalDurationSec: 0 }),
      introDeadAirSec: 0,
      outroDeadAirSec: 0,
    })
  );
  const playback = useAudioPlayback({
    audioAsset,
    exportConfig,
    masterBoundsRef,
    onError: setToastError,
  });

  const needsVisualizerTrack = useMemo(
    () =>
      Boolean(
        visualizer.enabled ||
          (particles.enabled && particles.audioReactivity > 0.001) ||
          needsTextAudioEnergy({ style, titleCard, endCard })
      ),
    [visualizer.enabled, particles.enabled, particles.audioReactivity, style, titleCard, endCard]
  );

  const { peaks: waveformPeaks, isLoading: isWaveformLoading } = useAudioWaveform(audioAsset);
  const { track: visualizerTrack } = useAudioVisualizerData(audioAsset, needsVisualizerTrack);

  // Gemini lyrics jobs (never auto-switch tabs; cue count badge + inline link signal readiness)
  const handleCuesReady = useCallback(
    (nextCues: LyricCue[]) => {
      commitEditor((prev) => ({ ...prev, cues: nextCues }));
    },
    [commitEditor]
  );

  const handleOpenLeftInputs = useCallback(() => setLeftTab("inputs"), []);
  const handleOpenLeftLyrics = useCallback(() => setLeftTab("lyrics"), []);

  const lyricsJobs = useLyricsJobs({
    audioAsset,
    languageCode,
    customLanguage,
    pastedLyrics,
    apiKey: settings.apiKey,
    model: settings.model || serverConfig.defaultModel,
    speed: settings.speed || "fast",
    enableFallback: settings.enableFallback !== false,
    onCuesReady: handleCuesReady,
    onError: setToastError,
  });

  // Presets & Exports & Projects managers
  const getEditor = useCallback(() => editorRef.current, []);
  const getTargetDurationSec = useCallback(() => {
    const dur = masterBoundsRef.current.masterDurationSec;
    return dur > 0 ? dur : undefined;
  }, []);

  const presetsMgr = usePresetsManager({
    getEditor,
    getTargetDurationSec,
    commitEditor,
    onNotice: setSaveSuccessNotice,
    onError: setToastError,
  });

  const handleUpdateOutputName = useCallback(
    (name: string) => {
      commitEditor((prev) => ({
        ...prev,
        exportConfig: patchExportConfig(prev.exportConfig, { outputName: name }),
      }));
    },
    [commitEditor]
  );

  const activateExportTab = useCallback(() => {
    setRightTab("export");
    sidebarLayout.openRight();
  }, [sidebarLayout.openRight]);

  const requestExportScroll = useCallback(
    (target: "progress" | "overwrite") => {
      setRightTab("export");
      sidebarLayout.openRight();
      exportScrollIdRef.current += 1;
      setExportScrollRequest({ id: exportScrollIdRef.current, target });
    },
    [sidebarLayout.openRight]
  );

  const handleExportStartedScroll = useCallback(
    () => requestExportScroll("progress"),
    [requestExportScroll]
  );
  const handleOverwritePromptedScroll = useCallback(
    () => requestExportScroll("overwrite"),
    [requestExportScroll]
  );
  const handleClearExportScrollRequest = useCallback(() => {
    setExportScrollRequest(null);
  }, []);

  const exportMgr = useExportManager({
    audioAsset,
    cues,
    titleCardText,
    endCardText,
    exportConfig,
    views,
    defaultArtist: settings.defaultArtist,
    onUpdateOutputName: handleUpdateOutputName,
    onActivateExportTab: activateExportTab,
    onExportStarted: handleExportStartedScroll,
    onOverwritePrompted: handleOverwritePromptedScroll,
    onError: setToastError,
  });

  const projectsMgr = useProjectsManager({
    initialActiveProjectId: initialDraft.activeProjectId ?? null,
    initialActiveProjectName: initialDraft.activeProjectName ?? null,
    editor,
    resetEditorHistory,
    replaceEditorPresent,
    defaultPresetId: presetsMgr.defaultPresetId,
    loadDefaultPresetCached: presetsMgr.loadDefaultPresetCached,
    onResetPlayback: playback.resetPlayback,
    onProjectSwitched: () => previewZoomActionsRef.current?.resetZoom(),
    onSchedulePlaybackRestore: playback.schedulePlaybackRestore,
    onClearExportUi: exportMgr.clearExportUi,
    onLyricsStatus: lyricsJobs.setLyricsStatusMessage,
    onNotice: setSaveSuccessNotice,
    onError: setToastError,
  });

  // Boot hydration (server config, browser capabilities, export dir, presets, saved media/project)
  useStudioBootHydration({
    hadInitialDraft,
    initialDraft,
    resetEditorHistory,
    setServerConfig,
    setBrowserCapabilities,
    setIsHydratingMedia,
    applyExportLocationInfo: exportMgr.applyExportLocationInfo,
    applyPresetsListResponse: presetsMgr.applyPresetsListResponse,
    loadDefaultPresetCached: presetsMgr.loadDefaultPresetCached,
    markProjectHydrated: projectsMgr.markProjectHydrated,
    clearActiveProject: projectsMgr.clearActiveProject,
    setDuration: playback.setDuration,
    onError: setToastError,
  });

  // Auto-save draft locally
  const draftSnapshot = useMemo(() => {
    const serializedViews = {} as AspectViewsMap<AspectViewBase>;
    for (const ratio of ASPECT_RATIOS) {
      const v = views[ratio];
      const initView = initialDraft.views[ratio];
      serializedViews[ratio] = {
        customized: v.customized,
        background: {
          ...v.background,
          imageAssetId:
            v.background.imageAssetId ??
            (isHydratingMedia ? initView.background.imageAssetId : undefined),
        },
        particles: v.particles,
        logo: {
          ...v.logo,
          assetId: v.logo.assetId ?? (isHydratingMedia ? initView.logo.assetId : undefined),
        },
        style: v.style,
        visualizer: v.visualizer,
        titleCard: v.titleCard,
        endCard: v.endCard,
        layerOrder: v.layerOrder,
      };
    }
    const activeSerialized = serializedViews[exportConfig.aspectRatio];
    return {
      cues,
      pastedLyrics,
      languageCode,
      customLanguage,
      titleCardText,
      endCardText,
      background: activeSerialized.background,
      particles: activeSerialized.particles,
      logo: activeSerialized.logo,
      style: activeSerialized.style,
      visualizer: activeSerialized.visualizer,
      titleCard: activeSerialized.titleCard,
      endCard: activeSerialized.endCard,
      layerOrder: activeSerialized.layerOrder,
      exportConfig,
      views: serializedViews,
      audioAssetId: audioAsset?.id ?? (isHydratingMedia ? initialDraft.audioAssetId : undefined),
      activeProjectId: projectsMgr.activeProjectId,
      activeProjectName: projectsMgr.activeProjectName,
    };
  }, [
    cues,
    pastedLyrics,
    languageCode,
    customLanguage,
    titleCardText,
    endCardText,
    exportConfig,
    views,
    audioAsset?.id,
    isHydratingMedia,
    initialDraft.audioAssetId,
    initialDraft.views,
    projectsMgr.activeProjectId,
    projectsMgr.activeProjectName,
  ]);
  useDebouncedDraftSave(draftSnapshot);

  // Grouped domain actions
  const isExportRunning = exportMgr.exportState.status === "running";
  const clearPendingOverwrite = useCallback(
    () => exportMgr.setPendingOverwrite(null),
    [exportMgr.setPendingOverwrite]
  );

  const editorActions = useEditorActions({
    editorRef,
    isExportRunning,
    commitEditor,
    replaceEditorPresent,
    commitActiveView,
    clearPendingOverwrite,
    stopClipPreview: playback.stopClipPreview,
  });

  const cardActions = useCardActions({
    defaultArtist: settings.defaultArtist,
    commitEditor,
    commitActiveView,
  });

  const uploads = useMediaUploads({
    commitEditor,
    commitActiveView,
    resetPlayback: playback.resetPlayback,
    setIsLengthLocked,
    setLyricsStatusMessage: lyricsJobs.setLyricsStatusMessage,
    onError: setToastError,
  });

  // Global file drop guard & keyboard shortcuts
  useWindowFileDropGuard();

  useStudioShortcuts({
    modalsOpen: settingsOpen || projectsMgr.projectsOpen || presetsMgr.presetsOpen,
    hasAudio: Boolean(audioAsset),
    getCurrentTime: playback.getCurrentTime,
    isMuted: playback.isMuted,
    onQuickSave: () => void projectsMgr.handleQuickSave(),
    onSelectAspectRatio: editorActions.handleSelectAspectRatio,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onTogglePlay: playback.handleTogglePlay,
    onSeek: playback.handleSeek,
    onAdjustVolume: playback.handleAdjustVolume,
    onZoomIn: () => previewZoomActionsRef.current?.zoomIn(),
    onZoomOut: () => previewZoomActionsRef.current?.zoomOut(),
    onResetZoom: () => previewZoomActionsRef.current?.resetZoom(),
    onToggleHandMode: () => previewZoomActionsRef.current?.toggleHandMode(),
    onExitHandMode: () => previewZoomActionsRef.current?.exitHandMode() ?? false,
  });

  // Stage <-> Inspector sync callbacks
  const handleSyncStyleLayer = useCallback((layer: StyleSubTab) => {
    setStyleSubTab(layer);
  }, []);

  const handleInspectLayer = useCallback(
    (layer: StyleSubTab) => {
      setStyleSubTab(layer);
      setRightTab("style");
      sidebarLayout.openRight();
    },
    [sidebarLayout.openRight]
  );

  const handleTogglePreviewParticlesMotion = useCallback(() => {
    setPreviewParticlesMotion((v) => !v);
  }, []);
  const handleTogglePreviewTextMotion = useCallback(() => {
    setPreviewTextMotion((v) => !v);
  }, []);

  const handleChangeLengthLock = useCallback((locked: boolean, nextLen?: number) => {
    setIsLengthLocked(locked);
    if (typeof nextLen === "number" && Number.isFinite(nextLen) && nextLen > 0) {
      setLockedLengthSec(nextLen);
    }
  }, []);

  const handleGenerateLyrics = useCallback(
    (wordLevelTiming?: boolean) =>
      void lyricsJobs.callGeminiLyrics("generate", { wordLevelTiming }),
    [lyricsJobs.callGeminiLyrics]
  );
  const handleAlignLyrics = useCallback(
    (wordLevelTiming?: boolean) =>
      void lyricsJobs.callGeminiLyrics("align", { wordLevelTiming }),
    [lyricsJobs.callGeminiLyrics]
  );
  const handleAlignWords = useCallback(
    () =>
      void lyricsJobs.callGeminiLyrics("align-words", {
        wordLevelTiming: true,
        existingCues: editorRef.current.cues,
      }),
    [lyricsJobs.callGeminiLyrics]
  );
  const handleImportSubtitleText = useCallback(
    (txt: string) => lyricsJobs.importSubtitleContent(txt),
    [lyricsJobs.importSubtitleContent]
  );
  const handleOpenSettings = useCallback(() => setSettingsOpen(true), []);
  const handleOpenPresets = useCallback(
    () => presetsMgr.handleOpenPresetsModal(false),
    [presetsMgr.handleOpenPresetsModal]
  );
  const handleOpenProjects = useCallback(() => {
    void projectsMgr.refreshProjectsList();
    projectsMgr.setProjectsOpen(true);
  }, [projectsMgr.refreshProjectsList, projectsMgr.setProjectsOpen]);

  const handleHeaderExport = useCallback(() => {
    if (isExportRunning) {
      exportMgr.showExportToast();
      requestExportScroll("progress");
      return;
    }
    setRightTab("export");
    sidebarLayout.openRight();
    if (editorRef.current.audioAsset) {
      void exportMgr.handleStartExport();
    }
  }, [
    exportMgr.handleStartExport,
    exportMgr.showExportToast,
    isExportRunning,
    requestExportScroll,
    sidebarLayout.openRight,
  ]);

  const handleResetExportDir = useCallback(
    () => void exportMgr.handleChangeExportDir(null),
    [exportMgr.handleChangeExportDir]
  );

  // Primitive-keyed memo deps so StudioHeader & ExportPanel never break React.memo on unrelated edits
  const c169 = views["16:9"].customized;
  const c916 = views["9:16"].customized;
  const c11 = views["1:1"].customized;
  const customizedByRatio = useMemo(
    () => ({ "16:9": c169, "9:16": c916, "1:1": c11 }),
    [c169, c916, c11]
  );

  const hasAnyBgImage = Boolean(
    views["16:9"].bgAsset ||
      views["9:16"].bgAsset ||
      views["1:1"].bgAsset ||
      Object.keys(views["16:9"].bgAssets ?? {}).length > 0 ||
      Object.keys(views["9:16"].bgAssets ?? {}).length > 0 ||
      Object.keys(views["1:1"].bgAssets ?? {}).length > 0
  );
  const hasAnyLogoImage = Boolean(
    views["16:9"].logoAsset || views["9:16"].logoAsset || views["1:1"].logoAsset
  );
  const hasApiKey = Boolean(serverConfig.hasEnvApiKey || settings.apiKey.trim());

  // Master Timeline Timebase & Dead Air calculations (identical coordinate frame to Export!)
  const activeTrimRange = useMemo(
    () =>
      resolveExportTrimRange({
        trimStartSec: exportConfig.trimStartSec,
        trimEndSec: exportConfig.trimEndSec,
        totalDurationSec: playback.duration,
      }),
    [exportConfig.trimStartSec, exportConfig.trimEndSec, playback.duration]
  );

  const audioClipCues = useMemo(() => {
    if (playback.duration <= 0) {
      return applyOffset(cues, exportConfig.offsetMs);
    }
    return resolveClipCues({
      cues,
      offsetMs: exportConfig.offsetMs,
      maxDurationSec: playback.duration,
      ...(activeTrimRange.isTrimmed
        ? { trimStartSec: activeTrimRange.startSec, trimEndSec: activeTrimRange.endSec }
        : {}),
    });
  }, [
    cues,
    exportConfig.offsetMs,
    playback.duration,
    activeTrimRange.isTrimmed,
    activeTrimRange.startSec,
    activeTrimRange.endSec,
  ]);

  const exportDeadAir = useMemo(
    () =>
      resolveExportDeadAir({
        titleCard,
        titleCardText,
        endCard,
        endCardText,
        shiftedCues: audioClipCues,
        clipStartSec: 0,
        clipAudioDurationSec: activeTrimRange.clipDurationSec,
        lyricsEnabled: style.enabled !== false,
        audioStartSec: exportConfig.audioStartSec,
        masterDurationSec: exportConfig.masterDurationSec,
      }),
    [
      titleCard,
      titleCardText,
      endCard,
      endCardText,
      audioClipCues,
      activeTrimRange.clipDurationSec,
      style.enabled,
      exportConfig.audioStartSec,
      exportConfig.masterDurationSec,
    ]
  );

  const masterBounds = useMemo(
    () =>
      resolveMasterTimeline({
        trimRange: activeTrimRange,
        introDeadAirSec: exportDeadAir.introDeadAirSec,
        outroDeadAirSec: exportDeadAir.outroDeadAirSec,
      }),
    [activeTrimRange, exportDeadAir.introDeadAirSec, exportDeadAir.outroDeadAirSec]
  );
  masterBoundsRef.current = masterBounds;

  const masterShiftedCues = useMemo(
    () =>
      masterBounds.audioStartSec > 0
        ? shiftCuesByDelay(audioClipCues, masterBounds.audioStartSec)
        : audioClipCues,
    [audioClipCues, masterBounds.audioStartSec]
  );

  const effectiveBgDurationSec =
    masterBounds.masterDurationSec > 0 ? masterBounds.masterDurationSec : 30;
  const resolvedBgClips = useMemo(
    () => resolveBackgroundClips(background, effectiveBgDurationSec),
    [background, effectiveBgDurationSec]
  );

  const activeSelectedBgClipId = useMemo(() => {
    if (selectedBgClipId && resolvedBgClips.some((c) => c.id === selectedBgClipId)) {
      return selectedBgClipId;
    }
    return resolvedBgClips[0]?.id ?? null;
  }, [selectedBgClipId, resolvedBgClips]);

  const handleChangeBgClipsMaster = useCallback(
    (nextClips: BackgroundClip[]) => {
      editorActions.handleChangeBgClips(nextClips, effectiveBgDurationSec);
    },
    [editorActions.handleChangeBgClips, effectiveBgDurationSec]
  );

  const handleUpdateBgClipMaster = useCallback(
    (clipId: string, patch: Partial<BackgroundClip>) => {
      editorActions.handleUpdateBgClip(clipId, patch, effectiveBgDurationSec);
    },
    [editorActions.handleUpdateBgClip, effectiveBgDurationSec]
  );

  const handleAddBgImageClipAtPlayhead = useCallback(
    (file: File) => {
      void uploads
        .handleAddBgImageClip(file, playback.playbackStore.getTime(), effectiveBgDurationSec)
        .then((addedId) => {
          if (addedId) {
            setSelectedBgClipId(addedId);
            setStyleSubTab("background");
          }
        });
    },
    [uploads.handleAddBgImageClip, playback.playbackStore, effectiveBgDurationSec]
  );

  const handleAddBgColorClipAtPlayhead = useCallback(() => {
    const palette = ["#1e293b", "#3771c8", "#1a1a2e", "#0f3d2e", "#3b1d14", "#241736"];
    const nextColor = palette[resolvedBgClips.length % palette.length];
    const addedId = editorActions.handleAddBgColorClip(
      nextColor,
      playback.playbackStore.getTime(),
      effectiveBgDurationSec
    );
    if (addedId) {
      setSelectedBgClipId(addedId);
      setStyleSubTab("background");
    }
  }, [
    editorActions.handleAddBgColorClip,
    playback.playbackStore,
    effectiveBgDurationSec,
    resolvedBgClips.length,
  ]);

  const handleSplitBgAtPlayhead = useCallback(() => {
    if (trackLocks.background) return;
    const createdId = editorActions.handleSplitBgClipAtTime(
      playback.playbackStore.getTime(),
      effectiveBgDurationSec
    );
    if (createdId) {
      setSelectedBgClipId(createdId);
    }
  }, [
    editorActions.handleSplitBgClipAtTime,
    playback.playbackStore,
    effectiveBgDurationSec,
    trackLocks.background,
  ]);

  const handleSetBgClipDurationMaster = useCallback(
    (clipId: string, durationSec: number) => {
      editorActions.handleSetBgClipDuration(clipId, durationSec, effectiveBgDurationSec);
    },
    [editorActions.handleSetBgClipDuration, effectiveBgDurationSec]
  );

  const handleDropBgImageClipsAtTime = useCallback(
    (files: File[], dropTimeSec: number) => {
      void uploads
        .handleDropBgImageClips(files, dropTimeSec, effectiveBgDurationSec)
        .then((addedId) => {
          if (addedId) {
            setSelectedBgClipId(addedId);
            setStyleSubTab("background");
          }
        });
    },
    [uploads.handleDropBgImageClips, effectiveBgDurationSec]
  );

  const handleDeleteBgClipMaster = useCallback(
    (clipId: string) => {
      editorActions.handleDeleteBgClip(clipId, effectiveBgDurationSec);
      setSelectedBgClipId(null);
    },
    [editorActions.handleDeleteBgClip, effectiveBgDurationSec]
  );

  const handleReplaceBgClipImageMaster = useCallback(
    (clipId: string, file: File) => {
      void uploads.handleReplaceBgClipImage(clipId, file, effectiveBgDurationSec);
    },
    [uploads.handleReplaceBgClipImage, effectiveBgDurationSec]
  );

  const handleRemoveBgClipImageMaster = useCallback(
    (clipId: string) => {
      editorActions.handleRemoveBgClipImage(clipId, effectiveBgDurationSec);
    },
    [editorActions.handleRemoveBgClipImage, effectiveBgDurationSec]
  );

  const handleOpenLyricsSidebar = useCallback(() => {
    setLeftTab("lyrics");
    sidebarLayout.openLeft();
  }, [sidebarLayout.openLeft]);

  const cueMasterTimeShiftSec = masterBounds.audioStartSec - activeTrimRange.startSec;

  useEffect(() => {
    if (playback.isPlaying) return;
    const t = playback.playbackStore.getTime();
    if (t < 0) {
      playback.playbackStore.setTime(0);
    } else if (masterBounds.masterDurationSec > 0 && t > masterBounds.masterDurationSec + 0.005) {
      playback.playbackStore.setTime(masterBounds.masterDurationSec);
    }
  }, [playback.isPlaying, playback.playbackStore, masterBounds.masterDurationSec]);

  const maxBgEndSec = useMemo(
    () => resolvedBgClips.reduce((m, c) => Math.max(m, c.endSec), 0),
    [resolvedBgClips]
  );

  // Use masterBounds when audio is present; fall back to the 30s (or extended BG) visual timeline before audio loads
  // so End Card always anchors cleanly to the end of the timeline instead of 0:00.
  const effectiveTimelineDurationSec =
    masterBounds.masterDurationSec > 0
      ? masterBounds.masterDurationSec
      : Math.max(30, maxBgEndSec);

  const titleCardTiming = useMemo(
    () =>
      resolveTitleCardTiming({
        config: titleCard,
        text: titleCardText,
        shiftedCues: masterShiftedCues,
        clipStartSec: 0,
        clipDurationSec: effectiveTimelineDurationSec,
        lyricsEnabled: style.enabled !== false,
        lyricsStyleY: style.y,
      }),
    [
      titleCard,
      titleCardText,
      masterShiftedCues,
      effectiveTimelineDurationSec,
      style.enabled,
      style.y,
    ]
  );

  const endCardTiming = useMemo(
    () =>
      resolveEndCardTiming({
        config: endCard,
        text: endCardText,
        shiftedCues: masterShiftedCues,
        clipStartSec: 0,
        clipDurationSec: effectiveTimelineDurationSec,
        lyricsEnabled: style.enabled !== false,
      }),
    [endCard, endCardText, masterShiftedCues, effectiveTimelineDurationSec, style.enabled]
  );

  // Re-enable paused auto-pin preview whenever the user enters the Title or End Card tab
  useEffect(() => {
    if (styleSubTab === "titleCard") setTitleCardPinPreview(true);
    if (styleSubTab === "endCard") setEndCardPinPreview(true);
  }, [styleSubTab]);

  const isTitleCardTabActive =
    rightTab === "style" && sidebarLayout.rightOpen && styleSubTab === "titleCard";
  const isEndCardTabActive =
    rightTab === "style" && sidebarLayout.rightOpen && styleSubTab === "endCard";

  const forcePinTitleCard = Boolean(
    !playback.isPlaying && isTitleCardTabActive && titleCard.enabled && titleCardPinPreview
  );
  const forcePinEndCard = Boolean(
    !playback.isPlaying && isEndCardTabActive && endCard.enabled && endCardPinPreview
  );

  const handleJumpToTitleCard = useCallback(() => {
    playback.handleSeek(titleCardTiming.startSec);
  }, [playback.handleSeek, titleCardTiming.startSec]);

  const handleJumpToEndCard = useCallback(() => {
    playback.handleSeek(endCardTiming.startSec);
  }, [playback.handleSeek, endCardTiming.startSec]);

  const handleToggleTitlePinPreview = useCallback(() => {
    setTitleCardPinPreview((v) => !v);
  }, []);

  const handleToggleEndPinPreview = useCallback(() => {
    setEndCardPinPreview((v) => !v);
  }, []);

  const handleHideActivePinnedCard = useCallback(() => {
    if (isTitleCardTabActive) setTitleCardPinPreview(false);
    else if (isEndCardTabActive) setEndCardPinPreview(false);
  }, [isEndCardTabActive, isTitleCardTabActive]);

  const handleJumpToActivePinnedCard = useCallback(() => {
    if (isTitleCardTabActive) playback.handleSeek(titleCardTiming.startSec);
    else if (isEndCardTabActive) playback.handleSeek(endCardTiming.startSec);
  }, [
    endCardTiming.startSec,
    isEndCardTabActive,
    isTitleCardTabActive,
    playback.handleSeek,
    titleCardTiming.startSec,
  ]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#161616] text-neutral-100">
      {/* Hidden Audio Engine */}
      <audio
        ref={playback.audioRef}
        src={audioAsset?.url}
        preload="auto"
        {...playback.audioElementHandlers}
      />

      {/* Top Header */}
      <StudioHeader
        resolution={exportConfig.resolution}
        activeRatio={exportConfig.aspectRatio}
        customizedByRatio={customizedByRatio}
        isExportRunning={isExportRunning}
        exportProgress={exportMgr.exportState.progress}
        activeProjectName={projectsMgr.activeProjectName}
        isDirty={projectsMgr.isDirty}
        saveSuccessNotice={saveSuccessNotice}
        canUndo={canUndo}
        canRedo={canRedo}
        isSavingProject={projectsMgr.isSavingProject}
        hasApiKey={hasApiKey}
        hasAudio={Boolean(audioAsset)}
        multiExportEnabled={exportMgr.multiExportEnabled}
        multiExportCount={exportMgr.multiExportRatios.length}
        onSelectAspectRatio={editorActions.handleSelectAspectRatio}
        onCopyViewFrom={editorActions.handleCopyViewFrom}
        onResetActiveView={editorActions.handleResetActiveView}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenPresets={handleOpenPresets}
        onOpenProjects={handleOpenProjects}
        onQuickSave={projectsMgr.handleQuickSave}
        onOpenSettings={handleOpenSettings}
        onHeaderExport={handleHeaderExport}
      />

      {/* Unsupported / Degraded Browser Warning (static web mode) */}
      <BrowserSupportBanner
        capabilities={browserCapabilities}
        dismissed={browserBannerDismissed}
        onDismiss={() => setBrowserBannerDismissed(true)}
      />

      {/* Floating Export Progress & Completion Notification */}
      <ExportNotificationToast
        visible={exportMgr.exportToastVisible}
        exportState={exportMgr.exportState}
        onDismiss={exportMgr.dismissExportToast}
        onCancelExport={exportMgr.handleCancelExport}
        onRevealExport={exportMgr.handleRevealExport}
        onViewInExport={handleExportStartedScroll}
      />

      {/* Error Toast */}
      {toastError && (
        <div className="flex items-center justify-between border-b border-red-500/40 bg-red-950/80 px-4 py-2 text-xs text-red-200">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError("")}
            className="ml-4 text-[11px] font-semibold underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Collapsible, Responsive Auto-Hide Overlay & Drag-Resizable Studio */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Click-outside backdrop to auto-hide narrow-viewport overlay drawers */}
        {sidebarLayout.hasOpenOverlay && (
          <div
            onPointerDown={sidebarLayout.closeOverlays}
            aria-hidden="true"
            className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
          />
        )}

        {/* Left: Collapsible & Resizable Content Sidebar (Inputs | Lyrics) */}
        {sidebarLayout.leftOpen && (
          <>
            <aside
              className={
                sidebarLayout.leftIsOverlay
                  ? "absolute top-0 bottom-0 left-0 z-40 flex h-full min-h-0 flex-col border-r border-white/[0.12] bg-[#1d1d1d] shadow-2xl"
                  : "flex h-full min-h-0 shrink-0 flex-col bg-[#1d1d1d]"
              }
              style={{ width: `${sidebarLayout.leftWidth}px` }}
            >
              <div className="flex h-9 shrink-0 items-center border-b border-white/[0.08] bg-[#191919] text-xs font-medium">
                <button
                  type="button"
                  onClick={sidebarLayout.toggleLeft}
                  className="mx-1.5 rounded p-1 text-neutral-400 transition hover:bg-white/[0.06] hover:text-white"
                  title="Collapse Content sidebar"
                  aria-label="Collapse Content sidebar"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
                <div className="grid h-full flex-1 grid-cols-2">
                  {LEFT_TABS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setLeftTab(id)}
                      className={`flex items-center justify-center gap-1.5 border-b-2 transition ${
                        leftTab === id
                          ? "border-[#FF6600] bg-[#222222] text-white"
                          : "border-transparent text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                      {id === "lyrics" && cues.length > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-px font-mono text-[10px] leading-tight ${
                            leftTab === "lyrics"
                              ? "bg-[#FF6600]/20 text-amber-200"
                              : "bg-white/[0.08] text-neutral-300"
                          }`}
                        >
                          {cues.length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
                {leftTab === "inputs" && (
                  <MediaPanel
                    audioAsset={audioAsset}
                    languageCode={languageCode}
                    customLanguage={customLanguage}
                    pastedLyrics={pastedLyrics}
                    isUploadingAudio={uploads.isUploadingAudio}
                    isProcessingLyrics={lyricsJobs.isProcessingLyrics}
                    isExportRunning={isExportRunning}
                    lyricsJob={lyricsJobs.lyricsJob}
                    lyricsStatusMessage={lyricsJobs.lyricsStatusMessage}
                    hasApiKey={hasApiKey}
                    hasCues={cues.length > 0}
                    cueCount={cues.length}
                    onUploadAudio={uploads.handleUploadAudio}
                    onRemoveAudio={uploads.handleRemoveAudio}
                    onChangeLanguage={editorActions.handleChangeLanguage}
                    onChangeCustomLanguage={editorActions.handleChangeCustomLanguage}
                    onChangePastedLyrics={editorActions.handleChangePastedLyrics}
                    onGenerateLyrics={handleGenerateLyrics}
                    onAlignLyrics={handleAlignLyrics}
                    onCancelLyrics={lyricsJobs.handleCancelLyrics}
                    onImportSubtitleFile={lyricsJobs.handleImportSubtitleFile}
                    onImportSubtitleText={handleImportSubtitleText}
                    onDropError={setToastError}
                    onOpenSettings={handleOpenSettings}
                    onViewLyrics={handleOpenLeftLyrics}
                  />
                )}
                {leftTab === "lyrics" && (
                  <CueEditor
                    cues={cues}
                    shiftedCues={masterShiftedCues}
                    offsetMs={exportConfig.offsetMs}
                    masterTimeShiftSec={cueMasterTimeShiftSec}
                    playbackStore={playback.playbackStore}
                    duration={playback.duration}
                    outputName={exportConfig.outputName}
                    lyricsVisible={style.enabled !== false}
                    defaultFontFamily={style.fontFamily}
                    karaokeUnit={style.karaokeUnit ?? "syllable"}
                    hasAudio={Boolean(audioAsset)}
                    isProcessingLyrics={lyricsJobs.isProcessingLyrics}
                    onChangeCues={editorActions.handleChangeCues}
                    onSeek={playback.handleSeek}
                    onPlayFrom={playback.handlePlayFrom}
                    onAlignWords={handleAlignWords}
                    onGoToInputs={handleOpenLeftInputs}
                  />
                )}
              </div>
            </aside>

            {!sidebarLayout.leftIsOverlay && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Content sidebar"
                data-resizing={sidebarLayout.resizingSide === "left"}
                onPointerDown={sidebarLayout.handleLeftSplitterPointerDown}
                onDoubleClick={sidebarLayout.resetLeftWidth}
                title="Drag to resize Content sidebar (double-click to reset)"
                className="sidebar-splitter"
              />
            )}
          </>
        )}

        {/* Center: Interactive Preview Canvas */}
        <PreviewCanvas
          audioAsset={audioAsset}
          bgAsset={bgAsset}
          bgAssets={bgAssets}
          logoAsset={logoAsset}
          charBgAssets={charBgAssets}
          background={background}
          particles={particles}
          logo={logo}
          style={style}
          visualizer={visualizer}
          titleCard={titleCard}
          titleCardText={titleCardText}
          titleCardTiming={titleCardTiming}
          endCard={endCard}
          endCardText={endCardText}
          endCardTiming={endCardTiming}
          layerOrder={layerOrder}
          previewParticlesMotion={previewParticlesMotion}
          previewTextMotion={previewTextMotion}
          visualizerTrack={visualizerTrack}
          waveformPeaks={waveformPeaks}
          isWaveformLoading={isWaveformLoading}
          cues={cues}
          masterShiftedCues={masterShiftedCues}
          masterBounds={masterBounds}
          offsetMs={exportConfig.offsetMs}
          exportTrimStartSec={exportConfig.trimStartSec}
          exportTrimEndSec={exportConfig.trimEndSec}
          introDeadAirSec={exportDeadAir.introDeadAirSec}
          outroDeadAirSec={exportDeadAir.outroDeadAirSec}
          trimFadeEdges={exportConfig.trimFadeEdges}
          fadeInEnabled={exportConfig.fadeInEnabled}
          fadeInSec={exportConfig.fadeInSec}
          fadeOutEnabled={exportConfig.fadeOutEnabled}
          fadeOutSec={exportConfig.fadeOutSec}
          fadeMode={exportConfig.fadeMode}
          aspectRatio={exportConfig.aspectRatio}
          playbackStore={playback.playbackStore}
          duration={playback.duration}
          isPlaying={playback.isPlaying}
          isLoopEnabled={playback.isLoopEnabled}
          volume={playback.volume}
          isMuted={playback.isMuted}
          timelineSnapEnabled={timelineSnapEnabled}
          trackLocks={trackLocks}
          selectedBgClipId={activeSelectedBgClipId}
          forcePinTitleCard={forcePinTitleCard}
          forcePinEndCard={forcePinEndCard}
          onTogglePlay={playback.handleTogglePlay}
          onToggleLoop={playback.handleToggleLoop}
          onRestart={playback.handleRestart}
          onSeek={playback.handleSeek}
          onScrubStart={playback.handleScrubStart}
          onScrubEnd={playback.handleScrubEnd}
          onChangeExport={editorActions.handleChangeExport}
          onChangeFade={editorActions.handleChangeFade}
          onChangeCues={editorActions.handleChangeCues}
          onChangeBgClips={handleChangeBgClipsMaster}
          onSelectBgClip={setSelectedBgClipId}
          onQuickAddBgImage={handleAddBgImageClipAtPlayhead}
          onQuickAddBgColor={handleAddBgColorClipAtPlayhead}
          onSplitBgAtPlayhead={handleSplitBgAtPlayhead}
          onDropBgImages={handleDropBgImageClipsAtTime}
          onDropError={setToastError}
          onToggleTrackLock={toggleTrackLock}
          onChangeTitleCard={cardActions.handleChangeTitleCard}
          onChangeEndCard={cardActions.handleChangeEndCard}
          onSelectTitleCardBlock={setSelectedTitleBlockId}
          onSelectEndCardBlock={setSelectedEndBlockId}
          onHidePinnedCard={handleHideActivePinnedCard}
          onJumpToPinnedCard={handleJumpToActivePinnedCard}
          onToggleTimelineSnap={toggleTimelineSnap}
          onOpenLyricsTab={handleOpenLyricsSidebar}
          onChangeVolume={playback.handleChangeVolume}
          onToggleMute={playback.handleToggleMute}
          onChangeOffset={editorActions.handleChangeOffset}
          onChangeLogoPos={editorActions.handleChangeLogoPos}
          onChangeLyricsPos={editorActions.handleChangeLyricsPos}
          onChangeVisualizerPos={editorActions.handleChangeVisualizerPos}
          onChangeTitleCardPos={cardActions.handleChangeTitleCardPos}
          onChangeEndCardPos={cardActions.handleChangeEndCardPos}
          onResizeTitleCardBounds={cardActions.handleResizeTitleCardBounds}
          onResizeEndCardBounds={cardActions.handleResizeEndCardBounds}
          onMoveTitleCardSubtext={cardActions.handleMoveTitleCardSubtext}
          onMoveEndCardSubtext={cardActions.handleMoveEndCardSubtext}
          onDragStart={beginHistoryTransaction}
          onDragEnd={endHistoryTransaction}
          onToggleBgVisible={editorActions.handleToggleBgVisible}
          onToggleParticlesVisible={editorActions.handleToggleParticlesVisible}
          onToggleLogoVisible={editorActions.handleToggleLogoVisible}
          onToggleVisualizerVisible={editorActions.handleToggleVisualizerVisible}
          onToggleLyricsVisible={editorActions.handleToggleLyricsVisible}
          onToggleTitleCardVisible={cardActions.handleToggleTitleCardVisible}
          onToggleEndCardVisible={cardActions.handleToggleEndCardVisible}
          onChangeLayerOrder={editorActions.handleChangeLayerOrder}
          activeStyleLayer={rightTab === "style" && sidebarLayout.rightOpen ? styleSubTab : null}
          onSyncStyleLayer={handleSyncStyleLayer}
          onInspectLayer={handleInspectLayer}
          leftSidebarOpen={sidebarLayout.leftOpen}
          rightSidebarOpen={sidebarLayout.rightOpen}
          onOpenLeftSidebar={sidebarLayout.openLeft}
          onOpenRightSidebar={sidebarLayout.openRight}
          zoomActionsRef={previewZoomActionsRef}
        />

        {/* Right: Collapsible & Resizable Tabbed Inspector */}
        {sidebarLayout.rightOpen && (
          <>
            {!sidebarLayout.rightIsOverlay && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Inspector sidebar"
                data-resizing={sidebarLayout.resizingSide === "right"}
                onPointerDown={sidebarLayout.handleRightSplitterPointerDown}
                onDoubleClick={sidebarLayout.resetRightWidth}
                title="Drag to resize Inspector sidebar (double-click to reset)"
                className="sidebar-splitter"
              />
            )}

            <aside
              className={
                sidebarLayout.rightIsOverlay
                  ? "absolute top-0 right-0 bottom-0 z-40 flex h-full min-h-0 flex-col border-l border-white/[0.12] bg-[#1d1d1d] shadow-2xl"
                  : "flex h-full min-h-0 shrink-0 flex-col bg-[#1d1d1d]"
              }
              style={{ width: `${sidebarLayout.rightWidth}px` }}
            >
              <div className="flex h-9 shrink-0 items-center border-b border-white/[0.08] bg-[#191919] text-xs font-medium">
                <div className="grid h-full flex-1 grid-cols-2">
                  {RIGHT_TABS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRightTab(id)}
                      className={`flex items-center justify-center gap-1.5 border-b-2 transition ${
                        rightTab === id
                          ? "border-[#FF6600] bg-[#222222] text-white"
                          : "border-transparent text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={sidebarLayout.toggleRight}
                  className="mx-1.5 rounded p-1 text-neutral-400 transition hover:bg-white/[0.06] hover:text-white"
                  title="Collapse Inspector sidebar"
                  aria-label="Collapse Inspector sidebar"
                >
                  <PanelRightClose className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
                {rightTab === "style" && (
                  <StylePanel
                    activeSubTab={styleSubTab}
                    onChangeSubTab={setStyleSubTab}
                    bgAsset={bgAsset}
                    bgAssets={bgAssets}
                    logoAsset={logoAsset}
                    background={background}
                    bgClips={resolvedBgClips}
                    selectedBgClipId={activeSelectedBgClipId}
                    isBgTrackLocked={trackLocks.background}
                    playbackStore={playback.playbackStore}
                    particles={particles}
                    logo={logo}
                    style={style}
                    visualizer={visualizer}
                    titleCard={titleCard}
                    titleCardText={titleCardText}
                    titleCardTiming={titleCardTiming}
                    titleCardPinPreview={titleCardPinPreview}
                    selectedTitleBlockId={selectedTitleBlockId}
                    endCard={endCard}
                    endCardText={endCardText}
                    endCardTiming={endCardTiming}
                    endCardPinPreview={endCardPinPreview}
                    selectedEndBlockId={selectedEndBlockId}
                    deadAir={exportDeadAir}
                    aspectRatio={exportConfig.aspectRatio}
                    isPlaying={playback.isPlaying}
                    isUploadingBg={uploads.isUploadingBg}
                    isUploadingLogo={uploads.isUploadingLogo}
                    charBgAssets={charBgAssets}
                    sampleLyricText={cues[0]?.text || "Your timed lyrics appear here"}
                    previewParticlesMotion={previewParticlesMotion}
                    previewTextMotion={previewTextMotion}
                    onTogglePreviewParticlesMotion={handleTogglePreviewParticlesMotion}
                    onTogglePreviewTextMotion={handleTogglePreviewTextMotion}
                    onUploadBg={uploads.handleUploadBg}
                    onRemoveBg={uploads.handleRemoveBg}
                    onUploadLogo={uploads.handleUploadLogo}
                    onRemoveLogo={uploads.handleRemoveLogo}
                    onUploadCharBgImages={uploads.handleUploadCharBgImages}
                    onDropError={setToastError}
                    onChangeBackground={editorActions.handleChangeBackground}
                    onSelectBgClip={setSelectedBgClipId}
                    onAddBgImageClip={handleAddBgImageClipAtPlayhead}
                    onAddBgColorClip={handleAddBgColorClipAtPlayhead}
                    onSplitBgClip={handleSplitBgAtPlayhead}
                    onSetBgClipDuration={handleSetBgClipDurationMaster}
                    onDeleteBgClip={handleDeleteBgClipMaster}
                    onUpdateBgClip={handleUpdateBgClipMaster}
                    onReplaceBgClipImage={handleReplaceBgClipImageMaster}
                    onRemoveBgClipImage={handleRemoveBgClipImageMaster}
                    onChangeParticles={editorActions.handleChangeParticles}
                    onSelectParticleEffect={editorActions.handleSelectParticleEffect}
                    onResetParticles={editorActions.handleResetParticles}
                    onChangeLogo={editorActions.handleChangeLogo}
                    onChangeStyle={editorActions.handleChangeStyle}
                    onChangeVisualizer={editorActions.handleChangeVisualizer}
                    onChangeTitleCard={cardActions.handleChangeTitleCard}
                    onChangeTitleCardText={cardActions.handleChangeTitleCardText}
                    onSelectTitleBlock={setSelectedTitleBlockId}
                    onToggleTitlePinPreview={handleToggleTitlePinPreview}
                    onJumpToTitleCard={handleJumpToTitleCard}
                    onFillTitleFromSongInfo={cardActions.handleFillTitleFromSongInfo}
                    onMatchTitleToLyricsStyle={cardActions.handleMatchTitleToLyricsStyle}
                    onResetTitleCard={cardActions.handleResetTitleCard}
                    onChangeEndCard={cardActions.handleChangeEndCard}
                    onChangeEndCardText={cardActions.handleChangeEndCardText}
                    onSelectEndBlock={setSelectedEndBlockId}
                    onToggleEndPinPreview={handleToggleEndPinPreview}
                    onJumpToEndCard={handleJumpToEndCard}
                    onFillEndFromSongInfo={cardActions.handleFillEndFromSongInfo}
                    onMatchEndToTitleCardStyle={cardActions.handleMatchEndToTitleCardStyle}
                    onMatchEndToLyricsStyle={cardActions.handleMatchEndToLyricsStyle}
                    onResetEndCard={cardActions.handleResetEndCard}
                    onResetLyricsStyle={editorActions.handleResetLyricsStyle}
                    onResetVisualizer={editorActions.handleResetVisualizer}
                  />
                )}
                {rightTab === "export" && (
                  <ExportPanel
                    exportConfig={exportConfig}
                    customizedByRatio={customizedByRatio}
                    multiExportEnabled={exportMgr.multiExportEnabled}
                    multiExportRatios={exportMgr.multiExportRatios}
                    defaultArtist={settings.defaultArtist}
                    exportDir={exportMgr.exportDir}
                    defaultExportDir={exportMgr.defaultExportDir}
                    recentExportDirs={exportMgr.recentExportDirs}
                    isBrowsingExportDir={exportMgr.isBrowsingExportDir}
                    pendingOverwrite={exportMgr.pendingOverwrite}
                    cueCount={cues.length}
                    lyricsVisible={style.enabled !== false}
                    hasAudio={Boolean(audioAsset)}
                    duration={playback.duration}
                    playbackStore={playback.playbackStore}
                    waveformPeaks={waveformPeaks}
                    isWaveformLoading={isWaveformLoading}
                    isPreviewingClip={playback.isPreviewingClip}
                    isLengthLocked={isLengthLocked}
                    lockedLengthSec={lockedLengthSec}
                    timelineSnapEnabled={timelineSnapEnabled}
                    ffmpegAvailable={serverConfig.ffmpegAvailable}
                    browserCapabilities={browserCapabilities}
                    exportState={exportMgr.exportState}
                    scrollRequest={exportScrollRequest}
                    onScrollRequestHandled={handleClearExportScrollRequest}
                    onChangeExport={editorActions.handleChangeExport}
                    onChangeLengthLock={handleChangeLengthLock}
                    onEditDragStart={beginHistoryTransaction}
                    onEditDragEnd={endHistoryTransaction}
                    onToggleMultiExport={exportMgr.handleToggleMultiExport}
                    onToggleMultiExportRatio={exportMgr.handleToggleMultiExportRatio}
                    onTogglePreviewClip={playback.handleTogglePreviewClip}
                    onChangeExportDir={exportMgr.handleChangeExportDir}
                    onBrowseExportDir={exportMgr.handleBrowseExportDir}
                    onResetExportDir={handleResetExportDir}
                    onStartExport={exportMgr.handleStartExport}
                    onExportSaveAs={exportMgr.handleExportSaveAs}
                    onConfirmOverwrite={exportMgr.handleConfirmOverwrite}
                    onCancelOverwrite={clearPendingOverwrite}
                    onCancelExport={exportMgr.handleCancelExport}
                    onRevealExport={exportMgr.handleRevealExport}
                  />
                )}
              </div>
            </aside>
          </>
        )}
      </div>

      {/* Conditionally Mounted Modals (zero re-render cost while closed) */}
      {settingsOpen && (
        <SettingsModal
          open={settingsOpen}
          serverConfig={serverConfig}
          browserCapabilities={browserCapabilities}
          settings={settings}
          onSave={setSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {projectsMgr.projectsOpen && (
        <ProjectsModal
          open={projectsMgr.projectsOpen}
          projects={projectsMgr.savedProjects}
          projectsDir={projectsMgr.projectsDir}
          defaultProjectsDir={projectsMgr.defaultProjectsDir}
          recentDirs={projectsMgr.recentProjectDirs}
          activeProjectId={projectsMgr.activeProjectId}
          activeProjectName={projectsMgr.activeProjectName}
          isLoading={projectsMgr.isLoadingProjects}
          isSaving={projectsMgr.isSavingProject}
          isBrowsingDir={projectsMgr.isBrowsingDir}
          suggestedSaveName={
            projectsMgr.activeProjectName
              ? `${projectsMgr.activeProjectName} (Copy)`
              : exportConfig.outputName ||
                audioAsset?.originalName?.replace(/\.[^.]+$/, "") ||
                "My Lyric Video"
          }
          onChangeProjectsDir={(dir) => void projectsMgr.handleChangeProjectsDir(dir)}
          onBrowseProjectsDir={() => void projectsMgr.handleBrowseProjectsDir()}
          onResetProjectsDir={() => void projectsMgr.handleChangeProjectsDir(null)}
          onSaveAs={(name) => void projectsMgr.persistProjectToServer(name, null)}
          onOpenProject={(id) => void projectsMgr.handleOpenProject(id)}
          onDuplicateProject={(id) => void projectsMgr.handleDuplicateProject(id)}
          onDeleteProject={(id) => void projectsMgr.handleDeleteProject(id)}
          onExportProjectFile={(id) => void projectsMgr.handleExportProjectFile(id)}
          onImportProjectFile={(file) => void projectsMgr.handleImportProjectFile(file)}
          onNewProject={() => void projectsMgr.handleNewBlankProject()}
          onClose={() => projectsMgr.setProjectsOpen(false)}
        />
      )}

      {presetsMgr.presetsOpen && (
        <PresetsModal
          open={presetsMgr.presetsOpen}
          focusSaveOnOpen={presetsMgr.presetsFocusSave}
          presets={presetsMgr.savedPresets}
          presetsDir={presetsMgr.presetsDir}
          defaultPresetsDir={presetsMgr.defaultPresetsDir}
          recentDirs={presetsMgr.recentPresetDirs}
          activeRatio={exportConfig.aspectRatio}
          hasAnyBgImage={hasAnyBgImage}
          hasAnyLogoImage={hasAnyLogoImage}
          isLoading={presetsMgr.isLoadingPresets}
          isSaving={presetsMgr.isSavingPreset}
          isApplyingId={presetsMgr.isApplyingPresetId}
          isBrowsingDir={presetsMgr.isBrowsingPresetsDir}
          onChangePresetsDir={(dir) => void presetsMgr.handleChangePresetsDir(dir)}
          onBrowsePresetsDir={() => void presetsMgr.handleBrowsePresetsDir()}
          onResetPresetsDir={() => void presetsMgr.handleChangePresetsDir(null)}
          onSavePreset={(params) => void presetsMgr.persistPresetToServer(params)}
          onOverwritePreset={(params) => void presetsMgr.persistPresetToServer(params)}
          onApplyPreset={(id, options) => void presetsMgr.handleApplyPreset(id, options)}
          onRenamePreset={(id, name) => void presetsMgr.handleRenamePreset(id, name)}
          onDuplicatePreset={(id) => void presetsMgr.handleDuplicatePreset(id)}
          onDeletePreset={(id) => void presetsMgr.handleDeletePreset(id)}
          onSetDefaultPreset={(id) => void presetsMgr.handleSetDefaultPreset(id)}
          onResetToFactoryDefaults={presetsMgr.handleResetToFactoryDefaults}
          onClose={() => presetsMgr.setPresetsOpen(false)}
        />
      )}
    </div>
  );
}
