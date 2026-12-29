import type { GradientDirection } from "./types.js";

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function normalizeHexColor(hex: string | undefined, fallback = "#000000"): string {
  const raw = typeof hex === "string" ? hex.trim().replace(/^#/, "") : "";
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase()}`;
  }
  return fallback;
}

export function parseHexRgb(hex: string | undefined, fallback = "#000000"): [number, number, number] {
  const full = normalizeHexColor(hex, fallback).slice(1);
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

export function hexToRgba(hex: string | undefined, alpha: number, fallback = "#000000"): string {
  const [r, g, b] = parseHexRgb(hex, fallback);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

export function toFfmpegHexColor(hex: string | undefined, fallback = "#000000"): string {
  return `0x${normalizeHexColor(hex, fallback).slice(1).toUpperCase()}`;
}

export function buildLinearGradientCss(
  colors: readonly string[],
  direction: GradientDirection
): string {
  const stops = colors.slice(0, 8).join(", ");
  return direction === "vertical"
    ? `linear-gradient(to bottom, ${stops})`
    : `linear-gradient(to right, ${stops})`;
}
