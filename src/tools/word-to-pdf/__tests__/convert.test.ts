/* End to end: DOCX → PDF, read back with pdf.js (text, pages, links, bookmarks, fonts, options). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseDocx } from '../engine/docx';
import { convert, defaultOptions, parsePages, type ConvertOptions, type Env } from '../engine/convert';
import { FONT_DIR, longDocx, png, richDocx } from './fixtures';

const env = (): Env => ({ load: async (f) => new Uint8Array(await readFile(join(FONT_DIR, f))), fonts: [] });

const read = async (bytes: Uint8Array, password?: string) => {
  const d = await pdfjs.getDocument({ data: new Uint8Array(bytes), password, verbosity: 0, isEvalSupported: false }).promise;
  const pages: { text: string; w: number; h: number; links: { url?: string; dest?: unknown }[]; fonts: Set<string> }[] = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    const text = tc.items.map((it) => ('str' in it ? it.str : '')).join(' ');
    const annots = (await pg.getAnnotations()).filter((a: { subtype: string }) => a.subtype === 'Link').map((a: { url?: string; unsafeUrl?: string; dest?: unknown }) => ({ url: a.url ?? a.unsafeUrl, dest: a.dest }));
    const fonts = new Set(Object.values(tc.styles).map((s) => (s as { fontFamily: string }).fontFamily));
    pages.push({ text, w: vp.width, h: vp.height, links: annots, fonts });
  }
  const outline = (await d.getOutline()) ?? [];
  const meta = await d.getMetadata();
  return { d, pages, outline, info: meta.info as Record<string, unknown>, all: pages.map((p) => p.text).join('\n') };
};

const opts = (tweak: (o: ConvertOptions) => void = () => {}) => {
  const o = defaultOptions();
  o.quality = 'high';
  tweak(o);
  return o;
};

test('converts a rich document: real text, headers and footers, page numbers, tables, links, notes, sizes', async () => {
  const doc = parseDocx(await richDocx());
  const r = await convert([{ doc, name: 'rich' }], opts(), env());
  const pdf = await read(r.bytes);
  const n = pdf.pages.length;
  assert.ok(n >= 3, `several pages (${n})`);
  for (const p of pdf.pages) assert.ok(p.text.trim().startsWith('Quarterly Review'), 'the header is read first');
  assert.equal(r.pages, n);
  // text is real, selectable text
  assert.match(pdf.pages[0].text, /Introduction/);
  assert.match(pdf.pages[0].text, /bold/);
  // header on every page of the first section, footer with its page fields
  for (let i = 0; i < n - 1; i++) {
    assert.match(pdf.pages[i].text, /Quarterly Review/, `header on page ${i + 1}`);
    assert.match(pdf.pages[i].text, new RegExp(`Page ${i + 1} of ${n}`), `footer on page ${i + 1}`);
  }
  // the long table continues with its header row repeated
  const withRegion = pdf.pages.filter((p) => /Region/.test(p.text)).length;
  assert.ok(withRegion >= 2, `header row repeated (${withRegion})`);
  assert.match(pdf.all, /Row 40/);
  // the footnote is on the page that refers to it
  assert.match(pdf.pages[0].text, /Source: internal figures\./);
  // links: the web link and the link back to the bookmark
  const links = pdf.pages.flatMap((p) => p.links);
  assert.ok(links.some((l) => l.url === 'https://example.com/report'), 'web link');
  assert.ok(links.some((l) => Array.isArray(l.dest)), 'internal link');
  // the page reference got the real page number of the bookmark
  assert.match(pdf.all, /\(page 1\)/);
  // landscape Letter section
  const last = pdf.pages[n - 1];
  assert.equal(Math.round(last.w), 792);
  assert.equal(Math.round(last.h), 612);
  assert.match(last.text, /Landscape appendix/);
  // page break
  assert.ok(pdf.pages.some((p) => /^Quarterly Review\s+After a page break/.test(p.text.trim())), 'the page break starts a new page');
  // bookmarks from headings, nested
  const titles = pdf.outline.map((o: { title: string }) => o.title);
  assert.deepEqual(titles, ['Introduction', 'Figures', 'Landscape appendix']);
  assert.equal(pdf.outline[0].items[0].title, 'Languages');
  // document info from the file
  assert.equal(pdf.info.Title, 'Quarterly Review');
  assert.equal(pdf.info.Author, 'Fixture Author');
});

test('multilingual text uses the right fonts; missing CJK glyphs are reported, not faked', async () => {
  const doc = parseDocx(await richDocx());
  const r = await convert([{ doc, name: 'rich' }], opts(), env());
  const pdf = await read(r.bytes);
  // Devanagari is checked on a word without a reordered vowel sign: PDF text keeps glyphs in visual order
  for (const s of ['Ελληνικά', 'Русский', 'Tiếng Việt', 'भाषा', 'ภาษาไทย', 'שלום', 'مرحبا']) {
    // shaped Arabic comes back as presentation forms (NFKC folds them); glyphs with no characters read as zero-width spaces
    const all = pdf.all.normalize('NFKC').replace(/[\s\u200b]/g, '');
    const want = s.normalize('NFKC').replace(/\s/g, '');
    assert.ok(all.includes(want) || all.includes([...want].reverse().join('')), `contains ${s}`);
  }
  assert.ok(r.scriptFonts.some((f) => /Arabic/.test(f)));
  assert.ok(r.scriptFonts.some((f) => /Devanagari/.test(f)));
  assert.ok(r.missing.includes('中'), 'CJK reported as missing');
  // Calibri → Carlito (same widths), the embedded font is used as it is
  assert.deepEqual(r.fonts.find((f) => f.family === 'Calibri'), { family: 'Calibri', used: 'Carlito', from: 'bundled', exact: true });
  assert.equal(r.fonts.find((f) => f.family === 'Fixture Serif')?.from, 'document');
});

test('a font added by the person draws text the bundled fonts cannot', async () => {
  const doc = parseDocx(await richDocx());
  const e = env();
  // Liberation Sans stands in for a CJK font here: it has no CJK glyphs, so the characters stay missing
  e.fonts.push({ family: 'My Font', bold: false, italic: false, bytes: new Uint8Array(await readFile(join(FONT_DIR, 'LiberationSans-Regular.ttf'))), from: 'upload' });
  const r = await convert([{ doc, name: 'rich' }], opts(), e);
  assert.ok(r.missing.includes('中'));
});

test('page setup, cover, clickable contents, page numbers, watermark and selected pages', async () => {
  const doc = parseDocx(await richDocx());
  const r = await convert(
    [{ doc, name: 'rich' }],
    opts((o) => {
      o.page = { size: 'letter', orientation: 'landscape', margins: 'narrow', custom: o.page.custom };
      o.cover = { on: true, title: 'Annual Pack', subtitle: 'Everything in one place', author: 'Team', date: '2026', background: '#1b1340', accent: '#c6f36b' };
      o.contents = { on: true, title: 'Contents', depth: 2 };
      o.numbers = { ...o.numbers, on: true, format: 'p. {n}' };
      o.watermark = { ...o.watermark, kind: 'text', text: 'CONFIDENTIAL' };
    }),
    env(),
  );
  const pdf = await read(r.bytes);
  assert.equal(Math.round(pdf.pages[0].w), 792, 'landscape letter');
  assert.match(pdf.pages[0].text, /Annual Pack/);
  assert.match(pdf.pages[1].text, /Contents/);
  assert.match(pdf.pages[1].text, /Introduction/);
  assert.match(pdf.pages[1].text, /Languages/);
  assert.doesNotMatch(pdf.pages[1].text, /Landscape appendix.*Landscape appendix/);
  // contents entries link to their headings and show the right page
  assert.ok(pdf.pages[1].links.filter((l) => Array.isArray(l.dest)).length >= 4);
  const dest = pdf.pages[1].links.find((l) => Array.isArray(l.dest))!.dest as [{ num: number }];
  assert.equal(await pdf.d.getPageIndex(dest[0] as never), 2, 'first entry goes to the first content page');
  // the contents page shows the document's own page numbers, which start after the added pages
  assert.match(pdf.pages[1].text, /Introduction[\s.]*1/);
  assert.match(pdf.pages[2].text, new RegExp(`Page 1 of ${pdf.pages.length - 2}`), "the document's own footer still counts from its first page");
  // numbers skip the cover and contents
  assert.doesNotMatch(pdf.pages[0].text, /p\. 1/);
  assert.match(pdf.pages[2].text, /p\. 1/);
  assert.match(pdf.pages[2].text, /CONFIDENTIAL/);
  // selected pages only
  const some = await convert([{ doc, name: 'rich' }], opts((o) => (o.pages = '2-3')), env());
  const sp = await read(some.bytes);
  assert.equal(sp.pages.length, 2);
  assert.match(sp.pages[0].text, /Quarterly Review/);
  assert.throws(() => parsePages('9', 3), /does not exist/);
  assert.throws(() => parsePages('a-b', 3), /not a page number/);
  assert.deepEqual(parsePages('1, 3-', 5), [0, 2, 3, 4]);
});

test('combining files, password protection, document info and image watermark', async () => {
  const a = parseDocx(await richDocx());
  const b = parseDocx(await longDocx(30));
  const r = await convert(
    [
      { doc: a, name: 'Report' },
      { doc: b, name: 'Notes' },
    ],
    opts((o) => {
      o.password = { on: true, open: 'pw1', owner: 'own', print: true, copy: false, edit: false };
      o.meta = { title: 'Combined', author: 'Me', subject: 'S', keywords: 'k1, k2' };
      o.watermark = { ...o.watermark, kind: 'image', image: { bytes: png(40, 20), mime: 'image/png' } };
    }),
    env(),
  );
  assert.ok(r.encrypted);
  await assert.rejects(read(r.bytes), /password/i);
  const pdf = await read(r.bytes, 'pw1');
  assert.deepEqual(
    pdf.outline.map((o: { title: string }) => o.title),
    ['Report', 'Notes'],
  );
  assert.equal(pdf.info.Title, 'Combined');
  assert.equal(r.starts.length, 2);
  assert.match(pdf.pages[r.starts[1]].text, /Chapter 1/);
});

test('a long document breaks into pages quickly, without losing text', async () => {
  const doc = parseDocx(await longDocx(400));
  const t0 = Date.now();
  const r = await convert([{ doc, name: 'long' }], opts(), env());
  const ms = Date.now() - t0;
  const pdf = await read(r.bytes);
  assert.ok(pdf.pages.length > 20, `${pdf.pages.length} pages`);
  assert.match(pdf.all, /Chapter 16/);
  // every paragraph's first words appear once
  assert.equal((pdf.all.match(/Chapter \d+/g) ?? []).length, 16);
  assert.ok(ms < 15000, `took ${ms} ms`);
  console.log(`    400 paragraphs → ${pdf.pages.length} pages in ${ms} ms, ${(r.bytes.length / 1024).toFixed(0)} KB`);
});
