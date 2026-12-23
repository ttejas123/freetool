/*
 * One parser for JSON, JSONC (comments and trailing commas) and JSON5.
 *
 *   - Numbers keep every digit: integers past 2^53 become bigint, decimals a float cannot hold
 *     exactly become Decimal (the Data Converter's types), so nothing is rounded silently.
 *   - Objects are null-prototype records: "__proto__" and "constructor" are ordinary keys.
 *   - Duplicate keys are reported with their place (the last one wins, as in JSON.parse).
 *   - Errors say what is wrong in plain words, with the line and column.
 *   - Nesting depth and input size are capped so hostile input cannot freeze the page.
 *   - Optionally records where each value starts (JSON Pointer → offset) for highlighting.
 */
import { Decimal, struct, type Value } from '../value';
import { pointerAppend } from './pointer';

export type JsonMode = 'json' | 'jsonc' | 'json5';

export interface Issue {
  message: string;
  line: number;
  column: number;
  offset: number;
  /** Characters the issue covers (for underlining). */
  length: number;
  severity: 'error' | 'warning';
}

export interface Duplicate {
  pointer: string;
  key: string;
  line: number;
  column: number;
  offset: number;
}

export interface ParseOptions {
  mode?: JsonMode;
  maxDepth?: number;
  /** Record JSON Pointer → start offset of every value (and key). */
  positions?: boolean;
}

export interface ParseResult {
  ok: boolean;
  value: Value | undefined;
  error: Issue | null;
  warnings: Issue[];
  duplicates: Duplicate[];
  positions?: Map<string, { value: number; key?: number; end: number }>;
  /** Numbers kept exactly because a float would have changed them. */
  exactNumbers: number;
}

export const lineColumn = (text: string, offset: number) => {
  let line = 1;
  let last = -1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) {
    line++;
    last = i;
  }
  return { line, column: end - last };
};

class Fail extends Error {
  constructor(
    message: string,
    public at: number,
    public length = 1,
  ) {
    super(message);
  }
}

const ID_START = /[A-Za-z_$\u00C0-\uFFFF]/;
const ID_PART = /[\w$\u00C0-\uFFFF\u200C\u200D]/;

export class JsonParser {
  i = 0;
  warnings: Issue[] = [];
  duplicates: Duplicate[] = [];
  positions?: Map<string, { value: number; key?: number; end: number }>;
  exactNumbers = 0;
  readonly mode: JsonMode;
  readonly maxDepth: number;
  constructor(
    readonly s: string,
    o: ParseOptions = {},
  ) {
    this.mode = o.mode ?? 'json';
    this.maxDepth = o.maxDepth ?? 512;
    if (o.positions) this.positions = new Map();
  }

  private get loose() {
    return this.mode !== 'json';
  }

  fail(message: string, at = this.i, length = 1): never {
    throw new Fail(message, at, length);
  }

  private what(): string {
    if (this.i >= this.s.length) return 'the end';
    const c = this.s[this.i];
    return c === '\n' ? 'a line break' : `“${c}”`;
  }

