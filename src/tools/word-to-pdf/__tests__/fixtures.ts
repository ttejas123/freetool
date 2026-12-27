/*
 * Test documents made with the `docx` package (MIT), the way Word stores them: styles, lists,
 * tables with merged cells and repeated header rows, pictures, headers and footers with page
 * fields, footnotes, bookmarks and links, several languages, a second section in landscape Letter,
 * and a font embedded in the file (obfuscated, as Word does).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  PageReference,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalMergeType,
  WidthType,
} from 'docx';

/** The project's public/fonts/doc (found from node_modules, since tests run from a temp copy). */
export const FONT_DIR = join(dirname(createRequire(import.meta.url).resolve('pdf-lib/package.json')), '..', '..', 'public', 'fonts', 'doc');
export const font = (name: string) => new Uint8Array(readFileSync(join(FONT_DIR, name)));

/** A small RGB PNG (w×h) with a colour gradient. */
export const png = (w: number, h: number) => {
  const crcT = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (1 + w * 3) + 1 + x * 3;
      raw[o] = (x * 255) / w;
      raw[o + 1] = (y * 255) / h;
      raw[o + 2] = 160;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const cell = (text: string, opts: Partial<ConstructorParameters<typeof TableCell>[0]> = {}) => new TableCell({ children: [new Paragraph({ children: [new TextRun(text)] })], ...opts });

/** The big test document. */
export const richDocx = async () => {
  const header = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun('Quarterly Review')] })] });
  const footer = new Footer({
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES] })] })],
  });
  const rows = [
    new TableRow({ tableHeader: true, children: ['Region', 'Q1', 'Q2', 'Q3'].map((t) => cell(t, { shading: { type: ShadingType.CLEAR, fill: 'D9E2F3', color: 'auto' } })) }),
    new TableRow({ children: [cell('North', { rowSpan: 2, verticalMerge: VerticalMergeType.RESTART }), cell('10'), cell('12'), cell('14')] }),
    // the docx package adds the continuing cell of a row span by itself
    new TableRow({ children: [cell('11'), cell('13'), cell('15')] }),
    new TableRow({ children: [cell('Total across all regions', { columnSpan: 3 }), cell('80')] }),
    ...Array.from({ length: 40 }, (_, i) => new TableRow({ children: [cell(`Row ${i + 1}`), cell(String(i)), cell(String(i * 2)), cell(String(i * 3))] })),
  ];
  const doc = new Document({
    title: 'Quarterly Review',
    creator: 'Fixture Author',
    subject: 'Test',
    keywords: 'alpha, beta',
    fonts: [{ name: 'Fixture Serif', data: Buffer.from(font('Caladea-Regular.ttf')) }],
    numbering: {
      config: [
        {
          reference: 'steps',
          levels: [
            { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
            { level: 1, format: LevelFormat.LOWER_LETTER, text: '%2)', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 1440, hanging: 360 } } } },
          ],
        },
      ],
    },
    footnotes: { 1: { children: [new Paragraph('Source: internal figures.')] } },
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
        headers: { default: header },
        footers: { default: footer },
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new Bookmark({ id: 'intro', children: [new TextRun('Introduction')] })] }),
          new Paragraph({
            children: [
              new TextRun('Plain, '),
              new TextRun({ text: 'bold', bold: true }),
              new TextRun(', '),
              new TextRun({ text: 'italic', italics: true }),
              new TextRun(', '),
              new TextRun({ text: 'red underlined', color: 'FF0000', underline: {} }),
              new TextRun(' and a note'),
              new FootnoteReferenceRun(1),
              new TextRun('. Visit '),
              new ExternalHyperlink({ link: 'https://example.com/report', children: [new TextRun({ text: 'the report', style: 'Hyperlink' })] }),
              new TextRun('. '),
            ],
          }),
          new Paragraph({ children: [new TextRun({ text: 'Embedded font line', font: 'Fixture Serif', size: 28 })] }),
          new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: [new TextRun('First step')] }),
          new Paragraph({ numbering: { reference: 'steps', level: 1 }, children: [new TextRun('Sub step')] }),
          new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: [new TextRun('Second step')] }),
          new Paragraph({ children: [new ImageRun({ type: 'png', data: Buffer.from(png(120, 60)), transformation: { width: 240, height: 120 } })] }),
          new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Languages')] }),
          new Paragraph({ children: [new TextRun('Ελληνικά — Русский — Tiếng Việt')] }),
          new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'مرحبا بالعالم 2026', rightToLeft: true })] }),
          new Paragraph({ bidirectional: true, children: [new TextRun({ text: 'שלום עולם', rightToLeft: true })] }),
          new Paragraph({ children: [new TextRun('हिन्दी भाषा — ภาษาไทย')] }),
          new Paragraph({ children: [new TextRun('中文字符 and 日本語')] }),
          new Paragraph({ children: [new InternalHyperlink({ anchor: 'intro', children: [new TextRun('Back to the introduction')] }), new TextRun(' (page '), new PageReference('intro'), new TextRun(')')] }),
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Figures')] }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
              left: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
              right: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '999999' },
              insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '999999' },
            },
            rows,
          }),
          new Paragraph({ children: [new PageBreak(), new TextRun('After a page break.')] }),
        ],
      },
      {
        properties: { page: { size: { width: 12240, height: 15840, orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
        children: [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Landscape appendix')] }), new Paragraph('Wide pages for wide tables.')],
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
};

/** A plain document with many paragraphs, for page breaking and speed. */
export const longDocx = async (paras: number) => {
  const words = 'the quick brown fox jumps over the lazy dog while seven wizards quietly judge boxing matches'.split(' ');
  const children = Array.from({ length: paras }, (_, i) =>
    i % 25 === 0 ? new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(`Chapter ${i / 25 + 1}`)] }) : new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: [new TextRun(Array.from({ length: 60 }, (_, k) => words[(i * 7 + k) % words.length]).join(' '))] }),
  );
  const doc = new Document({ sections: [{ children }] });
  return new Uint8Array(await Packer.toBuffer(doc));
};
