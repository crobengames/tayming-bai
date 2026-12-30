export interface TaymingDesktopBridge {
  isDesktop: boolean;
  platform: string;
  appVersion?: string;
  isPortable?: boolean;
}

declare global {
  interface Window {
    taymingDesktop?: TaymingDesktopBridge;
  }
}

export const GITHUB_RELEASES_URL =
  "https://github.com/crobengames/tayming-bai/releases/latest";

export function isStaticWebMode(): boolean {
  return import.meta.env.VITE_STATIC_MODE === "true";
}

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && Boolean(window.taymingDesktop?.isDesktop);
}

export type BrowserSupportSeverity = "ok" | "degraded" | "unsupported";

export interface BrowserCapabilities {
  isStaticMode: boolean;
  isSecureContext: boolean;
  hasWebAudio: boolean;
  hasIndexedDb: boolean;
  hasWebCodecs: boolean;
  canEncodeH264: boolean;
  canEncodeAac: boolean;
  canEncodeOpus: boolean;
  preferredAudioCodec: "aac" | "opus" | null;
  mp4ExportSupported: boolean;
  severity: BrowserSupportSeverity;
  headline: string;
  warnings: string[];
}

export function evaluateBrowserCapabilities(input: {
  isStaticMode: boolean;
  isSecureContext: boolean;
  hasWebAudio: boolean;
  hasIndexedDb: boolean;
  hasWebCodecs: boolean;
  canEncodeH264: boolean;
  canEncodeAac: boolean;
  canEncodeOpus: boolean;
}): BrowserCapabilities {
  const preferredAudioCodec: "aac" | "opus" | null = input.canEncodeAac
    ? "aac"
    : input.canEncodeOpus
      ? "opus"
      : null;

  const mp4ExportSupported =
    input.isSecureContext &&
    input.hasWebAudio &&
    input.hasWebCodecs &&
    input.canEncodeH264 &&
    preferredAudioCodec !== null;

  const warnings: string[] = [];

  if (!input.isSecureContext) {
    warnings.push(
      "This page is not running over HTTPS/localhost, so browser WebCodecs video export is disabled."
    );
  }
  if (!input.hasWebAudio) {
    warnings.push("Web Audio API is unavailable; waveform, visualizer, and MP4 audio export will not work.");
  }
  if (!input.hasIndexedDb) {
    warnings.push(
      "Browser IndexedDB storage is disabled (e.g., strict private mode). Projects will not persist after closing the tab."
    );
  }
  if (input.isSecureContext && !input.hasWebCodecs) {
    warnings.push(
      "Your browser does not support the WebCodecs API required for in-browser MP4 video export."
    );
  } else if (input.isSecureContext && input.hasWebCodecs && !input.canEncodeH264) {
    warnings.push(
      "Your browser cannot encode H.264 (AVC) video via WebCodecs. Switch to Chrome, Edge, Brave, or Safari — or use the Portable Desktop App."
    );
  } else if (input.isSecureContext && input.hasWebCodecs && !preferredAudioCodec) {
    warnings.push(
      "Your browser cannot encode AAC or Opus audio via WebCodecs for MP4 export."
    );
  } else if (mp4ExportSupported && !input.canEncodeAac && input.canEncodeOpus) {
    warnings.push(
      "Your browser lacks hardware AAC audio encoding; MP4 exports will use Opus audio (supported in modern players, though older players prefer AAC from the Desktop App)."
    );
  }

  let severity: BrowserSupportSeverity = "ok";
  let headline = "Browser ready for full studio editing and MP4 export.";

  if (!mp4ExportSupported) {
    severity = "unsupported";
    headline =
      "In-browser MP4 export is not supported in this browser. You can still edit lyrics, use Gemini AI timing, preview, and download .SRT / .LRC files — or use Chrome/Edge/Safari or the Portable Desktop App for MP4 export.";
  } else if (warnings.length > 0) {
    severity = "degraded";
    headline = warnings[0];
  }

  return {
    ...input,
    preferredAudioCodec,
    mp4ExportSupported,
    severity,
    headline,
    warnings,
  };
}

let cachedCapabilitiesPromise: Promise<BrowserCapabilities> | null = null;

export function resetBrowserCapabilitiesCache(): void {
  cachedCapabilitiesPromise = null;
}

export function detectBrowserCapabilities(): Promise<BrowserCapabilities> {
  if (cachedCapabilitiesPromise) return cachedCapabilitiesPromise;

  cachedCapabilitiesPromise = (async () => {
    const staticMode = isStaticWebMode();
    if (typeof window === "undefined") {
      return evaluateBrowserCapabilities({
        isStaticMode: staticMode,
        isSecureContext: true,
        hasWebAudio: true,
        hasIndexedDb: true,
        hasWebCodecs: true,
        canEncodeH264: true,
        canEncodeAac: true,
        canEncodeOpus: true,
      });
    }

    const isSecureContext = Boolean(window.isSecureContext);
    const hasWebAudio = Boolean(
      window.AudioContext ||
        (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext
    );
    const hasIndexedDb = typeof indexedDB !== "undefined";
    const hasWebCodecs =
      typeof VideoEncoder !== "undefined" &&
      typeof AudioEncoder !== "undefined" &&
      typeof VideoFrame !== "undefined" &&
      typeof AudioData !== "undefined";

    let canEncodeH264 = false;
    let canEncodeAac = false;
    let canEncodeOpus = false;

    if (staticMode && isSecureContext && hasWebCodecs) {
      try {
        const { canEncodeVideo, canEncodeAudio } = await import("mediabunny");
        const [avc, aac, opus] = await Promise.all([
          canEncodeVideo("avc", { width: 1280, height: 720, bitrate: 5_000_000 }).catch(
            () => false
          ),
          canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48_000, bitrate: 192_000 }).catch(
            () => false
          ),
          canEncodeAudio("opus", { numberOfChannels: 2, sampleRate: 48_000, bitrate: 192_000 }).catch(
            () => false
          ),
        ]);
        canEncodeH264 = Boolean(avc);
        canEncodeAac = Boolean(aac);
        canEncodeOpus = Boolean(opus);
      } catch {
        canEncodeH264 = false;
        canEncodeAac = false;
        canEncodeOpus = false;
      }
    }

    return evaluateBrowserCapabilities({
      isStaticMode: staticMode,
      isSecureContext,
      hasWebAudio,
      hasIndexedDb,
      hasWebCodecs,
      canEncodeH264,
      canEncodeAac,
      canEncodeOpus,
    });
  })();

  return cachedCapabilitiesPromise;
}
