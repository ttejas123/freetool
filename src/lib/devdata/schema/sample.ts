/*
 * Example data from a JSON Schema. const, enum, examples and default are used first; otherwise a
 * value is made that meets the type, format, length and range. Realistic text (names, e-mails,
 * cities, prices…) comes from the Random Data Generator's makers when the caller passes them in
 * (`fake`); without it, plain placeholders are used. Local $ref is followed with a depth limit.
 */
import { struct, adopt, type Value } from '../value';

type S = Record<string, unknown>;

export interface SampleOptions {
  /** Items per list (within minItems / maxItems). */
  items?: number;
  /** Fill optional properties too. */
  optional?: boolean;
  seed?: number;
  /** Realistic value for a field name and format (from the Random Data Generator), or undefined. */
  fake?: (hint: { key: string; format?: string; type: string; row: number }) => unknown;
  maxDepth?: number;
}

const rng = (seed: number) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const resolve = (root: S, ref: string): S | null => {
  if (!ref.startsWith('#')) return null;
  let cur: unknown = root;
  for (const p of ref.slice(1).split('/').filter(Boolean)) {
    const k = decodeURIComponent(p).replace(/~1/g, '/').replace(/~0/g, '~');
    if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, k)) return null;
    cur = (cur as S)[k];
  }
  return cur && typeof cur === 'object' ? (cur as S) : null;
};

const FORMAT_SAMPLE: Record<string, string> = {
  'date-time': '2024-05-01T09:30:00Z',
  date: '2024-05-01',
  time: '09:30:00Z',
  email: 'ada@example.com',
  'idn-email': 'ada@example.com',
  hostname: 'example.com',
  'idn-hostname': 'example.com',
  ipv4: '192.0.2.10',
  ipv6: '2001:db8::10',
  uri: 'https://example.com/',
  'uri-reference': '/path',
  iri: 'https://example.com/',
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  duration: 'P3D',
  'json-pointer': '/a/b',
  regex: '^a+$',
};

