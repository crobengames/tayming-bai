import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Film, FolderOpen, ListMusic, Loader2, Palette, Redo2, Save, Settings, Undo2 } from "lucide-react";
import {
  getCurrentYearString,
  stripMp4Extension,
  type AppServerConfig,
  type AspectRatio,
  type BackgroundConfig,
  type ExportCheckResponse,
  type ExportConfig,
  type ExportLocationInfo,
  type LoadedPresetResponse,
  type LoadedProjectResponse,
  type LogoConfig,
  type LyricCue,
  type LyricJobProgress,
  type MediaAsset,
  type PresetApplyOptions,
  type PresetsListResponse,
  type PresetSummary,
  type ProjectsListResponse,
  type ProjectSummary,
  type SavePresetPayload,
  type SaveProjectViewPayload,
} from "./shared/types";
import {
  ASPECT_RATIOS,
  buildAspectRatioOutputName,
  copyAspectView,
  createInitialAspectViewsSnapshot,
  getDefaultMultiExportRatios,
  orderAspectRatios,
  resetAspectViewToDefaults,
  stripAspectRatioSuffix,
  switchActiveAspectView,
  updateActiveAspectView,
  type AspectViewBase,
  type AspectViewSnapshot,
  type AspectViewsMap,
  type AspectViewsSnapshotMap,
} from "./shared/aspectViews";
import { applyPresetToState, DEFAULT_PRESET_APPLY_OPTIONS } from "./shared/presets";
import {
  computeFadeGainAtTime,
  parseLrc,
  parseSrt,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "./shared/subtitles";
import {
  DEFAULT_DRAFT,
  hasSavedDraft,
  loadInitialDraft,
  useClientSettings,
  useDebouncedDraftSave,
} from "./hooks/useProjectDraft";
import { useEditorHistory } from "./hooks/useEditorHistory";
import { useAudioWaveform } from "./hooks/useAudioWaveform";
import { AspectViewSwitcher } from "./components/AspectViewSwitcher";
import { MediaPanel } from "./components/MediaPanel";
import { PreviewCanvas } from "./components/PreviewCanvas";
import { CueEditor } from "./components/CueEditor";
import { StylePanel } from "./components/StylePanel";
import {
  ExportPanel,
  type ExportBatchItemState,
  type ExportState,
  type PendingOverwriteItem,
  type PendingOverwritePrompt,
} from "./components/ExportPanel";
import { SettingsModal } from "./components/SettingsModal";
import { ProjectsModal } from "./components/ProjectsModal";
import { PresetsModal } from "./components/PresetsModal";

type RightTab = "lyrics" | "style" | "export";

function isTextInputElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return !["range", "checkbox", "radio", "button", "submit", "color", "file"].includes(type);
  }
  return false;
}

function isRangeSliderElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  return el.tagName.toLowerCase() === "input" && (el as HTMLInputElement).type.toLowerCase() === "range";
}

async function fetchMediaMeta(id: string | undefined): Promise<MediaAsset | null> {
  if (!id) return null;
  try {
    const res = await fetch(`/api/media/${encodeURIComponent(id)}/meta`);
    if (!res.ok) return null;
    return (await res.json()) as MediaAsset;
  } catch {
    return null;
  }
}

function buildViewsFromDraft(
  draftViews: AspectViewsMap<AspectViewBase>
): AspectViewsSnapshotMap {
  return {
    "16:9": { ...draftViews["16:9"], bgAsset: null, logoAsset: null },
    "9:16": { ...draftViews["9:16"], bgAsset: null, logoAsset: null },
    "1:1": { ...draftViews["1:1"], bgAsset: null, logoAsset: null },
  };
}

function buildViewsFromLoadedProject(loaded: LoadedProjectResponse): AspectViewsSnapshotMap {
  const { project, bgAsset: activeBg, logoAsset: activeLogo, viewAssets } = loaded;
  const result = {} as AspectViewsSnapshotMap;

  for (const ratio of ASPECT_RATIOS) {
    const savedView = project.views?.[ratio];
    const assets = viewAssets?.[ratio] ?? {
      bgAsset: ratio === project.exportConfig.aspectRatio ? activeBg : null,
      logoAsset: ratio === project.exportConfig.aspectRatio ? activeLogo : null,
    };

    const rawBg = savedView ? savedView.background : project.background;
    const rawLogo = savedView ? savedView.logo : project.logo;
    const rawStyle = savedView ? savedView.style : project.style;
    const rawVisualizer = savedView ? savedView.visualizer : project.visualizer;

    const nextBg: BackgroundConfig = {
      ...rawBg,
      imageAssetId: assets.bgAsset?.id,
    };
    const nextLogo: LogoConfig = {
      ...rawLogo,
      assetId: assets.logoAsset?.id,
      enabled: Boolean(rawLogo.enabled && assets.logoAsset),
    };

    result[ratio] = {
      customized: savedView ? Boolean(savedView.customized) : ratio === project.exportConfig.aspectRatio,
      bgAsset: assets.bgAsset,
      logoAsset: assets.logoAsset,
      background: nextBg,
      logo: nextLogo,
      style: rawStyle,
      visualizer: rawVisualizer,
    };
  }

  return result;
}

function serializeViewsForSave(
  views: AspectViewsSnapshotMap
): Record<AspectRatio, SaveProjectViewPayload> {
  const out = {} as Record<AspectRatio, SaveProjectViewPayload>;
  for (const ratio of ASPECT_RATIOS) {
    const v = views[ratio];
    out[ratio] = {
      customized: v.customized,
      background: v.background,
      logo: v.logo,
      style: v.style,
      visualizer: v.visualizer,
    };
  }
  return out;
}

function buildProjectFingerprint(params: {
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  exportConfig: ExportConfig;
  audioId: string | null;
  views: AspectViewsSnapshotMap;
}): string {
  const normalizedViews: Record<
    AspectRatio,
    {
      customized: boolean;
      background: BackgroundConfig;
      logo: LogoConfig;
      style: AspectViewSnapshot["style"];
      visualizer: AspectViewSnapshot["visualizer"];
      bgId: string | null;
      logoId: string | null;
    }
  > = {
    "16:9": {
      customized: params.views["16:9"].customized,
      background: params.views["16:9"].background,
      logo: params.views["16:9"].logo,
      style: params.views["16:9"].style,
      visualizer: params.views["16:9"].visualizer,
      bgId: params.views["16:9"].bgAsset?.id ?? null,
      logoId: params.views["16:9"].logoAsset?.id ?? null,
    },
    "9:16": {
      customized: params.views["9:16"].customized,
      background: params.views["9:16"].background,
      logo: params.views["9:16"].logo,
      style: params.views["9:16"].style,
      visualizer: params.views["9:16"].visualizer,
      bgId: params.views["9:16"].bgAsset?.id ?? null,
      logoId: params.views["9:16"].logoAsset?.id ?? null,
    },
    "1:1": {
      customized: params.views["1:1"].customized,
      background: params.views["1:1"].background,
      logo: params.views["1:1"].logo,
      style: params.views["1:1"].style,
      visualizer: params.views["1:1"].visualizer,
      bgId: params.views["1:1"].bgAsset?.id ?? null,
      logoId: params.views["1:1"].logoAsset?.id ?? null,
    },
  };

  return JSON.stringify({
    cues: params.cues,
    pastedLyrics: params.pastedLyrics,
    languageCode: params.languageCode,
    customLanguage: params.customLanguage,
    exportConfig: params.exportConfig,
    audioId: params.audioId,
    views: normalizedViews,
  });
}

function patchExportConfig(prev: ExportConfig, patch: Partial<ExportConfig>): ExportConfig {
  const next: ExportConfig = { ...prev, ...patch };
  if (patch.outputName !== undefined && patch.title === undefined) {
    const prevBase = stripMp4Extension(prev.outputName);
    const prevTitle = (prev.title ?? "").trim();
    if (!prevTitle || prevTitle === prevBase) {
      next.title = stripMp4Extension(patch.outputName);
    }
  }
  return next;
}

const BG_CONTINUOUS_KEYS = new Set([
  "color",
  "dimOpacity",
  "overlayColor",
  "overlayOpacity",
  "vignetteSoftness",
  "effectIntensity",
  "effectColor",
  "effectSecondaryColor",
  "hueDegrees",
  "mosaicSize",
  "tileCount",
  "posterizeLevels",
  "scale",
  "offsetX",
  "offsetY",
  "rotation",
]);

const LOGO_CONTINUOUS_KEYS = new Set(["x", "y", "widthPct", "opacity"]);

const STYLE_CONTINUOUS_KEYS = new Set([
  "transitionMs",
  "fadeMs",
  "inactiveOpacity",
  "x",
  "y",
  "maxWidthPct",
  "fontSizePx",
  "textColor",
  "textGradientColors",
  "outlineColor",
  "outlineWidth",
  "shadowColor",
  "shadowDepth",
  "boxColor",
  "boxOpacity",
]);

const VIZ_CONTINUOUS_KEYS = new Set([
  "x",
  "y",
  "widthPct",
  "heightPct",
  "color",
  "gradientColors",
  "opacity",
]);

const EXPORT_CONTINUOUS_KEYS = new Set([
  "offsetMs",
  "outputName",
  "artist",
  "title",
  "year",
  "trimStartSec",
  "trimEndSec",
  "fadeInSec",
  "fadeOutSec",
]);

function getPatchCoalesceKey(
  scope: string,
  patch: Record<string, unknown>,
  continuousKeys: ReadonlySet<string>
): string | undefined {
  const keys = Object.keys(patch);
  if (keys.length === 0) return undefined;
  if (keys.every((k) => continuousKeys.has(k))) {
    return `${scope}:${keys.sort().join(",")}`;
  }
  return undefined;
}

function getCuesCoalesceKey(prevCues: LyricCue[], nextCues: LyricCue[]): string | undefined {
  if (prevCues.length !== nextCues.length) return undefined;
  let changedTextCueId: string | null = null;
  for (let i = 0; i < prevCues.length; i++) {
    const a = prevCues[i];
    const b = nextCues[i];
    if (a.id !== b.id || a.startSec !== b.startSec || a.endSec !== b.endSec) {
      return undefined;
    }
    if (a.text !== b.text) {
      if (changedTextCueId !== null) return undefined;
      changedTextCueId = a.id;
    }
  }
  return changedTextCueId ? `cue-text:${changedTextCueId}` : undefined;
}

