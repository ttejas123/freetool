/*
 * Non-destructive mask refinement. The engine's mask (AI, chroma key, colour…) is never changed;
 * every setting here is re-applied to it, in this order:
 *
 *   edge-aware refinement → threshold & softness → smoothing → fill holes → remove specks
 *   → grow / shrink → feather → invert → opacity
 *
 * Manual brush and selection edits are applied after all of this (see edits.ts), so changing a
 * slider later never throws away hand-painted fixes.
 *
 * Distances are in pixels of the ORIGINAL image; `scale` converts them to the working copy.
 */
import type { Alpha, Raster } from './types';
import { clamp, clamp255 } from './types';
import { fromFloat, gaussBlur, grayOf, toFloat } from './filters';
import { guidedFilter, guidedParams } from './guided';
import { fillHoles, removeIslands } from './regions';
import { distanceTo } from './distance';
import { backgroundColour, decontaminate, despill } from './matte';

export type HoleMode = 'off' | 'small' | 'all';

export interface Refine {
  /** Edge-aware (guided filter) refinement radius, px. 0 = off. Small radii (2–4) work best (measured). */
  edgeAware: number;
  /** 0–100: how closely the edge follows fine texture such as hair. */
  detail: number;
  /** 0–100: where the mask is cut (higher keeps less). */
  threshold: number;
  /** 0–100: width of the soft range around the threshold (0 hard edge, 100 keeps the raw matte). */
  softness: number;
  /** Smoothing of jagged outlines, px. */
  smooth: number;
  holes: HoleMode;
  /** Remove separate bits smaller than this share of the image, % (0–5). */
  specks: number;
  keepLargest: boolean;
  /** Grow (+) or shrink (−) the subject, px. */
  shift: number;
  /** Soften the final edge, px. */
  feather: number;
  invert: boolean;
  /** Subject opacity, %. */
  opacity: number;
  /** Edge colour decontamination, %. */
  decontaminate: number;
  /** Colour spill suppression, %. */
  despill: number;
  despillArea: 'edges' | 'all';
  /** Spill colour; 'auto' uses the removed background's average colour. */
  spillColor: string;
}

export const DEFAULT_REFINE: Refine = {
  edgeAware: 0,
  detail: 85,
  threshold: 50,
  softness: 60,
  smooth: 0,
  holes: 'off',
  specks: 0.05,
  keepLargest: false,
  shift: 0,
  feather: 0,
  invert: false,
  opacity: 100,
  decontaminate: 0,
  despill: 0,
  despillArea: 'edges',
  spillColor: 'auto',
};

export const REFINE_LIMITS = {
  edgeAware: { min: 0, max: 20, step: 1 },
  detail: { min: 0, max: 100, step: 1 },
  threshold: { min: 1, max: 99, step: 1 },
  softness: { min: 0, max: 100, step: 1 },
  smooth: { min: 0, max: 20, step: 1 },
  specks: { min: 0, max: 5, step: 0.05 },
  shift: { min: -40, max: 40, step: 1 },
  feather: { min: 0, max: 40, step: 1 },
  opacity: { min: 0, max: 100, step: 1 },
  decontaminate: { min: 0, max: 100, step: 1 },
  despill: { min: 0, max: 100, step: 1 },
} as const;

const num = (v: unknown, k: keyof typeof REFINE_LIMITS, fallback: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  const { min, max, step } = REFINE_LIMITS[k];
  return clamp(Math.round(n / step) * step, min, max);
};
const HEX = /^#[0-9a-f]{6}$/i;

/** Validate settings from storage or a project file; unknown or broken values fall back to defaults. */
export const normalizeRefine = (raw: unknown, base: Refine = DEFAULT_REFINE): Refine => {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    edgeAware: num(r.edgeAware, 'edgeAware', base.edgeAware),
    detail: num(r.detail, 'detail', base.detail),
    threshold: num(r.threshold, 'threshold', base.threshold),
    softness: num(r.softness, 'softness', base.softness),
    smooth: num(r.smooth, 'smooth', base.smooth),
    holes: r.holes === 'small' || r.holes === 'all' || r.holes === 'off' ? r.holes : base.holes,
    specks: num(r.specks, 'specks', base.specks),
    keepLargest: typeof r.keepLargest === 'boolean' ? r.keepLargest : base.keepLargest,
    shift: num(r.shift, 'shift', base.shift),
    feather: num(r.feather, 'feather', base.feather),
    invert: typeof r.invert === 'boolean' ? r.invert : base.invert,
    opacity: num(r.opacity, 'opacity', base.opacity),
    decontaminate: num(r.decontaminate, 'decontaminate', base.decontaminate),
    despill: num(r.despill, 'despill', base.despill),
    despillArea: r.despillArea === 'all' ? 'all' : r.despillArea === 'edges' ? 'edges' : base.despillArea,
    spillColor: r.spillColor === 'auto' || (typeof r.spillColor === 'string' && HEX.test(r.spillColor)) ? (r.spillColor as string) : base.spillColor,
  };
};

