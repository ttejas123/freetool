/*
 * A small, safe expression language for filters (JSONPath [?…] and the transform filter):
 *
 *   @.price < 10 && @.tags[0] == 'hot'      !(@.archived)      $.limit >= @.count
 *   length(@.name) > 3    match(@.code, '[A-Z]{3}')    search(@.title, 'json')    count(@.items[*]) > 0
 *
 * It is parsed into a tree and interpreted: no eval, no new Function, no access to JavaScript
 * objects. Regular expressions from match()/search() are length-capped and checked for nested
 * quantifiers that could take exponential time.
 */
import { isNumberLike, isStruct, numberKey, toFloat, deepEqual, type Value } from '../value';

export type Node =
  | { t: 'lit'; v: Value }
  | { t: 'path'; root: '@' | '$'; segs: PathSeg[] }
  | { t: 'not'; e: Node }
  | { t: 'and' | 'or'; a: Node; b: Node }
  | { t: 'cmp'; op: '==' | '!=' | '<' | '<=' | '>' | '>='; a: Node; b: Node }
  | { t: 'fn'; name: string; args: Node[] };

/** A path step inside a filter or a query. */
export type PathSeg =
  | { t: 'name'; name: string }
  | { t: 'index'; i: number }
  | { t: 'wild' }
  | { t: 'slice'; start?: number; end?: number; step?: number }
  | { t: 'union'; items: PathSeg[] }
  | { t: 'desc'; seg: PathSeg }
  | { t: 'filter'; e: Node };

export class QueryError extends Error {
  constructor(
    message: string,
    public at?: number,
  ) {
    super(at !== undefined ? `${message} (at character ${at + 1})` : message);
  }
}

/** Nothing (a path that matched nothing): different from null. */
export const NOTHING = Symbol('nothing');
/** Nodes a path selected (a class, so a document key called "nodes" is never confused with it). */
export class NodeList {
  constructor(readonly nodes: Value[]) {}
}
type Res = Value | typeof NOTHING | NodeList;

