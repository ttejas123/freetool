/*
 * SQLite database files, read and written with sql.js (SQLite compiled to WebAssembly, MIT).
 * The database lives only in memory: sql.js has no file system or network access here.
 *
 * Read: each table and view is a "sheet". Integers stay exact (64-bit), BLOBs are binary, and
 * text in DATE / DATETIME / TIMESTAMP columns is read as dates and times.
 * Write: one table. Decimals as TEXT (every digit kept), dates and times as ISO text, yes/no as
 * 0/1, lists and objects as JSON text. Each change is reported.
 */
import type { Dataset } from './dataset';
import { fromRecords } from './dataset';
import { DataError, LimitError, checkCells, type Limits } from './limits';
import { LossLog } from './loss';
import type { ReadOptions, WriteOptions, WriteResult } from './options';
import { typeTextColumn } from './types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, struct, type Value } from './value';

type SqlJs = typeof import('sql.js');
type SqlStatic = Awaited<ReturnType<SqlJs['default']>>;
let engine: Promise<SqlStatic> | null = null;

/** sql.js, loaded once (also used by the JSON Studio's SQL queries). */
export const loadSqlJs = (): Promise<SqlStatic> => {
  engine ??= (async () => {
    const init = (await import('sql.js')).default;
    const inBrowser = typeof self !== 'undefined' && typeof (self as { location?: Location }).location?.origin === 'string' && (self as { location: Location }).location.origin !== 'null';
    // in Node (tests) sql.js finds the .wasm next to itself
    return inBrowser ? init({ locateFile: () => `${self.location.origin}/wasm/sqljs/sql-wasm-browser.wasm` }) : init();
  })();
  engine.catch(() => (engine = null));
  return engine;
};

const MAGIC = 'SQLite format 3\u0000';
export const isSqlite = (b: Uint8Array) => b.length >= 16 && String.fromCharCode(...b.subarray(0, 16)) === MAGIC;

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

export const readSqlite = async (bytes: Uint8Array, o: ReadOptions, l: Limits): Promise<{ dataset: Dataset; sheets?: string[] }> => {
  if (!isSqlite(bytes)) throw new DataError('This is not a SQLite database.');
  const SQL = await loadSqlJs();
  let db;
  try {
    db = new SQL.Database(bytes);
  } catch {
    throw new DataError('This SQLite database could not be opened. It may be damaged.');
  }
  try {
    let tables: { name: string; type: string }[];
    try {
      const r = db.exec("SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name");
      tables = (r[0]?.values ?? []).map((v) => ({ name: String(v[0]), type: String(v[1]) }));
    } catch {
      throw new DataError('This SQLite database is damaged or encrypted.');
    }
    if (!tables.length) throw new DataError('This database has no tables.');
    // the chosen table, else the first one with rows
    const rowsIn = (name: string) => Number(db.exec(`SELECT EXISTS (SELECT 1 FROM ${quote(name)})`)[0]?.values[0][0] ?? 0);
    const t = tables.find((x) => x.name === o.sheet) ?? tables.find((x) => x.type === 'table' && rowsIn(x.name)) ?? tables[0];
    const info = db.exec(`PRAGMA table_info(${quote(t.name)})`)[0];
    const cols = (info?.values ?? []).map((v) => ({ name: String(v[1]), decl: String(v[2] ?? '').toUpperCase() }));
    const count = Number(db.exec(`SELECT count(*) FROM ${quote(t.name)}`)[0]?.values[0][0] ?? 0);
    checkCells(count, cols.length, l);
    const stmt = db.prepare(`SELECT * FROM ${quote(t.name)}`);
    const names = stmt.getColumnNames();
    const rows: Value[] = [];
    try {
      while (stmt.step()) {
        const vals = stmt.get(null, { useBigInt: true }) as (number | bigint | string | Uint8Array | null)[];
        const r = struct();
        names.forEach((n, i) => {
          const v = vals[i];
          r[n] = typeof v === 'bigint' ? (v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v) : v;
        });
        rows.push(r);
        if (rows.length > count + 1) throw new LimitError('This table changed size while being read.');
      }
    } finally {
      stmt.free();
    }
    const ds = fromRecords(rows, 'sqlite');
    // empty tables still show their columns
    if (!rows.length) ds.columns = names.map((n) => ({ name: n, type: { t: 'null' }, values: [] }));
    const declOf = new Map(cols.map((c) => [c.name, c.decl]));
    ds.columns = ds.columns.map((c) => {
      const decl = declOf.get(c.name) ?? '';
      if (c.type.t === 'string' && /DATE|TIME/.test(decl)) {
        const { type, values } = typeTextColumn(c.values as (string | null)[], { on: true, dates: true, datesOnly: true });
        return { ...c, type, values: values as Value[] };
      }
      if (/^BOOL/.test(decl) && c.values.every((v) => v === null || v === 0 || v === 1)) return { ...c, type: { t: 'bool' }, values: c.values.map((v) => (v === null ? null : v === 1)) };
      return c;
    });
    ds.meta.details.push({ label: t.type === 'view' ? 'View' : 'Table', value: t.name }, { label: 'Tables in the file', value: String(tables.length) });
    return { dataset: ds, sheets: tables.length > 1 ? tables.map((x) => x.name) : undefined };
  } finally {
    db.close();
  }
};

