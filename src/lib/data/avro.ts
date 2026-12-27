/*
 * Avro object container files (.avro), read and written by our own code from the Avro 1.12
 * specification. The usual JavaScript Avro library compiles functions at run time; this tool
 * never does that, so schemas are walked directly.
 *
 * Read: every type (null, boolean, int, long, float, double, bytes, string, record, enum, array,
 * map, union, fixed) and the logical types decimal, uuid, date, time-millis/micros,
 * timestamp-millis/micros/nanos and local-timestamp-millis/micros/nanos. Codecs: null, deflate,
 * snappy and zstandard, each block capped against the unzip limit.
 * Write: one record per row, every field nullable (["null", type]), deflate or no compression.
 * Decimals keep every digit (bytes + decimal logical type), timestamps in micro- or nanoseconds,
 * lists and objects as JSON text (noted).
 */
import { deflateSync, inflateSync } from 'fflate';
import { decompress as zstd } from 'fzstd';
import { snappyUncompress } from 'hyparquet';
import { fromRecords, type Dataset } from './dataset';
import { DataError, LimitError, checkCells, mb, type Limits } from './limits';
import { LossLog } from './loss';
import type { WriteOptions, WriteResult } from './options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, struct, type Value } from './value';

type Schema = string | SchemaObj | Schema[];
interface SchemaObj {
  type: Schema;
  name?: string;
  namespace?: string;
  fields?: { name: string; type: Schema }[];
  symbols?: string[];
  items?: Schema;
  values?: Schema;
  size?: number;
  logicalType?: string;
  precision?: number;
  scale?: number;
}

const MAGIC = [0x4f, 0x62, 0x6a, 0x01];

/* ---------------- reading ---------------- */

class Reader {
  p = 0;
  view: DataView;
  constructor(public b: Uint8Array) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  need(n: number) {
    if (n < 0 || this.p + n > this.b.length) throw new DataError('This Avro file ends too early or is damaged.');
  }
  long(): bigint {
    let n = 0n;
    let shift = 0n;
    for (;;) {
      this.need(1);
      const x = this.b[this.p++];
      n |= BigInt(x & 0x7f) << shift;
      if (!(x & 0x80)) break;
      shift += 7n;
      if (shift > 63n) throw new DataError('An Avro number is too long.');
    }
    return (n >> 1n) ^ -(n & 1n);
  }
  int(): number {
    const v = this.long();
    return Number(v);
  }
  len(): number {
    const n = this.long();
    if (n < 0n || n > BigInt(this.b.length - this.p)) throw new DataError('An Avro item claims to be larger than the file.');
    return Number(n);
  }
  bytes(): Uint8Array {
    const n = this.len();
    this.p += n;
    return this.b.subarray(this.p - n, this.p);
  }
  string(): string {
    return new TextDecoder().decode(this.bytes());
  }
}

/** Named types, so a schema can refer to a record by name. */
type Names = Map<string, SchemaObj>;

const collect = (s: Schema, names: Names, ns = '', depth = 0) => {
  if (depth > 200) throw new DataError('This Avro schema is nested too deeply.');
  if (Array.isArray(s)) return s.forEach((x) => collect(x, names, ns, depth + 1));
  if (typeof s !== 'object' || s === null) return;
  const space = s.namespace ?? ns;
  if (s.name && (s.type === 'record' || s.type === 'enum' || s.type === 'fixed' || s.type === 'error')) {
    names.set(s.name.includes('.') ? s.name : space ? `${space}.${s.name}` : s.name, s);
    names.set(s.name.split('.').pop()!, s);
  }
  if (s.fields) for (const f of s.fields) collect(f.type, names, space, depth + 1);
  if (s.items) collect(s.items, names, space, depth + 1);
  if (s.values) collect(s.values, names, space, depth + 1);
  if (typeof s.type === 'object') collect(s.type, names, space, depth + 1);
};

