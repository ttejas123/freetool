/*
 * Connected regions of a mask: fill holes inside the subject, remove small specks, keep the main
 * subject. A pixel counts as "subject" when its alpha is at least half (128).
 */
import type { Alpha } from './types';

const SOLID = 128;

/**
 * Label 8-connected regions where `on(i)` is true. Returns labels (0 = off, 1…n) and each region's
 * pixel count (index 0 unused). Iterative flood fill, so big images can't overflow the stack.
 */
export const labelRegions = (w: number, h: number, on: (i: number) => boolean, eight = true) => {
  const labels = new Int32Array(w * h);
  const sizes: number[] = [0];
  const touchesEdge: boolean[] = [false];
  const stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (labels[start] || !on(start)) continue;
    const id = ++next;
    let top = 0;
    let size = 0;
    let edge = false;
    stack[top++] = start;
    labels[start] = id;
    while (top) {
      const i = stack[--top];
      size++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (!eight && dx && dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (!labels[j] && on(j)) {
            labels[j] = id;
            stack[top++] = j;
          }
        }
      }
    }
    sizes.push(size);
    touchesEdge.push(edge);
  }
  return { labels, sizes, touchesEdge, count: next };
};

/**
 * Fill transparent areas that are completely enclosed by the subject. `maxArea` (pixels) leaves
 * larger enclosed gaps alone, e.g. the space inside a handle or between an arm and the body.
 */
export const fillHoles = (a: Alpha, maxArea = Infinity): Alpha => {
  const { width: w, height: h } = a;
  const src = a.data;
  // holes: 4-connected background regions that don't reach the image border
  const r = labelRegions(w, h, (i) => src[i] < SOLID, false);
  const out = src.slice();
  for (let i = 0; i < out.length; i++) {
    const l = r.labels[i];
    if (l && !r.touchesEdge[l] && r.sizes[l] <= maxArea) out[i] = 255;
  }
  return { width: w, height: h, data: out };
};

/** Remove subject regions smaller than `minArea` pixels; with `keepLargest`, only the biggest stays. */
export const removeIslands = (a: Alpha, minArea: number, keepLargest = false): Alpha => {
  const { width: w, height: h } = a;
  const src = a.data;
  const r = labelRegions(w, h, (i) => src[i] >= SOLID);
  if (!r.count) return { width: w, height: h, data: src.slice() };
  let biggest = 1;
  for (let l = 2; l <= r.count; l++) if (r.sizes[l] > r.sizes[biggest]) biggest = l;
  const drop = new Uint8Array(r.count + 1);
  for (let l = 1; l <= r.count; l++) drop[l] = keepLargest ? (l !== biggest ? 1 : 0) : r.sizes[l] < minArea ? 1 : 0;
  // soft edge pixels (alpha < 128) belong to the solid region they touch; clear the ones next to dropped regions
  const out = src.slice();
  for (let i = 0; i < out.length; i++) {
    const l = r.labels[i];
    if (l) {
      if (drop[l]) out[i] = 0;
      continue;
    }
    if (!src[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    let found = 0;
    for (let rad = 1; rad <= 3 && !found; rad++) {
      for (let dy = -rad; dy <= rad && !found; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const lj = r.labels[yy * w + xx];
          if (lj) {
            found = lj;
            break;
          }
        }
      }
    }
    // a faint pixel with no solid neighbour is dust when we are cleaning up
    if ((found && drop[found]) || (!found && (keepLargest || minArea > 1))) out[i] = 0;
  }
  return { width: w, height: h, data: out };
};

/** Bounding box of pixels with alpha ≥ `min`, or null for an empty mask. */
export const bounds = (a: Alpha, min = 1) => {
  const { width: w, height: h, data } = a;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (data[row + x] >= min) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};
