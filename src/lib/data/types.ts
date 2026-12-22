/*
 * Logical column types, how they are inferred from values, and how values are brought to their
 * column's type without changing them.
 */
import { Decimal, LocalDate, TimeOfDay, Timestamp, entries, isStruct, parseDate, parseTime, parseTimestamp, struct, type Struct, type Value } from './value';

export type TimeUnit = 's' | 'ms' | 'us' | 'ns';
export interface Field {
  name: string;
  type: LType;
}
export type LType =
  | { t: 'null' }
  | { t: 'bool' }
  /** Values are numbers for 8–32 bits and bigints for 64 bits. */
  | { t: 'int'; bits: 8 | 16 | 32 | 64; signed: boolean }
  /** Integers of any size (bigint values). */
  | { t: 'bigint' }
  | { t: 'float'; bits: 32 | 64 }
  | { t: 'decimal'; precision: number; scale: number }
  | { t: 'date' }
  | { t: 'time'; unit: TimeUnit }
  /** zone: null = wall-clock time; otherwise the zone of the values ("Z", "+05:30", "Europe/Paris"), or "mixed". */
  | { t: 'timestamp'; unit: TimeUnit; zone: string | null }
  | { t: 'string' }
  | { t: 'binary' }
  | { t: 'list'; of: LType }
  | { t: 'struct'; fields: Field[] }
  /** Mixed or deeply nested values, kept as they are. */
  | { t: 'mixed' };

export const T = {
  null: { t: 'null' } as LType,
  bool: { t: 'bool' } as LType,
  int32: { t: 'int', bits: 32, signed: true } as LType,
  int64: { t: 'int', bits: 64, signed: true } as LType,
  uint64: { t: 'int', bits: 64, signed: false } as LType,
  bigint: { t: 'bigint' } as LType,
  float64: { t: 'float', bits: 64 } as LType,
  string: { t: 'string' } as LType,
  binary: { t: 'binary' } as LType,
  date: { t: 'date' } as LType,
  mixed: { t: 'mixed' } as LType,
};

const I32 = [-2147483648, 2147483647];
const I64 = [-(2n ** 63n), 2n ** 63n - 1n];
const U64 = 2n ** 64n - 1n;
const MAX_DEPTH = 24;

export const typeLabel = (t: LType): string => {
  switch (t.t) {
    case 'int':
      return `${t.signed ? 'int' : 'uint'}${t.bits}`;
    case 'float':
      return t.bits === 32 ? 'float32' : 'float64';
    case 'decimal':
      return `decimal(${t.precision},${t.scale})`;
    case 'time':
      return 'time';
    case 'timestamp':
      return t.zone === null ? 'timestamp' : t.zone === 'mixed' ? 'timestamp (zones)' : `timestamp ${t.zone === 'Z' ? 'UTC' : t.zone}`;
    case 'list':
      return `list<${typeLabel(t.of)}>`;
    case 'struct':
      return `struct{${t.fields.length}}`;
    default:
      return t.t;
  }
};

/** A short word for people: number, text, date… */
export const typeWord = (t: LType): string => {
  switch (t.t) {
    case 'int':
    case 'bigint':
    case 'float':
    case 'decimal':
      return 'number';
    case 'bool':
      return 'yes/no';
    case 'string':
      return 'text';
    case 'date':
    case 'timestamp':
      return 'date';
    case 'time':
      return 'time';
    case 'binary':
      return 'binary';
    case 'list':
      return 'list';
    case 'struct':
      return 'object';
    case 'null':
      return 'empty';
    default:
      return 'mixed';
  }
};

export const isNumeric = (t: LType) => t.t === 'int' || t.t === 'bigint' || t.t === 'float' || t.t === 'decimal';
export const isNested = (t: LType) => t.t === 'list' || t.t === 'struct' || t.t === 'mixed';

