/*
 * Masks: where a filter layer applies. A mask is a shape (whole photo, rectangle, ellipse, radial or
 * linear gradient, polygon, colour range or the subject), then brush strokes that paint the effect
 * back in or erase it, then expand/contract, feather and opacity. All positions are fractions of
 * the photo and sizes are "pixels on a 1000 px photo", so the preview and the full-size export
 * match. Pure functions: they run in the worker and in Node tests.
 */
import type { Img } from './types';
import { blurPlane, hexRgb } from './util';

export type MaskShape =
  | { kind: 'all' }
  /** Nothing selected: a start for brush-only masks. */
  | { kind: 'none' }
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  /** 1 inside `inner` (0–1 of the radius), fading to 0 at the edge. */
  | { kind: 'radial'; cx: number; cy: number; rx: number; ry: number; inner: number }
  /** 1 at the start point, fading to 0 at the end point. */
  | { kind: 'linear'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'polygon'; points: [number, number][] }
  /** Pixels near a colour: `tolerance` and `softness` are OKLab-like distances × 100. */
  | { kind: 'color'; color: string; tolerance: number; softness: number }
  | { kind: 'subject' };

export interface Stroke {
  mode: 'paint' | 'erase';
  /** Brush diameter, fraction of the photo's long side. */
  size: number;
  /** 0–1: 1 is a hard edge. */
  hardness: number;
  /** 0–1. */
  opacity: number;
  points: [number, number][];
}

export interface MaskSpec {
  shape: MaskShape;
  invert: boolean;
  strokes: Stroke[];
  /** Grow (+) or shrink (−) the edge, pixels on a 1000 px photo. */
  expand: number;
  /** Soften the edge, pixels on a 1000 px photo. */
  feather: number;
  /** 0–1. */
  opacity: number;
}

export const NEW_MASK: MaskSpec = { shape: { kind: 'all' }, invert: false, strokes: [], expand: 0, feather: 0, opacity: 1 };

/** True when the mask lets the layer through everywhere (no work needed). */
export const isFullMask = (m: MaskSpec | undefined | null) => !m || (m.shape.kind === 'all' && !m.invert && !m.strokes.length && m.opacity >= 1);

export interface MaskContext {
  /** The photo the layer works on, for colour masks. */
  img: Img;
  /** A 0–255 subject mask of any size (from the Background Remover's AI), for subject masks. */
  subject?: { data: Uint8Array; width: number; height: number } | null;
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / Math.max(1e-9, e1 - e0)));
  return t * t * (3 - 2 * t);
};

/* ---------- shapes ---------- */

const fillPolygon = (m: Float32Array, w: number, h: number, pts: [number, number][]) => {
  if (pts.length < 3) return;
  const P = pts.map(([x, y]) => [x * w, y * h]);
  const xs: number[] = [];
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i];
      const [xj, yj] = P[j];
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5));
      const b = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) m[y * w + x] = 1;
    }
  }
};

const srgbLin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const LIN = new Float32Array(256).map((_, i) => srgbLin(i));
const oklab = (r: number, g: number, b: number): [number, number, number] => {
  const R = LIN[r];
  const G = LIN[g];
  const B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const mm = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s];
};

export const shapeMask = (shape: MaskShape, w: number, h: number, ctx?: MaskContext): Float32Array => {
  const m = new Float32Array(w * h);
  switch (shape.kind) {
    case 'all':
      m.fill(1);
      break;
    case 'none':
      break;
    case 'rect': {
      const x0 = Math.round(shape.x * w);
      const y0 = Math.round(shape.y * h);
      const x1 = Math.round((shape.x + shape.w) * w);
      const y1 = Math.round((shape.y + shape.h) * h);
      for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) m.fill(1, y * w + Math.max(0, x0), y * w + Math.min(w, x1));
      break;
    }
    case 'ellipse':
    case 'radial': {
      const inner = shape.kind === 'radial' ? Math.min(0.999, Math.max(0, shape.inner)) : 1;
      const rx = Math.max(1e-6, shape.rx * w);
      const ry = Math.max(1e-6, shape.ry * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const d = Math.hypot((x + 0.5 - shape.cx * w) / rx, (y + 0.5 - shape.cy * h) / ry);
          m[y * w + x] = shape.kind === 'ellipse' ? (d <= 1 ? 1 : 0) : 1 - smoothstep(inner, 1, d);
        }
      break;
    }
    case 'linear': {
      const dx = (shape.x1 - shape.x0) * w;
      const dy = (shape.y1 - shape.y0) * h;
      const len2 = Math.max(1e-6, dx * dx + dy * dy);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const t = ((x + 0.5 - shape.x0 * w) * dx + (y + 0.5 - shape.y0 * h) * dy) / len2;
          m[y * w + x] = 1 - smoothstep(0, 1, t);
        }
      break;
    }
    case 'polygon':
      fillPolygon(m, w, h, shape.points);
      break;
    case 'color': {
      if (!ctx) break;
      const [tr, tg, tb] = hexRgb(shape.color);
      const t = oklab(tr, tg, tb);
      const tol = shape.tolerance / 100;
      const soft = Math.max(0.002, shape.softness / 100);
      const d = ctx.img.data;
      // the photo may be a different size than the mask (it never is in the pipeline, but be safe)
      const sx = ctx.img.width / w;
      const sy = ctx.img.height / h;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (Math.min(ctx.img.height - 1, Math.floor(y * sy)) * ctx.img.width + Math.min(ctx.img.width - 1, Math.floor(x * sx))) * 4;
          const p = oklab(d[i], d[i + 1], d[i + 2]);
          const dist = Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]);
          m[y * w + x] = 1 - smoothstep(tol, tol + soft, dist);
        }
      break;
    }
    case 'subject': {
      const s = ctx?.subject;
      if (!s) break; // not found yet: nothing selected
      for (let y = 0; y < h; y++) {
        const fy = Math.min(s.height - 1, Math.max(0, ((y + 0.5) / h) * s.height - 0.5));
        const y0 = Math.floor(fy);
        const y1 = Math.min(s.height - 1, y0 + 1);
        const ty = fy - y0;
        for (let x = 0; x < w; x++) {
          const fx = Math.min(s.width - 1, Math.max(0, ((x + 0.5) / w) * s.width - 0.5));
          const x0 = Math.floor(fx);
          const x1 = Math.min(s.width - 1, x0 + 1);
          const tx = fx - x0;
          const v = (s.data[y0 * s.width + x0] * (1 - tx) + s.data[y0 * s.width + x1] * tx) * (1 - ty) + (s.data[y1 * s.width + x0] * (1 - tx) + s.data[y1 * s.width + x1] * tx) * ty;
          m[y * w + x] = v / 255;
        }
      }
      break;
    }
  }
  return m;
};

