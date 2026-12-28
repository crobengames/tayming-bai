import { useEffect, useState } from "react";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  type AlignmentSpeed,
  type BackgroundConfig,
  type ExportConfig,
  type LogoConfig,
  type LyricCue,
  type LyricsStyleConfig,
  type VisualizerConfig,
} from "../shared/types";

const DRAFT_KEY = "tayming-bai:draft:v1";
const SETTINGS_KEY = "tayming-bai:settings:v1";

export interface ProjectDraft {
  cues: LyricCue[];
  pastedLyrics: string;
  languageCode: string;
  customLanguage: string;
  background: BackgroundConfig;
  logo: LogoConfig;
  style: LyricsStyleConfig;
  visualizer: VisualizerConfig;
  exportConfig: ExportConfig;
}

export interface ClientSettings {
  apiKey: string;
  model: string;
  speed: AlignmentSpeed;
  enableFallback: boolean;
}

export const DEFAULT_DRAFT: ProjectDraft = {
  cues: [],
  pastedLyrics: "",
  languageCode: DEFAULT_LANGUAGE_CODE,
  customLanguage: "",
  background: DEFAULT_BACKGROUND_CONFIG,
  logo: DEFAULT_LOGO_CONFIG,
  style: DEFAULT_LYRICS_STYLE,
  visualizer: DEFAULT_VISUALIZER_CONFIG,
  exportConfig: DEFAULT_EXPORT_CONFIG,
};

export function loadInitialDraft(): ProjectDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<ProjectDraft>;
    const legacyFade = parsed.style?.fadeMs;
    return {
      cues: Array.isArray(parsed.cues) ? parsed.cues : [],
      pastedLyrics: typeof parsed.pastedLyrics === "string" ? parsed.pastedLyrics : "",
      languageCode: parsed.languageCode || DEFAULT_LANGUAGE_CODE,
      customLanguage: typeof parsed.customLanguage === "string" ? parsed.customLanguage : "",
      background: {
        ...DEFAULT_BACKGROUND_CONFIG,
        ...(parsed.background ?? {}),
        imageAssetId: undefined,
        mode: parsed.background?.mode === "image" ? "color" : parsed.background?.mode || "color",
      },
      logo: {
        ...DEFAULT_LOGO_CONFIG,
        ...(parsed.logo ?? {}),
        assetId: undefined,
        enabled: false,
      },
      style: {
        ...DEFAULT_LYRICS_STYLE,
        ...(parsed.style ?? {}),
        transitionEffect: parsed.style?.transitionEffect || "fade",
        transitionMs:
          typeof parsed.style?.transitionMs === "number"
            ? parsed.style.transitionMs
            : typeof legacyFade === "number"
              ? legacyFade
              : DEFAULT_LYRICS_STYLE.transitionMs,
        inactiveOpacity:
          typeof parsed.style?.inactiveOpacity === "number"
            ? parsed.style.inactiveOpacity
            : DEFAULT_LYRICS_STYLE.inactiveOpacity,
      },
      visualizer: {
        ...DEFAULT_VISUALIZER_CONFIG,
        ...(parsed.visualizer ?? {}),
      },
      exportConfig: {
        ...DEFAULT_EXPORT_CONFIG,
        ...(parsed.exportConfig ?? {}),
      },
    };
  } catch {
    return DEFAULT_DRAFT;
  }
}

export function saveDraft(draft: ProjectDraft): void {
  try {
    const { background, logo, ...rest } = draft;
    const serializable: ProjectDraft = {
      ...rest,
      background: { ...background, imageAssetId: undefined },
      logo: { ...logo, assetId: undefined, enabled: false },
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors
  }
}

export function useDebouncedDraftSave(draft: ProjectDraft): void {
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(draft), 450);
    return () => window.clearTimeout(timer);
  }, [draft]);
}

export function useClientSettings(defaultModel: string) {
  const [settings, setSettings] = useState<ClientSettings>(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ClientSettings>;
        const speed: AlignmentSpeed =
          parsed.speed === "balanced" || parsed.speed === "accurate" ? parsed.speed : "fast";
        return {
          apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
          model: typeof parsed.model === "string" && parsed.model ? parsed.model : defaultModel,
          speed,
          enableFallback: parsed.enableFallback !== false,
        };
      }
    } catch {
      // Ignore parse errors
    }
    return { apiKey: "", model: defaultModel, speed: "fast", enableFallback: true };
  });

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  return { settings, setSettings };
}
