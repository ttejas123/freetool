import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { makeNote, metaOf, notesTable, packProject, unpackProject, type Project } from '../projects';
import { folderAnchors, logAnchors, structAnchors, tableAnchors, textAnchorAt, textAnchors, textRowsWith } from '../anchors';
import { compareText } from '../text';
import { compareStructured } from '../structure';
import { compareTables, readCsv } from '../table';

const project = (): Project => ({
  id: 'p1',
  name: 'Release notes check',
  created: '2026-12-01T10:00:00.000Z',
  updated: '2026-12-01T10:00:00.000Z',
  mode: 'pdf',
  settings: { rules: { whitespace: true }, pdfS: { view: 'pages' } },
  inputs: {
    a: { name: 'old.pdf', text: '', bytes: new Uint8Array([37, 80, 68, 70, 1, 2, 3]), size: 7 },
    b: { name: 'new.txt', text: 'hello\nworld', bytes: null, size: 11, eol: 'LF' },
  },
  notes: [makeNote({ key: 'L3-R3', label: 'Lines 3 → 3' }, '  Check the price  '), makeNote(null, 'Looks fine overall')],
});

test('a project survives export and import, bytes and text included', () => {
  const p = project();
  const back = unpackProject(packProject(p));
  assert.equal(back.name, p.name);
  assert.equal(back.mode, 'pdf');
  assert.notEqual(back.id, p.id, 'imports get a fresh id so they never overwrite');
  assert.deepEqual([...back.inputs.a.bytes!], [...p.inputs.a.bytes!]);
  assert.equal(back.inputs.b.text, 'hello\nworld');
  assert.equal(back.inputs.b.bytes, null);
  assert.equal(back.inputs.base, undefined);
  assert.deepEqual(back.settings, p.settings);
  assert.equal(back.notes.length, 2);
  assert.equal(back.notes[0].text, 'Check the price', 'notes are trimmed');
  assert.equal(back.notes[1].anchor, '');
  assert.equal(metaOf(back).notes, 2);
});

test('import refuses files that are not projects, and ignores stray entries', () => {
  assert.throws(() => unpackProject(new Uint8Array([1, 2, 3])), /not a Diff Checker project/);
  assert.throws(() => unpackProject(zipSync({ 'other.txt': strToU8('x') })), /project\.json is missing/);
  assert.throws(() => unpackProject(zipSync({ 'project.json': strToU8('{bad') })), /not valid JSON/);
  assert.throws(() => unpackProject(zipSync({ 'project.json': strToU8('{"format":"something-else","inputs":{}}') })), /not a Diff Checker project/);
  const odd = zipSync({ 'project.json': strToU8(JSON.stringify({ format: 'freetool-diffproj', inputs: { a: { name: 'a', text: 'x' } }, notes: [null, 5, { text: 'kept' }] })), '../evil.sh': strToU8('rm -rf /') });
  const p = unpackProject(odd);
  assert.equal(p.inputs.a.text, 'x');
  assert.equal(p.inputs.b.text, '');
  assert.equal(p.notes.length, 1);
  assert.equal(p.mode, 'text');
});

test('notes table marks notes whose change is gone', () => {
  const p = project();
  const t = notesTable(p.notes, [{ key: 'L9-R9', label: 'Lines 9 → 9' }]);
  assert.deepEqual(t.head, ['Change', 'Note', 'Written']);
  assert.match(t.rows[0][0], /no longer in the result/);
  assert.equal(t.rows[1][0], 'Whole comparison');
});

test('text anchors: one per change block, found again from any row in it', () => {
  const r = compareText('a\nb\nc\nd\ne\nf', 'a\nB\nC\nd\ne\nF\ng');
  const anchors = textAnchors(r.rows);
  assert.equal(anchors.length, 2);
  assert.match(anchors[0].label, /^Lines 2 → 2/);
  const i = r.rows.findIndex((x) => x.type !== 'same');
  assert.deepEqual(textAnchorAt(r.rows, i), anchors[0]);
  assert.equal(textAnchorAt(r.rows, 0), undefined);
  const marked = textRowsWith(r.rows, new Set([anchors[1].key]));
  assert.ok(marked.size >= 2 && [...marked].every((k) => r.rows[k].type !== 'same'));
  // the same files give the same keys, so notes stay on their change
  assert.deepEqual(textAnchors(compareText('a\nb\nc\nd\ne\nf', 'a\nB\nC\nd\ne\nF\ng').rows), anchors);
});

test('anchors for structured data, tables, folders and logs', async () => {
  const s = await compareStructured('{"a":1,"b":[1]}', '{"a":2,"c":true,"b":[1]}', 'json');
  const sa = structAnchors(s.changes);
  assert.ok(sa.some((x) => x.key === 'p:a' && /changed/.test(x.label)));
  assert.ok(sa.some((x) => x.key === 'p:c'));

  const [ta, tb] = await Promise.all([readCsv('id,price\n1,10\n2,20'), readCsv('id,price\n1,11\n3,30')]);
  const d = compareTables(ta.sheets[0], tb.sheets[0], { keys: ['id'] });
  const tAnchors = tableAnchors([{ a: 'Sheet1', b: 'Sheet1', diff: d }]);
  assert.equal(tAnchors.length, 3);
  assert.ok(tAnchors.some((x) => /changed key 1: price/.test(x.label)));

  const f = folderAnchors([
    { path: 'a.txt', status: 'same' },
    { path: 'src/b.ts', status: 'renamed', from: 'b.ts' },
  ]);
  assert.deepEqual(f, [{ key: 'f:src/b.ts', label: 'renamed b.ts → src/b.ts' }]);

  const l = logAnchors([
    { template: 'GET /x <n>', level: 'info', countA: 1, countB: 1, status: 'same' },
    { template: 'timeout after <n>', level: 'error', countA: 0, countB: 4, status: 'added' },
  ] as never);
  assert.deepEqual(l.map((x) => x.key), ['g:timeout after <n>']);
});
