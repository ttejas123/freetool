/*
 * Merge engine tests on real PDFs made here with pdf-lib, read back with pdf.js (the engine
 * Firefox uses) and pdf-lib. Run: npm run test:merge-pdf
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf, numbering, tocPageCount, fillTokens } from '../engine/build';
import { compressImages, unpredict } from '../engine/compress';
import { naturalCompare, parseRange, pickPages, planPages, sectionStarts, toRoman, type SourcePlan } from '../engine/order';
import { unsupportedChars } from '../engine/stamp';
import type { BuildJob, BuildOptions, BuildSource, PageItem } from '../engine/types';

/* ---------- fixtures ---------- */

const N = PDFName.of;

/** A PDF whose pages say their names; optional rotation and size per page. */
const makePdf = async (name: string, pages: { size?: [number, number]; rotate?: number }[]) => {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach((p, i) => {
    const page = doc.addPage(p.size ?? [612, 792]);
    page.drawText(`${name}${i + 1}`, { x: 60, y: page.getHeight() / 2, size: 30, font: f });
    if (p.rotate) page.setRotation(degrees(p.rotate));
  });
  return doc;
};

/** Doc "A": 3 pages, a link on page 1 to page 3, a named-destination link to page 2, and nested bookmarks. */
const docA = async () => {
  const doc = await makePdf('A', [{}, {}, {}]);
  const ctx = doc.context;
  const [p1, p2, p3] = doc.getPages();
  const l1 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 50, 200, 80], Dest: [p3.ref, 'Fit'], P: p1.ref }));
  const l2 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 100, 200, 130], A: { S: 'GoTo', D: PDFHexString.fromText('second') }, P: p1.ref }));
  const web = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 150, 200, 180], A: { S: 'URI', URI: PDFString.of('https://example.com') } }));
  p1.node.set(N('Annots'), ctx.obj([l1, l2, web]));
  // named destination "second" → page 2, in a name tree
  const dests = ctx.obj({ Names: [PDFHexString.fromText('second'), ctx.obj([p2.ref, 'XYZ', 0, 700, 0])] });
  doc.catalog.set(N('Names'), ctx.obj({ Dests: dests }));
  // bookmarks: Intro (p1) > Detail (named "second"), and End (p3)
  const root = ctx.nextRef();
  const intro = ctx.nextRef();
  const detail = ctx.nextRef();
  const end = ctx.nextRef();
  ctx.assign(detail, ctx.obj({ Title: PDFHexString.fromText('Detail'), Parent: intro, Dest: PDFHexString.fromText('second') }));
  ctx.assign(intro, ctx.obj({ Title: PDFHexString.fromText('Intro'), Parent: root, Next: end, First: detail, Last: detail, Count: 1, Dest: [p1.ref, 'Fit'] }));
  ctx.assign(end, ctx.obj({ Title: PDFHexString.fromText('End'), Parent: root, Prev: intro, A: { S: 'GoTo', D: [p3.ref, 'Fit'] } }));
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: intro, Last: end, Count: 3 }));
  doc.catalog.set(N('Outlines'), root);
  return doc.save();
};

/** An RGBA PNG, w×h, made with zlib. */
const png = (w: number, h: number, rgba: (x: number, y: number) => [number, number, number, number]) => {
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgba(x, y), y * (w * 4 + 1) + 1 + x * 4);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
  const total = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    total.set(p, o);
    o += p.length;
  }
  return total;
};

