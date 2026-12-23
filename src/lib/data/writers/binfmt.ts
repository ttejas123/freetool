/*
 * MessagePack, CBOR, BSON and TOML output: one record per row.
 *
 *   CBOR (our encoder): a definite-length array of maps. Big integers as tags 2/3, decimals as
 *     tag 4 (exact), times as tag 0 text (nanoseconds and zone kept), dates as tag 1004.
 *   MessagePack: an array of maps. 64-bit integers kept; times as the timestamp extension
 *     (nanoseconds kept, zone becomes UTC). Decimals and dates have no MessagePack type: text.
 *   BSON: one document per row, one after another (mongorestore reads this). Decimals up to 34
 *     digits as Decimal128; times as UTC milliseconds.
 *   TOML: an array of tables, [[rows]]. TOML has no empty value, so empty cells are left out.
 * Every change is reported.
 */
import type { Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, isStruct, type Struct, type Value } from '../value';
import { recordOf, utf8 } from './common';

const records = (ds: Dataset, o: WriteOptions) => Array.from({ length: ds.rows }, (_, i) => recordOf(ds, i, o.nest));

/* ---------------- CBOR ---------------- */

class Out {
  buf = new Uint8Array(1 << 16);
  n = 0;
  room(k: number) {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  byte(x: number) {
    this.room(1);
    this.buf[this.n++] = x;
  }
  bytes(x: Uint8Array) {
    this.room(x.length);
    this.buf.set(x, this.n);
    this.n += x.length;
  }
  result() {
    return this.buf.slice(0, this.n);
  }
}

const head = (out: Out, major: number, n: number | bigint) => {
  const m = major << 5;
  const v = BigInt(n);
  if (v < 24n) out.byte(m | Number(v));
  else if (v < 0x100n) out.bytes(Uint8Array.of(m | 24, Number(v)));
  else if (v < 0x10000n) out.bytes(Uint8Array.of(m | 25, Number(v >> 8n), Number(v & 0xffn)));
  else if (v < 0x100000000n) {
    const b = new Uint8Array(5);
    b[0] = m | 26;
    new DataView(b.buffer).setUint32(1, Number(v));
    out.bytes(b);
  } else {
    const b = new Uint8Array(9);
    b[0] = m | 27;
    new DataView(b.buffer).setBigUint64(1, v);
    out.bytes(b);
  }
};

const bigBytes = (n: bigint) => {
  const hex = n.toString(16);
  const h = hex.length % 2 ? `0${hex}` : hex;
  return Uint8Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
};

const cborInt = (out: Out, v: bigint) => {
  if (v >= 0n) {
    if (v < 1n << 64n) head(out, 0, v);
    else {
      head(out, 6, 2);
      const b = bigBytes(v);
      head(out, 2, b.length);
      out.bytes(b);
    }
  } else {
    const m = -1n - v;
    if (m < 1n << 64n) head(out, 1, m);
    else {
      head(out, 6, 3);
      const b = bigBytes(m);
      head(out, 2, b.length);
      out.bytes(b);
    }
  }
};

const cborValue = (out: Out, v: Value) => {
  if (v === null) return out.byte(0xf6);
  if (v === false) return out.byte(0xf4);
  if (v === true) return out.byte(0xf5);
  if (typeof v === 'number') {
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER && !Object.is(v, -0)) return cborInt(out, BigInt(v));
    const b = new Uint8Array(9);
    b[0] = 0xfb;
    new DataView(b.buffer).setFloat64(1, v);
    return out.bytes(b);
  }
  if (typeof v === 'bigint') return cborInt(out, v);
  if (typeof v === 'string') {
    const b = utf8(v);
    head(out, 3, b.length);
    return out.bytes(b);
  }
  if (v instanceof Uint8Array) {
    head(out, 2, v.length);
    return out.bytes(v);
  }
  if (v instanceof Decimal) {
    head(out, 6, 4);
    head(out, 4, 2);
    cborInt(out, BigInt(-v.scale));
    return cborInt(out, v.unscaled);
  }
  if (v instanceof Timestamp) {
    head(out, 6, 0);
    return cborValue(out, v.zone === null ? `${v.toString()}Z` : v.toString());
  }
  if (v instanceof LocalDate) {
    head(out, 6, 1004);
    return cborValue(out, v.toString());
  }
  if (v instanceof TimeOfDay) return cborValue(out, v.toString()); // reported by writeCbor
  if (Array.isArray(v)) {
    head(out, 4, v.length);
    for (const x of v) cborValue(out, x);
    return;
  }
  const keys = Object.keys(v);
  head(out, 5, keys.length);
  for (const k of keys) {
    cborValue(out, k);
    cborValue(out, (v as Struct)[k]);
  }
};

/** One value as CBOR (also used by the JSON Studio). */
export const encodeCborValue = (v: Value): Uint8Array => {
  const out = new Out();
  cborValue(out, v);
  return out.result();
};

