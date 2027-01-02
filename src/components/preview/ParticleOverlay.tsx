import { memo, useEffect, useRef } from "react";
import type { ParticlesConfig } from "../../shared/types";
import {
  computeFadeGainAtTime,
  masterTimeToSourceAudioTime,
  type ExportTrimRange,
  type ResolvedExportFadeConfig,
} from "../../shared/exportTiming";
import { sampleParticleAudioEnergy } from "../../shared/particleEngine";
import { computeZoomedCanvasSize } from "../../shared/previewZoom";
import type { VisualizerTrackData } from "../../shared/visualizerEngine";
import type { PlaybackTimeStore } from "../../hooks/usePlaybackTimeStore";
import {
  drawParticlesToCanvas,
  ensureParticleCanvasSurface,
  type ParticleCanvasSurface,
} from "../../utils/particleCanvas";

interface ParticleOverlayProps {
  particles: ParticlesConfig;
  hasAudio: boolean;
  visualizerTrack: VisualizerTrackData | null;
  playbackStore: PlaybackTimeStore;
  isPlaying: boolean;
  previewMotionWhenPaused: boolean;
  trimRange: ExportTrimRange;
  fadeConfig: ResolvedExportFadeConfig;
  introDeadAirSec?: number;
  outroDeadAirSec?: number;
  previewZoom?: number;
  zIndex?: number;
}

// Cap live preview particle raster resolution for smooth 60fps playback across all zoom levels
const MAX_PREVIEW_PARTICLE_WIDTH = 1280;
const MAX_PREVIEW_PARTICLE_HEIGHT = 1280;

export const ParticleOverlay = memo(function ParticleOverlay({
  particles,
  hasAudio,
  visualizerTrack,
  playbackStore,
  isPlaying,
  previewMotionWhenPaused,
  trimRange,
  fadeConfig,
  introDeadAirSec = 0,
  outroDeadAirSec = 0,
  previewZoom = 1,
  zIndex,
}: ParticleOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cssSizeRef = useRef({ width: 0, height: 0 });
  const surfaceRef = useRef<ParticleCanvasSurface | null>(null);
  const idleOffsetSecRef = useRef(0);

  const liveParamsRef = useRef({
    particles,
    hasAudio,
    visualizerTrack,
    playbackStore,
    trimRange,
    fadeConfig,
    introDeadAirSec,
    outroDeadAirSec,
    previewZoom,
  });
  liveParamsRef.current = {
    particles,
    hasAudio,
    visualizerTrack,
    playbackStore,
    trimRange,
    fadeConfig,
    introDeadAirSec,
    outroDeadAirSec,
    previewZoom,
  };

  const renderAtTimeRef = useRef<(timeSec: number, allowAudioEnergy: boolean) => void>(() => {});

  renderAtTimeRef.current = (timeSec: number, allowAudioEnergy: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const {
      particles: cfg,
      hasAudio: audioLoaded,
      visualizerTrack: track,
      trimRange: activeTrim,
      fadeConfig: activeFade,
      introDeadAirSec: introPad,
      previewZoom: activeZoom,
    } = liveParamsRef.current;

    const cssW = cssSizeRef.current.width || canvas.clientWidth || 320;
    const cssH = cssSizeRef.current.height || canvas.clientHeight || 180;

    const { width: w, height: h } = computeZoomedCanvasSize({
      cssWidth: cssW,
      cssHeight: cssH,
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      zoom: activeZoom,
      minWidth: 64,
      minHeight: 64,
      maxWidth: MAX_PREVIEW_PARTICLE_WIDTH,
      maxHeight: MAX_PREVIEW_PARTICLE_HEIGHT,
    });

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const surface = ensureParticleCanvasSurface(ctx, surfaceRef.current, w, h);
    surfaceRef.current = surface;

    let audioEnergy = 0;
    const audioStartSec = Math.max(0, introPad);
    const audioEndSec = audioStartSec + activeTrim.clipDurationSec;
    const inSilentDeadAir =
      activeTrim.clipDurationSec <= 0.001 ||
      timeSec < audioStartSec - 0.001 ||
      timeSec > audioEndSec + 0.001;
    if (!inSilentDeadAir && allowAudioEnergy && audioLoaded && track && cfg.audioReactivity > 0.001) {
      const sourceSec = masterTimeToSourceAudioTime(timeSec, {
        audioStartSec,
        trimStartSec: activeTrim.startSec,
      });
      const { audioGain } = computeFadeGainAtTime({
        timeSec: sourceSec,
        trimRange: activeTrim,
        fade: activeFade,
      });
      audioEnergy = sampleParticleAudioEnergy(track, sourceSec, audioGain);
    }

    drawParticlesToCanvas({
      ctx,
      surface,
      config: cfg,
      timeSec,
      audioEnergy,
    });
  };

  // Track stage CSS dimensions without per-frame layout reads
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const updateSize = () => {
      const nextW = canvas.clientWidth;
      const nextH = canvas.clientHeight;
      if (nextW === cssSizeRef.current.width && nextH === cssSizeRef.current.height) return;
      cssSizeRef.current = { width: nextW, height: nextH };
      renderAtTimeRef.current(playbackStore.getTime() + idleOffsetSecRef.current, true);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [playbackStore]);

  // Subscribe directly to PlaybackTimeStore (zero React re-renders during playback/scrubbing)
  useEffect(() => {
    idleOffsetSecRef.current = 0;
    renderAtTimeRef.current(playbackStore.getTime(), true);
    return playbackStore.subscribe(() => {
      idleOffsetSecRef.current = 0;
      renderAtTimeRef.current(playbackStore.getTime(), true);
    });
  }, [playbackStore]);

  // Optional live motion preview when paused (so user can see speed/wind/turbulence while tuning)
  useEffect(() => {
    if (isPlaying || !previewMotionWhenPaused || !particles.enabled) {
      idleOffsetSecRef.current = 0;
      renderAtTimeRef.current(playbackStore.getTime(), true);
      return;
    }

    let rafId = 0;
    let lastMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      idleOffsetSecRef.current += dt;
      renderAtTimeRef.current(playbackStore.getTime() + idleOffsetSecRef.current, false);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      idleOffsetSecRef.current = 0;
    };
  }, [isPlaying, previewMotionWhenPaused, particles.enabled, playbackStore]);

  // Repaint immediately whenever any particle parameter or zoom changes
  useEffect(() => {
    renderAtTimeRef.current(playbackStore.getTime() + idleOffsetSecRef.current, !previewMotionWhenPaused || isPlaying);
  }, [
    particles,
    hasAudio,
    visualizerTrack,
    trimRange,
    fadeConfig,
    previewZoom,
    playbackStore,
    previewMotionWhenPaused,
    isPlaying,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ zIndex }}
      className="pointer-events-none absolute inset-0 block h-full w-full"
    />
  );
});
