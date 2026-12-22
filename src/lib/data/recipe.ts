/*
 * Recipes: the clean-up settings and steps of a file, saved as JSON so they can be used again on
 * other files (in the Steps panel, in Quick mode, or in the Pipeline Builder).
 *
 *   { "freetool": "data-recipe", "v": 1, "name": "...", "columns": [...], "clean": {...}, "steps": [...] }
 *
 * A recipe file comes from outside, so loading rebuilds every field from scratch: only known keys
 * with the right types are kept, strings and lists are capped, and anything else is refused with
 * the step number. Joins and appends refer to other files by name.
 *
 * The code export writes DuckDB SQL or pandas for the steps that translate exactly, and stops with
 * a comment at the first step that does not.
 */
import { DataError } from './limits';
import { parse, type Node } from './expr';
import type { Agg, Op, OpBody } from './ops';
import type { CastTo, DateOrder } from './cast';
import type { MapField, MapSpec } from './mapping';
import { defaultSteps, type Steps } from './transform';
import { Decimal, LocalDate, Timestamp } from './value';

export interface Recipe {
  freetool: 'data-recipe';
  v: 1;
  name: string;
  /** Columns of the table the steps started from (after Clean), for the column check. */
  columns: string[];
  clean: Steps;
  /** Steps; joins and appends name other files by file name. */
  steps: Op[];
}

export const RECIPE_MAX_BYTES = 2_000_000;
const MAX_STEPS = 300;
const MAX_LIST = 5000;
const MAX_TEXT = 10_000;

let counter = 0;
const newId = () => `r${Date.now().toString(36)}${(counter++).toString(36)}`;

/* ---------------- making a recipe ---------------- */

export const makeRecipe = (name: string, columns: string[], clean: Steps, ops: Op[], fileName: (key: string) => string | undefined): Recipe => ({
  freetool: 'data-recipe',
  v: 1,
  name: name.slice(0, 200),
  columns: [...columns],
  clean: structuredClone(clean),
  steps: ops.map((o) => {
    const c = structuredClone(o);
    if (c.op === 'join') c.with = fileName(c.with) ?? c.with;
    if (c.op === 'union') c.with = c.with.map((k) => fileName(k) ?? k);
    return c;
  }),
});

export const recipeText = (r: Recipe) => JSON.stringify(r, null, 2) + '\n';

/* ---------------- reading one safely ---------------- */

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);

class Bad extends Error {}
const fail = (m: string): never => {
  throw new Bad(m);
};

const str = (x: unknown, what: string, max = MAX_TEXT): string => {
  if (typeof x !== 'string') fail(`${what} should be text`);
  return (x as string).slice(0, max);
};
const strs = (x: unknown, what: string): string[] => {
  if (!Array.isArray(x)) fail(`${what} should be a list`);
  return (x as unknown[]).slice(0, MAX_LIST).map((v) => str(v, what, 1000));
};
const bool = (x: unknown, fallback = false) => (typeof x === 'boolean' ? x : fallback);
const int = (x: unknown, what: string, min: number, max: number, fallback?: number): number => {
  if (x === undefined && fallback !== undefined) return fallback;
  if (typeof x !== 'number' || !Number.isFinite(x)) fail(`${what} should be a number`);
  return Math.max(min, Math.min(max, Math.floor(x as number)));
};
const oneOf = <T extends string>(x: unknown, allowed: readonly T[], what: string): T => {
  if (typeof x !== 'string' || !(allowed as readonly string[]).includes(x)) fail(`${what} should be one of ${allowed.join(', ')}`);
  return x as T;
};

const AGGS: readonly Agg[] = ['count', 'count_values', 'count_distinct', 'sum', 'mean', 'median', 'min', 'max', 'first', 'last', 'std', 'join_text'];
const CASTS: readonly CastTo[] = ['text', 'int', 'number', 'decimal', 'bool', 'date', 'timestamp', 'auto'];
const ORDERS: readonly DateOrder[] = ['dmy', 'mdy', 'ymd', 'iso'];

