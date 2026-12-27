/* Logs, folders and ZIP files, binary, three-way merge, HTML and the sanitiser, images, detection, batch pairing. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { compareLogs, parseLog, templateOf } from '../logs';
import { compareFolders, safePath, zipEntries, globTest, filterEntries, buildTree, folderReportCsv, type FileEntry } from '../folder';
import { compareBinary, rangeAt, parseOffset, offsetReport } from '../binary';
import { merge3, mergedText, conflictIds, hasMarkers } from '../merge';
import { compareHtml, sanitizeHtml } from '../html';
import { comparePixels, changedRegions, ssim, findShift, imageMeta, metaChanges, renderDiff, type Img } from '../image';
import { detectFile, detectText, detectPair, looksText } from '../detect';
import { pairFiles, stem, runBatch } from '../batch';
import { limits as defaultLimits } from '@/lib/data/limits';

/* ---------- logs ---------- */

const LOG_A = `2024-05-01 10:00:00 INFO Server started on port 8080
2024-05-01 10:00:01 INFO User 17 logged in
2024-05-01 10:00:02 WARN Slow query took 1200 ms
2024-05-01 10:00:03 ERROR Payment failed for order 991
    at charge (pay.js:10:5)
    at handle (api.js:44:2)
2024-05-01 10:00:04 INFO User 18 logged in`;

const LOG_B = `2024-05-02 09:00:00 INFO Server started on port 8080
2024-05-02 09:00:01 INFO User 21 logged in
2024-05-02 09:00:02 INFO User 22 logged in
2024-05-02 09:00:03 ERROR Payment failed for order 1002
    at charge (pay.js:12:5)
    at retry (api.js:50:2)
2024-05-02 09:00:04 ERROR Database connection lost`;

test('log lines group by template, numbers and times ignored', () => {
  const a = parseLog(LOG_A);
  assert.equal(a.length, 5, 'stack lines belong to their event');
  assert.equal(a[3].level, 'error');
  assert.ok(a[3].stack?.includes('charge'));
  assert.equal(templateOf('User 17 logged in'), templateOf('User 9999 logged in'));
  assert.equal(templateOf('GET /a 200 31ms'), templateOf('GET /a 200 34ms'));
  assert.notEqual(templateOf('took 5ms'), templateOf('took 5 items'));
  const d = compareLogs(a, parseLog(LOG_B));
  const login = d.rows.find((r) => r.template.includes('logged in'))!;
  assert.equal(login.status, 'same');
  assert.equal(login.countA, 2);
  const slow = d.rows.find((r) => r.template.includes('Slow query'))!;
  assert.equal(slow.status, 'removed');
  const db = d.rows.find((r) => r.template.includes('Database'))!;
  assert.equal(db.status, 'added');
  assert.equal(d.newErrors, 1);
  const pay = d.rows.find((r) => r.template.includes('Payment'))!;
  assert.equal(pay.stackChanged, true, 'a different call path is reported');
});

test('JSON log lines', () => {
  const a = parseLog('{"level":"info","msg":"ready","ts":"2024-01-01T00:00:00Z"}\n{"level":"error","msg":"boom 42"}');
  assert.equal(a.length, 2);
  assert.equal(a[1].level, 'error');
  assert.equal(a[0].message, 'ready');
});

/* ---------- folders and ZIP ---------- */

const entry = (path: string, text: string): FileEntry => ({ path, size: text.length, read: async () => strToU8(text) });

test('unsafe archive paths are refused', () => {
  for (const bad of ['../etc/passwd', '/abs/path', 'a/../../b', 'C:\\windows\\x', 'a\\..\\..\\b', 'ok/\u0000name']) assert.equal(safePath(bad), null, bad);
  assert.equal(safePath('src/./a.ts'), 'src/a.ts');
  const zip = zipSync({ 'proj/a.txt': strToU8('a'), 'proj/b/c.txt': strToU8('c'), '../evil.txt': strToU8('x') });
  const r = zipEntries(zip);
  assert.equal(r.root, 'proj');
  assert.deepEqual(r.entries.map((e) => e.path).sort(), ['a.txt', 'b/c.txt']);
  assert.equal(r.refused.length, 1);
});

