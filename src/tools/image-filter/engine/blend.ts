/*
 * Blend modes (W3C Compositing and Blending Level 1, separable modes) for stacking filter layers.
 * Each mode is a 256×256 lookup table, built on first use, so blending costs one lookup per channel.
 */
import type { Img } from './types';

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | 'difference' | 'darken' | 'lighten';

export const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft light' },
  { value: 'hard-light', label: 'Hard light' },
  { value: 'difference', label: 'Difference' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
];

const screen = (a: number, b: number) => a + b - a * b;
const hardLight = (a: number, b: number) => (b <= 0.5 ? a * 2 * b : screen(a, 2 * b - 1));

/** B(backdrop, source) for 0–1 values, as the W3C spec defines it. */
export const blendChannel = (mode: BlendMode, a: number, b: number): number => {
  switch (mode) {
    case 'multiply':
      return a * b;
    case 'screen':
      return screen(a, b);
    case 'overlay':
      return hardLight(b, a);
    case 'hard-light':
      return hardLight(a, b);
    case 'soft-light': {
      if (b <= 0.5) return a - (1 - 2 * b) * a * (1 - a);
      const D = a <= 0.25 ? ((16 * a - 12) * a + 4) * a : Math.sqrt(a);
      return a + (2 * b - 1) * (D - a);
    }
    case 'difference':
      return Math.abs(a - b);
    case 'darken':
      return Math.min(a, b);
    case 'lighten':
      return Math.max(a, b);
    default:
      return b;
  }
};

const tables = new Map<BlendMode, Uint8Array>();
const tableFor = (mode: BlendMode) => {
  let t = tables.get(mode);
  if (!t) {
    t = new Uint8Array(65536);
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) t[(a << 8) | b] = Math.round(255 * blendChannel(mode, a / 255, b / 255));
    tables.set(mode, t);
  }
  return t;
};

/**
 * Puts `top` over `base` (same size) with a blend mode, an opacity (0–1) and an optional mask
 * (one 0–1 value per pixel). Returns a new image; neither input changes.
 */
export const composite = (base: Img, top: Img, mode: BlendMode, opacity: number, mask: Float32Array | null = null): Img => {
  const out = new Uint8ClampedArray(base.data);
  if (opacity <= 0) return { width: base.width, height: base.height, data: out };
  const a = base.data;
  const b = top.data;
  const t = tableFor(mode);
  for (let i = 0, p = 0; i < a.length; i += 4, p++) {
    const k = mask ? opacity * mask[p] : opacity;
    if (k <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const v = mode === 'normal' ? b[i + c] : t[(a[i + c] << 8) | b[i + c]];
      out[i + c] = a[i + c] + (v - a[i + c]) * k;
    }
    // a filter may change transparency (for example a frame or a cut-out): follow it as far as it shows
    out[i + 3] = a[i + 3] + (b[i + 3] - a[i + 3]) * k;
  }
  return { width: base.width, height: base.height, data: out };
};