export const writeSqlite = async (ds: Dataset, o: WriteOptions): Promise<WriteResult> => {
  const SQL = await loadSqlJs();
  const log = new LossLog();
  const db = new SQL.Database();
  try {
    const table = o.table.trim() || 'data';
    const decl = ds.columns.map((c) => {
      switch (c.type.t) {
        case 'bool':
          return 'BOOLEAN';
        case 'int':
        case 'bigint':
          // values beyond 64 bits are stored as text, which an INTEGER column would turn into a float
          return c.values.every((v) => typeof v !== 'bigint' || (v >= -9223372036854775808n && v <= 9223372036854775807n)) ? 'INTEGER' : 'TEXT';
        case 'float':
          return 'REAL';
        case 'decimal':
          // TEXT keeps every digit (a DECIMAL column would store a float)
          return 'TEXT';
        case 'date':
          return 'DATE';
        case 'time':
          return 'TIME';
        case 'timestamp':
          return 'TIMESTAMP';
        case 'binary':
          return 'BLOB';
        default:
          return 'TEXT';
      }
    });
    const pk = o.primaryKey && ds.columns.find((c) => c.name === o.primaryKey);
    let usePk = false;
    if (pk) {
      const seen = new Set<string>();
      usePk = pk.values.every((v) => v !== null && !seen.has(String(v)) && (seen.add(String(v)), true));
      if (!usePk) log.add('dropped', pk.name, 'Primary key left out: values repeat or are empty');
    }
    db.run(`CREATE TABLE ${quote(table)} (${ds.columns.map((c, i) => `${quote(c.name)} ${decl[i]}${usePk && pk && c.name === pk.name ? ' PRIMARY KEY' : ''}${o.notNull && c.values.every((v) => v !== null) ? ' NOT NULL' : ''}`).join(', ')})`);
    const conv = ds.columns.map((c) => (v: Value): number | bigint | string | Uint8Array | null => {
      if (v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'number') return v;
      if (typeof v === 'bigint') {
        if (v >= -9223372036854775808n && v <= 9223372036854775807n) return v;
        log.add('text', c.name, 'Integers outside the signed 64-bit range written as text');
        return String(v);
      }
      if (typeof v === 'string' || v instanceof Uint8Array) return v;
      if (v instanceof Decimal) {
        log.add('text', c.name, 'Decimals written as text to keep every digit (SQLite numbers are floating point)');
        return v.toString();
      }
      if (v instanceof LocalDate || v instanceof TimeOfDay) return v.toString();
      if (v instanceof Timestamp) return v.toString();
      log.add('text', c.name, 'Lists and objects written as JSON text');
      return jsonText(v);
    });
    db.run('BEGIN');
    const stmt = db.prepare(`INSERT INTO ${quote(table)} VALUES (${ds.columns.map(() => '?').join(', ')})`);
    try {
      for (let r = 0; r < ds.rows; r++) stmt.run(ds.columns.map((c, i) => conv[i](c.values[r] ?? null)));
    } finally {
      stmt.free();
    }
    db.run('COMMIT');
    return { bytes: db.export(), rows: ds.rows, losses: log.list() };
  } finally {
    db.close();
  }
};
