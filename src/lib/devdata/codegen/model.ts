/*
 * The model every code generator reads: object types with fields, inferred from example JSON.
 *
 *   - A field is optional when some examples (items of a list) do not have it.
 *   - A field is nullable when an example has null there.
 *   - Integers are told apart from decimals; integers past 2^53 (or past 32 bits) are flagged so
 *     generators pick 64-bit or arbitrary-precision types.
 *   - Lists of objects are merged into one item type. Objects with the same fields share a type.
 *   - Nothing is guessed beyond the examples: no formats, enums or ranges.
 */
import { Decimal, isStruct, type Value } from '../value';
import { toCase } from '../transform/ops';

export type Prim = 'string' | 'integer' | 'number' | 'boolean' | 'any';

export type TypeRef =
  | { k: 'prim'; p: Prim; big?: boolean; wide?: boolean }
  | { k: 'array'; of: TypeRef }
  | { k: 'object'; name: string }
  | { k: 'union'; of: TypeRef[] };

export interface Field {
  /** Key as it appears in the JSON. */
  json: string;
  type: TypeRef;
  optional: boolean;
  nullable: boolean;
}

export interface ObjDef {
  name: string;
  fields: Field[];
}

export interface Model {
  rootName: string;
  root: TypeRef;
  rootNullable: boolean;
  /** Children before parents, root object last. */
  objects: ObjDef[];
  notes: string[];
}

export interface ModelOptions {
  rootName?: string;
  /** Every field optional, or none (overrides detection). */
  optional?: 'detect' | 'all' | 'none';
  /** Reuse one type for objects with identical fields. */
  dedupe?: boolean;
}

const pascal = (s: string) => {
  const p = toCase(s, 'pascal').replace(/^[^A-Za-z]+/, '');
  return p || 'Item';
};

/** Singular-ish name for list items: "users" → "User", "categories" → "Category". */
export const singular = (s: string) => {
  if (/ies$/i.test(s)) return s.replace(/ies$/i, 'y');
  if (/(ss|us|is)$/i.test(s)) return s;
  if (/(sh|ch|x|z)es$/i.test(s)) return s.replace(/es$/i, '');
  if (/s$/i.test(s) && s.length > 2) return s.slice(0, -1);
  return `${s}Item`;
};

interface Acc {
  count: number;
  nulls: number;
  strings: number;
  ints: number;
  bigInts: number;
  wideInts: number;
  floats: number;
  bools: number;
  arrays: Value[][];
  objects: Record<string, Value>[];
}

const empty = (): Acc => ({ count: 0, nulls: 0, strings: 0, ints: 0, bigInts: 0, wideInts: 0, floats: 0, bools: 0, arrays: [], objects: [] });

const add = (a: Acc, v: Value) => {
  a.count++;
  if (v === null) a.nulls++;
  else if (typeof v === 'string') a.strings++;
  else if (typeof v === 'boolean') a.bools++;
  else if (typeof v === 'number') {
    if (Number.isInteger(v)) {
      a.ints++;
      if (Math.abs(v) > 2147483647) a.wideInts++;
    } else a.floats++;
  } else if (typeof v === 'bigint') {
    a.ints++;
    a.bigInts++;
    a.wideInts++;
  } else if (v instanceof Decimal) {
    if (v.scale === 0) {
      a.ints++;
      a.bigInts++;
    } else a.floats++;
  } else if (Array.isArray(v)) a.arrays.push(v);
  else if (isStruct(v)) a.objects.push(v);
  else a.strings++;
};

