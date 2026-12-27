/*
 * Fonts: which real font draws each piece of text.
 *
 * Order of preference for a family named in the document:
 *   1. a font you added or allowed from this device, or one embedded in the document;
 *   2. a bundled open font with the same character widths as the Microsoft font
 *      (Carlito ↔ Calibri, Caladea ↔ Cambria, Liberation Sans/Serif/Mono ↔ Arial/Times New
 *      Roman/Courier New), so lines break where Word breaks them;
 *   3. the closest bundled family (sans, serif or mono).
 * Characters the chosen font cannot draw fall back, one by one, to a bundled Noto font for their
 * script (Arabic, Hebrew, Devanagari, Thai…), then to any added font that has them. What is
 * still missing (for example Chinese, Japanese and Korean, which have no bundled font) is
 * reported so the person can add a font.
 *
 * All bundled fonts are under the SIL Open Font License 1.1 (see public/fonts/doc/OFL-*.txt).
 */
import { fontkit } from '../../../lib/pdf/fontkit';
import type { Doc, RunProps } from './model';
import { allParagraphs, paragraphs } from './model';

export interface FontFile {
  family: string;
  bold: boolean;
  italic: boolean;
  bytes: Uint8Array;
  from: 'bundled' | 'document' | 'upload' | 'device';
}

/** Loads a bundled font file by name (fetch in the browser, readFile in tests). */
export type FontLoader = (file: string) => Promise<Uint8Array>;

type FkFont = {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lineGap: number;
  familyName: string;
  postscriptName: string;
  'OS/2'?: { winAscent?: number; winDescent?: number; typoAscender?: number; typoDescender?: number; typoLineGap?: number; fsSelection?: { useTypoMetrics?: boolean } };
  hasGlyphForCodePoint: (cp: number) => boolean;
  layout: (text: string) => { glyphs: { advanceWidth: number }[] };
};

export interface Face {
  key: string;
  family: string;
  bold: boolean;
  italic: boolean;
  /** Bold or italic drawn by the PDF (no such style in the font file). */
  fakeBold: boolean;
  fakeItalic: boolean;
  bytes: Uint8Array;
  from: FontFile['from'];
  /** Ascent and descent (positive) per point of font size, as Word measures them. */
  ascent: number;
  descent: number;
  has: (cp: number) => boolean;
  /** Width of text at 1 pt. */
  width: (text: string) => number;
}

/* ---------- bundled fonts ---------- */

const STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const;
const styleName = (bold: boolean, italic: boolean) => STYLES[(bold ? 1 : 0) + (italic ? 2 : 0)];

/** Bundled families and their files (four styles each). */
const BUNDLED: Record<string, string> = {
  Carlito: 'Carlito',
  Caladea: 'Caladea',
  'Liberation Sans': 'LiberationSans',
  'Liberation Serif': 'LiberationSerif',
  'Liberation Mono': 'LiberationMono',
};

/** Document family (lower case) → bundled family with matching or similar widths. */
const SUBSTITUTES: Record<string, string> = {
  calibri: 'Carlito',
  'calibri light': 'Carlito',
  carlito: 'Carlito',
  cambria: 'Caladea',
  'cambria math': 'Caladea',
  caladea: 'Caladea',
  arial: 'Liberation Sans',
  helvetica: 'Liberation Sans',
  'helvetica neue': 'Liberation Sans',
  arimo: 'Liberation Sans',
  'liberation sans': 'Liberation Sans',
  'times new roman': 'Liberation Serif',
  times: 'Liberation Serif',
  tinos: 'Liberation Serif',
  'liberation serif': 'Liberation Serif',
  'courier new': 'Liberation Mono',
  courier: 'Liberation Mono',
  cousine: 'Liberation Mono',
  'liberation mono': 'Liberation Mono',
};

/** True metric matches (shown as "same widths" in the fonts list). */
export const METRIC_MATCH = new Set(['calibri', 'cambria', 'arial', 'helvetica', 'times new roman', 'times', 'courier new', 'courier']);

