/*
 * Arrow IPC (file and stream) and Feather v2 through apache-arrow. Decimals, timestamps and times
 * are read from the raw buffers so no digit or nanosecond is lost (the library's getters round
 * timestamps to milliseconds and wrap decimals).
 */
import { tableFromIPC, Type, makeVector, type Data, type DataType, type Field as ArrowField, type Vector } from 'apache-arrow';
import { makeColumn, type Column, type Dataset } from '../dataset';
import { DataError, LimitError, checkCells, type Limits } from '../limits';
import { withArrowCodecs } from './arrowCodecs';
import { T, type LType, type TimeUnit } from '../types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, struct, type Value } from '../value';

const UNIT: TimeUnit[] = ['s', 'ms', 'us', 'ns'];
const NS_PER: bigint[] = [1_000_000_000n, 1_000_000n, 1000n, 1n];

/** Arrow zone → ours: "UTC" → "Z"; offsets and IANA names stay. */
const zoneOf = (tz: string | null | undefined): string | null => (tz === null || tz === undefined || tz === '' ? null : /^(utc|etc\/utc|z|\+00:?00)$/i.test(tz) ? 'Z' : tz);

export const arrowType = (t: DataType): LType => {
  switch (t.typeId) {
    case Type.Null:
      return T.null;
    case Type.Bool:
      return T.bool;
    case Type.Int: {
      const it = t as unknown as { bitWidth: 8 | 16 | 32 | 64; isSigned: boolean };
      return { t: 'int', bits: it.bitWidth, signed: it.isSigned };
    }
    case Type.Float: {
      const p = (t as unknown as { precision: number }).precision;
      return { t: 'float', bits: p === 2 ? 64 : 32 };
    }
    case Type.Decimal: {
      const d = t as unknown as { scale: number; precision: number };
      return { t: 'decimal', precision: d.precision, scale: d.scale };
    }
    case Type.Date:
      return T.date;
    case Type.Time:
      return { t: 'time', unit: UNIT[(t as unknown as { unit: number }).unit] };
    case Type.Timestamp: {
      const ts = t as unknown as { unit: number; timezone?: string | null };
      return { t: 'timestamp', unit: UNIT[ts.unit], zone: zoneOf(ts.timezone) };
    }
    case Type.Utf8:
    case Type.LargeUtf8:
      return T.string;
    case Type.Binary:
    case Type.LargeBinary:
    case Type.FixedSizeBinary:
      return T.binary;
    default:
      return T.mixed;
  }
};

const decimalFrom = (words: Uint32Array, scale: number): Decimal => {
  let v = 0n;
  for (let k = words.length - 1; k >= 0; k--) v = (v << 32n) | BigInt(words[k]);
  const bits = BigInt(words.length * 32);
  if (words[words.length - 1] & 0x80000000) v -= 1n << bits;
  return new Decimal(v, scale);
};

/** Plain JS values from getters (dictionary, union…) → typed values. */
const fromJs = (v: unknown, depth: number): Value => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'bigint' || v instanceof Uint8Array) return v as Value;
  if (v instanceof Date) return new Timestamp(BigInt(v.getTime()) * 1_000_000n, 'Z');
  if (depth > 64) return null;
  if (Array.isArray(v)) return v.map((x) => fromJs(x, depth + 1));
  const maybe = v as { toArray?: () => unknown[]; toJSON?: () => unknown };
  if (typeof maybe.toArray === 'function' && !(v instanceof Uint8Array)) return Array.from(maybe.toArray(), (x) => fromJs(x, depth + 1));
  if (typeof maybe.toJSON === 'function') return fromJs(maybe.toJSON(), depth + 1);
  const o = struct();
  for (const k of Object.keys(v as object)) o[k] = fromJs((v as Record<string, unknown>)[k], depth + 1);
  return o;
};

class Reader {
  private vectors = new WeakMap<Data, Vector>();
  constructor(private depthLimit: number) {}

  private vec(d: Data): Vector {
    let v = this.vectors.get(d);
    if (!v) this.vectors.set(d, (v = makeVector(d)));
    return v;
  }

