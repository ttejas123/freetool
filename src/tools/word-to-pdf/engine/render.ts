/*
 * Laid-out pages → PDF with pdf-lib (MIT). Text is real text in embedded font subsets (it can be
 * selected, searched and copied); links and bookmarks point to exact places on pages.
 */
import { fontkit } from '../../../lib/pdf/fontkit';
import { LineCapStyle, PDFDocument, PDFHexString, PDFName, PDFOperator, PDFOperatorNames, PDFNull, PDFNumber, PDFString, TextRenderingMode, degrees, popGraphicsState, pushGraphicsState, rgb, setLineWidth, setStrokingColor, setTextRenderingMode, type PDFContext, type PDFFont, type PDFImage, type PDFPage, type PDFRef } from 'pdf-lib';
import { writeOutline, type NewOutline } from '../../merge-pdf/engine/links';
import type { Face } from './fonts';
import type { Item, LaidPage } from './layout';
import type { DocImage, Link } from './model';

/** Turns pictures a PDF cannot hold as they are (GIF, BMP, WebP, SVG…) into PNG; null when this device cannot. */
export type ImageConverter = (img: DocImage) => Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null>;

export interface RenderChunk {
  pages: LaidPage[];
  images: Record<string, DocImage>;
  /** Anchor name → page index (in this chunk) for internal links. */
  anchors: Map<string, number>;
  /** Bookmark title for the whole chunk (combined files), or null. */
  title: string | null;
}

export interface Rendered {
  doc: PDFDocument;
  /** Pictures that could not be drawn (by type). */
  skippedImages: string[];
  links: number;
}

const color = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const N = PDFName.of;

type CmapGlyph = { codePoints: number[] };
type Embedder = { glyphCache: { access(): CmapGlyph[] }; glyphId(g: CmapGlyph): number; embedUnicodeCmap?: (ctx: PDFContext) => PDFRef };

/** Scripts whose shaping reorders, joins or splits glyphs: Hebrew, Arabic, Syriac, Thaana, Indic, Thai, Lao, Tibetan, Myanmar, Khmer. */
const SHAPED = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;

const hex4 = (n: number) => n.toString(16).padStart(4, '0');
const utf16 = (cp: number) => (cp < 0x10000 ? hex4(cp) : hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)));

/**
 * Shaping adds glyphs with no characters of their own (Arabic dots, Indic parts). pdf-lib writes
 * them into the text map as `<>`, an invalid entry that readers replace with a character made from
 * the glyph number. This maps them to a zero-width space instead.
 */
const cleanUnicodeMap = (font: PDFFont): PDFFont => {
  const e = (font as unknown as { embedder?: Embedder }).embedder;
  if (!e || typeof e.embedUnicodeCmap !== 'function' || !e.glyphCache) return font;
  e.embedUnicodeCmap = (ctx: PDFContext) => {
    const seen = new Set<number>();
    const pairs: string[] = [];
    for (const g of e.glyphCache.access()) {
      const id = e.glyphId(g);
      if (seen.has(id)) continue;
      seen.add(id);
      // no characters: a zero-width space, so readers never fall back to a random letter
      pairs.push(`<${hex4(id)}> <${(g.codePoints?.length ? g.codePoints : [0x200b]).map(utf16).join('')}>`);
    }
    const blocks: string[] = [];
    for (let i = 0; i < pairs.length; i += 100) {
      const part = pairs.slice(i, i + 100);
      blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
    }
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><ffff>\nendcodespacerange\n${blocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    return ctx.register(ctx.flateStream(cmap));
  };
  return font;
};

/**
 * Renders chunks (one per document) into one PDF. `keep(chunk, page)` chooses which pages are
 * written (selected-page export); links to pages left out are dropped.
 */
export const renderPdf = async (chunks: RenderChunk[], opts: { keep?: (chunk: number, page: number) => boolean; bookmarks: boolean; convert?: ImageConverter }): Promise<Rendered> => {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const fonts = new Map<string, Promise<PDFFont>>();
  const fontFor = (f: Face) => {
    let p = fonts.get(f.key.split('|').slice(0, 3).join('|'));
    if (!p) {
      p = out.embedFont(f.bytes, { subset: true }).then(cleanUnicodeMap);
      fonts.set(f.key.split('|').slice(0, 3).join('|'), p);
    }
    return p;
  };
  const skipped = new Set<string>();
  let links = 0;
  const outline: NewOutline[] = [];
  // page refs for every kept page, so links can be resolved after all pages exist
  const refs: (PDFPage | null)[][] = chunks.map((c) => c.pages.map(() => null));
  const pendingLinks: { page: PDFPage; rect: number[]; link: Link; chunk: number }[] = [];

  for (const [ci, chunk] of chunks.entries()) {
    const images = new Map<string, Promise<PDFImage | null>>();
    const imageFor = (id: string) => {
      let p = images.get(id);
      if (!p) {
        p = (async () => {
          const im = chunk.images[id];
          if (!im) return null;
          try {
            if (im.mime === 'image/png') return await out.embedPng(im.bytes);
            if (im.mime === 'image/jpeg') return await out.embedJpg(im.bytes);
            const c = opts.convert ? await opts.convert(im) : null;
            if (c) return c.mime === 'image/png' ? await out.embedPng(c.bytes) : await out.embedJpg(c.bytes);
          } catch {
            /* falls through to the placeholder */
          }
          skipped.add(im.mime.replace('image/', '').toUpperCase());
          return null;
        })();
        images.set(id, p);
      }
      return p;
    };
    for (const [pi, lp] of chunk.pages.entries()) {
      if (opts.keep && !opts.keep(ci, pi)) continue;
      const page = out.addPage([lp.w, lp.h]);
      refs[ci][pi] = page;
      const H = lp.h;
      for (const it of lp.items) await drawItem(page, it, H, fontFor, imageFor, pendingLinks, ci);
    }
    if (opts.bookmarks) {
      const tree: NewOutline[] = [];
      const stack: { level: number; node: NewOutline }[] = [];
      chunk.pages.forEach((lp, pi) => {
        const page = refs[ci][pi];
        if (!page) return;
        for (const h of lp.headings) {
          const node: NewOutline = { title: h.title.slice(0, 200) || 'Untitled', page: page.ref, view: [N('XYZ'), PDFNumber.of(0), PDFNumber.of(Math.round(lp.h - h.y + 4)), PDFNull], children: [] };
          while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
          if (stack.length) stack[stack.length - 1].node.children.push(node);
          else tree.push(node);
          stack.push({ level: h.level, node });
        }
      });
      const firstKept = refs[ci].find(Boolean);
      if (chunk.title && firstKept) outline.push({ title: chunk.title, page: firstKept.ref, children: tree, open: chunks.length < 4 });
      else outline.push(...tree);
    }
  }

  // links, now that every page exists
  for (const l of pendingLinks) {
    const ctx = out.context;
    let action: Record<string, unknown> | null = null;
    if ('url' in l.link) {
      if (!/^(https?|mailto|ftp|tel):/i.test(l.link.url)) continue;
      action = { A: { S: 'URI', URI: PDFString.of(l.link.url) } };
    } else {
      const chunk = chunks[l.chunk];
      const pi = chunk.anchors.get(l.link.anchor);
      const target = pi !== undefined ? refs[l.chunk][pi] : null;
      if (!target) continue;
      const y = chunk.pages[pi!].anchors.find((a) => a.name === (l.link as { anchor: string }).anchor)?.y ?? 0;
      action = { Dest: [target.ref as PDFRef, N('XYZ'), PDFNumber.of(0), PDFNumber.of(Math.round(target.getHeight() - y + 4)), PDFNull] };
    }
    const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: l.rect, Border: [0, 0, 0], ...action }));
    const annots = l.page.node.lookup(N('Annots'));
    if (annots && 'push' in annots) (annots as { push: (r: PDFRef) => void }).push(annot);
    else l.page.node.set(N('Annots'), ctx.obj([annot]));
    links++;
  }
  if (opts.bookmarks) writeOutline(out, outline);
  return { doc: out, skippedImages: [...skipped], links };
};