const cleanSpec = (x: unknown): MapSpec => {
  if (!isObj(x)) fail('the mapping should be an object');
  const r = x as Raw;
  if (!Array.isArray(r.fields)) fail('the mapping should list its fields');
  const fields: MapField[] = (r.fields as unknown[]).slice(0, 2000).map((f) => {
    if (!isObj(f)) fail('each mapped field should be an object');
    const g = f as Raw;
    return {
      name: str(g.name, 'a field name', 300),
      from: str(g.from, 'a field source', 1000),
      type: oneOf(g.type, CASTS, 'a field type'),
      ...(g.default !== undefined && g.default !== null && { default: str(g.default, 'a default', 1000) }),
      ...(g.required === true && { required: true }),
    };
  });
  return { fields, ...(r.order !== undefined && { order: oneOf(r.order, ORDERS, 'the date order') }) };
};

/** Rebuilds one step from untrusted JSON. */
const cleanBody = (r: Raw): OpBody => {
  const op = typeof r.op === 'string' ? r.op : fail('the step has no type');
  switch (op) {
    case 'fill':
      return { op, column: str(r.column, 'the column'), with: oneOf(r.with, ['value', 'previous', 'next', 'mean', 'median', 'most'] as const, 'fill with'), ...(r.value !== undefined && { value: str(r.value, 'the value') }) };
    case 'replace':
      return { op, columns: strs(r.columns ?? [], 'columns'), find: str(r.find, 'find', 1000), with: str(r.with, 'replace with'), regex: bool(r.regex), matchCase: bool(r.matchCase), whole: bool(r.whole) };
    case 'text':
      return { op, columns: strs(r.columns ?? [], 'columns'), how: oneOf(r.how, ['upper', 'lower', 'title', 'trim', 'squish', 'nfc', 'plain'] as const, 'the change') };
    case 'dates':
      return { op, columns: strs(r.columns ?? [], 'columns'), order: oneOf(r.order, ORDERS, 'the date order') };
    case 'split':
      return { op, column: str(r.column, 'the column'), by: str(r.by, 'split at', 100), parts: int(r.parts, 'parts', 2, 50), keep: bool(r.keep) };
    case 'merge':
      return { op, columns: strs(r.columns, 'columns'), sep: str(r.sep, 'the separator', 100), name: str(r.name, 'the name', 300), keep: bool(r.keep, true) };
    case 'cast':
      return { op, column: str(r.column, 'the column'), to: oneOf(r.to, CASTS, 'the type'), ...(r.order !== undefined && { order: oneOf(r.order, ORDERS, 'the date order') }) };
    case 'rename':
      return { op, from: str(r.from, 'the column'), to: str(r.to, 'the new name', 300) };
    case 'select':
      return { op, columns: strs(r.columns, 'columns') };
    case 'filter':
      return { op, expr: str(r.expr, 'the formula') };
    case 'sort': {
      if (!Array.isArray(r.keys)) fail('sort keys should be a list');
      return { op, keys: (r.keys as unknown[]).slice(0, 50).map((k) => (isObj(k) ? { column: str(k.column, 'the sort column'), desc: bool(k.desc) } : fail('each sort key should be an object'))) };
    }
    case 'calc':
      return { op, name: str(r.name, 'the column name', 300), expr: str(r.expr, 'the formula') };
    case 'dedupe':
      return { op, columns: strs(r.columns ?? [], 'columns'), ignoreCase: bool(r.ignoreCase), keep: oneOf(r.keep ?? 'first', ['first', 'last'] as const, 'keep') };
    case 'distinct':
      return { op, columns: strs(r.columns ?? [], 'columns') };
    case 'join': {
      if (!Array.isArray(r.on)) fail('join columns should be a list');
      return { op, with: str(r.with, 'the file', 500), how: oneOf(r.how, ['inner', 'left', 'right', 'full', 'cross'] as const, 'the join'), on: (r.on as unknown[]).slice(0, 20).map((p) => (isObj(p) ? { left: str(p.left, 'a join column'), right: str(p.right, 'a join column') } : fail('each join pair should be an object'))) };
    }
    case 'union':
      return { op, with: strs(r.with, 'files').slice(0, 100), match: oneOf(r.match ?? 'name', ['name', 'position'] as const, 'line up') };
    case 'group': {
      if (!Array.isArray(r.aggs)) fail('summaries should be a list');
      return {
        op,
        by: strs(r.by ?? [], 'group columns'),
        aggs: (r.aggs as unknown[]).slice(0, 200).map((a) => (isObj(a) ? { column: str(a.column ?? '', 'a column'), fn: oneOf(a.fn, AGGS, 'a summary'), ...(a.as !== undefined && { as: str(a.as, 'a name', 300) }) } : fail('each summary should be an object'))),
      };
    }
    case 'pivot':
      return { op, index: strs(r.index ?? [], 'row columns'), column: str(r.column, 'the column'), value: str(r.value, 'the value column'), fn: oneOf(r.fn, AGGS, 'combine as') };
    case 'unpivot':
      return { op, keep: strs(r.keep ?? [], 'kept columns'), name: str(r.name, 'the name column', 300), value: str(r.value, 'the value column', 300) };
    case 'transpose':
      return { op, header: bool(r.header, true) };
    case 'explode':
      return { op, column: str(r.column, 'the column') };
    case 'map':
      return { op, spec: cleanSpec(r.spec) };
    case 'sample':
      return {
        op,
        how: oneOf(r.how, ['first', 'last', 'random', 'stratified'] as const, 'take'),
        ...(r.n !== undefined && { n: int(r.n, 'rows', 0, 1e9) }),
        ...(r.percent !== undefined && { percent: Math.max(0, Math.min(100, typeof r.percent === 'number' && Number.isFinite(r.percent) ? r.percent : fail('percent should be a number'))) }),
        ...(r.by !== undefined && { by: str(r.by, 'the group column') }),
        ...(r.seed !== undefined && { seed: int(r.seed, 'the seed', -2147483648, 2147483647) }),
      };
    default:
      return fail(`“${op.slice(0, 40)}” is not a step this tool knows`);
  }
};

