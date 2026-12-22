/*
 * OpenDocument text (.odt, LibreOffice and others) → document model. Reads styles with their
 * inheritance, page layouts and section changes, headers and footers, lists, tables with merged
 * cells, pictures, text boxes, links, bookmarks, page fields, notes, the saved table of contents
 * and fonts embedded in the file.
 */
import { unzipSync } from 'fflate';
import { defaultPage, defaultPara, emptyDoc, warn, type Block, type Border, type Cell, type Doc, type HeaderSet, type Inline, type Link, type ListLevel, type NumFmt, type Para, type ParaProps, type Row, type RunProps, type Section, type TabStop, type Table } from './model';
import { all, attr, kid, kids, localName, parseXml, sniffImage, text, toHex, type El } from './xml';

/* ---------- lengths and properties ---------- */

const len = (v: string | null | undefined, em = 12): number | null => {
  if (!v) return null;
  const m = /^(-?[\d.]+)\s*(cm|mm|in|inch|pt|pc|px|em|%)?$/.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case 'cm':
      return n * 28.3465;
    case 'mm':
      return n * 2.83465;
    case 'in':
    case 'inch':
      return n * 72;
    case 'pc':
      return n * 12;
    case 'px':
      return n * 0.75;
    case 'em':
      return n * em;
    case '%':
      return null;
    default:
      return n;
  }
};

const borderOf = (v: string | null): Border | null | undefined => {
  if (v === null) return undefined;
  if (/none|hidden/.test(v)) return null;
  const parts = v.split(/\s+/);
  let w = 0.5;
  let color = '#000000';
  let style: Border['style'] = 'single';
  for (const p of parts) {
    const l = len(p);
    if (l !== null) w = Math.max(0.25, l);
    else if (p === 'double' || p === 'dashed' || p === 'dotted') style = p;
    else color = toHex(p) ?? color;
  }
  return { w, color, style };
};

interface StyleDef {
  el?: El;
  name: string;
  display?: string;
  family: string;
  parent?: string;
  text?: El | null;
  para?: El | null;
  cell?: El | null;
  table?: El | null;
  column?: El | null;
  row?: El | null;
  graphic?: El | null;
  master?: string;
  listStyle?: string;
  outline?: number;
}

const readStyle = (el: El): StyleDef => ({
  el,
  name: attr(el, 'name') ?? '',
  display: attr(el, 'display-name') ?? undefined,
  family: attr(el, 'family') ?? 'paragraph',
  parent: attr(el, 'parent-style-name') ?? undefined,
  text: kid(el, 'text-properties'),
  para: kid(el, 'paragraph-properties'),
  cell: kid(el, 'table-cell-properties'),
  table: kid(el, 'table-properties'),
  column: kid(el, 'table-column-properties'),
  row: kid(el, 'table-row-properties'),
  graphic: kid(el, 'graphic-properties'),
  master: attr(el, 'master-page-name') ?? undefined,
  listStyle: attr(el, 'list-style-name') ?? undefined,
  outline: attr(el, 'default-outline-level') ? Number(attr(el, 'default-outline-level')) : undefined,
});

interface Ctx {
  doc: Doc;
  files: Record<string, Uint8Array>;
  named: Map<string, StyleDef>;
  /** Automatic styles of the part being read (content.xml or styles.xml). */
  auto: Map<string, StyleDef>;
  defaults: Map<string, StyleDef>;
  fontFaces: Map<string, string>;
  listStyles: Map<string, El>;
  pageLayouts: Map<string, El>;
  masters: Map<string, El>;
  /** List instance counters: list style → numbering id in use. */
  lastList: Map<string, string>;
  lists: number;
  notes: { foot: number; end: number };
  frames: number;
}

const styleOf = (ctx: Ctx, name: string | null | undefined, family: string): StyleDef | undefined => {
  if (!name) return undefined;
  const a = ctx.auto.get(`${family}:${name}`);
  return a ?? ctx.named.get(`${family}:${name}`);
};

/** The chain from the family default to the style itself. */
const chain = (ctx: Ctx, name: string | null | undefined, family: string): StyleDef[] => {
  const out: StyleDef[] = [];
  let s = styleOf(ctx, name, family);
  const seen = new Set<string>();
  while (s && !seen.has(s.name)) {
    seen.add(s.name);
    out.unshift(s);
    s = s.parent ? ctx.named.get(`${family}:${s.parent}`) : undefined;
  }
  const d = ctx.defaults.get(family);
  if (d) out.unshift(d);
  return out;
};

