/*
 * Serialization size comparator: the same JSON data written as JSON, minified JSON, MessagePack,
 * CBOR, BSON, Protocol Buffers (with your .proto), Avro (with your schema) and Arrow (for a list
 * of flat records), each decoded again and compared with the original value by value.
 *
 * Nothing is changed silently: large integers stay exact (bigint), and every difference a format
 * introduces (dropped unknown fields, nulls a format cannot hold, numbers that lose digits,
 * defaults added on the way back, wrapped arrays) is listed with its path.
 *
 * No code is generated from schemas: Protobuf messages are written and read by walking the schema
 * that protobufjs parses (never its compiled encoders), and Avro is walked directly.
 */
import { encode as mpEncode, decode as mpDecode } from '@msgpack/msgpack';
import { parseValue } from '@/lib/devdata/json/parse';
import { minifyJsonText } from './minify';
import { Decimal, isStruct, numberKey, struct, type Struct, type Value } from '@/lib/devdata/value';
import { Wire, decodeMessage, parseSchema, protoMessages } from '@/lib/data/readers/protobuf';
import { PackError } from './limits';
import { timing, type Timing } from './bench';

export type SerialFormat = 'json' | 'json-min' | 'msgpack' | 'cbor' | 'bson' | 'protobuf' | 'avro' | 'arrow';

export const SERIAL_FORMATS: { id: SerialFormat; name: string; needsSchema?: 'proto' | 'avro'; note: string }[] = [
  { id: 'json', name: 'JSON (as given)', note: 'Your text exactly as pasted.' },
  { id: 'json-min', name: 'JSON (minified)', note: 'Whitespace removed; numbers keep every digit.' },
  { id: 'msgpack', name: 'MessagePack', note: 'Binary JSON-like format; 64-bit integers kept as int64/uint64.' },
  { id: 'cbor', name: 'CBOR', note: 'RFC 8949; shortest exact number encodings, bignums for huge integers.' },
  { id: 'bson', name: 'BSON', note: 'MongoDB\u2019s format: the top level must be an object (a list is wrapped and noted).' },
  { id: 'protobuf', name: 'Protocol Buffers', needsSchema: 'proto', note: 'Needs your .proto schema and message name. Fields not in the schema are dropped (listed).' },
  { id: 'avro', name: 'Apache Avro', needsSchema: 'avro', note: 'Needs your Avro schema (JSON). Values must match it.' },
  { id: 'arrow', name: 'Apache Arrow (IPC)', note: 'Columnar; only for a list of objects (records). Types are inferred.' },
];

export interface Difference {
  path: string;
  kind: 'missing' | 'added' | 'changed' | 'type';
  from?: string;
  to?: string;
}

export interface SerialResult {
  format: SerialFormat;
  bytes: number;
  serialize: Timing;
  deserialize: Timing;
  /** Exact: decoded value equals the input value. */
  exact: boolean;
  differences: Difference[];
  notes: string[];
  output?: Uint8Array;
  error?: string;
}

/* ---------------- value helpers ---------------- */

