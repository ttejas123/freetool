/*
 * Colour reduction for GIF: palette by variance-based median cut on a 5-bit colour histogram,
 * then mapping with optional error diffusion (Floyd–Steinberg, Atkinson, Sierra Lite) or ordered
 * (Bayer 4×4 / 8×8) dithering.
 */
import type { Dither, Rgba } from './types';

export type Palette = Uint8Array; // r,g,b triples

/** Colour histogram of opaque pixels, 32 levels per channel. Several images can be added. */
export class Histogram {
  counts = new Float64Array(32768);
  /** Sums of the exact colours in each bin, so palette colours are true averages (pure white stays 255). */
  sums = new Float64Array(32768 * 3);
  add(img: Rgba, alphaThreshold: number, step = 1) {
    const d = img.data;
    const c = this.counts;
    const s = this.sums;
    for (let i = 0; i < d.length; i += 4 * step)
      if (d[i + 3] >= alphaThreshold) {
        const b = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
        c[b]++;
        s[b * 3] += d[i];
        s[b * 3 + 1] += d[i + 1];
        s[b * 3 + 2] += d[i + 2];
      }
    return this;
  }
  /** Average colour of a bin. */
  colour(b: number): [number, number, number] {
    const n = this.counts[b] || 1;
    return [this.sums[b * 3] / n, this.sums[b * 3 + 1] / n, this.sums[b * 3 + 2] / n];
  }
}

interface Box {
  bins: number[]; // histogram bin ids
  sse: number;
  mean: [number, number, number];
  varc: [number, number, number];
}
const boxOf = (bins: number[], hist: Histogram): Box => {
  const counts = hist.counts;
  const binRgb = (b: number) => hist.colour(b);
  let n = 0;
  const m: [number, number, number] = [0, 0, 0];
  for (const b of bins) {
    const w = counts[b];
    const c = binRgb(b);
    n += w;
    m[0] += c[0] * w;
    m[1] += c[1] * w;
    m[2] += c[2] * w;
  }
  for (let k = 0; k < 3; k++) m[k] /= Math.max(1, n);
  const v: [number, number, number] = [0, 0, 0];
  for (const b of bins) {
    const w = counts[b];
    const c = binRgb(b);
    for (let k = 0; k < 3; k++) v[k] += (c[k] - m[k]) ** 2 * w;
  }
  return { bins, sse: v[0] + v[1] + v[2], mean: m, varc: v };
};

/** Builds a palette of at most `size` colours (fewer if the picture has fewer). */
export const buildPalette = (hist: Histogram, size: number): Palette => {
  const counts = hist.counts;
  const binRgb = (b: number) => hist.colour(b);
  const used: number[] = [];
  for (let b = 0; b < counts.length; b++) if (counts[b] > 0) used.push(b);
  if (!used.length) return new Uint8Array([0, 0, 0]);
  if (used.length <= size) {
    // few colours: use them exactly (per 5-bit bin centre is close; refine below)
    const pal = new Uint8Array(used.length * 3);
    used.forEach((b, i) => pal.set(binRgb(b).map(Math.round), i * 3));
    return pal;
  }
  let boxes = [boxOf(used, hist)];
  while (boxes.length < size) {
    let bi = -1;
    let best = 0;
    for (let i = 0; i < boxes.length; i++)
      if (boxes[i].bins.length > 1 && boxes[i].sse > best) {
        best = boxes[i].sse;
        bi = i;
      }
    if (bi < 0) break;
    const bx = boxes[bi];
    const ch = bx.varc.indexOf(Math.max(...bx.varc));
    // split at the weighted mean of the widest channel
    const lo: number[] = [];
    const hi: number[] = [];
    for (const b of bx.bins) (binRgb(b)[ch] <= bx.mean[ch] ? lo : hi).push(b);
    if (!lo.length || !hi.length) {
      // all on one side of the mean (can happen with two bins): split by order
      const sorted = [...bx.bins].sort((a, b) => binRgb(a)[ch] - binRgb(b)[ch]);
      const mid = sorted.length >> 1;
      boxes.splice(bi, 1, boxOf(sorted.slice(0, mid), hist), boxOf(sorted.slice(mid), hist));
      continue;
    }
    boxes.splice(bi, 1, boxOf(lo, hist), boxOf(hi, hist));
  }
  boxes = boxes.filter((b) => b.bins.length);
  const pal = new Uint8Array(boxes.length * 3);
  boxes.forEach((b, i) => pal.set(b.mean.map(Math.round), i * 3));
  return pal;
};

