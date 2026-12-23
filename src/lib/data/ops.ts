/*
 * Steps that run after reading and the basic clean-up: cleaning, casting, calculated columns,
 * joins, grouping, pivots and sampling. Each step is plain JSON (no code), runs on a copy, and
 * reports what it did; a step that fails is skipped with its reason, so the source is never lost.
 *
 * Row identity: steps that keep rows one-to-one (filter, sort, sample…) carry the source row of
 * each output row, so cells stay editable. Steps that make new rows (join, group, pivot…) do not.
 */
import { makeColumn, uniqueNames, type Column, type Dataset } from './dataset';
import { castValue, type CastTo, type DateOrder } from './cast';
import { arith, compile, evaluate, isNum, isTrue, type RunErrors } from './expr';
import { applyMapping, type MapSpec } from './mapping';

export type { CastTo, DateOrder };
import { checkCells, DataError, type Limits } from './limits';
import { T, parseForType, typeTextColumn, type LType } from './types';
import { Decimal, compare, entries, isStruct, keyOf, show, type Value } from './value';

export type Agg = 'count' | 'count_values' | 'count_distinct' | 'sum' | 'mean' | 'median' | 'min' | 'max' | 'first' | 'last' | 'std' | 'join_text';

export type OpBody =
  | { op: 'fill'; column: string; with: 'value' | 'previous' | 'next' | 'mean' | 'median' | 'most'; value?: string }
  | { op: 'replace'; columns: string[]; find: string; with: string; regex?: boolean; matchCase?: boolean; whole?: boolean }
  | { op: 'text'; columns: string[]; how: 'upper' | 'lower' | 'title' | 'trim' | 'squish' | 'nfc' | 'plain' }
  | { op: 'dates'; columns: string[]; order: DateOrder }
  | { op: 'split'; column: string; by: string; parts: number; keep: boolean }
  | { op: 'merge'; columns: string[]; sep: string; name: string; keep: boolean }
  | { op: 'cast'; column: string; to: CastTo; order?: DateOrder }
  | { op: 'rename'; from: string; to: string }
  | { op: 'select'; columns: string[] }
  | { op: 'filter'; expr: string }
  | { op: 'sort'; keys: { column: string; desc: boolean }[] }
  | { op: 'calc'; name: string; expr: string }
  | { op: 'dedupe'; columns: string[]; ignoreCase: boolean; keep: 'first' | 'last' }
  | { op: 'distinct'; columns: string[] }
  | { op: 'join'; with: string; how: 'inner' | 'left' | 'right' | 'full' | 'cross'; on: { left: string; right: string }[] }
  | { op: 'union'; with: string[]; match: 'name' | 'position' }
  | { op: 'group'; by: string[]; aggs: { column: string; fn: Agg; as?: string }[] }
  | { op: 'pivot'; index: string[]; column: string; value: string; fn: Agg }
  | { op: 'unpivot'; keep: string[]; name: string; value: string }
  | { op: 'transpose'; header: boolean }
  | { op: 'explode'; column: string }
  | { op: 'map'; spec: MapSpec }
  | { op: 'sample'; how: 'first' | 'last' | 'random' | 'stratified'; n?: number; percent?: number; by?: string; seed?: number };

export type Op = OpBody & { id: string; off?: boolean };

export interface OpReport {
  id: string;
  rowsIn: number;
  rowsOut: number;
  /** The step could not run and was skipped. */
  error?: string;
  /** Cells that could not be converted or worked out (they became empty). */
  failed?: RunErrors;
  note?: string;
  /** Column names after this step. */
  columns: string[];
}

export interface OpsResult {
  dataset: Dataset;
  /** Output row → source row, or null when rows were made anew. */
  ids: Int32Array | null;
  reports: OpReport[];
}

export interface OpContext {
  /** Other open datasets (for joins and unions), by key. */
  get: (key: string) => Dataset | undefined;
  limits: Limits;
}

/* ---------------- helpers ---------------- */