test('ZIP bombs stop at the limit', () => {
  const zip = zipSync({ 'zeros.bin': new Uint8Array(30 * 1024 * 1024) }, { level: 9 });
  assert.throws(() => zipEntries(zip, { ...defaultLimits(), ratio: 50 }), /archive|unzip|large/i);
  assert.throws(() => zipEntries(zipSync({ a: strToU8('1'), b: strToU8('2'), c: strToU8('3') }), { ...defaultLimits(), entries: 2 }), /more than 2/);
});

test('folder comparison by hash, with renames and ignores', async () => {
  const a = [entry('src/a.ts', 'one'), entry('src/b.ts', 'two'), entry('README.md', 'hello'), entry('node_modules/x/index.js', 'x'), entry('old/name.txt', 'moved content here')];
  const b = [entry('src/a.ts', 'one'), entry('src/b.ts', 'TWO'), entry('src/c.ts', 'three'), entry('new/name.txt', 'moved content here')];
  const opts = { ignore: ['node_modules'], include: [] };
  const d = await compareFolders(filterEntries(a, opts).kept, filterEntries(b, opts).kept, opts);
  const by = Object.fromEntries(d.items.map((i) => [i.path, i.status]));
  assert.equal(by['src/a.ts'], 'same');
  assert.equal(by['src/b.ts'], 'changed');
  assert.equal(by['src/c.ts'], 'added');
  assert.equal(by['README.md'], 'removed');
  assert.equal(by['new/name.txt'], 'renamed');
  assert.equal(by['node_modules/x/index.js'], undefined);
  assert.equal(d.counts.renamed, 1);
  const tree = buildTree(d.items);
  assert.ok(tree.children.some((c) => c.name === 'src'));
  assert.ok(folderReportCsv(d).includes('src/b.ts'));
  assert.equal(globTest('*.log')('logs/app.log'), true);
  assert.equal(globTest('build/**')('build/x/y.js'), true);
  assert.equal(globTest('src/*.ts')('src/deep/a.ts'), false);
});

/* ---------- binary ---------- */

test('binary ranges, offsets and hashes', async () => {
  const a = new Uint8Array(3_000_000);
  const b = a.slice();
  b[10] = 1;
  b[11] = 2;
  b[2_500_000] = 9;
  const d = await compareBinary(a, b, { gap: 0 });
  assert.equal(d.changed, 3);
  assert.equal(d.firstDiff, 10);
  assert.deepEqual(d.ranges.map((r) => [r.start, r.end]), [[10, 12], [2_500_000, 2_500_001]]);
  assert.notEqual(d.hashA, d.hashB);
  assert.equal(rangeAt(d.ranges, 11), 0);
  const grown = await compareBinary(a.subarray(0, 100), a.subarray(0, 120));
  assert.equal(grown.extra, 20);
  assert.equal(grown.identical, false);
  assert.equal((await compareBinary(a.subarray(0, 50), a.subarray(0, 50))).identical, true);
  assert.equal(parseOffset('0x1f'), 31);
  assert.equal(parseOffset('100'), 100);
  assert.equal(parseOffset('zz'), null);
  assert.ok(offsetReport(d, a, b, ['a.bin', 'b.bin']).includes('0000000a'));
});

/* ---------- three-way merge ---------- */

test('three-way merge: clean changes merge, overlapping ones conflict', () => {
  const base = 'a\nb\nc\nd\ne\n';
  const left = 'a\nB\nc\nd\ne\n';
  const right = 'a\nb\nc\nd\nE\n';
  const clean = merge3(base, left, right);
  assert.equal(clean.conflicts, 0);
  assert.equal(mergedText(clean, new Map()).text, 'a\nB\nc\nd\nE\n');
  const r = merge3(base, 'a\nX\nc\nd\ne\n', 'a\nY\nc\nd\ne\n');
  assert.equal(r.conflicts, 1);
  const open = mergedText(r, new Map(), { left: 'mine', right: 'theirs' });
  assert.equal(open.open, 1);
  assert.ok(hasMarkers(open.text));
  assert.ok(open.text.includes('<<<<<<< mine'));
  const [id] = conflictIds(r);
  assert.equal(mergedText(r, new Map([[id, { pick: 'right' }]])).text, 'a\nY\nc\nd\ne\n');
  assert.equal(mergedText(r, new Map([[id, { pick: 'left-right' }]])).text, 'a\nX\nY\nc\nd\ne\n');
  assert.equal(mergedText(r, new Map([[id, { pick: 'custom', text: 'Z' }]])).text, 'a\nZ\nc\nd\ne\n');
  const same = merge3(base, left, left);
  assert.equal(same.conflicts, 0, 'the same change on both sides is not a conflict');
  assert.equal(same.autoBoth, 1);
});

