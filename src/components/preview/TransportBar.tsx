import { memo, useCallback, useEffect, useState } from "react";
import type {
  BackgroundClip,
  EndCardConfig,
  ExportConfig,
  ExportFadeMode,
  LyricCue,
  MediaAsset,
  TitleCardConfig,
} from "../../shared/types";
import {
  resolveExportFadeConfig,
  type MasterTimelineBounds,
} from "../../shared/exportTiming";
import type { ResolvedEndCardTiming, ResolvedTitleCardTiming } from "../../shared/titleCard";
import {
  WAVEFORM_MIN_ZOOM,
  clampViewport,
  stepZoomLevel,
  zoomAroundAnchor,
  type FadeConfigPatch,
  type WaveformViewport,
} from "../../shared/waveform";
import type { PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import type { TimelineTrackLocks } from "../../hooks/useProjectDraft";
import {
  TIMELINE_COLLAPSED_HEIGHT,
  useTimelineHeight,
} from "../../hooks/useTimelineHeight";
import { NleTimeline } from "../timeline/NleTimeline";
import { TimelineToolbar } from "../timeline/TimelineToolbar";
import type { StyleSubTab } from "../StylePanel";

interface TransportBarProps {
  audioAsset: MediaAsset | null;
  waveformPeaks: readonly number[] | null;
  isWaveformLoading: boolean;
  cues: readonly LyricCue[];
  shiftedCues: LyricCue[];
  lyricsVisible: boolean;
  playbackStore: PlaybackTimeStore;
  duration: number;
  masterBounds: MasterTimelineBounds;
  isPlaying: boolean;
  isLoopEnabled?: boolean;
  volume: number;
  isMuted: boolean;
  offsetMs: number;
  trimFadeEdges?: boolean;
  fadeInEnabled?: boolean;
  fadeInSec?: number;
  fadeOutEnabled?: boolean;
  fadeOutSec?: number;
  fadeMode?: ExportFadeMode;
  timelineSnapEnabled?: boolean;
  trackLocks?: TimelineTrackLocks;
  bgClips: readonly BackgroundClip[];
  bgAssets?: Readonly<Record<string, MediaAsset>>;
  bgAsset: MediaAsset | null;
  bgThumbnails?: Readonly<Record<string, string>>;
  selectedBgClipId: string | null;
  titleCard: TitleCardConfig;
  titleCardTiming: ResolvedTitleCardTiming;
  endCard: EndCardConfig;
  endCardTiming: ResolvedEndCardTiming;
  onTogglePlay: () => void;
  onToggleLoop?: () => void;
  onRestart: () => void;
  onSeek: (sec: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: (sec: number) => void;
  onChangeExport?: (patch: Partial<ExportConfig>) => void;
  onChangeFade?: (patch: FadeConfigPatch) => void;
  onChangeCues?: (nextCues: LyricCue[]) => void;
  onChangeBgClips?: (nextClips: BackgroundClip[]) => void;
  onSelectBgClip?: (clipId: string) => void;
  onQuickAddBgImage?: (file: File) => void;
  onQuickAddBgColor?: () => void;
  onSplitBgAtPlayhead?: () => void;
  onDropBgImages?: (files: File[], dropTimeSec: number) => void;
  onDropError?: (message: string) => void;
  onToggleTrackLock?: (track: keyof TimelineTrackLocks) => void;
  onChangeTitleCard?: (patch: Partial<TitleCardConfig>) => void;
  onChangeEndCard?: (patch: Partial<EndCardConfig>) => void;
  onToggleTimelineSnap?: () => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeOffset: (offsetMs: number) => void;
  onInspectLayer?: (layer: StyleSubTab) => void;
  onOpenLyricsTab?: () => void;
}

export const TransportBar = memo(function TransportBar({
  audioAsset,
  waveformPeaks,
  isWaveformLoading,
  cues,
  shiftedCues,
  lyricsVisible,
  playbackStore,
  duration,
  masterBounds,
  isPlaying,
  isLoopEnabled = false,
  volume,
  isMuted,
  offsetMs,
  trimFadeEdges,
  fadeInEnabled,
  fadeInSec,
  fadeOutEnabled,
  fadeOutSec,
  fadeMode,
  timelineSnapEnabled = true,
  trackLocks,
  bgClips,
  bgAssets,
  bgAsset,
  bgThumbnails,
  selectedBgClipId,
  titleCard,
  titleCardTiming,
  endCard,
  endCardTiming,
  onTogglePlay,
  onToggleLoop,
  onRestart,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onChangeExport,
  onChangeFade,
  onChangeCues,
  onChangeBgClips,
  onSelectBgClip,
  onQuickAddBgImage,
  onQuickAddBgColor,
  onSplitBgAtPlayhead,
  onDropBgImages,
  onDropError,
  onToggleTrackLock,
  onChangeTitleCard,
  onChangeEndCard,
  onToggleTimelineSnap,
  onDragStart,
  onDragEnd,
  onChangeVolume,
  onToggleMute,
  onChangeOffset,
  onInspectLayer,
  onOpenLyricsTab,
}: TransportBarProps) {
  const dock = useTimelineHeight();
  const [viewport, setViewport] = useState<WaveformViewport>(() =>
    clampViewport(WAVEFORM_MIN_ZOOM, 0)
  );

  // Reset timeline zoom cleanly when audio changes
  useEffect(() => {
    setViewport(clampViewport(WAVEFORM_MIN_ZOOM, 0));
  }, [audioAsset?.id]);

  const resolvedFade = resolveExportFadeConfig({
    exportConfig: {
      trimFadeEdges,
      fadeInEnabled,
      fadeInSec,
      fadeOutEnabled,
      fadeOutSec,
      fadeMode,
    },
    trimRange: masterBounds.trimRange,
  });

  const handleZoomIn = useCallback(() => {
    setViewport((prev) => {
      const nextZoom = stepZoomLevel(prev.zoom, 1);
      const dur = Math.max(1, masterBounds.masterDurationSec);
      const phRatio = Math.max(0, Math.min(1, playbackStore.getTime() / dur));
      const anchor =
        phRatio >= prev.viewStart && phRatio <= prev.viewEnd
          ? (phRatio - prev.viewStart) / Math.max(1e-6, prev.viewEnd - prev.viewStart)
          : 0.5;
      return zoomAroundAnchor(prev, nextZoom, anchor);
    });
  }, [masterBounds.masterDurationSec, playbackStore]);

  const handleZoomOut = useCallback(() => {
    setViewport((prev) => zoomAroundAnchor(prev, stepZoomLevel(prev.zoom, -1), 0.5));
  }, []);

  const handleResetZoom = useCallback(() => {
    setViewport(clampViewport(WAVEFORM_MIN_ZOOM, 0));
  }, []);

  const displayMasterDurationSec = Math.max(
    masterBounds.masterDurationSec,
    bgClips.reduce((m, c) => Math.max(m, c.endSec), 0)
  );

  const renderTimelineTracks = () => (
    <NleTimeline
      audioAsset={audioAsset}
      waveformPeaks={waveformPeaks}
      isWaveformLoading={isWaveformLoading}
      playbackStore={playbackStore}
      isPlaying={isPlaying}
      masterBounds={masterBounds}
      fullAudioDurationSec={duration}
      resolvedFade={resolvedFade}
      bgClips={bgClips}
      bgAssets={bgAssets}
      bgAsset={bgAsset}
      bgThumbnails={bgThumbnails}
      selectedBgClipId={selectedBgClipId}
      cues={cues}
      masterShiftedCues={shiftedCues}
      lyricsVisible={lyricsVisible}
      titleCard={titleCard}
      titleCardTiming={titleCardTiming}
      endCard={endCard}
      endCardTiming={endCardTiming}
      timelineSnapEnabled={timelineSnapEnabled}
      trackLocks={trackLocks}
      viewport={viewport}
      onChangeViewport={setViewport}
      onSeek={onSeek}
      onScrubStart={onScrubStart}
      onScrubEnd={onScrubEnd}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onChangeExport={onChangeExport}
      onChangeFade={onChangeFade}
      onChangeCues={onChangeCues}
      onChangeBgClips={onChangeBgClips}
      onSelectBgClip={onSelectBgClip}
      onSplitBgAtPlayhead={onSplitBgAtPlayhead}
      onDropBgImages={onDropBgImages}
      onDropError={onDropError}
      onToggleTrackLock={onToggleTrackLock}
      onChangeTitleCard={onChangeTitleCard}
      onChangeEndCard={onChangeEndCard}
      onInspectLayer={onInspectLayer}
      onOpenLyricsTab={onOpenLyricsTab}
    />
  );

  return (
    <>
      {/* Auto-hide overlay backdrop + floating tracks drawer when window height < 620px */}
      {dock.isOverlayOpen && (
        <>
          <div
            onPointerDown={dock.closeOverlay}
            aria-hidden="true"
            className="absolute inset-0 bottom-[38px] z-30 bg-black/45 backdrop-blur-[1px]"
          />
          <div
            style={{ height: `${dock.overlayTracksHeight}px` }}
            className="absolute right-0 bottom-[38px] left-0 z-40 flex flex-col border-t border-[#3771C8]/60 bg-[#151515] shadow-2xl"
          >
            {renderTimelineTracks()}
          </div>
        </>
      )}

      <section
        aria-label="NLE Timeline Dock"
        style={{
          height: `${
            dock.isAutoCollapsed || dock.collapsed ? TIMELINE_COLLAPSED_HEIGHT + 4 : dock.height
          }px`,
        }}
        className="flex min-w-0 shrink-0 flex-col bg-[#161616]"
      >
        {/* Top Drag-Resize Horizontal Splitter */}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize timeline dock height"
          onPointerDown={dock.handleSplitterPointerDown}
          onDoubleClick={dock.resetHeight}
          title="Drag to resize timeline height (double-click to reset)"
          className={`h-1 shrink-0 cursor-row-resize border-t transition-colors ${
            dock.isResizing
              ? "border-[#FF6600] bg-[#FF6600]/40"
              : "border-white/[0.08] bg-[#1a1a1a] hover:border-[#3771C8]/80 hover:bg-[#3771C8]/25"
          }`}
        />

        {/* Single Slim 34px Transport + Tools Bar */}
        <TimelineToolbar
          hasAudio={Boolean(audioAsset)}
          playbackStore={playbackStore}
          masterDurationSec={displayMasterDurationSec}
          audioClipDurationSec={masterBounds.audioClipDurationSec}
          isPlaying={isPlaying}
          isLoopEnabled={isLoopEnabled}
          volume={volume}
          isMuted={isMuted}
          offsetMs={offsetMs}
          timelineSnapEnabled={timelineSnapEnabled}
          fadeInEnabled={fadeInEnabled}
          fadeInSec={fadeInSec}
          fadeOutEnabled={fadeOutEnabled}
          fadeOutSec={fadeOutSec}
          fadeMode={fadeMode}
          resolvedFade={resolvedFade}
          zoom={viewport.zoom}
          isTimelineCollapsed={dock.collapsed}
          onTogglePlay={onTogglePlay}
          onToggleLoop={onToggleLoop}
          onRestart={onRestart}
          onChangeVolume={onChangeVolume}
          onToggleMute={onToggleMute}
          onToggleTimelineSnap={onToggleTimelineSnap}
          onChangeFade={onChangeFade}
          onChangeOffset={onChangeOffset}
          onQuickAddBgImage={onQuickAddBgImage}
          onQuickAddBgColor={onQuickAddBgColor}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetZoom={handleResetZoom}
          onToggleCollapseTimeline={dock.toggleCollapsed}
        />

        {/* Interactive 4-Track NLE Timeline (docked mode) */}
        {!dock.isAutoCollapsed && !dock.collapsed && renderTimelineTracks()}
      </section>
    </>
  );
});
