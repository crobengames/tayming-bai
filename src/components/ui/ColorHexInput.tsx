import { normalizeHexColor } from "../../shared/colorUtils";
import { useEditableDraft } from "../../hooks/useEditableDraft";

interface ColorHexInputProps {
  value: string;
  fallback?: string;
  onChange: (hex: string) => void;
  title?: string;
  placeholder?: string;
  swatchClassName?: string;
  inputClassName?: string;
}

/**
 * Paired native <input type="color"> + hex text input.
 * Buffers partial hex typing (e.g. "#12") so invalid strings never reach <input type="color">
 * or pollute undo history, normalizing cleanly to #rrggbb on Enter/Blur.
 */
export function ColorHexInput({
  value,
  fallback = "#000000",
  onChange,
  title,
  placeholder = "#000000",
  swatchClassName = "h-7 w-9 shrink-0 rounded",
  inputClassName = "w-full rounded border border-[#434343] bg-[#161616] px-2 py-1 font-mono text-[11px] text-neutral-200 focus:border-[#3771C8] focus:outline-none",
}: ColorHexInputProps) {
  const safeHex = normalizeHexColor(value, fallback);

  const draft = useEditableDraft<string>({
    value: safeHex,
    format: (v) => v,
    parse: (text) => {
      const cleaned = text.trim().replace(/^#/, "");
      if (/^[0-9a-fA-F]{6}$/.test(cleaned) || /^[0-9a-fA-F]{3}$/.test(cleaned)) {
        return normalizeHexColor(cleaned, fallback);
      }
      return null;
    },
    onCommit: onChange,
  });

  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={safeHex}
        onChange={(e) => onChange(normalizeHexColor(e.target.value, fallback))}
        className={swatchClassName}
        title={title}
      />
      <input
        type="text"
        value={draft.text}
        onFocus={draft.startEditing}
        onChange={(e) => {
          const next = e.target.value;
          draft.setDraft(next);
          const cleaned = next.trim().replace(/^#/, "");
          if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
            onChange(`#${cleaned.toLowerCase()}`);
          }
        }}
        onBlur={draft.commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            draft.commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            draft.cancel();
            (e.target as HTMLInputElement).blur();
          }
        }}
        placeholder={placeholder}
        className={`${inputClassName} ${draft.hasError ? "border-red-500/80" : ""}`}
      />
    </div>
  );
}
