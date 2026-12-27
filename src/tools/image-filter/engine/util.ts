/*
 * Pixel helpers shared by the filters: colour maths, blurs, sampling, edges, noise and drawing.
 * Everything works on plain arrays so it runs in workers and in Node tests.
 */
import type { Img, Params } from './types';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const mixN = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};

export const makeImg = (width: number, height: number, fill?: [number, number, number, number]): Img => {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill) for (let i = 0; i < data.length; i += 4) { data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3]; }
  return { width, height, data };
};
export const cloneImg = (img: Img): Img => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

/* ---------- params ---------- */

export const num = (p: Params, k: string, d = 0) => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const str = (p: Params, k: string, d = '') => (typeof p[k] === 'string' ? (p[k] as string) : d);
export const bool = (p: Params, k: string, d = false) => (typeof p[k] === 'boolean' ? (p[k] as boolean) : d);

/* ---------- colour ---------- */

export const hexRgb = (h: string): [number, number, number] => {
  let s = h.replace('#', '');
  if (s.length === 3) s = s.replace(/./g, (c) => c + c);
  const n = parseInt(s, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** r,g,b 0–255 → h 0–1, s 0–1, l 0–1 */
export const rgbHsl = (r: number, g: number, b: number): [number, number, number] => {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
};
const hue2 = (p: number, q: number, t: number) => {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
};
export const hslRgb = (h: number, s: number, l: number): [number, number, number] => {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2(p, q, h + 1 / 3) * 255, hue2(p, q, h) * 255, hue2(p, q, h - 1 / 3) * 255];
};

/** Colour ramp: t 0–1 through evenly spaced stops. */
export const ramp = (stops: [number, number, number][], t: number): [number, number, number] => {
  const n = stops.length - 1;
  const x = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const f = x - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};

/** Applies a per-channel lookup table (256 entries each) in place. */
export const applyLut = (img: Img, lr: ArrayLike<number>, lg: ArrayLike<number> = lr, lb: ArrayLike<number> = lr) => {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lr[d[i]];
    d[i + 1] = lg[d[i + 1]];
    d[i + 2] = lb[d[i + 2]];
  }
  return img;
};
export const lutOf = (fn: (v: number) => number) => {
  const t = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) t[i] = fn(i);
  return t;
};

/** Mixes `img` toward `orig` (amount 0 = original, 1 = all filter). Changes img. */
export const mixInto = (img: Img, orig: Img, amount: number) => {
  if (amount >= 1) return img;
  const d = img.data;
  const o = orig.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = o[i] + (d[i] - o[i]) * amount;
    d[i + 1] = o[i + 1] + (d[i + 1] - o[i + 1]) * amount;
    d[i + 2] = o[i + 2] + (d[i + 2] - o[i + 2]) * amount;
    d[i + 3] = o[i + 3] + (d[i + 3] - o[i + 3]) * amount;
  }
  return img;
};

/** Per-pixel colour function, alpha kept. */
export const perPixel = (img: Img, fn: (r: number, g: number, b: number, x: number, y: number, out: number[]) => void) => {
  const { width: w, height: h, data: d } = img;
  const out = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      fn(d[i], d[i + 1], d[i + 2], x, y, out);
      d[i] = out[0];
      d[i + 1] = out[1];
      d[i + 2] = out[2];
    }
  return img;
};

/* ---------- grey and blur ---------- */

