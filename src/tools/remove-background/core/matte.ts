/*
 * Colour clean-up along the cut-out edge.
 *   decontaminate: a half-transparent edge pixel is a mix of subject and background colour
 *     (I = α·F + (1−α)·B). The background colour B is estimated from nearby transparent pixels and
 *     removed, so a cut-out from a green wall doesn't keep a green fringe.
 *   despill: limits the key colour's channel (e.g. green) where it is stronger than the other two,
 *     the classic green-screen spill suppression.
 */
import type { Alpha, Raster } from './types';
import { clamp255 } from './types';
import { boxBlur } from './filters';
import { distanceTo } from './distance';

/** Weighted local average of each colour channel (normalised convolution). */
const weightedMean = (r: Raster, weight: Float32Array, radius: number) => {
  const { width: w, height: h } = r;
  const n = w * h;
  const tmp = new Float32Array(n);
  const W = boxBlur(weight.slice(), w, h, radius, tmp);
  const out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 3; c++) {
    const ch = out[c];
    for (let i = 0; i < n; i++) ch[i] = r.data[i * 4 + c] * weight[i];
    boxBlur(ch, w, h, radius, tmp);
    for (let i = 0; i < n; i++) ch[i] = W[i] > 1e-6 ? ch[i] / W[i] : -1;
  }
  return out;
};

/**
 * Edge colour decontamination. Returns a copy of `r` with corrected colours in partially transparent
 * pixels (alpha is not changed). `strength` 0–1; `radius` is how far to look for background colour.
 */
export const decontaminate = (r: Raster, a: Alpha, strength: number, radius = 0): Raster => {
  const out = { width: r.width, height: r.height, data: r.data.slice() };
  if (strength <= 0) return out;
  const { width: w, height: h } = r;
  const n = w * h;
  const rad = radius || Math.max(4, Math.round(Math.max(w, h) / 120));
  const al = new Float32Array(n);
  const bgW = new Float32Array(n);
  const fgW = new Float32Array(n);
  let soft = 0;
  for (let i = 0; i < n; i++) {
    const v = a.data[i] / 255;
    al[i] = v;
    bgW[i] = v < 0.1 ? 1 - v : 0;
    fgW[i] = v > 0.9 ? v : 0;
    if (v > 0.004 && v < 0.996) soft++;
  }
  if (!soft) return out;
  const B = weightedMean(r, bgW, rad);
  const F = weightedMean(r, fgW, rad);
  const d = out.data;
  for (let i = 0; i < n; i++) {
    const v = al[i];
    if (v <= 0.004 || v >= 0.996) continue;
    const p = i * 4;
    for (let c = 0; c < 3; c++) {
      const I = r.data[p + c];
      const bg = B[c][i];
      const fgNear = F[c][i];
      let f: number;
      if (bg < 0) f = fgNear < 0 ? I : fgNear; // no background nearby: use nearby subject colour
      else {
        const solved = (I - (1 - v) * bg) / v;
        // very faint pixels give unstable solutions: lean on the nearby subject colour instead
        const trust = Math.min(1, Math.max(0, (v - 0.05) / 0.45));
        const fallback = fgNear < 0 ? I : fgNear;
        f = fallback + (Math.min(255, Math.max(0, solved)) - fallback) * trust;
      }
      d[p + c] = clamp255(I + (f - I) * strength);
    }
  }
  return out;
};

/** Index (0 r, 1 g, 2 b) of the strongest channel of a colour, or −1 for a neutral grey. */
export const dominantChannel = (rgb: [number, number, number]) => {
  const m = Math.max(...rgb);
  const second = [...rgb].sort((x, y) => y - x)[1];
  if (m - second < 24) return -1;
  return rgb.indexOf(m);
};

/**
 * Spill suppression: where the key channel is stronger than the larger of the other two, pull it
 * down by `strength`. `area` 'edges' fades the effect out within `band` px of the transparent area.
 */
export const despill = (r: Raster, a: Alpha, key: [number, number, number], strength: number, area: 'edges' | 'all', band = 0): Raster => {
  const out = { width: r.width, height: r.height, data: r.data.slice() };
  const c = dominantChannel(key);
  if (strength <= 0 || c < 0) return out;
  const { width: w, height: h } = r;
  const n = w * h;
  const o1 = (c + 1) % 3;
  const o2 = (c + 2) % 3;
  let weight: Float32Array | null = null;
  if (area === 'edges') {
    const bandPx = band || Math.max(6, Math.round(Math.max(w, h) / 80));
    const dist = distanceTo(w, h, (i) => a.data[i] < 128);
    weight = new Float32Array(n);
    for (let i = 0; i < n; i++) weight[i] = dist[i] <= bandPx ? 1 : dist[i] >= bandPx * 2 ? 0 : 1 - (dist[i] - bandPx) / bandPx;
  }
  const d = out.data;
  for (let i = 0; i < n; i++) {
    if (!a.data[i]) continue;
    const k = strength * (weight ? weight[i] : 1);
    if (k <= 0) continue;
    const p = i * 4;
    const limit = Math.max(d[p + o1], d[p + o2]);
    const excess = d[p + c] - limit;
    if (excess > 0) d[p + c] = clamp255(d[p + c] - excess * k);
  }
  return out;
};

/** Average colour of the (mostly) transparent area: the background colour to suppress, or null. */
export const backgroundColour = (r: Raster, a: Alpha): [number, number, number] | null => {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let n = 0;
  const step = Math.max(1, Math.floor((r.width * r.height) / 200_000));
  for (let i = 0; i < a.data.length; i += step) {
    if (a.data[i] > 25) continue;
    s0 += r.data[i * 4];
    s1 += r.data[i * 4 + 1];
    s2 += r.data[i * 4 + 2];
    n++;
  }
  return n ? [Math.round(s0 / n), Math.round(s1 / n), Math.round(s2 / n)] : null;
};
