/* Colour helpers shared by the tracer, the palette panel and the exports. */

export type RGB = [number, number, number];
export type HSL = [number, number, number];

const clamp255 = (v: number) => Math.round(Math.min(255, Math.max(0, v)));

export const toHex = (c: readonly number[]) => '#' + c.slice(0, 3).map((v) => clamp255(v).toString(16).padStart(2, '0')).join('');

/** #rgb or #rrggbb (any case) → [r,g,b]; null when it isn't a hex colour. */
export const parseHex = (hex: string): RGB | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

/** Normalised #rrggbb, or the fallback when the input is not a hex colour. */
export const safeHex = (hex: string, fallback = '#000000') => {
  const c = parseHex(hex);
  return c ? toHex(c) : fallback;
};

export const luma = ([r, g, b]: readonly number[]) => 0.299 * r + 0.587 * g + 0.114 * b;

export const rgbToHsl = ([r, g, b]: readonly number[]): HSL => {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [Math.round(h) % 360, Math.round(s * 100), Math.round(l * 100)];
};

export const hslToRgb = ([h, s, l]: readonly number[]): RGB => {
  h = (((h % 360) + 360) % 360) / 360;
  s = Math.min(100, Math.max(0, s)) / 100;
  l = Math.min(100, Math.max(0, l)) / 100;
  if (s === 0) return [clamp255(l * 255), clamp255(l * 255), clamp255(l * 255)];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [clamp255(hue(h + 1 / 3) * 255), clamp255(hue(h) * 255), clamp255(hue(h - 1 / 3) * 255)];
};

/*
 * Perceptual-ish distance: brightness plus colour difference, with colour weighted up so a pale
 * tint stays apart from white. Cheap enough to run per pixel.
 */
const CHROMA = 2;
export const toTone = (r: number, g: number, b: number): RGB => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [y, (b - y) * CHROMA, (r - y) * CHROMA];
};
export const fromTone = ([y, cb, cr]: readonly number[]): RGB => {
  const r = y + cr / CHROMA;
  const b = y + cb / CHROMA;
  return [r, (y - 0.299 * r - 0.114 * b) / 0.587, b];
};
/** Distance between two colours on a 0–100-ish scale (0 = same). */
export const colorDistance = (a: readonly number[], b: readonly number[]) => {
  const ta = toTone(a[0], a[1], a[2]);
  const tb = toTone(b[0], b[1], b[2]);
  return Math.sqrt((ta[0] - tb[0]) ** 2 + (ta[1] - tb[1]) ** 2 + (ta[2] - tb[2]) ** 2) / 4.4;
};
export const hexDistance = (a: string, b: string) => {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return ca && cb ? colorDistance(ca, cb) : Infinity;
};

export const grayOf = (hex: string) => {
  const c = parseHex(hex) ?? [0, 0, 0];
  const y = luma(c);
  return toHex([y, y, y]);
};
