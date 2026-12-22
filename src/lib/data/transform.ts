/*
 * Non-destructive steps from the source dataset to the output: cell edits, flattening, column
 * choices, trimming, empty rows, duplicates. Plus the grid view: sort, filters and search, which
 * pick rows without changing the data.
 */
import { makeColumn, type Column, type Dataset } from './dataset';
import { typeOfValue, unify, type LType } from './types';
import { compare, entries, isStruct, keyOf, parseDate, parseTimestamp, show, Decimal, type Value } from './value';

export interface ColumnChoice {
  /** Column name in the source (after flattening). */
  name: string;
  /** Name in the output. */
  label: string;
  keep: boolean;
}

export interface Steps {
  /** Turn objects into "a.b" columns. */
  flatten: boolean;
  /** Output columns in order; columns not listed are kept at the end. */
  columns: ColumnChoice[];
  trim: boolean;
  dropEmpty: boolean;
  dedupe: boolean;
}

export const defaultSteps = (): Steps => ({ flatten: false, columns: [], trim: true, dropEmpty: true, dedupe: false });

/** Edits: source row → column (after flattening) → new value. */
export type Edits = Map<number, Map<string, Value>>;

export interface Result {
  dataset: Dataset;
  /** Output row → source row. */
  ids: Int32Array;
  removed: { empty: number; dupes: number };
  /** Column names before the column choices (for the Columns panel). */
  available: { name: string; type: LType }[];
}

const MAX_FLAT_DEPTH = 6;

/** Struct columns → one column per field ("address.city"), nested objects too. Lists stay. */
export const flatten = (ds: Dataset): Dataset => {
  if (!ds.columns.some((c) => c.type.t === 'struct' || (c.type.t === 'mixed' && c.values.some(isStruct)))) return ds;
  const out: Column[] = [];
  const expand = (name: string, values: Value[], depth: number) => {
    const hasStruct = values.some(isStruct);
    const allStructOrNull = values.every((v) => v === null || isStruct(v));
    if (!hasStruct || !allStructOrNull || depth >= MAX_FLAT_DEPTH) {
      out.push(makeColumn(name, values));
      return;
    }
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const v of values) if (isStruct(v)) for (const [k] of entries(v)) if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
    if (!keys.length) {
      out.push(makeColumn(name, values.map(() => null)));
      return;
    }
    for (const k of keys) expand(`${name}.${k}`, values.map((v) => (isStruct(v) && Object.prototype.hasOwnProperty.call(v, k) ? v[k] : null)), depth + 1);
  };
  for (const c of ds.columns) {
    if (c.type.t === 'struct' || c.type.t === 'mixed') expand(c.name, c.values, 0);
    else out.push(c);
  }
  // names made by flattening must not collide with existing ones
  const used = new Set<string>();
  for (const c of out) {
    let n = c.name;
    let k = 2;
    while (used.has(n)) n = `${c.name} (${k++})`;
    used.add(n);
    c.name = n;
  }
  return { ...ds, columns: out };
};

const isEmpty = (v: Value) => v === null || v === '';

