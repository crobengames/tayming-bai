import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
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

export interface PlaybackDeadAirBounds {
  introDeadAirSec: number;
  outroDeadAirSec: number;
}

interface UseAudioPlaybackParams {
  audioAsset: MediaAsset | null;
  exportConfig: ExportConfig;
  deadAirRef?: RefObject<PlaybackDeadAirBounds>;
  onError: (msg: string) => void;
}

export function useAudioPlayback({
  audioAsset,
  exportConfig,
  deadAirRef,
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

  // Virtual silent dead-air playback clock (active only when intro/outro dead air > 0)
  const virtualModeRef = useRef<"none" | "intro" | "outro">("none");
  const pausedInVirtualDeadAirRef = useRef(false);
  const virtualTimeRef = useRef(0);
  const virtualLastMsRef = useRef(0);
  const virtualIntroTargetAudioSecRef = useRef(0);
  const virtualOutroEndSecRef = useRef(0);

  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoopEnabled, setIsLoopEnabled] = useState(false);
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
    isLoopEnabled,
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
    isLoopEnabled,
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

  const getDeadAir = useCallback((): PlaybackDeadAirBounds => {
    const raw = deadAirRef?.current;
    return {
      introDeadAirSec: Math.max(0, raw?.introDeadAirSec ?? 0),
      outroDeadAirSec: Math.max(0, raw?.outroDeadAirSec ?? 0),
    };
  }, [deadAirRef]);

  /** Shared tick logic used by both rAF playback loop and <audio onTimeUpdate>. Returns true if playback stopped at bound. */
  const syncElementTimeAndBounds = useCallback(
    (el: HTMLAudioElement): boolean => {
      if (
        isScrubbingRef.current ||
        el.seeking ||
        virtualModeRef.current !== "none" ||
        (el.paused && pausedInVirtualDeadAirRef.current)
      ) {
        return false;
      }
      const { trimRange } = livePlaybackRef.current;

      // Never clamp or snap the playhead when paused or during unbounded playback
      const stopAtSec = el.paused
        ? null
        : clipPreviewEndRef.current ??
          (boundToTrimEndRef.current && trimRange.isTrimmed ? trimRange.endSec : null);

      if (stopAtSec !== null && el.currentTime >= stopAtSec) {
        const { outroDeadAirSec, introDeadAirSec } = getDeadAir();
        if (outroDeadAirSec > 0.001) {
          virtualModeRef.current = "outro";
          pausedInVirtualDeadAirRef.current = false;
          virtualTimeRef.current = stopAtSec;
          virtualOutroEndSecRef.current = stopAtSec + outroDeadAirSec;
          virtualLastMsRef.current = 0;
          el.pause();
          el.currentTime = stopAtSec;
          playbackStore.setTime(stopAtSec);
          applyLiveAudioGain(el, stopAtSec);
          return false;
        }
        if (livePlaybackRef.current.isLoopEnabled) {
          const loopStartAudio = trimRange.startSec;
          if (introDeadAirSec > 0.001) {
            const virtualStart = loopStartAudio - introDeadAirSec;
            virtualModeRef.current = "intro";
            pausedInVirtualDeadAirRef.current = false;
            virtualTimeRef.current = virtualStart;
            virtualIntroTargetAudioSecRef.current = loopStartAudio;
            virtualLastMsRef.current = 0;
            el.pause();
            el.currentTime = loopStartAudio;
            playbackStore.setTime(virtualStart);
            applyLiveAudioGain(el, loopStartAudio);
            return false;
          }
          el.currentTime = loopStartAudio;
          playbackStore.setTime(loopStartAudio);
          applyLiveAudioGain(el, loopStartAudio);
          return false;
        }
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
    [applyLiveAudioGain, getDeadAir, playbackStore, setStoppedAtTrimEnd]
  );

  // Keep playback duration synced when audioAsset changes (including via undo/redo)
  useEffect(() => {
    if (!audioAsset) {
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = false;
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

  // Smooth 60fps rAF time + live audio fade gain update during playback (including silent intro/outro dead air)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = (nowMs: number) => {
      const el = audioRef.current;
      const vMode = virtualModeRef.current;

      if (vMode === "intro") {
        if (virtualLastMsRef.current <= 0) {
          virtualLastMsRef.current = nowMs;
        }
        const dt = Math.min(0.1, Math.max(0, (nowMs - virtualLastMsRef.current) / 1000));
        virtualLastMsRef.current = nowMs;
        virtualTimeRef.current += dt;
        const targetAudioSec = virtualIntroTargetAudioSecRef.current;
        if (virtualTimeRef.current >= targetAudioSec) {
          virtualModeRef.current = "none";
          pausedInVirtualDeadAirRef.current = false;
          playbackStore.setTime(targetAudioSec);
          if (el) {
            el.currentTime = targetAudioSec;
            applyLiveAudioGain(el, targetAudioSec);
            el.play().catch((err) => {
              boundToTrimEndRef.current = false;
              clipPreviewEndRef.current = null;
              setIsPreviewingClip(false);
              setIsPlaying(false);
              livePlaybackRef.current.onError(errorMessage(err, "Playback failed."));
            });
          } else {
            setIsPlaying(false);
            return;
          }
        } else {
          playbackStore.setTime(virtualTimeRef.current);
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (vMode === "outro") {
        if (virtualLastMsRef.current <= 0) {
          virtualLastMsRef.current = nowMs;
        }
        const dt = Math.min(0.1, Math.max(0, (nowMs - virtualLastMsRef.current) / 1000));
        virtualLastMsRef.current = nowMs;
        virtualTimeRef.current += dt;
        const endTarget = virtualOutroEndSecRef.current;
        if (virtualTimeRef.current >= endTarget) {
          const { trimRange, isLoopEnabled: loopOn } = livePlaybackRef.current;
          if (loopOn) {
            const { introDeadAirSec } = getDeadAir();
            const loopStartAudio = trimRange.startSec;
            if (introDeadAirSec > 0.001) {
              const virtualStart = loopStartAudio - introDeadAirSec;
              virtualModeRef.current = "intro";
              pausedInVirtualDeadAirRef.current = false;
              virtualTimeRef.current = virtualStart;
              virtualIntroTargetAudioSecRef.current = loopStartAudio;
              virtualLastMsRef.current = 0;
              if (el) el.currentTime = loopStartAudio;
              playbackStore.setTime(virtualStart);
            } else {
              virtualModeRef.current = "none";
              pausedInVirtualDeadAirRef.current = false;
              playbackStore.setTime(loopStartAudio);
              if (el) {
                el.currentTime = loopStartAudio;
                applyLiveAudioGain(el, loopStartAudio);
                el.play().catch(() => setIsPlaying(false));
              }
            }
            rafId = requestAnimationFrame(tick);
            return;
          }
          virtualModeRef.current = "none";
          pausedInVirtualDeadAirRef.current = true;
          virtualTimeRef.current = endTarget;
          playbackStore.setTime(endTarget);
          clipPreviewEndRef.current = null;
          boundToTrimEndRef.current = false;
          setIsPreviewingClip(false);
          setStoppedAtTrimEnd(trimRange.isTrimmed);
          setIsPlaying(false);
          return;
        }
        playbackStore.setTime(virtualTimeRef.current);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (el) {
        const stopped = syncElementTimeAndBounds(el);
        if (stopped) return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd, syncElementTimeAndBounds]);

  const stopClipPreview = useCallback(() => {
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
  }, []);

  const resetPlayback = useCallback(
    (nextDuration = 0) => {
      pendingPlaybackRestoreRef.current = null;
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = false;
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

    const currentlyPlaying = virtualModeRef.current !== "none" || !el.paused;
    if (currentlyPlaying) {
      const wasInDeadAir = virtualModeRef.current !== "none";
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = wasInDeadAir;
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
      if (!el.paused) el.pause();
      setIsPlaying(false);
      return;
    }

    const { trimRange, duration: dur, onError: reportError } = livePlaybackRef.current;
    const { introDeadAirSec, outroDeadAirSec } = getDeadAir();
    const storeTime = playbackStore.getTime();
    const endAudioSec = trimRange.isTrimmed ? trimRange.endSec : dur;

    // Resume inside silent intro dead air
    if (introDeadAirSec > 0.001 && storeTime < trimRange.startSec - 0.001) {
      const startSec = Math.max(trimRange.startSec - introDeadAirSec, storeTime);
      setStoppedAtTrimEnd(false);
      boundToTrimEndRef.current = trimRange.isTrimmed;
      virtualModeRef.current = "intro";
      pausedInVirtualDeadAirRef.current = false;
      virtualTimeRef.current = startSec;
      virtualIntroTargetAudioSecRef.current = trimRange.startSec;
      virtualLastMsRef.current = 0;
      el.currentTime = trimRange.startSec;
      playbackStore.setTime(startSec);
      setIsPlaying(true);
      return;
    }

    // Resume inside silent outro dead air
    if (
      outroDeadAirSec > 0.001 &&
      storeTime > endAudioSec + 0.001 &&
      storeTime < endAudioSec + outroDeadAirSec - 0.02
    ) {
      setStoppedAtTrimEnd(false);
      virtualModeRef.current = "outro";
      pausedInVirtualDeadAirRef.current = false;
      virtualTimeRef.current = storeTime;
      virtualOutroEndSecRef.current = endAudioSec + outroDeadAirSec;
      virtualLastMsRef.current = 0;
      playbackStore.setTime(storeTime);
      setIsPlaying(true);
      return;
    }

    // If at very end of outro dead air (or stopped at trim end), restart from clip start (including intro dead air)
    const atVirtualEnd =
      outroDeadAirSec > 0.001 && storeTime >= endAudioSec + outroDeadAirSec - 0.02;

    const decision = resolvePlayStartDecision({
      currentTimeSec: atVirtualEnd ? trimRange.startSec : el.currentTime,
      trimRange,
      stoppedAtTrimEnd: stoppedAtTrimEndRef.current || atVirtualEnd,
    });
    setStoppedAtTrimEnd(false);
    boundToTrimEndRef.current = decision.boundToTrimEnd;

    // When starting right at clip start with intro dead air enabled, play through intro dead air first
    if (
      introDeadAirSec > 0.001 &&
      Math.abs(decision.startTimeSec - trimRange.startSec) <= 0.02
    ) {
      const virtualStart = trimRange.startSec - introDeadAirSec;
      virtualModeRef.current = "intro";
      pausedInVirtualDeadAirRef.current = false;
      virtualTimeRef.current = virtualStart;
      virtualIntroTargetAudioSecRef.current = trimRange.startSec;
      virtualLastMsRef.current = 0;
      el.currentTime = trimRange.startSec;
      playbackStore.setTime(virtualStart);
      setIsPlaying(true);
      return;
    }

    pausedInVirtualDeadAirRef.current = false;
    if (Math.abs(decision.startTimeSec - el.currentTime) > 1e-4) {
      el.currentTime = decision.startTimeSec;
      playbackStore.setTime(decision.startTimeSec);
    }
    applyLiveAudioGain(el, el.currentTime);
    el.play().catch((err) => {
      boundToTrimEndRef.current = false;
      reportError(errorMessage(err, "Playback failed."));
    });
  }, [applyLiveAudioGain, getDeadAir, playbackStore, setStoppedAtTrimEnd]);

  const handleTogglePreviewClip = useCallback(() => {
    const el = audioRef.current;
    const { audioAsset: asset, duration: dur, exportConfig: expCfg, onError: reportError } =
      livePlaybackRef.current;
    if (!el || !asset || dur <= 0) return;

    if (clipPreviewEndRef.current !== null) {
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = false;
      clipPreviewEndRef.current = null;
      boundToTrimEndRef.current = false;
      setStoppedAtTrimEnd(false);
      setIsPreviewingClip(false);
      if (!el.paused) el.pause();
      setIsPlaying(false);
      return;
    }

    const range = resolveExportTrimRange({
      trimStartSec: expCfg.trimStartSec,
      trimEndSec: expCfg.trimEndSec,
      totalDurationSec: dur,
    });
    const { introDeadAirSec } = getDeadAir();
    boundToTrimEndRef.current = false;
    setStoppedAtTrimEnd(false);
    clipPreviewEndRef.current = range.endSec;
    setIsPreviewingClip(true);

    if (introDeadAirSec > 0.001) {
      const virtualStart = range.startSec - introDeadAirSec;
      // Arm virtual intro mode BEFORE pausing/seeking <audio> so onPause/onSeeked never clobber playback
      virtualModeRef.current = "intro";
      pausedInVirtualDeadAirRef.current = false;
      virtualTimeRef.current = virtualStart;
      virtualIntroTargetAudioSecRef.current = range.startSec;
      virtualLastMsRef.current = 0;
      if (!el.paused) el.pause();
      el.currentTime = range.startSec;
      applyLiveAudioGain(el, range.startSec);
      playbackStore.setTime(virtualStart);
      setIsPlaying(true);
      return;
    }

    pausedInVirtualDeadAirRef.current = false;
    el.currentTime = range.startSec;
    playbackStore.setTime(range.startSec);
    applyLiveAudioGain(el, range.startSec);
    el.play().catch((err) => {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      reportError(errorMessage(err, "Clip preview failed."));
    });
  }, [applyLiveAudioGain, getDeadAir, playbackStore, setStoppedAtTrimEnd]);

  const handleSeek = useCallback(
    (sec: number) => {
      const el = audioRef.current;
      const { duration: dur, trimRange } = livePlaybackRef.current;
      const maxDur =
        dur > 0 ? dur : el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, sec) : sec);
      const wasVirtualPlaying = virtualModeRef.current !== "none";
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = false;
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      setStoppedAtTrimEnd(false);
      const playingNow = wasVirtualPlaying || Boolean(el && !el.paused);
      boundToTrimEndRef.current = shouldBindTrimEndOnSeek({
        targetSec: clamped,
        trimRange,
        isPlaying: playingNow,
      });
      playbackStore.setTime(clamped);
      if (el) {
        el.currentTime = clamped;
        applyLiveAudioGain(el, clamped);
        if (wasVirtualPlaying && el.paused) {
          el.play().catch(() => setIsPlaying(false));
        }
      }
    },
    [applyLiveAudioGain, playbackStore, setStoppedAtTrimEnd]
  );

  const handleRestart = useCallback(() => {
    const el = audioRef.current;
    const { trimRange } = livePlaybackRef.current;
    const { introDeadAirSec } = getDeadAir();
    const currentSec = playbackStore.getTime();
    const inIntroDeadAir =
      introDeadAirSec > 0.001 && currentSec < trimRange.startSec - 0.001;
    const targetSec = inIntroDeadAir
      ? trimRange.startSec
      : resolveRestartTargetSec({
          currentTimeSec: Math.max(0, currentSec),
          trimRange,
          stoppedAtTrimEnd: stoppedAtTrimEndRef.current,
        });
    const isCurrentlyPlaying = virtualModeRef.current !== "none" || Boolean(el && !el.paused);
    clipPreviewEndRef.current = null;
    setIsPreviewingClip(false);
    setStoppedAtTrimEnd(false);
    boundToTrimEndRef.current =
      isCurrentlyPlaying &&
      trimRange.isTrimmed &&
      Math.abs(targetSec - trimRange.startSec) <= PLAYBACK_BOUNDARY_EPSILON;

    if (
      introDeadAirSec > 0.001 &&
      Math.abs(targetSec - trimRange.startSec) <= PLAYBACK_BOUNDARY_EPSILON
    ) {
      const virtualStart = trimRange.startSec - introDeadAirSec;
      // Arm virtual state BEFORE pausing/seeking <audio> so async pause/seeked events never overwrite it
      if (isCurrentlyPlaying) {
        virtualModeRef.current = "intro";
        pausedInVirtualDeadAirRef.current = false;
        virtualTimeRef.current = virtualStart;
        virtualIntroTargetAudioSecRef.current = trimRange.startSec;
        virtualLastMsRef.current = 0;
      } else {
        virtualModeRef.current = "none";
        pausedInVirtualDeadAirRef.current = true;
      }
      if (el) {
        if (!el.paused) el.pause();
        el.currentTime = trimRange.startSec;
        applyLiveAudioGain(el, trimRange.startSec);
      }
      playbackStore.setTime(virtualStart);
      if (isCurrentlyPlaying) {
        setIsPlaying(true);
      }
      return;
    }

    virtualModeRef.current = "none";
    pausedInVirtualDeadAirRef.current = false;
    playbackStore.setTime(targetSec);
    if (el) {
      el.currentTime = targetSec;
      applyLiveAudioGain(el, targetSec);
    }
  }, [applyLiveAudioGain, getDeadAir, playbackStore, setStoppedAtTrimEnd]);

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
      virtualModeRef.current = "none";
      pausedInVirtualDeadAirRef.current = false;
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

  const handleToggleLoop = useCallback(() => {
    setIsLoopEnabled((l) => !l);
  }, []);

  const getCurrentTime = useCallback(() => {
    const storeT = playbackStore.getTime();
    if (
      virtualModeRef.current !== "none" ||
      pausedInVirtualDeadAirRef.current ||
      storeT < 0 ||
      storeT > livePlaybackRef.current.duration
    ) {
      return storeT;
    }
    return audioRef.current?.currentTime ?? storeT;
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
        if (
          !isScrubbingRef.current &&
          virtualModeRef.current === "none" &&
          !pausedInVirtualDeadAirRef.current
        ) {
          playbackStore.setTime(e.currentTarget.currentTime);
        }
      },
      onPlay: () => {
        pausedInVirtualDeadAirRef.current = false;
        setIsPlaying(true);
      },
      onPause: () => {
        if (virtualModeRef.current !== "none") return;
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        boundToTrimEndRef.current = false;
        setIsPreviewingClip(false);
      },
      onEnded: () => {
        if (virtualModeRef.current !== "none") return;
        const { outroDeadAirSec, introDeadAirSec } = getDeadAir();
        const { duration: dur, isLoopEnabled: loopOn, trimRange } = livePlaybackRef.current;
        const endSec = audioRef.current?.duration || dur;
        if (outroDeadAirSec > 0.001 && Number.isFinite(endSec) && endSec > 0) {
          virtualModeRef.current = "outro";
          pausedInVirtualDeadAirRef.current = false;
          virtualTimeRef.current = endSec;
          virtualOutroEndSecRef.current = endSec + outroDeadAirSec;
          virtualLastMsRef.current = 0;
          playbackStore.setTime(endSec);
          setIsPlaying(true);
          return;
        }
        if (loopOn && audioRef.current) {
          const loopStart = trimRange.startSec;
          if (introDeadAirSec > 0.001) {
            const virtualStart = loopStart - introDeadAirSec;
            virtualModeRef.current = "intro";
            pausedInVirtualDeadAirRef.current = false;
            virtualTimeRef.current = virtualStart;
            virtualIntroTargetAudioSecRef.current = loopStart;
            virtualLastMsRef.current = 0;
            audioRef.current.currentTime = loopStart;
            playbackStore.setTime(virtualStart);
            setIsPlaying(true);
            return;
          }
          audioRef.current.currentTime = loopStart;
          playbackStore.setTime(loopStart);
          applyLiveAudioGain(audioRef.current, loopStart);
          audioRef.current.play().catch(() => setIsPlaying(false));
          return;
        }
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        boundToTrimEndRef.current = false;
        setStoppedAtTrimEnd(false);
        setIsPreviewingClip(false);
      },
    }),
    [getDeadAir, playbackStore, setStoppedAtTrimEnd, syncElementTimeAndBounds]
  );

  return {
    audioRef,
    playbackStore,
    duration,
    setDuration,
    isPlaying,
    isLoopEnabled,
    isPreviewingClip,
    isStoppedAtTrimEnd,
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