export const grayOf = (img: Img): Float32Array => {
  const d = img.data;
  const g = new Float32Array(img.width * img.height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = lum(d[i], d[i + 1], d[i + 2]);
  return g;
};

/** One horizontal + vertical box blur pass of a float plane (running sums, O(n)). */
const boxPass = (src: Float32Array, dst: Float32Array, w: number, h: number, r: number) => {
  const tmp = new Float32Array(w * h);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = src[o] * (r + 1);
    for (let x = 1; x <= r; x++) acc += src[o + Math.min(w - 1, x)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc * k;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) acc += tmp[Math.min(h - 1, y) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc * k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
};

/** Gaussian-like blur of a float plane (three box passes). */
export const blurPlane = (src: Float32Array, w: number, h: number, radius: number): Float32Array => {
  const out = new Float32Array(src);
  if (radius < 0.5) return out;
  // box sizes that approximate a gaussian of sigma ≈ radius/2
  const sigma = radius / 2;
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  for (let i = 0; i < n; i++) {
    const size = i < m ? wl : wl + 2;
    const r = Math.max(1, (size - 1) >> 1);
    boxPass(out, out, w, h, r);
  }
  return out;
};

/** Splits an image into float planes r,g,b,a. */
export const planes = (img: Img): Float32Array[] => {
  const n = img.width * img.height;
  const p = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const d = img.data;
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    p[0][j] = d[i];
    p[1][j] = d[i + 1];
    p[2][j] = d[i + 2];
    p[3][j] = d[i + 3];
  }
  return p;
};
export const fromPlanes = (img: Img, p: Float32Array[], alpha = false) => {
  const d = img.data;
  for (let i = 0, j = 0; j < p[0].length; i += 4, j++) {
    d[i] = p[0][j];
    d[i + 1] = p[1][j];
    d[i + 2] = p[2][j];
    if (alpha) d[i + 3] = p[3][j];
  }
  return img;
};

/** Blurred copy of an image (gaussian-like). */
export const blurImg = (img: Img, radius: number): Img => {
  const out = cloneImg(img);
  if (radius < 0.5) return out;
  const p = planes(img).map((pl) => blurPlane(pl, img.width, img.height, radius));
  return fromPlanes(out, p, true);
};

/* ---------- sampling and warping ---------- */

/** Bilinear sample with clamped edges into out[0..3]. */
export const sample = (img: Img, x: number, y: number, out: number[]) => {
  const { width: w, height: h, data: d } = img;
  x = clamp(x, 0, w - 1);
  y = clamp(y, 0, h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const a = (y0 * w + x0) * 4;
  const b = (y0 * w + x1) * 4;
  const c = (y1 * w + x0) * 4;
  const e = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) {
    const top = d[a + k] + (d[b + k] - d[a + k]) * fx;
    const bot = d[c + k] + (d[e + k] - d[c + k]) * fx;
    out[k] = top + (bot - top) * fy;
  }
};

/** Builds a new image where each pixel (x,y) takes the colour at fn(x,y) in the source. */
export const warp = (img: Img, fn: (x: number, y: number, out: number[]) => void, transparentOutside = false): Img => {
  const { width: w, height: h } = img;
  const out = makeImg(w, h);
  const d = out.data;
  const xy = [0, 0];
  const px = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      fn(x, y, xy);
      if (transparentOutside && (xy[0] < 0 || xy[1] < 0 || xy[0] > w - 1 || xy[1] > h - 1)) continue;
      sample(img, xy[0], xy[1], px);
      d[i] = px[0];
      d[i + 1] = px[1];
      d[i + 2] = px[2];
      d[i + 3] = px[3];
    }
  return out;
};

/* ---------- edges ---------- */

/** Sobel gradient of a grey plane: magnitude and (optionally) direction. */
export const sobel = (g: Float32Array, w: number, h: number, withAngle = false) => {
  const mag = new Float32Array(w * h);
  const ang = withAngle ? new Float32Array(w * h) : null;
  for (let y = 0; y < h; y++) {
    const ym = (y > 0 ? y - 1 : 0) * w;
    const y0 = y * w;
    const yp = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : x;
      const gx = g[ym + xp] + 2 * g[y0 + xp] + g[yp + xp] - g[ym + xm] - 2 * g[y0 + xm] - g[yp + xm];
      const gy = g[yp + xm] + 2 * g[yp + x] + g[yp + xp] - g[ym + xm] - 2 * g[ym + x] - g[ym + xp];
      mag[y0 + x] = Math.sqrt(gx * gx + gy * gy);
      if (ang) ang[y0 + x] = Math.atan2(gy, gx);
    }
  }
  return { mag, ang };
};

