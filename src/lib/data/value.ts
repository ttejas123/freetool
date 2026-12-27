/*
 * Typed cell values. A cell is never forced into a JavaScript string or float:
 *   null · boolean · number (int ≤ 32 bits, floats) · bigint (64-bit and larger integers)
 *   Decimal (exact digits) · LocalDate · Timestamp (with or without a zone) · TimeOfDay
 *   string · Uint8Array (binary) · Value[] (lists) · Struct (null-prototype objects)
 * Structs have no prototype, so keys such as "__proto__" are ordinary data.
 */

export type Struct = { [key: string]: Value };
export type Value = null | boolean | number | bigint | string | Uint8Array | Decimal | LocalDate | Timestamp | TimeOfDay | Value[] | Struct;

/* ---------- decimal ---------- */

const pow10 = (n: number) => 10n ** BigInt(n);

export class Decimal {
  constructor(
    /** The digits without the point: 12.50 is 1250n with scale 2. */
    readonly unscaled: bigint,
    /** Digits after the point. */
    readonly scale: number,
  ) {}

  static parse(text: string): Decimal | null {
    const m = /^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text.trim());
    if (!m || (!m[2] && !m[3])) return null;
    let int = m[2] || '';
    let frac = m[3] || '';
    let exp = m[4] ? Number(m[4]) : 0;
    if (!Number.isSafeInteger(exp) || Math.abs(exp) > 400) return null;
    // move the point for an exponent
    if (exp > 0) {
      const take = frac.slice(0, exp).padEnd(exp, '0');
      int += take;
      frac = frac.slice(exp);
      exp = 0;
    } else if (exp < 0) {
      const n = -exp;
      const pad = int.padStart(n, '0');
      frac = pad.slice(pad.length - n) + frac;
      int = pad.slice(0, pad.length - n);
    }
    const digits = BigInt((int || '0') + frac || '0');
    return new Decimal(m[1] === '-' ? -digits : digits, frac.length);
  }

  /** The shortest decimal that reads back as this float. Not for NaN or Infinity. */
  static fromNumber(n: number): Decimal {
    return Decimal.parse(String(n))!;
  }

  /** Digits in total (precision) and after the point (scale). */
  get precision(): number {
    const a = this.unscaled < 0n ? -this.unscaled : this.unscaled;
    return Math.max(a.toString().length, this.scale);
  }

  /** The same value with at least `scale` digits after the point. */
  rescale(scale: number): Decimal {
    if (scale === this.scale) return this;
    if (scale > this.scale) return new Decimal(this.unscaled * pow10(scale - this.scale), scale);
    // only when no digits are lost
    const f = pow10(this.scale - scale);
    if (this.unscaled % f !== 0n) return this;
    return new Decimal(this.unscaled / f, scale);
  }

  toString(): string {
    const neg = this.unscaled < 0n;
    let s = (neg ? -this.unscaled : this.unscaled).toString();
    if (this.scale > 0) {
      s = s.padStart(this.scale + 1, '0');
      s = `${s.slice(0, s.length - this.scale)}.${s.slice(s.length - this.scale)}`;
    }
    return neg ? `-${s}` : s;
  }

  /** The value without trailing zeros, for comparing 1.50 with 1.5. */
  canonical(): string {
    let { unscaled, scale } = this;
    while (scale > 0 && unscaled % 10n === 0n) {
      unscaled /= 10n;
      scale--;
    }
    return new Decimal(unscaled, scale).toString();
  }

  /** Exact as a float? (15 significant digits or fewer, and reads back the same.) */
  fitsFloat(): boolean {
    const n = Number(this.toString());
    return Number.isFinite(n) && Decimal.fromNumber(n).canonical() === this.canonical();
  }

  toNumber(): number {
    return Number(this.toString());
  }
}

/* ---------- calendar ---------- */

/** Days since 1970-01-01 in the proleptic Gregorian calendar (any year). */
export const daysFromCivil = (y: number, m: number, d: number): number => {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
};

