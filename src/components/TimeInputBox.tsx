import { round2 } from "../shared/colorUtils";
import { formatTimestamp, parseTimestamp } from "../shared/subtitles";
import { useEditableDraft } from "../hooks/useEditableDraft";

interface TimeInputBoxProps {
  label: string;
  value: number;
  min: number;
  max: number;
  nudgeSec?: number;
  shiftNudgeSec?: number;
  disabled?: boolean;
  onCommit: (nextSec: number) => void;
}

export function TimeInputBox({
  label,
  value,
  min,
  max,
  nudgeSec = 1,
  shiftNudgeSec = 5,
  disabled = false,
  onCommit,
}: TimeInputBoxProps) {
  const clamp = (sec: number) => round2(Math.max(min, Math.min(max, sec)));

  const draft = useEditableDraft<number>({
    value,
    format: formatTimestamp,
    parse: (text) => {
      const parsed = parseTimestamp(text);
      return parsed !== null ? clamp(parsed) : null;
    },
    onCommit,
  });

  return (
    <input
      type="text"
      aria-label={label}
      title={`${label} (type MM:SS.xx or seconds, or use ↑/↓ arrows)`}
      disabled={disabled}
      value={draft.text}
      onFocus={(e) => {
        draft.startEditing();
        e.currentTarget.select();
      }}
      onChange={(e) => draft.setDraft(e.target.value)}
      onBlur={draft.commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          draft.commit();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          draft.cancel();
          e.currentTarget.blur();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const step = e.shiftKey ? shiftNudgeSec : nudgeSec;
          const delta = e.key === "ArrowUp" ? step : -step;
          const base = parseTimestamp(draft.text) ?? value;
          const next = clamp(base + delta);
          onCommit(next);
          draft.setDraft(formatTimestamp(next));
        }
      }}
      className="w-[66px] rounded border border-[#3a3a3a] bg-[#141414] px-1.5 py-0.5 text-center font-mono text-[11px] text-neutral-100 transition hover:border-[#555] focus:border-[#3771C8] focus:bg-[#111] focus:outline-none disabled:opacity-50"
    />
  );
}