const show = (v: unknown): string => {
  if (v === undefined) return '(absent)';
  if (typeof v === 'bigint') return `${v}n`;
  if (v instanceof Uint8Array) return `${v.length} bytes`;
  if (v instanceof Decimal) return v.canonical();
  try {
    const s = JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}` : x));
    return s.length > 80 ? `${s.slice(0, 77)}…` : s;
  } catch {
    return String(v);
  }
};

const isNum = (v: unknown): v is number | bigint | Decimal => typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array) && !(v instanceof Decimal) && !(v instanceof Date);

/** Value-by-value comparison (numbers by value, so 1 and 1n match). */
export const compareValues = (a: unknown, b: unknown, path = '', out: Difference[] = [], max = 200): Difference[] => {
  if (out.length >= max) return out;
  const p = path || '(root)';
  if (a === undefined && b !== undefined) {
    out.push({ path: p, kind: 'added', to: show(b) });
    return out;
  }
  if (b === undefined && a !== undefined) {
    out.push({ path: p, kind: 'missing', from: show(a) });
    return out;
  }
  if (isNum(a) && isNum(b)) {
    if (numberKey(a as never) !== numberKey(b as never)) out.push({ path: p, kind: 'changed', from: show(a), to: show(b) });
    return out;
  }
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) out.push({ path: p, kind: 'changed', from: show(a), to: show(b) });
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) compareValues(a[i], b[i], `${path}[${i}]`, out, max);
    return out;
  }
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) compareValues(a[k], b[k], path ? `${path}.${k}` : k, out, max);
    return out;
  }
  const ta = a === null ? 'null' : Array.isArray(a) ? 'array' : a instanceof Uint8Array ? 'bytes' : typeof a;
  const tb = b === null ? 'null' : Array.isArray(b) ? 'array' : b instanceof Uint8Array ? 'bytes' : typeof b;
  if (ta !== tb) out.push({ path: p, kind: 'type', from: `${ta} ${show(a)}`, to: `${tb} ${show(b)}` });
  else if (a !== b) out.push({ path: p, kind: 'changed', from: show(a), to: show(b) });
  return out;
};

/** Studio value → plain JS for binary encoders. Decimals that a double cannot hold are noted. */
export const toWire = (v: Value, notes: Set<string>, path = ''): unknown => {
  if (v instanceof Decimal) {
    const n = v.toNumber();
    if (Decimal.fromNumber(n).canonical() !== v.canonical()) notes.add(`${path || '(root)'}: ${v.canonical()} has more digits than a 64-bit float holds; written as ${n}`);
    return n;
  }
  if (Array.isArray(v)) return v.map((x, i) => toWire(x, notes, `${path}[${i}]`));
  if (isStruct(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) o[k] = toWire((v as Struct)[k], notes, path ? `${path}.${k}` : k);
    return o;
  }
  return v;
};

/* ---------------- CBOR (RFC 8949) ---------------- */

export const cborEncode = (v: unknown): Uint8Array => {
  const out: number[] = [];
  const head = (major: number, n: number | bigint) => {
    const b = BigInt(n);
    const m = major << 5;
    if (b < 24n) out.push(m | Number(b));
    else if (b < 256n) out.push(m | 24, Number(b));
    else if (b < 65536n) out.push(m | 25, Number(b >> 8n), Number(b & 255n));
    else if (b < 4294967296n) out.push(m | 26, ...[24n, 16n, 8n, 0n].map((s) => Number((b >> s) & 255n)));
    else out.push(m | 27, ...[56n, 48n, 40n, 32n, 24n, 16n, 8n, 0n].map((s) => Number((b >> s) & 255n)));
  };
  const enc = new TextEncoder();
  const write = (x: unknown) => {
    if (x === null || x === undefined) out.push(0xf6);
    else if (x === false) out.push(0xf4);
    else if (x === true) out.push(0xf5);
    else if (typeof x === 'bigint') {
      if (x >= 0n && x < 2n ** 64n) head(0, x);
      else if (x < 0n && -1n - x < 2n ** 64n) head(1, -1n - x);
      else {
        // bignum tags 2 / 3
        let m = x >= 0n ? x : -1n - x;
        const bytes: number[] = [];
        while (m > 0n) {
          bytes.unshift(Number(m & 255n));
          m >>= 8n;
        }
        out.push(x >= 0n ? 0xc2 : 0xc3);
        head(2, bytes.length);
        out.push(...bytes);
      }
    } else if (typeof x === 'number') {
      if (Number.isInteger(x) && Math.abs(x) <= Number.MAX_SAFE_INTEGER && !Object.is(x, -0)) {
        if (x >= 0) head(0, x);
        else head(1, -1 - x);
      } else if (Math.fround(x) === x || Number.isNaN(x)) {
        const dv = new DataView(new ArrayBuffer(4));
        dv.setFloat32(0, x);
        out.push(0xfa, ...new Uint8Array(dv.buffer));
      } else {
        const dv = new DataView(new ArrayBuffer(8));
        dv.setFloat64(0, x);
        out.push(0xfb, ...new Uint8Array(dv.buffer));
      }
    } else if (typeof x === 'string') {
      const b = enc.encode(x);
      head(3, b.length);
      for (const c of b) out.push(c);
    } else if (x instanceof Uint8Array) {
      head(2, x.length);
      for (const c of x) out.push(c);
    } else if (Array.isArray(x)) {
      head(4, x.length);
      x.forEach(write);
    } else if (typeof x === 'object') {
      const keys = Object.keys(x as object);
      head(5, keys.length);
      for (const k of keys) {
        write(k);
        write((x as Record<string, unknown>)[k]);
      }
    } else throw new PackError(`CBOR cannot hold a ${typeof x}.`);
  };
  write(v);
  return Uint8Array.from(out);
};

export const cborDecode = (b: Uint8Array): unknown => {
  let p = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder('utf-8', { fatal: true });
  const arg = (info: number): bigint => {
    if (info < 24) return BigInt(info);
    const n = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
    if (n < 0) throw new PackError('This CBOR uses indefinite lengths or reserved values, which this reader does not support.');
    let v = 0n;
    for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(b[p++]);
    return v;
  };
  const small = (v: bigint) => (v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : v);
  const read = (depth: number): unknown => {
    if (depth > 512) throw new PackError('CBOR nested too deeply.');
    if (p >= b.length) throw new PackError('The CBOR data ends too early.');
    const ib = b[p++];
    const major = ib >> 5;
    const info = ib & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22 || info === 23) return null;
      if (info === 25) {
        const h = dv.getUint16(p);
        p += 2;
        const s = h & 0x8000 ? -1 : 1;
        const e = (h >> 10) & 31;
        const f = h & 1023;
        return s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15));
      }
      if (info === 26) {
        p += 4;
        return dv.getFloat32(p - 4);
      }
      if (info === 27) {
        p += 8;
        return dv.getFloat64(p - 8);
      }
      throw new PackError('Unsupported CBOR simple value.');
    }
    const n = arg(info);
    switch (major) {
      case 0:
        return small(n);
      case 1:
        return small(-1n - n);
      case 2:
        p += Number(n);
        return b.slice(p - Number(n), p);
      case 3:
        p += Number(n);
        return dec.decode(b.subarray(p - Number(n), p));
      case 4:
        return Array.from({ length: Number(n) }, () => read(depth + 1));
      case 5: {
        const o: Record<string, unknown> = {};
        for (let i = 0; i < Number(n); i++) {
          const k = read(depth + 1);
          o[String(k)] = read(depth + 1);
        }
        return o;
      }
      case 6: {
        const inner = read(depth + 1);
        if ((n === 2n || n === 3n) && inner instanceof Uint8Array) {
          let v = 0n;
          for (const x of inner) v = (v << 8n) | BigInt(x);
          return n === 2n ? v : -1n - v;
        }
        return inner;
      }
    }
    throw new PackError('Invalid CBOR.');
  };
  const v = read(0);
  if (p !== b.length) throw new PackError('Extra bytes after the CBOR value.');
  return v;
};

/* ---------------- Avro (schema-driven, binary encoding) ---------------- */

type AvroSchema = string | { type: string | AvroSchema; name?: string; namespace?: string; fields?: { name: string; type: AvroSchema; default?: unknown }[]; symbols?: string[]; items?: AvroSchema; values?: AvroSchema; size?: number; logicalType?: string } | AvroSchema[];

const avroNamed = (s: AvroSchema, names: Map<string, AvroSchema>, ns = '', depth = 0) => {
  if (depth > 64 || typeof s === 'string') return;
  if (Array.isArray(s)) return s.forEach((x) => avroNamed(x, names, ns, depth + 1));
  const n = s.name ? (s.name.includes('.') ? s.name : ns ? `${ns}.${s.name}` : s.name) : '';
  if (n) {
    names.set(n, s);
    names.set(s.name!, s);
  }
  const inner = s.namespace ?? (n.includes('.') ? n.slice(0, n.lastIndexOf('.')) : ns);
  if (typeof s.type === 'object') avroNamed(s.type, names, inner, depth + 1);
  s.fields?.forEach((f) => avroNamed(f.type, names, inner, depth + 1));
  if (s.items) avroNamed(s.items, names, inner, depth + 1);
  if (s.values) avroNamed(s.values, names, inner, depth + 1);
};

const avroType = (s: AvroSchema, names: Map<string, AvroSchema>): AvroSchema => {
  if (typeof s === 'string') {
    const prim = ['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string'];
    if (prim.includes(s)) return s;
    const n = names.get(s);
    if (!n) throw new PackError(`The Avro schema refers to an unknown type "${s}".`);
    return n;
  }
  if (!Array.isArray(s) && typeof s.type === 'string' && ['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string'].includes(s.type) && !s.fields) return s.type;
  return s;
};

const avroMatches = (v: unknown, s: AvroSchema, names: Map<string, AvroSchema>): boolean => {
  const t = avroType(s, names);
  if (typeof t === 'string') {
    if (t === 'null') return v === null || v === undefined;
    if (t === 'boolean') return typeof v === 'boolean';
    if (t === 'int') return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 2 ** 31;
    if (t === 'long') return (typeof v === 'number' && Number.isInteger(v)) || typeof v === 'bigint';
    if (t === 'float' || t === 'double') return typeof v === 'number';
    if (t === 'string') return typeof v === 'string';
    if (t === 'bytes') return v instanceof Uint8Array || typeof v === 'string';
  }
  if (Array.isArray(t)) return t.some((x) => avroMatches(v, x, names));
  const o = t as Exclude<AvroSchema, string | AvroSchema[]>;
  if (o.type === 'record' || o.type === 'error') return isObj(v);
  if (o.type === 'enum') return typeof v === 'string' && !!o.symbols?.includes(v);
  if (o.type === 'array') return Array.isArray(v);
  if (o.type === 'map') return isObj(v);
  if (o.type === 'fixed') return v instanceof Uint8Array || typeof v === 'string';
  return false;
};

const avroEncode = (v: unknown, schema: AvroSchema, names: Map<string, AvroSchema>, out: number[], path: string, notes: Set<string>, depth = 0) => {
  if (depth > 256) throw new PackError('The data is nested too deeply for Avro here.');
  const zig = (n: bigint) => {
    let z = BigInt.asUintN(64, (n << 1n) ^ (n >> 63n));
    while (z >= 0x80n) {
      out.push(Number((z & 0x7fn) | 0x80n));
      z >>= 7n;
    }
    out.push(Number(z));
  };
  const bytes = (b: Uint8Array) => {
    zig(BigInt(b.length));
    for (const x of b) out.push(x);
  };
  const t = avroType(schema, names);
  const where = path || '(root)';
  if (typeof t === 'string') {
    switch (t) {
      case 'null':
        if (v !== null && v !== undefined) throw new PackError(`${where}: the schema says null, the data has ${show(v)}.`);
        return;
      case 'boolean':
        if (typeof v !== 'boolean') throw new PackError(`${where}: the schema says boolean, the data has ${show(v)}.`);
        out.push(v ? 1 : 0);
        return;
      case 'int':
      case 'long': {
        if (!(typeof v === 'bigint' || (typeof v === 'number' && Number.isInteger(v)))) throw new PackError(`${where}: the schema says ${t}, the data has ${show(v)}.`);
        const n = BigInt(v);
        if (t === 'int' && (n < -(2n ** 31n) || n >= 2n ** 31n)) throw new PackError(`${where}: ${n} does not fit an Avro int (32-bit).`);
        if (n < -(2n ** 63n) || n >= 2n ** 63n) throw new PackError(`${where}: ${n} does not fit an Avro long (64-bit).`);
        zig(n);
        return;
      }
      case 'float':
      case 'double': {
        if (typeof v !== 'number' && typeof v !== 'bigint') throw new PackError(`${where}: the schema says ${t}, the data has ${show(v)}.`);
        const n = Number(v);
        if (t === 'float' && Math.fround(n) !== n) notes.add(`${where}: ${n} rounds to ${Math.fround(n)} as a 32-bit float`);
        if (typeof v === 'bigint' && BigInt(n) !== v) notes.add(`${where}: ${v} loses digits as a float`);
        const dv = new DataView(new ArrayBuffer(t === 'float' ? 4 : 8));
        if (t === 'float') dv.setFloat32(0, n, true);
        else dv.setFloat64(0, n, true);
        out.push(...new Uint8Array(dv.buffer));
        return;
      }
      case 'string':
        if (typeof v !== 'string') throw new PackError(`${where}: the schema says string, the data has ${show(v)}.`);
        bytes(new TextEncoder().encode(v));
        return;
      case 'bytes':
        if (typeof v === 'string') {
          notes.add(`${where}: text written as bytes (UTF-8)`);
          bytes(new TextEncoder().encode(v));
        } else if (v instanceof Uint8Array) bytes(v);
        else throw new PackError(`${where}: the schema says bytes, the data has ${show(v)}.`);
        return;
    }
  }
  if (Array.isArray(t)) {
    const i = t.findIndex((x) => avroMatches(v, x, names));
    if (i < 0) throw new PackError(`${where}: ${show(v)} matches none of the union's types.`);
    zig(BigInt(i));
    return avroEncode(v, t[i], names, out, path, notes, depth + 1);
  }
  const o = t as Exclude<AvroSchema, string | AvroSchema[]>;
  switch (o.type) {
    case 'record':
    case 'error': {
      if (!isObj(v)) throw new PackError(`${where}: the schema says record ${o.name}, the data has ${show(v)}.`);
      const known = new Set((o.fields ?? []).map((f) => f.name));
      for (const k of Object.keys(v)) if (!known.has(k)) notes.add(`${path ? `${path}.` : ''}${k}: not in the Avro schema, dropped`);
      for (const f of o.fields ?? []) {
        let fv = v[f.name];
        if (fv === undefined && 'default' in f) {
          fv = f.default;
          notes.add(`${path ? `${path}.` : ''}${f.name}: missing, the schema default was written`);
        }
        avroEncode(fv === undefined ? null : fv, f.type, names, out, path ? `${path}.${f.name}` : f.name, notes, depth + 1);
      }
      return;
    }
    case 'enum': {
      const i = o.symbols?.indexOf(String(v)) ?? -1;
      if (i < 0) throw new PackError(`${where}: "${show(v)}" is not one of the enum's symbols.`);
      zig(BigInt(i));
      return;
    }
    case 'array': {
      if (!Array.isArray(v)) throw new PackError(`${where}: the schema says array, the data has ${show(v)}.`);
      if (v.length) {
        zig(BigInt(v.length));
        v.forEach((x, i) => avroEncode(x, o.items!, names, out, `${path}[${i}]`, notes, depth + 1));
      }
      out.push(0);
      return;
    }
    case 'map': {
      if (!isObj(v)) throw new PackError(`${where}: the schema says map, the data has ${show(v)}.`);
      const keys = Object.keys(v);
      if (keys.length) {
        zig(BigInt(keys.length));
        for (const k of keys) {
          bytes(new TextEncoder().encode(k));
          avroEncode(v[k], o.values!, names, out, `${path}.${k}`, notes, depth + 1);
        }
      }
      out.push(0);
      return;
    }
    case 'fixed': {
      const b = typeof v === 'string' ? new TextEncoder().encode(v) : (v as Uint8Array);
      if (!(b instanceof Uint8Array) || b.length !== o.size) throw new PackError(`${where}: fixed(${o.size}) needs exactly ${o.size} bytes.`);
      for (const x of b) out.push(x);
      return;
    }
  }
  throw new PackError(`${where}: unsupported Avro type ${JSON.stringify(o.type)}.`);
};

