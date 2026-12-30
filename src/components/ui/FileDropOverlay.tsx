import { Upload } from "lucide-react";

export type DropOverlayAccent = "blue" | "green" | "orange";

interface FileDropOverlayProps {
  active: boolean;
  label: string;
  hint?: string;
  accent?: DropOverlayAccent;
}

const ACCENT_STYLES: Record<
  DropOverlayAccent,
  { border: string; bg: string; icon: string; badge: string }
> = {
  blue: {
    border: "border-[#3771C8]",
    bg: "bg-[#3771C8]/18",
    icon: "text-[#3771C8]",
    badge: "border-[#3771C8]/60 bg-[#1a2436]/95",
  },
  green: {
    border: "border-[#00AA00]",
    bg: "bg-[#00AA00]/16",
    icon: "text-[#00AA00]",
    badge: "border-[#00AA00]/60 bg-[#16291a]/95",
  },
  orange: {
    border: "border-[#FF6600]",
    bg: "bg-[#FF6600]/16",
    icon: "text-[#FF6600]",
    badge: "border-[#FF6600]/60 bg-[#2d1d12]/95",
  },
};

export function FileDropOverlay({
  active,
  label,
  hint,
  accent = "blue",
}: FileDropOverlayProps) {
  if (!active) return null;

  const styles = ACCENT_STYLES[accent];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg border-2 border-dashed ${styles.border} ${styles.bg} p-3 backdrop-blur-[1px]`}
    >
      <div
        className={`flex max-w-full flex-col items-center gap-1 rounded-md border px-3 py-2 text-center shadow-lg ${styles.badge}`}
      >
        <Upload className={`h-4 w-4 ${styles.icon}`} />
        <span className="text-xs font-semibold text-white">{label}</span>
        {hint && <span className="text-[10px] text-neutral-300">{hint}</span>}
      </div>
    </div>
  );
}
