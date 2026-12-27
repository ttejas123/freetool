/*
 * Paths into a document: JSON Pointer (RFC 6901) is the internal address of every node; it is
 * shown and copied as a pointer or as a JSONPath ($.a[0]['b c']) or a JS-style path (a[0]["b c"]).
 */
import { isStruct, type Value } from '../value';

export type Segment = string | number;

const esc = (k: string) => k.replace(/~/g, '~0').replace(/\//g, '~1');
const unesc = (k: string) => k.replace(/~1/g, '/').replace(/~0/g, '~');

export const pointerAppend = (ptr: string, key: Segment) => `${ptr}/${typeof key === 'number' ? key : esc(key)}`;

/** Segments of a pointer. Numbers are not guessed: "/0" is the string "0" (resolved against the value). */
export const parsePointer = (ptr: string): string[] => {
  if (ptr === '') return [];
  if (ptr.startsWith('#')) ptr = decodeURIComponent(ptr.slice(1));
  if (!ptr.startsWith('/')) throw new Error('A JSON Pointer starts with / (or is empty for the whole document)');
  return ptr.slice(1).split('/').map(unesc);
};

export const toPointer = (segs: Segment[]) => segs.map((s) => `/${typeof s === 'number' ? s : esc(s)}`).join('');

/** Segments with array indexes as numbers, resolved against the document. */
export const resolveSegments = (doc: Value, ptr: string): Segment[] | null => {
  const out: Segment[] = [];
  let cur: Value | undefined = doc;
  for (const s of parsePointer(ptr)) {
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9]\d*)$/.test(s)) return null;
      const i = Number(s);
      out.push(i);
      cur = cur[i];
    } else if (isStruct(cur)) {
      out.push(s);
      cur = Object.prototype.hasOwnProperty.call(cur, s) ? cur[s] : undefined;
    } else return null;
  }
  return out;
};

/** Value at a pointer, or undefined. */
export const getAt = (doc: Value, ptr: string | Segment[]): Value | undefined => {
  let cur: Value | undefined = doc;
  for (const s of typeof ptr === 'string' ? parsePointer(ptr) : ptr) {
    if (Array.isArray(cur)) {
      const k = String(s);
      if (k === '-' || !/^(0|[1-9]\d*)$/.test(k)) return undefined;
      cur = cur[Number(k)];
    } else if (isStruct(cur)) cur = Object.prototype.hasOwnProperty.call(cur, String(s)) ? cur[String(s)] : undefined;
    else return undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
};

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** JSONPath (RFC 9535 normalized style, dots for plain names). */
export const toJsonPath = (segs: Segment[]) =>
  '$' + segs.map((s) => (typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? `.${s}` : `['${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`)).join('');

/** JavaScript-style access path (a.b[0]["c d"]). */
export const toJsPath = (segs: Segment[]) =>
  segs.map((s, i) => (typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? (i ? `.${s}` : s) : `[${JSON.stringify(s)}]`)).join('') || '(root)';

export const pointerToJsonPath = (doc: Value, ptr: string) => {
  const segs = resolveSegments(doc, ptr);
  return segs ? toJsonPath(segs) : null;
};

/** Parent pointer and last key. */
export const splitPointer = (ptr: string): { parent: string; key: string } => {
  const i = ptr.lastIndexOf('/');
  return { parent: ptr.slice(0, Math.max(0, i)), key: unesc(ptr.slice(i + 1)) };
};

/** Every pointer in a document, depth first (for search and autocomplete), capped. */
export const allPointers = (doc: Value, max = 100_000): string[] => {
  const out: string[] = [];
  const walk = (v: Value, p: string) => {
    if (out.length >= max) return;
    out.push(p);
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}/${i}`));
    else if (isStruct(v)) for (const k of Object.keys(v)) walk(v[k], pointerAppend(p, k));
  };
  walk(doc, '');
  return out;
};
