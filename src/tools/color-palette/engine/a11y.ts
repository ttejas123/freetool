/*
 * Accessibility helpers: WCAG 2 targets, a palette contrast matrix, the smallest lightness change
 * that reaches a target, and colour pairs that get hard to tell apart with a colour vision deficiency.
 * Passing these checks helps, but does not by itself make a design accessible.
 */
import { contrast } from './contrast';
import { simulate, type Vision } from './cvd';
import { deltaE2000 } from './difference';
import { maxChroma, toGamut, type Gamut } from './gamut';
import { color, convert, type Color } from './spaces';

export type Target = 'aa' | 'aaa' | 'large' | 'ui';
export const TARGETS: { id: Target; label: string; ratio: number; use: string }[] = [
  { id: 'aa', label: 'AA', ratio: 4.5, use: 'Body text' },
  { id: 'aaa', label: 'AAA', ratio: 7, use: 'Body text, enhanced' },
  { id: 'large', label: 'AA Large', ratio: 3, use: 'Text from 24px, or 18.66px bold' },
  { id: 'ui', label: 'Non-text', ratio: 3, use: 'Icons, borders, focus rings, chart parts' },
];
export const targetRatio = (t: Target) => TARGETS.find((x) => x.id === t)!.ratio;

/** Contrast of every colour (row = text) on every colour (column = background). */
export const contrastMatrix = (colors: Color[]) => colors.map((fg) => colors.map((bg) => contrast(fg, bg)));

/** One grade for a ratio, for badges. */
export const grade = (ratio: number) => (ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'Large' : 'Fail');

export interface Fix {
  color: Color;
  ratio: number;
  /** CIEDE2000 from the original colour. */
  delta: number;
  direction: 'lighter' | 'darker';
}

/**
 * The closest colour to `change` (same hue, chroma kept where the gamut allows, only lightness moved)
 * that gives at least `target` contrast against `other`. `change` is the text when `side` is 'text'.
 * Returns null when no lightness reaches the target.
 */
export const fixContrast = (change: Color, other: Color, target: number, side: 'text' | 'background' = 'text', gamut: Gamut = 'srgb'): Fix | null => {
  const [L0, C0, Hraw] = convert(change, 'oklch').coords;
  const H = Number.isNaN(Hraw) ? 0 : Hraw;
  const at = (L: number) => convert(toGamut(color('oklch', [L, Math.min(C0, maxChroma(L, H, gamut)), H], change.alpha), gamut), 'oklch');
  const ratioAt = (c: Color) => (side === 'text' ? contrast(c, other) : contrast(other, c));
  const search = (dir: 1 | -1): Fix | null => {
    const end = dir > 0 ? 1 : 0;
    if (ratioAt(at(end)) < target) return null;
    // walk to the first passing lightness, then refine between the last failing and first passing
    let lo = L0;
    let hi = end;
    const step = 0.01 * dir;
    for (let L = L0; dir > 0 ? L <= 1 : L >= 0; L += step) {
      if (ratioAt(at(L)) >= target) {
        hi = L;
        break;
      }
      lo = L;
    }
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (ratioAt(at(mid)) >= target) hi = mid;
      else lo = mid;
    }
    const c = at(hi);
    return { color: c, ratio: ratioAt(c), delta: deltaE2000(change, c), direction: dir > 0 ? 'lighter' : 'darker' };
  };
  if (ratioAt(change) >= target) return { color: change, ratio: ratioAt(change), delta: 0, direction: 'lighter' };
  const up = search(1);
  const down = search(-1);
  if (!up) return down;
  if (!down) return up;
  return up.delta <= down.delta ? up : down;
};

export interface Confusion {
  a: number;
  b: number;
  normal: number;
  simulated: number;
}
/** Pairs that look clearly different with typical vision but alike (ΔE2000 < limit) with the given deficiency. */
export const confusable = (colors: Color[], v: Vision, limit = 8, severity = 1): Confusion[] => {
  const sim = colors.map((c) => simulate(c, v, severity));
  const out: Confusion[] = [];
  for (let i = 0; i < colors.length; i++)
    for (let j = i + 1; j < colors.length; j++) {
      const normal = deltaE2000(colors[i], colors[j]);
      const simulated = deltaE2000(sim[i], sim[j]);
      if (normal >= limit && simulated < limit) out.push({ a: i, b: j, normal, simulated });
    }
  return out.sort((x, y) => x.simulated - y.simulated);
};
