import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_END_CARD_CONFIG,
  DEFAULT_END_CARD_TEXT,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LAYER_ORDER,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_PARTICLES_CONFIG,
  DEFAULT_TITLE_CARD_CONFIG,
  DEFAULT_TITLE_CARD_TEXT,
  DEFAULT_VISUALIZER_CONFIG,
  normalizeEndCardConfig,
  normalizeExportConfig,
  normalizeLayerOrder,
  normalizeLyricsStyleConfig,
  normalizeParticlesConfig,
  normalizeTitleCardConfig,
  normalizeTitleCardText,
  normalizeVisualizerConfig,
  type AlignmentSpeed,
  type AspectRatio,
  type BackgroundConfig,
  type EndCardConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type OverlayLayerId,
  type ParticlesConfig,
  type TitleCardConfig,
  type TitleCardText,
  type VisualizerConfig,
} from "../shared/types";
import {
  normalizeBackgroundConfig,
  normalizeLogoConfig,
} from "../shared/backgroundConfig";
import {
  ASPECT_RATIOS,
  cloneVisualFields,
  createDefaultAspectViewBase,
  createInitialAspectViewsBase,
  type AspectViewBase,
  type AspectViewsMap,
} from "../shared/aspectViews";

const DRAFT_KEY = "tayming-bai:draft:v1";
const SETTINGS_KEY = "tayming-bai:settings:v1";
const TIMELINE_SNAP_KEY = "tayming-bai:timeline-snap:v1";

export interface ProjectDraft {
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  titleCardText: TitleCardText;
  endCardText: TitleCardText;
  background: BackgroundConfig;
  particles: ParticlesConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  titleCard: TitleCardConfig;
  endCard: EndCardConfig;
  layerOrder: OverlayLayerId[];
  exportConfig: ExportConfig;
  views: AspectViewsMap<AspectViewBase>;
  audioAssetId?: string;
  activeProjectId?: string | null;
  activeProjectName?: string | null;
}

export interface ClientSettings {
  apiKey: string;
  model: string;
  speed: AlignmentSpeed;
  enableFallback: boolean;
  defaultArtist: string;
}

export const DEFAULT_DRAFT: ProjectDraft = {
  cues: [],
  pastedLyrics: "",
  languageCode: DEFAULT_LANGUAGE_CODE,
  customLanguage: "",
  titleCardText: DEFAULT_TITLE_CARD_TEXT,
  endCardText: DEFAULT_END_CARD_TEXT,
  background: DEFAULT_BACKGROUND_CONFIG,
  particles: DEFAULT_PARTICLES_CONFIG,
  logo: DEFAULT_LOGO_CONFIG,
  style: DEFAULT_LYRICS_STYLE,
  visualizer: DEFAULT_VISUALIZER_CONFIG,
  titleCard: DEFAULT_TITLE_CARD_CONFIG,
  endCard: DEFAULT_END_CARD_CONFIG,
  layerOrder: [...DEFAULT_LAYER_ORDER],
  exportConfig: DEFAULT_EXPORT_CONFIG,
  views: createInitialAspectViewsBase(),
  audioAssetId: undefined,
  activeProjectId: null,
  activeProjectName: null,
};

function normalizeDraftView(raw?: Partial<AspectViewBase> | null): AspectViewBase {
  const normalizedBg = normalizeBackgroundConfig(raw?.background);
  const normalizedClips = normalizedBg.clips?.map((c) => ({
    ...c,
    mode:
      c.mode === "image" && c.imageAssetId
        ? ("image" as const)
        : c.mode === "image"
          ? ("color" as const)
          : c.mode,
  }));
  const background: BackgroundConfig = {
    ...normalizedBg,
    mode:
      normalizedBg.mode === "image" && normalizedBg.imageAssetId
        ? "image"
        : normalizedBg.mode === "image"
          ? "color"
          : normalizedBg.mode,
    ...(normalizedClips ? { clips: normalizedClips } : {}),
  };
  const normalizedLogo = normalizeLogoConfig(raw?.logo);
  const logo: LogoConfig = {
    ...normalizedLogo,
    enabled: Boolean(normalizedLogo.enabled && normalizedLogo.assetId),
  };

  return {
    customized: Boolean(raw?.customized),
    background,
    particles: normalizeParticlesConfig(raw?.particles),
    logo,
    style: normalizeLyricsStyleConfig(raw?.style),
    visualizer: normalizeVisualizerConfig(raw?.visualizer),
    titleCard: normalizeTitleCardConfig(raw?.titleCard),
    endCard: normalizeEndCardConfig(raw?.endCard),
    layerOrder: normalizeLayerOrder(raw?.layerOrder),
  };
}

