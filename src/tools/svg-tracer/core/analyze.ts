/*
 * Image analysis for "Automatic settings": plain measurements (colour spread, saturation, ink
 * coverage, edge and noise levels, background), turned into a recommended mode and values by
 * simple rules. Each recommendation comes with the measurements that led to it.
 */
import type { Raster } from './types';
import { otsu } from './quantize';
import { detectBackground, resizeRaster } from './preprocess';
import { toHex } from './color';
import type { ModeId } from './modes';

export interface Analysis {
  mode: ModeId;
  colors: number;
  threshold: number;
  noise: number;
  background: { color: string; share: number; transparent: boolean };
  /** Short reasons, in plain words. */
  reasons: string[];
  metrics: {
    width: number;
    height: number;
    distinctColors: number;
    top4: number;
    top8: number;
    saturation: number;
    ink: number;
    edges: number;
    noise: number;
    transparent: number;
  };
}

/**
 * Size of the square blocks an upscaled pixel-art image is made of (1 = not blocky).
 * In upscaled pixel art every colour change falls on the block grid, in both directions;
 * in a smooth drawing (even one with big flat areas) the changes fall anywhere.
 */
export const pixelBlock = (r: Raster) => {
  const { width: w, height: h, data } = r;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
  // positions of colour changes along sampled rows (x) and columns (y)
  const xs: number[] = [];
  const ys: number[] = [];
  const rowStep = Math.max(1, Math.floor(h / 300));
  const colStep = Math.max(1, Math.floor(w / 300));
  for (let y = 0; y < h; y += rowStep) for (let x = 1; x < w; x++) if (u32[y * w + x] !== u32[y * w + x - 1]) xs.push(x);
  for (let x = 0; x < w; x += colStep) for (let y = 1; y < h; y++) if (u32[y * w + x] !== u32[(y - 1) * w + x]) ys.push(y);
  if (xs.length < 16 || ys.length < 16) return 1;
  for (const k of [16, 12, 10, 8, 6, 5, 4, 3, 2]) {
    const onGrid = (list: number[]) => list.filter((v) => v % k === 0).length / list.length;
    if (onGrid(xs) > 0.97 && onGrid(ys) > 0.97) return k;
  }
  return 1;
};

export const analyzeImage = (src: Raster): Analysis => {
  const r = resizeRaster(src, 320);
  const { width: w, height: h, data } = r;
  const n = w * h;
  const bins = new Map<number, number>();
  const hist = new Uint32Array(256);
  const luma = new Float32Array(n);
  let opaque = 0;
  let sat = 0;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (data[i + 3] < 128) {
      luma[p] = 255;
      continue;
    }
    opaque++;
    const R = data[i];
    const G = data[i + 1];
    const B = data[i + 2];
    const key = ((R >> 3) << 10) | ((G >> 3) << 5) | (B >> 3);
    bins.set(key, (bins.get(key) ?? 0) + 1);
    const y = 0.299 * R + 0.587 * G + 0.114 * B;
    luma[p] = y;
    hist[Math.round(y)]++;
    const mx = Math.max(R, G, B);
    const mn = Math.min(R, G, B);
    sat += mx ? (mx - mn) / mx : 0;
  }
  const total = Math.max(1, opaque);
  const sorted = [...bins.values()].sort((a, b) => b - a);
  const cover = (k: number) => sorted.slice(0, k).reduce((a, b) => a + b, 0) / total;
  // colours that matter: 5-bit bins holding at least 0.4 % of the image
  const distinct = sorted.filter((c) => c / total >= 0.004).length;
  const t = otsu(hist);
  let ink = 0;
  for (let p = 0; p < n; p++) if (data[p * 4 + 3] >= 128 && luma[p] < t) ink++;
  // edges: mean gradient; noise: share of pixels far from their 3×3 median
  let edge = 0;
  let noisy = 0;
  const win: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      edge += Math.abs(luma[p + 1] - luma[p - 1]) + Math.abs(luma[p + w] - luma[p - w]);
      win.length = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win.push(luma[p + dy * w + dx]);
      win.sort((a, b) => a - b);
      if (Math.abs(luma[p] - win[4]) > 24) noisy++;
    }
  }
  const inner = Math.max(1, (w - 2) * (h - 2));
  const metrics = {
    width: src.width,
    height: src.height,
    distinctColors: distinct,
    top4: cover(4),
    top8: cover(8),
    saturation: sat / total,
    ink: ink / total,
    edges: edge / inner / 255,
    noise: noisy / inner,
    transparent: 1 - opaque / n,
  };
  const bg = detectBackground(r);
  const reasons: string[] = [];
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  let mode: ModeId;

  const small = Math.max(src.width, src.height) <= 128;
  const block = small ? 1 : pixelBlock(src);
  // (in a tiny sprite almost every pixel is an edge, so the noise measure doesn't apply)
  if (metrics.top8 > 0.97 && (small || (block > 1 && metrics.noise < 0.05))) {
    mode = 'pixel';
    reasons.push(block > 1 ? `Made of ${block}×${block} px blocks in a few exact colours (pixel art)` : `Small image (${src.width}×${src.height}) made of a few exact colours`);
  } else if (metrics.saturation < 0.12) {
    const twoTone = cover(2) > 0.85 || hist[0] + hist[255] > total * 0.6;
    if (metrics.ink < 0.1 && metrics.edges < 0.12) {
      mode = metrics.noise > 0.03 ? 'sketch' : 'signature';
      reasons.push(`Thin dark lines covering ${pct(metrics.ink)} of a light background`);
    } else if (twoTone) {
      mode = 'bw';
      reasons.push('Mostly two tones of grey');
    } else {
      mode = 'grayscale';
      reasons.push('No colour, many shades of grey');
    }
  } else if (metrics.top4 > 0.9) {
    mode = distinct <= 4 && src.width * src.height <= 512 * 512 ? 'icon' : 'logo';
    reasons.push(`4 colours cover ${pct(metrics.top4)} of the image`);
  } else if (metrics.top8 > 0.75) {
    mode = 'color';
    reasons.push(`8 colours cover ${pct(metrics.top8)} of the image`);
  } else {
    mode = 'photo';
    reasons.push(`Colour is spread over many shades (8 colours cover only ${pct(metrics.top8)})`);
  }
  const colors = Math.max(2, Math.min(32, mode === 'photo' ? Math.max(16, Math.round(distinct / 3)) : distinct || 2));
  if (mode !== 'pixel' && mode !== 'bw' && mode !== 'signature' && mode !== 'sketch') reasons.push(`${colors} colours suggested`);
  const noise = metrics.noise > 0.06 ? 2 : metrics.noise > 0.02 ? 1 : 0;
  if (noise) reasons.push(`Some noise found (${pct(metrics.noise)} of pixels), so specks are filtered`);
  if (metrics.transparent > 0.01) reasons.push(`${pct(metrics.transparent)} of the image is transparent and stays empty`);
  else if (bg.share > 0.6) reasons.push(`Background is ${toHex(bg.color)} on ${pct(bg.share)} of the edge`);
  return {
    mode,
    colors,
    threshold: t,
    noise,
    background: { color: toHex(bg.color), share: bg.share, transparent: bg.transparent },
    reasons,
    metrics,
  };
};
