/*
 * The conversion pipeline: document model(s) → PDF bytes.
 *
 *   fonts → (cover, contents page) → layout (two passes when page references need it)
 *   → page numbers, watermark → render (selected pages) → bookmarks, document info
 *   → image compression → password → save
 *
 * Pure TypeScript on bytes: runs in the conversion worker, on the main thread and in Node tests.
 */
import { compressImages, type Codec } from '../../merge-pdf/engine/compress';
import { encryptDocument } from '../../merge-pdf/engine/encrypt';
import { FontBook, type FontFile, type FontLoader, type FontUse } from './fonts';
import { layout, type Item, type LaidPage, type PageOverride } from './layout';
import { defaultPara, paragraphs, type Block, type Doc, type Para, type RunProps, type Section } from './model';
import { MARGINS, PAPER, QUALITY, parsePages, type ConvertOptions } from './options';

export * from './options';
import { renderPdf, type ImageConverter, type RenderChunk } from './render';
import { imageSize } from './xml';

export interface ConvertInput {
  doc: Doc;
  /** File name without extension (bookmark title when combining). */
  name: string;
}

export interface ConvertResult {
  bytes: Uint8Array;
  pages: number;
  fonts: FontUse[];
  scriptFonts: string[];
  /** Characters no available font could draw. */
  missing: string[];
  skippedImages: string[];
  links: number;
  bookmarks: number;
  imagesSaved: number;
  encrypted: boolean;
  /** Pages (final numbering) where each input starts, for combined files. */
  starts: number[];
}

export interface Env {
  load: FontLoader;
  /** Fonts the person added or allowed from the device. */
  fonts: FontFile[];
  convert?: ImageConverter;
  codec?: Codec | null;
  progress?: (stage: string, done: number, total: number) => void;
  /** A quick draft for the live preview: no picture compression, password or object streams. */
  preview?: boolean;
}

const override = (o: ConvertOptions['page']): PageOverride | undefined => {
  if (o.size === 'document' && o.orientation === 'document' && o.margins === 'document') return undefined;
  return {
    ...(o.size !== 'document' && { size: PAPER[o.size] }),
    ...(o.orientation !== 'document' && { orientation: o.orientation }),
    ...(o.margins !== 'document' && { margins: o.margins === 'custom' ? o.custom : MARGINS[o.margins] }),
  };
};

/* ---------- cover and contents ---------- */

const textPara = (text: string, p: RunProps, over: Partial<Para['pp']> = {}): Para => ({ t: 'p', pp: defaultPara({ after: 6, line: 1.1, ...over }), runs: text ? [{ t: 'text', text, p }] : [], mark: p });

/** The family the document mostly uses (cover and contents pages use it too). */
const mainFont = (doc: Doc) => {
  const count = new Map<string, number>();
  for (const s of doc.sections) for (const p of paragraphs(s.blocks)) for (const r of p.runs) if (r.t === 'text') count.set(r.p.font, (count.get(r.p.font) ?? 0) + r.text.length);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Calibri';
};

const luminance = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16) || 0;
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

const coverSection = (doc: Doc, c: ConvertOptions['cover'], first: Section): Section => {
  const font = mainFont(doc);
  const ink = luminance(c.background) < 0.5 ? '#ffffff' : '#111118';
  const page = { ...first.page };
  const blocks: Block[] = [
    textPara('', { font, size: 12 }, { before: Math.max(0, page.h * 0.3 - page.top) }),
    textPara(c.title || doc.meta.title || 'Untitled', { font, size: 34, bold: true, color: ink }, { after: 10, line: 1.05 }),
  ];
  if (c.subtitle) blocks.push(textPara(c.subtitle, { font, size: 16, color: ink }, { after: 24 }));
  const foot = [c.author, c.date].filter(Boolean).join('  ·  ');
  if (foot) blocks.push(textPara(foot, { font, size: 12, color: ink }, { before: 30 }));
  return { page, blocks, headers: {}, footers: {}, titlePg: false, start: 'next' };
};

