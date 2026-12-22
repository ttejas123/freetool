/*
 * A small expression language for calculated columns, filters and conditions.
 *
 *   [Order total] * 1.2          if([qty] > 10, "bulk", "single")
 *   upper(trim([name]))          case when [age] < 18 then "minor" else "adult" end
 *   [city] in ("Pune", "Oslo")   [email] is not null and contains([email], "@")
 *
 * Tokenizer → Pratt parser → checked tree → interpreter. There is no eval, no new Function,
 * no property access and no prototype lookup: function names are looked up with Object.hasOwn
 * in a null-prototype table, and column names are resolved against the dataset before running.
 * Arithmetic is exact for integers and decimals; empty values (null) pass through like SQL.
 */
import type { Column, Dataset } from './dataset';
import { civilFromDays, Decimal, LocalDate, TimeOfDay, Timestamp, compare, daysFromCivil, keyOf, parseDate, parseTimestamp, show, validDate, type Value } from './value';

export class ExprError extends Error {
  constructor(
    message: string,
    /** Character position in the expression (0-based). */
    public at?: number,
  ) {
    super(at === undefined ? message : `${message} (at character ${at + 1})`);
  }
}

const MAX_LENGTH = 10_000;
const MAX_DEPTH = 120;

/* ---------------- tokens ---------------- */

type Tok =
  | { t: 'num'; v: string; at: number }
  | { t: 'str'; v: string; at: number }
  | { t: 'col'; v: string; at: number }
  | { t: 'id'; v: string; at: number }
  | { t: 'op'; v: string; at: number }
  | { t: 'end'; at: number };

const OPS = ['<=', '>=', '<>', '!=', '==', '+', '-', '*', '/', '%', '&', '=', '<', '>', '(', ')', ','];

const tokenize = (src: string): Tok[] => {
  if (src.length > MAX_LENGTH) throw new ExprError(`The expression is longer than ${MAX_LENGTH.toLocaleString()} characters.`);
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const at = i;
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: m[0], at });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      // a quote inside is written twice: "say ""hi"""
      let s = '';
      i++;
      for (;;) {
        if (i >= src.length) throw new ExprError('A text in quotes is not closed.', at);
        if (src[i] === c) {
          if (src[i + 1] === c) {
            s += c;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        s += src[i++];
      }
      out.push({ t: 'str', v: s, at });
      continue;
    }
    if (c === '[') {
      // a ] inside a column name is written twice: [a]]b]
      let s = '';
      i++;
      for (;;) {
        if (i >= src.length) throw new ExprError('A column name in [ ] is not closed.', at);
        if (src[i] === ']') {
          if (src[i + 1] === ']') {
            s += ']';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        s += src[i++];
      }
      out.push({ t: 'col', v: s, at });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0], at });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`“${c}” is not allowed here.`, at);
    out.push({ t: 'op', v: op, at });
    i += op.length;
  }
  out.push({ t: 'end', at: src.length });
  return out;
};

/* ---------------- tree ---------------- */

export type Node =
  | { k: 'lit'; v: Value; at: number }
  | { k: 'col'; name: string; at: number }
  | { k: 'un'; op: '-' | 'not'; a: Node; at: number }
  | { k: 'bin'; op: string; a: Node; b: Node; at: number }
  | { k: 'call'; fn: string; args: Node[]; at: number }
  | { k: 'case'; whens: [Node, Node][]; else: Node | null; at: number }
  | { k: 'in'; a: Node; list: Node[]; not: boolean; at: number }
  | { k: 'isnull'; a: Node; not: boolean; at: number };

const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'is', 'null', 'true', 'false', 'case', 'when', 'then', 'else', 'end']);
const kw = (t: Tok, w: string) => t.t === 'id' && t.v.toLowerCase() === w;

const BP: Record<string, number> = { or: 1, and: 2, '=': 4, '==': 4, '!=': 4, '<>': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, in: 4, is: 4, '&': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };

