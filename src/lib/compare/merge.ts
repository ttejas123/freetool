/*
 * Three-way merge (diff3) of line-based text: changes made on one side only are taken
 * automatically, identical changes on both sides are taken once, and overlapping or touching
 * changes become conflicts. Conflicts are never resolved silently: each needs a choice, and the
 * merged text keeps git-style markers for any that are left open.
 */
import { diffLines } from './anchored';
import { splitLines } from './rules';

interface Hunk {
  /** Base range [s, e) replaced by `lines`. */
  s: number;
  e: number;
  lines: string[];
}

const hunksOf = (base: string[], side: string[]): Hunk[] => {
  const parts = diffLines(base, side, { timeout: 10_000 }) ?? [{ value: base, removed: true, added: false, count: base.length }, { value: side, added: true, removed: false, count: side.length }];
  const out: Hunk[] = [];
  let bi = 0;
  let cur: Hunk | null = null;
  for (const p of parts) {
    const n = p.count ?? p.value.length;
    if (!p.added && !p.removed) {
      if (cur) out.push(cur);
      cur = null;
      bi += n;
    } else if (p.removed) {
      cur ??= { s: bi, e: bi, lines: [] };
      cur.e += n;
      bi += n;
    } else {
      cur ??= { s: bi, e: bi, lines: [] };
      cur.lines.push(...p.value);
    }
  }
  if (cur) out.push(cur);
  return out;
};

export type Chunk =
  | { type: 'stable'; lines: string[] }
  | { type: 'auto'; from: 'left' | 'right' | 'both'; lines: string[]; base: string[] }
  | { type: 'conflict'; id: number; base: string[]; left: string[]; right: string[] };

export interface MergeResult {
  chunks: Chunk[];
  conflicts: number;
  autoLeft: number;
  autoRight: number;
  autoBoth: number;
  eol: string;
}

/** The text a side has for base[s, e), given its hunks inside that range. */
const sideText = (base: string[], s: number, e: number, hs: Hunk[]): string[] => {
  const out: string[] = [];
  let i = s;
  for (const h of hs) {
    while (i < h.s) out.push(base[i++]);
    out.push(...h.lines);
    i = h.e;
  }
  while (i < e) out.push(base[i++]);
  return out;
};

const same = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);

/** Line endings used by most lines of the texts. */
const eolOf = (...texts: string[]) => {
  let crlf = 0;
  let lf = 0;
  for (const t of texts) {
    crlf += (t.match(/\r\n/g) ?? []).length;
    lf += (t.match(/(?<!\r)\n/g) ?? []).length;
  }
  return crlf > lf ? '\r\n' : '\n';
};

export const merge3 = (baseText: string, leftText: string, rightText: string): MergeResult => {
  const base = splitLines(baseText);
  const left = splitLines(leftText);
  const right = splitLines(rightText);
  const hl = hunksOf(base, left).map((h) => ({ ...h, side: 'left' as const }));
  const hr = hunksOf(base, right).map((h) => ({ ...h, side: 'right' as const }));
  const all = [...hl, ...hr].sort((x, y) => x.s - y.s || x.e - y.e);
  const chunks: Chunk[] = [];
  let pos = 0;
  let id = 0;
  const r: MergeResult = { chunks, conflicts: 0, autoLeft: 0, autoRight: 0, autoBoth: 0, eol: eolOf(baseText, leftText, rightText) };
  let i = 0;
  while (i < all.length) {
    // a region: hunks that overlap or touch (no unchanged base line between them)
    let s = all[i].s;
    let e = all[i].e;
    const group = [all[i++]];
    while (i < all.length && all[i].s <= e) {
      // two pure insertions at different points do not touch; anything else at or before e does
      e = Math.max(e, all[i].e);
      group.push(all[i++]);
    }
    s = Math.min(...group.map((g) => g.s));
    if (pos < s) chunks.push({ type: 'stable', lines: base.slice(pos, s) });
    const gl = group.filter((g) => g.side === 'left');
    const gr = group.filter((g) => g.side === 'right');
    const baseLines = base.slice(s, e);
    if (!gr.length) {
      chunks.push({ type: 'auto', from: 'left', lines: sideText(base, s, e, gl), base: baseLines });
      r.autoLeft++;
    } else if (!gl.length) {
      chunks.push({ type: 'auto', from: 'right', lines: sideText(base, s, e, gr), base: baseLines });
      r.autoRight++;
    } else {
      const lt = sideText(base, s, e, gl);
      const rt = sideText(base, s, e, gr);
      if (same(lt, rt)) {
        chunks.push({ type: 'auto', from: 'both', lines: lt, base: baseLines });
        r.autoBoth++;
      } else {
        chunks.push({ type: 'conflict', id: ++id, base: baseLines, left: lt, right: rt });
        r.conflicts++;
      }
    }
    pos = e;
  }
  if (pos < base.length) chunks.push({ type: 'stable', lines: base.slice(pos) });
  return r;
};

export type Resolution = { pick: 'left' | 'right' | 'base' | 'left-right' | 'right-left' } | { pick: 'custom'; text: string };

export interface MergeNames {
  left?: string;
  base?: string;
  right?: string;
}

/** Merged text. Conflicts without a resolution keep git-style markers (diff3 style, with the base). */
export const mergedText = (r: MergeResult, resolved: ReadonlyMap<number, Resolution>, names: MergeNames = {}): { text: string; open: number } => {
  const out: string[] = [];
  let open = 0;
  for (const c of r.chunks) {
    if (c.type !== 'conflict') {
      out.push(...c.lines);
      continue;
    }
    const res = resolved.get(c.id);
    if (!res) {
      open++;
      out.push(`<<<<<<< ${names.left ?? 'original'}`, ...c.left, `||||||| ${names.base ?? 'base'}`, ...c.base, '=======', ...c.right, `>>>>>>> ${names.right ?? 'modified'}`);
      continue;
    }
    if (res.pick === 'custom') out.push(...splitLines(res.text));
    else if (res.pick === 'left') out.push(...c.left);
    else if (res.pick === 'right') out.push(...c.right);
    else if (res.pick === 'base') out.push(...c.base);
    else if (res.pick === 'left-right') out.push(...c.left, ...c.right);
    else out.push(...c.right, ...c.left);
  }
  return { text: out.length ? out.join(r.eol) + r.eol : '', open };
};

/** Conflict ids in order, for next / previous. */
export const conflictIds = (r: MergeResult) => r.chunks.flatMap((c) => (c.type === 'conflict' ? [c.id] : []));

/** True when a text still holds conflict markers (for warning before download). */
export const hasMarkers = (text: string) => /^<{7} .*$[\s\S]*?^={7}$[\s\S]*?^>{7} /m.test(text);