const col = (ds: Dataset, name: string): Column => {
  const c = ds.columns.find((x) => x.name === name);
  if (!c) throw new DataError(`There is no column called “${name}”.`);
  return c;
};
const withColumns = (ds: Dataset, columns: Column[], rows = ds.rows): Dataset => ({ ...ds, rows, columns });
const pick = (ds: Dataset, rows: ArrayLike<number>): Dataset => ({ ...ds, rows: rows.length, columns: ds.columns.map((c) => ({ ...c, values: Array.from(rows, (i) => c.values[i]) })) });
const pickIds = (ids: Int32Array | null, rows: ArrayLike<number>) => (ids ? Int32Array.from(rows, (i) => ids[i]) : null);
const replaceColumn = (ds: Dataset, c: Column): Dataset => withColumns(ds, ds.columns.map((x) => (x.name === c.name ? c : x)));
/** Keeps the declared type when every value still fits it, else infers again. */
const remake = (c: Column, values: Value[]): Column => ({ ...makeColumn(c.name, values), meta: c.meta });
const newErrors = (): RunErrors => ({ count: 0, examples: [] });
const fail = (e: RunErrors, row: number, message: string) => {
  e.count++;
  if (e.examples.length < 5) e.examples.push({ row, message });
};
const textOnly = (v: Value): v is string => typeof v === 'string';

/** Seeded random numbers (mulberry32): the same seed gives the same sample. */
const rng = (seed: number) => {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/* ---------------- safe regular expressions ---------------- */

const MAX_PATTERN = 300;
const MAX_REGEX_TEXT = 100_000;

/** Refuses patterns that can take exponential time (nested repeats, back-references). */
export const safeRegex = (pattern: string, flags: string): RegExp => {
  if (pattern.length > MAX_PATTERN) throw new DataError(`The pattern is longer than ${MAX_PATTERN} characters.`);
  if (/\\[1-9]|\\k</.test(pattern)) throw new DataError('Back-references (\\1, \\k<name>) are not allowed in patterns.');
  // a group that repeats and contains a repeat: (a+)+, (\w*)*, (a|aa)+
  if (/\((?:[^()\\]|\\.)*(?:[+*]|\{\d+,?\d*\})(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,?\d*\})/.test(pattern) || /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[+*]/.test(pattern))
    throw new DataError('This pattern repeats a group that itself repeats, which can take forever on some text. Simplify it.');
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    throw new DataError(`The pattern is not valid: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`);
  }
};

/* ---------------- aggregation ---------------- */

const sum = (vals: Value[]): Value => {
  let acc: Value = null;
  for (const v of vals) if (isNum(v)) acc = acc === null ? v : arith('+', acc as number, v);
  return acc;
};
const numbers = (vals: Value[]) => vals.filter(isNum);
const toF = (v: Value) => (v instanceof Decimal ? v.toNumber() : Number(v));

export const aggregate = (fn: Agg, vals: Value[]): Value => {
  const present = vals.filter((v) => v !== null);
  switch (fn) {
    case 'count':
      return vals.length;
    case 'count_values':
      return present.length;
    case 'count_distinct':
      return new Set(present.map(keyOf)).size;
    case 'sum':
      return sum(present);
    case 'mean': {
      const n = numbers(present);
      return n.length ? arith('/', sum(n) as number, n.length) : null;
    }
    case 'median': {
      const n = numbers(present).sort(compare);
      if (!n.length) return null;
      const m = n.length >> 1;
      return n.length % 2 ? n[m] : arith('/', arith('+', n[m - 1], n[m]) as number, 2);
    }
    case 'std': {
      const n = numbers(present).map(toF);
      if (n.length < 2) return null;
      const mean = n.reduce((a, b) => a + b, 0) / n.length;
      return Math.sqrt(n.reduce((a, b) => a + (b - mean) ** 2, 0) / (n.length - 1));
    }
    case 'min':
      return present.reduce<Value>((a, b) => (a === null || compare(b, a) < 0 ? b : a), null);
    case 'max':
      return present.reduce<Value>((a, b) => (a === null || compare(b, a) > 0 ? b : a), null);
    case 'first':
      return present[0] ?? null;
    case 'last':
      return present[present.length - 1] ?? null;
    case 'join_text':
      return present.map(show).join(', ');
  }
};

export const AGG_WORD: Record<Agg, string> = { count: 'Rows', count_values: 'Filled cells', count_distinct: 'Different values', sum: 'Sum', mean: 'Average', median: 'Median', min: 'Smallest', max: 'Largest', first: 'First', last: 'Last', std: 'Standard deviation', join_text: 'All values, joined' };