const OPTIONS = (): BuildOptions => ({
  stamps: {
    header: { on: false, text: '', align: 'center' },
    footer: { on: false, text: '', align: 'center' },
    numbers: { on: false, position: 'bottom-center', format: 'Page {n} of {total}', start: 1, skipFront: true },
    typo: { font: 'helvetica', bold: false, italic: false, size: 10, color: '#333333' },
    margin: 28,
    pages: '',
  },
  watermark: { kind: 'none', text: 'DRAFT', typo: { font: 'helvetica', bold: true, italic: false, size: 60, color: '#ff0000' }, image: null, scale: 0.3, opacity: 0.2, angle: 45, position: 'center', tile: false, behind: false, pages: '' },
  contents: { bookmarks: false, keepBookmarks: false, toc: { on: false, title: 'Contents', numbers: true }, separators: false, cover: { on: false, title: '', subtitle: '', author: '', date: '', background: '#ffffff', accent: '#5b2be0', image: null } },
  output: { fileName: 'merged.pdf', meta: { title: '', author: '', subject: '', keywords: '' }, objectStreams: true, images: { on: false, quality: 0.75, maxSide: 2000 }, password: { on: false, open: '', owner: '', print: true, copy: true, edit: true } },
  imagePages: { size: 'a4', margin: 24 },
});

const src = (id: string, name: string, bytes: Uint8Array, extra: Partial<BuildSource> = {}): BuildSource => ({ id, name, kind: 'pdf', bytes, ...extra });
const pagesOf = (id: string, idx: number[], rotate = 0): PageItem[] => idx.map((index) => ({ uid: `${id}-${index}-${Math.random()}`, kind: 'page', src: id, index, rotate }));

/** Text and visual positions of every page, via pdf.js. */
const read = async (bytes: Uint8Array, password?: string) => {
  const d = await pdfjs.getDocument({ data: new Uint8Array(bytes), password, verbosity: 0, isEvalSupported: false }).promise;
  const pages: { text: string; items: { str: string; x: number; y: number }[]; w: number; h: number; rotate: number }[] = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    const items = tc.items
      .filter((it) => 'str' in it && it.str.trim())
      .map((it) => {
        const t = (it as { str: string; transform: number[] }).transform;
        const [x, y] = vp.convertToViewportPoint(t[4], t[5]);
        return { str: (it as { str: string }).str, x, y };
      });
    pages.push({ text: items.map((i) => i.str).join(' '), items, w: vp.width, h: vp.height, rotate: pg.rotate });
  }
  const outline = (await d.getOutline()) ?? [];
  const meta = await d.getMetadata();
  const destPage = async (dest: unknown) => {
    const arr = typeof dest === 'string' ? await d.getDestination(dest) : (dest as unknown[]);
    if (!arr) return -1;
    return d.getPageIndex(arr[0] as { num: number; gen: number });
  };
  const annots = async (i: number) => (await (await d.getPage(i + 1)).getAnnotations()).filter((a: { subtype: string }) => a.subtype === 'Link');
  return { pages, outline, info: meta.info as Record<string, unknown>, destPage, annots, numPages: d.numPages };
};

const job = (pages: PageItem[], sources: BuildSource[], tweak: (o: BuildOptions) => void = () => {}, sections: BuildJob['sections'] = []): BuildJob => {
  const options = OPTIONS();
  tweak(options);
  return { pages, sections, sources, options };
};

/* ---------- order ---------- */

test('page ranges, odd/even, natural sort', () => {
  assert.deepEqual(parseRange('1-3, 5, 8-', 10), [0, 1, 2, 4, 7, 8, 9]);
  assert.deepEqual(parseRange('3-1', 5), [2, 1, 0], 'backwards ranges work');
  assert.deepEqual(parseRange('-2, last', 6), [0, 1, 5]);
  assert.deepEqual(parseRange('2 to 4; 20', 5), [1, 2, 3], 'pages past the end are ignored');
  assert.deepEqual(parseRange('', 3), [0, 1, 2]);
  assert.throws(() => parseRange('1-x', 3), /not a page/);
  assert.deepEqual(pickPages('odd', '', 5), [0, 2, 4]);
  assert.deepEqual(pickPages('even', '', 5), [1, 3]);
  assert.deepEqual(['page 10.pdf', 'Page 2.pdf', 'page 1.pdf'].sort(naturalCompare), ['page 1.pdf', 'Page 2.pdf', 'page 10.pdf']);
  assert.equal(toRoman(1994), 'mcmxciv');
  assert.deepEqual(unsupportedChars('Café €5 — naïve'), []);
  assert.deepEqual(unsupportedChars('Łódź 東京'), ['Ł', 'ź', '東', '京'], 'ž is in Windows-1252, ź is not');
});

