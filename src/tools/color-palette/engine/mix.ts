/* Colour interpolation as in CSS Color 4 (color-mix, gradients): premultiplied alpha, hue modes. */
import { color, convert, hueIndex, normHue, type Color, type Coords, type Space } from './spaces';

export type HueMode = 'shorter' | 'longer' | 'increasing' | 'decreasing';
export type MixSpace = 'oklch' | 'oklab' | 'lab' | 'lch' | 'srgb' | 'srgb-linear' | 'hsl' | 'display-p3';

const fixHues = (h1: number, h2: number, mode: HueMode): [number, number] => {
  if (Number.isNaN(h1) && Number.isNaN(h2)) return [0, 0];
  if (Number.isNaN(h1)) return [h2, h2];
  if (Number.isNaN(h2)) return [h1, h1];
  let a = normHue(h1);
  let b = normHue(h2);
  const d = b - a;
  if (mode === 'shorter') {
    if (d > 180) a += 360;
    else if (d < -180) b += 360;
  } else if (mode === 'longer') {
    if (d > 0 && d < 180) a += 360;
    else if (d > -180 && d <= 0) b += 360;
  } else if (mode === 'increasing') {
    if (d < 0) b += 360;
  } else if (d > 0) a += 360;
  return [a, b];
};

/** The colour a fraction t of the way from a to b (t = 0 gives a), in the given space. */
export const mix = (a: Color, b: Color, t: number, space: MixSpace = 'oklch', hue: HueMode = 'shorter'): Color => {
  const A = convert(a, space as Space);
  const B = convert(b, space as Space);
  const hi: number = hueIndex(space as Space);
  const ca = [...A.coords] as Coords;
  const cb = [...B.coords] as Coords;
  // a grey has no hue: borrow the other colour's, so the mix does not swing round the wheel
  if (hi >= 0) [ca[hi], cb[hi]] = fixHues(ca[hi], cb[hi], hue);
  const alpha = A.alpha + (B.alpha - A.alpha) * t;
  const out = [0, 0, 0] as Coords;
  for (let i = 0; i < 3; i++) {
    if (i === hi) {
      out[i] = normHue(ca[i] + (cb[i] - ca[i]) * t);
      continue;
    }
    // premultiply so transparent colours do not drag the mix towards their (invisible) colour
    const pa = ca[i] * A.alpha;
    const pb = cb[i] * B.alpha;
    const v = pa + (pb - pa) * t;
    out[i] = alpha === 0 ? ca[i] + (cb[i] - ca[i]) * t : v / alpha;
  }
  return color(space as Space, out, alpha);
};

/** n evenly spaced colours from a to b, both ends included. */
export const steps = (a: Color, b: Color, n: number, space: MixSpace = 'oklch', hue: HueMode = 'shorter') => Array.from({ length: n }, (_, i) => mix(a, b, n === 1 ? 0 : i / (n - 1), space, hue));
