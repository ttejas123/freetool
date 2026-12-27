/*
 * DOCX (and DOCM, DOTX, DOTM: the same format) → document model.
 *
 * Reads styles with their inheritance (document defaults → table style → paragraph style →
 * character style → direct formatting), theme fonts, lists, fields (page numbers, page
 * references, hyperlinks, the contents field's saved result), tables with merged cells and table
 * styles, pictures, text boxes, footnotes and endnotes, sections with their page setup, headers
 * and footers, fonts embedded in the file and the document's properties.
 */
import { unzipSync } from 'fflate';
import { defaultPage, defaultPara, emptyDoc, warn, type Block, type Border, type Cell, type Doc, type HeaderSet, type Inline, type Link, type ListLevel, type NumFmt, type PageSetup, type Para, type ParaProps, type Row, type RunProps, type Section, type Table, type TabStop } from './model';
import { all, attr, kid, kids, localName, num, parseXml, path, qattr, sniffImage, text, toHex, type El } from './xml';

const tw = (v: string | null | undefined, fb = 0) => num(v, fb * 20) / 20; // twentieths of a point
const emu = (v: string | null | undefined) => num(v) / 12700;
const on = (el: El | null) => {
  if (!el) return undefined;
  const v = attr(el, 'val');
  return v === null || !/^(0|false|off|none)$/i.test(v);
};

/* ---------- package ---------- */

type Files = Record<string, Uint8Array>;
const dec = new TextDecoder();

const readPart = (files: Files, name: string) => {
  const b = files[name];
  return b ? parseXml(dec.decode(b)).documentElement : null;
};

/** Relationship id → target path (resolved against the part's folder) and whether it is external. */
const readRels = (files: Files, part: string) => {
  const dir = part.includes('/') ? part.slice(0, part.lastIndexOf('/') + 1) : '';
  const relsPath = `${dir}_rels/${part.slice(dir.length)}.rels`;
  const root = readPart(files, relsPath);
  const map = new Map<string, { target: string; external: boolean; type: string }>();
  for (const r of kids(root, 'Relationship')) {
    const id = attr(r, 'Id');
    const t = attr(r, 'Target') ?? '';
    if (!id) continue;
    const external = attr(r, 'TargetMode') === 'External';
    map.set(id, { target: external ? t : resolvePath(dir, t), external, type: attr(r, 'Type') ?? '' });
  }
  return map;
};

const resolvePath = (dir: string, target: string) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
};

/* ---------- styles ---------- */

interface StyleDef {
  id: string;
  name: string;
  type: string;
  basedOn?: string;
  pPr: El | null;
  rPr: El | null;
  tblPr: El | null;
  tcPr: El | null;
  cond: Record<string, { pPr: El | null; rPr: El | null; tcPr: El | null }>;
}

interface Ctx {
  files: Files;
  doc: Doc;
  part: string;
  rels: ReturnType<typeof readRels>;
  styles: Map<string, StyleDef>;
  defaultParaStyle?: string;
  theme: { major: string; minor: string; majorEA: string; minorEA: string; majorCS: string; minorCS: string };
  baseRun: RunProps;
  basePara: ParaProps;
  /** Table style formatting for paragraphs inside a table cell. */
  overlay?: { pPr: El[]; rPr: El[] };
  /** Open fields, across paragraphs. */
  fields: Field[];
  noteLabels: Map<string, string>;
  noteCount: { foot: number; end: number };
}

interface Field {
  instr: string;
  phase: 'instr' | 'result';
  result: string;
  props?: RunProps;
}

const themeFont = (ctx: Ctx, name: string | null) => {
  if (!name) return null;
  if (name.startsWith('major')) return name.endsWith('EastAsia') ? ctx.theme.majorEA : name.endsWith('Bidi') ? ctx.theme.majorCS : ctx.theme.major;
  if (name.startsWith('minor')) return name.endsWith('EastAsia') ? ctx.theme.minorEA : name.endsWith('Bidi') ? ctx.theme.minorCS : ctx.theme.minor;
  return null;
};

const HIGHLIGHT: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };

type RP = RunProps & { hidden?: boolean };

/** Applies a w:rPr to run properties. */
const applyRPr = (ctx: Ctx, rPr: El | null, rp: RP) => {
  if (!rPr) return rp;
  for (const e of kids(rPr)) {
    switch (localName(e)) {
      case 'rFonts': {
        const a = themeFont(ctx, attr(e, 'asciiTheme')) ?? attr(e, 'ascii') ?? themeFont(ctx, attr(e, 'hAnsiTheme')) ?? attr(e, 'hAnsi');
        if (a) rp.font = a;
        const ea = themeFont(ctx, attr(e, 'eastAsiaTheme')) ?? attr(e, 'eastAsia');
        if (ea) rp.fontEA = ea;
        const cs = themeFont(ctx, attr(e, 'cstheme')) ?? attr(e, 'cs');
        if (cs) rp.fontCS = cs;
        break;
      }
      case 'b':
        rp.bold = on(e);
        break;
      case 'i':
        rp.italic = on(e);
        break;
      case 'u': {
        const v = attr(e, 'val');
        rp.underline = !!v && v !== 'none';
        break;
      }
      case 'strike':
      case 'dstrike':
        rp.strike = on(e);
        break;
      case 'color': {
        const c = toHex(attr(e, 'val'));
        rp.color = c ?? undefined;
        break;
      }
      case 'sz':
        rp.size = num(attr(e, 'val'), rp.size * 2) / 2;
        break;
      case 'highlight': {
        const v = attr(e, 'val') ?? '';
        rp.highlight = HIGHLIGHT[v];
        break;
      }
      case 'shd': {
        const f = toHex(attr(e, 'fill'));
        if (f && f !== '#ffffff') rp.highlight = f;
        break;
      }
      case 'vertAlign': {
        const v = attr(e, 'val');
        rp.va = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : undefined;
        break;
      }
      case 'caps':
        rp.caps = on(e);
        break;
      case 'smallCaps':
        rp.smallCaps = on(e);
        break;
      case 'vanish':
        rp.hidden = on(e);
        break;
    }
  }
  return rp;
};