test('merge modes: sequential with sections, interleave, reverse, kept rotation', () => {
  const files: SourcePlan[] = [
    { id: 'a', name: 'Fronts.pdf', kind: 'pdf', pages: 3, pick: 'all', range: '', reverse: false },
    { id: 'b', name: 'Backs.pdf', kind: 'pdf', pages: 3, pick: 'all', range: '', reverse: true },
  ];
  const seq = planPages(files, 'sequential');
  assert.deepEqual(seq.pages.map((p) => (p.kind === 'page' ? `${p.src}${p.index}` : '')), ['a0', 'a1', 'a2', 'b2', 'b1', 'b0']);
  assert.deepEqual(seq.sections.map((s) => s.title), ['Fronts', 'Backs']);
  const inter = planPages(files, 'interleave', new Map([['a:1', 90]]));
  assert.deepEqual(inter.pages.map((p) => (p.kind === 'page' ? `${p.src}${p.index}` : '')), ['a0', 'b2', 'a1', 'b1', 'a2', 'b0'], 'scanned fronts and reversed backs come out in reading order');
  assert.equal(inter.pages[2].rotate, 90);
  const uneven = planPages([{ ...files[0], pick: 'range', range: '1' }, { ...files[1], reverse: false }], 'interleave');
  assert.equal(uneven.pages.length, 4, 'the longer file carries on');
  assert.deepEqual(sectionStarts(seq.pages, seq.sections).map((s) => s.start), [0, 3]);
});

/* ---------- build ---------- */

test('merges in order, keeps sizes and rotation, adds rotation, blank and image pages', async () => {
  const a = await docA();
  const b = await (await makePdf('B', [{ size: [842, 595] }, { size: [595, 842], rotate: 90 }])).save();
  const pages: PageItem[] = [
    ...pagesOf('a', [0, 1]),
    { uid: 'blank', kind: 'blank', width: 300, height: 400, rotate: 0 },
    ...pagesOf('b', [0], 90),
    ...pagesOf('b', [1]),
    { uid: 'img', kind: 'image', src: 'img', rotate: 0 },
  ];
  const image = png(40, 20, (x) => [x * 6, 100, 200, 255]);
  const { bytes, stats } = await buildPdf(job(pages, [src('a', 'A.pdf', a), src('b', 'B.pdf', b), { id: 'img', name: 'pic.png', kind: 'image', bytes: image, mime: 'image/png' }]), null);
  const r = await read(bytes);
  assert.equal(r.numPages, 6);
  assert.equal(stats.pages, 6);
  assert.deepEqual(r.pages.map((p) => p.text), ['A1', 'A2', '', 'B1', 'B2', '']);
  assert.deepEqual([r.pages[2].w, r.pages[2].h], [300, 400], 'blank page size');
  assert.equal(r.pages[3].rotate, 90, 'added rotation');
  assert.deepEqual([Math.round(r.pages[3].w), Math.round(r.pages[3].h)], [595, 842], 'landscape page turned upright');
  assert.equal(r.pages[4].rotate, 90, 'the page’s own rotation is kept');
  assert.deepEqual([Math.round(r.pages[5].w), Math.round(r.pages[5].h)], [842, 595], 'a wide image gets a landscape A4 page');
});

