import { memo } from "react";
import { VERTICAL_SAFE_BOTTOM, VERTICAL_SAFE_TOP } from "../../shared/positionPresets";

interface SafeAreaOverlayProps {
  snapYTarget: "center" | "safe-top" | "safe-bottom" | null;
}

export const SafeAreaOverlay = memo(function SafeAreaOverlay({
  snapYTarget,
}: SafeAreaOverlayProps) {
  return (
    <>
      <div
        style={{ height: `${VERTICAL_SAFE_TOP * 100}%` }}
        className={`pointer-events-none absolute top-0 right-0 left-0 z-10 flex items-end justify-center pb-1 transition-colors ${
          snapYTarget === "safe-top"
            ? "border-b-2 border-[#FF6600] bg-[#FF6600]/15"
            : "border-b border-dashed border-amber-400/55 bg-black/25"
        }`}
      >
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide ${
            snapYTarget === "safe-top"
              ? "bg-[#FF6600] text-black"
              : "bg-black/55 text-amber-200/80"
          }`}
        >
          SAFE TOP ({Math.round(VERTICAL_SAFE_TOP * 100)}%)
        </span>
      </div>

      <div
        style={{ height: `${(1 - VERTICAL_SAFE_BOTTOM) * 100}%` }}
        className={`pointer-events-none absolute right-0 bottom-0 left-0 z-10 flex items-start justify-center pt-1 transition-colors ${
          snapYTarget === "safe-bottom"
            ? "border-t-2 border-[#FF6600] bg-[#FF6600]/15"
            : "border-t border-dashed border-amber-400/55 bg-black/25"
        }`}
      >
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide ${
            snapYTarget === "safe-bottom"
              ? "bg-[#FF6600] text-black"
              : "bg-black/55 text-amber-200/80"
          }`}
        >
          SAFE BOTTOM ({Math.round((1 - VERTICAL_SAFE_BOTTOM) * 100)}%)
        </span>
      </div>
    </>
  );
});
