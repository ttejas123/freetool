/*
 * Compares two JSON Schemas (old → new) and sorts each difference by impact on data that was
 * valid before: "breaking" (some old data is now rejected), "warning" (may break readers, e.g. a
 * field that is no longer described) or "safe" (only accepts more). Local $refs are followed.
 */
export type Impact = 'breaking' | 'warning' | 'safe';

export interface SchemaChange {
  impact: Impact;
  path: string;
  message: string;
}

type S = Record<string, unknown>;

const resolve = (root: S, s: unknown, depth = 0): S => {
  if (!s || typeof s !== 'object') return s === false ? { not: {} } : {};
  const o = s as S;
  if (typeof o.$ref === 'string' && o.$ref.startsWith('#') && depth < 20) {
    let cur: unknown = root;
    for (const p of o.$ref.slice(1).split('/').filter(Boolean)) cur = cur && typeof cur === 'object' ? (cur as S)[decodeURIComponent(p).replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
    return resolve(root, cur, depth + 1);
  }
  return o;
};

const types = (s: S): Set<string> | null => {
  if (s.type === undefined) return null;
  const t = new Set(Array.isArray(s.type) ? (s.type as string[]) : [s.type as string]);
  if (t.has('number')) t.add('integer');
  return t;
};

const BOUNDS: [string, 'min' | 'max'][] = [
  ['minLength', 'min'],
  ['maxLength', 'max'],
  ['minimum', 'min'],
  ['maximum', 'max'],
  ['exclusiveMinimum', 'min'],
  ['exclusiveMaximum', 'max'],
  ['minItems', 'min'],
  ['maxItems', 'max'],
  ['minProperties', 'min'],
  ['maxProperties', 'max'],
];

export const diffSchemas = (oldS: unknown, newS: unknown): SchemaChange[] => {
  const out: SchemaChange[] = [];
  const ra = (oldS && typeof oldS === 'object' ? oldS : {}) as S;
  const rb = (newS && typeof newS === 'object' ? newS : {}) as S;
  const seen = new Set<string>();
  const add = (impact: Impact, path: string, message: string) => out.push({ impact, path: path || '#', message });

  const walk = (a0: unknown, b0: unknown, path: string, depth: number) => {
    if (depth > 60 || out.length > 2000) return;
    const a = resolve(ra, a0);
    const b = resolve(rb, b0);
    const key = `${path}|${JSON.stringify(a).length}|${JSON.stringify(b).length}`;
    if (seen.has(key)) return;
    seen.add(key);

    const ta = types(a);
    const tb = types(b);
    if (ta && tb) {
      for (const t of ta) if (!tb.has(t) && !(t === 'integer' && tb.has('number'))) add('breaking', path, `Type "${t}" is no longer allowed`);
      for (const t of tb) if (!ta.has(t) && !(t === 'integer' && ta.has('number'))) add('safe', path, `Type "${t}" is now allowed too`);
    } else if (!ta && tb) add('breaking', path, `Now limited to type ${[...tb].filter((t) => t !== 'integer' || !tb.has('number')).join(' or ')}`);
    else if (ta && !tb) add('safe', path, 'Any type is now allowed');

    if (Array.isArray(a.enum) || Array.isArray(b.enum)) {
      const ea = Array.isArray(a.enum) ? a.enum.map((x) => JSON.stringify(x)) : null;
      const eb = Array.isArray(b.enum) ? b.enum.map((x) => JSON.stringify(x)) : null;
      if (ea && eb) {
        for (const x of ea) if (!eb.includes(x)) add('breaking', path, `Allowed value ${x} was removed`);
        for (const x of eb) if (!ea.includes(x)) add('warning', path, `New allowed value ${x} (readers may not handle it)`);
      } else if (!ea && eb) add('breaking', path, `Now limited to the values ${eb.join(', ')}`);
      else add('safe', path, 'Values are no longer limited to a list');
    }
    if (JSON.stringify(a.const) !== JSON.stringify(b.const)) {
      if (b.const !== undefined) add('breaking', path, `Must now be exactly ${JSON.stringify(b.const)}`);
      else add('safe', path, 'No longer has to be one fixed value');
    }

    for (const [k, dir] of BOUNDS) {
      const x = typeof a[k] === 'number' ? (a[k] as number) : undefined;
      const y = typeof b[k] === 'number' ? (b[k] as number) : undefined;
      if (x === y) continue;
      const tighter = y !== undefined && (x === undefined || (dir === 'min' ? y > x : y < x));
      if (tighter) add('breaking', path, `${k} ${x === undefined ? 'added' : `changed from ${x}`} to ${y}`);
      else add('safe', path, `${k} ${y === undefined ? `removed (was ${x})` : `relaxed from ${x} to ${y}`}`);
    }
    if (a.pattern !== b.pattern) {
      if (b.pattern) add('breaking', path, a.pattern ? `Pattern changed to ${b.pattern}` : `Pattern ${b.pattern} added`);
      else add('safe', path, 'Pattern removed');
    }
    if (a.format !== b.format) {
      if (b.format) add('breaking', path, a.format ? `Format changed from ${a.format} to ${b.format}` : `Format ${b.format} added`);
      else add('safe', path, `Format ${a.format} removed`);
    }
    if (a.multipleOf !== b.multipleOf && b.multipleOf !== undefined) add('breaking', path, `multipleOf is now ${b.multipleOf}`);

    // objects
    const pa = (a.properties ?? {}) as S;
    const pb = (b.properties ?? {}) as S;
    const reqA = new Set(Array.isArray(a.required) ? (a.required as string[]) : []);
    const reqB = new Set(Array.isArray(b.required) ? (b.required as string[]) : []);
    const closedA = a.additionalProperties === false;
    const closedB = b.additionalProperties === false;
    for (const k of Object.keys(pa)) {
      const p = `${path}/properties/${k}`;
      if (!Object.prototype.hasOwnProperty.call(pb, k)) add(closedB ? 'breaking' : 'warning', p, closedB ? `Property "${k}" was removed and extra properties are not allowed` : `Property "${k}" is no longer described`);
      else walk(pa[k], pb[k], p, depth + 1);
    }
    for (const k of Object.keys(pb)) if (!Object.prototype.hasOwnProperty.call(pa, k)) add(reqB.has(k) ? 'breaking' : 'safe', `${path}/properties/${k}`, reqB.has(k) ? `New required property "${k}"` : `New optional property "${k}"`);
    for (const k of reqB) if (!reqA.has(k) && Object.prototype.hasOwnProperty.call(pa, k)) add('breaking', `${path}/properties/${k}`, `Property "${k}" is now required`);
    for (const k of reqA) if (!reqB.has(k)) add('warning', `${path}/properties/${k}`, `Property "${k}" is no longer required (readers may get data without it)`);
    if (!closedA && closedB) add('breaking', path, 'Extra properties are no longer allowed');
    if (closedA && !closedB) add('safe', path, 'Extra properties are now allowed');

    // lists
    if (a.items !== undefined || b.items !== undefined) {
      if (Array.isArray(a.items) || Array.isArray(b.items)) {
        if (JSON.stringify(a.items) !== JSON.stringify(b.items)) add('warning', `${path}/items`, 'Tuple items changed; review them by hand');
      } else walk(a.items ?? {}, b.items ?? {}, `${path}/items`, depth + 1);
    }
    if (!a.uniqueItems && b.uniqueItems) add('breaking', path, 'Items must now be unique');
    for (const comb of ['oneOf', 'anyOf', 'allOf'] as const) if (JSON.stringify(a[comb]) !== JSON.stringify(b[comb])) add('warning', `${path}/${comb}`, `${comb} changed; review it by hand`);
  };
  walk(ra, rb, '', 0);
  const order: Record<Impact, number> = { breaking: 0, warning: 1, safe: 2 };
  return out.sort((x, y) => order[x.impact] - order[y.impact]);
};