const resolve = (s: Schema, names: Names): Schema => {
  if (typeof s === 'string' && !PRIMS.has(s)) {
    const n = names.get(s) ?? names.get(s.split('.').pop()!);
    if (!n) throw new DataError(`The Avro schema uses an unknown type “${s.slice(0, 60)}”.`);
    return n;
  }
  return s;
};
const PRIMS = new Set(['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string']);

const twos = (b: Uint8Array): bigint => {
  if (!b.length) return 0n;
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  return b[0] & 0x80 ? n - (1n << BigInt(b.length * 8)) : n;
};

const toNumber = (v: bigint) => (v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v);

const readValue = (r: Reader, schema: Schema, names: Names, depth: number, max: number): Value => {
  if (depth > max) throw new DataError(`Nested more than ${max} levels deep`);
  const s = resolve(schema, names);
  if (Array.isArray(s)) {
    const i = r.int();
    if (i < 0 || i >= s.length) throw new DataError('An Avro union branch is out of range.');
    return readValue(r, s[i], names, depth + 1, max);
  }
  if (typeof s === 'string') {
    switch (s) {
      case 'null':
        return null;
      case 'boolean':
        r.need(1);
        return r.b[r.p++] !== 0;
      case 'int':
        return r.int();
      case 'long':
        return r.long();
      case 'float':
        r.need(4);
        r.p += 4;
        return r.view.getFloat32(r.p - 4, true);
      case 'double':
        r.need(8);
        r.p += 8;
        return r.view.getFloat64(r.p - 8, true);
      case 'bytes':
        return r.bytes().slice();
      case 'string':
        return r.string();
    }
  }
  const o = s as SchemaObj;
  const lt = o.logicalType;
  // a primitive written as {"type": "long", "logicalType": ...}
  if (typeof o.type === 'string' && PRIMS.has(o.type)) {
    const raw = readValue(r, o.type, names, depth + 1, max);
    if (lt === 'decimal' && raw instanceof Uint8Array) return new Decimal(twos(raw), o.scale ?? 0);
    if (lt === 'date' && typeof raw === 'number') return new LocalDate(raw);
    if (lt === 'time-millis' && typeof raw === 'number') return new TimeOfDay(BigInt(raw) * 1_000_000n);
    if (lt === 'time-micros' && typeof raw === 'bigint') return new TimeOfDay(raw * 1000n);
    if (typeof raw === 'bigint') {
      if (lt === 'timestamp-millis') return new Timestamp(raw * 1_000_000n, 'Z');
      if (lt === 'timestamp-micros') return new Timestamp(raw * 1000n, 'Z');
      if (lt === 'timestamp-nanos') return new Timestamp(raw, 'Z');
      if (lt === 'local-timestamp-millis') return new Timestamp(raw * 1_000_000n, null);
      if (lt === 'local-timestamp-micros') return new Timestamp(raw * 1000n, null);
      if (lt === 'local-timestamp-nanos') return new Timestamp(raw, null);
      return toNumber(raw);
    }
    return raw;
  }
  switch (o.type) {
    case 'record':
    case 'error': {
      const rec = struct();
      for (const f of o.fields ?? []) rec[f.name] = readValue(r, f.type, names, depth + 1, max);
      return rec;
    }
    case 'enum': {
      const i = r.int();
      const sym = o.symbols?.[i];
      if (sym === undefined) throw new DataError('An Avro enum value is out of range.');
      return sym;
    }
    case 'array': {
      const out: Value[] = [];
      for (;;) {
        let n = r.long();
        if (n === 0n) break;
        if (n < 0n) {
          n = -n;
          r.long();
        }
        if (n > BigInt(r.b.length - r.p)) throw new DataError('An Avro list claims more items than the file holds.');
        for (let i = 0n; i < n; i++) out.push(readValue(r, o.items!, names, depth + 1, max));
      }
      return out;
    }
    case 'map': {
      const m = struct();
      for (;;) {
        let n = r.long();
        if (n === 0n) break;
        if (n < 0n) {
          n = -n;
          r.long();
        }
        if (n > BigInt(r.b.length - r.p)) throw new DataError('An Avro map claims more items than the file holds.');
        for (let i = 0n; i < n; i++) {
          const k = r.string();
          m[k] = readValue(r, o.values!, names, depth + 1, max);
        }
      }
      return m;
    }
    case 'fixed': {
      const n = o.size ?? 0;
      r.need(n);
      r.p += n;
      const b = r.b.subarray(r.p - n, r.p);
      if (lt === 'decimal') return new Decimal(twos(b), o.scale ?? 0);
      return b.slice();
    }
    default:
      if (typeof o.type === 'object') return readValue(r, o.type, names, depth + 1, max);
      throw new DataError(`The Avro schema has a type this tool does not know: ${String(o.type).slice(0, 40)}.`);
  }
};

