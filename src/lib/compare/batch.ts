/*
 * Batch comparison: pairs up two lists of files (same path, then same name, then same name without
 * version or date suffixes) and leaves the rest unpaired for the person to match by hand.
 */

export interface NamedFile {
  name: string;
  /** Path inside a folder or ZIP; the name when dropped alone. */
  path: string;
  size: number;
}

export interface Pair<T extends NamedFile> {
  a?: T;
  b?: T;
  /** How the pair was made. */
  by: 'path' | 'name' | 'similar' | 'manual' | 'none';
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();
/** A name without version numbers, dates, copies and "final"/"v2" style markers. */
export const stem = (name: string) =>
  base(name)
    .replace(/\.[^.]+$/, '')
    .replace(/[\s_.-]*(?:\d{4}[-_.]?\d{2}[-_.]?\d{2}|\d{2}[-_.]\d{2}[-_.]\d{4})/g, '')
    .replace(/(?:[\s_-]*(?:\(\d+\)|copy(?: \d+)?|final|draft|old|new|orig(?:inal)?|backup|bak))+$/g, '')
    .replace(/[\s_.-]*v?\d+(?:[._]\d+)*$/g, '')
    .replace(/(?:[\s_-]*(?:\(\d+\)|copy(?: \d+)?|final|draft|old|new|orig(?:inal)?|backup|bak))+$/g, '')
    .replace(/[\s_.-]+/g, ' ')
    .trim();

const ext = (n: string) => (base(n).includes('.') ? base(n).split('.').pop()! : '');

export const pairFiles = <T extends NamedFile>(left: T[], right: T[]): Pair<T>[] => {
  const pairs: Pair<T>[] = [];
  const restA = new Set(left);
  const restB = new Set(right);
  const take = (key: (f: T) => string, by: Pair<T>['by']) => {
    const idx = new Map<string, T[]>();
    for (const f of restB) {
      const k = key(f);
      if (k) idx.set(k, [...(idx.get(k) ?? []), f]);
    }
    for (const f of [...restA]) {
      const k = key(f);
      const list = k ? idx.get(k) : undefined;
      if (!list?.length) continue;
      const g = list.shift()!;
      pairs.push({ a: f, b: g, by });
      restA.delete(f);
      restB.delete(g);
    }
  };
  take((f) => f.path.toLowerCase(), 'path');
  take((f) => base(f.path), 'name');
  take((f) => `${stem(f.path)}.${ext(f.path)}`, 'similar');
  // one file of the same type left on each side: pair them
  if (restA.size === 1 && restB.size === 1 && ext([...restA][0].path) === ext([...restB][0].path)) {
    pairs.push({ a: [...restA][0], b: [...restB][0], by: 'similar' });
    restA.clear();
    restB.clear();
  }
  for (const f of restA) pairs.push({ a: f, by: 'none' });
  for (const f of restB) pairs.push({ b: f, by: 'none' });
  return pairs.sort((x, y) => (x.a ?? x.b)!.path.localeCompare((y.a ?? y.b)!.path));
};

export type BatchStatus = 'waiting' | 'running' | 'same' | 'different' | 'only-left' | 'only-right' | 'error' | 'cancelled';

export interface BatchResult {
  status: BatchStatus;
  /** Short result: "12 lines changed", "3 cells differ". */
  detail: string;
  /** 0–100 for text-like files. */
  similarity?: number;
  ms?: number;
}

/** Runs `fn` over pairs with at most `n` at a time, reporting each result as it finishes. */
export const runBatch = async <T extends NamedFile>(pairs: Pair<T>[], n: number, fn: (p: Pair<T>, signal: AbortSignal) => Promise<BatchResult>, onResult: (i: number, r: BatchResult) => void, signal: AbortSignal) => {
  let next = 0;
  const worker = async () => {
    while (next < pairs.length) {
      const i = next++;
      const p = pairs[i];
      if (signal.aborted) {
        onResult(i, { status: 'cancelled', detail: 'Cancelled' });
        continue;
      }
      if (!p.a || !p.b) {
        onResult(i, { status: p.a ? 'only-left' : 'only-right', detail: p.a ? 'Only in the first set' : 'Only in the second set' });
        continue;
      }
      onResult(i, { status: 'running', detail: 'Comparing…' });
      const t = performance.now();
      try {
        const r = await fn(p, signal);
        onResult(i, { ...r, ms: Math.round(performance.now() - t) });
      } catch (e) {
        onResult(i, { status: signal.aborted ? 'cancelled' : 'error', detail: signal.aborted ? 'Cancelled' : e instanceof Error ? e.message : 'Could not compare' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, pairs.length)) }, worker));
};
