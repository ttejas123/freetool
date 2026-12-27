/*
 * Document comparison.
 *
 * Word (and ODT, RTF, HTML, Markdown) files are read with the Word to PDF tool's own reader into
 * blocks: headings, paragraphs, list items, tables, images, in the body, headers, footers and
 * notes. Blocks are aligned in order, changed blocks are paired by similarity, moved paragraphs are
 * found by identical text, and for unchanged text the formatting (bold, italic, underline, font,
 * size, colour, style) is compared. This reads what the file says; it is not Word's rendering.
 *
 * PDF text is read with pdf.js (passed in, so the same code runs in a worker, the page and Node),
 * grouped into lines by position, and pages are matched by content similarity so added, removed
 * and reordered pages are found. Reading order in PDFs is a best guess from positions.
 */
import { diffLines } from './anchored';
import { compareText, lineSimilarity, type TextResult } from './text';
import { CompareError } from './rules';
import type { Block, Doc, Inline, RunProps } from '@/tools/word-to-pdf/engine/model';

/* ---------------- Word and other documents ---------------- */

export type BlockKind = 'heading' | 'paragraph' | 'list' | 'table' | 'image' | 'break';
export type Part = 'body' | 'header' | 'footer' | 'footnote' | 'endnote';

export interface DocBlock {
  kind: BlockKind;
  part: Part;
  text: string;
  /** Heading level 1–9 or list level 1–9. */
  level?: number;
  style?: string;
  /** Formatting summary of the text, e.g. "bold 0–5; size 14". */
  format: string;
  links: string[];
  /** Image fingerprints in this block. */
  images: string[];
  /** Table cells (text), for tables. */
  cells?: string[][];
}

const fnv = (b: Uint8Array) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0') + ':' + b.length;
};

const runFormat = (p: RunProps) => [p.bold && 'bold', p.italic && 'italic', p.underline && 'underline', p.strike && 'strike', p.va, p.caps && 'caps', p.highlight && `highlight ${p.highlight}`, p.color && p.color !== '#000000' && `colour ${p.color}`, `${p.font} ${p.size}pt`].filter(Boolean).join(', ');

/** Text, links, images and a formatting summary of runs. */
const inlineInfo = (runs: Inline[], doc: Doc) => {
  let text = '';
  const links: string[] = [];
  const images: string[] = [];
  const spans: { from: number; to: number; f: string }[] = [];
  for (const r of runs) {
    const start = text.length;
    if (r.t === 'text') text += r.text;
    else if (r.t === 'tab') text += '\t';
    else if (r.t === 'br') text += r.kind === 'line' ? '\n' : '';
    else if (r.t === 'field') text += r.fallback;
    else if (r.t === 'note') text += `[${r.label}]`;
    else if (r.t === 'img') {
      const im = doc.images[r.id];
      images.push(im ? fnv(im.bytes) : r.id);
    }
    if ('link' in r && r.link) {
      const target = 'url' in r.link ? r.link.url : `#${r.link.anchor}`;
      if (!links.includes(target)) links.push(target);
    }
    if ((r.t === 'text' || r.t === 'tab' || r.t === 'field') && text.length > start) {
      const f = runFormat(r.p);
      const last = spans[spans.length - 1];
      if (last && last.f === f && last.to === start) last.to = text.length;
      else spans.push({ from: start, to: text.length, f });
    }
  }
  // the most common format is the paragraph's base; others are listed with their text
  const weight = new Map<string, number>();
  for (const s of spans) weight.set(s.f, (weight.get(s.f) ?? 0) + s.to - s.from);
  const base = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const extra = spans.filter((s) => s.f !== base && text.slice(s.from, s.to).trim()).map((s) => `"${text.slice(s.from, s.to).trim().slice(0, 40)}": ${s.f}`);
  return { text, links, images, format: [base, ...extra].filter(Boolean).join('; ') };
};

