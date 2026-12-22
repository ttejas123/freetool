/*
 * Parquet through hyparquet. Reads only the chosen columns and rows. Keeps values exact:
 *   - DECIMAL: hyparquet turns these into floats, so the annotation is removed from a copy of the
 *     metadata before reading and the raw integers are turned into exact decimals here;
 *   - INT64 stays bigint; timestamps keep nanoseconds and whether they are UTC instants;
 *   - dates are calendar days.
 */
import { parquetMetadata, parquetReadObjects, parquetSchema } from 'hyparquet';
import type { FileMetaData, SchemaElement } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { makeColumn, type Column, type Dataset, type Detail } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import { parseJson } from '../json';
import type { ReadOptions } from '../options';
import { T, type LType, type TimeUnit } from '../types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, type Value } from '../value';

export interface ParquetInfo {
  rows: number;
  columns: { name: string; type: string; physical: string; nested: boolean }[];
  rowGroups: { rows: number; bytes: number; compressed: number; codecs: string[] }[];
  createdBy?: string;
  version: number;
  kv: Record<string, string>;
}

const buffer = (b: Uint8Array): ArrayBuffer => (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b.buffer as ArrayBuffer) : (b.slice().buffer as ArrayBuffer));

const metadataOf = (bytes: Uint8Array): FileMetaData => {
  try {
    return parquetMetadata(buffer(bytes));
  } catch (e) {
    throw new DataError(`This Parquet file could not be read: ${(e as Error).message}`);
  }
};

/** Type of a top-level schema element. */
const typeOf = (el: SchemaElement, nested: boolean): LType => {
  if (nested) return T.mixed; // decided from the values
  const lt = el.logical_type;
  const ct = el.converted_type;
  if (lt?.type === 'DECIMAL' || ct === 'DECIMAL') {
    const precision = lt?.type === 'DECIMAL' ? lt.precision : (el.precision ?? 38);
    const scale = lt?.type === 'DECIMAL' ? lt.scale : (el.scale ?? 0);
    return { t: 'decimal', precision, scale };
  }
  if (lt?.type === 'DATE' || ct === 'DATE') return T.date;
  if (lt?.type === 'TIMESTAMP') return { t: 'timestamp', unit: ({ MILLIS: 'ms', MICROS: 'us', NANOS: 'ns' } as Record<string, TimeUnit>)[lt.unit] ?? 'us', zone: lt.isAdjustedToUTC ? 'Z' : null };
  if (ct === 'TIMESTAMP_MILLIS') return { t: 'timestamp', unit: 'ms', zone: 'Z' };
  if (ct === 'TIMESTAMP_MICROS') return { t: 'timestamp', unit: 'us', zone: 'Z' };
  // INT96 (Spark, Impala, Hive) has no zone; pyarrow, Spark and DuckDB read it as wall-clock time
  if (el.type === 'INT96') return { t: 'timestamp', unit: 'ns', zone: null };
  if (lt?.type === 'TIME' || ct === 'TIME_MILLIS' || ct === 'TIME_MICROS') return { t: 'time', unit: 'us' };
  if (lt?.type === 'INTEGER') return { t: 'int', bits: lt.bitWidth as 8 | 16 | 32 | 64, signed: lt.isSigned };
  const intC: Record<string, LType> = {
    INT_8: { t: 'int', bits: 8, signed: true },
    INT_16: { t: 'int', bits: 16, signed: true },
    INT_32: { t: 'int', bits: 32, signed: true },
    INT_64: T.int64,
    UINT_8: { t: 'int', bits: 8, signed: false },
    UINT_16: { t: 'int', bits: 16, signed: false },
    UINT_32: { t: 'int', bits: 32, signed: false },
    UINT_64: T.uint64,
  };
  if (ct && intC[ct]) return intC[ct];
  switch (el.type) {
    case 'BOOLEAN':
      return T.bool;
    case 'INT32':
      return T.int32;
    case 'INT64':
      return T.int64;
    case 'FLOAT':
      return { t: 'float', bits: 32 };
    case 'DOUBLE':
      return T.float64;
    case 'FIXED_LEN_BYTE_ARRAY':
      return lt?.type === 'UUID' ? T.string : lt?.type === 'FLOAT16' ? { t: 'float', bits: 32 } : T.binary;
    case 'BYTE_ARRAY':
      return isText(el) ? T.string : T.binary;
    default:
      return T.string;
  }
};

/** BYTE_ARRAY columns that hold text (annotated); unannotated ones are binary. */
const isText = (el: SchemaElement) =>
  el.converted_type === 'UTF8' || el.converted_type === 'ENUM' || el.converted_type === 'JSON' || el.logical_type?.type === 'STRING' || el.logical_type?.type === 'ENUM' || el.logical_type?.type === 'JSON';