/** The type of one value. */
export const typeOfValue = (v: Value, depth = 0): LType => {
  if (v === null) return T.null;
  if (typeof v === 'boolean') return T.bool;
  if (typeof v === 'number') return Number.isInteger(v) && v >= I32[0] && v <= I32[1] && !Object.is(v, -0) ? T.int32 : T.float64;
  if (typeof v === 'bigint') return v >= I64[0] && v <= I64[1] ? T.int64 : v >= 0n && v <= U64 ? T.uint64 : T.bigint;
  if (typeof v === 'string') return T.string;
  if (v instanceof Decimal) return { t: 'decimal', precision: v.precision, scale: v.scale };
  if (v instanceof LocalDate) return T.date;
  if (v instanceof Timestamp) return { t: 'timestamp', unit: v.hasNanos() ? 'ns' : 'us', zone: v.zone };
  if (v instanceof TimeOfDay) return { t: 'time', unit: v.ns % 1000n ? 'ns' : 'us' };
  if (v instanceof Uint8Array) return T.binary;
  if (depth > MAX_DEPTH) return T.mixed;
  if (Array.isArray(v)) {
    let of: LType = T.null;
    for (const x of v) of = unify(of, typeOfValue(x, depth + 1));
    return { t: 'list', of };
  }
  return { t: 'struct', fields: entries(v).map(([name, x]) => ({ name, type: typeOfValue(x, depth + 1) })) };
};

const unitRank: Record<TimeUnit, number> = { s: 0, ms: 1, us: 2, ns: 3 };

/** The narrowest type that holds values of both types exactly. */
export const unify = (a: LType, b: LType): LType => {
  if (a.t === 'null') return b;
  if (b.t === 'null') return a;
  if (a.t === 'mixed' || b.t === 'mixed') return T.mixed;
  if (a.t === b.t) {
    switch (a.t) {
      case 'int': {
        const y = b as typeof a;
        if (a.signed === y.signed) return a.bits >= y.bits ? a : y;
        // signed with unsigned: a wider signed type when it fits
        const s = a.signed ? a : y;
        const u = a.signed ? y : a;
        if (u.bits < 64 && s.bits > u.bits) return s;
        if (u.bits < 32) return { t: 'int', bits: 32, signed: true };
        if (u.bits === 32) return T.int64;
        return T.bigint;
      }
      case 'float':
        return a.bits >= (b as typeof a).bits ? a : b;
      case 'decimal': {
        const y = b as typeof a;
        const scale = Math.max(a.scale, y.scale);
        const intDigits = Math.max(a.precision - a.scale, y.precision - y.scale);
        return { t: 'decimal', precision: intDigits + scale, scale };
      }
      case 'timestamp': {
        const y = b as typeof a;
        const unit = unitRank[a.unit] >= unitRank[y.unit] ? a.unit : y.unit;
        if ((a.zone === null) !== (y.zone === null)) return T.mixed;
        return { t: 'timestamp', unit, zone: a.zone === y.zone ? a.zone : 'mixed' };
      }
      case 'time':
        return unitRank[a.unit] >= unitRank[(b as typeof a).unit] ? a : b;
      case 'list':
        return { t: 'list', of: unify(a.of, (b as typeof a).of) };
      case 'struct': {
        const fields = a.fields.map((f) => ({ ...f }));
        for (const f of (b as typeof a).fields) {
          const i = fields.findIndex((x) => x.name === f.name);
          if (i < 0) fields.push({ ...f });
          else fields[i] = { name: f.name, type: unify(fields[i].type, f.type) };
        }
        return { t: 'struct', fields };
      }
      default:
        return a;
    }
  }
  const nums = new Set(['int', 'bigint', 'float', 'decimal']);
  if (nums.has(a.t) && nums.has(b.t)) {
    const has = (t: string) => a.t === t || b.t === t;
    const big = (x: LType) => x.t === 'bigint' || (x.t === 'int' && x.bits === 64);
    if (has('decimal')) {
      const d = (a.t === 'decimal' ? a : b) as Extract<LType, { t: 'decimal' }>;
      const o = a.t === 'decimal' ? b : a;
      if (o.t === 'float') return { ...d, precision: Math.max(d.precision, 17 + d.scale), scale: Math.max(d.scale, 0) };
      return { t: 'decimal', precision: Math.max(d.precision, 20 + d.scale), scale: d.scale };
    }
    if (has('float')) {
      // floats with integers beyond 2^53 need exact decimals
      const o = a.t === 'float' ? b : a;
      return big(o) ? { t: 'decimal', precision: 38, scale: 17 } : T.float64;
    }
    if (has('bigint')) return T.bigint;
  }
  if ((a.t === 'date' && b.t === 'timestamp') || (a.t === 'timestamp' && b.t === 'date')) return a.t === 'timestamp' ? a : b;
  return T.mixed;
};