const flatten = (blocks: Block[], part: Part, doc: Doc, out: DocBlock[], depth = 0) => {
  if (depth > 20) return;
  for (const b of blocks) {
    if (b.t === 'p') {
      const info = inlineInfo(b.runs, doc);
      const heading = b.pp.level !== undefined && b.pp.level < 9;
      const kind: BlockKind = heading ? 'heading' : b.pp.list ? 'list' : !info.text.trim() && info.images.length ? 'image' : 'paragraph';
      if (!info.text.trim() && !info.images.length) continue;
      out.push({ kind, part, text: info.text.trim(), level: heading ? b.pp.level! + 1 : b.pp.list ? b.pp.list.level + 1 : undefined, style: b.pp.style, format: `${b.pp.style ? `style ${b.pp.style}; ` : ''}${b.pp.align !== 'left' ? `align ${b.pp.align}; ` : ''}${info.format}`, links: info.links, images: info.images });
    } else if (b.t === 'table') {
      const cells = b.rows.map((r) =>
        r.cells
          .filter((c) => c.vmerge !== 'continue')
          .map((c) => {
            const inner: DocBlock[] = [];
            flatten(c.blocks, part, doc, inner, depth + 1);
            return inner.map((x) => x.text).join('\n');
          }),
      );
      const inner: DocBlock[] = [];
      for (const r of b.rows) for (const c of r.cells) flatten(c.blocks, part, doc, inner, depth + 1);
      out.push({ kind: 'table', part, text: cells.map((r) => r.join(' | ')).join('\n'), format: '', links: [...new Set(inner.flatMap((x) => x.links))], images: inner.flatMap((x) => x.images), cells });
    } else if (b.t === 'frame') flatten(b.blocks, part, doc, out, depth + 1);
  }
};

export interface DocInfo {
  blocks: DocBlock[];
  meta: Record<string, string>;
  warnings: string[];
  format: string;
}

/** Blocks of a document read by the Word to PDF engine. Headers and footers are listed once each. */
export const docBlocks = (doc: Doc): DocInfo => {
  const blocks: DocBlock[] = [];
  const seenHF = new Set<string>();
  for (const s of doc.sections) {
    for (const [part, set] of [['header', s.headers], ['footer', s.footers]] as const)
      for (const which of ['default', 'first', 'even'] as const) {
        const list = set[which];
        if (!list?.length) continue;
        const tmp: DocBlock[] = [];
        flatten(list, part, doc, tmp);
        const key = `${part}:${tmp.map((t) => t.text).join('\n')}`;
        if (seenHF.has(key)) continue;
        seenHF.add(key);
        blocks.push(...tmp);
      }
  }
  for (const s of doc.sections) flatten(s.blocks, 'body', doc, blocks);
  for (const [id, list] of Object.entries(doc.footnotes)) if (+id > 0) flatten(list, 'footnote', doc, blocks);
  for (const [id, list] of Object.entries(doc.endnotes)) if (+id > 0) flatten(list, 'endnote', doc, blocks);
  // body first in reading order, headers and footers after it, then notes
  const order: Record<Part, number> = { body: 0, header: 1, footer: 2, footnote: 3, endnote: 4 };
  blocks.sort((a, b) => order[a.part] - order[b.part]);
  return { blocks, meta: { Title: doc.meta.title, Author: doc.meta.author, Subject: doc.meta.subject, Keywords: doc.meta.keywords }, warnings: doc.warnings, format: doc.format };
};

export type BlockChangeType = 'same' | 'added' | 'removed' | 'changed' | 'moved' | 'formatting';

export interface BlockChange {
  type: BlockChangeType;
  a?: DocBlock;
  b?: DocBlock;
  /** For changed blocks: what else changed (links, images, kind, level, formatting). */
  notes: string[];
  /** Same id on both halves of a moved block. */
  move?: number;
  /** Cell changes for tables: [row, col, from, to]. */
  cells?: [number, number, string, string][];
}

export interface DocDiff {
  changes: BlockChange[];
  counts: Record<BlockChangeType, number>;
  meta: { name: string; a: string; b: string }[];
  equal: boolean;
}

const blockKey = (b: DocBlock) => `${b.part}|${b.kind}|${b.text.replace(/\s+/g, ' ')}`;
const listDiff = (x: string[], y: string[], what: string) => {
  const notes: string[] = [];
  const add = y.filter((v) => !x.includes(v));
  const rem = x.filter((v) => !y.includes(v));
  if (add.length) notes.push(`${what} added: ${add.join(', ')}`);
  if (rem.length) notes.push(`${what} removed: ${rem.join(', ')}`);
  return notes;
};

const blockNotes = (a: DocBlock, b: DocBlock): string[] => {
  const n: string[] = [];
  if (a.kind !== b.kind) n.push(`${a.kind} → ${b.kind}`);
  if ((a.level ?? 0) !== (b.level ?? 0)) n.push(`level ${a.level ?? '–'} → ${b.level ?? '–'}`);
  if (a.format !== b.format) n.push(`formatting: ${a.format || 'plain'} → ${b.format || 'plain'}`);
  n.push(...listDiff(a.links, b.links, 'link'));
  if (a.images.join() !== b.images.join()) n.push(a.images.length === b.images.length ? 'image changed' : `images ${a.images.length} → ${b.images.length}`);
  return n;
};

