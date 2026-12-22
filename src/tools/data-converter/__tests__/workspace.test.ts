import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRead, defaultWrite } from '@/lib/data/options';
import { defaultSteps } from '@/lib/data/transform';
import { Workspace } from '../worker/workspace';

const csv = 'name,city,price,joined\nAda, London ,12.50,2024-01-05\nGrace,New York,9,2023-12-31\n,,,\nAda,London,12.5,2024-01-05\n';
const open = async () => {
  const s = new Workspace();
  const r = await s.handle({ type: 'open', key: 'a', file: new Blob([csv]), name: 'people.csv', options: defaultRead() });
  assert.equal(r.type, 'opened');
  return { s, r: r as Extract<typeof r, { type: 'opened' }> };
};

test('open, clean, view, page through rows', async () => {
  const { s, r } = await open();
  assert.equal(r.source.format, 'csv');
  assert.equal(r.source.rows, 4);
  assert.deepEqual(r.source.columns.map((c) => c.type), ['string', 'string', 'float64', 'date']);
  assert.equal(r.result.rows, 3, 'the empty row is dropped by default');
  assert.equal(r.result.removed.empty, 1);
  const d = await s.handle({ type: 'steps', key: 'a', steps: { ...defaultSteps(), dedupe: true } });
  assert.equal(d.type === 'result' && d.result.rows, 2, 'trimmed " London " and 12.50 = 12.5 make a duplicate');
  await s.handle({ type: 'view', key: 'a', view: { filters: [], search: '', sort: { column: 'price', desc: false } } });
  const w = await s.handle({ type: 'rows', key: 'a', start: 0, end: 10 });
  assert.ok(w.type === 'rows');
  assert.deepEqual(w.window.cells.map((c) => c[0]), ['Grace', 'Ada']);
  const f = await s.handle({ type: 'view', key: 'a', view: { filters: [{ column: 'city', op: 'contains', value: 'york' }], search: '' } });
  assert.equal(f.type === 'result' && f.result.shown, 1);
});

test('edits are checked against the column type and survive renaming', async () => {
  const { s } = await open();
  const bad = await s.handle({ type: 'edit', key: 'a', row: 0, column: 'price', text: 'cheap' });
  assert.ok(bad.type === 'edited' && bad.error && /number/.test(bad.error));
  const ok = await s.handle({ type: 'edit', key: 'a', row: 0, column: 'price', text: '13.75' });
  assert.ok(ok.type === 'edited' && !ok.error && ok.result.edits === 1);
  await s.handle({ type: 'steps', key: 'a', steps: { ...defaultSteps(), columns: [{ name: 'price', label: 'Cost', keep: true }] } });
  const c = await s.handle({ type: 'cell', key: 'a', row: 0, column: 'Cost' });
  assert.ok(c.type === 'cell' && c.text === '13.75' && c.editable);
  const e2 = await s.handle({ type: 'edit', key: 'a', row: 1, column: 'Cost', text: '' });
  assert.ok(e2.type === 'edited' && !e2.error);
  const out = await s.handle({ type: 'export', key: 'a', format: 'csv', options: defaultWrite(), preview: 1000, all: true });
  assert.ok(out.type === 'exported');
  assert.equal(out.out.preview!.split('\n')[0], 'Cost,name,city,joined');
  assert.match(out.out.preview!, /^13\.75,Ada,London,2024-01-05$/m);
  assert.match(out.out.preview!, /^,Grace,New York,2023-12-31$/m);
});

test('export can follow the table filters; tree shows a row', async () => {
  const { s } = await open();
  await s.handle({ type: 'view', key: 'a', view: { filters: [{ column: 'name', op: 'equals', value: 'Grace' }], search: '' } });
  const out = await s.handle({ type: 'export', key: 'a', format: 'json', options: defaultWrite(), preview: 0, all: false });
  assert.ok(out.type === 'exported' && out.out.rows === 1);
  assert.match(new TextDecoder().decode(out.out.bytes), /"price": 9\b/);
  const t = await s.handle({ type: 'tree', key: 'a', row: 1 });
  assert.ok(t.type === 'tree' && t.node.children!.find((c) => c.key === 'joined')!.kind === 'date');
});

test('a bad file gives a clear message, not data', async () => {
  const s = new Workspace();
  await assert.rejects(s.handle({ type: 'open', key: 'b', file: new Blob(['{"a": [1, 2']), name: 'x.json', options: defaultRead() }), /JSON|line/);
});
