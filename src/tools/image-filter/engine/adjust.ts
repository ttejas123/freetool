/*
 * Professional adjustments: light, colour and detail sliders, tone curves, levels, colour balance
 * and gradient maps. Pure functions on RGBA buffers.
 */
import type { Img } from './types';
import { blurImg, blurPlane, clamp, grayOf, hexRgb, lum, smooth } from './util';

export interface Light {
  exposure: number; // −100…100  (±2 stops)
  brightness: number; // −100…100
  contrast: number; // −100…100
  highlights: number; // −100…100
  shadows: number; // −100…100
  whites: number; // −100…100  (white point)
  blacks: number; // −100…100  (black point)
  gamma: number; // −100…100  (→ 0.4…2.5)
}
export interface Colour {
  temperature: number; // −100…100
  tint: number; // −100…100 (green ↔ magenta)
  vibrance: number; // −100…100
  saturation: number; // −100…100
  hue: number; // −180…180
}
export interface Detail {
  clarity: number; // −100…100
  sharpness: number; // 0…100
  noise: number; // 0…100 (noise reduction)
}

export type CurvePoint = [number, number];
export interface Curves {
  rgb: CurvePoint[];
  r: CurvePoint[];
  g: CurvePoint[];
  b: CurvePoint[];
}
export interface Levels {
  inBlack: number; // 0…253
  inWhite: number; // 2…255
  gamma: number; // 0.1…9.99
  outBlack: number;
  outWhite: number;
}
/** Each tone range: [cyan↔red, magenta↔green, yellow↔blue], −100…100. */
export interface Balance {
  shadows: [number, number, number];
  midtones: [number, number, number];
  highlights: [number, number, number];
  preserve: boolean;
}
export interface GradientMap {
  on: boolean;
  stops: { pos: number; color: string }[];
  amount: number; // 0…100
}

export interface Adjustments {
  light: Light;
  colour: Colour;
  detail: Detail;
  curves: Curves;
  levels: Levels;
  balance: Balance;
  gradient: GradientMap;
}

const LINE: CurvePoint[] = [
  [0, 0],
  [255, 255],
];

export const DEFAULT_ADJUST: Adjustments = {
  light: { exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, gamma: 0 },
  colour: { temperature: 0, tint: 0, vibrance: 0, saturation: 0, hue: 0 },
  detail: { clarity: 0, sharpness: 0, noise: 0 },
  curves: { rgb: LINE, r: LINE, g: LINE, b: LINE },
  levels: { inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 },
  balance: { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0], preserve: true },
  gradient: {
    on: false,
    stops: [
      { pos: 0, color: '#1b1340' },
      { pos: 0.5, color: '#c2366b' },
      { pos: 1, color: '#ffe8a3' },
    ],
    amount: 100,
  },
};

const isLine = (c: CurvePoint[]) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;
const zero = (o: object) => Object.values(o).every((v) => v === 0);

/** True if the adjustments change nothing (lets the pipeline skip work). */
export const isNeutral = (a: Adjustments) =>
  zero(a.light) &&
  zero(a.colour) &&
  zero(a.detail) &&
  isLine(a.curves.rgb) &&
  isLine(a.curves.r) &&
  isLine(a.curves.g) &&
  isLine(a.curves.b) &&
  a.levels.inBlack === 0 &&
  a.levels.inWhite === 255 &&
  a.levels.gamma === 1 &&
  a.levels.outBlack === 0 &&
  a.levels.outWhite === 255 &&
  [...a.balance.shadows, ...a.balance.midtones, ...a.balance.highlights].every((v) => v === 0) &&
  (!a.gradient.on || a.gradient.amount === 0);

/* ---------- curves ---------- */