const tableCells = (a: string[][], b: string[][]): [number, number, string, string][] => {
  const out: [number, number, string, string][] = [];
  const rows = Math.max(a.length, b.length);
  for (let r = 0; r < rows; r++) {
    const cols = Math.max(a[r]?.length ?? 0, b[r]?.length ?? 0);
    for (let c = 0; c < cols; c++) {
      const x = a[r]?.[c] ?? '';
      const y = b[r]?.[c] ?? '';
      if (x !== y) out.push([r, c, x, y]);
    }
  }
  return out;
};

export const compareDocs = (A: DocInfo, B: DocInfo): DocDiff => {
  const ka = A.blocks.map(blockKey);
  const kb = B.blocks.map(blockKey);
  const parts = diffLines(ka, kb, { timeout: 8000 }) ?? [{ value: ka, removed: true, added: false, count: ka.length }, { value: kb, added: true, removed: false, count: kb.length }];
  const changes: BlockChange[] = [];
  let ia = 0;
  let ib = 0;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const n = part.count ?? part.value.length;
    if (!part.added && !part.removed) {
      for (let k = 0; k < n; k++) {
        const a = A.blocks[ia++];
        const b = B.blocks[ib++];
        const notes = blockNotes(a, b);
        changes.push({ type: notes.length ? 'formatting' : 'same', a, b, notes });
      }
      continue;
    }
    const next = parts[p + 1];
    const rem = part.removed ? A.blocks.slice(ia, ia + n) : [];
    const add = part.added ? B.blocks.slice(ib, ib + n) : next?.added && part.removed ? B.blocks.slice(ib, ib + (next.count ?? next.value.length)) : [];
    if (part.removed) ia += rem.length;
    if (part.added || (part.removed && next?.added)) ib += add.length;
    if (part.removed && next?.added) p++;
    // pair removed and added blocks of the same part by similarity, in order
    let j = 0;
    for (const r of rem) {
      let best = -1;
      let score = 0.4;
      for (let k = j; k < add.length && k < j + 30; k++) {
        if (add[k].part !== r.part) continue;
        const s = r.kind === 'table' && add[k].kind === 'table' ? 0.9 : lineSimilarity(r.text, add[k].text);
        if (s > score) {
          score = s;
          best = k;
        }
      }
      if (best < 0) {
        changes.push({ type: 'removed', a: r, notes: [] });
        continue;
      }
      while (j < best) changes.push({ type: 'added', b: add[j++], notes: [] });
      const b = add[j++];
      changes.push({ type: 'changed', a: r, b, notes: blockNotes(r, b).filter((x) => !x.startsWith('formatting')), ...(r.cells && b.cells && { cells: tableCells(r.cells, b.cells) }) });
    }
    while (j < add.length) changes.push({ type: 'added', b: add[j++], notes: [] });
  }
  // moved: a removed block whose exact text was added elsewhere
  let id = 0;
  const added = new Map<string, BlockChange[]>();
  for (const c of changes) if (c.type === 'added' && c.b && c.b.text.length > 20) added.set(blockKey(c.b), [...(added.get(blockKey(c.b)) ?? []), c]);
  for (const c of changes) {
    if (c.type !== 'removed' || !c.a) continue;
    const list = added.get(blockKey(c.a));
    if (!list?.length) continue;
    const to = list.shift()!;
    id++;
    c.type = 'moved';
    c.move = id;
    to.type = 'moved';
    to.move = id;
  }
  const counts: Record<BlockChangeType, number> = { same: 0, added: 0, removed: 0, changed: 0, moved: 0, formatting: 0 };
  for (const c of changes) counts[c.type]++;
  counts.moved = Math.round(counts.moved / 2);
  const meta = Object.keys({ ...A.meta, ...B.meta })
    .map((name) => ({ name, a: A.meta[name] ?? '', b: B.meta[name] ?? '' }))
    .filter((m) => m.a || m.b);
  return { changes, counts, meta, equal: !counts.added && !counts.removed && !counts.changed && !counts.moved && !counts.formatting && meta.every((m) => m.a === m.b) };
};

/** Plain text of a document (body, then headers, footers and notes), for the text view and Word vs PDF. */
export const docText = (d: DocInfo) => d.blocks.map((b) => (b.kind === 'heading' ? `${'#'.repeat(b.level ?? 1)} ${b.text}` : b.kind === 'list' ? `${'  '.repeat((b.level ?? 1) - 1)}- ${b.text}` : b.part !== 'body' ? `[${b.part}] ${b.text}` : b.text)).join('\n\n');

