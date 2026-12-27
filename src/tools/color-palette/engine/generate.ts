/*
 * Palette generators, all in one registry. They work in OKLCH (even lightness and colourfulness
 * across hues) and return colours mapped into sRGB. A text seed makes every result repeatable.
 */
import { cusp, maxChroma, toGamut } from './gamut';
import { deltaEOK } from './gamut';
import { between, rng, type Rng } from './random';
import { color, convert, normHue, type Color } from './spaces';

export type GeneratorId =
  | 'monochromatic'
  | 'complementary'
  | 'analogous'
  | 'split-complementary'
  | 'triadic'
  | 'tetradic'
  | 'square'
  | 'pastel'
  | 'neon'
  | 'earth'
  | 'vintage'
  | 'warm'
  | 'cool'
  | 'neutral'
  | 'seasonal'
  | 'dark-mode';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

type L = { L: number; C: number; H: number };
interface Ctx {
  base: L;
  n: number;
  r: Rng;
  season: Season;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const fit = (L: number, C: number, H: number): L => {
  const h = normHue(H);
  return { L: clamp(L, 0.05, 0.98), C: Math.max(0, Math.min(C, maxChroma(clamp(L, 0.05, 0.98), h) * 0.98)), H: h };
};
/** Spreads n values evenly from a to b (a when n = 1). */
const spread = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => (n === 1 ? (a + b) / 2 : a + ((b - a) * i) / (n - 1)));
const GOLDEN = 137.508;

/** Colours on a few hues (offsets from the base hue); extra colours step lighter and darker. */
const harmony = (offsets: number[]) => ({ base, n, r }: Ctx): L[] => {
  const out: L[] = [];
  const K = offsets.length;
  for (let i = 0; i < n; i++) {
    const k = i % K;
    const level = Math.floor(i / K);
    const step = level === 0 ? 0 : (level % 2 ? 1 : -1) * 0.17 * Math.ceil(level / 2);
    const jitter = k === 0 && level === 0 ? 0 : between(r, -0.04, 0.04);
    const L = clamp(base.L + step + jitter, 0.22, 0.95);
    const C = base.C * (level === 0 ? 1 : Math.max(0.35, 1 - 0.2 * level)) * (k === 0 ? 1 : between(r, 0.85, 1));
    out.push(fit(L, C, base.H + offsets[k] + (k === 0 ? 0 : between(r, -4, 4))));
  }
  return out;
};

const fromHues = (hues: number[], Ls: [number, number], Cs: [number, number] | 'max', { n, r }: Ctx) =>
  spread(n, Ls[0], Ls[1])
    .map((L) => L + between(r, -0.03, 0.03))
    .map((L, i) => {
      const H = hues[i % hues.length] + between(r, -6, 6);
      const C = Cs === 'max' ? maxChroma(clamp(L, 0.05, 0.98), normHue(H)) * between(r, 0.9, 0.98) : between(r, Cs[0], Cs[1]);
      return fit(L, C, H);
    });

const SEASONS: Record<Season, { hues: number[]; L: [number, number]; C: [number, number] }> = {
  spring: { hues: [125, 95, 0, 45, 165, 340], L: [0.78, 0.92], C: [0.08, 0.14] },
  summer: { hues: [235, 285, 330, 205, 170, 260], L: [0.68, 0.86], C: [0.05, 0.09] },
  autumn: { hues: [50, 30, 80, 110, 15, 65], L: [0.38, 0.68], C: [0.08, 0.15] },
  winter: { hues: [265, 330, 220, 300, 200, 10], L: [0.25, 0.95], C: [0.03, 0.15] },
};

export interface GeneratorDef {
  id: GeneratorId;
  name: string;
  group: 'Colour wheel' | 'Mood' | 'Theme';
  hint: string;
  run: (c: Ctx) => L[];
}

