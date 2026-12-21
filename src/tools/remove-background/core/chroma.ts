/*
 * Removal without AI, for flat or keyed backgrounds:
 *   chromaKey       a key colour (green screen, blue screen…) compared on its hue/chroma, so shadows
 *                   on the screen are still removed.
 *   colourSimilarity  one or more picked colours, everywhere in the image or only the areas connected
 *                   to where you clicked (like a paint-bucket).
 *   detectBackground  the dominant colour around the image border, for suggestions.
 * All return a mask where 255 keeps the pixel and 0 removes it.
 */
import type { Alpha, Raster } from './types';
import { clamp255 } from './types';

export type RGB = [number, number, number];

export const hexToRgb = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbToHex = ([r, g, b]: RGB) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

/** YCbCr chroma of a colour (−128…128 each). */
const chromaOf = (r: number, g: number, b: number): [number, number, number] => [
  0.299 * r + 0.587 * g + 0.114 * b,
  -0.168736 * r - 0.331264 * g + 0.5 * b,
  0.5 * r - 0.418688 * g - 0.081312 * b,
];

/** Tolerance/softness (0–100) → distance band. */
const band = (tolerance: number, softness: number, scale: number) => {
  const lo = (tolerance / 100) * scale;
  const hi = lo + Math.max(0.5, (softness / 100) * scale);
  return { lo, hi };
};

const ramp = (d: number, lo: number, hi: number) => (d <= lo ? 0 : d >= hi ? 255 : clamp255(((d - lo) / (hi - lo)) * 255));

/**
 * Chroma key. Distance is measured mostly in the colour plane (Cb, Cr) with a small brightness
 * term, so dark and bright parts of an evenly coloured screen are treated alike.
 */
export const chromaKey = (img: Raster, key: RGB, tolerance: number, softness: number): Alpha => {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h);
  const [ky, kb, kr] = chromaOf(...key);
  const { lo, hi } = band(tolerance, softness, 120);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const [y, cb, cr] = chromaOf(data[p], data[p + 1], data[p + 2]);
    const d = Math.hypot(cb - kb, cr - kr) + Math.abs(y - ky) * 0.15;
    out[i] = ramp(d, lo, hi);
  }
  return { width: w, height: h, data: out };
};

/** Perceptual-ish RGB distance ("redmean"), 0…~765, scaled to about 0–100 for a full colour change. */
export const colourDistance = (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) => {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 7.65;
};

export interface ColourSample {
  /** Position in the image, 0–1 (used by connected mode). */
  x: number;
  y: number;
  color: string;
}

/**
 * Colour similarity removal. `contiguous` removes only regions connected to the sample points
 * (a flood fill that stops at colours outside the soft band).
 */
export const colourSimilarity = (img: Raster, samples: ColourSample[], tolerance: number, softness: number, contiguous: boolean): Alpha => {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Uint8Array(n).fill(255);
  if (!samples.length) return { width: w, height: h, data: out };
  const cols = samples.map((s) => hexToRgb(s.color));
  const { lo, hi } = band(tolerance, softness, 100);
  const dist = (i: number) => {
    const p = i * 4;
    let best = Infinity;
    for (const c of cols) best = Math.min(best, colourDistance(data[p], data[p + 1], data[p + 2], c[0], c[1], c[2]));
    return best;
  };
  if (!contiguous) {
    for (let i = 0; i < n; i++) out[i] = ramp(dist(i), lo, hi);
    return { width: w, height: h, data: out };
  }
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  for (const s of samples) {
    const x = Math.min(w - 1, Math.max(0, Math.round(s.x * (w - 1))));
    const y = Math.min(h - 1, Math.max(0, Math.round(s.y * (h - 1))));
    const i = y * w + x;
    if (!seen[i]) {
      seen[i] = 1;
      stack[top++] = i;
    }
  }
  while (top) {
    const i = stack[--top];
    const d = dist(i);
    out[i] = ramp(d, lo, hi);
    if (d >= hi) continue; // edge of the region: don't spread past it
    const x = i % w;
    const y = (i - x) / w;
    const visit = (j: number) => {
      if (seen[j]) return;
      seen[j] = 1;
      stack[top++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1) visit(i + w);
  }
  return { width: w, height: h, data: out };
};

export interface BackgroundGuess {
  color: string;
  /** Share of the border (0–1) with this colour, give or take a small tolerance. */
  share: number;
  /** True when the border is mostly one colour: colour removal will likely work. */
  flat: boolean;
  /** True when the colour looks like a green or blue screen. */
  screen: boolean;
}

/** Most common colour along the image border (colours rounded to 16 levels per channel). */
export const detectBackground = (img: Raster): BackgroundGuess => {
  const { width: w, height: h, data } = img;
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  const add = (x: number, y: number) => {
    const p = (y * w + x) * 4;
    if (data[p + 3] < 128) return;
    const key = ((data[p] >> 4) << 8) | ((data[p + 1] >> 4) << 4) | (data[p + 2] >> 4);
    const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++;
    c.r += data[p];
    c.g += data[p + 1];
    c.b += data[p + 2];
    counts.set(key, c);
    total++;
  };
  const step = Math.max(1, Math.floor((w + h) / 2000));
  for (let x = 0; x < w; x += step) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 0; y < h; y += step) {
    add(0, y);
    add(w - 1, y);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  if (!best || !total) return { color: '#ffffff', share: 0, flat: false, screen: false };
  const rgb: RGB = [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
  // share within a small tolerance of the winning colour
  let near = 0;
  let seen = 0;
  const count = (x: number, y: number) => {
    const p = (y * w + x) * 4;
    if (data[p + 3] < 128) return;
    seen++;
    if (colourDistance(data[p], data[p + 1], data[p + 2], ...rgb) < 12) near++;
  };
  for (let x = 0; x < w; x += step) {
    count(x, 0);
    count(x, h - 1);
  }
  for (let y = 0; y < h; y += step) {
    count(0, y);
    count(w - 1, y);
  }
  const share = seen ? near / seen : 0;
  const [r, g, b] = rgb;
  const screen = (g > 90 && g > r * 1.35 && g > b * 1.2) || (b > 90 && b > r * 1.35 && b > g * 1.15);
  return { color: rgbToHex(rgb), share, flat: share > 0.6, screen: screen && share > 0.5 };
};