const avroDecode = (b: Uint8Array, schema: AvroSchema, names: Map<string, AvroSchema>): unknown => {
  let p = 0;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const zig = (): bigint => {
    let n = 0n;
    let shift = 0n;
    for (;;) {
      if (p >= b.length) throw new PackError('The Avro data ends too early.');
      const x = b[p++];
      n |= BigInt(x & 0x7f) << shift;
      if (!(x & 0x80)) break;
      shift += 7n;
      if (shift > 70n) throw new PackError('An Avro number is too long.');
    }
    return (n >> 1n) ^ -(n & 1n);
  };
  const small = (v: bigint) => (v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : v);
  const read = (s: AvroSchema, depth: number): unknown => {
    if (depth > 256) throw new PackError('Avro nested too deeply.');
    const t = avroType(s, names);
    if (typeof t === 'string') {
      switch (t) {
        case 'null':
          return null;
        case 'boolean':
          return b[p++] === 1;
        case 'int':
          return Number(zig());
        case 'long':
          return small(zig());
        case 'float':
          p += 4;
          return dv.getFloat32(p - 4, true);
        case 'double':
          p += 8;
          return dv.getFloat64(p - 8, true);
        case 'string':
        case 'bytes': {
          const n = Number(zig());
          if (n < 0 || p + n > b.length) throw new PackError('An Avro value claims to be longer than the data.');
          p += n;
          return t === 'string' ? new TextDecoder().decode(b.subarray(p - n, p)) : b.slice(p - n, p);
        }
      }
    }
    if (Array.isArray(t)) {
      const i = Number(zig());
      if (!t[i]) throw new PackError('An Avro union index is out of range.');
      return read(t[i], depth + 1);
    }
    const o = t as Exclude<AvroSchema, string | AvroSchema[]>;
    switch (o.type) {
      case 'record':
      case 'error': {
        const r: Record<string, unknown> = {};
        for (const f of o.fields ?? []) r[f.name] = read(f.type, depth + 1);
        return r;
      }
      case 'enum':
        return o.symbols?.[Number(zig())];
      case 'array': {
        const a: unknown[] = [];
        for (let n = zig(); n !== 0n; n = zig()) {
          if (n < 0n) {
            n = -n;
            zig();
          }
          for (let i = 0n; i < n; i++) a.push(read(o.items!, depth + 1));
        }
        return a;
      }
      case 'map': {
        const m: Record<string, unknown> = {};
        for (let n = zig(); n !== 0n; n = zig()) {
          if (n < 0n) {
            n = -n;
            zig();
          }
          for (let i = 0n; i < n; i++) {
            const k = read('string', depth + 1) as string;
            m[k] = read(o.values!, depth + 1);
          }
        }
        return m;
      }
      case 'fixed':
        p += o.size!;
        return b.slice(p - o.size!, p);
    }
    throw new PackError('Unsupported Avro type.');
  };
  const v = read(schema, 0);
  if (p !== b.length) throw new PackError('Extra bytes after the Avro value.');
  return v;
};

