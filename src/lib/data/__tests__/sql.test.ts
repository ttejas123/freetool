import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { limits } from '../limits';
import { SqlEngine, tableName, type SqlBindings } from '../sql';
import { Decimal, LocalDate, show, type Value } from '../value';

const require = createRequire(import.meta.url);
const DIST = join(process.cwd(), 'node_modules/@duckdb/duckdb-wasm/dist/');

const openNode = async (): Promise<SqlBindings> => {
  const duck = require('@duckdb/duckdb-wasm/blocking');
  const db = await duck.createDuckDB({ mvp: { mainModule: DIST + 'duckdb-mvp.wasm', mainWorker: '' }, eh: { mainModule: DIST + 'duckdb-eh.wasm', mainWorker: '' } }, new duck.VoidLogger(), duck.NODE_RUNTIME);
  await db.instantiate();
  const c = db.connect();
  return {
    query: (sql: string) => c.useUnsafe((b: { runQuery: (id: number, s: string) => Uint8Array }, id: number) => b.runQuery(id, sql)),
    insertArrow: (name: string, bytes: Uint8Array) => c.insertArrowFromIPCStream(bytes, { name }),
  };
};

const meta = { format: 't', details: [], warnings: [] };
const table = (cols: Record<string, Value[]>): Dataset => ({ rows: cols[Object.keys(cols)[0]].length, meta, columns: Object.keys(cols).map((n) => makeColumn(n, cols[n])) });
const orders = table({ id: [1, 2, 3], city: ['Pune', 'Oslo', 'Pune'], amount: [Decimal.parse('12345678901234567890.50'), Decimal.parse('0.25'), Decimal.parse('4.25')], day: [LocalDate.of(1969, 7, 20), LocalDate.of(2024, 2, 29), null], big: [9007199254740993n, 1n, 2n] });
const cities = table({ city: ['Pune', 'Oslo'], country: ['India', 'Norway'] });
const L = limits(4);
const vals = (ds: Dataset, name: string) => ds.columns.find((c) => c.name === name)!.values.map((v) => (v === null ? null : show(v)));

const engine = new SqlEngine(openNode);
const sync = () => engine.sync([{ name: 'orders', version: '1', dataset: () => orders }, { name: 'cities', version: '1', dataset: () => cities }]);

test('queries over open files keep exact values', async () => {
  await sync();
  const r = await engine.run('SELECT o.city, c.country, sum(amount) AS total, max(big) AS big, min(day) AS first FROM orders o JOIN cities c USING (city) GROUP BY ALL ORDER BY total DESC', L);
  assert.deepEqual(vals(r, 'city'), ['Pune', 'Oslo']);
  assert.deepEqual(vals(r, 'total'), ['12345678901234567894.75', '0.25']);
  assert.deepEqual(vals(r, 'big'), ['9007199254740993', '1']);
  assert.deepEqual(vals(r, 'first'), ['1969-07-20', '2024-02-29']);
});

test('the sandbox: no files, no network, no extensions, settings locked', async () => {
  await sync();
  for (const q of ["SELECT * FROM read_csv('/etc/passwd')", "COPY orders TO 'out.csv'", "ATTACH 'x.db'", 'LOAD httpfs', "SELECT * FROM 'https://example.com/x.parquet'", 'SET enable_external_access = true', "SET lock_configuration = false"]) {
    await assert.rejects(engine.run(q, L), Error, q);
  }
  // the tables are still there afterwards
  assert.equal((await engine.run('SELECT count(*) AS n FROM orders', L)).columns[0].values[0], 3n);
});

test('changed tables are sent again; closed files are dropped; errors are clear', async () => {
  await engine.sync([{ name: 'orders', version: '2', dataset: () => table({ id: [7] }) }]);
  assert.deepEqual(vals(await engine.run('SELECT * FROM orders', L), 'id'), ['7']);
  await assert.rejects(engine.run('SELECT * FROM cities', L), /cities/);
  await assert.rejects(engine.run('SELEC 1', L), /syntax error/i);
  await assert.rejects(engine.run('  ', L), /Write a query/);
});

test('table names from file names', () => {
  const taken = new Set<string>();
  assert.deepEqual(['Sales 2024.csv', 'sales-2024.xlsx', '2023.json', 'Café.parquet', '.csv'].map((n) => tableName(n, taken)), ['sales_2024', 'sales_2024_2', 't_2023', 'cafe', 't_']);
});