const cleanSteps = (x: unknown): Steps => {
  if (x === undefined) return defaultSteps();
  if (!isObj(x)) fail('the clean-up settings should be an object');
  const r = x as Raw;
  const d = defaultSteps();
  return {
    flatten: bool(r.flatten, d.flatten),
    trim: bool(r.trim, d.trim),
    dropEmpty: bool(r.dropEmpty, d.dropEmpty),
    dedupe: bool(r.dedupe, d.dedupe),
    columns: Array.isArray(r.columns)
      ? (r.columns as unknown[]).slice(0, MAX_LIST).map((c) => (isObj(c) ? { name: str(c.name, 'a column', 1000), label: str(c.label ?? c.name, 'a column name', 1000), keep: bool(c.keep, true) } : fail('each column choice should be an object')))
      : [],
  };
};

/** Reads a recipe file. Throws DataError with a plain message when it is not one. */
export const parseRecipe = (text: string): Recipe => {
  if (text.length > RECIPE_MAX_BYTES) throw new DataError('This recipe file is too big.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DataError('This is not a recipe file (it is not JSON).');
  }
  if (!isObj(raw) || raw.freetool !== 'data-recipe') throw new DataError('This is not a FreeTool data recipe.');
  if (raw.v !== 1) throw new DataError(`This recipe was made by a newer version (v${String(raw.v).slice(0, 10)}). Reload the page and try again.`);
  if (!Array.isArray(raw.steps)) throw new DataError('This recipe has no steps list.');
  if (raw.steps.length > MAX_STEPS) throw new DataError(`This recipe has more than ${MAX_STEPS} steps.`);
  let clean: Steps;
  try {
    clean = cleanSteps(raw.clean);
  } catch (e) {
    throw new DataError(`The clean-up settings are not valid: ${e instanceof Bad ? e.message : 'unreadable'}.`);
  }
  const steps = raw.steps.map((s, i) => {
    try {
      if (!isObj(s)) fail('it is not an object');
      return { ...cleanBody(s as Raw), id: newId(), ...((s as Raw).off === true && { off: true }) } as Op;
    } catch (e) {
      throw new DataError(`Step ${i + 1} is not valid: ${e instanceof Bad ? e.message : 'unreadable'}.`);
    }
  });
  let columns: string[] = [];
  try {
    columns = raw.columns === undefined ? [] : strs(raw.columns, 'columns');
  } catch {
    columns = [];
  }
  return { freetool: 'data-recipe', v: 1, name: typeof raw.name === 'string' ? raw.name.slice(0, 200) : 'Recipe', columns, clean, steps };
};