/* ---------------- Protocol Buffers (schema walk) ---------------- */

type PbField = { name: string; id: number; type: string; repeated: boolean; map: boolean; keyType?: string; resolvedType: PbType | PbEnum | null; options?: Record<string, unknown> };
type PbType = { fullName: string; name: string; fieldsArray: PbField[] };
type PbEnum = { values: Record<string, number>; valuesById: Record<number, string> };
const isEnum = (t: unknown): t is PbEnum => !!t && typeof t === 'object' && 'valuesById' in t;

const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

class PbWriter {
  out: number[] = [];
  varint(v: bigint) {
    let z = BigInt.asUintN(64, v);
    while (z >= 0x80n) {
      this.out.push(Number((z & 0x7fn) | 0x80n));
      z >>= 7n;
    }
    this.out.push(Number(z));
  }
  tag(id: number, wt: number) {
    this.varint(BigInt((id << 3) | wt));
  }
  bytes(b: Uint8Array | number[]) {
    this.varint(BigInt(b.length));
    for (const x of b) this.out.push(x);
  }
}

const WIRE: Record<string, number> = { double: 1, fixed64: 1, sfixed64: 1, float: 5, fixed32: 5, sfixed32: 5, string: 2, bytes: 2 };

const pbScalar = (w: PbWriter, type: string, v: unknown, where: string, notes: Set<string>) => {
  const int = (): bigint => {
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number' && Number.isInteger(v)) return BigInt(v);
    if (typeof v === 'string' && /^-?\d+$/.test(v)) return BigInt(v);
    if (typeof v === 'boolean') return v ? 1n : 0n;
    throw new PackError(`${where}: ${type} needs an integer, the data has ${show(v)}.`);
  };
  const fixed = (n: number, set: (dv: DataView) => void) => {
    const dv = new DataView(new ArrayBuffer(n));
    set(dv);
    for (const x of new Uint8Array(dv.buffer)) w.out.push(x);
  };
  switch (type) {
    case 'int32':
    case 'int64':
    case 'uint32':
    case 'uint64': {
      const n = int();
      const bits = type.endsWith('32') ? 32 : 64;
      const unsigned = type.startsWith('u');
      const ok = unsigned ? n >= 0n && n < 2n ** BigInt(bits) : n >= -(2n ** BigInt(bits - 1)) && n < 2n ** BigInt(bits - 1);
      if (!ok) throw new PackError(`${where}: ${n} does not fit ${type}.`);
      w.varint(n);
      return;
    }
    case 'sint32':
    case 'sint64': {
      const n = int();
      w.varint(BigInt.asUintN(64, (n << 1n) ^ (n >> 63n)));
      return;
    }
    case 'bool':
      if (typeof v !== 'boolean') throw new PackError(`${where}: bool needs true or false, the data has ${show(v)}.`);
      w.varint(v ? 1n : 0n);
      return;
    case 'double':
    case 'float': {
      if (typeof v !== 'number' && typeof v !== 'bigint') throw new PackError(`${where}: ${type} needs a number, the data has ${show(v)}.`);
      const n = Number(v);
      if (type === 'float' && Math.fround(n) !== n) notes.add(`${where}: ${n} rounds to ${Math.fround(n)} as a 32-bit float`);
      fixed(type === 'float' ? 4 : 8, (dv) => (type === 'float' ? dv.setFloat32(0, n, true) : dv.setFloat64(0, n, true)));
      return;
    }
    case 'fixed32':
    case 'sfixed32': {
      const n = Number(int());
      fixed(4, (dv) => (type === 'fixed32' ? dv.setUint32(0, n, true) : dv.setInt32(0, n, true)));
      return;
    }
    case 'fixed64':
    case 'sfixed64': {
      const n = int();
      fixed(8, (dv) => (type === 'fixed64' ? dv.setBigUint64(0, BigInt.asUintN(64, n), true) : dv.setBigInt64(0, n, true)));
      return;
    }
    case 'string':
      if (typeof v !== 'string') throw new PackError(`${where}: string needs text, the data has ${show(v)}.`);
      w.bytes(new TextEncoder().encode(v));
      return;
    case 'bytes':
      if (typeof v === 'string') {
        try {
          w.bytes(fromB64(v));
        } catch {
          throw new PackError(`${where}: bytes fields take Base64 text in JSON; this is not Base64.`);
        }
        notes.add(`${where}: Base64 text written as bytes (it comes back as bytes)`);
      } else if (v instanceof Uint8Array) w.bytes(v);
      else throw new PackError(`${where}: bytes needs Base64 text, the data has ${show(v)}.`);
      return;
  }
  throw new PackError(`${where}: unsupported field type ${type}.`);
};

