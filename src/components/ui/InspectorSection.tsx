import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

interface InspectorSectionProps {
  title: string;
  icon?: ReactNode;
  badge?: ReactNode;
  headerAction?: ReactNode;
  defaultOpen?: boolean;
  /** Optional controlled open state */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}

/**
 * Calm, flat collapsible accordion section for the right inspector and export drawer.
 * Uses hairline dividers instead of nested thick charcoal boxes.
 */
export function InspectorSection({
  title,
  icon,
  badge,
  headerAction,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  children,
  className = "",
}: InspectorSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;

  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <section className={`border-b border-white/[0.07] last:border-b-0 ${className}`}>
      <div className="flex items-center justify-between gap-1.5 py-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          className="group flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-400 transition group-hover:text-white" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-500 transition group-hover:text-white" />
          )}
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-neutral-300 transition group-hover:text-white">
            {title}
          </span>
          {!isOpen && badge !== undefined && badge !== null && badge !== "" && (
            <span className="ml-auto max-w-[55%] truncate rounded-full border border-white/[0.08] bg-[#242424] px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal text-neutral-300">
              {badge}
            </span>
          )}
        </button>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {isOpen && <div className="space-y-2.5 pb-3 pt-0.5">{children}</div>}
    </section>
  );
}

interface EmptyLayerCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel: string;
  accent?: "blue" | "orange" | "green";
  onEnable: () => void;
}

/**
 * Clean single-CTA empty state displayed when inspecting a layer that is currently disabled,
 * replacing redundant active-state Eye toggles while preventing dead-end inspector tabs.
 */
export function EmptyLayerCard({
  icon,
  title,
  description,
  actionLabel,
  accent = "blue",
  onEnable,
}: EmptyLayerCardProps) {
  const buttonClass =
    accent === "green"
      ? "bg-[#00AA00] hover:bg-[#009200]"
      : accent === "orange"
        ? "bg-[#FF6600] hover:bg-[#e55b00]"
        : "bg-[#3771C8] hover:bg-[#2f62b0]";

  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-white/[0.12] bg-[#1a1a1a] px-4 py-6 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#242424] text-neutral-200">
        {icon}
      </div>
      <div className="space-y-1">
        <div className="text-xs font-semibold text-neutral-100">{title}</div>
        <p className="text-[11px] leading-relaxed text-neutral-400">{description}</p>
      </div>
      <button
        type="button"
        onClick={onEnable}
        className={`mt-1 rounded-md px-3.5 py-1.5 text-xs font-semibold text-white transition ${buttonClass}`}
      >
        {actionLabel}
      </button>
    </div>
  );
}