/** The bundled family used for a document family. */
export const substituteFor = (family: string) => {
  const f = family.trim().toLowerCase();
  if (SUBSTITUTES[f]) return SUBSTITUTES[f];
  if (/mono|courier|consol|code|menlo|lucida console|typewriter/.test(f)) return 'Liberation Mono';
  if (/serif|times|roman|georgia|garamond|book|minion|baskerville|palatino|century|bodoni|didot|caslon|cambria|constantia|bookman|batang|mincho|song/.test(f) && !/sans/.test(f)) return 'Liberation Serif';
  if (/calibri|aptos|corbel|candara|segoe|gill|trebuchet/.test(f)) return 'Carlito';
  return 'Liberation Sans';
};

/** Scripts with a bundled Noto font (Regular and Bold). */
const SCRIPTS: { name: string; file: string; ranges: [number, number][] }[] = [
  { name: 'Arabic', file: 'NotoSansArabic', ranges: [[0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff], [0xfb50, 0xfdff], [0xfe70, 0xfeff]] },
  { name: 'Hebrew', file: 'NotoSansHebrew', ranges: [[0x0590, 0x05ff], [0xfb1d, 0xfb4f]] },
  { name: 'Devanagari', file: 'NotoSansDevanagari', ranges: [[0x0900, 0x097f], [0xa8e0, 0xa8ff]] },
  { name: 'Bengali', file: 'NotoSansBengali', ranges: [[0x0980, 0x09ff]] },
  { name: 'Gurmukhi', file: 'NotoSansGurmukhi', ranges: [[0x0a00, 0x0a7f]] },
  { name: 'Gujarati', file: 'NotoSansGujarati', ranges: [[0x0a80, 0x0aff]] },
  { name: 'Tamil', file: 'NotoSansTamil', ranges: [[0x0b80, 0x0bff]] },
  { name: 'Telugu', file: 'NotoSansTelugu', ranges: [[0x0c00, 0x0c7f]] },
  { name: 'Kannada', file: 'NotoSansKannada', ranges: [[0x0c80, 0x0cff]] },
  { name: 'Malayalam', file: 'NotoSansMalayalam', ranges: [[0x0d00, 0x0d7f]] },
  { name: 'Sinhala', file: 'NotoSansSinhala', ranges: [[0x0d80, 0x0dff]] },
  { name: 'Thai', file: 'NotoSansThai', ranges: [[0x0e00, 0x0e7f]] },
  { name: 'Lao', file: 'NotoSansLao', ranges: [[0x0e80, 0x0eff]] },
  { name: 'Armenian', file: 'NotoSansArmenian', ranges: [[0x0530, 0x058f]] },
  { name: 'Georgian', file: 'NotoSansGeorgian', ranges: [[0x10a0, 0x10ff], [0x2d00, 0x2d2f]] },
  { name: 'Ethiopic', file: 'NotoSansEthiopic', ranges: [[0x1200, 0x139f]] },
  { name: 'Khmer', file: 'NotoSansKhmer', ranges: [[0x1780, 0x17ff]] },
];

/** Chinese, Japanese, Korean: no bundled font (too large); fonts from the device or added ones are used. */
export const isCJK = (cp: number) => (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x20000 && cp <= 0x2fa1f) || (cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x3130 && cp <= 0x318f);

export const scriptOf = (cp: number) => SCRIPTS.find((s) => s.ranges.some(([a, b]) => cp >= a && cp <= b));

