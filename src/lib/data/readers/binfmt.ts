/*
 * MessagePack, CBOR, BSON and TOML into records, then a table (like JSON).
 *
 *   CBOR: our own decoder (RFC 8949). The common CBOR library builds functions at run time, which
 *     this tool never allows. Tags: 0/1 times, 2/3 big integers, 4 decimal fractions, 100/1004
 *     dates, 55799 self-describe; other tags keep their content and are noted.
 *   MessagePack: @msgpack/msgpack, with 64-bit integers as bigints and the timestamp extension
 *     read to the nanosecond.
 *   BSON: the bson package, one document after another (as mongodump writes them).
 *   TOML: smol-toml, unsafe keys refused.
 *
 * Every object is rebuilt as a null-prototype record, nesting is capped, and lengths are checked
 * against the bytes left before anything is allocated.
 */
import type { Dataset } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, parseDate, parseTime, parseTimestamp, struct, type Value } from '../value';
import { recordsToDataset } from './tree';

const typed = (o: ReadOptions) => ({ ...o.types, on: false, dates: false });
const finish = (doc: Value, o: ReadOptions, format: string, l: Limits, notes: string[] = []) => {
  const ds = recordsToDataset(doc, o.recordPath, format, typed(o));
  ds.meta.warnings.push(...notes);
  checkCells(ds.rows, ds.columns.length, l);
  return ds;
};


/* ---------------- CBOR ---------------- */

const halfFloat = (h: number) => {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
};

const BREAK = Symbol('break');