/** Gives each heading an anchor and returns the contents section that links to them. */
const contentsSection = (doc: Doc, c: ConvertOptions['contents'], first: Section): Section | null => {
  const font = mainFont(doc);
  const entries: Para[] = [];
  let n = 0;
  const width = first.page.w - first.page.left - first.page.right;
  for (const s of doc.sections)
    for (const p of paragraphs(s.blocks)) {
      if (p.pp.level === undefined || p.pp.level >= c.depth) continue;
      const title = p.runs
        .map((r) => (r.t === 'text' ? r.text : r.t === 'tab' ? ' ' : ''))
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (!title) continue;
      const name = `_ftToc${n++}`;
      p.runs = [{ t: 'anchor', name }, ...p.runs.filter((r) => !(r.t === 'anchor' && r.name.startsWith('_ftToc')))];
      const rp: RunProps = { font, size: p.pp.level === 0 ? 11.5 : 11, bold: p.pp.level === 0 };
      entries.push({
        t: 'p',
        pp: defaultPara({ left: p.pp.level * 16, after: p.pp.level === 0 ? 5 : 3, before: p.pp.level === 0 ? 4 : 0, line: 1.1, tabs: [{ pos: width, align: 'right', leader: 'dot' }] }),
        runs: [
          { t: 'text', text: title, p: rp, link: { anchor: name } },
          { t: 'tab', p: rp, link: { anchor: name } },
          { t: 'field', code: 'PAGEREF', arg: name, fallback: '', p: rp, link: { anchor: name } },
        ],
        mark: rp,
      });
    }
  if (!entries.length) return null;
  const title = textPara(c.title || 'Contents', { font, size: 22, bold: true }, { after: 18 });
  return { page: { ...first.page }, blocks: [title, ...entries], headers: {}, footers: {}, titlePg: false, start: 'next' };
};

/* ---------- numbers and watermark ---------- */

const numberItems = (book: FontBook, o: ConvertOptions['numbers'], label: string, pg: LaidPage): Item[] => {
  const face = book.face('Liberation Sans', false, false);
  const size = o.size;
  const w = face.width(label) * size;
  const m = 30;
  const [v, h] = o.position.split('-');
  const x = h === 'left' ? m : h === 'right' ? pg.w - m - w : (pg.w - w) / 2;
  const y = v === 'top' ? m + size * 0.8 : pg.h - m + size * 0.2;
  return [{ k: 'text', x, y, text: label, face, size, color: o.color }];
};

const watermarkItems = (book: FontBook, w: ConvertOptions['watermark'], pg: LaidPage): Item[] => {
  if (w.kind === 'text' && w.text.trim()) {
    const face = book.face('Liberation Sans', true, false);
    // the right font for each character of the text
    const parts: { text: string; face: typeof face }[] = [];
    for (const ch of w.text) {
      const f = book.forChar(face, ch.codePointAt(0)!) ?? face;
      const last = parts[parts.length - 1];
      if (last && last.face === f) last.text += ch;
      else parts.push({ text: ch, face: f });
    }
    const width = parts.reduce((s, p) => s + p.face.width(p.text) * w.size, 0);
    const a = (w.angle * Math.PI) / 180;
    // centre the rotated text on the page
    let x = pg.w / 2 - (Math.cos(a) * width) / 2 + (Math.sin(a) * w.size * 0.35);
    let y = pg.h / 2 + (Math.sin(a) * width) / 2 + (Math.cos(a) * w.size * 0.35);
    const out: Item[] = [];
    for (const p of parts) {
      out.push({ k: 'text', x, y, text: p.text, face: p.face, size: w.size, color: w.color, angle: w.angle, opacity: w.opacity });
      const pw = p.face.width(p.text) * w.size;
      x += Math.cos(a) * pw;
      y -= Math.sin(a) * pw;
    }
    return out;
  }
  if (w.kind === 'image' && w.image) {
    const width = pg.w * w.scale;
    const dims = imageSize(w.image);
    const height = dims ? (width * dims.h) / dims.w : width;
    return [{ k: 'img', id: '__watermark', x: (pg.w - width) / 2, y: (pg.h - height) / 2, w: width, h: height, opacity: w.opacity }];
  }
  return [];
};

export { imageSize };

/* ---------- pipeline ---------- */