export const writeCbor = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  for (const c of ds.columns) {
    if (c.type.t === 'timestamp' && c.type.zone === null) log.add('changed', c.name, 'Times without a zone written as UTC (CBOR times always have one)');
    if (c.values.some((v) => v instanceof TimeOfDay)) log.add('text', c.name, 'Times of day written as text (CBOR has no type for them)');
  }
  const out = new Out();
  const rows = records(ds, o);
  head(out, 4, rows.length);
  for (const r of rows) cborValue(out, r);
  return { bytes: out.result(), rows: ds.rows, losses: log.list() };
};

/* ---------------- MessagePack ---------------- */

const forMsgpack = (v: Value, col: string, log: LossLog): unknown => {
  if (v instanceof Decimal) {
    log.add('text', col, 'Decimals written as text (MessagePack has no decimal type)');
    return v.toString();
  }
  if (v instanceof LocalDate || v instanceof TimeOfDay) {
    log.add('text', col, 'Dates and times of day written as text (MessagePack has no type for them)');
    return v.toString();
  }
  if (typeof v === 'bigint' && (v > 18446744073709551615n || v < -9223372036854775808n)) {
    log.add('text', col, 'Integers beyond 64 bits written as text');
    return String(v);
  }
  if (Array.isArray(v)) return v.map((x) => forMsgpack(x, col, log));
  if (isStruct(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) Object.defineProperty(o, k, { value: forMsgpack(v[k], col, log), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
};

export const msgpackTimeBytes = (t: Timestamp): Uint8Array => {
  const sec = t.ns >= 0n ? t.ns / 1_000_000_000n : -((-t.ns + 999_999_999n) / 1_000_000_000n);
  const nsec = Number(t.ns - sec * 1_000_000_000n);
  const b = new Uint8Array(12);
  const v = new DataView(b.buffer);
  v.setUint32(0, nsec);
  v.setBigInt64(4, sec);
  return b;
};

/** One value as MessagePack, with what changed (also used by the JSON Studio). */
export const encodeMsgpackValue = async (v: Value): Promise<{ bytes: Uint8Array; losses: ReturnType<LossLog['list']> }> => {
  const { encode, ExtensionCodec } = await import('@msgpack/msgpack');
  const log = new LossLog();
  const ext = new ExtensionCodec();
  ext.register({ type: -1, encode: (x: unknown) => (x instanceof Timestamp ? msgpackTimeBytes(x) : null), decode: () => null });
  return { bytes: encode(forMsgpack(v, '(value)', log), { useBigInt64: true, extensionCodec: ext, ignoreUndefined: false }), losses: log.list() };
};

export const writeMsgpack = async (ds: Dataset, o: WriteOptions): Promise<WriteResult> => {
  const { encode, ExtensionCodec } = await import('@msgpack/msgpack');
  const log = new LossLog();
  for (const c of ds.columns) {
    if (c.type.t === 'timestamp' && c.type.zone !== null && c.type.zone !== 'Z') log.add('changed', c.name, 'Time zones become UTC (MessagePack times have no zone)');
    if (c.type.t === 'timestamp' && c.type.zone === null) log.add('changed', c.name, 'Times without a zone written as UTC (MessagePack times are UTC)');
  }
  const ext = new ExtensionCodec();
  ext.register({ type: -1, encode: (x: unknown) => (x instanceof Timestamp ? msgpackTimeBytes(x) : null), decode: () => null });
  const rows = Array.from({ length: ds.rows }, (_, i) => {
    const r = recordOf(ds, i, o.nest);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(r)) Object.defineProperty(out, k, { value: forMsgpack(r[k], k.split('.')[0], log), enumerable: true, writable: true, configurable: true });
    return out;
  });
  const bytes = encode(rows, { useBigInt64: true, extensionCodec: ext, ignoreUndefined: false });
  return { bytes, rows: ds.rows, losses: log.list() };
};

/* ---------------- BSON ---------------- */

const bsonConverter = (lib: typeof import('bson'), log: LossLog) => {
  const { Decimal128, Binary } = lib;
  const conv = (v: Value, col: string): unknown => {
    if (v instanceof Decimal) {
      const s = v.toString();
      if (s.replace(/[-.]/g, '').replace(/^0+/, '').length <= 34 && v.scale <= 6176) {
        try {
          return Decimal128.fromString(s);
        } catch {
          /* falls through to text */
        }
      }
      log.add('text', col, 'Decimals longer than 34 digits written as text (the most Decimal128 holds)');
      return s;
    }
    if (typeof v === 'bigint') {
      if (v >= -9223372036854775808n && v <= 9223372036854775807n) return v;
      log.add('text', col, 'Integers beyond 64 bits written as text');
      return String(v);
    }
    if (v instanceof Timestamp) {
      if (v.ns % 1_000_000n !== 0n) log.add('changed', col, 'Times cut to milliseconds (the most BSON dates keep)', v.toString());
      if (v.zone === null) log.add('changed', col, 'Times without a zone written as UTC');
      return new Date(Number(v.ns / 1_000_000n));
    }
    if (v instanceof LocalDate) {
      log.add('changed', col, 'Dates written as midnight UTC (BSON has no date-only type)');
      return new Date(v.days * 86_400_000);
    }
    if (v instanceof TimeOfDay) {
      log.add('text', col, 'Times of day written as text');
      return v.toString();
    }
    if (v instanceof Uint8Array) return new Binary(v);
    if (Array.isArray(v)) return v.map((x) => conv(x, col));
    if (isStruct(v)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v)) Object.defineProperty(out, k, { value: conv(v[k], col), enumerable: true, writable: true, configurable: true });
      return out;
    }
    return v;
  };
  return conv;
};

