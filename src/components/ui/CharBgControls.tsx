import { memo, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Scissors,
  Shuffle,
  Trash2,
} from "lucide-react";
import type { MediaAsset } from "../../shared/types";
import {
  CHAR_BG_BUILTIN_OPTIONS,
  CHAR_BG_TINT_SWATCHES,
  DEFAULT_CHAR_BACKGROUND_CONFIG,
  buildDefaultCustomSegments,
  generateRandomEffectSeed,
  segmentGraphemes,
  type CharBackgroundConfig,
  type CharBgAssignmentMode,
  type CharBgBuiltInPreset,
  type CharBgFitMode,
  type CharBgSegmentRule,
  type CharBgTargetMode,
} from "../../shared/textEffects";
import { SliderInput } from "../SliderInput";

interface CharBgControlsProps {
  config?: CharBackgroundConfig;
  sampleText: string;
  charBgAssets?: Readonly<Record<string, MediaAsset>>;
  onUploadCharBgImages?: (files: File[]) => Promise<MediaAsset[]>;
  onChange: (next: CharBackgroundConfig) => void;
  title?: string;
}

export const CharBgControls = memo(function CharBgControls({
  config = DEFAULT_CHAR_BACKGROUND_CONFIG,
  sampleText,
  charBgAssets,
  onUploadCharBgImages,
  onChange,
  title = "Character Cutout Background",
}: CharBgControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const flatGraphemes = useMemo(
    () => segmentGraphemes((sampleText || "").replace(/\r?\n/g, "")),
    [sampleText]
  );

  const effectiveCustomSegments = useMemo<CharBgSegmentRule[]>(() => {
    if (config.customSegments.length > 0) return config.customSegments;
    return buildDefaultCustomSegments(sampleText || "", "word");
  }, [config.customSegments, sampleText]);

  const poolCount =
    config.source === "custom" ? config.imageAssetIds.length : config.builtInPresets.length;

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0 || !onUploadCharBgImages) return;
    const files = Array.from(fileList);
    e.target.value = "";
    setIsUploading(true);
    try {
      const uploaded = await onUploadCharBgImages(files);
      if (uploaded.length > 0) {
        onChange({
          ...config,
          enabled: true,
          source: "custom",
          imageAssetIds: [...config.imageAssetIds, ...uploaded.map((a) => a.id)],
        });
      }
    } finally {
      setIsUploading(false);
    }
  };

  const toggleBuiltInPreset = (preset: CharBgBuiltInPreset) => {
    const exists = config.builtInPresets.includes(preset);
    if (exists) {
      if (config.builtInPresets.length <= 1) return;
      onChange({
        ...config,
        builtInPresets: config.builtInPresets.filter((p) => p !== preset),
      });
    } else {
      onChange({
        ...config,
        builtInPresets: [...config.builtInPresets, preset],
      });
    }
  };

  const moveImageId = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= config.imageAssetIds.length) return;
    const next = [...config.imageAssetIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange({ ...config, imageAssetIds: next });
  };

  const removeImageId = (idx: number) => {
    const next = config.imageAssetIds.filter((_, i) => i !== idx);
    onChange({ ...config, imageAssetIds: next });
  };

  // Interactive Custom Parts / Ranges helpers (e.g., splitting "Mama" -> [M] [ama])
  const updateSegments = (nextSegs: CharBgSegmentRule[]) => {
    onChange({
      ...config,
      targetMode: "custom",
      customSegments: nextSegs,
    });
  };

  const splitSegmentAt = (segIdx: number, splitFlatIndex: number) => {
    const seg = effectiveCustomSegments[segIdx];
    if (!seg || splitFlatIndex <= seg.start || splitFlatIndex >= seg.end) return;
    const next = [...effectiveCustomSegments];
    next.splice(
      segIdx,
      1,
      { ...seg, end: splitFlatIndex },
      { ...seg, start: splitFlatIndex }
    );
    updateSegments(next);
  };

  const mergeWithNextSegment = (segIdx: number) => {
    if (segIdx < 0 || segIdx + 1 >= effectiveCustomSegments.length) return;
    const a = effectiveCustomSegments[segIdx];
    const b = effectiveCustomSegments[segIdx + 1];
    const next = [...effectiveCustomSegments];
    next.splice(segIdx, 2, {
      start: a.start,
      end: b.end,
      enabled: a.enabled || b.enabled,
      imageIndex: a.imageIndex,
    });
    updateSegments(next);
  };

  const toggleSegmentEnabled = (segIdx: number) => {
    const next = effectiveCustomSegments.map((s, i) =>
      i === segIdx ? { ...s, enabled: !s.enabled } : s
    );
    updateSegments(next);
  };

  const cycleSegmentImageIndex = (segIdx: number) => {
    if (poolCount <= 1) return;
    const next = effectiveCustomSegments.map((s, i) => {
      if (i !== segIdx) return s;
      const cur = s.imageIndex;
      const nextIdx =
        cur === undefined ? 0 : cur + 1 >= poolCount ? undefined : cur + 1;
      return { ...s, imageIndex: nextIdx };
    });
    updateSegments(next);
  };

  return (
    <div className="space-y-2 rounded-md border border-[#3b3b3b] bg-[#1e1e1e] p-2.5">
      <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-200">
          <Scissors className="h-3.5 w-3.5 text-[#FF6600]" />
          <span>{title}</span>
        </span>
        <input
          type="checkbox"
          checked={config.enabled}
          onChange={(e) => onChange({ ...config, enabled: e.target.checked })}
          className="h-4 w-4 accent-[#FF6600]"
        />
      </label>

      {config.enabled && (
        <div className="space-y-2.5 pt-1">
          {/* Source Selector: Built-in Cutouts vs Custom Uploaded Images */}
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: "builtin", label: "Built-in Cutouts" },
                { id: "custom", label: "Custom Images" },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => onChange({ ...config, source: src.id })}
                className={`rounded border py-1 text-[10px] font-medium transition ${
                  config.source === src.id
                    ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                    : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          {config.source === "builtin" ? (
            <div className="space-y-2">
              <div className="text-[10px] text-neutral-400">
                Select 1 or more cutout shapes (cycled or randomized across tiles):
              </div>
              <div className="flex flex-wrap gap-1">
                {CHAR_BG_BUILTIN_OPTIONS.map((opt) => {
                  const active = config.builtInPresets.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.description}
                      onClick={() => toggleBuiltInPreset(opt.id)}
                      className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                        active
                          ? "border-[#FF6600] bg-[#FF6600]/20 text-white"
                          : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-neutral-400">Paper Tint</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={config.tintColor}
                      onChange={(e) => onChange({ ...config, tintColor: e.target.value })}
                      className="h-6 w-8 shrink-0 rounded"
                    />
                    <span className="font-mono text-[10px] text-neutral-300">
                      {config.tintColor}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {CHAR_BG_TINT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.label}
                      onClick={() => onChange({ ...config, tintColor: sw.hex })}
                      className={`h-4 w-5 rounded border transition ${
                        config.tintColor.toLowerCase() === sw.hex.toLowerCase()
                          ? "scale-110 border-white ring-1 ring-[#FF6600]"
                          : "border-[#555] hover:border-white/70"
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/webp,image/jpeg,image/gif"
                multiple
                onChange={handleFilesSelected}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading || !onUploadCharBgImages}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-[#555] bg-[#161616] px-2.5 py-2 text-[11px] font-medium text-neutral-200 hover:border-[#3771C8] hover:text-white disabled:opacity-50"
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3771C8]" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-[#3771C8]" />
                )}
                <span>
                  {isUploading ? "Uploading..." : "Upload 1 or More Cutout Images (PNG/WebP)"}
                </span>
              </button>

              {config.imageAssetIds.length === 0 ? (
                <div className="text-[10px] text-neutral-400">
                  Tip: Upload transparent-edge torn paper or sticker PNGs — they will be traversed or
                  randomized behind characters.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {config.imageAssetIds.map((assetId, idx) => {
                    const asset = charBgAssets?.[assetId];
                    return (
                      <div
                        key={`${assetId}_${idx}`}
                        className="group relative flex flex-col items-center rounded border border-[#434343] bg-[#141414] p-1"
                      >
                        <div className="relative flex h-11 w-full items-center justify-center overflow-hidden rounded bg-[#222]">
                          {asset?.url ? (
                            <img
                              src={asset.url}
                              alt={asset.originalName}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <span className="text-[9px] text-neutral-500">Missing</span>
                          )}
                          <span className="absolute top-0.5 left-0.5 rounded bg-black/75 px-1 text-[9px] font-mono text-neutral-200">
                            #{idx + 1}
                          </span>
                        </div>
                        <div className="mt-1 flex w-full items-center justify-between gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveImageId(idx, -1)}
                            className="rounded p-0.5 text-neutral-400 hover:bg-[#2a2a2a] hover:text-white disabled:opacity-30"
                            title="Move left"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === config.imageAssetIds.length - 1}
                            onClick={() => moveImageId(idx, 1)}
                            className="rounded p-0.5 text-neutral-400 hover:bg-[#2a2a2a] hover:text-white disabled:opacity-30"
                            title="Move right"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImageId(idx)}
                            className="ml-auto rounded p-0.5 text-neutral-400 hover:bg-red-500/20 hover:text-red-300"
                            title="Remove cutout image"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Target Mode & Assignment Order */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] text-neutral-400">Apply To</span>
              <select
                value={config.targetMode}
                onChange={(e) => {
                  const nextMode = e.target.value as CharBgTargetMode;
                  onChange({
                    ...config,
                    targetMode: nextMode,
                    ...(nextMode === "custom" && config.customSegments.length === 0
                      ? { customSegments: buildDefaultCustomSegments(sampleText || "", "word") }
                      : {}),
                  });
                }}
                className="w-full rounded border border-[#434343] bg-[#161616] px-1.5 py-1 text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
              >
                <option value="char">Every Character</option>
                <option value="word">Every Word</option>
                <option value="line">Every Line</option>
                <option value="custom">Custom Parts</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] text-neutral-400">Image Order</span>
              <select
                value={config.assignmentMode}
                onChange={(e) =>
                  onChange({ ...config, assignmentMode: e.target.value as CharBgAssignmentMode })
                }
                className="w-full rounded border border-[#434343] bg-[#161616] px-1.5 py-1 text-[11px] text-neutral-100 focus:border-[#3771C8] focus:outline-none"
              >
                <option value="randomize">Randomize</option>
                <option value="traverse">Traverse (Loop)</option>
                <option value="ping-pong">Ping-Pong</option>
              </select>
            </label>
          </div>

          {/* Interactive Custom Parts / Ranges Editor (e.g. [M] + [ama]) */}
          {config.targetMode === "custom" && (
            <div className="space-y-1.5 rounded border border-[#3a3a3a] bg-[#151515] p-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-[10px] font-medium text-neutral-300">
                  Custom Parts (click to toggle, click scissors to split/merge)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateSegments(buildDefaultCustomSegments(sampleText || "", "word"))}
                    className="rounded border border-[#434343] bg-[#1f1f1f] px-1.5 py-0.5 text-[9px] text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  >
                    By Word
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSegments(buildDefaultCustomSegments(sampleText || "", "char"))}
                    className="rounded border border-[#434343] bg-[#1f1f1f] px-1.5 py-0.5 text-[9px] text-neutral-300 hover:border-[#3771C8] hover:text-white"
                  >
                    By Char
                  </button>
                </div>
              </div>

              {flatGraphemes.length === 0 ? (
                <div className="text-[10px] text-neutral-500">
                  Type text above to split or target specific parts.
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-y-1.5 gap-x-1">
                  {effectiveCustomSegments.map((seg, sIdx) => {
                    const chars = flatGraphemes.slice(seg.start, seg.end);
                    if (chars.length === 0) return null;
                    return (
                      <div key={`${seg.start}_${seg.end}_${sIdx}`} className="flex items-center gap-0.5">
                        <div
                          className={`inline-flex items-center rounded border px-1 py-0.5 text-[11px] font-semibold transition ${
                            seg.enabled
                              ? "border-[#FF6600]/70 bg-[#FF6600]/15 text-amber-100"
                              : "border-[#3a3a3a] bg-[#1c1c1c] text-neutral-500 line-through"
                          }`}
                        >
                          {chars.map((ch, cOffset) => (
                            <span key={cOffset} className="inline-flex items-center">
                              <button
                                type="button"
                                onClick={() => toggleSegmentEnabled(sIdx)}
                                className="px-0.5 hover:text-white"
                                title={
                                  seg.enabled
                                    ? "Click to disable background on this part"
                                    : "Click to enable background on this part"
                                }
                              >
                                {ch}
                              </button>
                              {cOffset < chars.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => splitSegmentAt(sIdx, seg.start + cOffset + 1)}
                                  className="mx-px text-[9px] text-neutral-500 hover:text-[#FF6600]"
                                  title={`Split between "${ch}" and "${chars[cOffset + 1]}"`}
                                >
                                  |
                                </button>
                              )}
                            </span>
                          ))}
                          {poolCount > 1 && seg.enabled && (
                            <button
                              type="button"
                              onClick={() => cycleSegmentImageIndex(sIdx)}
                              className="ml-1 rounded bg-black/50 px-1 text-[9px] font-mono text-neutral-300 hover:text-white"
                              title="Click to cycle pinned cutout image (Auto vs #1, #2...)"
                            >
                              {seg.imageIndex === undefined ? "A" : `#${seg.imageIndex + 1}`}
                            </button>
                          )}
                        </div>
                        {sIdx < effectiveCustomSegments.length - 1 && (
                          <button
                            type="button"
                            onClick={() => mergeWithNextSegment(sIdx)}
                            className="rounded px-0.5 text-[10px] text-neutral-500 hover:bg-[#2a2a2a] hover:text-[#3771C8]"
                            title="Merge with next part"
                          >
                            +
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Fit Mode & Seed Reroll */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-neutral-400">Fit:</span>
              {(["stretch", "cover", "contain"] as CharBgFitMode[]).map((fit) => (
                <button
                  key={fit}
                  type="button"
                  onClick={() => onChange({ ...config, fitMode: fit })}
                  className={`rounded border px-1.5 py-0.5 text-[10px] capitalize transition ${
                    config.fitMode === fit
                      ? "border-[#3771C8] bg-[#3771C8]/25 text-white"
                      : "border-[#434343] bg-[#161616] text-neutral-400 hover:text-white"
                  }`}
                >
                  {fit}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onChange({ ...config, seed: generateRandomEffectSeed() })}
              className="flex items-center gap-1 rounded border border-[#434343] bg-[#161616] px-2 py-0.5 text-[10px] text-neutral-300 hover:border-[#FF6600] hover:text-white"
              title="Randomize tile layout, angles, and image assignment"
            >
              <Shuffle className="h-2.5 w-2.5" />
              <span>Reroll</span>
            </button>
          </div>

          {/* Layout & Organic Jitter Sliders */}
          <div className="grid grid-cols-2 gap-2">
            <SliderInput
              label="Pad X"
              value={config.paddingX}
              min={0}
              max={48}
              step={1}
              suffix="px"
              inputWidthClass="w-11"
              onChange={(paddingX) => onChange({ ...config, paddingX: Math.round(paddingX) })}
            />
            <SliderInput
              label="Pad Y"
              value={config.paddingY}
              min={0}
              max={48}
              step={1}
              suffix="px"
              inputWidthClass="w-11"
              onChange={(paddingY) => onChange({ ...config, paddingY: Math.round(paddingY) })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <SliderInput
              label="Tilt Jitter"
              value={config.jitterRotationDeg}
              min={0}
              max={20}
              step={0.5}
              decimals={1}
              suffix="°"
              inputWidthClass="w-11"
              onChange={(jitterRotationDeg) => onChange({ ...config, jitterRotationDeg })}
            />
            <SliderInput
              label="Offset Jitter"
              value={config.jitterOffsetPx}
              min={0}
              max={24}
              step={1}
              suffix="px"
              inputWidthClass="w-11"
              onChange={(jitterOffsetPx) => onChange({ ...config, jitterOffsetPx })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <SliderInput
              label="Size Jitter"
              value={config.scaleVariance}
              min={0}
              max={0.35}
              step={0.01}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-11"
              onChange={(scaleVariance) => onChange({ ...config, scaleVariance })}
            />
            <SliderInput
              label="Opacity"
              value={config.opacity}
              min={0.1}
              max={1}
              step={0.05}
              displayScale={100}
              suffix="%"
              inputWidthClass="w-11"
              onChange={(opacity) => onChange({ ...config, opacity })}
            />
          </div>
        </div>
      )}
    </div>
  );
});