function isViewDifferentFromDefault(view: AspectViewBase): boolean {
  const def = createDefaultAspectViewBase(false);
  return (
    JSON.stringify(cloneVisualFields(view)) !== JSON.stringify(cloneVisualFields(def))
  );
}

export function hasSavedDraft(): boolean {
  try {
    return Boolean(localStorage.getItem(DRAFT_KEY));
  } catch {
    return false;
  }
}

export function loadInitialDraft(): ProjectDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<ProjectDraft>;
    const exportConfig = normalizeExportConfig(parsed.exportConfig);
    const activeRatio = exportConfig.aspectRatio;

    let views: AspectViewsMap<AspectViewBase>;
    if (parsed.views && typeof parsed.views === "object") {
      const normalized = {} as AspectViewsMap<AspectViewBase>;
      const missing: AspectRatio[] = [];
      for (const ratio of ASPECT_RATIOS) {
        const rv = parsed.views[ratio];
        if (rv) {
          normalized[ratio] = normalizeDraftView(rv);
        } else {
          missing.push(ratio);
        }
      }
      const fallbackView =
        normalized[activeRatio] ??
        normalizeDraftView({
          customized: false,
          background: parsed.background,
          particles: parsed.particles,
          logo: parsed.logo,
          style: parsed.style,
          visualizer: parsed.visualizer,
          titleCard: parsed.titleCard,
          endCard: parsed.endCard,
          layerOrder: parsed.layerOrder,
        });
      for (const ratio of missing) {
        normalized[ratio] = {
          ...cloneVisualFields(fallbackView),
          customized: false,
        };
      }
      views = normalized;
    } else {
      const legacyView = normalizeDraftView({
        customized: false,
        background: parsed.background,
        particles: parsed.particles,
        logo: parsed.logo,
        style: parsed.style,
        visualizer: parsed.visualizer,
        titleCard: parsed.titleCard,
        endCard: parsed.endCard,
        layerOrder: parsed.layerOrder,
      });
      const wasEdited = isViewDifferentFromDefault(legacyView);
      views = {
        "16:9": {
          ...cloneVisualFields(legacyView),
          customized: wasEdited && activeRatio === "16:9",
        },
        "9:16": {
          ...cloneVisualFields(legacyView),
          customized: wasEdited && activeRatio === "9:16",
        },
        "1:1": {
          ...cloneVisualFields(legacyView),
          customized: wasEdited && activeRatio === "1:1",
        },
      };
    }

    const activeView = views[activeRatio];

    return {
      cues: Array.isArray(parsed.cues) ? parsed.cues : [],
      pastedLyrics: typeof parsed.pastedLyrics === "string" ? parsed.pastedLyrics : "",
      languageCode: parsed.languageCode || DEFAULT_LANGUAGE_CODE,
      customLanguage: typeof parsed.customLanguage === "string" ? parsed.customLanguage : "",
      titleCardText: normalizeTitleCardText(parsed.titleCardText),
      endCardText: normalizeTitleCardText(parsed.endCardText),
      background: activeView.background,
      particles: activeView.particles,
      logo: activeView.logo,
      style: activeView.style,
      visualizer: activeView.visualizer,
      titleCard: activeView.titleCard,
      endCard: activeView.endCard,
      layerOrder: activeView.layerOrder,
      exportConfig,
      views,
      audioAssetId:
        typeof parsed.audioAssetId === "string" && parsed.audioAssetId.trim()
          ? parsed.audioAssetId
          : undefined,
      activeProjectId:
        typeof parsed.activeProjectId === "string" && parsed.activeProjectId.trim()
          ? parsed.activeProjectId
          : null,
      activeProjectName:
        typeof parsed.activeProjectName === "string" && parsed.activeProjectName.trim()
          ? parsed.activeProjectName
          : null,
    };
  } catch {
    return DEFAULT_DRAFT;
  }
}

