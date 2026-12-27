import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { limits } from '../limits';
import { applyOps, type Op } from '../ops';
import { columnCheck, makeRecipe, parseRecipe, recipeCode, recipeText, resolveFiles } from '../recipe';
import { SqlEngine, type SqlBindings } from '../sql';
import { defaultSteps } from '../transform';
import { Decimal, show, type Value } from '../value';

const meta = { format: 't', details: [], warnings: [] };
const table = (cols: Record<string, Value[]>): Dataset => ({ rows: cols[Object.keys(cols)[0]].length, meta, columns: Object.keys(cols).map((n) => makeColumn(n, cols[n])) });
const L = limits(4);
const rows = (ds: Dataset) => Array.from({ length: ds.rows }, (_, r) => ds.columns.map((c) => (c.values[r] === null ? null : show(c.values[r]))));

const sales = table({
  city: ['Pune', 'Oslo', 'Pune', 'Lima', null, 'Oslo'],
  item: ['tea', 'coffee', 'tea', 'tea', 'cake', 'cake'],
  qty: [2, 1, 5, null, 3, 4],
  price: [Decimal.parse('1.10'), Decimal.parse('3.25'), Decimal.parse('1.10'), Decimal.parse('0.90'), Decimal.parse('2.00'), Decimal.parse('2.50')],
});

test('a recipe saves and loads back the same steps; files are named, then found again', () => {
  const ops: Op[] = [
    { id: 'a', op: 'filter', expr: 'qty > 1' },
    { id: 'b', op: 'join', with: 'd1', how: 'left', on: [{ left: 'city', right: 'city' }] },
    { id: 'c', op: 'union', with: ['d1', 'd2'], match: 'name' },
    { id: 'd', op: 'map', spec: { fields: [{ name: 'x', from: 'a.b', type: 'int', required: true, default: '0' }], order: 'dmy' } },
    { id: 'e', op: 'calc', name: 'n', expr: '1', off: true },
  ];
  const names: Record<string, string> = { d1: 'cities.csv', d2: 'more.csv' };
  const r = makeRecipe('Weekly', ['city', 'qty'], { ...defaultSteps(), dedupe: true }, ops, (k) => names[k]);
  const back = parseRecipe(recipeText(r));
  assert.equal(back.name, 'Weekly');
  assert.equal(back.clean.dedupe, true);
  assert.deepEqual(back.columns, ['city', 'qty']);
  assert.equal(back.steps.length, 5);
  assert.equal(back.steps[4].off, true);
  const j = back.steps[1];
  assert.ok(j.op === 'join' && j.with === 'cities.csv');
  const keys = resolveFiles(back.steps, (n) => Object.keys(names).find((k) => names[k] === n));
  const j2 = keys[1];
  const u2 = keys[2];
  assert.ok(j2.op === 'join' && j2.with === 'd1');
  assert.ok(u2.op === 'union' && u2.with.join() === 'd1,d2');
  const m = back.steps[3];
  assert.ok(m.op === 'map' && m.spec.fields[0].required && m.spec.order === 'dmy');
  // ids are new, so two loads never collide
  assert.notEqual(back.steps[0].id, 'a');
});

test('loading refuses what is not a recipe, and drops what it does not know', () => {
  assert.throws(() => parseRecipe('nope'), /not JSON/);
  assert.throws(() => parseRecipe('{"freetool":"palette"}'), /not a FreeTool data recipe/);
  assert.throws(() => parseRecipe('{"freetool":"data-recipe","v":2,"steps":[]}'), /newer version/);
  assert.throws(() => parseRecipe('{"freetool":"data-recipe","v":1,"steps":[{"op":"eval","code":"x"}]}'), /Step 1 .*not a step/);
  assert.throws(() => parseRecipe('{"freetool":"data-recipe","v":1,"steps":[{"op":"filter","expr":5}]}'), /Step 1 .*formula should be text/);
  assert.throws(() => parseRecipe('{"freetool":"data-recipe","v":1,"steps":[{"op":"sort","keys":"x"}]}'), /Step 1/);
  assert.throws(() => parseRecipe(JSON.stringify({ freetool: 'data-recipe', v: 1, steps: Array.from({ length: 301 }, () => ({ op: 'distinct' })) })), /more than 300/);
  // extra keys, including prototype tricks, do not survive
  const r = parseRecipe('{"freetool":"data-recipe","v":1,"__proto__":{"polluted":1},"steps":[{"op":"filter","expr":"a > 1","__proto__":{"x":1},"constructor":{"prototype":{"y":2}},"extra":"z"}]}');
  assert.deepEqual(Object.keys(r.steps[0]).sort(), ['expr', 'id', 'op']);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(({} as Record<string, unknown>).y, undefined);
  // numbers are clamped
  const s = parseRecipe('{"freetool":"data-recipe","v":1,"steps":[{"op":"split","column":"a","by":",","parts":1e9,"keep":"yes"}]}').steps[0];
  assert.ok(s.op === 'split' && s.parts === 50 && s.keep === false);
});

