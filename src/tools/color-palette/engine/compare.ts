/*
 * Comparing colours and palettes: near-duplicates, similarity groups, a distance matrix, and the best
 * one-to-one matching between two palettes (Hungarian algorithm on colour differences).
 */
import { deltaE, type DeltaE } from './difference';
import type { Color } from './spaces';

export const distanceMatrix = (colors: Color[], m: DeltaE = '2000') => colors.map((a) => colors.map((b) => deltaE(a, b, m)));

/** Pairs closer than `limit` (default: under 2 looks the same to most people). */
export const duplicates = (colors: Color[], limit = 2, m: DeltaE = '2000') => {
  const out: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
    const d = deltaE(colors[i], colors[j], m);
    if (d < limit) out.push({ a: i, b: j, d });
  }
  return out.sort((x, y) => x.d - y.d);
};

/** Groups of similar colours: complete linkage, so every pair inside a group is closer than `limit`. */
export const clusters = (colors: Color[], limit = 10, m: DeltaE = '2000') => {
  const D = distanceMatrix(colors, m);
  let groups = colors.map((_, i) => [i]);
  const link = (a: number[], b: number[]) => Math.max(...a.flatMap((i) => b.map((j) => D[i][j])));
  for (;;) {
    let best: [number, number, number] | null = null;
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const d = link(groups[i], groups[j]);
      if (d < limit && (!best || d < best[2])) best = [i, j, d];
    }
    if (!best) break;
    const [i, j] = best;
    groups = groups.filter((_, k) => k !== i && k !== j).concat([[...groups[i], ...groups[j]].sort((a, b) => a - b)]);
  }
  return groups.sort((a, b) => a[0] - b[0]);
};

/** Minimum-cost assignment for a square cost matrix (Hungarian / Kuhn–Munkres, O(n³)). Returns col for each row. */
export const hungarian = (cost: number[][]) => {
  const n = cost.length;
  const INF = 1e18;
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(INF);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const rowToCol = new Array(n).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j]) rowToCol[p[j] - 1] = j - 1;
  return rowToCol;
};

export interface PaletteMatch {
  pairs: { a: number; b: number; d: number }[];
  unmatchedA: number[];
  unmatchedB: number[];
  /** Mean difference of the matched pairs. */
  mean: number;
  /** Every A–B pair closer than the limit (a colour can appear in several). */
  similar: { a: number; b: number; d: number }[];
}

/** Matches each colour of A to a different colour of B so the total difference is smallest. */
export const matchPalettes = (A: Color[], B: Color[], limit = 5, m: DeltaE = '2000'): PaletteMatch => {
  const n = Math.max(A.length, B.length);
  const D = A.map((a) => B.map((b) => deltaE(a, b, m)));
  const BIG = 1e6;
  const cost = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i < A.length && j < B.length ? D[i][j] : BIG)));
  const col = n ? hungarian(cost) : [];
  const pairs: PaletteMatch['pairs'] = [];
  for (let i = 0; i < A.length; i++) if (col[i] >= 0 && col[i] < B.length) pairs.push({ a: i, b: col[i], d: D[i][col[i]] });
  const usedB = new Set(pairs.map((x) => x.b));
  const similar: PaletteMatch['similar'] = [];
  A.forEach((_, i) => B.forEach((_, j) => D[i][j] < limit && similar.push({ a: i, b: j, d: D[i][j] })));
  return {
    pairs,
    unmatchedA: A.map((_, i) => i).filter((i) => !pairs.some((x) => x.a === i)),
    unmatchedB: B.map((_, j) => j).filter((j) => !usedB.has(j)),
    mean: pairs.length ? pairs.reduce((s, x) => s + x.d, 0) / pairs.length : 0,
    similar: similar.sort((x, y) => x.d - y.d),
  };
};