export const parse = (src: string): Node => {
  const toks = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (v: string, what = `“${v}”`) => {
    const t = next();
    if (!(t.t === 'op' && t.v === v) && !kw(t, v)) throw new ExprError(`Expected ${what}.`, t.at);
    return t;
  };

  const infixOf = (t: Tok): string | null => {
    if (t.t === 'op' && Object.hasOwn(BP, t.v)) return t.v;
    if (t.t === 'id') {
      const w = t.v.toLowerCase();
      if (w === 'and' || w === 'or' || w === 'in' || w === 'is') return w;
      // "not in"
      if (w === 'not' && kw(toks[p + 1], 'in')) return 'in';
    }
    return null;
  };

  const expr = (min: number): Node => {
    if (++depth > MAX_DEPTH) throw new ExprError('The expression is nested too deeply.');
    let left = prefix();
    for (;;) {
      const t = peek();
      const op = infixOf(t);
      if (!op || BP[op] <= min) break;
      if (op === 'is') {
        next();
        const not = kw(peek(), 'not');
        if (not) next();
        expect('null', '“null” after “is”');
        left = { k: 'isnull', a: left, not, at: t.at };
        continue;
      }
      if (op === 'in') {
        const not = kw(t, 'not');
        if (not) next();
        next();
        expect('(', '“(” after “in”');
        const list: Node[] = [];
        if (!(peek().t === 'op' && (peek() as { v: string }).v === ')')) {
          do list.push(expr(0));
          while (peek().t === 'op' && (peek() as { v: string }).v === ',' && next());
        }
        expect(')');
        left = { k: 'in', a: left, list, not, at: t.at };
        continue;
      }
      next();
      const right = expr(BP[op]);
      left = { k: 'bin', op: op === '==' ? '=' : op === '<>' ? '!=' : op, a: left, b: right, at: t.at };
    }
    depth--;
    return left;
  };

  const prefix = (): Node => {
    const t = next();
    switch (t.t) {
      case 'num': {
        const d = Decimal.parse(t.v)!;
        // whole numbers are integers; others keep their written digits as decimals
        if (d.scale === 0 && !/[eE]/.test(t.v)) return { k: 'lit', v: Number.isSafeInteger(Number(d.unscaled)) ? Number(d.unscaled) : d.unscaled, at: t.at };
        return { k: 'lit', v: /[eE]/.test(t.v) ? Number(t.v) : d, at: t.at };
      }
      case 'str':
        return { k: 'lit', v: t.v, at: t.at };
      case 'col':
        return { k: 'col', name: t.v, at: t.at };
      case 'op':
        if (t.v === '(') {
          const e = expr(0);
          expect(')');
          return e;
        }
        if (t.v === '-') return { k: 'un', op: '-', a: expr(7.5), at: t.at };
        if (t.v === '+') return expr(7.5);
        throw new ExprError(`“${t.v}” cannot start an expression.`, t.at);
      case 'id': {
        const w = t.v.toLowerCase();
        if (w === 'null') return { k: 'lit', v: null, at: t.at };
        if (w === 'true' || w === 'false') return { k: 'lit', v: w === 'true', at: t.at };
        if (w === 'not') return { k: 'un', op: 'not', a: expr(3), at: t.at };
        if (w === 'case') {
          const whens: [Node, Node][] = [];
          while (kw(peek(), 'when')) {
            next();
            const c = expr(0);
            expect('then');
            whens.push([c, expr(0)]);
          }
          if (!whens.length) throw new ExprError('“case” needs at least one “when … then …”.', t.at);
          let els: Node | null = null;
          if (kw(peek(), 'else')) {
            next();
            els = expr(0);
          }
          expect('end', '“end” to close “case”');
          return { k: 'case', whens, else: els, at: t.at };
        }
        if (peek().t === 'op' && (peek() as { v: string }).v === '(') {
          next();
          const args: Node[] = [];
          if (!(peek().t === 'op' && (peek() as { v: string }).v === ')')) {
            do args.push(expr(0));
            while (peek().t === 'op' && (peek() as { v: string }).v === ',' && next());
          }
          expect(')', '“)” to close the function');
          return { k: 'call', fn: w, args, at: t.at };
        }
        if (KEYWORDS.has(w)) throw new ExprError(`“${t.v}” cannot be used here.`, t.at);
        // a bare word is a column name
        return { k: 'col', name: t.v, at: t.at };
      }
      case 'end':
        throw new ExprError('The expression ends too early.', t.at);
    }
  };

  const root = expr(0);
  const t = peek();
  if (t.t !== 'end') throw new ExprError(t.t === 'op' && t.v === ')' ? 'There is a “)” without a matching “(”.' : 'Something is missing between two parts, such as an operator or a comma.', t.at);
  return root;
};

/* ---------------- numbers ---------------- */