export class Lexer {
  i = 0;
  constructor(readonly s: string) {}
  ws() {
    while (/\s/.test(this.s[this.i] ?? '')) this.i++;
  }
  peek(t: string) {
    this.ws();
    return this.s.startsWith(t, this.i);
  }
  eat(t: string) {
    if (this.peek(t)) {
      this.i += t.length;
      return true;
    }
    return false;
  }
  expect(t: string) {
    if (!this.eat(t)) throw new QueryError(`Expected ${t}`, this.i);
  }
  string(): string {
    this.ws();
    const q = this.s[this.i];
    if (q !== '"' && q !== "'") throw new QueryError('Expected a quoted string', this.i);
    let out = '';
    this.i++;
    while (this.i < this.s.length && this.s[this.i] !== q) {
      if (this.s[this.i] === '\\') {
        const e = this.s[this.i + 1];
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '/': '/', '\\': '\\', "'": "'", '"': '"' };
        if (e === 'u') {
          out += String.fromCharCode(parseInt(this.s.slice(this.i + 2, this.i + 6), 16));
          this.i += 6;
          continue;
        }
        if (!(e in map)) throw new QueryError(`Unknown escape \\${e}`, this.i);
        out += map[e];
        this.i += 2;
        continue;
      }
      out += this.s[this.i++];
    }
    if (this.s[this.i] !== q) throw new QueryError('A string is not closed', this.i);
    this.i++;
    return out;
  }
  number(): number | null {
    this.ws();
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(this.s.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return Number(m[0]);
  }
  int(): number | null {
    this.ws();
    const m = /^-?\d+/.exec(this.s.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return Number(m[0]);
  }
  ident(): string | null {
    this.ws();
    const m = /^[A-Za-z_\u0080-\uffff][\w\u0080-\uffff-]*/.exec(this.s.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return m[0];
  }
}

/** Path steps after $ or @ (shared by the query parser). */
export const parseSegments = (lx: Lexer, inFilter: boolean): PathSeg[] => {
  const segs: PathSeg[] = [];
  for (;;) {
    const save = lx.i;
    if (lx.s.startsWith('..', lx.i)) {
      lx.i += 2;
      if (lx.s[lx.i] === '[') segs.push({ t: 'desc', seg: bracket(lx, inFilter) });
      else if (lx.s[lx.i] === '*') {
        lx.i++;
        segs.push({ t: 'desc', seg: { t: 'wild' } });
      } else {
        const id = lx.ident();
        if (!id) throw new QueryError('Expected a name after ..', lx.i);
        segs.push({ t: 'desc', seg: { t: 'name', name: id } });
      }
      continue;
    }
    if (lx.s[lx.i] === '.') {
      lx.i++;
      if (lx.s[lx.i] === '*') {
        lx.i++;
        segs.push({ t: 'wild' });
        continue;
      }
      const id = lx.ident();
      if (!id) throw new QueryError('Expected a name after .', lx.i);
      segs.push({ t: 'name', name: id });
      continue;
    }
    if (lx.s[lx.i] === '[') {
      segs.push(bracket(lx, inFilter));
      continue;
    }
    lx.i = save;
    return segs;
  }
};

const bracket = (lx: Lexer, inFilter: boolean): PathSeg => {
  lx.i++; // [
  const items: PathSeg[] = [];
  for (;;) {
    lx.ws();
    const c = lx.s[lx.i];
    if (c === '?') {
      lx.i++;
      items.push({ t: 'filter', e: parseExpr(lx) });
    } else if (c === '*') {
      lx.i++;
      items.push({ t: 'wild' });
    } else if (c === "'" || c === '"') items.push({ t: 'name', name: lx.string() });
    else {
      // index or slice
      const start = lx.int();
      if (lx.eat(':')) {
        const end = lx.int();
        let step: number | undefined;
        if (lx.eat(':')) step = lx.int() ?? undefined;
        if (step === 0) throw new QueryError('A slice step cannot be 0', lx.i);
        items.push({ t: 'slice', start: start ?? undefined, end: end ?? undefined, step });
      } else if (start !== null) items.push({ t: 'index', i: start });
      else {
        const id = inFilter ? null : lx.ident();
        if (id) items.push({ t: 'name', name: id });
        else throw new QueryError('Expected a name, index, slice, * or ?filter inside [ ]', lx.i);
      }
    }
    lx.ws();
    if (lx.eat(',')) continue;
    lx.expect(']');
    break;
  }
  return items.length === 1 ? items[0] : { t: 'union', items };
};

const FUNCS = new Set(['length', 'count', 'match', 'search', 'value', 'exists', 'type', 'lower', 'upper']);

export const parseExpr = (lx: Lexer): Node => {
  const or = (): Node => {
    let a = and();
    while (lx.eat('||')) a = { t: 'or', a, b: and() };
    return a;
  };
  const and = (): Node => {
    let a = cmp();
    while (lx.eat('&&')) a = { t: 'and', a, b: cmp() };
    return a;
  };
  const cmp = (): Node => {
    const a = unary();
    for (const op of ['==', '!=', '<=', '>=', '<', '>'] as const) if (lx.eat(op)) return { t: 'cmp', op, a, b: unary() };
    if (lx.eat('=')) throw new QueryError('Use == to compare', lx.i - 1);
    return a;
  };
  const unary = (): Node => {
    if (lx.eat('!')) return { t: 'not', e: unary() };
    if (lx.eat('(')) {
      const e = or();
      lx.expect(')');
      return e;
    }
    lx.ws();
    const c = lx.s[lx.i];
    if (c === '@' || c === '$') {
      lx.i++;
      return { t: 'path', root: c, segs: parseSegments(lx, true) };
    }
    if (c === "'" || c === '"') return { t: 'lit', v: lx.string() };
    const n = lx.number();
    if (n !== null) return { t: 'lit', v: n };
    const save = lx.i;
    const id = lx.ident();
    if (id === 'true' || id === 'false') return { t: 'lit', v: id === 'true' };
    if (id === 'null') return { t: 'lit', v: null };
    if (id && lx.eat('(')) {
      if (!FUNCS.has(id)) throw new QueryError(`Unknown function ${id}(). Available: ${[...FUNCS].join(', ')}`, save);
      const args: Node[] = [];
      if (!lx.eat(')')) {
        do args.push(or());
        while (lx.eat(','));
        lx.expect(')');
      }
      return { t: 'fn', name: id, args };
    }
    throw new QueryError(id ? `Unexpected word "${id}" (strings need quotes)` : 'Expected a value, @path, $path or (…)', save);
  };
  return or();
};

/** Parses a standalone filter such as "@.age > 30" (a leading ?( … ) is accepted too). */
export const parseFilter = (src: string): Node => {
  let s = src.trim();
  if (s.startsWith('?')) s = s.slice(1).trim();
  const lx = new Lexer(s);
  const e = parseExpr(lx);
  lx.ws();
  if (lx.i < s.length) throw new QueryError('Unexpected text', lx.i);
  return e;
};

/* ---------- evaluation ---------- */

export interface EvalContext {
  root: Value;
  /** Applies path segments to nodes (provided by the JSONPath engine). */
  select: (nodes: Value[], segs: PathSeg[], ctx: EvalContext) => Value[];
  budget: { steps: number };
}

const SAFE_RE = (src: string): RegExp => {
  if (src.length > 500) throw new QueryError('Regular expressions are limited to 500 characters');
  // nested quantifiers such as (a+)+ can take exponential time
  if (/\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)\s*[+*{]/.test(src)) throw new QueryError('This regular expression has nested repeats that could take too long; simplify it');
  try {
    return new RegExp(src, 'u');
  } catch (e) {
    throw new QueryError(`Bad regular expression: ${(e as Error).message}`);
  }
};

const single = (r: Res): Value | typeof NOTHING => {
  if (r instanceof NodeList) return r.nodes.length === 1 ? r.nodes[0] : NOTHING;
  return r;
};

const truthy = (r: Res): boolean => {
  if (r instanceof NodeList) return r.nodes.length > 0;
  return r !== NOTHING && r !== false && r !== null;
};

const compare = (op: string, a: Value | typeof NOTHING, b: Value | typeof NOTHING): boolean => {
  if (op === '==') return a === NOTHING || b === NOTHING ? a === b : deepEqual(a, b);
  if (op === '!=') return !compare('==', a, b);
  if (a === NOTHING || b === NOTHING) return false;
  if (isNumberLike(a) && isNumberLike(b)) {
    const x = toFloat(a);
    const y = toFloat(b);
    if (x === y && numberKey(a) !== numberKey(b)) {
      // huge values that round to the same float: compare exactly as text of the same scale
      return op === '<=' || op === '>=' ? numberKey(a) === numberKey(b) || (op === '<=' ? x < y : x > y) : false;
    }
    return op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y;
  }
  if (typeof a === 'string' && typeof b === 'string') return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
  return false;
};

export const evaluate = (n: Node, current: Value, ctx: EvalContext): Res => {
  if (--ctx.budget.steps < 0) throw new QueryError('This query does too much work; narrow it down');
  switch (n.t) {
    case 'lit':
      return n.v;
    case 'path':
      return new NodeList(ctx.select([n.root === '@' ? current : ctx.root], n.segs, ctx));
    case 'not':
      return !truthy(evaluate(n.e, current, ctx));
    case 'and':
      return truthy(evaluate(n.a, current, ctx)) && truthy(evaluate(n.b, current, ctx));
    case 'or':
      return truthy(evaluate(n.a, current, ctx)) || truthy(evaluate(n.b, current, ctx));
    case 'cmp':
      return compare(n.op, single(evaluate(n.a, current, ctx)), single(evaluate(n.b, current, ctx)));
    case 'fn': {
      const args = n.args.map((a) => evaluate(a, current, ctx));
      const v = (i: number) => single(args[i]);
      switch (n.name) {
        case 'length': {
          const x = v(0);
          if (typeof x === 'string') return [...x].length;
          if (Array.isArray(x)) return x.length;
          if (isStruct(x)) return Object.keys(x).length;
          return NOTHING;
        }
        case 'count': {
          const a = args[0];
          return a instanceof NodeList ? a.nodes.length : a === NOTHING ? 0 : 1;
        }
        case 'exists':
          return truthy(args[0]);
        case 'value':
          return v(0);
        case 'type': {
          const x = v(0);
          return x === NOTHING ? NOTHING : x === null ? 'null' : Array.isArray(x) ? 'array' : isStruct(x) ? 'object' : isNumberLike(x) ? 'number' : typeof x;
        }
        case 'lower':
        case 'upper': {
          const x = v(0);
          return typeof x === 'string' ? (n.name === 'lower' ? x.toLowerCase() : x.toUpperCase()) : NOTHING;
        }
        case 'match':
        case 'search': {
          const s = v(0);
          const re = v(1);
          if (typeof s !== 'string' || typeof re !== 'string') return false;
          if (s.length > 100_000) return false;
          return n.name === 'match' ? SAFE_RE(`^(?:${re})$`).test(s) : SAFE_RE(re).test(s);
        }
      }
      return NOTHING;
    }
  }
};

export const isTruthy = truthy;
