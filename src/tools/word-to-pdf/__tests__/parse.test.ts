/* DOCX reading: structure, styles, lists, fields, tables, pictures, sections, notes, fonts. Run: npm run test:word-to-pdf */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDocx, deobfuscateFont } from '../engine/docx';
import { listCounter, paraText, paragraphs, type Para, type Table } from '../engine/model';
import { richDocx } from './fixtures';

test('reads sections, page sizes, headers and footers with page fields', async () => {
  const doc = parseDocx(await richDocx());
  assert.equal(doc.sections.length, 2);
  const [a, b] = doc.sections;
  assert.ok(Math.abs(a.page.w - 595.3) < 1 && Math.abs(a.page.h - 841.9) < 1, 'A4 portrait');
  assert.ok(b.page.w > b.page.h && Math.abs(b.page.w - 792) < 1, 'Letter landscape');
  assert.equal(b.page.left, 36);
  const footer = [...paragraphs(a.footers.default ?? [])][0];
  assert.ok(footer.runs.some((r) => r.t === 'field' && r.code === 'PAGE'));
  assert.ok(footer.runs.some((r) => r.t === 'field' && r.code === 'NUMPAGES'));
  assert.equal(paraText([...paragraphs(a.headers.default ?? [])][0]), 'Quarterly Review');
  // the second section has no header of its own and inherits the first one's
  assert.ok(b.headers.default?.length);
});

test('reads headings, formatting, links, notes, lists and bookmarks', async () => {
  const doc = parseDocx(await richDocx());
  const ps = [...paragraphs(doc.sections[0].blocks)];
  const h1 = ps.find((p) => paraText(p) === 'Introduction')!;
  assert.equal(h1.pp.level, 0);
  assert.ok(h1.runs.some((r) => r.t === 'anchor' && r.name === 'intro'));
  const body = ps[1];
  const bold = body.runs.find((r) => r.t === 'text' && r.text === 'bold');
  assert.ok(bold && bold.t === 'text' && bold.p.bold);
  const red = body.runs.find((r) => r.t === 'text' && r.text === 'red underlined');
  assert.ok(red && red.t === 'text' && red.p.color === '#ff0000' && red.p.underline);
  assert.equal(bold && bold.t === 'text' && bold.p.size, 11);
  const link = body.runs.find((r) => r.t === 'text' && r.text === 'the report');
  assert.deepEqual(link && link.t === 'text' && link.link, { url: 'https://example.com/report' });
  const note = body.runs.find((r) => r.t === 'note');
  assert.ok(note && note.t === 'note' && note.label === '1');
  assert.ok(doc.footnotes['1'] && paraText(doc.footnotes['1'][0] as Para).includes('Source: internal figures.'));
  // lists: numbers follow levels
  const next = listCounter(doc);
  const items = ps.filter((p) => p.pp.list).map((p) => next(p.pp.list!)?.text);
  assert.deepEqual(items, ['1.', 'a)', '2.']);
  const back = ps.find((p) => paraText(p).startsWith('Back to the introduction'))!;
  assert.ok(back.runs.some((r) => r.t === 'text' && r.link && 'anchor' in r.link && r.link.anchor === 'intro'));
  assert.ok(back.runs.some((r) => r.t === 'field' && r.code === 'PAGEREF' && r.arg === 'intro'));
  assert.ok(ps.some((p) => p.pp.rtl && paraText(p).includes('مرحبا')));
});

test('reads tables with merged cells, header rows, shading and borders; pictures; properties; embedded fonts', async () => {
  const doc = parseDocx(await richDocx());
  const t = doc.sections[0].blocks.find((b) => b.t === 'table') as Table;
  assert.equal(t.rows.length, 44);
  assert.ok(t.rows[0].header);
  assert.equal(t.rows[0].cells[0].shade, '#d9e2f3');
  assert.equal(t.rows[1].cells[0].vmerge, 'restart');
  assert.equal(t.rows[2].cells[0].vmerge, 'continue');
  assert.equal(t.rows[3].cells[0].span, 3);
  assert.equal(t.widthPct, 1);
  assert.equal(t.rows[1].cells[1].borders.top?.color, '#999999');
  const img = [...paragraphs(doc.sections[0].blocks)].flatMap((p) => p.runs).find((r) => r.t === 'img');
  assert.ok(img && img.t === 'img' && Math.round(img.w) === 180 && Math.round(img.h) === 90, 'picture size in points');
  assert.equal(doc.images[(img as { id: string }).id].mime, 'image/png');
  assert.deepEqual(doc.meta, { title: 'Quarterly Review', author: 'Fixture Author', subject: 'Test', keywords: 'alpha, beta' });
  const f = doc.fonts.find((x) => x.family === 'Fixture Serif');
  assert.ok(f, 'embedded font found');
  assert.deepEqual([...f!.bytes.subarray(0, 4)], [0, 1, 0, 0], 'deobfuscated to a TrueType header');
});

test('font deobfuscation reverses the GUID key and only touches the first 32 bytes', () => {
  const data = new Uint8Array(64).map((_, i) => i);
  const guid = '{00112233-4455-6677-8899-AABBCCDDEEFF}';
  const once = deobfuscateFont(data, guid);
  assert.notDeepEqual(once.subarray(0, 32), data.subarray(0, 32));
  assert.deepEqual(once.subarray(32), data.subarray(32));
  assert.deepEqual(deobfuscateFont(once, guid), data);
  assert.equal(once[0], 0 ^ 0xff);
});

test('rejects files that are not DOCX with a clear message', () => {
  assert.throws(() => parseDocx(new TextEncoder().encode('not a zip')), /not a valid DOCX/);
});