test('links follow their pages, are dropped when the page is left out, and no orphan pages are copied', async () => {
  const a = await docA();
  // A3 first, then A1 and A2: A1's link to A3 must now go to page 1, its named link to page 3
  const { bytes, stats } = await buildPdf(job([...pagesOf('a', [2, 0, 1])], [src('a', 'A.pdf', a)]), null);
  const r = await read(bytes);
  const links = await r.annots(1);
  const internal = links.filter((l: { dest?: unknown }) => l.dest);
  assert.equal(internal.length, 2);
  const targets = await Promise.all(internal.map((l: { dest: unknown }) => r.destPage(l.dest)));
  assert.deepEqual(targets.sort(), [0, 2]);
  assert.ok(links.some((l: { unsafeUrl?: string }) => l.unsafeUrl === 'https://example.com'), 'web links are kept');
  assert.equal(stats.links, 2);
  const doc = await PDFDocument.load(bytes);
  let pageObjects = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(N('Type')) === N('Page')) pageObjects++;
  assert.equal(pageObjects, 3, 'exactly one object per page: nothing copied twice');
  // leave A3 out: its link disappears, the other stays
  const res2 = await buildPdf(job([...pagesOf('a', [0, 1])], [src('a', 'A.pdf', a)]), null);
  assert.equal(res2.stats.links, 1);
  assert.equal(res2.stats.droppedLinks, 1);
  const doc2 = await PDFDocument.load(res2.bytes);
  let pages2 = 0;
  for (const [, o] of doc2.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(N('Type')) === N('Page')) pages2++;
  assert.equal(pages2, 2, 'the page that was left out is not hidden in the file');
});

test('bookmarks: one per section, with each file’s own bookmarks kept underneath', async () => {
  const a = await docA();
  const b = await (await makePdf('B', [{}, {}])).save();
  const pages = [...pagesOf('a', [0, 1, 2]), ...pagesOf('b', [0, 1])];
  const sections = [
    { at: pages[0].uid, title: 'Report' },
    { at: pages[3].uid, title: 'Appendix' },
  ];
  const { bytes, stats } = await buildPdf(job(pages, [src('a', 'A.pdf', a), src('b', 'B.pdf', b)], (o) => ((o.contents.bookmarks = true), (o.contents.keepBookmarks = true)), sections), null);
  const r = await read(bytes);
  assert.deepEqual(r.outline.map((o: { title: string }) => o.title), ['Report', 'Appendix']);
  const report = r.outline[0] as { items: { title: string; dest: unknown; items: { title: string; dest: unknown }[] }[]; dest: unknown };
  assert.deepEqual(report.items.map((i) => i.title), ['Intro', 'End']);
  assert.equal(report.items[0].items[0].title, 'Detail');
  assert.equal(await r.destPage(report.items[0].items[0].dest), 1, 'the named destination was resolved to page 2');
  assert.equal(await r.destPage(report.items[1].dest), 2);
  assert.equal(await r.destPage((r.outline[1] as { dest: unknown }).dest), 3);
  assert.equal(stats.keptBookmarks, 3);
  // without A3 the "End" bookmark has nowhere to go
  const res2 = await buildPdf(job([...pagesOf('a', [0, 1])], [src('a', 'A.pdf', a)], (o) => (o.contents.keepBookmarks = true)), null);
  const r2 = await read(res2.bytes);
  assert.deepEqual(r2.outline.map((o: { title: string }) => o.title), ['Intro']);
  assert.equal(res2.stats.droppedBookmarks, 1);
});

test('header, footer and numbers: right text, right pages, visual top even on rotated pages', async () => {
  const b = await (await makePdf('B', [{}, { rotate: 90 }, { size: [400, 300] }])).save();
  const { bytes } = await buildPdf(
    job(pagesOf('b', [0, 1, 2]), [src('b', 'Bfile.pdf', b)], (o) => {
      o.stamps.header = { on: true, text: '{file} · {section}', align: 'left' };
      o.stamps.numbers = { on: true, position: 'bottom-right', format: 'Page {n} of {total}', start: 1, skipFront: true };
    }, []),
    null,
  );
  const r = await read(bytes);
  for (const [i, p] of r.pages.entries()) {
    const head = p.items.find((it) => it.str.startsWith('Bfile'));
    const num = p.items.find((it) => it.str === `Page ${i + 1} of 3`);
    assert.ok(head, `header on page ${i + 1}`);
    assert.ok(num, `number on page ${i + 1}: ${p.text}`);
    assert.ok(head!.y < 60, `header near the visual top (page ${i + 1}, y=${head!.y.toFixed(0)}, rotate ${p.rotate})`);
    assert.ok(head!.x < 60, `header at the visual left (page ${i + 1}, x=${head!.x.toFixed(0)})`);
    assert.ok(num!.y > p.h - 50 && num!.x > p.w / 2, `number at the visual bottom right (page ${i + 1})`);
  }
  assert.equal(fillTokens('{page}/{pages} {title}', { page: '2', pages: '9', file: '', section: '', date: '', title: 'T' }), '2/9 T');
  const n = numbering(6, 2, { on: true, position: 'bottom-center', format: 'roman', start: 1, skipFront: true });
  assert.deepEqual([0, 1, 2, 5].map(n.label), ['', '', 'i', 'iv']);
});

