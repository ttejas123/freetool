/*
 * SQL over a list of objects with SQLite (sql.js, the Data Converter's copy). The rows become a
 * table "data" in a private in-memory database; nested values are stored as JSON text so
 * json_extract() works on them. Integers keep 64 bits; longer numbers are stored as text.
 */
import { loadSqlJs } from '@/lib/data/sqlite';
import { stringify } from '../json/stringify';
import { Decimal, isStruct, struct, type Value } from '../value';
import { QueryError } from './expr';

const quoteIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;

const cell = (v: Value | undefined): string | number | bigint | null | Uint8Array => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return v >= -(2n ** 63n) && v < 2n ** 63n ? v : v.toString();
  if (typeof v === 'string') return v;
  if (v instanceof Decimal) return v.fitsFloat() ? v.toNumber() : v.toString();
  if (v instanceof Uint8Array) return v;
  if (Array.isArray(v) || isStruct(v)) return stringify(v, { indent: 0 });
  return String(v);
};

export const runSql = async (rows: Value[], sql: string, max: number): Promise<{ values: Value[]; truncated: boolean }> => {
  const SQL = await loadSqlJs();
  const db = new SQL.Database();
  try {
    const cols: string[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (isStruct(r)) {
        for (const k of Object.keys(r)) {
          if (!seen.has(k)) {
            seen.add(k);
            cols.push(k);
          }
        }
      } else if (!seen.has('value')) {
        seen.add('value');
        cols.push('value');
      }
      if (cols.length > 2000) throw new QueryError('This list has more than 2,000 different fields; SQLite cannot hold them as columns');
    }
    if (!cols.length) cols.push('value');
    db.run(`CREATE TABLE data (${cols.map(quoteIdent).join(', ')})`);
    db.run('BEGIN');
    const ins = db.prepare(`INSERT INTO data VALUES (${cols.map(() => '?').join(',')})`);
    for (const r of rows) ins.run(cols.map((c) => cell(isStruct(r) ? r[c] : c === 'value' ? r : null)) as never);
    ins.free();
    db.run('COMMIT');

    // run every statement; the last one that returns rows is the result
    let out: Value[] = [];
    let truncated = false;
    let any = false;
    try {
      // iterateStatements exists in sql.js >= 1.6 but is missing from its type definitions
      type Stmt = { getColumnNames(): string[]; step(): boolean; free(): void; get(p: null, o: { useBigInt: boolean }): unknown[] };
      for (const stmt of (db as unknown as { iterateStatements(sql: string): Iterable<Stmt> }).iterateStatements(sql)) {
        const names = stmt.getColumnNames();
        if (!names.length) {
          while (stmt.step());
          stmt.free();
          continue;
        }
        any = true;
        out = [];
        truncated = false;
        while (stmt.step()) {
          if (out.length >= max) {
            truncated = true;
            break;
          }
          const vals = stmt.get(null, { useBigInt: true }) as unknown[];
          const o = struct();
          names.forEach((n, i) => {
            const v = vals[i];
            o[n] = typeof v === 'bigint' ? (Number.isSafeInteger(Number(v)) ? Number(v) : v) : v instanceof Uint8Array ? v : (v as Value);
          });
          out.push(o);
        }
        stmt.free();
      }
    } catch (e) {
      throw new QueryError((e instanceof Error ? e.message : String(e)).slice(0, 600));
    }
    if (!any) throw new QueryError('The SQL ran but returned no rows. Use SELECT to see results.');
    return { values: out, truncated };
  } finally {
    db.close();
  }
};
