/*
 * HTML → document model. Used for .html files, for Markdown (after marked turns it into HTML) and
 * for text edited in the page. parse5 parses the way browsers do, so it runs in a Web Worker and in
 * Node. Inline styles and simple <style> rules (tag, .class, #id) are applied; pictures are taken
 * only from data: URLs or the document's own pictures. Nothing is fetched from the web.
 */
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { defaultPage, defaultPara, emptyDoc, warn, type Block, type Border, type Cell, type Doc, type Frame, type Inline, type Link, type NumFmt, type Para, type ParaProps, type Row, type RunProps, type Section, type SourceFormat, type Table } from './model';
import { imageSize, sniffImage, toHex } from './xml';

type Node = DefaultTreeAdapterMap['childNode'];
type El = DefaultTreeAdapterMap['element'];
type Parent = DefaultTreeAdapterMap['parentNode'];

export interface HtmlOptions {
  format?: SourceFormat;
  /** Pictures already in the document, used by <img data-id> (text edited in the page). */
  images?: Doc['images'];
  /** Base font and size; browsers use Times New Roman 12 pt. */
  font?: string;
  size?: number;
  /**
   * Text edited in the page: elements carry data-k, the key of the settings they had in the
   * document. Those settings are used as they are; only style values that changed since override them.
   */
  keep?: (key: string) => Kept | undefined;
  /** Spaces are kept as typed (text edited in the page, shown with white-space: pre-wrap). */
  keepSpaces?: boolean;
}

export interface Kept {
  /** The style attribute as it was written out. */
  style: string;
  pp?: ParaProps;
  rp?: RunProps;
  table?: Omit<Table, 'rows'> & { rows: Omit<Row, 'cells'>[] };
  cell?: Omit<Cell, 'blocks' | 'span' | 'vmerge'>;
  frame?: Omit<Frame, 'blocks'>;
}

/* ---------- CSS ---------- */

type Decls = Record<string, string>;

const parseDecls = (s: string | null | undefined): Decls => {
  const out: Decls = {};
  if (!s) return out;
  for (const part of s.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part
      .slice(i + 1)
      .replace(/!important/i, '')
      .trim();
    if (k && v) out[k] = v;
  }
  return out;
};

interface Rule {
  tag?: string;
  classes: string[];
  id?: string;
  weight: number;
  order: number;
  decls: Decls;
}

interface Sheet {
  rules: Rule[];
  page: Decls;
  /** Selectors too complex to apply (descendants, pseudo-classes). */
  skipped: number;
}