export const decodeCbor = (b: Uint8Array, maxDepth: number): { items: Value[]; notes: string[] } => {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = new TextDecoder('utf-8', { fatal: true });
  let p = 0;
  const tags = new Map<number, number>();
  const need = (n: number) => {
    if (n < 0 || p + n > b.length) throw new DataError('This CBOR file ends too early or is damaged.');
  };
  const arg = (ai: number): number | bigint => {
    if (ai < 24) return ai;
    if (ai === 24) return need(1), b[p++];
    if (ai === 25) return need(2), (p += 2), view.getUint16(p - 2);
    if (ai === 26) return need(4), (p += 4), view.getUint32(p - 4);
    if (ai === 27) {
      need(8);
      const v = view.getBigUint64(p);
      p += 8;
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
    }
    throw new DataError('This CBOR file uses a length form that is not valid.');
  };
  const len = (ai: number) => {
    const n = arg(ai);
    if (typeof n === 'bigint') throw new DataError('A CBOR item claims to be larger than the file.');
    return n;
  };
  const chunks = (major: number, ai: number, depth: number): Uint8Array => {
    if (ai !== 31) {
      const n = len(ai);
      need(n);
      p += n;
      return b.subarray(p - n, p);
    }
    const parts: Uint8Array[] = [];
    for (;;) {
      need(1);
      if (b[p] === 0xff) {
        p++;
        break;
      }
      const ib = b[p++];
      if (ib >> 5 !== major || (ib & 31) === 31) throw new DataError('A CBOR text or byte string has a broken chunk.');
      parts.push(chunks(major, ib & 31, depth));
    }
    const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
    let o = 0;
    for (const x of parts) out.set(x, (o += x.length) - x.length);
    return out;
  };
  const item = (depth: number): Value | typeof BREAK => {
    if (depth > maxDepth) throw new DataError(`Nested more than ${maxDepth} levels deep`);
    need(1);
    const ib = b[p++];
    const major = ib >> 5;
    const ai = ib & 31;
    switch (major) {
      case 0: {
        const v = arg(ai);
        return typeof v === 'bigint' ? v : v;
      }
      case 1: {
        const v = arg(ai);
        return typeof v === 'bigint' ? -1n - v : v >= Number.MAX_SAFE_INTEGER ? -1n - BigInt(v) : -1 - v;
      }
      case 2:
        return chunks(2, ai, depth).slice();
      case 3:
        try {
          return text.decode(chunks(3, ai, depth));
        } catch {
          throw new DataError('A CBOR text string is not valid UTF-8.');
        }
      case 4: {
        const out: Value[] = [];
        if (ai === 31) {
          for (;;) {
            const v = item(depth + 1);
            if (v === BREAK) break;
            out.push(v);
          }
        } else {
          const n = len(ai);
          // each item takes at least one byte
          need(n);
          for (let i = 0; i < n; i++) {
            const v = item(depth + 1);
            if (v === BREAK) throw new DataError('A CBOR list ends early.');
            out.push(v);
          }
        }
        return out;
      }
      case 5: {
        const o = struct();
        const n = ai === 31 ? Infinity : len(ai);
        if (n !== Infinity) need(n * 2);
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1);
          if (k === BREAK) {
            if (n === Infinity) break;
            throw new DataError('A CBOR map ends early.');
          }
          const v = item(depth + 1);
          if (v === BREAK) throw new DataError('A CBOR map ends early.');
          o[typeof k === 'string' ? k : String(k)] = v; // o has no prototype: any key is safe
        }
        return o;
      }
      case 6: {
        const tag = arg(ai);
        const v = item(depth + 1);
        if (v === BREAK) throw new DataError('A CBOR tag has no content.');
        const t = typeof tag === 'bigint' ? -1 : tag;
        if (t === 0 && typeof v === 'string') return parseTimestamp(v) ?? v;
        if (t === 1 && (typeof v === 'number' || typeof v === 'bigint')) {
          const ns = typeof v === 'bigint' ? v * 1_000_000_000n : BigInt(Math.round(v * 1e6)) * 1000n;
          return new Timestamp(ns, 'Z');
        }
        if ((t === 2 || t === 3) && v instanceof Uint8Array) {
          let n = 0n;
          for (const x of v) n = (n << 8n) | BigInt(x);
          return t === 2 ? n : -1n - n;
        }
        if (t === 4 && Array.isArray(v) && v.length === 2) {
          const [e, m] = v;
          const mm = typeof m === 'bigint' ? m : typeof m === 'number' && Number.isInteger(m) ? BigInt(m) : null;
          const ee = typeof e === 'number' ? e : null;
          if (mm !== null && ee !== null && ee >= -1000 && ee <= 1000) return ee <= 0 ? new Decimal(mm, -ee) : new Decimal(mm * 10n ** BigInt(ee), 0);
        }
        if (t === 100 && typeof v === 'number') return new LocalDate(v);
        if (t === 1004 && typeof v === 'string') return parseDate(v) ?? v;
        if (t !== 55799) tags.set(t, (tags.get(t) ?? 0) + 1);
        return v;
      }
      default: {
        if (ai === 20) return false;
        if (ai === 21) return true;
        if (ai === 22 || ai === 23) return null;
        if (ai === 25) return need(2), (p += 2), halfFloat(view.getUint16(p - 2));
        if (ai === 26) return need(4), (p += 4), view.getFloat32(p - 4);
        if (ai === 27) return need(8), (p += 8), view.getFloat64(p - 8);
        if (ai === 31) return BREAK;
        if (ai === 24) {
          need(1);
          p++;
        }
        return null;
      }
    }
  };
  const items: Value[] = [];
  while (p < b.length) {
    const v = item(0);
    if (v === BREAK) throw new DataError('This CBOR file has a stray end marker.');
    items.push(v);
  }
  const notes = tags.size ? [`CBOR tags kept as plain values: ${[...tags.keys()].map((t) => (t < 0 ? 'large' : String(t))).join(', ')}.`] : [];
  return { items, notes };
};

export const readCbor = (bytes: Uint8Array, o: ReadOptions, l: Limits): Dataset => {
  const { items, notes } = decodeCbor(bytes, l.depth);
  if (!items.length) throw new DataError('This CBOR file is empty.');
  const ds = finish(items.length === 1 ? items[0] : items, o, 'cbor', l, notes);
  if (items.length > 1) ds.meta.details.push({ label: 'CBOR items', value: items.length.toLocaleString('en') });
  return ds;
};

/* ---------------- adopting library values ---------------- */

