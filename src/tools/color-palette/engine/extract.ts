/*
 * Dominant colours from pixels (runs in a worker and in tests).
 *
 *   pixels → skip transparent / background → 5-bit histogram (exact sums per bin)
 *          → weighted k-means in OKLab (k-means++ start, fixed seed) → merge near-identical clusters
 *
 * Percentages are real: each cluster's share of the pixels that were counted.
 */
import { rng } from './random';
import { color, convert, type Coords } from './spaces';
import { toGamut } from './gamut';

export type ExtractMode = 'dominant' | 'vibrant' | 'muted' | 'neutral' | 'light' | 'dark';

export interface ExtractOptions {
  count: number;
  /** Clusters closer than this (ΔEOK, 0–0.2) are merged. */
  tolerance: number;
  /** Pixels with alpha below this (0–255) are skipped; 0 counts every pixel. */
  alphaMin: number;
  excludeBackground: boolean;
  mode: ExtractMode;
}
export const DEFAULT_EXTRACT: ExtractOptions = { count: 6, tolerance: 0.035, alphaMin: 128, excludeBackground: false, mode: 'dominant' };

export interface ExtractSwatch {
  rgb: [number, number, number];
  oklab: Coords;
  /** Share of the counted pixels (0–1). */
  share: number;
  pixels: number;
}
export interface ExtractResult {
  swatches: ExtractSwatch[];
  total: number;
  counted: number;
  transparent: number;
  background: number;
  /** Pixels left out because they are outside the chosen focus (subject or background). */
  outside: number;
  notes: string[];
}

/** A subject mask for the whole picture, 0–255 (from the Background Remover's AI). */
export interface FocusMask {
  data: Uint8Array;
  width: number;
  height: number;
}
export type Focus = 'all' | 'subject' | 'background';

/**
 * Which sampled pixels to keep for a focus: 1 = keep. `region` is the part of the picture that was
 * sampled (fractions), so mask positions line up with an area selection too.
 */
export const focusKeep = (w: number, h: number, mask: FocusMask, focus: Exclude<Focus, 'all'>, region: { x: number; y: number; w: number; h: number } | null) => {
  const r = region ?? { x: 0, y: 0, w: 1, h: 1 };
  const keep = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const my = Math.min(mask.height - 1, Math.floor((r.y + ((y + 0.5) / h) * r.h) * mask.height));
    for (let x = 0; x < w; x++) {
      const mx = Math.min(mask.width - 1, Math.floor((r.x + ((x + 0.5) / w) * r.w) * mask.width));
      const m = mask.data[my * mask.width + mx];
      keep[y * w + x] = (focus === 'subject' ? m >= 128 : m < 128) ? 1 : 0;
    }
  }
  return keep;
};

const srgbToOklab = (r: number, g: number, b: number) => convert(color('srgb', [r / 255, g / 255, b / 255]), 'oklab').coords;
const dist2 = (a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number) => {
  const x = a[ai] - b[bi];
  const y = a[ai + 1] - b[bi + 1];
  const z = a[ai + 2] - b[bi + 2];
  return x * x + y * y + z * z;
};

/** Colours that fill most of the outer edge (the likely background). */
const borderColours = (d: Uint8ClampedArray, w: number, h: number, alphaMin: number) => {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (d[i + 3] < Math.max(1, alphaMin)) return;
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    const e = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += d[i];
    e.g += d[i + 1];
    e.b += d[i + 2];
    bins.set(key, e);
    total++;
  };
  const ring = Math.max(1, Math.round(Math.min(w, h) * 0.02));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (x < ring || y < ring || x >= w - ring || y >= h - ring) add(x, y);
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  const out: Coords[] = [];
  let covered = 0;
  for (const e of sorted) {
    if (out.length >= 3 || covered >= 0.7 * total || e.n < 0.12 * total) break;
    out.push(srgbToOklab(e.r / e.n, e.g / e.n, e.b / e.n));
    covered += e.n;
  }
  return out;
};

const BG_DISTANCE = 0.06;

