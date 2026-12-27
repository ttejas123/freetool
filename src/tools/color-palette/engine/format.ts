/*
 * Writes colours as text. sRGB-based formats (hex, rgb, hsl, hwb, hsv, cmyk) first map the colour
 * into sRGB; lab, lch, oklab, oklch and color(display-p3) keep wide-gamut colours as they are
 * (display-p3 is mapped into P3 when the colour is wider still).
 */
import { toGamut, inGamut } from './gamut';
import { NAMED } from './names';
import { deltaE2000 } from './difference';
import { parseHex } from './parse';
import { convert, type Color } from './spaces';

export type Format = 'hex' | 'rgb' | 'rgba' | 'hsl' | 'hsla' | 'hsv' | 'hwb' | 'cmyk' | 'lab' | 'lch' | 'oklab' | 'oklch' | 'p3';

export const FORMATS: { id: Format; label: string; note?: string }[] = [
  { id: 'hex', label: 'HEX' },
  { id: 'rgb', label: 'RGB' },
  { id: 'rgba', label: 'RGBA' },
  { id: 'hsl', label: 'HSL' },
  { id: 'hsla', label: 'HSLA' },
  { id: 'hsv', label: 'HSV / HSB', note: 'Not a CSS format; used by design apps.' },
  { id: 'hwb', label: 'HWB' },
  { id: 'cmyk', label: 'CMYK', note: 'A simple formula, not a print profile. For accurate print colours, convert with your printer’s ICC profile.' },
  { id: 'lab', label: 'CIELAB' },
  { id: 'lch', label: 'LCH' },
  { id: 'oklab', label: 'OKLab' },
  { id: 'oklch', label: 'OKLCH' },
  { id: 'p3', label: 'Display P3', note: 'Shows its full colour only on wide-gamut screens.' },
];

/** Rounds and drops trailing zeros. */
export const r = (v: number, d = 2) => {
  if (Number.isNaN(v)) return '0';
  const k = 10 ** d;
  const x = Math.round(v * k) / k;
  return String(Object.is(x, -0) ? 0 : x);
};
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const hx = (v: number) => byte(v).toString(16).padStart(2, '0');

export const srgbBytes = (c: Color): [number, number, number] => {
  const s = toGamut(c, 'srgb').coords;
  return [byte(s[0]), byte(s[1]), byte(s[2])];
};

export const toHex = (c: Color, withAlpha = c.alpha < 1) => {
  const s = toGamut(c, 'srgb').coords;
  return `#${hx(s[0])}${hx(s[1])}${hx(s[2])}${withAlpha ? hx(c.alpha) : ''}`;
};

const alphaPart = (a: number) => (a < 1 ? ` / ${r(a, 3)}` : '');

export const formatColor = (c: Color, f: Format): string => {
  const a = c.alpha;
  switch (f) {
    case 'hex':
      return toHex(c);
    case 'rgb':
    case 'rgba': {
      const [R, G, B] = srgbBytes(c);
      return f === 'rgba' || a < 1 ? `rgba(${R}, ${G}, ${B}, ${r(a, 3)})` : `rgb(${R}, ${G}, ${B})`;
    }
    case 'hsl':
    case 'hsla': {
      const [h, s, l] = convert(toGamut(c, 'srgb'), 'hsl').coords;
      return f === 'hsla' || a < 1 ? `hsla(${r(h, 1)}, ${r(s, 1)}%, ${r(l, 1)}%, ${r(a, 3)})` : `hsl(${r(h, 1)}, ${r(s, 1)}%, ${r(l, 1)}%)`;
    }
    case 'hsv': {
      const [h, s, v] = convert(toGamut(c, 'srgb'), 'hsv').coords;
      return `hsv(${r(h, 1)}, ${r(s, 1)}%, ${r(v, 1)}%)`;
    }
    case 'hwb': {
      const [h, w, b] = convert(toGamut(c, 'srgb'), 'hwb').coords;
      return `hwb(${r(h, 1)} ${r(w, 1)}% ${r(b, 1)}%${alphaPart(a)})`;
    }
    case 'cmyk': {
      const [R, G, B] = toGamut(c, 'srgb').coords;
      const k = 1 - Math.max(R, G, B);
      const ch = (v: number) => (k >= 1 ? 0 : (1 - v - k) / (1 - k));
      return `cmyk(${r(ch(R) * 100, 1)}%, ${r(ch(G) * 100, 1)}%, ${r(ch(B) * 100, 1)}%, ${r(k * 100, 1)}%)`;
    }
    case 'lab': {
      const [L, A, B] = convert(c, 'lab').coords;
      return `lab(${r(L, 2)}% ${r(A, 2)} ${r(B, 2)}${alphaPart(a)})`;
    }
    case 'lch': {
      const [L, C, H] = convert(c, 'lch').coords;
      return `lch(${r(L, 2)}% ${r(C, 2)} ${r(H, 2)}${alphaPart(a)})`;
    }
    case 'oklab': {
      const [L, A, B] = convert(c, 'oklab').coords;
      return `oklab(${r(L, 4)} ${r(A, 4)} ${r(B, 4)}${alphaPart(a)})`;
    }
    case 'oklch': {
      const [L, C, H] = convert(c, 'oklch').coords;
      return `oklch(${r(L, 4)} ${r(C, 4)} ${r(H, 2)}${alphaPart(a)})`;
    }
    case 'p3': {
      const p = inGamut(c, 'display-p3') ? convert(c, 'display-p3') : toGamut(c, 'display-p3');
      return `color(display-p3 ${r(p.coords[0], 4)} ${r(p.coords[1], 4)} ${r(p.coords[2], 4)}${alphaPart(a)})`;
    }
  }
};

/** CSS for drawing: hex inside sRGB, otherwise oklch() so wide-gamut screens show the real colour. */
export const cssColor = (c: Color) => (inGamut(c, 'srgb') ? toHex(c) : formatColor(c, 'oklch'));

let named: { name: string; color: Color }[] | null = null;
/** The closest CSS colour name and how far it is (ΔE2000). */
export const nearestName = (c: Color) => {
  named ??= Object.entries(NAMED)
    .filter(([n]) => !n.includes('grey'))
    .map(([name, h]) => ({ name, color: parseHex(h)! }));
  let best = named[0];
  let bestD = Infinity;
  for (const n of named) {
    const d = deltaE2000(c, n.color);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return { name: best.name, distance: bestD };
};