const border = (e: El | null): Border | null | undefined => {
  if (!e) return undefined;
  const v = attr(e, 'val');
  if (!v || v === 'nil' || v === 'none') return null;
  return {
    w: Math.max(0.25, num(attr(e, 'sz'), 4) / 8),
    color: toHex(attr(e, 'color')) ?? '#000000',
    style: v === 'double' ? 'double' : /dash/.test(v) ? 'dashed' : /dot/.test(v) ? 'dotted' : 'single',
    space: num(attr(e, 'space')),
  };
};

/** Applies a w:pPr to paragraph properties. */
const applyPPr = (pPr: El | null, pp: ParaProps) => {
  if (!pPr) return pp;
  for (const e of kids(pPr)) {
    switch (localName(e)) {
      case 'jc': {
        const v = attr(e, 'val');
        pp.align = v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' : v === 'both' || v === 'distribute' || v === 'justify' ? 'justify' : 'left';
        break;
      }
      case 'ind': {
        const l = attr(e, 'left') ?? attr(e, 'start');
        const r = attr(e, 'right') ?? attr(e, 'end');
        if (l !== null) pp.left = tw(l);
        if (r !== null) pp.right = tw(r);
        const f = attr(e, 'firstLine');
        const h = attr(e, 'hanging');
        if (h !== null) pp.first = -tw(h);
        else if (f !== null) pp.first = tw(f);
        break;
      }
      case 'spacing': {
        const b = attr(e, 'before');
        const a = attr(e, 'after');
        if (b !== null) pp.before = tw(b);
        if (a !== null) pp.after = tw(a);
        if (attr(e, 'beforeAutospacing') === '1' || attr(e, 'beforeAutospacing') === 'true') pp.before = 14;
        if (attr(e, 'afterAutospacing') === '1' || attr(e, 'afterAutospacing') === 'true') pp.after = 14;
        const line = attr(e, 'line');
        if (line !== null) {
          const rule = attr(e, 'lineRule') ?? 'auto';
          if (rule === 'exact' || rule === 'atLeast') {
            pp.lineRule = rule;
            pp.line = tw(line);
          } else {
            pp.lineRule = 'auto';
            pp.line = num(line, 240) / 240;
          }
        }
        break;
      }
      case 'contextualSpacing':
        pp.contextual = on(e);
        break;
      case 'keepNext':
        pp.keepNext = on(e);
        break;
      case 'keepLines':
        pp.keepLines = on(e);
        break;
      case 'pageBreakBefore':
        pp.breakBefore = on(e);
        break;
      case 'bidi':
        pp.rtl = on(e);
        break;
      case 'outlineLvl': {
        const v = num(attr(e, 'val'), 9);
        pp.level = v < 9 ? v : undefined;
        break;
      }
      case 'shd': {
        const f = toHex(attr(e, 'fill'));
        pp.shade = f && f !== '#ffffff' ? f : undefined;
        break;
      }
      case 'pBdr': {
        const b: NonNullable<ParaProps['borders']> = {};
        for (const side of ['top', 'bottom', 'left', 'right'] as const) {
          const v = border(kid(e, side) ?? (side === 'left' ? kid(e, 'start') : side === 'right' ? kid(e, 'end') : null));
          if (v) b[side] = v;
        }
        pp.borders = Object.keys(b).length ? b : undefined;
        break;
      }
      case 'tabs': {
        const stops: TabStop[] = [...(pp.tabs ?? [])];
        for (const t of kids(e, 'tab')) {
          const v = attr(t, 'val') ?? 'left';
          const pos = tw(attr(t, 'pos'));
          const i = stops.findIndex((s) => Math.abs(s.pos - pos) < 0.5);
          if (i >= 0) stops.splice(i, 1);
          if (v === 'clear' || v === 'bar') continue;
          const ld = attr(t, 'leader');
          stops.push({ pos, align: v === 'right' || v === 'end' ? 'right' : v === 'center' ? 'center' : v === 'decimal' ? 'decimal' : 'left', leader: ld === 'dot' || ld === 'middleDot' ? 'dot' : ld === 'hyphen' ? 'hyphen' : ld === 'underscore' || ld === 'heavy' ? 'underscore' : undefined });
        }
        pp.tabs = stops.sort((a, b) => a.pos - b.pos);
        break;
      }
      case 'numPr': {
        const id = attr(kid(e, 'numId'), 'val');
        const lvl = num(attr(kid(e, 'ilvl'), 'val'));
        if (id === '0') pp.list = undefined;
        else if (id) pp.list = { id, level: lvl };
        else if (pp.list) pp.list = { ...pp.list, level: lvl };
        break;
      }
    }
  }
  return pp;
};

/** Style chain from the base to this style. */
const chain = (ctx: Ctx, id: string | null | undefined): StyleDef[] => {
  const out: StyleDef[] = [];
  const seen = new Set<string>();
  let cur = id ? ctx.styles.get(id) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.basedOn ? ctx.styles.get(cur.basedOn) : undefined;
  }
  return out;
};

const styleName = (ctx: Ctx, id: string | null | undefined) => (id ? (ctx.styles.get(id)?.name ?? id) : undefined);

/** Paragraph and run properties of a paragraph's style (with the table overlay under it). */
const paraStyle = (ctx: Ctx, id: string | null | undefined) => {
  const pp = { ...ctx.basePara, tabs: ctx.basePara.tabs ? [...ctx.basePara.tabs] : undefined };
  const rp: RP = { ...ctx.baseRun };
  for (const o of ctx.overlay?.pPr ?? []) applyPPr(o, pp);
  for (const o of ctx.overlay?.rPr ?? []) applyRPr(ctx, o, rp);
  const styleId = id ?? ctx.defaultParaStyle;
  for (const s of chain(ctx, styleId)) {
    applyPPr(s.pPr, pp);
    applyRPr(ctx, s.rPr, rp);
  }
  const name = styleName(ctx, styleId);
  if (pp.level === undefined && name) {
    const m = /^heading\s*(\d)$/i.exec(name);
    if (m) pp.level = Number(m[1]) - 1;
  }
  pp.style = name;
  return { pp, rp };
};

/* ---------- numbering ---------- */