/** Simple selectors only (p, .c1, p.c1, #x, h1.title); others are skipped. */
const parseSheet = (css: string, sheet: Sheet) => {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  while (i < clean.length) {
    const open = clean.indexOf('{', i);
    if (open < 0) break;
    const sel = clean.slice(i, open).trim();
    if (sel.startsWith('@')) {
      // @page keeps its declarations; other at-rules (@media, @font-face…) are skipped whole
      let depth = 1;
      let j = open + 1;
      while (j < clean.length && depth) {
        if (clean[j] === '{') depth++;
        else if (clean[j] === '}') depth--;
        j++;
      }
      if (/^@page\b/i.test(sel)) Object.assign(sheet.page, parseDecls(clean.slice(open + 1, j - 1)));
      i = j;
      continue;
    }
    const close = clean.indexOf('}', open);
    if (close < 0) break;
    const decls = parseDecls(clean.slice(open + 1, close));
    for (const one of sel.split(',')) {
      const m = /^([a-z][a-z0-9]*|\*)?((?:\.[\w-]+)*)(#[\w-]+)?((?:\.[\w-]+)*)$/i.exec(one.trim());
      if (!m) {
        sheet.skipped++;
        continue;
      }
      const classes = (m[2] + m[4]).split('.').filter(Boolean);
      const tag = m[1] && m[1] !== '*' ? m[1].toLowerCase() : undefined;
      sheet.rules.push({ tag, classes, id: m[3]?.slice(1), weight: (m[3] ? 100 : 0) + classes.length * 10 + (tag ? 1 : 0), order: sheet.rules.length, decls });
    }
    i = close + 1;
  }
};

/* ---------- small helpers ---------- */

const attr = (el: El, name: string) => el.attrs.find((a) => a.name === name)?.value ?? null;
const isEl = (n: Node | Parent): n is El => 'tagName' in n;

/** A CSS length in points. `em` is the current font size; bare numbers are pixels (HTML attributes). */
const toPt = (v: string | null | undefined, em: number, pct?: number): number | null => {
  if (v == null) return null;
  const m = /^(-?[\d.]+)\s*(px|pt|pc|in|cm|mm|em|rem|ex|%)?$/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  switch ((m[2] ?? 'px').toLowerCase()) {
    case 'pt':
      return n;
    case 'pc':
      return n * 12;
    case 'in':
      return n * 72;
    case 'cm':
      return n * 28.3465;
    case 'mm':
      return n * 2.83465;
    case 'em':
      return n * em;
    case 'rem':
      return n * 12;
    case 'ex':
      return n * em * 0.5;
    case '%':
      return pct === undefined ? null : (n / 100) * pct;
    default:
      return n * 0.75;
  }
};

const FONT_SIZES: Record<string, number> = { 'xx-small': 7, 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 };
const LEGACY_SIZES = [0, 7.5, 10, 12, 13.5, 18, 24, 36];
const GENERIC: Record<string, string> = { serif: 'Times New Roman', 'sans-serif': 'Arial', monospace: 'Courier New', cursive: 'Comic Sans MS', fantasy: 'Impact', 'system-ui': 'Arial', 'ui-sans-serif': 'Arial', 'ui-serif': 'Times New Roman', 'ui-monospace': 'Courier New' };

const firstFamily = (v: string) => {
  for (const f of v.split(',')) {
    const name = f.trim().replace(/^["']|["']$/g, '');
    if (!name || name.startsWith('-')) continue;
    return GENERIC[name.toLowerCase()] ?? name;
  }
  return null;
};

const borderOf = (v: string | undefined, em: number): Border | null | undefined => {
  if (v === undefined) return undefined;
  if (/\b(none|hidden)\b/.test(v) || /^0(px|pt)?$/.test(v.trim())) return null;
  let w = 0.75;
  let color = '#000000';
  let style: Border['style'] = 'single';
  for (const part of v.split(/\s+(?![^(]*\))/)) {
    const len = toPt(part, em);
    if (len !== null) w = Math.max(0.25, len);
    else if (part === 'thin') w = 0.75;
    else if (part === 'medium') w = 2.25;
    else if (part === 'thick') w = 3.75;
    else if (part === 'dashed' || part === 'dotted' || part === 'double') style = part;
    else if (part === 'solid') style = 'single';
    else color = toHex(part) ?? color;
  }
  return { w, color, style };
};

/** Four values of a shorthand (margin: 1em 2em) as top, right, bottom, left. */
const sides = (v: string): [string, string, string, string] => {
  const p = v.trim().split(/\s+/);
  return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]];
};

const decodeDataUrl = (src: string): Uint8Array | null => {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src);
  if (!m) return null;
  try {
    if (m[2]) {
      const bin = atob(m[3].replace(/\s/g, ''));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new TextEncoder().encode(decodeURIComponent(m[3]));
  } catch {
    return null;
  }
};

const OL_TYPES: Record<string, NumFmt> = { '1': 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman' };
const CSS_LIST: Record<string, NumFmt> = { decimal: 'decimal', 'decimal-leading-zero': 'decimalZero', 'lower-alpha': 'lowerLetter', 'lower-latin': 'lowerLetter', 'upper-alpha': 'upperLetter', 'upper-latin': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman', none: 'none' };
const BULLET_CHARS = ['•', '◦', '▪'];
const CSS_BULLETS: Record<string, string> = { disc: '•', circle: '◦', square: '▪' };

const SKIP = new Set(['head', 'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'canvas', 'video', 'audio', 'select', 'button', 'input', 'textarea', 'map', 'title', 'meta', 'link']);
const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption', 'address', 'dl', 'dt', 'dd', 'center', 'hr', 'table', 'form', 'fieldset', 'details', 'summary', 'body', 'html', 'caption', 'legend', 'hgroup', 'menu']);

/* ---------- reader ---------- */

interface Ctx {
  doc: Doc;
  opts: HtmlOptions;
  sheet: Sheet;
  md: boolean;
  img: number;
  lists: number;
  /** A page break asked for after the previous block. */
  breakNext: boolean;
}

interface State {
  /** A paragraph turned into a heading in the page: its text takes the heading size. */
  headingSize?: number;
  rp: RunProps;
  pp: ParaProps;
  link?: Link;
  pre: boolean;
  /** Font size of the parent, for em units. */
  em: number;
  list?: { id: string; level: number };
}

const HEADINGS: Record<string, { size: number; before: number; after: number }> = {
  h1: { size: 2, before: 0.67, after: 0.67 },
  h2: { size: 1.5, before: 0.83, after: 0.83 },
  h3: { size: 1.17, before: 1, after: 1 },
  h4: { size: 1, before: 1.33, after: 1.33 },
  h5: { size: 0.83, before: 1.67, after: 1.67 },
  h6: { size: 0.67, before: 2.33, after: 2.33 },
};

/** Style rules for an element, low to high priority, then its own style attribute. */
const declsFor = (ctx: Ctx, el: El): Decls => {
  const tag = el.tagName;
  const classes = (attr(el, 'class') ?? '').split(/\s+/).filter(Boolean);
  const id = attr(el, 'id');
  const matched = ctx.sheet.rules.filter((r) => (!r.tag || r.tag === tag) && r.classes.every((c) => classes.includes(c)) && (!r.id || r.id === id) && (r.tag || r.classes.length || r.id));
  matched.sort((a, b) => a.weight - b.weight || a.order - b.order);
  const out: Decls = {};
  for (const r of matched) Object.assign(out, r.decls);
  Object.assign(out, parseDecls(attr(el, 'style')));
  return out;
};

/** Applies an element's tag defaults, attributes and CSS to the inherited state. */
const styled = (ctx: Ctx, el: El, st: State): State => {
  const tag = el.tagName;
  const key = attr(el, 'data-k');
  const kept = key ? ctx.opts.keep?.(key) : undefined;
  const rp: RunProps = kept?.rp ? { ...kept.rp } : { ...st.rp };
  const next: State = { ...st, rp, em: st.rp.size };
  const block = BLOCK.has(tag);
  // block properties do not pass to children the way inline ones do; each block starts afresh
  if (block) next.pp = kept?.pp ? { ...kept.pp } : { ...st.pp, before: 0, after: 0, first: 0, shade: undefined, borders: undefined, breakBefore: false, style: undefined, level: undefined, keepNext: undefined, list: undefined };
  if (block) next.headingSize = undefined;
  if (kept?.rp && st.headingSize) {
    rp.size = st.headingSize;
    rp.bold = true;
  }
  const pp = next.pp;
  const em = st.rp.size;
  if (kept?.pp && block) {
    // a paragraph turned into a heading in the page, or back
    const lvl = /^h[1-6]$/.test(tag) ? Number(tag[1]) - 1 : undefined;
    if (lvl !== kept.pp.level && (lvl !== undefined || tag === 'p')) {
      pp.level = lvl;
      pp.style = lvl === undefined ? undefined : `Heading ${lvl + 1}`;
      pp.keepNext = lvl !== undefined || undefined;
      if (lvl !== undefined) {
        rp.bold = true;
        rp.size = [20, 16, 13.5, 12, 11, 10.5][lvl];
        next.headingSize = rp.size;
      }
    }
  }

  if (!kept) switch (tag) {
    case 'b':
    case 'strong':
    case 'th':
      rp.bold = true;
      break;
    case 'i':
    case 'em':
    case 'cite':
    case 'var':
    case 'dfn':
    case 'address':
      rp.italic = true;
      break;
    case 'u':
    case 'ins':
      rp.underline = true;
      break;
    case 's':
    case 'del':
    case 'strike':
      rp.strike = true;
      break;
    case 'sup':
      rp.va = 'sup';
      break;
    case 'sub':
      rp.va = 'sub';
      break;
    case 'small':
      rp.size = em * 0.83;
      break;
    case 'big':
      rp.size = em * 1.2;
      break;
    case 'mark':
      rp.highlight = '#ffff00';
      break;
    case 'code':
    case 'kbd':
    case 'samp':
    case 'tt':
      rp.font = 'Courier New';
      rp.size = em * (ctx.md ? 0.9 : 1);
      if (ctx.md && !st.pre) rp.highlight = '#f1f1f1';
      break;
    case 'pre':
      rp.font = 'Courier New';
      rp.size = em * (ctx.md ? 0.9 : 1);
      next.pre = true;
      Object.assign(pp, { before: ctx.md ? 4 : em, after: ctx.md ? 10 : em, line: 1, lineRule: 'auto' as const });
      if (ctx.md) pp.shade = '#f5f5f5';
      break;
    case 'a':
      if (attr(el, 'href')) {
        const href = attr(el, 'href')!.trim();
        if (href.startsWith('#') && href.length > 1) next.link = { anchor: decodeURIComponent(href.slice(1)) };
        else if (/^(https?:|mailto:|ftp:|tel:)/i.test(href)) next.link = { url: href };
        if (next.link) {
          rp.color = '#0563c1';
          rp.underline = true;
        }
      }
      break;
    case 'p':
      Object.assign(pp, { before: ctx.md ? 0 : 0, after: ctx.md ? 8 : em * 0.75 });
      break;
    case 'blockquote':
      Object.assign(pp, { left: pp.left + (ctx.md ? 14 : 30), right: pp.right + (ctx.md ? 0 : 30), before: ctx.md ? 2 : em, after: ctx.md ? 10 : em });
      if (ctx.md) {
        rp.color = '#555555';
        pp.borders = { left: { w: 2.25, color: '#d0d0d0', space: 8 } };
      }
      break;
    case 'center':
      pp.align = 'center';
      break;
    case 'dt':
      rp.bold = true;
      break;
    case 'dd':
      pp.left += 30;
      pp.after = 4;
      break;
    case 'figcaption':
    case 'caption':
      rp.italic = true;
      rp.size = em * 0.9;
      pp.after = 6;
      break;
    case 'hr':
      pp.borders = { bottom: { w: 0.75, color: '#a0a0a0', space: 1 } };
      pp.after = 8;
      break;
  }
  const h = kept ? undefined : HEADINGS[tag];
  if (h) {
    const base = ctx.md ? ctx.opts.size ?? 11 : em;
    rp.size = ctx.md ? [0, 20, 16, 13.5, 12, 11, 10.5][Number(tag[1])] : em * h.size;
    rp.bold = true;
    pp.level = Number(tag[1]) - 1;
    pp.style = `Heading ${tag[1]}`;
    pp.keepNext = true;
    pp.before = ctx.md ? base * (tag === 'h1' ? 1.4 : 1.1) : rp.size * h.before;
    pp.after = ctx.md ? base * 0.45 : rp.size * h.after;
    if (ctx.md && (tag === 'h1' || tag === 'h2')) pp.borders = { bottom: { w: 0.5, color: '#d8d8d8', space: 3 } };
  }

  // legacy attributes
  const align = attr(el, 'align');
  if (align && block && /^(left|right|center|justify)$/i.test(align)) pp.align = align.toLowerCase() as ParaProps['align'];
  const dir = attr(el, 'dir');
  if (dir && block) pp.rtl = dir.toLowerCase() === 'rtl';
  if (tag === 'font') {
    const face = attr(el, 'face');
    if (face) rp.font = firstFamily(face) ?? rp.font;
    const c = toHex(attr(el, 'color'));
    if (c) rp.color = c;
    const size = attr(el, 'size');
    if (size) {
      const n = /^[+-]/.test(size) ? 3 + Number(size) : Number(size);
      if (n >= 1 && n <= 7) rp.size = LEGACY_SIZES[Math.round(n)];
    }
  }
  // CSS (for edited text: only what changed since it was written out)
  const d = declsFor(ctx, el);
  if (kept) {
    const was = parseDecls(kept.style);
    for (const k of Object.keys(d)) if (was[k] === d[k]) delete d[k];
  }
  if (d['font-size']) {
    const v = d['font-size'].toLowerCase();
    const n = FONT_SIZES[v] ?? (v === 'smaller' ? em * 0.83 : v === 'larger' ? em * 1.2 : toPt(v, em, em));
    if (n && n > 0) rp.size = Math.min(400, n);
  }
  const fs = rp.size;
  if (d.font) {
    // font: italic bold 12px/1.4 Georgia, serif
    const m = /(?:^|\s)([\d.]+(?:px|pt|em|rem|%))(?:\/(\S+))?\s+(.+)$/.exec(d.font);
    if (m) {
      const n = toPt(m[1], em, em);
      if (n) rp.size = n;
      rp.font = firstFamily(m[3]) ?? rp.font;
      if (/\bbold\b|\b[6-9]00\b/.test(d.font)) rp.bold = true;
      if (/\bitalic\b/.test(d.font)) rp.italic = true;
    }
  }
  if (d['font-family']) rp.font = firstFamily(d['font-family']) ?? rp.font;
  if (d['font-weight']) {
    const w = d['font-weight'];
    rp.bold = w === 'bold' || w === 'bolder' || Number(w) >= 600;
  }
  if (d['font-style']) rp.italic = /italic|oblique/.test(d['font-style']);
  const deco = d['text-decoration-line'] ?? d['text-decoration'];
  if (deco) {
    if (/none/.test(deco)) {
      rp.underline = false;
      rp.strike = false;
    }
    if (/underline/.test(deco)) rp.underline = true;
    if (/line-through/.test(deco)) rp.strike = true;
  }
  if (d.color) rp.color = toHex(d.color) ?? rp.color;
  const bg = toHex(d['background-color'] ?? (d.background && !/url\(/.test(d.background) ? d.background.split(/\s+/)[0] : undefined));
  if (bg && bg !== '#ffffff') {
    if (block && tag !== 'td' && tag !== 'th') pp.shade = bg;
    else if (tag !== 'td' && tag !== 'th' && tag !== 'tr' && tag !== 'table') rp.highlight = bg;
  }
  if (d['vertical-align'] === 'super') rp.va = 'sup';
  else if (d['vertical-align'] === 'sub') rp.va = 'sub';
  if (d['text-transform'] === 'uppercase') rp.caps = true;
  if (d['font-variant'] === 'small-caps' || d['font-variant-caps'] === 'small-caps') rp.smallCaps = true;

  if (block) {
    if (d['text-align']) {
      const a = d['text-align'].toLowerCase();
      pp.align = a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : a === 'justify' ? 'justify' : 'left';
    }
    if (d.direction) pp.rtl = d.direction === 'rtl';
    if (d.margin) {
      const [t, r, b, l] = sides(d.margin);
      pp.before = Math.max(0, toPt(t, fs) ?? pp.before);
      pp.after = Math.max(0, toPt(b, fs) ?? pp.after);
      pp.left = st.pp.left + Math.max(0, toPt(l, fs) ?? 0) + (tag === 'blockquote' ? pp.left - st.pp.left : 0);
      pp.right = st.pp.right + Math.max(0, toPt(r, fs) ?? 0);
    }
    if (d['margin-top']) pp.before = Math.max(0, toPt(d['margin-top'], fs) ?? pp.before);
    if (d['margin-bottom']) pp.after = Math.max(0, toPt(d['margin-bottom'], fs) ?? pp.after);
    if (d['margin-left']) pp.left = st.pp.left + Math.max(0, toPt(d['margin-left'], fs) ?? 0);
    if (d['margin-right']) pp.right = st.pp.right + Math.max(0, toPt(d['margin-right'], fs) ?? 0);
    if (d['padding-left'] && tag !== 'td' && tag !== 'th') pp.left += Math.max(0, toPt(d['padding-left'], fs) ?? 0);
    if (d['text-indent']) pp.first = toPt(d['text-indent'], fs) ?? 0;
    if (d['line-height']) {
      const v = d['line-height'];
      if (/^[\d.]+$/.test(v)) Object.assign(pp, { line: Math.max(0.5, Number(v) / 1.15), lineRule: 'auto' as const });
      else if (v.endsWith('%')) Object.assign(pp, { line: Math.max(0.5, parseFloat(v) / 115), lineRule: 'auto' as const });
      else {
        const n = toPt(v, fs);
        if (n) Object.assign(pp, { line: n, lineRule: 'atLeast' as const });
      }
    }
    if (/always|page|left|right/.test(d['page-break-before'] ?? d['break-before'] ?? '')) pp.breakBefore = true;
    if (/always|page|left|right/.test(d['page-break-after'] ?? d['break-after'] ?? '')) ctx.breakNext = true;
    if (/avoid/.test(d['page-break-inside'] ?? d['break-inside'] ?? '')) pp.keepLines = true;
    const b: NonNullable<ParaProps['borders']> = { ...(pp.borders ?? {}) };
    let any = false;
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const v = borderOf(d[`border-${side}`] ?? d.border, fs);
      if (v) {
        b[side] = v;
        any = true;
      } else if (v === null) delete b[side];
    }
    if (any || d.border || d['border-top'] || d['border-bottom']) pp.borders = Object.keys(b).length ? b : undefined;
  }
  return next;
};

class Builder {
  blocks: Block[] = [];
  cur: Para | null = null;
  /** Paragraphs written as their own element (<p><br></p>): kept even when empty. */
  explicit = new WeakSet<Para>();
  constructor(private ctx: Ctx) {}

  /** The paragraph that inline content goes into, started with the given block state. */
  para(st: State): Para {
    if (!this.cur) {
      const pp = { ...st.pp };
      if (this.ctx.breakNext) {
        pp.breakBefore = true;
        this.ctx.breakNext = false;
      }
      this.cur = { t: 'p', pp, runs: [], mark: { ...st.rp } };
      this.blocks.push(this.cur);
    }
    return this.cur;
  }

  /** Ends the paragraph: trims trailing spaces and drops one that holds only spaces. */
  end() {
    const p = this.cur;
    if (!p) return;
    this.cur = null;
    // a line break at the very end of a block does not make a line (browsers add one to empty lines)
    if (p.runs.at(-1)?.t === 'br' && (p.runs.at(-1) as { kind: string }).kind === 'line') p.runs.pop();
    for (let i = p.runs.length - 1; i >= 0 && !this.ctx.opts.keepSpaces; i--) {
      const r = p.runs[i];
      if (r.t !== 'text') break;
      r.text = r.text.replace(/[ ]+$/, '');
      if (r.text) break;
      p.runs.splice(i, 1);
    }
    const visible = p.runs.some((r) => r.t !== 'anchor' && (r.t !== 'text' || r.text.length));
    const marked = !!p.pp.list || !!p.pp.borders || p.pp.breakBefore;
    if (!visible && !marked && !p.runs.length && !this.explicit.has(p)) this.blocks.splice(this.blocks.indexOf(p), 1);
  }

  text(raw: string, st: State) {
    let s = raw;
    if (this.ctx.opts.keepSpaces && !st.pre) {
      s = s.replace(/[\r\n]+/g, ' ');
      if (s) this.push(s, st);
      return;
    }
    if (!st.pre) {
      s = s.replace(/[\t\n\r\f ]+/g, ' ');
      const prev = this.cur?.runs.at(-1);
      const atStart = !this.cur || !this.cur.runs.some((r) => r.t !== 'anchor');
      if ((atStart || (prev?.t === 'text' && prev.text.endsWith(' ')) || prev?.t === 'br') && s.startsWith(' ')) s = s.slice(1);
      if (!s) return;
      this.push(s, st);
      return;
    }
    // preformatted: keep spaces, lines and tabs
    const lines = s.replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, i) => {
      if (i > 0) this.para(st).runs.push({ t: 'br', kind: 'line' });
      const parts = line.split('\t');
      parts.forEach((part, j) => {
        if (j > 0) this.para(st).runs.push({ t: 'tab', p: { ...st.rp }, link: st.link });
        if (part) this.push(part.replace(/ /g, '\u00a0'), st);
      });
    });
  }

  private push(s: string, st: State) {
    const p = this.para(st);
    const prev = p.runs.at(-1);
    if (prev?.t === 'text' && sameRun(prev.p, st.rp) && sameLink(prev.link, st.link)) prev.text += s;
    else p.runs.push({ t: 'text', text: s, p: { ...st.rp }, ...(st.link && { link: st.link }) });
  }

  inline(i: Inline, st: State) {
    this.para(st).runs.push(i);
  }
}

const sameRun = (a: RunProps, b: RunProps) => {
  const ka = Object.keys(a) as (keyof RunProps)[];
  const kb = Object.keys(b) as (keyof RunProps)[];
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};
const sameLink = (a?: Link, b?: Link) => (!a && !b) || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

const children = (n: Parent): Node[] => ('content' in n && n.nodeName === 'template' ? [] : n.childNodes);

const walk = (ctx: Ctx, parent: Parent, st: State, out: Builder) => {
  for (const n of children(parent)) {
    if (n.nodeName === '#text') {
      out.text((n as DefaultTreeAdapterMap['textNode']).value, st);
      continue;
    }
    if (!isEl(n)) continue;
    const tag = n.tagName;
    if (SKIP.has(tag)) continue;
    if (tag === 'svg' || tag === 'math') {
      warn(ctx.doc, tag === 'svg' ? 'Drawings made with SVG code are left out.' : 'Equations are shown as plain text.');
      if (tag === 'math') walk(ctx, n, st, out);
      continue;
    }
    // pieces the page editor writes for things that are not plain text
    if (attr(n, 'data-marker') !== null) continue;
    if (attr(n, 'data-anchor')) {
      out.inline({ t: 'anchor', name: attr(n, 'data-anchor')! }, st);
      continue;
    }
    const s = styled(ctx, n, st);
    if (attr(n, 'data-tab') !== null) {
      out.inline({ t: 'tab', p: { ...s.rp }, ...(s.link && { link: s.link }) }, s);
      continue;
    }
    const field = attr(n, 'data-field');
    if (field === 'PAGE' || field === 'NUMPAGES' || field === 'SECTIONPAGES' || field === 'PAGEREF') {
      const arg = attr(n, 'data-arg');
      out.inline({ t: 'field', code: field, ...(arg && { arg }), fallback: attr(n, 'data-fallback') ?? textOf(n), p: { ...s.rp }, ...(s.link && { link: s.link }) }, s);
      continue;
    }
    if (attr(n, 'data-note')) {
      const kind = attr(n, 'data-kind') === 'end' ? 'end' : 'foot';
      out.inline({ t: 'note', id: attr(n, 'data-note')!, kind, label: textOf(n), p: { ...s.rp } }, s);
      continue;
    }
    if (tag === 'br' && attr(n, 'data-page') !== null) {
      out.inline({ t: 'br', kind: 'page' }, s);
      continue;
    }
    if (attr(n, 'data-break') !== null) {
      out.end();
      ctx.breakNext = true;
      continue;
    }
    const d = declsFor(ctx, n);
    if (d.display === 'none' || attr(n, 'hidden') !== null) continue;
    const id = attr(n, 'id') ?? (tag === 'a' ? attr(n, 'name') : null);
    const keptFrame = attr(n, 'data-k') ? ctx.opts.keep?.(attr(n, 'data-k')!)?.frame : undefined;
    if (keptFrame) {
      out.end();
      const b = new Builder(ctx);
      walk(ctx, n, s, b);
      b.end();
      out.blocks.push({ ...keptFrame, t: 'frame', blocks: b.blocks });
      continue;
    }

    if (tag === 'br') {
      out.inline({ t: 'br', kind: 'line' }, s);
      continue;
    }
    if (tag === 'img') {
      const im = image(ctx, n, s);
      if (im) out.inline(im, s);
      continue;
    }
    if (tag === 'table') {
      out.end();
      const t = table(ctx, n, s);
      if (t) out.blocks.push(t);
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      out.end();
      list(ctx, n, s, out);
      out.end();
      continue;
    }
    if (tag === 'hr') {
      out.end();
      out.para(s);
      out.end();
      continue;
    }
    const block = BLOCK.has(tag) || /^(block|list-item|flex|grid|table)$/.test(d.display ?? '');
    if (block) {
      out.end();
      if (id) out.inline({ t: 'anchor', name: id }, s);
      walk(ctx, n, s, out);
      // an empty block element still takes its own line (<p></p>, <p><br></p>)
      const onlyBreak = n.childNodes.every((c) => (isEl(c) && c.tagName === 'br') || (c.nodeName === '#text' && !(c as DefaultTreeAdapterMap['textNode']).value.trim()));
      if ((tag === 'p' || /^h[1-6]$/.test(tag) || (tag === 'div' && ctx.opts.keep)) && onlyBreak) {
        if (!out.cur) out.para(s);
        out.explicit.add(out.cur!);
      }
      out.end();
      continue;
    }
    if (id) out.inline({ t: 'anchor', name: id }, s);
    walk(ctx, n, s, out);
  }
};

const image = (ctx: Ctx, el: El, st: State): Inline | null => {
  const src = attr(el, 'src') ?? '';
  const known = attr(el, 'data-id');
  let id: string | null = null;
  if (known && ctx.opts.images?.[known]) {
    id = known;
    ctx.doc.images[id] = ctx.opts.images[known];
  } else if (src.startsWith('data:')) {
    const bytes = decodeDataUrl(src);
    if (bytes?.length) {
      id = `html-img-${++ctx.img}`;
      ctx.doc.images[id] = { bytes, mime: sniffImage(bytes) };
    }
  } else if (src) {
    warn(ctx.doc, 'Pictures linked from the web or your computer are left out: they are not downloaded, so your file stays private. Pictures saved inside the file are kept.');
  }
  if (!id) return null;
  const d = declsFor(ctx, el);
  const nat = imageSize(ctx.doc.images[id]);
  let w = toPt(d.width ?? attr(el, 'width'), st.em);
  let h = toPt(d.height ?? attr(el, 'height'), st.em);
  const nw = nat ? nat.w * 0.75 : 150;
  const nh = nat ? nat.h * 0.75 : 100;
  if (w && !h) h = (w * nh) / nw;
  else if (h && !w) w = (h * nw) / nh;
  const alt = attr(el, 'alt') ?? undefined;
  return { t: 'img', id, w: w ?? nw, h: h ?? nh, ...(st.link && { link: st.link }), ...(alt && { alt }) };
};

const list = (ctx: Ctx, el: El, st: State, out: Builder) => {
  const ordered = el.tagName === 'ol';
  const level = st.list ? st.list.level + 1 : 0;
  const d = declsFor(ctx, el);
  const styleType = (d['list-style-type'] ?? d['list-style'] ?? '').split(/\s+/)[0];
  let id: string;
  if (ordered) {
    id = `html-ol-${++ctx.lists}`;
    const fmt = CSS_LIST[styleType] ?? OL_TYPES[attr(el, 'type') ?? '1'] ?? 'decimal';
    const start = Number(attr(el, 'start') ?? 1) || 1;
    ctx.doc.numbering[id] = { levels: Array.from({ length: 9 }, (_, l) => ({ fmt: l === level ? fmt : 'decimal', text: `%${l + 1}.`, start: l === level ? start : 1 })) };
  } else {
    id = `html-ul-${++ctx.lists}`;
    const bullet = CSS_BULLETS[styleType] ?? (styleType === 'none' ? '' : BULLET_CHARS[level % 3]);
    ctx.doc.numbering[id] = { levels: Array.from({ length: 9 }, () => ({ fmt: bullet ? 'bullet' : 'none', text: bullet, start: 1, p: { font: 'Arial' } })) };
  }
  const indent = ctx.md ? 22 : 30;
  const left = st.pp.left + indent;
  const first = out.blocks.length;
  for (const li of el.childNodes) {
    if (!isEl(li)) {
      if (li.nodeName === '#text' && (li as DefaultTreeAdapterMap['textNode']).value.trim()) out.text((li as DefaultTreeAdapterMap['textNode']).value, st);
      continue;
    }
    if (li.tagName === 'ul' || li.tagName === 'ol') {
      list(ctx, li, { ...st, list: { id, level }, pp: { ...st.pp, left } }, out);
      continue;
    }
    if (li.tagName !== 'li') continue;
    const s = styled(ctx, li, { ...st, list: { id, level } });
    s.pp = { ...s.pp, left: Math.max(left, s.pp.left + indent), first: -Math.min(indent, 18), after: ctx.md ? 3 : 0, list: { id, level } };
    const value = Number(attr(li, 'value'));
    if (ordered && value > 0 && out.blocks.length === first) ctx.doc.numbering[id].levels[level].start = value;
    const before = out.blocks.length;
    out.end();
    out.para(s);
    // later paragraphs in the same item line up with its text, without a marker
    const inner: State = { ...s, pp: { ...s.pp, list: undefined, first: 0 }, list: { id, level } };
    walkItem(ctx, li, s, inner, out);
    out.end();
    if (out.blocks.length === before) {
      out.para(s);
      out.end();
    }
  }
  // space after the whole list, like a paragraph
  const last = out.blocks.at(-1);
  if (level === 0 && last && last.t === 'p' && out.blocks.length > first) last.pp = { ...last.pp, after: Math.max(last.pp.after, ctx.md ? 8 : st.rp.size) };
};

/** An item's own text goes into its marker paragraph; blocks inside it follow, indented. */
const walkItem = (ctx: Ctx, li: El, first: State, rest: State, out: Builder) => {
  let started = false;
  for (const n of li.childNodes) {
    if (isEl(n) && (BLOCK.has(n.tagName) || n.tagName === 'table')) {
      if (n.tagName === 'p' && !started) {
        // a loose list (<li><p>…</p></li>) keeps its text on the marker line
        const s = styled(ctx, n, first);
        walk(ctx, n, { ...s, pp: first.pp }, out);
        started = true;
        continue;
      }
      if (n.tagName === 'ul' || n.tagName === 'ol') {
        out.end();
        list(ctx, n, { ...rest, list: first.list, pp: { ...rest.pp, left: first.pp.left - (ctx.md ? 22 : 30) } }, out);
        continue;
      }
      out.end();
      walk(ctx, { ...li, childNodes: [n] } as El, rest, out);
      started = true;
      continue;
    }
    started = true;
    walk(ctx, { ...li, childNodes: [n] } as El, first, out);
  }
};

const table = (ctx: Ctx, el: El, st: State): Table | null => {
  const rowsEl: { tr: El; header: boolean }[] = [];
  const caption: El[] = [];
  const collect = (p: El, header: boolean) => {
    for (const c of p.childNodes) {
      if (!isEl(c)) continue;
      if (c.tagName === 'tr') rowsEl.push({ tr: c, header });
      else if (c.tagName === 'thead') collect(c, true);
      else if (c.tagName === 'tbody' || c.tagName === 'tfoot') collect(c, false);
      else if (c.tagName === 'caption') caption.push(c);
    }
  };
  collect(el, false);
  if (!rowsEl.length) return null;
  const d = declsFor(ctx, el);
  const borderAttr = attr(el, 'border');
  const tableBorder = borderOf(d.border, st.em);
  const lines = ctx.md || (borderAttr !== null && borderAttr !== '0') || !!tableBorder;
  const line: Border | null = lines ? (tableBorder ?? { w: 0.5, color: ctx.md ? '#c8c8c8' : '#808080' }) : null;
  const pad = toPt(attr(el, 'cellpadding'), st.em) ?? (ctx.md ? 4 : 1.5);

  // rows of cells on a grid, with row spans carried down
  const carry: { left: number; span: number; cell: Cell }[] = [];
  const rows: Row[] = [];
  let ncols = 0;
  const widths: (number | null)[] = [];
  const pctWidths: (number | null)[] = [];
  for (const { tr, header } of rowsEl) {
    const rs = styled(ctx, tr, st);
    const cells: Cell[] = [];
    let col = 0;
    const take = () => {
      for (;;) {
        const c = carry[col];
        if (!c || c.left <= 0) return;
        cells.push({ ...c.cell, blocks: [], vmerge: 'continue' });
        c.left--;
        col += c.span;
      }
    };
    for (const td of tr.childNodes) {
      if (!isEl(td) || (td.tagName !== 'td' && td.tagName !== 'th')) continue;
      take();
      const span = Math.max(1, Math.min(50, Number(attr(td, 'colspan')) || 1));
      const rowspan = Math.max(1, Math.min(500, Number(attr(td, 'rowspan')) || 1));
      const cs = styled(ctx, td, rs);
      const cd = declsFor(ctx, td);
      cs.pp = { ...cs.pp, left: 0, right: 0, first: 0, before: 0, after: 0 };
      // cells are not blocks to styled(), so their alignment is read here
      const cellAlign = (cd['text-align'] ?? attr(td, 'align') ?? attr(tr, 'align') ?? '').toLowerCase();
      if (/^(left|right|center|justify)$/.test(cellAlign)) cs.pp.align = cellAlign as ParaProps['align'];
      else if (td.tagName === 'th') cs.pp.align = ctx.md ? 'left' : 'center';
      const b = new Builder(ctx);
      walk(ctx, td, cs, b);
      b.end();
      if (!b.blocks.length) {
        b.para(cs);
        b.end();
      }
      const shade = toHex(cd['background-color'] ?? attr(td, 'bgcolor') ?? declsFor(ctx, tr)['background-color'] ?? attr(tr, 'bgcolor')) ?? (ctx.md && td.tagName === 'th' ? '#f3f3f3' : undefined);
      const borders: Cell['borders'] = { top: line, bottom: line, left: line, right: line };
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const v = borderOf(cd[`border-${side}`] ?? cd.border, cs.em);
        if (v !== undefined) borders[side] = v;
      }
      const cellPad = cd.padding ? sides(cd.padding).map((v) => toPt(v, cs.em) ?? pad) : [pad, pad + 3, pad, pad + 3];
      const valign = (cd['vertical-align'] ?? attr(td, 'valign') ?? 'top').toLowerCase();
      const keptCell = attr(td, 'data-k') ? ctx.opts.keep?.(attr(td, 'data-k')!)?.cell : undefined;
      const cell: Cell = keptCell ? { ...keptCell, blocks: b.blocks, span, ...(rowspan > 1 && { vmerge: 'restart' as const }) } : {
        blocks: b.blocks,
        span,
        ...(rowspan > 1 && { vmerge: 'restart' as const }),
        ...(shade && { shade }),
        borders,
        valign: valign === 'middle' || valign === 'center' ? 'center' : valign === 'bottom' ? 'bottom' : 'top',
        margins: { top: cellPad[0], right: cellPad[1], bottom: cellPad[2], left: cellPad[3] },
      };
      cells.push(cell);
      const w = cd.width ?? attr(td, 'width');
      if (span === 1 && w) {
        if (w.trim().endsWith('%')) pctWidths[col] ??= parseFloat(w) / 100;
        else widths[col] ??= toPt(w, cs.em);
      }
      if (rowspan > 1) carry[col] = { left: rowspan - 1, span, cell };
      col += span;
    }
    take();
    ncols = Math.max(ncols, col);
    rows.push({ cells, ...(header && { header: true }) });
  }
  if (!ncols) return null;
  // the text width of the page decides absolute widths later; columns are shares of it here
  const total = 451;
  const tableW = d.width ?? attr(el, 'width');
  const pct = tableW?.trim().endsWith('%') ? Math.min(1, parseFloat(tableW) / 100) : undefined;
  const abs = tableW && !pct ? toPt(tableW, st.em) : null;
  const cols: number[] = [];
  const known = Array.from({ length: ncols }, (_, i) => (pctWidths[i] ? pctWidths[i]! * total : widths[i] ?? null));
  const used = known.reduce<number>((a, b) => a + (b ?? 0), 0);
  const free = known.filter((k) => k === null).length;
  const width = abs ?? total;
  for (let i = 0; i < ncols; i++) cols.push(known[i] ?? Math.max(18, (width - used) / Math.max(1, free)));
  const t: Table = { t: 'table', cols, rows, align: attr(el, 'align') === 'center' || /auto/.test(d['margin-left'] ?? d.margin ?? '') ? 'center' : attr(el, 'align') === 'right' ? 'right' : 'left', indent: st.pp.left };
  if (!abs) t.widthPct = pct ?? 1;
  // a table edited in the page keeps its own columns and rows while its shape is the same
  const keptTable = attr(el, 'data-k') ? ctx.opts.keep?.(attr(el, 'data-k')!)?.table : undefined;
  if (keptTable) {
    if (keptTable.cols.length === ncols) t.cols = [...keptTable.cols];
    t.align = keptTable.align;
    t.indent = keptTable.indent;
    if (keptTable.widthPct) t.widthPct = keptTable.widthPct;
    else if (keptTable.cols.length === ncols) delete t.widthPct;
    rows.forEach((r, i) => {
      const kr = keptTable.rows[i];
      if (kr) Object.assign(r, { ...kr, header: kr.header ?? r.header });
    });
  }
  if (caption.length) {
    // the caption goes above the table, as browsers show it
    const b = new Builder(ctx);
    for (const c of caption) {
      const cs = styled(ctx, c, st);
      cs.pp.align = 'center';
      walk(ctx, c, cs, b);
      b.end();
    }
    rows.unshift({ cells: [{ blocks: b.blocks, span: ncols, borders: {}, valign: 'top', margins: { top: 0, right: 0, bottom: 4, left: 0 } }] });
  }
  return t;
};

/** Page size and margins from CSS @page (size: A4 landscape; margin: 2cm). */
const pageFrom = (decls: Decls) => {
  const page = defaultPage();
  const size = decls.size?.toLowerCase();
  if (size) {
    const named: Record<string, [number, number]> = { a3: [841.89, 1190.55], a4: [595.28, 841.89], a5: [419.53, 595.28], b5: [498.9, 708.66], letter: [612, 792], legal: [612, 1008] };
    const parts = size.split(/\s+/);
    const n = parts.find((p) => named[p]);
    if (n) [page.w, page.h] = named[n];
    const lens = parts.map((p) => toPt(p, 12)).filter((v): v is number => v !== null && v > 0);
    if (lens.length === 2) [page.w, page.h] = lens;
    else if (lens.length === 1) page.w = page.h = lens[0];
    if (parts.includes('landscape') && page.w < page.h) [page.w, page.h] = [page.h, page.w];
    if (parts.includes('portrait') && page.w > page.h) [page.w, page.h] = [page.h, page.w];
  }
  if (decls.margin) {
    const [t, r, b, l] = sides(decls.margin).map((v) => toPt(v, 12));
    if (t !== null) page.top = t;
    if (r !== null) page.right = r;
    if (b !== null) page.bottom = b;
    if (l !== null) page.left = l;
  }
  return page;
};

const find = (n: Parent, tag: string): El | null => {
  for (const c of n.childNodes) {
    if (!isEl(c)) continue;
    if (c.tagName === tag) return c;
    const f = find(c, tag);
    if (f) return f;
  }
  return null;
};

const textOf = (n: Parent): string => n.childNodes.map((c) => (c.nodeName === '#text' ? (c as DefaultTreeAdapterMap['textNode']).value : isEl(c) ? textOf(c) : '')).join('');

export const parseHtml = (html: string, opts: HtmlOptions = {}): Doc => {
  const format = opts.format ?? 'html';
  const doc = emptyDoc(format);
  const tree = parse(html);
  const sheet: Sheet = { rules: [], page: {}, skipped: 0 };
  const collectStyles = (n: Parent) => {
    for (const c of n.childNodes) {
      if (!isEl(c)) continue;
      if (c.tagName === 'style') parseSheet(textOf(c), sheet);
      else if (c.tagName !== 'script') collectStyles(c);
    }
  };
  collectStyles(tree);
  const ctx: Ctx = { doc, opts, sheet, md: format === 'md', img: 0, lists: 0, breakNext: false };
  const title = find(tree, 'title');
  if (title) doc.meta.title = textOf(title).trim();
  const metaTag = (name: string) => {
    const walkMeta = (n: Parent): string | null => {
      for (const c of n.childNodes) {
        if (!isEl(c)) continue;
        if (c.tagName === 'meta' && attr(c, 'name')?.toLowerCase() === name) return attr(c, 'content');
        const f = walkMeta(c);
        if (f) return f;
      }
      return null;
    };
    return walkMeta(tree) ?? '';
  };
  doc.meta.author = metaTag('author');
  doc.meta.subject = metaTag('description');
  doc.meta.keywords = metaTag('keywords');

  const body = find(tree, 'body') ?? tree;
  const base: State = { rp: { font: opts.font ?? (ctx.md ? 'Calibri' : 'Times New Roman'), size: opts.size ?? (ctx.md ? 11 : 12) }, pp: defaultPara({ after: 0, line: ctx.md ? 1.15 : 1.0 }), pre: false, em: opts.size ?? 12 };
  const st = isEl(body) ? styled(ctx, body, base) : base;
  st.pp = { ...st.pp, before: 0, after: 0 };
  const out = new Builder(ctx);
  walk(ctx, body, st, out);
  out.end();
  const section: Section = { page: pageFrom(sheet.page), blocks: out.blocks, headers: {}, footers: {}, titlePg: false, start: 'next' };
  if (!section.blocks.length) section.blocks.push({ t: 'p', pp: defaultPara(), runs: [], mark: { ...st.rp } });
  doc.sections.push(section);
  if (sheet.skipped) warn(doc, 'Some style rules (for example nested selectors) were left out; simple ones were applied.');
  return doc;
};
