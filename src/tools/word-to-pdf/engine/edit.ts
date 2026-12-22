/*
 * Editing in the page: a section of the document model is written out as HTML for a
 * contentEditable view, and read back with the HTML reader after changes. Every element carries
 * data-k, the key of the settings it had (paragraph spacing, borders, tabs, list, run fonts…), so
 * what was not changed comes back exactly; only style values the person changed override them.
 * Page fields, notes, tabs, bookmarks and list numbers are kept as non-editable pieces.
 */
import { parseHtml, type Kept } from './html';
import { listCounter, paragraphs, type Block, type Cell, type Doc, type Inline, type Link, type Para, type RunProps, type Section, type Table } from './model';

export interface EditSession {
  html: string;
  kept: Map<string, Kept>;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pt = (n: number) => `${Math.round(n * 100) / 100}pt`;

/** Fonts a browser may not have, shown with the bundled font of the same widths. */
const FALLBACK: Record<string, string> = {
  calibri: 'Carlito',
  cambria: 'Caladea',
  arial: 'Liberation Sans',
  helvetica: 'Liberation Sans',
  'times new roman': 'Liberation Serif',
  times: 'Liberation Serif',
  'courier new': 'Liberation Mono',
  courier: 'Liberation Mono',
};
const family = (f: string) => {
  const alt = FALLBACK[f.toLowerCase()];
  // single quotes: the stack goes inside a double-quoted style attribute
  const q = (n: string) => `'${n.replace(/['";<>\\]/g, '')}'`;
  return `${q(f)}${alt ? `, ${q(alt)}` : ''}, sans-serif`;
};

export const runStyle = (p: RunProps) => {
  const deco = [p.underline && 'underline', p.strike && 'line-through'].filter(Boolean).join(' ');
  return [
    `font-family: ${family(p.font)}`,
    `font-size: ${pt(p.size)}`,
    p.bold && 'font-weight: 700',
    p.italic && 'font-style: italic',
    deco && `text-decoration: ${deco}`,
    p.color && `color: ${p.color}`,
    p.highlight && `background-color: ${p.highlight}`,
    p.va === 'sup' && 'vertical-align: super',
    p.va === 'sub' && 'vertical-align: sub',
    p.caps && 'text-transform: uppercase',
    p.smallCaps && 'font-variant: small-caps',
  ]
    .filter(Boolean)
    .join('; ');
};

const paraStyle = (p: Para) => {
  const pp = p.pp;
  const line = pp.lineRule === 'auto' ? `${Math.round(pp.line * 1.15 * 100) / 100}` : pt(pp.line);
  return [
    pp.align !== 'left' && `text-align: ${pp.align}`,
    pp.left && `margin-left: ${pt(pp.left)}`,
    pp.right && `margin-right: ${pt(pp.right)}`,
    pp.first && `text-indent: ${pt(pp.first)}`,
    `margin-top: ${pt(pp.before)}`,
    `margin-bottom: ${pt(pp.after)}`,
    `line-height: ${line}`,
    pp.shade && `background-color: ${pp.shade}`,
    pp.rtl && 'direction: rtl',
    pp.borders?.top && `border-top: ${pt(pp.borders.top.w)} solid ${pp.borders.top.color}`,
    pp.borders?.bottom && `border-bottom: ${pt(pp.borders.bottom.w)} solid ${pp.borders.bottom.color}`,
  ]
    .filter(Boolean)
    .join('; ');
};

const linkOpen = (l: Link) => ('url' in l ? `<a href="${esc(l.url)}">` : `<a href="#${esc(l.anchor)}">`);

class Writer {
  kept = new Map<string, Kept>();
  private n = 0;
  constructor(
    private url: (id: string) => string | null,
    private marker: ReturnType<typeof listCounter>,
  ) {}

  key(k: Kept) {
    const id = `k${++this.n}`;
    this.kept.set(id, k);
    return id;
  }