/** Turns file names in joins and appends back into the keys of open files (unknown names stay). */
export const resolveFiles = (steps: Op[], keyOf: (name: string) => string | undefined): Op[] =>
  steps.map((o) => (o.op === 'join' ? { ...o, with: keyOf(o.with) ?? o.with } : o.op === 'union' ? { ...o, with: o.with.map((n) => keyOf(n) ?? n) } : o));

/** Compares the recipe's starting columns with a file's. */
export const columnCheck = (r: Recipe, have: string[]): { missing: string[]; extra: string[] } => {
  const h = new Set(have);
  const w = new Set(r.columns);
  return { missing: r.columns.filter((c) => !h.has(c)), extra: have.filter((c) => !w.has(c)) };
};

/* ---------------- code export ---------------- */

export type CodeLang = 'sql' | 'pandas';

const sqlIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;
const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
const pyStr = (s: string) => JSON.stringify(s);

class NoCode extends Error {}
const no = (why: string): never => {
  throw new NoCode(why);
};

const litSql = (v: unknown): string => {
  if (v === null) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : no('not-a-number values');
  if (typeof v === 'bigint' || v instanceof Decimal) return String(v);
  if (typeof v === 'string') return sqlStr(v);
  if (v instanceof LocalDate) return `DATE ${sqlStr(v.toString())}`;
  if (v instanceof Timestamp) return no('time literals');
  return no('this kind of value');
};

const SQL_FNS: Record<string, string> = { upper: 'upper', lower: 'lower', trim: 'trim', length: 'length', coalesce: 'coalesce', abs: 'abs', floor: 'floor', ceil: 'ceil', left: 'left', right: 'right', replace: 'replace', contains: 'contains', starts_with: 'starts_with', ends_with: 'ends_with', year: 'year', month: 'month', day: 'day' };

