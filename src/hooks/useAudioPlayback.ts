import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ExportConfig, MediaAsset } from "../shared/types";
import {
  computeFadeGainAtTime,
  masterTimeToSourceAudioTime,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  resolveMasterTimeline,
  type MasterTimelineBounds,
} from "../shared/exportTiming";
import { errorMessage } from "../api/client";
import { createPlaybackTimeStore, type PlaybackTimeStore } from "./usePlaybackTimeStore";

interface UseAudioPlaybackParams {
  audioAsset: MediaAsset | null;
  exportConfig: ExportConfig;
  masterBoundsRef?: RefObject<MasterTimelineBounds>;
  onError: (msg: string) => void;
}

/**
 * Master-Timeline playback controller.
 *
 * `playbackStore` always stores **Master Time** in `[0, masterDurationSec]`:
 * - `[0, audioStartSec)` — silent intro dead air (rAF-driven; `<audio>` paused)
 * - `[audioStartSec, audioEndSec]` — active Audio clip locked to `<audio>` at
 *   `sourceSec = trimStartSec + (masterSec - audioStartSec)` for zero A/V drift
 * - `(audioEndSec, masterDurationSec]` — silent outro dead air (rAF-driven; `<audio>` paused)
 *
 * Scrubbing works freely across the entire Master Timeline, including silent intro/outro.
 */