export const sampleFromSchema = (schema: unknown, o: SampleOptions = {}): Value => {
  const root = (schema && typeof schema === 'object' ? schema : {}) as S;
  const rand = rng(o.seed ?? 7);
  const maxDepth = o.maxDepth ?? 12;
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];

  const gen = (s0: unknown, key: string, depth: number, row: number): Value => {
    if (s0 === true || s0 === undefined) return null;
    if (s0 === false || !s0 || typeof s0 !== 'object') return null;
    let s = s0 as S;
    if (typeof s.$ref === 'string') {
      if (depth > maxDepth) return null;
      const r = resolve(root, s.$ref);
      if (!r) return null;
      s = { ...r, ...Object.fromEntries(Object.entries(s).filter(([k]) => k !== '$ref')) };
    }
    if ('const' in s) return adopt(s.const);
    if (Array.isArray(s.enum) && s.enum.length) return adopt(pick(s.enum));
    if (Array.isArray(s.examples) && s.examples.length) return adopt(s.examples[0]);
    if ('default' in s) return adopt(s.default);
    if (Array.isArray(s.allOf)) {
      const merged: S = {};
      for (const part of s.allOf) {
        const p = (typeof part === 'object' && part && typeof (part as S).$ref === 'string' ? resolve(root, (part as S).$ref as string) : part) as S;
        if (!p) continue;
        for (const [k, v] of Object.entries(p)) {
          if (k === 'properties') merged.properties = { ...(merged.properties as S), ...(v as S) };
          else if (k === 'required') merged.required = [...((merged.required as string[]) ?? []), ...(v as string[])];
          else merged[k] = v;
        }
      }
      return gen({ ...s, ...merged, allOf: undefined }, key, depth + 1, row);
    }
    if (Array.isArray(s.oneOf) && s.oneOf.length) return gen(s.oneOf[0], key, depth + 1, row);
    if (Array.isArray(s.anyOf) && s.anyOf.length) return gen(s.anyOf.find((x) => (x as S)?.type !== 'null') ?? s.anyOf[0], key, depth + 1, row);
    let type = s.type as string | string[] | undefined;
    if (Array.isArray(type)) type = type.find((t) => t !== 'null') ?? type[0];
    if (!type) type = s.properties ? 'object' : s.items ? 'array' : 'string';
    switch (type) {
      case 'null':
        return null;
      case 'boolean':
        return rand() < 0.5;
      case 'integer':
      case 'number': {
        const f = o.fake?.({ key, format: s.format as string | undefined, type, row });
        let min = typeof s.minimum === 'number' ? s.minimum : typeof s.exclusiveMinimum === 'number' ? s.exclusiveMinimum + (type === 'integer' ? 1 : 0.01) : 0;
        let max = typeof s.maximum === 'number' ? s.maximum : typeof s.exclusiveMaximum === 'number' ? s.exclusiveMaximum - (type === 'integer' ? 1 : 0.01) : min + 1000;
        if (max < min) [min, max] = [max, min];
        let n = typeof f === 'number' && f >= min && f <= max ? f : min + rand() * (max - min);
        if (type === 'integer') n = Math.round(n);
        else n = Math.round(n * 100) / 100;
        if (typeof s.multipleOf === 'number' && s.multipleOf > 0) n = Math.max(min, Math.round(n / s.multipleOf) * s.multipleOf);
        return n;
      }
      case 'string': {
        const min = typeof s.minLength === 'number' ? s.minLength : 0;
        const max = typeof s.maxLength === 'number' ? s.maxLength : 200;
        const fmt = typeof s.format === 'string' ? s.format : undefined;
        // a pattern decides the shape of the text, so realistic values are not used there
        const fake = typeof s.pattern === 'string' ? undefined : o.fake?.({ key, format: fmt, type, row });
        let t = typeof fake === 'string' ? fake : fmt && FORMAT_SAMPLE[fmt] ? FORMAT_SAMPLE[fmt] : typeof s.pattern === 'string' ? '' : `${key || 'text'} ${row + 1}`;
        if (typeof s.pattern === 'string' && !(typeof fake === 'string')) t = patternSample(s.pattern) ?? t;
        while (t.length < min) t += 'x';
        if (t.length > max) t = t.slice(0, max);
        return t;
      }
      case 'array': {
        const minI = typeof s.minItems === 'number' ? s.minItems : 0;
        const maxI = typeof s.maxItems === 'number' ? s.maxItems : Infinity;
        const n = depth > maxDepth ? minI : Math.max(minI, Math.min(maxI, o.items ?? 2));
        const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? (s.items as unknown[]) : [];
        const out: Value[] = [];
        for (let i = 0; i < n; i++) out.push(gen(i < prefix.length ? prefix[i] : Array.isArray(s.items) ? (s.additionalItems ?? {}) : s.items, key.replace(/s$/, ''), depth + 1, i));
        if (s.uniqueItems) return out.filter((x, i) => out.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
        return out;
      }
      case 'object':
      default: {
        const out = struct();
        const props = (s.properties ?? {}) as S;
        const req = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
        for (const k of Object.keys(props)) {
          if (depth > maxDepth && !req.has(k)) continue;
          if (req.has(k) || o.optional !== false) out[k] = gen(props[k], k, depth + 1, row);
        }
        for (const k of req) if (!(k in out)) out[k] = gen({}, k, depth + 1, row);
        return out;
      }
    }
  };
  return gen(root, 'root', 0, 0);
};

/** A string for simple patterns (literal text, classes, fixed counts); null when unsure. */
const patternSample = (p: string): string | null => {
  let src = p.replace(/^\^/, '').replace(/\$$/, '');
  if (src.length > 120 || /[|()]/.test(src)) return null;
  let out = '';
  const cls = (c: string) => (c === '\\d' || c === '[0-9]' ? '7' : c === '\\w' ? 'a' : c.startsWith('[') ? (/[A-Z]/.test(c) && !/[a-z]/.test(c) ? 'A' : /a-z/.test(c) ? 'a' : /0-9/.test(c) ? '5' : c[1] ?? 'a') : c.replace(/^\\/, ''));
  while (src) {
    const m = /^(\\[dws]|\[[^\]]*\]|\\.|.)(\{(\d+)(,(\d*))?\}|[+*?])?/.exec(src);
    if (!m) return null;
    const ch = cls(m[1]);
    const n = m[3] ? Number(m[3]) : m[2] === '+' ? 1 : m[2] === '*' || m[2] === '?' ? 0 : 1;
    out += ch.repeat(n);
    src = src.slice(m[0].length);
  }
  try {
    return new RegExp(p, 'u').test(out) ? out : null;
  } catch {
    return null;
  }
};
