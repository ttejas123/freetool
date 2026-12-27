/*
 * RTF → document model. Reads text and its formatting, paragraphs, lists (by the marker text the
 * writer saves with each item), tables, PNG and JPEG pictures, links, page fields, footnotes,
 * headers and footers, page size and margins, and code pages for older non-Unicode files.
 */
import { defaultPage, defaultPara, emptyDoc, warn, type Block, type Border, type Cell, type Doc, type HeaderSet, type Inline, type Link, type Para, type ParaProps, type Row, type RunProps, type Section, type Table } from './model';
import { sniffImage } from './xml';

const CHARSET_CP: Record<number, number> = { 0: 1252, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 77: 10000 };
const CP_LABEL: Record<number, string> = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258' };

const decoders = new Map<number, TextDecoder>();
const decoder = (cp: number) => {
  let d = decoders.get(cp);
  if (!d) {
    try {
      d = new TextDecoder(CP_LABEL[cp] ?? 'windows-1252');
    } catch {
      d = new TextDecoder('windows-1252');
    }
    decoders.set(cp, d);
  }
  return d;
};

const META_WORDS: Partial<Record<string, Set<string>>> = {
  skip: new Set(),
  fonttbl: new Set(['f', 'fcharset', 'cpg']),
  colortbl: new Set(['red', 'green', 'blue']),
  stylesheet: new Set(['s', 'outlinelevel', 'cs', 'ds', 'ts']),
  info: new Set(),
  title: new Set(['u']),
  author: new Set(['u']),
  subject: new Set(['u']),
  keywords: new Set(['u']),
  fldinst: new Set(),
  bkmkstart: new Set(),
  pict: new Set(['pngblip', 'jpegblip', 'emfblip', 'wmetafile', 'macpict', 'dibitmap', 'wbitmap', 'picw', 'pich', 'picwgoal', 'pichgoal', 'picscalex', 'picscaley']),
};

/** Bullets written in Symbol and Wingdings, as the characters they show. */
const SYMBOL_FONT: Record<string, string> = { '·': '•', '§': '▪', 'ü': '✓', 'û': '✗', 'Ø': '➢', v: '❖', n: '■', l: '●', q: '❑', o: '□', 'è': '➔', 'à': '→', '¨': '○', '°': '°', '±': '±', '´': '×', '¸': '÷', '£': '≤', '³': '≥', '¹': '≠', '»': '≈', '¥': '∞', 'Ò': '®', 'Ó': '©', 'Ô': '™' };

const SYMBOL_WORDS: Record<string, string> = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', zwj: '\u200d', zwnj: '\u200c', ltrmark: '\u200e', rtlmark: '\u200f' };

/** Destinations whose contents are not text. */
const SKIP_DEST = new Set(['filetbl', 'revtbl', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'pgdsctbl', 'listtable', 'listoverridetable', 'nonshppict', 'bkmkend', 'mmathPr', 'fldtype', 'datafield', 'wgrffmtfilter', 'xe', 'tc', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'template', 'objdata', 'objclass', 'objname', 'blipuid', 'docvar', 'pnseclvl', 'atnid', 'atnauthor', 'annotation', 'atrfstart', 'atrfend', 'atndate', 'atnref', 'operator', 'company', 'creatim', 'revtim', 'printim', 'buptim', 'comment', 'doccomm', 'hlinkbase', 'userprops', 'passwordhash', 'protusertbl', 'mhtmltag', 'htmltag', 'factoidname', 'oldcprops', 'oldpprops', 'oldsprops', 'oldtprops', 'shpinst', 'sp', 'sn', 'sv', 'listpicture', 'pntxta', 'pntxtb', 'xform', 'category', 'manager', 'pgptbl']);

type Dest = 'body' | 'skip' | 'fonttbl' | 'colortbl' | 'stylesheet' | 'info' | 'title' | 'author' | 'subject' | 'keywords' | 'pict' | 'fldinst' | 'fldrslt' | 'listtext' | 'bkmkstart';

interface Group {
  dest: Dest;
  rp: RunProps & { hidden?: boolean; fontIdx?: number };
  uc: number;
  link?: Link;
  /** The field this group belongs to, if any. */
  field?: Field;
  /** The block list text goes to (body, header, footnote). */
  target: Target;
}

interface Field {
  inst: string;
  result: string;
  kind?: 'link' | 'page' | 'other';
  link?: Link;
  rp?: RunProps;
  emitted?: boolean;
}

interface Target {
  blocks: Block[];
  para: Para | null;
  pp: ParaProps;
  /** Table being built: rows done and the row in progress. */
  rows: Row[];
  cells: Cell[];
  cellBlocks: Block[];
  rowDef: RowDef;
  tableDef?: RowDef;
}

