import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, ListMusic, Palette } from "lucide-react";
import {
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_END_CARD_SEED_TEXT,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_TITLE_CARD_CONFIG,
  applyParticleEffectDefaults,
  cloneCardSubtextStyle,
  cloneCharBackgroundConfig,
  collectViewCharBgAssetIds,
  normalizeLayerOrder,
  normalizeParticlesConfig,
  normalizeTitleCardText,
  resolveCardSubtextStyle,
  resolveCardSubtexts,
  stripMp4Extension,
  type AppServerConfig,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type MediaAsset,
  type OverlayLayerId,
  type ParticleEffectType,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "./shared/types";
import {
  ASPECT_RATIOS,
  copyAspectView,
  resetAspectViewToDefaults,
  switchActiveAspectView,
  updateActiveAspectView,
  type AspectViewBase,
  type AspectViewSnapshot,
  type AspectViewsMap,
  type AspectViewsSnapshotMap,
} from "./shared/aspectViews";
import {
  DEFAULT_CUSTOM_EXPORT_LENGTH_SEC,
  resolveExportTrimRange,
} from "./shared/exportTiming";
import { applyPresetToState, DEFAULT_PRESET_APPLY_OPTIONS } from "./shared/presets";
import { applyOffset } from "./shared/subtitles";
import {
  resolveEndCardTiming,
  resolveExportDeadAir,
  resolveTitleCardTiming,
} from "./shared/titleCard";
import type { FadeConfigPatch, TrimRangePatch } from "./shared/waveform";
import { errorMessage } from "./api/client";
import { fetchExportLocation } from "./api/exportApi";
import { fetchMediaMeta, fetchServerConfig, uploadMediaFile } from "./api/mediaApi";
import { fetchPresetsList } from "./api/presetsApi";
import { fetchProjectById } from "./api/projectsApi";
import {
  detectBrowserCapabilities,
  isStaticWebMode,
  type BrowserCapabilities,
} from "./runtime/environment";
import {
  BG_CONTINUOUS_KEYS,
  END_CARD_CONTINUOUS_KEYS,
  EXPORT_CONTINUOUS_KEYS,
  LOGO_CONTINUOUS_KEYS,
  PARTICLES_CONTINUOUS_KEYS,
  STYLE_CONTINUOUS_KEYS,
  TITLE_CARD_CONTINUOUS_KEYS,
  TITLE_CARD_TEXT_CONTINUOUS_KEYS,
  VIZ_CONTINUOUS_KEYS,
  buildViewsFromDraft,
  getCuesCoalesceKey,
  getPatchCoalesceKey,
  patchExportConfig,
} from "./utils/editorHelpers";
import {
  DEFAULT_DRAFT,
  hasSavedDraft,
  loadInitialDraft,
  useClientSettings,
  useDebouncedDraftSave,
  useTimelineSnapPreference,
} from "./hooks/useProjectDraft";
import { useEditorHistory, type CommitOptions } from "./hooks/useEditorHistory";
import { useAudioPlayback, type PlaybackDeadAirBounds } from "./hooks/useAudioPlayback";
import { useAudioVisualizerData } from "./hooks/useAudioVisualizerData";
import { useAudioWaveform } from "./hooks/useAudioWaveform";
import { useAvailableFonts } from "./hooks/useAvailableFonts";
import { useExportManager } from "./hooks/useExportManager";
import { useLyricsJobs } from "./hooks/useLyricsJobs";
import { usePresetsManager } from "./hooks/usePresetsManager";
import type { PreviewZoomActions } from "./hooks/usePreviewZoom";
import { useProjectsManager } from "./hooks/useProjectsManager";
import { useWindowFileDropGuard } from "./hooks/useFileDropZone";
import { useStudioShortcuts } from "./hooks/useStudioShortcuts";
import { CueEditor } from "./components/CueEditor";
import { BrowserSupportBanner } from "./components/BrowserSupportBanner";
import { ExportNotificationToast } from "./components/ExportNotificationToast";
import { ExportPanel, type ExportScrollRequest } from "./components/ExportPanel";
import { MediaPanel } from "./components/MediaPanel";
import { PresetsModal } from "./components/PresetsModal";
import { PreviewCanvas } from "./components/PreviewCanvas";
import type { CardBoundsPatch } from "./hooks/useStageDrag";
import { ProjectsModal } from "./components/ProjectsModal";
import { SettingsModal } from "./components/SettingsModal";
import { StudioHeader } from "./components/StudioHeader";
import { StylePanel, type StyleSubTab } from "./components/StylePanel";

type RightTab = "lyrics" | "style" | "export";

const RIGHT_TABS: Array<{ id: RightTab; label: string; icon: typeof ListMusic }> = [
  { id: "lyrics", label: "Lyrics", icon: ListMusic },
  { id: "style", label: "Style", icon: Palette },
  { id: "export", label: "Export", icon: Film },
];

export default function App() {
  // Preload bundled, cached Google, and system font catalogs on startup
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
  const [rightTab, setRightTab] = useState<RightTab>("lyrics");
  const [styleSubTab, setStyleSubTab] = useState<StyleSubTab>("lyrics");
  const [toastError, setToastError] = useState("");
  const [saveSuccessNotice, setSaveSuccessNotice] = useState("");
  const [exportScrollRequest, setExportScrollRequest] = useState<ExportScrollRequest | null>(null);
  const exportScrollIdRef = useRef(0);
  const previewZoomActionsRef = useRef<PreviewZoomActions | null>(null);

  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [previewParticlesMotion, setPreviewParticlesMotion] = useState(false);
  const [previewTextMotion, setPreviewTextMotion] = useState(false);

  // Lifted export window length lock & timeline snap preference shared between WaveformSeekBar & ExportRangeSlider
  const [isLengthLocked, setIsLengthLocked] = useState(false);
  const [lockedLengthSec, setLockedLengthSec] = useState(DEFAULT_CUSTOM_EXPORT_LENGTH_SEC);
  const { timelineSnapEnabled, toggleTimelineSnap } = useTimelineSnapPreference();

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

  // Reset length lock when switching tracks
  useEffect(() => {
    setIsLengthLocked(false);
  }, [audioAsset?.id]);

  // Auto-clear toast error & save success notices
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

  // Playback engine (isolated 60fps store + Web Audio analyser + AudioContext lifecycle)
  const deadAirRef = useRef<PlaybackDeadAirBounds>({ introDeadAirSec: 0, outroDeadAirSec: 0 });
  const playback = useAudioPlayback({
    audioAsset,
    exportConfig,
    deadAirRef,
    onError: setToastError,
  });

  const { peaks: waveformPeaks, isLoading: isWaveformLoading } = useAudioWaveform(audioAsset);
  const { track: visualizerTrack } = useAudioVisualizerData(audioAsset);

  // Gemini lyrics generation & alignment jobs
  const handleCuesReady = useCallback(
    (nextCues: LyricCue[]) => {
      commitEditor((prev) => ({ ...prev, cues: nextCues }));
      setRightTab("lyrics");
    },
    [commitEditor]
  );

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

  // Presets management
  const getEditor = useCallback(() => editorRef.current, []);

  const presetsMgr = usePresetsManager({
    getEditor,
    commitEditor,
    onNotice: setSaveSuccessNotice,
    onError: setToastError,
  });

  // Export jobs & folder management
  const handleUpdateOutputName = useCallback(
    (name: string) => {
      commitEditor((prev) => ({
        ...prev,
        exportConfig: patchExportConfig(prev.exportConfig, { outputName: name }),
      }));
    },
    [commitEditor]
  );

  const activateExportTab = useCallback(() => setRightTab("export"), []);

  const requestExportScroll = useCallback((target: "progress" | "overwrite") => {
    setRightTab("export");
    exportScrollIdRef.current += 1;
    setExportScrollRequest({ id: exportScrollIdRef.current, target });
  }, []);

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

  // Projects save/load/folder management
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

  // Auto-save draft locally (preserving unhydrated media IDs until boot hydration finishes)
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

  // Boot hydration: server config, export folder, presets (+ default preset), and persisted media/project
  const bootActionsRef = useRef({
    applyExportLocationInfo: exportMgr.applyExportLocationInfo,
    applyPresetsListResponse: presetsMgr.applyPresetsListResponse,
    loadDefaultPresetCached: presetsMgr.loadDefaultPresetCached,
    markProjectHydrated: projectsMgr.markProjectHydrated,
    clearActiveProject: projectsMgr.clearActiveProject,
    setDuration: playback.setDuration,
  });
  bootActionsRef.current = {
    applyExportLocationInfo: exportMgr.applyExportLocationInfo,
    applyPresetsListResponse: presetsMgr.applyPresetsListResponse,
    loadDefaultPresetCached: presetsMgr.loadDefaultPresetCached,
    markProjectHydrated: projectsMgr.markProjectHydrated,
    clearActiveProject: projectsMgr.clearActiveProject,
    setDuration: playback.setDuration,
  };

  useEffect(() => {
    let cancelled = false;

    fetchServerConfig()
      .then((data) => {
        if (!cancelled) setServerConfig(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setToastError(
            errorMessage(err, "Cannot reach local backend server on port 3001. Run npm run dev.")
          );
        }
      });

    if (isStaticWebMode()) {
      detectBrowserCapabilities()
        .then((caps) => {
          if (!cancelled) setBrowserCapabilities(caps);
        })
        .catch(() => {});
    }

    fetchExportLocation()
      .then((data) => {
        if (!cancelled) bootActionsRef.current.applyExportLocationInfo(data);
      })
      .catch(() => {});

    fetchPresetsList()
      .then(async (data) => {
        if (cancelled) return;
        bootActionsRef.current.applyPresetsListResponse(data);
        if (!hadInitialDraft && data.defaultPresetId) {
          const loaded = await bootActionsRef.current.loadDefaultPresetCached(data.defaultPresetId);
          if (!loaded || cancelled) return;
          resetEditorHistory((prev) => ({
            ...prev,
            ...applyPresetToState(prev, loaded, DEFAULT_PRESET_APPLY_OPTIONS),
          }));
        }
      })
      .catch(() => {});

    const restoreMediaAndProject = async () => {
      try {
        if (!hadInitialDraft) return;

        // Fetch active project first so we skip redundant /meta requests for assets it already returns
        const projectRes = initialDraft.activeProjectId
          ? await fetchProjectById(initialDraft.activeProjectId).catch(() => null)
          : null;
        if (cancelled) return;

        const metaById = new Map<string, MediaAsset>();
        const registerAsset = (asset: MediaAsset | null | undefined) => {
          if (asset?.id) metaById.set(asset.id, asset);
        };
        if (projectRes) {
          registerAsset(projectRes.audioAsset);
          registerAsset(projectRes.bgAsset);
          registerAsset(projectRes.logoAsset);
          if (projectRes.viewAssets) {
            for (const ratio of ASPECT_RATIOS) {
              registerAsset(projectRes.viewAssets[ratio]?.bgAsset);
              registerAsset(projectRes.viewAssets[ratio]?.logoAsset);
              for (const cbAsset of Object.values(
                projectRes.viewAssets[ratio]?.charBgAssets ?? {}
              )) {
                registerAsset(cbAsset);
              }
            }
          }
        }

        const missingIds = new Set<string>();
        if (initialDraft.audioAssetId && !metaById.has(initialDraft.audioAssetId)) {
          missingIds.add(initialDraft.audioAssetId);
        }
        for (const ratio of ASPECT_RATIOS) {
          const v = initialDraft.views[ratio];
          if (v.background.imageAssetId && !metaById.has(v.background.imageAssetId)) {
            missingIds.add(v.background.imageAssetId);
          }
          if (v.logo.assetId && !metaById.has(v.logo.assetId)) {
            missingIds.add(v.logo.assetId);
          }
          for (const cbId of collectViewCharBgAssetIds(v)) {
            if (!metaById.has(cbId)) missingIds.add(cbId);
          }
        }

        if (missingIds.size > 0) {
          const idList = Array.from(missingIds);
          const fetched = await Promise.all(idList.map((id) => fetchMediaMeta(id)));
          if (cancelled) return;
          idList.forEach((id, idx) => {
            const meta = fetched[idx];
            if (meta) metaById.set(id, meta);
          });
        }

        const restoredAudio =
          (initialDraft.audioAssetId ? metaById.get(initialDraft.audioAssetId) : null) ??
          projectRes?.audioAsset ??
          null;
        if (restoredAudio?.durationSec) {
          bootActionsRef.current.setDuration(restoredAudio.durationSec);
        }

        resetEditorHistory((prev) => {
          const nextViews = {} as AspectViewsSnapshotMap;
          for (const ratio of ASPECT_RATIOS) {
            const prevView = prev.views[ratio];
            const draftBgId = prevView.background.imageAssetId;
            const draftLogoId = prevView.logo.assetId;
            const projectViewAssets = projectRes?.viewAssets?.[ratio];
            const fallbackProjectBg =
              projectViewAssets?.bgAsset ??
              (ratio === projectRes?.project.exportConfig.aspectRatio ? projectRes.bgAsset : null);
            const fallbackProjectLogo =
              projectViewAssets?.logoAsset ??
              (ratio === projectRes?.project.exportConfig.aspectRatio
                ? projectRes.logoAsset
                : null);

            const restoredBg =
              (draftBgId ? metaById.get(draftBgId) : null) ?? fallbackProjectBg ?? null;
            const restoredLogo =
              (draftLogoId ? metaById.get(draftLogoId) : null) ?? fallbackProjectLogo ?? null;

            const restoredCharBgAssets: Record<string, MediaAsset> = {
              ...(projectViewAssets?.charBgAssets ?? {}),
            };
            for (const cbId of collectViewCharBgAssetIds(prevView)) {
              const found = metaById.get(cbId);
              if (found) restoredCharBgAssets[cbId] = found;
            }

            nextViews[ratio] = {
              ...prevView,
              bgAsset: restoredBg,
              logoAsset: restoredLogo,
              charBgAssets: restoredCharBgAssets,
              background: restoredBg
                ? { ...prevView.background, imageAssetId: restoredBg.id }
                : prevView.background.mode === "image"
                  ? { ...prevView.background, mode: "color", imageAssetId: undefined }
                  : { ...prevView.background, imageAssetId: undefined },
              logo: restoredLogo
                ? { ...prevView.logo, assetId: restoredLogo.id }
                : { ...prevView.logo, enabled: false, assetId: undefined },
            };
          }

          return {
            ...prev,
            audioAsset: restoredAudio,
            views: nextViews,
          };
        });

        if (projectRes) {
          bootActionsRef.current.markProjectHydrated(projectRes);
        } else if (initialDraft.activeProjectId) {
          bootActionsRef.current.clearActiveProject();
        }
      } finally {
        if (!cancelled) setIsHydratingMedia(false);
      }
    };

    void restoreMediaAndProject();
    return () => {
      cancelled = true;
    };
  }, [hadInitialDraft, initialDraft, resetEditorHistory]);

  // Aspect-ratio view switching & manipulation
  const isExportRunning = exportMgr.exportState.status === "running";

  const handleSelectAspectRatio = useCallback(
    (targetRatio: AspectRatio) => {
      if (isExportRunning) return;
      if (targetRatio === editorRef.current.exportConfig.aspectRatio) return;
      exportMgr.setPendingOverwrite(null);
      replaceEditorPresent((prev) => ({
        ...prev,
        exportConfig: { ...prev.exportConfig, aspectRatio: targetRatio },
        views: switchActiveAspectView(prev.views, prev.exportConfig.aspectRatio, targetRatio),
      }));
    },
    [isExportRunning, exportMgr.setPendingOverwrite, replaceEditorPresent]
  );

  const handleCopyViewFrom = useCallback(
    (sourceRatio: AspectRatio) => {
      if (sourceRatio === editorRef.current.exportConfig.aspectRatio) return;
      commitEditor((prev) => ({
        ...prev,
        views: copyAspectView(prev.views, sourceRatio, prev.exportConfig.aspectRatio),
      }));
    },
    [commitEditor]
  );

  const handleResetActiveView = useCallback(() => {
    commitEditor((prev) => ({
      ...prev,
      views: resetAspectViewToDefaults(prev.views, prev.exportConfig.aspectRatio),
    }));
  }, [commitEditor]);

  // Prevent browser/Electron navigation when files are dropped outside a drop zone
  useWindowFileDropGuard();

  // Global keyboard shortcuts (registered stably once)
  useStudioShortcuts({
    modalsOpen: settingsOpen || projectsMgr.projectsOpen || presetsMgr.presetsOpen,
    hasAudio: Boolean(audioAsset),
    getCurrentTime: playback.getCurrentTime,
    isMuted: playback.isMuted,
    onQuickSave: () => void projectsMgr.handleQuickSave(),
    onSelectAspectRatio: handleSelectAspectRatio,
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

  // Media uploads
  const handleUploadAudio = useCallback(
    async (file: File) => {
      setIsUploadingAudio(true);
      setToastError("");
      try {
        const asset = await uploadMediaFile(file, "audio");
        setIsLengthLocked(false);
        playback.resetPlayback(asset.durationSec || 0);
        const cleanName = file.name.replace(/\.[^.]+$/, "");
        commitEditor((prev) => ({
          ...prev,
          audioAsset: asset,
          exportConfig: patchExportConfig(prev.exportConfig, {
            outputName: cleanName || "tayming-bai-video",
            trimStartSec: undefined,
            trimEndSec: undefined,
          }),
        }));
        lyricsJobs.setLyricsStatusMessage(
          "Audio loaded. Paste lyrics to time or auto-generate from audio."
        );
      } catch (err) {
        setToastError(errorMessage(err, "Audio upload failed."));
      } finally {
        setIsUploadingAudio(false);
      }
    },
    [commitEditor, lyricsJobs.setLyricsStatusMessage, playback.resetPlayback]
  );

  const handleUploadBg = useCallback(
    async (file: File) => {
      setIsUploadingBg(true);
      setToastError("");
      try {
        const asset = await uploadMediaFile(file, "image");
        commitActiveView((prevView) => ({
          ...prevView,
          bgAsset: asset,
          background: {
            ...prevView.background,
            mode: "image",
            imageVisible: true,
            imageAssetId: asset.id,
          },
        }));
      } catch (err) {
        setToastError(errorMessage(err, "Background upload failed."));
      } finally {
        setIsUploadingBg(false);
      }
    },
    [commitActiveView]
  );

  const handleRemoveBg = useCallback(() => {
    // Keep uploaded file on disk for the session so Undo can restore it cleanly
    commitActiveView((prevView) => ({
      ...prevView,
      bgAsset: null,
      background: { ...prevView.background, mode: "color", imageAssetId: undefined },
    }));
  }, [commitActiveView]);

  const handleUploadLogo = useCallback(
    async (file: File) => {
      setIsUploadingLogo(true);
      setToastError("");
      try {
        const asset = await uploadMediaFile(file, "logo");
        commitActiveView((prevView) => ({
          ...prevView,
          logoAsset: asset,
          logo: { ...prevView.logo, enabled: true, assetId: asset.id },
        }));
      } catch (err) {
        setToastError(errorMessage(err, "Logo upload failed."));
      } finally {
        setIsUploadingLogo(false);
      }
    },
    [commitActiveView]
  );

  const handleRemoveLogo = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      logoAsset: null,
      logo: { ...prevView.logo, enabled: false, assetId: undefined },
    }));
  }, [commitActiveView]);

  const handleUploadCharBgImages = useCallback(
    async (files: File[]): Promise<MediaAsset[]> => {
      if (files.length === 0) return [];
      setToastError("");
      const uploaded: MediaAsset[] = [];
      for (const file of files) {
        try {
          const asset = await uploadMediaFile(file, "char-bg");
          uploaded.push(asset);
        } catch (err) {
          setToastError(errorMessage(err, `Failed to upload cutout image "${file.name}".`));
        }
      }
      if (uploaded.length > 0) {
        commitActiveView((prevView) => {
          const nextMap: Record<string, MediaAsset> = { ...(prevView.charBgAssets ?? {}) };
          for (const a of uploaded) nextMap[a.id] = a;
          return { ...prevView, charBgAssets: nextMap };
        });
      }
      return uploaded;
    },
    [commitActiveView]
  );

  const handleTogglePreviewTextMotion = useCallback(() => {
    setPreviewTextMotion((v) => !v);
  }, []);

  // Stable editor update callbacks for memoized panels
  const handleChangeBackground = useCallback(
    (patch: Partial<BackgroundConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, background: { ...prevView.background, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("bg", patch, BG_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeParticles = useCallback(
    (patch: Partial<ParticlesConfig>) =>
      commitActiveView(
        (prevView) => ({
          ...prevView,
          particles: normalizeParticlesConfig({ ...prevView.particles, ...patch }),
        }),
        { coalesceKey: getPatchCoalesceKey("particles", patch, PARTICLES_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleSelectParticleEffect = useCallback(
    (effect: ParticleEffectType) =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: applyParticleEffectDefaults(prevView.particles, effect),
      })),
    [commitActiveView]
  );

  const handleResetParticles = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: applyParticleEffectDefaults(prevView.particles, prevView.particles.effect),
      })),
    [commitActiveView]
  );

  const handleTogglePreviewParticlesMotion = useCallback(() => {
    setPreviewParticlesMotion((v) => !v);
  }, []);

  const handleChangeLogo = useCallback(
    (patch: Partial<LogoConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, logo: { ...prevView.logo, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("logo", patch, LOGO_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeStyle = useCallback(
    (patch: Partial<LyricsStyleConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, style: { ...prevView.style, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("style", patch, STYLE_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const handleChangeVisualizer = useCallback(
    (patch: Partial<VisualizerConfig>) =>
      commitActiveView(
        (prevView) => ({ ...prevView, visualizer: { ...prevView.visualizer, ...patch } }),
        { coalesceKey: getPatchCoalesceKey("viz", patch, VIZ_CONTINUOUS_KEYS) }
      ),
    [commitActiveView]
  );

  const seedTitleCardTextIfEmpty = useCallback(
    (prev: typeof editorRef.current): TitleCardText => {
      const existingSubs = resolveCardSubtexts(prev.titleCardText);
      if (prev.titleCardText.title.trim() || existingSubs.some((s) => s.text.trim())) {
        return prev.titleCardText;
      }
      const fallbackTitle =
        (prev.exportConfig.title ?? "").trim() ||
        stripMp4Extension(prev.exportConfig.outputName);
      const fallbackArtist =
        (prev.exportConfig.artist ?? "").trim() || settings.defaultArtist.trim();
      return normalizeTitleCardText({
        title: fallbackTitle,
        subtext: fallbackArtist,
      });
    },
    [settings.defaultArtist]
  );

  const handleChangeTitleCard = useCallback(
    (patch: Partial<TitleCardConfig>) => {
      commitEditor(
        (prev) => {
          const nextTitleText =
            patch.enabled === true ? seedTitleCardTextIfEmpty(prev) : prev.titleCardText;
          return {
            ...prev,
            titleCardText: nextTitleText,
            views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
              ...prevView,
              titleCard: { ...prevView.titleCard, ...patch },
            })),
          };
        },
        { coalesceKey: getPatchCoalesceKey("titleCard", patch, TITLE_CARD_CONTINUOUS_KEYS) }
      );
    },
    [commitEditor, seedTitleCardTextIfEmpty]
  );

  const handleChangeTitleCardText = useCallback(
    (patch: Partial<TitleCardText>) =>
      commitEditor(
        (prev) => ({
          ...prev,
          titleCardText: { ...prev.titleCardText, ...patch },
        }),
        { coalesceKey: getPatchCoalesceKey("titleCardText", patch, TITLE_CARD_TEXT_CONTINUOUS_KEYS) }
      ),
    [commitEditor]
  );

  const handleFillTitleFromSongInfo = useCallback(() => {
    commitEditor((prev) => {
      const nextTitle =
        (prev.exportConfig.title ?? "").trim() ||
        stripMp4Extension(prev.exportConfig.outputName);
      const nextSubtext =
        (prev.exportConfig.artist ?? "").trim() || settings.defaultArtist.trim();
      const prevSubs = resolveCardSubtexts(prev.titleCardText);
      const nextSubs = nextSubtext
        ? [
            { id: prevSubs[0]?.id ?? "sub_0", text: nextSubtext },
            ...prevSubs.slice(1),
          ]
        : prevSubs.slice(1);
      return {
        ...prev,
        titleCardText: {
          title: nextTitle,
          subtext: nextSubs[0]?.text ?? "",
          subtexts: nextSubs,
        },
      };
    });
  }, [commitEditor, settings.defaultArtist]);

  const handleMatchTitleToLyricsStyle = useCallback(() => {
    commitActiveView((prevView) => {
      const ls = prevView.style;
      return {
        ...prevView,
        titleCard: {
          ...prevView.titleCard,
          fontFamily: ls.fontFamily,
          monochromeEmoji: ls.monochromeEmoji !== false,
          align: ls.align,
          titleBold: ls.bold,
          titleColor: ls.textColor,
          titleColorMode: ls.textColorMode,
          titleGradientColors: [...ls.textGradientColors],
          titleGradientDirection: ls.textGradientDirection,
          subtextColor: ls.textColor,
          outlineColor: ls.outlineColor,
          outlineWidth: ls.outlineWidth,
          shadowColor: ls.shadowColor,
          shadowDepth: ls.shadowDepth,
          boxEnabled: ls.boxEnabled,
          boxColor: ls.boxColor,
          boxOpacity: ls.boxOpacity,
        },
      };
    });
  }, [commitActiveView]);

  const handleResetTitleCard = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      titleCard: {
        ...DEFAULT_TITLE_CARD_CONFIG,
        titleGradientColors: [...DEFAULT_TITLE_CARD_CONFIG.titleGradientColors],
        enabled: prevView.titleCard.enabled,
      },
    }));
  }, [commitActiveView]);

  const seedEndCardTextIfEmpty = useCallback(
    (prev: typeof editorRef.current): TitleCardText => {
      const existingSubs = resolveCardSubtexts(prev.endCardText);
      if (prev.endCardText.title.trim() || existingSubs.some((s) => s.text.trim())) {
        return prev.endCardText;
      }
      return normalizeTitleCardText({ ...DEFAULT_END_CARD_SEED_TEXT });
    },
    []
  );

  const handleChangeEndCard = useCallback(
    (patch: Partial<EndCardConfig>) => {
      commitEditor(
        (prev) => {
          const nextEndText =
            patch.enabled === true ? seedEndCardTextIfEmpty(prev) : prev.endCardText;
          return {
            ...prev,
            endCardText: nextEndText,
            views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
              ...prevView,
              endCard: { ...prevView.endCard, ...patch },
            })),
          };
        },
        { coalesceKey: getPatchCoalesceKey("endCard", patch, END_CARD_CONTINUOUS_KEYS) }
      );
    },
    [commitEditor, seedEndCardTextIfEmpty]
  );

  const handleChangeEndCardText = useCallback(
    (patch: Partial<TitleCardText>) =>
      commitEditor(
        (prev) => ({
          ...prev,
          endCardText: { ...prev.endCardText, ...patch },
        }),
        { coalesceKey: getPatchCoalesceKey("endCardText", patch, TITLE_CARD_TEXT_CONTINUOUS_KEYS) }
      ),
    [commitEditor]
  );

  const handleFillEndFromSongInfo = useCallback(() => {
    commitEditor((prev) => {
      const nextTitle =
        (prev.exportConfig.title ?? "").trim() ||
        stripMp4Extension(prev.exportConfig.outputName);
      const nextSubtext =
        (prev.exportConfig.artist ?? "").trim() || settings.defaultArtist.trim();
      const prevSubs = resolveCardSubtexts(prev.endCardText);
      const nextSubs = nextSubtext
        ? [
            { id: prevSubs[0]?.id ?? "sub_0", text: nextSubtext },
            ...prevSubs.slice(1),
          ]
        : prevSubs.slice(1);
      return {
        ...prev,
        endCardText: {
          title: nextTitle,
          subtext: nextSubs[0]?.text ?? "",
          subtexts: nextSubs,
        },
      };
    });
  }, [commitEditor, settings.defaultArtist]);

  const handleMatchEndToTitleCardStyle = useCallback(() => {
    commitActiveView((prevView) => {
      const tc = prevView.titleCard;
      return {
        ...prevView,
        endCard: {
          ...prevView.endCard,
          x: tc.x,
          y: tc.y,
          maxWidthPct: tc.maxWidthPct,
          boxHeightMode: tc.boxHeightMode,
          boxHeightPct: tc.boxHeightPct,
          verticalAlign: tc.verticalAlign,
          align: tc.align,
          fontFamily: tc.fontFamily,
          monochromeEmoji: tc.monochromeEmoji !== false,
          titleFontSizePx: tc.titleFontSizePx,
          titleBold: tc.titleBold,
          titleColor: tc.titleColor,
          titleColorMode: tc.titleColorMode,
          titleGradientColors: [...tc.titleGradientColors],
          titleGradientDirection: tc.titleGradientDirection,
          titleLetterSpacingPx: tc.titleLetterSpacingPx,
          titleLineHeightMult: tc.titleLineHeightMult,
          subtextFontSizePx: tc.subtextFontSizePx,
          subtextBold: tc.subtextBold,
          subtextColor: tc.subtextColor,
          subtextOpacity: tc.subtextOpacity,
          subtextGapPx: tc.subtextGapPx,
          outlineColor: tc.outlineColor,
          outlineWidth: tc.outlineWidth,
          shadowColor: tc.shadowColor,
          shadowDepth: tc.shadowDepth,
          boxEnabled: tc.boxEnabled,
          boxColor: tc.boxColor,
          boxOpacity: tc.boxOpacity,
          transitionEffect: tc.transitionEffect,
          transitionMs: tc.transitionMs,
          transitionOptions: tc.transitionOptions ? { ...tc.transitionOptions } : undefined,
          idleEffect: tc.idleEffect ? { ...tc.idleEffect } : undefined,
          charBackground: tc.charBackground
            ? cloneCharBackgroundConfig(tc.charBackground)
            : undefined,
          subtextEntryOrder: tc.subtextEntryOrder,
          subtextSequenceGapMs: tc.subtextSequenceGapMs,
          subtextStyles: (tc.subtextStyles ?? []).map(cloneCardSubtextStyle),
        },
      };
    });
  }, [commitActiveView]);

  const handleMatchEndToLyricsStyle = useCallback(() => {
    commitActiveView((prevView) => {
      const ls = prevView.style;
      return {
        ...prevView,
        endCard: {
          ...prevView.endCard,
          fontFamily: ls.fontFamily,
          monochromeEmoji: ls.monochromeEmoji !== false,
          align: ls.align,
          titleBold: ls.bold,
          titleColor: ls.textColor,
          titleColorMode: ls.textColorMode,
          titleGradientColors: [...ls.textGradientColors],
          titleGradientDirection: ls.textGradientDirection,
          subtextColor: ls.textColor,
          outlineColor: ls.outlineColor,
          outlineWidth: ls.outlineWidth,
          shadowColor: ls.shadowColor,
          shadowDepth: ls.shadowDepth,
          boxEnabled: ls.boxEnabled,
          boxColor: ls.boxColor,
          boxOpacity: ls.boxOpacity,
        },
      };
    });
  }, [commitActiveView]);

  const handleResetEndCard = useCallback(() => {
    commitActiveView((prevView) => ({
      ...prevView,
      endCard: {
        ...DEFAULT_END_CARD_CONFIG,
        titleGradientColors: [...DEFAULT_END_CARD_CONFIG.titleGradientColors],
        enabled: prevView.endCard.enabled,
      },
    }));
  }, [commitActiveView]);

  const handleResetStyleAndVisualizer = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        style: DEFAULT_DRAFT.style,
        visualizer: DEFAULT_DRAFT.visualizer,
      })),
    [commitActiveView]
  );

  const handleChangeLanguage = useCallback(
    (code: string) => commitEditor((prev) => ({ ...prev, languageCode: code })),
    [commitEditor]
  );

  const handleChangeCustomLanguage = useCallback(
    (value: string) =>
      commitEditor((prev) => ({ ...prev, customLanguage: value }), {
        coalesceKey: "customLanguage",
      }),
    [commitEditor]
  );

  const handleChangePastedLyrics = useCallback(
    (value: string) =>
      commitEditor((prev) => ({ ...prev, pastedLyrics: value }), {
        coalesceKey: "pastedLyrics",
      }),
    [commitEditor]
  );

  const handleChangeCues = useCallback(
    (nextCues: LyricCue[]) =>
      commitEditor((prev) => ({ ...prev, cues: nextCues }), {
        coalesceKey: getCuesCoalesceKey(editorRef.current.cues, nextCues),
      }),
    [commitEditor]
  );

  const handleChangeExport = useCallback(
    (patch: Partial<ExportConfig>) => {
      exportMgr.setPendingOverwrite(null);
      if (patch.trimStartSec !== undefined || patch.trimEndSec !== undefined) {
        playback.stopClipPreview();
      }
      commitEditor(
        (prev) => ({
          ...prev,
          exportConfig: patchExportConfig(prev.exportConfig, patch),
        }),
        { coalesceKey: getPatchCoalesceKey("export", patch, EXPORT_CONTINUOUS_KEYS) }
      );
    },
    [commitEditor, exportMgr.setPendingOverwrite, playback.stopClipPreview]
  );

  const handleChangeTrimRange = useCallback(
    (patch: TrimRangePatch) => handleChangeExport(patch),
    [handleChangeExport]
  );

  const handleChangeFade = useCallback(
    (patch: FadeConfigPatch) => handleChangeExport(patch),
    [handleChangeExport]
  );

  const handleChangeOffset = useCallback(
    (ms: number) =>
      commitEditor(
        (prev) => ({ ...prev, exportConfig: { ...prev.exportConfig, offsetMs: ms } }),
        { coalesceKey: "export:offsetMs" }
      ),
    [commitEditor]
  );

  const handleChangeLengthLock = useCallback((locked: boolean, nextLen?: number) => {
    setIsLengthLocked(locked);
    if (typeof nextLen === "number" && Number.isFinite(nextLen) && nextLen > 0) {
      setLockedLengthSec(nextLen);
    }
  }, []);

  const handleChangeLogoPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, logo: { ...prevView.logo, x, y } })),
    [commitActiveView]
  );

  const handleChangeLyricsPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({ ...prevView, style: { ...prevView.style, x, y } })),
    [commitActiveView]
  );

  const handleChangeVisualizerPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({
        ...prevView,
        visualizer: { ...prevView.visualizer, x, y },
      })),
    [commitActiveView]
  );

  const handleChangeTitleCardPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({
        ...prevView,
        titleCard: { ...prevView.titleCard, x, y },
      })),
    [commitActiveView]
  );

  const handleChangeEndCardPos = useCallback(
    (x: number, y: number) =>
      commitActiveView((prevView) => ({
        ...prevView,
        endCard: { ...prevView.endCard, x, y },
      })),
    [commitActiveView]
  );

  const handleResizeTitleCardBounds = useCallback(
    (patch: CardBoundsPatch) =>
      commitActiveView((prevView) => ({
        ...prevView,
        titleCard: { ...prevView.titleCard, ...patch },
      })),
    [commitActiveView]
  );

  const handleResizeEndCardBounds = useCallback(
    (patch: CardBoundsPatch) =>
      commitActiveView((prevView) => ({
        ...prevView,
        endCard: { ...prevView.endCard, ...patch },
      })),
    [commitActiveView]
  );

  const handleMoveTitleCardSubtext = useCallback(
    (subtextId: string, freeX: number, freeY: number) =>
      commitEditor((prev) => {
        const subs = resolveCardSubtexts(prev.titleCardText);
        return {
          ...prev,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => {
            const nextStyles = subs.map((item, idx) => {
              const st = resolveCardSubtextStyle(prevView.titleCard, item.id, idx);
              return item.id === subtextId ? { ...st, freeX, freeY } : st;
            });
            return {
              ...prevView,
              titleCard: { ...prevView.titleCard, subtextStyles: nextStyles },
            };
          }),
        };
      }),
    [commitEditor]
  );

  const handleMoveEndCardSubtext = useCallback(
    (subtextId: string, freeX: number, freeY: number) =>
      commitEditor((prev) => {
        const subs = resolveCardSubtexts(prev.endCardText);
        return {
          ...prev,
          views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => {
            const nextStyles = subs.map((item, idx) => {
              const st = resolveCardSubtextStyle(prevView.endCard, item.id, idx);
              return item.id === subtextId ? { ...st, freeX, freeY } : st;
            });
            return {
              ...prevView,
              endCard: { ...prevView.endCard, subtextStyles: nextStyles },
            };
          }),
        };
      }),
    [commitEditor]
  );

  const handleToggleTitleCardVisible = useCallback(() => {
    commitEditor((prev) => {
      const currentEnabled = prev.views[prev.exportConfig.aspectRatio].titleCard.enabled;
      const nextEnabled = !currentEnabled;
      const nextTitleText = nextEnabled ? seedTitleCardTextIfEmpty(prev) : prev.titleCardText;
      return {
        ...prev,
        titleCardText: nextTitleText,
        views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
          ...prevView,
          titleCard: { ...prevView.titleCard, enabled: nextEnabled },
        })),
      };
    });
  }, [commitEditor, seedTitleCardTextIfEmpty]);

  const handleToggleEndCardVisible = useCallback(() => {
    commitEditor((prev) => {
      const currentEnabled = prev.views[prev.exportConfig.aspectRatio].endCard.enabled;
      const nextEnabled = !currentEnabled;
      const nextEndText = nextEnabled ? seedEndCardTextIfEmpty(prev) : prev.endCardText;
      return {
        ...prev,
        endCardText: nextEndText,
        views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, (prevView) => ({
          ...prevView,
          endCard: { ...prevView.endCard, enabled: nextEnabled },
        })),
      };
    });
  }, [commitEditor, seedEndCardTextIfEmpty]);

  const handleChangeLayerOrder = useCallback(
    (nextOrder: OverlayLayerId[]) => {
      const normalized = normalizeLayerOrder(nextOrder);
      commitActiveView((prevView) => ({
        ...prevView,
        layerOrder: normalized,
      }));
    },
    [commitActiveView]
  );

  const handleToggleBgVisible = useCallback(() => {
    const cur = editorRef.current;
    if (!cur.views[cur.exportConfig.aspectRatio].bgAsset) return;
    commitActiveView((prevView) => {
      const currentlyVisible =
        prevView.background.mode === "image" && prevView.background.imageVisible !== false;
      return {
        ...prevView,
        background: currentlyVisible
          ? { ...prevView.background, imageVisible: false }
          : { ...prevView.background, mode: "image", imageVisible: true },
      };
    });
  }, [commitActiveView]);

  const handleToggleParticlesVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        particles: { ...prevView.particles, enabled: !prevView.particles.enabled },
      })),
    [commitActiveView]
  );

  const handleToggleLogoVisible = useCallback(() => {
    const cur = editorRef.current;
    if (!cur.views[cur.exportConfig.aspectRatio].logoAsset) return;
    commitActiveView((prevView) => ({
      ...prevView,
      logo: { ...prevView.logo, enabled: !prevView.logo.enabled },
    }));
  }, [commitActiveView]);

  const handleToggleVisualizerVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        visualizer: { ...prevView.visualizer, enabled: !prevView.visualizer.enabled },
      })),
    [commitActiveView]
  );

  const handleToggleLyricsVisible = useCallback(
    () =>
      commitActiveView((prevView) => ({
        ...prevView,
        style: { ...prevView.style, enabled: prevView.style.enabled === false },
      })),
    [commitActiveView]
  );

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
    if (editorRef.current.audioAsset) {
      void exportMgr.handleStartExport();
    }
  }, [exportMgr.handleStartExport, exportMgr.showExportToast, isExportRunning, requestExportScroll]);
  const handleQuickApplyPreset = useCallback(
    (id: string) => void presetsMgr.handleApplyPreset(id),
    [presetsMgr.handleApplyPreset]
  );
  const handleResetExportDir = useCallback(
    () => void exportMgr.handleChangeExportDir(null),
    [exportMgr.handleChangeExportDir]
  );
  const handleCancelOverwrite = useCallback(
    () => exportMgr.setPendingOverwrite(null),
    [exportMgr.setPendingOverwrite]
  );

  const customizedByRatio = useMemo(
    () => ({
      "16:9": views["16:9"].customized,
      "9:16": views["9:16"].customized,
      "1:1": views["1:1"].customized,
    }),
    [views]
  );
  const hasAnyBgImage = useMemo(
    () => ASPECT_RATIOS.some((r) => Boolean(views[r].bgAsset)),
    [views]
  );
  const hasAnyLogoImage = useMemo(
    () => ASPECT_RATIOS.some((r) => Boolean(views[r].logoAsset)),
    [views]
  );

  const hasApiKey = Boolean(serverConfig.hasEnvApiKey || settings.apiKey.trim());

  const shiftedCuesForTiming = useMemo(
    () => applyOffset(cues, exportConfig.offsetMs, playback.duration > 0 ? playback.duration : undefined),
    [cues, exportConfig.offsetMs, playback.duration]
  );

  const activeTrimRange = useMemo(
    () =>
      resolveExportTrimRange({
        trimStartSec: exportConfig.trimStartSec,
        trimEndSec: exportConfig.trimEndSec,
        totalDurationSec: playback.duration,
      }),
    [exportConfig.trimStartSec, exportConfig.trimEndSec, playback.duration]
  );

  const exportDeadAir = useMemo(
    () =>
      resolveExportDeadAir({
        titleCard,
        titleCardText,
        endCard,
        endCardText,
        shiftedCues: shiftedCuesForTiming,
        clipStartSec: activeTrimRange.startSec,
        clipAudioDurationSec: activeTrimRange.clipDurationSec,
        lyricsEnabled: style.enabled !== false,
      }),
    [
      titleCard,
      titleCardText,
      endCard,
      endCardText,
      shiftedCuesForTiming,
      activeTrimRange.startSec,
      activeTrimRange.clipDurationSec,
      style.enabled,
    ]
  );
  deadAirRef.current = {
    introDeadAirSec: exportDeadAir.introDeadAirSec,
    outroDeadAirSec: exportDeadAir.outroDeadAirSec,
  };

  // Clamp paused virtual playhead back within bounds if dead air is reduced or turned off
  useEffect(() => {
    if (playback.isPlaying) return;
    const t = playback.playbackStore.getTime();
    const minAllowed = Math.min(0, activeTrimRange.startSec - exportDeadAir.introDeadAirSec);
    const maxAllowed = Math.max(
      playback.duration,
      activeTrimRange.endSec + exportDeadAir.outroDeadAirSec
    );
    if (t < minAllowed - 0.005) {
      playback.playbackStore.setTime(minAllowed);
    } else if (playback.duration > 0 && t > maxAllowed + 0.005) {
      playback.playbackStore.setTime(maxAllowed);
    }
  }, [
    playback.isPlaying,
    playback.playbackStore,
    playback.duration,
    activeTrimRange.startSec,
    activeTrimRange.endSec,
    exportDeadAir.introDeadAirSec,
    exportDeadAir.outroDeadAirSec,
  ]);

  const titleCardTiming = useMemo(
    () =>
      resolveTitleCardTiming({
        config: titleCard,
        text: titleCardText,
        shiftedCues: shiftedCuesForTiming,
        clipStartSec: activeTrimRange.startSec - exportDeadAir.introDeadAirSec,
        clipDurationSec: exportDeadAir.totalOutputSec,
        lyricsEnabled: style.enabled !== false,
        lyricsStyleY: style.y,
      }),
    [
      titleCard,
      titleCardText,
      shiftedCuesForTiming,
      activeTrimRange.startSec,
      exportDeadAir.introDeadAirSec,
      exportDeadAir.totalOutputSec,
      style.enabled,
      style.y,
    ]
  );

  const endCardTiming = useMemo(
    () =>
      resolveEndCardTiming({
        config: endCard,
        text: endCardText,
        shiftedCues: shiftedCuesForTiming,
        clipStartSec: activeTrimRange.startSec - exportDeadAir.introDeadAirSec,
        clipDurationSec: exportDeadAir.totalOutputSec,
        lyricsEnabled: style.enabled !== false,
      }),
    [
      endCard,
      endCardText,
      shiftedCuesForTiming,
      activeTrimRange.startSec,
      exportDeadAir.introDeadAirSec,
      exportDeadAir.totalOutputSec,
      style.enabled,
    ]
  );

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
        onSelectAspectRatio={handleSelectAspectRatio}
        onCopyViewFrom={handleCopyViewFrom}
        onResetActiveView={handleResetActiveView}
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

      {/* Main 3-Pane Studio */}
      <div className="grid min-h-0 flex-1 grid-cols-[310px_1fr_360px]">
        {/* Left: Media & Lyrics Source */}
        <MediaPanel
          audioAsset={audioAsset}
          bgAsset={bgAsset}
          logoAsset={logoAsset}
          background={background}
          particles={particles}
          logo={logo}
          aspectRatio={exportConfig.aspectRatio}
          isPlaying={playback.isPlaying}
          previewParticlesMotion={previewParticlesMotion}
          languageCode={languageCode}
          customLanguage={customLanguage}
          pastedLyrics={pastedLyrics}
          isUploadingAudio={isUploadingAudio}
          isUploadingBg={isUploadingBg}
          isUploadingLogo={isUploadingLogo}
          isProcessingLyrics={lyricsJobs.isProcessingLyrics}
          lyricsJob={lyricsJobs.lyricsJob}
          lyricsStatusMessage={lyricsJobs.lyricsStatusMessage}
          hasApiKey={hasApiKey}
          hasCues={cues.length > 0}
          onUploadAudio={handleUploadAudio}
          onUploadBg={handleUploadBg}
          onRemoveBg={handleRemoveBg}
          onUploadLogo={handleUploadLogo}
          onRemoveLogo={handleRemoveLogo}
          onChangeBackground={handleChangeBackground}
          onChangeParticles={handleChangeParticles}
          onSelectParticleEffect={handleSelectParticleEffect}
          onResetParticles={handleResetParticles}
          onTogglePreviewParticlesMotion={handleTogglePreviewParticlesMotion}
          onChangeLogo={handleChangeLogo}
          onChangeLanguage={handleChangeLanguage}
          onChangeCustomLanguage={handleChangeCustomLanguage}
          onChangePastedLyrics={handleChangePastedLyrics}
          onGenerateLyrics={handleGenerateLyrics}
          onAlignLyrics={handleAlignLyrics}
          onCancelLyrics={lyricsJobs.handleCancelLyrics}
          onImportSubtitleFile={lyricsJobs.handleImportSubtitleFile}
          onImportSubtitleText={handleImportSubtitleText}
          onDropError={setToastError}
          onOpenSettings={handleOpenSettings}
        />

        {/* Center: Interactive Preview Canvas */}
        <PreviewCanvas
          audioAsset={audioAsset}
          bgAsset={bgAsset}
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
          isStoppedAtTrimEnd={playback.isStoppedAtTrimEnd}
          volume={playback.volume}
          isMuted={playback.isMuted}
          isLengthLocked={isLengthLocked}
          lockedLengthSec={lockedLengthSec}
          timelineSnapEnabled={timelineSnapEnabled}
          onTogglePlay={playback.handleTogglePlay}
          onRestart={playback.handleRestart}
          onSeek={playback.handleSeek}
          onScrubStart={playback.handleScrubStart}
          onScrubEnd={playback.handleScrubEnd}
          onChangeTrimRange={handleChangeTrimRange}
          onChangeFade={handleChangeFade}
          onChangeLengthLock={handleChangeLengthLock}
          onToggleTimelineSnap={toggleTimelineSnap}
          onChangeVolume={playback.handleChangeVolume}
          onToggleMute={playback.handleToggleMute}
          onChangeOffset={handleChangeOffset}
          onChangeLogoPos={handleChangeLogoPos}
          onChangeLyricsPos={handleChangeLyricsPos}
          onChangeVisualizerPos={handleChangeVisualizerPos}
          onChangeTitleCardPos={handleChangeTitleCardPos}
          onChangeEndCardPos={handleChangeEndCardPos}
          onResizeTitleCardBounds={handleResizeTitleCardBounds}
          onResizeEndCardBounds={handleResizeEndCardBounds}
          onMoveTitleCardSubtext={handleMoveTitleCardSubtext}
          onMoveEndCardSubtext={handleMoveEndCardSubtext}
          onDragStart={beginHistoryTransaction}
          onDragEnd={endHistoryTransaction}
          onToggleBgVisible={handleToggleBgVisible}
          onToggleParticlesVisible={handleToggleParticlesVisible}
          onToggleLogoVisible={handleToggleLogoVisible}
          onToggleVisualizerVisible={handleToggleVisualizerVisible}
          onToggleLyricsVisible={handleToggleLyricsVisible}
          onToggleTitleCardVisible={handleToggleTitleCardVisible}
          onToggleEndCardVisible={handleToggleEndCardVisible}
          onChangeLayerOrder={handleChangeLayerOrder}
          zoomActionsRef={previewZoomActionsRef}
        />

        {/* Right: Tabbed Inspector */}
        <aside className="flex h-full min-h-0 flex-col border-l border-[#434343] bg-[#202020]">
          <div className="grid shrink-0 grid-cols-3 border-b border-[#434343] bg-[#1b1b1b] text-xs font-medium">
            {RIGHT_TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setRightTab(id)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 transition ${
                  rightTab === id
                    ? "border-[#FF6600] bg-[#252525] text-white"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
            {rightTab === "lyrics" && (
              <CueEditor
                cues={cues}
                offsetMs={exportConfig.offsetMs}
                playbackStore={playback.playbackStore}
                duration={playback.duration}
                outputName={exportConfig.outputName}
                lyricsVisible={style.enabled !== false}
                defaultFontFamily={style.fontFamily}
                karaokeUnit={style.karaokeUnit ?? "syllable"}
                hasAudio={Boolean(audioAsset)}
                isProcessingLyrics={lyricsJobs.isProcessingLyrics}
                onToggleLyricsVisible={handleToggleLyricsVisible}
                onChangeCues={handleChangeCues}
                onSeek={playback.handleSeek}
                onPlayFrom={playback.handlePlayFrom}
                onAlignWords={handleAlignWords}
              />
            )}
            {rightTab === "style" && (
              <StylePanel
                activeSubTab={styleSubTab}
                onChangeSubTab={setStyleSubTab}
                style={style}
                visualizer={visualizer}
                titleCard={titleCard}
                titleCardText={titleCardText}
                titleCardTiming={titleCardTiming}
                endCard={endCard}
                endCardText={endCardText}
                endCardTiming={endCardTiming}
                deadAir={exportDeadAir}
                aspectRatio={exportConfig.aspectRatio}
                charBgAssets={charBgAssets}
                sampleLyricText={cues[0]?.text || "Your timed lyrics appear here"}
                previewTextMotion={previewTextMotion}
                onTogglePreviewTextMotion={handleTogglePreviewTextMotion}
                onUploadCharBgImages={handleUploadCharBgImages}
                presets={presetsMgr.savedPresets}
                defaultPresetId={presetsMgr.defaultPresetId}
                isApplyingPreset={presetsMgr.isApplyingPresetId !== null}
                onQuickApplyPreset={handleQuickApplyPreset}
                onOpenPresetsModal={presetsMgr.handleOpenPresetsModal}
                onChangeStyle={handleChangeStyle}
                onChangeVisualizer={handleChangeVisualizer}
                onChangeTitleCard={handleChangeTitleCard}
                onChangeTitleCardText={handleChangeTitleCardText}
                onFillTitleFromSongInfo={handleFillTitleFromSongInfo}
                onMatchTitleToLyricsStyle={handleMatchTitleToLyricsStyle}
                onResetTitleCard={handleResetTitleCard}
                onChangeEndCard={handleChangeEndCard}
                onChangeEndCardText={handleChangeEndCardText}
                onFillEndFromSongInfo={handleFillEndFromSongInfo}
                onMatchEndToTitleCardStyle={handleMatchEndToTitleCardStyle}
                onMatchEndToLyricsStyle={handleMatchEndToLyricsStyle}
                onResetEndCard={handleResetEndCard}
                onResetStyleAndVisualizer={handleResetStyleAndVisualizer}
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
                onChangeExport={handleChangeExport}
                onChangeLengthLock={handleChangeLengthLock}
                onEditDragStart={beginHistoryTransaction}
                onEditDragEnd={endHistoryTransaction}
                onSelectAspectRatio={handleSelectAspectRatio}
                onToggleMultiExport={exportMgr.handleToggleMultiExport}
                onToggleMultiExportRatio={exportMgr.handleToggleMultiExportRatio}
                onTogglePreviewClip={playback.handleTogglePreviewClip}
                onChangeExportDir={exportMgr.handleChangeExportDir}
                onBrowseExportDir={exportMgr.handleBrowseExportDir}
                onResetExportDir={handleResetExportDir}
                onStartExport={exportMgr.handleStartExport}
                onExportSaveAs={exportMgr.handleExportSaveAs}
                onConfirmOverwrite={exportMgr.handleConfirmOverwrite}
                onCancelOverwrite={handleCancelOverwrite}
                onCancelExport={exportMgr.handleCancelExport}
                onRevealExport={exportMgr.handleRevealExport}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        serverConfig={serverConfig}
        browserCapabilities={browserCapabilities}
        settings={settings}
        onSave={setSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Saved Projects Modal */}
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

      {/* Studio Presets Modal */}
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
    </div>
  );
}