  /** A run of text in a span that remembers its settings. */
  span(p: RunProps, inner: string, extra = '') {
    const style = runStyle(p);
    return `<span data-k="${this.key({ style, rp: p })}" style="${style}"${extra}>${inner}</span>`;
  }

  inline(r: Inline): string {
    switch (r.t) {
      case 'text':
        return this.span(r.p, esc(r.text));
      case 'tab': {
        const style = `${runStyle(r.p)}; white-space: pre`;
        return `<span data-k="${this.key({ style, rp: r.p })}" data-tab="" contenteditable="false" style="${style}">\t</span>`;
      }
      case 'br':
        return r.kind === 'page' ? '<br data-page="">' : '<br>';
      case 'img': {
        const src = this.url(r.id);
        const alt = esc(r.alt ?? '');
        const size = `width: ${pt(r.w)}; height: ${pt(r.h)}`;
        return src ? `<img data-id="${esc(r.id)}" src="${src}" alt="${alt}" style="${size}">` : `<img data-id="${esc(r.id)}" alt="${alt}" style="${size}; background: #eee">`;
      }
      case 'field':
        return this.span(r.p, esc(r.fallback || '#'), ` data-field="${r.code}" data-fallback="${esc(r.fallback)}"${r.arg ? ` data-arg="${esc(r.arg)}"` : ''} contenteditable="false" title="Page number, filled in on each page"`);
      case 'note':
        return this.span(r.p, esc(r.label), ` data-note="${esc(r.id)}" data-kind="${r.kind}" contenteditable="false" title="Note"`);
      case 'anchor':
        return `<a data-anchor="${esc(r.name)}"></a>`;
    }
  }

  runs(runs: Inline[]) {
    let out = '';
    let open: Link | undefined;
    for (const r of runs) {
      const link = 'link' in r ? r.link : undefined;
      if (open && (!link || JSON.stringify(link) !== JSON.stringify(open))) {
        out += '</a>';
        open = undefined;
      }
      if (link && !open) {
        out += linkOpen(link);
        open = link;
      }
      out += this.inline(r);
    }
    if (open) out += '</a>';
    return out;
  }

  para(p: Para) {
    const style = paraStyle(p);
    const tag = p.pp.level !== undefined && p.pp.level < 6 ? `h${p.pp.level + 1}` : 'p';
    let marker = '';
    if (p.pp.list) {
      const m = this.marker(p.pp.list);
      if (m?.text) {
        const hang = Math.max(12, -p.pp.first || 18);
        marker = `<span data-marker="" contenteditable="false" style="display: inline-block; min-width: ${pt(hang)}; text-indent: 0; ${runStyle({ ...p.mark, ...(m.level.p ?? {}) })}">${esc(m.text)}</span>`;
      }
    }
    const body = this.runs(p.runs) || '<br>';
    return `<${tag} data-k="${this.key({ style, pp: p.pp })}" style="${style}">${marker}${body}</${tag}>`;
  }

  table(t: Table) {
    const total = t.cols.reduce((a, b) => a + b, 0);
    const tStyle = `border-collapse: collapse; ${t.widthPct ? `width: ${Math.round(t.widthPct * 100)}%` : `width: ${pt(total)}`}`;
    const { rows, ...rest } = t;
    const key = this.key({ style: tStyle, table: { ...rest, rows: rows.map(({ cells: _c, ...r }) => (void _c, r)) } });
    // row spans from vertical merges
    const spanOf = (ri: number, col: number) => {
      let n = 1;
      for (let k = ri + 1; k < rows.length; k++) {
        let c = 0;
        const cell = rows[k].cells.find((x) => {
          const at = c;
          c += x.span;
          return at === col;
        });
        if (cell?.vmerge !== 'continue') break;
        n++;
      }
      return n;
    };
    const head = rows.filter((r) => r.header).length;
    let html = `<table data-k="${key}" style="${tStyle}">`;
    rows.forEach((r, ri) => {
      if (ri === 0 && head) html += '<thead>';
      if (ri === head && head) html += '</thead><tbody>';
      if (ri === 0 && !head) html += '<tbody>';
      html += '<tr>';
      let col = 0;
      for (const c of r.cells) {
        const at = col;
        col += c.span;
        if (c.vmerge === 'continue') continue;
        const rs = c.vmerge === 'restart' ? spanOf(ri, at) : 1;
        const width = ri === 0 && c.span === 1 && total ? `width: ${Math.round((t.cols[at] / total) * 1000) / 10}%; ` : '';
        const style = `${width}${cellStyle(c)}`;
        const { blocks: _b, span: _s, vmerge: _v, ...cell } = c;
        void _b;
        void _s;
        void _v;
        html += `<td data-k="${this.key({ style, cell })}" style="${style}"${c.span > 1 ? ` colspan="${c.span}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${this.blocks(c.blocks)}</td>`;
      }
      html += '</tr>';
    });
    return `${html}</tbody></table>`;
  }