const applyText = (ctx: Ctx, t: El | null | undefined, rp: RunProps & { hidden?: boolean }) => {
  if (!t) return;
  const size = attr(t, 'font-size');
  if (size) {
    if (size.endsWith('%')) rp.size = (rp.size * parseFloat(size)) / 100;
    else rp.size = len(size, rp.size) ?? rp.size;
  }
  const fname = attr(t, 'font-name');
  const family = (fname && ctx.fontFaces.get(fname)) ?? attr(t, 'font-family')?.replace(/^['"]|['"]$/g, '');
  if (family) rp.font = family;
  const ea = attr(t, 'font-name-asian');
  if (ea) rp.fontEA = ctx.fontFaces.get(ea) ?? ea;
  const cs = attr(t, 'font-name-complex');
  if (cs) rp.fontCS = ctx.fontFaces.get(cs) ?? cs;
  const w = attr(t, 'font-weight');
  if (w) rp.bold = w === 'bold' || Number(w) >= 600;
  const st = attr(t, 'font-style');
  if (st) rp.italic = st === 'italic' || st === 'oblique';
  const ul = attr(t, 'text-underline-style');
  if (ul) rp.underline = ul !== 'none';
  const lt = attr(t, 'text-line-through-style');
  if (lt) rp.strike = lt !== 'none';
  const color = attr(t, 'color');
  if (color) rp.color = toHex(color) ?? rp.color;
  const bg = attr(t, 'background-color');
  if (bg) rp.highlight = toHex(bg) ?? undefined;
  const pos = attr(t, 'text-position');
  if (pos) {
    const first = pos.split(/\s+/)[0];
    rp.va = first === 'super' || parseFloat(first) > 0 ? 'sup' : first === 'sub' || parseFloat(first) < 0 ? 'sub' : undefined;
  }
  const tt = attr(t, 'text-transform');
  if (tt) rp.caps = tt === 'uppercase';
  const fv = attr(t, 'font-variant');
  if (fv) rp.smallCaps = fv === 'small-caps';
  const disp = attr(t, 'display');
  if (disp) rp.hidden = disp === 'none';
};

const applyPara = (p: El | null | undefined, pp: ParaProps, em: number) => {
  if (!p) return;
  const a = attr(p, 'text-align');
  if (a) pp.align = a === 'center' ? 'center' : a === 'end' || a === 'right' ? 'right' : a === 'justify' ? 'justify' : 'left';
  const margin = len(attr(p, 'margin'));
  if (margin !== null) pp.left = pp.right = pp.before = pp.after = margin;
  const set = (k: 'left' | 'right' | 'before' | 'after' | 'first', name: string) => {
    const v = len(attr(p, name), em);
    if (v !== null) pp[k] = v;
  };
  set('left', 'margin-left');
  set('right', 'margin-right');
  set('before', 'margin-top');
  set('after', 'margin-bottom');
  set('first', 'text-indent');
  const lh = attr(p, 'line-height');
  if (lh) {
    if (lh.endsWith('%')) Object.assign(pp, { line: parseFloat(lh) / 100, lineRule: 'auto' });
    else if (lh !== 'normal') {
      const v = len(lh);
      if (v) Object.assign(pp, { line: v, lineRule: 'exact' });
    }
  }
  const least = len(attr(p, 'line-height-at-least'));
  if (least) Object.assign(pp, { line: least, lineRule: 'atLeast' });
  if (attr(p, 'break-before') === 'page') pp.breakBefore = true;
  if (attr(p, 'keep-with-next') === 'always') pp.keepNext = true;
  if (attr(p, 'keep-together') === 'always') pp.keepLines = true;
  const bg = attr(p, 'background-color');
  if (bg) pp.shade = toHex(bg) ?? undefined;
  const wm = attr(p, 'writing-mode');
  if (wm) pp.rtl = wm.startsWith('rl');
  const borders: NonNullable<ParaProps['borders']> = { ...(pp.borders ?? {}) };
  let changed = false;
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const v = borderOf(attr(p, `border-${side}`) ?? attr(p, 'border'));
    if (v === undefined) continue;
    changed = true;
    if (v) borders[side] = { ...v, space: len(attr(p, `padding-${side}`) ?? attr(p, 'padding')) ?? 0 };
    else delete borders[side];
  }
  if (changed) pp.borders = Object.keys(borders).length ? borders : undefined;
  const stops = kid(p, 'tab-stops');
  if (stops) {
    const tabs: TabStop[] = [];
    for (const t of kids(stops, 'tab-stop')) {
      const pos = len(attr(t, 'position'));
      if (pos === null) continue;
      const type = attr(t, 'type');
      const leader = attr(t, 'leader-text');
      tabs.push({ pos: pos + pp.left, align: type === 'center' ? 'center' : type === 'right' ? 'right' : type === 'char' ? 'decimal' : 'left', ...(leader === '.' && { leader: 'dot' as const }), ...(leader === '-' && { leader: 'hyphen' as const }), ...(leader === '_' && { leader: 'underscore' as const }) });
    }
    pp.tabs = tabs;
  }
};

/** Run and paragraph settings of a paragraph style. */
const paraStyle = (ctx: Ctx, name: string | null) => {
  const rp: RunProps & { hidden?: boolean } = { font: 'Liberation Serif', size: 12 };
  const pp = defaultPara({ after: 0, line: 1 });
  let level: number | undefined;
  let display: string | undefined;
  let master: string | undefined;
  let listStyle: string | undefined;
  for (const s of chain(ctx, name, 'paragraph')) {
    applyText(ctx, s.text, rp);
    applyPara(s.para, pp, rp.size);
    if (s.outline !== undefined) level = s.outline - 1;
    if (s.display || s.name) display = s.display ?? s.name;
    if (s.listStyle) listStyle = s.listStyle;
  }
  const own = styleOf(ctx, name, 'paragraph');
  if (own?.master) master = own.master;
  if (display) pp.style = display.replace(/_20_/g, ' ');
  if (level !== undefined && level >= 0) pp.level = level;
  return { rp, pp, master, listStyle };
};

/* ---------- lists ---------- */

const NUM: Record<string, NumFmt> = { '1': 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman', '': 'none' };

const listLevels = (ctx: Ctx, styleName: string): ListLevel[] => {
  const def = ctx.listStyles.get(styleName);
  const levels: ListLevel[] = [];
  for (let l = 0; l < 10; l++) {
    const el = def ? kids(def).find((k) => Number(attr(k, 'level')) === l + 1) : undefined;
    const props = el ? kid(el, 'list-level-properties') : null;
    const align = props ? kid(props, 'list-level-label-alignment') : null;
    const left = len(attr(align, 'margin-left')) ?? (len(attr(props, 'space-before')) ?? 0) + (len(attr(props, 'min-label-width')) ?? 18);
    const hanging = -(len(attr(align, 'text-indent')) ?? -(len(attr(props, 'min-label-width')) ?? 18));
    if (el && localName(el) === 'list-level-style-number') {
      const display = Math.max(1, Number(attr(el, 'display-levels') ?? 1));
      const prefix = attr(el, 'num-prefix') ?? '';
      const suffix = attr(el, 'num-suffix') ?? '';
      const parts: string[] = [];
      for (let k = l - display + 1; k <= l; k++) parts.push(`%${k + 1}`);
      levels.push({ fmt: NUM[attr(el, 'num-format') ?? '1'] ?? 'decimal', text: prefix + parts.join('.') + suffix, start: Number(attr(el, 'start-value') ?? 1), left, hanging });
    } else if (el && localName(el) === 'list-level-style-bullet') {
      const ch = attr(el, 'bullet-char') ?? '•';
      levels.push({ fmt: 'bullet', text: /[\uf000-\uf0ff]/.test(ch) ? '•' : ch, start: 1, left, hanging, p: { font: 'Arial' } });
    } else levels.push({ fmt: 'none', text: '', start: 1, left, hanging });
  }
  return levels;
};

/* ---------- inline content ---------- */

interface St {
  rp: RunProps & { hidden?: boolean };
  link?: Link;
}

const pushText = (out: Inline[], s: string, st: St) => {
  if (!s || st.rp.hidden) return;
  const { hidden: _h, ...p } = st.rp;
  void _h;
  const prev = out.at(-1);
  if (prev?.t === 'text' && JSON.stringify(prev.p) === JSON.stringify(p) && JSON.stringify(prev.link) === JSON.stringify(st.link)) prev.text += s;
  else out.push({ t: 'text', text: s, p, ...(st.link && { link: st.link }) });
};

const linkOf = (href: string | null): Link | undefined => {
  if (!href) return undefined;
  if (href.startsWith('#')) return { anchor: decodeURIComponent(href.slice(1)).replace(/\|.*$/, '') };
  if (/^(https?:|mailto:|ftp:|tel:)/i.test(href)) return { url: href };
  return undefined;
};

const frame = (ctx: Ctx, f: El, out: Inline[], frames: Block[], st: St) => {
  const w = len(attr(f, 'width')) ?? 0;
  const h = len(attr(f, 'height')) ?? 0;
  const images = kids(f, 'image');
  const box = kid(f, 'text-box');
  if (box) {
    const blocks = blockList(ctx, box);
    const g = styleOf(ctx, attr(f, 'style-name'), 'graphic');
    const border = g?.graphic ? borderOf(attr(g.graphic, 'border')) : undefined;
    frames.push({ t: 'frame', blocks, ...(w && { w }), ...(border && { border }) });
    return;
  }
  // the first picture this device can draw (a chart's saved picture comes after the chart itself)
  for (const im of images) {
    const href = attr(im, 'href');
    const bytes = href ? ctx.files[href.replace(/^\.\//, '')] : undefined;
    if (!bytes) continue;
    const mime = sniffImage(bytes);
    if (!/png|jpeg|gif|bmp|webp|svg/.test(mime)) continue;
    const id = `odt:${href}`;
    ctx.doc.images[id] ??= { bytes, mime };
    const alt = text(kid(f, 'desc')) || attr(f, 'name') || undefined;
    out.push({ t: 'img', id, w: w || 100, h: h || 100, ...(st.link && { link: st.link }), ...(alt && { alt }) });
    return;
  }
  if (kid(f, 'object')) {
    warn(ctx.doc, 'Charts and embedded objects are shown by their saved picture; some had none in a format the browser can draw.');
    out.push({ t: 'text', text: '[Chart]', p: { ...st.rp, italic: true, color: '#808080' } });
  } else if (images.length) warn(ctx.doc, 'Some pictures are in a format the browser cannot draw and are left out.');
};

const inlines = (ctx: Ctx, el: El, st: St, out: Inline[], frames: Block[]) => {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) {
      // ODF collapses runs of spaces; text:s writes the extra ones
      pushText(out, (n.nodeValue ?? '').replace(/[\t\n\r ]+/g, ' '), st);
      continue;
    }
    if (n.nodeType !== 1) continue;
    const c = n as El;
    switch (localName(c)) {
      case 'span': {
        const rp = { ...st.rp };
        for (const s of chain(ctx, attr(c, 'style-name'), 'text')) if (s.family === 'text') applyText(ctx, s.text, rp);
        inlines(ctx, c, { ...st, rp }, out, frames);
        break;
      }
      case 'a': {
        const link = linkOf(attr(c, 'href'));
        const rp = link ? { ...st.rp, color: st.rp.color && st.rp.color !== '#000000' ? st.rp.color : '#0563c1', underline: true } : st.rp;
        inlines(ctx, c, { rp, link: link ?? st.link }, out, frames);
        break;
      }
      case 's':
        pushText(out, '\u00a0'.repeat(Math.max(1, Number(attr(c, 'c') ?? 1))), st);
        break;
      case 'tab':
        out.push({ t: 'tab', p: { ...st.rp }, ...(st.link && { link: st.link }) });
        break;
      case 'line-break':
        out.push({ t: 'br', kind: 'line' });
        break;
      case 'bookmark':
      case 'bookmark-start':
        if (attr(c, 'name')) out.push({ t: 'anchor', name: attr(c, 'name')! });
        break;
      case 'page-number':
        out.push({ t: 'field', code: 'PAGE', fallback: text(c) || '1', p: { ...st.rp } });
        break;
      case 'page-count':
        out.push({ t: 'field', code: 'NUMPAGES', fallback: text(c) || '1', p: { ...st.rp } });
        break;
      case 'bookmark-ref':
      case 'reference-ref':
        if (attr(c, 'reference-format') === 'page' && attr(c, 'ref-name')) out.push({ t: 'field', code: 'PAGEREF', arg: attr(c, 'ref-name')!, fallback: text(c) || '1', p: { ...st.rp }, link: { anchor: attr(c, 'ref-name')! } });
        else inlines(ctx, c, { ...st, link: attr(c, 'ref-name') ? { anchor: attr(c, 'ref-name')! } : st.link }, out, frames);
        break;
      case 'note': {
        const kind = attr(c, 'note-class') === 'endnote' ? 'end' : 'foot';
        const label = text(kid(c, 'note-citation')) || String(ctx.notes[kind] + 1);
        ctx.notes[kind]++;
        const id = `odt-${kind}-${ctx.notes[kind]}`;
        out.push({ t: 'note', id, kind, label, p: { ...st.rp, va: 'sup' } });
        const body = blockList(ctx, kid(c, 'note-body'));
        // the note starts with its number, as in Word
        const first = body.find((b): b is Para => b.t === 'p');
        if (first) first.runs.unshift({ t: 'text', text: `${label} `, p: { ...first.mark, va: 'sup' } });
        (kind === 'foot' ? ctx.doc.footnotes : ctx.doc.endnotes)[id] = body;
        break;
      }
      case 'frame':
        frame(ctx, c, out, frames, st);
        break;
      case 'a-draw':
        break;
      case 'custom-shape':
      case 'rect':
      case 'ellipse':
      case 'line':
      case 'polygon':
      case 'path':
      case 'g':
        warn(ctx.doc, 'Drawn shapes are left out; pictures and text boxes are kept.');
        break;
      case 'annotation':
        warn(ctx.doc, 'Comments are left out of the PDF.');
        break;
      case 'annotation-end':
      case 'soft-page-break':
      case 'bookmark-end':
      case 'reference-mark':
      case 'reference-mark-start':
      case 'reference-mark-end':
      case 'change':
      case 'change-start':
      case 'change-end':
        break;
      case 'number':
        // the saved number of a numbered heading
        pushText(out, `${text(c)} `, st);
        break;
      default:
        // fields and other wrappers (sequence, date, title, chapter…) show their saved text
        if (localName(c) === 'a' || c.namespaceURI?.includes('drawing')) {
          const link = linkOf(attr(c, 'href'));
          inlines(ctx, c, { ...st, link: link ?? st.link }, out, frames);
        } else inlines(ctx, c, st, out, frames);
    }
  }
};

/* ---------- blocks ---------- */

/** Called when a paragraph names a page style; returns the block list of the new section. */
type OnMaster = (master: string) => Block[] | undefined;

interface ListCtx {
  id: string;
  level: number;
  /** First paragraph of the item gets the marker. */
  marker: boolean;
}

const paragraph = (ctx: Ctx, el: El, list: ListCtx | null, into: Block[], onMaster?: OnMaster) => {
  const { rp, pp, master, listStyle } = paraStyle(ctx, attr(el, 'style-name'));
  // a new page style starts a new section; the paragraph goes into it
  const out = (master && onMaster?.(master)) || into;
  if (localName(el) === 'h') {
    const lvl = Number(attr(el, 'outline-level') ?? 1);
    pp.level = Math.max(0, Math.min(8, lvl - 1));
    pp.keepNext ??= true;
  }
  if (list) {
    const def = ctx.doc.numbering[list.id]?.levels[list.level];
    const ownIndent = pp.left !== 0;
    if (!ownIndent && def?.left !== undefined) pp.left = def.left;
    if (list.marker) {
      pp.list = { id: list.id, level: list.level };
      if (!ownIndent && def?.hanging !== undefined) pp.first = -def.hanging;
      list.marker = false;
    } else if (!ownIndent) pp.first = 0;
  } else if (listStyle && localName(el) === 'p' && !list) {
    // a paragraph style can number its paragraphs by itself
    const id = listId(ctx, listStyle, true);
    pp.list = { id, level: 0 };
  }
  const runs: Inline[] = [];
  const frames: Block[] = [];
  inlines(ctx, el, { rp }, runs, frames);
  const { hidden: _h, ...mark } = rp;
  void _h;
  out.push({ t: 'p', pp, runs, mark }, ...frames);
};

/** A numbering id for a list style; a new top-level list starts counting again unless it continues. */
const listId = (ctx: Ctx, style: string, cont: boolean): string => {
  const last = ctx.lastList.get(style);
  if (cont && last) return last;
  const id = `odt-list-${++ctx.lists}`;
  ctx.doc.numbering[id] = { levels: listLevels(ctx, style) };
  ctx.lastList.set(style, id);
  return id;
};

const list = (ctx: Ctx, el: El, parent: { id: string; level: number; style: string } | null, out: Block[], onMaster?: OnMaster) => {
  const style = attr(el, 'style-name') ?? parent?.style ?? '';
  const level = parent ? parent.level + 1 : 0;
  const id = parent && (!attr(el, 'style-name') || attr(el, 'style-name') === parent.style) ? parent.id : listId(ctx, style, attr(el, 'continue-numbering') === 'true' || !!attr(el, 'continue-list'));
  for (const item of kids(el)) {
    const name = localName(item);
    if (name !== 'list-item' && name !== 'list-header') continue;
    const lc: ListCtx = { id, level: Math.min(9, level), marker: name === 'list-item' };
    const start = attr(item, 'start-value');
    if (start && ctx.doc.numbering[id]) ctx.doc.numbering[id].starts = { ...(ctx.doc.numbering[id].starts ?? {}), [lc.level]: Number(start) };
    for (const c of kids(item)) {
      const cn = localName(c);
      if (cn === 'p' || cn === 'h') paragraph(ctx, c, lc, out, onMaster);
      else if (cn === 'list') list(ctx, c, { id, level: lc.level, style }, out, onMaster);
      else blockInto(ctx, c, out, onMaster);
    }
  }
};

const cellProps = (ctx: Ctx, name: string | null) => {
  const s = styleOf(ctx, name, 'table-cell');
  const c = s?.cell;
  const borders: Cell['borders'] = {};
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const v = borderOf(attr(c, `border-${side}`) ?? attr(c, 'border'));
    borders[side] = v ?? null;
  }
  const pad = len(attr(c, 'padding')) ?? 2.8;
  const valign = attr(c, 'vertical-align');
  return {
    borders,
    shade: toHex(attr(c, 'background-color')) ?? undefined,
    valign: valign === 'middle' ? ('center' as const) : valign === 'bottom' ? ('bottom' as const) : ('top' as const),
    margins: { top: len(attr(c, 'padding-top')) ?? pad, right: len(attr(c, 'padding-right')) ?? pad, bottom: len(attr(c, 'padding-bottom')) ?? pad, left: len(attr(c, 'padding-left')) ?? pad },
  };
};

const table = (ctx: Ctx, el: El): Table => {
  const cols: number[] = [];
  const rowsEl: { row: El; header: boolean }[] = [];
  const collect = (p: El, header: boolean) => {
    for (const c of kids(p)) {
      const n = localName(c);
      if (n === 'table-column') {
        const s = styleOf(ctx, attr(c, 'style-name'), 'table-column');
        const w = len(attr(s?.column, 'column-width')) ?? 0;
        const rep = Math.min(1024, Number(attr(c, 'number-columns-repeated') ?? 1));
        for (let i = 0; i < rep; i++) cols.push(w);
      } else if (n === 'table-columns' || n === 'table-column-group') collect(c, header);
      else if (n === 'table-header-rows') collect(c, true);
      else if (n === 'table-rows' || n === 'table-row-group') collect(c, header);
      else if (n === 'table-row') {
        const rep = Math.min(200, Number(attr(c, 'number-rows-repeated') ?? 1));
        for (let i = 0; i < rep; i++) rowsEl.push({ row: c, header });
      }
    }
  };
  collect(el, false);
  const rows: Row[] = [];
  // remaining rows of a vertical merge, by column
  const down: { left: number; span: number; base: Omit<Cell, 'blocks' | 'vmerge'> }[] = [];
  for (const { row, header } of rowsEl) {
    const cells: Cell[] = [];
    let col = 0;
    const rs = styleOf(ctx, attr(row, 'style-name'), 'table-row');
    // covered cells follow a cell that spans columns, and sit below one that spans rows
    let skip = 0;
    for (const c of kids(row)) {
      const n = localName(c);
      if (n !== 'table-cell' && n !== 'covered-table-cell') continue;
      const rep = Math.min(1024, Number(attr(c, 'number-columns-repeated') ?? 1));
      for (let r = 0; r < rep; r++) {
        if (n === 'covered-table-cell') {
          if (skip > 0) {
            skip--;
            continue;
          }
          const d = down[col];
          if (d && d.left > 0) {
            cells.push({ ...d.base, blocks: [], vmerge: 'continue' });
            d.left--;
            skip = d.span - 1;
            col += d.span;
          } else col++;
          continue;
        }
        skip = 0;
        const span = Math.max(1, Number(attr(c, 'number-columns-spanned') ?? 1));
        const rowSpan = Math.max(1, Number(attr(c, 'number-rows-spanned') ?? 1));
        const props = cellProps(ctx, attr(c, 'style-name'));
        const blocks = blockList(ctx, c);
        if (!blocks.length) blocks.push({ t: 'p', pp: defaultPara({ after: 0, line: 1 }), runs: [], mark: { font: 'Liberation Serif', size: 12 } });
        const base = { span, borders: props.borders, valign: props.valign, margins: props.margins, ...(props.shade && { shade: props.shade }) };
        cells.push({ ...base, blocks, ...(rowSpan > 1 && { vmerge: 'restart' as const }) });
        if (rowSpan > 1) down[col] = { left: rowSpan - 1, span, base };
        skip = span - 1;
        col += span;
      }
    }
    const merged = cells;
    const h = len(attr(rs?.row, 'row-height')) ?? len(attr(rs?.row, 'min-row-height'));
    rows.push({ cells: merged, ...(header && { header: true }), ...(h && { height: h, heightRule: attr(rs?.row, 'row-height') ? ('exact' as const) : ('atLeast' as const) }) });
  }
  const ncols = Math.max(cols.length, ...rows.map((r) => r.cells.reduce((a, c) => a + c.span, 0)));
  while (cols.length < ncols) cols.push(0);
  const ts = styleOf(ctx, attr(el, 'style-name'), 'table');
  const width = len(attr(ts?.table, 'width'));
  const known = cols.filter((c) => c > 0);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : (width ?? 451) / Math.max(1, ncols);
  const filled = cols.map((c) => c || avg);
  const align = attr(ts?.table, 'align');
  const rel = attr(ts?.table, 'rel-width');
  const t: Table = { t: 'table', cols: filled, rows, align: align === 'center' ? 'center' : align === 'right' ? 'right' : 'left', indent: len(attr(ts?.table, 'margin-left')) ?? 0 };
  if (rel?.endsWith('%')) t.widthPct = parseFloat(rel) / 100;
  else if (!width && !known.length) t.widthPct = 1;
  return t;
};

const blockInto = (ctx: Ctx, c: El, out: Block[], onMaster?: OnMaster) => {
  switch (localName(c)) {
    case 'p':
    case 'h':
      paragraph(ctx, c, null, out, onMaster);
      break;
    case 'list':
      list(ctx, c, null, out, onMaster);
      break;
    case 'table':
      out.push(table(ctx, c));
      break;
    case 'section': {
      const s = styleOf(ctx, attr(c, 'style-name'), 'section');
      const colsEl = kid(kid(s?.el, 'section-properties'), 'columns');
      if (colsEl && Number(attr(colsEl, 'column-count') ?? 1) > 1) warn(ctx.doc, 'Text in columns is shown in one column.');
      for (const k of kids(c)) blockInto(ctx, k, out, onMaster);
      break;
    }
    case 'table-of-content':
    case 'alphabetical-index':
    case 'illustration-index':
    case 'table-index':
    case 'object-index':
    case 'user-index':
    case 'bibliography': {
      // indexes are saved with their text
      const body = kid(c, 'index-body');
      if (body) for (const k of kids(body)) blockInto(ctx, k, out, onMaster);
      break;
    }
    case 'index-title':
      for (const k of kids(c)) blockInto(ctx, k, out, onMaster);
      break;
    case 'tracked-changes':
      if (kids(c).length) warn(ctx.doc, 'Tracked changes are shown as the document currently reads.');
      break;
    case 'sequence-decls':
    case 'variable-decls':
    case 'user-field-decls':
    case 'forms':
    case 'soft-page-break':
      break;
    case 'frame': {
      const runs: Inline[] = [];
      const frames: Block[] = [];
      frame(ctx, c, runs, frames, { rp: { font: 'Liberation Serif', size: 12 } });
      if (runs.length) out.push({ t: 'p', pp: defaultPara({ after: 0 }), runs, mark: { font: 'Liberation Serif', size: 12 } });
      out.push(...frames);
      break;
    }
  }
};

const blockList = (ctx: Ctx, el: El | null): Block[] => {
  const out: Block[] = [];
  if (el) for (const c of kids(el)) blockInto(ctx, c, out);
  return out;
};

/* ---------- pages ---------- */

const pageFor = (ctx: Ctx, masterName: string | undefined) => {
  const master = (masterName && ctx.masters.get(masterName)) || ctx.masters.get('Standard') || [...ctx.masters.values()][0];
  const page = defaultPage();
  const headers: HeaderSet = {};
  const footers: HeaderSet = {};
  let titlePg = false;
  if (!master) return { page, headers, footers, titlePg };
  const layout = ctx.pageLayouts.get(attr(master, 'page-layout-name') ?? '');
  const props = kid(layout, 'page-layout-properties');
  if (props) {
    page.w = len(attr(props, 'page-width')) ?? page.w;
    page.h = len(attr(props, 'page-height')) ?? page.h;
    page.top = len(attr(props, 'margin-top')) ?? page.top;
    page.bottom = len(attr(props, 'margin-bottom')) ?? page.bottom;
    page.left = len(attr(props, 'margin-left')) ?? page.left;
    page.right = len(attr(props, 'margin-right')) ?? page.right;
    const cols = kid(props, 'columns');
    if (cols && Number(attr(cols, 'column-count') ?? 1) > 1) {
      page.cols = Number(attr(cols, 'column-count'));
      warn(ctx.doc, 'Text in columns is shown in one column.');
    }
  }
  // in ODF the page margin is where the header starts; the text starts below it
  const hfProps = (name: string) => kid(kid(layout, name), 'header-footer-properties');
  const hp = hfProps('header-style');
  const fp = hfProps('footer-style');
  const read = (name: string) => {
    const el = kid(master, name);
    if (!el || attr(el, 'display') === 'false') return undefined;
    return blockList(ctx, el);
  };
  headers.default = read('header');
  footers.default = read('footer');
  const hl = read('header-left');
  const fl = read('footer-left');
  if (hl || fl) {
    ctx.doc.evenOdd = true;
    headers.even = hl ?? headers.default;
    footers.even = fl ?? footers.default;
  }
  const hf = read('header-first');
  const ff = read('footer-first');
  if (hf || ff) {
    titlePg = true;
    headers.first = hf ?? [];
    footers.first = ff ?? [];
  }
  if (headers.default && hp) {
    page.header = page.top;
    page.top += (len(attr(hp, 'min-height')) ?? 14) + (len(attr(hp, 'margin-bottom')) ?? 7);
  }
  if (footers.default && fp) {
    page.footer = page.bottom;
    page.bottom += (len(attr(fp, 'min-height')) ?? 14) + (len(attr(fp, 'margin-top')) ?? 7);
  }
  return { page, headers, footers, titlePg };
};

export const parseOdt = (bytes: Uint8Array): Doc => {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This is not a valid OpenDocument file.');
  }
  const dec = new TextDecoder();
  const part = (name: string) => (files[name] ? parseXml(dec.decode(files[name])).documentElement : null);
  const content = part('content.xml');
  if (!content) throw new Error('This OpenDocument file has no text.');
  const stylesRoot = part('styles.xml');
  const meta = part('meta.xml');
  const doc = emptyDoc('odt');
  const ctx: Ctx = { doc, files, named: new Map(), auto: new Map(), defaults: new Map(), fontFaces: new Map(), listStyles: new Map(), pageLayouts: new Map(), masters: new Map(), lastList: new Map(), lists: 0, notes: { foot: 0, end: 0 }, frames: 0 };

  // fonts named in the file, and any it carries
  for (const root of [stylesRoot, content]) {
    for (const ff of all(kid(root, 'font-face-decls'), 'font-face')) {
      const fam = (attr(ff, 'font-family') ?? attr(ff, 'name') ?? '').replace(/^['"]|['"]$/g, '');
      ctx.fontFaces.set(attr(ff, 'name') ?? fam, fam);
      for (const uri of all(ff, 'font-face-uri')) {
        const href = attr(uri, 'href');
        const data = href ? files[href] : undefined;
        if (!data) continue;
        ctx.doc.fonts.push({ family: fam, bold: /bold|[6-9]00/.test(attr(ff, 'font-weight') ?? ''), italic: /italic|oblique/.test(attr(ff, 'font-style') ?? ''), bytes: data, from: 'document' });
      }
    }
  }
  const addStyles = (container: El | null, into: Map<string, StyleDef>) => {
    for (const s of kids(container)) {
      const n = localName(s);
      if (n === 'style') {
        const d = readStyle(s);
        into.set(`${d.family}:${d.name}`, d);
      } else if (n === 'default-style') ctx.defaults.set(attr(s, 'family') ?? '', readStyle(s));
      else if (n === 'list-style') ctx.listStyles.set(attr(s, 'name') ?? '', s);
      else if (n === 'page-layout') ctx.pageLayouts.set(attr(s, 'name') ?? '', s);
    }
  };
  addStyles(kid(stylesRoot, 'styles'), ctx.named);
  const stylesAuto = new Map<string, StyleDef>();
  addStyles(kid(stylesRoot, 'automatic-styles'), stylesAuto);
  const contentAuto = new Map<string, StyleDef>();
  addStyles(kid(content, 'automatic-styles'), contentAuto);
  for (const m of kids(kid(stylesRoot, 'master-styles'), 'master-page')) ctx.masters.set(attr(m, 'name') ?? '', m);

  // headers and footers use the automatic styles of styles.xml
  const pageCache = new Map<string, ReturnType<typeof pageFor>>();
  const pageOf = (name: string | undefined) => {
    const key = name ?? '';
    let p = pageCache.get(key);
    if (!p) {
      const saved = ctx.auto;
      ctx.auto = stylesAuto;
      p = pageFor(ctx, name);
      ctx.auto = saved;
      pageCache.set(key, p);
    }
    return p;
  };

  ctx.auto = contentAuto;
  const text = kid(kid(content, 'body'), 'text');
  const sections: Section[] = [];
  let cur: Block[] = [];
  let curMaster: string | undefined;
  let started = false;
  const onMaster: OnMaster = (m) => {
    if (!started) {
      curMaster = m;
      return undefined;
    }
    if (m === curMaster && !cur.length) return undefined;
    const p = pageOf(curMaster);
    sections.push({ page: { ...p.page }, blocks: cur, headers: p.headers, footers: p.footers, titlePg: p.titlePg, start: 'next' });
    cur = [];
    curMaster = m;
    return cur;
  };
  for (const c of kids(text)) {
    const target = cur;
    const before = target.length;
    blockInto(ctx, c, target, onMaster);
    if (target.length > before || cur !== target) started = true;
  }
  const p = pageOf(curMaster);
  if (!cur.length && !sections.length) cur.push({ t: 'p', pp: defaultPara(), runs: [], mark: { font: 'Liberation Serif', size: 12 } });
  if (cur.length) sections.push({ page: { ...p.page }, blocks: cur, headers: p.headers, footers: p.footers, titlePg: p.titlePg, start: 'next' });
  // a new page style also starts a new page; the paragraph's break is then not needed twice
  for (const s of sections.slice(1)) {
    const first = s.blocks[0];
    if (first?.t === 'p') first.pp.breakBefore = false;
  }
  doc.sections = sections;

  if (meta) {
    const m = kid(meta, 'meta');
    const t = (name: string) => (kids(m, name)[0]?.textContent ?? '').trim();
    doc.meta.title = t('title');
    doc.meta.author = t('creator') || t('initial-creator');
    doc.meta.subject = t('subject');
    doc.meta.keywords = kids(m, 'keyword')
      .map((k) => k.textContent?.trim())
      .filter(Boolean)
      .join(', ');
  }
  return doc;
};