export const buildModel = (doc: Value, o: ModelOptions = {}): Model => {
  const rootName = pascal(o.rootName || 'Root');
  const objects: ObjDef[] = [];
  const used = new Set<string>();
  const bySig = new Map<string, string>();
  const notes: string[] = [];
  const uniq = (base: string) => {
    let n = pascal(base);
    if (/^(String|Number|Boolean|Object|Array|Map|List|Set|Date|Error|Type|Any|Int|Float|Double|Long|Char|Byte|Void|Null)$/.test(n)) n = `${n}Type`;
    let name = n;
    for (let i = 2; used.has(name); i++) name = `${n}${i}`;
    used.add(name);
    return name;
  };

  const typeOf = (acc: Acc, hint: string): { type: TypeRef; nullable: boolean } => {
    const parts: TypeRef[] = [];
    if (acc.objects.length) parts.push(objectType(acc.objects, hint));
    if (acc.arrays.length) {
      const inner = empty();
      for (const arr of acc.arrays) for (const x of arr) add(inner, x);
      const it = inner.count ? typeOf(inner, singular(hint)) : { type: { k: 'prim', p: 'any' } as TypeRef, nullable: false };
      // nullable items become a union with any in most languages; keep it simple: mark item type nullable via union
      parts.push({ k: 'array', of: it.nullable && it.type.k === 'prim' && it.type.p !== 'any' ? { k: 'union', of: [it.type, { k: 'prim', p: 'any' }] } : it.type });
    }
    if (acc.strings) parts.push({ k: 'prim', p: 'string' });
    if (acc.floats) parts.push({ k: 'prim', p: 'number', big: acc.bigInts > 0 });
    else if (acc.ints) parts.push({ k: 'prim', p: 'integer', big: acc.bigInts > 0, wide: acc.wideInts > 0 });
    if (acc.bools) parts.push({ k: 'prim', p: 'boolean' });
    const nullable = acc.nulls > 0;
    if (!parts.length) return { type: { k: 'prim', p: 'any' }, nullable };
    if (parts.length === 1) return { type: parts[0], nullable };
    return { type: { k: 'union', of: parts }, nullable };
  };

  const objectType = (objs: Record<string, Value>[], hint: string): TypeRef => {
    const keys: string[] = [];
    for (const ob of objs) for (const k of Object.keys(ob)) if (!keys.includes(k)) keys.push(k);
    const sig = o.dedupe !== false ? keys.slice().sort().join('\u0000') : '';
    // reserve the name before children so parents get the shorter names
    const name = uniq(hint);
    const fields: Field[] = keys.map((k) => {
      const acc = empty();
      let present = 0;
      for (const ob of objs)
        if (Object.prototype.hasOwnProperty.call(ob, k)) {
          present++;
          add(acc, ob[k]);
        }
      const t = typeOf(acc, k);
      const optional = o.optional === 'all' ? true : o.optional === 'none' ? false : present < objs.length;
      // a field that is only ever null has no type to go on
      if (acc.nulls === acc.count) return { json: k, type: { k: 'prim', p: 'any' } as TypeRef, optional, nullable: true };
      return { json: k, type: t.type, optional, nullable: t.nullable };
    });
    const fieldSig = sig && `${sig}\u0001${JSON.stringify(fields.map((f) => [f.json, f.type, f.optional, f.nullable]))}`;
    if (fieldSig && bySig.has(fieldSig)) {
      used.delete(name);
      return { k: 'object', name: bySig.get(fieldSig)! };
    }
    if (fieldSig) bySig.set(fieldSig, name);
    objects.push({ name, fields });
    return { k: 'object', name };
  };

  const acc = empty();
  add(acc, doc);
  const { type, nullable } = typeOf(acc, rootName);
  if (objects.some((ob) => ob.fields.some((f) => f.type.k === 'prim' && f.type.big))) notes.push('Some integers are larger than 2^53; they use 64-bit or big-number types where the language has them.');
  if (objects.some((ob) => ob.fields.some((f) => f.type.k === 'union'))) notes.push('Some fields hold more than one type in the examples; languages without union types use a general type for them.');
  return { rootName, root: type, rootNullable: nullable, objects, notes };
};

/* ---------- helpers for generators ---------- */

export type Naming = 'keep' | 'camel' | 'snake' | 'pascal';

export const fieldName = (json: string, naming: Naming): string => (naming === 'keep' ? json : toCase(json, naming)) || 'field';

/** A valid identifier: invalid characters replaced, a leading digit prefixed, reserved words escaped. */
export const ident = (s: string, reserved: Set<string>, escape: (s: string) => string = (x) => `${x}_`): string => {
  let id = s.replace(/[^A-Za-z0-9_]/g, '_');
  if (!id || /^\d/.test(id)) id = `_${id}`;
  if (/^_+$/.test(id)) id = 'field';
  return reserved.has(id) ? escape(id) : id;
};

export const isPlainKey = (s: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);

/** Unique names within one type. */
export const uniqueNames = (names: string[]): string[] => {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const c = seen.get(n) ?? 0;
    seen.set(n, c + 1);
    return c ? `${n}${c + 1}` : n;
  });
};

export const words = (s: string) => s.split(/\s+/).filter(Boolean);
export const kw = (s: string) => new Set(words(s));
