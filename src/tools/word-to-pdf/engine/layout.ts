/*
 * Layout: document model → pages of positioned text, lines, boxes, pictures and links.
 *
 * Paragraphs are broken into lines (tabs and tab leaders, justification, lists, mixed fonts,
 * right-to-left reordering, CJK and Thai breaking), blocks become "strips" (a line, a table row,
 * a text box), and strips are placed on pages honouring page breaks, keep-with-next, widow and
 * orphan control and footnotes. Tables repeat their header rows and split tall rows. Headers and
 * footers are laid out per page with their page numbers. A second pass fills page references
 * (the document's own contents page) once every bookmark's page is known.
 *
 * Coordinates are points from the top-left corner of the page.
 */
import bidiFactory from 'bidi-js';
import type { Face, FontBook } from './fonts';
import { formatNumber, listCounter, paraText, type Block, type Border, type Cell, type Doc, type Frame, type Inline, type Link, type PageSetup, type Para, type RunProps, type Section, type Table, type TabStop } from './model';

/* ---------- output ---------- */

export type Item =
  | { k: 'text'; x: number; y: number; text: string; face: Face; size: number; color: string; field?: 'PAGE' | 'NUMPAGES' | 'SECTIONPAGES'; angle?: number; opacity?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; color: string; dash?: number[] }
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: { w: number; color: string } }
  | { k: 'img'; id: string; x: number; y: number; w: number; h: number; angle?: number; opacity?: number }
  | { k: 'link'; x: number; y: number; w: number; h: number; link: Link };

export interface Heading {
  title: string;
  level: number;
  y: number;
}

export interface LaidPage {
  w: number;
  h: number;
  items: Item[];
  /** Section index and the page number printed on it. */
  section: number;
  label: string;
  anchors: { name: string; y: number }[];
  headings: Heading[];
}

export interface PageOverride {
  /** Paper size in points, or keep the document's. */
  size?: [number, number];
  orientation?: 'portrait' | 'landscape';
  margins?: { top: number; right: number; bottom: number; left: number };
  /** Added sections at the start (cover, contents): the document's own page count leaves them out. */
  front?: number;
}

export interface LayoutResult {
  pages: LaidPage[];
  /** Bookmark → page index. */
  anchors: Map<string, number>;
}

/* ---------- strips ---------- */

interface Strip {
  /** Space above (dropped at the top of a page) and below; content height. */
  top: number;
  h: number;
  bottom: number;
  items: Item[];
  anchors: { name: string; y: number }[];
  headings: Heading[];
  notes: string[];
  /** Start a new page before this strip. */
  breakBefore?: boolean;
  /** Paragraph grouping for widow/orphan and keep rules. */
  para?: number;
  line?: number;
  lines?: number;
  keepNext?: boolean;
  keepLines?: boolean;
  /** Table rows: the table, its header strips, and a way to split a tall row. */
  table?: number;
  header?: Strip[];
  isHeader?: boolean;
  split?: (room: number) => [Strip, Strip] | null;
}

const shift = (items: Item[], dx: number, dy: number): Item[] =>
  items.map((i) => {
    switch (i.k) {
      case 'line':
        return { ...i, x1: i.x1 + dx, x2: i.x2 + dx, y1: i.y1 + dy, y2: i.y2 + dy };
      default:
        return { ...i, x: i.x + dx, y: i.y + dy };
    }
  });

/* ---------- context ---------- */

interface Env {
  doc: Doc;
  book: FontBook;
  list: ReturnType<typeof listCounter>;
  /** Page fields while laying out headers and footers; undefined in the body. */
  page?: { label: string; total: string; sectionTotal: string };
  anchorPage: (name: string) => string | undefined;
  paraSeq: { n: number };
  tableSeq: { n: number };
  /** Footnotes on the page being laid out (body only). */
  noteStrips: (id: string) => Strip[];
}

const BLACK = '#000000';

/* ---------- text pieces ---------- */

interface Seg {
  text: string;
  face: Face;
  size: number;
  p: RunProps;
  w: number;
  link?: Link;
  /** Raise (+) or lower (−) the baseline. */
  rise: number;
  space: boolean;
  /** A line may break after this piece. */
  breakAfter: boolean;
  field?: 'PAGE' | 'NUMPAGES' | 'SECTIONPAGES';
  /** Offset in the paragraph text (for right-to-left ordering). */
  at: number;
}

type Piece =
  | { t: 'seg'; seg: Seg }
  | { t: 'tab'; p: RunProps; face: Face; at: number }
  | { t: 'img'; id: string; w: number; h: number; link?: Link; at: number }
  | { t: 'br'; kind: 'line' | 'page' | 'column' }
  | { t: 'anchor'; name: string }
  | { t: 'note'; id: string; seg: Seg };

