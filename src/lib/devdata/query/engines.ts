/*
 * The query registry: JSONPath, JSON Pointer, JMESPath, JSONata and SQL behind one call.
 * Libraries load only when their engine is used. None of them can reach JavaScript globals:
 * JMESPath and JSONata are interpreters, SQL runs in SQLite (sql.js) with no file or network
 * access. Run them in the studio worker, which is stopped if a query takes too long.
 */
import { adopt, hasBigNumbers, isStruct, toPlain, type Value } from '../value';
import { getAt } from '../json/pointer';
import { runJsonPath } from './jsonpath';
import { QueryError } from './expr';

export type QueryEngine = 'jsonpath' | 'pointer' | 'jmespath' | 'jsonata' | 'sql';

export interface QueryEngineInfo {
  id: QueryEngine;
  name: string;
  placeholder: string;
  examples: { label: string; query: string }[];
  /** Shown under the box. */
  note: string;
  docs: string;
}

export const QUERY_ENGINES: QueryEngineInfo[] = [
  {
    id: 'jsonpath',
    name: 'JSONPath',
    placeholder: '$.menu[*].name',
    note: 'RFC 9535: .name, [0], [-1], [*], [1:3], .., [?@.price < 10], length(), match(), search(). Each match shows its path.',
    docs: 'https://www.rfc-editor.org/rfc/rfc9535',
    examples: [
      { label: 'Every name', query: '$..name' },
      { label: 'First item', query: '$.menu[0]' },
      { label: 'Cheap items', query: '$.menu[?@.price < 200]' },
      { label: 'Last two', query: '$.menu[-2:]' },
    ],
  },
  {
    id: 'pointer',
    name: 'JSON Pointer',
    placeholder: '/menu/0/name',
    note: 'RFC 6901: one exact place, keys split by /. Write ~1 for a / inside a key and ~0 for ~.',
    docs: 'https://www.rfc-editor.org/rfc/rfc6901',
    examples: [
      { label: 'A field', query: '/address/city' },
      { label: 'An item', query: '/menu/1' },
    ],
  },
  {
    id: 'jmespath',
    name: 'JMESPath',
    placeholder: 'menu[?price > `100`].name',
    note: 'The query language of the AWS CLI: projections, filters, pipes and functions such as sort_by(), length() and join().',
    docs: 'https://jmespath.org/specification.html',
    examples: [
      { label: 'Names', query: 'menu[*].name' },
      { label: 'Filter', query: 'menu[?price > `100`].{name: name, price: price}' },
      { label: 'Sort', query: 'sort_by(menu, &price)[*].name' },
    ],
  },
  {
    id: 'jsonata',
    name: 'JSONata',
    placeholder: 'menu[price > 100].name',
    note: 'Query and reshape: filters, $sum(), $map(), string functions and object building. Runs in its own sandbox with a time limit.',
    docs: 'https://docs.jsonata.org/overview',
    examples: [
      { label: 'Total', query: '$sum(menu.price)' },
      { label: 'Reshape', query: 'menu.{ "item": name, "cost": price & " INR" }' },
      { label: 'Count', query: '$count(menu[price > 100])' },
    ],
  },
  {
    id: 'sql',
    name: 'SQL',
    placeholder: 'SELECT name, price FROM data WHERE price > 100',
    note: 'SQLite on the list in your document (or the first list inside it) as the table "data". Nested values are JSON text: use json_extract(col, \'$.key\').',
    docs: 'https://www.sqlite.org/lang_select.html',
    examples: [
      { label: 'All rows', query: 'SELECT * FROM data' },
      { label: 'Filter', query: 'SELECT name, price FROM data WHERE price > 100 ORDER BY price DESC' },
      { label: 'Group', query: 'SELECT count(*) AS items, avg(price) AS avg_price FROM data' },
    ],
  },
];