/** Lays out one document with its cover and contents pages. */
export const layoutDocument = async (input: ConvertInput, o: ConvertOptions, book: FontBook) => {
  const t = o.text ?? { scale: 1, line: 0, after: -1 };
  const adjust = (blocks: Block[]) => (t.scale !== 1 || t.line > 0 || t.after >= 0 ? adjustBlocks(blocks, t) : cloneBlocks(blocks));
  const doc: Doc = {
    ...input.doc,
    sections: input.doc.sections.map((s) => ({ ...s, blocks: adjust(s.blocks) })),
    footnotes: Object.fromEntries(Object.entries(input.doc.footnotes).map(([k, v]) => [k, adjust(v)])),
    endnotes: Object.fromEntries(Object.entries(input.doc.endnotes).map(([k, v]) => [k, adjust(v)])),
  };
  if (!doc.sections.length) throw new Error(`“${input.name}” is empty.`);
  const front: Section[] = [];
  if (o.cover.on) front.push(coverSection(doc, o.cover, doc.sections[0]));
  const toc = o.contents.on ? contentsSection(doc, o.contents, doc.sections[0]) : null;
  if (toc) front.push(toc);
  // with pages added in front, the document still counts its own pages from its first page
  if (front.length) doc.sections[0] = { ...doc.sections[0], page: { ...doc.sections[0].page, numStart: doc.sections[0].page.numStart ?? 1 } };
  const full: Doc = { ...doc, sections: [...front, ...doc.sections] };
  const extra: RunProps[] = [{ font: 'Liberation Sans', size: 10 }, { font: 'Liberation Sans', size: 10, bold: true }];
  if (o.cover.on || o.contents.on) extra.push({ font: mainFont(doc), size: 12, bold: true }, { font: mainFont(doc), size: 12 });
  await book.prepare(full, extra);
  const r = layout(full, book, { ...override(o.page), front: front.length });
  // the cover's background colour
  if (o.cover.on && r.pages[0]) {
    const pg = r.pages[0];
    pg.items.unshift({ k: 'rect', x: 0, y: 0, w: pg.w, h: pg.h, fill: o.cover.background }, { k: 'rect', x: 72, y: pg.h * 0.3 - 22, w: 56, h: 6, fill: o.cover.accent });
  }
  const frontPages = r.pages.filter((p) => p.section < front.length).length;
  return { ...r, frontPages, images: doc.images };
};

const cloneBlocks = (blocks: Block[]): Block[] =>
  blocks.map((b) => (b.t === 'p' ? { ...b, runs: [...b.runs] } : b.t === 'table' ? { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: cloneBlocks(c.blocks) })) })) } : { ...b, blocks: cloneBlocks(b.blocks) }));

/** Body text with the size, line spacing and paragraph spacing changes applied (new objects; the input is not changed). */
const adjustBlocks = (blocks: Block[], t: ConvertOptions['text']): Block[] => {
  const size = (n: number) => Math.max(1, Math.round(n * t.scale * 10) / 10);
  const run = <R extends { p: RunProps }>(r: R): R => ({ ...r, p: { ...r.p, size: size(r.p.size) } });
  return blocks.map((b): Block => {
    if (b.t === 'table') return { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: adjustBlocks(c.blocks, t) })) })) };
    if (b.t === 'frame') return { ...b, blocks: adjustBlocks(b.blocks, t) };
    const pp = { ...b.pp };
    if (t.line > 0 && pp.lineRule === 'auto') pp.line = t.line;
    else if (t.line > 0) Object.assign(pp, { line: t.line, lineRule: 'auto' });
    if (t.after >= 0) pp.after = t.after;
    if (t.scale !== 1) {
      pp.before *= t.scale;
      if (t.after < 0) pp.after *= t.scale;
    }
    const runs = t.scale === 1 ? [...b.runs] : b.runs.map((r) => (r.t === 'text' || r.t === 'tab' || r.t === 'field' || r.t === 'note' ? run(r) : r));
    return { ...b, pp, runs, mark: t.scale === 1 ? b.mark : { ...b.mark, size: size(b.mark.size) } };
  });
};

