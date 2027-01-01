import { parseHexRgb } from "../shared/colorUtils";
import { hashSigned, hashUnit, type CharBgBuiltInPreset } from "../shared/textEffects";

const TEXTURE_CACHE = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ENTRIES = 96;

/**
 * Generates a high-resolution, transparent-edge procedural paper/tape/brush cutout texture
 * tinted with `tintColor`. Cached by `(preset, tintColor, variantIndex)` so repeated frames
 * incur zero procedural draw cost.
 */
export function getBuiltInCharBgTexture(
  preset: CharBgBuiltInPreset,
  tintColor: string,
  variantIndex = 0
): HTMLCanvasElement {
  const safeVariant = ((variantIndex % 4) + 4) % 4;
  const key = `${preset}|${tintColor.toLowerCase()}|${safeVariant}`;
  const cached = TEXTURE_CACHE.get(key);
  if (cached) return cached;

  if (TEXTURE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = TEXTURE_CACHE.keys().next().value;
    if (firstKey) TEXTURE_CACHE.delete(firstKey);
  }

  const canvas = document.createElement("canvas");
  const isWide = preset === "torn-strip" || preset === "masking-tape" || preset === "ink-brush";
  canvas.width = isWide ? 360 : 220;
  canvas.height = isWide ? 160 : 220;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    TEXTURE_CACHE.set(key, canvas);
    return canvas;
  }

  const [r, g, b] = parseHexRgb(tintColor, "#f2d21b");
  const seed = (safeVariant + 1) * 7919 + preset.length * 131;

  if (preset === "paper-tile") {
    drawPaperTile(ctx, canvas.width, canvas.height, r, g, b, seed);
  } else if (preset === "torn-strip") {
    drawTornStrip(ctx, canvas.width, canvas.height, r, g, b, seed, 1.0);
  } else if (preset === "jagged-scrap") {
    drawTornStrip(ctx, canvas.width, canvas.height, r, g, b, seed + 557, 1.9);
  } else if (preset === "masking-tape") {
    drawMaskingTape(ctx, canvas.width, canvas.height, r, g, b, seed);
  } else {
    drawInkBrush(ctx, canvas.width, canvas.height, r, g, b, seed);
  }

  TEXTURE_CACHE.set(key, canvas);
  return canvas;
}

function addPaperGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  seed: number,
  grainStrength: number
): void {
  // Composite subtle fibrous noise strictly inside the drawn cutout alpha
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";

  // Subtle woven paper cross-hatch texture
  const step = 4;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const n = hashSigned(seed, x, y);
      if (Math.abs(n) < 0.25) continue;
      const delta = Math.round(n * 30 * grainStrength);
      const nr = Math.max(0, Math.min(255, r + delta));
      const ng = Math.max(0, Math.min(255, g + delta));
      const nb = Math.max(0, Math.min(255, b + delta));
      ctx.fillStyle = `rgba(${nr},${ng},${nb},${(0.18 * grainStrength).toFixed(3)})`;
      ctx.fillRect(x, y, step, step);
    }
  }

  // Soft edge shading gradient for physical depth when overlapping adjacent tiles
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "rgba(255,255,255,0.14)");
  grad.addColorStop(0.5, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.14)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawPaperTile(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  seed: number
): void {
  const pad = 12;
  const x0 = pad + hashUnit(seed, 1) * 6;
  const y0 = pad + hashUnit(seed, 2) * 6;
  const x1 = w - pad - hashUnit(seed, 3) * 6;
  const y1 = h - pad - hashUnit(seed, 4) * 6;

  // Hand-cut polygon with subtle corner chamfer / deckled micro-edges
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.26)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;

  ctx.beginPath();
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + hashSigned(seed, i, 11) * 2.4;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + hashSigned(seed, i, 22) * 2.4;
    const y = y0 + (y1 - y0) * t;
    ctx.lineTo(x, y);
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x1 - (x1 - x0) * t;
    const y = y1 + hashSigned(seed, i, 33) * 2.4;
    ctx.lineTo(x, y);
  }
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x0 + hashSigned(seed, i, 44) * 2.4;
    const y = y1 - (y1 - y0) * t;
    ctx.lineTo(x, y);
  }
  ctx.closePath();

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fill();
  ctx.restore();

  addPaperGrain(ctx, w, h, r, g, b, seed, 1.15);
}

function drawTornStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  seed: number,
  roughness: number
): void {
  const padX = 12;
  const padY = 14;
  const x0 = padX;
  const x1 = w - padX;
  const y0 = padY;
  const y1 = h - padY;

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 1.5;
  ctx.shadowOffsetY = 2.5;

  ctx.beginPath();
  const hSteps = 44;
  const vSteps = 18;
  const ampY = 4.5 * roughness;
  const ampX = 3.2 * roughness;

  // Top deckled torn edge
  for (let i = 0; i <= hSteps; i++) {
    const t = i / hSteps;
    const x = x0 + (x1 - x0) * t;
    const jitter = hashSigned(seed, i, 101) * ampY + Math.sin(t * 23 + seed) * (ampY * 0.28);
    const y = y0 + jitter;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  // Right torn edge
  for (let i = 1; i <= vSteps; i++) {
    const t = i / vSteps;
    const x = x1 + hashSigned(seed, i, 202) * ampX;
    const y = y0 + (y1 - y0) * t;
    ctx.lineTo(x, y);
  }
  // Bottom deckled torn edge
  for (let i = 1; i <= hSteps; i++) {
    const t = i / hSteps;
    const x = x1 - (x1 - x0) * t;
    const jitter = hashSigned(seed, i, 303) * ampY + Math.cos(t * 19 + seed) * (ampY * 0.28);
    const y = y1 + jitter;
    ctx.lineTo(x, y);
  }
  // Left torn edge
  for (let i = 1; i < vSteps; i++) {
    const t = i / vSteps;
    const x = x0 + hashSigned(seed, i, 404) * ampX;
    const y = y1 - (y1 - y0) * t;
    ctx.lineTo(x, y);
  }
  ctx.closePath();

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fill();
  ctx.restore();

  addPaperGrain(ctx, w, h, r, g, b, seed, 0.95);
}

function drawMaskingTape(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  seed: number
): void {
  const padX = 16;
  const padY = 18;
  const x0 = padX;
  const x1 = w - padX;
  const y0 = padY;
  const y1 = h - padY;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0 + 4, y0);
  ctx.lineTo(x1 - 2, y0 + 2);
  // Jagged torn right tape edge
  const teeth = 10;
  for (let i = 1; i <= teeth; i++) {
    const t = i / teeth;
    const tooth = (i % 2 === 0 ? 5 : -5) + hashSigned(seed, i, 51) * 3;
    ctx.lineTo(x1 + tooth, y0 + (y1 - y0) * t);
  }
  ctx.lineTo(x0 + 2, y1 - 1);
  // Jagged torn left tape edge
  for (let i = teeth - 1; i >= 1; i--) {
    const t = i / teeth;
    const tooth = (i % 2 === 0 ? -5 : 5) + hashSigned(seed, i, 71) * 3;
    ctx.lineTo(x0 + tooth, y0 + (y1 - y0) * t);
  }
  ctx.closePath();

  ctx.fillStyle = `rgba(${r},${g},${b},0.84)`;
  ctx.fill();

  // Translucent crinkle sheen lines
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const sx = x0 + hashUnit(seed, i, 91) * (x1 - x0);
    ctx.beginPath();
    ctx.moveTo(sx, y0);
    ctx.lineTo(sx + hashSigned(seed, i, 99) * 28, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawInkBrush(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  seed: number
): void {
  const padX = 14;
  const cy = h / 2;
  ctx.save();
  ctx.fillStyle = `rgb(${r},${g},${b})`;

  // Layered bristle strokes for authentic dry-brush texture
  const bristles = 18;
  for (let i = 0; i < bristles; i++) {
    const frac = i / (bristles - 1) - 0.5;
    const yCenter = cy + frac * (h * 0.62) + hashSigned(seed, i, 12) * 4;
    const thickness = Math.max(4, (h / bristles) * (1.2 + hashUnit(seed, i, 24) * 0.9));
    const left = padX + hashUnit(seed, i, 36) * 24;
    const right = w - padX - hashUnit(seed, i, 48) * 26;
    ctx.globalAlpha = 0.72 + hashUnit(seed, i, 60) * 0.28;
    ctx.beginPath();
    ctx.ellipse((left + right) / 2, yCenter, Math.max(10, (right - left) / 2), thickness / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
