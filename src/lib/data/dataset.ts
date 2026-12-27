/*
 * The dataset every reader produces and every writer takes: named, ordered columns of typed values.
 */
import { conform, inferType, T, type LType } from './types';
import { Decimal, entries, isStruct, struct, type Struct, type Value } from './value';

export interface Column {
  name: string;
  type: LType;
  values: Value[];
  /** Format-specific details (Parquet physical type, Excel number format…). */
  meta?: Record<string, string>;
}

export interface Detail {
  label: string;
  value: string;
}

export interface DatasetMeta {
  /** Registry id of the format it was read from. */
  format: string;
  /** Details shown in the info panel (sheet, row groups, encoding…). */
  details: Detail[];
  /** Things the reader changed or skipped. */
  warnings: string[];
  /** Key/value schema metadata from the file, where the format has it. */
  schema?: Record<string, string>;
}

export interface Dataset {
  columns: Column[];
  rows: number;
  meta: DatasetMeta;
}

export const emptyMeta = (format: string): DatasetMeta => ({ format, details: [], warnings: [] });

/** Unique, non-empty column names: "" → "Column 3", a second "id" → "id (2)". */
export const uniqueNames = (names: string[]): string[] => {
  const used = new Map<string, number>();
  const taken = new Set<string>();
  return names.map((raw, i) => {
    const base = raw.trim() === '' ? `Column ${i + 1}` : raw;
    let name = base;
    let n = used.get(base) ?? 1;
    while (taken.has(name)) name = `${base} (${++n})`;
    used.set(base, n);
    taken.add(name);
    return name;
  });
};

/** The value is stored the way its numeric column type says (number, bigint or Decimal). */
const stored = (v: Value, t: LType): boolean => {
  if (v === null) return true;
  switch (t.t) {
    case 'int':
      return t.bits === 64 ? typeof v === 'bigint' : typeof v === 'number' && Number.isInteger(v);
    case 'bigint':
      return typeof v === 'bigint';
    case 'float':
      return typeof v === 'number';
    case 'decimal':
      return v instanceof Decimal;
    default:
      return true;
  }
};

/** A column from values: the type is inferred and the values conformed to it exactly. */
export const makeColumn = (name: string, values: Value[], type?: LType): Column => {
  let t = type ?? inferType(values);
  let vals = values.map((v) => conform(v, t));
  // decimals: exact precision from the conformed values
  if (!type && t.t === 'decimal') t = inferType(vals);
  // a type that cannot hold every value exactly becomes mixed
  if (!type && vals.some((v) => !stored(v, t))) {
    t = T.mixed;
    vals = values.slice();
  }
  return { name, type: t, values: vals };
};

/** A dataset from records (structs). Columns follow first appearance; missing fields are null. */
export const fromRecords = (records: Value[], format: string): Dataset => {
  const order: string[] = [];
  const index = new Map<string, number>();
  const cols: Value[][] = [];
  let nonObjects = 0;
  records.forEach((r, row) => {
    const rec: Struct = isStruct(r) ? r : (nonObjects++, Object.assign(struct(), { value: r }));
    for (const [k, v] of entries(rec)) {
      let i = index.get(k);
      if (i === undefined) {
        i = order.length;
        index.set(k, i);
        order.push(k);
        cols.push(new Array<Value>(records.length).fill(null));
      }
      cols[i][row] = v;
    }
  });
  const meta = emptyMeta(format);
  if (nonObjects && nonObjects < records.length) meta.warnings.push(`${nonObjects} records were not objects and were put in a "value" column.`);
  return { columns: order.map((name, i) => makeColumn(name, cols[i])), rows: records.length, meta };
};

/** A dataset from a header and rows of values. */
export const fromRows = (header: string[], rows: Value[][], format: string): Dataset => {
  const names = uniqueNames(header);
  return {
    columns: names.map((name, c) => makeColumn(name, rows.map((r) => r[c] ?? null))),
    rows: rows.length,
    meta: emptyMeta(format),
  };
};

/** Row i as a struct (column order kept). */
export const recordAt = (ds: Dataset, i: number, columns = ds.columns): Struct => {
  const o = struct();
  for (const c of columns) o[c.name] = c.values[i] ?? null;
  return o;
};

/** Cells in a dataset. */
export const cellCount = (ds: Dataset) => ds.rows * ds.columns.length;

/** A dataset with only the given rows (in this order). */
export const pickRows = (ds: Dataset, rows: ArrayLike<number>): Dataset => ({
  ...ds,
  rows: rows.length,
  columns: ds.columns.map((c) => ({ ...c, values: Array.from(rows, (r) => c.values[r] ?? null) })),
});