/* ---------------- PDF ---------------- */

export interface PdfLine {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfPage {
  n: number;
  width: number;
  height: number;
  lines: PdfLine[];
  text: string;
  hasText: boolean;
}

export interface PdfText {
  pages: PdfPage[];
  meta: Record<string, string>;
  numPages: number;
  /** Pages beyond the limit were not read. */
  limited: boolean;
}

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

/** Opens a PDF with pdf.js, with eval off and no font loading; a readable error for passwords and damage. */
export const openPdf = async (pdfjs: PdfJs, bytes: Uint8Array) => {
  try {
    return await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 }).promise;
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/password/i.test(msg)) throw new CompareError('This PDF is protected with a password. Open it with the password and save an unlocked copy first.');
    throw new CompareError('This PDF could not be read. It may be damaged or not a PDF.');
  }
};

const pdfDate = (s: string) => {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s);
  return m ? `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}${m[4] ? ` ${m[4]}:${m[5] ?? '00'}:${m[6] ?? '00'}` : ''}` : s;
};

/** Lines of text on each page (items on the same baseline joined left to right), and the document's metadata. */
export const pdfText = async (pdfjs: PdfJs, bytes: Uint8Array, o: { maxPages?: number; pages?: [number, number] } = {}): Promise<PdfText> => {
  const doc = await openPdf(pdfjs, bytes);
  try {
    const first = Math.max(1, o.pages?.[0] ?? 1);
    const last = Math.min(doc.numPages, o.pages?.[1] ?? doc.numPages, first + (o.maxPages ?? 500) - 1);
    const pages: PdfPage[] = [];
    for (let i = first; i <= last; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      type It = { str: string; x: number; y: number; w: number; h: number };
      const items: It[] = [];
      for (const it of tc.items) {
        if (!('str' in it) || !it.str) continue;
        const t = it.transform as number[];
        const h = it.height || Math.hypot(t[2], t[3]) || 10;
        items.push({ str: it.str, x: t[4], y: vp.height - t[5] - h, w: it.width, h });
      }
      items.sort((a, b) => a.y - b.y || a.x - b.x);
      const lines: PdfLine[] = [];
      for (const it of items) {
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.y - it.y) < Math.max(2, Math.min(last.h, it.h) * 0.5)) {
          const gap = it.x - (last.x + last.w);
          last.text += (gap > it.h * 0.15 && !last.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str;
          last.w = Math.max(last.w, it.x + it.w - last.x);
          last.h = Math.max(last.h, it.h);
        } else lines.push({ text: it.str, x: it.x, y: it.y, w: it.w, h: it.h });
      }
      for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
      const kept = lines.filter((l) => l.text);
      pages.push({ n: i, width: vp.width, height: vp.height, lines: kept, text: kept.map((l) => l.text).join('\n'), hasText: kept.length > 0 });
      page.cleanup();
    }
    const md = (await doc.getMetadata().catch(() => null)) as { info?: Record<string, unknown> } | null;
    const info = md?.info ?? {};
    const meta: Record<string, string> = { Pages: String(doc.numPages) };
    for (const [k, label] of [['Title', 'Title'], ['Author', 'Author'], ['Subject', 'Subject'], ['Keywords', 'Keywords'], ['Creator', 'Created with'], ['Producer', 'Producer'], ['CreationDate', 'Created'], ['ModDate', 'Modified'], ['PDFFormatVersion', 'PDF version']] as const) {
      const v = info[k];
      if (typeof v === 'string' && v) meta[label] = k.endsWith('Date') ? pdfDate(v) : v;
    }
    return { pages, meta, numPages: doc.numPages, limited: last < doc.numPages && !o.pages };
  } finally {
    await doc.destroy();
  }
};

