import { memo } from "react";
import { AlertTriangle, Download, Info, X } from "lucide-react";
import { GITHUB_RELEASES_URL, type BrowserCapabilities } from "../runtime/environment";

interface BrowserSupportBannerProps {
  capabilities: BrowserCapabilities | null;
  dismissed: boolean;
  onDismiss: () => void;
}

export const BrowserSupportBanner = memo(function BrowserSupportBanner({
  capabilities,
  dismissed,
  onDismiss,
}: BrowserSupportBannerProps) {
  if (!capabilities || !capabilities.isStaticMode || dismissed || capabilities.severity === "ok") {
    return null;
  }

  const isUnsupported = capabilities.severity === "unsupported";

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
        isUnsupported
          ? "border-[#FF6600]/50 bg-[#FF6600]/15 text-amber-100"
          : "border-[#3771C8]/40 bg-[#3771C8]/15 text-blue-100"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {isUnsupported ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF6600]" />
        ) : (
          <Info className="h-4 w-4 shrink-0 text-[#3771C8]" />
        )}
        <span className="leading-snug">{capabilities.headline}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <a
          href={GITHUB_RELEASES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded bg-[#3771C8] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#2f62b0]"
        >
          <Download className="h-3 w-3" />
          Download Portable Desktop App
        </a>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-1 text-neutral-300 transition hover:bg-white/10 hover:text-white"
          title="Dismiss warning"
          aria-label="Dismiss browser compatibility warning"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
});