export const applySteps = (src: Dataset, steps: Steps, edits: Edits): Result => {
  // 1. flatten, 2. edits (by source row and column name after flattening)
  let ds = steps.flatten ? flatten(src) : src;
  if (edits.size) {
    const base = ds;
    const cols = base.columns.map((c) => {
      let changed: Value[] | null = null;
      for (const [row, m] of edits) {
        if (!m.has(c.name)) continue;
        changed ??= c.values.slice();
        changed[row] = m.get(c.name)!;
      }
      if (!changed) return c;
      let t = c.type;
      for (const v of changed) if (v !== null) t = unify(t, typeOfValue(v));
      return { ...c, values: changed, type: t };
    });
    ds = { ...base, columns: cols };
  }
  const available = ds.columns.map((c) => ({ name: c.name, type: c.type }));
  // 3. columns: chosen order, renamed, dropped; new columns at the end
  const byName = new Map(ds.columns.map((c) => [c.name, c]));
  const listed = new Set(steps.columns.map((c) => c.name));
  const chosen: Column[] = [];
  for (const ch of steps.columns) {
    const c = byName.get(ch.name);
    if (c && ch.keep) chosen.push({ ...c, name: ch.label.trim() || ch.name });
  }
  for (const c of ds.columns) if (!listed.has(c.name)) chosen.push(c);
  // labels must stay unique
  const seen = new Set<string>();
  for (const c of chosen) {
    let n = c.name;
    let k = 2;
    while (seen.has(n)) n = `${c.name} (${k++})`;
    seen.add(n);
    c.name = n;
  }
  // 4. trim
  let columns = chosen.map((c) =>
    steps.trim && (c.type.t === 'string' || c.type.t === 'mixed') ? { ...c, values: c.values.map((v) => (typeof v === 'string' ? v.trim() : v)) } : c,
  );
  // 5. rows: empty and duplicates
  const n = ds.rows;
  let keep: number[] = [];
  let empty = 0;
  let dupes = 0;
  const keys = new Set<string>();
  for (let r = 0; r < n; r++) {
    if (steps.dropEmpty && columns.every((c) => isEmpty(c.values[r] ?? null))) {
      empty++;
      continue;
    }
    if (steps.dedupe) {
      const k = columns.map((c) => keyOf(c.values[r] ?? null)).join('\u0001');
      if (keys.has(k)) {
        dupes++;
        continue;
      }
      keys.add(k);
    }
    keep.push(r);
  }
  if (keep.length !== n) columns = columns.map((c) => ({ ...c, values: keep.map((r) => c.values[r] ?? null) }));
  const ids = Int32Array.from(keep);
  keep = [];
  return { dataset: { ...ds, columns, rows: ids.length }, ids, removed: { empty, dupes }, available };
};

/* ---------- view: sort, filter, search ---------- */

export type FilterOp = 'contains' | 'equals' | 'not' | 'empty' | 'filled' | 'gt' | 'lt' | 'gte' | 'lte';
export interface Filter {
  column: string;
  op: FilterOp;
  value: string;
}
export interface View {
  sort?: { column: string; desc: boolean };
  filters: Filter[];
  search: string;
}

/** A filter's text read as a value comparable with the column's values. */
const operand = (s: string, t: LType): Value => {
  const v = s.trim();
  if (t.t === 'int' || t.t === 'bigint' || t.t === 'float' || t.t === 'decimal') return Decimal.parse(v) ?? v;
  if (t.t === 'date') return parseDate(v) ?? v;
  if (t.t === 'timestamp') return parseTimestamp(v) ?? parseDate(v) ?? v;
  return v;
};

export const viewRows = (ds: Dataset, view: View): Int32Array => {
  const cols = new Map(ds.columns.map((c) => [c.name, c]));
  const tests = view.filters
    .filter((f) => cols.has(f.column) && (f.op === 'empty' || f.op === 'filled' || f.value !== ''))
    .map((f) => {
      const c = cols.get(f.column)!;
      const needle = f.value.toLowerCase();
      const op = operand(f.value, c.type);
      return (r: number) => {
        const v = c.values[r] ?? null;
        switch (f.op) {
          case 'empty':
            return isEmpty(v);
          case 'filled':
            return !isEmpty(v);
          case 'contains':
            return show(v).toLowerCase().includes(needle);
          case 'equals':
            return show(v).toLowerCase() === needle || (typeof op !== 'string' && v !== null && compare(v, op) === 0);
          case 'not':
            return !(show(v).toLowerCase() === needle || (typeof op !== 'string' && v !== null && compare(v, op) === 0));
          default: {
            if (v === null) return false;
            const d = compare(v, op);
            return f.op === 'gt' ? d > 0 : f.op === 'lt' ? d < 0 : f.op === 'gte' ? d >= 0 : d <= 0;
          }
        }
      };
    });
  const q = view.search.trim().toLowerCase();
  const rows: number[] = [];
  for (let r = 0; r < ds.rows; r++) {
    if (!tests.every((t) => t(r))) continue;
    if (q && !ds.columns.some((c) => show(c.values[r] ?? null).toLowerCase().includes(q))) continue;
    rows.push(r);
  }
  if (view.sort && cols.has(view.sort.column)) {
    const c = cols.get(view.sort.column)!;
    const dir = view.sort.desc ? -1 : 1;
    rows.sort((a, b) => {
      const x = c.values[a] ?? null;
      const y = c.values[b] ?? null;
      // empty cells stay last both ways
      if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
      return compare(x, y) * dir || a - b;
    });
  }
  return Int32Array.from(rows);
};