/** Device font families that usually cover CJK text, tried in this order. */
export const CJK_FAMILIES = ['Noto Sans CJK SC', 'Noto Sans SC', 'Source Han Sans SC', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'SimSun', 'Noto Sans CJK JP', 'Hiragino Sans', 'Yu Gothic', 'Meiryo', 'MS Gothic', 'Noto Sans CJK KR', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Arial Unicode MS'];

/* ---------- font files ---------- */

/** One font of a TrueType/OpenType collection (.ttc), as a standalone font file. */
export const ttcToTtf = (b: Uint8Array, index = 0): Uint8Array => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0) !== 0x74746366) return b; // 'ttcf'
  const n = dv.getUint32(8);
  const off = dv.getUint32(12 + Math.min(index, n - 1) * 4);
  const numTables = dv.getUint16(off + 4);
  const recs = Array.from({ length: numTables }, (_, i) => {
    const r = off + 12 + i * 16;
    return { tag: dv.getUint32(r), sum: dv.getUint32(r + 4), offset: dv.getUint32(r + 8), length: dv.getUint32(r + 12) };
  });
  const head = 12 + numTables * 16;
  const size = head + recs.reduce((s, r) => s + ((r.length + 3) & ~3), 0);
  const out = new Uint8Array(size);
  const o = new DataView(out.buffer);
  out.set(b.subarray(off, off + 12), 0);
  let pos = head;
  recs.forEach((r, i) => {
    o.setUint32(12 + i * 16, r.tag);
    o.setUint32(12 + i * 16 + 4, r.sum);
    o.setUint32(12 + i * 16 + 8, pos);
    o.setUint32(12 + i * 16 + 12, r.length);
    out.set(b.subarray(r.offset, r.offset + r.length), pos);
    pos += (r.length + 3) & ~3;
  });
  return out;
};

/** Is this a font file pdf-lib can embed (TrueType or OpenType, or a collection)? */
export const fontKind = (b: Uint8Array): 'ttf' | 'otf' | 'ttc' | 'woff' | null => {
  const sig = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (sig === 'ttcf') return 'ttc';
  if (sig === 'OTTO') return 'otf';
  if (sig === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0)) return 'ttf';
  if (sig === 'wOFF') return 'woff';
  return null;
};

/**
 * The faces in a font file the person added (or allowed from the device), with their family and
 * style read from the font itself. A collection (.ttc) gives each face; `only` keeps the one with
 * that PostScript name. Unreadable files give an empty list.
 */
export const fontFaces = (bytes: Uint8Array, from: FontFile['from'], only?: string): FontFile[] => {
  const kind = fontKind(bytes);
  if (kind !== 'ttf' && kind !== 'otf' && kind !== 'ttc') return [];
  const count = kind === 'ttc' ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8) : 1;
  const out: FontFile[] = [];
  for (let i = 0; i < Math.min(count, 64); i++) {
    try {
      const face = kind === 'ttc' ? ttcToTtf(bytes, i) : bytes;
      const fk = fontkit.create(face) as unknown as { familyName?: string; subfamilyName?: string; postscriptName?: string; 'OS/2'?: { fsSelection?: { bold?: boolean; italic?: boolean } | number } };
      if (only && fk.postscriptName !== only) continue;
      const family = (fk.familyName ?? '').trim();
      if (!family) continue;
      const sub = (fk.subfamilyName ?? '').toLowerCase();
      out.push({ family, bold: /bold|black|heavy|semibold|demibold/.test(sub), italic: /italic|oblique/.test(sub), bytes: face, from });
    } catch {
      /* a face fontkit cannot read is skipped */
    }
  }
  return out;
};

const makeFace = (file: FontFile, key: string, want: { bold: boolean; italic: boolean }): Face => {
  const bytes = fontKind(file.bytes) === 'ttc' ? ttcToTtf(file.bytes) : file.bytes;
  const fk = fontkit.create(bytes) as unknown as FkFont;
  const upm = fk.unitsPerEm || 1000;
  const os2 = fk['OS/2'];
  // Word measures lines with the Windows ascent and descent
  const asc = (os2?.winAscent || fk.ascent || upm * 0.9) / upm;
  const desc = (os2?.winDescent || Math.abs(fk.descent) || upm * 0.25) / upm;
  const cache = new Map<string, number>();
  return {
    key,
    family: file.family,
    bold: want.bold,
    italic: want.italic,
    fakeBold: want.bold && !file.bold,
    fakeItalic: want.italic && !file.italic,
    bytes,
    from: file.from,
    ascent: asc,
    descent: desc,
    has: (cp) => cp === 0x20 || cp === 0x09 || fk.hasGlyphForCodePoint(cp),
    width: (text) => {
      let w = cache.get(text);
      if (w === undefined) {
        w = 0;
        for (const g of fk.layout(text).glyphs) w += g.advanceWidth;
        w /= upm;
        if (cache.size < 20000) cache.set(text, w);
      }
      return w;
    },
  };
};

