/*
 * A JSON reader that keeps every number exact: integers beyond 2^53 become bigint, decimals with
 * more digits than a float holds become Decimal. Objects have no prototype, so "__proto__" is a
 * plain key. Errors give the line and column. Nesting is limited.
 */
import { DataError } from './limits';
import { Decimal, struct, type Value } from './value';

const WS = new Set([0x20, 0x09, 0x0a, 0x0d]);

export interface JsonOptions {
  depth?: number;
}

class Slow extends Error {}

/** Native objects → null-prototype structs; stops if a number lost digits or nesting is too deep. */
const adopt = (v: unknown, depth: number, max: number): Value => {
  if (depth > max) throw new Slow();
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Slow();
    return v;
  }
  if (Array.isArray(v)) {
    const out = new Array<Value>(v.length);
    for (let i = 0; i < v.length; i++) out[i] = adopt(v[i], depth + 1, max);
    return out;
  }
  const o = struct();
  for (const k of Object.keys(v as object)) o[k] = adopt((v as Record<string, unknown>)[k], depth + 1, max);
  return o;
};

export const parseJson = (text: string, o: JsonOptions = {}): Value => {
  const max = o.depth ?? 64;
  // fast path: no number with 16+ digits (point allowed between) and no 3-digit exponent means no number can lose precision in a float
  if (!/\d(?:\.?\d){15}|\d[eE][+-]?\d{3}/.test(text)) {
    try {
      return adopt(JSON.parse(text), 0, max);
    } catch {
      // fall through: the exact reader gives the line and column of the mistake
    }
  }
  const p = new Parser(text, max);
  p.ws();
  const v = p.value(0);
  p.ws();
  if (p.i < text.length) p.fail('Unexpected text after the end of the JSON');
  return v;
};

/** Reads one value starting at `i`; returns it and where it ended (for JSON Lines and concatenated JSON). */
export const parseJsonAt = (text: string, i: number, depth = 64): { value: Value; end: number } => {
  const p = new Parser(text, depth);
  p.i = i;
  p.ws();
  const value = p.value(0);
  return { value, end: p.i };
};

class Parser {
  i = 0;
  constructor(
    private s: string,
    private maxDepth: number,
  ) {}

  fail(msg: string, at = this.i): never {
    let line = 1;
    let col = 1;
    for (let k = 0; k < at && k < this.s.length; k++) {
      if (this.s.charCodeAt(k) === 10) {
        line++;
        col = 1;
      } else col++;
    }
    throw new DataError(msg, line, col);
  }

  ws() {
    while (this.i < this.s.length && WS.has(this.s.charCodeAt(this.i))) this.i++;
  }

  value(depth: number): Value {
    if (depth > this.maxDepth) this.fail(`Nested more than ${this.maxDepth} levels deep`);
    const c = this.s[this.i];
    switch (c) {
      case '{':
        return this.object(depth);
      case '[':
        return this.array(depth);
      case '"':
        return this.string();
      case 't':
        return this.word('true', true);
      case 'f':
        return this.word('false', false);
      case 'n':
        return this.word('null', null);
      case undefined:
        return this.fail('The JSON ends too early');
      default:
        if (c === '-' || (c >= '0' && c <= '9')) return this.number();
        return this.fail(`Unexpected character ${JSON.stringify(c)}`);
    }
  }

  word<T extends Value>(w: string, v: T): T {
    if (this.s.startsWith(w, this.i)) {
      this.i += w.length;
      return v;
    }
    return this.fail(`Unexpected text: expected ${w}`);
  }

  number(): Value {
    const start = this.i;
    const m = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
    m.lastIndex = this.i;
    const r = m.exec(this.s);
    if (!r || r[0] === '-') this.fail('A number is written wrongly');
    this.i = start + r![0].length;
    const t = r![0];
    if (!r![2] && !r![3]) {
      const n = Number(t);
      return Number.isSafeInteger(n) ? n : BigInt(t);
    }
    const n = Number(t);
    if (Number.isFinite(n)) {
      // exact as a float?
      const d = Decimal.parse(t)!;
      if (d.fitsFloat()) return n;
      return d;
    }
    // too large for a float: keep the digits
    return Decimal.parse(t) ?? this.fail('A number is too large');
  }

  string(): string {
    const start = ++this.i;
    let out = '';
    let run = start;
    while (this.i < this.s.length) {
      const ch = this.s.charCodeAt(this.i);
      if (ch === 0x22) {
        out += this.s.slice(run, this.i);
        this.i++;
        return out;
      }
      if (ch === 0x5c) {
        out += this.s.slice(run, this.i);
        const e = this.s[this.i + 1];
        const map: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e === 'u') {
          const h = this.s.slice(this.i + 2, this.i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(h)) this.fail('Bad \\u escape in a string');
          out += String.fromCharCode(parseInt(h, 16));
          this.i += 6;
        } else if (e !== undefined && e in map) {
          out += map[e];
          this.i += 2;
        } else this.fail('Bad escape in a string');
        run = this.i;
        continue;
      }
      if (ch < 0x20) this.fail('A string has a raw line break or control character (it must be escaped)');
      this.i++;
    }
    return this.fail('A string is not closed', start - 1);
  }

  array(depth: number): Value[] {
    this.i++;
    const out: Value[] = [];
    this.ws();
    if (this.s[this.i] === ']') {
      this.i++;
      return out;
    }
    for (;;) {
      this.ws();
      out.push(this.value(depth + 1));
      this.ws();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        continue;
      }
      if (c === ']') {
        this.i++;
        return out;
      }
      this.fail(c === undefined ? 'A list is not closed' : 'Expected , or ] in a list');
    }
  }

  object(depth: number): Value {
    this.i++;
    const out = struct();
    this.ws();
    if (this.s[this.i] === '}') {
      this.i++;
      return out;
    }
    for (;;) {
      this.ws();
      if (this.s[this.i] !== '"') this.fail('Expected a "quoted" name');
      const k = this.string();
      this.ws();
      if (this.s[this.i] !== ':') this.fail('Expected : after a name');
      this.i++;
      this.ws();
      out[k] = this.value(depth + 1);
      this.ws();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        continue;
      }
      if (c === '}') {
        this.i++;
        return out;
      }
      this.fail(c === undefined ? 'An object is not closed' : 'Expected , or } in an object');
    }
  }
}

/** Follows a record path such as "data.items", "$.data.items" or "results[0].rows". */
export const atPath = (v: Value, path: string): Value | undefined => {
  const parts = path
    .trim()
    .replace(/^\$\.?/, '')
    .split(/\.|\[(\d+)\]/)
    .filter((p) => p !== undefined && p !== '');
  let cur: Value | undefined = v;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) cur = /^\d+$/.test(p) ? cur[Number(p)] : undefined;
    else if (typeof cur === 'object' && !(cur instanceof Uint8Array) && Object.prototype.hasOwnProperty.call(cur, p)) cur = (cur as Record<string, Value>)[p];
    else return undefined;
  }
  return cur;
};
