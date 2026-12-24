/*
 * Line diff that stays fast on large inputs. Myers' algorithm (the `diff` package) costs about
 * O(N·D), so 100k+ lines with thousands of scattered edits run out of time. Here lines that occur
 * exactly once on each side are matched first and the longest in-order run of them is kept as
 * anchors (the "patience" idea); Myers then only runs on the short gaps between anchors.
 * Anchors are exact matches, so the result is still a correct diff, just not always the shortest
 * one. Small inputs skip all of this and go straight to Myers.
 */
import { diffArrays, type ArrayChange } from 'diff';

export interface LineDiffOptions<T> {
  comparator?: (a: T, b: T) => boolean;
  /** Milliseconds for the whole diff. Small inputs return undefined when it runs out; large ones show the gaps not yet done as removed + added. */
  timeout?: number;
  /** Inputs with fewer items in total than this use plain Myers (default 20 000). */
  anchorAbove?: number;
}

type Part<T> = ArrayChange<T>;

/** Longest increasing subsequence of `xs` (by value), as indices into xs. O(n log n). */
const lis = (xs: number[]): number[] => {
  const tails: number[] = [];
  const prev = new Array<number>(xs.length);
  for (let i = 0; i < xs.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[tails[mid]] < xs[i]) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = i;
  }
  const out: number[] = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.push(i);
  return out.reverse();
};

/** Pairs [indexA, indexB] of items unique on both sides, in an order that keeps both increasing. */
export const uniqueAnchors = <T>(a: T[], b: T[]): [number, number][] => {
  const seen = new Map<T, { a: number; b: number; ia: number; ib: number }>();
  a.forEach((x, i) => {
    const s = seen.get(x);
    if (s) s.a++;
    else seen.set(x, { a: 1, b: 0, ia: i, ib: -1 });
  });
  b.forEach((x, i) => {
    const s = seen.get(x);
    if (!s) return;
    s.b++;
    s.ib = i;
  });
  const pairs: [number, number][] = [];
  for (const s of seen.values()) if (s.a === 1 && s.b === 1) pairs.push([s.ia, s.ib]);
  pairs.sort((p, q) => p[0] - q[0]);
  return lis(pairs.map((p) => p[1])).map((i) => pairs[i]);
};

const push = <T>(out: Part<T>[], value: T[], kind: 'same' | 'add' | 'del') => {
  if (!value.length) return;
  const added = kind === 'add';
  const removed = kind === 'del';
  const last = out[out.length - 1];
  if (last && !!last.added === added && !!last.removed === removed) {
    for (const v of value) last.value.push(v);
    last.count = last.value.length;
  } else out.push({ value: [...value], count: value.length, added, removed } as Part<T>);
};

/** Same shape as diffArrays' result: runs of equal, removed and added items. */
export const diffLines = <T>(a: T[], b: T[], o: LineDiffOptions<T> = {}): Part<T>[] | undefined => {
  const timeout = o.timeout ?? 8000;
  const myers = (x: T[], y: T[], ms: number) => diffArrays(x, y, { ...(o.comparator && { comparator: o.comparator }), timeout: Math.max(1, ms) }) as Part<T>[] | undefined;
  if (a.length + b.length < (o.anchorAbove ?? 20_000)) return myers(a, b, timeout);
  const end = Date.now() + timeout;
  const anchors = uniqueAnchors(a, b);
  const out: Part<T>[] = [];
  let ia = 0;
  let ib = 0;
  // a gap too slow to diff (or reached after the time is up) is shown as removed then added:
  // still exact, just coarse
  const gap = (toA: number, toB: number) => {
    const x = a.slice(ia, toA);
    const y = b.slice(ib, toB);
    const left = end - Date.now();
    const parts = x.length && y.length && left > 0 ? myers(x, y, left) : undefined;
    if (parts) for (const p of parts) push(out, p.value, p.added ? 'add' : p.removed ? 'del' : 'same');
    else {
      push(out, x, 'del');
      push(out, y, 'add');
    }
    ia = toA;
    ib = toB;
  };
  for (const [pa, pb] of anchors) {
    gap(pa, pb);
    push(out, [a[pa]], 'same');
    ia = pa + 1;
    ib = pb + 1;
  }
  gap(a.length, b.length);
  return out;
};
