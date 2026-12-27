/*
 * Recolouring: puts a palette onto a picture. Pure functions on RGBA buffers (the Image Filter's
 * `Img`), so they run in a worker, on the page and in Node tests.
 *
 *   map       every pixel becomes its nearest palette colour (OKLab distance), with optional
 *             dithering (Floyd–Steinberg, Atkinson, ordered) and an option to keep the picture's
 *             own lightness so shading survives.
 *   gradient  brightness is swapped for a gradient through the palette, dark to light, mixed in
 *             OKLab (a gradient map).
 *   transfer  the picture's own main colours (k-means in OKLab) are paired with the palette
 *             (Hungarian matching) and every pixel is moved by a smooth blend of those pairs'
 *             differences, so texture and shading stay (palette transfer). The move is worked
 *             out on a 33³ RGB grid and blended per pixel (trilinear); each pixel's own colour
 *             and the gamut mapping stay exact.
 *
 * Intensity mixes the result with the original; a mask (0–1 per pixel: box, subject, background)
 * limits where it applies. Transparent pixels are left alone and keep their alpha.
 */
import type { Img } from '../../image-filter/engine/types';
import { ATKINSON, FLOYD, bayer, blurPlane } from '../../image-filter/engine/util';
import { hungarian } from './compare';
import { kmeans } from './extract';

export type RecolorMode = 'map' | 'gradient' | 'transfer';
export type Dither = 'none' | 'floyd' | 'atkinson' | 'ordered';

export interface RecolorOptions {
  mode: RecolorMode;
  /** Palette as #rrggbb. */
  palette: string[];
  dither: Dither;
  /** map: keep each pixel's own lightness (only hue and colourfulness change). */
  keepLight: boolean;
  /** gradient: light to dark instead of dark to light. */
  reverse: boolean;
  /** transfer: how much lightness may move too, 0–1. */
  lightness: number;
  /** 0–1 mix with the original. */
  amount: number;
}

export const DEFAULT_RECOLOR: RecolorOptions = { mode: 'transfer', palette: [], dither: 'none', keepLight: false, reverse: false, lightness: 0.5, amount: 1 };

/* ---------- fast OKLab for pixels (Ottosson's matrices; matches engine/spaces to ~1e-4) ---------- */

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  LIN[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
const linF = (v: number) => {
  const a = Math.min(1, Math.max(0, v / 255));
  return a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4;
};
const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Linear (0–1, in 65536 steps) to an sRGB byte: exact to the byte, much faster than pow. */
const ENC = new Uint8Array(65536);
for (let i = 0; i < 65536; i++) ENC[i] = Math.round(255 * enc(i / 65535));

/** Linear sRGB (0–1) to OKLab, written into out[o..o+2]. */
const linToLab = (r: number, g: number, b: number, out: Float32Array | number[], o = 0) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
};
/** OKLab to linear sRGB (may be outside 0–1). */
const labToLin = (L: number, A: number, B: number, out: number[]) => {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  out[0] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
};

const tmp = [0, 0, 0];
/** OKLab to sRGB bytes; out-of-gamut colours lose colourfulness (not lightness) until they fit. */
const fits = (t: number[]) => t[0] >= -1e-4 && t[0] <= 1.0001 && t[1] >= -1e-4 && t[1] <= 1.0001 && t[2] >= -1e-4 && t[2] <= 1.0001;
export const labToBytes = (L: number, A: number, B: number, out: number[]) => {
  labToLin(L, A, B, tmp);
  if (!fits(tmp) && L > 0 && L < 1) {
    let lo = 0;
    let hi = 1;
    // 10 halvings: the colourfulness is right to 0.1%, well below one byte step
    for (let i = 0; i < 10; i++) {
      const k = (lo + hi) / 2;
      labToLin(L, A * k, B * k, tmp);
      if (fits(tmp)) lo = k;
      else hi = k;
    }
    labToLin(L, A * lo, B * lo, tmp);
  }
  for (let c = 0; c < 3; c++) out[c] = ENC[Math.round(Math.min(1, Math.max(0, tmp[c])) * 65535)];
  return out;
};
export const bytesToLab = (r: number, g: number, b: number): [number, number, number] => {
  const o = [0, 0, 0];
  linToLab(LIN[r & 255], LIN[g & 255], LIN[b & 255], o);
  return o as [number, number, number];
};

