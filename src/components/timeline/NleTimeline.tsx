import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Blend,
  Film,
  Image as ImageIcon,
  Layers,
  ListMusic,
  Lock,
  Music,
  Scissors,
  Unlock,
} from "lucide-react";
import {
  DEFAULT_BACKGROUND_TRANSITION_MS,
  MIN_BACKGROUND_CLIP_SEC,
  canSplitBackgroundClipAtTime,
  computeBgClipReorderTargetIndex,
  computeClipCrossfadeSec,
  moveResizeBackgroundClip,
  reorderBackgroundClips,
  resolveBackgroundDropTarget,
  type BackgroundClip,
  type EndCardConfig,
  type ExportConfig,
  type LyricCue,
  type MediaAsset,
  type TitleCardConfig,
} from "../../shared/types";
import { round2, round3 } from "../../shared/colorUtils";
import {
  MIN_EXPORT_CLIP_SEC,
  type MasterTimelineBounds,
  type ResolvedExportFadeConfig,
} from "../../shared/exportTiming";
import { formatTimestamp } from "../../shared/subtitles";
import type { ResolvedEndCardTiming, ResolvedTitleCardTiming } from "../../shared/titleCard";
import {
  HANDLE_SNAP_PX,
  WAVEFORM_MAX_ZOOM,
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  computeAutoFollowViewStart,
  computeSnappedFadeDrag,
  isTimelineSnapActive,
  normalizeTrimRangePatch,
  snapRangeToTargets,
  snapTimeToTargets,
  timeToViewportRatio,
  viewportRatioToTime,
  zoomAroundAnchor,
  type FadeConfigPatch,
  type WaveformViewport,
} from "../../shared/waveform";
import { useActiveCueIndex, type PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import {
  DEFAULT_TIMELINE_TRACK_LOCKS,
  type TimelineTrackLocks,
} from "../../hooks/useProjectDraft";
import {
  TIMELINE_TRACK_BOUNDS,
  computeTrackResizeUpdate,
  useTimelineTrackHeights,
  type ResizableTimelineTrackId,
} from "../../hooks/useTimelineTrackHeights";
import { hasDraggedFiles, pickDroppedFiles } from "../../utils/fileDrop";
import { WaveformCanvas } from "../WaveformCanvas";
import type { StyleSubTab } from "../StylePanel";

const HEADER_RAIL_WIDTH_PX = 96;

interface NleTimelineProps {
  audioAsset: MediaAsset | null;
  waveformPeaks: readonly number[] | null;
  isWaveformLoading: boolean;
  playbackStore: PlaybackTimeStore;
  isPlaying: boolean;
  masterBounds: MasterTimelineBounds;
  fullAudioDurationSec: number;
  resolvedFade: ResolvedExportFadeConfig;
  bgClips: readonly BackgroundClip[];
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  bgAsset: MediaAsset | null;
  bgThumbnails?: Readonly<Record<string, string>>;
  selectedBgClipId: string | null;
  cues: readonly LyricCue[];
  masterShiftedCues: readonly LyricCue[];
  lyricsVisible: boolean;
  titleCard: TitleCardConfig;
  titleCardTiming: ResolvedTitleCardTiming;
  endCard: EndCardConfig;
  endCardTiming: ResolvedEndCardTiming;
  timelineSnapEnabled: boolean;
  trackLocks?: TimelineTrackLocks;
  viewport: WaveformViewport;
  onChangeViewport: (next: WaveformViewport) => void;
  onSeek: (masterSec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (masterSec: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onChangeExport?: (patch: Partial<ExportConfig>) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeCues?: (nextCues: LyricCue[]) => void;
  onChangeBgClips?: (nextClips: BackgroundClip[]) => void;
  onSelectBgClip?: (clipId: string) => void;
  onSplitBgAtPlayhead?: () => void;
  onDropBgImages?: (files: File[], dropTimeSec: number) => void;
  onDropError?: (message: string) => void;
  onToggleTrackLock?: (track: keyof TimelineTrackLocks) => void;
  onChangeTitleCard?: (patch: Partial<TitleCardConfig>) => void;
  onChangeEndCard?: (patch: Partial<EndCardConfig>) => void;
  onInspectLayer?: (layer: StyleSubTab) => void;
  onOpenLyricsTab?: () => void;
}

function chooseRulerTickStep(visibleSec: number, widthPx: number): number {
  const targetTicks = Math.max(4, Math.floor(widthPx / 90));
  const rawStep = visibleSec / targetTicks;
  const niceSteps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  for (const s of niceSteps) {
    if (s >= rawStep) return s;
  }
  return 600;
}

function formatRulerLabel(sec: number): string {
  const total = Math.max(0, sec);
  const mins = Math.floor(total / 60);
  const secs = total - mins * 60;
  if (secs % 1 > 0.05) {
    return `${mins}:${secs.toFixed(1).padStart(4, "0")}`;
  }
  return `${mins}:${String(Math.round(secs)).padStart(2, "0")}`;
}

/**
 * Interactive 4-Track NLE Timeline (Cards · Lyrics · BG · Audio)
 * sharing one Master Time coordinate frame and a single imperative translate3d playhead.
 */
export const NleTimeline = memo(function NleTimeline({
  audioAsset,
  waveformPeaks,
  isWaveformLoading,
  playbackStore,
  isPlaying,
  masterBounds,
  fullAudioDurationSec,
  resolvedFade,
  bgClips,
  bgAssets,
  bgAsset,
  bgThumbnails,
  selectedBgClipId,
  cues,
  masterShiftedCues,
  lyricsVisible,
  titleCard,
  titleCardTiming,
  endCard,
  endCardTiming,
  timelineSnapEnabled,
  trackLocks = DEFAULT_TIMELINE_TRACK_LOCKS,
  viewport,
  onChangeViewport,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onDragStart,
  onDragEnd,
  onChangeExport,
  onChangeFade,
  onChangeCues,
  onChangeBgClips,
  onSelectBgClip,
  onSplitBgAtPlayhead,
  onDropBgImages,
  onDropError,
  onToggleTrackLock,
  onChangeTitleCard,
  onChangeEndCard,
  onInspectLayer,
  onOpenLyricsTab,
}: NleTimelineProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bgLaneRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const dropDepthRef = useRef(0);
  const [lanesWidth, setLanesWidth] = useState(640);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [fileDropTimeSec, setFileDropTimeSec] = useState<number | null>(null);

  const {
    heights: trackHeights,
    setHeights: setTrackHeights,
    resizingTrack,
    setResizingTrack,
    resetTrackHeight,
  } = useTimelineTrackHeights();
  const trackHeightsRef = useRef(trackHeights);
  trackHeightsRef.current = trackHeights;

  const startTrackResize = useCallback(
    (track: ResizableTimelineTrackId, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const startY = e.clientY;
      const startHeights = { ...trackHeightsRef.current };
      const startBgRenderedHeight =
        bgLaneRef.current?.getBoundingClientRect().height ?? startHeights.background;
      const scrollClientH = scrollContainerRef.current?.clientHeight ?? 0;
      const availableBgFlexHeight = Math.max(
        TIMELINE_TRACK_BOUNDS.background.min,
        scrollClientH > 0
          ? scrollClientH - 20 - startHeights.cards - startHeights.lyrics - startHeights.audio
          : startBgRenderedHeight
      );

      setResizingTrack(track);

      const onMove = (ev: PointerEvent) => {
        const deltaY = ev.clientY - startY;
        setTrackHeights(
          computeTrackResizeUpdate({
            track,
            deltaY,
            startHeights,
            startBgRenderedHeight,
            availableBgFlexHeight,
          })
        );
      };

      const onUp = () => {
        setResizingTrack(null);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [setResizingTrack, setTrackHeights]
  );

  const renderTrackResizeHandle = (track: ResizableTimelineTrackId, label: string) => {
    const active = resizingTrack === track;
    const isBottomEdge = track === "audio";
    return (
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={`Resize ${label} track height`}
        onPointerDown={(e) => startTrackResize(track, e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          resetTrackHeight(track);
        }}
        title={`Drag to resize ${label} track (double-click to reset)`}
        className={`group/trk-resize absolute right-0 left-0 z-[15] cursor-row-resize ${
          isBottomEdge ? "bottom-0 h-[5px]" : "-bottom-[3px] h-[6px]"
        }`}
      >
        <div
          className={`pointer-events-none absolute right-0 left-0 h-[2px] transition-colors ${
            isBottomEdge ? "bottom-0" : "top-1/2 -translate-y-1/2"
          } ${
            active
              ? "bg-[#FF6600]"
              : "bg-transparent group-hover/trk-resize:bg-[#3771C8]/90"
          }`}
        />
      </div>
    );
  };

  const activeCueIdx = useActiveCueIndex(playbackStore, masterShiftedCues as LyricCue[]);
  const activeCueId = activeCueIdx !== -1 ? masterShiftedCues[activeCueIdx]?.id ?? null : null;

  // Narrow boolean subscription: flips only when playhead enters/leaves a splittable BG clip interior
  const getCanSplitSnapshot = useCallback(
    () => canSplitBackgroundClipAtTime(bgClips, playbackStore.getTime()),
    [bgClips, playbackStore]
  );
  const canSplitAtPlayhead = useSyncExternalStore(
    playbackStore.subscribe,
    getCanSplitSnapshot,
    getCanSplitSnapshot
  );

  const maxBgEndSec = useMemo(
    () => bgClips.reduce((m, c) => Math.max(m, c.endSec), 0),
    [bgClips]
  );

  // Master timeline visual duration covers audio + dead air + any extended BG clips (fallback 30s when empty)
  const timelineDurationSec = useMemo(() => {
    const base = Math.max(masterBounds.masterDurationSec, maxBgEndSec);
    return base > 0.25 ? base : 30;
  }, [masterBounds.masterDurationSec, maxBgEndSec]);

  const visibleSpan = Math.max(1e-6, viewport.viewEnd - viewport.viewStart);
  const visStartSec = viewport.viewStart * timelineDurationSec;
  const visEndSec = viewport.viewEnd * timelineDurationSec;
  const visDurationSec = Math.max(0.1, visEndSec - visStartSec);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const timelineDurRef = useRef(timelineDurationSec);
  timelineDurRef.current = timelineDurationSec;
  const lanesWidthRef = useRef(lanesWidth);
  lanesWidthRef.current = lanesWidth;

  // Measure lanes width via ResizeObserver (zero layout reads during drag/60fps ticks)
  useEffect(() => {
    const el = lanesRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setLanesWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Imperative 60fps full-height playhead transform (ZERO React re-renders during playback!)
  useEffect(() => {
    const updatePlayhead = () => {
      const head = playheadRef.current;
      if (!head) return;
      const t = playbackStore.getTime();
      const dur = timelineDurRef.current;
      const vp = viewportRef.current;
      const w = lanesWidthRef.current;
      const localRatio = timeToViewportRatio(t, vp, dur);
      if (localRatio < -0.01 || localRatio > 1.01) {
        head.style.opacity = "0";
      } else {
        head.style.opacity = "1";
        head.style.transform = `translate3d(${(localRatio * w).toFixed(2)}px, 0, 0)`;
      }

      if (isPlaying && vp.zoom > WAVEFORM_MIN_ZOOM + 1e-4 && dur > 0) {
        const nextStart = computeAutoFollowViewStart(t / dur, vp);
        if (Math.abs(nextStart - vp.viewStart) > 1e-4) {
          onChangeViewport(clampViewport(vp.zoom, nextStart));
        }
      }
    };

    updatePlayhead();
    return playbackStore.subscribe(updatePlayhead);
  }, [playbackStore, viewport, timelineDurationSec, lanesWidth, isPlaying, onChangeViewport]);

  const timeToPct = useCallback(
    (sec: number) => timeToViewportRatio(sec, viewport, timelineDurationSec) * 100,
    [viewport, timelineDurationSec]
  );

  const clientXToMasterTime = useCallback((clientX: number): number => {
    const el = lanesRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const localRatio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return viewportRatioToTime(localRatio, viewportRef.current, timelineDurRef.current);
  }, []);

  const getSnapThresholdSec = useCallback(() => {
    const w = Math.max(1, lanesWidthRef.current);
    const vp = viewportRef.current;
    const visDur = (vp.viewEnd - vp.viewStart) * timelineDurRef.current;
    return (HANDLE_SNAP_PX / w) * visDur;
  }, []);

  const buildSnapTargets = useCallback(
    (exclude?: {
      audio?: boolean;
      titleCard?: boolean;
      endCard?: boolean;
      bgClipId?: string;
      cueId?: string;
    }): number[] => {
      const targets: number[] = [0, timelineDurRef.current, playbackStore.getTime()];
      if (!exclude?.audio && masterBounds.audioClipDurationSec > 0) {
        targets.push(masterBounds.audioStartSec, masterBounds.audioEndSec);
      }
      if (!exclude?.titleCard && titleCard.enabled && titleCardTiming.shouldRender) {
        targets.push(titleCardTiming.startSec, titleCardTiming.endSec);
      }
      if (!exclude?.endCard && endCard.enabled && endCardTiming.shouldRender) {
        targets.push(endCardTiming.startSec, endCardTiming.endSec);
      }
      for (const clip of bgClips) {
        if (clip.id === exclude?.bgClipId) continue;
        targets.push(clip.startSec, clip.endSec);
      }
      for (const cue of masterShiftedCues) {
        if (cue.id === exclude?.cueId) continue;
        if (cue.endSec < visStartSec - 2 || cue.startSec > visEndSec + 2) continue;
        targets.push(cue.startSec, cue.endSec);
      }
      return targets;
    },
    [
      playbackStore,
      masterBounds.audioClipDurationSec,
      masterBounds.audioStartSec,
      masterBounds.audioEndSec,
      titleCard.enabled,
      titleCardTiming.shouldRender,
      titleCardTiming.startSec,
      titleCardTiming.endSec,
      endCard.enabled,
      endCardTiming.shouldRender,
      endCardTiming.startSec,
      endCardTiming.endSec,
      bgClips,
      masterShiftedCues,
      visStartSec,
      visEndSec,
    ]
  );

  // Ruler / background scrubbing
  const handleScrubPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      onScrubStart?.();
      const t0 = clientXToMasterTime(e.clientX);
      onSeek(t0);

      const onMove = (ev: PointerEvent) => {
        onSeek(clientXToMasterTime(ev.clientX));
      };
      const onUp = (ev: PointerEvent) => {
        const finalSec = clientXToMasterTime(ev.clientX);
        onScrubEnd ? onScrubEnd(finalSec) : onSeek(finalSec);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [clientXToMasterTime, onScrubEnd, onScrubStart, onSeek]
  );

  // Wheel zoom (Ctrl/Alt+Wheel) & horizontal pan when zoomed
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      const el = lanesRef.current;
      if (!el) return;
      const vp = viewportRef.current;

      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const anchor = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const factor = e.deltaY < 0 ? 1.25 : 0.8;
        const nextZoom = Math.max(WAVEFORM_MIN_ZOOM, Math.min(WAVEFORM_MAX_ZOOM, vp.zoom * factor));
        onChangeViewport(zoomAroundAnchor(vp, nextZoom, anchor));
        return;
      }

      if (vp.zoom > WAVEFORM_MIN_ZOOM + 1e-4) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) > 0.5) {
          e.preventDefault();
          const span = vp.viewEnd - vp.viewStart;
          const shift = (delta / Math.max(200, lanesWidthRef.current)) * span * 0.7;
          onChangeViewport(clampViewport(vp.zoom, vp.viewStart + shift));
        }
      }
    },
    [onChangeViewport]
  );

  // Clear file drop highlight cleanly if drag ends outside the timeline
  useEffect(() => {
    if (fileDropTimeSec === null) return;
    const clearDrop = () => {
      dropDepthRef.current = 0;
      setFileDropTimeSec(null);
    };
    window.addEventListener("drop", clearDrop);
    window.addEventListener("dragend", clearDrop);
    return () => {
      window.removeEventListener("drop", clearDrop);
      window.removeEventListener("dragend", clearDrop);
    };
  }, [fileDropTimeSec]);

  const handleFileDragEnter = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!onDropBgImages || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      dropDepthRef.current += 1;
      setFileDropTimeSec(clientXToMasterTime(e.clientX));
    },
    [clientXToMasterTime, onDropBgImages]
  );

  const handleFileDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!onDropBgImages || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = trackLocks.background ? "none" : "copy";
      setFileDropTimeSec(clientXToMasterTime(e.clientX));
    },
    [clientXToMasterTime, onDropBgImages, trackLocks.background]
  );

  const handleFileDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
    if (dropDepthRef.current === 0) {
      setFileDropTimeSec(null);
    }
  }, []);

  const handleFileDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!onDropBgImages || !hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      const dropSec = clientXToMasterTime(e.clientX);
      dropDepthRef.current = 0;
      setFileDropTimeSec(null);

      if (trackLocks.background) {
        onDropError?.(
          "BG track is locked — unlock the BG track to drop images onto the timeline."
        );
        return;
      }

      const result = pickDroppedFiles(e.dataTransfer.files, "background");
      if (result.error) {
        onDropError?.(result.error);
      }
      if (result.accepted.length > 0) {
        onDropBgImages(result.accepted, dropSec);
      }
    },
    [clientXToMasterTime, onDropBgImages, onDropError, trackLocks.background]
  );

  // --- Track 1: Cards Drag / Trim (auto switches card -> "custom" window, undoable via transaction) ---
  const startCardDrag = useCallback(
    (
      which: "title" | "end",
      mode: "move" | "trim-start" | "trim-end",
      e: React.PointerEvent
    ) => {
      if (e.button !== 0 || trackLocks.cards) return;
      e.stopPropagation();
      e.preventDefault();

      const timing = which === "title" ? titleCardTiming : endCardTiming;
      const onChange = which === "title" ? onChangeTitleCard : onChangeEndCard;
      if (!onChange || !timing.shouldRender) return;

      const origStart = timing.startSec;
      const origEnd = timing.endSec;
      const origDur = Math.max(0.5, origEnd - origStart);
      const startX = e.clientX;
      const targets = buildSnapTargets(which === "title" ? { titleCard: true } : { endCard: true });
      const maxTime = timelineDurRef.current;

      onDragStart?.();

      const onMove = (ev: PointerEvent) => {
        const dxPx = ev.clientX - startX;
        const deltaSec = (dxPx / Math.max(1, lanesWidthRef.current)) * visDurationSec;
        const snapOn = isTimelineSnapActive(timelineSnapEnabled, ev.shiftKey);
        const thresh = snapOn ? getSnapThresholdSec() : 0;

        let nextStart = origStart;
        let nextEnd = origEnd;
        let snappedAt: number | null = null;

        if (mode === "move") {
          const rawStart = origStart + deltaSec;
          const res = snapRangeToTargets({
            desiredStartSec: rawStart,
            durationSec: origDur,
            minStartSec: 0,
            maxStartSec: Math.max(0, maxTime - origDur),
            targets,
            thresholdSec: thresh,
          });
          nextStart = round3(res.startSec);
          nextEnd = round3(nextStart + origDur);
          snappedAt = res.snappedTarget;
        } else if (mode === "trim-start") {
          const rawStart = Math.max(0, Math.min(origEnd - 0.5, origStart + deltaSec));
          const res = snapTimeToTargets(rawStart, targets, thresh);
          nextStart = round3(Math.max(0, Math.min(origEnd - 0.5, res.value)));
          snappedAt = res.snappedTarget;
        } else {
          const rawEnd = Math.max(origStart + 0.5, Math.min(maxTime, origEnd + deltaSec));
          const res = snapTimeToTargets(rawEnd, targets, thresh);
          nextEnd = round3(Math.max(origStart + 0.5, Math.min(maxTime, res.value)));
          snappedAt = res.snappedTarget;
        }

        setSnapGuideSec(snappedAt);
        setDragLabel(
          `${which === "title" ? "Title" : "End"} Card · ${formatTimestamp(nextStart)}–${formatTimestamp(nextEnd)}`
        );
        onChange({
          behavior: "custom",
          customStartSec: nextStart,
          customEndSec: nextEnd,
        });
      };

      const onUp = () => {
        setSnapGuideSec(null);
        setDragLabel(null);
        onDragEnd?.();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [
      buildSnapTargets,
      endCardTiming,
      getSnapThresholdSec,
      onChangeEndCard,
      onChangeTitleCard,
      onDragEnd,
      onDragStart,
      timelineSnapEnabled,
      titleCardTiming,
      trackLocks.cards,
      visDurationSec,
    ]
  );

  // --- Track 2: Lyrics Cue Drag / Trim ---
  const startCueDrag = useCallback(
    (cueId: string, mode: "move" | "trim-start" | "trim-end", e: React.PointerEvent) => {
      if (e.button !== 0 || !onChangeCues || trackLocks.lyrics) return;
      e.stopPropagation();
      e.preventDefault();

      const rawCue = cues.find((c) => c.id === cueId);
      const masterCue = masterShiftedCues.find((c) => c.id === cueId);
      if (!rawCue || !masterCue) return;

      const origRawStart = rawCue.startSec;
      const origRawEnd = rawCue.endSec;
      const origMasterStart = masterCue.startSec;
      const origMasterEnd = masterCue.endSec;
      const origDur = Math.max(0.15, origMasterEnd - origMasterStart);
      const origWords = rawCue.words ? rawCue.words.map((w) => ({ ...w })) : undefined;
      const startX = e.clientX;
      const targets = buildSnapTargets({ cueId });
      const baseCues = [...cues];

      onDragStart?.();

      const onMove = (ev: PointerEvent) => {
        const dxPx = ev.clientX - startX;
        const deltaSec = (dxPx / Math.max(1, lanesWidthRef.current)) * visDurationSec;
        const snapOn = isTimelineSnapActive(timelineSnapEnabled, ev.shiftKey);
        const thresh = snapOn ? getSnapThresholdSec() : 0;

        let nextRawStart = origRawStart;
        let nextRawEnd = origRawEnd;
        let snappedAt: number | null = null;

        if (mode === "move") {
          const desiredMasterStart = origMasterStart + deltaSec;
          const res = snapRangeToTargets({
            desiredStartSec: desiredMasterStart,
            durationSec: origDur,
            minStartSec: Math.max(0, origMasterStart - origRawStart),
            maxStartSec: Math.max(0, timelineDurRef.current - origDur),
            targets,
            thresholdSec: thresh,
          });
          const actualDelta = res.startSec - origMasterStart;
          nextRawStart = round3(Math.max(0, origRawStart + actualDelta));
          nextRawEnd = round3(nextRawStart + (origRawEnd - origRawStart));
          snappedAt = res.snappedTarget;
        } else if (mode === "trim-start") {
          const rawMaster = Math.max(0, Math.min(origMasterEnd - 0.15, origMasterStart + deltaSec));
          const res = snapTimeToTargets(rawMaster, targets, thresh);
          const actualDelta = res.value - origMasterStart;
          nextRawStart = round3(Math.max(0, Math.min(origRawEnd - 0.15, origRawStart + actualDelta)));
          snappedAt = res.snappedTarget;
        } else {
          const rawMaster = Math.max(
            origMasterStart + 0.15,
            Math.min(timelineDurRef.current, origMasterEnd + deltaSec)
          );
          const res = snapTimeToTargets(rawMaster, targets, thresh);
          const actualDelta = res.value - origMasterEnd;
          nextRawEnd = round3(Math.max(origRawStart + 0.15, origRawEnd + actualDelta));
          snappedAt = res.snappedTarget;
        }

        const shiftDelta = nextRawStart - origRawStart;
        const nextList = baseCues
          .map((c) => {
            if (c.id !== cueId) return c;
            const shiftedWords =
              mode === "move" && origWords
                ? origWords.map((w) => ({
                    ...w,
                    startSec: round3(Math.max(nextRawStart, w.startSec + shiftDelta)),
                    endSec: round3(Math.min(nextRawEnd, Math.max(nextRawStart + 0.02, w.endSec + shiftDelta))),
                  }))
                : c.words;
            return {
              ...c,
              startSec: nextRawStart,
              endSec: nextRawEnd,
              ...(shiftedWords ? { words: shiftedWords } : {}),
            };
          })
          .sort((a, b) => a.startSec - b.startSec);

        setSnapGuideSec(snappedAt);
        setDragLabel(
          `Lyric · ${formatTimestamp(origMasterStart + (nextRawStart - origRawStart))}–${formatTimestamp(
            origMasterEnd + (nextRawEnd - origRawEnd)
          )}`
        );
        onChangeCues(nextList);
      };

      const onUp = () => {
        setSnapGuideSec(null);
        setDragLabel(null);
        onDragEnd?.();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [
      buildSnapTargets,
      cues,
      getSnapThresholdSec,
      masterShiftedCues,
      onChangeCues,
      onDragEnd,
      onDragStart,
      timelineSnapEnabled,
      trackLocks.lyrics,
      visDurationSec,
    ]
  );

  // --- Track 3: BG Clip Drag (Reorder / Move) & Edge Trim (Rolling Seam Edit) ---
  const startBgClipDrag = useCallback(
    (clipId: string, mode: "move" | "trim-start" | "trim-end", e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      onSelectBgClip?.(clipId);
      if (!onChangeBgClips || trackLocks.background) return;
      const origIdx = bgClips.findIndex((c) => c.id === clipId);
      if (origIdx === -1) return;

      const origClip = bgClips[origIdx];
      const baseClips = bgClips.map((c) => ({ ...c }));
      const startX = e.clientX;
      const targets = buildSnapTargets({ bgClipId: clipId });
      const maxTime = timelineDurRef.current;

      let didMutate = false;

      const onMove = (ev: PointerEvent) => {
        const dxPx = ev.clientX - startX;
        if (!didMutate && Math.abs(dxPx) < 3) return;
        if (!didMutate) {
          didMutate = true;
          onDragStart?.();
        }

        const deltaSec = (dxPx / Math.max(1, lanesWidthRef.current)) * visDurationSec;
        const snapOn = isTimelineSnapActive(timelineSnapEnabled, ev.shiftKey);
        const thresh = snapOn ? getSnapThresholdSec() : 0;

        if (mode === "move") {
          if (baseClips.length > 1) {
            // Reorder when dragged across a sibling clip's midpoint (left half -> left, right half -> right)
            const cursorSec = clientXToMasterTime(ev.clientX);
            const targetIdx = computeBgClipReorderTargetIndex(baseClips, origIdx, cursorSec);
            if (targetIdx !== origIdx) {
              const reordered = reorderBackgroundClips(baseClips, origIdx, targetIdx);
              setSnapGuideSec(null);
              setDragLabel(`Reorder BG Clip → #${targetIdx + 1}`);
              onChangeBgClips(reordered);
              return;
            }
          }

          // Slide clip within available free space
          const dur = origClip.endSec - origClip.startSec;
          const prev = origIdx > 0 ? baseClips[origIdx - 1] : null;
          const next = origIdx < baseClips.length - 1 ? baseClips[origIdx + 1] : null;
          const minStart = prev ? prev.endSec : 0;
          const maxStart = Math.max(minStart, (next ? next.startSec : maxTime) - dur);
          const res = snapRangeToTargets({
            desiredStartSec: origClip.startSec + deltaSec,
            durationSec: dur,
            minStartSec: minStart,
            maxStartSec: maxStart,
            targets,
            thresholdSec: thresh,
          });
          const updated = moveResizeBackgroundClip(
            baseClips,
            clipId,
            res.startSec,
            res.startSec + dur,
            maxTime
          );
          setSnapGuideSec(res.snappedTarget);
          setDragLabel(
            `BG #${origIdx + 1} · ${formatTimestamp(res.startSec)}–${formatTimestamp(res.startSec + dur)}`
          );
          onChangeBgClips(updated);
          return;
        }

        if (mode === "trim-start") {
          const rawStart = Math.max(0, origClip.startSec + deltaSec);
          const res = snapTimeToTargets(rawStart, targets, thresh);
          const updated = moveResizeBackgroundClip(
            baseClips,
            clipId,
            res.value,
            origClip.endSec,
            maxTime,
            { rollNeighborEdge: "start" }
          );
          const nextClip = updated.find((c) => c.id === clipId);
          setSnapGuideSec(res.snappedTarget);
          if (nextClip) {
            setDragLabel(
              `BG #${origIdx + 1} In · ${formatTimestamp(nextClip.startSec)}`
            );
          }
          onChangeBgClips(updated);
          return;
        }

        const rawEnd = Math.max(origClip.startSec + MIN_BACKGROUND_CLIP_SEC, origClip.endSec + deltaSec);
        const res = snapTimeToTargets(rawEnd, targets, thresh);
        const updated = moveResizeBackgroundClip(
          baseClips,
          clipId,
          origClip.startSec,
          res.value,
          maxTime,
          { rollNeighborEdge: "end" }
        );
        const nextClip = updated.find((c) => c.id === clipId);
        setSnapGuideSec(res.snappedTarget);
        if (nextClip) {
          setDragLabel(`BG #${origIdx + 1} Out · ${formatTimestamp(nextClip.endSec)}`);
        }
        onChangeBgClips(updated);
      };

      const onUp = () => {
        setSnapGuideSec(null);
        setDragLabel(null);
        if (didMutate) onDragEnd?.();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [
      bgClips,
      buildSnapTargets,
      clientXToMasterTime,
      getSnapThresholdSec,
      onChangeBgClips,
      onDragEnd,
      onDragStart,
      onSelectBgClip,
      timelineSnapEnabled,
      trackLocks.background,
      visDurationSec,
    ]
  );

  const handleToggleSeamTransition = useCallback(
    (clipIdx: number, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!onChangeBgClips || trackLocks.background) return;
      const target = bgClips[clipIdx];
      if (!target) return;
      const nextTrans = target.transitionOut === "crossfade" ? "cut" : "crossfade";
      const nextClips = bgClips.map((c, i) =>
        i === clipIdx
          ? {
              ...c,
              transitionOut: nextTrans as "cut" | "crossfade",
              transitionOutMs:
                c.transitionOutMs > 0 ? c.transitionOutMs : DEFAULT_BACKGROUND_TRANSITION_MS,
            }
          : { ...c }
      );
      onChangeBgClips(nextClips);
    },
    [bgClips, onChangeBgClips, trackLocks.background]
  );

  // --- Track 4: Audio Clip Move / Trim Left (NLE in-place) / Trim Right / Fade Handles ---
  const startAudioDrag = useCallback(
    (
      mode: "move" | "trim-start" | "trim-end" | "fade-in" | "fade-out",
      e: React.PointerEvent
    ) => {
      if (e.button !== 0 || !audioAsset || fullAudioDurationSec <= 0 || trackLocks.audio) return;
      e.stopPropagation();
      e.preventDefault();

      const origAudioStart = masterBounds.audioStartSec;
      const origAudioEnd = masterBounds.audioEndSec;
      const origClipDur = masterBounds.audioClipDurationSec;
      const origTrimStart = masterBounds.trimRange.startSec;
      const origTrimEnd = masterBounds.trimRange.endSec;
      const startX = e.clientX;
      const targets = buildSnapTargets({ audio: true });
      const minClip = Math.min(MIN_EXPORT_CLIP_SEC, fullAudioDurationSec);

      onDragStart?.();

      const onMove = (ev: PointerEvent) => {
        const dxPx = ev.clientX - startX;
        const deltaSec = (dxPx / Math.max(1, lanesWidthRef.current)) * visDurationSec;
        const snapOn = isTimelineSnapActive(timelineSnapEnabled, ev.shiftKey);
        const thresh = snapOn ? getSnapThresholdSec() : 0;

        if (mode === "move" && onChangeExport) {
          const maxAudioStart = Math.max(60, fullAudioDurationSec);
          const res = snapRangeToTargets({
            desiredStartSec: Math.max(0, origAudioStart + deltaSec),
            durationSec: origClipDur,
            minStartSec: 0,
            maxStartSec: maxAudioStart,
            targets,
            thresholdSec: thresh,
          });
          const nextStart = round2(Math.max(0, res.startSec));
          setSnapGuideSec(res.snappedTarget);
          setDragLabel(
            `Audio Start · ${formatTimestamp(nextStart)} (Lyrics move synced)`
          );
          onChangeExport({
            audioStartSec: nextStart <= 0.01 ? undefined : nextStart,
          });
          return;
        }

        if (mode === "trim-start" && onChangeExport) {
          // True NLE head trim: left edge moves under cursor while waveform & lyrics stay anchored
          const minDelta = Math.max(-origAudioStart, -origTrimStart);
          const maxDelta = Math.max(0, origTrimEnd - origTrimStart - minClip);
          const rawNewAudioStart = origAudioStart + Math.max(minDelta, Math.min(maxDelta, deltaSec));
          const res = snapTimeToTargets(rawNewAudioStart, targets, thresh);
          const clampedNewAudioStart = Math.max(
            origAudioStart + minDelta,
            Math.min(origAudioStart + maxDelta, res.value)
          );
          const appliedDelta = clampedNewAudioStart - origAudioStart;
          const nextTrimStart = round2(Math.max(0, origTrimStart + appliedDelta));
          const nextAudioStart = round2(Math.max(0, clampedNewAudioStart));
          const trimPatch = normalizeTrimRangePatch(nextTrimStart, origTrimEnd, fullAudioDurationSec);

          setSnapGuideSec(res.snappedTarget);
          setDragLabel(
            `Trim In · ${formatTimestamp(nextTrimStart)} (Master ${formatTimestamp(nextAudioStart)})`
          );
          onChangeExport({
            ...trimPatch,
            audioStartSec: nextAudioStart <= 0.01 ? undefined : nextAudioStart,
          });
          return;
        }

        if (mode === "trim-end" && onChangeExport) {
          const minEnd = origAudioStart + minClip;
          const maxEnd = origAudioStart + (fullAudioDurationSec - origTrimStart);
          const rawEnd = Math.max(minEnd, Math.min(maxEnd, origAudioEnd + deltaSec));
          const res = snapTimeToTargets(rawEnd, targets, thresh);
          const clampedEnd = Math.max(minEnd, Math.min(maxEnd, res.value));
          const nextTrimEnd = round2(origTrimStart + (clampedEnd - origAudioStart));
          const trimPatch = normalizeTrimRangePatch(origTrimStart, nextTrimEnd, fullAudioDurationSec);

          setSnapGuideSec(res.snappedTarget);
          setDragLabel(
            `Trim Out · ${formatTimestamp(nextTrimEnd)} (Len ${formatTimestamp(nextTrimEnd - origTrimStart)})`
          );
          onChangeExport(trimPatch);
          return;
        }

        if ((mode === "fade-in" || mode === "fade-out") && onChangeFade) {
          const rawMaster = clientXToMasterTime(ev.clientX);
          const fadeRes = computeSnappedFadeDrag({
            side: mode === "fade-in" ? "in" : "out",
            rawTimeSec: rawMaster,
            trimStartSec: origAudioStart,
            trimEndSec: origAudioEnd,
            clipDurationSec: origClipDur,
            playheadSec: playbackStore.getTime(),
            snapThresholdSec: thresh,
            otherFadeSec: mode === "fade-in" ? resolvedFade.fadeOutSec : resolvedFade.fadeInSec,
          });
          setSnapGuideSec(fadeRes.snapped ? playbackStore.getTime() : null);
          setDragLabel(
            `${mode === "fade-in" ? "Fade In" : "Fade Out"} · ${
              fadeRes.effectiveSec > 0 ? `${fadeRes.effectiveSec.toFixed(1)}s` : "Off"
            }`
          );
          onChangeFade(fadeRes.patch);
        }
      };

      const onUp = () => {
        setSnapGuideSec(null);
        setDragLabel(null);
        onDragEnd?.();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [
      audioAsset,
      buildSnapTargets,
      clientXToMasterTime,
      fullAudioDurationSec,
      getSnapThresholdSec,
      masterBounds.audioClipDurationSec,
      masterBounds.audioEndSec,
      masterBounds.audioStartSec,
      masterBounds.trimRange.endSec,
      masterBounds.trimRange.startSec,
      onChangeExport,
      onChangeFade,
      onDragEnd,
      onDragStart,
      playbackStore,
      resolvedFade.fadeInSec,
      resolvedFade.fadeOutSec,
      timelineSnapEnabled,
      trackLocks.audio,
      visDurationSec,
    ]
  );

  // Ruler ticks
  const rulerTicks = useMemo(() => {
    const step = chooseRulerTickStep(visDurationSec, lanesWidth);
    const first = Math.ceil(visStartSec / step) * step;
    const ticks: number[] = [];
    for (let t = first; t <= visEndSec + 0.001; t += step) {
      ticks.push(round3(t));
    }
    if (visStartSec <= 0.001 && (ticks.length === 0 || ticks[0] > 0.01)) {
      ticks.unshift(0);
    }
    return ticks;
  }, [visStartSec, visEndSec, visDurationSec, lanesWidth]);

  // Culled visible cues for Lyrics track
  const visibleCues = useMemo(
    () =>
      masterShiftedCues.filter(
        (c) => c.endSec >= visStartSec - 0.5 && c.startSec <= visEndSec + 0.5
      ),
    [masterShiftedCues, visStartSec, visEndSec]
  );

  // Audio clip viewport positioning
  const audioLeftPct = timeToPct(masterBounds.audioStartSec);
  const audioRightPct = timeToPct(masterBounds.audioEndSec);
  const audioWidthPct = Math.max(0, audioRightPct - audioLeftPct);
  const audioTrimStartRatio =
    fullAudioDurationSec > 0 ? masterBounds.trimRange.startSec / fullAudioDurationSec : 0;
  const audioTrimEndRatio =
    fullAudioDurationSec > 0 ? masterBounds.trimRange.endSec / fullAudioDurationSec : 1;

  const fadeInPctOfClip =
    masterBounds.audioClipDurationSec > 0 && resolvedFade.fadeInSec > 0
      ? Math.min(100, (resolvedFade.fadeInSec / masterBounds.audioClipDurationSec) * 100)
      : 0;
  const fadeOutPctOfClip =
    masterBounds.audioClipDurationSec > 0 && resolvedFade.fadeOutSec > 0
      ? Math.min(100, (resolvedFade.fadeOutSec / masterBounds.audioClipDurationSec) * 100)
      : 0;

  // Minimap pan drag when zoomed
  const handlePanTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || viewport.zoom <= WAVEFORM_MIN_ZOOM + 1e-4) return;
      e.preventDefault();
      const trackEl = e.currentTarget;
      const rect = trackEl.getBoundingClientRect();
      const span = viewport.viewEnd - viewport.viewStart;
      const startClickRatio = (e.clientX - rect.left) / Math.max(1, rect.width);
      const isInsideThumb =
        startClickRatio >= viewport.viewStart && startClickRatio <= viewport.viewEnd;
      const grabOffset = isInsideThumb ? startClickRatio - viewport.viewStart : span / 2;

      const applyX = (clientX: number) => {
        const r = (clientX - rect.left) / Math.max(1, rect.width);
        onChangeViewport(clampViewport(viewportRef.current.zoom, r - grabOffset));
      };
      if (!isInsideThumb) applyX(e.clientX);

      const onMove = (ev: PointerEvent) => applyX(ev.clientX);
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [onChangeViewport, viewport.viewEnd, viewport.viewStart, viewport.zoom]
  );

  const isZoomed = viewport.zoom > WAVEFORM_MIN_ZOOM + 1e-4;

  const fileDropTarget = useMemo(() => {
    if (fileDropTimeSec === null) return null;
    return resolveBackgroundDropTarget(bgClips, fileDropTimeSec, timelineDurationSec);
  }, [bgClips, fileDropTimeSec, timelineDurationSec]);

  const renderTrackLockButton = (
    track: keyof TimelineTrackLocks,
    label: string,
    extraHint?: string
  ) => {
    const locked = trackLocks[track];
    if (!onToggleTrackLock) return null;
    return (
      <button
        type="button"
        onClick={() => onToggleTrackLock(track)}
        aria-pressed={locked}
        aria-label={locked ? `Unlock ${label} track` : `Lock ${label} track`}
        title={
          locked
            ? `${label} track locked on timeline${extraHint ? ` (${extraHint})` : ""} — click to unlock`
            : `Lock ${label} track on timeline`
        }
        className={`rounded p-0.5 transition ${
          locked
            ? "bg-[#FF6600]/20 text-[#FF6600] hover:bg-[#FF6600]/30"
            : "text-neutral-500 hover:bg-white/[0.08] hover:text-neutral-200"
        }`}
      >
        {locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
      </button>
    );
  };

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#151515] select-none"
      onWheel={handleWheel}
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {/* Floating drag telemetry badge */}
      {dragLabel && (
        <div className="pointer-events-none absolute top-1 left-1/2 z-40 -translate-x-1/2 rounded border border-[#FF6600]/75 bg-black/90 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-200 shadow-lg">
          {dragLabel}
        </div>
      )}

      {/* Main Grid: Fixed Track Header Rail (Left) + Zoomable Master Tracks Viewport (Right) */}
      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        <div className="flex min-h-full w-full">
          {/* Left Track Header Rail */}
          <div
            className="flex shrink-0 flex-col border-r border-white/[0.08] bg-[#1a1a1a] text-[10px]"
            style={{ width: `${HEADER_RAIL_WIDTH_PX}px` }}
          >
            {/* Ruler corner */}
            <div className="flex h-[20px] shrink-0 items-center justify-between border-b border-white/[0.08] px-2 font-mono text-[9px] uppercase tracking-wider text-neutral-500">
              <span>Master</span>
            </div>

            {/* Track 1 Header: Cards */}
            <div
              style={{ height: `${trackHeights.cards}px` }}
              className="relative flex shrink-0 items-center justify-between border-b border-white/[0.06] px-1.5 text-neutral-400"
            >
              <button
                type="button"
                onClick={() => onInspectLayer?.("titleCard")}
                className="flex min-w-0 items-center gap-1 hover:text-white"
                title="Title & End Cards track (click to inspect)"
              >
                <Film className="h-3 w-3 shrink-0 text-[#3771C8]" />
                <span className="truncate font-medium">Cards</span>
              </button>
              {renderTrackLockButton("cards", "Cards")}
              {renderTrackResizeHandle("cards", "Cards")}
            </div>

            {/* Track 2 Header: Lyrics */}
            <div
              style={{ height: `${trackHeights.lyrics}px` }}
              className="relative flex shrink-0 items-center justify-between border-b border-white/[0.06] px-1.5 text-neutral-400"
            >
              <button
                type="button"
                onClick={() => onInspectLayer?.("lyrics")}
                className="flex min-w-0 items-center gap-1 hover:text-white"
                title="Lyrics cue blocks (click to inspect style)"
              >
                <ListMusic className="h-3 w-3 shrink-0 text-[#FF6600]" />
                <span className="truncate font-medium">Lyrics</span>
              </button>
              <div className="flex shrink-0 items-center gap-0.5">
                {cues.length > 0 && (
                  <span className="font-mono text-[9px] text-neutral-500">{cues.length}</span>
                )}
                {renderTrackLockButton("lyrics", "Lyrics", "Gemini & Cue Editor edits still update")}
              </div>
              {renderTrackResizeHandle("lyrics", "Lyrics")}
            </div>

            {/* Track 3 Header: BG (flex-1 absorbs bottom-dock stretch; resizable) */}
            <div
              style={{ minHeight: `${trackHeights.background}px` }}
              className="relative flex flex-1 items-center justify-between border-b border-white/[0.06] px-1.5 text-neutral-400"
            >
              <button
                type="button"
                onClick={() => onInspectLayer?.("background")}
                className="flex min-w-0 items-center gap-1 hover:text-white"
                title="Multi-Background track (click to inspect)"
              >
                <Layers className="h-3 w-3 shrink-0 text-sky-400" />
                <span className="truncate font-medium">BG</span>
              </button>
              <div className="flex shrink-0 items-center gap-0.5">
                {onSplitBgAtPlayhead && (
                  <button
                    type="button"
                    disabled={!canSplitAtPlayhead || trackLocks.background}
                    onClick={onSplitBgAtPlayhead}
                    className="rounded p-0.5 text-neutral-400 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
                    title={
                      trackLocks.background
                        ? "Unlock BG track to split"
                        : canSplitAtPlayhead
                          ? "Split background clip at playhead"
                          : "Move playhead inside a background clip (not at 0:00 or edge) to split"
                    }
                    aria-label="Split background clip at playhead"
                  >
                    <Scissors className="h-3 w-3" />
                  </button>
                )}
                {renderTrackLockButton("background", "BG")}
              </div>
              {renderTrackResizeHandle("background", "BG")}
            </div>

            {/* Track 4 Header: Audio (matches Lyrics default height; resizable) */}
            <div
              style={{ height: `${trackHeights.audio}px` }}
              className="relative flex shrink-0 items-center justify-between px-1.5 text-neutral-400"
            >
              <div
                className="flex min-w-0 items-center gap-1"
                title="Audio track (drag body to move, edges to trim)"
              >
                <Music className="h-3 w-3 shrink-0 text-[#00AA00]" />
                <span className="truncate font-medium">Audio</span>
              </div>
              {renderTrackLockButton("audio", "Audio")}
              {renderTrackResizeHandle("audio", "Audio")}
            </div>
          </div>

          {/* Right Zoomable Tracks Viewport */}
          <div
            ref={lanesRef}
            className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#141414]"
          >
            {/* Master Time Ruler */}
            <div
              onPointerDown={handleScrubPointerDown}
              className="relative h-[20px] shrink-0 cursor-ew-resize border-b border-white/[0.08] bg-[#191919]"
              title="Click or drag ruler to scrub Master Time (including silent intro/outro)"
            >
              {rulerTicks.map((sec) => {
                const pct = timeToPct(sec);
                if (pct < -2 || pct > 102) return null;
                return (
                  <div
                    key={sec}
                    className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-end"
                    style={{ left: `${pct}%` }}
                  >
                    <span className="pl-1 font-mono text-[9px] leading-none text-neutral-500">
                      {formatRulerLabel(sec)}
                    </span>
                    <div className="mt-0.5 h-1.5 w-px bg-white/[0.18]" />
                  </div>
                );
              })}
            </div>

            {/* Track 1: Cards (Title + End) */}
            <div
              onPointerDown={handleScrubPointerDown}
              style={{ height: `${trackHeights.cards}px` }}
              className="relative shrink-0 border-b border-white/[0.06] bg-[#161616]"
            >
            {titleCard.enabled && titleCardTiming.shouldRender && (() => {
              const left = timeToPct(titleCardTiming.startSec);
              const right = timeToPct(titleCardTiming.endSec);
              const width = Math.max(0.5, right - left);
              if (right < 0 || left > 100) return null;
              return (
                <div
                  onPointerDown={(e) => startCardDrag("title", "move", e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onInspectLayer?.("titleCard");
                  }}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  className={`group absolute top-[3px] bottom-[3px] flex items-center overflow-hidden rounded border border-[#5a94eb]/80 bg-[#3771C8]/45 px-1.5 text-[10px] font-medium text-blue-100 ${
                    trackLocks.cards ? "cursor-default opacity-85" : "cursor-grab active:cursor-grabbing"
                  }`}
                  title={
                    trackLocks.cards
                      ? `Title Card (${formatTimestamp(titleCardTiming.startSec)}–${formatTimestamp(
                          titleCardTiming.endSec
                        )}) • Cards track locked (double-click to inspect)`
                      : `Title Card (${formatTimestamp(titleCardTiming.startSec)}–${formatTimestamp(
                          titleCardTiming.endSec
                        )}) • Drag to move, edges to trim, double-click to inspect`
                  }
                >
                  {!trackLocks.cards && (
                    <div
                      onPointerDown={(e) => startCardDrag("title", "trim-start", e)}
                      className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize hover:bg-white/40"
                    />
                  )}
                  <span className="truncate">
                    Title{titleCard.behavior === "custom" ? " ★" : ""}
                  </span>
                  {!trackLocks.cards && (
                    <div
                      onPointerDown={(e) => startCardDrag("title", "trim-end", e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40"
                    />
                  )}
                </div>
              );
            })()}

            {endCard.enabled && endCardTiming.shouldRender && (() => {
              const left = timeToPct(endCardTiming.startSec);
              const right = timeToPct(endCardTiming.endSec);
              const width = Math.max(0.5, right - left);
              if (right < 0 || left > 100) return null;
              return (
                <div
                  onPointerDown={(e) => startCardDrag("end", "move", e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onInspectLayer?.("endCard");
                  }}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  className={`group absolute top-[3px] bottom-[3px] flex items-center overflow-hidden rounded border border-[#34d058]/80 bg-[#00AA00]/40 px-1.5 text-[10px] font-medium text-emerald-100 ${
                    trackLocks.cards ? "cursor-default opacity-85" : "cursor-grab active:cursor-grabbing"
                  }`}
                  title={
                    trackLocks.cards
                      ? `End Card (${formatTimestamp(endCardTiming.startSec)}–${formatTimestamp(
                          endCardTiming.endSec
                        )}) • Cards track locked (double-click to inspect)`
                      : `End Card (${formatTimestamp(endCardTiming.startSec)}–${formatTimestamp(
                          endCardTiming.endSec
                        )}) • Drag to move, edges to trim, double-click to inspect`
                  }
                >
                  {!trackLocks.cards && (
                    <div
                      onPointerDown={(e) => startCardDrag("end", "trim-start", e)}
                      className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize hover:bg-white/40"
                    />
                  )}
                  <span className="truncate">
                    End{endCard.behavior === "custom" ? " ★" : ""}
                  </span>
                  {!trackLocks.cards && (
                    <div
                      onPointerDown={(e) => startCardDrag("end", "trim-end", e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40"
                    />
                  )}
                </div>
              );
            })()}

            {!titleCard.enabled && !endCard.enabled && (
              <div className="pointer-events-none flex h-full items-center px-2 text-[9px] text-neutral-600">
                Enable Title or End Card in Style to place clips here
              </div>
            )}
            {renderTrackResizeHandle("cards", "Cards")}
          </div>

          {/* Track 2: Lyrics Cue Blocks */}
          <div
            onPointerDown={handleScrubPointerDown}
            style={{ height: `${trackHeights.lyrics}px` }}
            className={`relative shrink-0 border-b border-white/[0.06] bg-[#151515] ${
              !lyricsVisible ? "opacity-45" : ""
            }`}
          >
            {visibleCues.map((cue) => {
              const left = timeToPct(cue.startSec);
              const right = timeToPct(cue.endSec);
              const width = Math.max(0.35, right - left);
              const isAct = cue.id === activeCueId;
              const estPx = (width / 100) * lanesWidth;

              return (
                <div
                  key={cue.id}
                  onPointerDown={(e) => startCueDrag(cue.id, "move", e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSeek(cue.startSec);
                    onOpenLyricsTab?.();
                  }}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  className={`absolute top-[3px] bottom-[3px] flex items-center overflow-hidden rounded border px-1 text-[9px] transition-colors ${
                    trackLocks.lyrics ? "cursor-default" : "cursor-grab active:cursor-grabbing"
                  } ${
                    isAct
                      ? "z-[2] border-[#FF6600] bg-[#FF6600]/35 text-amber-100"
                      : "border-white/[0.14] bg-[#2a2c36] text-neutral-300 hover:border-[#FF6600]/70 hover:text-white"
                  }`}
                  title={
                    trackLocks.lyrics
                      ? `${cue.text} (${formatTimestamp(cue.startSec)}–${formatTimestamp(
                          cue.endSec
                        )}) • Lyrics track locked on timeline (unlock to drag, double-click to edit)`
                      : `${cue.text} (${formatTimestamp(cue.startSec)}–${formatTimestamp(
                          cue.endSec
                        )}) • Drag to retime, edges to trim`
                  }
                >
                  {!trackLocks.lyrics && estPx >= 14 && (
                    <div
                      onPointerDown={(e) => startCueDrag(cue.id, "trim-start", e)}
                      className="absolute top-0 bottom-0 left-0 w-1.5 cursor-ew-resize hover:bg-[#FF6600]/60"
                    />
                  )}
                  {estPx >= 26 && (
                    <span className="pointer-events-none truncate">{cue.text.replace(/\n/g, " ")}</span>
                  )}
                  {!trackLocks.lyrics && estPx >= 14 && (
                    <div
                      onPointerDown={(e) => startCueDrag(cue.id, "trim-end", e)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-[#FF6600]/60"
                    />
                  )}
                </div>
              );
            })}
            {masterShiftedCues.length === 0 && (
              <div className="pointer-events-none flex h-full items-center px-2 text-[9px] text-neutral-600">
                No lyric cues timed yet
              </div>
            )}
            {renderTrackResizeHandle("lyrics", "Lyrics")}
          </div>

          {/* Track 3: Multi-Background Clips (flex-1 absorbs bottom-dock stretch) */}
          <div
            ref={bgLaneRef}
            onPointerDown={handleScrubPointerDown}
            style={{ minHeight: `${trackHeights.background}px` }}
            className={`relative flex-1 border-b border-white/[0.06] bg-[#131313] transition-colors ${
              fileDropTimeSec !== null
                ? trackLocks.background
                  ? "bg-red-950/35 ring-1 ring-inset ring-red-500/80"
                  : "bg-[#3771C8]/20 ring-1 ring-inset ring-[#3771C8]"
                : ""
            }`}
          >
            {bgClips.map((clip, idx) => {
              const left = timeToPct(clip.startSec);
              const right = timeToPct(clip.endSec);
              const width = Math.max(0.6, right - left);
              if (right < 0 || left > 100) return null;

              const isSelected = selectedBgClipId === clip.id;
              const thumbUrl =
                clip.mode === "image" && clip.imageVisible && clip.imageAssetId
                  ? bgThumbnails?.[clip.imageAssetId]
                  : undefined;
              const clipAsset =
                clip.imageAssetId
                  ? bgAssets?.[clip.imageAssetId] ??
                    (bgAsset?.id === clip.imageAssetId ? bgAsset : undefined)
                  : undefined;
              const label =
                clip.mode === "image" && clipAsset
                  ? clipAsset.originalName
                  : clip.color.toUpperCase();

              const nextClip = bgClips[idx + 1];
              const isContiguousWithNext = Boolean(
                nextClip && Math.abs(nextClip.startSec - clip.endSec) <= 0.06
              );
              const crossfadeSec = computeClipCrossfadeSec(clip, nextClip);

              return (
                <div key={clip.id}>
                  <div
                    onPointerDown={(e) => startBgClipDrag(clip.id, "move", e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelectBgClip?.(clip.id);
                      onInspectLayer?.("background");
                    }}
                    style={{
                      left: `${left}%`,
                      width: `${width}%`,
                      backgroundColor: clip.color || "#000000",
                      ...(thumbUrl
                        ? {
                            backgroundImage: `url(${thumbUrl})`,
                            backgroundSize: "auto 100%",
                            backgroundRepeat: "repeat-x",
                            backgroundPosition: "left center",
                          }
                        : {}),
                    }}
                    className={`absolute top-[3px] bottom-[3px] flex items-end overflow-hidden rounded border ${
                      trackLocks.background
                        ? "cursor-default"
                        : "cursor-grab active:cursor-grabbing"
                    } ${
                      isSelected
                        ? "z-[3] border-[#FF6600] ring-1 ring-[#FF6600]/80"
                        : "z-[1] border-white/[0.22] hover:border-sky-400/80"
                    }`}
                    title={
                      trackLocks.background
                        ? `BG Clip #${idx + 1}: ${label} (${formatTimestamp(
                            clip.startSec
                          )}–${formatTimestamp(clip.endSec)}) • BG track locked (click to select, double-click to inspect)`
                        : `BG Clip #${idx + 1}: ${label} (${formatTimestamp(
                            clip.startSec
                          )}–${formatTimestamp(clip.endSec)}) • Click to edit, drag edges to resize, drag body to reorder`
                    }
                  >
                    {!trackLocks.background && (
                      <div
                        onPointerDown={(e) => startBgClipDrag(clip.id, "trim-start", e)}
                        className="absolute top-0 bottom-0 left-0 z-10 w-2 cursor-ew-resize hover:bg-[#FF6600]/60"
                      />
                    )}
                    <div className="pointer-events-none flex w-full items-center gap-1 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1.5 py-0.5 text-[9px] text-neutral-100">
                      {clip.mode === "image" && clipAsset && (
                        <ImageIcon className="h-2.5 w-2.5 shrink-0 text-sky-300" />
                      )}
                      <span className="truncate font-medium">
                        {bgClips.length > 1 ? `#${idx + 1} ` : ""}
                        {label}
                      </span>
                    </div>
                    {!trackLocks.background && (
                      <div
                        onPointerDown={(e) => startBgClipDrag(clip.id, "trim-end", e)}
                        className="absolute top-0 right-0 bottom-0 z-10 w-2 cursor-ew-resize hover:bg-[#FF6600]/60"
                      />
                    )}
                  </div>

                  {/* Interactive Cut / Crossfade Seam Pill between contiguous clips */}
                  {isContiguousWithNext && right > 0 && right < 100 && (
                    <button
                      type="button"
                      disabled={trackLocks.background}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => handleToggleSeamTransition(idx, e)}
                      style={{ left: `${right}%` }}
                      className={`absolute top-1/2 z-[6] flex h-4 -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-full border px-1 font-mono text-[8px] shadow transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        crossfadeSec > 0
                          ? "border-[#FF6600] bg-[#FF6600] font-bold text-black"
                          : "border-white/30 bg-[#222]/95 text-neutral-300 hover:border-[#FF6600] hover:text-white"
                      }`}
                      title={
                        trackLocks.background
                          ? "BG track locked"
                          : crossfadeSec > 0
                            ? `Crossfade ${(crossfadeSec * 1000).toFixed(0)}ms (click to switch to Cut)`
                            : "Hard Cut (click to enable 500ms Crossfade)"
                      }
                    >
                      <Blend className="h-2.5 w-2.5" />
                      {crossfadeSec > 0 && <span>{(crossfadeSec * 1000).toFixed(0)}</span>}
                    </button>
                  )}
                </div>
              );
            })}

            {/* Live Image Drop Target Indicator on BG Track */}
            {fileDropTimeSec !== null && fileDropTarget && (() => {
              const indicatorPct = Math.max(
                0,
                Math.min(100, timeToPct(fileDropTarget.indicatorTimeSec))
              );
              const barTranslateX =
                indicatorPct <= 0.5 ? "0%" : indicatorPct >= 99.5 ? "-100%" : "-50%";

              const halfHighlight =
                !trackLocks.background &&
                (fileDropTarget.kind === "insert-before" ||
                  fileDropTarget.kind === "insert-after")
                  ? (() => {
                      const left = Math.max(0, timeToPct(fileDropTarget.highlightStartSec));
                      const right = Math.min(100, timeToPct(fileDropTarget.highlightEndSec));
                      const width = Math.max(0, right - left);
                      return width > 0 ? { left, width } : null;
                    })()
                  : null;

              const badgeText = trackLocks.background
                ? "BG track is locked — unlock to drop images"
                : fileDropTarget.kind === "replace-blank"
                  ? "Drop image(s) to set background"
                  : fileDropTarget.kind === "insert-before"
                    ? `Insert left of #${fileDropTarget.clipIndex + 1}`
                    : fileDropTarget.kind === "insert-after"
                      ? `Insert right of #${fileDropTarget.clipIndex + 1}`
                      : `Drop image(s) to insert at ${formatTimestamp(fileDropTarget.indicatorTimeSec)}`;

              return (
                <>
                  {halfHighlight && (
                    <div
                      aria-hidden="true"
                      style={{
                        left: `${halfHighlight.left}%`,
                        width: `${halfHighlight.width}%`,
                      }}
                      className="pointer-events-none absolute top-[3px] bottom-[3px] z-[18] rounded border border-[#5a94eb]/80 bg-[#3771C8]/25"
                    />
                  )}
                  {(trackLocks.background || fileDropTarget.kind !== "replace-blank") && (
                    <div
                      aria-hidden="true"
                      style={{
                        left: `${indicatorPct}%`,
                        transform: `translateX(${barTranslateX})`,
                      }}
                      className={`pointer-events-none absolute top-0 bottom-0 z-20 ${
                        trackLocks.background
                          ? "w-0.5 bg-red-400"
                          : "w-[3px] bg-[#5a94eb] shadow-[0_0_8px_#3771C8]"
                      }`}
                    />
                  )}
                  <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold shadow-lg ${
                        trackLocks.background
                          ? "border-red-500/70 bg-black/90 text-red-200"
                          : "border-[#3771C8]/80 bg-black/90 text-sky-200"
                      }`}
                    >
                      {badgeText}
                    </span>
                  </div>
                </>
              );
            })()}
            {renderTrackResizeHandle("background", "BG")}
          </div>

          {/* Track 4: Audio Clip (Movable + Edge-Trimmable + Waveform + Fades; matches Lyrics height by default) */}
          <div
            onPointerDown={handleScrubPointerDown}
            style={{ height: `${trackHeights.audio}px` }}
            className="relative shrink-0 bg-[#121212]"
          >
            {/* Subtle silent intro/outro dead-air shading */}
            {audioAsset && masterBounds.audioStartSec > 0.02 && (
              <div
                style={{ left: `${timeToPct(0)}%`, width: `${Math.max(0, audioLeftPct - timeToPct(0))}%` }}
                className="pointer-events-none absolute top-[3px] bottom-[3px] flex items-center justify-center overflow-hidden rounded-l border border-dashed border-[#3771C8]/35 bg-[#3771C8]/[0.06] text-[9px] text-blue-300/60"
              >
                <span className="truncate px-1">Intro +{masterBounds.audioStartSec.toFixed(1)}s</span>
              </div>
            )}

            {audioAsset && masterBounds.audioClipDurationSec > 0 ? (
              <div
                onPointerDown={(e) => startAudioDrag("move", e)}
                style={{
                  left: `${audioLeftPct}%`,
                  width: `${Math.max(0.8, audioWidthPct)}%`,
                }}
                className={`group absolute top-[3px] bottom-[3px] flex overflow-hidden rounded border border-[#3771C8]/75 bg-[#1b2433] shadow-inner ${
                  trackLocks.audio ? "cursor-default" : "cursor-grab active:cursor-grabbing"
                }`}
                title={
                  trackLocks.audio
                    ? `Audio: ${audioAsset.originalName} • Audio track locked on timeline`
                    : `Audio: ${audioAsset.originalName} • Drag body to move timing (carries synced lyrics), drag edges to trim, drag top corners for Fade In/Out`
                }
              >
                {/* Trimmed waveform slice rendered inside movable Audio clip */}
                <div className="pointer-events-none absolute inset-0">
                  <WaveformCanvas
                    peaks={waveformPeaks}
                    isLoading={isWaveformLoading}
                    variant="trim"
                    viewStartRatio={audioTrimStartRatio}
                    viewEndRatio={audioTrimEndRatio}
                    trimStartRatio={audioTrimStartRatio}
                    trimEndRatio={audioTrimEndRatio}
                    isTrimmed={masterBounds.trimRange.isTrimmed}
                  />
                </div>

                {/* Fade In Curve Visual */}
                {fadeInPctOfClip > 0 && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    style={{ width: `${fadeInPctOfClip}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 left-0 h-full"
                  >
                    <polygon points="0,0 100,0 0,100" fill="rgba(0,0,0,0.48)" />
                    <line
                      x1="0"
                      y1="100"
                      x2="100"
                      y2="0"
                      stroke="#FF6600"
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                )}

                {/* Fade Out Curve Visual */}
                {fadeOutPctOfClip > 0 && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    style={{ width: `${fadeOutPctOfClip}%` }}
                    className="pointer-events-none absolute top-0 right-0 bottom-0 h-full"
                  >
                    <polygon points="0,0 100,0 100,100" fill="rgba(0,0,0,0.48)" />
                    <line
                      x1="0"
                      y1="0"
                      x2="100"
                      y2="100"
                      stroke="#FF6600"
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                )}

                {/* Clip Header Pill */}
                <div
                  className={`pointer-events-none relative z-[2] flex h-full w-full justify-between px-1.5 text-[9px] ${
                    trackHeights.audio >= 42 ? "items-start pt-0.5" : "items-center"
                  }`}
                >
                  <span className="max-w-[70%] truncate rounded bg-black/55 px-1 py-px font-medium text-neutral-200">
                    {audioAsset.originalName}
                  </span>
                  {masterBounds.audioStartSec > 0.01 && (
                    <span className="rounded bg-[#FF6600]/80 px-1 py-px font-mono text-[8px] font-bold text-black">
                      +{masterBounds.audioStartSec.toFixed(1)}s
                    </span>
                  )}
                </div>

                {/* Left Edge Trim Handle */}
                {!trackLocks.audio && (
                  <div
                    onPointerDown={(e) => startAudioDrag("trim-start", e)}
                    className="absolute top-0 bottom-0 left-0 z-10 w-2 cursor-ew-resize bg-[#FF6600]/0 transition hover:bg-[#FF6600]/75"
                    title="Drag to trim Audio In point"
                  />
                )}

                {/* Right Edge Trim Handle */}
                {!trackLocks.audio && (
                  <div
                    onPointerDown={(e) => startAudioDrag("trim-end", e)}
                    className="absolute top-0 right-0 bottom-0 z-10 w-2 cursor-ew-resize bg-[#FF6600]/0 transition hover:bg-[#FF6600]/75"
                    title="Drag to trim Audio Out point"
                  />
                )}

                {/* Top-Left Fade In Corner Handle */}
                {!trackLocks.audio && (
                  <div
                    onPointerDown={(e) => startAudioDrag("fade-in", e)}
                    style={{ left: `${fadeInPctOfClip}%` }}
                    className={`absolute top-0.5 z-20 -translate-x-1/2 cursor-ew-resize rounded-full border border-black bg-[#FF6600] opacity-75 shadow transition hover:scale-125 hover:opacity-100 ${
                      trackHeights.audio >= 40 ? "h-2.5 w-2.5" : "h-2 w-2"
                    }`}
                    title="Drag horizontally to set Fade In duration"
                  />
                )}

                {/* Top-Right Fade Out Corner Handle */}
                {!trackLocks.audio && (
                  <div
                    onPointerDown={(e) => startAudioDrag("fade-out", e)}
                    style={{ right: `${fadeOutPctOfClip}%` }}
                    className={`absolute top-0.5 z-20 translate-x-1/2 cursor-ew-resize rounded-full border border-black bg-[#FF6600] opacity-75 shadow transition hover:scale-125 hover:opacity-100 ${
                      trackHeights.audio >= 40 ? "h-2.5 w-2.5" : "h-2 w-2"
                    }`}
                    title="Drag horizontally to set Fade Out duration"
                  />
                )}
              </div>
            ) : (
              <div className="pointer-events-none flex h-full items-center px-2 text-[9px] text-neutral-500">
                Upload an audio track on the left to populate the waveform timeline
              </div>
            )}
            {renderTrackResizeHandle("audio", "Audio")}
          </div>

          {/* Magnetic Snap Guide Line */}
          {snapGuideSec !== null && (
            <div
              aria-hidden="true"
              style={{ left: `${timeToPct(snapGuideSec)}%` }}
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-px border-l border-dashed border-[#FF6600] shadow-[0_0_6px_#FF6600]"
            />
          )}

          {/* Single Full-Height Imperative Playhead (translate3d at 60fps, 0 React re-renders) */}
          <div
            ref={playheadRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 z-30 will-change-transform"
            style={{ transform: "translate3d(0px, 0, 0)" }}
          >
            <div className="-ml-[5px] h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-[#FF6600]" />
            <div className="h-full w-[1.5px] -translate-x-[0.5px] bg-[#FF6600] shadow-[0_0_6px_rgba(255,102,0,0.75)]" />
          </div>
        </div>
        </div>
      </div>

      {/* Compact Pan Scrollbar (only visible when timeline is zoomed in > 1x) */}
      {isZoomed && (
        <div className="flex h-2.5 shrink-0 border-t border-white/[0.06] bg-[#161616]">
          <div
            className="shrink-0 border-r border-white/[0.08] bg-[#1a1a1a]"
            style={{ width: `${HEADER_RAIL_WIDTH_PX}px` }}
          />
          <div
            onPointerDown={handlePanTrackPointerDown}
            className="relative flex-1 cursor-pointer bg-[#131313]"
            title="Drag to pan zoomed timeline"
          >
            <div
              style={{
                left: `${viewport.viewStart * 100}%`,
                width: `${Math.max(4, visibleSpan * 100)}%`,
              }}
              className="absolute top-[2px] bottom-[2px] rounded-full bg-[#3771C8]/75 hover:bg-[#3771C8]"
            />
          </div>
        </div>
      )}
    </div>
  );
});
