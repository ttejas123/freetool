/*
 * The comparison jobs the Diff Checker runs, by name. They take and return plain data (strings,
 * numbers, arrays, typed arrays, Maps), so the same table runs in the worker or, when workers are
 * not available, on the page.
 */
import { compareText, unifiedPatch, applyTextPatch, type TextOptions } from './text';
import { codeChanges } from './code';
import { compareStructured, jsonPatch, mergePatch, changesToCsv, changesToJson, type StructFormat, type StructOptions } from './structure';
import { readCsv, readSpreadsheet, compareTables, matchSheets, flatChanges, tableChangesCsv, tableChangesJson, tableReportXlsx, type TableOptions, type Workbook, type TableDiff } from './table';
import { parseLog, compareLogs, filterEvents, type LogOptions } from './logs';
import { compareHtml, sanitizeHtml } from './html';
import { compareBinary } from './binary';
import { merge3 } from './merge';
import { compareDocs, docBlocks, docText, pdfText, matchPages, comparePdfPage, type DocInfo } from './document';
import { comparePixels, renderDiff, changedRegions, ssim, findShift, type Img, type PixelOptions, type DiffView } from './image';
import { CompareError } from './rules';
import { preview, type Value } from '@/lib/devdata/value';
import { stringify } from '@/lib/devdata/json/stringify';

/** A file or pasted text. */
export interface Src {
  name: string;
  text?: string;
  bytes?: Uint8Array;
}

const show = (v: Value | undefined) => (v === undefined ? undefined : typeof v === 'string' ? JSON.stringify(v) : preview(v, 400));

const loadPdfjs = async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  // pdf.js runs its parser in this thread (already a worker, or the page as a fallback)
  const g = globalThis as { pdfjsWorker?: unknown };
  if (!g.pdfjsWorker) g.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  return pdfjs as unknown as typeof import('pdfjs-dist/legacy/build/pdf.mjs');
};

const readBook = async (s: Src, delimiter = ''): Promise<Workbook> => {
  if (s.text !== undefined) return readCsv(s.text, s.name, delimiter);
  if (!s.bytes) throw new CompareError(`${s.name} is empty.`);
  if (/\.(?:csv|tsv|tab|txt)$/i.test(s.name)) {
    const { decodeText } = await import('@/lib/data/encoding');
    return readCsv(decodeText(s.bytes).text, s.name, delimiter);
  }
  return readSpreadsheet(s.bytes, s.name);
};

const readDoc = async (s: Src): Promise<DocInfo & { pdf?: boolean }> => {
  if (s.bytes && s.bytes.length > 4 && String.fromCharCode(...s.bytes.subarray(0, 5)) === '%PDF-') {
    // a PDF beside a Word file: compare its text as paragraphs
    const t = await pdfText(await loadPdfjs(), s.bytes);
    const blocks = t.pages.flatMap((p) => p.text.split(/\n{2,}|\n(?=[A-Z0-9•\-–])/).map((x) => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)).map((text) => ({ kind: 'paragraph' as const, part: 'body' as const, text, format: '', links: [], images: [] }));
    return { blocks, meta: t.meta, warnings: ['Text taken from a PDF: formatting, headings and tables are not compared.'], format: 'pdf', pdf: true };
  }
  const { readDocument, parseMarkdown, parseText } = await import('@/tools/word-to-pdf/engine/read');
  if (s.text !== undefined) return docBlocks(/\.(?:md|markdown)$/i.test(s.name) ? parseMarkdown(s.text) : parseText(s.text));
  if (!s.bytes) throw new CompareError(`${s.name} is empty.`);
  try {
    return docBlocks(readDocument(s.bytes, s.name));
  } catch (e) {
    throw new CompareError(`${s.name} could not be read as a document. ${(e as Error).message}`);
  }
};