const BULLETS: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf06e': '■', '\uf0a8': '○', '\uf0e8': '➔', '\uf06c': '●', '\uf075': '◆' };
const SAFE_BULLETS = new Set(['•', '▪', '◦', '○', '●', '■', '□', '–', '-', '*', '·', '‣', '◆', '►']);

const bulletText = (raw: string, font?: string) => {
  const t = raw.trim();
  if (!t) return '';
  const mapped = BULLETS[t] ?? (font && /courier/i.test(font) && t === 'o' ? '◦' : undefined);
  const v = mapped ?? (/[\uf000-\uf0ff]/.test(t) ? '•' : t);
  // symbols our fonts may not draw become a plain bullet
  return SAFE_BULLETS.has(v) ? v : /[\u2700-\u27bf\u2600-\u26ff]/.test(v) ? '•' : v;
};

const readNumbering = (ctx: Ctx, root: El | null) => {
  if (!root) return;
  const abstract = new Map<string, ListLevel[]>();
  for (const a of kids(root, 'abstractNum')) {
    const levels: ListLevel[] = [];
    for (const l of kids(a, 'lvl')) {
      const i = num(attr(l, 'ilvl'));
      const fmt = (attr(kid(l, 'numFmt'), 'val') ?? 'decimal') as NumFmt;
      const rp: RP = { font: '', size: 0 };
      applyRPr(ctx, kid(l, 'rPr'), rp);
      const ind = path(l, 'pPr', 'ind');
      const raw = attr(kid(l, 'lvlText'), 'val') ?? '';
      const known: NumFmt[] = ['decimal', 'decimalZero', 'lowerLetter', 'upperLetter', 'lowerRoman', 'upperRoman', 'bullet', 'none', 'ordinal'];
      const f: NumFmt = known.includes(fmt) ? fmt : 'decimal';
      levels[i] = {
        fmt: f,
        text: f === 'bullet' ? bulletText(raw, rp.font) : raw,
        start: num(attr(kid(l, 'start'), 'val'), 1),
        left: ind ? tw(attr(ind, 'left') ?? attr(ind, 'start')) : undefined,
        hanging: ind ? tw(attr(ind, 'hanging')) : undefined,
        p: {
          ...(rp.color && { color: rp.color }),
          ...(rp.size && { size: rp.size }),
          ...(rp.bold !== undefined && { bold: rp.bold }),
          ...(rp.font && f !== 'bullet' && { font: rp.font }),
        },
        restart: attr(kid(l, 'lvlRestart'), 'val') !== '0',
      };
    }
    for (let i = 0; i < levels.length; i++) levels[i] ??= { fmt: 'decimal', text: `%${i + 1}.`, start: 1 };
    const id = attr(a, 'abstractNumId');
    if (id) abstract.set(id, levels);
  }
  for (const n of kids(root, 'num')) {
    const id = attr(n, 'numId');
    const aid = attr(kid(n, 'abstractNumId'), 'val');
    if (!id || !aid || !abstract.has(aid)) continue;
    const starts: Record<number, number> = {};
    for (const o of kids(n, 'lvlOverride')) {
      const s = attr(kid(o, 'startOverride'), 'val');
      if (s !== null) starts[num(attr(o, 'ilvl'))] = num(s, 1);
    }
    const own = Object.keys(starts).length > 0;
    ctx.doc.numbering[id] = { levels: abstract.get(aid)!, group: own ? `num${id}` : `abs${aid}`, ...(own && { starts }) };
  }
};

/* ---------- inline content ---------- */

const pushText = (out: Inline[], s: string, p: RunProps, link?: Link) => {
  if (!s) return;
  const last = out[out.length - 1];
  if (last && last.t === 'text' && last.p === p && last.link === link) last.text += s;
  else out.push({ t: 'text', text: s, p, ...(link && { link }) });
};

const FIELD_CODE = /^\s*(PAGE|NUMPAGES|SECTIONPAGES|PAGEREF)\b\s*([^\s\\]*)/i;

const fieldLink = (instr: string): Link | undefined => {
  const m = /^\s*HYPERLINK\s+(?:\\l\s+"([^"]+)"|"([^"]+)"(?:\s+\\l\s+"([^"]+)")?)/i.exec(instr);
  if (!m) return undefined;
  if (m[1]) return { anchor: m[1] };
  if (m[3]) return { url: `${m[2]}#${m[3]}` };
  return m[2] ? { url: m[2] } : undefined;
};

/** Is content currently hidden by a field's instructions or a page-field result? */
const suppressed = (ctx: Ctx) => ctx.fields.some((f) => f.phase === 'instr' || (f.phase === 'result' && FIELD_CODE.test(f.instr)));
const activeLink = (ctx: Ctx): Link | undefined => {
  for (let i = ctx.fields.length - 1; i >= 0; i--) {
    const f = ctx.fields[i];
    if (f.phase === 'result') {
      const l = fieldLink(f.instr);
      if (l) return l;
    }
  }
  return undefined;
};

const endField = (ctx: Ctx, out: Inline[]) => {
  const f = ctx.fields.pop();
  if (!f || suppressed(ctx)) return;
  const m = FIELD_CODE.exec(f.instr);
  if (!m) return;
  const code = m[1].toUpperCase() as 'PAGE' | 'NUMPAGES' | 'SECTIONPAGES' | 'PAGEREF';
  out.push({ t: 'field', code, ...(code === 'PAGEREF' && { arg: m[2] }), fallback: f.result, p: f.props ?? ctx.baseRun, ...(activeLink(ctx) && { link: activeLink(ctx) }) });
};

interface Pending {
  frames: Block[];
}

const image = (ctx: Ctx, rid: string | null, w: number, h: number, link?: Link, alt?: string): Inline | null => {
  if (!rid) return null;
  const rel = ctx.rels.get(rid);
  if (!rel) return null;
  if (rel.external) {
    warn(ctx.doc, 'Linked pictures (stored outside the file) were left out.');
    return null;
  }
  const bytes = ctx.files[rel.target];
  if (!bytes) return null;
  ctx.doc.images[rel.target] ??= { bytes, mime: sniffImage(bytes) };
  return { t: 'img', id: rel.target, w: Math.max(1, w), h: Math.max(1, h), ...(link && { link }), ...(alt && { alt }) };
};