export default function App() {
  const hadInitialDraft = useMemo(() => hasSavedDraft(), []);
  const initialDraft = useMemo(() => loadInitialDraft(), []);

  const [serverConfig, setServerConfig] = useState<AppServerConfig>({
    hasEnvApiKey: false,
    defaultModel: "gemini-helium",
    ffmpegAvailable: true,
    ffprobeAvailable: true,
  });
  const { settings, setSettings } = useClientSettings(serverConfig.defaultModel);
  const [settingsOpen, setSettingsOpen] = useState(false);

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
    exportConfig: initialDraft.exportConfig,
    views: buildViewsFromDraft(initialDraft.views),
  });

  const {
    audioAsset,
    cues,
    pastedLyrics,
    languageCode,
    customLanguage,
    exportConfig,
    views,
  } = editor;

  const activeRatio = exportConfig.aspectRatio;
  const activeView = views[activeRatio];
  const { bgAsset, logoAsset, background, logo, style, visualizer } = activeView;
  const customizedByRatio: Record<AspectRatio, boolean> = {
    "16:9": views["16:9"].customized,
    "9:16": views["9:16"].customized,
    "1:1": views["1:1"].customized,
  };

  const commitActiveView = (
    updater: (view: AspectViewSnapshot) => AspectViewSnapshot,
    options?: { coalesceKey?: string }
  ) => {
    commitEditor(
      (prev) => ({
        ...prev,
        views: updateActiveAspectView(prev.views, prev.exportConfig.aspectRatio, updater),
      }),
      options
    );
  };

  // Saved project tracking
  const [activeProjectId, setActiveProjectId] = useState<string | null>(
    initialDraft.activeProjectId ?? null
  );
  const [activeProjectName, setActiveProjectName] = useState<string | null>(
    initialDraft.activeProjectName ?? null
  );
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<ProjectSummary[]>([]);
  const [projectsDir, setProjectsDir] = useState("");
  const [defaultProjectsDir, setDefaultProjectsDir] = useState("");
  const [recentProjectDirs, setRecentProjectDirs] = useState<string[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isBrowsingDir, setIsBrowsingDir] = useState(false);
  const [lastSavedFingerprint, setLastSavedFingerprint] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState("");

  // Presets tracking
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetsFocusSave, setPresetsFocusSave] = useState(false);
  const [savedPresets, setSavedPresets] = useState<PresetSummary[]>([]);
  const [defaultPresetId, setDefaultPresetId] = useState<string | null>(null);
  const [presetsDir, setPresetsDir] = useState("");
  const [defaultPresetsDir, setDefaultPresetsDir] = useState("");
  const [recentPresetDirs, setRecentPresetDirs] = useState<string[]>([]);
  const [isLoadingPresets, setIsLoadingPresets] = useState(false);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [isApplyingPresetId, setIsApplyingPresetId] = useState<string | null>(null);
  const [isBrowsingPresetsDir, setIsBrowsingPresetsDir] = useState(false);

  const [rightTab, setRightTab] = useState<RightTab>("lyrics");
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isProcessingLyrics, setIsProcessingLyrics] = useState(false);
  const [lyricsJob, setLyricsJob] = useState<LyricJobProgress | null>(null);
  const [lyricsStatusMessage, setLyricsStatusMessage] = useState("");
  const [toastError, setToastError] = useState("");

  const [exportState, setExportState] = useState<ExportState>({
    status: "idle",
    progress: 0,
    message: "",
  });
  const [multiExportEnabled, setMultiExportEnabled] = useState(false);
  const [multiExportRatios, setMultiExportRatios] = useState<AspectRatio[]>([
    "16:9",
    "9:16",
    "1:1",
  ]);
  const [exportDir, setExportDir] = useState("");
  const [defaultExportDir, setDefaultExportDir] = useState("");
  const [recentExportDirs, setRecentExportDirs] = useState<string[]>([]);
  const [isBrowsingExportDir, setIsBrowsingExportDir] = useState(false);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwritePrompt | null>(null);

  // Audio playback + Web Audio analyser state
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const isScrubbingRef = useRef(false);
  const clipPreviewEndRef = useRef<number | null>(null);
  const pendingPlaybackRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const { peaks: waveformPeaks, isLoading: isWaveformLoading } = useAudioWaveform(audioAsset);
  const eventSourceRef = useRef<EventSource | null>(null);
  const exportPollTimerRef = useRef<number | null>(null);
  const batchCancelledRef = useRef(false);
  const activeBatchJobIdRef = useRef<string | null>(null);
  const lyricsEventSourceRef = useRef<EventSource | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreviewingClip, setIsPreviewingClip] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);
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

  // Auto-save draft locally (Wait until initial media hydration finishes so we don't clobber IDs)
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
        logo: {
          ...v.logo,
          assetId: v.logo.assetId ?? (isHydratingMedia ? initView.logo.assetId : undefined),
        },
        style: v.style,
        visualizer: v.visualizer,
      };
    }
    const activeSerialized = serializedViews[exportConfig.aspectRatio];
    return {
      cues,
      pastedLyrics,
      languageCode,
      customLanguage,
      background: activeSerialized.background,
      logo: activeSerialized.logo,
      style: activeSerialized.style,
      visualizer: activeSerialized.visualizer,
      exportConfig,
      views: serializedViews,
      audioAssetId: audioAsset?.id ?? (isHydratingMedia ? initialDraft.audioAssetId : undefined),
      activeProjectId,
      activeProjectName,
    };
  }, [
    cues,
    pastedLyrics,
    languageCode,
    customLanguage,
    exportConfig,
    views,
    audioAsset?.id,
    isHydratingMedia,
    initialDraft.audioAssetId,
    initialDraft.views,
    activeProjectId,
    activeProjectName,
  ]);
  useDebouncedDraftSave(draftSnapshot);

  const currentFingerprint = useMemo(
    () =>
      buildProjectFingerprint({
        cues,
        pastedLyrics,
        languageCode,
        customLanguage,
        exportConfig,
        audioId: audioAsset?.id ?? null,
        views,
      }),
    [cues, pastedLyrics, languageCode, customLanguage, exportConfig, audioAsset?.id, views]
  );

  const isDirty = useMemo(() => {
    if (!activeProjectId || !lastSavedFingerprint) {
      return Boolean(
        audioAsset ||
          cues.length > 0 ||
          pastedLyrics.trim() ||
          ASPECT_RATIOS.some((r) => views[r].customized)
      );
    }
    return currentFingerprint !== lastSavedFingerprint;
  }, [
    activeProjectId,
    lastSavedFingerprint,
    currentFingerprint,
    audioAsset,
    cues.length,
    pastedLyrics,
    views,
  ]);

  // Fetch local server config & rehydrate persisted media / active project on load
  useEffect(() => {
    let cancelled = false;

    fetch("/api/config")
      .then((res) => res.json())
      .then((data: AppServerConfig) => {
        if (!cancelled) setServerConfig(data);
      })
      .catch(() => {
        if (!cancelled) {
          setToastError("Cannot reach local backend server on port 3001. Run npm run dev.");
        }
      });

    fetch("/api/export/location")
      .then((res) => res.json())
      .then((data: ExportLocationInfo) => {
        if (!cancelled && data.exportDir) {
          setExportDir(data.exportDir);
          setDefaultExportDir(data.defaultExportDir || "");
          setRecentExportDirs(Array.isArray(data.recentExportDirs) ? data.recentExportDirs : []);
        }
      })
      .catch(() => {});

    fetch("/api/presets")
      .then((res) => res.json())
      .then(async (data: PresetsListResponse) => {
        if (cancelled) return;
        if (Array.isArray(data.presets)) setSavedPresets(data.presets);
        setDefaultPresetId(data.defaultPresetId ?? null);
        if (data.presetsDir) setPresetsDir(data.presetsDir);
        if (data.defaultPresetsDir) setDefaultPresetsDir(data.defaultPresetsDir);
        if (Array.isArray(data.recentDirs)) setRecentPresetDirs(data.recentDirs);

        if (!hadInitialDraft && data.defaultPresetId) {
          try {
            const presetRes = await fetch(
              `/api/presets/${encodeURIComponent(data.defaultPresetId)}`
            );
            if (!presetRes.ok || cancelled) return;
            const loaded = (await presetRes.json()) as LoadedPresetResponse;
            if (cancelled) return;
            resetEditorHistory((prev) => ({
              ...prev,
              ...applyPresetToState(prev, loaded, DEFAULT_PRESET_APPLY_OPTIONS),
            }));
          } catch {
            // Fall back silently to factory defaults if default preset fails to load
          }
        }
      })
      .catch(() => {});

    const restoreMediaAndProject = async () => {
      try {
        if (!hadInitialDraft) {
          return;
        }
        const uniqueMediaIds = new Set<string>();
        for (const ratio of ASPECT_RATIOS) {
          const v = initialDraft.views[ratio];
          if (v.background.imageAssetId) uniqueMediaIds.add(v.background.imageAssetId);
          if (v.logo.assetId) uniqueMediaIds.add(v.logo.assetId);
        }

        const uniqueIdList = Array.from(uniqueMediaIds);
        const [audioMeta, fetchedMediaList, projectRes] = await Promise.all([
          fetchMediaMeta(initialDraft.audioAssetId),
          Promise.all(uniqueIdList.map((id) => fetchMediaMeta(id))),
          initialDraft.activeProjectId
            ? fetch(`/api/projects/${encodeURIComponent(initialDraft.activeProjectId)}`)
                .then(async (res) => (res.ok ? ((await res.json()) as LoadedProjectResponse) : null))
                .catch(() => null)
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        const metaById = new Map<string, MediaAsset>();
        uniqueIdList.forEach((id, idx) => {
          const meta = fetchedMediaList[idx];
          if (meta) metaById.set(id, meta);
        });

        const restoredAudio = audioMeta ?? projectRes?.audioAsset ?? null;
        if (restoredAudio?.durationSec) {
          setDuration(restoredAudio.durationSec);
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
              (ratio === projectRes?.project.exportConfig.aspectRatio
                ? projectRes.bgAsset
                : null);
            const fallbackProjectLogo =
              projectViewAssets?.logoAsset ??
              (ratio === projectRes?.project.exportConfig.aspectRatio
                ? projectRes.logoAsset
                : null);

            const restoredBg = (draftBgId ? metaById.get(draftBgId) : null) ?? fallbackProjectBg ?? null;
            const restoredLogo =
              (draftLogoId ? metaById.get(draftLogoId) : null) ?? fallbackProjectLogo ?? null;

            nextViews[ratio] = {
              ...prevView,
              bgAsset: restoredBg,
              logoAsset: restoredLogo,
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
          setActiveProjectId(projectRes.project.id);
          setActiveProjectName(projectRes.project.name);
          const loadedViews = buildViewsFromLoadedProject(projectRes);
          setLastSavedFingerprint(
            buildProjectFingerprint({
              cues: projectRes.project.cues || [],
              pastedLyrics: projectRes.project.pastedLyrics || "",
              languageCode: projectRes.project.languageCode || DEFAULT_DRAFT.languageCode,
              customLanguage: projectRes.project.customLanguage || "",
              exportConfig: projectRes.project.exportConfig,
              audioId: projectRes.audioAsset?.id ?? null,
              views: loadedViews,
            })
          );
        } else if (initialDraft.activeProjectId) {
          setActiveProjectId(null);
          setActiveProjectName(null);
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

  // Keep playback duration synced when audioAsset changes (including via undo/redo)
  useEffect(() => {
    if (!audioAsset) {
      setDuration(0);
      setCurrentTime(0);
      setIsPlaying(false);
    } else if (audioAsset.durationSec) {
      setDuration(audioAsset.durationSec);
    }
  }, [audioAsset?.id, audioAsset?.durationSec]);

  // Auto-clear toast error & save success after a short delay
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

  // Active trim & fade config for snappy 60fps live preview parity
  const activeTrimRange = useMemo(
    () =>
      resolveExportTrimRange({
        trimStartSec: exportConfig.trimStartSec,
        trimEndSec: exportConfig.trimEndSec,
        totalDurationSec: duration,
      }),
    [exportConfig.trimStartSec, exportConfig.trimEndSec, duration]
  );

  const activeFadeConfig = useMemo(
    () =>
      resolveExportFadeConfig({
        exportConfig,
        trimRange: activeTrimRange,
      }),
    [exportConfig, activeTrimRange]
  );

  const livePlaybackRef = useRef({
    volume,
    isMuted,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
  });
  livePlaybackRef.current = {
    volume,
    isMuted,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
  };

  const applyLiveAudioGain = (el: HTMLAudioElement | null, timeSec: number) => {
    if (!el) return;
    const { volume: baseVol, isMuted: muted, trimRange, fadeConfig } = livePlaybackRef.current;
    const { audioGain } = computeFadeGainAtTime({ timeSec, trimRange, fade: fadeConfig });
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, baseVol * audioGain));
  };

  // Sync volume, mute, and live fade gain to audio element immediately
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    applyLiveAudioGain(el, el.currentTime);
  }, [volume, isMuted, activeTrimRange, activeFadeConfig]);

  // Keyboard shortcuts: Ctrl+S save, Ctrl+Z/Y/Shift+Z undo/redo, Space play/pause, arrows seek/volume
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleQuickSave();
        return;
      }

      if (settingsOpen || projectsOpen || presetsOpen) return;

      // Alt+1 / Alt+2 / Alt+3: switch aspect-ratio view (16:9 / 9:16 / 1:1)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.code === "Digit1") {
          e.preventDefault();
          handleSelectAspectRatio("16:9");
          return;
        }
        if (e.code === "Digit2") {
          e.preventDefault();
          handleSelectAspectRatio("9:16");
          return;
        }
        if (e.code === "Digit3") {
          e.preventDefault();
          handleSelectAspectRatio("1:1");
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (isTextInputElement(target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (key === "y" && !e.shiftKey) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (e.code === "Space") {
        if (!audioAsset) return;
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (isRangeSliderElement(target)) return;

      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (!audioAsset) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 3 : -3;
        const baseTime = audioRef.current?.currentTime ?? currentTime;
        handleSeek(baseTime + delta);
        return;
      }

      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const delta = e.key === "ArrowUp" ? 0.05 : -0.05;
        if (delta > 0 && isMuted) {
          setIsMuted(false);
        }
        setVolume((prev) => {
          const next = Math.max(0, Math.min(1, Number((prev + delta).toFixed(2))));
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Smooth 60fps rAF time + live audio fade gain update during playback (respects trim bounds)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el && !isScrubbingRef.current && !el.seeking) {
        const { trimRange } = livePlaybackRef.current;
        const stopAtSec =
          clipPreviewEndRef.current ?? (trimRange.isTrimmed ? trimRange.endSec : null);
        if (stopAtSec !== null && el.currentTime >= stopAtSec) {
          el.pause();
          el.currentTime = stopAtSec;
          setCurrentTime(stopAtSec);
          applyLiveAudioGain(el, stopAtSec);
          clipPreviewEndRef.current = null;
          setIsPreviewingClip(false);
          return;
        }
        applyLiveAudioGain(el, el.currentTime);
        setCurrentTime(el.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const uploadMediaFile = async (file: File, kind: "audio" | "image" | "logo"): Promise<MediaAsset> => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("kind", kind);
    const res = await fetch("/api/media/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data as MediaAsset;
  };

  const handleUploadAudio = async (file: File) => {
    setIsUploadingAudio(true);
    setToastError("");
    try {
      const asset = await uploadMediaFile(file, "audio");
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      setCurrentTime(0);
      setIsPlaying(false);
      if (asset.durationSec) setDuration(asset.durationSec);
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
      setLyricsStatusMessage("Audio loaded. Paste lyrics to time or auto-generate from audio.");
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsUploadingAudio(false);
    }
  };

  const handleSelectAspectRatio = (targetRatio: AspectRatio) => {
    if (exportState.status === "running") return;
    if (targetRatio === exportConfig.aspectRatio) return;
    setPendingOverwrite(null);
    replaceEditorPresent((prev) => ({
      ...prev,
      exportConfig: { ...prev.exportConfig, aspectRatio: targetRatio },
      views: switchActiveAspectView(prev.views, prev.exportConfig.aspectRatio, targetRatio),
    }));
  };

  const handleCopyViewFrom = (sourceRatio: AspectRatio) => {
    if (sourceRatio === exportConfig.aspectRatio) return;
    commitEditor((prev) => ({
      ...prev,
      views: copyAspectView(prev.views, sourceRatio, prev.exportConfig.aspectRatio),
    }));
  };

  const handleResetActiveView = () => {
    commitEditor((prev) => ({
      ...prev,
      views: resetAspectViewToDefaults(prev.views, prev.exportConfig.aspectRatio),
    }));
  };

  const handleToggleMultiExport = (enabled: boolean) => {
    setPendingOverwrite(null);
    setMultiExportEnabled(enabled);
    if (enabled) {
      setMultiExportRatios(getDefaultMultiExportRatios(views, exportConfig.aspectRatio));
    }
  };

  const handleToggleMultiExportRatio = (ratio: AspectRatio) => {
    setPendingOverwrite(null);
    setMultiExportRatios((prev) => {
      const exists = prev.includes(ratio);
      if (exists) {
        if (prev.length <= 1) return prev;
        return orderAspectRatios(prev.filter((r) => r !== ratio));
      }
      return orderAspectRatios([...prev, ratio]);
    });
  };

  const handleUploadBg = async (file: File) => {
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
      setToastError((err as Error).message);
    } finally {
      setIsUploadingBg(false);
    }
  };

  const handleRemoveBg = () => {
    // Keep uploaded file on disk for the session so Undo can restore it cleanly
    commitActiveView((prevView) => ({
      ...prevView,
      bgAsset: null,
      background: { ...prevView.background, mode: "color", imageAssetId: undefined },
    }));
  };

  const handleUploadLogo = async (file: File) => {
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
      setToastError((err as Error).message);
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleRemoveLogo = () => {
    // Keep uploaded file on disk for the session so Undo can restore it cleanly
    commitActiveView((prevView) => ({
      ...prevView,
      logoAsset: null,
      logo: { ...prevView.logo, enabled: false, assetId: undefined },
    }));
  };

  const callGeminiLyrics = async (mode: "generate" | "align") => {
    if (!audioAsset) return;
    lyricsEventSourceRef.current?.close();
    setIsProcessingLyrics(true);
    setToastError("");
    setLyricsStatusMessage("");
    setLyricsJob({
      jobId: "",
      status: "running",
      stage: "uploading",
      progress: 5,
      message:
        mode === "align"
          ? "Starting alignment job..."
          : "Starting transcription job...",
      activeModel: settings.model || serverConfig.defaultModel,
    });

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (settings.apiKey.trim()) {
        headers["x-gemini-api-key"] = settings.apiKey.trim();
      }
      const res = await fetch("/api/lyrics/jobs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode,
          audioAssetId: audioAsset.id,
          languageCode,
          customLanguage,
          model: settings.model || serverConfig.defaultModel,
          speed: settings.speed || "fast",
          enableFallback: settings.enableFallback !== false,
          pastedLyrics: mode === "align" ? pastedLyrics : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start Gemini lyric timing job.");

      const { jobId } = data as { jobId: string };
      setLyricsJob((prev) =>
        prev
          ? { ...prev, jobId }
          : {
              jobId,
              status: "running",
              stage: "uploading",
              progress: 6,
              message: "Uploading audio to Gemini...",
            }
      );

      const es = new EventSource(`/api/lyrics/jobs/${jobId}/progress`);
      lyricsEventSourceRef.current = es;

      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as LyricJobProgress;
          setLyricsJob(payload);

          if (payload.status === "done") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            commitEditor((prev) => ({ ...prev, cues: payload.cues || [] }));
            setRightTab("lyrics");
            const fallbackSuffix = payload.fallbackNotice ? " (used fallback model)" : "";
            setLyricsStatusMessage(
              `Done! Synced ${payload.cues?.length ?? 0} lines using ${payload.modelUsed}${fallbackSuffix}. Play to verify timing.`
            );
          } else if (payload.status === "cancelled") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("Lyric timing cancelled.");
          } else if (payload.status === "error") {
            es.close();
            lyricsEventSourceRef.current = null;
            setIsProcessingLyrics(false);
            setLyricsStatusMessage("");
            setToastError(payload.error || "Gemini lyrics request failed.");
          }
        } catch {
          // Ignore malformed event
        }
      };

      es.onerror = () => {
        es.close();
        lyricsEventSourceRef.current = null;
        setIsProcessingLyrics(false);
        setToastError("Lost connection to the lyric timing progress stream.");
      };
    } catch (err) {
      const message = (err as Error).message;
      setIsProcessingLyrics(false);
      setLyricsJob(null);
      setLyricsStatusMessage("");
      setToastError(message);
    }
  };

  const handleCancelLyrics = async () => {
    const jobId = lyricsJob?.jobId;
    lyricsEventSourceRef.current?.close();
    lyricsEventSourceRef.current = null;
    setIsProcessingLyrics(false);
    setLyricsJob(null);
    setLyricsStatusMessage("Lyric timing cancelled.");
    if (jobId) {
      await fetch(`/api/lyrics/jobs/${jobId}/cancel`, { method: "POST" }).catch(() => {});
    }
  };

  const importSubtitleContent = (content: string, filename = "") => {
    const lower = filename.toLowerCase();
    let parsed: LyricCue[] = [];
    if (lower.endsWith(".lrc") || (!content.includes("-->") && /\[\d{1,3}:\d{2}/.test(content))) {
      parsed = parseLrc(content);
    } else {
      parsed = parseSrt(content);
      if (parsed.length === 0) parsed = parseLrc(content);
    }

    if (parsed.length === 0) {
      setToastError("No valid .SRT or .LRC timestamps found in the provided input.");
      return;
    }

    commitEditor((prev) => ({ ...prev, cues: parsed }));
    setRightTab("lyrics");
    setLyricsStatusMessage(`Imported ${parsed.length} timed lines.`);
  };

  const handleImportSubtitleFile = async (file: File) => {
    const text = await file.text();
    importSubtitleContent(text, file.name);
  };

  const ensureAudioAnalyser = () => {
    const el = audioRef.current;
    if (!el) return;
    try {
      if (!audioCtxRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const source = ctx.createMediaElementSource(el);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.78;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        sourceNodeRef.current = source;
        setAnalyserNode(analyser);
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Ignore Web Audio initialization errors if browser restricts audio context
    }
  };

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
    if (el.paused) {
      ensureAudioAnalyser();
      const { trimRange } = livePlaybackRef.current;
      if (
        trimRange.isTrimmed &&
        (el.currentTime < trimRange.startSec - 0.02 ||
          el.currentTime >= trimRange.endSec - 0.05)
      ) {
        el.currentTime = trimRange.startSec;
        setCurrentTime(trimRange.startSec);
      }
      applyLiveAudioGain(el, el.currentTime);
      el.play().catch((err) => setToastError((err as Error).message));
    } else {
      el.pause();
    }
  };

  const handleTogglePreviewClip = () => {
    const el = audioRef.current;
    if (!el || !audioAsset || duration <= 0) return;

    if (isPreviewingClip) {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      el.pause();
      return;
    }

    const range = resolveExportTrimRange({
      trimStartSec: exportConfig.trimStartSec,
      trimEndSec: exportConfig.trimEndSec,
      totalDurationSec: duration,
    });
    ensureAudioAnalyser();
    el.currentTime = range.startSec;
    setCurrentTime(range.startSec);
    applyLiveAudioGain(el, range.startSec);
    clipPreviewEndRef.current = range.endSec;
    setIsPreviewingClip(true);
    el.play().catch((err) => {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      setToastError((err as Error).message);
    });
  };

  const applyProjectsListResponse = (data: ProjectsListResponse) => {
    setSavedProjects(data.projects || []);
    if (data.projectsDir) setProjectsDir(data.projectsDir);
    if (data.defaultProjectsDir) setDefaultProjectsDir(data.defaultProjectsDir);
    if (Array.isArray(data.recentDirs)) setRecentProjectDirs(data.recentDirs);
  };

  const refreshProjectsList = async () => {
    setIsLoadingProjects(true);
    try {
      const res = await fetch("/api/projects");
      const data = (await res.json()) as ProjectsListResponse;
      if (res.ok) applyProjectsListResponse(data);
    } catch {
      // Ignore transient list errors
    } finally {
      setIsLoadingProjects(false);
    }
  };

  const handleChangeProjectsDir = async (dir: string | null) => {
    setIsLoadingProjects(true);
    setToastError("");
    try {
      const res = await fetch("/api/projects/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dir === null ? { reset: true } : { projectsDir: dir }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update save folder.");
      applyProjectsListResponse(data as ProjectsListResponse);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsLoadingProjects(false);
    }
  };

  const handleBrowseProjectsDir = async () => {
    setIsBrowsingDir(true);
    setToastError("");
    try {
      const res = await fetch("/api/projects/browse-folder", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open folder picker.");
      if (data.error) {
        setToastError(data.error);
      } else if (!data.cancelled) {
        applyProjectsListResponse(data as ProjectsListResponse);
      }
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsBrowsingDir(false);
    }
  };

  const applyLoadedProject = (loaded: LoadedProjectResponse) => {
    const { project, audioAsset: a } = loaded;
    pendingPlaybackRestoreRef.current = null;
    setActiveProjectId(project.id);
    setActiveProjectName(project.name);
    setMultiExportEnabled(false);
    setPendingOverwrite(null);

    const nextViews = buildViewsFromLoadedProject(loaded);
    resetEditorHistory({
      audioAsset: a,
      cues: project.cues || [],
      pastedLyrics: project.pastedLyrics || "",
      languageCode: project.languageCode || DEFAULT_DRAFT.languageCode,
      customLanguage: project.customLanguage || "",
      exportConfig: project.exportConfig,
      views: nextViews,
    });
    setCurrentTime(0);
    setDuration(a?.durationSec || 0);
    setIsPlaying(false);
    setLyricsStatusMessage(`Loaded project "${project.name}".`);

    setLastSavedFingerprint(
      buildProjectFingerprint({
        cues: project.cues || [],
        pastedLyrics: project.pastedLyrics || "",
        languageCode: project.languageCode || DEFAULT_DRAFT.languageCode,
        customLanguage: project.customLanguage || "",
        exportConfig: project.exportConfig,
        audioId: a?.id ?? null,
        views: nextViews,
      })
    );
  };

  const applySavedProject = (loaded: LoadedProjectResponse) => {
    const { project, audioAsset: a } = loaded;
    const el = audioRef.current;
    const prevTime = el ? el.currentTime : currentTime;
    const wasPlaying = Boolean(el && !el.paused);
    const audioUrlChanged = (a?.url ?? null) !== (audioAsset?.url ?? null);

    if (audioUrlChanged && a) {
      pendingPlaybackRestoreRef.current = { time: prevTime, shouldPlay: wasPlaying };
    }

    setActiveProjectId(project.id);
    setActiveProjectName(project.name);

    const nextViews = buildViewsFromLoadedProject(loaded);

    // Preserve undo/redo stack when updating re-mounted server asset IDs after save
    replaceEditorPresent((prev) => ({
      ...prev,
      audioAsset: audioUrlChanged || a?.id !== prev.audioAsset?.id ? a : prev.audioAsset,
      views: nextViews,
    }));

    setLastSavedFingerprint(
      buildProjectFingerprint({
        cues: project.cues || [],
        pastedLyrics: project.pastedLyrics || "",
        languageCode: project.languageCode || DEFAULT_DRAFT.languageCode,
        customLanguage: project.customLanguage || "",
        exportConfig: project.exportConfig,
        audioId: a?.id ?? null,
        views: nextViews,
      })
    );
  };

  const persistProjectToServer = async (name: string, targetId: string | null) => {
    setIsSavingProject(true);
    setToastError("");
    try {
      const payload = {
        name,
        languageCode,
        customLanguage,
        pastedLyrics,
        cues,
        background,
        logo,
        style,
        visualizer,
        exportConfig,
        views: serializeViewsForSave(views),
        audioAssetId: audioAsset?.id,
      };
      const url = targetId ? `/api/projects/${targetId}` : "/api/projects";
      const method = targetId ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save project.");

      applySavedProject(data as LoadedProjectResponse);
      setSaveSuccessNotice(`Saved "${(data as LoadedProjectResponse).project.name}"`);
      void refreshProjectsList();
      setProjectsOpen(false);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleQuickSave = async () => {
    if (isSavingProject) return;
    if (activeProjectId && activeProjectName) {
      await persistProjectToServer(activeProjectName, activeProjectId);
    } else {
      void refreshProjectsList();
      setProjectsOpen(true);
    }
  };

  const handleOpenProject = async (id: string) => {
    setIsLoadingProjects(true);
    setToastError("");
    try {
      const res = await fetch(`/api/projects/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open project.");
      applyLoadedProject(data as LoadedProjectResponse);
      setProjectsOpen(false);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsLoadingProjects(false);
    }
  };

  const handleDuplicateProject = async (id: string) => {
    try {
      const res = await fetch(`/api/projects/${id}/duplicate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to duplicate project.");
      void refreshProjectsList();
      setSaveSuccessNotice(`Duplicated "${(data as LoadedProjectResponse).project.name}"`);
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete project.");
      if (activeProjectId === id) {
        setActiveProjectId(null);
        setActiveProjectName(null);
        setLastSavedFingerprint(null);
      }
      void refreshProjectsList();
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleNewBlankProject = async () => {
    setActiveProjectId(null);
    setActiveProjectName(null);
    setLastSavedFingerprint(null);
    setMultiExportEnabled(false);
    setPendingOverwrite(null);

    const blankBase = {
      audioAsset: null,
      cues: [] as LyricCue[],
      pastedLyrics: "",
      languageCode: DEFAULT_DRAFT.languageCode,
      customLanguage: "",
      exportConfig: { ...DEFAULT_DRAFT.exportConfig },
      views: createInitialAspectViewsSnapshot(),
    };

    resetEditorHistory(blankBase);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setLyricsStatusMessage("");

    if (defaultPresetId) {
      try {
        const res = await fetch(`/api/presets/${encodeURIComponent(defaultPresetId)}`);
        if (!res.ok) return;
        const loaded = (await res.json()) as LoadedPresetResponse;
        resetEditorHistory({
          ...blankBase,
          ...applyPresetToState(blankBase, loaded, DEFAULT_PRESET_APPLY_OPTIONS),
        });
        setSaveSuccessNotice(`New project using "${loaded.preset.name}"`);
      } catch {
        // Keep factory defaults if default preset cannot be loaded
      }
    }
  };

  // ── Presets Management ─────────────────────────────────────────────────────

  const applyPresetsListResponse = (data: PresetsListResponse) => {
    if (Array.isArray(data.presets)) setSavedPresets(data.presets);
    setDefaultPresetId(data.defaultPresetId ?? null);
    if (data.presetsDir) setPresetsDir(data.presetsDir);
    if (data.defaultPresetsDir) setDefaultPresetsDir(data.defaultPresetsDir);
    if (Array.isArray(data.recentDirs)) setRecentPresetDirs(data.recentDirs);
  };

  const refreshPresetsList = async () => {
    setIsLoadingPresets(true);
    try {
      const res = await fetch("/api/presets");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load presets.");
      applyPresetsListResponse(data as PresetsListResponse);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsLoadingPresets(false);
    }
  };

  const handleOpenPresetsModal = (focusSave = false) => {
    setPresetsFocusSave(focusSave);
    void refreshPresetsList();
    setPresetsOpen(true);
  };

  const handleChangePresetsDir = async (dir: string | null) => {
    setIsLoadingPresets(true);
    setToastError("");
    try {
      const res = await fetch("/api/presets/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dir === null ? { reset: true } : { presetsDir: dir }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update presets folder.");
      applyPresetsListResponse(data as PresetsListResponse);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsLoadingPresets(false);
    }
  };

  const handleBrowsePresetsDir = async () => {
    setIsBrowsingPresetsDir(true);
    setToastError("");
    try {
      const res = await fetch("/api/presets/browse-folder", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open folder picker.");
      if (data.error) {
        setToastError(data.error);
      } else if (!data.cancelled) {
        applyPresetsListResponse(data as PresetsListResponse);
      }
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsBrowsingPresetsDir(false);
    }
  };

  const persistPresetToServer = async (params: {
    id?: string;
    name: string;
    includeBackgroundImage: boolean;
    includeLogoImage: boolean;
  }) => {
    setIsSavingPreset(true);
    setToastError("");
    try {
      const payload: SavePresetPayload = {
        name: params.name,
        resolution: exportConfig.resolution,
        aspectRatio: exportConfig.aspectRatio,
        views: serializeViewsForSave(views),
        includeBackgroundImage: params.includeBackgroundImage,
        includeLogoImage: params.includeLogoImage,
      };
      const url = params.id ? `/api/presets/${encodeURIComponent(params.id)}` : "/api/presets";
      const method = params.id ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save preset.");
      const loaded = data as LoadedPresetResponse;
      setSaveSuccessNotice(
        params.id
          ? `Updated preset "${loaded.preset.name}"`
          : `Saved preset "${loaded.preset.name}"`
      );
      void refreshPresetsList();
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handleApplyPreset = async (
    id: string,
    options: PresetApplyOptions = DEFAULT_PRESET_APPLY_OPTIONS
  ) => {
    setIsApplyingPresetId(id);
    setToastError("");
    try {
      const res = await fetch(`/api/presets/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load preset.");
      const loaded = data as LoadedPresetResponse;
      commitEditor((prev) => ({
        ...prev,
        ...applyPresetToState(prev, loaded, options),
      }));
      setSaveSuccessNotice(`Applied "${loaded.preset.name}"`);
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsApplyingPresetId(null);
    }
  };

  const handleRenamePreset = async (id: string, name: string) => {
    setToastError("");
    try {
      const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to rename preset.");
      setSaveSuccessNotice(`Renamed preset to "${(data as LoadedPresetResponse).preset.name}"`);
      void refreshPresetsList();
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleDuplicatePreset = async (id: string) => {
    setToastError("");
    try {
      const res = await fetch(`/api/presets/${encodeURIComponent(id)}/duplicate`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to duplicate preset.");
      setSaveSuccessNotice(`Saved copy "${(data as LoadedPresetResponse).preset.name}"`);
      void refreshPresetsList();
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleDeletePreset = async (id: string) => {
    setToastError("");
    try {
      const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete preset.");
      }
      void refreshPresetsList();
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleSetDefaultPreset = async (presetId: string | null) => {
    setToastError("");
    try {
      const res = await fetch("/api/presets/default", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ presetId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update default preset.");
      const list = data as PresetsListResponse;
      applyPresetsListResponse(list);
      const chosen = list.presets.find((p) => p.id === list.defaultPresetId);
      setSaveSuccessNotice(
        chosen ? `Default preset: "${chosen.name}"` : "Cleared default preset"
      );
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleResetToFactoryDefaults = () => {
    commitEditor((prev) => ({
      ...prev,
      exportConfig: {
        ...prev.exportConfig,
        resolution: DEFAULT_DRAFT.exportConfig.resolution,
        aspectRatio: DEFAULT_DRAFT.exportConfig.aspectRatio,
      },
      views: createInitialAspectViewsSnapshot(),
    }));
    setSaveSuccessNotice("Reset to factory defaults");
  };

  const handleSeek = (sec: number) => {
    const el = audioRef.current;
    const maxDur =
      duration > 0 ? duration : el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, sec) : sec);
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
    setCurrentTime(clamped);
    if (el) {
      el.currentTime = clamped;
      applyLiveAudioGain(el, clamped);
    }
  };

  const handleScrubStart = () => {
    isScrubbingRef.current = true;
  };

  const handleScrubEnd = (sec: number) => {
    isScrubbingRef.current = false;
    handleSeek(sec);
  };

  const applyExportLocationInfo = (info: ExportLocationInfo) => {
    if (info.exportDir) setExportDir(info.exportDir);
    if (info.defaultExportDir) setDefaultExportDir(info.defaultExportDir);
    if (Array.isArray(info.recentExportDirs)) setRecentExportDirs(info.recentExportDirs);
  };

  const handleChangeExportDir = async (dir: string | null) => {
    setToastError("");
    setPendingOverwrite(null);
    try {
      const res = await fetch("/api/export/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dir === null ? { reset: true } : { exportDir: dir }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update export folder.");
      applyExportLocationInfo(data as ExportLocationInfo);
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleBrowseExportDir = async () => {
    setIsBrowsingExportDir(true);
    setToastError("");
    setPendingOverwrite(null);
    try {
      const res = await fetch("/api/export/browse-folder", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open folder picker.");
      if (data.error) {
        setToastError(data.error);
      } else if (!data.cancelled) {
        applyExportLocationInfo(data as ExportLocationInfo);
      }
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsBrowsingExportDir(false);
    }
  };

  const stopExportWatchers = () => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    if (exportPollTimerRef.current !== null) {
      window.clearInterval(exportPollTimerRef.current);
      exportPollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopExportWatchers();
      lyricsEventSourceRef.current?.close();
    };
  }, []);

  const runSingleExportJob = (params: {
    aspectRatio: AspectRatio;
    outputName: string;
    destinationPath?: string;
    targetExportDir?: string;
    view: AspectViewSnapshot;
    baseExportConfig: ExportConfig;
    onProgressUpdate: (item: ExportBatchItemState) => void;
  }): Promise<ExportBatchItemState> => {
    const {
      aspectRatio,
      outputName,
      destinationPath,
      targetExportDir,
      view,
      baseExportConfig,
      onProgressUpdate,
    } = params;

    return new Promise((resolve) => {
      void (async () => {
        if (!audioAsset) {
          const failed: ExportBatchItemState = {
            aspectRatio,
            status: "error",
            progress: 0,
            message: "Audio file is missing.",
            error: "Please upload an audio file first.",
          };
          onProgressUpdate(failed);
          resolve(failed);
          return;
        }

        stopExportWatchers();
        let finished = false;
        const finish = (finalState: ExportBatchItemState) => {
          if (finished) return;
          finished = true;
          stopExportWatchers();
          if (activeBatchJobIdRef.current === finalState.jobId) {
            activeBatchJobIdRef.current = null;
          }
          onProgressUpdate(finalState);
          resolve(finalState);
        };

        try {
          const effectiveExportConfig: ExportConfig = {
            ...baseExportConfig,
            aspectRatio,
            outputName,
            artist: (baseExportConfig.artist ?? "").trim() || settings.defaultArtist.trim(),
            title:
              typeof baseExportConfig.title === "string"
                ? baseExportConfig.title.trim()
                : stripMp4Extension(baseExportConfig.outputName),
            year:
              typeof baseExportConfig.year === "string"
                ? baseExportConfig.year.trim()
                : getCurrentYearString(),
          };

          const res = await fetch("/api/export", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioAssetId: audioAsset.id,
              background: view.background,
              logo: view.logo,
              style: view.style,
              visualizer: view.visualizer,
              exportConfig: effectiveExportConfig,
              cues,
              exportDir: targetExportDir || exportDir || undefined,
              destinationPath,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Failed to start export.");

          const { jobId, downloadName, targetPath } = data as {
            jobId: string;
            downloadName: string;
            targetPath?: string;
          };
          activeBatchJobIdRef.current = jobId;

          if (batchCancelledRef.current) {
            await fetch(`/api/export/${jobId}/cancel`, { method: "POST" }).catch(() => {});
            finish({
              aspectRatio,
              status: "cancelled",
              progress: 0,
              message: "Export cancelled.",
              jobId,
              downloadName,
              savedPath: targetPath,
            });
            return;
          }

          onProgressUpdate({
            aspectRatio,
            status: "running",
            progress: 0,
            message: "Rendering video...",
            jobId,
            downloadName,
            savedPath: targetPath,
          });

          const applyProgressPayload = (payload: {
            status: ExportState["status"];
            progress: number;
            message: string;
            savedPath?: string;
            error?: string;
          }) => {
            const mappedStatus: ExportBatchItemState["status"] =
              payload.status === "idle" ? "running" : payload.status;
            const nextItem: ExportBatchItemState = {
              aspectRatio,
              status: mappedStatus,
              progress: payload.progress,
              message: payload.message,
              savedPath: payload.savedPath ?? targetPath,
              error: payload.error,
              jobId,
              downloadName,
            };
            if (mappedStatus !== "running") {
              finish(nextItem);
            } else {
              onProgressUpdate(nextItem);
            }
          };

          const startStatusPollingFallback = () => {
            if (finished || exportPollTimerRef.current !== null) return;
            let consecutiveFailures = 0;
            const pollOnce = async () => {
              if (finished) {
                stopExportWatchers();
                return;
              }
              try {
                const statusRes = await fetch(`/api/export/${encodeURIComponent(jobId)}/status`, {
                  cache: "no-store",
                });
                if (statusRes.ok) {
                  consecutiveFailures = 0;
                  const payload = (await statusRes.json()) as {
                    status: ExportState["status"];
                    progress: number;
                    message: string;
                    savedPath?: string;
                    error?: string;
                  };
                  applyProgressPayload(payload);
                  return;
                }
                if (statusRes.status === 404) {
                  finish({
                    aspectRatio,
                    status: "error",
                    progress: 0,
                    message: "Export session was lost.",
                    error:
                      "The local server restarted before export finished. Please try exporting again.",
                    jobId,
                    downloadName,
                    savedPath: targetPath,
                  });
                  return;
                }
                consecutiveFailures += 1;
              } catch {
                consecutiveFailures += 1;
              }
              if (consecutiveFailures >= 20) {
                finish({
                  aspectRatio,
                  status: "error",
                  progress: 0,
                  message: "Lost connection to local server.",
                  error: "Could not reconnect to the local export server on port 3001.",
                  jobId,
                  downloadName,
                  savedPath: targetPath,
                });
              }
            };

            void pollOnce();
            exportPollTimerRef.current = window.setInterval(() => {
              void pollOnce();
            }, 1500);
          };

          const es = new EventSource(`/api/export/${jobId}/progress`);
          eventSourceRef.current = es;

          es.onmessage = (event) => {
            try {
              const payload = JSON.parse(event.data) as {
                status: ExportState["status"];
                progress: number;
                message: string;
                savedPath?: string;
                error?: string;
              };
              applyProgressPayload(payload);
            } catch {
              // Ignore malformed event
            }
          };

          es.onerror = () => {
            es.close();
            if (eventSourceRef.current === es) {
              eventSourceRef.current = null;
            }
            if (!finished) {
              startStatusPollingFallback();
            }
          };
        } catch (err) {
          finish({
            aspectRatio,
            status: "error",
            progress: 0,
            message: "Export failed to start.",
            error: (err as Error).message,
          });
        }
      })();
    });
  };

  const executeExportBatch = async (
    planItems: Array<{
      aspectRatio: AspectRatio;
      outputName: string;
      targetPath?: string;
    }>,
    overrideExportDir?: string
  ) => {
    if (!audioAsset || planItems.length === 0) return;
    stopExportWatchers();
    setPendingOverwrite(null);
    setRightTab("export");
    batchCancelledRef.current = false;
    activeBatchJobIdRef.current = null;

    const viewsSnapshot = views;
    const baseExportConfig = exportConfig;
    const total = planItems.length;
    const isMulti = total > 1;

    const batchItems: ExportBatchItemState[] = planItems.map((item) => ({
      aspectRatio: item.aspectRatio,
      status: "pending",
      progress: 0,
      message: "Queued...",
      savedPath: item.targetPath,
    }));

    const syncBatchState = (
      activeIdx: number,
      overallStatus: ExportState["status"],
      overrideMessage?: string
    ) => {
      const sumProgress = batchItems.reduce(
        (acc, it) => acc + (it.status === "done" ? 100 : it.progress),
        0
      );
      const overallProgress = Math.min(100, Math.round(sumProgress / total));
      const activeItem = batchItems[Math.min(activeIdx, total - 1)];

      if (!isMulti) {
        setExportState({
          status: overallStatus,
          progress: activeItem.progress,
          message: overrideMessage ?? activeItem.message,
          jobId: activeItem.jobId,
          downloadName: activeItem.downloadName,
          savedPath: activeItem.savedPath,
          error: activeItem.error,
          items: [...batchItems],
        });
      } else {
        const defaultMsg =
          overallStatus === "running"
            ? `Exporting ${activeIdx + 1}/${total} (${activeItem.aspectRatio})...`
            : overrideMessage || activeItem.message;
        setExportState({
          status: overallStatus,
          progress: overallProgress,
          message: overrideMessage ?? defaultMsg,
          jobId: activeItem.jobId,
          downloadName: activeItem.downloadName,
          savedPath: activeItem.savedPath,
          error: batchItems.find((i) => i.error)?.error,
          items: [...batchItems],
        });
      }
    };

    syncBatchState(
      0,
      "running",
      isMulti ? `Preparing ${total} aspect-ratio exports...` : "Preparing FFmpeg job..."
    );

    for (let i = 0; i < total; i++) {
      if (batchCancelledRef.current) {
        batchItems[i] = {
          ...batchItems[i],
          status: "cancelled",
          message: "Export cancelled.",
        };
        continue;
      }

      const plan = planItems[i];
      const finalItem = await runSingleExportJob({
        aspectRatio: plan.aspectRatio,
        outputName: plan.outputName,
        destinationPath: plan.targetPath,
        targetExportDir: overrideExportDir,
        view: viewsSnapshot[plan.aspectRatio],
        baseExportConfig,
        onProgressUpdate: (updated) => {
          batchItems[i] = updated;
          if (!batchCancelledRef.current) {
            syncBatchState(i, "running");
          }
        },
      });
      batchItems[i] = finalItem;

      if (finalItem.status === "cancelled" || batchCancelledRef.current) {
        batchCancelledRef.current = true;
        for (let j = i + 1; j < total; j++) {
          batchItems[j] = {
            ...batchItems[j],
            status: "cancelled",
            message: "Export cancelled.",
          };
        }
        break;
      }
    }

    if (batchCancelledRef.current) {
      syncBatchState(total - 1, "cancelled", "Export cancelled.");
      return;
    }

    const doneCount = batchItems.filter((it) => it.status === "done").length;
    const errorCount = batchItems.filter((it) => it.status === "error").length;

    if (!isMulti) {
      const only = batchItems[0];
      syncBatchState(
        0,
        only.status === "done" ? "done" : only.status === "cancelled" ? "cancelled" : "error",
        only.message
      );
      return;
    }

    if (errorCount === 0 && doneCount === total) {
      syncBatchState(total - 1, "done", `Exported ${doneCount} of ${total} videos!`);
    } else if (doneCount > 0) {
      syncBatchState(
        total - 1,
        "error",
        `Exported ${doneCount} of ${total} videos (${errorCount} failed).`
      );
    } else {
      syncBatchState(total - 1, "error", "Batch export failed.");
    }
  };

  const checkTargetsAndExport = async (params: {
    baseOutputName: string;
    targetDir?: string;
  }) => {
    const ratiosToExport = multiExportEnabled
      ? orderAspectRatios(multiExportRatios)
      : [exportConfig.aspectRatio];
    if (ratiosToExport.length === 0) return;

    const checkedItems: PendingOverwriteItem[] = await Promise.all(
      ratiosToExport.map(async (ratio) => {
        const outputName = buildAspectRatioOutputName(
          params.baseOutputName,
          ratio,
          multiExportEnabled
        );
        const checkRes = await fetch("/api/export/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            outputName,
            exportDir: params.targetDir || exportDir || undefined,
          }),
        });
        const checkData = (await checkRes.json()) as ExportCheckResponse & { error?: string };
        if (!checkRes.ok) {
          throw new Error(checkData.error || "Failed to check output destination.");
        }
        return {
          aspectRatio: ratio,
          targetPath: checkData.targetPath,
          fileName: checkData.fileName,
          exists: checkData.exists,
        };
      })
    );

    const existingItems = checkedItems.filter((item) => item.exists);
    if (existingItems.length > 0) {
      setPendingOverwrite({
        items: checkedItems,
        existingItems,
      });
      return;
    }

    await executeExportBatch(
      checkedItems.map((item) => ({
        aspectRatio: item.aspectRatio,
        outputName: stripMp4Extension(item.fileName),
        targetPath: item.targetPath,
      })),
      params.targetDir
    );
  };

  const handleStartExport = async () => {
    if (!audioAsset) return;
    setRightTab("export");
    setToastError("");
    try {
      await checkTargetsAndExport({
        baseOutputName: exportConfig.outputName,
        targetDir: exportDir || undefined,
      });
    } catch (err) {
      setToastError((err as Error).message);
    }
  };

  const handleExportSaveAs = async () => {
    if (!audioAsset) return;
    setIsBrowsingExportDir(true);
    setToastError("");
    try {
      const res = await fetch("/api/export/save-as", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outputName: exportConfig.outputName,
          initialDir: exportDir || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to open Save As dialog.");
      if (data.error) {
        setToastError(data.error);
        return;
      }
      if (data.cancelled || !data.filePath) {
        return;
      }
      applyExportLocationInfo(data as ExportLocationInfo);
      const chosenBaseName =
        typeof data.outputName === "string" && data.outputName.trim()
          ? multiExportEnabled
            ? stripAspectRatioSuffix(data.outputName)
            : data.outputName
          : exportConfig.outputName;

      if (chosenBaseName.trim()) {
        commitEditor((prev) => ({
          ...prev,
          exportConfig: patchExportConfig(prev.exportConfig, { outputName: chosenBaseName }),
        }));
      }

      if (!multiExportEnabled) {
        await executeExportBatch(
          [
            {
              aspectRatio: exportConfig.aspectRatio,
              outputName: stripMp4Extension(data.fileName || chosenBaseName),
              targetPath: data.filePath as string,
            },
          ],
          data.dir as string | undefined
        );
      } else {
        await checkTargetsAndExport({
          baseOutputName: chosenBaseName,
          targetDir: data.dir as string | undefined,
        });
      }
    } catch (err) {
      setToastError((err as Error).message);
    } finally {
      setIsBrowsingExportDir(false);
    }
  };

  const handleRevealExport = async (filePath: string) => {
    try {
      const res = await fetch("/api/export/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filePath }),
      });
      const data = (await res.json().catch(() => ({}))) as { revealed?: boolean; error?: string };
      if (!res.ok || data.revealed === false) {
        setToastError(data.error || `Could not open folder for "${filePath}".`);
      }
    } catch {
      setToastError("Could not reach the local server to open the export folder.");
    }
  };

  const handleCancelExport = async () => {
    batchCancelledRef.current = true;
    const jobIdToCancel = activeBatchJobIdRef.current || exportState.jobId;
    stopExportWatchers();
    if (jobIdToCancel) {
      await fetch(`/api/export/${jobIdToCancel}/cancel`, { method: "POST" }).catch(() => {});
    }
    setExportState((prev) => ({
      ...prev,
      status: "cancelled",
      message: "Export cancelled.",
      items: prev.items?.map((item) =>
        item.status === "running" || item.status === "pending"
          ? { ...item, status: "cancelled", message: "Export cancelled." }
          : item
      ),
    }));
  };

  const hasApiKey = Boolean(serverConfig.hasEnvApiKey || settings.apiKey.trim());

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#161616] text-neutral-100">
      {/* Hidden Audio Engine */}
      <audio
        ref={audioRef}
        src={audioAsset?.url}
        preload="auto"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const dur = el.duration;
          if (Number.isFinite(dur) && dur > 0) setDuration(dur);
          const pending = pendingPlaybackRestoreRef.current;
          if (pending) {
            pendingPlaybackRestoreRef.current = null;
            const targetTime = Number.isFinite(dur) && dur > 0 ? Math.min(dur, pending.time) : pending.time;
            el.currentTime = Math.max(0, targetTime);
            setCurrentTime(Math.max(0, targetTime));
            if (pending.shouldPlay) {
              ensureAudioAnalyser();
              void el.play().catch(() => {});
            }
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (!isScrubbingRef.current && !el.seeking) {
            const { trimRange } = livePlaybackRef.current;
            const stopAtSec =
              clipPreviewEndRef.current ?? (trimRange.isTrimmed ? trimRange.endSec : null);
            if (stopAtSec !== null && el.currentTime >= stopAtSec) {
              el.pause();
              el.currentTime = stopAtSec;
              setCurrentTime(stopAtSec);
              applyLiveAudioGain(el, stopAtSec);
              clipPreviewEndRef.current = null;
              setIsPreviewingClip(false);
              return;
            }
            applyLiveAudioGain(el, el.currentTime);
            setCurrentTime(el.currentTime);
          }
        }}
        onSeeked={(e) => {
          if (!isScrubbingRef.current) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          setIsPlaying(false);
          clipPreviewEndRef.current = null;
          setIsPreviewingClip(false);
        }}
        onEnded={() => {
          setIsPlaying(false);
          clipPreviewEndRef.current = null;
          setIsPreviewingClip(false);
        }}
      />

      {/* Top Header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#434343] bg-[#202020] px-4">
        <div className="flex items-center gap-2.5">
          <img src="/logo.webp" alt="Tayming Bai" className="h-8 w-8 rounded-md object-contain" />
          <div className="leading-tight">
            <h1 className="text-sm font-bold tracking-tight text-white">Tayming Bai</h1>
            <p className="text-[10px] text-neutral-400">Lyric & Subtitle Video Studio</p>
          </div>
          <AspectViewSwitcher
            resolution={exportConfig.resolution}
            activeRatio={exportConfig.aspectRatio}
            customizedByRatio={customizedByRatio}
            disabled={exportState.status === "running"}
            onSelectRatio={handleSelectAspectRatio}
            onCopyFromRatio={handleCopyViewFrom}
            onResetActiveView={handleResetActiveView}
          />

          {activeProjectName && (
            <span className="flex items-center gap-1.5 rounded border border-[#434343] bg-[#181818] px-2 py-0.5 text-[11px] text-neutral-200">
              <span className="max-w-[150px] truncate font-medium">{activeProjectName}</span>
              {isDirty && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#FF6600]"
                  title="Unsaved changes"
                />
              )}
            </span>
          )}

          {saveSuccessNotice && (
            <span className="rounded bg-[#00AA00]/20 px-2 py-0.5 text-[11px] font-medium text-[#00AA00]">
              {saveSuccessNotice}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex overflow-hidden rounded-md border border-[#434343] bg-[#2b2b2b]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              className="flex items-center justify-center px-2 py-1.5 text-neutral-200 transition hover:bg-[#363636] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              className="flex items-center justify-center border-l border-[#434343] px-2 py-1.5 text-neutral-200 transition hover:bg-[#363636] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleOpenPresetsModal(false)}
            className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2.5 py-1.5 text-xs text-neutral-200 hover:border-[#FF6600] hover:text-white"
            title="Manage & apply studio presets"
          >
            <Bookmark className="h-3.5 w-3.5 text-[#FF6600]" />
            <span>Presets</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void refreshProjectsList();
              setProjectsOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2.5 py-1.5 text-xs text-neutral-200 hover:border-[#3771C8] hover:text-white"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Projects</span>
          </button>

          <button
            type="button"
            disabled={isSavingProject}
            onClick={() => void handleQuickSave()}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
              isDirty
                ? "border-[#FF6600]/60 bg-[#FF6600]/15 text-amber-200 hover:bg-[#FF6600]/25"
                : "border-[#434343] bg-[#2b2b2b] text-neutral-200 hover:border-[#3771C8] hover:text-white"
            }`}
            title="Save project (Ctrl+S)"
          >
            {isSavingProject ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-[#434343] bg-[#2b2b2b] px-2.5 py-1.5 text-xs text-neutral-200 hover:border-[#3771C8] hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
            {!hasApiKey && <span className="h-1.5 w-1.5 rounded-full bg-[#FF6600]" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setRightTab("export");
              if (audioAsset && exportState.status !== "running") {
                void handleStartExport();
              }
            }}
            disabled={!audioAsset}
            className="flex items-center gap-1.5 rounded-md bg-[#00AA00] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#009200] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Film className="h-3.5 w-3.5" />
            <span>
              {multiExportEnabled && multiExportRatios.length > 1
                ? `Export ${multiExportRatios.length} MP4s`
                : "Export MP4"}
            </span>
          </button>
        </div>
      </header>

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
          logo={logo}
          aspectRatio={exportConfig.aspectRatio}
          languageCode={languageCode}
          customLanguage={customLanguage}
          pastedLyrics={pastedLyrics}
          isUploadingAudio={isUploadingAudio}
          isUploadingBg={isUploadingBg}
          isUploadingLogo={isUploadingLogo}
          isProcessingLyrics={isProcessingLyrics}
          lyricsJob={lyricsJob}
          lyricsStatusMessage={lyricsStatusMessage}
          hasApiKey={hasApiKey}
          onUploadAudio={handleUploadAudio}
          onUploadBg={handleUploadBg}
          onRemoveBg={handleRemoveBg}
          onUploadLogo={handleUploadLogo}
          onRemoveLogo={handleRemoveLogo}
          onChangeBackground={(patch) =>
            commitActiveView(
              (prevView) => ({
                ...prevView,
                background: { ...prevView.background, ...patch },
              }),
              { coalesceKey: getPatchCoalesceKey("bg", patch, BG_CONTINUOUS_KEYS) }
            )
          }
          onChangeLogo={(patch) =>
            commitActiveView(
              (prevView) => ({
                ...prevView,
                logo: { ...prevView.logo, ...patch },
              }),
              { coalesceKey: getPatchCoalesceKey("logo", patch, LOGO_CONTINUOUS_KEYS) }
            )
          }
          onChangeLanguage={(code) => commitEditor((prev) => ({ ...prev, languageCode: code }))}
          onChangeCustomLanguage={(value) =>
            commitEditor(
              (prev) => ({ ...prev, customLanguage: value }),
              { coalesceKey: "customLanguage" }
            )
          }
          onChangePastedLyrics={(value) =>
            commitEditor(
              (prev) => ({ ...prev, pastedLyrics: value }),
              { coalesceKey: "pastedLyrics" }
            )
          }
          onGenerateLyrics={() => callGeminiLyrics("generate")}
          onAlignLyrics={() => callGeminiLyrics("align")}
          onCancelLyrics={handleCancelLyrics}
          onImportSubtitleFile={handleImportSubtitleFile}
          onImportSubtitleText={(txt) => importSubtitleContent(txt)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {/* Center: Interactive Preview Canvas */}
        <PreviewCanvas
          audioAsset={audioAsset}
          bgAsset={bgAsset}
          logoAsset={logoAsset}
          background={background}
          logo={logo}
          style={style}
          visualizer={visualizer}
          analyserNode={analyserNode}
          waveformPeaks={waveformPeaks}
          isWaveformLoading={isWaveformLoading}
          cues={cues}
          offsetMs={exportConfig.offsetMs}
          exportTrimStartSec={exportConfig.trimStartSec}
          exportTrimEndSec={exportConfig.trimEndSec}
          trimFadeEdges={exportConfig.trimFadeEdges}
          fadeInEnabled={exportConfig.fadeInEnabled}
          fadeInSec={exportConfig.fadeInSec}
          fadeOutEnabled={exportConfig.fadeOutEnabled}
          fadeOutSec={exportConfig.fadeOutSec}
          fadeMode={exportConfig.fadeMode}
          aspectRatio={exportConfig.aspectRatio}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          volume={volume}
          isMuted={isMuted}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onScrubStart={handleScrubStart}
          onScrubEnd={handleScrubEnd}
          onChangeTrimRange={(patch) => {
            setPendingOverwrite(null);
            clipPreviewEndRef.current = null;
            setIsPreviewingClip(false);
            commitEditor(
              (prev) => ({
                ...prev,
                exportConfig: patchExportConfig(prev.exportConfig, patch),
              }),
              { coalesceKey: getPatchCoalesceKey("export", patch, EXPORT_CONTINUOUS_KEYS) }
            );
          }}
          onChangeFade={(patch) => {
            setPendingOverwrite(null);
            commitEditor(
              (prev) => ({
                ...prev,
                exportConfig: patchExportConfig(prev.exportConfig, patch),
              }),
              { coalesceKey: getPatchCoalesceKey("export", patch, EXPORT_CONTINUOUS_KEYS) }
            );
          }}
          onChangeVolume={(v) => {
            setVolume(v);
            if (v > 0 && isMuted) setIsMuted(false);
          }}
          onToggleMute={() => setIsMuted((m) => !m)}
          onChangeOffset={(ms) =>
            commitEditor(
              (prev) => ({ ...prev, exportConfig: { ...prev.exportConfig, offsetMs: ms } }),
              { coalesceKey: "export:offsetMs" }
            )
          }
          onChangeLogoPos={(x, y) =>
            commitActiveView((prevView) => ({ ...prevView, logo: { ...prevView.logo, x, y } }))
          }
          onChangeLyricsPos={(x, y) =>
            commitActiveView((prevView) => ({ ...prevView, style: { ...prevView.style, x, y } }))
          }
          onChangeVisualizerPos={(x, y) =>
            commitActiveView((prevView) => ({
              ...prevView,
              visualizer: { ...prevView.visualizer, x, y },
            }))
          }
          onDragStart={beginHistoryTransaction}
          onDragEnd={endHistoryTransaction}
          onToggleBgVisible={() => {
            if (!bgAsset) return;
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
          }}
          onToggleLogoVisible={() => {
            if (!logoAsset) return;
            commitActiveView((prevView) => ({
              ...prevView,
              logo: { ...prevView.logo, enabled: !prevView.logo.enabled },
            }));
          }}
          onToggleVisualizerVisible={() =>
            commitActiveView((prevView) => ({
              ...prevView,
              visualizer: { ...prevView.visualizer, enabled: !prevView.visualizer.enabled },
            }))
          }
          onToggleLyricsVisible={() =>
            commitActiveView((prevView) => ({
              ...prevView,
              style: { ...prevView.style, enabled: prevView.style.enabled === false },
            }))
          }
        />

        {/* Right: Tabbed Inspector */}
        <aside className="flex h-full min-h-0 flex-col border-l border-[#434343] bg-[#202020]">
          <div className="grid shrink-0 grid-cols-3 border-b border-[#434343] bg-[#1b1b1b] text-xs font-medium">
            {(
              [
                { id: "lyrics", label: "Lyrics", icon: ListMusic },
                { id: "style", label: "Style", icon: Palette },
                { id: "export", label: "Export", icon: Film },
              ] as Array<{ id: RightTab; label: string; icon: typeof ListMusic }>
            ).map(({ id, label, icon: Icon }) => (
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
                currentTime={currentTime}
                duration={duration}
                outputName={exportConfig.outputName}
                lyricsVisible={style.enabled !== false}
                onToggleLyricsVisible={() =>
                  commitActiveView((prevView) => ({
                    ...prevView,
                    style: { ...prevView.style, enabled: prevView.style.enabled === false },
                  }))
                }
                onChangeCues={(nextCues) =>
                  commitEditor(
                    (prev) => ({ ...prev, cues: nextCues }),
                    { coalesceKey: getCuesCoalesceKey(cues, nextCues) }
                  )
                }
                onSeek={handleSeek}
              />
            )}
            {rightTab === "style" && (
              <StylePanel
                style={style}
                visualizer={visualizer}
                aspectRatio={exportConfig.aspectRatio}
                presets={savedPresets}
                defaultPresetId={defaultPresetId}
                isApplyingPreset={isApplyingPresetId !== null}
                onQuickApplyPreset={(id) => void handleApplyPreset(id)}
                onOpenPresetsModal={handleOpenPresetsModal}
                onChangeStyle={(patch) =>
                  commitActiveView(
                    (prevView) => ({ ...prevView, style: { ...prevView.style, ...patch } }),
                    { coalesceKey: getPatchCoalesceKey("style", patch, STYLE_CONTINUOUS_KEYS) }
                  )
                }
                onChangeVisualizer={(patch) =>
                  commitActiveView(
                    (prevView) => ({
                      ...prevView,
                      visualizer: { ...prevView.visualizer, ...patch },
                    }),
                    { coalesceKey: getPatchCoalesceKey("viz", patch, VIZ_CONTINUOUS_KEYS) }
                  )
                }
                onResetStyleAndVisualizer={() =>
                  commitActiveView((prevView) => ({
                    ...prevView,
                    style: DEFAULT_DRAFT.style,
                    visualizer: DEFAULT_DRAFT.visualizer,
                  }))
                }
              />
            )}
            {rightTab === "export" && (
              <ExportPanel
                exportConfig={exportConfig}
                customizedByRatio={customizedByRatio}
                multiExportEnabled={multiExportEnabled}
                multiExportRatios={multiExportRatios}
                defaultArtist={settings.defaultArtist}
                exportDir={exportDir}
                defaultExportDir={defaultExportDir}
                recentExportDirs={recentExportDirs}
                isBrowsingExportDir={isBrowsingExportDir}
                pendingOverwrite={pendingOverwrite}
                cueCount={cues.length}
                lyricsVisible={style.enabled !== false}
                hasAudio={Boolean(audioAsset)}
                duration={duration}
                currentTime={currentTime}
                waveformPeaks={waveformPeaks}
                isWaveformLoading={isWaveformLoading}
                isPreviewingClip={isPreviewingClip}
                ffmpegAvailable={serverConfig.ffmpegAvailable}
                exportState={exportState}
                onChangeExport={(patch) => {
                  setPendingOverwrite(null);
                  if (patch.trimStartSec !== undefined || patch.trimEndSec !== undefined) {
                    clipPreviewEndRef.current = null;
                    setIsPreviewingClip(false);
                  }
                  if (patch.aspectRatio !== undefined) {
                    handleSelectAspectRatio(patch.aspectRatio);
                    const { aspectRatio: _ignored, ...restPatch } = patch;
                    if (Object.keys(restPatch).length === 0) return;
                    commitEditor(
                      (prev) => ({
                        ...prev,
                        exportConfig: patchExportConfig(prev.exportConfig, restPatch),
                      }),
                      { coalesceKey: getPatchCoalesceKey("export", restPatch, EXPORT_CONTINUOUS_KEYS) }
                    );
                    return;
                  }
                  commitEditor(
                    (prev) => ({
                      ...prev,
                      exportConfig: patchExportConfig(prev.exportConfig, patch),
                    }),
                    { coalesceKey: getPatchCoalesceKey("export", patch, EXPORT_CONTINUOUS_KEYS) }
                  );
                }}
                onSelectAspectRatio={handleSelectAspectRatio}
                onToggleMultiExport={handleToggleMultiExport}
                onToggleMultiExportRatio={handleToggleMultiExportRatio}
                onTogglePreviewClip={handleTogglePreviewClip}
                onChangeExportDir={(dir) => void handleChangeExportDir(dir)}
                onBrowseExportDir={() => void handleBrowseExportDir()}
                onResetExportDir={() => void handleChangeExportDir(null)}
                onStartExport={() => void handleStartExport()}
                onExportSaveAs={() => void handleExportSaveAs()}
                onConfirmOverwrite={() => {
                  if (!pendingOverwrite) return;
                  void executeExportBatch(
                    pendingOverwrite.items.map((item) => ({
                      aspectRatio: item.aspectRatio,
                      outputName: stripMp4Extension(item.fileName),
                      targetPath: item.targetPath,
                    }))
                  );
                }}
                onCancelOverwrite={() => setPendingOverwrite(null)}
                onCancelExport={() => void handleCancelExport()}
                onRevealExport={(fp) => void handleRevealExport(fp)}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        serverConfig={serverConfig}
        settings={settings}
        onSave={setSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Saved Projects Modal */}
      <ProjectsModal
        open={projectsOpen}
        projects={savedProjects}
        projectsDir={projectsDir}
        defaultProjectsDir={defaultProjectsDir}
        recentDirs={recentProjectDirs}
        activeProjectId={activeProjectId}
        activeProjectName={activeProjectName}
        isLoading={isLoadingProjects}
        isSaving={isSavingProject}
        isBrowsingDir={isBrowsingDir}
        suggestedSaveName={
          activeProjectName
            ? `${activeProjectName} (Copy)`
            : exportConfig.outputName || audioAsset?.originalName?.replace(/\.[^.]+$/, "") || "My Lyric Video"
        }
        onChangeProjectsDir={(dir) => void handleChangeProjectsDir(dir)}
        onBrowseProjectsDir={() => void handleBrowseProjectsDir()}
        onResetProjectsDir={() => void handleChangeProjectsDir(null)}
        onSaveAs={(name) => void persistProjectToServer(name, null)}
        onOpenProject={(id) => void handleOpenProject(id)}
        onDuplicateProject={(id) => void handleDuplicateProject(id)}
        onDeleteProject={(id) => void handleDeleteProject(id)}
        onNewProject={() => void handleNewBlankProject()}
        onClose={() => setProjectsOpen(false)}
      />

      {/* Studio Presets Modal */}
      <PresetsModal
        open={presetsOpen}
        focusSaveOnOpen={presetsFocusSave}
        presets={savedPresets}
        presetsDir={presetsDir}
        defaultPresetsDir={defaultPresetsDir}
        recentDirs={recentPresetDirs}
        activeRatio={exportConfig.aspectRatio}
        hasAnyBgImage={ASPECT_RATIOS.some((r) => Boolean(views[r].bgAsset))}
        hasAnyLogoImage={ASPECT_RATIOS.some((r) => Boolean(views[r].logoAsset))}
        isLoading={isLoadingPresets}
        isSaving={isSavingPreset}
        isApplyingId={isApplyingPresetId}
        isBrowsingDir={isBrowsingPresetsDir}
        onChangePresetsDir={(dir) => void handleChangePresetsDir(dir)}
        onBrowsePresetsDir={() => void handleBrowsePresetsDir()}
        onResetPresetsDir={() => void handleChangePresetsDir(null)}
        onSavePreset={(params) => void persistPresetToServer(params)}
        onOverwritePreset={(params) => void persistPresetToServer(params)}
        onApplyPreset={(id, options) => void handleApplyPreset(id, options)}
        onRenamePreset={(id, name) => void handleRenamePreset(id, name)}
        onDuplicatePreset={(id) => void handleDuplicatePreset(id)}
        onDeletePreset={(id) => void handleDeletePreset(id)}
        onSetDefaultPreset={(id) => void handleSetDefaultPreset(id)}
        onResetToFactoryDefaults={handleResetToFactoryDefaults}
        onClose={() => setPresetsOpen(false)}
      />
    </div>
  );
}
