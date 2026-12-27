/*
 * Building blocks: box and Gaussian blur, resizing, grey guides. All O(pixels) with running sums,
 * so a radius of 50 costs the same as a radius of 1.
 */
import type { Alpha, Raster } from './types';
import { clamp255 } from './types';

/** Box blur along rows then columns, in place on a float buffer (edges clamp). */
export const boxBlur = (src: Float32Array, w: number, h: number, r: number, tmp = new Float32Array(src.length)): Float32Array => {
  r = Math.floor(r);
  if (r < 1) return src;
  const n = 2 * r + 1;
  // rows: src → tmp
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[row + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / n;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  // columns: tmp → src
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      src[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return src;
};

/** Mean over a (2r+1)² window: a new array (the input is kept). */
export const boxMean = (src: Float32Array, w: number, h: number, r: number, tmp?: Float32Array) => boxBlur(Float32Array.from(src), w, h, r, tmp as Float32Array<ArrayBuffer> | undefined);

/** Gaussian blur (three box passes, sigma ≈ radius / 2), in place. */
export const gaussBlur = (src: Float32Array, w: number, h: number, radius: number, tmp = new Float32Array(src.length)) => {
  if (radius < 0.5) return src;
  const sigma = radius / 2;
  // box sizes for 3 passes (Kovesi): ideal width for the given sigma
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  for (let i = 0; i < 3; i++) boxBlur(src, w, h, ((i < m ? wl : wu) - 1) / 2, tmp);
  return src;
};

export const toFloat = (a: Alpha): Float32Array => {
  const f = new Float32Array(a.data.length);
  for (let i = 0; i < f.length; i++) f[i] = a.data[i] / 255;
  return f;
};

export const fromFloat = (f: Float32Array, w: number, h: number): Alpha => {
  const data = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) data[i] = clamp255(f[i] * 255);
  return { width: w, height: h, data };
};

/** Luminance 0–1 of each pixel (the guide image for edge-aware filters). */
export const grayOf = (r: Raster): Float32Array => {
  const n = r.width * r.height;
  const g = new Float32Array(n);
  const d = r.data;
  for (let i = 0; i < n; i++) g[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
  return g;
};

/** Bilinear sample of a float map at fractional coordinates (edges clamp). */
const bilinear = (src: Float32Array | Uint8Array, w: number, h: number, fx: number, fy: number) => {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const a = src[y0 * w + x0] + (src[y0 * w + x1] - src[y0 * w + x0]) * tx;
  const b = src[y1 * w + x0] + (src[y1 * w + x1] - src[y1 * w + x0]) * tx;
  return a + (b - a) * ty;
};

/** Resize a single-channel float map with bilinear sampling (pixel centres aligned). */
export const resizeFloat = (src: Float32Array, w: number, h: number, W: number, H: number): Float32Array => {
  if (w === W && h === H) return src.slice();
  const out = new Float32Array(W * H);
  if (W < w / 2 || H < h / 2) {
    // shrinking a lot: average whole blocks so nothing is skipped
    const sx = w / W;
    const sy = h / H;
    for (let y = 0; y < H; y++) {
      const ya = Math.floor(y * sy);
      const yb = Math.max(ya + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < W; x++) {
        const xa = Math.floor(x * sx);
        const xb = Math.max(xa + 1, Math.floor((x + 1) * sx));
        let acc = 0;
        for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) acc += src[yy * w + xx];
        out[y * W + x] = acc / ((yb - ya) * (xb - xa));
      }
    }
    return out;
  }
  const kx = w / W;
  const ky = h / H;
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * ky - 0.5;
    for (let x = 0; x < W; x++) out[y * W + x] = bilinear(src, w, h, (x + 0.5) * kx - 0.5, fy);
  }
  return out;
};

export const resizeAlpha = (a: Alpha, W: number, H: number): Alpha => {
  if (a.width === W && a.height === H) return { width: W, height: H, data: a.data.slice() };
  return fromFloat(resizeFloat(toFloat(a), a.width, a.height, W, H), W, H);
};

/** Resize RGBA pixels (area average when shrinking, bilinear when enlarging). Colour is weighted by alpha. */
export const resizeRaster = (r: Raster, W: number, H: number): Raster => {
  const { width: w, height: h } = r;
  if (w === W && h === H) return { width: W, height: H, data: r.data.slice() };
  const n = w * h;
  const out = new Uint8ClampedArray(W * H * 4);
  const ch = new Float32Array(n);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = r.data[i * 4 + 3] / 255;
  const ra = resizeFloat(a, w, h, W, H);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) ch[i] = r.data[i * 4 + c] * a[i];
    const rc = resizeFloat(ch, w, h, W, H);
    for (let i = 0; i < W * H; i++) out[i * 4 + c] = ra[i] > 1e-4 ? rc[i] / ra[i] : 0;
  }
  for (let i = 0; i < W * H; i++) out[i * 4 + 3] = clamp255(ra[i] * 255);
  return { width: W, height: H, data: out };
};

/** Size that fits inside `max` on the long side, keeping the shape. */
export const fitSize = (w: number, h: number, max: number) => {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
};