const exprSql = (n: Node): string => {
  switch (n.k) {
    case 'lit':
      return litSql(n.v);
    case 'col':
      return sqlIdent(n.name);
    case 'un':
      return n.op === '-' ? `(-${exprSql(n.a)})` : `(NOT ${exprSql(n.a)})`;
    case 'bin': {
      const op = n.op.toLowerCase();
      if (op === '/') return no('division (SQL rounds it differently)');
      if (op === '&') return `concat(${exprSql(n.a)}, ${exprSql(n.b)})`;
      const map: Record<string, string> = { '+': '+', '-': '-', '*': '*', '%': '%', '=': '=', '==': '=', '!=': '<>', '<>': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=', and: 'AND', or: 'OR' };
      if (!map[op]) return no(`the ${n.op} operator`);
      return `(${exprSql(n.a)} ${map[op]} ${exprSql(n.b)})`;
    }
    case 'call': {
      const f = n.fn.toLowerCase();
      if (f === 'round' && n.args.length <= 2) return `round(${n.args.map(exprSql).join(', ')})`;
      if (!Object.hasOwn(SQL_FNS, f)) return no(`the ${n.fn} function`);
      return `${SQL_FNS[f]}(${n.args.map(exprSql).join(', ')})`;
    }
    case 'case':
      return `CASE ${n.whens.map(([w, t]) => `WHEN ${exprSql(w)} THEN ${exprSql(t)}`).join(' ')}${n.else ? ` ELSE ${exprSql(n.else)}` : ''} END`;
    case 'in':
      return `(${exprSql(n.a)} ${n.not ? 'NOT IN' : 'IN'} (${n.list.map(exprSql).join(', ')}))`;
    case 'isnull':
      return `(${exprSql(n.a)} IS ${n.not ? 'NOT ' : ''}NULL)`;
  }
};

const litPy = (v: unknown): string => {
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : no('not-a-number values');
  if (typeof v === 'bigint') return String(v);
  if (typeof v === 'string') return pyStr(v);
  return no('this kind of value');
};

/** pandas masks: only what keeps the same meaning (comparisons are used for filters only). */
const exprPy = (n: Node, filter: boolean): string => {
  switch (n.k) {
    case 'lit':
      return litPy(n.v);
    case 'col':
      return `df[${pyStr(n.name)}]`;
    case 'un':
      if (n.op === '-') return `(-${exprPy(n.a, false)})`;
      return filter ? `(~${exprPy(n.a, true)})` : no('not outside a filter');
    case 'bin': {
      const op = n.op.toLowerCase();
      if (['+', '-', '*'].includes(op)) return `(${exprPy(n.a, false)} ${op} ${exprPy(n.b, false)})`;
      if (!filter) return no(`the ${n.op} operator outside a filter`);
      const cmp: Record<string, string> = { '=': '==', '==': '==', '!=': '!=', '<>': '!=', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
      if (cmp[op]) return `(${exprPy(n.a, false)} ${cmp[op]} ${exprPy(n.b, false)})`;
      if (op === 'and') return `(${exprPy(n.a, true)} & ${exprPy(n.b, true)})`;
      if (op === 'or') return `(${exprPy(n.a, true)} | ${exprPy(n.b, true)})`;
      return no(`the ${n.op} operator`);
    }
    case 'call': {
      const f = n.fn.toLowerCase();
      const a = n.args[0] ? exprPy(n.args[0], false) : no('a function without arguments');
      if (n.args.length !== 1) return no(`the ${n.fn} function`);
      if (f === 'upper') return `${a}.str.upper()`;
      if (f === 'lower') return `${a}.str.lower()`;
      if (f === 'length') return `${a}.str.len()`;
      if (f === 'abs') return `${a}.abs()`;
      return no(`the ${n.fn} function`);
    }
    case 'in':
      if (!filter) return no('in outside a filter');
      return `(${n.not ? '~' : ''}${exprPy(n.a, false)}.isin([${n.list.map((x) => (x.k === 'lit' ? litPy(x.v) : no('in with columns'))).join(', ')}]))`;
    case 'isnull':
      if (!filter) return no('is null outside a filter');
      return `${exprPy(n.a, false)}.${n.not ? 'notna' : 'isna'}()`;
    case 'case':
      return no('case');
  }
};

const SQL_AGG: Partial<Record<Agg, (c: string) => string>> = { count: () => 'count(*)', count_values: (c) => `count(${c})`, count_distinct: (c) => `count(DISTINCT ${c})`, sum: (c) => `sum(${c})`, min: (c) => `min(${c})`, max: (c) => `max(${c})` };
const PY_AGG: Partial<Record<Agg, string>> = { count_values: 'count', count_distinct: 'nunique', sum: 'sum', min: 'min', max: 'max' };
const AGG_NAME: Record<Agg, string> = { count: 'Rows', count_values: 'Filled cells', count_distinct: 'Different values', sum: 'Sum', mean: 'Average', median: 'Median', min: 'Smallest', max: 'Largest', first: 'First', last: 'Last', std: 'Standard deviation', join_text: 'All values, joined' };
const aggName = (a: { column: string; fn: Agg; as?: string }) => a.as?.trim() || (a.fn === 'count' ? 'Rows' : `${AGG_NAME[a.fn]} of ${a.column}`);

const STEP_WORD: Record<OpBody['op'], string> = { fill: 'Fill empty cells', replace: 'Find and replace', text: 'Tidy text', dates: 'Read text as dates', split: 'Split', merge: 'Join columns', cast: 'Change type', rename: 'Rename', select: 'Choose columns', filter: 'Keep rows', sort: 'Sort', calc: 'Formula column', dedupe: 'Remove duplicates', distinct: 'Unique values', join: 'Join', union: 'Append', group: 'Group', pivot: 'Pivot', unpivot: 'Unpivot', transpose: 'Swap rows and columns', explode: 'One row per item', map: 'Map to a schema', sample: 'Sample' };

/**
 * Code for the steps, as far as they translate exactly. `columns[i]` are the column names before
 * step i (from the step reports), used to know whether a formula replaces a column.
 */
export const recipeCode = (ops: Op[], columns: string[][], lang: CodeLang, table = 'data'): { code: string; done: number; stoppedAt?: { step: number; why: string } } => {
  const on = ops.map((o, i) => ({ o, i })).filter((x) => !x.o.off);
  const lines: string[] = [];
  let done = 0;
  let stoppedAt: { step: number; why: string } | undefined;
  let prev = sqlIdent(table);
  const ctes: string[] = [];
  let sortedLast = false;
  for (const { o, i } of on) {
    const cols = columns[i] ?? [];
    try {
      if (sortedLast) no('a step after Sort (SQL keeps no order between steps)');
      if (lang === 'sql') {
        let body: string;
        switch (o.op) {
          case 'select':
            body = `SELECT ${o.columns.map(sqlIdent).join(', ')} FROM ${prev}`;
            break;
          case 'rename':
            body = `SELECT * RENAME (${sqlIdent(o.from)} AS ${sqlIdent(o.to)}) FROM ${prev}`;
            break;
          case 'filter':
            body = `SELECT * FROM ${prev} WHERE ${exprSql(parse(o.expr))}`;
            break;
          case 'calc': {
            const e = exprSql(parse(o.expr));
            body = cols.includes(o.name) ? `SELECT * REPLACE (${e} AS ${sqlIdent(o.name)}) FROM ${prev}` : `SELECT *, ${e} AS ${sqlIdent(o.name)} FROM ${prev}`;
            break;
          }
          case 'distinct':
            body = `SELECT DISTINCT ${o.columns.length ? o.columns.map(sqlIdent).join(', ') : '*'} FROM ${prev}`;
            break;
          case 'group': {
            const aggs = o.aggs.map((a) => {
              const f = SQL_AGG[a.fn] ?? no(`the ${AGG_NAME[a.fn].toLowerCase()} summary`);
              return `${f(sqlIdent(a.column))} AS ${sqlIdent(aggName(a))}`;
            });
            body = `SELECT ${[...o.by.map(sqlIdent), ...aggs].join(', ')} FROM ${prev}${o.by.length ? ` GROUP BY ${o.by.map(sqlIdent).join(', ')}` : ''}`;
            break;
          }
          case 'sort':
            body = `SELECT * FROM ${prev} ORDER BY ${o.keys.map((k) => `${sqlIdent(k.column)} ${k.desc ? 'DESC' : 'ASC'} NULLS LAST`).join(', ')}`;
            sortedLast = true;
            break;
          case 'sample':
            if (o.how !== 'first' || o.n === undefined) no('this kind of sample');
            body = `SELECT * FROM ${prev} LIMIT ${o.n}`;
            sortedLast = true;
            break;
          default:
            body = no('this step');
        }
        const name = `step${i + 1}`;
        ctes.push(`-- ${STEP_WORD[o.op]}\n${name} AS (\n  ${body}\n)`);
        prev = name;
      } else {
        switch (o.op) {
          case 'select':
            lines.push(`df = df[[${o.columns.map(pyStr).join(', ')}]]`);
            break;
          case 'rename':
            lines.push(`df = df.rename(columns={${pyStr(o.from)}: ${pyStr(o.to)}})`);
            break;
          case 'filter':
            lines.push(`df = df[${exprPy(parse(o.expr), true)}]`);
            break;
          case 'calc':
            lines.push(`df = df.assign(**{${pyStr(o.name)}: ${exprPy(parse(o.expr), false)}})`);
            break;
          case 'sort':
            lines.push(`df = df.sort_values([${o.keys.map((k) => pyStr(k.column)).join(', ')}], ascending=[${o.keys.map((k) => (k.desc ? 'False' : 'True')).join(', ')}], na_position="last", kind="stable")`);
            break;
          case 'dedupe':
            if (o.ignoreCase) no('ignoring case');
            lines.push(`df = df.drop_duplicates(${o.columns.length ? `subset=[${o.columns.map(pyStr).join(', ')}], ` : ''}keep=${pyStr(o.keep)})`);
            break;
          case 'distinct':
            lines.push(`df = df${o.columns.length ? `[[${o.columns.map(pyStr).join(', ')}]]` : ''}.drop_duplicates()`);
            break;
          case 'group': {
            if (!o.by.length) no('a summary of the whole table');
            const parts = o.aggs.map((a) => `${pyStr(aggName(a))}: (${pyStr(a.fn === 'count' ? o.by[0] : a.column)}, ${pyStr(a.fn === 'count' ? 'size' : (PY_AGG[a.fn] ?? no(`the ${AGG_NAME[a.fn].toLowerCase()} summary`)))})`);
            lines.push(`df = df.groupby([${o.by.map(pyStr).join(', ')}], sort=False, dropna=False).agg(**{${parts.join(', ')}}).reset_index()`);
            break;
          }
          case 'sample':
            if (o.how === 'first' && o.n !== undefined) lines.push(`df = df.head(${o.n})`);
            else if (o.how === 'last' && o.n !== undefined) lines.push(`df = df.tail(${o.n})`);
            else no('this kind of sample');
            break;
          default:
            no('this step');
        }
      }
      done++;
    } catch (e) {
      stoppedAt = { step: i + 1, why: e instanceof NoCode ? e.message : 'the formula has a mistake' };
      break;
    }
  }
  const stopNote = stoppedAt ? `Step ${stoppedAt.step} (${STEP_WORD[ops[stoppedAt.step - 1].op]}) has no exact ${lang === 'sql' ? 'SQL' : 'pandas'} version (${stoppedAt.why}); the code stops before it.` : '';
  if (lang === 'sql') {
    const head = `-- From the FreeTool Data Converter. Starts from the table after Clean.\n-- DuckDB SQL. Row order can differ unless the last step sorts.${stopNote ? `\n-- ${stopNote}` : ''}`;
    const code = ctes.length ? `${head}\nWITH\n${ctes.join(',\n')}\nSELECT * FROM ${prev};\n` : `${head}\nSELECT * FROM ${prev};\n`;
    return { code, done, stoppedAt };
  }
  const head = `# From the FreeTool Data Converter. Starts from the table after Clean, as a DataFrame named df.${stopNote ? `\n# ${stopNote}` : ''}\nimport pandas as pd\n`;
  return { code: `${head}\n${lines.join('\n')}${lines.length ? '\n' : ''}`, done, stoppedAt };
};
