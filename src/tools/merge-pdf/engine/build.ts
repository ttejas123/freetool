/*
 * Builds the merged PDF from the page list and options.
 *
 *   load sources → copy pages (once per file) → add image, blank and rasterised pages
 *   → cover, contents and section separator pages → fix links → headers, footers, numbers,
 *   watermarks → bookmarks → metadata → image recompression → encryption → save
 *
 * Pure pdf-lib on bytes: runs in the build worker, on the main thread, and in Node tests.
 */
import { PDFDocument, PDFName, PDFNull, PDFNumber, PDFPage, degrees, rgb, type PDFFont, type PDFImage, type PDFObject, type PDFOperator, type PDFRef } from 'pdf-lib';
import { compressImages, type Codec } from './compress';
import { encryptDocument } from './encrypt';
import { addLink, fixLinks, prepareLinks, readOutline, writeOutline, type NewOutline, type OutlineItem } from './links';
import { parseRange, sectionStarts, toRoman } from './order';
import { addStream, checkText, fit, fontCache, hexColor, imageOps, textOps, visual, widthOf } from './stamp';
import { A4, LETTER, type BuildJob, type BuildSource, type BuildStats, type PageItem, type Progress } from './types';

/* ---------- layout of the front pages ---------- */

export const TOC = { margin: 64, titleBlock: 72, line: 22, size: 11.5, titleSize: 24 };

/** How many contents pages `n` entries need on a page this size. */
export const tocPageCount = (n: number, H: number) => {
  if (!n) return 0;
  const first = Math.max(1, Math.floor((H - 2 * TOC.margin - TOC.titleBlock) / TOC.line));
  const rest = Math.max(1, Math.floor((H - 2 * TOC.margin) / TOC.line));
  return n <= first ? 1 : 1 + Math.ceil((n - first) / rest);
};

