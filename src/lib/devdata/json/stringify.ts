/*
 * Writes studio values as JSON or JSON5. Exact numbers are written with every digit, so a
 * format → parse round trip never changes a value. Indent, key order, ASCII-only output and
 * short-array inlining are options.
 */
import { Decimal, LocalDate, TimeOfDay, Timestamp } from '@/lib/data/value';
import { isStruct, type Value } from '../value';

export type IndentOption = number | 'tab';

export interface StringifyOptions {
  /** Spaces (0 = minified) or a tab. */
  indent?: IndentOption;
  sortKeys?: boolean | 'natural';
  /** Escape every non-ASCII character as \uXXXX. */
  ascii?: boolean;
  /** JSON5: unquoted keys where possible, single quotes, Infinity/NaN kept. */
  json5?: boolean;
  /** Write integers past 2^53 and long decimals as strings (for JavaScript consumers). */
  bigAsText?: boolean;
  /** Arrays of plain values whose one-line form fits in this many characters stay on one line (0 = off). */
  inlineArrays?: number;
  /** Escape "/" as "\/" (for embedding in HTML script tags). */
  escapeSlash?: boolean;
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
const RESERVED = new Set(['true', 'false', 'null', 'Infinity', 'NaN']);

const quote = (s: string, o: StringifyOptions, q = '"'): string => {
  let out = JSON.stringify(s);
  if (q === "'") out = `'${out.slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
  if (o.ascii) out = out.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (o.escapeSlash) out = out.replace(/\//g, '\\/');
  // U+2028 / U+2029 break JavaScript string literals in old engines; JSON allows them raw
  out = out.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return out;
};

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const sortedKeys = (keys: string[], mode: boolean | 'natural' | undefined) =>
  !mode ? keys : [...keys].sort(mode === 'natural' ? collator.compare : (a, b) => (a < b ? -1 : a > b ? 1 : 0));

const scalar = (v: Value, o: StringifyOptions): string | null => {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return Object.is(v, -0) ? '0' : String(v);
    return o.json5 ? (Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity') : 'null';
  }
  if (typeof v === 'bigint') return o.bigAsText && !Number.isSafeInteger(Number(v)) ? `"${v}"` : v.toString();
  if (typeof v === 'string') return quote(v, o, o.json5 ? "'" : '"');
  if (v instanceof Decimal) return o.bigAsText && !v.fitsFloat() ? `"${v}"` : v.toString();
  if (v instanceof Uint8Array) {
    let s = '';
    for (const b of v) s += String.fromCharCode(b);
    return `"${btoa(s)}"`;
  }
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return `"${v.toString()}"`;
  return null;
};

export const stringify = (value: Value, o: StringifyOptions = {}): string => {
  const unit = o.indent === 'tab' ? '\t' : ' '.repeat(Math.max(0, Math.min(10, o.indent ?? 2)));
  const pretty = unit.length > 0;
  const colon = pretty ? ': ' : ':';
  const keyText = (k: string) => (o.json5 && IDENT.test(k) && !RESERVED.has(k) ? k : quote(k, o, o.json5 ? "'" : '"'));
  const parts: string[] = [];
  const walk = (v: Value, pad: string) => {
    const s = scalar(v, o);
    if (s !== null) {
      parts.push(s);
      return;
    }
    const inner = pad + unit;
    if (Array.isArray(v)) {
      if (!v.length) return void parts.push('[]');
      if (pretty && o.inlineArrays && v.every((x) => !Array.isArray(x) && !isStruct(x))) {
        const line = `[${v.map((x) => scalar(x, o)).join(', ')}]`;
        if (line.length <= o.inlineArrays) return void parts.push(line);
      }
      parts.push('[');
      v.forEach((x, i) => {
        if (pretty) parts.push('\n', inner);
        walk(x, inner);
        if (i < v.length - 1) parts.push(',');
      });
      parts.push(pretty ? `\n${pad}]` : ']');
      return;
    }
    if (isStruct(v)) {
      const keys = sortedKeys(Object.keys(v), o.sortKeys);
      if (!keys.length) return void parts.push('{}');
      parts.push('{');
      keys.forEach((k, i) => {
        if (pretty) parts.push('\n', inner);
        parts.push(keyText(k), colon);
        walk(v[k], inner);
        if (i < keys.length - 1) parts.push(',');
      });
      parts.push(pretty ? `\n${pad}}` : '}');
    }
  };
  walk(value, '');
  return parts.join('');
};

/** JSON text as a JSON string literal ("{\"a\":1}"), for code and nested JSON. */
export const toStringLiteral = (text: string) => JSON.stringify(text);

/**
 * The JSON inside a string literal: accepts "…" with escapes, or text that was escaped without
 * its quotes ({\"a\":1}). Unwraps repeatedly when a string holds a string.
 */
export const fromStringLiteral = (text: string): string => {
  let t = text.trim();
  for (let round = 0; round < 5; round++) {
    let inner: unknown;
    try {
      inner = JSON.parse(t.startsWith('"') ? t : `"${t}"`);
    } catch {
      if (round === 0) throw new Error('This is not a JSON string literal (text in quotes with \\ escapes)');
      return t;
    }
    if (typeof inner !== 'string') return t;
    t = inner.trim();
    if (!t.startsWith('"')) return inner;
  }
  return t;
};