/** The type of a column from its values. */
export const inferType = (values: Value[]): LType => {
  let t: LType = T.null;
  for (const v of values) {
    t = unify(t, typeOfValue(v));
    if (t.t === 'mixed') break;
  }
  return t;
};

/** Brings a value to a column type exactly: 7 → 7n in int64, 1.5 → Decimal in decimal columns. Values that cannot be converted exactly stay as they are. */
export const conform = (v: Value, t: LType, depth = 0): Value => {
  if (v === null) return v;
  switch (t.t) {
    case 'int':
      if (t.bits === 64) return typeof v === 'number' && Number.isInteger(v) ? BigInt(v) : v;
      return typeof v === 'bigint' && v >= -(2n ** 31n) && v < 2n ** 32n ? Number(v) : v;
    case 'bigint':
      return typeof v === 'number' && Number.isInteger(v) ? BigInt(v) : v;
    case 'float':
      return typeof v === 'bigint' && v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v instanceof Decimal && v.fitsFloat() ? v.toNumber() : v;
    case 'decimal':
      if (typeof v === 'number') return Number.isFinite(v) ? Decimal.fromNumber(v) : v;
      if (typeof v === 'bigint') return new Decimal(v, 0);
      return v;
    case 'timestamp':
      return v instanceof LocalDate ? new Timestamp(BigInt(v.days) * 86_400_000_000_000n, t.zone === null || t.zone === 'mixed' ? null : 'Z') : v;
    case 'list':
      return Array.isArray(v) && depth < MAX_DEPTH ? v.map((x) => conform(x, t.of, depth + 1)) : v;
    case 'struct': {
      if (!isStruct(v) || depth >= MAX_DEPTH) return v;
      const o = struct();
      for (const [k, x] of entries(v)) {
        const f = t.fields.find((ff) => ff.name === k);
        o[k] = f ? conform(x, f.type, depth + 1) : x;
      }
      return o;
    }
    default:
      return v;
  }
};

/* ---------- reading types from text ---------- */

export interface TextTypes {
  /** Spot numbers, yes/no, dates and times in text cells. */
  on: boolean;
  /** Also read "yes/no" and "y/n" as yes/no (off by default: they are often answers, not flags). */
  yesNo?: boolean;
  /** Decimal separator in the text: "." or ",". */
  decimal?: '.' | ',';
  /** Read dates and times. */
  dates?: boolean;
  /** Only dates and times (JSON, YAML: quoted numbers are meant to be text). */
  datesOnly?: boolean;
  /** Empty text is an empty cell (XML, where both look the same). */
  emptyIsNull?: boolean;
}

const INT = /^[+-]?(0|[1-9]\d*)$/;
const NUM = /^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/;
const TRUE = /^true$/i;
const FALSE = /^false$/i;
const YES = /^(yes|y)$/i;
const NO = /^(no|n)$/i;

type Guess = 'bool' | 'int' | 'num' | 'date' | 'ts' | 'time';