export const readAvro = (bytes: Uint8Array, l: Limits): Dataset => {
  if (bytes.length < 4 || MAGIC.some((m, i) => bytes[i] !== m)) throw new DataError('This is not an Avro container file (it should start with “Obj”).');
  const r = new Reader(bytes);
  r.p = 4;
  const meta = new Map<string, Uint8Array>();
  for (;;) {
    let n = r.long();
    if (n === 0n) break;
    if (n < 0n) {
      n = -n;
      r.long();
    }
    for (let i = 0n; i < n; i++) meta.set(r.string(), r.bytes());
  }
  r.need(16);
  const sync = r.b.subarray(r.p, r.p + 16);
  r.p += 16;
  const schemaText = meta.get('avro.schema');
  if (!schemaText) throw new DataError('This Avro file has no schema.');
  let schema: Schema;
  try {
    schema = JSON.parse(new TextDecoder().decode(schemaText));
  } catch {
    throw new DataError('The schema inside this Avro file is not valid JSON.');
  }
  const codec = meta.has('avro.codec') ? new TextDecoder().decode(meta.get('avro.codec')) : 'null';
  if (!['null', 'deflate', 'snappy', 'zstandard'].includes(codec)) throw new DataError(`This Avro file uses the ${codec.slice(0, 30)} codec, which this tool cannot read. Supported: deflate, snappy, zstandard.`);
  const names: Names = new Map();
  collect(schema, names);
  const rows: Value[] = [];
  let unpacked = 0;
  let blocks = 0;
  while (r.p < r.b.length) {
    const count = r.long();
    const size = r.len();
    let data = r.b.subarray(r.p, r.p + size);
    r.p += size;
    r.need(16);
    for (let i = 0; i < 16; i++) if (r.b[r.p + i] !== sync[i]) throw new DataError('An Avro block is damaged (its sync marker does not match).');
    r.p += 16;
    blocks++;
    if (codec !== 'null') {
      const limit = l.unzippedBytes - unpacked;
      if (codec === 'deflate') data = inflateSync(data);
      else if (codec === 'zstandard') data = zstd(data);
      else {
        // snappy: data, then a 4-byte CRC of the result
        const body = data.subarray(0, data.length - 4);
        let n = 0;
        let shift = 0;
        let k = 0;
        for (; k < 5; k++) {
          n |= (body[k] & 0x7f) << shift;
          if (!(body[k] & 0x80)) break;
          shift += 7;
        }
        if (n > limit) throw new LimitError(`This Avro file unpacks to more than ${mb(l.unzippedBytes)}.`);
        const out = new Uint8Array(n);
        snappyUncompress(body, out);
        data = out;
      }
      unpacked += data.length;
      if (unpacked > l.unzippedBytes || data.length > size * l.ratio + 1024 * 1024) throw new LimitError(`This Avro file unpacks to more than this device can hold (${mb(l.unzippedBytes)}), or looks like a decompression bomb.`);
    }
    const br = new Reader(data);
    for (let i = 0n; i < count; i++) {
      rows.push(readValue(br, schema, names, 0, l.depth));
      if (rows.length % 65536 === 0) checkCells(rows.length, 1, l);
    }
  }
  const top = resolve(schema, names);
  const isRecord = typeof top === 'object' && !Array.isArray(top) && (top.type === 'record' || top.type === 'error');
  const ds = fromRecords(isRecord ? rows : rows.map((v) => Object.assign(struct(), { value: v })), 'avro');
  checkCells(ds.rows, ds.columns.length, l);
  ds.meta.details.push({ label: 'Codec', value: codec }, { label: 'Blocks', value: blocks.toLocaleString('en') });
  if (typeof top === 'object' && !Array.isArray(top) && top.name) ds.meta.details.push({ label: 'Record', value: top.name });
  return ds;
};