/** A w:drawing: pictures, text boxes, groups and canvases. Charts and SmartArt are not drawn. */
const drawing = (ctx: Ctx, d: El, out: Inline[], pending: Pending, link?: Link) => {
  for (const holder of [...kids(d, 'inline'), ...kids(d, 'anchor')]) {
    if (localName(holder) === 'anchor') warn(ctx.doc, 'Floating pictures and text boxes were placed in line with the text.');
    const ext = kid(holder, 'extent');
    const w = emu(attr(ext, 'cx'));
    const h = emu(attr(ext, 'cy'));
    const docPr = kid(holder, 'docPr');
    const alt = attr(docPr, 'descr') ?? attr(docPr, 'title') ?? undefined;
    const click = kid(docPr, 'hlinkClick');
    const rid = click ? qattr(click, 'r:id') ?? attr(click, 'id') : null;
    const rel = rid ? ctx.rels.get(rid) : undefined;
    const lnk: Link | undefined = rel?.external ? { url: rel.target } : link;
    const gd = path(holder, 'graphic', 'graphicData');
    const uri = attr(gd, 'uri') ?? '';
    if (/chart/.test(uri)) {
      warn(ctx.doc, 'Charts are not drawn: a box shows where each one was.');
      out.push({ t: 'text', text: '[Chart]', p: { ...ctx.baseRun, italic: true, color: '#808080' } });
      continue;
    }
    if (/diagram/.test(uri)) {
      warn(ctx.doc, 'SmartArt diagrams are not drawn.');
      continue;
    }
    const blips = all(gd, 'blip');
    const boxes = all(gd, 'txbxContent');
    if (blips.length === 1 && !boxes.length) {
      const b = blips[0];
      const im = image(ctx, qattr(b, 'r:embed') ?? attr(b, 'embed'), w, h, lnk, alt);
      if (im) out.push(im);
    } else {
      // groups and canvases: each picture at its own size
      for (const pic of all(gd, 'pic')) {
        const b = all(pic, 'blip')[0];
        const x = all(pic, 'ext')[0];
        const im = image(ctx, b ? (qattr(b, 'r:embed') ?? attr(b, 'embed')) : null, x ? emu(attr(x, 'cx')) : w, x ? emu(attr(x, 'cy')) : h, lnk, alt);
        if (im) out.push(im);
      }
      for (const box of boxes) pending.frames.push({ t: 'frame', blocks: blocks(ctx, box), w: w || undefined, border: { w: 0.75, color: '#000000' } });
      if (!blips.length && !boxes.length && /wordprocessingShape|wordprocessingGroup/.test(uri)) warn(ctx.doc, 'Drawn shapes (lines, arrows, boxes without text) are not drawn.');
    }
  }
};

/** VML pictures (w:pict, older files) and object previews. */
const vml = (ctx: Ctx, el: El, out: Inline[], pending: Pending, link?: Link) => {
  for (const shape of [...all(el, 'shape'), ...all(el, 'rect')]) {
    const style = attr(shape, 'style') ?? '';
    const dim = (k: string) => {
      const m = new RegExp(`${k}:\\s*([\\d.]+)(pt|in|px|cm|mm)?`).exec(style);
      if (!m) return 0;
      const v = parseFloat(m[1]);
      return m[2] === 'in' ? v * 72 : m[2] === 'px' ? v * 0.75 : m[2] === 'cm' ? (v * 72) / 2.54 : m[2] === 'mm' ? (v * 72) / 25.4 : v;
    };
    const imd = all(shape, 'imagedata')[0];
    if (imd) {
      const im = image(ctx, qattr(imd, 'r:id') ?? attr(imd, 'id'), dim('width'), dim('height'), link);
      if (im) out.push(im);
    }
    for (const box of all(shape, 'txbxContent')) pending.frames.push({ t: 'frame', blocks: blocks(ctx, box), w: dim('width') || undefined, border: { w: 0.75, color: '#000000' } });
  }
};

const SYMBOLS: Record<string, string> = { F0B7: '•', F0A7: '▪', F0FC: '✓', F0FB: '✗', F0E0: '→', F0DF: '←', F0D8: '➢', F06C: '●', F06E: '■', F0A8: '○', F0B0: '°', F0B1: '±', F0B4: '×', F0B8: '÷', F0A3: '≤', F0B3: '≥', F0B9: '≠', F0BB: '≈', F0A5: '∞', F061: 'α', F062: 'β', F067: 'γ', F064: 'δ', F070: 'π', F06D: 'μ', F053: 'Σ', F057: 'Ω', F0D2: '®', F0D3: '©', F0D4: '™' };

/** The runs of a run container (paragraph, hyperlink, smart tag…), appended to `out`. */
const inlines = (ctx: Ctx, container: El, pStyleRun: RP, out: Inline[], pending: Pending, link?: Link) => {
  for (const el of kids(container)) {
    const name = localName(el);
    if (name === 'r') run(ctx, el, pStyleRun, out, pending, link);
    else if (name === 'hyperlink') {
      const rid = qattr(el, 'r:id') ?? attr(el, 'id');
      const rel = rid ? ctx.rels.get(rid) : undefined;
      const anchor = attr(el, 'anchor');
      const l: Link | undefined = rel?.external ? { url: rel.target + (anchor ? `#${anchor}` : '') } : anchor ? { anchor } : link;
      inlines(ctx, el, pStyleRun, out, pending, l);
    } else if (name === 'fldSimple') {
      const instr = attr(el, 'instr') ?? '';
      ctx.fields.push({ instr, phase: 'result', result: '', props: pStyleRun });
      const inner: Inline[] = [];
      inlines(ctx, el, pStyleRun, inner, pending, fieldLink(instr) ?? link);
      const f = ctx.fields[ctx.fields.length - 1];
      f.result = inner.map((i) => (i.t === 'text' ? i.text : '')).join('');
      const firstText = inner.find((i) => i.t === 'text');
      if (firstText && firstText.t === 'text') f.props = firstText.p;
      if (FIELD_CODE.test(instr)) endField(ctx, out);
      else {
        ctx.fields.pop();
        out.push(...inner);
      }
    } else if (name === 'bookmarkStart') {
      const n = attr(el, 'name');
      if (n && n !== '_GoBack' && !suppressed(ctx)) out.push({ t: 'anchor', name: n });
    } else if (name === 'ins' || name === 'smartTag' || name === 'customXml' || name === 'dir' || name === 'bdo') inlines(ctx, el, pStyleRun, out, pending, link);
    else if (name === 'sdt') inlines(ctx, kid(el, 'sdtContent') ?? el, pStyleRun, out, pending, link);
    else if (name === 'del' || name === 'moveFrom') warn(ctx.doc, 'Tracked changes are shown as accepted: deleted text is left out.');
    else if (name === 'AlternateContent') {
      const choice = kid(el, 'Choice');
      const before = out.length + pending.frames.length;
      if (choice) inlines(ctx, choice, pStyleRun, out, pending, link);
      if (out.length + pending.frames.length === before) {
        const fb = kid(el, 'Fallback');
        if (fb) inlines(ctx, fb, pStyleRun, out, pending, link);
      }
    } else if (name === 'oMath' || name === 'oMathPara') {
      warn(ctx.doc, 'Equations are shown as plain text.');
      const t = all(el, 't')
        .map((x) => text(x))
        .join('');
      pushText(out, t, { ...pStyleRun, italic: true }, link);
    }
  }
};