const pbEncode = (v: unknown, t: PbType, path: string, notes: Set<string>, depth = 0): Uint8Array => {
  if (depth > 100) throw new PackError('Messages are nested too deeply.');
  if (!isObj(v)) throw new PackError(`${path || '(root)'}: message ${t.name} needs an object, the data has ${show(v)}.`);
  const w = new PbWriter();
  const byName = new Map<string, PbField>();
  for (const f of t.fieldsArray) {
    byName.set(f.name, f);
    byName.set(camel(f.name), f);
  }
  for (const k of Object.keys(v)) {
    const f = byName.get(k);
    const where = path ? `${path}.${k}` : k;
    if (!f) {
      notes.add(`${where}: not in the .proto message ${t.name}, dropped`);
      continue;
    }
    const val = v[k];
    if (val === null) {
      notes.add(`${where}: null cannot be written in Protobuf, left out`);
      continue;
    }
    const one = (x: unknown, at: string) => {
      if (isEnum(f.resolvedType)) {
        const n = typeof x === 'number' ? x : f.resolvedType.values[String(x)];
        if (n === undefined) throw new PackError(`${at}: "${show(x)}" is not a value of the enum.`);
        w.tag(f.id, 0);
        w.varint(BigInt(n));
      } else if (f.resolvedType) {
        w.tag(f.id, 2);
        w.bytes(pbEncode(x, f.resolvedType as PbType, at, notes, depth + 1));
      } else {
        w.tag(f.id, WIRE[f.type] ?? 0);
        pbScalar(w, f.type, x, at, notes);
      }
    };
    if (f.map) {
      if (!isObj(val)) throw new PackError(`${where}: a map needs an object.`);
      for (const mk of Object.keys(val)) {
        const entry = new PbWriter();
        entry.tag(1, WIRE[f.keyType ?? 'string'] ?? 0);
        const kv = f.keyType === 'string' ? mk : f.keyType === 'bool' ? mk === 'true' : mk;
        pbScalar(entry, f.keyType ?? 'string', kv, `${where}.${mk} (key)`, notes);
        const mv = val[mk];
        if (isEnum(f.resolvedType)) {
          entry.tag(2, 0);
          entry.varint(BigInt(typeof mv === 'number' ? mv : (f.resolvedType.values[String(mv)] ?? 0)));
        } else if (f.resolvedType) {
          entry.tag(2, 2);
          entry.bytes(pbEncode(mv, f.resolvedType as PbType, `${where}.${mk}`, notes, depth + 1));
        } else {
          entry.tag(2, WIRE[f.type] ?? 0);
          pbScalar(entry, f.type, mv, `${where}.${mk}`, notes);
        }
        w.tag(f.id, 2);
        w.bytes(entry.out);
      }
    } else if (f.repeated) {
      if (!Array.isArray(val)) throw new PackError(`${where}: a repeated field needs a list.`);
      val.forEach((x, i) => one(x, `${where}[${i}]`));
    } else one(val, where);
  }
  return Uint8Array.from(w.out);
};