/* ---------- brush ---------- */

/** One stroke as a 0–1 coverage plane (dabs along the path, the strongest dab wins). */
export const strokeMask = (s: Stroke, w: number, h: number): Float32Array => {
  const m = new Float32Array(w * h);
  const r = Math.max(0.5, (s.size * Math.max(w, h)) / 2);
  const hard = Math.min(1, Math.max(0, s.hardness));
  const dab = (cx: number, cy: number) => {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
        if (d >= 1) continue;
        const v = d <= hard ? 1 : 1 - (d - hard) / (1 - hard);
        if (v > m[y * w + x]) m[y * w + x] = v;
      }
  };
  const pts = s.points.map(([x, y]) => [x * w, y * h] as const);
  if (pts.length === 1) dab(pts[0][0], pts[0][1]);
  const step = Math.max(0.5, r / 4);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) dab(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  return m;
};

/* ---------- edges ---------- */

/**
 * Maximum over a window of 2r+1 along one line (van Herk / Gil-Werman: three passes, whatever r).
 * Reads `len` values from src at offset + i·stride and writes them to dst the same way.
 */
const lineMax = (src: Float32Array, dst: Float32Array, offset: number, stride: number, len: number, r: number, g: Float32Array, h: Float32Array) => {
  const k = 2 * r + 1;
  for (let i = 0; i < len; i++) {
    const v = src[offset + i * stride];
    g[i] = i % k === 0 ? v : Math.max(g[i - 1], v);
  }
  for (let i = len - 1; i >= 0; i--) {
    const v = src[offset + i * stride];
    h[i] = i === len - 1 || (i + 1) % k === 0 ? v : Math.max(h[i + 1], v);
  }
  for (let i = 0; i < len; i++) {
    const a = Math.max(0, i - r);
    const b = Math.min(len - 1, i + r);
    // the window [a, b] spans at most two blocks: the end of one (h[a]) and the start of the next (g[b])
    dst[offset + i * stride] = Math.floor(a / k) === Math.floor(b / k) ? maxRange(src, offset, stride, a, b) : Math.max(h[a], g[b]);
  }
};
const maxRange = (src: Float32Array, offset: number, stride: number, a: number, b: number) => {
  let v = 0;
  for (let i = a; i <= b; i++) if (src[offset + i * stride] > v) v = src[offset + i * stride];
  return v;
};
/** Maximum over a (2r+1)² square: a square dilation. */
const maxFilter = (src: Float32Array, w: number, h: number, r: number) => {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = Math.max(w, h);
  const g = new Float32Array(n);
  const hh = new Float32Array(n);
  for (let y = 0; y < h; y++) lineMax(src, tmp, y * w, 1, w, r, g, hh);
  for (let x = 0; x < w; x++) lineMax(tmp, out, x, w, h, r, g, hh);
  return out;
};
/** Grow (r > 0) or shrink (r < 0) the selected area by about r pixels. */
export const growMask = (m: Float32Array, w: number, h: number, r: number) => {
  const n = Math.round(Math.abs(r));
  if (!n) return m;
  if (r > 0) return maxFilter(m, w, h, n);
  const inv = m.map((v) => 1 - v);
  return maxFilter(inv, w, h, n).map((v) => 1 - v);
};

/* ---------- all together ---------- */

/** The mask as one 0–1 value per pixel, for a w×h photo. */
export const buildMask = (spec: MaskSpec, w: number, h: number, ctx?: MaskContext): Float32Array => {
  const unit = Math.max(w, h) / 1000;
  let m = shapeMask(spec.shape, w, h, ctx);
  if (spec.invert) for (let i = 0; i < m.length; i++) m[i] = 1 - m[i];
  for (const s of spec.strokes) {
    const st = strokeMask(s, w, h);
    const o = Math.min(1, Math.max(0, s.opacity));
    for (let i = 0; i < m.length; i++) {
      const v = st[i] * o;
      if (!v) continue;
      m[i] = s.mode === 'paint' ? m[i] + (1 - m[i]) * v : m[i] * (1 - v);
    }
  }
  if (spec.expand) m = growMask(m, w, h, spec.expand * unit);
  if (spec.feather > 0) m = blurPlane(m, w, h, spec.feather * unit);
  if (spec.opacity < 1) for (let i = 0; i < m.length; i++) m[i] *= Math.max(0, spec.opacity);
  return m;
};
