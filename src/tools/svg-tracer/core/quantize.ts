/*
 * Reduce an image to a few colours: every pixel gets a colour index (-1 = transparent).
 *   color – k-means in a brightness + colour space (pale tints stay apart from white)
 *   gray  – k-means on brightness only
 *   bw    – fixed, Otsu or adaptive (local mean) threshold
 *   exact – every distinct colour (pixel art), falling back to k-means when there are too many
 */
import type { Raster, TraceSettings } from './types';
import { colorDistance, fromTone, toTone, type RGB } from './color';

export interface LabelMap {
  labels: Int16Array;
  colors: RGB[];
  counts: number[];
}

/** Pixel colour as traced: composited on white when transparency is not kept. */
const pixel = (d: Uint8ClampedArray, i: number, keepAlpha: boolean): RGB => {
  if (keepAlpha) return [d[i], d[i + 1], d[i + 2]];
  const a = d[i + 3] / 255;
  return [d[i] * a + 255 * (1 - a), d[i + 1] * a + 255 * (1 - a), d[i + 2] * a + 255 * (1 - a)];
};
const isClear = (d: Uint8ClampedArray, i: number, s: TraceSettings) => s.transparency && d[i + 3] < Math.max(1, s.alphaThreshold);

/** Otsu's threshold on a 256-bin histogram. */
export const otsu = (hist: ArrayLike<number>) => {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  let wB = 0;
  let sumB = 0;
  let best = 0;
  let at = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      at = t;
    }
  }
  return at;
};

export const lumaMap = (r: Raster, keepAlpha: boolean) => {
  const y = new Float32Array(r.width * r.height);
  for (let p = 0; p < y.length; p++) {
    const c = pixel(r.data, p * 4, keepAlpha);
    y[p] = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  }
  return y;
};

/** 1 = dark (ink), 0 = light, -1 = transparent. */
export const binarize = (r: Raster, s: TraceSettings): Int16Array => {
  const { width: w, height: h, data } = r;
  const y = lumaMap(r, s.transparency);
  const out = new Int16Array(w * h);
  let t = s.threshold;
  if (s.thresholdMethod === 'otsu') {
    const hist = new Uint32Array(256);
    for (let p = 0; p < w * h; p++) if (!isClear(data, p * 4, s)) hist[Math.min(255, Math.round(y[p]))]++;
    t = otsu(hist) + 0.5;
  }
  if (s.thresholdMethod === 'adaptive') {
    // integral image for the local mean
    const ii = new Float64Array((w + 1) * (h + 1));
    for (let yy = 0; yy < h; yy++) {
      let row = 0;
      for (let xx = 0; xx < w; xx++) {
        row += y[yy * w + xx];
        ii[(yy + 1) * (w + 1) + xx + 1] = ii[yy * (w + 1) + xx + 1] + row;
      }
    }
    const half = Math.max(1, Math.floor(s.adaptiveWindow / 2));
    for (let yy = 0; yy < h; yy++) {
      const y0 = Math.max(0, yy - half);
      const y1 = Math.min(h, yy + half + 1);
      for (let xx = 0; xx < w; xx++) {
        const p = yy * w + xx;
        if (isClear(data, p * 4, s)) {
          out[p] = -1;
          continue;
        }
        const x0 = Math.max(0, xx - half);
        const x1 = Math.min(w, xx + half + 1);
        const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        // dark when clearly darker than the neighbourhood, or darker than the global cut-off everywhere
        const dark = y[p] < mean - s.contrastSensitivity || y[p] < Math.min(s.threshold, 60);
        out[p] = (dark ? 1 : 0) ^ (s.invert ? 1 : 0);
      }
    }
    return out;
  }
  for (let p = 0; p < w * h; p++) {
    if (isClear(data, p * 4, s)) out[p] = -1;
    else out[p] = (y[p] < t ? 1 : 0) ^ (s.invert ? 1 : 0);
  }
  return out;
};

