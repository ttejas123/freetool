/*
 * Immutable edits on a document by JSON Pointer: set, insert, remove, duplicate, rename, move
 * (array reordering). Each returns a new root and shares untouched branches, so undo is cheap.
 * Keys are always set as own data on null-prototype records (no prototype pollution).
 */
import { clone, isStruct, struct, type Struct, type Value } from '../value';
import { parsePointer } from './pointer';

const copyContainer = (v: Value): Value[] | Struct => {
  if (Array.isArray(v)) return v.slice();
  if (isStruct(v)) {
    const o = struct();
    for (const k of Object.keys(v)) o[k] = v[k];
    return o;
  }
  throw new Error('This path does not point inside a list or object');
};

/** Rebuilds the path to `segs` and lets `fn` change the parent copy. */
const update = (root: Value, segs: string[], fn: (parent: Value[] | Struct, key: string) => void): Value => {
  if (!segs.length) throw new Error('This needs a path inside the document');
  const rec = (node: Value, i: number): Value => {
    const c = copyContainer(node);
    const key = segs[i];
    if (i === segs.length - 1) {
      fn(c, key);
      return c;
    }
    const child = Array.isArray(c) ? c[index(c, key)] : Object.prototype.hasOwnProperty.call(c, key) ? c[key] : undefined;
    if (child === undefined) throw new Error(`Nothing at ${'/' + segs.slice(0, i + 1).join('/')}`);
    if (Array.isArray(c)) c[index(c, key)] = rec(child, i + 1);
    else c[key] = rec(child, i + 1);
    return c;
  };
  return rec(root, 0);
};

const index = (arr: Value[], key: string, allowEnd = false): number => {
  if (key === '-' && allowEnd) return arr.length;
  if (!/^(0|[1-9]\d*)$/.test(key)) throw new Error(`"${key}" is not a list position`);
  const i = Number(key);
  if (i > arr.length || (!allowEnd && i >= arr.length)) throw new Error(`Position ${i} is past the end of the list`);
  return i;
};

/** Replace the value at a pointer ("" replaces the root). */
export const setAt = (root: Value, ptr: string, value: Value): Value => {
  const segs = parsePointer(ptr);
  if (!segs.length) return value;
  return update(root, segs, (p, k) => {
    if (Array.isArray(p)) p[index(p, k)] = value;
    else p[k] = value;
  });
};

/** Insert into a list (before the position, "-" appends) or add a key to an object. */
export const insertAt = (root: Value, ptr: string, value: Value): Value =>
  update(root, parsePointer(ptr), (p, k) => {
    if (Array.isArray(p)) p.splice(index(p, k, true), 0, value);
    else {
      if (Object.prototype.hasOwnProperty.call(p, k)) throw new Error(`The key "${k}" already exists`);
      p[k] = value;
    }
  });

export const removeAt = (root: Value, ptr: string): Value =>
  update(root, parsePointer(ptr), (p, k) => {
    if (Array.isArray(p)) p.splice(index(p, k), 1);
    else {
      if (!Object.prototype.hasOwnProperty.call(p, k)) throw new Error(`No key "${k}"`);
      delete p[k];
    }
  });

/** Copies a node next to itself (lists: after it; objects: as "key copy"). Returns the new pointer too. */
export const duplicateAt = (root: Value, ptr: string): { root: Value; pointer: string } => {
  const segs = parsePointer(ptr);
  let pointer = ptr;
  const next = update(root, segs, (p, k) => {
    if (Array.isArray(p)) {
      const i = index(p, k);
      p.splice(i + 1, 0, clone(p[i]));
      pointer = `${ptr.slice(0, ptr.lastIndexOf('/'))}/${i + 1}`;
    } else {
      let name = `${k} copy`;
      for (let n = 2; Object.prototype.hasOwnProperty.call(p, name); n++) name = `${k} copy ${n}`;
      // keep the copy right after the original
      const entries = Object.keys(p).map((x) => [x, p[x]] as const);
      for (const [x] of entries) delete p[x];
      for (const [x, v] of entries) {
        p[x] = v;
        if (x === k) p[name] = clone(v);
      }
      pointer = `${ptr.slice(0, ptr.lastIndexOf('/'))}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`;
    }
  });
  return { root: next, pointer };
};

/** Renames a key and keeps its place. */
export const renameAt = (root: Value, ptr: string, newKey: string): Value =>
  update(root, parsePointer(ptr), (p, k) => {
    if (Array.isArray(p)) throw new Error('List items have positions, not names');
    if (k === newKey) return;
    if (Object.prototype.hasOwnProperty.call(p, newKey)) throw new Error(`The key "${newKey}" already exists`);
    const entries = Object.keys(p).map((x) => [x, p[x]] as const);
    for (const [x] of entries) delete p[x];
    for (const [x, v] of entries) p[x === k ? newKey : x] = v;
  });

/** Moves a list item by `delta` places (−1 up, +1 down), or a key up/down in its object. */
export const moveAt = (root: Value, ptr: string, delta: number): { root: Value; pointer: string } => {
  let pointer = ptr;
  const next = update(root, parsePointer(ptr), (p, k) => {
    if (Array.isArray(p)) {
      const i = index(p, k);
      const j = Math.max(0, Math.min(p.length - 1, i + delta));
      const [item] = p.splice(i, 1);
      p.splice(j, 0, item);
      pointer = `${ptr.slice(0, ptr.lastIndexOf('/'))}/${j}`;
    } else {
      const keys = Object.keys(p);
      const i = keys.indexOf(k);
      const j = Math.max(0, Math.min(keys.length - 1, i + delta));
      keys.splice(i, 1);
      keys.splice(j, 0, k);
      const vals = keys.map((x) => p[x]);
      for (const x of keys) delete p[x];
      keys.forEach((x, n) => (p[x] = vals[n]));
    }
  });
  return { root: next, pointer };
};

/** Default value for a new node of a type. */
export const emptyOf = (t: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'): Value =>
  t === 'object' ? struct() : t === 'array' ? [] : t === 'string' ? '' : t === 'number' ? 0 : t === 'boolean' ? false : null;