export function useAudioPlayback({
  audioAsset,
  exportConfig,
  masterBoundsRef,
  onError,
}: UseAudioPlaybackParams) {
  const playbackStoreRef = useRef<PlaybackTimeStore | null>(null);
  if (!playbackStoreRef.current) {
    playbackStoreRef.current = createPlaybackTimeStore(0);
  }
  const playbackStore = playbackStoreRef.current;

  const audioRef = useRef<HTMLAudioElement>(null);
  const isScrubbingRef = useRef(false);
  const isPlayingRef = useRef(false);
  const internalAudioPauseRef = useRef(false);
  const pendingPlaybackRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);
  const rafLastMsRef = useRef(0);

  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlayingState] = useState(false);
  const [isLoopEnabled, setIsLoopEnabled] = useState(false);
  const [isPreviewingClip, setIsPreviewingClip] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);

  const setIsPlaying = useCallback((next: boolean) => {
    isPlayingRef.current = next;
    setIsPlayingState((prev) => (prev === next ? prev : next));
  }, []);

  const activeTrimRange = useMemo(
    () =>
      resolveExportTrimRange({
        trimStartSec: exportConfig.trimStartSec,
        trimEndSec: exportConfig.trimEndSec,
        totalDurationSec: duration,
      }),
    [exportConfig.trimStartSec, exportConfig.trimEndSec, duration]
  );

  const activeFadeConfig = useMemo(
    () =>
      resolveExportFadeConfig({
        exportConfig,
        trimRange: activeTrimRange,
      }),
    [exportConfig, activeTrimRange]
  );

  const livePlaybackRef = useRef({
    volume,
    isMuted,
    isLoopEnabled,
    duration,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
    audioAsset,
    onError,
  });
  livePlaybackRef.current = {
    volume,
    isMuted,
    isLoopEnabled,
    duration,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
    audioAsset,
    onError,
  };

  const getMasterBounds = useCallback((): MasterTimelineBounds => {
    const ext = masterBoundsRef?.current;
    if (ext) return ext;
    return resolveMasterTimeline({
      trimRange: livePlaybackRef.current.trimRange,
      introDeadAirSec: 0,
      outroDeadAirSec: 0,
    });
  }, [masterBoundsRef]);

  const pauseAudioSilently = useCallback((el: HTMLAudioElement | null) => {
    if (!el || el.paused) return;
    internalAudioPauseRef.current = true;
    try {
      el.pause();
    } finally {
      queueMicrotask(() => {
        internalAudioPauseRef.current = false;
      });
    }
  }, []);

  const applyLiveAudioGain = useCallback((el: HTMLAudioElement | null, sourceSec: number) => {
    if (!el) return;
    const { volume: baseVol, isMuted: muted, trimRange, fadeConfig } = livePlaybackRef.current;
    const { audioGain } = computeFadeGainAtTime({
      timeSec: sourceSec,
      trimRange,
      fade: fadeConfig,
    });
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, baseVol * audioGain));
  }, []);

  const startAudioAtMasterSec = useCallback(
    (el: HTMLAudioElement, masterSec: number, bounds: MasterTimelineBounds) => {
      const rawSource = masterTimeToSourceAudioTime(masterSec, {
        audioStartSec: bounds.audioStartSec,
        trimStartSec: bounds.trimRange.startSec,
      });
      const clampedSource = Math.max(
        bounds.trimRange.startSec,
        Math.min(bounds.trimRange.endSec, rawSource)
      );
      if (Math.abs(el.currentTime - clampedSource) > 0.03) {
        el.currentTime = clampedSource;
      }
      applyLiveAudioGain(el, clampedSource);
      if (el.paused) {
        el.play().catch((err) => {
          setIsPreviewingClip(false);
          setIsPlaying(false);
          livePlaybackRef.current.onError(errorMessage(err, "Playback failed."));
        });
      }
    },
    [applyLiveAudioGain, setIsPlaying]
  );

  // Sync duration when audioAsset changes (including via undo/redo)
  useEffect(() => {
    if (!audioAsset) {
      pauseAudioSilently(audioRef.current);
      setDuration(0);
      playbackStore.setTime(0);
      setIsPlaying(false);
      setIsPreviewingClip(false);
    } else if (audioAsset.durationSec) {
      setDuration(audioAsset.durationSec);
    }
  }, [audioAsset?.id, audioAsset?.durationSec, pauseAudioSilently, playbackStore, setIsPlaying]);

  // Immediately update live audio element volume/mute/fade gain
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    applyLiveAudioGain(el, el.currentTime);
  }, [volume, isMuted, activeTrimRange, activeFadeConfig, applyLiveAudioGain]);

  // Unified 60fps Master-Timeline rAF playback clock
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    rafLastMsRef.current = 0;

    const finishOrLoopAtEnd = (el: HTMLAudioElement | null, bounds: MasterTimelineBounds) => {
      if (livePlaybackRef.current.isLoopEnabled && bounds.masterDurationSec > 0.05) {
        playbackStore.setTime(0);
        rafLastMsRef.current = 0;
        if (el && bounds.audioStartSec <= 0.005 && bounds.audioClipDurationSec > 0.005) {
          startAudioAtMasterSec(el, 0, bounds);
        } else {
          pauseAudioSilently(el);
          if (el) el.currentTime = bounds.trimRange.startSec;
        }
        return false;
      }
      pauseAudioSilently(el);
      playbackStore.setTime(bounds.masterDurationSec);
      setIsPreviewingClip(false);
      setIsPlaying(false);
      return true;
    };

    const tick = (nowMs: number) => {
      if (!isPlayingRef.current) return;
      const el = audioRef.current;
      const bounds = getMasterBounds();
      const masterEnd = bounds.masterDurationSec;

      if (masterEnd <= 0.01) {
        pauseAudioSilently(el);
        setIsPreviewingClip(false);
        setIsPlaying(false);
        return;
      }

      if (isScrubbingRef.current) {
        rafLastMsRef.current = nowMs;
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dt =
        rafLastMsRef.current > 0
          ? Math.min(0.1, Math.max(0, (nowMs - rafLastMsRef.current) / 1000))
          : 0;
      rafLastMsRef.current = nowMs;

      const curMaster = playbackStore.getTime();
      const hasAudioClip = Boolean(
        livePlaybackRef.current.audioAsset && el && bounds.audioClipDurationSec > 0.005
      );
      const inAudioWindow =
        hasAudioClip &&
        curMaster >= bounds.audioStartSec - 0.002 &&
        curMaster < bounds.audioEndSec - 0.002;

      if (inAudioWindow && el) {
        if (el.paused) {
          startAudioAtMasterSec(el, curMaster, bounds);
          rafId = requestAnimationFrame(tick);
          return;
        }
        if (!el.seeking) {
          const sourceSec = el.currentTime;
          if (sourceSec >= bounds.trimRange.endSec - 0.005 || el.ended) {
            pauseAudioSilently(el);
            el.currentTime = bounds.trimRange.endSec;
            if (bounds.outroDeadAirSec > 0.005) {
              playbackStore.setTime(bounds.audioEndSec);
            } else {
              const stopped = finishOrLoopAtEnd(el, bounds);
              if (stopped) return;
            }
          } else {
            const derivedMaster = Math.max(
              bounds.audioStartSec,
              Math.min(
                bounds.audioEndSec,
                bounds.audioStartSec + (sourceSec - bounds.trimRange.startSec)
              )
            );
            applyLiveAudioGain(el, sourceSec);
            playbackStore.setTime(derivedMaster);
          }
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Silent intro dead air, silent outro dead air, or audio-less preview
      pauseAudioSilently(el);
      const nextMaster = curMaster + dt;

      // Crossed from silent intro into the Audio clip
      if (
        hasAudioClip &&
        el &&
        curMaster < bounds.audioStartSec - 0.002 &&
        nextMaster >= bounds.audioStartSec - 0.002
      ) {
        const entryMaster = Math.min(bounds.audioEndSec, nextMaster);
        playbackStore.setTime(entryMaster);
        startAudioAtMasterSec(el, entryMaster, bounds);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (nextMaster >= masterEnd - 0.002) {
        const stopped = finishOrLoopAtEnd(el, bounds);
        if (stopped) return;
        rafId = requestAnimationFrame(tick);
        return;
      }

      playbackStore.setTime(Math.max(0, nextMaster));
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    applyLiveAudioGain,
    getMasterBounds,
    pauseAudioSilently,
    playbackStore,
    setIsPlaying,
    startAudioAtMasterSec,
  ]);

  const stopClipPreview = useCallback(() => {
    setIsPreviewingClip(false);
  }, []);

  const resetPlayback = useCallback(
    (nextDuration = 0) => {
      pendingPlaybackRestoreRef.current = null;
      pauseAudioSilently(audioRef.current);
      setIsPreviewingClip(false);
      playbackStore.setTime(0);
      setDuration(nextDuration);
      setIsPlaying(false);
    },
    [pauseAudioSilently, playbackStore, setIsPlaying]
  );

  const schedulePlaybackRestore = useCallback(() => {
    const prevTime = playbackStore.getTime();
    pendingPlaybackRestoreRef.current = { time: prevTime, shouldPlay: isPlayingRef.current };
  }, [playbackStore]);

  const handleTogglePlay = useCallback(() => {
    const el = audioRef.current;
    const bounds = getMasterBounds();
    if (bounds.masterDurationSec <= 0.01 && !livePlaybackRef.current.audioAsset) return;

    setIsPreviewingClip(false);

    if (isPlayingRef.current) {
      pauseAudioSilently(el);
      setIsPlaying(false);
      return;
    }

    let startMaster = playbackStore.getTime();
    if (bounds.masterDurationSec > 0.05 && startMaster >= bounds.masterDurationSec - 0.03) {
      startMaster = 0;
      playbackStore.setTime(0);
    }

    setIsPlaying(true);
    if (
      el &&
      livePlaybackRef.current.audioAsset &&
      bounds.audioClipDurationSec > 0.005 &&
      startMaster >= bounds.audioStartSec - 0.002 &&
      startMaster < bounds.audioEndSec - 0.002
    ) {
      startAudioAtMasterSec(el, startMaster, bounds);
    } else if (el) {
      pauseAudioSilently(el);
      el.currentTime =
        startMaster < bounds.audioStartSec ? bounds.trimRange.startSec : bounds.trimRange.endSec;
    }
  }, [getMasterBounds, pauseAudioSilently, playbackStore, setIsPlaying, startAudioAtMasterSec]);

  const handleTogglePreviewClip = useCallback(() => {
    const el = audioRef.current;
    const bounds = getMasterBounds();
    if (!livePlaybackRef.current.audioAsset || bounds.masterDurationSec <= 0.01) return;

    if (isPreviewingClip) {
      pauseAudioSilently(el);
      setIsPreviewingClip(false);
      setIsPlaying(false);
      return;
    }

    playbackStore.setTime(0);
    setIsPreviewingClip(true);
    setIsPlaying(true);
    if (el && bounds.audioStartSec <= 0.005 && bounds.audioClipDurationSec > 0.005) {
      startAudioAtMasterSec(el, 0, bounds);
    } else if (el) {
      pauseAudioSilently(el);
      el.currentTime = bounds.trimRange.startSec;
    }
  }, [
    getMasterBounds,
    isPreviewingClip,
    pauseAudioSilently,
    playbackStore,
    setIsPlaying,
    startAudioAtMasterSec,
  ]);

  const handleSeek = useCallback(
    (masterSec: number) => {
      const el = audioRef.current;
      const bounds = getMasterBounds();
      const maxMaster = Math.max(bounds.masterDurationSec, livePlaybackRef.current.duration);
      const clamped = Math.max(0, maxMaster > 0 ? Math.min(maxMaster, masterSec) : masterSec);

      setIsPreviewingClip(false);
      playbackStore.setTime(clamped);

      if (!el || !livePlaybackRef.current.audioAsset) return;

      const insideAudio =
        bounds.audioClipDurationSec > 0.005 &&
        clamped >= bounds.audioStartSec - 0.002 &&
        clamped < bounds.audioEndSec - 0.002;

      if (insideAudio) {
        const sourceSec = masterTimeToSourceAudioTime(clamped, {
          audioStartSec: bounds.audioStartSec,
          trimStartSec: bounds.trimRange.startSec,
        });
        const clampedSource = Math.max(
          bounds.trimRange.startSec,
          Math.min(bounds.trimRange.endSec, sourceSec)
        );
        el.currentTime = clampedSource;
        applyLiveAudioGain(el, clampedSource);
        if (isPlayingRef.current && el.paused) {
          el.play().catch(() => setIsPlaying(false));
        }
      } else {
        pauseAudioSilently(el);
        el.currentTime =
          clamped < bounds.audioStartSec ? bounds.trimRange.startSec : bounds.trimRange.endSec;
      }
    },
    [applyLiveAudioGain, getMasterBounds, pauseAudioSilently, playbackStore, setIsPlaying]
  );

  const handleRestart = useCallback(() => {
    const el = audioRef.current;
    const bounds = getMasterBounds();
    setIsPreviewingClip(false);
    playbackStore.setTime(0);

    if (!el || !livePlaybackRef.current.audioAsset) return;

    if (bounds.audioStartSec <= 0.005 && bounds.audioClipDurationSec > 0.005) {
      el.currentTime = bounds.trimRange.startSec;
      applyLiveAudioGain(el, bounds.trimRange.startSec);
      if (isPlayingRef.current && el.paused) {
        el.play().catch(() => setIsPlaying(false));
      }
    } else {
      pauseAudioSilently(el);
      el.currentTime = bounds.trimRange.startSec;
    }
  }, [applyLiveAudioGain, getMasterBounds, pauseAudioSilently, playbackStore, setIsPlaying]);

  const handlePlayFrom = useCallback(
    (masterSec: number) => {
      const el = audioRef.current;
      const bounds = getMasterBounds();
      const maxMaster = Math.max(bounds.masterDurationSec, livePlaybackRef.current.duration);
      const clamped = Math.max(0, maxMaster > 0 ? Math.min(maxMaster, masterSec) : masterSec);

      setIsPreviewingClip(false);
      playbackStore.setTime(clamped);
      setIsPlaying(true);

      if (!el || !livePlaybackRef.current.audioAsset) return;

      if (
        bounds.audioClipDurationSec > 0.005 &&
        clamped >= bounds.audioStartSec - 0.002 &&
        clamped < bounds.audioEndSec - 0.002
      ) {
        startAudioAtMasterSec(el, clamped, bounds);
      } else {
        pauseAudioSilently(el);
        el.currentTime =
          clamped < bounds.audioStartSec ? bounds.trimRange.startSec : bounds.trimRange.endSec;
      }
    },
    [getMasterBounds, pauseAudioSilently, playbackStore, setIsPlaying, startAudioAtMasterSec]
  );

  const handleScrubStart = useCallback(() => {
    isScrubbingRef.current = true;
  }, []);

  const handleScrubEnd = useCallback(
    (sec: number) => {
      isScrubbingRef.current = false;
      handleSeek(sec);
    },
    [handleSeek]
  );

  const handleChangeVolume = useCallback((nextVol: number) => {
    setVolume(nextVol);
    if (nextVol > 0) setIsMuted(false);
  }, []);

  const handleAdjustVolume = useCallback((delta: number) => {
    if (delta > 0) setIsMuted(false);
    setVolume((prev) => Math.max(0, Math.min(1, Number((prev + delta).toFixed(2)))));
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((m) => !m);
  }, []);

  const handleToggleLoop = useCallback(() => {
    setIsLoopEnabled((l) => !l);
  }, []);

  const getCurrentTime = useCallback(() => playbackStore.getTime(), [playbackStore]);

  const audioElementHandlers = useMemo(
    () => ({
      onLoadedMetadata: (e: React.SyntheticEvent<HTMLAudioElement>) => {
        const el = e.currentTarget;
        const dur = el.duration;
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        const pending = pendingPlaybackRestoreRef.current;
        if (pending) {
          pendingPlaybackRestoreRef.current = null;
          const bounds = getMasterBounds();
          const maxT = Math.max(bounds.masterDurationSec, Number.isFinite(dur) ? dur : 0);
          const targetMaster = Math.max(0, maxT > 0 ? Math.min(maxT, pending.time) : pending.time);
          playbackStore.setTime(targetMaster);
          const sourceSec = masterTimeToSourceAudioTime(targetMaster, {
            audioStartSec: bounds.audioStartSec,
            trimStartSec: bounds.trimRange.startSec,
          });
          if (Number.isFinite(dur) && dur > 0) {
            el.currentTime = Math.max(0, Math.min(dur, sourceSec));
          }
          if (pending.shouldPlay) {
            setIsPlaying(true);
            if (
              targetMaster >= bounds.audioStartSec - 0.002 &&
              targetMaster < bounds.audioEndSec - 0.002
            ) {
              void el.play().catch(() => setIsPlaying(false));
            }
          }
        }
      },
      onPlay: () => {
        if (!isPlayingRef.current) setIsPlaying(true);
      },
      onPause: () => {
        if (internalAudioPauseRef.current) return;
        // Only treat external pause (e.g. hardware media key) as pausing playback when inside active audio window
        const bounds = getMasterBounds();
        const curMaster = playbackStore.getTime();
        if (
          curMaster >= bounds.audioStartSec - 0.02 &&
          curMaster < bounds.audioEndSec - 0.05 &&
          !audioRef.current?.ended
        ) {
          setIsPlaying(false);
          setIsPreviewingClip(false);
        }
      },
      onEnded: () => {
        // rAF loop handles outro dead air transition & looping seamlessly; only stop here if no outro & not looping
        const bounds = getMasterBounds();
        if (bounds.outroDeadAirSec > 0.005 || livePlaybackRef.current.isLoopEnabled) {
          return;
        }
        playbackStore.setTime(bounds.masterDurationSec);
        setIsPlaying(false);
        setIsPreviewingClip(false);
      },
    }),
    [getMasterBounds, playbackStore, setIsPlaying]
  );

  return {
    audioRef,
    playbackStore,
    duration,
    setDuration,
    isPlaying,
    isLoopEnabled,
    isPreviewingClip,
    isStoppedAtTrimEnd: false,
    volume,
    isMuted,
    audioElementHandlers,
    getCurrentTime,
    handleTogglePlay,
    handleToggleLoop,
    handleTogglePreviewClip,
    handleSeek,
    handleRestart,
    handlePlayFrom,
    handleScrubStart,
    handleScrubEnd,
    handleChangeVolume,
    handleAdjustVolume,
    handleToggleMute,
    stopClipPreview,
    resetPlayback,
    schedulePlaybackRestore,
  };
}