/** k-means on a sample of the opaque pixels; returns centres in tone space. */
const kmeans = (points: Float32Array, dims: number, k: number, weightKeys: Int32Array): number[][] => {
  const n = points.length / dims;
  if (!n) return [];
  const dist = (i: number, c: number[]) => {
    let s = 0;
    for (let d = 0; d < dims; d++) s += (points[i * dims + d] - c[d]) ** 2;
    return s;
  };
  // starting colours: coarse colour bins; repeatedly take the bin that is both common and far from those picked
  const bins = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const b = bins.get(weightKeys[i]);
    if (b) {
      for (let d = 0; d < dims; d++) b[d] += points[i * dims + d];
      b[dims]++;
    } else {
      const nb = new Array(dims + 1).fill(0);
      for (let d = 0; d < dims; d++) nb[d] = points[i * dims + d];
      nb[dims] = 1;
      bins.set(weightKeys[i], nb);
    }
  }
  const groups = [...bins.values()].map((b) => ({ c: b.slice(0, dims).map((v) => v / b[dims]), n: b[dims] })).sort((a, b) => b.n - a.n);
  const gd = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  let centres = [groups[0].c];
  const near = groups.map((g) => gd(g.c, groups[0].c));
  const minGap = dims === 1 ? 40 : 400; // don't start two colours on near-identical shades
  while (centres.length < k) {
    let best = -1;
    let score = 0;
    for (let i = 0; i < groups.length; i++) {
      const sc = near[i] * Math.sqrt(groups[i].n);
      if (near[i] > minGap && sc > score) {
        score = sc;
        best = i;
      }
    }
    if (best < 0) break;
    const c = groups[best].c;
    centres.push(c);
    for (let i = 0; i < groups.length; i++) near[i] = Math.min(near[i], gd(groups[i].c, c));
  }
  for (let iter = 0; iter < 12; iter++) {
    const sums = centres.map(() => new Array(dims + 1).fill(0));
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centres.length; c++) {
        const d = dist(i, centres[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      const s = sums[best];
      for (let d = 0; d < dims; d++) s[d] += points[i * dims + d];
      s[dims]++;
    }
    let moved = 0;
    centres = centres.map((c, i) => {
      if (!sums[i][dims]) return c;
      const nc = c.map((_, d) => sums[i][d] / sums[i][dims]);
      moved += gd(nc, c);
      return nc;
    });
    if (moved < 0.01) break;
  }
  return centres;
};

/** Merge colours closer than `tolerance` (0–100 distance scale), weighted by how many pixels each covers. */
export const mergeColors = (colors: RGB[], counts: number[], tolerance: number) => {
  const map = colors.map((_, i) => i);
  if (tolerance <= 0) return map;
  const live = colors.map((c, i) => ({ c: [...c] as RGB, n: counts[i], i }));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let a = 0; a < live.length; a++) {
      for (let b = a + 1; b < live.length; b++) {
        if (colorDistance(live[a].c, live[b].c) > tolerance) continue;
        const [keep, drop] = live[a].n >= live[b].n ? [live[a], live[b]] : [live[b], live[a]];
        const n = keep.n + drop.n || 1;
        keep.c = keep.c.map((v, i) => (v * keep.n + drop.c[i] * drop.n) / n) as RGB;
        keep.n = n;
        for (let m = 0; m < map.length; m++) if (map[m] === drop.i) map[m] = keep.i;
        live.splice(live.indexOf(drop), 1);
        merged = true;
        break outer;
      }
    }
  }
  for (const l of live) colors[l.i] = l.c;
  return map;
};

/** Majority filter: each pixel takes the most common index of its 3×3 neighbourhood (when that wins clearly). */
export const majorityFilter = (labels: Int16Array, w: number, h: number, passes: number) => {
  let cur = labels;
  const tally = new Map<number, number>();
  for (let p = 0; p < passes; p++) {
    const next = new Int16Array(cur);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        tally.clear();
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const v = cur[yy * w + xx];
            tally.set(v, (tally.get(v) ?? 0) + 1);
          }
        }
        let best = cur[y * w + x];
        let bn = tally.get(best) ?? 0;
        for (const [v, n] of tally) {
          if (n > bn) {
            bn = n;
            best = v;
          }
        }
        if (bn >= 5) next[y * w + x] = best;
      }
    }
    cur = next;
  }
  return cur;
};