  blocks(blocks: Block[]): string {
    return blocks
      .map((b) => {
        if (b.t === 'p') return (b.pp.breakBefore ? '<div data-break="" contenteditable="false" class="ft-break"></div>' : '') + this.para({ ...b, pp: { ...b.pp, breakBefore: false } });
        if (b.t === 'table') return this.table(b);
        const style = `${b.border ? `border: ${pt(b.border.w)} solid ${b.border.color}; ` : ''}${b.shade ? `background-color: ${b.shade}; ` : ''}padding: 6pt; margin: 6pt 0`;
        const { blocks: inner, ...frame } = b;
        return `<div data-k="${this.key({ style, frame })}" style="${style}">${this.blocks(inner)}</div>`;
      })
      .join('');
  }
}

const cellStyle = (c: Cell) => {
  const side = (s: 'top' | 'right' | 'bottom' | 'left') => {
    const b = c.borders[s];
    return b ? `border-${s}: ${pt(b.w)} solid ${b.color}` : `border-${s}: 1px dashed #d4d4d8`;
  };
  return [side('top'), side('right'), side('bottom'), side('left'), c.shade && `background-color: ${c.shade}`, `vertical-align: ${c.valign === 'center' ? 'middle' : c.valign}`, `padding: ${pt(c.margins.top)} ${pt(c.margins.right)} ${pt(c.margins.bottom)} ${pt(c.margins.left)}`].filter(Boolean).join('; ');
};

/** One section as editable HTML. `url` gives a displayable address for a picture (or null). */
export const sectionToHtml = (doc: Doc, si: number, url: (id: string) => string | null): EditSession => {
  // list numbers count through the whole document, so earlier sections are counted first
  const marker = listCounter(doc);
  for (let k = 0; k < si; k++) for (const p of paragraphs(doc.sections[k].blocks)) if (p.pp.list) marker(p.pp.list);
  const w = new Writer(url, marker);
  return { html: w.blocks(doc.sections[si].blocks), kept: w.kept };
};

/** Reads edited HTML back into blocks for the section. */
export const htmlToBlocks = (html: string, doc: Doc, session: EditSession): { blocks: Block[]; images: Doc['images'] } => {
  const read = parseHtml(`<!doctype html><html><body>${html}</body></html>`, { format: 'html', images: doc.images, keep: (k) => session.kept.get(k), keepSpaces: true, font: mainFamily(doc), size: 11 });
  const blocks = read.sections[0]?.blocks ?? [];
  return { blocks, images: { ...doc.images, ...read.images } };
};

const mainFamily = (doc: Doc) => {
  const count = new Map<string, number>();
  for (const s of doc.sections) for (const p of paragraphs(s.blocks)) for (const r of p.runs) if (r.t === 'text') count.set(r.p.font, (count.get(r.p.font) ?? 0) + r.text.length);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Calibri';
};

/* ---------- headers and footers ---------- */

/** Header or footer text of the first section, with {page} and {pages} for page fields. */
export const headerText = (doc: Doc, which: 'headers' | 'footers'): string => {
  const blocks = doc.sections[0]?.[which].default ?? [];
  return [...paragraphs(blocks)]
    .map((p) => p.runs.map((r) => (r.t === 'text' ? r.text : r.t === 'tab' ? '\t' : r.t === 'field' ? (r.code === 'PAGE' ? '{page}' : r.code === 'NUMPAGES' ? '{pages}' : r.fallback) : '')).join(''))
    .join('\n');
};

/**
 * Sets the header or footer text of every section (first-page and even-page versions included),
 * keeping the look of the first run. {page} and {pages} become page fields. Empty text removes it.
 */
export const setHeaderText = (doc: Doc, which: 'headers' | 'footers', text: string, align?: Para['pp']['align']): Doc => {
  const old = doc.sections[0]?.[which].default ?? [];
  const first = [...paragraphs(old)][0];
  const firstRun = first?.runs.find((r): r is Extract<Inline, { t: 'text' }> => r.t === 'text');
  const p: RunProps = firstRun?.p ?? first?.mark ?? { font: mainFamily(doc), size: 9, color: '#555555' };
  const blocks: Block[] = text.trim()
    ? text.split('\n').map((line) => {
        const runs: Inline[] = [];
        for (const part of line.split(/(\{page\}|\{pages\}|\t)/)) {
          if (!part) continue;
          if (part === '{page}') runs.push({ t: 'field', code: 'PAGE', fallback: '1', p });
          else if (part === '{pages}') runs.push({ t: 'field', code: 'NUMPAGES', fallback: '1', p });
          else if (part === '\t') runs.push({ t: 'tab', p });
          else runs.push({ t: 'text', text: part, p });
        }
        return { t: 'p', pp: { ...(first?.pp ?? { left: 0, right: 0, first: 0, before: 0, after: 0, line: 1, lineRule: 'auto' as const }), align: align ?? first?.pp.align ?? 'center', list: undefined }, runs, mark: p };
      })
    : [];
  const sections: Section[] = doc.sections.map((s) => ({ ...s, [which]: blocks.length ? { default: blocks, ...(s[which].first && { first: blocks }), ...(s[which].even && { even: blocks }) } : {} }));
  return { ...doc, sections };
};

/* ---------- pictures ---------- */

export interface PictureUse {
  id: string;
  w: number;
  h: number;
  count: number;
}

/** Pictures in the body, with their shown size. */
export const pictures = (doc: Doc): PictureUse[] => {
  const map = new Map<string, PictureUse>();
  for (const s of doc.sections)
    for (const p of paragraphs(s.blocks))
      for (const r of p.runs)
        if (r.t === 'img') {
          const u = map.get(r.id);
          if (u) u.count++;
          else map.set(r.id, { id: r.id, w: r.w, h: r.h, count: 1 });
        }
  return [...map.values()];
};

const mapRuns = (doc: Doc, fn: (r: Inline) => Inline | null): Doc => {
  const walk = (blocks: Block[]): Block[] =>
    blocks.map((b) => {
      if (b.t === 'p') return { ...b, runs: b.runs.map(fn).filter((r): r is Inline => r !== null) };
      if (b.t === 'table') return { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: walk(c.blocks) })) })) };
      return { ...b, blocks: walk(b.blocks) };
    });
  return { ...doc, sections: doc.sections.map((s) => ({ ...s, blocks: walk(s.blocks) })) };
};

/** Sets a picture's width (height follows), everywhere it is used. */
export const resizePicture = (doc: Doc, id: string, width: number): Doc => mapRuns(doc, (r) => (r.t === 'img' && r.id === id ? { ...r, w: width, h: (r.h * width) / r.w } : r));

/** Takes a picture out of the document. */
export const removePicture = (doc: Doc, id: string): Doc => {
  const next = mapRuns(doc, (r) => (r.t === 'img' && r.id === id ? null : r));
  const images = { ...next.images };
  delete images[id];
  return { ...next, images };
};

/** The widest a picture can be: the text width of the first section. */
export const textWidth = (doc: Doc) => {
  const p = doc.sections[0]?.page;
  return p ? p.w - p.left - p.right : 451;
};