/** Monotone cubic interpolation (Fritsch–Carlson) through curve points → 256-entry table. */
export const curveLut = (pts: CurvePoint[]): Uint8ClampedArray => {
  const p = [...pts].sort((a, b) => a[0] - b[0]).filter((q, i, arr) => i === 0 || q[0] !== arr[i - 1][0]);
  const lut = new Uint8ClampedArray(256);
  if (p.length < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  const n = p.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(p[i + 1][0] - p[i][0]);
    m.push((p[i + 1][1] - p[i][1]) / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  for (let x = 0; x < 256; x++) {
    if (x <= p[0][0]) {
      lut[x] = p[0][1];
      continue;
    }
    if (x >= p[n - 1][0]) {
      lut[x] = p[n - 1][1];
      continue;
    }
    let i = 0;
    while (x > p[i + 1][0]) i++;
    const h = dx[i];
    const u = (x - p[i][0]) / h;
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const h11 = u ** 3 - u ** 2;
    lut[x] = h00 * p[i][1] + h10 * h * t[i] + h01 * p[i + 1][1] + h11 * h * t[i + 1];
  }
  return lut;
};

export const levelsLut = (l: Levels) => {
  const lut = new Uint8ClampedArray(256);
  const span = Math.max(1, l.inWhite - l.inBlack);
  for (let i = 0; i < 256; i++) {
    const t = clamp((i - l.inBlack) / span, 0, 1);
    lut[i] = l.outBlack + Math.pow(t, 1 / Math.max(0.05, l.gamma)) * (l.outWhite - l.outBlack);
  }
  return lut;
};

/* ---------- histogram ---------- */

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  l: Uint32Array;
  max: number;
}
export const histogram = (img: Img, step = 1): Histogram => {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const l = new Uint32Array(256);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4 * step) {
    if (d[i + 3] === 0) continue;
    r[d[i]]++;
    g[d[i + 1]]++;
    b[d[i + 2]]++;
    l[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
  }
  let max = 1;
  // ignore the two end bins when scaling, so a clipped sky doesn't flatten the graph
  for (const h of [r, g, b, l]) for (let i = 1; i < 255; i++) max = Math.max(max, h[i]);
  return { r, g, b, l, max };
};

/* ---------- apply ---------- */

/** Applies all adjustments to img in place (unit = real pixels per 1000 px, for blur sizes). */
export const applyAdjustments = (img: Img, a: Adjustments, unit: number): Img => {
  if (isNeutral(a)) return img;
  const d = img.data;
  const L = a.light;
  const C = a.colour;

  // detail first (on the original tones), so later colour work doesn't amplify noise
  if (a.detail.noise > 0) {
    const r = Math.max(1, 1.6 * unit * (0.5 + a.detail.noise / 100));
    const b = blurImg(img, r);
    const bd = b.data;
    const t = 6 + a.detail.noise * 0.35;
    const inv = 1 / (2 * t * t);
    const k = Math.min(1, a.detail.noise / 60);
    for (let i = 0; i < d.length; i += 4) {
      const diff = Math.abs(d[i] - bd[i]) + Math.abs(d[i + 1] - bd[i + 1]) + Math.abs(d[i + 2] - bd[i + 2]);
      const w = Math.exp(-(diff * diff) * inv) * k;
      d[i] += (bd[i] - d[i]) * w;
      d[i + 1] += (bd[i + 1] - d[i + 1]) * w;
      d[i + 2] += (bd[i + 2] - d[i + 2]) * w;
    }
  }

  const expo = Math.pow(2, (L.exposure / 100) * 2);
  const bright = L.brightness * 0.6;
  const ctr = 1 + (L.contrast / 100) * (L.contrast > 0 ? 1 : 0.7);
  const gam = L.gamma >= 0 ? 1 + (L.gamma / 100) * 1.5 : 1 / (1 + (-L.gamma / 100) * 1.5);
  const wp = 255 - L.whites * 0.9; // white point: lower = brighter whites
  const bp = -L.blacks * 0.9; // black point: positive blacks lift
  const temp = C.temperature / 100;
  const tint = C.tint / 100;
  const gainR = 1 + temp * 0.18 + tint * 0.06;
  const gainG = 1 - tint * 0.12;
  const gainB = 1 - temp * 0.18 + tint * 0.06;
  const sat = 1 + C.saturation / 100;
  const vib = C.vibrance / 100;
  const hueA = (C.hue * Math.PI) / 180;
  const ch = Math.cos(hueA);
  const sh = Math.sin(hueA);
  // hue rotation matrix around the grey axis (luma-preserving approximation)
  const hm = [
    0.213 + ch * 0.787 - sh * 0.213, 0.715 - ch * 0.715 - sh * 0.715, 0.072 - ch * 0.072 + sh * 0.928,
    0.213 - ch * 0.213 + sh * 0.143, 0.715 + ch * 0.285 + sh * 0.14, 0.072 - ch * 0.072 - sh * 0.283,
    0.213 - ch * 0.213 - sh * 0.787, 0.715 - ch * 0.715 + sh * 0.715, 0.072 + ch * 0.928 + sh * 0.072,
  ];
  const doLight = !zero(L);
  const doColour = !zero(C);

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (doLight) {
      r *= expo;
      g *= expo;
      b *= expo;
      const l0 = lum(r, g, b) / 255;
      // shadows / highlights: lift or pull only their own tone range
      const shW = (1 - smooth(0, 0.6, l0)) * (L.shadows / 100) * 70;
      const hiW = smooth(0.4, 1, l0) * (L.highlights / 100) * 70;
      const add = bright + shW + hiW;
      r += add;
      g += add;
      b += add;
      // black and white points
      const span = Math.max(1, wp - bp);
      r = ((r - bp) / span) * 255;
      g = ((g - bp) / span) * 255;
      b = ((b - bp) / span) * 255;
      r = (r - 128) * ctr + 128;
      g = (g - 128) * ctr + 128;
      b = (b - 128) * ctr + 128;
      if (gam !== 1) {
        r = 255 * Math.pow(clamp(r / 255, 0, 1), 1 / gam);
        g = 255 * Math.pow(clamp(g / 255, 0, 1), 1 / gam);
        b = 255 * Math.pow(clamp(b / 255, 0, 1), 1 / gam);
      }
    }
    if (doColour) {
      r *= gainR;
      g *= gainG;
      b *= gainB;
      if (hueA) {
        const nr = r * hm[0] + g * hm[1] + b * hm[2];
        const ng = r * hm[3] + g * hm[4] + b * hm[5];
        const nb = r * hm[6] + g * hm[7] + b * hm[8];
        r = nr;
        g = ng;
        b = nb;
      }
      const l = lum(r, g, b);
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const s0 = mx > 0 ? (mx - mn) / Math.max(1, mx) : 0;
      // vibrance boosts dull colours more than strong ones (and protects already-saturated skin)
      const k = sat * (1 + vib * (1 - s0) * (vib > 0 ? 1 : 0.8));
      r = l + (r - l) * k;
      g = l + (g - l) * k;
      b = l + (b - l) * k;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }

  // clarity: local contrast on the mid-tones (large-radius unsharp on luminance)
  if (a.detail.clarity) {
    const { width: w, height: h } = img;
    const g = grayOf(img);
    const base = blurPlane(g, w, h, 25 * unit);
    const k = (a.detail.clarity / 100) * 0.9;
    for (let i = 0, j = 0; j < g.length; i += 4, j++) {
      const mid = 1 - Math.abs(g[j] / 255 - 0.5) * 2;
      const add = (g[j] - base[j]) * k * (0.35 + 0.65 * mid);
      d[i] += add;
      d[i + 1] += add;
      d[i + 2] += add;
    }
  }
  if (a.detail.sharpness > 0) {
    const b = blurImg(img, Math.max(0.6, unit));
    const bd = b.data;
    const k = (a.detail.sharpness / 100) * 1.8;
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] += (d[i + c] - bd[i + c]) * k;
  }

  // levels then curves, folded into one table per channel
  const lv = levelsLut(a.levels);
  const cm = curveLut(a.curves.rgb);
  const luts = [a.curves.r, a.curves.g, a.curves.b].map((c) => {
    const cl = curveLut(c);
    const t = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) t[i] = cl[cm[lv[i]]];
    return t;
  });
  const identity = luts.every((t) => t.every((v, i) => v === i));
  if (!identity) for (let i = 0; i < d.length; i += 4) { d[i] = luts[0][d[i]]; d[i + 1] = luts[1][d[i + 1]]; d[i + 2] = luts[2][d[i + 2]]; }

  // colour balance per tone range
  const B = a.balance;
  if (![...B.shadows, ...B.midtones, ...B.highlights].every((v) => v === 0)) {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const l = lum(r, g, b) / 255;
      const ws = 1 - smooth(0, 0.5, l);
      const wh = smooth(0.5, 1, l);
      const wm = 1 - ws - wh;
      const shift = [0, 1, 2].map((c) => (B.shadows[c] * ws + B.midtones[c] * wm + B.highlights[c] * wh) * 0.5);
      let nr = r + shift[0];
      let ng = g + shift[1];
      let nb = b + shift[2];
      if (B.preserve) {
        const dl = lum(r, g, b) - lum(nr, ng, nb);
        nr += dl;
        ng += dl;
        nb += dl;
      }
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    }
  }

  // gradient map
  const G = a.gradient;
  if (G.on && G.amount > 0 && G.stops.length >= 2) {
    const stops = [...G.stops].sort((x, y) => x.pos - y.pos).map((s) => ({ pos: s.pos, c: hexRgb(s.color) }));
    const table = new Uint8ClampedArray(256 * 3);
    for (let v = 0; v < 256; v++) {
      const t = v / 255;
      let k = 0;
      while (k < stops.length - 2 && t > stops[k + 1].pos) k++;
      const s0 = stops[k];
      const s1 = stops[k + 1];
      const f = clamp((t - s0.pos) / Math.max(1e-6, s1.pos - s0.pos), 0, 1);
      for (let c = 0; c < 3; c++) table[v * 3 + c] = s0.c[c] + (s1.c[c] - s0.c[c]) * f;
    }
    const k = G.amount / 100;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.round(lum(d[i], d[i + 1], d[i + 2])) * 3;
      d[i] += (table[v] - d[i]) * k;
      d[i + 1] += (table[v + 1] - d[i + 1]) * k;
      d[i + 2] += (table[v + 2] - d[i + 2]) * k;
    }
  }
  return img;
};