/** Reads one text cell as the given guess, or undefined if it is not one. */
const readAs = (s: string, g: Guess, o: TextTypes): Value | undefined => {
  switch (g) {
    case 'bool':
      if (TRUE.test(s)) return true;
      if (FALSE.test(s)) return false;
      if (o.yesNo && YES.test(s)) return true;
      if (o.yesNo && NO.test(s)) return false;
      return undefined;
    case 'int': {
      if (!INT.test(s)) return undefined;
      const n = Number(s);
      return Number.isSafeInteger(n) ? n : BigInt(s);
    }
    case 'num': {
      const t = o.decimal === ',' ? (/^[+-]?(\d+(,\d*)?|,\d+)([eE][+-]?\d+)?$/.test(s) ? s.replace(',', '.') : null) : s;
      if (t === null || !NUM.test(t)) return undefined;
      // "007" is a code, not a number
      if (/^[+-]?0\d/.test(t)) return undefined;
      const d = Decimal.parse(t);
      if (!d) return undefined;
      return d.fitsFloat() ? d.toNumber() : d;
    }
    case 'date':
      return parseDate(s) ?? undefined;
    case 'ts':
      return parseTimestamp(s) ?? undefined;
    case 'time':
      return parseTime(s) ?? undefined;
  }
};

/**
 * Types a column of text cells. A guess wins only if every non-empty cell fits it, so one odd
 * value keeps the column as text instead of changing data. Leading zeros keep text.
 */
export const typeTextColumn = (cells: (string | null)[], o: TextTypes): { type: LType; values: Value[] } => {
  const text = (): { type: LType; values: Value[] } => ({ type: cells.some((c) => c !== null) ? T.string : T.null, values: cells.slice() });
  if (!o.on) return text();
  const dateGuesses: Guess[] = o.dates === false ? [] : ['date', 'ts', 'time'];
  const guesses: Guess[] = o.datesOnly ? dateGuesses : ['bool', 'int', 'num', ...dateGuesses];
  if (!guesses.length) return text();
  let alive = new Set(guesses);
  let any = false;
  for (const c of cells) {
    if (c === null) continue;
    any = true;
    for (const g of [...alive]) if (readAs(c, g, o) === undefined) alive.delete(g);
    if (!alive.size) return text();
  }
  if (!any) return text();
  // int beats num; date beats ts when both fit (never both for the same text)
  const pick = guesses.find((g) => alive.has(g) && !(g === 'num' && alive.has('int')))!;
  alive = new Set([pick]);
  const values = cells.map((c) => (c === null ? null : (readAs(c, pick, o) as Value)));
  if (pick === 'int' && values.some((v) => typeof v === 'bigint')) {
    const t = inferType(values);
    return { type: t, values: values.map((v) => conform(v, t)) };
  }
  const t = inferType(values);
  return { type: t, values: values.map((v) => conform(v, t)) };
};

/** One cell typed for a column (for edits): the text read as the column's type, or null if it does not fit. */
export const parseForType = (s: string, t: LType): Value | undefined => {
  if (s === '') return null;
  switch (t.t) {
    case 'bool':
      return readAs(s.trim(), 'bool', { on: true, yesNo: true });
    case 'int':
    case 'bigint': {
      const v = readAs(s.trim(), 'int', { on: true });
      return v === undefined ? undefined : conform(v, t);
    }
    case 'float': {
      const n = Number(s.trim());
      return s.trim() && !Number.isNaN(n) ? n : undefined;
    }
    case 'decimal':
      return Decimal.parse(s.trim()) ?? undefined;
    case 'date':
      return parseDate(s.trim()) ?? undefined;
    case 'timestamp':
      return parseTimestamp(s.trim()) ?? parseDate(s.trim()) ?? undefined;
    case 'time':
      return parseTime(s.trim()) ?? undefined;
    case 'string':
    case 'null':
      return s;
    default:
      return undefined;
  }
};

/** Builds a struct from entries (null prototype). */
export const makeStruct = (pairs: [string, Value][]): Struct => {
  const o = struct();
  for (const [k, v] of pairs) o[k] = v;
  return o;
};
