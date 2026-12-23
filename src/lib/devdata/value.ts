/*
 * The studio's values are the Data Converter's typed values (lib/data/value): numbers never lose
 * digits (bigint for large integers, Decimal for long decimals), and objects are null-prototype
 * records so keys such as "__proto__" stay plain data. These helpers add what the studio needs
 * on top: type names, deep equality, safe adoption of foreign objects and conversion to plain JS
 * for libraries that only take numbers.
 */
import { Decimal, LocalDate, TimeOfDay, Timestamp, isStruct, struct, type Struct, type Value } from '@/lib/data/value';

export { Decimal, isStruct, struct, type Struct, type Value };

export type Kind = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'binary' | 'date';

/** JSON-ish type of a value. Integers are told apart from other numbers. */
export const kindOf = (v: Value): Kind => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'string') return 'string';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  if (typeof v === 'bigint') return 'integer';
  if (v instanceof Decimal) return v.scale === 0 ? 'integer' : 'number';
  if (v instanceof Uint8Array) return 'binary';
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return 'date';
  return 'object';
};

export const isContainer = (v: Value): v is Value[] | Struct => Array.isArray(v) || isStruct(v);
export const isNumberLike = (v: Value): v is number | bigint | Decimal => typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal;

/** Numeric value as a float (may round for very large values). */
export const toFloat = (v: number | bigint | Decimal): number => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : v.toNumber());

/** Canonical text of a number (1.50 and 1.5 match). */
export const numberKey = (v: number | bigint | Decimal): string => {
  if (typeof v === 'number') return Decimal.fromNumber(v).canonical();
  if (typeof v === 'bigint') return v.toString();
  return v.canonical();
};

/** Deep equality; numbers compare by exact value, object key order is ignored. */
export const deepEqual = (a: Value, b: Value): boolean => {
  if (a === b) return true;
  if (isNumberLike(a) && isNumberLike(b)) return numberKey(a) === numberKey(b);
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isStruct(a)) {
    if (!isStruct(b)) return false;
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  if (a instanceof Uint8Array && b instanceof Uint8Array) return a.length === b.length && a.every((x, i) => x === b[i]);
  if (a instanceof LocalDate || a instanceof Timestamp || a instanceof TimeOfDay) return String(a) === String(b);
  return false;
};

/** Deep copy (containers only; leaves are immutable). */
export const clone = (v: Value): Value => {
  if (Array.isArray(v)) return v.map(clone);
  if (isStruct(v)) {
    const o = struct();
    for (const k of Object.keys(v)) o[k] = clone(v[k]);
    return o;
  }
  return v;
};

/**
 * A foreign value (from a library or structured clone) as a studio value: plain objects become
 * null-prototype records, functions and symbols are refused, depth is capped.
 */
export const adopt = (v: unknown, maxDepth = 512, depth = 0): Value => {
  if (depth > maxDepth) throw new Error(`Nested more than ${maxDepth} levels deep`);
  if (v === null || v === undefined) return null;
  switch (typeof v) {
    case 'string':
    case 'boolean':
    case 'bigint':
      return v;
    case 'number':
      return Number.isFinite(v) ? v : null;
    case 'object':
      break;
    default:
      return null;
  }
  if (v instanceof Decimal || v instanceof Uint8Array || v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return v;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (Array.isArray(v)) return v.map((x) => adopt(x, maxDepth, depth + 1));
  if (v instanceof Map) {
    const o = struct();
    for (const [k, x] of v) o[String(k)] = adopt(x, maxDepth, depth + 1);
    return o;
  }
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  const o = struct();
  for (const k of Object.keys(v as object)) o[k] = adopt((v as Record<string, unknown>)[k], maxDepth, depth + 1);
  return o;
};

export interface PlainOptions {
  /** How numbers a float cannot hold exactly are handed over. */
  big?: 'number' | 'string';
  /** Plain prototype objects (for libraries that check `instanceof Object`). Keys like "__proto__" are defined as own properties, never set. */
  protoObjects?: boolean;
}

/** Plain JavaScript value for libraries (JMESPath, JSONata, schema validators). */
export const toPlain = (v: Value, o: PlainOptions = {}): unknown => {
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) || o.big !== 'string' ? Number(v) : v.toString();
  if (v instanceof Decimal) return v.fitsFloat() || o.big !== 'string' ? v.toNumber() : v.toString();
  if (v instanceof Uint8Array) {
    let s = '';
    for (const b of v) s += String.fromCharCode(b);
    return btoa(s);
  }
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return v.toString();
  if (Array.isArray(v)) return v.map((x) => toPlain(x, o));
  const out: Record<string, unknown> = o.protoObjects ? {} : Object.create(null);
  for (const k of Object.keys(v)) Object.defineProperty(out, k, { value: toPlain(v[k], o), enumerable: true, writable: true, configurable: true });
  return out;
};

/** Do any numbers lose digits when made plain? */
export const hasBigNumbers = (v: Value): boolean => {
  if (typeof v === 'bigint') return !Number.isSafeInteger(Number(v));
  if (v instanceof Decimal) return !v.fitsFloat();
  if (Array.isArray(v)) return v.some(hasBigNumbers);
  if (isStruct(v)) return Object.keys(v).some((k) => hasBigNumbers(v[k]));
  return false;
};

/** Short preview text of a value for lists and tooltips. */
export const preview = (v: Value, max = 80): string => {
  let s: string;
  if (v === null) s = 'null';
  else if (typeof v === 'string') s = JSON.stringify(v);
  else if (Array.isArray(v)) s = `[${v.length} ${v.length === 1 ? 'item' : 'items'}]`;
  else if (isStruct(v)) {
    const n = Object.keys(v).length;
    s = `{${n} ${n === 1 ? 'key' : 'keys'}}`;
  } else s = String(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
