import { describe, expect, it } from "vitest";
import {
  resolveExportTrimRange,
  resolvePlayStartDecision,
  resolveRestartTargetSec,
  shouldBindTrimEndOnSeek,
} from "../exportTiming.js";

describe("context-aware playback and restart boundaries", () => {
  const trimmed = resolveExportTrimRange({
    trimStartSec: 30,
    trimEndSec: 90,
    totalDurationSec: 180,
  });
  const untrimmed = resolveExportTrimRange({
    totalDurationSec: 180,
  });

  describe("resolvePlayStartDecision", () => {
    it("plays freely when untrimmed", () => {
      expect(
        resolvePlayStartDecision({
          currentTimeSec: 45,
          trimRange: untrimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 45, boundToTrimEnd: false });
    });

    it("plays freely when placed strictly before Start or manually at/past End", () => {
      expect(
        resolvePlayStartDecision({
          currentTimeSec: 10,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 10, boundToTrimEnd: false });

      expect(
        resolvePlayStartDecision({
          currentTimeSec: 90,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 90, boundToTrimEnd: false });

      expect(
        resolvePlayStartDecision({
          currentTimeSec: 120,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 120, boundToTrimEnd: false });
    });

    it("plays bounded to End when placed at Start or strictly inside (Start, End)", () => {
      expect(
        resolvePlayStartDecision({
          currentTimeSec: 30,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 30, boundToTrimEnd: true });

      expect(
        resolvePlayStartDecision({
          currentTimeSec: 60,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toEqual({ startTimeSec: 60, boundToTrimEnd: true });
    });

    it("replays from Start (bounded) when auto-stopped at End", () => {
      expect(
        resolvePlayStartDecision({
          currentTimeSec: 90,
          trimRange: trimmed,
          stoppedAtTrimEnd: true,
        })
      ).toEqual({ startTimeSec: 30, boundToTrimEnd: true });
    });
  });

  describe("resolveRestartTargetSec", () => {
    it("jumps to 00:00 when untrimmed", () => {
      expect(
        resolveRestartTargetSec({
          currentTimeSec: 60,
          trimRange: untrimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(0);
    });

    it("jumps to Trim Start when strictly inside (Start, End) or auto-stopped at End", () => {
      expect(
        resolveRestartTargetSec({
          currentTimeSec: 60,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(30);

      expect(
        resolveRestartTargetSec({
          currentTimeSec: 90,
          trimRange: trimmed,
          stoppedAtTrimEnd: true,
        })
      ).toBe(30);
    });

    it("jumps to 00:00 when <= Start or manually >= End", () => {
      expect(
        resolveRestartTargetSec({
          currentTimeSec: 10,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(0);

      expect(
        resolveRestartTargetSec({
          currentTimeSec: 30,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(0);

      expect(
        resolveRestartTargetSec({
          currentTimeSec: 90,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(0);

      expect(
        resolveRestartTargetSec({
          currentTimeSec: 120,
          trimRange: trimmed,
          stoppedAtTrimEnd: false,
        })
      ).toBe(0);
    });
  });

  describe("shouldBindTrimEndOnSeek", () => {
    it("disarms when paused, untrimmed, or seeking to <= Start or >= End", () => {
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 60, trimRange: trimmed, isPlaying: false })
      ).toBe(false);
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 60, trimRange: untrimmed, isPlaying: true })
      ).toBe(false);
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 30, trimRange: trimmed, isPlaying: true })
      ).toBe(false);
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 15, trimRange: trimmed, isPlaying: true })
      ).toBe(false);
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 90, trimRange: trimmed, isPlaying: true })
      ).toBe(false);
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 120, trimRange: trimmed, isPlaying: true })
      ).toBe(false);
    });

    it("binds when seeking strictly inside (Start, End) while playing", () => {
      expect(
        shouldBindTrimEndOnSeek({ targetSec: 60, trimRange: trimmed, isPlaying: true })
      ).toBe(true);
    });
  });
});
