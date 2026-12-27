/*
 * Manual edits, kept apart from the refined mask so sliders can change later without losing them.
 *
 * The edit layer stores, per pixel, a target value v and a strength w (both 0–255):
 *   final = refined · (1 − w) + v · w
 * Erasing paints v = 0, restoring paints v = 255, the refine brush paints the edge-aware mask.
 * Painting with strength s over an existing edit composes exactly:
 *   w' = 1 − (1 − w)(1 − s),   v' = (v·w·(1 − s) + t·s) / w'
 *
 * A stroke never adds up past the brush opacity (dabs overlap): each stroke keeps the highest
 * coverage per pixel and is re-applied to the layer as it was when the stroke started.
 */
import type { Alpha, Point, Raster, Rect } from './types';
import { clamp255 } from './types';
import { colourDistance } from './chroma';

export interface EditLayer {
  width: number;
  height: number;
  value: Uint8Array;
  weight: Uint8Array;
}

export const editLayer = (width: number, height: number): EditLayer => ({ width, height, value: new Uint8Array(width * height), weight: new Uint8Array(width * height) });

export const hasEdits = (e: EditLayer) => {
  for (let i = 0; i < e.weight.length; i++) if (e.weight[i]) return true;
  return false;
};

/** Refined mask + edits → the final mask, optionally only inside `rect`. Writes into `out`. */
export const applyEdits = (refined: Alpha, e: EditLayer, out: Uint8Array = new Uint8Array(refined.data.length), rect?: Rect): Uint8Array => {
  const { width: w } = refined;
  const x0 = rect ? rect.x : 0;
  const y0 = rect ? rect.y : 0;
  const x1 = rect ? rect.x + rect.w : w;
  const y1 = rect ? rect.y + rect.h : refined.height;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const k = e.weight[i];
      out[i] = k ? clamp255((refined.data[i] * (255 - k) + e.value[i] * k) / 255) : refined.data[i];
    }
  }
  return out;
};

/* ---------- undo patches ---------- */

export interface LayerPatch {
  rect: Rect;
  beforeV: Uint8Array;
  beforeW: Uint8Array;
  afterV: Uint8Array;
  afterW: Uint8Array;
}

const copyRect = (src: Uint8Array, w: number, r: Rect) => {
  const out = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) out.set(src.subarray((r.y + y) * w + r.x, (r.y + y) * w + r.x + r.w), y * r.w);
  return out;
};
const pasteRect = (dst: Uint8Array, w: number, r: Rect, data: Uint8Array) => {
  for (let y = 0; y < r.h; y++) dst.set(data.subarray(y * r.w, (y + 1) * r.w), (r.y + y) * w + r.x);
};

export const patchBytes = (p: LayerPatch) => p.rect.w * p.rect.h * 4;

/** Revert (undo) or re-apply (redo) a patch on the layer. */
export const applyPatch = (e: EditLayer, p: LayerPatch, dir: 'undo' | 'redo') => {
  pasteRect(e.value, e.width, p.rect, dir === 'undo' ? p.beforeV : p.afterV);
  pasteRect(e.weight, e.width, p.rect, dir === 'undo' ? p.beforeW : p.afterW);
};

/* ---------- painting ---------- */

export interface Brush {
  /** Radius in working-copy pixels. */
  radius: number;
  /** 0–100: share of the radius that is fully solid. */
  hardness: number;
  /** 0–100. */
  opacity: number;
  /** Extra soft edge outside the radius, px. */
  feather: number;
}

/** A stroke in progress (or a one-shot fill from a selection). */
export class Stroke {
  readonly layer: EditLayer;
  /** Target per pixel: a constant (0 erase, 255 restore) or a map (refine brush). */
  private target: number | Uint8Array;
  private cover: Float32Array;
  private startV: Uint8Array;
  private startW: Uint8Array;
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -1;
  private y1 = -1;
  private last: Point | null = null;

  constructor(layer: EditLayer, target: number | Uint8Array) {
    this.layer = layer;
    this.target = target;
    this.cover = new Float32Array(layer.width * layer.height);
    this.startV = layer.value.slice();
    this.startW = layer.weight.slice();
  }