const hexBytes = (h: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})/i.exec(h.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const paletteBytes = (palette: string[]) => palette.map(hexBytes).filter((x): x is [number, number, number] => !!x);

/* ---------- map to palette ---------- */

/** 64×64×64 table: RGB (6 bits a channel) → index of the nearest palette colour in OKLab. */
export const nearestTable = (pal: [number, number, number][]) => {
  const labs = pal.map(([r, g, b]) => bytesToLab(r, g, b));
  const table = new Uint8Array(64 * 64 * 64);
  const p = new Float32Array(3);
  for (let r = 0; r < 64; r++)
    for (let g = 0; g < 64; g++)
      for (let b = 0; b < 64; b++) {
        linToLab(LIN[r * 4 + 2], LIN[g * 4 + 2], LIN[b * 4 + 2], p);
        let best = 0;
        let bd = Infinity;
        for (let k = 0; k < labs.length; k++) {
          const dl = p[0] - labs[k][0];
          const da = p[1] - labs[k][1];
          const db = p[2] - labs[k][2];
          const d = dl * dl + da * da + db * db;
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        table[(r << 12) | (g << 6) | b] = best;
      }
  return table;
};
const keyOf = (r: number, g: number, b: number) => {
  const q = (v: number) => (v <= 0 ? 0 : v >= 255 ? 63 : v >> 2);
  return (q(r) << 12) | (q(g) << 6) | q(b);
};

const mapToPalette = (src: Img, out: Uint8ClampedArray, pal: [number, number, number][], o: RecolorOptions) => {
  const { width: w, height: h, data: d } = src;
  const table = nearestTable(pal);
  const palLab = pal.map(([r, g, b]) => bytesToLab(r, g, b));
  const tmp2 = [0, 0, 0];
  const put = (i: number, k: number) => {
    if (o.keepLight) {
      const L = bytesToLab(d[i], d[i + 1], d[i + 2])[0];
      labToBytes(L, palLab[k][1], palLab[k][2], tmp2);
      out[i] = tmp2[0];
      out[i + 1] = tmp2[1];
      out[i + 2] = tmp2[2];
    } else {
      out[i] = pal[k][0];
      out[i + 1] = pal[k][1];
      out[i + 2] = pal[k][2];
    }
  };
  if (o.dither === 'floyd' || o.dither === 'atkinson') {
    const kernel = o.dither === 'floyd' ? FLOYD : ATKINSON;
    const buf = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; j < buf.length; i += 4, j += 3) {
      buf[j] = d[i];
      buf[j + 1] = d[i + 1];
      buf[j + 2] = d[i + 2];
    }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] === 0) continue;
        const j = (y * w + x) * 3;
        const k = table[keyOf(buf[j], buf[j + 1], buf[j + 2])];
        const c = pal[k];
        const er = buf[j] - c[0];
        const eg = buf[j + 1] - c[1];
        const eb = buf[j + 2] - c[2];
        put(i, k);
        for (const [dx, dy, wt] of kernel) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || xx >= w || yy >= h) continue;
          const q = (yy * w + xx) * 3;
          buf[q] += er * wt;
          buf[q + 1] += eg * wt;
          buf[q + 2] += eb * wt;
        }
      }
    return;
  }
  // ordered: a Bayer threshold nudges each pixel before the lookup; the nudge is about one
  // palette step, measured from the palette's spread
  const B = o.dither === 'ordered' ? bayer(8) : null;
  let spread = 0;
  if (B) {
    for (let a = 0; a < pal.length; a++)
      for (let b = a + 1; b < pal.length; b++) spread += Math.hypot(pal[a][0] - pal[b][0], pal[a][1] - pal[b][1], pal[a][2] - pal[b][2]);
    spread = pal.length > 1 ? spread / ((pal.length * (pal.length - 1)) / 2) / 2 : 0;
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] === 0) continue;
      const t = B ? (B[(y & 7) * 8 + (x & 7)] - 0.5) * spread : 0;
      put(i, table[keyOf(d[i] + t, d[i + 1] + t, d[i + 2] + t)]);
    }
};

/* ---------- gradient map ---------- */

