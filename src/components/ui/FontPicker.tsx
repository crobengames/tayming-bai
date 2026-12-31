import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  POPULAR_GOOGLE_FONT_SUGGESTIONS,
  sanitizeCssFontFamily,
  type FontCategory,
  type FontOption,
} from "../../shared/fonts";
import { useAvailableFonts } from "../../hooks/useAvailableFonts";

export interface FontPickerProps {
  value: string;
  onChange: (fontFamily: string) => void;
  /** When true, adds a "Default" option that emits `""` (used for per-cue font overrides). */
  allowInherit?: boolean;
  /** Label shown for the inherited/default option, e.g. "Default (Montserrat)". */
  inheritLabel?: string;
  /** Compact inline pill variant for CueEditor rows. */
  compact?: boolean;
  ariaLabel?: string;
}

const CATEGORY_LABELS: Record<FontCategory, string> = {
  sans: "Sans",
  serif: "Serif",
  display: "Display",
  script: "Script",
  mono: "Mono",
};

interface FlatOptionItem {
  id: string;
  value: string;
  label: string;
  group: "inherit" | "current-missing" | "bundled" | "google" | "system" | "custom";
  option?: FontOption;
}

export const FontPicker = memo(function FontPicker({
  value,
  onChange,
  allowInherit = false,
  inheritLabel = "Default",
  compact = false,
  ariaLabel = "Font Family",
}: FontPickerProps) {
  const {
    bundledFonts,
    googleFonts,
    systemFonts,
    isLoading,
    isRefreshing,
    isLoadingLocalFonts,
    isAddingGoogleFont,
    googleFontError,
    isStaticWeb,
    canLoadLocalFonts,
    localFontsLoaded,
    refreshSystemFonts,
    loadBrowserSystemFonts,
    addGoogleFont,
    removeGoogleFont,
    clearGoogleFontError,
  } = useAvailableFonts();

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showGoogleAdd, setShowGoogleAdd] = useState(false);
  const [googleInput, setGoogleInput] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const googleInputRef = useRef<HTMLInputElement>(null);

  const trimmedValue = (value || "").trim();
  const valueLower = trimmedValue.toLowerCase();

  // Determine source of currently selected font
  const currentSource = useMemo<"inherit" | "bundled" | "google" | "system" | "custom">(() => {
    if (allowInherit && !trimmedValue) return "inherit";
    if (bundledFonts.some((f) => f.family.toLowerCase() === valueLower)) return "bundled";
    if (googleFonts.some((f) => f.family.toLowerCase() === valueLower)) return "google";
    if (systemFonts.some((f) => f.family.toLowerCase() === valueLower)) return "system";
    return "custom";
  }, [allowInherit, trimmedValue, valueLower, bundledFonts, googleFonts, systemFonts]);

  // Filtered lists
  const q = searchQuery.trim().toLowerCase();
  const filteredBundled = useMemo(
    () => (q ? bundledFonts.filter((f) => f.family.toLowerCase().includes(q)) : bundledFonts),
    [bundledFonts, q]
  );
  const filteredGoogle = useMemo(
    () => (q ? googleFonts.filter((f) => f.family.toLowerCase().includes(q)) : googleFonts),
    [googleFonts, q]
  );
  const filteredSystem = useMemo(
    () => (q ? systemFonts.filter((f) => f.family.toLowerCase().includes(q)) : systemFonts),
    [systemFonts, q]
  );

  // Suggestions for "+ Add from Google Fonts" (excluding already-installed bundled/Google fonts)
  const googleSuggestions = useMemo(() => {
    const existing = new Set([
      ...bundledFonts.map((f) => f.family.toLowerCase()),
      ...googleFonts.map((f) => f.family.toLowerCase()),
    ]);
    const gfQuery = googleInput.trim().toLowerCase();
    return POPULAR_GOOGLE_FONT_SUGGESTIONS.filter((name) => {
      const lower = name.toLowerCase();
      if (existing.has(lower)) return false;
      return !gfQuery || lower.includes(gfQuery);
    }).slice(0, 12);
  }, [bundledFonts, googleFonts, googleInput]);

  // Flat list for keyboard navigation
  const flatItems = useMemo<FlatOptionItem[]>(() => {
    const items: FlatOptionItem[] = [];
    if (allowInherit && (!q || inheritLabel.toLowerCase().includes(q) || "default".includes(q))) {
      items.push({
        id: "__inherit__",
        value: "",
        label: inheritLabel,
        group: "inherit",
      });
    }
    if (trimmedValue && currentSource === "custom" && (!q || valueLower.includes(q))) {
      items.push({
        id: `missing:${trimmedValue}`,
        value: trimmedValue,
        label: trimmedValue,
        group: "current-missing",
      });
    }
    for (const f of filteredBundled) {
      items.push({ id: `b:${f.family}`, value: f.family, label: f.family, group: "bundled", option: f });
    }
    for (const f of filteredGoogle) {
      items.push({ id: `g:${f.family}`, value: f.family, label: f.family, group: "google", option: f });
    }
    for (const f of filteredSystem) {
      items.push({ id: `s:${f.family}`, value: f.family, label: f.family, group: "system", option: f });
    }
    const exactMatch =
      q.length >= 2 &&
      items.some((item) => item.value.toLowerCase() === q);
    if (q.length >= 2 && !exactMatch) {
      items.push({
        id: `custom:${searchQuery.trim()}`,
        value: searchQuery.trim(),
        label: searchQuery.trim(),
        group: "custom",
      });
    }
    return items;
  }, [
    allowInherit,
    inheritLabel,
    q,
    trimmedValue,
    valueLower,
    currentSource,
    filteredBundled,
    filteredGoogle,
    filteredSystem,
    searchQuery,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    setHighlightedIdx(0);
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  useEffect(() => {
    if (showGoogleAdd) {
      const raf = requestAnimationFrame(() => {
        googleInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [showGoogleAdd]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setShowGoogleAdd(false);
        clearGoogleFontError();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        setShowGoogleAdd(false);
        clearGoogleFontError();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen, clearGoogleFontError]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setIsOpen(false);
    setSearchQuery("");
    setShowGoogleAdd(false);
    clearGoogleFontError();
  };

  const handleAddGoogleFontSubmit = async (queryOverride?: string) => {
    const raw = (queryOverride ?? googleInput).trim();
    if (!raw || isAddingGoogleFont) return;
    const added = await addGoogleFont(raw);
    if (added) {
      setGoogleInput("");
      setShowGoogleAdd(false);
      handleSelect(added.family);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIdx((prev) => (flatItems.length > 0 ? (prev + 1) % flatItems.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        flatItems.length > 0 ? (prev - 1 + flatItems.length) % flatItems.length : 0
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[highlightedIdx] ?? flatItems[0];
      if (target) handleSelect(target.value);
    }
  };

  const safeTriggerFont = trimmedValue ? `"${sanitizeCssFontFamily(trimmedValue)}", sans-serif` : undefined;

  const sourceBadge =
    currentSource === "bundled"
      ? { label: "Built-in", cls: "bg-[#3771C8]/20 text-sky-300 border-[#3771C8]/40" }
      : currentSource === "google"
        ? { label: "Google", cls: "bg-[#00AA00]/20 text-emerald-300 border-[#00AA00]/40" }
        : currentSource === "system"
          ? { label: "System", cls: "bg-[#333333] text-neutral-300 border-[#4d4d4d]" }
          : currentSource === "custom"
            ? { label: "Custom", cls: "bg-[#FF6600]/20 text-amber-200 border-[#FF6600]/40" }
            : null;

  const renderFontRow = (item: FlatOptionItem) => {
    const flatIndex = flatItems.findIndex((x) => x.id === item.id);
    const isSelected =
      item.group === "inherit"
        ? trimmedValue === ""
        : item.value.toLowerCase() === valueLower;
    const isHighlighted = flatIndex === highlightedIdx;
    const rowFontStyle =
      item.group !== "inherit"
        ? { fontFamily: `"${sanitizeCssFontFamily(item.value)}", sans-serif` }
        : undefined;

    return (
      <div
        key={item.id}
        onMouseEnter={() => {
          if (flatIndex >= 0) setHighlightedIdx(flatIndex);
        }}
        className={`group flex items-center justify-between gap-1.5 rounded px-2 py-1.5 text-left text-xs transition ${
          isSelected
            ? "bg-[#3771C8]/25 text-white"
            : isHighlighted
              ? "bg-[#303030] text-white"
              : "text-neutral-200 hover:bg-[#2c2c2c]"
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelect(item.value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
            {isSelected && <Check className="h-3.5 w-3.5 text-[#FF6600]" />}
          </span>
          <span className="truncate text-[12px] leading-tight" style={rowFontStyle}>
            {item.group === "custom" ? `Use "${item.label}"` : item.label}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {item.group === "bundled" && item.option?.category && (
            <span className="rounded bg-[#1a1a1a] px-1.5 py-0.5 text-[9px] text-neutral-400">
              {CATEGORY_LABELS[item.option.category]}
            </span>
          )}
          {item.group === "current-missing" && (
            <span className="rounded border border-[#FF6600]/40 bg-[#FF6600]/15 px-1.5 py-0.5 text-[9px] text-amber-200">
              Not detected
            </span>
          )}
          {item.group === "custom" && (
            <span className="rounded bg-[#1a1a1a] px-1.5 py-0.5 text-[9px] text-neutral-400">
              System name
            </span>
          )}
          {item.group === "google" && item.option?.slug && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void removeGoogleFont(item.option!.slug!, item.option!.family);
              }}
              className="rounded p-0.5 text-neutral-500 opacity-0 transition hover:bg-red-500/20 hover:text-red-400 group-hover:opacity-100"
              title={`Remove cached Google Font "${item.option.family}"`}
              aria-label={`Remove ${item.option.family}`}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={rootRef} className={`relative ${compact ? "inline-flex items-center gap-1" : "w-full"}`}>
      {compact ? (
        <>
          <button
            type="button"
            aria-label={ariaLabel}
            aria-expanded={isOpen}
            onClick={() => setIsOpen((prev) => !prev)}
            className={`flex max-w-[165px] items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition ${
              trimmedValue
                ? "border border-[#3771C8]/50 bg-[#3771C8]/20 text-sky-200 hover:bg-[#3771C8]/30"
                : "text-neutral-400 hover:bg-[#333] hover:text-neutral-200"
            }`}
            title={
              trimmedValue
                ? `Cue font override: ${trimmedValue} (click to change)`
                : `Font: ${inheritLabel} (click to override for this cue)`
            }
          >
            <Type className="h-3 w-3 shrink-0" />
            <span className="truncate" style={safeTriggerFont ? { fontFamily: safeTriggerFont } : undefined}>
              {trimmedValue || "Font: Default"}
            </span>
            <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-75" />
          </button>
          {allowInherit && trimmedValue && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="rounded p-0.5 text-neutral-400 hover:bg-[#383838] hover:text-white"
              title={`Reset cue font to ${inheritLabel}`}
              aria-label="Reset cue font to default"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 rounded border border-[#434343] bg-[#1a1a1a] px-2.5 py-1.5 text-xs text-neutral-100 transition hover:border-[#5a5a5a] focus:border-[#3771C8] focus:outline-none"
        >
          <span
            className="min-w-0 truncate text-[12px]"
            style={safeTriggerFont ? { fontFamily: safeTriggerFont } : undefined}
          >
            {trimmedValue || inheritLabel}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {sourceBadge && (
              <span
                className={`rounded border px-1.5 py-0.2 text-[9px] font-medium ${sourceBadge.cls}`}
              >
                {sourceBadge.label}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-neutral-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
            />
          </span>
        </button>
      )}

      {isOpen && (
        <div
          className={`absolute z-50 mt-1 flex max-h-96 flex-col overflow-hidden rounded-lg border border-[#4b4b4b] bg-[#1d1d1d] shadow-2xl ${
            compact ? "right-0 top-full w-72" : "left-0 right-0 top-full"
          }`}
        >
          {/* Sticky Search + Refresh Header */}
          <div className="flex items-center gap-1.5 border-b border-[#3a3a3a] bg-[#181818] p-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setHighlightedIdx(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search built-in, Google, or system fonts..."
                className="w-full rounded border border-[#3d3d3d] bg-[#121212] py-1 pl-7 pr-6 text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:border-[#3771C8] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-200"
                  aria-label="Clear font search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {!isStaticWeb && (
              <button
                type="button"
                onClick={() => void refreshSystemFonts()}
                disabled={isRefreshing}
                className="rounded border border-[#3d3d3d] bg-[#242424] p-1.5 text-neutral-300 hover:border-[#3771C8] hover:text-white disabled:opacity-50"
                title="Re-scan fonts installed on your system"
                aria-label="Refresh system fonts"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              </button>
            )}
          </div>

          {/* Scrollable Grouped Font List */}
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {/* Inherit / Default Option (Per-Cue mode) */}
            {allowInherit &&
              flatItems.some((item) => item.group === "inherit") && (
                <div className="mb-1.5 border-b border-[#343434] pb-1.5">
                  {flatItems
                    .filter((item) => item.group === "inherit")
                    .map(renderFontRow)}
                </div>
              )}

            {/* Current font if not found in any catalog */}
            {flatItems.some((item) => item.group === "current-missing") && (
              <div className="mb-1.5 border-b border-[#343434] pb-1.5">
                {flatItems
                  .filter((item) => item.group === "current-missing")
                  .map(renderFontRow)}
              </div>
            )}

            {/* Group 1: Built-in Bundled OFL Fonts */}
            {filteredBundled.length > 0 && (
              <div className="mb-2">
                <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-sky-300/90">
                  <span className="flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-[#3771C8]" />
                    <span>Built-in Fonts (OFL)</span>
                  </span>
                  <span className="font-normal normal-case text-neutral-500">Offline ready</span>
                </div>
                <div className="space-y-0.5">
                  {flatItems
                    .filter((item) => item.group === "bundled")
                    .map(renderFontRow)}
                </div>
              </div>
            )}

            {/* Group 2: Google Fonts (On-Demand + Cached) */}
            <div className="mb-2 border-t border-[#3b3b3b] pt-2">
              <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-300/90">
                <span className="flex items-center gap-1">
                  <Globe className="h-3 w-3 text-[#00AA00]" />
                  <span>Google Fonts{googleFonts.length > 0 ? ` (${googleFonts.length})` : ""}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowGoogleAdd((prev) => !prev);
                    clearGoogleFontError();
                  }}
                  className="flex items-center gap-0.5 rounded border border-[#00AA00]/40 bg-[#00AA00]/15 px-1.5 py-0.5 text-[9px] font-semibold normal-case text-emerald-200 hover:bg-[#00AA00]/25"
                >
                  <Plus className="h-2.5 w-2.5" />
                  <span>{showGoogleAdd ? "Close" : "Add Font"}</span>
                </button>
              </div>

              {showGoogleAdd && (
                <div className="mx-1 mb-2 space-y-1.5 rounded-md border border-[#3c4b3c] bg-[#161b16] p-2">
                  <div className="flex items-center justify-between text-[10px] text-neutral-300">
                    <span>Type a name or paste a Google Fonts link</span>
                    <a
                      href="https://fonts.google.com"
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-0.5 text-sky-400 hover:underline"
                    >
                      <span>Browse</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      ref={googleInputRef}
                      type="text"
                      value={googleInput}
                      onChange={(e) => {
                        setGoogleInput(e.target.value);
                        if (googleFontError) clearGoogleFontError();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleAddGoogleFontSubmit();
                        }
                      }}
                      placeholder="e.g. Bangers or fonts.google.com/specimen/..."
                      className="min-w-0 flex-1 rounded border border-[#434343] bg-[#111] px-2 py-1 text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:border-[#00AA00] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!googleInput.trim() || isAddingGoogleFont}
                      onClick={() => void handleAddGoogleFontSubmit()}
                      className="flex shrink-0 items-center gap-1 rounded bg-[#00AA00] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#009400] disabled:opacity-45"
                    >
                      {isAddingGoogleFont ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      <span>Add</span>
                    </button>
                  </div>

                  {googleFontError && (
                    <div className="rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[10px] text-red-200">
                      {googleFontError}
                    </div>
                  )}

                  {googleSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[9px] text-neutral-500">Quick picks (needs internet):</div>
                      <div className="flex flex-wrap gap-1">
                        {googleSuggestions.map((name) => (
                          <button
                            key={name}
                            type="button"
                            disabled={isAddingGoogleFont}
                            onClick={() => void handleAddGoogleFontSubmit(name)}
                            className="rounded border border-[#3d3d3d] bg-[#222] px-1.5 py-0.5 text-[10px] text-neutral-300 hover:border-[#00AA00] hover:text-white disabled:opacity-45"
                          >
                            + {name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {filteredGoogle.length > 0 ? (
                <div className="space-y-0.5">
                  {flatItems
                    .filter((item) => item.group === "google")
                    .map(renderFontRow)}
                </div>
              ) : (
                !showGoogleAdd && !q && (
                  <div className="px-2 py-1 text-[10px] text-neutral-500">
                    Click &ldquo;Add Font&rdquo; to download any font from Google Fonts
                    {!isStaticWeb ? " (cached offline for Preview & Export)." : "."}
                  </div>
                )
              )}
            </div>

            {/* Clear Visual Separator + Group 3: User's System Fonts */}
            <div className="border-t-2 border-[#434343] pt-2">
              <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-300">
                <span className="flex items-center gap-1">
                  <Monitor className="h-3 w-3 text-[#FF6600]" />
                  <span>
                    Your System Fonts
                    {systemFonts.length > 0 ? ` (${filteredSystem.length}${q ? `/${systemFonts.length}` : ""})` : ""}
                  </span>
                </span>
                <span className="font-normal normal-case text-neutral-500">From your device</span>
              </div>

              {canLoadLocalFonts && !localFontsLoaded && (
                <div className="mx-1 mb-1.5">
                  <button
                    type="button"
                    disabled={isLoadingLocalFonts}
                    onClick={() => void loadBrowserSystemFonts()}
                    className="flex w-full items-center justify-center gap-1.5 rounded border border-[#FF6600]/40 bg-[#FF6600]/15 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-[#FF6600]/25 disabled:opacity-50"
                  >
                    {isLoadingLocalFonts ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Monitor className="h-3 w-3" />
                    )}
                    <span>Load All System Fonts Installed on This Device</span>
                  </button>
                </div>
              )}

              {isLoading && systemFonts.length === 0 ? (
                <div className="flex items-center gap-1.5 px-2 py-2 text-[11px] text-neutral-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3771C8]" />
                  <span>Scanning installed system fonts...</span>
                </div>
              ) : filteredSystem.length > 0 ? (
                <div className="space-y-0.5">
                  {flatItems
                    .filter((item) => item.group === "system")
                    .map(renderFontRow)}
                </div>
              ) : (
                <div className="px-2 py-1.5 text-[10px] text-neutral-500">
                  {q ? `No system fonts matching "${searchQuery}".` : "No system fonts detected."}
                </div>
              )}
            </div>

            {/* Search fallback: Add from Google Fonts or use typed name directly */}
            {flatItems.some((item) => item.group === "custom") && (
              <div className="mt-2 space-y-1 border-t border-[#3b3b3b] pt-2">
                <button
                  type="button"
                  disabled={isAddingGoogleFont}
                  onClick={() => void handleAddGoogleFontSubmit(searchQuery.trim())}
                  className="flex w-full items-center justify-between gap-2 rounded border border-[#00AA00]/40 bg-[#00AA00]/15 px-2 py-1.5 text-left text-[11px] text-emerald-200 hover:bg-[#00AA00]/25 disabled:opacity-50"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    {isAddingGoogleFont ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Globe className="h-3 w-3 shrink-0" />
                    )}
                    <span className="truncate">
                      Add &ldquo;{searchQuery.trim()}&rdquo; from Google Fonts
                    </span>
                  </span>
                </button>
                {flatItems
                  .filter((item) => item.group === "custom")
                  .map(renderFontRow)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