/* ---------------- the steps ---------------- */

type Out = { ds: Dataset; ids: Int32Array | null; failed?: RunErrors; note?: string };

const run = (op: OpBody, ds: Dataset, ids: Int32Array | null, ctx: OpContext): Out => {
  switch (op.op) {
    case 'fill': {
      const c = col(ds, op.column);
      const v = c.values.slice();
      let fillWith: Value = null;
      if (op.with === 'value') {
        const raw = op.value ?? '';
        fillWith = parseForType(raw, c.type) ?? raw;
      } else if (op.with === 'mean' || op.with === 'median') fillWith = aggregate(op.with, v);
      else if (op.with === 'most') {
        const counts = new Map<string, { v: Value; n: number }>();
        for (const x of v) if (x !== null) {
          const k = keyOf(x);
          const e = counts.get(k);
          if (e) e.n++;
          else counts.set(k, { v: x, n: 1 });
        }
        let best: { v: Value; n: number } | null = null;
        for (const e of counts.values()) if (!best || e.n > best.n) best = e;
        fillWith = best?.v ?? null;
      }
      let filled = 0;
      if (op.with === 'previous') {
        let last: Value = null;
        for (let i = 0; i < v.length; i++) {
          if (v[i] === null || v[i] === '') {
            if (last !== null) {
              v[i] = last;
              filled++;
            }
          } else last = v[i];
        }
      } else if (op.with === 'next') {
        let last: Value = null;
        for (let i = v.length - 1; i >= 0; i--) {
          if (v[i] === null || v[i] === '') {
            if (last !== null) {
              v[i] = last;
              filled++;
            }
          } else last = v[i];
        }
      } else if (fillWith !== null) {
        for (let i = 0; i < v.length; i++)
          if (v[i] === null || v[i] === '') {
            v[i] = fillWith;
            filled++;
          }
      }
      return { ds: replaceColumn(ds, remake(c, v)), ids, note: `${filled.toLocaleString()} cells filled` };
    }
    case 'replace': {
      const cols = op.columns.length ? op.columns.map((n) => col(ds, n)) : ds.columns.filter((c) => c.type.t === 'string' || c.type.t === 'mixed');
      let re: RegExp;
      if (op.regex) re = safeRegex(op.whole ? `^(?:${op.find})$` : op.find, op.matchCase ? 'gu' : 'giu');
      else {
        if (!op.find) throw new DataError('Enter the text to find.');
        const esc = op.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        re = new RegExp(op.whole ? `^${esc}$` : esc, op.matchCase ? 'gu' : 'giu');
      }
      let changed = 0;
      let skipped = 0;
      let out = ds;
      for (const c of cols) {
        let touched = false;
        const v = c.values.map((x) => {
          if (!textOnly(x)) return x;
          if (op.regex && x.length > MAX_REGEX_TEXT) {
            skipped++;
            return x;
          }
          re.lastIndex = 0;
          // the replacement is literal text: $ has no special meaning
          const y = x.replace(re, () => op.with);
          if (y !== x) {
            changed++;
            touched = true;
          }
          return y;
        });
        if (touched) out = replaceColumn(out, remake(c, v));
      }
      return { ds: out, ids, note: `${changed.toLocaleString()} cells changed${skipped ? `; ${skipped} very long cells skipped` : ''}` };
    }
    case 'text': {
      let out = ds;
      let changed = 0;
      const f: (s: string) => string =
        op.how === 'upper' ? (s) => s.toUpperCase()
        : op.how === 'lower' ? (s) => s.toLowerCase()
        : op.how === 'title' ? (s) => s.toLowerCase().replace(/(^|[\s\-'(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
        : op.how === 'trim' ? (s) => s.trim()
        : op.how === 'squish' ? (s) => s.trim().replace(/\s+/g, ' ')
        : op.how === 'nfc' ? (s) => s.normalize('NFC')
        : (s) => s.normalize('NFD').replace(/\p{M}/gu, '');
      for (const name of op.columns) {
        const c = col(ds, name);
        const v = c.values.map((x) => {
          if (!textOnly(x)) return x;
          const y = f(x);
          if (y !== x) changed++;
          return y;
        });
        out = replaceColumn(out, remake(c, v));
      }
      return { ds: out, ids, note: `${changed.toLocaleString()} cells changed` };
    }
    case 'dates':
    case 'cast': {
      const names = op.op === 'dates' ? op.columns : [op.column];
      const to: CastTo = op.op === 'dates' ? 'date' : op.to;
      const order: DateOrder = op.order ?? 'iso';
      const failed = newErrors();
      let out = ds;
      for (const name of names) {
        const c = col(ds, name);
        let values: Value[];
        if (to === 'auto') {
          values = typeTextColumn(c.values.map((x) => (x === null ? null : show(x))), { on: true, dates: true }).values;
        } else {
          values = c.values.map((x, i) => {
            let y = castValue(x, to, order);
            // "dates" keeps date and time when the text has a time
            if (op.op === 'dates' && y === undefined) y = castValue(x, 'timestamp', order);
            if (y === undefined) {
              fail(failed, i, `“${show(x).slice(0, 40)}” in ${name} is not a ${to === 'int' ? 'whole number' : to === 'bool' ? 'yes/no value' : to}`);
              return null;
            }
            return y;
          });
        }
        const type: LType | undefined = to === 'text' ? T.string : to === 'number' ? { t: 'float', bits: 64 } : undefined;
        out = replaceColumn(out, { ...makeColumn(c.name, values, type), meta: c.meta });
      }
      return { ds: out, ids, failed: failed.count ? failed : undefined };
    }
    case 'split': {
      const c = col(ds, op.column);
      if (!op.by) throw new DataError('Enter the separator to split on.');
      const pieces = c.values.map((x) => (x === null ? null : show(x).split(op.by)));
      const n = Math.min(100, op.parts > 0 ? op.parts : Math.max(1, ...pieces.map((p) => p?.length ?? 0)));
      const names = uniqueNames([...ds.columns.map((x) => x.name), ...Array.from({ length: n }, (_, k) => `${c.name} ${k + 1}`)]).slice(ds.columns.length);
      const made = names.map((nm, k) =>
        makeColumn(
          nm,
          pieces.map((p) => {
            if (!p) return null;
            // the last part keeps the rest when the count is fixed
            const piece = k === n - 1 && op.parts > 0 ? p.slice(k).join(op.by) : p[k];
            return piece === undefined ? null : piece;
          }),
        ),
      );
      const at = ds.columns.indexOf(c);
      const cols = [...ds.columns.slice(0, at + (op.keep ? 1 : 0)), ...made, ...ds.columns.slice(at + 1)];
      return { ds: withColumns(ds, cols), ids };
    }
    case 'merge': {
      const cs = op.columns.map((n) => col(ds, n));
      if (cs.length < 2) throw new DataError('Choose at least two columns to merge.');
      const name = uniqueNames([...ds.columns.filter((x) => op.keep || !op.columns.includes(x.name)).map((x) => x.name), op.name || cs.map((x) => x.name).join(' ')]).pop()!;
      const v = Array.from({ length: ds.rows }, (_, i) => {
        const parts = cs.map((x) => x.values[i]).filter((x) => x !== null && x !== '');
        return parts.length ? parts.map(show).join(op.sep) : null;
      });
      const at = ds.columns.indexOf(cs[0]);
      const rest = ds.columns.filter((x) => op.keep || !op.columns.includes(x.name));
      const insertAt = op.keep ? at + 1 : rest.findIndex((x) => ds.columns.indexOf(x) > at);
      const cols = rest.slice();
      cols.splice(insertAt < 0 ? cols.length : insertAt, 0, makeColumn(name, v, T.string));
      return { ds: withColumns(ds, cols), ids };
    }
    case 'rename': {
      const c = col(ds, op.from);
      const to = op.to.trim();
      if (!to) throw new DataError('Enter the new name.');
      if (to !== c.name && ds.columns.some((x) => x.name === to)) throw new DataError(`There is already a column called “${to}”.`);
      return { ds: withColumns(ds, ds.columns.map((x) => (x === c ? { ...x, name: to } : x))), ids };
    }
    case 'select': {
      const cols = op.columns.map((n) => col(ds, n));
      if (!cols.length) throw new DataError('Choose at least one column.');
      return { ds: withColumns(ds, cols), ids };
    }
    case 'filter': {
      const c = compile(op.expr, ds);
      const { values, errors } = evaluate(c, ds.rows);
      const keep: number[] = [];
      for (let i = 0; i < ds.rows; i++) if (isTrue(values[i])) keep.push(i);
      return { ds: pick(ds, keep), ids: pickIds(ids, keep), failed: errors.count ? errors : undefined };
    }
    case 'sort': {
      const keys = op.keys.map((k) => ({ c: col(ds, k.column), desc: k.desc }));
      if (!keys.length) throw new DataError('Choose a column to sort by.');
      const order = Array.from({ length: ds.rows }, (_, i) => i);
      order.sort((a, b) => {
        for (const { c, desc } of keys) {
          const x = c.values[a];
          const y = c.values[b];
          // empty cells stay last either way
          if (x === null || y === null) {
            if (x !== y) return x === null ? 1 : -1;
            continue;
          }
          const r = compare(x, y);
          if (r) return desc ? -r : r;
        }
        return a - b;
      });
      return { ds: pick(ds, order), ids: pickIds(ids, order) };
    }
    case 'calc': {
      const name = op.name.trim();
      if (!name) throw new DataError('Enter a name for the new column.');
      const c = compile(op.expr, ds);
      const { values, errors } = evaluate(c, ds.rows);
      const made = makeColumn(name, values);
      const exists = ds.columns.some((x) => x.name === name);
      return { ds: withColumns(ds, exists ? ds.columns.map((x) => (x.name === name ? made : x)) : [...ds.columns, made]), ids, failed: errors.count ? errors : undefined, note: exists ? `Replaced the column ${name}` : undefined };
    }
    case 'dedupe':
    case 'distinct': {
      const cs = op.columns.length ? op.columns.map((n) => col(ds, n)) : ds.columns;
      const fold = op.op === 'dedupe' && op.ignoreCase;
      const key = (i: number) => cs.map((c) => {
        const v = c.values[i];
        return typeof v === 'string' && fold ? `s${v.trim().toLocaleLowerCase()}` : keyOf(v ?? null);
      }).join('\u0000');
      const seen = new Map<string, number>();
      const last = op.op === 'dedupe' && op.keep === 'last';
      for (let i = 0; i < ds.rows; i++) {
        const k = key(i);
        if (!seen.has(k) || last) seen.set(k, i);
      }
      const keep = [...seen.values()].sort((a, b) => a - b);
      const removed = ds.rows - keep.length;
      if (op.op === 'distinct') {
        const narrowed = { ...ds, columns: cs };
        return { ds: pick(narrowed, keep), ids: null, note: `${keep.length.toLocaleString()} different combinations` };
      }
      return { ds: pick(ds, keep), ids: pickIds(ids, keep), note: `${removed.toLocaleString()} duplicate rows removed` };
    }
    case 'join': {
      const other = ctx.get(op.with);
      if (!other) throw new DataError('The other file is not open.');
      if (op.how !== 'cross' && !op.on.length) throw new DataError('Choose the columns that match.');
      const L = op.on.map((p) => col(ds, p.left));
      const R = op.on.map((p) => col(other, p.right));
      const kl = (i: number) => L.map((c) => keyOf(c.values[i] ?? null)).join('\u0000');
      const kr = (i: number) => R.map((c) => keyOf(c.values[i] ?? null)).join('\u0000');
      const hasNull = (cs: Column[], i: number) => cs.some((c) => c.values[i] === null);
      const pairs: [number, number][] = [];
      const maxRows = Math.floor(ctx.limits.cells / Math.max(1, ds.columns.length + other.columns.length));
      const push = (a: number, b: number) => {
        if (pairs.length >= maxRows) throw new DataError(`The joined table would have more than ${maxRows.toLocaleString()} rows, more than this device can hold. Check the matching columns, or filter first.`);
        pairs.push([a, b]);
      };
      if (op.how === 'cross') {
        if (ds.rows * other.rows > maxRows) throw new DataError(`Every row with every row would make ${(ds.rows * other.rows).toLocaleString()} rows, more than this device can hold (${maxRows.toLocaleString()}).`);
        for (let a = 0; a < ds.rows; a++) for (let b = 0; b < other.rows; b++) push(a, b);
      } else {
        const index = new Map<string, number[]>();
        // empty keys never match, as in SQL
        for (let b = 0; b < other.rows; b++) if (!hasNull(R, b)) {
          const k = kr(b);
          const list = index.get(k);
          if (list) list.push(b);
          else index.set(k, [b]);
        }
        const used = new Uint8Array(other.rows);
        for (let a = 0; a < ds.rows; a++) {
          const hits = hasNull(L, a) ? undefined : index.get(kl(a));
          if (hits) for (const b of hits) {
            push(a, b);
            used[b] = 1;
          }
          else if (op.how === 'left' || op.how === 'full') push(a, -1);
        }
        if (op.how === 'right' || op.how === 'full') for (let b = 0; b < other.rows; b++) if (!used[b]) push(-1, b);
        if (op.how === 'right') {
          // right join: unmatched left rows were added above for none; keep matched pairs and right-only rows
          for (let i = pairs.length - 1; i >= 0; i--) if (pairs[i][1] === -1) pairs.splice(i, 1);
        }
      }
      // key columns with the same name appear once (filled from either side)
      const sameKey = new Set(op.how === 'cross' ? [] : op.on.filter((p) => p.left === p.right).map((p) => p.right));
      const rightCols = other.columns.filter((c) => !sameKey.has(c.name));
      const names = uniqueNames([...ds.columns.map((c) => c.name), ...rightCols.map((c) => c.name)]);
      const leftOut = ds.columns.map((c, k) => {
        const partner = sameKey.has(c.name) ? other.columns.find((x) => x.name === c.name)! : null;
        return makeColumn(names[k], pairs.map(([a, b]) => (a >= 0 ? (c.values[a] ?? null) : partner && b >= 0 ? (partner.values[b] ?? null) : null)));
      });
      const rightOut = rightCols.map((c, k) => makeColumn(names[ds.columns.length + k], pairs.map(([, b]) => (b >= 0 ? (c.values[b] ?? null) : null))));
      const out = withColumns(ds, [...leftOut, ...rightOut], pairs.length);
      checkCells(out.rows, out.columns.length, ctx.limits);
      return { ds: out, ids: null, note: `${pairs.length.toLocaleString()} rows` };
    }
    case 'union': {
      const others = op.with.map((k) => {
        const o = ctx.get(k);
        if (!o) throw new DataError('One of the files to append is not open.');
        return o;
      });
      const all = [ds, ...others];
      const total = all.reduce((s, d) => s + d.rows, 0);
      let names: string[];
      if (op.match === 'name') {
        names = [];
        for (const d of all) for (const c of d.columns) if (!names.includes(c.name)) names.push(c.name);
      } else names = ds.columns.map((c) => c.name).concat(Array.from({ length: Math.max(0, Math.max(...all.map((d) => d.columns.length)) - ds.columns.length) }, (_, k) => `Column ${ds.columns.length + k + 1}`));
      checkCells(total, names.length, ctx.limits);
      const cols = names.map((name, k) => {
        const v: Value[] = [];
        for (const d of all) {
          const c = op.match === 'name' ? d.columns.find((x) => x.name === name) : d.columns[k];
          for (let i = 0; i < d.rows; i++) v.push(c ? (c.values[i] ?? null) : null);
        }
        return makeColumn(name, v);
      });
      return { ds: withColumns(ds, cols, total), ids: null, note: `${total.toLocaleString()} rows from ${all.length} files` };
    }
    case 'group': {
      const by = op.by.map((n) => col(ds, n));
      if (!op.aggs.length && !by.length) throw new DataError('Choose columns to group by or something to count.');
      const groups = new Map<string, number[]>();
      for (let i = 0; i < ds.rows; i++) {
        const k = by.map((c) => keyOf(c.values[i] ?? null)).join('\u0000');
        const g = groups.get(k);
        if (g) g.push(i);
        else groups.set(k, [i]);
      }
      const rows = [...groups.values()];
      const aggs = op.aggs.length ? op.aggs : [{ column: '', fn: 'count' as Agg }];
      const names = uniqueNames([...by.map((c) => c.name), ...aggs.map((a) => a.as?.trim() || (a.fn === 'count' ? 'Rows' : `${AGG_WORD[a.fn]} of ${a.column}`))]);
      const cols = [
        ...by.map((c, k) => makeColumn(names[k], rows.map((g) => c.values[g[0]] ?? null))),
        ...aggs.map((a, k) => {
          const c = a.fn === 'count' ? null : col(ds, a.column);
          return makeColumn(names[by.length + k], rows.map((g) => aggregate(a.fn, c ? g.map((i) => c.values[i] ?? null) : g.map(() => null))));
        }),
      ];
      return { ds: withColumns(ds, cols, rows.length), ids: null, note: `${rows.length.toLocaleString()} groups` };
    }
    case 'pivot': {
      const index = op.index.map((n) => col(ds, n));
      const pc = col(ds, op.column);
      const vc = op.fn === 'count' ? null : col(ds, op.value);
      const heads = new Map<string, Value>();
      for (const v of pc.values) {
        const k = keyOf(v ?? null);
        if (!heads.has(k)) heads.set(k, v ?? null);
        if (heads.size > 1000) throw new DataError(`${pc.name} has more than 1,000 different values, too many to become columns.`);
      }
      const headKeys = [...heads.keys()];
      const groups = new Map<string, { first: number; cells: Map<string, number[]> }>();
      for (let i = 0; i < ds.rows; i++) {
        const k = index.map((c) => keyOf(c.values[i] ?? null)).join('\u0000');
        let g = groups.get(k);
        if (!g) groups.set(k, (g = { first: i, cells: new Map() }));
        const h = keyOf(pc.values[i] ?? null);
        const cell = g.cells.get(h);
        if (cell) cell.push(i);
        else g.cells.set(h, [i]);
      }
      const gs = [...groups.values()];
      checkCells(gs.length, index.length + headKeys.length, ctx.limits);
      const names = uniqueNames([...index.map((c) => c.name), ...headKeys.map((k) => (heads.get(k) === null ? '(empty)' : show(heads.get(k)!)))]);
      const cols = [
        ...index.map((c, k) => makeColumn(names[k], gs.map((g) => c.values[g.first] ?? null))),
        ...headKeys.map((h, k) =>
          makeColumn(
            names[index.length + k],
            gs.map((g) => {
              const rows = g.cells.get(h);
              if (!rows) return op.fn === 'count' || op.fn === 'count_values' || op.fn === 'count_distinct' ? 0 : null;
              return aggregate(op.fn, vc ? rows.map((i) => vc.values[i] ?? null) : rows.map(() => null));
            }),
          ),
        ),
      ];
      return { ds: withColumns(ds, cols, gs.length), ids: null, note: `${gs.length.toLocaleString()} rows × ${headKeys.length} new columns` };
    }
    case 'unpivot': {
      const keep = op.keep.map((n) => col(ds, n));
      const melt = ds.columns.filter((c) => !op.keep.includes(c.name));
      if (!melt.length) throw new DataError('Leave at least one column to turn into rows.');
      const rows = ds.rows * melt.length;
      checkCells(rows, keep.length + 2, ctx.limits);
      const names = uniqueNames([...keep.map((c) => c.name), op.name || 'Column', op.value || 'Value']);
      const cols = [
        ...keep.map((c, k) => makeColumn(names[k], Array.from({ length: rows }, (_, r) => c.values[Math.floor(r / melt.length)] ?? null))),
        makeColumn(names[keep.length], Array.from({ length: rows }, (_, r) => melt[r % melt.length].name), T.string),
        makeColumn(names[keep.length + 1], Array.from({ length: rows }, (_, r) => melt[r % melt.length].values[Math.floor(r / melt.length)] ?? null)),
      ];
      return { ds: withColumns(ds, cols, rows), ids: null };
    }
    case 'transpose': {
      if (ds.rows > 5000) throw new DataError('Only tables with up to 5,000 rows can be turned sideways.');
      const first = op.header ? ds.columns[0] : null;
      const rest = op.header ? ds.columns.slice(1) : ds.columns;
      const names = uniqueNames([op.header ? (ds.columns[0]?.name ?? 'Column') : 'Column', ...Array.from({ length: ds.rows }, (_, i) => (first ? (first.values[i] === null ? '' : show(first.values[i]!)) : `Row ${i + 1}`))]);
      const cols = [makeColumn(names[0], rest.map((c) => c.name), T.string), ...Array.from({ length: ds.rows }, (_, i) => makeColumn(names[i + 1], rest.map((c) => c.values[i] ?? null)))];
      return { ds: withColumns(ds, cols, rest.length), ids: null };
    }
    case 'explode': {
      const c = col(ds, op.column);
      const src: number[] = [];
      const items: Value[] = [];
      for (let i = 0; i < ds.rows; i++) {
        const v = c.values[i];
        if (Array.isArray(v) && v.length) for (const x of v) {
          src.push(i);
          items.push(x);
        }
        else {
          src.push(i);
          items.push(Array.isArray(v) ? null : (v ?? null));
        }
        if (src.length > ctx.limits.cells) throw new DataError('Too many rows after splitting the lists.');
      }
      checkCells(src.length, ds.columns.length, ctx.limits);
      const out = pick(ds, src);
      return { ds: replaceColumn(out, makeColumn(c.name, items)), ids: null, note: `${src.length.toLocaleString()} rows` };
    }
    case 'map': {
      const { dataset, reports } = applyMapping(ds, op.spec);
      const failed = newErrors();
      const notes: string[] = [];
      for (const r of reports) {
        if (r.notFound) notes.push(`${r.name}: source not found`);
        if (r.missing) notes.push(`${r.name}: ${r.missing.toLocaleString()} required cells empty`);
        failed.count += r.failed.count;
        for (const ex of r.failed.examples) if (failed.examples.length < 5) failed.examples.push({ row: ex.row, message: `${r.name}: ${ex.message}` });
      }
      return { ds: dataset, ids, failed: failed.count ? failed : undefined, note: notes.join('; ') || undefined };
    }
    case 'sample': {
      const all = ds.rows;
      const want = (n: number) => Math.max(0, Math.min(n, op.n !== undefined ? op.n : Math.round((n * (op.percent ?? 10)) / 100)));
      let keep: number[];
      if (op.how === 'first') keep = Array.from({ length: want(all) }, (_, i) => i);
      else if (op.how === 'last') {
        const n = want(all);
        keep = Array.from({ length: n }, (_, i) => all - n + i);
      } else {
        const rand = rng(op.seed ?? 1);
        const pickFrom = (rows: number[], n: number) => {
          // partial Fisher–Yates, then back in file order
          const a = rows.slice();
          for (let i = 0; i < Math.min(n, a.length); i++) {
            const j = i + Math.floor(rand() * (a.length - i));
            [a[i], a[j]] = [a[j], a[i]];
          }
          return a.slice(0, n);
        };
        if (op.how === 'random') keep = pickFrom(Array.from({ length: all }, (_, i) => i), want(all));
        else {
          // the same share from every group
          const by = col(ds, op.by ?? '');
          const groups = new Map<string, number[]>();
          for (let i = 0; i < all; i++) {
            const k = keyOf(by.values[i] ?? null);
            const g = groups.get(k);
            if (g) g.push(i);
            else groups.set(k, [i]);
          }
          const share = op.n !== undefined ? op.n / Math.max(1, all) : (op.percent ?? 10) / 100;
          keep = [];
          for (const g of groups.values()) for (const i of pickFrom(g, Math.max(1, Math.round(g.length * share)))) keep.push(i);
        }
        keep.sort((a, b) => a - b);
      }
      return { ds: pick(ds, keep), ids: pickIds(ids, keep), note: `${keep.length.toLocaleString()} rows kept` };
    }
  }
};

export const applyOps = (ds: Dataset, ids: Int32Array | null, ops: Op[], ctx: OpContext): OpsResult => {
  const reports: OpReport[] = [];
  let cur = ds;
  let curIds = ids;
  for (const op of ops) {
    if (op.off) continue;
    const rowsIn = cur.rows;
    try {
      const r = run(op, cur, curIds, ctx);
      cur = r.ds;
      curIds = r.ids;
      reports.push({ id: op.id, rowsIn, rowsOut: cur.rows, failed: r.failed, note: r.note, columns: cur.columns.map((c) => c.name) });
    } catch (e) {
      reports.push({ id: op.id, rowsIn, rowsOut: rowsIn, error: e instanceof Error ? e.message : 'This step could not run.', columns: cur.columns.map((c) => c.name) });
    }
  }
  return { dataset: cur, ids: curIds, reports };
};

/** Plain record of a value for previews and errors. */
export const describe = (v: Value): string => (v === null ? 'empty' : isStruct(v) ? `{${entries(v).length} fields}` : show(v));