/* ---------- the font book ---------- */

export interface FontUse {
  /** Document family → what draws it. */
  family: string;
  used: string;
  from: FontFile['from'];
  /** Same character widths as the original (lines break the same way). */
  exact: boolean;
}

export class FontBook {
  private files: FontFile[] = [];
  private faces = new Map<string, Face>();
  private scriptFaces = new Map<string, Face>();
  private loaded = new Set<string>();
  /** Characters no font could draw. */
  readonly missing = new Set<string>();
  readonly uses = new Map<string, FontUse>();

  constructor(private load: FontLoader) {}

  /** Adds fonts from the document, the person or the device (preferred over bundled ones). */
  add(files: FontFile[]) {
    for (const f of files) if (fontKind(f.bytes) && fontKind(f.bytes) !== 'woff') this.files.push(f);
    this.faces.clear();
  }

  private async bundled(family: string, bold: boolean, italic: boolean) {
    const base = BUNDLED[family];
    const name = `${base}-${styleName(bold, italic)}.ttf`;
    if (this.loaded.has(name)) return;
    this.loaded.add(name);
    this.files.push({ family, bold, italic, bytes: await this.load(name), from: 'bundled' });
  }

  private async script(file: string, bold: boolean) {
    const name = `${file}-${bold ? 'Bold' : 'Regular'}.ttf`;
    if (this.loaded.has(name)) return;
    this.loaded.add(name);
    try {
      this.files.push({ family: file, bold, italic: false, bytes: await this.load(name), from: 'bundled' });
    } catch {
      /* a missing script font is reported as missing characters */
    }
  }

  private own(family: string) {
    const f = family.toLowerCase();
    return this.files.filter((x) => x.from !== 'bundled' && x.family.toLowerCase() === f);
  }

  /** Loads every font the document needs. Call before layout. */
  async prepare(doc: Doc, extra: RunProps[] = []) {
    const want = new Map<string, RunProps>();
    const scripts = new Set<string>();
    const boldScripts = new Set<string>();
    const note = (p: RunProps, text: string) => {
      for (const fam of [p.font, p.fontEA, p.fontCS]) if (fam) want.set(`${fam}|${!!p.bold}|${!!p.italic}`, { ...p, font: fam });
      for (const ch of text) {
        const s = scriptOf(ch.codePointAt(0)!);
        if (s) (p.bold ? boldScripts : scripts).add(s.file);
      }
    };
    for (const para of allParagraphs(doc)) {
      note(para.mark, '');
      for (const r of para.runs) if (r.t === 'text' || r.t === 'field' || r.t === 'tab' || r.t === 'note') note(r.p, r.t === 'text' ? r.text : r.t === 'field' ? r.fallback + '0123456789' : r.t === 'note' ? r.label : '');
    }
    for (const n of Object.values(doc.numbering)) for (const l of n.levels) if (l.p?.font) want.set(`${l.p.font}|false|false`, { font: l.p.font, size: 10 });
    for (const p of extra) note(p, '');
    want.set('Liberation Sans|false|false', { font: 'Liberation Sans', size: 10 });
    const jobs: Promise<void>[] = [];
    for (const p of want.values()) {
      const own = this.own(p.font);
      if (own.length) continue;
      jobs.push(this.bundled(substituteFor(p.font), !!p.bold, !!p.italic));
    }
    for (const s of scripts) jobs.push(this.script(s, false));
    for (const s of boldScripts) jobs.push(this.script(s, true));
    await Promise.all(jobs);
    this.faces.clear();
  }