const run = (ctx: Ctx, r: El, pStyleRun: RP, out: Inline[], pending: Pending, link?: Link) => {
  const rPr = kid(r, 'rPr');
  const rp: RP = { ...pStyleRun };
  const rStyle = attr(kid(rPr, 'rStyle'), 'val');
  for (const s of chain(ctx, rStyle)) applyRPr(ctx, s.rPr, rp);
  applyRPr(ctx, rPr, rp);
  if (rp.hidden) return;
  delete rp.hidden;
  const p: RunProps = rp;
  for (const c of kids(r)) {
    const name = localName(c);
    if (name === 'fldChar') {
      const t = attr(c, 'fldCharType');
      if (t === 'begin') ctx.fields.push({ instr: '', phase: 'instr', result: '', props: p });
      else if (t === 'separate') {
        const f = ctx.fields[ctx.fields.length - 1];
        if (f) f.phase = 'result';
      } else if (t === 'end') endField(ctx, out);
      continue;
    }
    if (name === 'instrText') {
      const f = ctx.fields[ctx.fields.length - 1];
      if (f && f.phase === 'instr') f.instr += text(c);
      continue;
    }
    // the saved result of a page field is kept as its fallback
    const top = ctx.fields[ctx.fields.length - 1];
    if (top && top.phase === 'result' && FIELD_CODE.test(top.instr) && name === 't') {
      top.result += text(c);
      top.props = p;
      continue;
    }
    if (suppressed(ctx)) continue;
    const l = activeLink(ctx) ?? link;
    switch (name) {
      case 't':
        pushText(out, text(c), p, l);
        break;
      case 'tab':
      case 'ptab':
        out.push({ t: 'tab', p, ...(l && { link: l }) });
        break;
      case 'br': {
        const type = attr(c, 'type');
        out.push({ t: 'br', kind: type === 'page' ? 'page' : type === 'column' ? 'column' : 'line' });
        break;
      }
      case 'cr':
        out.push({ t: 'br', kind: 'line' });
        break;
      case 'noBreakHyphen':
        pushText(out, '\u2011', p, l);
        break;
      case 'sym': {
        const ch = (attr(c, 'char') ?? '').toUpperCase();
        const code = parseInt(ch, 16);
        const s = SYMBOLS[ch] ?? SYMBOLS[`F0${ch.slice(-2)}`] ?? (code && code < 0xe000 ? String.fromCodePoint(code) : '•');
        pushText(out, s, p, l);
        break;
      }
      case 'drawing':
        drawing(ctx, c, out, pending, l);
        break;
      case 'pict':
      case 'object':
        vml(ctx, c, out, pending, l);
        break;
      case 'footnoteReference':
      case 'endnoteReference': {
        const id = attr(c, 'id') ?? '';
        const kind = name === 'footnoteReference' ? 'foot' : 'end';
        const key = `${kind}:${id}`;
        if (!ctx.noteLabels.has(key)) ctx.noteLabels.set(key, String(++ctx.noteCount[kind]));
        out.push({ t: 'note', id, kind, label: ctx.noteLabels.get(key)!, p: { ...p, va: 'sup' } });
        break;
      }
      case 'footnoteRef':
      case 'endnoteRef': {
        const id = ctx.part.includes('endnote') ? 'end' : 'foot';
        const label = ctx.noteLabels.get(`${id}:${(ctx as Ctx & { noteId?: string }).noteId ?? ''}`) ?? '';
        pushText(out, label, { ...p, va: 'sup' }, l);
        break;
      }
      case 'AlternateContent':
        inlines(ctx, r, pStyleRun, out, pending, l);
        break;
    }
  }
};

/* ---------- blocks ---------- */

const paragraph = (ctx: Ctx, p: El): { para: Para; sectPr: El | null; frames: Block[] } => {
  const pPr = kid(p, 'pPr');
  const { pp, rp } = paraStyle(ctx, attr(kid(pPr, 'pStyle'), 'val'));
  applyPPr(pPr, pp);
  const mark: RP = { ...rp };
  applyRPr(ctx, kid(pPr, 'rPr'), mark);
  delete mark.hidden;
  // list indents come from the list level unless the paragraph sets its own
  if (pp.list) {
    const lvl = ctx.doc.numbering[pp.list.id]?.levels[pp.list.level];
    const own = kid(pPr, 'ind');
    const styleInd = chain(ctx, attr(kid(pPr, 'pStyle'), 'val')).some((s) => kid(s.pPr, 'ind'));
    if (lvl && !own && !styleInd) {
      if (lvl.left !== undefined) pp.left = lvl.left;
      if (lvl.hanging !== undefined) pp.first = -lvl.hanging;
    }
  }
  const pending: Pending = { frames: [] };
  const runs: Inline[] = [];
  inlines(ctx, p, rp, runs, pending);
  return { para: { t: 'p', pp, runs, mark }, sectPr: kid(pPr, 'sectPr'), frames: pending.frames };
};

