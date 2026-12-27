/*
 * The document model every reader produces (DOCX, ODT, RTF, HTML, Markdown, text), the editor
 * changes, and the layout engine turns into pages. All lengths are in points (1/72 inch).
 */

export interface RunProps {
  /** Font family as named in the document (resolved to a real font at layout time). */
  font: string;
  /** Families for East Asian and complex-script text, when the document names them. */
  fontEA?: string;
  fontCS?: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** #rrggbb */
  color?: string;
  /** Background behind the text, #rrggbb. */
  highlight?: string;
  va?: 'sup' | 'sub';
  caps?: boolean;
  smallCaps?: boolean;
}

export type Link = { url: string } | { anchor: string };

export type Inline =
  | { t: 'text'; text: string; p: RunProps; link?: Link }
  | { t: 'tab'; p: RunProps; link?: Link }
  | { t: 'br'; kind: 'line' | 'page' | 'column' }
  | { t: 'img'; id: string; w: number; h: number; link?: Link; alt?: string }
  /** Page fields are filled in per page; PAGEREF with the page of a bookmark. */
  | { t: 'field'; code: 'PAGE' | 'NUMPAGES' | 'SECTIONPAGES' | 'PAGEREF'; arg?: string; fallback: string; p: RunProps; link?: Link }
  /** A footnote or endnote reference, shown as its number. */
  | { t: 'note'; id: string; kind: 'foot' | 'end'; label: string; p: RunProps }
  /** A bookmark target (Word bookmark, heading, HTML id). */
  | { t: 'anchor'; name: string };

export interface Border {
  w: number;
  color: string;
  style?: 'single' | 'double' | 'dashed' | 'dotted';
  /** Gap between the border and the text. */
  space?: number;
}

export interface TabStop {
  pos: number;
  align: 'left' | 'center' | 'right' | 'decimal';
  leader?: 'dot' | 'hyphen' | 'underscore';
}

export interface ListRef {
  /** Numbering definition id (Doc.numbering). */
  id: string;
  level: number;
}

export interface ParaProps {
  /** Style name, for headings and the editor ("Heading 1", "Title"…). */
  style?: string;
  /** Outline level 0–8 for headings (bookmarks and the contents page). */
  level?: number;
  align: 'left' | 'center' | 'right' | 'justify';
  left: number;
  right: number;
  /** First-line indent; negative for a hanging indent. */
  first: number;
  before: number;
  after: number;
  /** For lineRule 'auto' a multiple (1 = single); otherwise points. */
  line: number;
  lineRule: 'auto' | 'exact' | 'atLeast';
  /** Ignore spacing between paragraphs of the same style. */
  contextual?: boolean;
  keepNext?: boolean;
  keepLines?: boolean;
  breakBefore?: boolean;
  rtl?: boolean;
  shade?: string;
  borders?: { top?: Border; bottom?: Border; left?: Border; right?: Border };
  tabs?: TabStop[];
  list?: ListRef;
}

export interface Para {
  t: 'p';
  pp: ParaProps;
  runs: Inline[];
  /** Properties of the paragraph mark: the height of an empty paragraph. */
  mark: RunProps;
}

export interface Cell {
  blocks: Block[];
  span: number;
  vmerge?: 'restart' | 'continue';
  shade?: string;
  borders: { top?: Border | null; bottom?: Border | null; left?: Border | null; right?: Border | null };
  valign: 'top' | 'center' | 'bottom';
  margins: { top: number; right: number; bottom: number; left: number };
}

export interface Row {
  cells: Cell[];
  /** Repeated at the top of each page the table continues on. */
  header?: boolean;
  height?: number;
  heightRule?: 'atLeast' | 'exact';
  cantSplit?: boolean;
}

export interface Table {
  t: 'table';
  /** Column widths (the table grid). */
  cols: number[];
  rows: Row[];
  align: 'left' | 'center' | 'right';
  indent: number;
  /** Width as a share of the text width (1 = full width); columns are scaled to it. */
  widthPct?: number;
}

/** A text box: its own paragraphs, drawn as a block in the flow. */
export interface Frame {
  t: 'frame';
  blocks: Block[];
  border?: Border;
  shade?: string;
  /** Width, when the document gives one. */
  w?: number;
}

export type Block = Para | Table | Frame;

export interface PageSetup {
  w: number;
  h: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Distance of the header from the top edge, and of the footer from the bottom edge. */
  header: number;
  footer: number;
  numStart?: number;
  numFmt?: NumFmt;
  /** Columns the document asks for (laid out as one column). */
  cols?: number;
}

export interface HeaderSet {
  default?: Block[];
  first?: Block[];
  even?: Block[];
}

export interface Section {
  page: PageSetup;
  blocks: Block[];
  headers: HeaderSet;
  footers: HeaderSet;
  /** Use the "first" header and footer on the section's first page. */
  titlePg: boolean;
  start: 'next' | 'continuous' | 'even' | 'odd';
}

export type NumFmt = 'decimal' | 'decimalZero' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman' | 'bullet' | 'none' | 'ordinal';

export interface ListLevel {
  fmt: NumFmt;
  /** "%1." style template; for bullets the bullet itself. */
  text: string;
  start: number;
  /** Indents for paragraphs at this level (used when the paragraph has none of its own). */
  left?: number;
  hanging?: number;
  /** Marker font and colour, e.g. Symbol for bullets. */
  p?: Partial<RunProps>;
  /** Restart after a higher level (default: yes). */
  restart?: boolean;
}

