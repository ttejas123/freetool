/*
 * Shared by JSON, JSON Lines, YAML and XML: find the records in a parsed document, and type text
 * fields (all guesses for XML, where everything is text; only dates for JSON and YAML, where
 * "123" in quotes is meant to be text).
 */
import { fromRecords, type Dataset } from '../dataset';
import { DataError } from '../limits';
import { atPath } from '../json';
import { typeTextColumn, type TextTypes } from '../types';
import { entries, isStruct, struct, type Struct, type Value } from '../value';

/** The records: the value at the path, the top list, or the first list of objects inside an object. */
export const findRecords = (doc: Value, path: string): { records: Value[]; at: string } => {
  if (path.trim()) {
    const v = atPath(doc, path.replace(/\//g, '.'));
    if (v === undefined) throw new DataError(`Nothing found at "${path}". Check the record path.`);
    return { records: Array.isArray(v) ? v : [v], at: path };
  }
  if (Array.isArray(doc)) return { records: doc, at: '' };
  // breadth-first: the shallowest list of objects
  const queue: { v: Value; at: string; depth: number }[] = [{ v: doc, at: '', depth: 0 }];
  while (queue.length) {
    const { v, at, depth } = queue.shift()!;
    if (!isStruct(v) || depth > 6) continue;
    for (const [k, x] of entries(v)) {
      const here = at ? `${at}.${k}` : k;
      if (Array.isArray(x) && x.some((i) => isStruct(i))) return { records: x, at: here };
      if (isStruct(x)) queue.push({ v: x, at: here, depth: depth + 1 });
    }
  }
  return { records: [doc], at: '' };
};

/** Types string leaves path by path (so "price" in every record gets one type). */
export const typeLeaves = (records: Value[], o: TextTypes): Value[] => {
  if (!o.on) return records;
  const paths = new Map<string, (string | null)[]>();
  /** Paths that also hold numbers, lists… somewhere: left alone. */
  const notText = new Set<string>();
  const walk = (v: Value, path: string, row: number, depth: number) => {
    if (depth > 8) return;
    if (typeof v === 'string' || v === null) {
      if (!path) return;
      let a = paths.get(path);
      if (!a) paths.set(path, (a = new Array(records.length).fill(null)));
      if (typeof v === 'string') a[row] = o.emptyIsNull && v === '' ? null : v;
      return;
    }
    if (isStruct(v)) for (const [k, x] of entries(v)) walk(x, path ? `${path}\u0000${k}` : k, row, depth + 1);
    else if (path) notText.add(path);
  };
  records.forEach((r, i) => walk(r, '', i, 0));
  const typed = new Map<string, Value[]>();
  for (const [p, cells] of paths) {
    if (notText.has(p) || cells.every((c) => c === null)) continue;
    const t = typeTextColumn(cells, o);
    if (t.type.t !== 'string') typed.set(p, t.values);
  }
  if (!typed.size) return records;
  const rebuild = (v: Value, path: string, row: number, depth: number): Value => {
    if (depth > 8) return v;
    if (typeof v === 'string') {
      const t = typed.get(path);
      if (!t) return v;
      return t[row] ?? (o.emptyIsNull && v === '' ? null : v);
    }
    if (!isStruct(v)) return v;
    const o2: Struct = struct();
    for (const [k, x] of entries(v)) o2[k] = rebuild(x, path ? `${path}\u0000${k}` : k, row, depth + 1);
    return o2;
  };
  return records.map((r, i) => rebuild(r, '', i, 0));
};

export const recordsToDataset = (doc: Value, path: string, format: string, types: TextTypes): Dataset => {
  const { records, at } = findRecords(doc, path);
  const ds = fromRecords(typeLeaves(records, types), format);
  if (at) ds.meta.details.push({ label: 'Records at', value: at.replace(/\./g, ' › ') });
  return ds;
};
