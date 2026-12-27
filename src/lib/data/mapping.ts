/*
 * Schema mapping: build a table with chosen target columns from source columns or paths inside
 * nested values ("address.city", "tags[0]"), with types, defaults and required checks, and a
 * report of every cell that did not fit. Mappings convert to and from JSON Schema.
 */
import { makeColumn, type Dataset } from './dataset';
import { DataError } from './limits';
import { castValue, type CastTo, type DateOrder } from './cast';
import type { RunErrors } from './expr';
import { typeLabel, type LType } from './types';
import { Decimal, LocalDate, Timestamp, isStruct, show, type Value } from './value';

export interface MapField {
  name: string;
  /** Source column, or a path into nested values: address.city, items[0].sku */
  from: string;
  type: CastTo;
  /** Used when the source is empty (as text; converted to the type). */
  default?: string;
  required?: boolean;
}

export interface MapSpec {
  fields: MapField[];
  /** Day order for text dates. */
  order?: DateOrder;
}

export interface FieldReport {
  name: string;
  /** Required cells still empty after the default. */
  missing: number;
  /** Cells that did not convert to the type (they are empty). */
  failed: RunErrors;
  /** The source was not found. */
  notFound?: boolean;
}

type Seg = { key: string } | { index: number };

const parsePath = (path: string): Seg[] => {
  const segs: Seg[] = [];
  const re = /([^.[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) segs.push(m[2] !== undefined ? { index: Number(m[2]) } : { key: m[1] });
  return segs;
};

const walk = (v: Value, segs: Seg[]): Value => {
  let cur: Value = v;
  for (const s of segs) {
    if (cur === null) return null;
    if ('index' in s) cur = Array.isArray(cur) ? (cur[s.index] ?? null) : null;
    else cur = isStruct(cur) && Object.hasOwn(cur, s.key) ? cur[s.key] : null;
  }
  return cur;
};

/** The values for a source: a column, or the longest column-name prefix plus a path. */
export const resolveSource = (ds: Dataset, from: string): Value[] | null => {
  const exact = ds.columns.find((c) => c.name === from);
  if (exact) return exact.values;
  const segs = parsePath(from);
  for (let k = segs.length - 1; k >= 1; k--) {
    const head = segs.slice(0, k);
    if (head.some((s) => 'index' in s)) continue;
    const name = head.map((s) => (s as { key: string }).key).join('.');
    const c = ds.columns.find((x) => x.name === name);
    if (c) {
      const rest = segs.slice(k);
      return c.values.map((v) => walk(v ?? null, rest));
    }
  }
  return null;
};

export const applyMapping = (ds: Dataset, spec: MapSpec): { dataset: Dataset; reports: FieldReport[] } => {
  if (!spec.fields.length) throw new DataError('Add at least one column to the mapping.');
  const names = new Set<string>();
  const reports: FieldReport[] = [];
  const columns = spec.fields.map((f) => {
    const name = f.name.trim();
    if (!name) throw new DataError('Every mapped column needs a name.');
    if (names.has(name)) throw new DataError(`The name “${name}” is used twice.`);
    names.add(name);
    const src = resolveSource(ds, f.from);
    const rep: FieldReport = { name, missing: 0, failed: { count: 0, examples: [] }, notFound: !src && !!f.from };
    const fallback = f.default !== undefined && f.default !== '' ? (castValue(f.default, f.type, spec.order ?? 'iso') ?? null) : null;
    if (f.default && fallback === null) throw new DataError(`The default for “${name}” is not a ${f.type}.`);
    const values = Array.from({ length: ds.rows }, (_, i) => {
      let v: Value = src ? (src[i] ?? null) : null;
      if (v !== null && v !== '') {
        const c = castValue(v, f.type, spec.order ?? 'iso');
        if (c === undefined) {
          rep.failed.count++;
          if (rep.failed.examples.length < 5) rep.failed.examples.push({ row: i, message: `“${show(v).slice(0, 40)}” is not a ${f.type}` });
          v = null;
        } else v = c;
      } else v = null;
      if (v === null) v = fallback;
      if (v === null && f.required) rep.missing++;
      return v;
    });
    reports.push(rep);
    return makeColumn(name, values, f.type === 'text' ? { t: 'string' } : f.type === 'number' ? { t: 'float', bits: 64 } : undefined);
  });
  return { dataset: { ...ds, columns }, reports };
};

/* ---------------- JSON Schema ---------------- */

const CAST_OF = (t: LType): CastTo => {
  switch (t.t) {
    case 'int':
    case 'bigint':
      return 'int';
    case 'float':
      return 'number';
    case 'decimal':
      return 'decimal';
    case 'bool':
      return 'bool';
    case 'date':
      return 'date';
    case 'timestamp':
      return 'timestamp';
    default:
      return 'text';
  }
};

/** A starting mapping: every column as it is. */
export const suggestMapping = (ds: Dataset): MapSpec => ({ fields: ds.columns.map((c) => ({ name: c.name, from: c.name, type: c.type.t === 'mixed' || c.type.t === 'list' || c.type.t === 'struct' ? 'auto' : CAST_OF(c.type) })) });

const SCHEMA_TYPE: Record<CastTo, Record<string, unknown>> = {
  text: { type: 'string' },
  int: { type: 'integer' },
  number: { type: 'number' },
  decimal: { type: 'string', format: 'decimal' },
  bool: { type: 'boolean' },
  date: { type: 'string', format: 'date' },
  timestamp: { type: 'string', format: 'date-time' },
  auto: {},
};

export const toJsonSchema = (spec: MapSpec, title = 'Table row'): string => {
  const properties: Record<string, unknown> = {};
  for (const f of spec.fields) {
    const p: Record<string, unknown> = { ...SCHEMA_TYPE[f.type] };
    if (f.default) p.default = f.default;
    if (f.from && f.from !== f.name) p['x-freetool-from'] = f.from;
    if (!f.required && p.type) p.type = [p.type, 'null'];
    properties[f.name] = p;
  }
  return JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title, type: 'object', properties, required: spec.fields.filter((f) => f.required).map((f) => f.name) }, null, 2);
};