/* ---------- HTML ---------- */

test('HTML structure, attributes, SEO and accessibility changes', async () => {
  const a = '<html><head><title>Old</title><meta name="description" content="A"></head><body><main><h1 class="t big">Hi</h1><img src="a.png" alt="cat"><a href="/x">X</a></main></body></html>';
  const b = '<html><head><title>New</title><meta name="description" content="A"><link rel="canonical" href="https://e.com/"></head><body><main><h1 class="big t">Hello</h1><img src="b.png"><a href="/y">X</a><p>New</p></main></body></html>';
  const d = await compareHtml(a, b);
  const kinds = new Set(d.changes.map((c) => c.kind));
  assert.ok(d.seo.some((s) => s.name === 'title'));
  assert.ok(d.seo.some((s) => /canonical/.test(s.name)));
  assert.ok(kinds.has('text'));
  assert.ok(kinds.has('image'));
  assert.ok(kinds.has('link'));
  assert.ok(kinds.has('accessibility'), 'removed alt text is reported');
  assert.ok(kinds.has('element added'));
  assert.ok(!d.changes.some((c) => c.kind === 'class'), 'class order alone is not a change');
});

test('the preview sanitiser removes scripts, handlers and dangerous URLs', async () => {
  const evil = `<html><head><base href="https://evil/"><meta http-equiv="refresh" content="0;url=https://evil"><link rel="stylesheet" href="https://evil/x.css"><script>alert(1)</script></head>
  <body onload="alert(2)"><img src=x onerror="alert(3)"><a href="javascript:alert(4)">x</a><a href=" JaVa&#x09;script:alert(5)">y</a>
  <iframe src="https://evil"></iframe><object data="x"></object><svg><script>alert(6)</script><a xlink:href="javascript:alert(7)">z</a></svg>
  <div style="background:url(javascript:alert(8))">s</div><style>@import url(https://evil/a.css); body{color:red}</style>
  <form action="https://evil"><input formaction="javascript:alert(9)"></form><img src="data:text/html;base64,PHNjcmlwdD4=" ><img src="data:image/png;base64,iVBOR">
  <iframe srcdoc="<script>alert(10)</script>"></iframe><img src="https://remote/i.png"></body></html>`;
  const out = await sanitizeHtml(evil);
  assert.ok(!/<script/i.test(out));
  assert.ok(!/\son[a-z]+\s*=/i.test(out));
  assert.ok(!/javascript:/i.test(out.replace(/&#x09;/g, '')));
  assert.ok(!/<iframe|<object|<base|http-equiv="refresh"|srcdoc/i.test(out));
  assert.ok(!/@import/i.test(out));
  assert.ok(!/data:text\/html/i.test(out));
  assert.ok(out.includes('data:image/png'));
  assert.ok(!out.includes('https://remote/i.png'), 'remote images are off unless allowed');
  assert.ok(/Content-Security-Policy/.test(out));
  const remote = await sanitizeHtml('<img src="https://remote/i.png">', { remoteImages: true });
  assert.ok(remote.includes('https://remote/i.png'));
});

/* ---------- images ---------- */

const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number]): Img => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
};

test('pixel differences, regions, SSIM and shift', () => {
  const a = img(120, 80, (x, y) => [(x * 2) % 256, (y * 3) % 256, 100]);
  const b = img(120, 80, (x, y) => (x >= 10 && x < 20 && y >= 10 && y < 20 ? [255, 0, 0] : [(x * 2) % 256, (y * 3) % 256, 100]));
  const d = comparePixels(a, b, { ignoreAA: false });
  assert.equal(d.changed, 100);
  const regions = changedRegions(d, 2);
  assert.equal(regions.length, 1);
  assert.deepEqual([regions[0].x, regions[0].y, regions[0].w, regions[0].h], [10, 10, 10, 10]);
  const ignored = comparePixels(a, b, { ignoreAA: false, ignore: [{ x: 0, y: 0, w: 30, h: 30 }] });
  assert.equal(ignored.changed, 0);
  assert.equal(comparePixels(a, a).changed, 0);
  assert.ok(ssim(a, a) > 0.999);
  assert.ok(ssim(a, b) < 1);
  assert.equal(renderDiff(a, b, d, 'heatmap').length, 120 * 80 * 4);
  const pattern = (x: number, y: number): [number, number, number] => {
    const v = 128 + 60 * Math.sin(x / 9) * Math.cos(y / 7) + 50 * Math.sin((x + 2 * y) / 23);
    return [v, v, v];
  };
  const s1 = img(160, 120, pattern);
  const s2 = img(160, 120, (x, y) => pattern(x + 5, y + 3));
  const sh = findShift(s1, s2, 16);
  assert.deepEqual([sh.dx, sh.dy], [5, 3]);
});