/* ---------------- writing ---------------- */

class Writer {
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
  long(v: bigint | number) {
    let n = BigInt(v);
    n = n >= 0n ? n << 1n : (-n << 1n) - 1n;
    this.room(10);
    do {
      let x = Number(n & 0x7fn);
      n >>= 7n;
      if (n) x |= 0x80;
      this.buf[this.n++] = x;
    } while (n);
  }
  raw(b: Uint8Array) {
    this.room(b.length);
    this.buf.set(b, this.n);
    this.n += b.length;
  }
  bytes(b: Uint8Array) {
    this.long(b.length);
    this.raw(b);
  }
  string(s: string) {
    this.bytes(new TextEncoder().encode(s));
  }
  double(v: number) {
    this.room(8);
    new DataView(this.buf.buffer).setFloat64(this.n, v, true);
    this.n += 8;
  }
  float(v: number) {
    this.room(4);
    new DataView(this.buf.buffer).setFloat32(this.n, v, true);
    this.n += 4;
  }
  result() {
    return this.buf.slice(0, this.n);
  }
}

/** Avro names: letters, digits and _, not starting with a digit; made unique. */
export const avroNames = (names: string[]): string[] => {
  const seen = new Set<string>();
  return names.map((n) => {
    let base = n.replace(/[^A-Za-z0-9_]/g, '_');
    if (!base || /^[0-9]/.test(base)) base = `_${base}`;
    let out = base;
    for (let k = 2; seen.has(out); k++) out = `${base}_${k}`;
    seen.add(out);
    return out;
  });
};

const twosBytes = (v: bigint): Uint8Array => {
  let len = 1;
  while (v >= 1n << BigInt(len * 8 - 1) || v < -(1n << BigInt(len * 8 - 1))) len++;
  const u = v < 0n ? (1n << BigInt(len * 8)) + v : v;
  const out = new Uint8Array(len);
  let x = u;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
};

