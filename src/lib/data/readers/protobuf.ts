/*
 * Protocol Buffers binary messages, read with the .proto schema the person gives.
 * protobufjs parses the schema; the bytes are decoded here, by walking the schema (protobufjs
 * would compile a decoder with new Function, which this tool never does).
 *
 * Framing: one message (its repeated message field becomes the rows) or many messages, each with
 * a varint length in front (writeDelimitedTo). Fields missing from the bytes get the proto3
 * default when the field has no presence, else they are empty. Unknown fields are skipped
 * and counted. 64-bit integers stay exact.
 */
import type { Dataset } from '../dataset';
import { DataError, LimitError, checkCells, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { struct, type Struct, type Value } from '../value';
import { recordsToDataset } from './tree';

export interface ProtoOptions {
  /** The .proto schema text. */
  protoSchema?: string;
  /** Message name ("" picks the only or last top-level message). */
  protoType?: string;
  protoFraming?: 'single' | 'delimited';
}

type PbField = {
  name: string;
  id: number;
  type: string;
  repeated: boolean;
  map: boolean;
  keyType?: string;
  hasPresence: boolean;
  partOf: unknown;
  typeDefault: unknown;
  resolvedType: PbType | PbEnum | null;
};
type PbType = { fullName: string; name: string; fieldsArray: PbField[]; nestedArray?: unknown[] };
type PbEnum = { values: Record<string, number>; valuesById: Record<number, string> };
const isEnum = (t: unknown): t is PbEnum => !!t && typeof t === 'object' && 'valuesById' in t;

export class Wire {
  p = 0;
  view: DataView;
  constructor(
    public b: Uint8Array,
    public end = b.length,
  ) {
    this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  varint(): bigint {
    let n = 0n;
    let shift = 0n;
    for (;;) {
      if (this.p >= this.end) throw new DataError('The message ends inside a number. Check the schema and the framing.');
      const x = this.b[this.p++];
      n |= BigInt(x & 0x7f) << shift;
      if (!(x & 0x80)) return n;
      shift += 7n;
      if (shift > 63n) throw new DataError('A number in the message is too long.');
    }
  }
  len(): number {
    const n = Number(this.varint());
    if (this.p + n > this.end) throw new DataError('A field claims to be longer than the message. Check the schema and the framing.');
    return n;
  }
  skip(wt: number) {
    if (wt === 0) this.varint();
    else if (wt === 1) this.p += 8;
    else if (wt === 2) this.p += this.len();
    else if (wt === 5) this.p += 4;
    else if (wt === 3) {
      // a group: skip until its end tag
      for (;;) {
        const tag = Number(this.varint());
        if ((tag & 7) === 4) break;
        this.skip(tag & 7);
      }
    } else throw new DataError('The message has a field of unknown wire type. Check the schema and the framing.');
    if (this.p > this.end) throw new DataError('The message ends too early.');
  }
}

const s64 = (v: bigint) => BigInt.asIntN(64, v);
const small = (v: bigint): Value => (v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v);
const WT: Record<string, number> = { double: 1, fixed64: 1, sfixed64: 1, float: 5, fixed32: 5, sfixed32: 5, string: 2, bytes: 2 };

const scalar = (w: Wire, type: string, wt: number): Value => {
  switch (type) {
    case 'double':
      w.p += 8;
      return w.view.getFloat64(w.p - 8, true);
    case 'float':
      w.p += 4;
      return w.view.getFloat32(w.p - 4, true);
    case 'fixed32':
      w.p += 4;
      return w.view.getUint32(w.p - 4, true);
    case 'sfixed32':
      w.p += 4;
      return w.view.getInt32(w.p - 4, true);
    case 'fixed64':
      w.p += 8;
      return w.view.getBigUint64(w.p - 8, true);
    case 'sfixed64':
      w.p += 8;
      return w.view.getBigInt64(w.p - 8, true);
    case 'int32':
      return Number(BigInt.asIntN(32, w.varint()));
    case 'uint32':
      return Number(BigInt.asUintN(32, w.varint()));
    case 'sint32':
    case 'sint64': {
      const n = w.varint();
      const v = (n >> 1n) ^ -(n & 1n);
      return type === 'sint32' ? Number(v) : v;
    }
    case 'int64':
      return s64(w.varint());
    case 'uint64':
      return BigInt.asUintN(64, w.varint());
    case 'bool':
      return w.varint() !== 0n;
    case 'string': {
      const n = w.len();
      w.p += n;
      return new TextDecoder().decode(w.b.subarray(w.p - n, w.p));
    }
    case 'bytes': {
      const n = w.len();
      w.p += n;
      return w.b.slice(w.p - n, w.p);
    }
  }
  void wt;
  throw new DataError(`Unknown field type ${type}.`);
};

const defaultOf = (f: PbField): Value => {
  if (f.repeated) return [];
  if (f.map) return struct();
  if (f.hasPresence || f.partOf) return null;
  if (isEnum(f.resolvedType)) return f.resolvedType.valuesById[0] ?? 0;
  if (f.resolvedType) return null;
  const d = f.typeDefault;
  if (d === null || d === undefined) return null;
  if (typeof d === 'object' && d && 'low' in d) return f.type.startsWith('u') || f.type === 'fixed64' ? 0n : 0n;
  if (d instanceof Uint8Array) return new Uint8Array();
  return d as Value;
};

export const decodeMessage = (w: Wire, t: PbType, depth: number, max: number, stats: { unknown: number }): Struct => {
  if (depth > max) throw new DataError(`Messages are nested more than ${max} levels deep.`);
  const byId = new Map(t.fieldsArray.map((f) => [f.id, f]));
  const out = struct();
  const seen = new Set<string>();
  while (w.p < w.end) {
    const tag = w.varint();
    const id = Number(tag >> 3n);
    const wt = Number(tag & 7n);
    const f = byId.get(id);
    if (!f) {
      stats.unknown++;
      w.skip(wt);
      continue;
    }
    seen.add(f.name);
    const one = (wire: number): Value => {
      if (isEnum(f.resolvedType)) {
        const n = Number(BigInt.asIntN(32, w.varint()));
        return f.resolvedType.valuesById[n] ?? n;
      }
      if (f.resolvedType) {
        const n = w.len();
        const sub = new Wire(w.b, w.p + n);
        sub.p = w.p;
        w.p += n;
        return decodeMessage(sub, f.resolvedType, depth + 1, max, stats);
      }
      return scalar(w, f.type, wire);
    };
    if (f.map) {
      // map entries: key = 1, value = 2
      const n = w.len();
      const end = w.p + n;
      let k: Value = null;
      let v: Value = null;
      while (w.p < end) {
        const t2 = w.varint();
        const fid = Number(t2 >> 3n);
        const fwt = Number(t2 & 7n);
        if (fid === 1) k = scalar(w, f.keyType ?? 'string', fwt);
        else if (fid === 2) v = one(fwt);
        else w.skip(fwt);
      }
      const m = (out[f.name] as Struct | undefined) ?? struct();
      m[String(k ?? '')] = typeof v === 'bigint' ? small(v) : v;
      out[f.name] = m;
    } else if (f.repeated) {
      const list = (out[f.name] as Value[] | undefined) ?? [];
      const packable = !f.resolvedType || isEnum(f.resolvedType);
      if (wt === 2 && packable && f.type !== 'string' && f.type !== 'bytes') {
        const n = w.len();
        const end = w.p + n;
        const fixed = WT[f.type];
        while (w.p < end) list.push(one(fixed ?? 0));
      } else list.push(one(wt));
      if (list.length > 10_000_000) throw new LimitError('A list in this message is too long.');
      out[f.name] = list;
    } else out[f.name] = one(wt);
    if (w.p > w.end) throw new DataError('The message ends too early. Check the schema and the framing.');
  }
  for (const f of t.fieldsArray) if (!seen.has(f.name)) out[f.name] = defaultOf(f);
  // keep schema order
  const ordered = struct();
  for (const f of t.fieldsArray) ordered[f.name] = out[f.name];
  return ordered;
};

/** Message names in a schema (for the picker). */
export const protoMessages = async (schema: string): Promise<string[]> => {
  const root = await parseSchema(schema);
  const names: string[] = [];
  const walk = (ns: { nestedArray?: unknown[] }, depth: number) => {
    if (depth > 16) return;
    for (const n of ns.nestedArray ?? []) {
      const x = n as PbType & { nestedArray?: unknown[] };
      if (Array.isArray(x.fieldsArray)) names.push(x.fullName.replace(/^\./, ''));
      if (x.nestedArray) walk(x, depth + 1);
    }
  };
  walk(root as unknown as { nestedArray?: unknown[] }, 0);
  return names;
};

export const parseSchema = async (schema: string) => {
  if (!schema.trim()) throw new DataError('Add the .proto schema for this file (Read options → Schema).');
  if (schema.length > 2_000_000) throw new DataError('This schema is too large (2 MB at most).');
  const { parse } = await import('protobufjs');
  let root;
  try {
    root = parse(schema, { keepCase: true }).root;
    root.resolveAll();
  } catch (e) {
    throw new DataError(`The .proto schema has a mistake: ${e instanceof Error ? e.message.slice(0, 200) : ''}`);
  }
  return root;
};

export const readProtobuf = async (bytes: Uint8Array, o: ReadOptions & ProtoOptions, l: Limits): Promise<Dataset> => {
  const root = await parseSchema(o.protoSchema ?? '');
  const names = await protoMessages(o.protoSchema ?? '');
  if (!names.length) throw new DataError('The schema has no message types.');
  const want = o.protoType?.trim() || names[names.length - 1];
  let type: PbType;
  try {
    type = root.lookupType(want) as unknown as PbType;
  } catch {
    throw new DataError(`The schema has no message called “${want.slice(0, 60)}”. It has: ${names.slice(0, 12).join(', ')}.`);
  }
  const stats = { unknown: 0 };
  let doc: Value;
  if (o.protoFraming === 'delimited') {
    const list: Value[] = [];
    const w = new Wire(bytes);
    while (w.p < bytes.length) {
      const n = w.len();
      const sub = new Wire(bytes, w.p + n);
      sub.p = w.p;
      w.p += n;
      list.push(decodeMessage(sub, type, 0, l.depth, stats));
      if (list.length % 65_536 === 0) checkCells(list.length, type.fieldsArray.length, l);
    }
    doc = list;
  } else doc = decodeMessage(new Wire(bytes), type, 0, l.depth, stats);
  const ds = recordsToDataset(doc, o.recordPath, 'protobuf', { on: false });
  checkCells(ds.rows, ds.columns.length, l);
  ds.meta.details.push({ label: 'Message', value: type.name }, { label: 'Framing', value: o.protoFraming === 'delimited' ? 'Length-delimited' : 'One message' });
  if (stats.unknown) ds.meta.warnings.push(`${stats.unknown === 1 ? '1 field is' : `${stats.unknown.toLocaleString('en')} fields are`} not in the schema and ${stats.unknown === 1 ? 'was' : 'were'} skipped.`);
  return ds;
};