test('image metadata: PNG size, JPEG EXIF orientation', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 0, 200, 8, 6, 0, 0, 0]);
  const m = imageMeta(png);
  assert.equal(m.format, 'PNG');
  assert.equal(m.width, 256);
  assert.equal(m.height, 200);
  // tiny JPEG: SOI, APP1 Exif with orientation 6, SOF0 10×20
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2, ...app1, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 10, 1, 1, 0x11, 0, 0xff, 0xd9]);
  const j = imageMeta(jpg);
  assert.equal(j.format, 'JPEG');
  assert.equal(j.width, 10);
  assert.equal(j.height, 20);
  assert.ok(/6|right|90/i.test(j.fields.Orientation ?? ''), j.fields.Orientation);
  assert.ok(metaChanges(m, j).length > 0);
  assert.doesNotThrow(() => imageMeta(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2])), 'truncated files do not throw');
});

/* ---------- detection and batch ---------- */

test('file type detection picks a mode', () => {
  assert.equal(detectFile('a.pdf', strToU8('%PDF-1.7 ...')).mode, 'pdf');
  assert.equal(detectFile('x.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])).mode, 'image');
  assert.equal(detectFile('book.xlsx', zipSync({ 'xl/workbook.xml': strToU8('<x/>') })).mode, 'table');
  assert.equal(detectFile('doc.docx', zipSync({ 'word/document.xml': strToU8('<x/>') })).mode, 'docx');
  assert.equal(detectFile('a.zip', zipSync({ 'a.txt': strToU8('a') })).mode, 'folder');
  assert.equal(detectFile('a.bin', new Uint8Array([0, 1, 2, 3, 0, 0])).mode, 'binary');
  assert.equal(detectText('{"a": 1}').mode, 'json');
  assert.equal(detectText('<?xml version="1.0"?><a/>').mode, 'xml');
  assert.equal(detectText('<!doctype html><p>x').mode, 'html');
  assert.equal(detectText('name: x\nitems:\n  - a\n  - b\n').mode, 'yaml');
  assert.equal(detectText('id,name\n1,a\n2,b\n').mode, 'table');
  assert.equal(detectText(LOG_A).mode, 'log');
  assert.equal(detectText('def f(x):\n    return x\n', 'f.py').lang, 'python');
  assert.equal(detectText('Dear team,\nThanks for the update.').mode, 'text');
  assert.equal(looksText(strToU8('héllo')), true);
  assert.equal(detectPair(detectText('{"a":1}'), detectText('plain words here')), 'text');
});

test('batch pairing by path, name and similar name', async () => {
  const f = (path: string) => ({ name: path.split('/').pop()!, path, size: 1 });
  const pairs = pairFiles([f('a/x.json'), f('report_v1.docx'), f('only-left.txt'), f('data 2024-01-01.csv')], [f('a/x.json'), f('report_v2.docx'), f('data 2024-02-01.csv'), f('only-right.md'), f('more.md')]);
  const by = (n: string) => pairs.find((p) => p.a?.path === n || p.b?.path === n)!;
  assert.equal(by('a/x.json').by, 'path');
  assert.equal(by('report_v1.docx').b?.path, 'report_v2.docx');
  assert.equal(by('data 2024-01-01.csv').b?.path, 'data 2024-02-01.csv');
  assert.equal(by('only-left.txt').b, undefined);
  assert.equal(stem('Contract (2) final.docx'), 'contract');
  const odd = pairFiles([f('README.md')], [f('src/b.ts')]);
  assert.equal(odd.length, 2, 'files of different types are not paired');
  const seen: string[] = [];
  const ctl = new AbortController();
  await runBatch(pairs, 2, async () => ({ status: 'same', detail: 'Same' }), (i, r) => seen.push(r.status), ctl.signal);
  assert.ok(seen.includes('only-left'));
  assert.ok(seen.includes('same'));
});