export const GENERATORS: GeneratorDef[] = [
  {
    id: 'monochromatic',
    name: 'One colour',
    group: 'Colour wheel',
    hint: 'Lighter and darker versions of one hue.',
    run: ({ base, n, r }) => {
      const rel = clamp(base.C / Math.max(0.01, maxChroma(base.L, base.H)), 0.25, 0.95);
      const Ls = spread(n, 0.95, 0.24);
      // put the base colour itself where its lightness fits best
      const at = Ls.reduce((best, L, i) => (Math.abs(L - base.L) < Math.abs(Ls[best] - base.L) ? i : best), 0);
      return Ls.map((L, i) => (i === at ? fit(base.L, base.C, base.H) : fit(L + between(r, -0.015, 0.015), maxChroma(L, base.H) * rel * (L > 0.9 ? 0.6 : 1), base.H)));
    },
  },
  { id: 'complementary', name: 'Opposites', group: 'Colour wheel', hint: 'Your hue and the one across the wheel.', run: harmony([0, 180]) },
  { id: 'analogous', name: 'Neighbours', group: 'Colour wheel', hint: 'Hues next to each other on the wheel.', run: harmony([0, 30, -30, 60, -60]) },
  { id: 'split-complementary', name: 'Split opposites', group: 'Colour wheel', hint: 'Your hue and the two either side of its opposite.', run: harmony([0, 150, 210]) },
  { id: 'triadic', name: 'Triad', group: 'Colour wheel', hint: 'Three hues evenly round the wheel.', run: harmony([0, 120, 240]) },
  { id: 'tetradic', name: 'Rectangle', group: 'Colour wheel', hint: 'Two pairs of opposite hues.', run: harmony([0, 60, 180, 240]) },
  { id: 'square', name: 'Square', group: 'Colour wheel', hint: 'Four hues evenly round the wheel.', run: harmony([0, 90, 180, 270]) },
  {
    id: 'pastel',
    name: 'Pastel',
    group: 'Mood',
    hint: 'Soft, light colours.',
    run: (c) => fromHues(Array.from({ length: c.n }, (_, i) => c.base.H + i * GOLDEN), [0.86, 0.93], [0.05, 0.09], c),
  },
  {
    id: 'neon',
    name: 'Neon',
    group: 'Mood',
    hint: 'The brightest colours a screen can show.',
    run: ({ base, n, r }) =>
      Array.from({ length: n }, (_, i) => {
        // each hue at the lightness where it is most colourful, never too dark
        const H = normHue(base.H + i * GOLDEN + between(r, -6, 6));
        const top = cusp(H);
        const L = clamp(top.L + between(r, -0.04, 0.01), 0.62, 0.92);
        return fit(L, maxChroma(L, H) * between(r, 0.92, 0.99), H);
      }),
  },
  {
    id: 'earth',
    name: 'Earth tones',
    group: 'Mood',
    hint: 'Clay, sand, olive and moss.',
    run: (c) => fromHues([60, 40, 85, 130, 30, 70], [0.34, 0.8], [0.04, 0.11], c),
  },
  {
    id: 'vintage',
    name: 'Vintage',
    group: 'Mood',
    hint: 'Faded, warm, a little dusty.',
    run: (c) => fromHues([c.base.H, 70, c.base.H + 40, 190, 25], [0.5, 0.86], [0.04, 0.09], c),
  },
  {
    id: 'warm',
    name: 'Warm',
    group: 'Mood',
    hint: 'Reds, oranges and yellows.',
    run: (c) => fromHues(spread(c.n, 350, 95).map((h, i) => h + (i % 2) * 8), [0.5, 0.88], [0.1, 0.17], c),
  },
  {
    id: 'cool',
    name: 'Cool',
    group: 'Mood',
    hint: 'Greens, blues and purples.',
    run: (c) => fromHues(spread(c.n, 165, 295), [0.45, 0.88], [0.08, 0.15], c),
  },
  {
    id: 'neutral',
    name: 'Neutral',
    group: 'Mood',
    hint: 'Greys with a slight tint of your hue.',
    run: ({ base, n, r }) => spread(n, 0.97, 0.16).map((L) => fit(L, between(r, 0.006, 0.02), base.H)),
  },
  {
    id: 'seasonal',
    name: 'Season',
    group: 'Mood',
    hint: 'Spring, summer, autumn or winter colours.',
    run: (c) => {
      const s = SEASONS[c.season];
      if (c.season === 'winter') {
        // winter mixes icy lights with deep colours
        return Array.from({ length: c.n }, (_, i) => fit(i % 2 ? between(c.r, 0.9, 0.96) : between(c.r, 0.25, 0.42), i % 2 ? between(c.r, 0.02, 0.05) : between(c.r, 0.1, 0.16), s.hues[i % s.hues.length]));
      }
      return fromHues(s.hues, s.L, s.C, c);
    },
  },
  {
    id: 'dark-mode',
    name: 'Dark mode',
    group: 'Theme',
    hint: 'Background, surface, border, text and accents for a dark interface.',
    run: ({ base, n }) => {
      const H = base.H;
      const roles: L[] = [
        fit(0.17, 0.015, H), // background
        fit(0.23, 0.02, H), // surface
        fit(0.33, 0.025, H), // border
        fit(0.94, 0.01, H), // text
        fit(0.72, Math.max(0.12, base.C), H), // primary
        fit(0.7, 0.02, H), // muted text
        fit(0.78, 0.13, H + 180), // accent
        fit(0.76, 0.12, H + 40), // secondary
        fit(0.75, 0.15, 150), // success
        fit(0.8, 0.14, 85), // warning
        fit(0.68, 0.17, 25), // error
        fit(0.72, 0.12, 240), // info
      ];
      return roles.slice(0, n);
    },
  },
];

