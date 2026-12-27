/*
 * Arrow IPC file, Arrow IPC stream and Feather v2 (an Arrow IPC file) through apache-arrow.
 * Every type is kept: 64-bit integers, decimals up to 76 digits, timestamps with their zone,
 * lists and structs. Values a nested type cannot hold exactly are written as text and reported.
 */
import {
  Binary,
  Bool,
  DateDay,
  Decimal as ArrowDecimal,
  Field,
  Float32,
  Float64,
  Int16,
  Int32,
  Int64,
  Int8,
  List,
  Null,
  Schema,
  Struct as ArrowStruct,
  Table,
  TimeMicrosecond,
  TimeNanosecond,
  TimeUnit,
  Timestamp as ArrowTimestamp,
  Uint16,
  Uint32,
  Uint64,
  Uint8,
  Utf8,
  makeData,
  makeVector,
  tableToIPC,
  vectorFromArray,
  type DataType,
  type Vector,
} from 'apache-arrow';
import type { Column, Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import type { LType } from '../types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, entries, isStruct, jsonText, plainText, type Value } from '../value';

const bitmap = (vals: Value[]): { bitmap: Uint8Array; nulls: number } => {
  const b = new Uint8Array(Math.ceil(vals.length / 8));
  let nulls = 0;
  vals.forEach((v, i) => {
    if (v === null) nulls++;
    else b[i >> 3] |= 1 << (i & 7);
  });
  return { bitmap: b, nulls };
};

const zoneName = (z: string | null): string | null => (z === null ? null : z === 'Z' ? 'UTC' : z);

/** Arrow type for a nested column, when every leaf can be written as a plain JS value. */
const nestedType = (t: LType): DataType | null => {
  switch (t.t) {
    case 'null':
      return new Null();
    case 'bool':
      return new Bool();
    case 'int':
      return t.bits === 64 ? (t.signed ? new Int64() : new Uint64()) : t.signed ? (t.bits === 8 ? new Int8() : t.bits === 16 ? new Int16() : new Int32()) : t.bits === 8 ? new Uint8() : t.bits === 16 ? new Uint16() : new Uint32();
    case 'float':
      return t.bits === 32 ? new Float32() : new Float64();
    case 'string':
      return new Utf8();
    case 'binary':
      return new Binary();
    case 'list': {
      const of = nestedType(t.of);
      return of ? new List(new Field('item', of, true)) : null;
    }
    case 'struct': {
      const fields = t.fields.map((f) => {
        const ft = nestedType(f.type);
        return ft ? new Field(f.name, ft, true) : null;
      });
      return fields.every(Boolean) ? new ArrowStruct(fields as Field[]) : null;
    }
    default:
      return null;
  }
};

/** Values for builders: structs as plain objects (builders read properties). */
const plain = (v: Value, depth = 0): unknown => {
  if (v === null || depth > 64) return null;
  if (Array.isArray(v)) return v.map((x) => plain(x, depth + 1));
  if (isStruct(v)) {
    const o: Record<string, unknown> = {};
    for (const [k, x] of entries(v)) Object.defineProperty(o, k, { value: plain(x, depth + 1), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
};

/** decimal128 up to 38 digits, decimal256 up to 76, from unscaled integers. */
const decimalVector = (unscaled: (bigint | null)[], precision: number, scale: number): Vector => {
  const n = unscaled.length;
  const { bitmap: nullBitmap, nulls: nullCount } = bitmap(unscaled);
  const bits = precision <= 38 ? 128 : 256;
  const words = bits / 32;
  const data = new Uint32Array(n * words);
  unscaled.forEach((u, i) => {
    if (u === null) return;
    let x = u < 0n ? u + (1n << BigInt(bits)) : u;
    for (let k = 0; k < words; k++) {
      data[i * words + k] = Number(x & 0xffffffffn);
      x >>= 32n;
    }
  });
  return makeVector(makeData({ type: new ArrowDecimal(scale, precision, bits), length: n, nullCount, nullBitmap, data }));
};

const vectorOf = (c: Column, log: LossLog): Vector => {
  const t = c.type;
  const vals = c.values;
  const n = vals.length;
  const { bitmap: nullBitmap, nulls: nullCount } = bitmap(vals);
  const asText = (why: string) => {
    if (vals.some((v) => v !== null)) log.add('text', c.name, why);
    return vectorFromArray(
      vals.map((v) => (v === null ? null : typeof v === 'string' ? v : isStruct(v) || Array.isArray(v) ? jsonText(v) : plainText(v))),
      new Utf8(),
    );
  };
  switch (t.t) {
    case 'null':
      return vectorFromArray(vals, new Null());
    case 'bool':
      return vectorFromArray(vals as (boolean | null)[], new Bool());
    case 'int':
    case 'float':
      return vectorFromArray(vals as (number | bigint | null)[], nestedType(t)!);
    case 'bigint': {
      if (vals.every((v) => v === null || ((v as bigint) >= -(2n ** 63n) && (v as bigint) < 2n ** 63n))) return vectorFromArray(vals as (bigint | null)[], new Int64());
      // wider integers as DECIMAL(n, 0), as in Parquet
      const digits = Math.max(1, ...vals.map((v) => (v === null ? 0 : (v as bigint).toString().replace('-', '').length)));
      if (digits > 76) return asText('Integers with more than 76 digits written as text (the widest Arrow number holds 76)');
      return decimalVector(vals.map((v) => (v === null ? null : (v as bigint))), digits, 0);
    }
    case 'decimal': {
      const { precision, scale } = t;
      if (precision > 76) return asText('Decimals with more than 76 digits written as text');
      return decimalVector(vals.map((v) => (v === null ? null : (v as Decimal).rescale(scale).unscaled)), precision, scale);
    }
    case 'date':
      return makeVector(makeData({ type: new DateDay(), length: n, nullCount, nullBitmap, data: Int32Array.from(vals, (v) => (v === null ? 0 : (v as LocalDate).days)) }));
    case 'timestamp': {
      if (t.zone === 'mixed') log.add('dropped', c.name, 'Values have different time zones; Arrow keeps one zone per column, so they are written as UTC (same moments)');
      const nanos = vals.some((v) => v instanceof Timestamp && v.hasNanos());
      const data = BigInt64Array.from(vals, (v) => (v === null ? 0n : nanos ? (v as Timestamp).ns : (v as Timestamp).ns / 1000n));
      const zone = t.zone === 'mixed' ? 'UTC' : zoneName(t.zone);
      return makeVector(makeData({ type: new ArrowTimestamp(nanos ? TimeUnit.NANOSECOND : TimeUnit.MICROSECOND, zone), length: n, nullCount, nullBitmap, data }));
    }
    case 'time': {
      const nanos = vals.some((v) => v instanceof TimeOfDay && v.ns % 1000n !== 0n);
      const data = BigInt64Array.from(vals, (v) => (v === null ? 0n : nanos ? (v as TimeOfDay).ns : (v as TimeOfDay).ns / 1000n));
      return makeVector(makeData({ type: nanos ? new TimeNanosecond() : new TimeMicrosecond(), length: n, nullCount, nullBitmap, data }));
    }
    case 'string':
      return vectorFromArray(vals as (string | null)[], new Utf8());
    case 'binary':
      return vectorFromArray(vals as (Uint8Array | null)[], new Binary());
    case 'list':
    case 'struct': {
      const at = nestedType(t);
      if (!at) return asText('Lists and objects with dates or decimals inside written as JSON text');
      try {
        return vectorFromArray(
          vals.map((v) => plain(v)),
          at,
        );
      } catch {
        return asText('Lists and objects written as JSON text');
      }
    }
    default:
      return asText('Mixed values written as text');
  }
};

export const writeArrow = (ds: Dataset, _o: WriteOptions, kind: 'file' | 'stream'): WriteResult => {
  const log = new LossLog();
  const vectors = ds.columns.map((c) => vectorOf(c, log));
  const schema = new Schema(ds.columns.map((c, i) => new Field(c.name, vectors[i].type, true)));
  const table = ds.columns.length ? new Table(schema, Object.fromEntries(ds.columns.map((c, i) => [c.name, vectors[i]]))) : new Table();
  const bytes = tableToIPC(table, kind);
  return { bytes, rows: ds.rows, losses: log.list() };
};