function saveDraft(draft: ProjectDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function useDebouncedDraftSave(draft: ProjectDraft): void {
  const latestDraftRef = useRef(draft);
  const hasMountedRef = useRef(false);
  latestDraftRef.current = draft;

  useEffect(() => {
    const flush = () => saveDraft(latestDraftRef.current);
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, []);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => saveDraft(draft), 300);
    return () => window.clearTimeout(timer);
  }, [draft]);
}

export function useClientSettings(defaultModel: string) {
  const hasExplicitSavedModelRef = useRef(false);
  const [settings, setSettingsState] = useState<ClientSettings>(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ClientSettings>;
        const speed: AlignmentSpeed =
          parsed.speed === "balanced" || parsed.speed === "accurate" ? parsed.speed : "fast";
        const savedModel = typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : "";
        if (savedModel) hasExplicitSavedModelRef.current = true;
        return {
          apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
          model: savedModel || defaultModel,
          speed,
          enableFallback: parsed.enableFallback !== false,
          defaultArtist: typeof parsed.defaultArtist === "string" ? parsed.defaultArtist : "",
        };
      }
    } catch {
      // Ignore parse errors
    }
    return {
      apiKey: "",
      model: defaultModel,
      speed: "fast",
      enableFallback: true,
      defaultArtist: "",
    };
  });

  // Sync server-configured defaultModel if user has never saved a custom model override
  useEffect(() => {
    if (!hasExplicitSavedModelRef.current && defaultModel) {
      setSettingsState((prev) => (prev.model === defaultModel ? prev : { ...prev, model: defaultModel }));
    }
  }, [defaultModel]);

  const setSettings = useCallback((next: ClientSettings) => {
    hasExplicitSavedModelRef.current = Boolean(next.model.trim());
    setSettingsState(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  return { settings, setSettings };
}

export function useTimelineSnapPreference() {
  const [timelineSnapEnabled, setTimelineSnapEnabledState] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(TIMELINE_SNAP_KEY);
      if (raw === "false") return false;
      if (raw === "true") return true;
    } catch {
      // Ignore storage errors
    }
    return true;
  });

  const toggleTimelineSnap = useCallback(() => {
    setTimelineSnapEnabledState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(TIMELINE_SNAP_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return { timelineSnapEnabled, toggleTimelineSnap };
}

export interface TimelineTrackLocks {
  cards: boolean;
  lyrics: boolean;
  background: boolean;
  audio: boolean;
}

export const DEFAULT_TIMELINE_TRACK_LOCKS: TimelineTrackLocks = {
  cards: false,
  lyrics: true,
  background: false,
  audio: false,
};

const TIMELINE_LOCKS_KEY = "tayming-bai-timeline-locks-v1";

export function useTimelineTrackLocks() {
  const [trackLocks, setTrackLocks] = useState<TimelineTrackLocks>(() => {
    try {
      const raw = localStorage.getItem(TIMELINE_LOCKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TimelineTrackLocks>;
        return {
          cards: typeof parsed.cards === "boolean" ? parsed.cards : DEFAULT_TIMELINE_TRACK_LOCKS.cards,
          lyrics: typeof parsed.lyrics === "boolean" ? parsed.lyrics : DEFAULT_TIMELINE_TRACK_LOCKS.lyrics,
          background:
            typeof parsed.background === "boolean"
              ? parsed.background
              : DEFAULT_TIMELINE_TRACK_LOCKS.background,
          audio: typeof parsed.audio === "boolean" ? parsed.audio : DEFAULT_TIMELINE_TRACK_LOCKS.audio,
        };
      }
    } catch {
      // Ignore storage errors
    }
    return { ...DEFAULT_TIMELINE_TRACK_LOCKS };
  });

  const toggleTrackLock = useCallback((track: keyof TimelineTrackLocks) => {
    setTrackLocks((prev) => {
      const next: TimelineTrackLocks = { ...prev, [track]: !prev[track] };
      try {
        localStorage.setItem(TIMELINE_LOCKS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return { trackLocks, toggleTrackLock };
}