export type Num = number | bigint | Decimal;
export const isNum = (v: Value): v is Num => typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal;
const pow10 = (n: number) => 10n ** BigInt(n);
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
/** Integers that fit a JS number become numbers; others stay bigint. */
const intOut = (b: bigint): number | bigint => (b <= SAFE && b >= -SAFE ? Number(b) : b);
const toDec = (v: Num): Decimal => (v instanceof Decimal ? v : typeof v === 'bigint' ? new Decimal(v, 0) : Decimal.fromNumber(v));
const isFloat = (v: Num) => typeof v === 'number' && !Number.isInteger(v);
const decOut = (d: Decimal): Value => (d.scale === 0 ? intOut(d.unscaled) : d);
const align = (a: Decimal, b: Decimal): [bigint, bigint, number] => {
  const s = Math.max(a.scale, b.scale);
  return [a.unscaled * pow10(s - a.scale), b.unscaled * pow10(s - b.scale), s];
};
/** Rounds half away from zero to `scale` digits. */
const roundDec = (d: Decimal, scale: number): Decimal => {
  if (d.scale <= scale) return d.rescale(scale);
  const f = pow10(d.scale - scale);
  const q = d.unscaled / f;
  const r = d.unscaled % f;
  const up = (r < 0n ? -r : r) * 2n >= f;
  return new Decimal(up ? q + (d.unscaled < 0n ? -1n : 1n) : q, scale);
};
const DIV_SCALE = 12;

/** Exact + - * / % on numbers (integers and decimals stay exact; floats stay floats). */
export const arith = (op: string, a: Num, b: Num): Value => {
  // floats stay floats; integers and decimals are exact
  if ((isFloat(a) && !(b instanceof Decimal)) || (isFloat(b) && !(a instanceof Decimal)) || (typeof a === 'number' && !Number.isFinite(a)) || (typeof b === 'number' && !Number.isFinite(b))) {
    const x = Number(a instanceof Decimal ? a.toNumber() : a);
    const y = Number(b instanceof Decimal ? b.toNumber() : b);
    if ((op === '/' || op === '%') && y === 0) throw new ExprError('division by zero');
    const r = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : x % y;
    return r;
  }
  if (a instanceof Decimal || b instanceof Decimal || op === '/') {
    const [x, y, s] = align(toDec(a), toDec(b));
    switch (op) {
      case '+':
        return decOut(new Decimal(x + y, s));
      case '-':
        return decOut(new Decimal(x - y, s));
      case '*': {
        const da = toDec(a);
        const db = toDec(b);
        return decOut(new Decimal(da.unscaled * db.unscaled, da.scale + db.scale));
      }
      case '/': {
        if (y === 0n) throw new ExprError('division by zero');
        if (x % y === 0n) return intOut(x / y);
        // rounded half away from zero to 12 digits (or more when the inputs have more)
        const scale = Math.max(s, DIV_SCALE);
        const n = x * pow10(scale);
        let q = n / y;
        const rem = n % y;
        if ((rem < 0n ? -rem : rem) * 2n >= (y < 0n ? -y : y)) q += (n < 0n) !== (y < 0n) ? -1n : 1n;
        const d = new Decimal(q, scale);
        return decOut(new Decimal(BigInt(d.canonical().replace('.', '')), (d.canonical().split('.')[1] ?? '').length));
      }
      default: {
        if (y === 0n) throw new ExprError('division by zero');
        return decOut(new Decimal(x % y, s));
      }
    }
  }
  // integers (number or bigint)
  const x = BigInt(a);
  const y = BigInt(b);
  if (op === '%') {
    if (y === 0n) throw new ExprError('division by zero');
    return intOut(x % y);
  }
  return intOut(op === '+' ? x + y : op === '-' ? x - y : x * y);
};

const neg = (v: Num): Value => (v instanceof Decimal ? new Decimal(-v.unscaled, v.scale) : typeof v === 'bigint' ? intOut(-v) : -v);

/* ---------------- dates ---------------- */

const NS_DAY = 86_400_000_000_000n;
const fdiv = (a: bigint, b: bigint) => (a >= 0n ? a / b : -((-a + b - 1n) / b));
/** Year, month, day, nanoseconds of day for a date or timestamp (wall clock). */
const dateParts = (v: LocalDate | Timestamp): [number, number, number, bigint] => {
  if (v instanceof LocalDate) return [...v.parts(), 0n] as [number, number, number, bigint];
  const ns = v.wall().ns;
  const day = fdiv(ns, NS_DAY);
  return [...civilFromDays(Number(day)), ns - day * NS_DAY] as [number, number, number, bigint];
};
const isDate = (v: Value): v is LocalDate | Timestamp => v instanceof LocalDate || v instanceof Timestamp;