test('cover, contents with working links, separators and numbering that skips the front', async () => {
  const a = await docA();
  const b = await (await makePdf('B', [{}, {}])).save();
  const pages = [...pagesOf('a', [0, 1, 2]), ...pagesOf('b', [0, 1])];
  const sections = [
    { at: pages[0].uid, title: 'Report' },
    { at: pages[3].uid, title: 'Appendix' },
  ];
  const { bytes, stats } = await buildPdf(
    job(pages, [src('a', 'A.pdf', a), src('b', 'B.pdf', b)], (o) => {
      o.contents.cover = { ...o.contents.cover, on: true, title: 'Annual pack', subtitle: 'Everything in one file', author: 'Team', date: '2026', background: '#1b1340' };
      o.contents.toc.on = true;
      o.contents.separators = true;
      o.contents.bookmarks = true;
      o.stamps.numbers.on = true;
      o.stamps.numbers.format = '{n}';
    }, sections),
    null,
  );
  const r = await read(bytes);
  // cover, contents, sep 1, A1 A2 A3, sep 2, B1 B2
  assert.equal(r.numPages, 9);
  assert.equal(stats.pages, 9);
  assert.match(r.pages[0].text, /Annual pack/);
  assert.match(r.pages[0].text, /Team/);
  assert.match(r.pages[1].text, /Contents/);
  assert.match(r.pages[2].text, /Section 1 Report/);
  assert.match(r.pages[6].text, /Section 2 Appendix/);
  assert.match(r.pages[3].text, /^A1/);
  // numbering starts after the cover and contents: separator 1 is page 1, A1 is page 2
  assert.ok(r.pages[3].items.some((i) => i.str === '2'), r.pages[3].text);
  assert.ok(!r.pages[0].items.some((i) => i.str === '1'), 'the cover has no number');
  // contents lists the printed numbers and links to the separators
  assert.match(r.pages[1].text, /Report[ .]*1/);
  assert.match(r.pages[1].text, /Appendix[ .]*5/);
  const toc = await r.annots(1);
  assert.equal(toc.length, 2);
  assert.deepEqual(await Promise.all(toc.map((l: { dest: unknown }) => r.destPage(l.dest))), [2, 6]);
  assert.deepEqual(r.outline.map((o: { title: string }) => o.title), ['Contents', 'Report', 'Appendix']);
  assert.equal(tocPageCount(0, 842), 0);
  assert.equal(tocPageCount(10, 842), 1);
  assert.equal(tocPageCount(60, 842), 2);
  assert.equal(tocPageCount(62, 842), 3);
});

test('a long contents list spreads over several pages and every entry links to its section', async () => {
  const doc = await makePdf('S', Array.from({ length: 40 }, () => ({})));
  const bytesIn = await doc.save();
  const pages = pagesOf('s', [...Array(40).keys()]);
  const sections = pages.map((p, i) => ({ at: p.uid, title: `Chapter ${i + 1}` }));
  const { bytes } = await buildPdf(job(pages, [src('s', 'S.pdf', bytesIn)], (o) => (o.contents.toc.on = true), sections), null);
  const r = await read(bytes);
  const tocPages = tocPageCount(40, 792);
  assert.equal(tocPages, 2);
  assert.equal(r.numPages, 42);
  let total = 0;
  for (let i = 0; i < tocPages; i++) {
    const ls = await r.annots(i);
    for (const [k, l] of ls.entries()) assert.equal(await r.destPage((l as { dest: unknown }).dest), tocPages + total + k);
    total += ls.length;
  }
  assert.equal(total, 40);
});