test('column check', () => {
  const r = makeRecipe('x', ['a', 'b', 'c'], defaultSteps(), [], () => undefined);
  assert.deepEqual(columnCheck(r, ['a', 'c', 'd']), { missing: ['b'], extra: ['d'] });
});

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

/** Runs the steps in our engine and the generated SQL in DuckDB; the answers must match. */
const sameAsSql = async (engine: SqlEngine, ops: Op[]) => {
  const ours = applyOps(sales, null, ops, { get: () => undefined, limits: L });
  assert.ok(ours.reports.every((r) => !r.error), JSON.stringify(ours.reports));
  const before = [sales.columns.map((c) => c.name), ...ours.reports.map((r) => r.columns)];
  const { code, stoppedAt } = recipeCode(ops, before, 'sql', 'sales');
  assert.equal(stoppedAt, undefined, code);
  await engine.sync([{ name: 'sales', version: '1', dataset: () => sales }]);
  const theirs = await engine.run(code, L);
  assert.deepEqual(
    theirs.columns.map((c) => c.name),
    ours.dataset.columns.map((c) => c.name),
  );
  return { ours: rows(ours.dataset), theirs: rows(theirs), code };
};

test('generated SQL gives the same answer as the steps (run in DuckDB)', async () => {
  const engine = new SqlEngine(openNode);
  // ends with a sort, so row order must match too
  const a = await sameAsSql(engine, [
    { id: '1', op: 'filter', expr: 'qty >= 2 and city is not null' },
    { id: '2', op: 'calc', name: 'total', expr: 'qty * price' },
    { id: '3', op: 'calc', name: 'label', expr: 'upper(city) & "-" & item' },
    { id: '4', op: 'rename', from: 'item', to: 'product' },
    { id: '5', op: 'sort', keys: [{ column: 'total', desc: true }] },
  ]);
  assert.deepEqual(a.theirs, a.ours, a.code);
  // grouping: same groups and values; SQL order is free, so compare sorted
  const g = await sameAsSql(engine, [
    { id: '1', op: 'calc', name: 'qty', expr: 'coalesce(qty, 0)' },
    { id: '2', op: 'group', by: ['item'], aggs: [{ column: 'qty', fn: 'sum' }, { column: 'city', fn: 'count_values' }, { column: 'city', fn: 'count' }, { column: 'price', fn: 'max' }] },
  ]);
  const key = (r: (string | null)[]) => JSON.stringify(r);
  assert.deepEqual(g.theirs.map(key).sort(), g.ours.map(key).sort(), g.code);
  const d = await sameAsSql(engine, [
    { id: '1', op: 'filter', expr: 'item in ("tea", "cake") and not (qty < 3)' },
    { id: '2', op: 'distinct', columns: ['item'] },
  ]);
  assert.deepEqual(d.theirs.map(key).sort(), d.ours.map(key).sort(), d.code);
});

test('code export stops at the first step without an exact translation', () => {
  const cols = [['a', 'b']];
  const r = recipeCode(
    [
      { id: '1', op: 'filter', expr: 'a > 1' },
      { id: '2', op: 'calc', name: 'c', expr: 'a / b' },
      { id: '3', op: 'select', columns: ['a'] },
    ],
    [cols[0], cols[0], [...cols[0], 'c']],
    'sql',
  );
  assert.equal(r.done, 1);
  assert.equal(r.stoppedAt?.step, 2);
  assert.match(r.code, /-- Step 2 \(Formula column\) has no exact SQL version \(division/);
  assert.doesNotMatch(r.code, /"c"/);
  const p = recipeCode([{ id: '1', op: 'unpivot', keep: [], name: 'n', value: 'v' }], [cols[0]], 'pandas');
  assert.equal(p.done, 0);
  assert.match(p.code, /# Step 1 \(Unpivot\) has no exact pandas version/);
  // a step after a sort cannot keep the order in SQL
  const s = recipeCode(
    [
      { id: '1', op: 'sort', keys: [{ column: 'a', desc: false }] },
      { id: '2', op: 'select', columns: ['a'] },
    ],
    [cols[0], cols[0]],
    'sql',
  );
  assert.equal(s.stoppedAt?.step, 2);
  // identifiers and text are quoted
  const q = recipeCode([{ id: '1', op: 'filter', expr: '[we"ird] = "it\'s"' }], [['we"ird']], 'sql');
  assert.match(q.code, /WHERE \("we""ird" = 'it''s'\)/);
});