/** Text dates in a stated order: 31/03/2024 (dmy), 03/31/2024 (mdy), 2024/03/31 (ymd). Two-digit years are 2000–2099. */
export const parseDateStyle = (s: string, style: 'dmy' | 'mdy' | 'ymd' | 'iso'): LocalDate | Timestamp | null => {
  const t = s.trim();
  if (style === 'iso') return parseDate(t) ?? parseTimestamp(t);
  const m = /^(\d{1,4})[./\-\s](\d{1,2})[./\-\s](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (!m) return parseDate(t) ?? parseTimestamp(t);
  const n = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [y0, mo, d] = style === 'dmy' ? [n[2], n[1], n[0]] : style === 'mdy' ? [n[2], n[0], n[1]] : [n[0], n[1], n[2]];
  const y = (style === 'ymd' ? m[1] : m[3]).length <= 2 ? y0 + 2000 : y0;
  if (!validDate(y, mo, d)) return null;
  if (m[4] === undefined) return LocalDate.of(y, mo, d);
  const [h, mi, se] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  if (h > 23 || mi > 59 || se > 59) return null;
  return new Timestamp(BigInt(daysFromCivil(y, mo, d)) * NS_DAY + BigInt(h * 3600 + mi * 60 + se) * 1_000_000_000n, null);
};

/* ---------------- functions ---------------- */

type Fn = { min: number; max: number; run: (args: Value[]) => Value; nulls?: boolean; hint: string };

const text = (v: Value): string => (v === null ? '' : show(v));
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the name is kept for symmetry with asNum
const asText = (v: Value, fn: string): string => {
  if (typeof v === 'string') return v;
  if (v === null) return '';
  return show(v);
};
const asNum = (v: Value, fn: string): Num => {
  if (isNum(v)) return v;
  if (typeof v === 'string') {
    const d = Decimal.parse(v.trim());
    if (d) return decOut(d) as Num;
  }
  throw new ExprError(`${fn} needs a number, not “${show(v).slice(0, 30)}”`);
};
const asInt = (v: Value, fn: string): number => {
  const n = asNum(v, fn);
  const x = n instanceof Decimal ? n.toNumber() : Number(n);
  if (!Number.isInteger(x)) throw new ExprError(`${fn} needs a whole number`);
  return x;
};
const asDate = (v: Value, fn: string): LocalDate | Timestamp => {
  if (isDate(v)) return v;
  if (typeof v === 'string') {
    const d = parseDate(v.trim()) ?? parseTimestamp(v.trim());
    if (d) return d;
  }
  throw new ExprError(`${fn} needs a date, not “${show(v).slice(0, 30)}”`);
};
const toFloat = (n: Num) => (n instanceof Decimal ? n.toNumber() : Number(n));

const minMax = (args: Value[], sign: number) => {
  let best: Value = null;
  for (const a of args) if (a !== null && (best === null || compare(a, best) * sign > 0)) best = a;
  return best;
};

const addMonths = (v: LocalDate | Timestamp, n: number): LocalDate | Timestamp => {
  const [y, m, d, ns] = dateParts(v);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  let nd = d;
  while (!validDate(ny, nm, nd)) nd--;
  const days = daysFromCivil(ny, nm, nd);
  if (v instanceof LocalDate) return new LocalDate(days);
  const wallNs = BigInt(days) * NS_DAY + ns;
  return new Timestamp(v.zone === null ? wallNs : v.ns + (wallNs - v.wall().ns), v.zone);
};

const FNS: Record<string, Fn> = Object.assign(Object.create(null) as Record<string, Fn>, {
  // null handling
  coalesce: { min: 1, max: 64, nulls: true, hint: 'coalesce(a, b, …): the first value that is not empty', run: (a: Value[]) => a.find((x) => x !== null) ?? null },
  if_empty: { min: 2, max: 2, nulls: true, hint: 'if_empty(value, fallback): the fallback when the value is empty or ""', run: ([v, f]: Value[]) => (v === null || v === '' ? f : v) },
  null_if: { min: 2, max: 2, nulls: true, hint: 'null_if(value, x): empty when the value equals x', run: ([v, x]: Value[]) => (v !== null && x !== null && equal(v, x) ? null : v) },
  is_empty: { min: 1, max: 1, nulls: true, hint: 'is_empty(value): true when empty or ""', run: ([v]: Value[]) => v === null || v === '' || (typeof v === 'string' && !v.trim()) },
  if: { min: 2, max: 3, nulls: true, hint: 'if(condition, then, else)', run: ([c, a, b]: Value[]) => (truthy(c) ? a : (b ?? null)) },
  // text
  upper: { min: 1, max: 1, hint: 'upper(text)', run: ([v]: Value[]) => asText(v, 'upper').toUpperCase() },
  lower: { min: 1, max: 1, hint: 'lower(text)', run: ([v]: Value[]) => asText(v, 'lower').toLowerCase() },
  title: { min: 1, max: 1, hint: 'title(text): Each Word Capitalised', run: ([v]: Value[]) => asText(v, 'title').toLowerCase().replace(/(^|[\s\-'(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) },
  trim: { min: 1, max: 1, hint: 'trim(text): without spaces at the ends', run: ([v]: Value[]) => asText(v, 'trim').trim() },
  squish: { min: 1, max: 1, hint: 'squish(text): trimmed, with runs of spaces made single', run: ([v]: Value[]) => asText(v, 'squish').trim().replace(/\s+/g, ' ') },
  length: { min: 1, max: 1, hint: 'length(text): number of characters', run: ([v]: Value[]) => [...asText(v, 'length')].length },
  left: { min: 2, max: 2, hint: 'left(text, n): the first n characters', run: ([v, n]: Value[]) => [...asText(v, 'left')].slice(0, Math.max(0, asInt(n, 'left'))).join('') },
  right: { min: 2, max: 2, hint: 'right(text, n): the last n characters', run: ([v, n]: Value[]) => { const c = [...asText(v, 'right')]; const k = Math.max(0, asInt(n, 'right')); return k ? c.slice(-k).join('') : ''; } },
  mid: { min: 2, max: 3, hint: 'mid(text, start, count): characters from position start (1 is the first)', run: ([v, s, n]: Value[]) => { const c = [...asText(v, 'mid')]; const st = Math.max(1, asInt(s, 'mid')) - 1; return c.slice(st, n === undefined ? undefined : st + Math.max(0, asInt(n, 'mid'))).join(''); } },
  replace: { min: 3, max: 3, hint: 'replace(text, find, with): every match replaced', run: ([v, f, w]: Value[]) => { const s = asText(v, 'replace'); const find = asText(f, 'replace'); return find ? s.split(find).join(asText(w, 'replace')) : s; } },
  contains: { min: 2, max: 2, hint: 'contains(text, part)', run: ([v, p]: Value[]) => asText(v, 'contains').includes(asText(p, 'contains')) },
  starts_with: { min: 2, max: 2, hint: 'starts_with(text, part)', run: ([v, p]: Value[]) => asText(v, 'starts_with').startsWith(asText(p, 'starts_with')) },
  ends_with: { min: 2, max: 2, hint: 'ends_with(text, part)', run: ([v, p]: Value[]) => asText(v, 'ends_with').endsWith(asText(p, 'ends_with')) },
  concat: { min: 1, max: 64, nulls: true, hint: 'concat(a, b, …): texts joined; empty values are skipped', run: (a: Value[]) => a.map(text).join('') },
  split_part: { min: 3, max: 3, hint: 'split_part(text, separator, n): the nth piece (1 is the first)', run: ([v, sep, n]: Value[]) => { const s = asText(sep, 'split_part'); const parts = s ? asText(v, 'split_part').split(s) : [asText(v, 'split_part')]; const k = asInt(n, 'split_part'); return (k > 0 ? parts[k - 1] : parts[parts.length + k]) ?? null; } },
  pad_left: { min: 2, max: 3, hint: 'pad_left(text, length, "0"): filled on the left', run: ([v, n, c]: Value[]) => asText(v, 'pad_left').padStart(Math.min(10000, asInt(n, 'pad_left')), c === undefined || c === null ? ' ' : asText(c, 'pad_left') || ' ') },
  pad_right: { min: 2, max: 3, hint: 'pad_right(text, length, " "): filled on the right', run: ([v, n, c]: Value[]) => asText(v, 'pad_right').padEnd(Math.min(10000, asInt(n, 'pad_right')), c === undefined || c === null ? ' ' : asText(c, 'pad_right') || ' ') },
  // conversion
  text: { min: 1, max: 1, hint: 'text(value): as text', run: ([v]: Value[]) => show(v) },
  number: { min: 1, max: 1, hint: 'number(value): text read as a number', run: ([v]: Value[]) => (typeof v === 'boolean' ? (v ? 1 : 0) : asNum(typeof v === 'string' ? v.replace(/[\s,]/g, '') : v, 'number')) },
  int: { min: 1, max: 1, hint: 'int(value): whole number, cutting off decimals', run: ([v]: Value[]) => { const n = asNum(v, 'int'); return n instanceof Decimal ? intOut(n.unscaled / pow10(n.scale)) : typeof n === 'bigint' ? n : Math.trunc(n); } },
  date: { min: 1, max: 3, hint: 'date(text) or date(year, month, day)', run: (a: Value[]) => { if (a.length === 3) { const [y, m, d] = a.map((x) => asInt(x, 'date')); if (!validDate(y, m, d)) throw new ExprError('date: no such day'); return LocalDate.of(y, m, d); } const d = asDate(a[0], 'date'); return d instanceof LocalDate ? d : new LocalDate(Number(fdiv(d.wall().ns, NS_DAY))); } },
  to_date: { min: 2, max: 2, hint: 'to_date(text, "dmy"): read 31/03/2024 style dates; also "mdy", "ymd"', run: ([v, s]: Value[]) => { const style = asText(s, 'to_date').toLowerCase(); if (style !== 'dmy' && style !== 'mdy' && style !== 'ymd' && style !== 'iso') throw new ExprError('to_date: the order must be "dmy", "mdy", "ymd" or "iso"'); if (isDate(v)) return v; const d = parseDateStyle(asText(v, 'to_date'), style); if (!d) throw new ExprError(`to_date: “${asText(v, 'to_date').slice(0, 30)}” is not a ${style} date`); return d; } },
  // numbers
  abs: { min: 1, max: 1, hint: 'abs(number)', run: ([v]: Value[]) => { const n = asNum(v, 'abs'); return compare(n, 0) < 0 ? neg(n) : n; } },
  round: { min: 1, max: 2, hint: 'round(number, digits): half away from zero', run: ([v, d]: Value[]) => { const n = asNum(v, 'round'); const k = d === undefined || d === null ? 0 : asInt(d, 'round'); if (typeof n === 'number' && !Number.isInteger(n)) { const r = roundDec(Decimal.fromNumber(n), Math.max(0, k)).toNumber(); return r; } if (k >= 0) return decOut(roundDec(toDec(n), k)); const f = pow10(-k); const dd = roundDec(new Decimal(toDec(n).unscaled, toDec(n).scale + -k), 0); return intOut(dd.unscaled * f); } },
  floor: { min: 1, max: 1, hint: 'floor(number): down to a whole number', run: ([v]: Value[]) => { const n = asNum(v, 'floor'); if (typeof n === 'number') return Math.floor(n); if (typeof n === 'bigint') return n; return intOut(fdiv(n.unscaled, pow10(n.scale))); } },
  ceil: { min: 1, max: 1, hint: 'ceil(number): up to a whole number', run: ([v]: Value[]) => { const n = asNum(v, 'ceil'); if (typeof n === 'number') return Math.ceil(n); if (typeof n === 'bigint') return n; return intOut(-fdiv(-n.unscaled, pow10(n.scale))); } },
  sqrt: { min: 1, max: 1, hint: 'sqrt(number)', run: ([v]: Value[]) => { const x = toFloat(asNum(v, 'sqrt')); if (x < 0) throw new ExprError('sqrt of a negative number'); return Math.sqrt(x); } },
  power: { min: 2, max: 2, hint: 'power(number, exponent)', run: ([v, e]: Value[]) => { const b = asNum(v, 'power'); const x = asNum(e, 'power'); if (!isFloat(x) && !(x instanceof Decimal) && Number(x) >= 0 && Number(x) <= 512 && !isFloat(b) && !(b instanceof Decimal)) return intOut(BigInt(b) ** BigInt(x)); return toFloat(b) ** toFloat(x); } },
  mod: { min: 2, max: 2, hint: 'mod(a, b): remainder', run: ([a, b]: Value[]) => arith('%', asNum(a, 'mod'), asNum(b, 'mod')) },
  ln: { min: 1, max: 1, hint: 'ln(number): natural logarithm', run: ([v]: Value[]) => { const x = toFloat(asNum(v, 'ln')); if (x <= 0) throw new ExprError('ln needs a number above 0'); return Math.log(x); } },
  log10: { min: 1, max: 1, hint: 'log10(number)', run: ([v]: Value[]) => { const x = toFloat(asNum(v, 'log10')); if (x <= 0) throw new ExprError('log10 needs a number above 0'); return Math.log10(x); } },
  exp: { min: 1, max: 1, hint: 'exp(number)', run: ([v]: Value[]) => Math.exp(toFloat(asNum(v, 'exp'))) },
  sign: { min: 1, max: 1, hint: 'sign(number): -1, 0 or 1', run: ([v]: Value[]) => Math.sign(compare(asNum(v, 'sign'), 0)) },
  least: { min: 1, max: 64, nulls: true, hint: 'least(a, b, …): the smallest', run: (a: Value[]) => minMax(a, -1) },
  greatest: { min: 1, max: 64, nulls: true, hint: 'greatest(a, b, …): the largest', run: (a: Value[]) => minMax(a, 1) },
  // dates
  year: { min: 1, max: 1, hint: 'year(date)', run: ([v]: Value[]) => dateParts(asDate(v, 'year'))[0] },
  month: { min: 1, max: 1, hint: 'month(date): 1 to 12', run: ([v]: Value[]) => dateParts(asDate(v, 'month'))[1] },
  day: { min: 1, max: 1, hint: 'day(date): day of the month', run: ([v]: Value[]) => dateParts(asDate(v, 'day'))[2] },
  weekday: { min: 1, max: 1, hint: 'weekday(date): 1 Monday to 7 Sunday', run: ([v]: Value[]) => { const [y, m, d] = dateParts(asDate(v, 'weekday')); return ((((daysFromCivil(y, m, d) + 3) % 7) + 7) % 7) + 1; } },
  hour: { min: 1, max: 1, hint: 'hour(time)', run: ([v]: Value[]) => Number((v instanceof TimeOfDay ? v.ns : dateParts(asDate(v, 'hour'))[3]) / 3_600_000_000_000n) },
  minute: { min: 1, max: 1, hint: 'minute(time)', run: ([v]: Value[]) => Number(((v instanceof TimeOfDay ? v.ns : dateParts(asDate(v, 'minute'))[3]) / 60_000_000_000n) % 60n) },
  second: { min: 1, max: 1, hint: 'second(time)', run: ([v]: Value[]) => Number(((v instanceof TimeOfDay ? v.ns : dateParts(asDate(v, 'second'))[3]) / 1_000_000_000n) % 60n) },
  add_days: { min: 2, max: 2, hint: 'add_days(date, n)', run: ([v, n]: Value[]) => { const d = asDate(v, 'add_days'); const k = asInt(n, 'add_days'); return d instanceof LocalDate ? new LocalDate(d.days + k) : new Timestamp(d.ns + BigInt(k) * NS_DAY, d.zone); } },
  add_months: { min: 2, max: 2, hint: 'add_months(date, n): the 31st becomes the month’s last day when needed', run: ([v, n]: Value[]) => addMonths(asDate(v, 'add_months'), asInt(n, 'add_months')) },
  days_between: { min: 2, max: 2, hint: 'days_between(start, end): whole days from start to end', run: ([a, b]: Value[]) => { const x = asDate(a, 'days_between'); const y = asDate(b, 'days_between'); const dx = x instanceof LocalDate ? BigInt(x.days) * NS_DAY : x.ns; const dy = y instanceof LocalDate ? BigInt(y.days) * NS_DAY : y.ns; return Number(fdiv(dy - dx, NS_DAY)); } },
  today: { min: 0, max: 0, hint: 'today(): the date on this device', run: () => { const n = new Date(); return LocalDate.of(n.getFullYear(), n.getMonth() + 1, n.getDate()); } },
});

export const FUNCTIONS = Object.keys(FNS)
  .sort()
  .map((name) => ({ name, hint: FNS[name].hint }));

/* ---------------- running ---------------- */

const truthy = (v: Value): boolean => v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'bigint' && v !== 0n) || (v instanceof Decimal && v.unscaled !== 0n);

/** Equality for the language: text is case-sensitive; numbers compare by value (1.50 = 1.5). */
export const equal = (a: Value, b: Value): boolean => {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if (isNum(a) && isNum(b)) return compare(a, b) === 0;
  return keyOf(a) === keyOf(b);
};

const kindWord = (v: Value) => (v === null ? 'empty' : typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'yes/no' : isNum(v) ? 'a number' : isDate(v) ? 'a date' : v instanceof TimeOfDay ? 'a time' : 'a value');

type Eval = (row: number) => Value;

export interface Compiled {
  run: Eval;
  /** Columns the expression reads. */
  columns: string[];
}

/** Checks names and argument counts, and builds a function that evaluates one row. */
export const compile = (src: string, ds: Pick<Dataset, 'columns'>): Compiled => {
  const tree = parse(src);
  const byName = new Map<string, Column>(ds.columns.map((c) => [c.name, c]));
  const lower = new Map<string, Column>();
  for (const c of ds.columns) if (!lower.has(c.name.toLowerCase())) lower.set(c.name.toLowerCase(), c);
  const used = new Set<string>();

  const build = (n: Node): Eval => {
    switch (n.k) {
      case 'lit': {
        const v = n.v;
        return () => v;
      }
      case 'col': {
        const c = byName.get(n.name) ?? lower.get(n.name.toLowerCase());
        if (!c) throw new ExprError(Object.hasOwn(FNS, n.name.toLowerCase()) ? `${n.name} is a function; add ( ) after it.` : `There is no column called “${n.name}”.${ds.columns.some((x) => x.name.startsWith(`${n.name} `)) ? ' Put names with spaces in [square brackets].' : ''}`, n.at);
        used.add(c.name);
        const vals = c.values;
        return (r) => vals[r] ?? null;
      }
      case 'un': {
        const a = build(n.a);
        if (n.op === 'not')
          return (r) => {
            const v = a(r);
            return v === null ? null : !truthy(v);
          };
        return (r) => {
          const v = a(r);
          if (v === null) return null;
          if (!isNum(v)) throw new ExprError(`cannot make ${kindWord(v)} negative`);
          return neg(v);
        };
      }
      case 'bin': {
        const a = build(n.a);
        const b = build(n.b);
        const op = n.op;
        if (op === 'and')
          return (r) => {
            const x = a(r);
            if (x !== null && !truthy(x)) return false;
            const y = b(r);
            if (y !== null && !truthy(y)) return false;
            return x === null || y === null ? null : true;
          };
        if (op === 'or')
          return (r) => {
            const x = a(r);
            if (x !== null && truthy(x)) return true;
            const y = b(r);
            if (y !== null && truthy(y)) return true;
            return x === null || y === null ? null : false;
          };
        if (op === '&') return (r) => text(a(r)) + text(b(r));
        if (op === '=' || op === '!=')
          return (r) => {
            const x = a(r);
            const y = b(r);
            if (x === null || y === null) return null;
            return equal(x, y) === (op === '=');
          };
        if (op === '<' || op === '<=' || op === '>' || op === '>=')
          return (r) => {
            const x = a(r);
            const y = b(r);
            if (x === null || y === null) return null;
            const comparable = (isNum(x) && isNum(y)) || (typeof x === 'string' && typeof y === 'string') || (isDate(x) && isDate(y)) || (x instanceof TimeOfDay && y instanceof TimeOfDay) || (typeof x === 'boolean' && typeof y === 'boolean');
            if (!comparable) throw new ExprError(`cannot compare ${kindWord(x)} with ${kindWord(y)}`);
            const c = typeof x === 'string' ? (x < (y as string) ? -1 : x > (y as string) ? 1 : 0) : compare(x, y);
            return op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
          };
        // + - * / %
        return (r) => {
          const x = a(r);
          const y = b(r);
          if (x === null || y === null) return null;
          if (op === '+' && typeof x === 'string' && typeof y === 'string') throw new ExprError('use & to join texts');
          if (op === '-' && isDate(x) && isDate(y)) throw new ExprError('use days_between(start, end) for the days between dates');
          if (!isNum(x) || !isNum(y)) throw new ExprError(`cannot use ${op} with ${kindWord(x)} and ${kindWord(y)}`);
          return arith(op, x, y);
        };
      }
      case 'in': {
        const a = build(n.a);
        const list = n.list.map(build);
        return (r) => {
          const x = a(r);
          if (x === null) return null;
          let hit = false;
          for (const f of list) {
            const y = f(r);
            if (y !== null && equal(x, y)) {
              hit = true;
              break;
            }
          }
          return hit !== n.not;
        };
      }
      case 'isnull': {
        const a = build(n.a);
        return (r) => (a(r) === null) !== n.not;
      }
      case 'case': {
        const whens = n.whens.map(([c, v]) => [build(c), build(v)] as const);
        const els = n.else ? build(n.else) : () => null;
        return (r) => {
          for (const [c, v] of whens) if (truthy(c(r))) return v(r);
          return els(r);
        };
      }
      case 'call': {
        if (!Object.hasOwn(FNS, n.fn)) throw new ExprError(`There is no function called “${n.fn}”.`, n.at);
        const f = FNS[n.fn];
        if (n.args.length < f.min || n.args.length > f.max) throw new ExprError(`${n.fn} takes ${f.min === f.max ? f.min : `${f.min} to ${f.max}`} ${f.max === 1 ? 'value' : 'values'}: ${f.hint}`, n.at);
        const args = n.args.map(build);
        if (n.fn === 'if') {
          // only the chosen branch runs
          const [c, x, y] = args;
          return (r) => (truthy(c(r)) ? x(r) : y ? y(r) : null);
        }
        return (r) => {
          const vals = args.map((g) => g(r));
          if (!f.nulls && vals.some((v) => v === null)) return null;
          return f.run(vals);
        };
      }
    }
  };

  const run = build(tree);
  return { run, columns: [...used] };
};

export interface RunErrors {
  count: number;
  /** First failing rows (0-based) with their message. */
  examples: { row: number; message: string }[];
}

/** Evaluates for every row. Rows that fail give null and are counted. */
export const evaluate = (c: Compiled, rows: number): { values: Value[]; errors: RunErrors } => {
  const values: Value[] = new Array(rows);
  const errors: RunErrors = { count: 0, examples: [] };
  for (let r = 0; r < rows; r++) {
    try {
      values[r] = c.run(r);
    } catch (e) {
      values[r] = null;
      errors.count++;
      if (errors.examples.length < 5) errors.examples.push({ row: r, message: e instanceof ExprError ? e.message : 'could not be worked out' });
    }
  }
  return { values, errors };
};

export const isTrue = truthy;