/** Converts one or more documents into one PDF. */
export const convert = async (inputs: ConvertInput[], o: ConvertOptions, env: Env): Promise<ConvertResult> => {
  const book = new FontBook(env.load);
  book.add(env.fonts);
  for (const i of inputs) book.add(i.doc.fonts.map((f) => ({ ...f })));
  const laid = [];
  for (const [n, input] of inputs.entries()) {
    env.progress?.(`Laying out “${input.name}”`, n, inputs.length);
    laid.push(await layoutDocument(input, inputs.length > 1 ? { ...o, cover: { ...o.cover, on: o.cover.on && n === 0 }, contents: { ...o.contents, on: false } } : o, book));
  }
  // page numbers and watermark, on the final page sequence
  const all = laid.flatMap((l) => l.pages);
  const total = all.length;
  const front = laid[0].frontPages;
  const keepSet = new Set(parsePages(o.pages, total));
  const wm = o.watermark;
  let k = 0;
  const numbered = all.filter((_, i) => keepSet.has(i) && !(o.numbers.skipFront && i < front)).length;
  let printed = o.numbers.start;
  for (const pg of all) {
    const i = k++;
    if (!keepSet.has(i)) continue;
    if (o.numbers.on && !(o.numbers.skipFront && i < front)) {
      const label = o.numbers.format.replace(/\{n\}/g, String(printed)).replace(/\{total\}/g, String(numbered + o.numbers.start - 1));
      pg.items.push(...numberItems(book, o.numbers, label, pg));
      printed++;
    }
    const wmItems = watermarkItems(book, wm, pg);
    if (wmItems.length) {
      if (wm.behind) pg.items.unshift(...wmItems);
      else pg.items.push(...wmItems);
    }
  }
  env.progress?.('Writing the PDF', 0, 1);
  let offset = 0;
  const chunks: RenderChunk[] = laid.map((l, n) => ({
    pages: l.pages,
    images: { ...l.images, ...(wm.kind === 'image' && wm.image && { __watermark: wm.image }) },
    anchors: l.anchors,
    title: inputs.length > 1 ? inputs[n].name : null,
  }));
  const offsets = laid.map((l) => {
    const o2 = offset;
    offset += l.pages.length;
    return o2;
  });
  const rendered = await renderPdf(chunks, { keep: (c, p) => keepSet.has(offsets[c] + p), bookmarks: o.bookmarks, convert: env.convert });
  const out = rendered.doc;
  const meta = o.meta;
  const title = meta.title || inputs[0].doc.meta.title || (inputs.length === 1 ? inputs[0].name : '');
  if (title) out.setTitle(title, { showInWindowTitleBar: true });
  const author = meta.author || inputs[0].doc.meta.author;
  if (author) out.setAuthor(author);
  if (meta.subject || inputs[0].doc.meta.subject) out.setSubject(meta.subject || inputs[0].doc.meta.subject);
  const kw = (meta.keywords || inputs[0].doc.meta.keywords)
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (kw.length) out.setKeywords(kw);
  out.setCreator('FreeTool Word to PDF');
  out.setProducer('FreeTool Word to PDF (pdf-lib)');
  out.setCreationDate(new Date());
  out.setModificationDate(new Date());

  let imagesSaved = 0;
  const q = QUALITY[o.quality];
  if (q && env.codec && !env.preview) {
    await out.flush();
    const r = await compressImages(out, q, env.codec, (d, t) => env.progress?.('Compressing pictures', d, t));
    imagesSaved = r.saved;
  }
  const pw = o.password;
  const encrypted = !env.preview && pw.on && (!!pw.open || !pw.print || !pw.copy || !pw.edit);
  let bytes: Uint8Array;
  env.progress?.('Saving', 0, 1);
  if (encrypted) {
    await out.flush();
    await encryptDocument(out, pw.open, pw.owner, { print: pw.print, copy: pw.copy, edit: pw.edit });
    bytes = await out.save({ useObjectStreams: false, addDefaultPage: false });
  } else bytes = await out.save({ useObjectStreams: o.objectStreams && !env.preview, addDefaultPage: false });
  const bookmarks = o.bookmarks ? all.filter((_, i) => keepSet.has(i)).reduce((s, p) => s + p.headings.length, 0) + (inputs.length > 1 ? inputs.length : 0) : 0;
  return {
    bytes,
    pages: out.getPageCount(),
    fonts: [...book.uses.values()],
    scriptFonts: book.scriptFonts,
    missing: [...book.missing],
    skippedImages: rendered.skippedImages,
    links: rendered.links,
    bookmarks,
    imagesSaved,
    encrypted,
    starts: offsets,
  };
};