  cell(d: Data, i: number, depth = 0): Value {
    if (!d.getValid(i)) return null;
    const t = d.type;
    const values = d.values as unknown as ArrayLike<number | bigint> & { subarray?: (a: number, b: number) => Uint32Array };
    switch (t.typeId) {
      case Type.Null:
        return null;
      case Type.Decimal: {
        const stride = (t as unknown as { bitWidth: number }).bitWidth / 32;
        return decimalFrom((d.values as Uint32Array).subarray(stride * i, stride * (i + 1)), (t as unknown as { scale: number }).scale);
      }
      case Type.Timestamp: {
        const ts = t as unknown as { unit: number; timezone?: string | null };
        const raw = values[i];
        const n = typeof raw === 'bigint' ? raw : BigInt(raw);
        return new Timestamp(n * NS_PER[ts.unit], zoneOf(ts.timezone));
      }
      case Type.Time: {
        const unit = (t as unknown as { unit: number }).unit;
        const raw = values[i];
        return new TimeOfDay(BigInt(raw) * NS_PER[unit]);
      }
      case Type.Date: {
        const ms = this.vec(d).get(i) as number;
        return new LocalDate(Math.floor(ms / 86_400_000));
      }
      case Type.Int: {
        const v = this.vec(d).get(i) as number | bigint;
        return v;
      }
      case Type.List:
      case Type.LargeList: {
        if (depth > this.depthLimit) return null;
        const off = d.valueOffsets as unknown as ArrayLike<number | bigint>;
        const begin = Number(off[i]);
        const end = Number(off[i + 1]);
        const child = d.children[0];
        const out: Value[] = [];
        for (let j = begin; j < end; j++) out.push(this.cell(child, j, depth + 1));
        return out;
      }
      case Type.FixedSizeList: {
        if (depth > this.depthLimit) return null;
        const size = (t as unknown as { listSize: number }).listSize;
        const child = d.children[0];
        const out: Value[] = [];
        for (let j = i * size; j < (i + 1) * size; j++) out.push(this.cell(child, j, depth + 1));
        return out;
      }
      case Type.Struct: {
        if (depth > this.depthLimit) return null;
        const o = struct();
        const fields = (t as unknown as { children: ArrowField[] }).children;
        fields.forEach((f, k) => (o[f.name] = this.cell(d.children[k], i, depth + 1)));
        return o;
      }
      case Type.Map: {
        if (depth > this.depthLimit) return null;
        const off = d.valueOffsets as unknown as ArrayLike<number>;
        const entriesData = d.children[0];
        const pairs: [Value, Value][] = [];
        for (let j = Number(off[i]); j < Number(off[i + 1]); j++) pairs.push([this.cell(entriesData.children[0], j, depth + 1), this.cell(entriesData.children[1], j, depth + 1)]);
        if (pairs.every(([k]) => typeof k === 'string')) {
          const o = struct();
          for (const [k, v] of pairs) o[k as string] = v;
          return o;
        }
        return pairs.map(([key, value]) => Object.assign(struct(), { key, value }));
      }
      default:
        return fromJs(this.vec(d).get(i), depth);
    }
  }
}

export const readArrow = (bytes: Uint8Array, format: 'arrow' | 'arrows' | 'feather', l: Limits): Dataset => {
  if (bytes.length >= 4 && String.fromCharCode(...bytes.subarray(0, 4)) === 'FEA1') {
    throw new DataError('This is a Feather version 1 file, an old format this tool does not read. Save it again as Feather v2 (the default in pandas and R since 2020) or as Arrow.');
  }
  let table;
  try {
    table = withArrowCodecs(l.unzippedBytes, () => tableFromIPC(bytes));
  } catch (e) {
    if (e instanceof LimitError) throw e;
    throw new DataError(`This Arrow file could not be read: ${(e as Error).message}`);
  }
  checkCells(table.numRows, table.numCols, l);
  const r = new Reader(l.depth);
  const columns: Column[] = table.schema.fields.map((f, k) => {
    const child = table.getChildAt(k)!;
    const values: Value[] = new Array(table.numRows);
    let n = 0;
    for (const d of child.data) for (let i = 0; i < d.length; i++) values[n++] = r.cell(d, i);
    const t = arrowType(f.type);
    if (t.t === 'mixed') return makeColumn(f.name, values);
    return { name: f.name, type: t, values, meta: { arrow: String(f.type) } };
  });
  const kv: Record<string, string> = {};
  for (const [k, v] of table.schema.metadata) kv[k] = v;
  return {
    columns,
    rows: table.numRows,
    meta: {
      format,
      details: [
        { label: 'Record batches', value: String(table.batches.length) },
        { label: 'Arrow types', value: [...new Set(table.schema.fields.map((f) => String(f.type).replace(/<.*$/, '')))].slice(0, 6).join(', ') },
      ],
      warnings: [],
      schema: Object.keys(kv).length ? kv : undefined,
    },
  };
};