const isJson = (el: SchemaElement) => el.converted_type === 'JSON' || el.logical_type?.type === 'JSON';

/** Big-endian two's complement bytes → bigint. */
const bytesToBigint = (b: Uint8Array): bigint => {
  let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  if (b.length && b[0] & 0x80) v -= 1n << BigInt(b.length * 8);
  return v;
};

export const parquetInfo = (bytes: Uint8Array): ParquetInfo => {
  const md = metadataOf(bytes);
  const tree = parquetSchema(md);
  return {
    rows: Number(md.num_rows),
    version: md.version,
    createdBy: md.created_by,
    kv: Object.fromEntries((md.key_value_metadata ?? []).map((k) => [k.key, k.value ?? ''])),
    columns: tree.children.map((c) => ({
      name: c.element.name,
      nested: c.children.length > 0,
      type: c.children.length > 0 ? (c.element.logical_type?.type ?? c.element.converted_type ?? 'GROUP').toLowerCase() : labelOf(typeOf(c.element, false)),
      physical: c.element.type ?? 'GROUP',
    })),
    rowGroups: md.row_groups.map((g) => ({
      rows: Number(g.num_rows),
      bytes: Number(g.total_byte_size),
      compressed: Number(g.total_compressed_size ?? g.columns.reduce((n, c) => n + Number(c.meta_data?.total_compressed_size ?? 0n), 0)),
      codecs: [...new Set(g.columns.map((c) => c.meta_data?.codec ?? 'UNCOMPRESSED'))],
    })),
  };
};

const labelOf = (t: LType) => {
  switch (t.t) {
    case 'decimal':
      return `decimal(${t.precision},${t.scale})`;
    case 'int':
      return `${t.signed ? 'int' : 'uint'}${t.bits}`;
    case 'timestamp':
      return t.zone ? 'timestamp UTC' : 'timestamp';
    case 'float':
      return `float${t.bits}`;
    default:
      return t.t;
  }
};