const adopt = (v: unknown, depth: number, max: number): Value => {
  if (depth > max) throw new DataError(`Nested more than ${max} levels deep`);
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'bigint') return v;
  if (v instanceof Uint8Array) return v.slice();
  if (v instanceof Decimal || v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return v;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : new Timestamp(BigInt(v.getTime()) * 1_000_000n, 'Z');
  if (Array.isArray(v)) return v.map((x) => adopt(x, depth + 1, max));
  if (v instanceof Map) {
    const o = struct();
    for (const [k, x] of v) o[String(k)] = adopt(x, depth + 1, max);
    return o;
  }
  const bt = (v as { _bsontype?: string })._bsontype;
  if (bt) return adoptBson(v as Record<string, unknown> & { _bsontype: string }, depth, max);
  const o = struct();
  for (const k of Object.keys(v as object)) o[k] = adopt((v as Record<string, unknown>)[k], depth + 1, max);
  return o;
};

/* ---------------- MessagePack ---------------- */

/** Timestamp extension (type −1), all three sizes, to the nanosecond. */
export const msgpackTime = (d: Uint8Array): Timestamp => {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let sec: bigint;
  let nsec: number;
  if (d.length === 4) {
    sec = BigInt(v.getUint32(0));
    nsec = 0;
  } else if (d.length === 8) {
    const hi = v.getUint32(0);
    nsec = hi >>> 2;
    sec = (BigInt(hi & 3) << 32n) | BigInt(v.getUint32(4));
  } else if (d.length === 12) {
    nsec = v.getUint32(0);
    sec = v.getBigInt64(4);
  } else throw new DataError('A MessagePack timestamp has a size that is not valid.');
  if (nsec >= 1e9) throw new DataError('A MessagePack timestamp has too many nanoseconds.');
  return new Timestamp(sec * 1_000_000_000n + BigInt(nsec), 'Z');
};

/** Every MessagePack item in the bytes, as values (also used by the JSON Studio). */
export const decodeMsgpackValues = async (bytes: Uint8Array, maxDepth: number): Promise<Value[]> => {
  const { decodeMulti, ExtensionCodec } = await import('@msgpack/msgpack');
  const ext = new ExtensionCodec();
  ext.register({ type: -1, encode: () => null, decode: (d: Uint8Array) => msgpackTime(d) });
  const items: Value[] = [];
  try {
    for (const x of decodeMulti(bytes, {
      useBigInt64: true,
      extensionCodec: ext,
      maxStrLength: bytes.length,
      maxBinLength: bytes.length,
      maxArrayLength: bytes.length,
      maxMapLength: bytes.length,
      maxExtLength: bytes.length,
    })) {
      // unknown extensions stay as { type, data } with their bytes
      items.push(adopt(x, 0, maxDepth));
    }
  } catch (e) {
    if (e instanceof DataError) throw e;
    throw new DataError(`This MessagePack file could not be read: ${e instanceof Error ? e.message.slice(0, 160) : 'damaged'}.`);
  }
  return items;
};

export const readMsgpack = async (bytes: Uint8Array, o: ReadOptions, l: Limits): Promise<Dataset> => {
  const items = await decodeMsgpackValues(bytes, l.depth);
  if (!items.length) throw new DataError('This MessagePack file is empty.');
  const ds = finish(items.length === 1 ? items[0] : items, o, 'msgpack', l, []);
  if (items.length > 1) ds.meta.details.push({ label: 'MessagePack items', value: items.length.toLocaleString('en') });
  return ds;
};

/* ---------------- BSON ---------------- */

const hexOf = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');