/** Threshold & softness as a ramp: values below `lo` vanish, above `hi` become solid. */
export const ramp = (threshold: number, softness: number) => {
  const t = threshold / 100;
  const half = Math.max(0.0005, softness / 200);
  return { lo: Math.max(0, t - half), hi: Math.min(1, t + half) };
};

const applyRamp = (f: Float32Array, lo: number, hi: number) => {
  const k = 1 / Math.max(1e-6, hi - lo);
  for (let i = 0; i < f.length; i++) f[i] = f[i] <= lo ? 0 : f[i] >= hi ? 1 : (f[i] - lo) * k;
};

/**
 * Grow (r > 0) or shrink (r < 0) by a true circular radius, keeping an anti-aliased edge.
 * Distances run between pixel centres; the edge itself lies half a pixel from the last solid one.
 */
export const shiftMask = (a: Alpha, r: number): Alpha => {
  if (!r) return a;
  const { width: w, height: h, data } = a;
  const out = new Uint8Array(data.length);
  if (r > 0) {
    const dist = distanceTo(w, h, (i) => data[i] >= 128);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(data[i], clamp255(clamp(r - dist[i] + 1, 0, 1) * 255));
  } else {
    const R = -r;
    const dist = distanceTo(w, h, (i) => data[i] < 128);
    for (let i = 0; i < out.length; i++) out[i] = Math.min(data[i], clamp255(clamp(dist[i] - R, 0, 1) * 255));
  }
  return { width: w, height: h, data: out };
};

/** Refined mask from the engine's mask. `guide` (grey 0–1) is computed from `image` when not given. */
export const refineMask = (base: Alpha, image: Raster, s: Refine, scale = 1, guide?: Float32Array): Alpha => {
  const { width: w, height: h } = base;
  let f = toFloat(base);

  if (s.edgeAware > 0) {
    const I = guide ?? grayOf(image);
    const { r, eps } = guidedParams(Math.max(1, s.edgeAware * scale), s.detail);
    f = guidedFilter(I, f, w, h, r, eps);
    for (let i = 0; i < f.length; i++) f[i] = f[i] < 0 ? 0 : f[i] > 1 ? 1 : f[i];
  }

  const { lo, hi } = ramp(s.threshold, s.softness);
  if (lo > 0 || hi < 1) applyRamp(f, lo, hi);

  if (s.smooth > 0) {
    gaussBlur(f, w, h, s.smooth * scale);
    applyRamp(f, 0.3, 0.7);
  }

  let a = fromFloat(f, w, h);
  if (s.holes !== 'off') a = fillHoles(a, s.holes === 'small' ? w * h * 0.01 : Infinity);
  if (s.keepLargest || s.specks > 0) a = removeIslands(a, (s.specks / 100) * w * h, s.keepLargest);
  if (s.shift) a = shiftMask(a, s.shift * scale);
  if (s.feather > 0) {
    const g = toFloat(a);
    gaussBlur(g, w, h, s.feather * scale);
    a = fromFloat(g, w, h);
  }
  if (s.invert || s.opacity < 100) {
    const k = s.opacity / 100;
    const d = a.data;
    for (let i = 0; i < d.length; i++) d[i] = clamp255((s.invert ? 255 - d[i] : d[i]) * k);
  }
  return a;
};

const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Colour clean-up for the final mask (after manual edits): decontamination, then spill suppression.
 * `keyHint` is the chroma key colour when that engine is used (the best spill colour).
 */
export const cleanColours = (image: Raster, final: Alpha, s: Refine, scale = 1, keyHint: string | null = null): Raster => {
  let out: Raster = image;
  if (s.decontaminate > 0) out = decontaminate(out, final, s.decontaminate / 100, Math.max(4, Math.round(24 * scale)));
  if (s.despill > 0) {
    const key = s.spillColor !== 'auto' ? hexRgb(s.spillColor) : keyHint ? hexRgb(keyHint) : backgroundColour(image, final);
    if (key) out = despill(out, final, key, s.despill / 100, s.despillArea, Math.max(3, Math.round(16 * scale)));
  }
  return out;
};

/** Which settings change the colours (not just the mask). */
export const touchesColour = (s: Refine) => s.decontaminate > 0 || s.despill > 0;