export interface Numbering {
  levels: ListLevel[];
  /** Instances sharing a counter (Word abstractNum). */
  group?: string;
  /** Per-level start overrides for this instance. */
  starts?: Record<number, number>;
}

export interface DocImage {
  bytes: Uint8Array;
  /** image/png, image/jpeg (embedded as they are) or another type (converted, if this device can). */
  mime: string;
}

export interface DocFont {
  family: string;
  bold: boolean;
  italic: boolean;
  bytes: Uint8Array;
  /** Where it came from, for the fonts list. */
  from: 'document' | 'upload' | 'device';
}

export interface DocMeta {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

export interface Doc {
  sections: Section[];
  images: Record<string, DocImage>;
  numbering: Record<string, Numbering>;
  footnotes: Record<string, Block[]>;
  endnotes: Record<string, Block[]>;
  /** Fonts embedded in the document. */
  fonts: DocFont[];
  meta: DocMeta;
  /** Different headers and footers on even pages. */
  evenOdd: boolean;
  defaultTab: number;
  /** Things that were simplified or left out, in plain words (shown to the person). */
  warnings: string[];
  /** The format it was read from. */
  format: SourceFormat;
}

export type SourceFormat = 'docx' | 'odt' | 'rtf' | 'html' | 'md' | 'txt';

export const A4: [number, number] = [595.28, 841.89];
export const LETTER: [number, number] = [612, 792];

export const DEFAULT_RUN: RunProps = { font: 'Calibri', size: 11 };

export const defaultPara = (over: Partial<ParaProps> = {}): ParaProps => ({ align: 'left', left: 0, right: 0, first: 0, before: 0, after: 8, line: 1.08, lineRule: 'auto', ...over });

export const defaultPage = (over: Partial<PageSetup> = {}): PageSetup => ({ w: A4[0], h: A4[1], top: 72, right: 72, bottom: 72, left: 72, header: 36, footer: 36, ...over });

export const emptyDoc = (format: SourceFormat): Doc => ({
  sections: [],
  images: {},
  numbering: {},
  footnotes: {},
  endnotes: {},
  fonts: [],
  meta: { title: '', author: '', subject: '', keywords: '' },
  evenOdd: false,
  defaultTab: 36,
  warnings: [],
  format,
});

/** Adds a warning once. */
export const warn = (doc: Doc, text: string) => {
  if (!doc.warnings.includes(text)) doc.warnings.push(text);
};

/** Every paragraph of a block list, tables and text boxes included, in reading order. */
export function* paragraphs(blocks: Block[]): Generator<Para> {
  for (const b of blocks) {
    if (b.t === 'p') yield b;
    else if (b.t === 'table') for (const r of b.rows) for (const c of r.cells) yield* paragraphs(c.blocks);
    else yield* paragraphs(b.blocks);
  }
}

/** Every paragraph in the document: body, headers, footers and notes. */
export function* allParagraphs(doc: Doc): Generator<Para> {
  for (const s of doc.sections) {
    yield* paragraphs(s.blocks);
    for (const set of [s.headers, s.footers]) for (const b of [set.default, set.first, set.even]) if (b) yield* paragraphs(b);
  }
  for (const n of Object.values(doc.footnotes)) yield* paragraphs(n);
  for (const n of Object.values(doc.endnotes)) yield* paragraphs(n);
}

/** Plain text of a paragraph (fields use their fallback). */
export const paraText = (p: Para) => p.runs.map((r) => (r.t === 'text' ? r.text : r.t === 'tab' ? '\t' : r.t === 'field' ? r.fallback : '')).join('');

/* ---------- list numbers ---------- */

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];
export const roman = (n: number) => {
  let s = '';
  for (const [v, r] of ROMAN) while (n >= v) {
    s += r;
    n -= v;
  }
  return s;
};
const letters = (n: number) => {
  let s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
};

export const formatNumber = (n: number, fmt: NumFmt) => {
  switch (fmt) {
    case 'decimalZero':
      return n < 10 ? `0${n}` : String(n);
    case 'lowerLetter':
      return letters(n);
    case 'upperLetter':
      return letters(n).toUpperCase();
    case 'lowerRoman':
      return roman(n);
    case 'upperRoman':
      return roman(n).toUpperCase();
    case 'ordinal':
      return `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
    case 'none':
      return '';
    default:
      return String(n);
  }
};

/** Counts list items through the document, in order, and gives each its marker text. */
export const listCounter = (doc: Doc) => {
  const counts = new Map<string, number[]>();
  return (ref: ListRef): { text: string; level: ListLevel } | null => {
    const def = doc.numbering[ref.id];
    if (!def) return null;
    const level = def.levels[Math.min(ref.level, def.levels.length - 1)];
    if (!level) return null;
    const key = def.group ?? ref.id;
    const c = counts.get(key) ?? [];
    const startOf = (l: number) => def.starts?.[l] ?? def.levels[l]?.start ?? 1;
    c[ref.level] = c[ref.level] === undefined ? startOf(ref.level) : c[ref.level] + 1;
    // deeper levels start again
    for (let l = ref.level + 1; l < c.length; l++) if (def.levels[l]?.restart !== false) c[l] = undefined as unknown as number;
    counts.set(key, c);
    if (level.fmt === 'bullet') return { text: level.text, level };
    const text = level.text.replace(/%(\d)/g, (_, d: string) => {
      const l = Number(d) - 1;
      const lv = def.levels[l];
      return formatNumber(c[l] ?? startOf(l), l === ref.level ? level.fmt : (lv?.fmt ?? 'decimal'));
    });
    return { text, level };
  };
};
