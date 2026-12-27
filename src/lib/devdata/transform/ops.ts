/*
 * JSON transformations as a registry of named steps. Every step takes a value and parameters and
 * returns a new value plus a short summary; nothing is changed in place, so the studio can undo
 * and the Pipeline Builder can chain them. Keys are always set on null-prototype records.
 */
import { Decimal, clone, deepEqual, isStruct, kindOf, struct, type Struct, type Value } from '../value';
import { runJsonPath } from '../query/jsonpath';
import { evaluate, isTruthy, parseFilter } from '../query/expr';
import { stringify, sortedKeys } from '../json/stringify';
import { parseDocument } from '../json/parse';

export interface StepResult {
  value: Value;
  summary: string;
}

export type ParamType = 'text' | 'number' | 'select' | 'boolean' | 'json' | 'lines';
export interface StepParam {
  id: string;
  label: string;
  type: ParamType;
  options?: { value: string; label: string }[];
  default: string | number | boolean;
  hint?: string;
  placeholder?: string;
}

export interface TransformStep {
  id: string;
  name: string;
  hint: string;
  /** Changes or drops data (the studio asks to preview first). */
  destructive: boolean;
  params: StepParam[];
  run: (v: Value, p: Record<string, string | number | boolean>) => StepResult;
}

/* ---------------- helpers ---------------- */

const words = (s: string): string[] =>
  s
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z\d]+/)
    .filter(Boolean);

export type Casing = 'camel' | 'pascal' | 'snake' | 'kebab' | 'constant' | 'lower' | 'upper' | 'dot' | 'title';

export const toCase = (s: string, c: Casing): string => {
  const w = words(s);
  if (!w.length) return s;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  switch (c) {
    case 'camel':
      return w[0].toLowerCase() + w.slice(1).map(cap).join('');
    case 'pascal':
      return w.map(cap).join('');
    case 'snake':
      return w.map((x) => x.toLowerCase()).join('_');
    case 'kebab':
      return w.map((x) => x.toLowerCase()).join('-');
    case 'constant':
      return w.map((x) => x.toUpperCase()).join('_');
    case 'dot':
      return w.map((x) => x.toLowerCase()).join('.');
    case 'title':
      return w.map(cap).join(' ');
    case 'lower':
      return s.toLowerCase();
    case 'upper':
      return s.toUpperCase();
  }
};

/** Maps every object's keys (deep). Collisions keep the first key and are counted. */
export const mapKeys = (v: Value, fn: (k: string) => string, counter = { renamed: 0, collisions: 0 }): Value => {
  if (Array.isArray(v)) return v.map((x) => mapKeys(x, fn, counter));
  if (!isStruct(v)) return v;
  const o = struct();
  for (const k of Object.keys(v)) {
    const nk = fn(k);
    if (nk !== k) counter.renamed++;
    if (Object.prototype.hasOwnProperty.call(o, nk)) counter.collisions++;
    else o[nk] = mapKeys(v[k], fn, counter);
  }
  return o;
};

const segsOf = (path: string) =>
  path
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

const getPath = (v: Value, path: string): Value | undefined => {
  let cur: Value | undefined = v;
  for (const s of segsOf(path)) {
    if (Array.isArray(cur) && /^\d+$/.test(s)) cur = cur[Number(s)];
    else if (isStruct(cur) && Object.prototype.hasOwnProperty.call(cur, s)) cur = cur[s];
    else return undefined;
  }
  return cur;
};

/** The list a step works on: the value, or the first list inside an object, with a way to put it back. */
const listOf = (v: Value): { items: Value[]; put: (items: Value[]) => Value } => {
  if (Array.isArray(v)) return { items: v, put: (x) => x };
  if (isStruct(v)) {
    for (const k of Object.keys(v)) {
      if (Array.isArray(v[k])) {
        return {
          items: v[k] as Value[],
          put: (x) => {
            const o = struct();
            for (const kk of Object.keys(v)) o[kk] = kk === k ? x : v[kk];
            return o;
          },
        };
      }
    }
  }
  throw new Error('This step works on a list. The document is not a list and has no list inside it.');
};