/** 1024-step gradient (as sRGB bytes) through the palette, sorted by lightness, mixed in OKLab. */
export const gradientTable = (pal: [number, number, number][], reverse: boolean) => {
  const labs = pal.map(([r, g, b]) => bytesToLab(r, g, b)).sort((a, b) => a[0] - b[0]);
  if (reverse) labs.reverse();
  const N = 1024;
  const t = new Uint8ClampedArray(N * 3);
  const o = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const f = (i / (N - 1)) * (labs.length - 1);
    const k = Math.min(labs.length - 2, Math.floor(f));
    const a = labs[Math.max(0, k)];
    const b = labs[Math.min(labs.length - 1, k + 1)];
    const u = labs.length < 2 ? 0 : f - k;
    labToBytes(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, o);
    t[i * 3] = o[0];
    t[i * 3 + 1] = o[1];
    t[i * 3 + 2] = o[2];
  }
  return t;
};

const gradientMap = (src: Img, out: Uint8ClampedArray, pal: [number, number, number][], o: RecolorOptions) => {
  const d = src.data;
  const table = gradientTable(pal, o.reverse);
  // stretch the picture's own lightness range over the whole gradient, so dull photos still use
  // every palette colour (2nd and 98th percentiles)
  const hist = new Uint32Array(1024);
  const Ls = new Float32Array(d.length / 4);
  let n = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (d[i + 3] === 0) continue;
    const L = Math.cbrt(0.2126 * LIN[d[i]] + 0.7152 * LIN[d[i + 1]] + 0.0722 * LIN[d[i + 2]]);
    Ls[p] = L;
    hist[Math.min(1023, Math.round(L * 1023))]++;
    n++;
  }
  let lo = 0;
  let hi = 1023;
  for (let s = 0, k = 0; k < 1024; k++) {
    s += hist[k];
    if (s >= n * 0.02) {
      lo = k;
      break;
    }
  }
  for (let s = 0, k = 1023; k >= 0; k--) {
    s += hist[k];
    if (s >= n * 0.02) {
      hi = k;
      break;
    }
  }
  const range = Math.max(1, hi - lo);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (d[i + 3] === 0) continue;
    const v = Math.min(1023, Math.max(0, Math.round(((Ls[p] * 1023 - lo) / range) * 1023))) * 3;
    out[i] = table[v];
    out[i + 1] = table[v + 1];
    out[i + 2] = table[v + 2];
  }
};

/* ---------- palette transfer ---------- */

export interface TransferPlan {
  /** The picture's main colours (OKLab), one per palette colour. */
  from: [number, number, number][];
  /** The palette colour each is paired with (OKLab). */
  to: [number, number, number][];
  /** Share of the picture each main colour covers. */
  share: number[];
}

/** Finds the picture's main colours and pairs them with the palette. */
export const transferPlan = (src: Img, pal: [number, number, number][]): TransferPlan => {
  const d = src.data;
  const counts = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    counts[key]++;
    sums[key * 3] += d[i];
    sums[key * 3 + 1] += d[i + 1];
    sums[key * 3 + 2] += d[i + 2];
  }
  const used: number[] = [];
  for (let k = 0; k < 32768; k++) if (counts[k]) used.push(k);
  const K = pal.length;
  const to = pal.map(([r, g, b]) => bytesToLab(r, g, b));
  if (!used.length) return { from: to, to, share: to.map(() => 0) };
  const pts = new Float64Array(used.length * 3);
  const wts = new Float64Array(used.length);
  const lab = new Float32Array(3);
  used.forEach((k, i) => {
    const n = counts[k];
    linToLab(linF(sums[k * 3] / n), linF(sums[k * 3 + 1] / n), linF(sums[k * 3 + 2] / n), lab);
    pts[i * 3] = lab[0];
    pts[i * 3 + 1] = lab[1];
    pts[i * 3 + 2] = lab[2];
    wts[i] = n;
  });
  const cl = kmeans(pts, wts, used.length, Math.min(K, used.length));
  while (cl.length < K) cl.push({ ...cl[cl.length - 1] });
  const total = cl.reduce((s, c) => s + c.n, 0) || 1;
  // pair by distance, with lightness order counting double so dark areas stay dark
  const cost = cl.map((c) => to.map((p) => 2 * (c.p[0] - p[0]) ** 2 + (c.p[1] - p[1]) ** 2 + (c.p[2] - p[2]) ** 2));
  const pairs = hungarian(cost);
  return {
    from: cl.map((c) => [c.p[0], c.p[1], c.p[2]] as [number, number, number]),
    to: pairs.map((j) => to[j]),
    share: cl.map((c) => c.n / total),
  };
};