const countLabels = (labels: Int16Array, k: number) => {
  const counts = new Array(k).fill(0);
  for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) counts[labels[i]]++;
  return counts;
};

/** Colour index map for the regions and pixel engines. */
export const labelImage = (r: Raster, s: TraceSettings, exact = false): LabelMap => {
  const { width: w, height: h, data } = r;
  const total = w * h;
  let labels: Int16Array = new Int16Array(total);
  let colors: RGB[];

  if (s.colorMode === 'bw') {
    labels = binarize(r, s);
    colors = [
      [255, 255, 255],
      [0, 0, 0],
    ];
  } else if (exact) {
    // every distinct colour, if there are few enough
    const index = new Map<number, number>();
    colors = [];
    let tooMany = false;
    for (let p = 0; p < total; p++) {
      if (isClear(data, p * 4, s)) {
        labels[p] = -1;
        continue;
      }
      const c = pixel(data, p * 4, s.transparency);
      const key = (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);
      let id = index.get(key);
      if (id === undefined) {
        if (colors.length >= Math.max(2, s.colors)) {
          tooMany = true;
          break;
        }
        id = colors.length;
        index.set(key, id);
        colors.push(c);
      }
      labels[p] = id;
    }
    if (tooMany) return labelImage(r, s, false);
  } else {
    const gray = s.colorMode === 'gray';
    const dims = gray ? 1 : 3;
    const shift = 8 - Math.min(8, Math.max(1, s.colorPrecision));
    const q = (v: number) => (shift ? ((Math.round(v) >> shift) << shift) + (1 << (shift - 1)) : v);
    const stride = Math.max(1, Math.floor(total / 24000));
    const pts: number[] = [];
    const keys: number[] = [];
    for (let p = 0; p < total; p += stride) {
      if (isClear(data, p * 4, s)) continue;
      const c = pixel(data, p * 4, s.transparency);
      const rr = q(c[0]);
      const gg = q(c[1]);
      const bb = q(c[2]);
      if (gray) pts.push(0.299 * rr + 0.587 * gg + 0.114 * bb);
      else pts.push(...toTone(rr, gg, bb));
      keys.push(((Math.round(rr) >> 4) << 8) | ((Math.round(gg) >> 4) << 4) | (Math.round(bb) >> 4));
    }
    const centres = pts.length ? kmeans(new Float32Array(pts), dims, Math.max(2, s.colors), new Int32Array(keys)) : [];
    colors = centres.map((c) => (gray ? ([c[0], c[0], c[0]] as RGB) : fromTone(c)));
    const tone = centres;
    for (let p = 0; p < total; p++) {
      if (isClear(data, p * 4, s)) {
        labels[p] = -1;
        continue;
      }
      const c = pixel(data, p * 4, s.transparency);
      const v = gray ? [0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]] : toTone(c[0], c[1], c[2]);
      let best = 0;
      let bd = Infinity;
      for (let k = 0; k < tone.length; k++) {
        let d = 0;
        for (let j = 0; j < dims; j++) d += (v[j] - tone[k][j]) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      labels[p] = best;
    }
    if (s.invert) colors = colors.map((c) => [255 - c[0], 255 - c[1], 255 - c[2]] as RGB);
  }

  if (s.colorMerge > 0 && colors.length > 1) {
    const map = mergeColors(colors, countLabels(labels, colors.length), s.colorMerge);
    for (let p = 0; p < total; p++) if (labels[p] >= 0) labels[p] = map[labels[p]];
  }
  if (s.noise > 0) labels = majorityFilter(labels, w, h, Math.min(4, s.noise));
  return { labels, colors, counts: countLabels(labels, colors.length) };
};

/** Main colours of an image with their share, for the "source palette". */
export const extractPalette = (r: Raster, k: number) => {
  const s = { colorMode: 'color', colors: k, colorPrecision: 8, colorMerge: 6, transparency: true, alphaThreshold: 128, invert: false, noise: 0 } as TraceSettings;
  const m = labelImage(r, s);
  const total = m.counts.reduce((a, b) => a + b, 0) || 1;
  return m.colors
    .map((c, i) => ({ c, share: m.counts[i] / total }))
    .filter((x) => x.share > 0.002)
    .sort((a, b) => b.share - a.share);
};
