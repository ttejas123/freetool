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

test('steps run after the clean-up; edits still work through row-keeping steps', async () => {
  const { s } = await open();
  const r = await s.handle({ type: 'ops', key: 'a', ops: [{ id: 'f', op: 'filter', expr: 'price > 10' }, { id: 'c', op: 'calc', name: 'double', expr: 'price * 2' }] });
  assert.ok(r.type === 'result');
  assert.equal(r.result.rows, 2);
  assert.deepEqual(r.result.reports.map((x) => x.rowsOut), [2, 2]);
  assert.ok(r.result.editable);
  const ed = await s.handle({ type: 'edit', key: 'a', row: 1, column: 'price', text: '5' });
  assert.ok(ed.type === 'edited' && !ed.error);
  assert.equal(ed.result.rows, 1, 'the edited row no longer passes the filter');
  const calc = await s.handle({ type: 'cell', key: 'a', row: 0, column: 'double' });
  assert.ok(calc.type === 'cell' && !calc.editable, 'calculated columns are not editable');
  const g = await s.handle({ type: 'ops', key: 'a', ops: [{ id: 'g', op: 'group', by: ['city'], aggs: [{ column: 'price', fn: 'sum' }] }] });
  assert.ok(g.type === 'result' && !g.result.editable);
  const stop = await s.handle({ type: 'ops', key: 'a', ops: [{ id: 'x', op: 'filter', expr: 'false' }, { id: 'y', op: 'calc', name: 'z', expr: '1' }], stopAt: 'x' });
  assert.ok(stop.type === 'result' && stop.result.rows === 0 && stop.result.reports.length === 1);
});

test('joins follow the other file; profile', async () => {
  const { s } = await open();
  await s.handle({ type: 'open', key: 'b', file: new Blob(['city,country\nLondon,UK\nNew York,USA\n']), name: 'c.csv', options: defaultRead() });
  const j = await s.handle({ type: 'ops', key: 'a', ops: [{ id: 'j', op: 'join', with: 'b', how: 'left', on: [{ left: 'city', right: 'city' }] }] });
  assert.ok(j.type === 'result' && j.result.columns.some((c) => c.name === 'country'));
  await s.handle({ type: 'ops', key: 'b', ops: [{ id: 'u', op: 'calc', name: 'country', expr: 'lower(country)' }] });
  const w = await s.handle({ type: 'rows', key: 'a', start: 0, end: 3 });
  assert.ok(w.type === 'rows');
  const ci = 4;
  assert.deepEqual(w.window.cells.map((c) => c[ci]), ['uk', 'usa', 'uk']);
  const p = await s.handle({ type: 'profile', key: 'a' });
  assert.ok(p.type === 'profile' && p.profile.columns.find((c) => c.name === 'price')!.numbers!.sum === '34');
});

test('hand-off of text data: kept within limits, names made safe', async () => {
  const { cleanHandoff, HANDOFF_TARGETS, HANDOFF_MAX_TEXT } = await import('../../../lib/handoff/core');
  const now = Date.now();
  assert.equal(HANDOFF_TARGETS['data-converter'], '/data-converter/');
  assert.equal(HANDOFF_TARGETS['sql-playground'], '/sql-playground/');
  assert.equal(HANDOFF_TARGETS['json-formatter'], '/json-formatter/');
  const h = cleanHandoff({ v: 1, from: 'ocr-tool', to: 'data-converter', colors: [], text: 'a\tb\n1\t2', textName: '../../etc/x.tsv', at: now }, 'data-converter', now);
  assert.equal(h?.text, 'a\tb\n1\t2');
  assert.equal(h?.textName, '.._.._etc_x.tsv');
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'json-formatter', colors: [], text: '', at: now }, 'json-formatter', now), null, 'empty text is nothing');
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'json-formatter', colors: [], text: 5, at: now }, 'json-formatter', now), null, 'text must be text');
  assert.ok(HANDOFF_MAX_TEXT >= 1024 * 1024);
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'json-formatter', colors: [], text: '{}', at: now }, 'json-formatter', now)?.textName, 'data.txt');
});

test('convert: one file through read, Clean, steps and write, kept nowhere', async () => {
  const s = new Workspace();
  const r = await s.handle({
    type: 'convert',
    file: new Blob(['n,v\na,1\nb,2\nb,2\n']),
    name: 'x.csv',
    options: defaultRead(),
    clean: { ...defaultSteps(), dedupe: true },
    ops: [{ id: '1', op: 'calc', name: 'w', expr: 'v * 10' }, { id: '2', op: 'filter', expr: 'nope > 1' }],
    format: 'csv',
    write: defaultWrite(),
  });
  assert.ok(r.type === 'converted');
  assert.equal(new TextDecoder().decode(r.out.bytes), 'n,v,w\na,1,10\nb,2,20\n');
  assert.equal(r.skipped.length, 1);
  assert.equal(r.skipped[0].step, 2);
});