  /** The rectangle touched so far, or null. */
  get bounds(): Rect | null {
    return this.x1 < 0 ? null : { x: this.x0, y: this.y0, w: this.x1 - this.x0 + 1, h: this.y1 - this.y0 + 1 };
  }

  private grow(x0: number, y0: number, x1: number, y1: number) {
    this.x0 = Math.min(this.x0, x0);
    this.y0 = Math.min(this.y0, y0);
    this.x1 = Math.max(this.x1, x1);
    this.y1 = Math.max(this.y1, y1);
  }

  /** Re-apply coverage × opacity in a rectangle on top of the layer as it was at the start. */
  private commit(x0: number, y0: number, x1: number, y1: number, opacity: number) {
    const { width: w, value, weight } = this.layer;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const s = this.cover[i] * opacity;
        if (s <= 0) continue;
        const ow = this.startW[i] / 255;
        const ov = this.startV[i];
        const t = typeof this.target === 'number' ? this.target : this.target[i];
        const nw = 1 - (1 - ow) * (1 - s);
        weight[i] = clamp255(nw * 255);
        value[i] = nw > 0 ? clamp255((ov * ow * (1 - s) + t * s) / nw) : 0;
      }
    }
  }

  /** One round dab. */
  dab(cx: number, cy: number, b: Brush) {
    const { width: w, height: h } = this.layer;
    const R = Math.max(0.5, b.radius) + Math.max(0, b.feather);
    const solid = Math.max(0, b.radius) * (b.hardness / 100);
    const x0 = Math.max(0, Math.floor(cx - R));
    const y0 = Math.max(0, Math.floor(cy - R));
    const x1 = Math.min(w - 1, Math.ceil(cx + R));
    const y1 = Math.min(h - 1, Math.ceil(cy + R));
    if (x1 < x0 || y1 < y0) return;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d >= R) continue;
        // solid core, then a smooth fall-off to the edge (cosine)
        const f = d <= solid ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (d - solid)) / Math.max(0.5, R - solid));
        const i = y * w + x;
        if (f > this.cover[i]) this.cover[i] = f;
      }
    }
    this.commit(x0, y0, x1, y1, b.opacity / 100);
    this.grow(x0, y0, x1, y1);
  }

  /** Dabs along a line from the last point, spaced at a quarter of the radius. */
  lineTo(x: number, y: number, b: Brush) {
    const from = this.last;
    this.last = [x, y];
    if (!from) return this.dab(x, y, b);
    const dist = Math.hypot(x - from[0], y - from[1]);
    const step = Math.max(0.5, b.radius / 4);
    const n = Math.max(1, Math.ceil(dist / step));
    for (let k = 1; k <= n; k++) this.dab(from[0] + ((x - from[0]) * k) / n, from[1] + ((y - from[1]) * k) / n, b);
  }

  /** Apply a soft selection (0–255 per pixel) at full strength × opacity. */
  fillSelection(sel: Alpha, opacity = 100) {
    const { width: w, height: h } = this.layer;
    let any = false;
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let i = 0; i < sel.data.length; i++) {
      const v = sel.data[i];
      if (!v) continue;
      this.cover[i] = Math.max(this.cover[i], v / 255);
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      any = true;
    }
    if (!any) return;
    this.commit(x0, y0, x1, y1, opacity / 100);
    this.grow(x0, y0, x1, y1);
  }

  /** Undo patch for everything this stroke changed, or null when it changed nothing. */
  finish(): LayerPatch | null {
    const r = this.bounds;
    if (!r) return null;
    const { width: w } = this.layer;
    return {
      rect: r,
      beforeV: copyRect(this.startV, w, r),
      beforeW: copyRect(this.startW, w, r),
      afterV: copyRect(this.layer.value, w, r),
      afterW: copyRect(this.layer.weight, w, r),
    };
  }
}

/* ---------- selections ---------- */

export type SelectOp = 'replace' | 'add' | 'subtract';

/** Combine a new shape with the current selection. */
export const combine = (current: Alpha | null, shape: Alpha, op: SelectOp): Alpha => {
  if (!current || op === 'replace') return shape;
  const out = new Uint8Array(shape.data.length);
  for (let i = 0; i < out.length; i++) out[i] = op === 'add' ? Math.max(current.data[i], shape.data[i]) : Math.max(0, current.data[i] - shape.data[i]);
  return { width: shape.width, height: shape.height, data: out };
};

