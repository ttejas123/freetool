/* Helpers for writers: values as text, nesting dotted names, the loss log for common cases. */
import type { Column, Dataset } from '../dataset';
import type { LossLog } from '../loss';
import type { WriteOptions } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, civilFromDays, entries, isStruct, jsonText, struct, toBase64, type Struct, type Value } from '../value';

const pad = (n: number) => String(n).padStart(2, '0');

export const dateText = (d: LocalDate, style: WriteOptions['dateStyle']): string => {
  if (style === 'iso') return d.toString();
  const [y, m, day] = civilFromDays(d.days);
  const yy = String(y).padStart(4, '0');
  if (style === 'dmy') return `${pad(day)}/${pad(m)}/${yy}`;
  if (style === 'mdy') return `${pad(m)}/${pad(day)}/${yy}`;
  return `${yy}/${pad(m)}/${pad(day)}`;
};

export const timestampText = (t: Timestamp, o: Pick<WriteOptions, 'dateStyle' | 'timeSep'>): string => {
  const iso = t.toString();
  const i = iso.indexOf('T');
  const datePart = iso.slice(0, i);
  const rest = iso.slice(i + 1);
  if (o.dateStyle === 'iso') return `${datePart}${o.timeSep}${rest}`;
  const [y, m, d] = datePart.split('-').map(Number);
  const yy = String(y).padStart(4, '0');
  const dt = o.dateStyle === 'dmy' ? `${pad(d)}/${pad(m)}/${yy}` : o.dateStyle === 'mdy' ? `${pad(m)}/${pad(d)}/${yy}` : `${yy}/${pad(m)}/${pad(d)}`;
  return `${dt} ${rest}`;
};

const withSep = (s: string, sep: '.' | ',') => (sep === ',' ? s.replace('.', ',') : s);

/**
 * A value as text for text formats. Records when nested values become JSON and binary becomes
 * base64 (the value is kept, as text).
 */
export const textOf = (v: Value, o: WriteOptions, log: LossLog, column: string): string => {
  if (v === null) return o.nullText;
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? withSep(String(v), o.decimalSep) : String(v);
  if (typeof v === 'bigint') return String(v);
  if (v instanceof Decimal) return withSep(v.toString(), o.decimalSep);
  if (v instanceof LocalDate) return dateText(v, o.dateStyle);
  if (v instanceof Timestamp) return timestampText(v, o);
  if (v instanceof TimeOfDay) return v.toString();
  if (v instanceof Uint8Array) {
    log.add('text', column, 'Binary data written as base64 text');
    return toBase64(v);
  }
  log.add('text', column, 'Lists and objects written as JSON text');
  return jsonText(v);
};

/** "a.b" columns → nested objects { a: { b } } for JSON, YAML and XML when "nest" is on. */
export const nestRecord = (names: string[], values: Value[]): Struct => {
  const out = struct();
  names.forEach((name, i) => {
    const parts = name.split('.');
    let cur: Struct = out;
    for (let k = 0; k < parts.length - 1; k++) {
      const p = parts[k];
      const next = cur[p];
      if (!isStruct(next)) cur[p] = struct();
      cur = cur[p] as Struct;
    }
    const last = parts[parts.length - 1];
    if (isStruct(cur[last]) && isStruct(values[i])) for (const [k, x] of entries(values[i] as Struct)) (cur[last] as Struct)[k] = x;
    else cur[last] = values[i];
  });
  return out;
};

/** Row i as a record, nested when asked. */
export const recordOf = (ds: Dataset, i: number, nest: boolean): Struct => {
  if (!nest) {
    const o = struct();
    for (const c of ds.columns) o[c.name] = c.values[i] ?? null;
    return o;
  }
  return nestRecord(
    ds.columns.map((c) => c.name),
    ds.columns.map((c) => c.values[i] ?? null),
  );
};

/** Non-finite floats (NaN, Infinity) in a column. */
export const nonFinite = (c: Column) => c.values.reduce<number>((n, v) => n + (typeof v === 'number' && !Number.isFinite(v) ? 1 : 0), 0);

export const utf8 = (s: string) => new TextEncoder().encode(s);
