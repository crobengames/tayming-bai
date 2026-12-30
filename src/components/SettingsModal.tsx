import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  FALLBACK_MODEL_CHAIN,
  GEMINI_MODEL_OPTIONS,
  type AlignmentSpeed,
  type AppServerConfig,
} from "../shared/types";
import { isStaticWebMode, type BrowserCapabilities } from "../runtime/environment";
import type { ClientSettings } from "../hooks/useProjectDraft";

interface SettingsModalProps {
  open: boolean;
  serverConfig: AppServerConfig;
  browserCapabilities?: BrowserCapabilities | null;
  settings: ClientSettings;
  onSave: (next: ClientSettings) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  serverConfig,
  browserCapabilities,
  settings,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model || serverConfig.defaultModel);
  const [speed, setSpeed] = useState<AlignmentSpeed>(settings.speed || "fast");
  const [enableFallback, setEnableFallback] = useState(settings.enableFallback !== false);
  const [defaultArtist, setDefaultArtist] = useState(settings.defaultArtist || "");
  const [showKey, setShowKey] = useState(false);
  const [showKeyGuide, setShowKeyGuide] = useState(false);
  const staticMode = isStaticWebMode();

  useEffect(() => {
    if (open) {
      setApiKey(settings.apiKey);
      setModel(settings.model || serverConfig.defaultModel);
      setSpeed(settings.speed || "fast");
      setEnableFallback(settings.enableFallback !== false);
      setDefaultArtist(settings.defaultArtist || "");
    }
  }, [open, settings, serverConfig.defaultModel]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-[#434343] bg-[#242424] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#434343] px-4 py-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#3771C8]" />
            <h2 className="text-sm font-semibold text-white">Studio Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-neutral-400 hover:bg-[#333] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          {/* Status summary */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md border border-[#434343] bg-[#1c1c1c] p-2">
              <div className="text-[10px] uppercase text-neutral-500">
                {staticMode ? "Browser MP4 Export" : "FFmpeg Export"}
              </div>
              <div
                className={`mt-0.5 flex items-center gap-1 font-medium ${
                  serverConfig.ffmpegAvailable ? "text-[#00AA00]" : "text-red-400"
                }`}
              >
                {serverConfig.ffmpegAvailable ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {staticMode
                  ? serverConfig.ffmpegAvailable
                    ? `WebCodecs (${browserCapabilities?.preferredAudioCodec?.toUpperCase() || "AAC"})`
                    : "Unsupported Browser"
                  : serverConfig.ffmpegAvailable
                    ? "Ready"
                    : "Missing"}
              </div>
            </div>
            <div className="rounded-md border border-[#434343] bg-[#1c1c1c] p-2">
              <div className="text-[10px] uppercase text-neutral-500">
                {staticMode ? "Mode" : ".env API Key"}
              </div>
              <div
                className={`mt-0.5 font-medium ${
                  staticMode
                    ? "text-blue-300"
                    : serverConfig.hasEnvApiKey
                      ? "text-[#00AA00]"
                      : "text-neutral-400"
                }`}
              >
                {staticMode
                  ? "Static Web (IndexedDB)"
                  : serverConfig.hasEnvApiKey
                    ? "Configured in .env"
                    : "Not set in .env"}
              </div>
            </div>
          </div>

          {/* API Key override */}
          <div className="space-y-1.5">
            <label className="block space-y-1">
              <span className="font-medium text-neutral-200">
                {staticMode ? "Gemini API Key (optional)" : "Gemini API Key (optional override)"}
              </span>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    serverConfig.hasEnvApiKey
                      ? "Leave blank to use GEMINI_API_KEY from .env"
                      : "AIza..."
                  }
                  className="w-full rounded border border-[#434343] bg-[#181818] py-2 pr-9 pl-2.5 font-mono text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-neutral-400 hover:text-white"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="text-[10px] text-neutral-500">
                {staticMode
                  ? "Saved only in this browser's localStorage and sent straight to Google's Gemini API. Not needed if you import .SRT/.LRC files or edit timing manually."
                  : "Stored only on your device and used when generating or timing lyrics. Not needed for .SRT/.LRC import, manual editing, or MP4 export."}
              </p>
            </label>

            <button
              type="button"
              onClick={() => setShowKeyGuide((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-medium text-[#3771C8] hover:underline"
            >
              {showKeyGuide ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              How to get a free Gemini API key (30 sec)
            </button>

            {showKeyGuide && (
              <div className="space-y-1.5 rounded-md border border-[#3771C8]/35 bg-[#1b1f27] p-2.5 text-[11px] text-neutral-300">
                <ol className="list-decimal space-y-1 pl-4">
                  <li>
                    Open{" "}
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-blue-300 underline hover:text-white"
                    >
                      Google AI Studio
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>{" "}
                    and sign in with your Google account.
                  </li>
                  <li>
                    Click <strong className="text-white">Create API key</strong> and copy the key
                    (starts with <code className="text-neutral-200">AIza...</code>).
                  </li>
                  <li>Paste it above and click Save Settings.</li>
                </ol>
              </div>
            )}
          </div>

          {/* Model selection */}
          <label className="block space-y-1">
            <span className="font-medium text-neutral-200">Primary Gemini Model</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded border border-[#434343] bg-[#181818] px-2.5 py-2 text-xs text-neutral-100 focus:border-[#3771C8] focus:outline-none"
            >
              {GEMINI_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Speed vs Accuracy */}
          <div className="space-y-1.5">
            <span className="block font-medium text-neutral-200">Alignment Speed vs Accuracy</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "fast", label: "Fast", desc: "Low think • 60s" },
                  { id: "balanced", label: "Balanced", desc: "Med think • 60s" },
                  { id: "accurate", label: "Accurate", desc: "High think • 120s" },
                ] as Array<{ id: AlignmentSpeed; label: string; desc: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSpeed(opt.id)}
                  className={`rounded-md border px-2 py-1.5 text-left transition ${
                    speed === opt.id
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#1a1a1a] text-neutral-300 hover:border-[#5a5a5a]"
                  }`}
                >
                  <div className="font-semibold">{opt.label}</div>
                  <div className="text-[10px] text-neutral-400">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Automatic fallback chain */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-[#434343] bg-[#1c1c1c] p-2.5">
            <input
              type="checkbox"
              checked={enableFallback}
              onChange={(e) => setEnableFallback(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#3771C8]"
            />
            <div className="leading-snug">
              <div className="font-medium text-neutral-200">Enable Automatic Model Fallback</div>
              <p className="mt-0.5 text-[10px] text-neutral-400">
                If the primary model errors or times out, automatically retry with{" "}
                <span className="font-mono text-neutral-300">
                  {FALLBACK_MODEL_CHAIN.join(" → ")}
                </span>{" "}
                reusing the same uploaded audio.
              </p>
            </div>
          </label>

          {/* Default MP4 Contributing Artist */}
          <label className="block space-y-1">
            <span className="font-medium text-neutral-200">
              Default Contributing Artist (MP4 Export)
            </span>
            <input
              type="text"
              value={defaultArtist}
              onChange={(e) => setDefaultArtist(e.target.value)}
              placeholder="Leave blank for none (e.g., Croben)"
              className="w-full rounded border border-[#434343] bg-[#181818] px-2.5 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
            />
            <p className="text-[10px] text-neutral-500">
              Embedded audio tags are stripped on export by default. Set a default artist here or
              override it per export.
            </p>
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#434343] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#434343] bg-[#2e2e2e] px-3 py-1.5 text-xs text-neutral-200 hover:bg-[#3a3a3a]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave({
                apiKey: apiKey.trim(),
                model,
                speed,
                enableFallback,
                defaultArtist: defaultArtist.trim(),
              });
              onClose();
            }}
            className="rounded bg-[#3771C8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2f62b0]"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