export const OPS = {
  text: (a: string, b: string, o: TextOptions = {}) => compareText(a, b, o),

  patch: (a: string, b: string, o: { nameA?: string; nameB?: string; context?: number; git?: boolean } = {}) => unifiedPatch(a, b, o),

  applyPatch: (source: string, patch: string, o: { reverse?: boolean; fuzz?: number } = {}) => applyTextPatch(source, patch, o),

  code: async (a: string, b: string, o: TextOptions & { lang: string }) => {
    const text = compareText(a, b, o);
    let changes = null;
    if (!text.stats.exact) {
      try {
        changes = await codeChanges(a, b, o.lang);
      } catch {
        changes = null;
      }
    }
    return { text, changes };
  },

  struct: async (a: string, b: string, format: StructFormat, o: StructOptions = {}) => {
    const r = await compareStructured(a, b, format, o);
    const canon = (v: Value) => stringify(v, { indent: 2, sortKeys: o.keyOrder ? false : 'natural' });
    let jp = '';
    let mp = '';
    let limits: string[] = [];
    if (!r.equal) {
      jp = JSON.stringify(jsonPatch(r).map((op) => ('value' in op ? { ...op, value: JSON.parse(stringify(op.value)) } : op)), null, 2);
      const m = mergePatch(r);
      mp = stringify(m.patch, { indent: 2 });
      limits = m.limits;
    }
    return {
      format: r.format,
      equal: r.equal,
      counts: r.counts,
      truncated: r.truncated,
      keyOrder: r.keyOrder,
      warnings: [...r.left.warnings.map((w) => `First: ${w}`), ...r.right.warnings.map((w) => `Second: ${w}`)],
      docs: [r.left.docs ?? 1, r.right.docs ?? 1] as [number, number],
      changes: r.changes.map((c) => ({ kind: c.kind, path: c.path || '(root)', pointer: c.toPointer ?? c.pointer, from: show(c.from), to: show(c.to), lineA: c.lineA, lineB: c.lineB, types: c.types })),
      canonA: canon(r.left.value),
      canonB: canon(r.right.value),
      csv: changesToCsv(r.changes),
      json: changesToJson(r),
      jsonPatch: jp,
      mergePatch: mp,
      mergeLimits: limits,
      summaryInput: { format: r.format, equal: r.equal, counts: r.counts, truncated: r.truncated, keyOrder: r.keyOrder, changes: r.changes.map((c) => ({ kind: c.kind, path: c.path, types: c.types, pointer: c.pointer })) },
    };
  },

  tables: async (a: Src, b: Src, o: Partial<TableOptions> & { delimiter?: string; pairs?: [string, string][] } = {}) => {
    const [wa, wb] = await Promise.all([readBook(a, o.delimiter), readBook(b, o.delimiter)]);
    const matches = matchSheets(wa, wb);
    const pairs = o.pairs?.length ? o.pairs : matches.filter((m) => m.a !== undefined && m.b !== undefined).map((m) => [wa.sheets[m.a!].name, wb.sheets[m.b!].name] as [string, string]);
    const diffs: { a: string; b: string; diff: TableDiff }[] = [];
    for (const [na, nb] of pairs) {
      const sa = wa.sheets.find((s) => s.name === na);
      const sb = wb.sheets.find((s) => s.name === nb);
      if (sa && sb) diffs.push({ a: na, b: nb, diff: compareTables(sa, sb, o) });
    }
    const flat = diffs.flatMap((d) => flatChanges(d.diff, d.a === d.b ? d.a : `${d.a} → ${d.b}`, o.header ?? true));
    return {
      sheetsA: wa.sheets.map((s) => ({ name: s.name, rows: s.rows.length })),
      sheetsB: wb.sheets.map((s) => ({ name: s.name, rows: s.rows.length })),
      matches,
      diffs,
      csv: tableChangesCsv(flat),
      json: tableChangesJson(flat, diffs.map((d) => d.diff.stats)),
      changes: flat.length,
    };
  },

  tableXlsx: async (a: Src, b: Src, o: Partial<TableOptions> & { delimiter?: string; pairs?: [string, string][] } = {}, title = 'Comparison') => {
    const r = await OPS.tables(a, b, o);
    return tableReportXlsx(r.diffs.map((d) => ({ sheet: d.a === d.b ? d.a : `${d.a} vs ${d.b}`, diff: d.diff, header: o.header ?? true })), title);
  },

  logs: (a: string, b: string, o: LogOptions = {}) => {
    const ea = filterEvents(parseLog(a, o), o);
    const eb = filterEvents(parseLog(b, o), o);
    return compareLogs(ea, eb);
  },

  html: async (a: string, b: string, o: { remoteImages?: boolean } = {}) => {
    const [diff, previewA, previewB] = await Promise.all([compareHtml(a, b), sanitizeHtml(a, o), sanitizeHtml(b, o)]);
    return { diff, previewA, previewB };
  },

  binary: (a: Uint8Array, b: Uint8Array) => compareBinary(a, b, { maxRanges: 100_000 }),

  merge: (base: string, left: string, right: string) => merge3(base, left, right),

  docs: async (a: Src, b: Src) => {
    const [da, db] = await Promise.all([readDoc(a), readDoc(b)]);
    return { a: da, b: db, diff: compareDocs(da, db), textA: docText(da), textB: docText(db) };
  },

  pdf: async (a: Uint8Array, b: Uint8Array, o: { maxPages?: number } = {}) => {
    const pdfjs = await loadPdfjs();
    const ta = await pdfText(pdfjs, a, o);
    const tb = await pdfText(pdfjs, b, o);
    const matches = matchPages(ta.pages, tb.pages);
    const pages = matches.map((m) => comparePdfPage(ta.pages.find((p) => p.n === m.a), tb.pages.find((p) => p.n === m.b), m));
    const textA = ta.pages.map((p) => p.text).join('\n\n');
    const textB = tb.pages.map((p) => p.text).join('\n\n');
    return { a: ta, b: tb, matches, pages, text: compareText(textA, textB, { moveMin: 3 }), textA, textB };
  },

  pixels: (a: Img, b: Img, o: Partial<PixelOptions> = {}, view: DiffView = 'highlight') => {
    const d = comparePixels(a, b, o);
    const image = renderDiff(a, b, d, view);
    return { width: d.width, height: d.height, changed: d.changed, antialiased: d.antialiased, ignoredPixels: d.ignoredPixels, percent: d.percent, maxDelta: d.maxDelta, regions: changedRegions(d), ssim: ssim(a, b), image };
  },

  shift: (a: Img, b: Img, range = 64) => findShift(a, b, range),
};

export type OpName = keyof typeof OPS;
export type OpArgs<K extends OpName> = Parameters<(typeof OPS)[K]>;
export type OpResult<K extends OpName> = Awaited<ReturnType<(typeof OPS)[K]>>;