const cellMargins = (el: El | null, base: Cell['margins']): Cell['margins'] => {
  if (!el) return base;
  const m = { ...base };
  for (const [side, alt] of [
    ['top', ''],
    ['bottom', ''],
    ['left', 'start'],
    ['right', 'end'],
  ] as const) {
    const e = kid(el, side) ?? (alt ? kid(el, alt) : null);
    if (e && (attr(e, 'type') ?? 'dxa') === 'dxa') m[side] = tw(attr(e, 'w'));
  }
  return m;
};

const table = (ctx: Ctx, tbl: El): Table => {
  const tblPr = kid(tbl, 'tblPr');
  const styleId = attr(kid(tblPr, 'tblStyle'), 'val');
  const styles = chain(ctx, styleId);
  // table borders, cell margins: style first, then the table's own
  const tb: Record<string, Border | null | undefined> = {};
  let margins: Cell['margins'] = { top: 0, bottom: 0, left: 5.4, right: 5.4 };
  const readTblPr = (pr: El | null) => {
    const b = kid(pr, 'tblBorders');
    if (b)
      for (const [side, alt] of [
        ['top', ''],
        ['bottom', ''],
        ['left', 'start'],
        ['right', 'end'],
        ['insideH', ''],
        ['insideV', ''],
      ]) {
        const v = border(kid(b, side) ?? (alt ? kid(b, alt) : null));
        if (v !== undefined) tb[side] = v;
      }
    margins = cellMargins(kid(pr, 'tblCellMar'), margins);
  };
  for (const s of styles) readTblPr(s.tblPr);
  readTblPr(tblPr);
  const look = kid(tblPr, 'tblLook');
  const lookVal = parseInt(attr(look, 'val') ?? '0', 16) || 0;
  const flag = (name: string, bit: number) => {
    const v = attr(look, name);
    return v !== null ? v === '1' || v === 'true' : (lookVal & bit) !== 0;
  };
  const firstRow = flag('firstRow', 0x20);
  const lastRow = flag('lastRow', 0x40);
  const firstCol = flag('firstColumn', 0x80);
  const noBand = flag('noHBand', 0x200);
  const cond = (type: string) => styles.map((s) => s.cond[type]).filter(Boolean);

  const grid = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => tw(attr(g, 'w')));
  const tblW = kid(tblPr, 'tblW');
  const jc = attr(kid(tblPr, 'jc'), 'val');
  const trs = kids(tbl, 'tr');
  const rows: Row[] = [];
  let band = 0;
  trs.forEach((tr, ri) => {
    const trPr = kid(tr, 'trPr');
    const header = on(kid(trPr, 'tblHeader')) ?? false;
    const types: string[] = [];
    if (firstRow && ri === 0) types.push('firstRow');
    else if (lastRow && ri === trs.length - 1) types.push('lastRow');
    else if (!noBand) types.push(band++ % 2 === 0 ? 'band1Horz' : 'band2Horz');
    const cells: Cell[] = [];
    const tcs = kids(tr, 'tc');
    tcs.forEach((tc, ci) => {
      const tcPr = kid(tc, 'tcPr');
      const ctypes = [...types, ...(firstCol && ci === 0 ? ['firstCol'] : [])];
      const conds = ctypes.flatMap(cond);
      const prev = ctx.overlay;
      ctx.overlay = {
        pPr: [...styles.map((s) => s.pPr).filter((x): x is El => !!x), ...conds.map((c) => c.pPr).filter((x): x is El => !!x)],
        rPr: [...styles.map((s) => s.rPr).filter((x): x is El => !!x), ...conds.map((c) => c.rPr).filter((x): x is El => !!x)],
      };
      const content = blocks(ctx, tc);
      ctx.overlay = prev;
      // borders: the cell's own, then conditional style, then the table's
      const cb: Cell['borders'] = {};
      const tcB = kid(tcPr, 'tcBorders');
      const condB = conds.map((c) => kid(c.tcPr, 'tcBorders')).filter(Boolean) as El[];
      const pick = (side: 'top' | 'bottom' | 'left' | 'right', alt: string, tableSide: Border | null | undefined) => {
        for (const src of [tcB, ...condB.reverse()]) {
          const v = border(kid(src, side) ?? (alt ? kid(src, alt) : null));
          if (v !== undefined) return v;
        }
        return tableSide ?? null;
      };
      const span = num(attr(kid(tcPr, 'gridSpan'), 'val'), 1);
      const lastCol = ci === tcs.length - 1;
      cb.top = pick('top', '', ri === 0 ? tb.top : tb.insideH);
      cb.bottom = pick('bottom', '', ri === trs.length - 1 ? tb.bottom : tb.insideH);
      cb.left = pick('left', 'start', ci === 0 ? tb.left : tb.insideV);
      cb.right = pick('right', 'end', lastCol ? tb.right : tb.insideV);
      const vm = kid(tcPr, 'vMerge');
      const shdOwn = toHex(attr(kid(tcPr, 'shd'), 'fill'));
      const shdCond = conds.map((c) => toHex(attr(kid(c.tcPr, 'shd'), 'fill'))).filter(Boolean).pop();
      const shdStyle = styles.map((s) => toHex(attr(kid(s.tcPr, 'shd'), 'fill'))).filter(Boolean).pop();
      const va = attr(kid(tcPr, 'vAlign'), 'val');
      cells.push({
        blocks: content,
        span,
        ...(vm && { vmerge: attr(vm, 'val') === 'restart' ? 'restart' : 'continue' }),
        shade: shdOwn ?? shdCond ?? shdStyle ?? undefined,
        borders: cb,
        valign: va === 'center' ? 'center' : va === 'bottom' ? 'bottom' : 'top',
        margins: cellMargins(kid(tcPr, 'tcMar'), margins),
      });
    });
    const h = kid(trPr, 'trHeight');
    rows.push({ cells, header, ...(h && { height: tw(attr(h, 'val')), heightRule: attr(h, 'hRule') === 'exact' ? 'exact' : 'atLeast' }), cantSplit: on(kid(trPr, 'cantSplit')) ?? false });
  });
  // columns: the grid, or the table width shared out
  let cols = grid.length ? grid : [];
  const nCols = Math.max(...rows.map((r) => r.cells.reduce((n, c) => n + c.span, 0)), 1);
  if (cols.length < nCols) cols = [...cols, ...Array(nCols - cols.length).fill(cols.length ? cols[cols.length - 1] : 100)];
  const wType = attr(tblW, 'type');
  const rawW = attr(tblW, 'w') ?? '0';
  const pct = wType === 'pct' ? num(rawW) / (rawW.endsWith('%') ? 100 : 5000) : 0;
  const want = wType === 'dxa' ? tw(rawW) : 0;
  const sum = cols.reduce((a, b) => a + b, 0) || 1;
  if (want > 0 && Math.abs(want - sum) > 1) cols = cols.map((c) => (c * want) / sum);
  if (cols.every((c) => c <= 0)) cols = cols.map(() => 100);
  return { t: 'table', cols, rows, ...(pct > 0 && { widthPct: Math.min(pct, 1.5) }), align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left', indent: tw(attr(kid(tblPr, 'tblInd'), 'w')) };
};