export const invertSelection = (s: Alpha): Alpha => {
  const out = new Uint8Array(s.data.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - s.data[i];
  return { width: s.width, height: s.height, data: out };
};

export const isEmpty = (s: Alpha | null) => !s || !s.data.some((v) => v > 0);

export const rectSelection = (w: number, h: number, r: Rect): Alpha => {
  const data = new Uint8Array(w * h);
  const x0 = Math.max(0, Math.round(Math.min(r.x, r.x + r.w)));
  const x1 = Math.min(w, Math.round(Math.max(r.x, r.x + r.w)));
  const y0 = Math.max(0, Math.round(Math.min(r.y, r.y + r.h)));
  const y1 = Math.min(h, Math.round(Math.max(r.y, r.y + r.h)));
  for (let y = y0; y < y1; y++) data.fill(255, y * w + x0, y * w + x1);
  return { width: w, height: h, data };
};

/**
 * Filled polygon (lasso and polygon tools), even-odd rule, with 4× vertical sampling so the
 * edge is anti-aliased.
 */
export const polygonSelection = (w: number, h: number, pts: Point[]): Alpha => {
  const data = new Uint8Array(w * h);
  if (pts.length < 3) return { width: w, height: h, data };
  const acc = new Uint16Array(w);
  const SUB = 4;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const ys = Math.max(0, Math.floor(minY));
  const ye = Math.min(h - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = ys; y <= ye; y++) {
    acc.fill(0);
    for (let s = 0; s < SUB; s++) {
      const sy = y + (s + 0.5) / SUB;
      xs.length = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > sy !== yj > sy) xs.push(xi + ((sy - yi) / (yj - yi)) * (xj - xi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.round(xs[k]));
        const b = Math.min(w, Math.round(xs[k + 1]));
        for (let x = a; x < b; x++) acc[x]++;
      }
    }
    for (let x = 0; x < w; x++) if (acc[x]) data[y * w + x] = Math.round((acc[x] * 255) / SUB);
  }
  return { width: w, height: h, data };
};

/**
 * Magic wand / colour picker selection: pixels within `tolerance` (0–100) of the colour at (x, y);
 * `contiguous` keeps only the region connected to the clicked pixel.
 */
export const colourSelection = (img: Raster, x: number, y: number, tolerance: number, contiguous: boolean): Alpha => {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Uint8Array(n);
  const sx = Math.min(w - 1, Math.max(0, Math.round(x)));
  const sy = Math.min(h - 1, Math.max(0, Math.round(y)));
  const sp = (sy * w + sx) * 4;
  const [r, g, b] = [data[sp], data[sp + 1], data[sp + 2]];
  const tol = Math.max(0.5, tolerance);
  const near = (i: number) => {
    const p = i * 4;
    return colourDistance(data[p], data[p + 1], data[p + 2], r, g, b) <= tol;
  };
  if (!contiguous) {
    for (let i = 0; i < n; i++) if (near(i)) out[i] = 255;
    return { width: w, height: h, data: out };
  }
  const stack = new Int32Array(n);
  let top = 0;
  stack[top++] = sy * w + sx;
  out[sy * w + sx] = 255;
  while (top) {
    const i = stack[--top];
    const px = i % w;
    const py = (i - px) / w;
    const visit = (j: number) => {
      if (!out[j] && near(j)) {
        out[j] = 255;
        stack[top++] = j;
      }
    };
    if (px > 0) visit(i - 1);
    if (px < w - 1) visit(i + 1);
    if (py > 0) visit(i - w);
    if (py < h - 1) visit(i + w);
  }
  return { width: w, height: h, data: out };
};

/** Outline pixels of a selection (for drawing its border). */
export const selectionEdge = (s: Alpha): Uint8Array => {
  const { width: w, height: h, data } = s;
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const on = data[i] >= 128;
      if (!on) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || data[i - 1] < 128 || data[i + 1] < 128 || data[i - w] < 128 || data[i + w] < 128) edge[i] = 1;
    }
  }
  return edge;
};
