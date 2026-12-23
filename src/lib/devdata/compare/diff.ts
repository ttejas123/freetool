/*
 * Structural comparison of two documents: added, removed and changed values, type changes, with
 * three ways to line up lists (by position, by a key field such as "id", or ignoring order), and
 * paths to ignore. Also JSON Patch (RFC 6902) and JSON Merge Patch (RFC 7386): make, apply, test.
 */
import { clone, deepEqual, isStruct, kindOf, struct, type Value } from '../value';
import { parsePointer, pointerAppend } from '../json/pointer';
import { insertAt, removeAt, setAt } from '../json/edit';
import { getAt } from '../json/pointer';

export type ChangeKind = 'added' | 'removed' | 'changed' | 'type';

export interface Change {
  kind: ChangeKind;
  pointer: string;
  /** Pointer on the right side when lists were matched by key or ignoring order. */
  toPointer?: string;
  from?: Value;
  to?: Value;
}

export type ArrayMode = 'index' | 'key' | 'unordered';

export interface DiffOptions {
  arrays?: ArrayMode;
  /** Field that identifies list items in "key" mode (tried in order: given, id, _id, key, name). */
  arrayKey?: string;
  /** Paths to skip: JSON Pointers or dotted paths; * matches one level, ** any number. */
  ignore?: string[];
  ignoreCase?: boolean;
  /** Treat "1" and 1, or "true" and true, as equal. */
  looseTypes?: boolean;
  /** Numbers closer than this are equal. */
  tolerance?: number;
  maxChanges?: number;
}

const typeGroup = (v: Value) => {
  const k = kindOf(v);
  return k === 'integer' ? 'number' : k;
};

