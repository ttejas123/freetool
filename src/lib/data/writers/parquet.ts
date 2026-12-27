/*
 * Parquet through hyparquet-writer, with our own schema so types are exact:
 * DECIMAL as INT32/INT64/FIXED_LEN_BYTE_ARRAY with the exact digits, timestamps as INT64 micro- or
 * nanoseconds (UTC instants or wall-clock), dates as days, unsigned and 8/16-bit integers
 * annotated. Lists and objects are written as JSON text.
 */
import { parquetWriteBuffer } from 'hyparquet-writer';
import type { SchemaElement } from 'hyparquet';
import type { Column, Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import type { LType } from '../types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, type Value } from '../value';

const enc = new TextEncoder();
const I64 = 2n ** 63n;

/** Two's complement, big-endian, `len` bytes. */
const decimalBytes = (v: bigint, len: number): Uint8Array => {
  const out = new Uint8Array(len);
  let x = v < 0n ? (1n << BigInt(len * 8)) + v : v;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(x & 255n);
    x >>= 8n;
  }
  return out;
};
/** Bytes needed for a decimal of this precision. */
const bytesFor = (precision: number) => {
  let n = 1;
  while (2n ** BigInt(8 * n - 1) - 1n < 10n ** BigInt(precision) - 1n) n++;
  return n;
};

interface Plan {
  element: SchemaElement;
  data: unknown[];
  /** Statistics would be ordered wrongly (unsigned 64-bit, byte decimals). */
  noStats?: boolean;
}

const plan = (c: Column, log: LossLog): Plan => {
  const t: LType = c.type;
  const base = { name: c.name, repetition_type: 'OPTIONAL' as const };
  const vals = c.values;
  switch (t.t) {
    case 'null':
      return { element: { ...base, type: 'BYTE_ARRAY', converted_type: 'UTF8', logical_type: { type: 'STRING' } }, data: vals.map(() => null) };
    case 'bool':
      return { element: { ...base, type: 'BOOLEAN' }, data: vals };
    case 'int': {
      if (t.bits === 64) {
        const signed = t.signed;
        return {
          element: { ...base, type: 'INT64', ...(signed ? {} : { converted_type: 'UINT_64' as const }) },
          data: vals.map((v) => (v === null ? null : signed ? BigInt(v as bigint) : BigInt.asIntN(64, BigInt(v as bigint)))),
          noStats: !signed,
        };
      }
      // converted types, not the INTEGER logical type: hyparquet-writer encodes its bitWidth as i32 where
      // the Thrift spec says i8, and pyarrow then refuses the whole file
      const logical = t.bits < 32 || !t.signed ? { converted_type: `${t.signed ? 'INT' : 'UINT'}_${t.bits}` as 'INT_8' } : {};
      return { element: { ...base, type: 'INT32', ...logical }, data: vals };
    }
    case 'bigint': {
      const fits = vals.every((v) => v === null || ((v as bigint) >= -I64 && (v as bigint) < I64));
      if (fits) return { element: { ...base, type: 'INT64' }, data: vals.map((v) => (v === null ? null : BigInt(v as bigint))) };
      const digits = vals.reduce<number>((m, v) => (v === null ? m : Math.max(m, (v as bigint).toString().replace('-', '').length)), 1);
      const len = bytesFor(digits);
      return {
        element: { ...base, type: 'FIXED_LEN_BYTE_ARRAY', type_length: len, logical_type: { type: 'DECIMAL', precision: digits, scale: 0 }, precision: digits, scale: 0 },
        data: vals.map((v) => (v === null ? null : decimalBytes(v as bigint, len))),
        noStats: true,
      };
    }
    case 'float':
      return { element: { ...base, type: t.bits === 32 ? 'FLOAT' : 'DOUBLE' }, data: vals };
    case 'decimal': {
      const { precision, scale } = t;
      const unscaled = (v: Value) => (v as Decimal).rescale(scale).unscaled;
      const logical = { logical_type: { type: 'DECIMAL' as const, precision, scale }, precision, scale };
      if (precision <= 9) return { element: { ...base, type: 'INT32', ...logical }, data: vals.map((v) => (v === null ? null : Number(unscaled(v)))) };
      if (precision <= 18) return { element: { ...base, type: 'INT64', ...logical }, data: vals.map((v) => (v === null ? null : unscaled(v))) };
      const len = bytesFor(precision);
      return { element: { ...base, type: 'FIXED_LEN_BYTE_ARRAY', type_length: len, ...logical }, data: vals.map((v) => (v === null ? null : decimalBytes(unscaled(v), len))), noStats: true };
    }
    case 'date':
      return { element: { ...base, type: 'INT32', converted_type: 'DATE', logical_type: { type: 'DATE' } }, data: vals.map((v) => (v === null ? null : (v as LocalDate).days)) };
    case 'timestamp': {
      const zoned = t.zone !== null;
      const nanos = vals.some((v) => v instanceof Timestamp && v.hasNanos());
      const unit = nanos ? 'NANOS' : 'MICROS';
      if (zoned && t.zone !== 'Z' && vals.some((v) => v !== null)) log.add('dropped', c.name, 'Parquet keeps UTC instants, not time zones: times are written as the same moments in UTC', String(vals.find((v) => v !== null)));
      return {
        element: { ...base, type: 'INT64', logical_type: { type: 'TIMESTAMP', isAdjustedToUTC: zoned, unit }, ...(zoned && !nanos ? { converted_type: 'TIMESTAMP_MICROS' as const } : {}) },
        data: vals.map((v) => (v === null ? null : nanos ? (v as Timestamp).ns : (v as Timestamp).ns / 1000n)),
      };
    }
    case 'time': {
      const nanos = vals.some((v) => v instanceof TimeOfDay && v.ns % 1000n !== 0n);
      return {
        element: { ...base, type: 'INT64', logical_type: { type: 'TIME', isAdjustedToUTC: false, unit: nanos ? 'NANOS' : 'MICROS' } },
        data: vals.map((v) => (v === null ? null : nanos ? (v as TimeOfDay).ns : (v as TimeOfDay).ns / 1000n)),
      };
    }
    case 'string':
      return { element: { ...base, type: 'BYTE_ARRAY', converted_type: 'UTF8', logical_type: { type: 'STRING' } }, data: vals };
    case 'binary':
      return { element: { ...base, type: 'BYTE_ARRAY' }, data: vals };
    default: {
      if (vals.some((v) => v !== null)) log.add('text', c.name, 'Lists, objects and mixed values written as JSON text');
      return {
        element: { ...base, type: 'BYTE_ARRAY', logical_type: { type: 'JSON' } },
        data: vals.map((v) => (v === null ? null : enc.encode(jsonText(v)))),
      };
    }
  }
};

export const writeParquet = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  if (!ds.columns.length) throw new Error('There are no columns to save.');
  const plans = ds.columns.map((c) => plan(c, log));
  const schema: SchemaElement[] = [{ name: 'root', num_children: plans.length }, ...plans.map((p) => p.element)];
  const buf = parquetWriteBuffer({
    columnData: plans.map((p, i) => ({ name: ds.columns[i].name, data: p.data as never })),
    schema,
    codec: o.compression === 'uncompressed' ? 'UNCOMPRESSED' : 'SNAPPY',
    statistics: !plans.some((p) => p.noStats),
    rowGroupSize: Math.max(1000, o.rowGroupSize || 100_000),
  });
  return { bytes: new Uint8Array(buf), rows: ds.rows, losses: log.list() };
};
