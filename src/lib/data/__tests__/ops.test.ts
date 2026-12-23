import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { limits } from '../limits';
import { applyOps, safeRegex, type Op, type OpBody } from '../ops';
import { Decimal, show, type Value } from '../value';

const meta = { format: 't', details: [], warnings: [] };
const table = (cols: Record<string, Value[]>): Dataset => {
  const names = Object.keys(cols);
  return { rows: cols[names[0]].length, meta, columns: names.map((n) => makeColumn(n, cols[n])) };
};
const orders = table({
  id: [1, 2, 3, 4, 5],
  city: ['Pune', 'oslo', 'Pune', null, 'Lima'],
  amount: [Decimal.parse('10.50'), Decimal.parse('0.25'), Decimal.parse('4.25'), Decimal.parse('1'), null],
  when: ['31/01/2024', '29/02/2024', 'soon', '', '01/12/2023'],
});
const cities = table({ city: ['Pune', 'Lima', 'Paris'], country: ['India', 'Peru', 'France'] });
const ctx = { get: (k: string) => (k === 'cities' ? cities : undefined), limits: limits(4) };
let n = 0;
const ops = (...b: OpBody[]): Op[] => b.map((x) => ({ ...x, id: `s${n++}` }) as Op);
const go = (ds: Dataset, ...b: OpBody[]) => applyOps(ds, Int32Array.from({ length: ds.rows }, (_, i) => i), ops(...b), ctx);
const vals = (ds: Dataset, name: string) => ds.columns.find((c) => c.name === name)!.values.map((v) => (v === null ? null : show(v)));

test('cleaning: fill, replace, text, dates with an error report', () => {
  const r = go(orders, { op: 'fill', column: 'city', with: 'previous' }, { op: 'text', columns: ['city'], how: 'title' }, { op: 'replace', columns: ['city'], find: 'pune', with: 'Pune $1' }, { op: 'dates', columns: ['when'], order: 'dmy' });
  assert.deepEqual(vals(r.dataset, 'city'), ['Pune $1', 'Oslo', 'Pune $1', 'Pune $1', 'Lima'], 'replacement text is literal');
  assert.deepEqual(vals(r.dataset, 'when'), ['2024-01-31', '2024-02-29', null, null, '2023-12-01']);
  const rep = r.reports[3];
  assert.equal(rep.failed?.count, 1);
  assert.match(rep.failed!.examples[0].message, /“soon”/);
  assert.deepEqual([...r.ids!], [0, 1, 2, 3, 4], 'rows keep their identity');
});

test('safe patterns', () => {
  assert.throws(() => safeRegex('(a+)+$', 'g'), /repeats a group/);
  assert.throws(() => safeRegex('(x|xx)*', 'g'), /repeats a group/);
  assert.throws(() => safeRegex('(a)\\1', 'g'), /Back-references/);
  assert.ok(safeRegex('^\\d{3}-\\d{4}$', 'g'));
  const r = go(table({ p: ['555-1234 x', 'none'] }), { op: 'replace', columns: ['p'], find: '\\d{3}-(\\d{4})', with: '***', regex: true });
  assert.deepEqual(vals(r.dataset, 'p'), ['*** x', 'none']);
  const bad = go(table({ p: ['a'] }), { op: 'replace', columns: ['p'], find: '(a+)+', with: '', regex: true });
  assert.match(bad.reports[0].error!, /repeats a group/);
  assert.deepEqual(vals(bad.dataset, 'p'), ['a'], 'a failed step leaves the data as it was');
});

test('calculated columns, filter and multi-key sort', () => {
  const r = go(orders, { op: 'calc', name: 'with tax', expr: 'amount * 1.2' }, { op: 'filter', expr: '[with tax] > 1' }, { op: 'sort', keys: [{ column: 'city', desc: false }, { column: 'amount', desc: true }] });
  assert.deepEqual(vals(r.dataset, 'with tax'), ['12.600', '5.100', '1.2']);
  assert.deepEqual(vals(r.dataset, 'id'), ['1', '3', '4']);
  assert.deepEqual([...r.ids!], [0, 2, 3]);
});

test('cast reports what does not fit', () => {
  const r = go(table({ n: ['12', '3.0', 'x', '9007199254740993', null] }), { op: 'cast', column: 'n', to: 'int' });
  assert.deepEqual(vals(r.dataset, 'n'), ['12', '3', null, '9007199254740993', null]);
  assert.equal(r.reports[0].failed?.count, 1);
  const b = go(table({ b: ['Yes', 'no', 'maybe'] }), { op: 'cast', column: 'b', to: 'bool' });
  assert.deepEqual(vals(b.dataset, 'b'), ['true', 'false', null]);
});

test('split and merge', () => {
  const r = go(table({ name: ['Ada King Lovelace', 'Grace Hopper', null] }), { op: 'split', column: 'name', by: ' ', parts: 2, keep: false });
  assert.deepEqual(r.dataset.columns.map((c) => c.name), ['name 1', 'name 2']);
  assert.deepEqual(vals(r.dataset, 'name 2'), ['King Lovelace', 'Hopper', null]);
  const m = go(r.dataset, { op: 'merge', columns: ['name 2', 'name 1'], sep: ', ', name: 'full', keep: false });
  assert.deepEqual(vals(m.dataset, 'full'), ['King Lovelace, Ada', 'Hopper, Grace', null]);
});

test('dedupe by key with case folding; distinct', () => {
  const r = go(orders, { op: 'dedupe', columns: ['city'], ignoreCase: true, keep: 'last' });
  assert.deepEqual(vals(r.dataset, 'id'), ['2', '3', '4', '5']);
  const d = go(table({ a: [Decimal.parse('1.50'), Decimal.parse('1.5'), Decimal.parse('2')] }), { op: 'distinct', columns: ['a'] });
  assert.equal(d.dataset.rows, 2);
  assert.equal(d.ids, null);
});