export const civilFromDays = (days: number): [number, number, number] => {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [y + (m <= 2 ? 1 : 0), m, d];
};

const monthDays = (y: number, m: number) => (m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]);
export const validDate = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= monthDays(y, m);

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const yearText = (y: number) => (y >= 0 && y <= 9999 ? pad(y, 4) : (y < 0 ? '-' : '+') + pad(Math.abs(y), 6));

export class LocalDate {
  constructor(readonly days: number) {}
  static of(y: number, m: number, d: number) {
    return new LocalDate(daysFromCivil(y, m, d));
  }
  parts() {
    return civilFromDays(this.days);
  }
  toString() {
    const [y, m, d] = this.parts();
    return `${yearText(y)}-${pad(m)}-${pad(d)}`;
  }
}

const NS_DAY = 86_400_000_000_000n;
const fracText = (ns: bigint) => {
  if (ns === 0n) return '';
  return `.${ns.toString().padStart(9, '0').replace(/0+$/, '')}`;
};
const clock = (nsOfDay: bigint) => {
  const s = Number(nsOfDay / 1_000_000_000n);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}${fracText(nsOfDay % 1_000_000_000n)}`;
};
/** Floor division for bigint. */
const fdiv = (a: bigint, b: bigint) => (a >= 0n ? a / b : -((-a + b - 1n) / b));

/** "+05:30" → minutes. */
export const offsetMinutes = (zone: string): number | null => {
  if (zone === 'Z' || zone === 'UTC' || zone === '+00:00') return 0;
  const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone);
  if (!m) return null;
  const v = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === '-' ? -v : v;
};
export const offsetText = (min: number) => (min === 0 ? 'Z' : `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`);

/** Offset of an IANA zone at an instant, in minutes (null if the zone is unknown). */
export const zoneOffset = (zone: string, epochMs: number): number | null => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' }).formatToParts(new Date(epochMs));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    let y = get('year');
    if (parts.find((p) => p.type === 'era')?.value === 'BC') y = 1 - y;
    const local = daysFromCivil(y, get('month'), get('day')) * 86400000 + get('hour') * 3600000 + get('minute') * 60000 + get('second') * 1000;
    return Math.round((local - Math.floor(epochMs / 1000) * 1000) / 60000);
  } catch {
    return null;
  }
};

export class Timestamp {
  constructor(
    /** Nanoseconds since 1970-01-01T00:00:00. For a zoned value this is the instant (UTC); without a zone it is the wall-clock time. */
    readonly ns: bigint,
    /** null: no zone (wall-clock). "Z", "+05:30" or an IANA name such as "Europe/Paris". */
    readonly zone: string | null,
  ) {}

  /** Wall-clock nanoseconds in the value's own zone, and the offset used. */
  wall(): { ns: bigint; offset: number | null } {
    if (this.zone === null) return { ns: this.ns, offset: null };
    let off = offsetMinutes(this.zone);
    if (off === null) off = zoneOffset(this.zone, Number(fdiv(this.ns, 1_000_000n))) ?? 0;
    return { ns: this.ns + BigInt(off) * 60_000_000_000n, offset: off };
  }

  /** ISO 8601, with the offset when the value has a zone. */
  toString(): string {
    const { ns, offset } = this.wall();
    const day = fdiv(ns, NS_DAY);
    const [y, m, d] = civilFromDays(Number(day));
    return `${yearText(y)}-${pad(m)}-${pad(d)}T${clock(ns - day * NS_DAY)}${offset === null ? '' : offsetText(offset)}`;
  }

  /** The instant in milliseconds (wall-clock time read as UTC when there is no zone). */
  epochMs(): number {
    return Number(fdiv(this.ns, 1_000_000n));
  }

  /** Units smaller than the given one are present (for picking a storage unit). */
  hasNanos(): boolean {
    return this.ns % 1000n !== 0n;
  }
}

export class TimeOfDay {
  constructor(readonly ns: bigint) {}
  toString() {
    return clock(this.ns);
  }
}

/* ---------- parsing text ---------- */

const ISO_DATE = /^([+-]?\d{4,6})-(\d{2})-(\d{2})$/;
const ISO_TS = /^([+-]?\d{4,6})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const ISO_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?$/;

export const parseDate = (s: string): LocalDate | null => {
  const m = ISO_DATE.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return validDate(y, mo, d) ? LocalDate.of(y, mo, d) : null;
};

export const parseTimestamp = (s: string): Timestamp | null => {
  const m = ISO_TS.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  if (!validDate(y, mo, d) || h > 23 || mi > 59 || se > 59) return null;
  const frac = BigInt((m[7] ?? '').padEnd(9, '0') || '0');
  let ns = BigInt(daysFromCivil(y, mo, d)) * NS_DAY + BigInt(h * 3600 + mi * 60 + se) * 1_000_000_000n + frac;
  let zone: string | null = null;
  if (m[8]) {
    const z = m[8].toUpperCase();
    const off = offsetMinutes(z.length === 3 ? `${z}:00` : z);
    if (off === null || Math.abs(off) > 18 * 60) return null;
    zone = off === 0 ? 'Z' : offsetText(off);
    ns -= BigInt(off) * 60_000_000_000n;
  }
  return new Timestamp(ns, zone);
};

export const parseTime = (s: string): TimeOfDay | null => {
  const m = ISO_TIME.exec(s);
  if (!m) return null;
  const [h, mi, se] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || mi > 59 || se > 59) return null;
  return new TimeOfDay(BigInt(h * 3600 + mi * 60 + se) * 1_000_000_000n + BigInt((m[4] ?? '').padEnd(9, '0') || '0'));
};

/* ---------- helpers ---------- */

export const isStruct = (v: unknown): v is Struct =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array) && !(v instanceof Decimal) && !(v instanceof LocalDate) && !(v instanceof Timestamp) && !(v instanceof TimeOfDay);

export const struct = (): Struct => Object.create(null) as Struct;

/** Own keys of a struct, also for keys like "__proto__". */
export const entries = (s: Struct): [string, Value][] => Object.keys(s).map((k) => [k, s[k]]);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export const toBase64 = (b: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
};
export const fromBase64 = (s: string): Uint8Array | null => {
  const t = s.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t) || t.length % 4) return null;
  const bytes = new Uint8Array((t.length / 4) * 3 - (t.endsWith('==') ? 2 : t.endsWith('=') ? 1 : 0));
  let j = 0;
  for (let i = 0; i < t.length; i += 4) {
    const n = (B64.indexOf(t[i]) << 18) | (B64.indexOf(t[i + 1]) << 12) | ((B64.indexOf(t[i + 2]) & 63) << 6) | (B64.indexOf(t[i + 3]) & 63);
    if (j < bytes.length) bytes[j++] = (n >> 16) & 255;
    if (j < bytes.length) bytes[j++] = (n >> 8) & 255;
    if (j < bytes.length) bytes[j++] = n & 255;
  }
  return bytes;
};
const hex = (b: Uint8Array, max = 24) => Array.from(b.subarray(0, max), (x) => x.toString(16).padStart(2, '0')).join('') + (b.length > max ? '…' : '');

/** JSON text for any value: big integers and decimals keep every digit; dates become ISO text; binary becomes base64. */
export const jsonText = (v: Value, indent = 0, bigAsText = false, depth = 0): string => {
  const nl = indent ? '\n' + ' '.repeat(indent * (depth + 1)) : '';
  const end = indent ? '\n' + ' '.repeat(indent * depth) : '';
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'bigint') return bigAsText && (v > 9007199254740991n || v < -9007199254740991n) ? `"${v}"` : String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (v instanceof Decimal) return bigAsText && !v.fitsFloat() ? `"${v}"` : v.toString();
  if (v instanceof Uint8Array) return `"${toBase64(v)}"`;
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return `"${v.toString()}"`;
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return `[${nl}${v.map((x) => jsonText(x, indent, bigAsText, depth + 1)).join(`,${nl || ''}`)}${end}]`;
  }
  const e = entries(v);
  if (!e.length) return '{}';
  const sep = indent ? ': ' : ':';
  return `{${nl}${e.map(([k, x]) => `${JSON.stringify(k)}${sep}${jsonText(x, indent, bigAsText, depth + 1)}`).join(`,${nl || ''}`)}${end}}`;
};

/** Text shown in a cell. */
export const show = (v: Value): string => {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (v instanceof Uint8Array) return `0x${hex(v)}`;
  if (v instanceof Decimal || v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return v.toString();
  return jsonText(v);
};

/** Plain text of a value for text formats (CSV, Markdown, HTML…). Binary is base64. */
export const plainText = (v: Value): string => (v instanceof Uint8Array ? toBase64(v) : show(v));

/** A key that is equal for equal values (dedupe, distinct). 1.50 and 1.5 are equal; 1 and "1" are not. */
export const keyOf = (v: Value): string => {
  if (v === null) return 'n';
  if (typeof v === 'string') return `s${v}`;
  if (typeof v === 'boolean') return v ? 'bt' : 'bf';
  if (typeof v === 'number') return Number.isInteger(v) ? `i${v}` : `f${v}`;
  if (typeof v === 'bigint') return `i${v}`;
  if (v instanceof Decimal) {
    const c = v.canonical();
    return /\./.test(c) ? `f${c}` : `i${c}`;
  }
  if (v instanceof LocalDate) return `d${v.days}`;
  if (v instanceof Timestamp) return `t${v.zone === null ? 'w' : 'z'}${v.ns}`;
  if (v instanceof TimeOfDay) return `h${v.ns}`;
  if (v instanceof Uint8Array) return `x${hex(v, Infinity)}`;
  if (Array.isArray(v)) return `[${v.map(keyOf).join(',')}]`;
  return `{${entries(v)
    .map(([k, x]) => `${JSON.stringify(k)}:${keyOf(x)}`)
    .join(',')}}`;
};

const collator = typeof Intl !== 'undefined' ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }) : null;
const rank = (v: Value): number => {
  if (typeof v === 'boolean') return 0;
  if (typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal) return 1;
  if (v instanceof LocalDate || v instanceof Timestamp) return 2;
  if (v instanceof TimeOfDay) return 3;
  if (typeof v === 'string') return 4;
  if (v instanceof Uint8Array) return 5;
  return 6;
};
const asDecimal = (v: number | bigint | Decimal): Decimal | null => (v instanceof Decimal ? v : typeof v === 'bigint' ? new Decimal(v, 0) : Number.isFinite(v) ? Decimal.fromNumber(v) : null);
const numCmp = (a: number | bigint | Decimal, b: number | bigint | Decimal): number => {
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  const x = asDecimal(a);
  const y = asDecimal(b);
  if (!x || !y) return Number(a) < Number(b) ? -1 : Number(a) > Number(b) ? 1 : 0;
  const s = Math.max(x.scale, y.scale);
  const p = x.unscaled * pow10(s - x.scale);
  const q = y.unscaled * pow10(s - y.scale);
  return p < q ? -1 : p > q ? 1 : 0;
};
const dateNs = (v: LocalDate | Timestamp) => (v instanceof LocalDate ? BigInt(v.days) * NS_DAY : v.ns);

/** Sorting order: empty cells last; numbers by value across int, bigint and decimal; text in natural order. */
export const compare = (a: Value, b: Value): number => {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return Number(a) - Number(b);
  if (ra === 1) return numCmp(a as number, b as number);
  if (ra === 2) {
    const x = dateNs(a as LocalDate);
    const y = dateNs(b as LocalDate);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  if (ra === 3) return (a as TimeOfDay).ns < (b as TimeOfDay).ns ? -1 : (a as TimeOfDay).ns > (b as TimeOfDay).ns ? 1 : 0;
  if (ra === 4) return collator ? collator.compare(a as string, b as string) : (a as string) < (b as string) ? -1 : 1;
  const x = keyOf(a);
  const y = keyOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
};