/* ---------------- flatten / unflatten ---------------- */

export const flatten = (v: Value, sep = '.', arrays: 'index' | 'keep' = 'index'): Struct => {
  const out = struct();
  const walk = (x: Value, p: string) => {
    if (isStruct(x) && Object.keys(x).length) for (const k of Object.keys(x)) walk(x[k], p ? `${p}${sep}${k}` : k);
    else if (Array.isArray(x) && x.length && arrays === 'index') x.forEach((y, i) => walk(y, p ? `${p}${sep}${i}` : String(i)));
    else out[p || '(value)'] = x;
  };
  walk(v, '');
  return out;
};

export const unflatten = (v: Value, sep = '.'): Value => {
  if (!isStruct(v)) throw new Error('Unflatten needs an object whose keys are paths such as "address.city"');
  const root = struct();
  for (const key of Object.keys(v)) {
    const parts = sep ? key.split(sep) : [key];
    let cur: Struct = root;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) cur[part] = v[key];
      else {
        if (!isStruct(cur[part])) cur[part] = struct();
        cur = cur[part] as Struct;
      }
    });
  }
  // objects whose keys are 0..n-1 become lists
  const lists = (x: Value): Value => {
    if (!isStruct(x)) return x;
    const keys = Object.keys(x);
    if (keys.length && keys.every((k, i) => k === String(i))) return keys.map((k) => lists(x[k]));
    const o = struct();
    for (const k of keys) o[k] = lists(x[k]);
    return o;
  };
  return lists(root);
};

/* ---------------- merge ---------------- */

export type ArrayMerge = 'replace' | 'concat' | 'union' | 'index';

export const deepMerge = (a: Value, b: Value, arrays: ArrayMerge = 'replace'): Value => {
  if (isStruct(a) && isStruct(b)) {
    const o = struct();
    for (const k of Object.keys(a)) o[k] = a[k];
    for (const k of Object.keys(b)) o[k] = Object.prototype.hasOwnProperty.call(o, k) ? deepMerge(o[k], b[k], arrays) : clone(b[k]);
    return o;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (arrays === 'concat') return [...a, ...b.map(clone)];
    if (arrays === 'union') return [...a, ...b.filter((x) => !a.some((y) => deepEqual(x, y))).map(clone)];
    if (arrays === 'index') return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (i < b.length ? (i < a.length ? deepMerge(a[i], b[i], arrays) : clone(b[i])) : a[i]));
  }
  return clone(b);
};

/* ---------------- masking ---------------- */

export const SENSITIVE_KEYS = ['password', 'passwd', 'pwd', 'secret', 'token', 'api_key', 'apikey', 'access_key', 'private_key', 'authorization', 'auth', 'cookie', 'session', 'ssn', 'credit_card', 'card_number', 'cardnumber', 'cvv', 'iban', 'pin'];