function adoptBson(v: Record<string, unknown> & { _bsontype: string }, depth: number, max: number): Value {
  const any = v as unknown as { toHexString?: () => string; toString: () => string; toBigInt?: () => bigint; valueOf: () => unknown; buffer?: Uint8Array; sub_type?: number; value?: unknown; code?: unknown; pattern?: string; options?: string; collection?: string; oid?: unknown };
  switch (v._bsontype) {
    case 'ObjectId':
    case 'ObjectID':
      return any.toHexString!();
    case 'Decimal128':
      return Decimal.parse(any.toString()) ?? any.toString();
    case 'Long':
      return any.toBigInt!();
    case 'Int32':
    case 'Double':
      return Number(any.valueOf());
    case 'Binary': {
      const buf = any.buffer instanceof Uint8Array ? any.buffer : new Uint8Array();
      if (any.sub_type === 4 && buf.length === 16) {
        const h = hexOf(buf);
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
      }
      return buf.slice();
    }
    case 'Timestamp':
      return any.toBigInt ? any.toBigInt() : String(any.toString());
    case 'BSONRegExp':
      return `/${any.pattern}/${any.options ?? ''}`;
    case 'Code':
      return String(any.code);
    case 'MinKey':
      return 'MinKey';
    case 'MaxKey':
      return 'MaxKey';
    case 'BSONSymbol':
      return String(any.value);
    case 'DBRef': {
      const o = struct();
      o.$ref = String(any.collection);
      o.$id = adopt(any.oid, depth + 1, max);
      return o;
    }
    default:
      return String(any.toString());
  }
}

/** Every BSON document in the bytes, one after another (also used by the JSON Studio). */
export const decodeBsonDocs = async (bytes: Uint8Array, maxDepth: number): Promise<Value[]> => {
  const { deserialize } = await import('bson');
  const docs: Value[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  while (p < bytes.length) {
    if (p + 5 > bytes.length) throw new DataError('This BSON file ends in the middle of a document.');
    const size = view.getInt32(p, true);
    if (size < 5 || p + size > bytes.length) throw new DataError(`The BSON document at byte ${p.toLocaleString('en')} has a size that does not fit the file.`);
    try {
      docs.push(adopt(deserialize(bytes.subarray(p, p + size), { useBigInt64: true, promoteBuffers: false, promoteValues: true, bsonRegExp: true, allowObjectSmallerThanBufferSize: false }), 0, maxDepth));
    } catch (e) {
      if (e instanceof DataError) throw e;
      throw new DataError(`The BSON document at byte ${p.toLocaleString('en')} could not be read: ${e instanceof Error ? e.message.slice(0, 120) : 'damaged'}.`);
    }
    p += size;
  }
  return docs;
};

export const readBson = async (bytes: Uint8Array, o: ReadOptions, l: Limits): Promise<Dataset> => {
  const docs = await decodeBsonDocs(bytes, l.depth);
  if (!docs.length) throw new DataError('This BSON file is empty.');
  const ds = finish(docs, o, 'bson', l);
  ds.meta.details.push({ label: 'Documents', value: docs.length.toLocaleString('en') });
  return ds;
};

/* ---------------- TOML ---------------- */

const adoptToml = (v: unknown, depth: number, max: number): Value => {
  if (depth > max) throw new DataError(`Nested more than ${max} levels deep`);
  if (v instanceof Date) {
    const d = v as Date & { isDate?: () => boolean; isTime?: () => boolean };
    const s = v.toISOString();
    if (d.isDate?.()) return parseDate(s) ?? s;
    if (d.isTime?.()) return parseTime(s) ?? s;
    return parseTimestamp(s) ?? s;
  }
  if (Array.isArray(v)) return v.map((x) => adoptToml(x, depth + 1, max));
  if (v && typeof v === 'object') {
    const o = struct();
    for (const k of Object.keys(v)) o[k] = adoptToml((v as Record<string, unknown>)[k], depth + 1, max);
    return o;
  }
  return adopt(v, depth, max);
};

/** A TOML document as a value (also used by the JSON Studio). */
export const parseTomlValue = async (text: string, maxDepth: number): Promise<Value> => {
  const { parse } = await import('smol-toml');
  let doc: unknown;
  try {
    doc = parse(text.replace(/^\uFEFF/, ''), { integersAsBigInt: 'asNeeded', unsafeKeyBehaviour: 'throw', maxDepth, useLegacyDate: true });
  } catch (e) {
    const err = e as { message?: string; line?: number; column?: number };
    throw new DataError(`This TOML has a mistake: ${(err.message ?? 'unreadable').split('\n')[0].slice(0, 200)}`, err.line, err.column);
  }
  return adoptToml(doc, 0, maxDepth);
};

export const readToml = async (text: string, o: ReadOptions, l: Limits): Promise<Dataset> => finish(await parseTomlValue(text, l.depth), o, 'toml', l);