export interface QueryResult {
  values: Value[];
  /** JSON Pointers of the matches (JSONPath and Pointer only). */
  pointers?: string[];
  count: number;
  /** One value (JMESPath, JSONata) vs a list of matches. */
  single: boolean;
  notes: string[];
  ms: number;
}

export interface QueryOptions {
  maxResults?: number;
}

/** The array SQL treats as the table: the document itself or its first list of objects. */
export const findTable = (doc: Value): { rows: Value[]; path: string } | null => {
  if (Array.isArray(doc)) return { rows: doc, path: '' };
  if (isStruct(doc)) {
    for (const k of Object.keys(doc)) {
      const v = doc[k];
      if (Array.isArray(v) && v.length && v.some(isStruct)) return { rows: v, path: `/${k}` };
    }
    return { rows: [doc], path: '' };
  }
  return null;
};

export const runQuery = async (engine: QueryEngine, query: string, doc: Value, o: QueryOptions = {}): Promise<QueryResult> => {
  const t0 = Date.now();
  const max = o.maxResults ?? 10_000;
  const notes: string[] = [];
  const done = (values: Value[], single: boolean, pointers?: string[]): QueryResult => {
    if (values.length > max) {
      notes.push(`Showing the first ${max.toLocaleString('en')} of ${values.length.toLocaleString('en')} results.`);
      values = values.slice(0, max);
      pointers = pointers?.slice(0, max);
    }
    return { values, pointers, count: values.length, single, notes, ms: Date.now() - t0 };
  };
  const q = query.trim();
  if (!q) throw new QueryError('Write a query first');
  if (q.length > 20_000) throw new QueryError('The query is too long');
  const big = hasBigNumbers(doc);

  switch (engine) {
    case 'jsonpath': {
      const m = runJsonPath(doc, q, { maxResults: Math.max(max, 100_000) });
      return done(
        m.map((x) => x.value),
        false,
        m.map((x) => x.pointer),
      );
    }
    case 'pointer': {
      const p = q === '/' ? '/' : q.replace(/^#/, '');
      if (p && !p.startsWith('/')) throw new QueryError('A JSON Pointer starts with / (for example /menu/0/name)');
      const v = getAt(doc, p);
      if (v === undefined) return done([], false, []);
      return done([v], false, [p]);
    }
    case 'jmespath': {
      const { search } = await import('jmespath');
      if (big) notes.push('Numbers too long for JavaScript were rounded for JMESPath; JSONPath and Pointer keep them exact.');
      let r: unknown;
      try {
        r = search(toPlain(doc, { protoObjects: true }) as never, q);
      } catch (e) {
        throw new QueryError((e as Error).message);
      }
      return done([adopt(r)], true);
    }
    case 'jsonata': {
      const jsonata = (await import('jsonata')).default;
      if (big) notes.push('Numbers too long for JavaScript were rounded for JSONata; JSONPath and Pointer keep them exact.');
      let expr;
      try {
        expr = jsonata(q);
      } catch (e) {
        const err = e as { message: string; position?: number };
        throw new QueryError(err.message, err.position);
      }
      let r: unknown;
      try {
        r = await expr.evaluate(toPlain(doc, { protoObjects: true }));
      } catch (e) {
        const err = e as { message: string; position?: number };
        throw new QueryError(err.message, err.position);
      }
      if (r === undefined) return done([], true);
      // JSONata sequences are arrays with a marker; adopt drops it
      return done([adopt(r)], true);
    }
    case 'sql': {
      const t = findTable(doc);
      if (!t) throw new QueryError('SQL needs a list of objects (rows). This document is a single value.');
      if (t.path) notes.push(`The table "data" is the list at ${t.path}.`);
      const { runSql } = await import('./sql');
      const rows = await runSql(t.rows, q, max);
      if (rows.truncated) notes.push(`Showing the first ${max.toLocaleString('en')} rows.`);
      return done(rows.values, false);
    }
  }
};