/**
 * New lightness after a move, eased so it never passes white or black: past 0.92 (or the pixel's
 * own lightness, if higher) it approaches 1 smoothly, and the same towards 0. Without this, bright
 * colours pushed past white jump between "white" and "clipped", and lose their hue.
 */
export const easeL = (from: number, to: number) => {
  const hi = Math.max(from, 0.92);
  if (to > hi) return hi >= 1 ? hi : hi + (1 - hi) * Math.tanh((to - hi) / (1 - hi));
  const lo = Math.min(from, 0.08);
  if (to < lo) return lo <= 0 ? lo : lo - lo * Math.tanh((lo - to) / lo);
  return to;
};

/** Grid size for the transfer: the result is worked out at 33³ RGB points and blended between them. */
const GRID = 33;
/** Softening for the transfer weights (OKLab distance², about 0.05²). */
export const SOFT = 0.0025;

const transfer = (src: Img, out: Uint8ClampedArray, pal: [number, number, number][], o: RecolorOptions, plan?: TransferPlan) => {
  const d = src.data;
  const P = plan ?? transferPlan(src, pal);
  const K = P.from.length;
  // The move (a blend of the pairs' differences) changes smoothly with colour, so it is worked out
  // on a 33×33×33 grid of RGB points and blended for each pixel (trilinear). Each pixel's own OKLab
  // and the final gamut mapping are exact, so detail and saturated edges are kept.
  const N = GRID;
  const step = 255 / (N - 1);
  const table = new Float32Array(N * N * N * 3);
  const lab = new Float32Array(3);
  const wk = new Float64Array(K);
  for (let ri = 0; ri < N; ri++)
    for (let gi = 0; gi < N; gi++)
      for (let bi = 0; bi < N; bi++) {
        linToLab(linF(ri * step), linF(gi * step), linF(bi * step), lab);
        // inverse-distance (Shepard) weights: smooth everywhere, so neighbouring colours move
        // alike and no hard edges appear between areas paired with different palette colours
        let sum = 0;
        for (let k = 0; k < K; k++) {
          const f = P.from[k];
          wk[k] = 1 / ((lab[0] - f[0]) ** 2 + (lab[1] - f[1]) ** 2 + (lab[2] - f[2]) ** 2 + SOFT) ** 2;
          sum += wk[k];
        }
        const t = ((ri * N + gi) * N + bi) * 3;
        for (let k = 0; k < K; k++) {
          const w = wk[k] / sum;
          table[t] += w * (P.to[k][0] - P.from[k][0]) * o.lightness;
          table[t + 1] += w * (P.to[k][1] - P.from[k][1]);
          table[t + 2] += w * (P.to[k][2] - P.from[k][2]);
        }
      }
  const k = (N - 1) / 255;
  const s1 = N * 3;
  const s2 = N * N * 3;
  const sh = [0, 0, 0];
  const res = [0, 0, 0];
  // photos repeat exact colours a lot: remember results by RGB (open addressing, 1M slots)
  const SLOTS = 1 << 20;
  const keys = new Int32Array(SLOTS).fill(-1);
  const vals = new Int32Array(SLOTS);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const rgb = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let slot = Math.imul(rgb, 0x9e3779b1) >>> 12;
    let probe = 0;
    while (probe < 8 && keys[slot] !== -1 && keys[slot] !== rgb) {
      slot = (slot + 1) & (SLOTS - 1);
      probe++;
    }
    if (probe < 8 && keys[slot] === rgb) {
      const v = vals[slot];
      out[i] = v >> 16;
      out[i + 1] = (v >> 8) & 255;
      out[i + 2] = v & 255;
      continue;
    }
    const fr = d[i] * k;
    const fg = d[i + 1] * k;
    const fb = d[i + 2] * k;
    const r0 = Math.min(N - 2, fr | 0);
    const g0 = Math.min(N - 2, fg | 0);
    const b0 = Math.min(N - 2, fb | 0);
    const tr = fr - r0;
    const tg = fg - g0;
    const tb = fb - b0;
    const base = r0 * s2 + g0 * s1 + b0 * 3;
    for (let c = 0; c < 3; c++) {
      const q = base + c;
      const c00 = table[q] + (table[q + 3] - table[q]) * tb;
      const c01 = table[q + s1] + (table[q + s1 + 3] - table[q + s1]) * tb;
      const c10 = table[q + s2] + (table[q + s2 + 3] - table[q + s2]) * tb;
      const c11 = table[q + s2 + s1] + (table[q + s2 + s1 + 3] - table[q + s2 + s1]) * tb;
      const c0 = c00 + (c01 - c00) * tg;
      sh[c] = c0 + (c10 + (c11 - c10) * tg - c0) * tr;
    }
    linToLab(LIN[d[i]], LIN[d[i + 1]], LIN[d[i + 2]], lab);
    labToBytes(easeL(lab[0], lab[0] + sh[0]), lab[1] + sh[1], lab[2] + sh[2], res);
    out[i] = res[0];
    out[i + 1] = res[1];
    out[i + 2] = res[2];
    if (probe < 8 && keys[slot] === -1) {
      keys[slot] = rgb;
      vals[slot] = (res[0] << 16) | (res[1] << 8) | res[2];
    }
  }
};