/** Message names in a .proto schema. */
export const protoMessageNames = protoMessages;

/* ---------------- running the comparison ---------------- */

export interface SerialOptions {
  formats: SerialFormat[];
  protoSchema?: string;
  protoType?: string;
  avroSchema?: string;
  iterations?: number;
  /** Keep the encoded bytes (for downloads). */
  keepOutput?: boolean;
}

/** Plain JS (from a decoder) → studio-comparable: numbers stay numbers/bigint. */
const plain = (v: unknown): unknown => v;

export const compareSerializations = async (jsonText: string, o: SerialOptions): Promise<{ results: SerialResult[]; inputNotes: string[] }> => {
  let value: Value;
  try {
    value = parseValue(jsonText, 'json');
  } catch (e) {
    throw new PackError(`The input is not valid JSON: ${(e as Error).message}`);
  }
  const iters = Math.min(50, Math.max(1, o.iterations ?? 5));
  const inputNotes: string[] = [];
  const bigNotes = new Set<string>();
  const wire = toWire(value, bigNotes);
  if (bigNotes.size) inputNotes.push(...bigNotes);
  const results: SerialResult[] = [];
  const enc = new TextEncoder();
  for (const format of o.formats) {
    const notes = new Set<string>();
    const r: SerialResult = { format, bytes: 0, serialize: timing([]), deserialize: timing([]), exact: false, differences: [], notes: [] };
    try {
      let ser: () => Uint8Array | Promise<Uint8Array>;
      let de: (b: Uint8Array) => unknown | Promise<unknown>;
      let expected: unknown = wire;
      switch (format) {
        case 'json':
          ser = () => enc.encode(jsonText);
          de = (b) => toWire(parseValue(new TextDecoder().decode(b), 'json'), new Set());
          break;
        case 'json-min':
          ser = () => enc.encode(minifyJsonText(jsonText));
          de = (b) => toWire(parseValue(new TextDecoder().decode(b), 'json'), new Set());
          break;
        case 'msgpack':
          ser = () => mpEncode(wire, { useBigInt64: true });
          de = (b) => mpDecode(b, { useBigInt64: true });
          break;
        case 'cbor':
          ser = () => cborEncode(wire);
          de = (b) => cborDecode(b);
          break;
        case 'bson': {
          const { serialize, deserialize } = await import('bson');
          const doc = isObj(wire) ? wire : { items: wire };
          if (!isObj(wire)) notes.add('BSON needs an object at the top: the data was wrapped as {"items": …}');
          expected = doc;
          const check = (x: unknown, at: string): void => {
            if (typeof x === 'bigint' && (x < -(2n ** 63n) || x >= 2n ** 63n)) throw new PackError(`${at}: ${x} does not fit BSON's 64-bit integer.`);
            if (Array.isArray(x)) x.forEach((y, i) => check(y, `${at}[${i}]`));
            else if (isObj(x)) for (const k of Object.keys(x)) check(x[k], at ? `${at}.${k}` : k);
          };
          check(doc, '');
          ser = () => serialize(doc as never);
          de = (b) => deserialize(b, { useBigInt64: true, promoteValues: true });
          break;
        }
        case 'protobuf': {
          if (!o.protoSchema?.trim()) throw new PackError('Add a .proto schema to compare Protocol Buffers.');
          const root = await parseSchema(o.protoSchema);
          const names = await protoMessages(o.protoSchema);
          const want = o.protoType?.trim() || names[names.length - 1];
          if (!want) throw new PackError('The schema has no message types.');
          const t = root.lookupType(want) as unknown as PbType;
          ser = () => pbEncode(wire, t, '', notes);
          de = (b) => {
            const w = new Wire(b);
            const s = decodeMessage(w as never, t as never, 0, 100, { unknown: 0 });
            return toWire(s, new Set());
          };
          break;
        }
        case 'avro': {
          if (!o.avroSchema?.trim()) throw new PackError('Add an Avro schema (JSON) to compare Avro.');
          let schema: AvroSchema;
          try {
            schema = JSON.parse(o.avroSchema);
          } catch {
            throw new PackError('The Avro schema is not valid JSON.');
          }
          const names = new Map<string, AvroSchema>();
          avroNamed(schema, names);
          ser = () => {
            const out: number[] = [];
            avroEncode(wire, schema, names, out, '', notes);
            return Uint8Array.from(out);
          };
          de = (b) => avroDecode(b, schema, names);
          break;
        }
        case 'arrow': {
          if (!Array.isArray(wire) || !wire.length || !wire.every(isObj)) throw new PackError('Arrow compares a list of objects (records), like [{"id":1,…},…].');
          const arrow = await import('apache-arrow');
          const keys = [...new Set(wire.flatMap((x) => Object.keys(x as object)))];
          const rows = (wire as Record<string, unknown>[]).map((x) => {
            const r: Record<string, unknown> = {};
            for (const k of keys) r[k] = x[k] === undefined ? null : x[k];
            return r;
          });
          if (rows.some((x, i) => Object.keys((wire as Record<string, unknown>[])[i]).length !== keys.length)) notes.add('Records have different keys: missing ones become null in Arrow\u2019s columns');
          expected = rows;
          ser = () => arrow.tableToIPC(arrow.tableFromJSON(rows as never), 'stream');
          de = (b) =>
            arrow
              .tableFromIPC(b)
              .toArray()
              .map((row: { toJSON: () => Record<string, unknown> }) => {
                const j = row.toJSON();
                const out: Record<string, unknown> = {};
                for (const k of keys) {
                  const x = j[k];
                  out[k] = x && typeof x === 'object' && 'toJSON' in (x as object) ? (x as { toJSON: () => unknown }).toJSON() : x;
                }
                return out;
              });
          break;
        }
      }
      let bytes: Uint8Array = new Uint8Array();
      const st: number[] = [];
      for (let i = 0; i < iters; i++) {
        const t = performance.now();
        bytes = await ser();
        st.push(performance.now() - t);
      }
      let back: unknown;
      const dt: number[] = [];
      for (let i = 0; i < iters; i++) {
        const t = performance.now();
        back = await de(bytes);
        dt.push(performance.now() - t);
      }
      r.bytes = bytes.length;
      r.serialize = timing(st);
      r.deserialize = timing(dt);
      r.differences = compareValues(expected, plain(back));
      r.exact = r.differences.length === 0;
      r.notes = [...notes];
      if (o.keepOutput) r.output = bytes;
    } catch (e) {
      r.error = (e as Error).message;
      r.notes = [...notes];
    }
    results.push(r);
  }
  return { results, inputNotes };
};

export { struct };
