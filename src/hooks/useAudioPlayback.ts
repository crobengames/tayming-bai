import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExportConfig, MediaAsset } from "../shared/types";
import {
  PLAYBACK_BOUNDARY_EPSILON,
  computeFadeGainAtTime,
  resolveExportFadeConfig,
  resolveExportTrimRange,
  resolvePlayStartDecision,
  resolveRestartTargetSec,
  shouldBindTrimEndOnSeek,
} from "../shared/exportTiming";
import { errorMessage } from "../api/client";
import { createPlaybackTimeStore, type PlaybackTimeStore } from "./usePlaybackTimeStore";

interface UseAudioPlaybackParams {
  audioAsset: MediaAsset | null;
  exportConfig: ExportConfig;
  onError: (msg: string) => void;
}

export function useAudioPlayback({
  audioAsset,
  exportConfig,
  onError,
}: UseAudioPlaybackParams) {
  const playbackStoreRef = useRef<PlaybackTimeStore | null>(null);
  if (!playbackStoreRef.current) {
    playbackStoreRef.current = createPlaybackTimeStore(0);
  }
  const playbackStore = playbackStoreRef.current;

  const audioRef = useRef<HTMLAudioElement>(null);
  const isScrubbingRef = useRef(false);
  const clipPreviewEndRef = useRef<number | null>(null);
  const boundToTrimEndRef = useRef(false);
  const stoppedAtTrimEndRef = useRef(false);
  const pendingPlaybackRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);

  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreviewingClip, setIsPreviewingClip] = useState(false);
  const [isStoppedAtTrimEnd, setIsStoppedAtTrimEnd] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);

  const setStoppedAtTrimEnd = useCallback((next: boolean) => {
    stoppedAtTrimEndRef.current = next;
    setIsStoppedAtTrimEnd((prev) => (prev === next ? prev : next));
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
    duration,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
    audioAsset,
    exportConfig,
    onError,
  });
  livePlaybackRef.current = {
    volume,
    isMuted,
    duration,
    trimRange: activeTrimRange,
    fadeConfig: activeFadeConfig,
    audioAsset,
    exportConfig,
    onError,
  };

  const applyLiveAudioGain = useCallback((el: HTMLAudioElement | null, timeSec: number) => {
    if (!el) return;
    const { volume: baseVol, isMuted: muted, trimRange, fadeConfig } = livePlaybackRef.current;
    const { audioGain } = computeFadeGainAtTime({ timeSec, trimRange, fade: fadeConfig });
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, baseVol * audioGain));
  }, []);

  /** Shared tick logic used by both rAF playback loop and <audio onTimeUpdate>. Returns true if playback stopped at bound. */
  const syncElementTimeAndBounds = useCallback(
    (el: HTMLAudioElement): boolean => {
      if (isScrubbingRef.current || el.seeking) return false;
      const { trimRange } = livePlaybackRef.current;

      // Never clamp or snap the playhead when paused or during unbounded playback
      const stopAtSec = el.paused
        ? null
        : clipPreviewEndRef.current ??
          (boundToTrimEndRef.current && trimRange.isTrimmed ? trimRange.endSec : null);

      if (stopAtSec !== null && el.currentTime >= stopAtSec) {
        el.pause();
        el.currentTime = stopAtSec;
        playbackStore.setTime(stopAtSec);
        applyLiveAudioGain(el, stopAtSec);
        clipPreviewEndRef.current = null;
        boundToTrimEndRef.current = false;
        setStoppedAtTrimEnd(trimRange.isTrimmed);
        setIsPreviewingClip(false);
        return true;
      }

      applyLiveAudioGain(el, el.currentTime);
      playbackStore.setTime(el.currentTime);
      return false;
    },
    [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]
  );

  // Keep playback duration synced when audioAsset changes (including via undo/redo)
  useEffect(() => {
    if (!audioAsset) {
      setDuration(0);
      playbackStore.setTime(0);
      setIsPlaying(false);
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
    } else if (audioAsset.durationSec) {
      setDuration(audioAsset.durationSec);
    }
  }, [audioAsset?.id, audioAsset?.durationSec, playbackStore, setStoppedAtTrimEnd]);

  // Sync volume, mute, and live fade gain to audio element immediately; also disarm trim bound
  // if the user moved the trim end marker behind the active playhead so the playhead never snaps.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (!activeTrimRange.isTrimmed) {
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
    } else {
      if (
        boundToTrimEndRef.current &&
        el.currentTime >= activeTrimRange.endSec - PLAYBACK_BOUNDARY_EPSILON
      ) {
        boundToTrimEndRef.current = false;
      }
      if (
        stoppedAtTrimEndRef.current &&
        Math.abs(el.currentTime - activeTrimRange.endSec) > 0.05
      ) {
        setStoppedAtTrimEnd(false);
      }
    }
    applyLiveAudioGain(el, el.currentTime);
  }, [volume, isMuted, activeTrimRange, activeFadeConfig, applyLiveAudioGain, setStoppedAtTrimEnd]);

  // Smooth 60fps rAF time + live audio fade gain update during playback (pushes only to PlaybackTimeStore)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el) {
        const stopped = syncElementTimeAndBounds(el);
        if (stopped) return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, syncElementTimeAndBounds]);

  const stopClipPreview = useCallback(() => {
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
  }, []);

  const resetPlayback = useCallback(
    (nextDuration = 0) => {
      pendingPlaybackRestoreRef.current = null;
      clipPreviewEndRef.current = null;
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
      setIsPreviewingClip(false);
      playbackStore.setTime(0);
      setDuration(nextDuration);
      setIsPlaying(false);
    },
    [playbackStore, setStoppedAtTrimEnd]
  );

  const schedulePlaybackRestore = useCallback(() => {
    const el = audioRef.current;
    const prevTime = el ? el.currentTime : playbackStore.getTime();
    const wasPlaying = Boolean(el && !el.paused);
    pendingPlaybackRestoreRef.current = { time: prevTime, shouldPlay: wasPlaying };
  }, [playbackStore]);

  const handleTogglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
    if (el.paused) {
      const { trimRange, onError: reportError } = livePlaybackRef.current;
      const decision = resolvePlayStartDecision({
        currentTimeSec: el.currentTime,
        trimRange,
        stoppedAtTrimEnd: stoppedAtTrimEndRef.current,
      });
      setStoppedAtTrimEnd(false);
      boundToTrimEndRef.current = decision.boundToTrimEnd;
      if (Math.abs(decision.startTimeSec - el.currentTime) > 1e-4) {
        el.currentTime = decision.startTimeSec;
        playbackStore.setTime(decision.startTimeSec);
      }
      applyLiveAudioGain(el, el.currentTime);
      el.play().catch((err) => {
        boundToTrimEndRef.current = false;
        reportError(errorMessage(err, "Playback failed."));
      });
    } else {
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
      el.pause();
    }
  }, [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]);

  const handleTogglePreviewClip = useCallback(() => {
    const el = audioRef.current;
    const { audioAsset: asset, duration: dur, exportConfig: expCfg, onError: reportError } =
      livePlaybackRef.current;
    if (!el || !asset || dur <= 0) return;

    if (clipPreviewEndRef.current !== null) {
      clipPreviewEndRef.current = null;
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
      setIsPreviewingClip(false);
      el.pause();
      return;
    }

    const range = resolveExportTrimRange({
      trimStartSec: expCfg.trimStartSec,
      trimEndSec: expCfg.trimEndSec,
      totalDurationSec: dur,
    });
    el.currentTime = range.startSec;
    playbackStore.setTime(range.startSec);
    applyLiveAudioGain(el, range.startSec);
    boundToTrimEndRef.current = false;
    setStoppedAtTrimEnd(false);
    clipPreviewEndRef.current = range.endSec;
    setIsPreviewingClip(true);
    el.play().catch((err) => {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      reportError(errorMessage(err, "Clip preview failed."));
    });
  }, [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]);

  const handleSeek = useCallback(
    (sec: number) => {
      const el = audioRef.current;
      const { duration: dur, trimRange } = livePlaybackRef.current;
      const maxDur =
        dur > 0 ? dur : el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, sec) : sec);
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      setStoppedAtTrimEnd(false);
      boundToTrimEndRef.current = shouldBindTrimEndOnSeek({
        targetSec: clamped,
        trimRange,
        isPlaying: Boolean(el && !el.paused),
      });
      playbackStore.setTime(clamped);
      if (el) {
        el.currentTime = clamped;
        applyLiveAudioGain(el, clamped);
      }
    },
    [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]
  );

  const handleRestart = useCallback(() => {
    const el = audioRef.current;
    const { trimRange } = livePlaybackRef.current;
    const currentSec = el ? el.currentTime : playbackStore.getTime();
    const targetSec = resolveRestartTargetSec({
      currentTimeSec: currentSec,
      trimRange,
      stoppedAtTrimEnd: stoppedAtTrimEndRef.current,
    });
    const isCurrentlyPlaying = Boolean(el && !el.paused);
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
    setStoppedAtTrimEnd(false);
    boundToTrimEndRef.current =
      isCurrentlyPlaying &&
      trimRange.isTrimmed &&
      Math.abs(targetSec - trimRange.startSec) <= PLAYBACK_BOUNDARY_EPSILON;
    playbackStore.setTime(targetSec);
    if (el) {
      el.currentTime = targetSec;
      applyLiveAudioGain(el, targetSec);
    }
  }, [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]);

  const handlePlayFrom = useCallback(
    (sec: number) => {
      const el = audioRef.current;
      const { duration: dur, trimRange } = livePlaybackRef.current;
      const maxDur =
        dur > 0 ? dur : el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, sec) : sec);
      const decision = resolvePlayStartDecision({
        currentTimeSec: clamped,
        trimRange,
        stoppedAtTrimEnd: false,
      });
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      setStoppedAtTrimEnd(false);
      boundToTrimEndRef.current = decision.boundToTrimEnd;
      playbackStore.setTime(decision.startTimeSec);
      if (!el) return;
      el.currentTime = decision.startTimeSec;
      applyLiveAudioGain(el, decision.startTimeSec);
      el.play().catch((err) => {
        boundToTrimEndRef.current = false;
        livePlaybackRef.current.onError(errorMessage(err, "Playback failed."));
      });
    },
    [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]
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

  const getCurrentTime = useCallback(() => {
    return audioRef.current?.currentTime ?? playbackStore.getTime();
  }, [playbackStore]);

  const audioElementHandlers = useMemo(
    () => ({
      onLoadedMetadata: (e: React.SyntheticEvent<HTMLAudioElement>) => {
        const el = e.currentTarget;
        const dur = el.duration;
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        const pending = pendingPlaybackRestoreRef.current;
        if (pending) {
          pendingPlaybackRestoreRef.current = null;
          const targetTime =
            Number.isFinite(dur) && dur > 0 ? Math.min(dur, pending.time) : pending.time;
          el.currentTime = Math.max(0, targetTime);
          playbackStore.setTime(Math.max(0, targetTime));
          if (pending.shouldPlay) {
            void el.play().catch(() => {});
          }
        }
      },
      onTimeUpdate: (e: React.SyntheticEvent<HTMLAudioElement>) => {
        syncElementTimeAndBounds(e.currentTarget);
      },
      onSeeked: (e: React.SyntheticEvent<HTMLAudioElement>) => {
        if (!isScrubbingRef.current) {
          playbackStore.setTime(e.currentTarget.currentTime);
        }
      },
      onPlay: () => {
        setIsPlaying(true);
      },
      onPause: () => {
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        boundToTrimEndRef.current = false;
        setIsPreviewingClip(false);
      },
      onEnded: () => {
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        boundToTrimEndRef.current = false;
        setStoppedAtTrimEnd(false);
        setIsPreviewingClip(false);
      },
    }),
    [playbackStore, setStoppedAtTrimEnd, syncElementTimeAndBounds]
  );

  return {
    audioRef,
    playbackStore,
    duration,
    setDuration,
    isPlaying,
    isPreviewingClip,
    isStoppedAtTrimEnd,
    volume,
    isMuted,
    audioElementHandlers,
    getCurrentTime,
    handleTogglePlay,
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