/* ---------- masks ---------- */

export interface Box {
  /** Fractions of the picture, 0–1. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 1 inside the box (or outside, with invert), with a soft edge of `feather` pixels. */
export const boxMask = (w: number, h: number, box: Box, invert: boolean, feather: number) => {
  const m = new Float32Array(w * h);
  const x0 = Math.round(box.x * w);
  const y0 = Math.round(box.y * h);
  const x1 = Math.round((box.x + box.w) * w);
  const y1 = Math.round((box.y + box.h) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = (x >= x0 && x < x1 && y >= y0 && y < y1) !== invert ? 1 : 0;
  return feather > 0 ? blurPlane(m, w, h, feather) : m;
};

/** Resamples a 0–255 subject mask (any size) to w×h as 0–1 (bilinear); invert for the background. */
export const subjectMask = (mask: Uint8Array, mw: number, mh: number, w: number, h: number, invert: boolean, feather: number) => {
  const m = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(mh - 1, Math.max(0, ((y + 0.5) / h) * mh - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(mh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(mw - 1, Math.max(0, ((x + 0.5) / w) * mw - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(mw - 1, x0 + 1);
      const tx = fx - x0;
      const v =
        (mask[y0 * mw + x0] * (1 - tx) + mask[y0 * mw + x1] * tx) * (1 - ty) + (mask[y1 * mw + x0] * (1 - tx) + mask[y1 * mw + x1] * tx) * ty;
      m[y * w + x] = invert ? 1 - v / 255 : v / 255;
    }
  }
  return feather > 0 ? blurPlane(m, w, h, feather) : m;
};

/* ---------- all together ---------- */

/** Recolours a copy of `src`. `mask` (w×h, 0–1) limits where; `plan` reuses a transfer pairing. */
export const recolor = (src: Img, o: RecolorOptions, mask: Float32Array | null = null, plan?: TransferPlan): Img => {
  const out = new Uint8ClampedArray(src.data);
  const pal = paletteBytes(o.palette);
  if (!pal.length || o.amount <= 0) return { width: src.width, height: src.height, data: out };
  if (o.mode === 'map') mapToPalette(src, out, pal, o);
  else if (o.mode === 'gradient') gradientMap(src, out, pal, o);
  else transfer(src, out, pal, o, plan);
  if (o.amount < 1 || mask) {
    const d = src.data;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const k = o.amount * (mask ? mask[p] : 1);
      if (k >= 1) continue;
      out[i] = d[i] + (out[i] - d[i]) * k;
      out[i + 1] = d[i + 1] + (out[i + 1] - d[i + 1]) * k;
      out[i + 2] = d[i + 2] + (out[i + 2] - d[i + 2]) * k;
    }
  }
  return { width: src.width, height: src.height, data: out };
};