interface CellDef {
  x: number;
  hmerge?: 'first' | 'cont';
  vmerge?: 'first' | 'cont';
  shade?: number;
  borders: Partial<Record<'top' | 'bottom' | 'left' | 'right', Border>>;
  valign?: Cell['valign'];
}

interface RowDef {
  cells: CellDef[];
  header: boolean;
  align: Table['align'];
  left: number;
  height?: number;
}

type PP = ParaProps & { intbl?: boolean };

const newRowDef = (): RowDef => ({ cells: [], header: false, align: 'left', left: 0 });
const newTarget = (): Target => ({ blocks: [], para: null, pp: defaultPara({ after: 0, line: 1 }), rows: [], cells: [], cellBlocks: [], rowDef: newRowDef() });

export const parseRtf = (src: string): Doc => {
  const doc = emptyDoc('rtf');
  if (!src.trimStart().startsWith('{\\rtf')) throw new Error('This is not a valid RTF file.');
  const fonts = new Map<number, { name: string; cp?: number }>();
  const colors: (string | null)[] = [];
  const styles = new Map<number, { name: string; level?: number }>();
  let defaultCp = 1252;
  let defaultFont = 0;
  const page = defaultPage({ w: 612, h: 792, top: 72, bottom: 72, left: 90, right: 90 });
  let pageSet = false;
  const sections: Section[] = [];
  const body = newTarget();
  const headers: HeaderSet = {};
  const footers: HeaderSet = {};
  let titlePg = false;
  let noteCount = { foot: 0, end: 0 };
  let endnotesByDefault = false;
  let imgCount = 0;

  const baseRun = (): Group['rp'] => ({ font: fonts.get(defaultFont)?.name ?? 'Times New Roman', size: 12, fontIdx: defaultFont });
  let g: Group = { dest: 'body', rp: baseRun(), uc: 1, target: body };
  const stack: Group[] = [];

  // pending font-table / colour / style entries
  let fontEntry: { idx: number; name: string; cp?: number } | null = null;
  let color = { r: 0, g: 0, b: 0, set: false };
  let styleEntry: { idx: number; name: string; level?: number } | null = null;
  // picture being read
  let pict: { kind: string; hex: string[]; w: number; h: number; gw: number; gh: number; sx: number; sy: number } | null = null;
  let bookmark = '';
  let pendingBreak = false;
  let skipChars = 0;
  let bytes: number[] = [];

  const cpOf = () => fonts.get(g.rp.fontIdx ?? -1)?.cp ?? defaultCp;

  /* ---------- output ---------- */

  const runProps = (): RunProps => {
    const { hidden: _h, fontIdx: _f, ...p } = g.rp;
    void _h;
    void _f;
    return p;
  };

  const para = (t: Target): Para => {
    if (!t.para) {
      const intbl = !!(t.pp as PP).intbl;
      if (!intbl && t.rows.length) closeTable(t);
      const pp = { ...t.pp };
      if (pendingBreak && t === body) {
        pp.breakBefore = true;
        pendingBreak = false;
      }
      t.para = { t: 'p', pp, runs: [], mark: runProps() };
      (intbl ? t.cellBlocks : t.blocks).push(t.para);
    }
    return t.para;
  };

  const emitText = (text: string) => {
    let s = text;
    if (!s) return;
    switch (g.dest) {
      case 'fonttbl':
        if (fontEntry) fontEntry.name += s;
        return;
      case 'stylesheet':
        if (styleEntry) styleEntry.name += s;
        return;
      case 'title':
      case 'author':
      case 'subject':
      case 'keywords':
        doc.meta[g.dest] += s;
        return;
      case 'fldinst':
        if (g.field) g.field.inst += s;
        return;
      case 'bkmkstart':
        bookmark += s;
        return;
      case 'pict':
        pict?.hex.push(s);
        return;
      case 'skip':
      case 'colortbl':
      case 'info':
        return;
    }
    if (g.rp.hidden) return;
    if (g.field?.kind === 'page') {
      g.field.result += s;
      return;
    }
    const p = para(g.target);
    const link = g.link;
    const rp = runProps();
    if (/^(symbol|wingdings)/i.test(rp.font)) {
      s = [...s].map((ch) => SYMBOL_FONT[ch] ?? ch).join('');
      rp.font = 'Arial';
    }
    const prev = p.runs.at(-1);
    if (prev?.t === 'text' && JSON.stringify(prev.p) === JSON.stringify(rp) && JSON.stringify(prev.link) === JSON.stringify(link)) prev.text += s;
    else p.runs.push({ t: 'text', text: s, p: rp, ...(link && { link }) });
  };

  const emitInline = (i: Inline) => {
    if (g.dest !== 'body' && g.dest !== 'fldrslt' && g.dest !== 'listtext') return;
    if (g.rp.hidden) return;
    para(g.target).runs.push(i);
  };

  const flushBytes = () => {
    if (!bytes.length) return;
    const s = decoder(cpOf()).decode(new Uint8Array(bytes));
    bytes = [];
    emitText(s);
  };

  const endPara = (t: Target) => {
    const p = para(t);
    // a heading style names its outline level
    if (p.pp.style && p.pp.level === undefined) {
      const m = /^heading\s*(\d)$/i.exec(p.pp.style);
      if (m) p.pp.level = Number(m[1]) - 1;
    }
    t.para = null;
  };

  const closeTable = (t: Target) => {
    if (!t.rows.length) return;
    const def = t.tableDef ?? t.rowDef;
    // columns from all row cell boundaries
    const xs = new Set<number>();
    for (const r of t.rows) {
      const bounds = (r as Row & { _x?: number[] })._x ?? [];
      bounds.forEach((x) => xs.add(x));
    }
    const sorted = [...xs].sort((a, b) => a - b);
    const left = def.left;
    const cols = sorted.map((x, i) => Math.max(6, x - (i ? sorted[i - 1] : left)));
    for (const r of t.rows) {
      const bounds = (r as Row & { _x?: number[] })._x ?? [];
      let prev = left;
      r.cells.forEach((c, i) => {
        const end = bounds[i] ?? prev;
        const startIdx = sorted.findIndex((x) => x > prev);
        const endIdx = sorted.indexOf(end);
        c.span = Math.max(1, endIdx - startIdx + 1);
        prev = end;
      });
      delete (r as Row & { _x?: number[] })._x;
    }
    t.blocks.push({ t: 'table', cols, rows: t.rows, align: def.align, indent: Math.max(0, left) });
    t.rows = [];
    t.tableDef = undefined;
  };

  const endCell = (t: Target) => {
    if (t.para) endPara(t);
    const i = t.cells.length;
    const def = t.rowDef.cells[i] ?? { x: (t.rowDef.cells.at(-1)?.x ?? 0) + 1440, borders: {} };
    const blocks = t.cellBlocks.length ? t.cellBlocks : [{ t: 'p' as const, pp: defaultPara({ after: 0, line: 1 }), runs: [], mark: runProps() }];
    t.cells.push({
      blocks,
      span: 1,
      ...(def.vmerge && { vmerge: def.vmerge === 'first' ? ('restart' as const) : ('continue' as const) }),
      ...(def.shade !== undefined && colors[def.shade] && { shade: colors[def.shade]! }),
      borders: { top: def.borders.top ?? null, bottom: def.borders.bottom ?? null, left: def.borders.left ?? null, right: def.borders.right ?? null },
      valign: def.valign ?? 'top',
      margins: { top: 0, right: 5.4, bottom: 0, left: 5.4 },
    });
    t.cellBlocks = [];
  };

  const endRow = (t: Target) => {
    if (t.para) endCell(t);
    // horizontally merged cells join the first one
    const defs = t.rowDef.cells;
    const cells: Cell[] = [];
    const xs: number[] = [];
    t.cells.forEach((c, i) => {
      const d = defs[i];
      if (d?.hmerge === 'cont' && cells.length) {
        xs[xs.length - 1] = d.x;
        return;
      }
      cells.push(c);
      xs.push(d?.x ?? (xs.at(-1) ?? 0) + 1440);
    });
    const row: Row & { _x?: number[] } = { cells, ...(t.rowDef.header && { header: true }), ...(t.rowDef.height && { height: Math.abs(t.rowDef.height), heightRule: t.rowDef.height < 0 ? ('exact' as const) : ('atLeast' as const) }) };
    row._x = xs;
    t.rows.push(row);
    t.tableDef ??= t.rowDef;
    t.cells = [];
  };

  const pushSection = () => {
    if (body.para) endPara(body);
    closeTable(body);
    sections.push({ page: { ...page }, blocks: body.blocks.splice(0), headers: { ...headers }, footers: { ...footers }, titlePg, start: 'next' });
  };

  /* ---------- control words ---------- */

  let lastBorder: Border | null = null;
  let borderSide: { cell?: CellDef; side: 'top' | 'bottom' | 'left' | 'right' } | { para: true; side: 'top' | 'bottom' | 'left' | 'right' } | null = null;
  let cellDef: CellDef = { x: 0, borders: {} };

  const control = (word: string, arg: number | null, hasArg: boolean) => {
    // inside tables of fonts, colours and styles only their own words count
    const allowed = META_WORDS[g.dest];
    if (allowed && !allowed.has(word)) return;
    if (g.dest === 'listtext' && (word === 'pard' || word === 'par')) return;
    const t = g.target;
    const pp = t.pp;
    const rp = g.rp;
    const n = arg ?? 0;
    switch (word) {
      // document
      case 'ansicpg':
        defaultCp = n;
        return;
      case 'deff':
        defaultFont = n;
        return;
      case 'uc':
        g.uc = n;
        return;
      case 'paperw':
      case 'pgwsxn':
        page.w = n / 20;
        pageSet = true;
        return;
      case 'paperh':
      case 'pghsxn':
        page.h = n / 20;
        pageSet = true;
        return;
      case 'margl':
      case 'marglsxn':
        page.left = n / 20;
        return;
      case 'margr':
      case 'margrsxn':
        page.right = n / 20;
        return;
      case 'margt':
      case 'margtsxn':
        page.top = n / 20;
        return;
      case 'margb':
      case 'margbsxn':
        page.bottom = n / 20;
        return;
      case 'headery':
        page.header = n / 20;
        return;
      case 'footery':
        page.footer = n / 20;
        return;
      case 'landscape':
      case 'lndscpsxn':
        if (page.w < page.h) [page.w, page.h] = [page.h, page.w];
        return;
      case 'titlepg':
        titlePg = true;
        return;
      case 'fet':
        endnotesByDefault = n === 1;
        return;
      case 'sect':
        pushSection();
        return;
      case 'sectd':
        return;
      case 'cols':
        if (n > 1) warn(doc, 'Text in columns is shown in one column.');
        return;
      // font table, colours, styles
      case 'f':
        if (g.dest === 'fonttbl') {
          if (fontEntry) fonts.set(fontEntry.idx, { name: fontEntry.name.replace(/;\s*$/, '').trim(), cp: fontEntry.cp });
          fontEntry = { idx: n, name: '' };
        } else {
          rp.fontIdx = n;
          const f = fonts.get(n);
          if (f) rp.font = f.name;
        }
        return;
      case 'fcharset':
        if (fontEntry) fontEntry.cp = CHARSET_CP[n] ?? fontEntry.cp;
        return;
      case 'cpg':
        if (fontEntry) fontEntry.cp = n;
        return;
      case 'red':
        color.r = n;
        color.set = true;
        return;
      case 'green':
        color.g = n;
        color.set = true;
        return;
      case 'blue':
        color.b = n;
        color.set = true;
        return;
      case 's':
        if (g.dest === 'stylesheet') styleEntry = { idx: n, name: '' };
        else {
          const st = styles.get(n);
          if (st) {
            pp.style = st.name;
            if (st.level !== undefined) pp.level = st.level;
          }
        }
        return;
      case 'cs':
      case 'ds':
      case 'ts':
        if (g.dest === 'stylesheet') styleEntry = null;
        return;
      case 'outlinelevel':
        if (g.dest === 'stylesheet' && styleEntry) styleEntry.level = n;
        else if (n < 9) pp.level = n;
        return;
      // characters
      case 'plain': {
        const keepFont = baseRun();
        g.rp = keepFont;
        return;
      }
      case 'b':
        rp.bold = !hasArg || n !== 0;
        return;
      case 'i':
        rp.italic = !hasArg || n !== 0;
        return;
      case 'ul':
      case 'uld':
      case 'uldb':
      case 'uldash':
      case 'ulth':
      case 'ulw':
      case 'ulwave':
        rp.underline = !hasArg || n !== 0;
        return;
      case 'ulnone':
        rp.underline = false;
        return;
      case 'strike':
      case 'striked':
        rp.strike = !hasArg || n !== 0;
        return;
      case 'fs':
        if (n > 0) rp.size = n / 2;
        return;
      case 'cf':
        rp.color = colors[n] ?? undefined;
        return;
      case 'highlight':
      case 'cb':
      case 'chcbpat':
        rp.highlight = n ? (colors[n] ?? undefined) : undefined;
        return;
      case 'super':
        rp.va = 'sup';
        return;
      case 'sub':
        rp.va = 'sub';
        return;
      case 'nosupersub':
        rp.va = undefined;
        return;
      case 'up':
        rp.va = n ? 'sup' : undefined;
        return;
      case 'dn':
        rp.va = n ? 'sub' : undefined;
        return;
      case 'caps':
        rp.caps = !hasArg || n !== 0;
        return;
      case 'scaps':
        rp.smallCaps = !hasArg || n !== 0;
        return;
      case 'v':
        rp.hidden = !hasArg || n !== 0;
        return;
      // paragraphs
      case 'pard':
        t.pp = defaultPara({ after: 0, line: 1 });
        borderSide = null;
        return;
      case 'par':
        endPara(t);
        return;
      case 'ql':
        pp.align = 'left';
        return;
      case 'qc':
        pp.align = 'center';
        return;
      case 'qr':
        pp.align = 'right';
        return;
      case 'qj':
      case 'qd':
        pp.align = 'justify';
        return;
      case 'li':
      case 'lin':
        pp.left = n / 20;
        return;
      case 'ri':
      case 'rin':
        pp.right = n / 20;
        return;
      case 'fi':
        pp.first = n / 20;
        return;
      case 'sb':
        pp.before = n / 20;
        return;
      case 'sa':
        pp.after = n / 20;
        return;
      case 'sl':
        if (n === 0) Object.assign(pp, { line: 1, lineRule: 'auto' });
        else Object.assign(pp, { line: Math.abs(n) / 20, lineRule: n < 0 ? 'exact' : 'atLeast' });
        return;
      case 'slmult':
        if (n === 1 && pp.lineRule !== 'auto') Object.assign(pp, { line: (pp.line * 20) / 240, lineRule: 'auto' });
        return;
      case 'keepn':
        pp.keepNext = true;
        return;
      case 'keep':
        pp.keepLines = true;
        return;
      case 'pagebb':
        pp.breakBefore = true;
        return;
      case 'rtlpar':
        pp.rtl = true;
        return;
      case 'ltrpar':
        pp.rtl = false;
        return;
      case 'cbpat':
        if (colors[n]) pp.shade = colors[n]!;
        return;
      case 'intbl':
        (pp as PP).intbl = true;
        return;
      case 'itap':
        if (n > 1) warn(doc, 'Tables inside tables are shown as plain text.');
        return;
      case 'line':
        emitInline({ t: 'br', kind: 'line' });
        return;
      case 'page':
        if (g.target === body) {
          if (body.para && body.para.runs.length) emitInline({ t: 'br', kind: 'page' });
          else pendingBreak = true;
        }
        return;
      case 'column':
        emitInline({ t: 'br', kind: 'column' });
        return;
      case 'tab':
        if (g.dest === 'listtext') emitInline({ t: 'tab', p: runProps() });
        else emitInline({ t: 'tab', p: runProps(), ...(g.link && { link: g.link }) });
        return;
      case 'cell':
      case 'nestcell':
        if (word === 'cell') endCell(t);
        else endPara(t);
        return;
      case 'row':
        endRow(t);
        return;
      case 'nestrow':
        return;
      // table definitions
      case 'trowd':
        t.rowDef = newRowDef();
        cellDef = { x: 0, borders: {} };
        return;
      case 'trhdr':
        t.rowDef.header = true;
        return;
      case 'trqc':
        t.rowDef.align = 'center';
        return;
      case 'trqr':
        t.rowDef.align = 'right';
        return;
      case 'trleft':
        t.rowDef.left = n / 20;
        return;
      case 'trrh':
        if (n) t.rowDef.height = n / 20;
        return;
      case 'clmgf':
        cellDef.hmerge = 'first';
        return;
      case 'clmrg':
        cellDef.hmerge = 'cont';
        return;
      case 'clvmgf':
        cellDef.vmerge = 'first';
        return;
      case 'clvmrg':
        cellDef.vmerge = 'cont';
        return;
      case 'clcbpat':
        cellDef.shade = n;
        return;
      case 'clvertalc':
        cellDef.valign = 'center';
        return;
      case 'clvertalb':
        cellDef.valign = 'bottom';
        return;
      case 'clbrdrt':
      case 'clbrdrb':
      case 'clbrdrl':
      case 'clbrdrr':
        borderSide = { cell: cellDef, side: ({ t: 'top', b: 'bottom', l: 'left', r: 'right' } as const)[word[6] as 't' | 'b' | 'l' | 'r'] };
        lastBorder = { w: 0.5, color: '#000000' };
        cellDef.borders[borderSide.side] = lastBorder;
        return;
      case 'brdrt':
      case 'brdrb':
      case 'brdrl':
      case 'brdrr':
        borderSide = { para: true, side: ({ t: 'top', b: 'bottom', l: 'left', r: 'right' } as const)[word[4] as 't' | 'b' | 'l' | 'r'] };
        lastBorder = { w: 0.5, color: '#000000' };
        pp.borders = { ...(pp.borders ?? {}), [borderSide.side]: lastBorder };
        return;
      case 'brdrw':
        if (lastBorder) lastBorder.w = Math.max(0.25, n / 20);
        return;
      case 'brdrcf':
        if (lastBorder && colors[n]) lastBorder.color = colors[n]!;
        return;
      case 'brdrnone':
      case 'brdrnil':
        if (borderSide && 'cell' in borderSide && borderSide.cell) delete borderSide.cell.borders[borderSide.side];
        else if (borderSide && pp.borders) delete pp.borders[borderSide.side];
        lastBorder = null;
        return;
      case 'brdrdb':
        if (lastBorder) lastBorder.style = 'double';
        return;
      case 'brdrdash':
        if (lastBorder) lastBorder.style = 'dashed';
        return;
      case 'brdrdot':
        if (lastBorder) lastBorder.style = 'dotted';
        return;
      case 'brsp':
        if (lastBorder) lastBorder.space = n / 20;
        return;
      case 'cellx':
        cellDef.x = n;
        t.rowDef.cells.push({ ...cellDef, x: n / 20 });
        cellDef = { x: 0, borders: {} };
        borderSide = null;
        return;
      // pictures
      case 'pngblip':
      case 'jpegblip':
      case 'emfblip':
      case 'wmetafile':
      case 'macpict':
      case 'dibitmap':
      case 'wbitmap':
        if (pict) pict.kind = word;
        return;
      case 'picw':
        if (pict) pict.w = n;
        return;
      case 'pich':
        if (pict) pict.h = n;
        return;
      case 'picwgoal':
        if (pict) pict.gw = n / 20;
        return;
      case 'pichgoal':
        if (pict) pict.gh = n / 20;
        return;
      case 'picscalex':
        if (pict) pict.sx = n / 100;
        return;
      case 'picscaley':
        if (pict) pict.sy = n / 100;
        return;
      // notes
      case 'chftn':
        if (g.target !== body && noteLabel) emitText(noteLabel);
        return;
      case 'ftnalt':
        noteAlt = true;
        return;
      case 'chpgn':
        emitInline({ t: 'field', code: 'PAGE', fallback: '1', p: runProps() });
        return;
    }
    const sym = SYMBOL_WORDS[word];
    if (sym) emitText(sym);
  };

  let noteLabel: string | null = null;
  let noteAlt = false;

  /* ---------- groups ---------- */

  const DEST_WORDS: Record<string, Dest> = { fonttbl: 'fonttbl', colortbl: 'colortbl', stylesheet: 'stylesheet', info: 'info', title: 'title', author: 'author', subject: 'subject', keywords: 'keywords', pict: 'pict', fldinst: 'fldinst', fldrslt: 'fldrslt', listtext: 'listtext', pntext: 'listtext', bkmkstart: 'bkmkstart' };

  /** Destinations start a group's first control word; returns true when handled. */
  const destination = (word: string, starred: boolean): boolean => {
    if (g.dest === 'skip') return true;
    if (word === 'field') {
      g.field = { inst: '', result: '' };
      return true;
    }
    if (word === 'shppict' || word === 'result' || word === 'shprslt') return true;
    if (word === 'object') {
      warn(doc, 'Embedded objects (for example spreadsheets) are shown by their saved picture, when there is one.');
      return true;
    }
    if (DEST_WORDS[word]) {
      const d = DEST_WORDS[word];
      if (d === 'fldrslt' && g.field) {
        const f = g.field;
        const inst = f.inst.trim();
        const link = /^HYPERLINK\s+(?:\\l\s+)?"([^"]*)"/i.exec(inst);
        const local = /\\l\s+"([^"]+)"/i.exec(inst);
        if (link || local) {
          f.kind = 'link';
          const target = local ? { anchor: local[1] } : /^(https?:|mailto:|ftp:|tel:)/i.test(link![1]) ? { url: link![1] } : undefined;
          if (target) {
            g.link = target;
            g.rp = { ...g.rp, color: g.rp.color ?? '#0563c1' };
          }
        } else if (/^(PAGE|NUMPAGES|SECTIONPAGES|PAGEREF)\b/i.test(inst)) {
          f.kind = 'page';
          f.rp = runProps();
        } else f.kind = 'other';
        g.dest = 'body';
        return true;
      }
      if (d === 'pict') pict = { kind: '', hex: [], w: 0, h: 0, gw: 0, gh: 0, sx: 1, sy: 1 };
      if (d === 'bkmkstart') bookmark = '';
      if (d === 'listtext') {
        g.dest = 'listtext';
        return true;
      }
      g.dest = d;
      return true;
    }
    if (word === 'header' || word === 'headerl' || word === 'headerr' || word === 'headerf' || word === 'footer' || word === 'footerl' || word === 'footerr' || word === 'footerf') {
      const t = newTarget();
      g.target = t;
      g.dest = 'body';
      g.rp = baseRun();
      const set = word.startsWith('header') ? headers : footers;
      const which = word.endsWith('f') ? 'first' : word.endsWith('l') ? 'even' : 'default';
      if (word.endsWith('l')) doc.evenOdd = true;
      set[which] = t.blocks;
      return true;
    }
    if (word === 'footnote') {
      const kind = noteAlt !== endnotesByDefault ? 'end' : 'foot';
      noteAlt = false;
      noteCount = { ...noteCount, [kind]: noteCount[kind] + 1 };
      const id = `rtf-${kind}-${noteCount[kind]}`;
      noteLabel = String(noteCount[kind]);
      // the reference mark in the text, then the note's own paragraphs
      const outer = g.target;
      para(outer).runs.push({ t: 'note', id, kind, label: noteLabel, p: { ...runProps(), va: 'sup' } });
      const t = newTarget();
      g.target = t;
      g.dest = 'body';
      (kind === 'foot' ? doc.footnotes : doc.endnotes)[id] = t.blocks;
      return true;
    }
    if (starred || SKIP_DEST.has(word)) {
      g.dest = 'skip';
      return true;
    }
    return false;
  };

  const closeGroup = (closed: Group) => {
    switch (closed.dest) {
      case 'fonttbl':
        if (fontEntry) fonts.set(fontEntry.idx, { name: fontEntry.name.replace(/;\s*$/, '').trim(), cp: fontEntry.cp });
        fontEntry = null;
        if (stack.at(-1)?.dest !== 'fonttbl') g.rp = baseRun();
        break;
      case 'stylesheet':
        if (styleEntry) {
          styles.set(styleEntry.idx, { name: styleEntry.name.replace(/;\s*$/, '').trim(), level: styleEntry.level });
          styleEntry = null;
        }
        break;
      case 'bkmkstart':
        if (bookmark.trim()) para(g.target).runs.push({ t: 'anchor', name: bookmark.trim() });
        break;
      case 'pict':
        if (pict) {
          const p = pict;
          pict = null;
          if (p.kind === 'pngblip' || p.kind === 'jpegblip') {
            const hex = p.hex.join('').replace(/[^0-9a-f]/gi, '');
            const data = new Uint8Array(hex.length >> 1);
            for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.substr(i * 2, 2), 16);
            const id = `rtf-img-${++imgCount}`;
            doc.images[id] = { bytes: data, mime: sniffImage(data) };
            // goal size is in twips; picw/pich of PNG and JPEG are pixels
            const w = (p.gw || (p.w * 0.75)) * p.sx;
            const h = (p.gh || (p.h * 0.75)) * p.sy;
            if (g.dest === 'body' || g.dest === 'fldrslt' || g.dest === 'listtext') emitInline({ t: 'img', id, w: w || 100, h: h || 100 });
          } else if (p.kind) warn(doc, 'Some pictures are in an old Windows drawing format and are left out.');
        }
        break;
    }
    if (closed.field && closed.field.kind === 'page' && !closed.field.emitted && stack.at(-1)?.field !== closed.field) {
      const f = closed.field;
      f.emitted = true;
      const m = /^(PAGE|NUMPAGES|SECTIONPAGES|PAGEREF)\b\s*([^\s\\]*)/i.exec(f.inst.trim())!;
      const code = m[1].toUpperCase() as 'PAGE' | 'NUMPAGES' | 'SECTIONPAGES' | 'PAGEREF';
      const parent = stack.at(-1);
      if (parent) {
        const saved = g;
        g = parent;
        emitInline({ t: 'field', code, ...(code === 'PAGEREF' && m[2] && { arg: m[2] }), fallback: f.result.trim() || '1', p: f.rp ?? runProps() });
        g = saved;
      }
    }
  };

  /* ---------- tokenizer ---------- */

  const len = src.length;
  let i = 0;
  let groupStart = false;
  while (i < len) {
    const c = src[i];
    if (c === '{') {
      flushBytes();
      stack.push(g);
      g = { ...g, rp: { ...g.rp } };
      groupStart = true;
      i++;
      continue;
    }
    if (c === '}') {
      flushBytes();
      const closed = g;
      g = stack.pop() ?? g;
      closeGroup(closed);
      // field results end with their group; a link stops at the end of its field
      i++;
      groupStart = false;
      continue;
    }
    if (c === '\\') {
      const next = src[i + 1];
      if (next === "'") {
        const hex = src.substr(i + 2, 2);
        i += 4;
        if (skipChars > 0) {
          skipChars--;
          continue;
        }
        bytes.push(parseInt(hex, 16));
        groupStart = false;
        continue;
      }
      if (next && /[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < len && /[a-zA-Z]/.test(src[j])) j++;
        const word = src.slice(i + 1, j);
        let arg: number | null = null;
        let hasArg = false;
        const m = /^-?\d+/.exec(src.slice(j, j + 12));
        if (m) {
          arg = Number(m[0]);
          hasArg = true;
          j += m[0].length;
        }
        if (src[j] === ' ') j++;
        i = j;
        if (word === 'bin' && arg) {
          // raw binary data (rare); skipped
          i += arg;
          continue;
        }
        if (skipChars > 0 && word !== 'u') {
          skipChars--;
          continue;
        }
        flushBytes();
        if (word === 'u' && arg !== null) {
          emitText(String.fromCharCode(arg < 0 ? arg + 65536 : arg));
          skipChars = g.uc;
          groupStart = false;
          continue;
        }
        const starred = src.slice(Math.max(0, i - word.length - 3), i).includes('\\*\\');
        if (groupStart) {
          groupStart = false;
          if (destination(word, starred)) continue;
        }
        control(word, arg, hasArg);
        continue;
      }
      // control symbols
      i += 2;
      if (skipChars > 0) {
        skipChars--;
        continue;
      }
      flushBytes();
      switch (next) {
        case '\\':
        case '{':
        case '}':
          emitText(next);
          break;
        case '~':
          emitText('\u00a0');
          break;
        case '_':
          emitText('\u2011');
          break;
        case '-':
          break;
        case '*':
          groupStart = true;
          continue;
        case '\n':
        case '\r':
          control('par', null, false);
          break;
        case ':':
          break;
        case '|':
          break;
      }
      groupStart = false;
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    // plain text up to the next special character
    let j = i;
    while (j < len && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}' && src[j] !== '\r' && src[j] !== '\n') j++;
    let s = src.slice(i, j);
    i = j;
    groupStart = false;
    if (skipChars > 0) {
      const k = Math.min(skipChars, s.length);
      s = s.slice(k);
      skipChars -= k;
    }
    if (!s) continue;
    if (g.dest === 'colortbl') {
      for (const ch of s) {
        if (ch !== ';') continue;
        colors.push(color.set ? `#${[color.r, color.g, color.b].map((v) => v.toString(16).padStart(2, '0')).join('')}` : null);
        color = { r: 0, g: 0, b: 0, set: false };
      }
      continue;
    }
    if (g.dest === 'pict') {
      emitText(s);
      continue;
    }
    // text bytes go through the code page like \'hh, so non-ASCII text in old files reads right
    if (/[\u0080-\uffff]/.test(s)) {
      flushBytes();
      emitText(s);
    } else {
      for (let k = 0; k < s.length; k++) bytes.push(s.charCodeAt(k));
      flushBytes();
    }
  }
  flushBytes();
  if (body.para) {
    if (body.para.runs.length) endPara(body);
    else {
      body.blocks.splice(body.blocks.indexOf(body.para), 1);
      body.para = null;
    }
  }
  closeTable(body);
  if (body.blocks.length || !sections.length) sections.push({ page: { ...page }, blocks: body.blocks, headers, footers, titlePg, start: 'next' });
  // later sections keep the page of the first unless they set their own
  if (!pageSet) for (const s of sections) Object.assign(s.page, { w: 612, h: 792 });
  for (const s of sections) {
    clean(s.blocks);
    if (!s.blocks.length) s.blocks.push({ t: 'p', pp: defaultPara(), runs: [], mark: { font: 'Times New Roman', size: 12 } });
    for (const set of [s.headers, s.footers]) for (const k of ['default', 'first', 'even'] as const) if (set[k]) clean(set[k]!);
  }
  for (const n of [...Object.values(doc.footnotes), ...Object.values(doc.endnotes)]) clean(n);
  doc.sections = sections;
  for (const k of ['title', 'author', 'subject', 'keywords'] as const) doc.meta[k] = doc.meta[k].trim();
  return doc;
};

/** Removes the table marker kept on paragraph settings while reading, and closes tables in cells. */
const clean = (blocks: Block[]) => {
  for (const b of blocks) {
    if (b.t === 'p') delete (b.pp as PP).intbl;
    else if (b.t === 'table') for (const r of b.rows) for (const c of r.cells) clean(c.blocks);
    else clean(b.blocks);
  }
};