/** Block content of a body, cell, header, note or text box. Section breaks are collected in ctx. */
const blocks = (ctx: Ctx, container: El, onSection?: (sectPr: El, done: Block[]) => Block[]): Block[] => {
  let out: Block[] = [];
  for (const el of kids(container)) {
    const name = localName(el);
    if (name === 'p') {
      const { para, sectPr, frames } = paragraph(ctx, el);
      out.push(para, ...frames);
      if (sectPr && onSection) out = onSection(sectPr, out);
    } else if (name === 'tbl') out.push(table(ctx, el));
    else if (name === 'sdt') out.push(...blocks(ctx, kid(el, 'sdtContent') ?? el, onSection));
    else if (name === 'customXml' || name === 'ins') out.push(...blocks(ctx, el, onSection));
    else if (name === 'altChunk') warn(ctx.doc, 'Content embedded from other files (alternative chunks) was left out.');
    else if (name === 'AlternateContent') out.push(...blocks(ctx, kid(el, 'Choice') ?? kid(el, 'Fallback') ?? el, onSection));
  }
  return out;
};

/* ---------- sections ---------- */

const pageSetup = (sectPr: El | null): PageSetup => {
  const sz = kid(sectPr, 'pgSz');
  const mar = kid(sectPr, 'pgMar');
  let w = tw(attr(sz, 'w'), 595.3);
  let h = tw(attr(sz, 'h'), 841.9);
  if (attr(sz, 'orient') === 'landscape' && w < h) [w, h] = [h, w];
  const fmt = attr(kid(sectPr, 'pgNumType'), 'fmt');
  const start = attr(kid(sectPr, 'pgNumType'), 'start');
  const cols = num(attr(kid(sectPr, 'cols'), 'num'), 1);
  return defaultPage({
    w,
    h,
    top: Math.abs(tw(attr(mar, 'top'), 72)),
    bottom: Math.abs(tw(attr(mar, 'bottom'), 72)),
    left: tw(attr(mar, 'left') ?? attr(mar, 'start'), 72) + tw(attr(mar, 'gutter')),
    right: tw(attr(mar, 'right') ?? attr(mar, 'end'), 72),
    header: tw(attr(mar, 'header'), 36),
    footer: tw(attr(mar, 'footer'), 36),
    ...(start !== null && { numStart: num(start, 1) }),
    ...(fmt && { numFmt: (['lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'decimal'].includes(fmt) ? fmt : 'decimal') as PageSetup['numFmt'] }),
    ...(cols > 1 && { cols }),
  });
};

const partBlocks = (ctx: Ctx, target: string, noteId?: string): Block[] => {
  const root = readPart(ctx.files, target);
  if (!root) return [];
  const sub: Ctx & { noteId?: string } = { ...ctx, part: target, rels: readRels(ctx.files, target), fields: [], noteId };
  return blocks(sub, root);
};

/* ---------- fonts embedded in the file ---------- */

/** Fonts embedded by Word are obfuscated: the first 32 bytes are XORed with the font key (ECMA-376 Part 2). */
export const deobfuscateFont = (data: Uint8Array, guid: string) => {
  const hex = guid.replace(/[{}-]/g, '');
  if (hex.length !== 32) return data;
  const key = new Uint8Array(16);
  for (let i = 0; i < 16; i++) key[i] = parseInt(hex.substr(30 - i * 2, 2), 16);
  const out = data.slice();
  for (let i = 0; i < 32 && i < out.length; i++) out[i] ^= key[i % 16];
  return out;
};

const embeddedFonts = (ctx: Ctx) => {
  const part = 'word/fontTable.xml';
  const root = readPart(ctx.files, part);
  if (!root) return;
  const rels = readRels(ctx.files, part);
  for (const f of kids(root, 'font')) {
    const family = attr(f, 'name');
    if (!family) continue;
    for (const [tag, bold, italic] of [
      ['embedRegular', false, false],
      ['embedBold', true, false],
      ['embedItalic', false, true],
      ['embedBoldItalic', true, true],
    ] as const) {
      const e = kid(f, tag);
      if (!e) continue;
      const rid = qattr(e, 'r:id') ?? attr(e, 'id');
      const rel = rid ? rels.get(rid) : undefined;
      const data = rel ? ctx.files[rel.target] : undefined;
      if (!data) continue;
      const key = attr(e, 'fontKey');
      const bytes = key ? deobfuscateFont(data, key) : data;
      ctx.doc.fonts.push({ family, bold, italic, bytes, from: 'document' });
    }
  }
};

/* ---------- entry ---------- */

export const parseDocx = (input: Uint8Array): Doc => {
  let files: Files;
  try {
    files = unzipSync(input);
  } catch {
    throw new Error('This is not a valid DOCX file (it could not be opened as a Word document). Old .doc files must be saved as .docx first.');
  }
  // the main part: from the package relationships (DOCX, DOCM, DOTX and DOTM differ only in type)
  const root = readPart(files, '_rels/.rels');
  let main = 'word/document.xml';
  for (const r of kids(root, 'Relationship')) if (/officeDocument$/.test(attr(r, 'Type') ?? '')) main = resolvePath('', attr(r, 'Target') ?? main);
  const body = path(readPart(files, main), 'body');
  if (!body) {
    if (files['word/document.xml'] === undefined && files['content.xml']) throw new Error('This looks like an OpenDocument file. Rename it to .odt.');
    throw new Error('This file has no document body. It may be damaged or not a Word document.');
  }
  const doc = emptyDoc('docx');
  const themeRoot = readPart(files, 'word/theme/theme1.xml');
  const scheme = all(themeRoot, 'fontScheme')[0];
  const tf = (k: string, sub: string) => attr(kid(kid(scheme, k), sub), 'typeface') ?? '';
  const theme = { major: tf('majorFont', 'latin') || 'Calibri Light', minor: tf('minorFont', 'latin') || 'Calibri', majorEA: tf('majorFont', 'ea'), minorEA: tf('minorFont', 'ea'), majorCS: tf('majorFont', 'cs'), minorCS: tf('minorFont', 'cs') };

  const ctx: Ctx = {
    files,
    doc,
    part: main,
    rels: readRels(files, main),
    styles: new Map(),
    theme,
    baseRun: { font: theme.minor || 'Calibri', size: 10 },
    basePara: defaultPara({ after: 0, line: 1 }),
    fields: [],
    noteLabels: new Map(),
    noteCount: { foot: 0, end: 0 },
  };

  // styles
  const stylesRoot = readPart(files, 'word/styles.xml');
  const defaults = kid(stylesRoot, 'docDefaults');
  applyRPr(ctx, path(defaults, 'rPrDefault', 'rPr'), ctx.baseRun);
  applyPPr(path(defaults, 'pPrDefault', 'pPr'), ctx.basePara);
  for (const s of kids(stylesRoot, 'style')) {
    const id = attr(s, 'styleId');
    if (!id) continue;
    const cond: StyleDef['cond'] = {};
    for (const c of kids(s, 'tblStylePr')) cond[attr(c, 'type') ?? ''] = { pPr: kid(c, 'pPr'), rPr: kid(c, 'rPr'), tcPr: kid(c, 'tcPr') };
    const def: StyleDef = { id, name: attr(kid(s, 'name'), 'val') ?? id, type: attr(s, 'type') ?? 'paragraph', basedOn: attr(kid(s, 'basedOn'), 'val') ?? undefined, pPr: kid(s, 'pPr'), rPr: kid(s, 'rPr'), tblPr: kid(s, 'tblPr'), tcPr: kid(s, 'tcPr'), cond };
    ctx.styles.set(id, def);
    if (def.type === 'paragraph' && (attr(s, 'default') === '1' || attr(s, 'default') === 'true')) ctx.defaultParaStyle = id;
  }
  readNumbering(ctx, readPart(files, 'word/numbering.xml'));

  const settings = readPart(files, 'word/settings.xml');
  doc.evenOdd = on(kid(settings, 'evenAndOddHeaders')) ?? false;
  doc.defaultTab = tw(attr(kid(settings, 'defaultTabStop'), 'val'), 36) || 36;

  // body, split into sections at each section break
  const sections: Section[] = [];
  let prevHeaders: HeaderSet = {};
  let prevFooters: HeaderSet = {};
  const hf = (sectPr: El | null, tag: 'headerReference' | 'footerReference', prev: HeaderSet): HeaderSet => {
    const set: HeaderSet = { ...prev };
    for (const ref of kids(sectPr, tag)) {
      const type = (attr(ref, 'type') ?? 'default') as keyof HeaderSet;
      const rid = qattr(ref, 'r:id') ?? attr(ref, 'id');
      const rel = rid ? ctx.rels.get(rid) : undefined;
      if (rel) set[type] = partBlocks(ctx, rel.target);
    }
    return set;
  };
  const close = (sectPr: El | null, content: Block[]) => {
    const headers = hf(sectPr, 'headerReference', prevHeaders);
    const footers = hf(sectPr, 'footerReference', prevFooters);
    prevHeaders = headers;
    prevFooters = footers;
    const type = attr(kid(sectPr, 'type'), 'val');
    const page = pageSetup(sectPr);
    if (page.cols) warn(doc, 'Text in columns is laid out as a single column.');
    sections.push({ page, blocks: content, headers, footers, titlePg: on(kid(sectPr, 'titlePg')) ?? false, start: type === 'continuous' ? 'continuous' : type === 'evenPage' ? 'even' : type === 'oddPage' ? 'odd' : 'next' });
  };
  const rest = blocks(ctx, body, (sectPr, done) => {
    close(sectPr, done);
    return [];
  });
  close(kid(body, 'sectPr'), rest);
  doc.sections = sections.filter((s, i) => s.blocks.length || i === sections.length - 1);

  // notes, after the body so their numbers follow the order of the references
  for (const [kind, file, store] of [
    ['foot', 'word/footnotes.xml', doc.footnotes],
    ['end', 'word/endnotes.xml', doc.endnotes],
  ] as const) {
    const rootN = readPart(files, file);
    if (!rootN) continue;
    const rels = readRels(files, file);
    for (const n of kids(rootN, kind === 'foot' ? 'footnote' : 'endnote')) {
      const id = attr(n, 'id') ?? '';
      const type = attr(n, 'type');
      if (type === 'separator' || type === 'continuationSeparator' || type === 'continuationNotice') continue;
      if (!ctx.noteLabels.has(`${kind}:${id}`)) continue;
      const sub: Ctx & { noteId?: string } = { ...ctx, part: file, rels, fields: [], noteId: id };
      store[id] = blocks(sub, n);
    }
  }

  embeddedFonts(ctx);

  // properties
  const core = readPart(files, 'docProps/core.xml');
  const prop = (n: string) => text(kids(core).find((e) => localName(e) === n)).trim();
  doc.meta = { title: prop('title'), author: prop('creator'), subject: prop('subject'), keywords: prop('keywords') };
  if (files['word/vbaProject.bin']) warn(doc, 'Macros in the file are ignored.');
  if (Object.keys(files).some((f) => f.startsWith('word/comments'))) warn(doc, 'Comments are not included in the PDF.');
  return doc;
};