/** One object as a BSON document, with what changed (also used by the JSON Studio). */
export const encodeBsonDoc = async (v: Struct): Promise<{ bytes: Uint8Array; losses: ReturnType<LossLog['list']> }> => {
  const lib = await import('bson');
  const log = new LossLog();
  const conv = bsonConverter(lib, log);
  const doc: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    if (k.includes('\u0000')) {
      log.add('dropped', k, 'Field names with NUL characters cannot be stored in BSON');
      continue;
    }
    Object.defineProperty(doc, k, { value: conv(v[k], k), enumerable: true, writable: true, configurable: true });
  }
  return { bytes: lib.serialize(doc, { checkKeys: false, ignoreUndefined: false }), losses: log.list() };
};

export const writeBson = async (ds: Dataset, o: WriteOptions): Promise<WriteResult> => {
  const lib = await import('bson');
  const { serialize } = lib;
  const log = new LossLog();
  const conv = bsonConverter(lib, log);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < ds.rows; i++) {
    const r = recordOf(ds, i, o.nest);
    const doc: Record<string, unknown> = {};
    for (const k of Object.keys(r)) {
      if (k.includes('\u0000')) {
        log.add('dropped', k, 'Field names with NUL characters cannot be stored in BSON');
        continue;
      }
      Object.defineProperty(doc, k, { value: conv(r[k], k), enumerable: true, writable: true, configurable: true });
    }
    parts.push(serialize(doc, { checkKeys: false, ignoreUndefined: false }));
  }
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of parts) out.set(x, (p += x.length) - x.length);
  return { bytes: out, rows: ds.rows, losses: log.list() };
};

/* ---------------- TOML ---------------- */

export const writeToml = async (ds: Dataset, o: WriteOptions): Promise<WriteResult> => {
  const { stringify, TomlDate } = await import('smol-toml');
  const log = new LossLog();
  const conv = (v: Value, col: string): unknown => {
    if (v === null) return undefined;
    if (typeof v === 'number' && !Number.isFinite(v)) return v;
    if (typeof v === 'bigint') {
      if (v >= -9223372036854775808n && v <= 9223372036854775807n) return v;
      log.add('text', col, 'Integers outside the signed 64-bit range written as text (TOML integers are 64-bit)');
      return String(v);
    }
    if (v instanceof Decimal) {
      log.add('text', col, 'Decimals written as text to keep every digit (TOML numbers are floating point)');
      return v.toString();
    }
    if (v instanceof LocalDate) return new TomlDate(v.toString());
    if (v instanceof TimeOfDay) {
      if (v.ns % 1_000_000n !== 0n) log.add('changed', col, 'Times of day cut to milliseconds');
      return new TomlDate(v.toString().slice(0, 12));
    }
    if (v instanceof Timestamp) {
      if (v.ns % 1_000_000n !== 0n) log.add('changed', col, 'Times cut to milliseconds');
      const s = v.toString();
      const cut = s.replace(/(\.\d{3})\d+/, '$1');
      return new TomlDate(v.zone === null ? cut : cut.replace(/\[.*\]$/, ''));
    }
    if (v instanceof Uint8Array) {
      log.add('text', col, 'Binary data written as base64 text');
      let s = '';
      for (const x of v) s += String.fromCharCode(x);
      return btoa(s);
    }
    if (Array.isArray(v)) {
      if (v.some((x) => x === null)) log.add('dropped', col, 'Empty items in lists left out (TOML has no empty value)');
      return v.filter((x) => x !== null).map((x) => conv(x, col));
    }
    if (isStruct(v)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v)) {
        const x = conv(v[k], col);
        if (x !== undefined) Object.defineProperty(out, k, { value: x, enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    return v;
  };
  const rows = Array.from({ length: ds.rows }, (_, i) => {
    const r = recordOf(ds, i, o.nest);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(r)) {
      if (r[k] === null) {
        log.add('dropped', k, 'Empty cells left out (TOML has no empty value)');
        continue;
      }
      Object.defineProperty(out, k, { value: conv(r[k], k), enumerable: true, writable: true, configurable: true });
    }
    return out;
  });
  let text: string;
  try {
    text = stringify({ [o.table || 'rows']: rows });
  } catch (e) {
    throw new Error(`Could not write TOML: ${e instanceof Error ? e.message : 'unknown'}`);
  }
  if (!ds.rows) log.add('dropped', undefined, 'No rows to write');
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};