/** Nearest palette entry, cached per 6-bit colour. */
export const matcher = (pal: Palette) => {
  const n = pal.length / 3;
  const cache = new Int16Array(1 << 18).fill(-1);
  return (r: number, g: number, b: number) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const hit = cache[key];
    if (hit >= 0) return hit;
    let best = 0;
    let bd = Infinity;
    // perceptual-ish weights (green matters most)
    for (let i = 0; i < n; i++) {
      const dr = r - pal[i * 3];
      const dg = g - pal[i * 3 + 1];
      const db = b - pal[i * 3 + 2];
      const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    cache[key] = best;
    return best;
  };
};

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer8 = (() => {
  const m = new Float32Array(64);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      let v = 0;
      for (let bit = 0, xx = x, yy = y; bit < 3; bit++, xx >>= 1, yy >>= 1) v = (v << 2) | (((xx & 1) ^ (yy & 1)) << 1) | (yy & 1);
      m[y * 8 + x] = v;
    }
  return m;
})();

type Kernel = [number, number, number][]; // dx, dy, weight
const KERNELS: Record<'floyd' | 'atkinson' | 'sierra', { k: Kernel; div: number }> = {
  floyd: { k: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]], div: 16 },
  atkinson: { k: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]], div: 8 },
  sierra: { k: [[1, 0, 2], [-1, 1, 1], [0, 1, 1]], div: 4 },
};

/**
 * Maps pixels to palette indices. Transparent pixels (alpha below the threshold) get `transparent`
 * (pass -1 when the image has none).
 */
export const mapPixels = (img: Rgba, pal: Palette, dither: Dither, strength: number, alphaThreshold: number, transparent: number): Uint8Array => {
  const { width: w, height: h, data: d } = img;
  const out = new Uint8Array(w * h);
  const near = matcher(pal);
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
  if (dither === 'none' || strength <= 0) {
    for (let j = 0, i = 0; j < out.length; j++, i += 4) out[j] = transparent >= 0 && d[i + 3] < alphaThreshold ? transparent : near(d[i], d[i + 1], d[i + 2]);
    return out;
  }
  if (dither === 'bayer4' || dither === 'bayer8') {
    const n = dither === 'bayer4' ? 4 : 8;
    const m = dither === 'bayer4' ? BAYER4 : bayer8;
    // spread roughly one palette step: fewer colours, larger spread
    const spread = (strength * 255) / Math.cbrt(pal.length / 3) / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = y * w + x;
        const i = j * 4;
        if (transparent >= 0 && d[i + 3] < alphaThreshold) {
          out[j] = transparent;
          continue;
        }
        const t = ((m[(y % n) * n + (x % n)] + 0.5) / (n * n) - 0.5) * spread;
        out[j] = near(clamp(d[i] + t), clamp(d[i + 1] + t), clamp(d[i + 2] + t));
      }
    return out;
  }
  // error diffusion, serpentine
  const { k, div } = KERNELS[dither];
  const err = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; j < w * h; i += 4, j++) {
    err[j * 3] = d[i];
    err[j * 3 + 1] = d[i + 1];
    err[j * 3 + 2] = d[i + 2];
  }
  for (let y = 0; y < h; y++) {
    const ltr = (y & 1) === 0;
    for (let xx = 0; xx < w; xx++) {
      const x = ltr ? xx : w - 1 - xx;
      const j = y * w + x;
      if (transparent >= 0 && d[j * 4 + 3] < alphaThreshold) {
        out[j] = transparent;
        continue;
      }
      const r = clamp(err[j * 3]);
      const g = clamp(err[j * 3 + 1]);
      const b = clamp(err[j * 3 + 2]);
      const p = near(r, g, b);
      out[j] = p;
      const er = ((r - pal[p * 3]) * strength) / div;
      const eg = ((g - pal[p * 3 + 1]) * strength) / div;
      const eb = ((b - pal[p * 3 + 2]) * strength) / div;
      for (const [dx0, dy, wt] of k) {
        const dx = ltr ? dx0 : -dx0;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny >= h) continue;
        const q = (ny * w + nx) * 3;
        err[q] += er * wt;
        err[q + 1] += eg * wt;
        err[q + 2] += eb * wt;
      }
    }
  }
  return out;
};