/** `keep` (one per pixel, 0 = leave out) limits counting to a focus such as the subject. */
export const extractPalette = (d: Uint8ClampedArray, w: number, h: number, o: ExtractOptions, keep?: Uint8Array | null): ExtractResult => {
  const total = w * h;
  const notes: string[] = [];
  let bg = o.excludeBackground ? borderColours(d, w, h, o.alphaMin) : [];
  if (o.excludeBackground && !bg.length) notes.push('No clear background colour was found at the edges, so nothing was left out.');

  const build = () => {
    const counts = new Uint32Array(32768);
    const sums = new Float64Array(32768 * 3);
    let transparent = 0;
    let background = 0;
    let counted = 0;
    let outside = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (keep && !keep[i >> 2]) {
        outside++;
        continue;
      }
      if (d[i + 3] < o.alphaMin) {
        transparent++;
        continue;
      }
      if (bg.length) {
        const p = srgbToOklab(d[i], d[i + 1], d[i + 2]);
        if (bg.some((b) => dist2(p, 0, b, 0) < BG_DISTANCE * BG_DISTANCE)) {
          background++;
          continue;
        }
      }
      const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      counts[key]++;
      sums[key * 3] += d[i];
      sums[key * 3 + 1] += d[i + 1];
      sums[key * 3 + 2] += d[i + 2];
      counted++;
    }
    return { counts, sums, transparent, background, counted, outside };
  };
  let hist = build();
  if (bg.length && hist.counted < 0.08 * (total - hist.transparent)) {
    // the "background" is nearly everything: keep it rather than return almost nothing
    notes.push('The edge colour covers almost the whole picture, so it was kept.');
    bg = [];
    hist = build();
  }
  const { counts, sums, counted } = hist;
  if (!counted) return { swatches: [], total, counted, transparent: hist.transparent, background: hist.background, outside: hist.outside, notes: [...notes, 'No pixels left to measure (all transparent or left out).'] };

  // one weighted point per used histogram bin, at the exact mean colour of its pixels
  const used: number[] = [];
  for (let k = 0; k < 32768; k++) if (counts[k]) used.push(k);
  const N = used.length;
  const pts = new Float64Array(N * 3);
  const wts = new Float64Array(N);
  used.forEach((k, i) => {
    const n = counts[k];
    const p = srgbToOklab(sums[k * 3] / n, sums[k * 3 + 1] / n, sums[k * 3 + 2] / n);
    pts.set(p, i * 3);
    wts[i] = n;
  });

  const K = Math.min(N, o.mode === 'dominant' ? o.count : Math.max(16, o.count * 3));
  const centres = kmeans(pts, wts, N, K);

  // clusters → swatches
  let clusters = centres.map((c) => ({ p: c.p, n: c.n })).filter((c) => c.n > 0);
  // merge clusters closer than the tolerance (smaller into larger)
  clusters.sort((a, b) => b.n - a.n);
  const tol2 = o.tolerance * o.tolerance;
  const merged: typeof clusters = [];
  for (const c of clusters) {
    const into = merged.find((m) => dist2(m.p, 0, c.p, 0) < tol2);
    if (into) {
      const n = into.n + c.n;
      into.p = into.p.map((v, i) => (v * into.n + c.p[i] * c.n) / n) as Coords;
      into.n = n;
    } else merged.push({ p: [...c.p] as Coords, n: c.n });
  }
  clusters = merged;

  if (o.mode !== 'dominant') {
    const pass = (p: Coords) => {
      const [L, a, b] = p;
      const C = Math.hypot(a, b);
      switch (o.mode) {
        case 'vibrant':
          return C >= 0.1 && L > 0.35 && L < 0.92;
        case 'muted':
          return C >= 0.035 && C < 0.1;
        case 'neutral':
          return C < 0.035;
        case 'light':
          return L >= 0.78;
        case 'dark':
          return L <= 0.38;
      }
      return true;
    };
    const before = clusters.length;
    clusters = clusters.filter((c) => pass(c.p));
    if (!clusters.length) notes.push(`No ${o.mode} colours in this picture.`);
    else if (clusters.length < o.count && before >= o.count) notes.push(`Only ${clusters.length} ${o.mode} colour${clusters.length === 1 ? '' : 's'} found.`);
  }
  const swatches = clusters
    .sort((a, b) => b.n - a.n)
    .slice(0, o.count)
    .map((c) => {
      const s = toGamut(color('oklab', c.p), 'srgb').coords;
      return { rgb: s.map((v) => Math.round(v * 255)) as [number, number, number], oklab: c.p, share: c.n / counted, pixels: c.n };
    });
  return { swatches, total, counted, transparent: hist.transparent, background: hist.background, outside: hist.outside, notes };
};

/** Weighted k-means with a k-means++ start and a fixed seed (same input → same result). */
export const kmeans = (pts: Float64Array, wts: Float64Array, N: number, K: number, iterations = 24) => {
  const r = rng(0x5eed);
  const cen = new Float64Array(K * 3);
  // k-means++: first centre = heaviest point, then far points by weight × distance²
  let heavy = 0;
  for (let i = 1; i < N; i++) if (wts[i] > wts[heavy]) heavy = i;
  cen.set(pts.subarray(heavy * 3, heavy * 3 + 3), 0);
  const best = new Float64Array(N).fill(Infinity);
  for (let k = 1; k < K; k++) {
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const dd = dist2(pts, i * 3, cen, (k - 1) * 3);
      if (dd < best[i]) best[i] = dd;
      sum += best[i] * wts[i];
    }
    let pick = r() * sum;
    let chosen = N - 1;
    for (let i = 0; i < N; i++) {
      pick -= best[i] * wts[i];
      if (pick <= 0) {
        chosen = i;
        break;
      }
    }
    cen.set(pts.subarray(chosen * 3, chosen * 3 + 3), k * 3);
  }
  const assign = new Int32Array(N);
  const acc = new Float64Array(K * 4);
  for (let it = 0; it < iterations; it++) {
    acc.fill(0);
    for (let i = 0; i < N; i++) {
      let bk = 0;
      let bd = Infinity;
      for (let k = 0; k < K; k++) {
        const dd = dist2(pts, i * 3, cen, k * 3);
        if (dd < bd) {
          bd = dd;
          bk = k;
        }
      }
      assign[i] = bk;
      const w = wts[i];
      acc[bk * 4] += pts[i * 3] * w;
      acc[bk * 4 + 1] += pts[i * 3 + 1] * w;
      acc[bk * 4 + 2] += pts[i * 3 + 2] * w;
      acc[bk * 4 + 3] += w;
    }
    let moved = 0;
    for (let k = 0; k < K; k++) {
      const w = acc[k * 4 + 3];
      if (!w) continue;
      for (let j = 0; j < 3; j++) {
        const v = acc[k * 4 + j] / w;
        moved = Math.max(moved, Math.abs(v - cen[k * 3 + j]));
        cen[k * 3 + j] = v;
      }
    }
    if (moved < 1e-5) break;
  }
  return Array.from({ length: K }, (_, k) => ({ p: [cen[k * 3], cen[k * 3 + 1], cen[k * 3 + 2]] as Coords, n: acc[k * 4 + 3] }));
};
