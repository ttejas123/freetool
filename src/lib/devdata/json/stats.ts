/*
 * Analytics for a document: sizes, counts, depth, type mix, nulls, duplicate keys (from the
 * parser) and schema inconsistencies (the same field with different types, or missing in some
 * items of a list).
 */
import { isStruct, kindOf, type Kind, type Value } from '../value';
import type { Duplicate } from './parse';
import { pointerAppend } from './pointer';
import { stringify } from './stringify';

export interface Inconsistency {
  /** Path pattern with [*] for list items, e.g. /items/[*]/price */
  path: string;
  kind: 'mixed-types' | 'sometimes-missing' | 'sometimes-null';
  detail: string;
  types: Partial<Record<Kind, number>>;
}

export interface DocStats {
  bytes: number;
  minifiedBytes: number;
  prettyBytes: number;
  objects: number;
  arrays: number;
  properties: number;
  maxDepth: number;
  types: Record<Kind, number>;
  nulls: number;
  emptyStrings: number;
  emptyContainers: number;
  longestString: number;
  largestArray: { pointer: string; length: number } | null;
  duplicates: Duplicate[];
  topKeys: { key: string; count: number }[];
  inconsistencies: Inconsistency[];
  /** Nodes counted (values of any kind). */
  nodes: number;
}

const utf8Length = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n++;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
};

export const byteLength = utf8Length;

export const docStats = (value: Value, text: string, duplicates: Duplicate[] = []): DocStats => {
  const types: Record<Kind, number> = { object: 0, array: 0, string: 0, number: 0, integer: 0, boolean: 0, null: 0, binary: 0, date: 0 };
  const keyCount = new Map<string, number>();
  let properties = 0;
  let maxDepth = 0;
  let emptyStrings = 0;
  let emptyContainers = 0;
  let longestString = 0;
  let nodes = 0;
  let largestArray: DocStats['largestArray'] = null;
  // pattern path → field → kinds seen, and how many parent objects there were
  const shapes = new Map<string, { parents: number; fields: Map<string, Map<Kind, number>> }>();

  const walk = (v: Value, ptr: string, pattern: string, depth: number) => {
    nodes++;
    if (depth > maxDepth) maxDepth = depth;
    const k = kindOf(v);
    types[k]++;
    if (k === 'string') {
      const len = (v as string).length;
      if (!len) emptyStrings++;
      if (len > longestString) longestString = len;
    } else if (Array.isArray(v)) {
      if (!v.length) emptyContainers++;
      if (!largestArray || v.length > largestArray.length) largestArray = { pointer: ptr, length: v.length };
      v.forEach((x, i) => walk(x, `${ptr}/${i}`, `${pattern}/[*]`, depth + 1));
    } else if (isStruct(v)) {
      const keys = Object.keys(v);
      if (!keys.length) emptyContainers++;
      properties += keys.length;
      let shape = shapes.get(pattern);
      if (!shape) shapes.set(pattern, (shape = { parents: 0, fields: new Map() }));
      shape.parents++;
      for (const key of keys) {
        keyCount.set(key, (keyCount.get(key) ?? 0) + 1);
        let f = shape.fields.get(key);
        if (!f) shape.fields.set(key, (f = new Map()));
        const ck = kindOf(v[key]);
        f.set(ck, (f.get(ck) ?? 0) + 1);
        walk(v[key], pointerAppend(ptr, key), pointerAppend(pattern, key), depth + 1);
      }
    }
  };
  walk(value, '', '', 0);

  const inconsistencies: Inconsistency[] = [];
  for (const [pattern, shape] of shapes) {
    // only shapes that repeat (list items) can be inconsistent
    if (shape.parents < 2 || !pattern.includes('[*]')) continue;
    for (const [field, kinds] of shape.fields) {
      const path = pointerAppend(pattern, field);
      const t = Object.fromEntries(kinds) as Partial<Record<Kind, number>>;
      const seen = [...kinds.values()].reduce((a, b) => a + b, 0);
      const nonNull = [...kinds.keys()].filter((x) => x !== 'null');
      const numeric = nonNull.every((x) => x === 'integer' || x === 'number');
      if (nonNull.length > 1 && !numeric) inconsistencies.push({ path, kind: 'mixed-types', detail: `${nonNull.join(', ')} in different items`, types: t });
      else if (kinds.has('null') && nonNull.length) inconsistencies.push({ path, kind: 'sometimes-null', detail: `null in ${kinds.get('null')} of ${seen} items`, types: t });
      if (seen < shape.parents) inconsistencies.push({ path, kind: 'sometimes-missing', detail: `missing in ${shape.parents - seen} of ${shape.parents} items`, types: t });
    }
  }

  const minified = stringify(value, { indent: 0 });
  return {
    bytes: utf8Length(text),
    minifiedBytes: utf8Length(minified),
    prettyBytes: utf8Length(stringify(value, { indent: 2 })),
    objects: types.object,
    arrays: types.array,
    properties,
    maxDepth,
    types,
    nulls: types.null,
    emptyStrings,
    emptyContainers,
    longestString,
    largestArray,
    duplicates,
    topKeys: [...keyCount].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([key, count]) => ({ key, count })),
    inconsistencies: inconsistencies.slice(0, 200),
    nodes,
  };
};

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);