test('joins: inner, left, right, full, cross with a size cap', () => {
  const inner = go(orders, { op: 'join', with: 'cities', how: 'inner', on: [{ left: 'city', right: 'city' }] });
  assert.deepEqual(vals(inner.dataset, 'country'), ['India', 'India', 'Peru']);
  assert.equal(inner.dataset.columns.filter((c) => c.name === 'city').length, 1, 'the shared key appears once');
  const left = go(orders, { op: 'join', with: 'cities', how: 'left', on: [{ left: 'city', right: 'city' }] });
  assert.deepEqual(vals(left.dataset, 'country'), ['India', null, 'India', null, 'Peru'], 'empty keys never match');
  const right = go(orders, { op: 'join', with: 'cities', how: 'right', on: [{ left: 'city', right: 'city' }] });
  assert.deepEqual(vals(right.dataset, 'city'), ['Pune', 'Pune', 'Lima', 'Paris']);
  const full = go(orders, { op: 'join', with: 'cities', how: 'full', on: [{ left: 'city', right: 'city' }] });
  assert.equal(full.dataset.rows, 6);
  const cross = go(orders, { op: 'join', with: 'cities', how: 'cross', on: [] });
  assert.equal(cross.dataset.rows, 15);
  assert.ok(cross.dataset.columns.some((c) => c.name === 'city (2)'));
  const tiny = applyOps(orders, null, ops({ op: 'join', with: 'cities', how: 'cross', on: [] }), { ...ctx, limits: { ...limits(4), cells: 20 } });
  assert.match(tiny.reports[0].error!, /more than this device can hold/);
});

test('union, group, pivot, unpivot, transpose, explode, sample', () => {
  const u = go(cities, { op: 'union', with: ['cities'], match: 'name' });
  assert.equal(u.dataset.rows, 6);
  const g = go(orders, { op: 'group', by: ['city'], aggs: [{ column: 'amount', fn: 'sum' }, { column: 'amount', fn: 'mean' }, { column: '', fn: 'count' }] });
  assert.deepEqual(vals(g.dataset, 'city'), ['Pune', 'oslo', null, 'Lima']);
  assert.deepEqual(vals(g.dataset, 'Sum of amount'), ['14.75', '0.25', '1', null]);
  assert.deepEqual(vals(g.dataset, 'Average of amount'), ['7.375', '0.25', '1', null]);
  assert.deepEqual(vals(g.dataset, 'Rows'), ['2', '1', '1', '1']);
  const sales = table({ shop: ['A', 'A', 'B', 'B', 'B'], month: ['Jan', 'Feb', 'Jan', 'Jan', 'Mar'], n: [1, 2, 3, 4, 5] });
  const p = go(sales, { op: 'pivot', index: ['shop'], column: 'month', value: 'n', fn: 'sum' });
  assert.deepEqual(p.dataset.columns.map((c) => c.name), ['shop', 'Jan', 'Feb', 'Mar']);
  assert.deepEqual(vals(p.dataset, 'Jan'), ['1', '7']);
  assert.deepEqual(vals(p.dataset, 'Feb'), ['2', null]);
  const un = go(p.dataset, { op: 'unpivot', keep: ['shop'], name: 'month', value: 'total' });
  assert.equal(un.dataset.rows, 6);
  assert.deepEqual(vals(un.dataset, 'month').slice(0, 3), ['Jan', 'Feb', 'Mar']);
  const t = go(cities, { op: 'transpose', header: true });
  assert.deepEqual(t.dataset.columns.map((c) => c.name), ['city', 'Pune', 'Lima', 'Paris']);
  assert.deepEqual(vals(t.dataset, 'Lima'), ['Peru']);
  const e = go(table({ id: [1, 2, 3], tags: [['a', 'b'], [], null] }), { op: 'explode', column: 'tags' });
  assert.deepEqual(vals(e.dataset, 'id'), ['1', '1', '2', '3']);
  assert.deepEqual(vals(e.dataset, 'tags'), ['a', 'b', null, null]);
  const big = table({ i: Array.from({ length: 1000 }, (_, k) => k), g: Array.from({ length: 1000 }, (_, k) => (k % 10 === 0 ? 'rare' : 'common')) });
  const s1 = go(big, { op: 'sample', how: 'random', n: 50, seed: 7 });
  const s2 = go(big, { op: 'sample', how: 'random', n: 50, seed: 7 });
  assert.deepEqual(vals(s1.dataset, 'i'), vals(s2.dataset, 'i'), 'same seed, same rows');
  assert.equal(s1.dataset.rows, 50);
  const st = go(big, { op: 'sample', how: 'stratified', percent: 10, by: 'g', seed: 1 });
  assert.equal(vals(st.dataset, 'g').filter((x) => x === 'rare').length, 10);
  assert.equal(vals(st.dataset, 'g').filter((x) => x === 'common').length, 90);
  // one big group must not overflow the stack (rows were once added with push(...many))
  const huge = table({ g: Array.from({ length: 400_000 }, () => 'one') });
  assert.equal(go(huge, { op: 'sample', how: 'stratified', percent: 50, by: 'g', seed: 1 }).dataset.rows, 200_000);
});

test('switched-off steps are skipped', () => {
  const r = applyOps(orders, null, [{ id: 'x', op: 'filter', expr: 'false', off: true }], ctx);
  assert.equal(r.dataset.rows, 5);
  assert.equal(r.reports.length, 0);
});
