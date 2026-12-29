import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExportConfig, MediaAsset } from "../shared/types";
import {
  computeFadeGainAtTime,
  resolveExportFadeConfig,
  resolveExportTrimRange,
} from "../shared/exportTiming";
import { errorMessage } from "../api/client";
import { getAudioContextCtor } from "../utils/formatters";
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
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const isScrubbingRef = useRef(false);
  const clipPreviewEndRef = useRef<number | null>(null);
  const pendingPlaybackRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);

  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreviewingClip, setIsPreviewingClip] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);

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
      const stopAtSec =
        clipPreviewEndRef.current ?? (trimRange.isTrimmed ? trimRange.endSec : null);

      if (stopAtSec !== null && el.currentTime >= stopAtSec) {
        el.pause();
        el.currentTime = stopAtSec;
        playbackStore.setTime(stopAtSec);
        applyLiveAudioGain(el, stopAtSec);
        clipPreviewEndRef.current = null;
        setIsPreviewingClip(false);
        return true;
      }

      applyLiveAudioGain(el, el.currentTime);
      playbackStore.setTime(el.currentTime);
      return false;
    },
    [applyLiveAudioGain, playbackStore]
  );

  const ensureAudioAnalyser = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    try {
      if (!audioCtxRef.current) {
        const Ctx = getAudioContextCtor();
        const ctx = new Ctx();
        const source = ctx.createMediaElementSource(el);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.78;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        sourceNodeRef.current = source;
        setAnalyserNode(analyser);
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Ignore Web Audio initialization errors if browser restricts audio context
    }
  }, []);

  const suspendAudioContextIfRunning = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === "running") {
      void ctx.suspend().catch(() => {});
    }
  }, []);

  // Close AudioContext and disconnect nodes cleanly on unmount
  useEffect(() => {
    return () => {
      try {
        sourceNodeRef.current?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      sourceNodeRef.current = null;
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctx && ctx.state !== "closed") {
        void ctx.close().catch(() => {});
      }
    };
  }, []);

  // Keep playback duration synced when audioAsset changes (including via undo/redo)
  useEffect(() => {
    if (!audioAsset) {
      setDuration(0);
      playbackStore.setTime(0);
      setIsPlaying(false);
      suspendAudioContextIfRunning();
    } else if (audioAsset.durationSec) {
      setDuration(audioAsset.durationSec);
    }
  }, [audioAsset?.id, audioAsset?.durationSec, playbackStore, suspendAudioContextIfRunning]);

  // Sync volume, mute, and live fade gain to audio element immediately
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    applyLiveAudioGain(el, el.currentTime);
  }, [volume, isMuted, activeTrimRange, activeFadeConfig, applyLiveAudioGain]);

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
      setIsPreviewingClip(false);
      playbackStore.setTime(0);
      setDuration(nextDuration);
      setIsPlaying(false);
      suspendAudioContextIfRunning();
    },
    [playbackStore, suspendAudioContextIfRunning]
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
      ensureAudioAnalyser();
      const { trimRange, onError: reportError } = livePlaybackRef.current;
      if (
        trimRange.isTrimmed &&
        (el.currentTime < trimRange.startSec - 0.02 ||
          el.currentTime >= trimRange.endSec - 0.05)
      ) {
        el.currentTime = trimRange.startSec;
        playbackStore.setTime(trimRange.startSec);
      }
      applyLiveAudioGain(el, el.currentTime);
      el.play().catch((err) => reportError(errorMessage(err, "Playback failed.")));
    } else {
      el.pause();
    }
  }, [ensureAudioAnalyser, applyLiveAudioGain, playbackStore]);

  const handleTogglePreviewClip = useCallback(() => {
    const el = audioRef.current;
    const { audioAsset: asset, duration: dur, exportConfig: expCfg, onError: reportError } =
      livePlaybackRef.current;
    if (!el || !asset || dur <= 0) return;

    if (clipPreviewEndRef.current !== null) {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      el.pause();
      return;
    }

    const range = resolveExportTrimRange({
      trimStartSec: expCfg.trimStartSec,
      trimEndSec: expCfg.trimEndSec,
      totalDurationSec: dur,
    });
    ensureAudioAnalyser();
    el.currentTime = range.startSec;
    playbackStore.setTime(range.startSec);
    applyLiveAudioGain(el, range.startSec);
    clipPreviewEndRef.current = range.endSec;
    setIsPreviewingClip(true);
    el.play().catch((err) => {
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      reportError(errorMessage(err, "Clip preview failed."));
    });
  }, [ensureAudioAnalyser, applyLiveAudioGain, playbackStore]);

  const handleSeek = useCallback(
    (sec: number) => {
      const el = audioRef.current;
      const dur = livePlaybackRef.current.duration;
      const maxDur =
        dur > 0 ? dur : el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, sec) : sec);
      clipPreviewEndRef.current = null;
      setIsPreviewingClip(false);
      playbackStore.setTime(clamped);
      if (el) {
        el.currentTime = clamped;
        applyLiveAudioGain(el, clamped);
      }
    },
    [applyLiveAudioGain, playbackStore]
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
            ensureAudioAnalyser();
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
        ensureAudioAnalyser();
        setIsPlaying(true);
      },
      onPause: () => {
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        setIsPreviewingClip(false);
        suspendAudioContextIfRunning();
      },
      onEnded: () => {
        setIsPlaying(false);
        clipPreviewEndRef.current = null;
        setIsPreviewingClip(false);
        suspendAudioContextIfRunning();
      },
    }),
    [
      ensureAudioAnalyser,
      playbackStore,
      suspendAudioContextIfRunning,
      syncElementTimeAndBounds,
    ]
  );

  return {
    audioRef,
    playbackStore,
    analyserNode,
    duration,
    setDuration,
    isPlaying,
    isPreviewingClip,
    volume,
    isMuted,
    audioElementHandlers,
    getCurrentTime,
    handleTogglePlay,
    handleTogglePreviewClip,
    handleSeek,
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