const VALUE_PATTERNS: { id: string; re: RegExp }[] = [
  { id: 'email', re: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  { id: 'card', re: /^(?:\d[ -]?){13,19}$/ },
  { id: 'jwt', re: /^eyJ[\w-]+\.[\w-]+\.[\w-]*$/ },
  { id: 'phone', re: /^\+?[\d\s().-]{8,20}$/ },
];

const luhn = (s: string) => {
  const d = s.replace(/\D/g, '');
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return d.length >= 13 && sum % 10 === 0;
};

export type MaskStyle = 'full' | 'partial' | 'redact' | 'remove';

export const maskValue = (v: Value, style: MaskStyle, char = '*'): Value => {
  if (style === 'redact') return '[REDACTED]';
  if (v === null || isStruct(v) || Array.isArray(v)) return style === 'full' || style === 'partial' ? '[REDACTED]' : v;
  const s = String(v);
  if (style === 'full') return char.repeat(Math.min(Math.max(s.length, 4), 12));
  if (s.includes('@')) {
    const [u, d] = s.split('@');
    return `${u.slice(0, 1)}${char.repeat(Math.max(1, u.length - 1))}@${d}`;
  }
  const keep = s.length >= 8 ? 4 : s.length >= 4 ? 1 : 0;
  return char.repeat(Math.max(1, s.length - keep)) + s.slice(s.length - keep);
};

export const maskSensitive = (v: Value, keys: string[], detectValues: string[], style: MaskStyle): { value: Value; count: number } => {
  let count = 0;
  const norm = (k: string) => k.toLowerCase().replace(/[-\s]/g, '_');
  const keySet = keys.map(norm).filter(Boolean);
  const hit = (k: string) => {
    const n = norm(k);
    return keySet.some((s) => n === s || n.endsWith(`_${s}`) || n.startsWith(`${s}_`) || n.replace(/_/g, '') === s.replace(/_/g, ''));
  };
  const valueHit = (x: Value) =>
    typeof x === 'string' &&
    VALUE_PATTERNS.some((p) => detectValues.includes(p.id) && p.re.test(x.trim()) && (p.id !== 'card' || luhn(x)) && (p.id !== 'phone' || (x.replace(/\D/g, '').length >= 8 && !/^\d{4}-\d{2}-\d{2}/.test(x))));
  const walk = (x: Value): Value => {
    if (Array.isArray(x)) return x.map(walk);
    if (isStruct(x)) {
      const o = struct();
      for (const k of Object.keys(x)) {
        if (hit(k)) {
          count++;
          if (style !== 'remove') o[k] = maskValue(x[k], style);
        } else o[k] = walk(x[k]);
      }
      return o;
    }
    if (valueHit(x)) {
      count++;
      return style === 'remove' ? null : maskValue(x, style);
    }
    return x;
  };
  return { value: walk(v), count };
};

/* ---------------- casting ---------------- */

export type CastTo = 'auto' | 'number' | 'string' | 'boolean' | 'null-empty';

export const castValue = (x: Value, to: CastTo): Value => {
  if (to === 'string') return x === null || isStruct(x) || Array.isArray(x) ? x : typeof x === 'string' ? x : String(x);
  if (to === 'null-empty') return x === '' ? null : x;
  if (typeof x !== 'string') return to === 'boolean' && typeof x === 'number' ? x !== 0 : x;
  const t = x.trim();
  if (to === 'boolean' || to === 'auto') {
    if (/^(true|yes|y|on)$/i.test(t)) return to === 'auto' && !/^(true)$/i.test(t) ? x : true;
    if (/^(false|no|n|off)$/i.test(t)) return to === 'auto' && !/^(false)$/i.test(t) ? x : false;
    if (to === 'boolean') return t === '1' ? true : t === '0' ? false : x;
  }
  if (to === 'auto' && /^null$/i.test(t)) return null;
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(t)) {
    // exact: reuse the parser so 12345678901234567890 stays a bigint
    const r = parseDocument(t);
    return r.ok ? r.value! : x;
  }
  return x;
};

const mapLeaves = (v: Value, fn: (x: Value, path: string) => Value, path = ''): Value => {
  if (Array.isArray(v)) return v.map((x, i) => mapLeaves(x, fn, `${path}[${i}]`));
  if (isStruct(v)) {
    const o = struct();
    for (const k of Object.keys(v)) o[k] = mapLeaves(v[k], fn, path ? `${path}.${k}` : k);
    return o;
  }
  return fn(v, path);
};

/** Does a dotted path (items[3].price) match a pattern (items.*.price, price)? */
const pathMatches = (path: string, pattern: string) => {
  if (!pattern.trim()) return true;
  const ps = segsOf(path);
  const pat = segsOf(pattern.trim());
  if (pat.length === 1 && pat[0] !== '*') return ps[ps.length - 1] === pat[0];
  if (ps.length !== pat.length) return false;
  return pat.every((s, i) => s === '*' || s === ps[i]);
};

/* ---------------- registry ---------------- */