const isCJKChar = (cp: number) => (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x3000 && cp <= 0x303f);
const NO_START = new Set([...'、。，．：；？！）」』】〉》〕｝〗〙〛’”‰℃）],.;:?!']);
const NO_END = new Set([...'（「『【〈《〔｛〖〘〚‘“(']);
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new (Intl as unknown as { Segmenter: new (l: string, o: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter('th', { granularity: 'word' }) : null;
const SEA = /[\u0e00-\u0eff\u1780-\u17ff\u1000-\u109f]/;

/** Splits text into tokens that may not be broken, keeping spaces as their own tokens. */
const tokens = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(/(\s+)|([^\s]+)/g)) {
    if (m[1]) {
      out.push(m[1]);
      continue;
    }
    const word = m[2];
    if (SEA.test(word) && segmenter) {
      for (const s of segmenter.segment(word)) out.push(s.segment);
      continue;
    }
    // CJK: a break is allowed between characters, except before closing and after opening marks
    let cur = '';
    const chars = [...word];
    chars.forEach((ch, i) => {
      cur += ch;
      const next = chars[i + 1];
      const cp = ch.codePointAt(0)!;
      const ncp = next?.codePointAt(0) ?? 0;
      const cjkHere = isCJKChar(cp) || (next !== undefined && isCJKChar(ncp));
      const hyphen = /[-–—/]/.test(ch) && next !== undefined && /\w/.test(next);
      if (next !== undefined && ((cjkHere && !NO_START.has(next) && !NO_END.has(ch)) || hyphen)) {
        out.push(cur);
        cur = '';
      }
    });
    if (cur) out.push(cur);
  }
  return out;
};

const runSize = (p: RunProps) => (p.va ? p.size * 0.65 : p.size);
const runRise = (p: RunProps) => (p.va === 'sup' ? p.size * 0.33 : p.va === 'sub' ? -p.size * 0.14 : 0);

/** Faces for a run, splitting text where a character needs another font. */
const faced = (env: Env, p: RunProps, text: string): { text: string; face: Face }[] => {
  const primary = env.book.face(p.font, !!p.bold, !!p.italic);
  const ea = p.fontEA ? env.book.face(p.fontEA, !!p.bold, !!p.italic) : null;
  const cs = p.fontCS ? env.book.face(p.fontCS, !!p.bold, !!p.italic) : null;
  const out: { text: string; face: Face }[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let start = primary;
    if (ea && isCJKChar(cp)) start = ea;
    else if (cs && cp >= 0x0590 && cp <= 0x08ff) start = cs;
    // combining marks stay with the character before them
    const mark = /\p{M}/u.test(ch) && out.length > 0;
    const face = mark ? out[out.length - 1].face : (env.book.forChar(start, cp) ?? start);
    const last = out[out.length - 1];
    if (last && last.face === face) last.text += ch;
    else out.push({ text: ch, face });
  }
  return out;
};

const caseText = (p: RunProps, s: string) => (p.caps ? s.toUpperCase() : s);

/** Paragraph inline content → pieces. */
const pieces = (env: Env, para: Para, marker: { text: string; p: RunProps } | null): { list: Piece[]; text: string } => {
  const list: Piece[] = [];
  let text = '';
  const addText = (raw: string, p: RunProps, link?: Link, field?: Seg['field']) => {
    const base = caseText(p, raw);
    for (const tok of tokens(base)) {
      const space = /^\s+$/.test(tok);
      const parts = p.smallCaps && !p.caps ? smallCapsParts(tok, p) : [{ text: tok, p }];
      parts.forEach((part, pi) => {
        for (const f of faced(env, part.p, part.text)) {
          const size = runSize(part.p);
          list.push({ t: 'seg', seg: { text: f.text, face: f.face, size, p: part.p, w: f.face.width(f.text) * size, link, rise: runRise(part.p), space, breakAfter: false, field, at: text.length } });
          text += f.text;
        }
        void pi;
      });
      const last = list[list.length - 1];
      if (last && last.t === 'seg') last.seg.breakAfter = true;
    }
    // a run boundary without a space is not a break
    const last = list[list.length - 1];
    if (last && last.t === 'seg' && !last.seg.space && !/[\s\-–—/]$/.test(raw) && !isCJKChar(raw.codePointAt(raw.length - 1) ?? 0)) last.seg.breakAfter = false;
  };
  if (marker) {
    addText(marker.text, marker.p);
    const face = env.book.face(marker.p.font, false, false);
    list.push({ t: 'tab', p: marker.p, face, at: text.length });
    text += '\t';
  }
  for (const r of para.runs) {
    switch (r.t) {
      case 'text':
        addText(r.text, r.p, r.link);
        break;
      case 'tab':
        list.push({ t: 'tab', p: r.p, face: env.book.face(r.p.font, !!r.p.bold, !!r.p.italic), at: text.length });
        text += '\t';
        break;
      case 'br':
        list.push({ t: 'br', kind: r.kind });
        break;
      case 'img':
        list.push({ t: 'img', id: r.id, w: r.w, h: r.h, link: r.link, at: text.length });
        text += '\ufffc';
        break;
      case 'anchor':
        list.push({ t: 'anchor', name: r.name });
        break;
      case 'note': {
        const size = runSize(r.p);
        const face = env.book.face(r.p.font, !!r.p.bold, !!r.p.italic);
        list.push({ t: 'note', id: `${r.kind}:${r.id}`, seg: { text: r.label, face, size, p: r.p, w: face.width(r.label) * size, rise: runRise(r.p), space: false, breakAfter: false, at: text.length } });
        text += r.label;
        break;
      }
      case 'field': {
        let value = r.fallback;
        if (r.code === 'PAGEREF') value = (r.arg && env.anchorPage(r.arg)) ?? r.fallback;
        else if (r.code === 'PAGE') value = env.page?.label ?? '00';
        else if (r.code === 'NUMPAGES') value = env.page?.total ?? '00';
        else value = env.page?.sectionTotal ?? '00';
        addText(value || ' ', r.p, r.link, r.code === 'PAGEREF' || env.page ? undefined : r.code);
        break;
      }
    }
  }
  return { list, text };
};

const smallCapsParts = (tok: string, p: RunProps) => {
  const out: { text: string; p: RunProps }[] = [];
  const small = { ...p, size: p.size * 0.8 };
  for (const ch of tok) {
    const lower = ch !== ch.toUpperCase();
    const pp = lower ? small : p;
    const last = out[out.length - 1];
    if (last && last.p === pp) last.text += lower ? ch.toUpperCase() : ch;
    else out.push({ text: lower ? ch.toUpperCase() : ch, p: pp });
  }
  return out;
};

/* ---------- lines ---------- */

interface LineBox {
  h: number;
  items: Item[];
  anchors: string[];
  notes: string[];
  pageBreakAfter: boolean;
}

/** Line height and baseline from the tallest piece, by the paragraph's line rule. */
const lineMetrics = (para: Para, segs: { face: Face; size: number; rise: number }[], imgH: number) => {
  let asc = 0;
  let desc = 0;
  for (const s of segs) {
    asc = Math.max(asc, s.face.ascent * s.size + Math.max(0, s.rise));
    desc = Math.max(desc, s.face.descent * s.size - Math.min(0, s.rise));
  }
  const natural = asc + desc;
  const { line, lineRule } = para.pp;
  let h: number;
  if (lineRule === 'exact') h = line;
  else if (lineRule === 'atLeast') h = Math.max(line, natural, imgH + desc);
  else h = Math.max(natural * line, imgH + desc);
  const base = lineRule === 'exact' ? h - (natural ? (desc / natural) * h : 0) : h - desc;
  return { h, base };
};

const LEADERS = { dot: '.', hyphen: '-', underscore: '_' };

/** Breaks a paragraph into lines of `width` points. x is relative to the paragraph's left indent. */
const layoutLines = (env: Env, para: Para, width: number, startX: number): LineBox[] => {
  const pp = para.pp;
  let marker: { text: string; p: RunProps } | null = null;
  if (pp.list) {
    const m = env.list(pp.list);
    if (m && m.text) marker = { text: m.text, p: { ...(para.runs.find((r) => r.t === 'text') as { p: RunProps } | undefined)?.p ?? para.mark, bold: false, italic: false, underline: false, ...m.level.p } };
  }
  const { list, text } = pieces(env, para, marker);
  const bidi = needsBidi(text, pp.rtl) ? bidiLevels(text, !!pp.rtl) : null;
  const lines: LineBox[] = [];
  const firstX = pp.first; // relative to the left indent
  const tabStops = (pp.tabs ?? []).map((t) => ({ ...t, pos: t.pos - pp.left }));
  const defaultTab = env.doc.defaultTab || 36;
  let i = 0;
  let lineNo = 0;
  while (i <= list.length) {
    const x0 = lineNo === 0 ? firstX : 0;
    const avail = width - x0;
    // collect pieces for this line
    type Placed = { piece: Piece; x: number; w: number };
    const placed: Placed[] = [];
    let x = 0;
    let lastBreak = -1; // index in placed after which we may break
    let lastBreakI = -1;
    let ended: 'line' | 'page' | 'para' | 'wrap' = 'para';
    let pendingTab: { stop: TabStop; at: number; x: number } | null = null;
    const applyTab = () => {
      if (!pendingTab) return;
      const seg = placed.slice(pendingTab.at + 1);
      const w = seg.reduce((s, p) => s + p.w, 0);
      const tab = placed[pendingTab.at];
      const target = pendingTab.stop.align === 'right' ? pendingTab.stop.pos - x0 - w : pendingTab.stop.align === 'center' ? pendingTab.stop.pos - x0 - w / 2 : pendingTab.stop.pos - x0;
      const gap = Math.max(0, target - pendingTab.x);
      tab.w = gap;
      for (const p of seg) p.x += gap;
      x = pendingTab.x + gap + w;
      pendingTab = null;
    };
    let j = i;
    for (; j < list.length; j++) {
      const pc = list[j];
      if (pc.t === 'br') {
        ended = pc.kind === 'page' ? 'page' : 'line';
        j++;
        break;
      }
      if (pc.t === 'anchor') {
        placed.push({ piece: pc, x, w: 0 });
        continue;
      }
      if (pc.t === 'tab') {
        applyTab();
        const abs = x0 + x;
        let stop = tabStops.find((t) => t.pos > abs + 0.5);
        // a hanging indent makes an implicit stop at the left indent
        if (pp.first < 0 && abs < -0.5 && (!stop || stop.pos > 0)) stop = { pos: 0, align: 'left' };
        if (!stop) stop = { pos: (Math.floor((abs + pp.left) / defaultTab) + 1) * defaultTab - pp.left, align: 'left' };
        placed.push({ piece: pc, x, w: 0 });
        if (stop.align === 'left' || stop.align === 'decimal') {
          const w = Math.max(0, stop.pos - abs);
          placed[placed.length - 1].w = w;
          if (stop.leader) (placed[placed.length - 1] as Placed & { leader?: string }).leader = LEADERS[stop.leader];
          x += w;
        } else {
          pendingTab = { stop, at: placed.length - 1, x };
          if (stop.leader) (placed[placed.length - 1] as Placed & { leader?: string }).leader = LEADERS[stop.leader];
        }
        if (x > avail + 0.5 && placed.length > 1) {
          ended = 'wrap';
          break;
        }
        lastBreak = placed.length - 1;
        lastBreakI = j;
        continue;
      }
      const w = pc.t === 'img' ? Math.min(pc.w, width) : pc.seg.w;
      const isSpace = pc.t !== 'img' && pc.seg.space;
      if (!isSpace && x + w > avail + 0.01 && placed.some((p) => p.piece.t !== 'anchor')) {
        // break at the last opportunity, or split a word that is too long for a line
        if (lastBreak >= 0) {
          placed.length = lastBreak + 1;
          j = lastBreakI + 1;
        } else if (pc.t === 'seg' && !placed.some((p) => p.piece.t !== 'anchor')) {
          /* unreachable: empty line */
        }
        ended = 'wrap';
        break;
      }
      if (!isSpace && x + w > avail + 0.01 && pc.t === 'seg' && pc.seg.text.length > 1) {
        // a single word longer than the line: cut it where it fits
        const chars = [...pc.seg.text];
        let k = 1;
        while (k < chars.length && pc.seg.face.width(chars.slice(0, k + 1).join('')) * pc.seg.size <= avail - x) k++;
        const head = chars.slice(0, k).join('');
        const tail = chars.slice(k).join('');
        const seg = pc.seg;
        list.splice(j, 1, { t: 'seg', seg: { ...seg, text: head, w: seg.face.width(head) * seg.size, breakAfter: true } }, { t: 'seg', seg: { ...seg, text: tail, w: seg.face.width(tail) * seg.size, at: seg.at + head.length } });
        placed.push({ piece: list[j], x, w: (list[j] as { seg: Seg }).seg.w });
        j++;
        ended = 'wrap';
        break;
      }
      placed.push({ piece: pc, x, w });
      x += w;
      if ((pc.t === 'seg' && pc.seg.breakAfter) || pc.t === 'img') {
        lastBreak = placed.length - 1;
        lastBreakI = j;
      }
    }
    if (j >= list.length && ended === 'para') j = list.length;
    applyTab();
    // trailing spaces do not count
    let used = 0;
    for (const p of placed) if (!(p.piece.t === 'seg' && p.piece.seg.space)) used = Math.max(used, p.x + p.w);
    const content = placed.filter((p) => p.piece.t !== 'anchor');
    const last = j >= list.length || ended === 'line' || ended === 'page';
    // alignment
    let dx = 0;
    let extra = 0;
    const align = pp.align === 'justify' && last ? (pp.rtl ? 'right' : 'left') : pp.align;
    const effAlign = align === 'left' && pp.rtl && !pp.list ? 'right' : align;
    if (effAlign === 'center') dx = (avail - used) / 2;
    else if (effAlign === 'right') dx = avail - used;
    else if (effAlign === 'justify') {
      // spaces after the last tab stretch (text before a tab keeps its place); trailing spaces do not
      const lastTabJ = content.map((p) => p.piece.t).lastIndexOf('tab');
      const count = content.filter((p, k) => p.piece.t === 'seg' && p.piece.seg.space && k > lastTabJ && content.slice(k + 1).some((q) => !(q.piece.t === 'seg' && q.piece.seg.space))).length;
      if (count) extra = Math.max(0, (avail - used) / count);
    }
    // positions with justification
    let add = 0;
    const segsForMetrics: { face: Face; size: number; rise: number }[] = [];
    let imgH = 0;
    const lastTab = content.map((p) => p.piece.t).lastIndexOf('tab');
    for (const [k, p] of content.entries()) {
      p.x += add;
      if (extra && p.piece.t === 'seg' && p.piece.seg.space && k > lastTab && content.slice(k + 1).some((q) => !(q.piece.t === 'seg' && q.piece.seg.space))) {
        p.w += extra;
        add += extra;
      }
      if (p.piece.t === 'seg' || p.piece.t === 'note') segsForMetrics.push(p.piece.seg);
      if (p.piece.t === 'img') imgH = Math.max(imgH, Math.min(p.piece.h, (p.piece.h * Math.min(p.piece.w, width)) / p.piece.w));
    }
    if (!segsForMetrics.length) {
      const f = env.book.face(para.mark.font, !!para.mark.bold, !!para.mark.italic);
      segsForMetrics.push({ face: f, size: para.mark.size, rise: 0 });
    }
    const { h, base } = lineMetrics(para, segsForMetrics, imgH);
    // right-to-left: reorder pieces visually
    let order = content;
    if (bidi) order = reorder(content, bidi, avail, used, dx);
    const items: Item[] = [];
    const anchors: string[] = [];
    const notes: string[] = [];
    const ox = startX + x0 + (bidi ? 0 : dx);
    for (const p of placed) if (p.piece.t === 'anchor') anchors.push(p.piece.name);
    for (const p of order) {
      const px = ox + p.x;
      const pc = p.piece;
      if (pc.t === 'seg' || pc.t === 'note') {
        const s = pc.seg;
        if (pc.t === 'note') notes.push(pc.id);
        const y = base - s.rise;
        const color = s.p.color ?? (s.link ? BLACK : BLACK);
        if (s.p.highlight && !s.space) items.push({ k: 'rect', x: px, y: base - s.face.ascent * s.size - Math.max(0, s.rise), w: p.w, h: (s.face.ascent + s.face.descent) * s.size, fill: s.p.highlight });
        else if (s.p.highlight && s.space) items.push({ k: 'rect', x: px, y: base - s.face.ascent * s.size, w: p.w, h: (s.face.ascent + s.face.descent) * s.size, fill: s.p.highlight });
        if (!s.space) items.push({ k: 'text', x: px, y, text: s.text, face: s.face, size: s.size, color, ...(s.field && { field: s.field }) });
        if (s.p.underline) items.push({ k: 'line', x1: px, x2: px + p.w, y1: y + s.size * 0.12, y2: y + s.size * 0.12, w: Math.max(0.5, s.size * 0.06), color });
        if (s.p.strike) items.push({ k: 'line', x1: px, x2: px + p.w, y1: y - s.size * 0.28, y2: y - s.size * 0.28, w: Math.max(0.5, s.size * 0.06), color });
        if (s.link) items.push({ k: 'link', x: px, y: base - s.face.ascent * s.size, w: p.w, h: (s.face.ascent + s.face.descent) * s.size, link: s.link });
      } else if (pc.t === 'img') {
        const w = Math.min(pc.w, width);
        const ih = (pc.h * w) / pc.w;
        items.push({ k: 'img', id: pc.id, x: px, y: base - ih, w, h: ih });
        if (pc.link) items.push({ k: 'link', x: px, y: base - ih, w, h: ih, link: pc.link });
      } else if (pc.t === 'tab') {
        const leader = (p as Placed & { leader?: string }).leader;
        if (leader && p.w > 6) {
          const lw = pc.face.width(leader) * pc.p.size;
          // the dots are drawn as one string, so they take exactly n widths; they end just before the stop
          const n = lw > 0 ? Math.floor((p.w - 4) / lw) : 0;
          if (n > 0) items.push({ k: 'text', x: px + p.w - n * lw - 2, y: base, text: leader.repeat(n), face: pc.face, size: pc.p.size, color: pc.p.color ?? BLACK });
        }
      }
    }
    lines.push({ h, items, anchors, notes, pageBreakAfter: ended === 'page' });
    lineNo++;
    if (j >= list.length) {
      if (ended === 'page') lines.push({ h: 0, items: [], anchors: [], notes: [], pageBreakAfter: false });
      break;
    }
    // skip spaces at the start of the next line
    while (j < list.length && list[j].t === 'seg' && (list[j] as { seg: Seg }).seg.space && ended === 'wrap') j++;
    i = j;
    if (i >= list.length && ended === 'wrap') break;
  }
  return lines;
};

/* ---------- right to left ---------- */

const RTL_CHARS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const needsBidi = (text: string, rtl?: boolean) => !!rtl || RTL_CHARS.test(text);
let bidiLib: ReturnType<typeof bidiFactory> | null = null;
const bidiLevels = (text: string, rtl: boolean) => {
  bidiLib ??= bidiFactory();
  return bidiLib.getEmbeddingLevels(text, rtl ? 'rtl' : 'ltr').levels as Uint8Array;
};

type PlacedLike = { piece: Piece; x: number; w: number };
/** Reorders a line's pieces for display (Unicode bidi rule L2) and lays them out from the left. */
const reorder = <T extends PlacedLike>(content: T[], levels: Uint8Array, avail: number, used: number, dx: number): T[] => {
  const lv = (p: T) => {
    const at = p.piece.t === 'seg' || p.piece.t === 'note' ? p.piece.seg.at : p.piece.t === 'tab' || p.piece.t === 'img' ? p.piece.at : 0;
    return levels[at] ?? 0;
  };
  const runs = content.map((p) => ({ p, level: lv(p) }));
  const max = Math.max(0, ...runs.map((r) => r.level));
  const minOdd = Math.min(...runs.map((r) => r.level).filter((l) => l % 2 === 1), 99);
  for (let level = max; level >= minOdd && level > 0; level--) {
    let k = 0;
    while (k < runs.length) {
      if (runs[k].level >= level) {
        let e = k;
        while (e + 1 < runs.length && runs[e + 1].level >= level) e++;
        const rev = runs.slice(k, e + 1).reverse();
        runs.splice(k, e - k + 1, ...rev);
        k = e + 1;
      } else k++;
    }
  }
  let x = dx;
  void avail;
  void used;
  return runs.map(({ p }) => {
    const out = { ...p, x };
    x += p.w;
    return out;
  });
};

/* ---------- blocks → strips ---------- */

const paraStrips = (env: Env, para: Para, width: number, prevStyle: { style?: string; contextual?: boolean } | null): Strip[] => {
  const pp = para.pp;
  const inner = width - pp.left - pp.right;
  const lines = layoutLines(env, para, Math.max(20, inner), pp.left);
  const id = env.paraSeq.n++;
  let before = pp.before;
  if (prevStyle && pp.contextual && prevStyle.style === pp.style) before = 0;
  const after = pp.after;
  const title = pp.level !== undefined ? paraText(para).replace(/\s+/g, ' ').trim() : '';
  const bl = pp.borders?.left;
  const br = pp.borders?.right;
  const out: Strip[] = lines.map((l, k) => {
    const items = [...l.items];
    if (pp.shade) items.unshift({ k: 'rect', x: pp.left - (bl?.space ?? 0), y: 0, w: inner + (bl?.space ?? 0) + (br?.space ?? 0), h: l.h, fill: pp.shade });
    if (bl) items.push({ k: 'line', x1: pp.left - (bl.space ?? 4), x2: pp.left - (bl.space ?? 4), y1: 0, y2: l.h, w: bl.w, color: bl.color });
    if (br) items.push({ k: 'line', x1: width - pp.right + (br.space ?? 4), x2: width - pp.right + (br.space ?? 4), y1: 0, y2: l.h, w: br.w, color: br.color });
    return {
      top: k === 0 ? before : 0,
      h: l.h,
      bottom: k === lines.length - 1 ? after : 0,
      items,
      anchors: l.anchors.map((name) => ({ name, y: 0 })),
      headings: k === 0 && title && pp.level !== undefined ? [{ title, level: pp.level, y: 0 }] : [],
      notes: l.notes,
      breakBefore: k === 0 ? !!pp.breakBefore : lines[k - 1].pageBreakAfter,
      para: id,
      line: k,
      lines: lines.length,
      keepNext: !!pp.keepNext,
      keepLines: !!pp.keepLines,
    };
  });
  // paragraph borders above and below
  const tb = pp.borders?.top;
  const bb = pp.borders?.bottom;
  if (tb && out[0]) out[0].items.push({ k: 'line', x1: pp.left, x2: width - pp.right, y1: -(tb.space ?? 1), y2: -(tb.space ?? 1), w: tb.w, color: tb.color, ...(tb.style === 'dashed' && { dash: [3, 2] }), ...(tb.style === 'dotted' && { dash: [1, 1.5] }) });
  if (bb && out.length) {
    const last = out[out.length - 1];
    last.items.push({ k: 'line', x1: pp.left, x2: width - pp.right, y1: last.h + (bb.space ?? 1), y2: last.h + (bb.space ?? 1), w: bb.w, color: bb.color, ...(bb.style === 'dashed' && { dash: [3, 2] }), ...(bb.style === 'dotted' && { dash: [1, 1.5] }) });
    if (bb.style === 'double') last.items.push({ k: 'line', x1: pp.left, x2: width - pp.right, y1: last.h + (bb.space ?? 1) + bb.w * 2, y2: last.h + (bb.space ?? 1) + bb.w * 2, w: bb.w, color: bb.color });
  }
  return out;
};

/** Total height of strips laid end to end (no page breaks). */
const stackHeight = (strips: Strip[]) => strips.reduce((s, x) => s + x.top + x.h + x.bottom, 0);

/** Lays strips end to end into one item list (cells, text boxes, headers). */
const stack = (strips: Strip[]) => {
  const items: Item[] = [];
  const anchors: Strip['anchors'] = [];
  const headings: Heading[] = [];
  const notes: string[] = [];
  let y = 0;
  for (const s of strips) {
    y += s.top;
    items.push(...shift(s.items, 0, y));
    anchors.push(...s.anchors.map((a) => ({ ...a, y: a.y + y })));
    headings.push(...s.headings.map((h) => ({ ...h, y: h.y + y })));
    notes.push(...s.notes);
    y += s.h + s.bottom;
  }
  return { items, anchors, headings, notes, h: y };
};

const blockStrips = (env: Env, blocks: Block[], width: number): Strip[] => {
  const out: Strip[] = [];
  let prev: { style?: string; contextual?: boolean } | null = null;
  for (const b of blocks) {
    if (b.t === 'p') {
      out.push(...paraStrips(env, b, width, prev));
      prev = { style: b.pp.style, contextual: b.pp.contextual };
    } else if (b.t === 'table') {
      out.push(...tableStrips(env, b, width));
      prev = null;
    } else {
      out.push(frameStrip(env, b, width));
      prev = null;
    }
  }
  return out;
};

const frameStrip = (env: Env, f: Frame, width: number): Strip => {
  const w = Math.min(width, f.w ?? width);
  const pad = 4;
  const inner = stack(blockStrips(env, f.blocks, w - pad * 2));
  const items: Item[] = [];
  if (f.shade || f.border) items.push({ k: 'rect', x: 0, y: 0, w, h: inner.h + pad * 2, ...(f.shade && { fill: f.shade }), ...(f.border && { stroke: { w: f.border.w, color: f.border.color } }) });
  items.push(...shift(inner.items, pad, pad));
  return { top: 4, h: inner.h + pad * 2, bottom: 6, items, anchors: inner.anchors.map((a) => ({ ...a, y: a.y + pad })), headings: inner.headings, notes: inner.notes };
};

/* ---------- tables ---------- */

const borderItems = (b: Border | null | undefined, x1: number, y1: number, x2: number, y2: number): Item[] => {
  if (!b) return [];
  const dash = b.style === 'dashed' ? [3, 2] : b.style === 'dotted' ? [1, 1.5] : undefined;
  const out: Item[] = [{ k: 'line', x1, y1, x2, y2, w: b.w, color: b.color, ...(dash && { dash }) }];
  if (b.style === 'double') {
    const dx = y1 === y2 ? 0 : b.w * 2;
    const dy = y1 === y2 ? b.w * 2 : 0;
    out.push({ k: 'line', x1: x1 + dx, y1: y1 + dy, x2: x2 + dx, y2: y2 + dy, w: b.w, color: b.color });
  }
  return out;
};

interface CellBox {
  cell: Cell;
  x: number;
  w: number;
  strips: Strip[];
  /** Rows this cell covers (vertical merge). */
  rowSpan: number;
}

const tableStrips = (env: Env, t: Table, avail: number): Strip[] => {
  const id = env.tableSeq.n++;
  let cols = t.cols.slice();
  const sum = cols.reduce((a, b) => a + b, 0) || 1;
  const target = t.widthPct ? avail * t.widthPct : sum > avail ? avail : sum;
  cols = cols.map((c) => (c * target) / sum);
  const total = cols.reduce((a, b) => a + b, 0);
  const left = t.align === 'center' ? (avail - total) / 2 : t.align === 'right' ? avail - total : Math.max(-36, Math.min(t.indent, avail - total));
  const colX = cols.reduce<number[]>((acc, c, i) => [...acc, acc[i] + c], [0]);

  // place cells on the grid, measure vertical merges
  const grid: (CellBox | null)[][] = t.rows.map(() => []);
  const boxes: CellBox[][] = t.rows.map(() => []);
  t.rows.forEach((row, ri) => {
    let g = 0;
    for (const cell of row.cells) {
      const span = Math.max(1, cell.span);
      const x = colX[Math.min(g, cols.length)] ?? total;
      const w = (colX[Math.min(g + span, cols.length)] ?? total) - x;
      if (cell.vmerge === 'continue') {
        // extends the cell above
        for (let up = ri - 1; up >= 0; up--) {
          const above = grid[up][g];
          if (above) {
            above.rowSpan++;
            break;
          }
        }
        g += span;
        continue;
      }
      const inner = Math.max(8, w - cell.margins.left - cell.margins.right);
      const box: CellBox = { cell, x, w, strips: blockStrips(env, cell.blocks, inner), rowSpan: 1 };
      grid[ri][g] = box;
      boxes[ri].push(box);
      g += span;
    }
  });

  // row heights
  const heights = t.rows.map((row, ri) => {
    let h = 0;
    for (const b of boxes[ri]) if (b.rowSpan === 1) h = Math.max(h, stackHeight(b.strips) + b.cell.margins.top + b.cell.margins.bottom);
    if (row.height) h = row.heightRule === 'exact' ? row.height : Math.max(h, row.height);
    return Math.max(h, 4);
  });
  t.rows.forEach((_, ri) => {
    for (const b of boxes[ri])
      if (b.rowSpan > 1) {
        const need = stackHeight(b.strips) + b.cell.margins.top + b.cell.margins.bottom;
        const have = heights.slice(ri, ri + b.rowSpan).reduce((a, c) => a + c, 0);
        if (need > have) heights[ri + b.rowSpan - 1] += need - have;
      }
  });

  // which merged cells pass through each row (for shading and side borders)
  const through: { box: CellBox; first: boolean; last: boolean; offset: number }[][] = t.rows.map(() => []);
  t.rows.forEach((_, ri) => {
    for (const b of boxes[ri]) {
      let off = 0;
      for (let k = 0; k < b.rowSpan; k++) {
        through[ri + k]?.push({ box: b, first: k === 0, last: k === b.rowSpan - 1, offset: off });
        off += heights[ri + k] ?? 0;
      }
    }
  });

  const rowStrip = (ri: number, parts?: Map<CellBox, Strip[]>, hOverride?: number, cont = false): Strip => {
    const h = hOverride ?? heights[ri];
    const items: Item[] = [];
    const anchors: Strip['anchors'] = [];
    const headings: Heading[] = [];
    const notes: string[] = [];
    for (const { box, first, last, offset } of through[ri]) {
      const cell = box.cell;
      const totalH = box.rowSpan > 1 ? heights.slice(ri - (first ? 0 : 0), ri + 1).length && box.rowSpan : 1;
      void totalH;
      if (cell.shade) items.push({ k: 'rect', x: left + box.x, y: 0, w: box.w, h, fill: cell.shade });
      if (first) {
        const strips = parts?.get(box) ?? box.strips;
        const content = stack(strips);
        const mergedH = box.rowSpan > 1 ? heights.slice(ri, ri + box.rowSpan).reduce((a, c) => a + c, 0) : h;
        const free = mergedH - content.h - cell.margins.top - cell.margins.bottom;
        const dy = cell.margins.top + (cell.valign === 'center' ? Math.max(0, free / 2) : cell.valign === 'bottom' ? Math.max(0, free) : 0);
        items.push(...shift(content.items, left + box.x + cell.margins.left, dy));
        anchors.push(...content.anchors.map((a) => ({ ...a, y: a.y + dy })));
        headings.push(...content.headings.map((x) => ({ ...x, y: x.y + dy })));
        notes.push(...content.notes);
      }
      void offset;
      const b = cell.borders;
      if (first || cont) items.push(...borderItems(b.top, left + box.x, 0, left + box.x + box.w, 0));
      if (last || hOverride !== undefined) items.push(...borderItems(b.bottom, left + box.x, h, left + box.x + box.w, h));
      items.push(...borderItems(b.left, left + box.x, 0, left + box.x, h));
      items.push(...borderItems(b.right, left + box.x + box.w, 0, left + box.x + box.w, h));
    }
    const row = t.rows[ri];
    const strip: Strip = { top: 0, h, bottom: 0, items, anchors, headings, notes, table: id, isHeader: !!row.header };
    // a row taller than the room left is split between its cells' lines
    if (!row.cantSplit && hOverride === undefined)
      strip.split = (room) => {
        const firstPart = new Map<CellBox, Strip[]>();
        const rest = new Map<CellBox, Strip[]>();
        let used = 0;
        let restH = 0;
        for (const { box, first } of through[ri]) {
          if (!first) continue;
          const space = room - box.cell.margins.top - box.cell.margins.bottom;
          let y = 0;
          let k = 0;
          while (k < box.strips.length && y + box.strips[k].top + box.strips[k].h <= space) {
            y += box.strips[k].top + box.strips[k].h + box.strips[k].bottom;
            k++;
          }
          firstPart.set(box, box.strips.slice(0, k));
          rest.set(box, box.strips.slice(k));
          used = Math.max(used, y);
          restH = Math.max(restH, stackHeight(box.strips.slice(k)) + box.cell.margins.top + box.cell.margins.bottom);
        }
        if (used <= 0) return null;
        const a = rowStrip(ri, firstPart, room);
        const b2 = rowStrip(ri, rest, Math.max(restH, 4), true);
        b2.split = undefined;
        return [a, b2];
      };
    return strip;
  };

  const strips = t.rows.map((_, ri) => rowStrip(ri));
  const header: Strip[] = [];
  for (const s of strips) {
    if (!s.isHeader) break;
    header.push(s);
  }
  strips.forEach((s, i) => {
    s.header = header;
    if (i === 0) s.top = 2;
    if (i === strips.length - 1) s.bottom = 6;
    // rows of a vertical merge stay together
    if (through[i + 1]?.some((x) => !x.first)) s.keepNext = true;
  });
  return strips;
};

/* ---------- pages ---------- */

interface Area {
  top: number;
  bottom: number;
}

const pageNumberLabel = (n: number, fmt: PageSetup['numFmt']) => (fmt && fmt !== 'decimal' ? formatNumber(n, fmt) : String(n));

/** Applies a paper-size, orientation and margins override to a section's page. */
export const effectivePage = (page: PageSetup, o?: PageOverride): PageSetup => {
  if (!o) return page;
  let w = o.size ? o.size[0] : page.w;
  let h = o.size ? o.size[1] : page.h;
  const landscape = o.orientation ? o.orientation === 'landscape' : page.w > page.h;
  if (landscape !== w > h) [w, h] = [h, w];
  return { ...page, w, h, ...(o.margins && { ...o.margins }) };
};

const headerFor = (sec: Section, which: 'headers' | 'footers', firstOfSection: boolean, even: boolean, evenOdd: boolean) => {
  const set = sec[which];
  if (firstOfSection && sec.titlePg) return set.first ?? [];
  if (even && evenOdd) return set.even ?? set.default ?? [];
  return set.default ?? [];
};

/** One pass of layout. `anchorPages` fills page references (from the previous pass). */
const pass = (doc: Doc, book: FontBook, override: PageOverride | undefined, anchorPages: Map<string, string> | null): { pages: LaidPage[]; anchors: Map<string, number> } => {
  const env: Env = {
    doc,
    book,
    list: listCounter(doc),
    anchorPage: (n) => anchorPages?.get(n),
    paraSeq: { n: 0 },
    tableSeq: { n: 0 },
    noteStrips: () => [],
  };
  const pages: (LaidPage & { sectionFirst: boolean; numberN: number })[] = [];
  const anchors = new Map<string, number>();
  // footnotes, laid out once per section width
  const noteCache = new Map<string, Strip[]>();

  doc.sections.forEach((sec, si) => {
    const page = effectivePage(sec.page, override);
    const width = page.w - page.left - page.right;
    const noteStrips = (id: string) => {
      const key = `${id}|${width}`;
      let s = noteCache.get(key);
      if (!s) {
        const [kind, nid] = id.split(':');
        const blocks = (kind === 'foot' ? doc.footnotes : doc.endnotes)[nid] ?? [];
        s = blockStrips(env, blocks.map((b) => (b.t === 'p' ? { ...b, pp: { ...b.pp, before: 0, after: 2 }, runs: b.runs.map((r) => (r.t === 'text' ? { ...r, p: { ...r.p, size: Math.min(r.p.size, 10) } } : r)) } : b)), width);
        noteCache.set(key, s);
      }
      return s;
    };
    // header and footer heights decide the body area (measured with sample numbers)
    const measure = (blocks: Block[]) => {
      if (!blocks.length) return 0;
      const saved = env.page;
      env.page = { label: '99', total: '99', sectionTotal: '99' };
      const h = stackHeight(blockStrips({ ...env, list: listCounter(doc) }, blocks, width));
      env.page = saved;
      return h;
    };
    const area = (first: boolean, even: boolean): Area => {
      const hh = measure(headerFor(sec, 'headers', first, even, doc.evenOdd));
      const fh = measure(headerFor(sec, 'footers', first, even, doc.evenOdd));
      return { top: Math.max(page.top, page.header + hh + (hh ? 6 : 0)), bottom: page.h - Math.max(page.bottom, page.footer + fh + (fh ? 6 : 0)) };
    };
    const areas = new Map<string, Area>();
    const areaFor = (first: boolean, even: boolean) => {
      const k = `${first}|${even}`;
      if (!areas.has(k)) areas.set(k, area(first, even));
      return areas.get(k)!;
    };

    const strips = blockStrips(env, sec.blocks, width);
    // endnotes go at the end of the last section
    if (si === doc.sections.length - 1 && Object.keys(doc.endnotes).length) {
      strips.push({ top: 12, h: 1, bottom: 6, items: [{ k: 'line', x1: 0, x2: Math.min(144, width), y1: 0, y2: 0, w: 0.5, color: BLACK }], anchors: [], headings: [], notes: [] });
      for (const id of Object.keys(doc.endnotes)) strips.push(...noteStrips(`end:${id}`));
    }

    let numberN = sec.page.numStart ?? (pages.length ? pages[pages.length - 1].numberN + 1 : 1);
    const continuous = sec.start === 'continuous' && pages.length > 0 && pages[pages.length - 1].w === page.w && pages[pages.length - 1].h === page.h;
    let cur!: (typeof pages)[number];
    let y = 0;
    let ar!: Area;
    let notesOnPage: string[] = [];
    let notesH = 0;
    const newPage = (first: boolean) => {
      const even = (pages.length + 1) % 2 === 0;
      ar = areaFor(first, even);
      cur = { w: page.w, h: page.h, items: [], section: si, label: pageNumberLabel(numberN, sec.page.numFmt), anchors: [], headings: [], sectionFirst: first, numberN };
      numberN++;
      pages.push(cur);
      y = ar.top;
      notesOnPage = [];
      notesH = 0;
    };
    if (continuous) {
      cur = pages[pages.length - 1];
      ar = areaFor(false, pages.length % 2 === 0);
      const lastItems = cur.items.filter((it) => it.k !== 'link');
      y = Math.max(ar.top, ...lastItems.map((it) => (it.k === 'line' ? Math.max(it.y1, it.y2) : it.k === 'text' ? it.y + it.size * 0.3 : it.y + it.h)));
      numberN = pages[pages.length - 1].numberN + 1;
    } else {
      // even/odd section starts add a blank page when needed
      if ((sec.start === 'even' && (pages.length + 1) % 2 === 1 && pages.length) || (sec.start === 'odd' && (pages.length + 1) % 2 === 0)) newPage(false);
      newPage(true);
    }
    const noteSep = 10;
    const notesHeightFor = (ids: string[]) => ids.reduce((s, id) => s + stackHeight(noteStrips(id)), 0);
    const place = (s: Strip, atTop: boolean) => {
      if (!atTop) y += s.top;
      cur.items.push(...shift(s.items, page.left, y));
      for (const a of s.anchors) {
        cur.anchors.push({ name: a.name, y: y + a.y });
        if (!anchors.has(a.name)) anchors.set(a.name, pages.indexOf(cur));
      }
      for (const h of s.headings) cur.headings.push({ ...h, y: y + h.y });
      if (s.notes.length) {
        notesOnPage.push(...s.notes);
        notesH = notesHeightFor(notesOnPage) + noteSep;
      }
      y += s.h + s.bottom;
    };
    const room = () => ar.bottom - notesH;
    const fits = (s: Strip, atTop: boolean) => {
      const extraNotes = s.notes.length ? notesHeightFor([...notesOnPage, ...s.notes]) + noteSep - notesH : 0;
      return y + (atTop ? 0 : s.top) + s.h <= room() - extraNotes + 0.01;
    };
    const flushNotes = () => {
      if (!notesOnPage.length) return;
      let ny = ar.bottom - notesHeightFor(notesOnPage);
      cur.items.push({ k: 'line', x1: page.left, x2: page.left + Math.min(144, width), y1: ny - 5, y2: ny - 5, w: 0.5, color: BLACK });
      for (const id of notesOnPage) {
        const st = stack(noteStrips(id));
        cur.items.push(...shift(st.items, page.left, ny));
        ny += st.h;
      }
    };

    let k = 0;
    let pageStart = 0; // index of the first strip on this page
    let atTop = !continuous;
    let pendingHeader: Strip[] | null = null;
    while (k < strips.length) {
      const s = strips[k];
      if (s.breakBefore && !atTop) {
        flushNotes();
        newPage(false);
        atTop = true;
        pageStart = k;
      }
      // a continuing table repeats its header rows
      if (pendingHeader) {
        for (const h of pendingHeader) place(h, true);
        pendingHeader = null;
        atTop = false;
      }
      if (fits(s, atTop)) {
        place(s, atTop);
        atTop = false;
        k++;
        continue;
      }
      // does not fit: split a tall table row, or find a good place to break
      if (s.split) {
        const parts = s.split(room() - y);
        if (parts) {
          place(parts[0], atTop);
          strips.splice(k, 1, parts[0], parts[1]);
          k++;
          flushNotes();
          newPage(false);
          atTop = true;
          pageStart = k;
          if (s.header?.length && !s.isHeader) pendingHeader = s.header;
          continue;
        }
      }
      if (atTop) {
        // too tall even for an empty page: place it anyway
        place(s, true);
        atTop = false;
        k++;
        continue;
      }
      let breakAt = k;
      // widow and orphan control: keep at least two lines of a paragraph together
      if (s.para !== undefined && s.lines! > 1) {
        const firstOfPara = k - s.line!;
        if (s.line === 1 && firstOfPara >= pageStart) breakAt = firstOfPara;
        else if (s.line === s.lines! - 1 && s.lines! > 2 && k - 1 > pageStart) breakAt = k - 1;
        if (s.keepLines && firstOfPara > pageStart) breakAt = firstOfPara;
      }
      // keep with next: move the paragraphs (or table rows) that must stay with this one
      let guard = 0;
      while (breakAt > pageStart && guard++ < 40) {
        const prev = strips[breakAt - 1];
        if (!prev.keepNext) break;
        const firstOfPrev = prev.para !== undefined ? breakAt - 1 - prev.line! : breakAt - 1;
        if (firstOfPrev <= pageStart) break;
        breakAt = firstOfPrev;
      }
      if (breakAt < k) {
        // undo what was placed after the break and start the page again
        const keepCount = breakAt - pageStart;
        const redo = strips.slice(pageStart, breakAt);
        // rebuild the page from its first strip
        cur.items = [];
        cur.anchors = [];
        cur.headings = [];
        y = ar.top;
        notesOnPage = [];
        notesH = 0;
        // anchors recorded on this page are recorded again
        for (const [name, pi] of [...anchors]) if (pi === pages.indexOf(cur)) anchors.delete(name);
        let top = true;
        if (cur.sectionFirst === false || pageStart > 0 || continuous) {
          /* the page may begin with a repeated header; it is placed again below if needed */
        }
        redo.forEach((r) => {
          place(r, top);
          top = false;
        });
        void keepCount;
        k = breakAt;
      }
      const tableHeader = strips[k].table !== undefined && strips[k - 1]?.table === strips[k].table && !strips[k].isHeader ? strips[k].header : null;
      flushNotes();
      newPage(false);
      atTop = true;
      pageStart = k;
      if (tableHeader?.length) pendingHeader = tableHeader;
    }
    flushNotes();
    // the next continuous section continues after this point
    void pageStart;
  });

  // headers and footers, now that the page count is known
  // pages added in front (cover, contents) are not part of the document's own page count
  const total = String(pages.filter((p) => p.section >= (override?.front ?? 0)).length);
  const sectionTotals = new Map<number, number>();
  for (const p of pages) sectionTotals.set(p.section, (sectionTotals.get(p.section) ?? 0) + 1);
  pages.forEach((pg, pi) => {
    const sec = doc.sections[pg.section];
    const page = effectivePage(sec.page, override);
    const width = page.w - page.left - page.right;
    const even = (pi + 1) % 2 === 0;
    const penv: Env = { ...env, list: listCounter(doc), page: { label: pg.label, total, sectionTotal: String(sectionTotals.get(pg.section)) } };
    const head = headerFor(sec, 'headers', pg.sectionFirst, even, doc.evenOdd);
    if (head.length) {
      const st = stack(blockStrips(penv, head, width));
      // the header goes first, as Word writes it: reading order and drawing order both follow it
      pg.items.unshift(...shift(st.items, page.left, page.header));
    }
    const foot = headerFor(sec, 'footers', pg.sectionFirst, even, doc.evenOdd);
    if (foot.length) {
      const st = stack(blockStrips(penv, foot, width));
      pg.items.push(...shift(st.items, page.left, page.h - page.footer - st.h));
    }
    // page fields in the body
    for (const it of pg.items) if (it.k === 'text' && it.field) it.text = it.field === 'PAGE' ? pg.label : it.field === 'NUMPAGES' ? total : String(sectionTotals.get(pg.section));
  });
  return { pages: pages.map((p) => { const { sectionFirst, numberN, ...rest } = p; void sectionFirst; void numberN; return rest; }), anchors };
};

/** Lays out the whole document. Runs twice when page references need the final page numbers. */
export const layout = (doc: Doc, book: FontBook, override?: PageOverride): LayoutResult => {
  let r = pass(doc, book, override, null);
  const needsRefs = hasPageRefs(doc);
  if (needsRefs) {
    const labels = new Map<string, string>();
    for (const [name, pi] of r.anchors) labels.set(name, r.pages[pi].label);
    r = pass(doc, book, override, labels);
  }
  return { pages: r.pages, anchors: r.anchors };
};

const hasPageRefs = (doc: Doc) => {
  for (const s of doc.sections)
    for (const b of s.blocks) {
      const stackB: Block[] = [b];
      while (stackB.length) {
        const x = stackB.pop()!;
        if (x.t === 'p') {
          if (x.runs.some((r: Inline) => r.t === 'field' && r.code === 'PAGEREF')) return true;
        } else if (x.t === 'table') for (const row of x.rows) for (const c of row.cells) stackB.push(...c.blocks);
        else stackB.push(...x.blocks);
      }
    }
  return false;
};
