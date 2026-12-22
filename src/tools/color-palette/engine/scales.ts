/*
 * Tonal scales in OKLCH (even steps for the eye):
 *   - 11-step 50–950 scales (the Tailwind naming), optionally anchored so the exact base colour is one step;
 *   - tints, shades, tones, saturation and lightness scales;
 *   - neutral and semantic (success, warning, error, info) scales;
 *   - a dark-theme version of a scale;
 *   - evenly spaced steps between two colours.
 * Every colour is mapped into the chosen gamut.
 */
import { maxChroma, toGamut, type Gamut } from './gamut';
import { mix, type HueMode, type MixSpace } from './mix';
import { color, convert, type Color } from './spaces';

export const STEP_NAMES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
/** Lightness targets for 50…950 (OKLCH L). */
export const STEP_L = [0.975, 0.94, 0.885, 0.81, 0.71, 0.63, 0.555, 0.49, 0.425, 0.375, 0.27];
/** Share of the base colour's chroma at each step: paler and deeper ends carry less colour. */
const STEP_C = [0.12, 0.26, 0.5, 0.75, 0.92, 1, 0.97, 0.88, 0.76, 0.64, 0.46];

export interface ScaleOptions {
  /** Keep the base colour itself as the nearest step. */
  anchor?: boolean;
  /** Degrees the hue turns from the darkest to the lightest step. */
  hueShift?: number;
  /** Multiplies the chroma (1 = as the base colour). */
  chroma?: number;
  gamut?: Gamut;
}
export interface Scale {
  names: (number | string)[];
  colors: Color[];
  /** Index of the step that is exactly the base colour, or −1. */
  anchor: number;
}

const lch = (c: Color) => {
  const [L, C, H] = convert(c, 'oklch').coords;
  return { L, C, H: Number.isNaN(H) ? 0 : H, grey: Number.isNaN(H) || C < 1e-4 };
};
const make = (L: number, C: number, H: number, g: Gamut) => {
  const l = Math.min(1, Math.max(0, L));
  return convert(toGamut(color('oklch', [l, Math.max(0, Math.min(C, maxChroma(l, H, g))), H]), g), 'oklch');
};

/** The 50…950 scale of a colour. */
export const tonalScale = (base: Color, o: ScaleOptions = {}): Scale => {
  const { anchor = true, hueShift = 0, chroma = 1, gamut = 'srgb' } = o;
  const b = lch(base);
  let targets = [...STEP_L];
  let k = -1;
  if (anchor) {
    // nearest step by lightness; warp the targets so that step lands exactly on the base
    k = targets.reduce((best, L, i) => (Math.abs(L - b.L) < Math.abs(targets[best] - b.L) ? i : best), 0);
    const first = Math.max(STEP_L[0], b.L + 0.01);
    const last = Math.min(STEP_L[10], b.L - 0.01);
    targets = targets.map((L, i) => {
      if (i === k) return b.L;
      if (i < k) return first + ((L - STEP_L[0]) / (STEP_L[k] - STEP_L[0] || 1)) * (b.L - first);
      return b.L + ((L - STEP_L[k]) / (STEP_L[10] - STEP_L[k] || 1)) * (last - b.L);
    });
  }
  const peak = b.C / (k >= 0 ? STEP_C[k] : 1);
  const colors = targets.map((L, i) => {
    if (i === k) return convert(toGamut(base, gamut), 'oklch');
    const H = b.H + (hueShift * (L - b.L)) / 0.7;
    return make(L, b.grey ? 0 : peak * STEP_C[i] * chroma, H, gamut);
  });
  return { names: STEP_NAMES, colors, anchor: k };
};

/** A neutral (grey) scale with a little of the hue of `tint`. `amount` 0–1 (1 = clearly tinted). */
export const neutralScale = (tint: Color | null, amount = 0.3, gamut: Gamut = 'srgb'): Scale => {
  const H = tint ? lch(tint).H : 0;
  const c = 0.03 * amount;
  return { names: STEP_NAMES, colors: STEP_L.map((L, i) => make(L, c * (0.6 + 0.4 * STEP_C[i]), H, gamut)), anchor: -1 };
};

export type Semantic = 'success' | 'warning' | 'error' | 'info';
export const SEMANTIC_HUES: Record<Semantic, number> = { success: 150, warning: 75, error: 27, info: 250 };
const SEMANTIC_C: Record<Semantic, number> = { success: 0.17, warning: 0.17, error: 0.22, info: 0.18 };

/** Shortest signed hue difference b − a, in degrees. */
const hueDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/** A semantic scale; `harmony` 0–1 turns its hue up to 15° towards the brand hue. */
export const semanticScale = (kind: Semantic, brand: Color | null, harmony = 0, gamut: Gamut = 'srgb'): Scale => {
  let H = SEMANTIC_HUES[kind];
  if (brand && harmony > 0) {
    const d = hueDiff(H, lch(brand).H);
    H += Math.max(-15, Math.min(15, d)) * harmony;
  }
  const base = make(0.63, SEMANTIC_C[kind], H, gamut);
  return tonalScale(base, { anchor: false, gamut });
};

/** The same scale for a dark theme: 50 is the darkest step, colour slightly softened. */
export const darkVariant = (s: Scale, gamut: Gamut = 'srgb'): Scale => ({
  names: s.names,
  colors: [...s.colors].reverse().map((c) => {
    const x = lch(c);
    return make(x.L, x.C * 0.9, x.H, gamut);
  }),
  anchor: s.anchor >= 0 ? s.colors.length - 1 - s.anchor : -1,
});

export type SimpleScale = 'tints' | 'shades' | 'tones' | 'saturation' | 'lightness';

/** `n` steps of one kind, starting from the colour itself (saturation and lightness span the full range). */
export const simpleScale = (base: Color, kind: SimpleScale, n: number, gamut: Gamut = 'srgb'): Scale => {
  const b = lch(base);
  const names = Array.from({ length: n }, (_, i) => i + 1);
  const t = (i: number) => (n === 1 ? 0 : i / (n - 1));
  let colors: Color[];
  switch (kind) {
    case 'tints':
      colors = names.map((_, i) => convert(toGamut(mix(base, color('oklch', [1, 0, b.H]), (i / n) * 0.95, 'oklab'), gamut), 'oklch'));
      break;
    case 'shades':
      colors = names.map((_, i) => convert(toGamut(mix(base, color('oklch', [0, 0, b.H]), (i / n) * 0.95, 'oklab'), gamut), 'oklch'));
      break;
    case 'tones':
      colors = names.map((_, i) => make(b.L, b.C * (1 - i / n), b.H, gamut));
      break;
    case 'saturation':
      colors = names.map((_, i) => make(b.L, maxChroma(b.L, b.H, gamut) * t(i), b.H, gamut));
      break;
    case 'lightness':
      colors = names.map((_, i) => {
        const L = 0.97 - 0.82 * t(i);
        return make(L, b.C, b.H, gamut);
      });
      break;
  }
  return { names, colors, anchor: kind === 'saturation' || kind === 'lightness' ? -1 : 0 };
};

/** `n` colours from a to b, interpolated in `space` (OKLab gives even perceptual steps). */
export const betweenScale = (a: Color, b: Color, n: number, space: MixSpace = 'oklab', hue: HueMode = 'shorter', gamut: Gamut = 'srgb'): Scale => ({
  names: Array.from({ length: n }, (_, i) => i + 1),
  colors: Array.from({ length: n }, (_, i) => convert(toGamut(mix(a, b, n === 1 ? 0 : i / (n - 1), space, hue), gamut), 'oklch')),
  anchor: 0,
});
