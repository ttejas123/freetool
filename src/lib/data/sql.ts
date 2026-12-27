/*
 * SQL over the open files with DuckDB (WebAssembly, on this device). Each file is a table; its
 * current table (after reading, cleaning and steps) is sent to DuckDB as Arrow, and results come
 * back as Arrow bytes and are read exactly like an Arrow file.
 *
 * Locked down before any query: no file system, no network, no extension loading, and the
 * settings cannot be changed back from SQL.
 */
import type { Dataset } from './dataset';
import { DataError, type Limits } from './limits';
import { defaultWrite } from './options';
import { readArrow } from './readers/arrow';
import { writeArrow } from './writers/arrow';

/** What the engine needs from DuckDB (the browser and Node builds both provide it). */
export interface SqlBindings {
  /** Runs SQL and returns the last result as an Arrow IPC stream. */
  query(sql: string): Uint8Array;
  insertArrow(table: string, ipcStream: Uint8Array): void;
}

export const LOCKDOWN = ['SET autoinstall_known_extensions = false', 'SET autoload_known_extensions = false', 'SET enable_external_access = false', 'SET lock_configuration = true'];

/** A safe, readable table name from a file name: "Sales 2024.csv" → sales_2024. */
export const tableName = (file: string, taken: Set<string>): string => {
  let base = file
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!base || /^\d/.test(base)) base = `t_${base}`;
  let name = base;
  for (let k = 2; taken.has(name); k++) name = `${base}_${k}`;
  taken.add(name);
  return name;
};

const quoteIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;

export interface SqlTable {
  name: string;
  /** Changes when the table's contents change. */
  version: string;
  dataset: () => Dataset;
}

export class SqlEngine {
  private loaded = new Map<string, string>();
  private ready: Promise<SqlBindings> | null = null;

  constructor(private open: () => Promise<SqlBindings>) {}

  private bindings(): Promise<SqlBindings> {
    this.ready ??= this.open().then((b) => {
      for (const s of LOCKDOWN) b.query(s);
      return b;
    });
    return this.ready;
  }

  /** Sends tables that changed and drops ones that are gone. */
  async sync(tables: SqlTable[]) {
    const b = await this.bindings();
    const names = new Set(tables.map((t) => t.name));
    for (const name of [...this.loaded.keys()]) {
      if (!names.has(name)) {
        b.query(`DROP TABLE IF EXISTS ${quoteIdent(name)}`);
        this.loaded.delete(name);
      }
    }
    for (const t of tables) {
      if (this.loaded.get(t.name) === t.version) continue;
      const ds = t.dataset();
      const w = writeArrow(ds, defaultWrite(), 'stream');
      b.query(`DROP TABLE IF EXISTS ${quoteIdent(t.name)}`);
      b.insertArrow(t.name, w.bytes);
      this.loaded.set(t.name, t.version);
    }
  }

  async run(sql: string, limits: Limits): Promise<Dataset> {
    const text = sql.trim();
    if (!text) throw new DataError('Write a query first, such as SELECT * FROM your_table.');
    if (text.length > 200_000) throw new DataError('The query is too long.');
    const b = await this.bindings();
    let bytes: Uint8Array;
    try {
      bytes = b.query(text);
    } catch (e) {
      // DuckDB's messages name the problem and position; they never contain table data
      throw new DataError((e instanceof Error ? e.message : String(e)).replace(/^(Error: )+/, '').slice(0, 1200));
    }
    const ds = readArrow(bytes, 'arrows', limits);
    return { ...ds, meta: { ...ds.meta, format: 'sql', details: [{ label: 'Query', value: text.slice(0, 500) }], warnings: [] } };
  }
}