/** Splits text into lines that fit a width. */
const wrap = (font: PDFFont, text: string, size: number, max: number) => {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (widthOf(font, next, size) <= max || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines.map((l) => fit(font, l, size, max));
};

const luminance = (hex: string) => {
  const c = hexColor(hex);
  return 0.2126 * c.red + 0.7152 * c.green + 0.0722 * c.blue;
};

/* ---------- numbering ---------- */

export interface Numbering {
  /** The printed number of page p (0-based, whole document), or null when it has none. */
  printed: (p: number) => number | null;
  /** The number alone ("7" or "vii"), or '' when it has none. */
  plain: (p: number) => string;
  /** The number in the chosen format ("Page 7 of 20"). */
  label: (p: number) => string;
  total: number;
}

export const numbering = (count: number, front: number, n: BuildJob['options']['stamps']['numbers']): Numbering => {
  const printed = (p: number) => (n.skipFront && p < front ? null : p - (n.skipFront ? front : 0) + n.start);
  const total = printed(count - 1) ?? 0;
  const plain = (p: number) => {
    const v = printed(p);
    return v === null ? '' : n.format === 'roman' ? toRoman(v) : String(v);
  };
  const label = (p: number) => {
    const v = printed(p);
    if (v === null) return '';
    if (n.format === 'roman') return toRoman(v);
    return n.format.replace(/\{n\}/g, String(v)).replace(/\{total\}/g, String(total));
  };
  return { printed, plain, label, total };
};

/** Fills {page} {pages} {file} {section} {date} {title}. */
export const fillTokens = (text: string, t: { page: string; pages: string; file: string; section: string; date: string; title: string }) =>
  text.replace(/\{(page|pages|file|section|date|title)\}/g, (_, k: keyof typeof t) => t[k]);

/* ---------- build ---------- */

const viewOnly = (view: PDFObject[]) => (view.every((v) => v instanceof PDFName || v instanceof PDFNumber || v === PDFNull) ? view : [PDFName.of('Fit')]);

export const buildPdf = async (job: BuildJob, codec: Codec | null, progress: Progress = () => {}): Promise<{ bytes: Uint8Array; stats: BuildStats }> => {
  const t0 = Date.now();
  const { stamps, watermark: wm, contents, output, imagePages } = job.options;
  if (!job.pages.length) throw new Error('There are no pages to merge.');
  const src = new Map<string, BuildSource>(job.sources.map((s) => [s.id, s]));
  const sections = sectionStarts(job.pages, job.sections);

  // text the built-in fonts cannot draw is caught here, with a clear message
  const docFont = stamps.typo.font;
  if (stamps.header.on) checkText(docFont, stamps.header.text, 'Header');
  if (stamps.footer.on) checkText(docFont, stamps.footer.text, 'Footer');
  if (contents.toc.on) checkText(docFont, [contents.toc.title, ...sections.map((s) => s.title)].join(' '), 'Contents');
  if (contents.separators || contents.bookmarks) checkText(docFont, sections.map((s) => s.title).join(' '), 'Section titles');
  if (contents.cover.on) checkText(docFont, [contents.cover.title, contents.cover.subtitle, contents.cover.author, contents.cover.date].join(' '), 'Cover');
  if (wm.kind === 'text') checkText(wm.typo.font, wm.text, 'Watermark');

  /* 1. sources */
  const docs = new Map<string, PDFDocument>();
  const outlines = new Map<string, OutlineItem[]>();
  const pdfIds = [...new Set(job.pages.filter((p) => p.kind === 'page').map((p) => (p as Extract<PageItem, { kind: 'page' }>).src))];
  for (const [i, id] of pdfIds.entries()) {
    const s = src.get(id);
    if (!s) throw new Error('A file is missing. Add it again.');
    progress('Reading files', i, pdfIds.length);
    if (s.raster) continue;
    let d: PDFDocument;
    try {
      d = await PDFDocument.load(s.bytes, { updateMetadata: false, throwOnInvalidObject: false });
    } catch (e) {
      const msg = (e as Error).message ?? '';
      throw new Error(/encrypt/i.test(msg) ? `“${s.name}” is encrypted.` : `“${s.name}” could not be read as a PDF (${msg.slice(0, 120)}).`);
    }
    if (contents.keepBookmarks && !job.preview) outlines.set(id, readOutline(d));
    prepareLinks(d);
    docs.set(id, d);
  }

  const out = await PDFDocument.create();
  const font = fontCache(out, job.font);

  /* 2. copy pages, once per source file, in order of appearance */
  // the window of final pages a live preview keeps (resolved once the layout is known)
  let preview: { from: number; to: number } | null = null;
  const missing: { src: string; index: number }[] = [];
  const queues = new Map<string, PDFPage[]>();
  const copy = async (want: (i: number) => boolean) => {
    for (const [id, d] of docs) {
      const idx = job.pages.flatMap((p, i) => (p.kind === 'page' && p.src === id && want(i) ? [p.index] : []));
      if (!idx.length) continue;
      const copies = await out.copyPages(d, idx);
      idx.forEach((index, k) => {
        const key = `${id}:${index}`;
        queues.set(key, [...(queues.get(key) ?? []), copies[k]]);
      });
    }
  };
  const images = new Map<string, Promise<PDFImage>>();
  const embed = (s: BuildSource, bytes: Uint8Array, mime: string, key = s.id) => {
    let im = images.get(key);
    if (!im) {
      im = mime === 'image/png' ? out.embedPng(bytes) : out.embedJpg(bytes);
      images.set(key, im);
    }
    return im;
  };

  type Content = { page: PDFPage; item: PageItem; src?: string; srcIndex?: number };
  /** One content page, ready to add (not yet in the document). */
  const make = async (item: PageItem): Promise<Content> => {
    if (item.kind === 'page') {
      const s = src.get(item.src)!;
      if (s.raster) {
        const r = s.raster.find((x) => x.index === item.index);
        if (!r) {
          if (!preview) throw new Error(`A page of “${s.name}” could not be prepared.`);
          missing.push({ src: s.id, index: item.index });
          const page = PDFPage_create(out, A4);
          page.setRotation(degrees(item.rotate % 360));
          return { page, item, src: s.id, srcIndex: item.index };
        }
        const im = await embed(s, r.jpeg, 'image/jpeg', `${s.id}:raster:${item.index}`);
        const page = PDFPage_create(out, [r.width, r.height]);
        page.drawImage(im, { x: 0, y: 0, width: r.width, height: r.height });
        page.setRotation(degrees(item.rotate % 360));
        return { page, item, src: s.id, srcIndex: item.index };
      }
      const page = queues.get(`${item.src}:${item.index}`)!.shift()!;
      page.setRotation(degrees((((page.getRotation().angle + item.rotate) % 360) + 360) % 360));
      return { page, item, src: item.src, srcIndex: item.index };
    }
    if (item.kind === 'image') {
      const s = src.get(item.src);
      if (!s) throw new Error('An image is missing. Add it again.');
      const im = await embed(s, s.bytes, s.mime ?? 'image/png');
      let W: number;
      let H: number;
      if (imagePages.size === 'image') {
        // pixels at 96 per inch, plus the margin
        W = im.width * 0.75 + imagePages.margin * 2;
        H = im.height * 0.75 + imagePages.margin * 2;
      } else {
        const [a, b] = imagePages.size === 'a4' ? A4 : LETTER;
        [W, H] = im.width > im.height ? [b, a] : [a, b];
      }
      const page = PDFPage_create(out, [W, H]);
      const k = Math.min((W - 2 * imagePages.margin) / im.width, (H - 2 * imagePages.margin) / im.height);
      page.drawImage(im, { x: (W - im.width * k) / 2, y: (H - im.height * k) / 2, width: im.width * k, height: im.height * k });
      page.setRotation(degrees(item.rotate % 360));
      return { page, item, src: s.id, srcIndex: 0 };
    }
    const page = PDFPage_create(out, [item.width, item.height]);
    page.setRotation(degrees(item.rotate % 360));
    return { page, item };
  };

  /* 3. where every page goes: cover, contents pages, separators and content */
  const tocEntries = contents.toc.on ? sections : [];
  const coverN = contents.cover.on ? 1 : 0;
  const sepAt = new Map<number, number>(); // content index → section number, where a separator goes
  if (contents.separators) sections.forEach((s, k) => sepAt.set(s.start, k));
  const layout = (FH: number) => {
    const tocPages = tocPageCount(tocEntries.length, FH);
    const front = coverN + tocPages;
    const finalOf: number[] = [];
    const sepFinal: number[] = [];
    let cursor = front;
    for (let i = 0; i < job.pages.length; i++) {
      if (sepAt.has(i)) sepFinal[sepAt.get(i)!] = cursor++;
      finalOf.push(cursor++);
    }
    return { tocPages, front, finalOf, sepFinal, count: cursor };
  };

  const content: Content[] = [];
  let plan: ReturnType<typeof layout>;
  if (!job.preview) {
    await copy(() => true);
    for (const [i, item] of job.pages.entries()) {
      if (i % 25 === 0) progress('Arranging pages', i, job.pages.length);
      content.push(await make(item));
    }
    plan = layout(visual(content[0].page).H);
  } else {
    // the first page sets the size of the front pages, so it is always built
    await copy((i) => i === 0);
    content.push(await make(job.pages[0]));
    plan = layout(visual(content[0].page).H);
    const ask = job.preview;
    const last = plan.count - 1;
    if ('content' in ask) {
      const at = plan.finalOf[Math.max(0, Math.min(ask.content, plan.finalOf.length - 1))];
      preview = { from: at, to: at + 1 };
    } else {
      const from = Math.max(0, Math.min(ask.from, last));
      preview = { from, to: Math.max(from + 1, Math.min(ask.to, plan.count)) };
    }
    const win = preview;
    const want = (i: number) => i > 0 && plan.finalOf[i] >= win.from && plan.finalOf[i] < win.to;
    await copy(want);
    for (let i = 1; i < job.pages.length; i++) {
      const item = job.pages[i];
      if (want(i)) content.push(await make(item));
      else {
        // a blank stand-in: removed before saving
        const page = PDFPage_create(out, A4);
        content.push({ page, item, src: item.kind === 'blank' ? undefined : item.src, srcIndex: item.kind === 'page' ? item.index : 0 });
      }
    }
  }

  /* 4. front pages and separators */
  const first = visual(content[0].page);
  const [FW, FH] = [first.W, first.H];
  const { tocPages, front, finalOf, sepFinal, count } = plan;
  const inView = (p: number) => !preview || (p >= preview.from && p < preview.to);
  const num = numbering(count, front, stamps.numbers);

  // add everything to the document in final order
  const all: PDFPage[] = new Array(count);
  const cover = coverN ? out.addPage([FW, FH]) : null;
  if (cover) all[0] = cover;
  const toc: PDFPage[] = [];
  for (let i = 0; i < tocPages; i++) {
    const pg = out.addPage([FW, FH]);
    toc.push(pg);
    all[coverN + i] = pg;
  }
  const seps: PDFPage[] = [];
  for (let i = 0; i < content.length; i++) {
    if (sepAt.has(i)) {
      const k = sepAt.get(i)!;
      const pg = out.addPage([FW, FH]);
      seps[k] = pg;
      all[sepFinal[k]] = pg;
    }
    out.addPage(content[i].page);
    all[finalOf[i]] = content[i].page;
  }

  /* 5. links inside the copied pages */
  const firstFinal = new Map<string, PDFRef>();
  content.forEach((c) => {
    if (c.src !== undefined) {
      const key = `${c.src}:${c.srcIndex}`;
      if (!firstFinal.has(key)) firstFinal.set(key, c.page.ref);
    }
  });
  let links = 0;
  let droppedLinks = 0;
  for (const c of content)
    if (c.item.kind === 'page' && docs.has(c.item.src)) {
      const r = fixLinks(out, c.page, (n) => firstFinal.get(`${c.src}:${n}`));
      links += r.kept;
      droppedLinks += r.dropped;
    }

  /* 6. cover, contents, separators */
  const typo = stamps.typo;
  const regular = await font({ font: typo.font, bold: false, italic: false });
  const bold = await font({ font: typo.font, bold: true, italic: false });
  const sectionTarget = (k: number) => (contents.separators ? seps[k] : content[sections[k].start].page);
  const sectionFinal = (k: number) => (contents.separators ? sepFinal[k] : finalOf[sections[k].start]);
  if (cover) {
    const c = contents.cover;
    const dark = luminance(c.background) < 0.5;
    const ink = dark ? rgb(1, 1, 1) : rgb(0.07, 0.07, 0.1);
    const m = Math.min(FW, FH) * 0.1;
    cover.drawRectangle({ x: 0, y: 0, width: FW, height: FH, color: hexColor(c.background) });
    cover.drawRectangle({ x: m, y: FH * 0.62, width: 56, height: 6, color: hexColor(c.accent) });
    const ts = Math.min(40, FW / 14);
    let y = FH * 0.62 - 24 - ts;
    for (const line of wrap(bold, c.title || 'Untitled', ts, FW - 2 * m)) {
      cover.drawText(line, { x: m, y, size: ts, font: bold, color: ink });
      y -= ts * 1.18;
    }
    if (c.subtitle) {
      y -= 6;
      for (const line of wrap(regular, c.subtitle, ts * 0.45, FW - 2 * m)) {
        cover.drawText(line, { x: m, y, size: ts * 0.45, font: regular, color: ink, opacity: 0.85 });
        y -= ts * 0.45 * 1.4;
      }
    }
    const foot = [c.author, c.date].filter(Boolean).join('  ·  ');
    if (foot) cover.drawText(fit(regular, foot, 12, FW - 2 * m), { x: m, y: m, size: 12, font: regular, color: ink, opacity: 0.85 });
    const logo = c.image ? src.get(c.image) : undefined;
    if (logo) {
      const im = await embed(logo, logo.bytes, logo.mime ?? 'image/png');
      const k = Math.min(160 / im.width, 90 / im.height, 1);
      cover.drawImage(im, { x: m, y: FH - m - im.height * k, width: im.width * k, height: im.height * k });
    }
  }
  if (toc.length) {
    const { margin: m, line, size } = TOC;
    let pi = 0;
    let y = FH - m - TOC.titleSize;
    toc[0].drawText(fit(bold, contents.toc.title || 'Contents', TOC.titleSize, FW - 2 * m), { x: m, y, size: TOC.titleSize, font: bold, color: hexColor(typo.color) });
    y = FH - m - TOC.titleBlock;
    for (let k = 0; k < tocEntries.length; k++) {
      if (y < m) {
        pi++;
        y = FH - m - line;
      }
      const page = toc[pi];
      // the number printed on that page when numbering is on, otherwise its place in the file
      const n = contents.toc.numbers ? (stamps.numbers.on && num.plain(sectionFinal(k))) || String(sectionFinal(k) + 1) : '';
      const nw = n ? widthOf(regular, n, size) : 0;
      const title = fit(regular, tocEntries[k].title || `Section ${k + 1}`, size, FW - 2 * m - nw - 30);
      page.drawText(title, { x: m, y, size, font: regular, color: hexColor(typo.color) });
      if (n) {
        page.drawText(n, { x: FW - m - nw, y, size, font: regular, color: hexColor(typo.color) });
        // dot leaders between the title and the number
        const from = m + widthOf(regular, title, size) + 8;
        const to = FW - m - nw - 8;
        const dot = widthOf(regular, '.', size) + 2.2;
        for (let x = from; x + dot < to; x += dot) page.drawText('.', { x, y, size, font: regular, color: rgb(0.6, 0.6, 0.64) });
      }
      addLink(out, page, [m - 2, y - 5, FW - m + 2, y + size + 3], sectionTarget(k).ref);
      y -= line;
    }
  }
  seps.forEach((pg, k) => {
    if (!pg) return;
    const m = Math.min(FW, FH) * 0.12;
    const ts = Math.min(34, FW / 16);
    pg.drawText(`Section ${k + 1}`, { x: m, y: FH * 0.55 + ts * 1.2, size: 12, font: bold, color: hexColor(contents.cover.accent) });
    let y = FH * 0.55;
    for (const line of wrap(bold, sections[k].title || `Section ${k + 1}`, ts, FW - 2 * m)) {
      pg.drawText(line, { x: m, y, size: ts, font: bold, color: hexColor(typo.color) });
      y -= ts * 1.2;
    }
  });

  /* 7. headers, footers, numbers, watermarks */
  const inRange = (range: string) => {
    if (!range.trim()) return () => true;
    const set = new Set(parseRange(range, count));
    return (p: number) => set.has(p);
  };
  const stampOn = inRange(stamps.pages);
  const wmOn = inRange(wm.pages);
  const sectionOfFinal = (p: number) => {
    let title = '';
    for (let k = 0; k < sections.length; k++) if (sectionFinal(k) <= p) title = sections[k].title;
    return title;
  };
  const fileOfFinal = new Map<number, string>();
  content.forEach((c, i) => c.src && fileOfFinal.set(finalOf[i], (src.get(c.src)?.name ?? '').replace(/\.[^.]+$/, '')));
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const docTitle = output.meta.title || contents.cover.title || output.fileName.replace(/\.pdf$/i, '');
  const sFont = await font(typo);
  const wFont = wm.kind === 'text' ? await font(wm.typo) : null;
  const wImgSrc = wm.kind === 'image' && wm.image ? src.get(wm.image) : undefined;
  const wImg = wImgSrc ? await embed(wImgSrc, wImgSrc.bytes, wImgSrc.mime ?? 'image/png') : null;
  const anyStamp = stamps.header.on || stamps.footer.on || stamps.numbers.on;
  for (let p = 0; p < count; p++) {
    if (p % 25 === 0) progress('Adding headers and watermarks', p, count);
    if (!inView(p)) continue;
    const page = all[p];
    const v = visual(page);
    if (wm.kind !== 'none' && wmOn(p) && (wFont || wImg)) {
      const ops: PDFOperator[] = [];
      const anchor = (w: number, h: number): [number, number] => {
        const m = 36 + Math.max(w, h) / 2;
        const pos = wm.position;
        const x = pos.endsWith('left') ? m : pos.endsWith('right') ? v.W - m : v.W / 2;
        const y = pos.startsWith('top') ? v.H - m : pos.startsWith('bottom') ? m : v.H / 2;
        return [x, y];
      };
      if (wFont) {
        const size = wm.typo.size;
        const w = widthOf(wFont, wm.text, size);
        if (wm.tile) {
          const stepX = w + size * 2.5;
          const stepY = size * 4;
          for (let y = -v.H; y < v.H * 2; y += stepY)
            for (let x = -v.W + ((Math.round(y / stepY) % 2) * stepX) / 2; x < v.W * 2; x += stepX) {
              // rotate the grid around the page centre so the tiles follow the angle
              const r = (wm.angle * Math.PI) / 180;
              const dx = x - v.W / 2;
              const dy = y - v.H / 2;
              const cx = v.W / 2 + dx * Math.cos(r) - dy * Math.sin(r);
              const cy = v.H / 2 + dx * Math.sin(r) + dy * Math.cos(r);
              if (cx < -w || cx > v.W + w || cy < -w || cy > v.H + w) continue;
              ops.push(...textOps(out, v, { text: wm.text, font: wFont, size, color: wm.typo.color, opacity: wm.opacity, cx, cy, angle: wm.angle }));
            }
        } else {
          const [cx, cy] = anchor(w * Math.abs(Math.cos((wm.angle * Math.PI) / 180)), size);
          ops.push(...textOps(out, v, { text: wm.text, font: wFont, size, color: wm.typo.color, opacity: wm.opacity, cx, cy, angle: wm.angle }));
        }
      } else if (wImg) {
        const width = v.W * wm.scale;
        const height = (wImg.height / wImg.width) * width;
        if (wm.tile) {
          for (let y = height / 2 + 24; y < v.H; y += height * 1.6) for (let x = width / 2 + 24; x < v.W; x += width * 1.6) ops.push(...imageOps(out, v, wImg, { cx: x, cy: y, width, angle: wm.angle, opacity: wm.opacity }));
        } else {
          const [cx, cy] = anchor(width, height);
          ops.push(...imageOps(out, v, wImg, { cx, cy, width, angle: wm.angle, opacity: wm.opacity }));
        }
      }
      addStream(out, page, ops, wm.behind);
    }
    if (!anyStamp || !stampOn(p) || (stamps.numbers.skipFront && p < front)) continue;
    const tokens = { page: num.plain(p) || String(p + 1), pages: String(num.total || count), file: fileOfFinal.get(p) ?? '', section: sectionOfFinal(p), date, title: docTitle };
    const ops: PDFOperator[] = [];
    const m = stamps.margin;
    const size = typo.size;
    const place = (text: string, align: 'left' | 'center' | 'right', top: boolean) => {
      if (!text) return;
      const t = fit(sFont, text, size, v.W - 2 * m);
      const w = widthOf(sFont, t, size);
      const cx = align === 'left' ? m + w / 2 : align === 'right' ? v.W - m - w / 2 : v.W / 2;
      const cy = top ? v.H - m - size / 2 : m + size / 2;
      ops.push(...textOps(out, v, { text: t, font: sFont, size, color: typo.color, cx, cy }));
    };
    if (stamps.header.on) place(fillTokens(stamps.header.text, tokens), stamps.header.align, true);
    if (stamps.footer.on) place(fillTokens(stamps.footer.text, tokens), stamps.footer.align, false);
    if (stamps.numbers.on && num.printed(p) !== null) {
      const [vert, horiz] = stamps.numbers.position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
      place(num.label(p), horiz, vert === 'top');
    }
    addStream(out, page, ops, false);
  }

  if (preview) {
    for (let p = count - 1; p >= 0; p--) if (!inView(p)) out.removePage(p);
    const bytes = await out.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
    return {
      bytes,
      stats: { pages: count, bytes: bytes.length, bookmarks: 0, keptBookmarks: 0, droppedBookmarks: 0, links, droppedLinks, images: { checked: 0, recompressed: 0, saved: 0 }, encrypted: false, ms: Date.now() - t0, layout: { front, finalOf }, missing, window: preview },
    };
  }

  /* 8. bookmarks */
  let keptBookmarks = 0;
  let droppedBookmarks = 0;
  const convert = (srcId: string, items: OutlineItem[]): NewOutline[] =>
    items.map((it) => {
      const to = it.dest ? firstFinal.get(`${srcId}:${it.dest.page}`) : undefined;
      if (to) keptBookmarks++;
      else droppedBookmarks++;
      return { title: it.title, page: to ?? null, view: to && it.dest ? viewOnly(it.dest.view) : undefined, children: convert(srcId, it.children), open: it.open };
    });
  const firstContent = new Map<string, number>(); // source → content index of its first page
  content.forEach((c, i) => c.src && !firstContent.has(c.src) && firstContent.set(c.src, i));
  const tree: NewOutline[] = [];
  if (toc.length) tree.push({ title: contents.toc.title || 'Contents', page: toc[0].ref, children: [] });
  if (contents.bookmarks && sections.length) {
    sections.forEach((s, k) => {
      const end = sections[k + 1]?.start ?? content.length;
      const kids: NewOutline[] = [];
      if (contents.keepBookmarks)
        for (const [id, i] of firstContent) if (i >= s.start && i < end && outlines.get(id)?.length) kids.push(...convert(id, outlines.get(id)!));
      tree.push({ title: s.title || `Section ${k + 1}`, page: sectionTarget(k).ref, children: kids });
    });
  } else if (contents.keepBookmarks) {
    const withOutline = [...firstContent.keys()].filter((id) => outlines.get(id)?.length);
    for (const id of withOutline) {
      const items = convert(id, outlines.get(id)!);
      if (withOutline.length > 1) tree.push({ title: (src.get(id)?.name ?? '').replace(/\.[^.]+$/, ''), page: content[firstContent.get(id)!].page.ref, children: items, open: true });
      else tree.push(...items);
    }
  }
  const bookmarks = writeOutline(out, tree);

  /* 9. metadata */
  const meta = output.meta;
  if (docTitle) {
    out.setTitle(docTitle, { showInWindowTitleBar: true });
  }
  if (meta.author || contents.cover.author) out.setAuthor(meta.author || contents.cover.author);
  if (meta.subject) out.setSubject(meta.subject);
  const kw = meta.keywords
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (kw.length) out.setKeywords(kw);
  out.setCreator('FreeTool Merge PDF');
  out.setProducer('FreeTool Merge PDF (pdf-lib)');
  out.setCreationDate(new Date());
  out.setModificationDate(new Date());

  /* 10. images */
  let imageStats = { checked: 0, recompressed: 0, saved: 0 };
  if (output.images.on && codec) {
    await out.flush();
    imageStats = await compressImages(out, { quality: output.images.quality, maxSide: output.images.maxSide }, codec, (d, t) => progress('Compressing images', d, t));
  }

  /* 11. password, save */
  progress('Saving', 0, 1);
  let bytes: Uint8Array;
  const pw = output.password;
  const encrypted = pw.on && (!!pw.open || !pw.print || !pw.copy || !pw.edit);
  if (encrypted) {
    await out.flush();
    progress('Encrypting', 0, 1);
    await encryptDocument(out, pw.open, pw.owner, { print: pw.print, copy: pw.copy, edit: pw.edit });
    bytes = await out.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  } else bytes = await out.save({ useObjectStreams: output.objectStreams, addDefaultPage: false, updateFieldAppearances: false });
  progress('Done', 1, 1);
  return {
    bytes,
    stats: { pages: count, bytes: bytes.length, bookmarks, keptBookmarks, droppedBookmarks, links, droppedLinks, images: imageStats, encrypted, ms: Date.now() - t0, layout: { front, finalOf } },
  };
};

/** A new page that is not yet part of the document (added later, in final order). */
function PDFPage_create(doc: PDFDocument, size: [number, number]): PDFPage {
  const page = PDFPage.create(doc);
  page.setSize(size[0], size[1]);
  return page;
}
