import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { limits } from '../limits';
import { applyMapping, fromJsonSchema, resolveSource, suggestMapping, toJsonSchema } from '../mapping';
import { applyOps } from '../ops';
import { profile } from '../profile';
import { Decimal, makeStructFrom, show, type Value } from './helpers';

const meta = { format: 't', details: [], warnings: [] };
const table = (cols: Record<string, Value[]>): Dataset => ({ rows: cols[Object.keys(cols)[0]].length, meta, columns: Object.keys(cols).map((n) => makeColumn(n, cols[n])) });

test('profile: counts, duplicates, numbers, histogram and problems with examples', () => {
  const ds = table({
    price: [Decimal.parse('10.50'), Decimal.parse('2'), Decimal.parse('2'), null, Decimal.parse('0.5')],
    code: ['12', '13', 'n/a', '15', '16'],
    when: ['2024-01-05', '2024-02-30', '2024-03-01', '2024-04-01', '2024-05-01'],
    name: [' Ada', 'Grace', '  ', 'Mei', 'Mei'],
  });
  const p = profile(ds);
  const price = p.columns[0];
  assert.equal(price.empty, 1);
  assert.equal(price.unique, 3);
  assert.equal(price.duplicates, 2);
  assert.deepEqual(price.numbers, { min: '0.5', max: '10.50', sum: '15.00', mean: '3.75', median: '2', std: '4.555' });
  assert.ok(price.histogram!.reduce((s, b) => s + b.count, 0) === 4);
  const code = p.columns[1];
  assert.equal(code.issues[0].kind, 'not-number');
  assert.deepEqual(code.issues[0].examples, [{ row: 2, value: 'n/a' }]);
  const when = p.columns[2];
  assert.equal(when.issues[0].kind, 'not-date');
  assert.deepEqual(when.issues[0].examples.map((e) => e.value), ['2024-02-30']);
  const name = p.columns[3];
  assert.deepEqual(name.issues.map((i) => i.kind).sort(), ['blank', 'spaces']);
  assert.equal(p.duplicateRows, 0);
});

test('mapping: paths into nested values, types, defaults, required, report', () => {
  const ds = table({
    id: ['1', '2', 'x'],
    address: [makeStructFrom({ city: 'Pune', zip: 411001 }), makeStructFrom({ city: 'Oslo' }), null],
    tags: [['a', 'b'], [], null],
  });
  assert.deepEqual(resolveSource(ds, 'address.city'), ['Pune', 'Oslo', null]);
  assert.deepEqual(resolveSource(ds, 'tags[1]'), ['b', null, null]);
  const { dataset, reports } = applyMapping(ds, {
    fields: [
      { name: 'ID', from: 'id', type: 'int', required: true },
      { name: 'City', from: 'address.city', type: 'text', default: 'Unknown' },
      { name: 'Zip', from: 'address.zip', type: 'text', required: true },
    ],
  });
  assert.deepEqual(dataset.columns.map((c) => c.values.map((v) => (v === null ? null : show(v)))), [['1', '2', null], ['Pune', 'Oslo', 'Unknown'], ['411001', null, null]]);
  assert.equal(reports[0].failed.count, 1);
  assert.equal(reports[0].missing, 1);
  assert.equal(reports[2].missing, 2);
  // as a step
  const r = applyOps(ds, null, [{ id: 'm', op: 'map', spec: { fields: [{ name: 'n', from: 'id', type: 'int' }] } }], { get: () => undefined, limits: limits(4) });
  assert.equal(r.reports[0].failed?.count, 1);
});

test('JSON Schema out and back in; hostile input is only data', () => {
  const spec = { fields: [{ name: 'ID', from: 'id', type: 'int' as const, required: true }, { name: 'When', from: 'when', type: 'date' as const, default: '2024-01-01' }, { name: 'Price', from: 'price', type: 'decimal' as const }] };
  const back = fromJsonSchema(toJsonSchema(spec));
  assert.deepEqual(back.fields, [{ name: 'ID', from: 'id', type: 'int', required: true, default: undefined }, { name: 'When', from: 'when', type: 'date', required: false, default: '2024-01-01' }, { name: 'Price', from: 'price', type: 'decimal', required: false, default: undefined }]);
  const evil = fromJsonSchema('{"properties": {"__proto__": {"type": "string"}, "a": {"type": ["integer", "null"]}}, "required": ["a", {"x": 1}]}');
  assert.deepEqual(evil.fields.map((f) => [f.name, f.type, f.required]), [['__proto__', 'text', false], ['a', 'int', true]]);
  assert.equal(({} as Record<string, unknown>).type, undefined);
  assert.throws(() => fromJsonSchema('[1]'), /properties/);
  assert.equal(suggestMapping(table({ a: [1], b: ['x'] })).fields.map((f) => f.type).join(), 'int,text');
});
