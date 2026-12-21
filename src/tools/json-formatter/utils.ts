/* JSON helpers: parse with a clear error, repair, format, stats, path queries and conversions. */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface ParseError {
  message: string;
  line: number;
  column: number;
  /** The line with the problem and a caret under it. */
  snippet: string;
}

/** Line and column (1-based) for a character offset. */
export const lineCol = (text: string, offset: number) => {
  const before = text.slice(0, Math.max(0, offset));
  const line = before.split('\n').length;
  const column = offset - before.lastIndexOf('\n');
  return { line, column };
};

/**
 * Find where JSON first goes wrong and why. Browsers word (and place) parse errors differently,
 * and newer Chrome leaves the position out, so this small scanner gives the same answer everywhere.
 */
export const locateError = (text: string): { offset: number; message: string } => {
  let i = 0;
  const n = text.length;
  const ws = () => {
    while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++;
  };
  const fail = (message: string): never => {
    throw { offset: i, message };
  };
  const what = () => (i >= n ? 'the end' : `“${text[i]}”`);
  const str = () => {
    i++;
    while (i < n && text[i] !== '"') {
      if (text[i] === '\\') {
        i++;
        if (!/["\\/bfnrtu]/.test(text[i] ?? '')) fail('Unknown escape after \\');
        if (text[i] === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail('\\u needs 4 hex digits');
          i += 4;
        }
      } else if (text.charCodeAt(i) < 32) fail(text[i] === '\n' ? 'Text in quotes can’t run onto a new line (use \\n)' : 'Control character inside text');
      i++;
    }
    if (i >= n) fail('Text is missing its closing "');
    i++;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') return void i++;
      for (;;) {
        ws();
        if (text[i] === "'") fail('Keys need double quotes, not single quotes');
        if (text[i] === '}') fail('Remove the comma before }');
        if (text[i] !== '"') fail(/[A-Za-z_$]/.test(text[i] ?? '') ? 'Keys need double quotes' : `Expected a key in double quotes, found ${what()}`);
        str();
        ws();
        if (text[i] !== ':') fail(`Expected : after the key, found ${what()}`);
        i++;
        value();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') return void i++;
        fail(i >= n ? 'An object is not closed: add }' : text[i] === '"' ? 'Missing a comma between items' : `Expected , or } but found ${what()}`);
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') return void i++;
      for (;;) {
        ws();
        if (text[i] === ']') fail('Remove the comma before ]');
        value();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') return void i++;
        fail(i >= n ? 'A list is not closed: add ]' : /["\d[{tfn-]/.test(text[i]) ? 'Missing a comma between items' : `Expected , or ] but found ${what()}`);
      }
    }
    if (c === '"') return str();
    if (c === "'") fail('Text needs double quotes, not single quotes');
    const num = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
    num.lastIndex = i;
    if (num.test(text) && num.lastIndex > i) return void (i = num.lastIndex);
    for (const w of ['true', 'false', 'null']) if (text.startsWith(w, i)) return void (i += w.length);
    if (c === '/' ) fail('Comments aren’t allowed in JSON');
    const word = text.slice(i).match(/^[A-Za-z_$][\w$]*/)?.[0];
    if (word) fail(word === 'True' || word === 'False' || word === 'None' ? `${word} is Python: use ${word === 'None' ? 'null' : word.toLowerCase()}` : word === 'undefined' || word === 'NaN' ? `${word} isn’t allowed: use null` : `Unexpected word “${word}”: text needs double quotes`);
    fail(i >= n ? 'The JSON ends too early' : `Unexpected ${what()}`);
  };
  try {
    value();
    ws();
    if (i < n) fail(`Extra text after the end: ${what()}`);
    return { offset: n, message: 'Invalid JSON' };
  } catch (e) {
    return e as { offset: number; message: string };
  }
};

export const parseJson = (text: string): { value: Json; error: null } | { value: null; error: ParseError } => {
  try {
    return { value: JSON.parse(text) as Json, error: null };
  } catch {
    const { offset, message } = locateError(text);
    const { line, column } = lineCol(text, Math.min(text.length, offset));
    const src = text.split('\n')[line - 1] ?? '';
    const start = Math.max(0, column - 40);
    const shown = src.slice(start, start + 80);
    return { value: null, error: { message, line, column, snippet: `${shown}\n${' '.repeat(Math.max(0, column - 1 - start))}^` } };
  }
};

/**
 * Turn "almost JSON" into JSON: comments, single quotes, unquoted keys, trailing commas,
 * Python True/False/None, undefined/NaN/Infinity. Strings are left alone.
 */
export const repairJson = (text: string): string => {
  let out = '';
  let i = 0;
  const n = text.length;
  const bare = /[A-Za-z_$][\w$]*/y;
  while (i < n) {
    const c = text[i];
    // strings (double or single quoted) are copied, single quotes become double
    if (c === '"' || c === "'") {
      const q = c;
      let s = '';
      i++;
      while (i < n && text[i] !== q) {
        if (text[i] === '\\' && i + 1 < n) {
          s += text[i] + text[i + 1];
          i += 2;
          continue;
        }
        if (q === "'" && text[i] === '"') s += '\\"';
        else if (text[i] === '\n') s += '\\n';
        else s += text[i];
        i++;
      }
      i++;
      out += `"${q === "'" ? s.replace(/\\'/g, "'") : s}"`;
      continue;
    }
    // comments
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    // trailing commas
    if (c === ',') {
      let j = i + 1;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === '}' || text[j] === ']') {
        i++;
        continue;
      }
    }
    // bare words: keys get quotes, Python / JS values become JSON
    bare.lastIndex = i;
    const m = bare.exec(text);
    if (m && (i === 0 || !/[\w$.]/.test(text[i - 1]))) {
      const w = m[0];
      let j = i + w.length;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === ':') out += `"${w}"`;
      else out += w === 'True' ? 'true' : w === 'False' ? 'false' : w === 'None' || w === 'undefined' || w === 'NaN' || w === 'Infinity' ? 'null' : w;
      i += w.length;
      continue;
    }
    out += c;
    i++;
  }
  return out.trim();
};

/** Copy with object keys in A–Z order (deep). */
export const sortKeys = (v: Json): Json => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o: { [k: string]: Json } = {};
    for (const k of Object.keys(v).sort((a, b) => a.localeCompare(b))) o[k] = sortKeys(v[k]);
    return o;
  }
  return v;
};

