/* Seeded randomness, so the same seed always gives the same palette. */

/** 32-bit hash of a text seed (FNV-1a). */
export const hashSeed = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export type Rng = () => number;

/** mulberry32: small, fast, good enough for colour choices. Returns numbers in [0, 1). */
export const rng = (seed: number | string): Rng => {
  let a = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const between = (r: Rng, a: number, b: number) => a + (b - a) * r();

const WORDS = ['amber', 'birch', 'cedar', 'delta', 'ember', 'fern', 'glow', 'harbor', 'iris', 'jade', 'kite', 'lumen', 'maple', 'nova', 'opal', 'pine', 'quartz', 'reef', 'sage', 'tide', 'umber', 'velvet', 'willow', 'zest'];
/** A short readable seed like "maple-42". */
export const newSeed = (r: Rng = Math.random) => `${WORDS[Math.floor(r() * WORDS.length)]}-${Math.floor(r() * 900) + 100}`;