const shingles = (t: string) => {
  const w = t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const s = new Set<string>();
  for (let i = 0; i < w.length; i++) s.add(i + 1 < w.length ? `${w[i]} ${w[i + 1]}` : w[i]);
  return s;
};
const jaccard = (a: Set<string>, b: Set<string>) => {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

export interface PageMatch {
  a?: number;
  b?: number;
  /** Text similarity 0–1. */
  similarity: number;
  status: 'same' | 'changed' | 'added' | 'removed' | 'moved';
}

/**
 * Pairs pages by text: an in-order alignment (dynamic programming with gaps) first, then pages left
 * over on both sides that still match well are reported as moved. Pages without text (scans) are
 * matched by position.
 */
export const matchPages = (A: PdfPage[], B: PdfPage[]): PageMatch[] => {
  const sa = A.map((p) => shingles(p.text));
  const sb = B.map((p) => shingles(p.text));
  const sim = (i: number, j: number) => (!A[i].hasText || !B[j].hasText ? (A[i].hasText === B[j].hasText ? 0.5 : 0) : jaccard(sa[i], sb[j]));
  const n = A.length;
  const m = B.length;
  if (n * m > 4_000_000) {
    // very long documents: page by page
    return Array.from({ length: Math.max(n, m) }, (_, i) => (i < n && i < m ? { a: A[i].n, b: B[i].n, similarity: sim(i, i), status: A[i].text === B[i].text ? 'same' : 'changed' } : i < n ? { a: A[i].n, similarity: 0, status: 'removed' } : { b: B[i].n, similarity: 0, status: 'added' })) as PageMatch[];
  }
  const GAP = 0.25;
  const score: Float32Array[] = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  const move: Uint8Array[] = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  const S = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => sim(i, j)));
  for (let i = 1; i <= n; i++) {
    score[i][0] = -GAP * i;
    move[i][0] = 1;
  }
  for (let j = 1; j <= m; j++) {
    score[0][j] = -GAP * j;
    move[0][j] = 2;
  }
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const d = score[i - 1][j - 1] + (S[i - 1][j - 1] >= 0.2 ? S[i - 1][j - 1] : -1);
      const u = score[i - 1][j] - GAP;
      const l = score[i][j - 1] - GAP;
      if (d >= u && d >= l) {
        score[i][j] = d;
        move[i][j] = 0;
      } else if (u >= l) {
        score[i][j] = u;
        move[i][j] = 1;
      } else {
        score[i][j] = l;
        move[i][j] = 2;
      }
    }
  const out: PageMatch[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const mv = i > 0 && j > 0 ? move[i][j] : i > 0 ? 1 : 2;
    if (mv === 0) {
      const s = S[i - 1][j - 1];
      out.push({ a: A[i - 1].n, b: B[j - 1].n, similarity: s, status: A[i - 1].text === B[j - 1].text ? 'same' : 'changed' });
      i--;
      j--;
    } else if (mv === 1) {
      out.push({ a: A[i - 1].n, similarity: 0, status: 'removed' });
      i--;
    } else {
      out.push({ b: B[j - 1].n, similarity: 0, status: 'added' });
      j--;
    }
  }
  out.reverse();
  // moved pages: a removed page and an added page that match well
  const removed = out.filter((x) => x.status === 'removed');
  const addedList = out.filter((x) => x.status === 'added');
  for (const r of removed) {
    const ai = A.findIndex((p) => p.n === r.a);
    let best: PageMatch | null = null;
    let bs = 0.45;
    for (const ad of addedList) {
      if (ad.status !== 'added') continue;
      const bi = B.findIndex((p) => p.n === ad.b);
      const s = S[ai][bi];
      if (s > bs) {
        bs = s;
        best = ad;
      }
    }
    if (best) {
      r.status = 'moved';
      r.b = best.b;
      r.similarity = bs;
      best.status = 'moved';
      best.a = r.a;
      best.similarity = -1; // marker: the second half of a move, hidden in lists
    }
  }
  return out.filter((x) => x.similarity !== -1);
};

export interface PdfPageDiff {
  match: PageMatch;
  text?: TextResult;
  /** Boxes of changed lines on each page, in PDF points from the top left. */
  boxesA: PdfLine[];
  boxesB: PdfLine[];
}

/** Text changes of a matched page pair, with the boxes of the changed lines for highlighting. */
export const comparePdfPage = (pa: PdfPage | undefined, pb: PdfPage | undefined, match: PageMatch): PdfPageDiff => {
  if (!pa || !pb) return { match, boxesA: pa?.lines ?? [], boxesB: pb?.lines ?? [] };
  const text = compareText(pa.text, pb.text, { moveMin: 0 });
  const boxesA: PdfLine[] = [];
  const boxesB: PdfLine[] = [];
  for (const r of text.rows) {
    if (r.type === 'same') continue;
    if (r.left) boxesA.push(pa.lines[r.left.n - 1]);
    if (r.right) boxesB.push(pb.lines[r.right.n - 1]);
  }
  return { match, text, boxesA: boxesA.filter(Boolean), boxesB: boxesB.filter(Boolean) };
};

export const metaRows = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].map((name) => ({ name, a: a[name] ?? '', b: b[name] ?? '', same: (a[name] ?? '') === (b[name] ?? '') }));