export const readParquet = async (bytes: Uint8Array, o: ReadOptions, l: Limits): Promise<Dataset> => {
  const md = metadataOf(bytes);
  const tree = parquetSchema(md);
  const all = tree.children;
  const wanted = o.columns.length ? all.filter((c) => o.columns.includes(c.element.name)) : all;
  if (!wanted.length) throw new DataError('None of the chosen columns are in this file.');
  const total = Number(md.num_rows);
  const rowStart = Math.max(0, Math.min(o.rowStart ?? 0, total));
  const rowEnd = Math.max(rowStart, Math.min(o.rowEnd ?? total, total));
  checkCells(rowEnd - rowStart, wanted.length, l);

  // a copy of the metadata without DECIMAL annotations on top-level columns (read raw, made exact here)
  const decimals = new Map<string, { scale: number; physical: string }>();
  const schema = md.schema.map((el) => ({ ...el }));
  for (const c of wanted) {
    const el = c.element;
    if (c.children.length) continue;
    if (el.converted_type === 'DECIMAL' || el.logical_type?.type === 'DECIMAL') {
      const scale = el.logical_type?.type === 'DECIMAL' ? el.logical_type.scale : (el.scale ?? 0);
      decimals.set(el.name, { scale, physical: el.type ?? '' });
      const i = md.schema.indexOf(el);
      schema[i] = { ...el, converted_type: undefined, logical_type: undefined };
    }
  }
  const meta: FileMetaData = { ...md, schema };
  // read without text decoding: decimals stored as BYTE_ARRAY, and binary columns
  const byteDecimals = [
    ...[...decimals].filter(([, d]) => d.physical === 'BYTE_ARRAY').map(([n]) => n),
    ...wanted.filter((c) => !c.children.length && c.element.type === 'BYTE_ARRAY' && !isText(c.element) && !decimals.has(c.element.name)).map((c) => c.element.name),
  ];

  // all parsers must be given: hyparquet replaces its defaults with this object
  const utf8Decoder = new TextDecoder();
  const parsers = {
    stringFromBytes: (b: Uint8Array | undefined) => (b ? utf8Decoder.decode(b) : b),
    geometryFromBytes: (b: Uint8Array | undefined) => b,
    geographyFromBytes: (b: Uint8Array | undefined) => b,
    uuidFromBytes: (b: Uint8Array | undefined) => {
      if (!b) return undefined;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
    },
    timestampFromMilliseconds: (v: bigint | number) => new Timestamp(BigInt(v) * 1_000_000n, 'Z'),
    timestampFromMicroseconds: (v: bigint | number) => new Timestamp(BigInt(v) * 1000n, 'Z'),
    timestampFromNanoseconds: (v: bigint | number) => new Timestamp(BigInt(v), 'Z'),
    dateFromDays: (v: number) => new LocalDate(v),
  };
  const read = (columns: string[], utf8: boolean) =>
    parquetReadObjects({
      file: buffer(bytes),
      metadata: meta,
      columns,
      rowStart,
      rowEnd,
      compressors,
      utf8,
      parsers: parsers as never,
    }) as Promise<Record<string, unknown>[]>;

  let rows: Record<string, unknown>[];
  let byteRows: Record<string, unknown>[] = [];
  try {
    rows = await read(
      wanted.map((c) => c.element.name).filter((n) => !byteDecimals.includes(n)),
      true,
    );
    if (byteDecimals.length) byteRows = await read(byteDecimals, false);
  } catch (e) {
    const msg = (e as Error).message;
    if (/codec|compress/i.test(msg)) throw new DataError(`This Parquet file uses a compression this tool cannot read: ${msg}`);
    throw new DataError(`This Parquet file could not be read: ${msg}`);
  }

  const warnings: string[] = [];
  const toValue = (v: unknown, depth = 0): Value => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'bigint') return v;
    if (v instanceof Decimal || v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay || v instanceof Uint8Array) return v;
    if (v instanceof Date) return new Timestamp(BigInt(v.getTime()) * 1_000_000n, 'Z');
    if (depth > l.depth) return null;
    if (Array.isArray(v)) return v.map((x) => toValue(x, depth + 1));
    const o2 = Object.create(null) as Record<string, Value>;
    for (const k of Object.keys(v as object)) o2[k] = toValue((v as Record<string, unknown>)[k], depth + 1);
    return o2;
  };

  const columns: Column[] = wanted.map((c) => {
    const name = c.element.name;
    const nested = c.children.length > 0;
    const src = byteDecimals.includes(name) ? byteRows : rows;
    const dec = decimals.get(name);
    let t = typeOf(c.element, nested);
    const json = !nested && isJson(c.element);
    const values: Value[] = src.map((r) => {
      const v = r[name];
      if (v === undefined || v === null) return null;
      if (dec) {
        const unscaled = v instanceof Uint8Array ? bytesToBigint(v) : typeof v === 'bigint' ? v : BigInt(v as number);
        return new Decimal(unscaled, dec.scale);
      }
      if (t.t === 'time') {
        const isMillis = c.element.converted_type === 'TIME_MILLIS' || (c.element.logical_type?.type === 'TIME' && c.element.logical_type.unit === 'MILLIS');
        const isNanos = c.element.logical_type?.type === 'TIME' && c.element.logical_type.unit === 'NANOS';
        const n = BigInt(v as number | bigint);
        return new TimeOfDay(isNanos ? n : isMillis ? n * 1_000_000n : n * 1000n);
      }
      if (json) {
        if (typeof v !== 'string') return toValue(v);
        try {
          return parseJson(v, { depth: l.depth });
        } catch {
          return v;
        }
      }
      return toValue(v);
    });
    if (t.t === 'timestamp' && t.zone === null) {
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v instanceof Timestamp) values[i] = new Timestamp(v.ns, null);
      }
    }
    if (nested || json) return makeColumn(name, values);
    if (t.t === 'int' && t.bits < 64) for (let i = 0; i < values.length; i++) if (typeof values[i] === 'bigint') values[i] = Number(values[i]);
    if (t.t === 'int' && t.bits === 64) for (let i = 0; i < values.length; i++) if (typeof values[i] === 'number') values[i] = BigInt(values[i] as number);
    if (t.t === 'string' && c.element.type === 'FIXED_LEN_BYTE_ARRAY' && c.element.logical_type?.type !== 'UUID') t = T.binary;
    return { name, type: t, values, meta: { physical: c.element.type ?? 'GROUP' } };
  });

  // decimals nested inside lists or structs come through hyparquet as floats
  if (wanted.some((c) => c.children.length && JSON.stringify(c).includes('"DECIMAL"'))) warnings.push('Decimals inside nested columns are read as floating-point numbers and may lose digits.');

  const info = parquetInfo(bytes);
  const details: Detail[] = [
    { label: 'Rows in file', value: total.toLocaleString('en') },
    { label: 'Row groups', value: String(md.row_groups.length) },
    { label: 'Compression', value: [...new Set(info.rowGroups.flatMap((g) => g.codecs))].join(', ').toLowerCase() || 'none' },
  ];
  if (md.created_by) details.push({ label: 'Written by', value: md.created_by });
  if (rowStart > 0 || rowEnd < total) details.push({ label: 'Rows read', value: `${(rowStart + 1).toLocaleString('en')}–${rowEnd.toLocaleString('en')}` });
  if (wanted.length < all.length) details.push({ label: 'Columns read', value: `${wanted.length} of ${all.length}` });
  return {
    columns,
    rows: rowEnd - rowStart,
    meta: { format: 'parquet', details, warnings, schema: info.kv },
  };
};
