/*
 * JSONPath (RFC 9535) without eval: names, indexes (negative too), wildcards, slices, unions,
 * descendants (..) and filters with comparisons, && || !, and the functions length(), count(),
 * match(), search(), value(). Every result comes with its JSON Pointer.
 *
 *   $.store.book[*].author      $..price       $.items[?@.price < 10]       $.a[0:5:2]
 *
 * Work is capped by a step budget and a result limit, so a query cannot run away.
 */
import { isStruct, type Value } from '../value';
import { evaluate, isTruthy, Lexer, parseSegments, QueryError, type EvalContext, type PathSeg } from './expr';
import { pointerAppend } from '../json/pointer';

export interface Match {
  value: Value;
  pointer: string;
}

export interface JsonPathOptions {
  maxResults?: number;
  maxSteps?: number;
}

export const parseJsonPath = (src: string): PathSeg[] => {
  const s = src.trim();
  if (!s) throw new QueryError('Write a JSONPath, for example $.items[*].name');
  const lx = new Lexer(s);
  // "$" is optional for convenience (items[0] means $.items[0])
  if (s[0] === '$') lx.i = 1;
  else if (/^[A-Za-z_[]/.test(s)) {
    const segs = parseSegments(new Lexer(s[0] === '[' ? s : `.${s}`), false);
    return segs;
  } else throw new QueryError('A JSONPath starts with $', 0);
  const segs = parseSegments(lx, false);
  lx.ws();
  if (lx.i < s.length) throw new QueryError(`Unexpected text “${s.slice(lx.i, lx.i + 10)}”`, lx.i);
  return segs;
};

type Node = { v: Value; p: string };

const children = (n: Node): Node[] => {
  if (Array.isArray(n.v)) return n.v.map((v, i) => ({ v, p: `${n.p}/${i}` }));
  if (isStruct(n.v)) return Object.keys(n.v).map((k) => ({ v: (n.v as Record<string, Value>)[k], p: pointerAppend(n.p, k) }));
  return [];
};

const sliceIdx = (len: number, s: { start?: number; end?: number; step?: number }): number[] => {
  const step = s.step ?? 1;
  const norm = (i: number) => (i < 0 ? len + i : i);
  const out: number[] = [];
  if (step > 0) {
    const lo = Math.min(Math.max(norm(s.start ?? 0), 0), len);
    const hi = Math.min(Math.max(norm(s.end ?? len), 0), len);
    for (let i = lo; i < hi; i += step) out.push(i);
  } else {
    const hi = Math.min(Math.max(norm(s.start ?? len - 1), -1), len - 1);
    const lo = Math.min(Math.max(norm(s.end ?? -len - 1), -1), len - 1);
    for (let i = hi; i > lo; i += step) out.push(i);
  }
  return out;
};

export const runJsonPath = (doc: Value, src: string | PathSeg[], o: JsonPathOptions = {}): Match[] => {
  const segs = typeof src === 'string' ? parseJsonPath(src) : src;
  const maxResults = o.maxResults ?? 100_000;
  const budget = { steps: o.maxSteps ?? 5_000_000 };
  const tick = (n = 1) => {
    budget.steps -= n;
    if (budget.steps < 0) throw new QueryError('This query does too much work; narrow it down');
  };

  const step = (nodes: Node[], seg: PathSeg, ctx: EvalContext): Node[] => {
    const out: Node[] = [];
    for (const n of nodes) {
      tick();
      switch (seg.t) {
        case 'name':
          if (isStruct(n.v) && Object.prototype.hasOwnProperty.call(n.v, seg.name)) out.push({ v: n.v[seg.name], p: pointerAppend(n.p, seg.name) });
          break;
        case 'index':
          if (Array.isArray(n.v)) {
            const i = seg.i < 0 ? n.v.length + seg.i : seg.i;
            if (i >= 0 && i < n.v.length) out.push({ v: n.v[i], p: `${n.p}/${i}` });
          }
          break;
        case 'wild':
          out.push(...children(n));
          break;
        case 'slice':
          if (Array.isArray(n.v)) for (const i of sliceIdx(n.v.length, seg)) out.push({ v: n.v[i], p: `${n.p}/${i}` });
          break;
        case 'union':
          for (const it of seg.items) out.push(...step([n], it, ctx));
          break;
        case 'filter':
          for (const c of children(n)) if (isTruthy(evaluate(seg.e, c.v, ctx))) out.push(c);
          break;
        case 'desc': {
          const all: Node[] = [];
          const visit = (x: Node) => {
            tick();
            all.push(x);
            for (const c of children(x)) visit(c);
          };
          visit(n);
          out.push(...step(all, seg.seg, ctx));
          break;
        }
      }
      if (out.length > maxResults * 4) throw new QueryError(`More than ${maxResults.toLocaleString('en')} results; narrow the query down`);
    }
    return out;
  };

  const ctx: EvalContext = {
    root: doc,
    budget,
    select: (vals, ss, c) => {
      let cur: Node[] = vals.map((v) => ({ v, p: '' }));
      for (const s of ss) cur = step(cur, s, c);
      return cur.map((x) => x.v);
    },
  };
  let cur: Node[] = [{ v: doc, p: '' }];
  for (const s of segs) cur = step(cur, s, ctx);
  if (cur.length > maxResults) throw new QueryError(`More than ${maxResults.toLocaleString('en')} results; narrow the query down`);
  return cur.map((n) => ({ value: n.v, pointer: n.p }));
};