export const writeAvro = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const fieldNames = avroNames(ds.columns.map((c) => c.name));
  ds.columns.forEach((c, i) => fieldNames[i] !== c.name && log.add('changed', c.name, `Renamed to ${fieldNames[i]} (Avro names allow only letters, digits and _)`));
  type Enc = (w: Writer, v: Value) => void;
  const fields: { name: string; type: Schema }[] = [];
  const encs: Enc[] = ds.columns.map((c, i) => {
    const t = c.type;
    let type: Schema;
    let enc: Enc;
    switch (t.t) {
      case 'bool':
        type = 'boolean';
        enc = (w, v) => w.raw(Uint8Array.of(v ? 1 : 0));
        break;
      case 'int':
        if (t.bits <= 32 && (t.signed || t.bits < 32)) {
          type = 'int';
          enc = (w, v) => w.long(BigInt(v as number));
        } else if (!t.signed && t.bits === 64) {
          type = { type: 'bytes', logicalType: 'decimal', precision: 20, scale: 0 };
          enc = (w, v) => w.bytes(twosBytes(BigInt(v as number | bigint)));
          log.add('changed', c.name, 'Unsigned 64-bit numbers written as decimal(20,0) (Avro longs are signed)');
        } else {
          type = 'long';
          enc = (w, v) => w.long(BigInt(v as number | bigint));
        }
        break;
      case 'bigint': {
        let digits = 1;
        for (const v of c.values) if (typeof v === 'bigint') digits = Math.max(digits, (v < 0n ? -v : v).toString().length);
        type = { type: 'bytes', logicalType: 'decimal', precision: digits, scale: 0 };
        enc = (w, v) => w.bytes(twosBytes(BigInt(v as bigint | number)));
        break;
      }
      case 'float':
        type = t.bits === 32 ? 'float' : 'double';
        enc = t.bits === 32 ? (w, v) => w.float(v as number) : (w, v) => w.double(v as number);
        break;
      case 'decimal': {
        let scale = 0;
        let digits = 1;
        for (const v of c.values) if (v instanceof Decimal) scale = Math.max(scale, v.scale);
        for (const v of c.values) if (v instanceof Decimal) digits = Math.max(digits, (v.unscaled < 0n ? -v.unscaled : v.unscaled).toString().length + (scale - v.scale));
        type = { type: 'bytes', logicalType: 'decimal', precision: Math.max(digits, scale), scale };
        enc = (w, v) => {
          const d = v as Decimal;
          w.bytes(twosBytes(d.unscaled * 10n ** BigInt(scale - d.scale)));
        };
        break;
      }
      case 'date':
        type = { type: 'int', logicalType: 'date' };
        enc = (w, v) => w.long((v as LocalDate).days);
        break;
      case 'time':
        type = { type: 'long', logicalType: 'time-micros' };
        enc = (w, v) => {
          const ns = (v as TimeOfDay).ns;
          if (ns % 1000n) log.add('changed', c.name, 'Times of day cut to microseconds');
          w.long(ns / 1000n);
        };
        break;
      case 'timestamp': {
        const nanos = c.values.some((v) => v instanceof Timestamp && v.ns % 1000n !== 0n);
        const local = t.zone === null;
        type = { type: 'long', logicalType: `${local ? 'local-' : ''}timestamp-${nanos ? 'nanos' : 'micros'}` };
        if (!local && t.zone !== 'Z') log.add('changed', c.name, 'Time zones become UTC (Avro timestamps are UTC)');
        enc = nanos ? (w, v) => w.long((v as Timestamp).ns) : (w, v) => w.long((v as Timestamp).ns / 1000n);
        break;
      }
      case 'binary':
        type = 'bytes';
        enc = (w, v) => w.bytes(v as Uint8Array);
        break;
      default:
        type = 'string';
        enc = (w, v) => {
          if (typeof v !== 'string') log.add('text', c.name, 'Lists, objects and mixed values written as JSON text');
          w.string(typeof v === 'string' ? v : jsonText(v));
        };
    }
    fields.push({ name: fieldNames[i], type: ['null', type] });
    // union branch 0 is null, 1 the value
    return (w, v) => {
      if (v === null) return w.long(0);
      w.long(1);
      enc(w, v);
    };
  });
  const schema = { type: 'record', name: avroNames([o.table || 'Row'])[0], fields };
  const codec = o.compression === 'uncompressed' ? 'null' : 'deflate';
  const out = new Writer();
  out.raw(Uint8Array.from(MAGIC));
  out.long(2);
  out.string('avro.schema');
  out.string(JSON.stringify(schema));
  out.string('avro.codec');
  out.string(codec);
  out.long(0);
  const sync = new Uint8Array(16);
  crypto.getRandomValues(sync);
  out.raw(sync);
  const per = 4096;
  for (let i = 0; i < ds.rows; i += per) {
    const w = new Writer();
    const end = Math.min(ds.rows, i + per);
    for (let r = i; r < end; r++) for (let k = 0; k < encs.length; k++) encs[k](w, ds.columns[k].values[r] ?? null);
    const raw = w.result();
    const data = codec === 'deflate' ? deflateSync(raw, { level: 6 }) : raw;
    out.long(end - i);
    out.long(data.length);
    out.raw(data);
    out.raw(sync);
  }
  return { bytes: out.result(), rows: ds.rows, losses: log.list() };
};