/** Grows (dilates) a 0–1 plane by r pixels using max over a square (separable). */
export const dilate = (src: Float32Array, w: number, h: number, r: number) => {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, src[y * w + k]);
      tmp[y * w + x] = m;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, tmp[k * w + x]);
      out[y * w + x] = m;
    }
  return out;
};

/* ---------- noise ---------- */

/** Deterministic 0–1 hash of integer coordinates and a seed. */
export const hash2 = (x: number, y: number, seed: number) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/** Seeded random generator (mulberry32). */
export const rng = (seed: number) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Smooth value noise at (x,y) with cells of `size` pixels. */
export const valueNoise = (x: number, y: number, size: number, seed: number) => {
  const fx = x / size;
  const fy = y / size;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return mixN(mixN(a, b, sx), mixN(c, d, sx), sy);
};

/** Fractal noise (a few octaves of value noise), 0–1. */
export const fbm = (x: number, y: number, size: number, seed: number, octaves = 4) => {
  let v = 0;
  let amp = 0.5;
  let s = size;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    v += valueNoise(x, y, Math.max(1, s), seed + o * 17) * amp;
    total += amp;
    amp *= 0.5;
    s /= 2;
  }
  return v / total;
};

/* ---------- drawing ---------- */

/** Paints a soft-edged filled circle (alpha 0–1) onto img. */
export const fillCircle = (img: Img, cx: number, cy: number, r: number, c: ArrayLike<number>, alpha = 1) => {
  const { width: w, height: h, data: d } = img;
  const x0 = Math.max(0, Math.floor(cx - r - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + r + 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + r + 1));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const cover = clamp(r + 0.5 - dist, 0, 1) * alpha;
      if (cover <= 0) continue;
      const i = (y * w + x) * 4;
      d[i] += (c[0] - d[i]) * cover;
      d[i + 1] += (c[1] - d[i + 1]) * cover;
      d[i + 2] += (c[2] - d[i + 2]) * cover;
    }
};

/** Paints a line of the given width by stamping circles. */
export const drawLine = (img: Img, x0: number, y0: number, x1: number, y1: number, width: number, c: ArrayLike<number>, alpha = 1) => {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(0.5, width / 3);
  const n = Math.max(1, Math.ceil(len / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    fillCircle(img, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width / 2, c, alpha / Math.max(1, Math.min(3, width / step / 1.5)));
  }
};

/** Fills a triangle with one colour. */
export const fillTriangle = (img: Img, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: ArrayLike<number>) => {
  const { width: w, height: h, data: d } = img;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area) < 1e-6) return;
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
      const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const i = (y * w + x) * 4;
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
    }
};

/* ---------- palettes and quantising ---------- */

export const nearest = (pal: [number, number, number][], r: number, g: number, b: number) => {
  let best = pal[0];
  let bd = Infinity;
  for (const c of pal) {
    const dr = r - c[0];
    const dg = g - c[1];
    const db = b - c[2];
    // weighted distance looks closer to how we see colour
    const dd = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (dd < bd) {
      bd = dd;
      best = c;
    }
  }
  return best;
};

/** Error-diffusion dithering to a palette. `kernel` is [dx, dy, weight][] with weights summing ≤ 1. */
export const diffuse = (img: Img, pal: [number, number, number][], kernel: [number, number, number][], strength = 1) => {
  const { width: w, height: h, data: d } = img;
  const buf = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; j < buf.length; i += 4, j += 3) { buf[j] = d[i]; buf[j + 1] = d[i + 1]; buf[j + 2] = d[i + 2]; }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 3;
      const c = nearest(pal, buf[j], buf[j + 1], buf[j + 2]);
      const er = (buf[j] - c[0]) * strength;
      const eg = (buf[j + 1] - c[1]) * strength;
      const eb = (buf[j + 2] - c[2]) * strength;
      const i = (y * w + x) * 4;
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      for (const [dx, dy, wt] of kernel) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || xx >= w || yy >= h) continue;
        const k = (yy * w + xx) * 3;
        buf[k] += er * wt;
        buf[k + 1] += eg * wt;
        buf[k + 2] += eb * wt;
      }
    }
  return img;
};