/** "a.b[0].c", "$.a.b", "/a/b/0/c" → pointer segments with wildcards. */
export const ignorePattern = (p: string): string[] => {
  const t = p.trim();
  if (!t) return [];
  if (t.startsWith('/')) return parsePointer(t);
  return t
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+|\*)\]/g, '.$1')
    .replace(/\[['"](.+?)['"]\]/g, '.$1')
    .split('.')
    .filter(Boolean);
};

const matches = (ptr: string, pats: string[][]): boolean => {
  if (!pats.length) return false;
  const segs = parsePointer(ptr);
  const m = (pat: string[], pi: number, si: number): boolean => {
    if (pi === pat.length) return si === segs.length;
    if (pat[pi] === '**') {
      for (let k = si; k <= segs.length; k++) if (m(pat, pi + 1, k)) return true;
      return false;
    }
    if (si >= segs.length) return false;
    return (pat[pi] === '*' || pat[pi] === segs[si]) && m(pat, pi + 1, si + 1);
  };
  return pats.some((p) => p.length && m(p, 0, 0));
};

export interface DiffResult {
  changes: Change[];
  counts: Record<ChangeKind, number>;
  truncated: boolean;
  equal: boolean;
}

export const diffValues = (a: Value, b: Value, o: DiffOptions = {}): DiffResult => {
  const pats = (o.ignore ?? []).map(ignorePattern).filter((p) => p.length);
  const max = o.maxChanges ?? 20_000;
  const changes: Change[] = [];
  let truncated = false;
  const push = (c: Change) => {
    if (changes.length >= max) {
      truncated = true;
      return;
    }
    changes.push(c);
  };

  const scalarEqual = (x: Value, y: Value): boolean => {
    if (deepEqual(x, y)) return true;
    if (o.ignoreCase && typeof x === 'string' && typeof y === 'string') return x.toLowerCase() === y.toLowerCase();
    if (o.tolerance && (typeof x === 'number' || typeof x === 'bigint') && (typeof y === 'number' || typeof y === 'bigint')) return Math.abs(Number(x) - Number(y)) <= o.tolerance;
    if (o.looseTypes && x !== null && y !== null && !Array.isArray(x) && !Array.isArray(y) && !isStruct(x) && !isStruct(y)) return String(x).toLowerCase() === String(y).toLowerCase();
    return false;
  };

  const keyField = (xs: Value[], ys: Value[]): string | null => {
    const cands = [o.arrayKey, 'id', '_id', 'key', 'uuid', 'name'].filter((k): k is string => !!k);
    const all = [...xs, ...ys];
    for (const k of cands) {
      const vals = all.filter(isStruct).map((x) => x[k]);
      if (vals.length && vals.length === all.length && vals.every((v) => v !== undefined && v !== null && !isStruct(v) && !Array.isArray(v))) return k;
    }
    return null;
  };

  const walk = (x: Value, y: Value, pa: string, pb: string) => {
    if (truncated) return;
    if (matches(pa, pats)) return;
    if (Array.isArray(x) && Array.isArray(y)) return arrays(x, y, pa, pb);
    if (isStruct(x) && isStruct(y)) {
      for (const k of Object.keys(x)) {
        const ca = pointerAppend(pa, k);
        const cb = pointerAppend(pb, k);
        if (Object.prototype.hasOwnProperty.call(y, k)) walk(x[k], y[k], ca, cb);
        else if (!matches(ca, pats)) push({ kind: 'removed', pointer: ca, from: x[k] });
      }
      for (const k of Object.keys(y)) {
        const cb = pointerAppend(pb, k);
        if (!Object.prototype.hasOwnProperty.call(x, k) && !matches(cb, pats)) push({ kind: 'added', pointer: cb, to: y[k] });
      }
      return;
    }
    if (scalarEqual(x, y)) return;
    push({ kind: typeGroup(x) !== typeGroup(y) && !o.looseTypes ? 'type' : 'changed', pointer: pa, toPointer: pa !== pb ? pb : undefined, from: x, to: y });
  };

  const arrays = (x: Value[], y: Value[], pa: string, pb: string) => {
    const mode = o.arrays ?? 'index';
    if (mode === 'key') {
      const k = keyField(x, y);
      if (k) {
        const idx = (v: Value) => JSON.stringify(String((v as Record<string, Value>)[k]));
        const right = new Map<string, number>();
        y.forEach((v, j) => right.set(idx(v), j));
        const used = new Set<number>();
        x.forEach((v, i) => {
          const j = right.get(idx(v));
          if (j === undefined) push({ kind: 'removed', pointer: `${pa}/${i}`, from: v });
          else {
            used.add(j);
            walk(v, y[j], `${pa}/${i}`, `${pb}/${j}`);
          }
        });
        y.forEach((v, j) => {
          if (!used.has(j)) push({ kind: 'added', pointer: `${pb}/${j}`, to: v });
        });
        return;
      }
    }
    if (mode === 'unordered') {
      const used = new Set<number>();
      const left: number[] = [];
      x.forEach((v, i) => {
        const j = y.findIndex((w, jj) => !used.has(jj) && deepEqual(v, w));
        if (j >= 0) used.add(j);
        else left.push(i);
      });
      const rightLeft = y.map((_, j) => j).filter((j) => !used.has(j));
      // pair the rest by position so changed items show as changes, not remove + add
      const n = Math.min(left.length, rightLeft.length);
      for (let t = 0; t < n; t++) walk(x[left[t]], y[rightLeft[t]], `${pa}/${left[t]}`, `${pb}/${rightLeft[t]}`);
      for (let t = n; t < left.length; t++) push({ kind: 'removed', pointer: `${pa}/${left[t]}`, from: x[left[t]] });
      for (let t = n; t < rightLeft.length; t++) push({ kind: 'added', pointer: `${pb}/${rightLeft[t]}`, to: y[rightLeft[t]] });
      return;
    }
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) walk(x[i], y[i], `${pa}/${i}`, `${pb}/${i}`);
    for (let i = n; i < x.length; i++) if (!matches(`${pa}/${i}`, pats)) push({ kind: 'removed', pointer: `${pa}/${i}`, from: x[i] });
    for (let i = n; i < y.length; i++) if (!matches(`${pb}/${i}`, pats)) push({ kind: 'added', pointer: `${pb}/${i}`, to: y[i] });
  };

  walk(a, b, '', '');
  const counts: Record<ChangeKind, number> = { added: 0, removed: 0, changed: 0, type: 0 };
  for (const c of changes) counts[c.kind]++;
  return { changes, counts, truncated, equal: !changes.length };
};

/* ---------------- JSON Patch (RFC 6902) ---------------- */

export type PatchOp =
  | { op: 'add'; path: string; value: Value }
  | { op: 'remove'; path: string }
  | { op: 'replace'; path: string; value: Value }
  | { op: 'move'; from: string; path: string }
  | { op: 'copy'; from: string; path: string }
  | { op: 'test'; path: string; value: Value };

/** A patch that turns `a` into `b`. Lists are compared with a longest-common-subsequence, so inserting one item is one "add". */
export const makePatch = (a: Value, b: Value): PatchOp[] => {
  const ops: PatchOp[] = [];
  const walk = (x: Value, y: Value, p: string) => {
    if (deepEqual(x, y)) return;
    if (isStruct(x) && isStruct(y)) {
      for (const k of Object.keys(x)) if (!Object.prototype.hasOwnProperty.call(y, k)) ops.push({ op: 'remove', path: pointerAppend(p, k) });
      for (const k of Object.keys(y)) {
        if (Object.prototype.hasOwnProperty.call(x, k)) walk(x[k], y[k], pointerAppend(p, k));
        else ops.push({ op: 'add', path: pointerAppend(p, k), value: clone(y[k]) });
      }
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) return arrays(x, y, p);
    ops.push({ op: 'replace', path: p, value: clone(y) });
  };
  const arrays = (x: Value[], y: Value[], p: string) => {
    const n = x.length;
    const m = y.length;
    if (n * m > 4_000_000) {
      // too large for LCS: position by position
      const k = Math.min(n, m);
      for (let i = 0; i < k; i++) walk(x[i], y[i], `${p}/${i}`);
      for (let i = n - 1; i >= k; i--) ops.push({ op: 'remove', path: `${p}/${i}` });
      for (let i = k; i < m; i++) ops.push({ op: 'add', path: `${p}/${i}`, value: clone(y[i]) });
      return;
    }
    // LCS table (lengths of suffixes)
    const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = deepEqual(x[i], y[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0;
    let j = 0;
    let k = 0; // index in the array as it is being patched
    while (i < n || j < m) {
      if (i < n && j < m && deepEqual(x[i], y[j])) {
        i++;
        j++;
        k++;
      } else if (i < n && j < m && L[i + 1][j + 1] === L[i][j]) {
        // neither side is part of the common run: change in place
        walk(x[i], y[j], `${p}/${k}`);
        i++;
        j++;
        k++;
      } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) {
        ops.push({ op: 'add', path: `${p}/${k}`, value: clone(y[j]) });
        j++;
        k++;
      } else {
        ops.push({ op: 'remove', path: `${p}/${k}` });
        i++;
      }
    }
  };
  walk(a, b, '');
  return ops;
};

export class PatchError extends Error {
  constructor(
    message: string,
    public index: number,
  ) {
    super(`Operation ${index + 1}: ${message}`);
  }
}

/** Reads and checks a JSON Patch document. */
export const readPatch = (v: Value): PatchOp[] => {
  if (!Array.isArray(v)) throw new PatchError('A JSON Patch is a list of operations', -1);
  return v.map((x, i) => {
    if (!isStruct(x)) throw new PatchError('Each operation is an object', i);
    const op = x.op;
    const path = x.path;
    if (typeof path !== 'string') throw new PatchError('"path" is missing', i);
    if (op === 'add' || op === 'replace' || op === 'test') {
      if (!Object.prototype.hasOwnProperty.call(x, 'value')) throw new PatchError(`"${op}" needs a "value"`, i);
      return { op, path, value: x.value } as PatchOp;
    }
    if (op === 'remove') return { op, path };
    if (op === 'move' || op === 'copy') {
      if (typeof x.from !== 'string') throw new PatchError(`"${op}" needs "from"`, i);
      return { op, from: x.from, path };
    }
    throw new PatchError(`Unknown op ${JSON.stringify(op)} (use add, remove, replace, move, copy or test)`, i);
  });
};

/** Applies a patch; all or nothing (the original is never changed). */
export const applyPatch = (doc: Value, ops: PatchOp[]): Value => {
  let cur = doc;
  ops.forEach((o, i) => {
    try {
      switch (o.op) {
        case 'add': {
          if (o.path === '') {
            cur = clone(o.value);
            break;
          }
          const parentPtr = o.path.slice(0, o.path.lastIndexOf('/'));
          const parent = getAt(cur, parentPtr);
          if (parent === undefined) throw new Error(`The parent of ${o.path} does not exist`);
          if (isStruct(parent)) cur = setAtOrAdd(cur, o.path, clone(o.value));
          else cur = insertAt(cur, o.path, clone(o.value));
          break;
        }
        case 'remove':
          if (getAt(cur, o.path) === undefined) throw new Error(`Nothing at ${o.path} to remove`);
          cur = removeAt(cur, o.path);
          break;
        case 'replace':
          if (getAt(cur, o.path) === undefined) throw new Error(`Nothing at ${o.path} to replace`);
          cur = setAt(cur, o.path, clone(o.value));
          break;
        case 'move': {
          if (o.path.startsWith(`${o.from}/`)) throw new Error('Cannot move a value into itself');
          const v = getAt(cur, o.from);
          if (v === undefined) throw new Error(`Nothing at ${o.from} to move`);
          cur = removeAt(cur, o.from);
          cur = applyPatch(cur, [{ op: 'add', path: o.path, value: v }]);
          break;
        }
        case 'copy': {
          const v = getAt(cur, o.from);
          if (v === undefined) throw new Error(`Nothing at ${o.from} to copy`);
          cur = applyPatch(cur, [{ op: 'add', path: o.path, value: v }]);
          break;
        }
        case 'test': {
          const v = getAt(cur, o.path);
          if (v === undefined || !deepEqual(v, o.value)) throw new Error(`Test failed at ${o.path}`);
          break;
        }
      }
    } catch (e) {
      if (e instanceof PatchError) throw new PatchError(e.message.replace(/^Operation \d+: /, ''), i);
      throw new PatchError((e as Error).message, i);
    }
  });
  return cur;
};

const setAtOrAdd = (root: Value, ptr: string, v: Value): Value => {
  const { parent, key } = { parent: ptr.slice(0, ptr.lastIndexOf('/')), key: ptr.slice(ptr.lastIndexOf('/') + 1).replace(/~1/g, '/').replace(/~0/g, '~') };
  const p = getAt(root, parent);
  if (isStruct(p) && Object.prototype.hasOwnProperty.call(p, key)) return setAt(root, ptr, v);
  return insertAt(root, ptr, v);
};

/* ---------------- JSON Merge Patch (RFC 7386) ---------------- */

export const makeMergePatch = (a: Value, b: Value): Value => {
  if (!isStruct(a) || !isStruct(b)) return clone(b);
  const out = struct();
  for (const k of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(b, k)) out[k] = null;
  for (const k of Object.keys(b)) {
    if (!Object.prototype.hasOwnProperty.call(a, k)) out[k] = clone(b[k]);
    else if (!deepEqual(a[k], b[k])) out[k] = isStruct(a[k]) && isStruct(b[k]) ? makeMergePatch(a[k], b[k]) : clone(b[k]);
  }
  return out;
};

export const applyMergePatch = (target: Value, patch: Value): Value => {
  if (!isStruct(patch)) return clone(patch);
  const out = struct();
  if (isStruct(target)) for (const k of Object.keys(target)) out[k] = target[k];
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v === null) delete out[k];
    else out[k] = applyMergePatch(Object.prototype.hasOwnProperty.call(out, k) ? out[k] : null, v);
  }
  return out;
};

/** Merge patches cannot set a value to null or edit inside lists: say so when that loses changes. */
export const mergePatchLimits = (a: Value, b: Value): string[] => {
  const notes: string[] = [];
  const walk = (x: Value, y: Value, p: string) => {
    if (isStruct(x) && isStruct(y)) {
      for (const k of Object.keys(y)) {
        if (y[k] === null && (!Object.prototype.hasOwnProperty.call(x, k) || x[k] !== null)) notes.push(`${pointerAppend(p, k)} becomes null, which a merge patch can only express as "remove this key".`);
        else if (Object.prototype.hasOwnProperty.call(x, k)) walk(x[k], y[k], pointerAppend(p, k));
      }
    } else if (Array.isArray(x) && Array.isArray(y) && !deepEqual(x, y)) notes.push(`${p || '(root)'} is a list: a merge patch replaces the whole list.`);
  };
  walk(a, b, '');
  return notes.slice(0, 20);
};