  /** Bundled script fonts the document needed (for the fonts list). */
  get scriptFonts() {
    return [...this.loaded].filter((n) => n.startsWith('Noto')).map((n) => n.replace(/-(Regular|Bold)\.ttf$/, '').replace('NotoSans', 'Noto Sans '));
  }

  /** The face for a family and style (always returns one). */
  face(family: string, bold: boolean, italic: boolean): Face {
    const key = `${family}|${bold}|${italic}`;
    let f = this.faces.get(key);
    if (f) return f;
    const pick = (list: FontFile[]) => list.find((x) => x.bold === bold && x.italic === italic) ?? list.find((x) => x.bold === bold) ?? list.find((x) => x.italic === italic && !x.bold) ?? list.find((x) => !x.bold && !x.italic) ?? list[0];
    const own = this.own(family);
    let file = own.length ? pick(own) : undefined;
    let exact = !!file;
    if (!file) {
      const sub = substituteFor(family);
      file = pick(this.files.filter((x) => x.from === 'bundled' && x.family === sub)) ?? pick(this.files.filter((x) => x.from === 'bundled' && x.family === 'Liberation Sans'));
      exact = METRIC_MATCH.has(family.toLowerCase());
    }
    if (!file) throw new Error('No font is available.');
    f = makeFace(file, `${file.family}|${file.bold}|${file.italic}|${bold}|${italic}`, { bold, italic });
    // one Face per real file and style, shared between the families that use it
    const shared = [...this.faces.values()].find((x) => x.key === f!.key);
    if (shared) f = shared;
    this.faces.set(key, f);
    if (!this.uses.has(family)) this.uses.set(family, { family, used: file.family, from: file.from, exact });
    return f;
  }

  /** The face to draw one character with, starting from the run's face; null when nothing has it. */
  forChar(primary: Face, cp: number): Face | null {
    if (primary.has(cp)) return primary;
    const s = scriptOf(cp);
    if (s) {
      for (const bold of primary.bold ? [true, false] : [false]) {
        const key = `${s.file}|${bold}`;
        let f = this.scriptFaces.get(key);
        if (!f) {
          const file = this.files.find((x) => x.family === s.file && x.bold === bold);
          if (file) {
            f = makeFace(file, `${s.file}|${bold}|false|${primary.bold}|${primary.italic}`, { bold: primary.bold, italic: primary.italic });
            this.scriptFaces.set(key, f);
          }
        }
        if (f && f.has(cp)) return f;
      }
    }
    // any font the person added or allowed, then any bundled one
    for (const file of [...this.files.filter((x) => x.from !== 'bundled'), ...this.files.filter((x) => x.from === 'bundled')]) {
      const key = `any:${file.family}|${file.bold}|${file.italic}`;
      let f = this.scriptFaces.get(key);
      if (!f) {
        f = makeFace(file, `${file.family}|${file.bold}|${file.italic}|${primary.bold}|${primary.italic}`, { bold: primary.bold, italic: primary.italic });
        this.scriptFaces.set(key, f);
      }
      if (f.has(cp)) return f;
    }
    this.missing.add(String.fromCodePoint(cp));
    return null;
  }
}

/** Families and scripts a document uses, before fonts are loaded (for the fonts panel). */
export const documentFonts = (doc: Doc) => {
  const families = new Set<string>();
  let cjk = 0;
  for (const s of doc.sections)
    for (const p of paragraphs(s.blocks))
      for (const r of p.runs)
        if (r.t === 'text') {
          families.add(r.p.font);
          for (const ch of r.text) if (isCJK(ch.codePointAt(0)!)) cjk++;
        }
  return { families: [...families], cjk };
};