const drawItem = async (page: PDFPage, it: Item, H: number, fontFor: (f: Face) => Promise<PDFFont>, imageFor: (id: string) => Promise<PDFImage | null>, links: { page: PDFPage; rect: number[]; link: Link; chunk: number }[], chunk: number) => {
  switch (it.k) {
    case 'text': {
      if (!it.text) return;
      const font = await fontFor(it.face);
      const c = color(it.color);
      const ext = it;
      // shaped scripts are drawn in visual glyph order; ActualText gives readers the real words to copy and search
      const actual = SHAPED.test(it.text);
      if (actual) page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [N('Span'), page.doc.context.obj({ ActualText: PDFHexString.fromText(it.text) }) as unknown as PDFName /* an inline property list is valid here; pdf-lib's arg type leaves dictionaries out */]));
      if (it.face.fakeBold) page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(it.size * 0.035), setStrokingColor(c));
      try {
        page.drawText(it.text, { x: it.x, y: H - it.y, size: it.size, font, color: c, ...(it.face.fakeItalic && { xSkew: degrees(12) }), ...(ext.angle && { rotate: degrees(ext.angle) }), ...(ext.opacity !== undefined && { opacity: ext.opacity }) });
      } catch {
        /* a character the font cannot encode: skipped rather than failing the whole file */
      }
      if (it.face.fakeBold) page.pushOperators(popGraphicsState());
      if (actual) page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
      return;
    }
    case 'line':
      page.drawLine({ start: { x: it.x1, y: H - it.y1 }, end: { x: it.x2, y: H - it.y2 }, thickness: it.w, color: color(it.color), ...(it.dash && { dashArray: it.dash }), lineCap: LineCapStyle.Butt });
      return;
    case 'rect':
      page.drawRectangle({ x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, ...(it.fill && { color: color(it.fill) }), ...(it.stroke && { borderColor: color(it.stroke.color), borderWidth: it.stroke.w }) });
      return;
    case 'img': {
      const im = await imageFor(it.id);
      const ext = it;
      if (im) page.drawImage(im, { x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, ...(ext.angle && { rotate: degrees(ext.angle) }), ...(ext.opacity !== undefined && { opacity: ext.opacity }) });
      else {
        page.drawRectangle({ x: it.x, y: H - it.y - it.h, width: it.w, height: it.h, color: rgb(0.95, 0.95, 0.96), borderColor: rgb(0.75, 0.75, 0.78), borderWidth: 0.5 });
      }
      return;
    }
    case 'link':
      links.push({ page, rect: [it.x, H - it.y - it.h, it.x + it.w, H - it.y], link: it.link, chunk });
      return;
  }
};