test('watermarks: text on top or behind, tiled, with transparency; image watermark', async () => {
  const b = await (await makePdf('B', [{}, {}])).save();
  const base = (o: BuildOptions) => (o.watermark = { ...o.watermark, kind: 'text', text: 'CONFIDENTIAL' });
  const top = await buildPdf(job(pagesOf('b', [0, 1]), [src('b', 'B.pdf', b)], base), null);
  const r = await read(top.bytes);
  assert.ok(r.pages.every((p) => p.text.includes('CONFIDENTIAL')));
  const doc = await PDFDocument.load(top.bytes);
  const page = doc.getPage(0);
  const gs = page.node.Resources()?.lookup(N('ExtGState'), PDFDict);
  assert.ok(gs && gs.keys().length > 0, 'opacity uses a graphics state');
  const tiled = await read((await buildPdf(job(pagesOf('b', [0]), [src('b', 'B.pdf', b)], (o) => (base(o), (o.watermark.tile = true))), null)).bytes);
  // tiles cut by the page edge come back shortened ("ONFIDENTIAL"), so count partial matches
  assert.ok(tiled.pages[0].items.filter((i) => i.str.includes('ONFIDENTIA')).length >= 3, 'tiled');
  const behind = await buildPdf(job(pagesOf('b', [0]), [src('b', 'B.pdf', b)], (o) => (base(o), (o.watermark.behind = true))), null);
  const bd = await PDFDocument.load(behind.bytes);
  const contents = bd.getPage(0).node.Contents() as PDFArray;
  const firstStream = bd.context.lookup(contents.get(0)) as PDFRawStream;
  const { inflateSync } = await import('node:zlib');
  assert.match(Buffer.from(inflateSync(firstStream.contents)).toString('latin1'), /Tj|TJ/, 'the watermark stream comes first (behind the page)');
  const ranged = await read((await buildPdf(job(pagesOf('b', [0, 1]), [src('b', 'B.pdf', b)], (o) => (base(o), (o.watermark.pages = '2'))), null)).bytes);
  assert.ok(!ranged.pages[0].text.includes('CONFIDENTIAL') && ranged.pages[1].text.includes('CONFIDENTIAL'), 'page range');
  const logo = png(60, 30, () => [200, 0, 0, 255]);
  const withImage = await buildPdf(job(pagesOf('b', [0]), [src('b', 'B.pdf', b), { id: 'logo', name: 'logo.png', kind: 'image', bytes: logo, mime: 'image/png' }], (o) => (o.watermark = { ...o.watermark, kind: 'image', image: 'logo' })), null);
  const wd = await PDFDocument.load(withImage.bytes);
  assert.ok(wd.getPage(0).node.Resources()?.lookup(N('XObject'), PDFDict).keys().length, 'the image is on the page');
});

test('text the built-in fonts cannot draw is refused with a clear message; a custom font draws it', async () => {
  const b = await (await makePdf('B', [{}])).save();
  const tweak = (o: BuildOptions) => (o.stamps.header = { on: true, text: 'Łódź · Ελλάδα', align: 'center' });
  await assert.rejects(buildPdf(job(pagesOf('b', [0]), [src('b', 'B.pdf', b)], tweak), null), /built-in fonts cannot draw/);
  // Liberation Sans ships with pdf.js; it covers Polish and Greek
  const pdfjsDir = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const font = new Uint8Array(readFileSync(join(pdfjsDir, 'standard_fonts', 'LiberationSans-Regular.ttf')));
  const j = job(pagesOf('b', [0]), [src('b', 'B.pdf', b)], (o) => (tweak(o), (o.stamps.typo.font = 'custom')));
  j.font = font;
  const r = await read((await buildPdf(j, null)).bytes);
  assert.match(r.pages[0].text, /Łódź · Ελλάδα/);
});