export type Indent = '2' | '4' | 'tab';
export const formatJson = (v: Json, indent: Indent, sorted: boolean) => JSON.stringify(sorted ? sortKeys(v) : v, null, indent === 'tab' ? '\t' : Number(indent));
export const minifyJson = (v: Json, sorted: boolean) => JSON.stringify(sorted ? sortKeys(v) : v);

export interface Stats {
  objects: number;
  arrays: number;
  keys: number;
  strings: number;
  numbers: number;
  booleans: number;
  nulls: number;
  depth: number;
}
export const stats = (v: Json): Stats => {
  const s: Stats = { objects: 0, arrays: 0, keys: 0, strings: 0, numbers: 0, booleans: 0, nulls: 0, depth: 0 };
  const walk = (x: Json, d: number) => {
    if (d > s.depth) s.depth = d;
    if (Array.isArray(x)) {
      s.arrays++;
      x.forEach((y) => walk(y, d + 1));
    } else if (x && typeof x === 'object') {
      s.objects++;
      for (const k of Object.keys(x)) {
        s.keys++;
        walk(x[k], d + 1);
      }
    } else if (typeof x === 'string') s.strings++;
    else if (typeof x === 'number') s.numbers++;
    else if (typeof x === 'boolean') s.booleans++;
    else s.nulls++;
  };
  walk(v, 0);
  return s;
};

/** A path like users[0].name or $.users[*].email (keys with odd characters: ["my key"]). */
const tokens = (path: string): (string | number | '*')[] => {
  const out: (string | number | '*')[] = [];
  const re = /\.?([A-Za-z_$][\w$-]*)|\[(\d+|\*)\]|\["((?:[^"\\]|\\.)*)"\]|\.\*/g;
  const p = path.trim().replace(/^\$/, '');
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(p))) {
    if (m.index !== last) throw new Error(`Can’t read the path near “${p.slice(last, last + 12)}”`);
    last = re.lastIndex;
    if (m[1] !== undefined) out.push(m[1]);
    else if (m[2] !== undefined) out.push(m[2] === '*' ? '*' : Number(m[2]));
    else if (m[3] !== undefined) out.push(JSON.parse(`"${m[3]}"`));
    else out.push('*');
  }
  if (last !== p.length) throw new Error(`Can’t read the path near “${p.slice(last, last + 12)}”`);
  return out;
};

/** Values at a path; [*] or .* fans out over every item. */
export const query = (v: Json, path: string): Json[] => {
  let cur: Json[] = [v];
  for (const t of tokens(path)) {
    const next: Json[] = [];
    for (const x of cur) {
      if (t === '*') {
        if (Array.isArray(x)) next.push(...x);
        else if (x && typeof x === 'object') next.push(...Object.values(x));
      } else if (typeof t === 'number') {
        if (Array.isArray(x) && t < x.length) next.push(x[t]);
      } else if (x && typeof x === 'object' && !Array.isArray(x) && t in x) next.push(x[t]);
    }
    cur = next;
  }
  return cur;
};

/** Path for a key under a parent path, quoting keys that aren't plain words. */
export const childPath = (parent: string, key: string | number) =>
  typeof key === 'number' ? `${parent}[${key}]` : /^[A-Za-z_$][\w$]*$/.test(key) ? (parent ? `${parent}.${key}` : key) : `${parent}["${key.replace(/"/g, '\\"')}"]`;

/* ---------- conversions ---------- */

const pascal = (s: string) => s.replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, __, c: string) => c.toUpperCase()).replace(/^[^A-Za-z]+/, '') || 'Item';
const safeKey = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