export const getGenerator = (id: GeneratorId) => GENERATORS.find((g) => g.id === id)!;

export interface GenerateOptions {
  count: number;
  seed: string;
  /** Start from this colour (else the first locked colour, else a random one). */
  base?: Color | null;
  /** Locked colours by position (null = free). */
  locked?: (Color | null)[];
  season?: Season;
}

const toL = (c: Color): L => {
  const [L, C, H] = convert(c, 'oklch').coords;
  return { L, C, H: Number.isNaN(H) ? 0 : H };
};
const toColor = (l: L): Color => convert(toGamut(color('oklch', [l.L, l.C, l.H]), 'srgb'), 'oklch');

/**
 * A palette of `count` colours. Locked colours stay in their places; the free places get the
 * generated colours that are least like the locked ones.
 */
export const generatePalette = (id: GeneratorId, o: GenerateOptions): Color[] => {
  const r = rng(`${o.seed}|${id}|${o.count}|${o.season ?? ''}`);
  const locked = Array.from({ length: o.count }, (_, i) => o.locked?.[i] ?? null);
  const firstLocked = locked.find((c) => c) ?? null;
  const seedBase: L = { L: between(r, 0.52, 0.68), C: between(r, 0.11, 0.17), H: between(r, 0, 360) };
  const base = o.base ? toL(o.base) : firstLocked ? toL(firstLocked) : seedBase;
  const lockedCount = locked.filter(Boolean).length;
  const ctx: Ctx = { base, n: o.count + lockedCount, r, season: o.season ?? 'spring' };
  let pool = getGenerator(id).run(ctx).map(toColor);
  // drop the generated colours closest to each locked colour
  for (const lc of locked) {
    if (!lc || !pool.length) continue;
    let best = 0;
    pool.forEach((p, i) => {
      if (deltaEOK(p, lc) < deltaEOK(pool[best], lc)) best = i;
    });
    pool = pool.filter((_, i) => i !== best);
  }
  let k = 0;
  return locked.map((lc) => lc ?? pool[k++] ?? pool[pool.length - 1]);
};