const p = (x: Record<string, string | number | boolean>, k: string) => x[k];
const str = (x: Record<string, string | number | boolean>, k: string) => String(x[k] ?? '');

export const TRANSFORMS: TransformStep[] = [
  {
    id: 'flatten',
    name: 'Flatten',
    hint: 'Nested objects become one level with path keys: {"a":{"b":1}} → {"a.b":1}. A list of objects is flattened item by item.',
    destructive: false,
    params: [
      { id: 'sep', label: 'Separator', type: 'text', default: '.' },
      { id: 'arrays', label: 'Lists', type: 'select', default: 'index', options: [{ value: 'index', label: 'Number the items (a.0, a.1)' }, { value: 'keep', label: 'Keep lists as they are' }] },
    ],
    run: (v, x) => {
      const sep = str(x, 'sep') || '.';
      const arrays = p(x, 'arrays') === 'keep' ? 'keep' : 'index';
      if (Array.isArray(v) && v.every(isStruct)) return { value: v.map((r) => flatten(r, sep, arrays)), summary: `Flattened ${v.length} items` };
      const f = flatten(v, sep, arrays);
      return { value: f, summary: `${Object.keys(f).length} flat keys` };
    },
  },
  {
    id: 'unflatten',
    name: 'Unflatten',
    hint: 'The reverse of Flatten: {"a.b":1} → {"a":{"b":1}}. Number keys (a.0, a.1) become lists.',
    destructive: false,
    params: [{ id: 'sep', label: 'Separator', type: 'text', default: '.' }],
    run: (v, x) => {
      const sep = str(x, 'sep') || '.';
      if (Array.isArray(v)) return { value: v.map((r) => unflatten(r, sep)), summary: `Unflattened ${v.length} items` };
      return { value: unflatten(v, sep), summary: 'Unflattened' };
    },
  },
  {
    id: 'merge',
    name: 'Merge',
    hint: 'Deep-merges another JSON document into this one. Its values win; objects merge key by key.',
    destructive: false,
    params: [
      { id: 'other', label: 'JSON to merge in', type: 'json', default: '{\n  "open": false\n}' },
      { id: 'arrays', label: 'Lists', type: 'select', default: 'replace', options: [{ value: 'replace', label: 'Replace' }, { value: 'concat', label: 'Append' }, { value: 'union', label: 'Append new items only' }, { value: 'index', label: 'Merge item by item' }] },
    ],
    run: (v, x) => {
      const r = parseDocument(str(x, 'other'), { mode: 'json5' });
      if (!r.ok) throw new Error(`The JSON to merge in is not valid: ${r.error!.message} (line ${r.error!.line})`);
      return { value: deepMerge(v, r.value!, (p(x, 'arrays') as ArrayMerge) || 'replace'), summary: 'Merged' };
    },
  },
  {
    id: 'split',
    name: 'Split',
    hint: 'Splits a list into chunks of a size, or into groups by a field. The result is a list of lists (or an object of groups).',
    destructive: false,
    params: [
      { id: 'by', label: 'Split by', type: 'select', default: 'size', options: [{ value: 'size', label: 'Chunk size' }, { value: 'field', label: 'A field (group)' }] },
      { id: 'size', label: 'Items per chunk', type: 'number', default: 100 },
      { id: 'field', label: 'Field to group by', type: 'text', default: '', placeholder: 'category' },
    ],
    run: (v, x) => {
      const { items } = listOf(v);
      if (p(x, 'by') === 'field') {
        const f = str(x, 'field');
        if (!f) throw new Error('Name the field to group by');
        const o = struct();
        for (const it of items) {
          const k = getPath(it, f);
          const key = k === undefined ? '(missing)' : typeof k === 'string' ? k : stringify(k, { indent: 0 });
          if (!Object.prototype.hasOwnProperty.call(o, key)) o[key] = [];
          (o[key] as Value[]).push(it);
        }
        return { value: o, summary: `${Object.keys(o).length} groups` };
      }
      const size = Math.max(1, Math.floor(Number(p(x, 'size')) || 100));
      const out: Value[] = [];
      for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
      return { value: out, summary: `${out.length} chunks of up to ${size}` };
    },
  },
  {
    id: 'dedupe',
    name: 'Remove duplicates',
    hint: 'Keeps the first of each repeated item in a list, comparing whole items or one field.',
    destructive: true,
    params: [{ id: 'field', label: 'Compare by field (empty: whole item)', type: 'text', default: '', placeholder: 'id' }],
    run: (v, x) => {
      const { items, put } = listOf(v);
      const f = str(x, 'field');
      const seen = new Set<string>();
      const out = items.filter((it) => {
        const k = stringify(f ? (getPath(it, f) ?? null) : it, { indent: 0, sortKeys: true });
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      return { value: put(out), summary: `Removed ${items.length - out.length} duplicates` };
    },
  },
  {
    id: 'filter',
    name: 'Filter items',
    hint: 'Keeps list items that match a condition, e.g. @.price < 200 && @.open == true. Functions: length(), match(), search().',
    destructive: true,
    params: [{ id: 'expr', label: 'Keep items where', type: 'text', default: '@.price < 200', placeholder: '@.status == "active"' }],
    run: (v, x) => {
      const { items, put } = listOf(v);
      const e = parseFilter(str(x, 'expr'));
      const budget = { steps: 5_000_000 };
      const ctx = { root: v, budget, select: (vals: Value[], segs: import('../query/expr').PathSeg[]) => vals.flatMap((val) => runJsonPath(val, segs).map((m) => m.value)) };
      const out = items.filter((it) => isTruthy(evaluate(e, it, ctx)));
      return { value: put(out), summary: `Kept ${out.length} of ${items.length} items` };
    },
  },
  {
    id: 'extract',
    name: 'Extract',
    hint: 'Pulls out the values a JSONPath matches, e.g. $..email or $.menu[*].name.',
    destructive: true,
    params: [
      { id: 'path', label: 'JSONPath', type: 'text', default: '$..name' },
      { id: 'single', label: 'Unwrap a single match', type: 'boolean', default: true },
    ],
    run: (v, x) => {
      const m = runJsonPath(v, str(x, 'path'));
      return { value: m.length === 1 && p(x, 'single') ? m[0].value : m.map((r) => r.value), summary: `${m.length} matches` };
    },
  },
  {
    id: 'pick',
    name: 'Keep or drop fields',
    hint: 'Keeps only the listed fields, or drops them, in every object (or every item of a list).',
    destructive: true,
    params: [
      { id: 'mode', label: 'Mode', type: 'select', default: 'keep', options: [{ value: 'keep', label: 'Keep only these' }, { value: 'drop', label: 'Drop these' }] },
      { id: 'fields', label: 'Fields (one per line)', type: 'lines', default: 'id\nname' },
    ],
    run: (v, x) => {
      const fields = str(x, 'fields').split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
      const keep = p(x, 'mode') !== 'drop';
      const one = (o: Value): Value => {
        if (!isStruct(o)) return o;
        const r = struct();
        for (const k of Object.keys(o)) if (fields.includes(k) === keep) r[k] = o[k];
        return r;
      };
      return { value: Array.isArray(v) ? v.map(one) : one(v), summary: `${keep ? 'Kept' : 'Dropped'} ${fields.length} fields` };
    },
  },
  {
    id: 'sort-keys',
    name: 'Sort keys',
    hint: 'Orders object keys A–Z at every level (natural order puts item2 before item10).',
    destructive: false,
    params: [
      { id: 'order', label: 'Order', type: 'select', default: 'natural', options: [{ value: 'natural', label: 'Natural (A–Z, numbers by value)' }, { value: 'code', label: 'Code point (strict A–Z, a–z)' }] },
      { id: 'desc', label: 'Reverse (Z–A)', type: 'boolean', default: false },
    ],
    run: (v, x) => {
      const walk = (y: Value): Value => {
        if (Array.isArray(y)) return y.map(walk);
        if (!isStruct(y)) return y;
        let keys = sortedKeys(Object.keys(y), p(x, 'order') === 'code' ? true : 'natural');
        if (p(x, 'desc')) keys = keys.reverse();
        const o = struct();
        for (const k of keys) o[k] = walk(y[k]);
        return o;
      };
      return { value: walk(v), summary: 'Keys sorted' };
    },
  },
  {
    id: 'sort-items',
    name: 'Sort list items',
    hint: 'Orders a list by a field (numbers by value, text A–Z, empty last), or by the items themselves.',
    destructive: false,
    params: [
      { id: 'field', label: 'Sort by field (empty: the item)', type: 'text', default: '', placeholder: 'price' },
      { id: 'desc', label: 'Largest first', type: 'boolean', default: false },
    ],
    run: (v, x) => {
      const { items, put } = listOf(v);
      const f = str(x, 'field');
      const key = (it: Value) => (f ? getPath(it, f) : it);
      const rank = (a: Value | undefined) => (a === undefined || a === null ? 2 : typeof a === 'number' || typeof a === 'bigint' || a instanceof Decimal ? 0 : 1);
      const out = items.slice().sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        const r = rank(ka) - rank(kb);
        if (r) return r;
        let c = 0;
        if (rank(ka) === 0) c = Number(ka) - Number(kb);
        else if (rank(ka) === 1) c = (typeof ka === 'string' ? ka : stringify(ka!, { indent: 0 })).localeCompare(typeof kb === 'string' ? kb : stringify(kb!, { indent: 0 }), 'en', { numeric: true });
        return p(x, 'desc') ? -c : c;
      });
      return { value: put(out), summary: `Sorted ${out.length} items` };
    },
  },
  {
    id: 'cast',
    name: 'Change types',
    hint: 'Turns text such as "42", "true" or "" into numbers, yes/no or null, or anything into text. Limit it to a field or path (items.*.price).',
    destructive: true,
    params: [
      { id: 'to', label: 'Change to', type: 'select', default: 'auto', options: [{ value: 'auto', label: 'Detect: numbers, true/false, null' }, { value: 'number', label: 'Numbers' }, { value: 'boolean', label: 'true / false' }, { value: 'string', label: 'Text' }, { value: 'null-empty', label: 'Empty text → null' }] },
      { id: 'path', label: 'Only this field or path (empty: all)', type: 'text', default: '', placeholder: 'price or items.*.price' },
    ],
    run: (v, x) => {
      let n = 0;
      const to = (p(x, 'to') as CastTo) || 'auto';
      const pat = str(x, 'path');
      const out = mapLeaves(v, (leaf, path) => {
        if (!pathMatches(path, pat)) return leaf;
        const c = castValue(leaf, to);
        if (!deepEqual(c, leaf) || kindOf(c) !== kindOf(leaf)) n++;
        return c;
      });
      return { value: out, summary: `Changed ${n} values` };
    },
  },
  {
    id: 'rename',
    name: 'Rename keys',
    hint: 'Renames keys everywhere: one "old: new" per line.',
    destructive: false,
    params: [{ id: 'map', label: 'old: new (one per line)', type: 'lines', default: 'name: title' }],
    run: (v, x) => {
      const map = new Map<string, string>();
      for (const line of str(x, 'map').split('\n')) {
        const m = /^\s*(.+?)\s*(?::|=>|->)\s*(.+?)\s*$/.exec(line);
        if (m) map.set(m[1].replace(/^["']|["']$/g, ''), m[2].replace(/^["']|["']$/g, ''));
      }
      if (!map.size) throw new Error('Write each rename as old: new');
      const counter = { renamed: 0, collisions: 0 };
      const value = mapKeys(v, (k) => map.get(k) ?? k, counter);
      return { value, summary: `Renamed ${counter.renamed} keys${counter.collisions ? `; ${counter.collisions} clashed with an existing key and were left out` : ''}` };
    },
  },
  {
    id: 'casing',
    name: 'Key case',
    hint: 'Changes the case of every key: camelCase, snake_case, kebab-case, PascalCase or CONSTANT_CASE.',
    destructive: false,
    params: [
      {
        id: 'case',
        label: 'Case',
        type: 'select',
        default: 'camel',
        options: [
          { value: 'camel', label: 'camelCase' },
          { value: 'snake', label: 'snake_case' },
          { value: 'kebab', label: 'kebab-case' },
          { value: 'pascal', label: 'PascalCase' },
          { value: 'constant', label: 'CONSTANT_CASE' },
          { value: 'lower', label: 'lowercase' },
          { value: 'upper', label: 'UPPERCASE' },
        ],
      },
    ],
    run: (v, x) => {
      const counter = { renamed: 0, collisions: 0 };
      const value = mapKeys(v, (k) => toCase(k, (p(x, 'case') as Casing) || 'camel'), counter);
      return { value, summary: `Renamed ${counter.renamed} keys${counter.collisions ? `; ${counter.collisions} became the same as another key and were left out` : ''}` };
    },
  },
  {
    id: 'mask',
    name: 'Mask sensitive data',
    hint: 'Hides passwords, tokens, keys and card numbers by key name, and e-mails, card numbers (Luhn-checked), phone numbers and JWTs by their look.',
    destructive: true,
    params: [
      { id: 'keys', label: 'Keys to mask (one per line)', type: 'lines', default: SENSITIVE_KEYS.join('\n') },
      { id: 'values', label: 'Also find values', type: 'text', default: 'email,card,jwt', hint: 'Any of: email, card, jwt, phone' },
      { id: 'style', label: 'Style', type: 'select', default: 'partial', options: [{ value: 'partial', label: 'Partial (****1234)' }, { value: 'full', label: 'Full (********)' }, { value: 'redact', label: '[REDACTED]' }, { value: 'remove', label: 'Remove the key' }] },
    ],
    run: (v, x) => {
      const r = maskSensitive(
        v,
        str(x, 'keys').split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
        str(x, 'values').split(',').map((s) => s.trim()),
        (p(x, 'style') as MaskStyle) || 'partial',
      );
      return { value: r.value, summary: `Masked ${r.count} values` };
    },
  },
  {
    id: 'clean',
    name: 'Remove empty values',
    hint: 'Drops null, empty text, empty lists and empty objects (choose which).',
    destructive: true,
    params: [
      { id: 'nulls', label: 'null', type: 'boolean', default: true },
      { id: 'strings', label: 'Empty text', type: 'boolean', default: true },
      { id: 'containers', label: 'Empty lists and objects', type: 'boolean', default: true },
    ],
    run: (v, x) => {
      let n = 0;
      const empty = (y: Value) =>
        (p(x, 'nulls') && y === null) || (p(x, 'strings') && y === '') || (p(x, 'containers') && ((Array.isArray(y) && !y.length) || (isStruct(y) && !Object.keys(y).length)));
      const walk = (y: Value): Value => {
        if (Array.isArray(y)) {
          const out = y.map(walk).filter((z) => !(empty(z) && ++n));
          return out;
        }
        if (isStruct(y)) {
          const o = struct();
          for (const k of Object.keys(y)) {
            const z = walk(y[k]);
            if (empty(z)) n++;
            else o[k] = z;
          }
          return o;
        }
        return y;
      };
      return { value: walk(v), summary: `Removed ${n} empty values` };
    },
  },
];

export const transformById = (id: string) => TRANSFORMS.find((t) => t.id === id);

export const defaultParams = (t: TransformStep) => Object.fromEntries(t.params.map((p) => [p.id, p.default])) as Record<string, string | number | boolean>;

export const runTransform = (id: string, v: Value, params: Record<string, string | number | boolean> = {}): StepResult => {
  const t = transformById(id);
  if (!t) throw new Error(`Unknown transform ${id}`);
  return t.run(v, { ...defaultParams(t), ...params });
};