test('metadata and password protection on a merged file', async () => {
  const a = await docA();
  const { bytes, stats } = await buildPdf(
    job(pagesOf('a', [0, 1]), [src('a', 'A.pdf', a)], (o) => {
      o.output.meta = { title: 'Merged report', author: 'Ana', subject: 'Q3', keywords: 'one, two' };
      o.output.password = { on: true, open: 'letmein', owner: 'admin', print: true, copy: false, edit: false };
      o.contents.keepBookmarks = true;
    }),
    null,
  );
  assert.ok(stats.encrypted);
  await assert.rejects(read(bytes), /password/i);
  const r = await read(bytes, 'letmein');
  assert.equal(r.numPages, 2);
  assert.match(r.pages[0].text, /A1/);
  assert.equal(r.info.Title, 'Merged report');
  assert.equal(r.info.Author, 'Ana');
  assert.equal(r.info.Keywords, 'one two', 'pdf-lib joins keywords with spaces');
  assert.deepEqual(r.outline.map((o: { title: string }) => o.title), ['Intro'], 'bookmarks survive encryption');
  const links = await r.annots(0);
  assert.equal(await r.destPage((links.find((l: { dest?: unknown }) => l.dest) as { dest: unknown }).dest), 1, 'links survive encryption');
});

test('image recompression replaces big decodable images only when smaller, never masks', async () => {
  const doc = await PDFDocument.create();
  const big = await doc.embedPng(png(400, 300, (x, y) => [x % 256, y % 256, 128, 255]));
  const alpha = await doc.embedPng(png(300, 300, (x, y) => [(x * 7) ^ (y * 13), (x * y) % 256, (x + 3 * y) % 256, (x + y) % 256]));
  const page = doc.addPage([600, 800]);
  page.drawImage(big, { x: 0, y: 0, width: 400, height: 300 });
  page.drawImage(alpha, { x: 0, y: 400, width: 300, height: 300 });
  await doc.flush();
  let encoded = 0;
  const fake = {
    decodeJpeg: async () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }),
    encodeJpeg: async (img: { width: number; height: number; data: Uint8ClampedArray }, w: number, h: number) => {
      encoded++;
      assert.equal(img.data.length, img.width * img.height * 4);
      assert.ok(w <= 200 && h <= 200, 'scaled to the max side');
      return new Uint8Array(500).fill(0xff);
    },
  };
  const res = await compressImages(doc, { quality: 0.7, maxSide: 200 }, fake);
  assert.equal(res.checked, 3, 'two images and one soft mask');
  assert.equal(res.recompressed, 2);
  assert.equal(encoded, 2, 'the soft mask is never touched');
  const out = doc.context.lookup(big.ref) as PDFRawStream;
  assert.equal(out.dict.get(N('Filter')), N('DCTDecode'));
  assert.equal((out.dict.get(N('Width')) as PDFNumber).asNumber(), 200);
  const withMask = doc.context.lookup(alpha.ref) as PDFRawStream;
  assert.ok(withMask.dict.get(N('SMask')) instanceof PDFRef, 'transparency is kept');
  // PNG predictors
  const rows = new Uint8Array([2, 1, 2, 3, 2, 1, 1, 1]);
  assert.deepEqual(Array.from(unpredict(rows, 3, 1, 2)), [1, 2, 3, 2, 3, 4]);
});

test('many pages: a 600-page merge stays quick and complete', async () => {
  const big = await (await makePdf('L', Array.from({ length: 300 }, (_, i) => ({ size: i % 2 ? [612, 792] : [595, 842] })))).save();
  const t = Date.now();
  const pages = [...pagesOf('l', [...Array(300).keys()]), ...pagesOf('m', [...Array(300).keys()])];
  const { bytes, stats } = await buildPdf(job(pages, [src('l', 'L.pdf', big), src('m', 'M.pdf', big)], (o) => (o.stamps.numbers.on = true)), null);
  const ms = Date.now() - t;
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 600);
  assert.equal(stats.pages, 600);
  assert.deepEqual([Math.round(doc.getPage(0).getWidth()), Math.round(doc.getPage(1).getWidth())], [595, 612], 'mixed sizes kept');
  assert.ok(ms < 15000, `${ms} ms`);
  console.log(`  600 pages with numbers: ${ms} ms, ${(bytes.length / 1e6).toFixed(2)} MB`);
});

