/*
 * Gamut checks and mapping. toGamut follows the CSS Color 4 gamut-mapping algorithm:
 * keep lightness and hue in OKLCH, reduce chroma by binary search until the clipped colour is
 * within a just-noticeable difference (ΔEOK 0.02) of the reduced one.
 */
import { color, convert, type Color, type Coords } from './spaces';

export type Gamut = 'srgb' | 'display-p3';

export const inGamut = (c: Color, g: Gamut = 'srgb', eps = 0.000075) => convert(c, g).coords.every((v) => v >= -eps && v <= 1 + eps);

/** Clamps each channel into the gamut (fast, can shift hue). */
export const clip = (c: Color, g: Gamut = 'srgb'): Color => {
  const v = convert(c, g);
  return color(g, v.coords.map((x) => (Number.isNaN(x) ? 0 : Math.min(1, Math.max(0, x)))) as Coords, v.alpha);
};

export const deltaEOK = (a: Color, b: Color) => {
  const p = convert(a, 'oklab').coords;
  const q = convert(b, 'oklab').coords;
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const JND = 0.02;
const EPSILON = 0.0001;

/** The closest displayable colour in the gamut, as a colour in that gamut's RGB space. */
export const toGamut = (c: Color, g: Gamut = 'srgb'): Color => {
  const origin = convert(c, 'oklch');
  const [L, C, H] = origin.coords;
  if (L >= 1) return color(g, [1, 1, 1], c.alpha);
  if (L <= 0) return color(g, [0, 0, 0], c.alpha);
  if (inGamut(origin, g)) return convert(origin, g);
  let clipped = clip(origin, g);
  if (deltaEOK(clipped, origin) < JND) return clipped;
  let min = 0;
  let max = C;
  let minInGamut = true;
  while (max - min > EPSILON) {
    const chroma = (min + max) / 2;
    const current = color('oklch', [L, chroma, H], c.alpha);
    if (minInGamut && inGamut(current, g)) {
      min = chroma;
      continue;
    }
    clipped = clip(current, g);
    const E = deltaEOK(clipped, current);
    if (E < JND) {
      if (JND - E < EPSILON) return clipped;
      minInGamut = false;
      min = chroma;
    } else max = chroma;
  }
  return clipped;
};

/** Largest OKLCH chroma that stays in the gamut at this lightness and hue. */
export const maxChroma = (L: number, H: number, g: Gamut = 'srgb') => {
  if (L <= 0 || L >= 1) return 0;
  let lo = 0;
  let hi = 0.5;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(color('oklch', [L, mid, H]), g, 0)) lo = mid;
    else hi = mid;
  }
  return lo;
};

/** The lightness where a hue reaches its highest chroma in the gamut (the "cusp"). */
export const cusp = (H: number, g: Gamut = 'srgb') => {
  let bestL = 0.6;
  let bestC = 0;
  for (let L = 0.3; L <= 0.96; L += 0.02) {
    const c = maxChroma(L, H, g);
    if (c > bestC) {
      bestC = c;
      bestL = L;
    }
  }
  return { L: bestL, C: bestC };
};

/** Which gamut a colour fits: 'srgb', 'display-p3' (wider than sRGB) or 'wider'. */
export const gamutOf = (c: Color): 'srgb' | 'display-p3' | 'wider' => (inGamut(c, 'srgb') ? 'srgb' : inGamut(c, 'display-p3') ? 'display-p3' : 'wider');