export const FLOYD: [number, number, number][] = [
  [1, 0, 7 / 16],
  [-1, 1, 3 / 16],
  [0, 1, 5 / 16],
  [1, 1, 1 / 16],
];
export const ATKINSON: [number, number, number][] = [
  [1, 0, 1 / 8],
  [2, 0, 1 / 8],
  [-1, 1, 1 / 8],
  [0, 1, 1 / 8],
  [1, 1, 1 / 8],
  [0, 2, 1 / 8],
];

/** Bayer threshold matrix of size n (2, 4 or 8), values 0–1. */
export const bayer = (n: number): number[] => {
  let m = [0, 2, 3, 1];
  let size = 2;
  while (size < n) {
    const next: number[] = new Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = m[y * size + x] * 4;
        next[y * size * 2 + x] = v;
        next[y * size * 2 + x + size] = v + 2;
        next[(y + size) * size * 2 + x] = v + 3;
        next[(y + size) * size * 2 + x + size] = v + 1;
      }
    m = next;
    size *= 2;
  }
  return m.map((v) => (v + 0.5) / (size * size));
};

/** Builds levels-many evenly spaced grey/colour steps for quantising a channel. */
export const quant = (v: number, levels: number) => {
  const step = 255 / Math.max(1, levels - 1);
  return Math.round(v / step) * step;
};

/** Voronoi helper: jittered grid points; returns nearest + second-nearest distance for (x,y). */
export const voronoi = (x: number, y: number, cell: number, jitter: number, seed: number) => {
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  let d1 = Infinity;
  let d2 = Infinity;
  let px = 0;
  let py = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = gx + i;
      const cy = gy + j;
      const sx = (cx + 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter) * cell;
      const sy = (cy + 0.5 + (hash2(cx, cy, seed + 1) - 0.5) * jitter) * cell;
      const dd = Math.hypot(x - sx, y - sy);
      if (dd < d1) {
        d2 = d1;
        d1 = dd;
        px = sx;
        py = sy;
      } else if (dd < d2) d2 = dd;
    }
  return { d1, d2, px, py };
};

/** Summed-area tables for fast box means (and variance) of a plane. */
export const integral = (g: Float32Array, w: number, h: number) => {
  const s = new Float64Array((w + 1) * (h + 1));
  const q = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    let rq = 0;
    for (let x = 0; x < w; x++) {
      const v = g[y * w + x];
      rs += v;
      rq += v * v;
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + rs;
      q[(y + 1) * (w + 1) + x + 1] = q[y * (w + 1) + x + 1] + rq;
    }
  }
  /** Sum (and sum of squares) over x0..x1, y0..y1 inclusive, clamped. */
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    x0 = clamp(x0, 0, w - 1);
    x1 = clamp(x1, 0, w - 1);
    y0 = clamp(y0, 0, h - 1);
    y1 = clamp(y1, 0, h - 1);
    const W = w + 1;
    const a = y0 * W + x0;
    const b = y0 * W + x1 + 1;
    const c = (y1 + 1) * W + x0;
    const e = (y1 + 1) * W + x1 + 1;
    const n = (x1 - x0 + 1) * (y1 - y0 + 1);
    return { n, sum: s[e] - s[b] - s[c] + s[a], sq: q[e] - q[b] - q[c] + q[a] };
  };
  return box;
};

/** Converts a "size at 1000 px" to real pixels, at least `min`. */
export const px = (v: number, unit: number, min = 1) => Math.max(min, v * unit);