/** TypeScript types that describe the JSON. Arrays of objects are merged; missing keys become optional. */
export const toTypeScript = (v: Json, rootName = 'Root'): string => {
  const defs: string[] = [];
  const used = new Set<string>();
  const name = (base: string) => {
    let n = pascal(base);
    let i = 2;
    while (used.has(n)) n = `${pascal(base)}${i++}`;
    used.add(n);
    return n;
  };
  const typeOf = (x: Json[], hint: string): string => {
    const kinds = new Set<string>();
    const objects: { [k: string]: Json }[] = [];
    const arrays: Json[] = [];
    for (const y of x) {
      if (y === null) kinds.add('null');
      else if (Array.isArray(y)) {
        arrays.push(...y);
        kinds.add('array');
      }
      else if (typeof y === 'object') objects.push(y);
      else kinds.add(typeof y);
    }
    const parts: string[] = [];
    if (objects.length) parts.push(objectType(objects, hint));
    if (kinds.has('array')) {
      const inner = arrays.length ? typeOf(arrays, hint.replace(/s$/, '') || hint) : 'unknown';
      parts.push(inner.includes('|') ? `(${inner})[]` : `${inner}[]`);
    }
    for (const k of ['string', 'number', 'boolean', 'null']) if (kinds.has(k)) parts.push(k);
    return parts.join(' | ') || 'unknown';
  };
  const objectType = (objs: { [k: string]: Json }[], hint: string): string => {
    const n = name(hint);
    const keys: string[] = [];
    for (const o of objs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
    const lines = keys.map((k) => {
      const vals = objs.filter((o) => k in o).map((o) => o[k]);
      const optional = vals.length < objs.length ? '?' : '';
      return `  ${safeKey(k)}${optional}: ${typeOf(vals, k)};`;
    });
    defs.push(`export interface ${n} {\n${lines.join('\n')}\n}`);
    return n;
  };
  const root = typeOf([v], rootName);
  if (!(v && typeof v === 'object' && !Array.isArray(v))) defs.push(`export type ${pascal(rootName)} = ${root};`);
  return defs.reverse().join('\n\n');
};

/** CSV for an array of objects (nested values flattened as a.b, arrays as JSON). */
export const toCsv = (v: Json): string => {
  const rows = Array.isArray(v) ? v : [v];
  const flat = rows.map((r) => {
    const o: Record<string, string> = {};
    const walk = (x: Json, p: string) => {
      if (x && typeof x === 'object' && !Array.isArray(x)) for (const k of Object.keys(x)) walk(x[k], p ? `${p}.${k}` : k);
      else o[p || 'value'] = x === null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x);
    };
    walk(r, '');
    return o;
  });
  const cols: string[] = [];
  for (const r of flat) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  const cell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [cols.map(cell).join(','), ...flat.map((r) => cols.map((c) => cell(r[c] ?? '')).join(','))].join('\n');
};

/** YAML (block style). */
export const toYaml = (v: Json): string => {
  const scalar = (x: Json): string => {
    if (x === null) return 'null';
    if (typeof x === 'string') return x === '' || /^[\s]|[\s]$|[:#\-?{}[\],&*!|>'"%@`]|^(true|false|null|yes|no|on|off|~)$/i.test(x) || /^[\d.+-]/.test(x) || x.includes('\n') ? JSON.stringify(x) : x;
    return String(x);
  };
  const walk = (x: Json, pad: string): string => {
    if (Array.isArray(x)) {
      if (!x.length) return '[]';
      return x
        .map((y) => {
          if (y && typeof y === 'object' && (Array.isArray(y) ? y.length : Object.keys(y).length)) {
            const inner = walk(y, pad + '  ');
            return `${pad}- ${inner.trimStart()}`;
          }
          return `${pad}- ${y && typeof y === 'object' ? (Array.isArray(y) ? '[]' : '{}') : scalar(y)}`;
        })
        .join('\n');
    }
    if (x && typeof x === 'object') {
      const keys = Object.keys(x);
      if (!keys.length) return '{}';
      return keys
        .map((k) => {
          const y = x[k];
          const key = /^[\w-]+$/.test(k) ? k : JSON.stringify(k);
          if (y && typeof y === 'object' && (Array.isArray(y) ? y.length : Object.keys(y).length)) return `${pad}${key}:\n${walk(y, pad + '  ')}`;
          return `${pad}${key}: ${y && typeof y === 'object' ? (Array.isArray(y) ? '[]' : '{}') : scalar(y)}`;
        })
        .join('\n');
    }
    return pad + scalar(x);
  };
  return walk(v, '');
};

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);

export const SAMPLE = `{
  "shop": "Freetool Coffee",
  "open": true,
  "rating": 4.8,
  "address": { "city": "Pune", "pin": "411001" },
  "menu": [
    { "id": 1, "name": "Flat white", "price": 180, "tags": ["hot", "milk"] },
    { "id": 2, "name": "Cold brew", "price": 220, "tags": ["cold"], "seasonal": true },
    { "id": 3, "name": "Masala chai", "price": 90, "tags": [] }
  ],
  "manager": null
}`;
