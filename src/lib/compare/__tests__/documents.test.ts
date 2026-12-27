/* Word-style documents (through the Word to PDF reader), PDF text and page matching, summaries and reports. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseMarkdown } from '@/tools/word-to-pdf/engine/read';
import { compareDocs, docBlocks, docText, matchPages, pdfText, comparePdfPage, metaRows, type PdfPage } from '../document';
import { compareText } from '../text';
import { compareStructured } from '../structure';
import { summarizeText, summarizeStruct, summarizeDocs, summarizePdf, summaryMarkdown, summarizeFolders, SENSITIVE } from '../summary';
import { reportHtml, reportMarkdown, reportCsv, reportJson, reportText, reportZip, esc, safeName, type Report } from '../report';

const doc = (md: string) => docBlocks(parseMarkdown(md));

test('document blocks: headings, lists, tables and formatting', () => {
  const d = doc('# Title\n\nPlain **bold** text.\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
  const kinds = d.blocks.map((b) => b.kind);
  assert.deepEqual(kinds, ['heading', 'paragraph', 'list', 'list', 'table']);
  assert.equal(d.blocks[0].level, 1);
  assert.ok(d.blocks[1].format.includes('bold'));
  assert.deepEqual(d.blocks[4].cells, [['A', 'B'], ['1', '2']]);
  assert.ok(docText(d).startsWith('# Title'));
});

test('document comparison: reworded, added, removed, moved, formatting and table cells', () => {
  const a = doc('# Terms\n\nThe fee is 100 dollars per month for every account.\n\nThis paragraph will move to the end of the document soon.\n\nPayment is due on the first day.\n\nRemoved clause here.\n\n| Item | Cost |\n|---|---|\n| A | 5 |\n');
  const b = doc('# Terms\n\nThe fee is 120 dollars per month for every account.\n\nPayment is due on the **first** day.\n\nA brand new clause.\n\n| Item | Cost |\n|---|---|\n| A | 6 |\n\nThis paragraph will move to the end of the document soon.\n');
  const d = compareDocs(a, b);
  assert.equal(d.counts.changed >= 1, true);
  assert.equal(d.counts.moved, 1);
  assert.equal(d.counts.formatting, 1, 'bold on the same text is a formatting change');
  const table = d.changes.find((c) => c.cells?.length);
  assert.deepEqual(table?.cells, [[1, 1, '5', '6']]);
  assert.ok(d.changes.some((c) => c.type === 'removed' && c.a?.text === 'Removed clause here.'));
  assert.ok(d.changes.some((c) => c.type === 'added' && c.b?.text === 'A brand new clause.'));
  const s = summarizeDocs(d);
  assert.ok(s.points.some((p) => p.heuristic && /Numbers/.test(p.text)));
  assert.equal(compareDocs(a, a).equal, true);
});

const makePdf = async (pages: string[][], title = '') => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  if (title) pdf.setTitle(title);
  for (const lines of pages) {
    const p = pdf.addPage([400, 400]);
    lines.forEach((l, i) => p.drawText(l, { x: 40, y: 350 - i * 20, size: 12, font }));
  }
  return pdf.save();
};

test('PDF text lines, page matching with inserted and moved pages', async () => {
  const A = await makePdf([['Introduction to the plan', 'Goals for this year'], ['Budget is 500 dollars', 'Spending by month'], ['Appendix with references', 'Sources and notes']], 'Plan');
  const B = await makePdf([['Introduction to the plan', 'Goals for this year'], ['A brand new page about hiring', 'Two roles open'], ['Appendix with references', 'Sources and notes'], ['Budget is 650 dollars', 'Spending by month']], 'Plan v2');
  const ta = await pdfText(pdfjs, A);
  const tb = await pdfText(pdfjs, B);
  assert.equal(ta.pages.length, 3);
  assert.deepEqual(ta.pages[0].lines.map((l) => l.text), ['Introduction to the plan', 'Goals for this year']);
  assert.equal(ta.meta.Title, 'Plan');
  assert.ok(metaRows(ta.meta, tb.meta).some((m) => m.name === 'Title' && !m.same));
  const m = matchPages(ta.pages, tb.pages);
  const st = (a?: number, b?: number) => m.find((x) => (a === undefined || x.a === a) && (b === undefined || x.b === b))?.status;
  assert.equal(st(1, 1), 'same');
  assert.equal(st(3, 3), 'same');
  assert.equal(st(undefined, 2), 'added');
  assert.equal(st(2, 4), 'moved');
  const pd = comparePdfPage(ta.pages[1], tb.pages[3], m.find((x) => x.a === 2)!);
  assert.equal(pd.boxesA.length, 1);
  assert.equal(pd.boxesA[0].text, 'Budget is 500 dollars');
  assert.ok(summarizePdf(m, null).headline.includes('differ'));
  await assert.rejects(pdfText(pdfjs, new Uint8Array([1, 2, 3])), /could not be read/);
});

test('scanned pages (no text) match by position', () => {
  const blank = (n: number): PdfPage => ({ n, width: 1, height: 1, lines: [], text: '', hasText: false });
  const m = matchPages([blank(1), blank(2)], [blank(1), blank(2)]);
  assert.equal(m.length, 2);
  assert.ok(m.every((x) => x.a === x.b));
});

test('summaries are deterministic and flag sensitive changes as pattern checks', async () => {
  const r = compareText('host=db1\npassword=old\nport=5432', 'host=db1\npassword=new\nport=5433');
  const s1 = summarizeText(r);
  assert.deepEqual(s1, summarizeText(r));
  assert.ok(s1.points.some((p) => p.importance === 'high' && p.heuristic));
  const j = await compareStructured('{"auth":{"token":"a"},"version":"1.0","port":80,"old":1,"n":1}', '{"auth":{"token":"b"},"version":"1.1","port":8080,"n":"1"}', 'json');
  const s2 = summarizeStruct(j);
  const text = summaryMarkdown(s2);
  assert.ok(/Removed: old/.test(text));
  assert.ok(/Type changed at n/.test(text));
  assert.ok(/Security-related settings changed: auth.token/.test(text));
  assert.ok(/pattern check/.test(text));
  assert.equal(SENSITIVE.test('api_key'), true);
  assert.equal(SENSITIVE.test('description'), false);
  const f = summarizeFolders({ items: [{ path: '.env', status: 'changed' }, { path: 'a', status: 'same' }], counts: { same: 1, changed: 1, added: 0, removed: 0, renamed: 0 }, skippedA: 0, skippedB: 0, bytesHashed: 0 });
  assert.ok(f.points.some((p) => p.heuristic && p.importance === 'high'));
});

const REPORT: Report = {
  title: 'Contract <v2> "review"',
  mode: 'Text comparison',
  nameA: '<img src=x onerror=alert(1)>.txt',
  nameB: 'b.txt',
  when: '2026-01-02T03:04:05.000Z',
  summary: { headline: '2 lines changed <script>', points: [{ text: 'Password changed', importance: 'high', heuristic: true }] },
  settings: ['Ignore whitespace'],
  sections: [
    { kind: 'table', title: 'Changes', head: ['Path', 'Old', 'New'], rows: [['a', '=HYPERLINK("http://evil")', '+1'], ['b', '@SUM(A1)', 'plain']] },
    { kind: 'diff', title: 'Lines', nameA: 'a', nameB: 'b', lines: [{ type: 'same', a: 'x', b: 'x', na: 1, nb: 1 }, { type: 'change', a: '<b>old</b>', b: 'new', na: 2, nb: 2 }] },
    { kind: 'pairs', title: 'Info', pairs: [['Size', '10']] },
  ],
};

test('HTML reports escape everything and cannot run scripts', () => {
  const h = reportHtml(REPORT);
  assert.ok(!/<script/i.test(h));
  assert.ok(!/<img/i.test(h));
  assert.ok(!/<b>old/.test(h));
  assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(h.includes("default-src 'none'"));
  assert.equal(esc(`<"'&>\``), '&lt;&quot;&#39;&amp;&gt;&#96;');
});

test('CSV reports guard against formula injection; other formats carry the same content', () => {
  const c = reportCsv(REPORT);
  assert.ok(c.includes(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(c.includes("'+1"));
  assert.ok(c.includes("'@SUM(A1)"));
  assert.ok(!/(^|,)=/m.test(c));
  const md = reportMarkdown(REPORT);
  assert.ok(md.includes('```diff'));
  assert.ok(md.includes('-<b>old</b>'));
  assert.equal(JSON.parse(reportJson(REPORT)).nameB, 'b.txt');
  assert.ok(reportText(REPORT).includes('+ new'));
  const zip = unzipSync(reportZip(REPORT, { 'changes.patch': '--- a\n+++ b\n', '../../evil': 'x' }));
  const names = Object.keys(zip);
  assert.ok(names.some((n) => n.endsWith('.html')));
  assert.ok(names.includes('changes.patch'));
  assert.ok(names.every((n) => !n.includes('/') && !n.startsWith('.')), names.join());
  assert.ok(strFromU8(zip['changes.patch']).startsWith('---'));
  assert.equal(safeName('a/b:c'), 'a-b-c');
});