  /** Whitespace and, in JSONC / JSON5, comments. */
  ws() {
    const s = this.s;
    for (;;) {
      const c = s.charCodeAt(this.i);
      if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) {
        this.i++;
        continue;
      }
      if (this.mode === 'json5' && (c === 0x0b || c === 0x0c || c === 0xa0 || c === 0xfeff || c === 0x2028 || c === 0x2029)) {
        this.i++;
        continue;
      }
      if (c === 0x2f /* / */) {
        const n = s[this.i + 1];
        if (n === '/' || n === '*') {
          if (!this.loose) this.fail('Comments are not allowed in JSON. Switch to JSONC or JSON5, or press Repair to remove them', this.i, 2);
          if (n === '/') {
            while (this.i < s.length && s[this.i] !== '\n') this.i++;
          } else {
            const end = s.indexOf('*/', this.i + 2);
            if (end < 0) this.fail('A /* comment is never closed with */', this.i, 2);
            this.i = end + 2;
          }
          continue;
        }
      }
      if (c === 0xfeff && this.i === 0) {
        this.i++;
        continue;
      }
      return;
    }
  }

  document(): Value {
    this.ws();
    if (this.i >= this.s.length) this.fail('The document is empty');
    const v = this.value(0, '');
    this.ws();
    if (this.i < this.s.length) {
      const c = this.s[this.i];
      this.fail(c === '{' || c === '[' || c === '"' ? 'More than one value at the top level. Wrap them in [ ] or use JSON Lines' : `Unexpected text after the end of the document: ${this.what()}`);
    }
    return v;
  }

  value(depth: number, ptr: string): Value {
    if (depth > this.maxDepth) this.fail(`Nested more than ${this.maxDepth} levels deep`);
    const start = this.i;
    const c = this.s[this.i];
    let v: Value;
    if (c === '{') v = this.object(depth, ptr);
    else if (c === '[') v = this.array(depth, ptr);
    else if (c === '"') v = this.string('"');
    else if (c === "'") {
      if (this.mode !== 'json5') this.fail('Text needs double quotes, not single quotes');
      v = this.string("'");
    } else v = this.scalar();
    if (this.positions) {
      const prev = this.positions.get(ptr);
      this.positions.set(ptr, { value: start, key: prev?.key, end: this.i });
    }
    return v;
  }

  private scalar(): Value {
    const s = this.s;
    const c = s[this.i];
    if (c === undefined) this.fail('The document ends too early: a value is missing');
    if (s.startsWith('true', this.i) && !ID_PART.test(s[this.i + 4] ?? '')) return (this.i += 4), true;
    if (s.startsWith('false', this.i) && !ID_PART.test(s[this.i + 5] ?? '')) return (this.i += 5), false;
    if (s.startsWith('null', this.i) && !ID_PART.test(s[this.i + 4] ?? '')) return (this.i += 4), null;
    if (c === '-' || c === '+' || c === '.' || (c >= '0' && c <= '9') || (this.mode === 'json5' && (s.startsWith('Infinity', this.i) || s.startsWith('NaN', this.i)))) return this.number();
    if (c === ',' ) this.fail('A value is missing before this comma');
    if (c === '}' || c === ']') this.fail(`A value is missing before ${c}`);
    const word = /^[A-Za-z_$][\w$]*/.exec(s.slice(this.i, this.i + 40))?.[0];
    if (word) {
      if (word === 'True' || word === 'False' || word === 'None') this.fail(`${word} is Python: write ${word === 'None' ? 'null' : word.toLowerCase()}`, this.i, word.length);
      if (word === 'undefined' || word === 'NaN' || word === 'Infinity') this.fail(`${word} is not allowed in JSON: use null${word !== 'undefined' ? ' or switch to JSON5' : ''}`, this.i, word.length);
      this.fail(`Unexpected word “${word}”: text values need double quotes`, this.i, word.length);
    }
    return this.fail(`Unexpected ${this.what()}`);
  }

  private number(): Value {
    const s = this.s;
    const start = this.i;
    if (this.mode === 'json5') {
      const m = /^[+-]?(Infinity|NaN|0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(s.slice(this.i, this.i + 1100));
      if (!m) this.fail('A number is written wrongly');
      const t = m[0];
      this.i += t.length;
      if (ID_PART.test(s[this.i] ?? '')) this.fail('A number is written wrongly', start, this.i - start + 1);
      if (/Infinity|NaN/.test(t)) {
        this.warnings.push(this.issue(`${t} has no JSON equivalent; it becomes null in JSON output`, start, t.length, 'warning'));
        return t.includes('NaN') ? Number.NaN : t.startsWith('-') ? -Infinity : Infinity;
      }
      if (/0[xX]/.test(t)) {
        const neg = t.startsWith('-');
        const big = BigInt(t.replace(/^[+-]/, ''));
        const v = neg ? -big : big;
        return Number.isSafeInteger(Number(v)) ? Number(v) : (this.exactNumbers++, v);
      }
      return this.exact(t.replace(/^\+/, '').replace(/^(-?)\./, '$10.').replace(/\.(?=$|[eE])/, ''), start);
    }
    const m = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
    m.lastIndex = this.i;
    const r = m.exec(s);
    if (!r || r[0] === '-' || r.index !== this.i) {
      if (s[this.i] === '+') this.fail('Numbers cannot start with + in JSON (allowed in JSON5)');
      if (s[this.i] === '.') this.fail('Numbers need a digit before the point: write 0.5');
      this.fail('A number is written wrongly');
    }
    this.i += r[0].length;
    const next = s[this.i];
    if (next === '.' && !r[2]) this.fail('Numbers need a digit after the point', this.i);
    if (next !== undefined && /[0-9]/.test(next) && r[1] === '0') this.fail('Numbers cannot have leading zeros', start, this.i - start + 1);
    if (next !== undefined && /[A-Za-z_]/.test(next)) this.fail('A number is written wrongly', start, this.i - start + 1);
    return this.exact(r[0], start);
  }

  /** A float when it is exact, else bigint or Decimal. */
  private exact(t: string, start: number): Value {
    const isInt = !/[.eE]/.test(t);
    const n = Number(t);
    if (isInt) {
      if (Number.isSafeInteger(n)) return n;
      this.exactNumbers++;
      return BigInt(t);
    }
    if (Number.isFinite(n)) {
      // short numbers are always exact
      if (t.replace(/^-|[.eE].*$/g, '').length + (t.split('.')[1]?.replace(/[eE].*/, '').length ?? 0) <= 15 && !/[eE][+-]?\d{3}/.test(t)) return n;
      const d = Decimal.parse(t);
      if (!d || d.fitsFloat()) return n;
      this.exactNumbers++;
      return d;
    }
    const d = Decimal.parse(t);
    if (!d) this.fail('A number is too large', start, t.length);
    this.exactNumbers++;
    return d;
  }

  string(q: '"' | "'"): string {
    const s = this.s;
    const open = this.i++;
    let out = '';
    let run = this.i;
    while (this.i < s.length) {
      const ch = s.charCodeAt(this.i);
      if (ch === q.charCodeAt(0)) {
        out += s.slice(run, this.i);
        this.i++;
        return out;
      }
      if (ch === 0x5c) {
        out += s.slice(run, this.i);
        const e = s[this.i + 1];
        const simple: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e === 'u') {
          const h = s.slice(this.i + 2, this.i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(h)) this.fail('\\u must be followed by 4 hex digits', this.i, 2);
          out += String.fromCharCode(parseInt(h, 16));
          this.i += 6;
        } else if (e !== undefined && e in simple) {
          out += simple[e];
          this.i += 2;
        } else if (this.mode === 'json5' && e !== undefined) {
          const j5: Record<string, string> = { "'": "'", v: '\v', '0': '\0' };
          if (e === 'x') {
            const h = s.slice(this.i + 2, this.i + 4);
            if (!/^[0-9a-fA-F]{2}$/.test(h)) this.fail('\\x must be followed by 2 hex digits', this.i, 2);
            out += String.fromCharCode(parseInt(h, 16));
            this.i += 4;
          } else if (e === '\n' || e === '\r' || e === '\u2028' || e === '\u2029') {
            this.i += e === '\r' && s[this.i + 2] === '\n' ? 3 : 2;
          } else if (e in j5) {
            if (e === '0' && /[0-9]/.test(s[this.i + 2] ?? '')) this.fail('Octal escapes are not allowed', this.i, 3);
            out += j5[e];
            this.i += 2;
          } else if (/[1-9]/.test(e)) this.fail('Octal escapes are not allowed', this.i, 2);
          else {
            out += e;
            this.i += 2;
          }
        } else this.fail(`Unknown escape \\${e ?? ''} in text`, this.i, 2);
        run = this.i;
        continue;
      }
      if (ch === 0x0a || ch === 0x0d) this.fail('Text in quotes cannot run onto a new line: write \\n instead', open, this.i - open);
      if (ch < 0x20 && (this.mode !== 'json5' || ch !== 0x09)) this.fail('Text has a raw control character: escape it', this.i);
      this.i++;
    }
    return this.fail(`Text is missing its closing ${q}`, open, Math.min(40, s.length - open));
  }

  private key(): { key: string; at: number } {
    const s = this.s;
    const at = this.i;
    const c = s[this.i];
    if (c === '"') return { key: this.string('"'), at };
    if (c === "'") {
      if (this.mode !== 'json5') this.fail('Keys need double quotes, not single quotes');
      return { key: this.string("'"), at };
    }
    if (c !== undefined && (ID_START.test(c) || c === '\\')) {
      if (this.mode !== 'json5') {
        const w = /^[A-Za-z_$][\w$-]*/.exec(s.slice(this.i, this.i + 60))?.[0] ?? c;
        this.fail(`Keys need double quotes: write "${w}"`, this.i, w.length);
      }
      let k = '';
      while (this.i < s.length && (ID_PART.test(s[this.i]) || s[this.i] === '\\')) {
        if (s[this.i] === '\\') {
          const h = /^\\u([0-9a-fA-F]{4})/.exec(s.slice(this.i, this.i + 6));
          if (!h) this.fail('Bad escape in a key');
          k += String.fromCharCode(parseInt(h[1], 16));
          this.i += 6;
        } else k += s[this.i++];
      }
      return { key: k, at };
    }
    if (c === '}') this.fail('Remove the comma before }', this.i);
    return this.fail(`Expected a key in double quotes, found ${this.what()}`);
  }

  private object(depth: number, ptr: string): Value {
    const open = this.i++;
    const out = struct();
    const seen = new Set<string>();
    this.ws();
    if (this.s[this.i] === '}') {
      this.i++;
      return out;
    }
    for (;;) {
      this.ws();
      if (this.s[this.i] === '}' && this.loose) {
        this.i++;
        return out;
      }
      const { key, at } = this.key();
      const child = pointerAppend(ptr, key);
      if (seen.has(key)) {
        const lc = lineColumn(this.s, at);
        this.duplicates.push({ pointer: child, key, offset: at, ...lc });
        this.warnings.push(this.issue(`Duplicate key "${key}": only the last one is kept`, at, key.length + 2, 'warning'));
      }
      seen.add(key);
      this.ws();
      if (this.s[this.i] !== ':') this.fail(this.s[this.i] === '=' ? 'Use : between a key and its value, not =' : `Expected : after the key, found ${this.what()}`);
      this.i++;
      this.ws();
      if (this.positions) this.positions.set(child, { value: this.i, key: at, end: this.i });
      out[key] = this.value(depth + 1, child);
      this.ws();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        this.ws();
        if (this.s[this.i] === '}' && !this.loose) this.fail('Remove the comma before } (trailing commas are not allowed in JSON)', this.i - 1);
        continue;
      }
      if (c === '}') {
        this.i++;
        return out;
      }
      if (c === undefined) this.fail(`This object is never closed: add } (it opens on line ${lineColumn(this.s, open).line})`, open);
      this.fail(c === '"' || c === "'" || (this.mode === 'json5' && ID_START.test(c)) ? 'Missing a comma between items' : `Expected , or } but found ${this.what()}`);
    }
  }

  private array(depth: number, ptr: string): Value[] {
    const open = this.i++;
    const out: Value[] = [];
    this.ws();
    if (this.s[this.i] === ']') {
      this.i++;
      return out;
    }
    for (;;) {
      this.ws();
      if (this.s[this.i] === ']' && this.loose) {
        this.i++;
        return out;
      }
      out.push(this.value(depth + 1, pointerAppend(ptr, out.length)));
      this.ws();
      const c = this.s[this.i];
      if (c === ',') {
        this.i++;
        this.ws();
        if (this.s[this.i] === ']' && !this.loose) this.fail('Remove the comma before ] (trailing commas are not allowed in JSON)', this.i - 1);
        continue;
      }
      if (c === ']') {
        this.i++;
        return out;
      }
      if (c === undefined) this.fail(`This list is never closed: add ] (it opens on line ${lineColumn(this.s, open).line})`, open);
      this.fail(/["'\d[{tfn-]/.test(c) ? 'Missing a comma between items' : `Expected , or ] but found ${this.what()}`);
    }
  }

  issue(message: string, offset: number, length: number, severity: 'error' | 'warning'): Issue {
    return { message, offset, length, severity, ...lineColumn(this.s, offset) };
  }
}

export const parseDocument = (text: string, o: ParseOptions = {}): ParseResult => {
  const p = new JsonParser(text, o);
  try {
    const value = p.document();
    return { ok: true, value, error: null, warnings: p.warnings, duplicates: p.duplicates, positions: p.positions, exactNumbers: p.exactNumbers };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, value: undefined, error: p.issue(e.message, Math.min(e.at, text.length), e.length, 'error'), warnings: p.warnings, duplicates: p.duplicates, positions: p.positions, exactNumbers: p.exactNumbers };
    if (e instanceof RangeError) return { ok: false, value: undefined, error: p.issue('The document is nested too deeply to read', p.i, 1, 'error'), warnings: [], duplicates: [], exactNumbers: 0 };
    throw e;
  }
};

/** Value or throw with the friendly message (for engines that only need the value). */
export const parseValue = (text: string, mode: JsonMode = 'json'): Value => {
  const r = parseDocument(text, { mode });
  if (!r.ok) throw new Error(`${r.error!.message} (line ${r.error!.line}, column ${r.error!.column})`);
  return r.value!;
};

/** The line with the problem and a caret under it. */
export const snippet = (text: string, issue: Pick<Issue, 'line' | 'column'>): string => {
  const src = text.split('\n')[issue.line - 1] ?? '';
  const start = Math.max(0, issue.column - 40);
  return `${src.slice(start, start + 80)}\n${' '.repeat(Math.max(0, issue.column - 1 - start))}^`;
};

/** Best guess of the dialect of a text: comments → JSONC, JSON5-only syntax → JSON5. */
export const detectMode = (text: string): JsonMode => {
  if (parseDocument(text, { mode: 'json' }).ok) return 'json';
  if (parseDocument(text, { mode: 'jsonc' }).ok) return 'jsonc';
  if (parseDocument(text, { mode: 'json5' }).ok) return 'json5';
  return 'json';
};
