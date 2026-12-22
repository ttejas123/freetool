/* ODT, RTF, HTML, Markdown and text: reading into the model, format detection, and conversion to PDF. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { convert, defaultOptions, type Env } from '../engine/convert';
import { listCounter, paraText, paragraphs, type Doc, type Para, type Table } from '../engine/model';
import { UnsupportedFile, decodeText, detectFormat, readDocument } from '../engine/read';
import { FONT_DIR, richDocx } from './fixtures';
import { htmlFile, mdFile, odtFile, rtfFile } from './formats.fixtures';

const env = (): Env => ({ load: async (f) => new Uint8Array(await readFile(join(FONT_DIR, f))), fonts: [] });
const enc = (s: string) => new TextEncoder().encode(s);

const pdfText = async (doc: Doc, name: string) => {
  const o = defaultOptions();
  o.quality = 'high';
  const r = await convert([{ doc, name }], o, env());
  const d = await pdfjs.getDocument({ data: r.bytes, verbosity: 0, isEvalSupported: false }).promise;
  const pages: { text: string; w: number; h: number }[] = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    pages.push({ text: tc.items.map((it) => ('str' in it ? it.str : '')).join(' '), w: vp.width, h: vp.height });
  }
  return { r, pages, all: pages.map((p) => p.text).join('\n').normalize('NFKC') };
};

const paras = (doc: Doc) => doc.sections.flatMap((s) => [...paragraphs(s.blocks)]);
const find = (doc: Doc, text: string) => paras(doc).find((p) => paraText(p).includes(text));
const markers = (doc: Doc) => {
  const next = listCounter(doc);
  return paras(doc)
    .filter((p) => p.pp.list)
    .map((p) => `${next(p.pp.list!)?.text}|${paraText(p)}`);
};

test('detects formats from bytes and names, and refuses what it cannot read', async () => {
  assert.equal(detectFormat(await richDocx(), 'a.docx'), 'docx');
  assert.equal(detectFormat(odtFile(), 'a.odt'), 'odt');
  assert.equal(detectFormat(enc(rtfFile()), 'letter.doc'), 'rtf', 'an RTF file saved with a .doc name is still RTF');
  assert.equal(detectFormat(enc(htmlFile()), 'page.html'), 'html');
  assert.equal(detectFormat(enc('<!DOCTYPE html><p>x'), 'page'), 'html');
  assert.equal(detectFormat(enc(mdFile()), 'notes.md'), 'md');
  assert.equal(detectFormat(enc('hello'), 'a.txt'), 'txt');
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.throws(() => detectFormat(ole, 'old.doc'), (e: Error) => e instanceof UnsupportedFile && /save it as \.docx/i.test(e.message));
  assert.throws(() => detectFormat(enc('%PDF-1.7'), 'x.pdf'), UnsupportedFile);
  assert.throws(() => detectFormat(new Uint8Array([1, 2, 0, 4]), 'x.bin'), UnsupportedFile);
});

test('decodes UTF-8, UTF-16 and Windows-1252 text', () => {
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0xc3, 0xa9])), 'hé');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x68, 0, 0xe9, 0])), 'hé');
  assert.equal(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9])), 'café');
});

test('ODT: styles, page layouts, headers, lists, tables, notes, pictures, sections and metadata', async () => {
  const doc = readDocument(odtFile(), 'fixture.odt');
  assert.equal(doc.format, 'odt');
  assert.equal(doc.sections.length, 2, 'the landscape page style starts a new section');
  const [a, b] = doc.sections;
  assert.ok(Math.abs(a.page.w - 612) < 1 && Math.abs(a.page.h - 792) < 1, 'Letter from the page layout');
  assert.ok(b.page.w > b.page.h, 'landscape');
  assert.equal(paraText([...paragraphs(a.headers.default!)][0]), 'ODT running head');
  assert.ok([...paragraphs(a.footers.default!)][0].runs.some((r) => r.t === 'field' && r.code === 'PAGE'));
  const h = find(doc, 'ODT heading')!;
  assert.equal(h.pp.level, 0);
  const hr = h.runs.find((r) => r.t === 'text');
  assert.ok(hr?.t === 'text' && hr.p.size === 18 && hr.p.bold, 'heading style with its parent');
  assert.ok(h.runs.some((r) => r.t === 'anchor' && r.name === 'start'));
  const body = find(doc, 'Normal,')!;
  assert.equal(body.pp.align, 'justify');
  const red = body.runs.find((r) => r.t === 'text' && r.text === 'bold red');
  assert.ok(red && red.t === 'text' && red.p.bold && red.p.color === '#c00000');
  assert.ok(paraText(body).includes('spaced\u00a0\u00a0\u00a0out'), 'text:s keeps extra spaces');
  assert.ok(body.runs.some((r) => r.t === 'text' && r.link && 'url' in r.link && r.link.url === 'https://example.org/odt'));
  assert.ok(body.runs.some((r) => r.t === 'note' && r.label === '1'));
  assert.match(paraText([...paragraphs(Object.values(doc.footnotes)[0])][0]), /ODT footnote text/);
  assert.deepEqual(markers(doc), ['1.|First item', '2.|Second item', '◦|Nested bullet', '3.|Third item']);
  const table = a.blocks.find((x): x is Table => x.t === 'table')!;
  assert.equal(table.rows.length, 3);
  assert.ok(table.rows[0].header);
  assert.equal(table.rows[0].cells[1].span, 2, 'column span');
  assert.equal(table.rows[0].cells[0].shade, '#d9e2f3');
  assert.equal(table.rows[1].cells[0].vmerge, 'restart');
  assert.equal(table.rows[2].cells[0].vmerge, 'continue');
  assert.equal(table.rows[2].cells.length, 3);
  assert.ok(Math.abs(table.cols[0] - 113.4) < 1, '4 cm column');
  const pic = paras(doc).flatMap((p) => p.runs).find((r) => r.t === 'img');
  assert.ok(pic && pic.t === 'img' && Math.abs(pic.w - 85) < 1 && pic.alt === 'A blue box');
  assert.ok(paras(doc).some((p) => p.runs.some((r) => r.t === 'field' && r.code === 'PAGEREF' && r.arg === 'start')));
  assert.equal(doc.meta.title, 'ODT Fixture');
  assert.equal(doc.meta.author, 'Odt Author');
  assert.equal(doc.meta.keywords, 'alpha, beta');

  const pdf = await pdfText(doc, 'fixture');
  assert.equal(pdf.pages.length, 2);
  assert.match(pdf.pages[0].text, /ODT running head/);
  assert.match(pdf.pages[0].text, /Page 1 of 2/);
  for (const s of ['ODT heading', 'bold red', 'Nested bullet', 'Both values', 'b2', 'ODT footnote text', 'Ελληνικά', 'עברית']) assert.ok(pdf.all.includes(s), s);
  assert.ok(pdf.pages[1].w > pdf.pages[1].h);
});

test('RTF: fonts, colours, code pages, Unicode, lists, tables with merges, fields, notes, pictures, page breaks', async () => {
  const doc = readDocument(enc(rtfFile()), 'fixture.rtf');
  assert.equal(doc.format, 'rtf');
  assert.equal(doc.meta.title, 'RTF Fixture');
  assert.equal(doc.meta.author, 'Rtf Author');
  const s = doc.sections[0];
  assert.ok(Math.abs(s.page.w - 595.3) < 1, 'A4 from paperw');
  assert.equal(paraText([...paragraphs(s.headers.default!)][0]), 'RTF running head');
  const h = find(doc, 'RTF heading')!;
  assert.equal(h.pp.level, 0, 'heading level from the style sheet');
  assert.ok(h.runs.some((r) => r.t === 'anchor' && r.name === 'top'));
  const body = find(doc, 'Plain,')!;
  const text = paraText(body);
  assert.ok(text.includes('café'), 'Windows-1252 byte');
  assert.ok(text.includes('€uro'), 'Unicode with a fallback character skipped');
  assert.ok(text.includes('Привет'), 'Cyrillic code page from the font');
  assert.equal(body.pp.align, 'justify');
  const red = body.runs.find((r) => r.t === 'text' && r.text === 'red');
  assert.ok(red && red.t === 'text' && red.p.color === '#c00000');
  assert.ok(body.runs.some((r) => r.t === 'text' && r.text === 'bold' && r.p.bold));
  assert.ok(body.runs.some((r) => r.t === 'text' && r.link && 'url' in r.link && r.link.url === 'https://example.net/rtf'));
  assert.ok(body.runs.some((r) => r.t === 'note'));
  assert.match(paraText([...paragraphs(Object.values(doc.footnotes)[0])][0]), /RTF footnote text/);
  const bullet = find(doc, 'First bullet')!;
  assert.ok(paraText(bullet).startsWith('•\t'), 'Symbol bullet shown as •');
  assert.equal(bullet.pp.left, 36);
  assert.equal(bullet.pp.first, -18);
  assert.ok(paraText(find(doc, 'Numbered two')!).startsWith('2.\t'));
  const lines = find(doc, 'Line one')!;
  assert.ok(lines.runs.some((r) => r.t === 'br') && lines.runs.some((r) => r.t === 'tab'));
  const table = s.blocks.find((x): x is Table => x.t === 'table')!;
  assert.equal(table.rows.length, 3);
  assert.ok(table.rows[0].header);
  assert.equal(table.rows[0].cells.length, 2, 'merged header cells');
  assert.equal(table.rows[0].cells[1].span, 2);
  assert.equal(table.rows[0].cells[0].shade, '#d9e2f3');
  assert.equal(table.rows[1].cells[0].vmerge, 'restart');
  assert.equal(table.rows[2].cells[0].vmerge, 'continue');
  assert.equal(table.cols.length, 3);
  assert.ok(find(doc, 'After the table')!.runs.some((r) => r.t === 'field' && r.code === 'PAGEREF' && r.arg === 'top'));
  const pic = paras(doc).flatMap((p) => p.runs).find((r) => r.t === 'img');
  assert.ok(pic && pic.t === 'img' && pic.w === 90 && pic.h === 45, 'picture at its goal size');
  const second = find(doc, 'Second page text')!;
  assert.ok(second.pp.breakBefore || paras(doc).some((p) => p.runs.some((r) => r.t === 'br' && r.kind === 'page')));

  const pdf = await pdfText(doc, 'fixture');
  assert.equal(pdf.pages.length, 2);
  assert.match(pdf.pages[1].text, /Second page text/);
  assert.match(pdf.pages[0].text, /Page 1 of 2/);
  for (const t of ['RTF heading', 'café', 'Привет', 'Head BC', 'r2c', 'RTF footnote text', 'After the table, page 1']) assert.ok(pdf.all.includes(t), t);
});

test('HTML: style sheet classes, @page, lists, pre, tables with spans, data pictures; scripts and web pictures are not used', async () => {
  const doc = readDocument(enc(htmlFile()), 'page.html');
  assert.equal(doc.format, 'html');
  assert.equal(doc.meta.title, 'HTML Fixture');
  assert.equal(doc.meta.author, 'Html Author');
  const page = doc.sections[0].page;
  assert.ok(Math.abs(page.w - 595.28) < 1 && Math.abs(page.h - 419.53) < 1, 'A5 landscape from @page');
  assert.ok(Math.abs(page.left - 42.5) < 1);
  const h = find(doc, 'HTML heading')!;
  assert.equal(h.pp.level, 0);
  assert.ok(h.runs.some((r) => r.t === 'anchor' && r.name === 'top'));
  const lead = find(doc, 'Lead paragraph')!;
  assert.equal(lead.pp.align, 'center');
  assert.ok(lead.runs[0].t === 'text' && lead.runs[0].p.size === 14);
  const body = find(doc, 'Plain,')!;
  const red = body.runs.find((r) => r.t === 'text' && r.text === 'bold red');
  assert.ok(red && red.t === 'text' && red.p.bold && red.p.color === '#c00000' && red.p.font === 'Georgia');
  assert.ok(body.runs.some((r) => r.t === 'text' && r.text === '2' && r.p.va === 'sub'));
  assert.ok(body.runs.some((r) => r.t === 'text' && r.link && 'anchor' in r.link && r.link.anchor === 'top'));
  assert.ok(!/ {2}/.test(paraText(body)), 'white space collapsed');
  assert.deepEqual(markers(doc), ['•|Bullet one', '•|Bullet two', '◦|Nested', 'c.|Letter c', 'd.|Letter d']);
  const pre = find(doc, 'code')!;
  assert.ok(paraText(pre).includes('\u00a0\u00a0code\u00a0\u00a0\u00a0kept'));
  assert.ok(pre.runs.some((r) => r.t === 'tab') && pre.runs.some((r) => r.t === 'br'));
  assert.ok(find(doc, 'Quoted text')!.pp.left >= 30);
  const table = doc.sections[0].blocks.find((x): x is Table => x.t === 'table')!;
  assert.ok(table.rows[0].header);
  assert.equal(table.rows[0].cells[1].span, 2);
  assert.equal(table.rows[2].cells[0].vmerge, 'continue');
  assert.ok(table.rows[1].cells[0].borders.top, 'border="1" draws lines');
  assert.ok(find(doc, 'مرحبا')!.pp.rtl);
  const imgs = paras(doc).flatMap((p) => p.runs).filter((r) => r.t === 'img');
  assert.equal(imgs.length, 1, 'the data: picture only');
  assert.ok(imgs[0].t === 'img' && imgs[0].w === 60 && imgs[0].h === 30);
  assert.ok(doc.warnings.some((w) => /not downloaded/.test(w)));
  assert.ok(!paras(doc).some((p) => paraText(p).includes('never run')), 'scripts are ignored');
  assert.ok(doc.warnings.some((w) => /style rules/.test(w)), 'nested selectors are reported');
  assert.ok(find(doc, 'On a new page')!.pp.breakBefore);
  assert.ok(paras(doc).some((p) => p.pp.borders?.bottom), 'hr as a line');

  const pdf = await pdfText(doc, 'page');
  const brk = pdf.pages.findIndex((x) => x.text.includes('On a new page'));
  assert.ok(brk > 0 && pdf.pages[brk].text.trim().startsWith('On a new page'), 'the page break starts a new page');
  assert.ok(Math.round(pdf.pages[0].w) === 595 && Math.round(pdf.pages[0].h) === 420, 'A5 landscape');
  for (const t of ['HTML heading', 'bold red', 'Nested', 'Values', 'b2', 'مرحبا']) assert.ok(pdf.all.includes(t), t);
});

test('Markdown: headings, emphasis, lists, tables, quotes and code; raw scripts are not used', async () => {
  const doc = readDocument(enc(mdFile()), 'notes.md');
  assert.equal(doc.format, 'md');
  assert.equal(doc.meta.title, 'Markdown heading');
  const h = find(doc, 'Markdown heading')!;
  assert.equal(h.pp.level, 0);
  assert.equal(find(doc, 'Second heading')!.pp.level, 1);
  const p = find(doc, 'Some ')!;
  assert.ok(p.runs.some((r) => r.t === 'text' && r.text === 'bold' && r.p.bold));
  assert.ok(p.runs.some((r) => r.t === 'text' && r.text === 'struck' && r.p.strike));
  assert.ok(p.runs.some((r) => r.t === 'text' && r.text === 'code' && r.p.font === 'Courier New'));
  assert.deepEqual(markers(doc), ['•|One', '•|Two', '◦|Nested two', '1.|First', '2.|Second']);
  const table = doc.sections[0].blocks.find((x): x is Table => x.t === 'table')!;
  assert.equal(table.rows.length, 3);
  assert.ok(table.rows[0].header);
  assert.equal(((table.rows[1].cells[1].blocks[0] as Para).pp.align), 'right', 'column alignment');
  assert.ok(find(doc, 'fenced')!.pp.shade);
  assert.ok(!paras(doc).some((x) => paraText(x).includes('never run')));
  const pdf = await pdfText(doc, 'notes');
  for (const t of ['Markdown heading', 'Nested two', 'Alpha', 'A quote', 'fenced', 'Last line.']) assert.ok(pdf.all.includes(t), t);
});

test('plain text: lines, blank lines, tabs, spaces and form feeds', async () => {
  const doc = readDocument(enc('Title line\n\n\tIndented   spaced\r\nLast\fNext page'), 'notes.txt');
  const ps = paras(doc);
  assert.equal(ps.length, 5);
  assert.equal(ps[1].runs.length, 0, 'blank line kept');
  assert.ok(ps[2].runs[0].t === 'tab');
  assert.ok(paraText(ps[2]).includes('Indented \u00a0\u00a0spaced'));
  assert.ok(ps[4].pp.breakBefore, 'form feed starts a page');
  const pdf = await pdfText(doc, 'notes');
  assert.equal(pdf.pages.length, 2);
  assert.match(pdf.pages[1].text, /Next page/);
});