test('live preview: builds only the pages in view, with the same numbers and layout as the full file', async () => {
  const a = await docA();
  const big = await (await makePdf('P', Array.from({ length: 40 }, () => ({})))).save();
  const pages = [...pagesOf('a', [0, 1, 2]), ...pagesOf('p', Array.from({ length: 40 }, (_, i) => i))];
  const sections = [
    { at: pages[0].uid, title: 'Intro' },
    { at: pages[3].uid, title: 'Body' },
  ];
  const tweak = (o: BuildOptions) => {
    o.contents.cover.on = true;
    o.contents.cover.title = 'Cover title';
    o.contents.toc.on = true;
    o.contents.separators = true;
    o.stamps.numbers.on = true;
    o.stamps.header = { on: true, text: '{section}', align: 'left' };
    o.watermark.kind = 'text';
    o.watermark.text = 'DRAFT';
  };
  const sources = () => [src('a', 'A.pdf', a.slice()), src('p', 'P.pdf', big.slice())];
  const full = await buildPdf({ ...job(pages, sources(), tweak, sections) }, null);
  const whole = await read(full.bytes);
  // final layout: cover, contents, separator "Intro", A1–A3, separator "Body", P1…
  assert.deepEqual(full.stats.layout?.finalOf.slice(0, 5), [3, 4, 5, 7, 8]);
  for (const at of [0, 1, 5, 30, whole.numPages - 1]) {
    const pv = await buildPdf({ ...job(pages, sources(), tweak, sections), preview: { from: at, to: at + 1 } }, null);
    const one = await read(pv.bytes);
    assert.equal(one.numPages, 1, `one page at ${at}`);
    assert.equal(pv.stats.pages, whole.numPages, 'reports the full page count');
    assert.equal(one.pages[0].text, whole.pages[at].text, `page ${at} matches the full build`);
    assert.equal(Math.round(one.pages[0].w), Math.round(whole.pages[at].w));
  }
  // a window of several pages
  const pv = await buildPdf({ ...job(pages, sources(), tweak, sections), preview: { from: 6, to: 9 } }, null);
  assert.equal((await read(pv.bytes)).numPages, 3);
  // aimed at a content page: content page 3 (P1) sits after the "Body" separator
  const at = await buildPdf({ ...job(pages, sources(), tweak, sections), preview: { content: 3 } }, null);
  assert.deepEqual(at.stats.window, { from: 7, to: 8 });
  assert.equal((await read(at.bytes)).pages[0].text, whole.pages[7].text);
  // out of range is clamped to the last page
  const end = await buildPdf({ ...job(pages, sources(), tweak, sections), preview: { from: 999, to: 1000 } }, null);
  assert.deepEqual(end.stats.window, { from: whole.numPages - 1, to: whole.numPages });
});

test('live preview reports pages of encrypted files that still need drawing, instead of failing', async () => {
  const b = await (await makePdf('B', [{}, {}, {}])).save();
  const pages = [...pagesOf('b', [0]), ...pagesOf('x', [0, 1, 2])];
  const raster = [{ index: 0, jpeg: new Uint8Array(0), width: 612, height: 792 }].slice(1);
  const sources = [src('b', 'B.pdf', b), src('x', 'X.pdf', new Uint8Array(0), { raster })];
  const pv = await buildPdf({ ...job(pages, sources), preview: { from: 2, to: 4 } }, null);
  assert.deepEqual(pv.stats.missing, [
    { src: 'x', index: 1 },
    { src: 'x', index: 2 },
  ]);
  await assert.rejects(buildPdf(job(pages, sources), null), /could not be prepared/);
});
