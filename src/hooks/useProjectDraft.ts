import { useEffect, useState } from "react";
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_LANGUAGE_CODE,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LYRICS_STYLE,
  DEFAULT_VISUALIZER_CONFIG,
  getCurrentYearString,
  normalizeBackgroundConfig,
  normalizeLogoConfig,
  stripMp4Extension,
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
  background: DEFAULT_BACKGROUND_CONFIG,
  logo: DEFAULT_LOGO_CONFIG,
  style: DEFAULT_LYRICS_STYLE,
  visualizer: DEFAULT_VISUALIZER_CONFIG,
  exportConfig: DEFAULT_EXPORT_CONFIG,
  audioAssetId: undefined,
  activeProjectId: null,
  activeProjectName: null,
};

export function loadInitialDraft(): ProjectDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return DEFAULT_DRAFT;
    const parsed = JSON.parse(raw) as Partial<ProjectDraft>;
    const legacyFade = parsed.style?.fadeMs;
    const parsedBg = parsed.background;
    const parsedLogo = parsed.logo;
    return {
      cues: Array.isArray(parsed.cues) ? parsed.cues : [],
      pastedLyrics: typeof parsed.pastedLyrics === "string" ? parsed.pastedLyrics : "",
      languageCode: parsed.languageCode || DEFAULT_LANGUAGE_CODE,
      customLanguage: typeof parsed.customLanguage === "string" ? parsed.customLanguage : "",
      background: (() => {
        const normalized = normalizeBackgroundConfig(parsedBg);
        return {
          ...normalized,
          mode:
            normalized.mode === "image" && normalized.imageAssetId
              ? "image"
              : normalized.mode === "image"
                ? "color"
                : normalized.mode,
        };
      })(),
      logo: (() => {
        const normalized = normalizeLogoConfig(parsedLogo);
        return {
          ...normalized,
          enabled: Boolean(normalized.enabled && normalized.assetId),
        };
      })(),
      style: {
        ...DEFAULT_LYRICS_STYLE,
        ...(parsed.style ?? {}),
        textColorMode: parsed.style?.textColorMode === "gradient" ? "gradient" : "solid",
        textGradientColors:
          Array.isArray(parsed.style?.textGradientColors) &&
          parsed.style.textGradientColors.length >= 2
            ? parsed.style.textGradientColors
            : DEFAULT_LYRICS_STYLE.textGradientColors,
        textGradientDirection:
          parsed.style?.textGradientDirection === "vertical" ? "vertical" : "horizontal",
        shadowColor:
          typeof parsed.style?.shadowColor === "string" && parsed.style.shadowColor.trim()
            ? parsed.style.shadowColor
            : DEFAULT_LYRICS_STYLE.shadowColor,
        shadowDepth:
          typeof parsed.style?.shadowDepth === "number"
            ? parsed.style.shadowDepth
            : DEFAULT_LYRICS_STYLE.shadowDepth,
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
      exportConfig: (() => {
        const rawExport: Partial<ExportConfig> = parsed.exportConfig ?? {};
        const outputName = rawExport.outputName || DEFAULT_EXPORT_CONFIG.outputName;
        const hasYearField = typeof rawExport.year === "string";
        const defaultTitle = stripMp4Extension(outputName);
        return {
          ...DEFAULT_EXPORT_CONFIG,
          ...rawExport,
          outputName,
          artist: typeof rawExport.artist === "string" ? rawExport.artist : "",
          title:
            hasYearField && typeof rawExport.title === "string"
              ? rawExport.title
              : typeof rawExport.title === "string" && rawExport.title.trim()
                ? rawExport.title
                : defaultTitle,
          year: hasYearField ? rawExport.year : getCurrentYearString(),
          trimStartSec:
            typeof rawExport.trimStartSec === "number" && Number.isFinite(rawExport.trimStartSec)
              ? Math.max(0, rawExport.trimStartSec)
              : undefined,
          trimEndSec:
            typeof rawExport.trimEndSec === "number" && Number.isFinite(rawExport.trimEndSec)
              ? Math.max(0, rawExport.trimEndSec)
              : undefined,
          trimFadeEdges: Boolean(rawExport.trimFadeEdges),
        };
      })(),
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

export function saveDraft(draft: ProjectDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function useDebouncedDraftSave(draft: ProjectDraft): void {
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(draft), 300);
    const flush = () => saveDraft(draft);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeunload", flush);
    };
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
          defaultArtist: typeof parsed.defaultArtist === "string" ? parsed.defaultArtist : "",
        };
      }
    } catch {
      // Ignore parse errors
    }
    return { apiKey: "", model: defaultModel, speed: "fast", enableFallback: true, defaultArtist: "" };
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