const MAX_FIELDS = 2000;

/** Reads a JSON Schema object. Unknown keywords are ignored; nothing in it is run. */
export const fromJsonSchema = (text: string): MapSpec => {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new DataError('This is not valid JSON.');
  }
  const props = doc && typeof doc === 'object' && !Array.isArray(doc) ? (doc as { properties?: unknown }).properties : undefined;
  if (!props || typeof props !== 'object' || Array.isArray(props)) throw new DataError('The schema needs an object with "properties".');
  const required = new Set(Array.isArray((doc as { required?: unknown }).required) ? ((doc as { required: unknown[] }).required.filter((x) => typeof x === 'string') as string[]) : []);
  const names = Object.keys(props).slice(0, MAX_FIELDS);
  return {
    fields: names.map((name) => {
      const p = Object.hasOwn(props, name) ? (props as Record<string, unknown>)[name] : null;
      const o = p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
      const types = (Array.isArray(o.type) ? o.type : [o.type]).filter((t): t is string => typeof t === 'string' && t !== 'null');
      const fmt = typeof o.format === 'string' ? o.format : '';
      const t = types[0];
      const type: CastTo = t === 'integer' ? 'int' : t === 'number' ? 'number' : t === 'boolean' ? 'bool' : t === 'string' ? (fmt === 'date' ? 'date' : fmt === 'date-time' ? 'timestamp' : fmt === 'decimal' ? 'decimal' : 'text') : 'auto';
      const from = typeof o['x-freetool-from'] === 'string' ? (o['x-freetool-from'] as string) : name;
      const def = o.default;
      return { name: name.slice(0, 300), from: from.slice(0, 500), type, required: required.has(name), default: typeof def === 'string' || typeof def === 'number' || typeof def === 'boolean' ? String(def) : undefined };
    }),
  };
};

export const describeType = (v: Value) => (v instanceof Decimal ? 'decimal' : v instanceof LocalDate ? 'date' : v instanceof Timestamp ? 'timestamp' : typeof v);
export { typeLabel };
