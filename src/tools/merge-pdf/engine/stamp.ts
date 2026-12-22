/*
 * Text and images drawn on pages: headers, footers, page numbers and watermarks.
 *
 * Positions are in "visual" page space: how the page looks in a reader, after its /Rotate and
 * with its crop box. They are mapped to the page's own coordinates here, so a header lands at the
 * visual top of a rotated or offset page too. Each stamp goes into its own content stream, either
 * after the page (on top, with the page's own drawing wrapped in q/Q so it cannot leak) or before
 * it (behind the content).
 */
import { PDFArray, PDFDocument, PDFName, StandardFonts, degrees, drawImage, drawText, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFImage, type PDFOperator, type PDFPage } from 'pdf-lib';
import type { FontId, Typo } from './types';

/* ---------- fonts ---------- */

/** Code points the built-in (standard 14) fonts can draw: Windows-1252. */
const WIN_ANSI_EXTRA = new Set([0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178]);
export const winAnsi = (cp: number) => (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.has(cp);

/** Characters of `text` the built-in fonts cannot draw (each once). */
export const unsupportedChars = (text: string) => {
  const out = new Set<string>();
  for (const ch of text) if (ch !== '\n' && ch !== '\r' && ch !== '\t' && !winAnsi(ch.codePointAt(0)!)) out.add(ch);
  return [...out];
};

const STANDARD: Record<Exclude<FontId, 'custom'>, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

/** Embeds fonts on first use and reuses them for every page. */
export const fontCache = (doc: PDFDocument, custom: Uint8Array | null | undefined) => {
  const cache = new Map<string, Promise<PDFFont>>();
  return (t: Pick<Typo, 'font' | 'bold' | 'italic'>): Promise<PDFFont> => {
    if (t.font === 'custom' && !custom) throw new Error('Choose a font file first (Header & footer → Font).');
    const key = t.font === 'custom' ? 'custom' : `${t.font}-${t.bold ? 1 : 0}${t.italic ? 1 : 0}`;
    let f = cache.get(key);
    if (!f) {
      f =
        t.font === 'custom'
          ? (async () => {
              // fontkit (MIT) is only loaded when a custom font is used; this copy subsets fonts correctly
              const { fontkit } = await import('../../../lib/pdf/fontkit');
              doc.registerFontkit(fontkit);
              return doc.embedFont(custom!, { subset: true });
            })()
          : doc.embedFont(STANDARD[t.font][(t.bold ? 1 : 0) + (t.italic ? 2 : 0)]);
      cache.set(key, f);
    }
    return f;
  };
};

/** Fails early, with a plain message, when text needs a font the user has not given. */
export const checkText = (font: FontId, text: string, where: string) => {
  if (font === 'custom') return;
  const bad = unsupportedChars(text);
  if (bad.length) throw new Error(`${where}: the built-in fonts cannot draw ${bad.slice(0, 8).join(' ')}. Choose “Your font” and add a .ttf or .otf font that has these characters.`);
};

export const hexColor = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0;
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
};

/* ---------- visual page space ---------- */

export interface Visual {
  page: PDFPage;
  /** Crop box in page space. */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: 0 | 90 | 180 | 270;
  /** Size as seen. */
  W: number;
  H: number;
}

export const visual = (page: PDFPage): Visual => {
  const b = page.getCropBox();
  const rot = ((((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270) || 0;
  const W = rot % 180 ? b.height : b.width;
  const H = rot % 180 ? b.width : b.height;
  return { page, x: b.x, y: b.y, w: b.width, h: b.height, rot, W, H };
};

/** A point as seen on the page → page space. */
export const toPage = (v: Visual, vx: number, vy: number): [number, number] => {
  switch (v.rot) {
    case 90:
      return [v.x + v.w - vy, v.y + vx];
    case 180:
      return [v.x + v.w - vx, v.y + v.h - vy];
    case 270:
      return [v.x + vy, v.y + v.h - vx];
    default:
      return [v.x + vx, v.y + vy];
  }
};

const rotate = (x: number, y: number, deg: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

/* ---------- content streams ---------- */

const wrapped = new WeakSet<object>();

/** Adds operators as a new content stream on the page, on top or behind. */
export const addStream = (doc: PDFDocument, page: PDFPage, ops: PDFOperator[], behind: boolean) => {
  if (!ops.length) return;
  const ctx = doc.context;
  page.node.normalize();
  const ref = ctx.register(ctx.contentStream([pushGraphicsState(), ...ops, popGraphicsState()]));
  if (behind) {
    // normalize() made Contents an array
    const contents = page.node.Contents();
    if (contents instanceof PDFArray) contents.insert(0, ref);
    else page.node.addContentStream(ref);
    return;
  }
  // the page's own content may leave a changed coordinate system behind: wrap it in q … Q once
  if (!wrapped.has(page.node)) {
    wrapped.add(page.node);
    const start = ctx.register(ctx.contentStream([pushGraphicsState()]));
    const end = ctx.register(ctx.contentStream([popGraphicsState()]));
    page.node.wrapContentStreams(start, end);
  }
  page.node.addContentStream(ref);
};

const opacityState = (doc: PDFDocument, page: PDFPage, opacity: number): PDFName | undefined => {
  if (opacity >= 1) return undefined;
  const gs = doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity });
  return page.node.newExtGState('GS', gs);
};

export interface TextOp {
  text: string;
  font: PDFFont;
  size: number;
  color: string;
  opacity?: number;
  /** Where the text's centre goes (visual space) … */
  cx: number;
  cy: number;
  /** … and its angle there, counter-clockwise as seen. */
  angle?: number;
}

/** Text centred on a visual point, at any angle. */
export const textOps = (doc: PDFDocument, v: Visual, t: TextOp): PDFOperator[] => {
  const width = t.font.widthOfTextAtSize(t.text, t.size);
  const capHeight = t.font.heightAtSize(t.size, { descender: false }) * 0.72;
  const a = t.angle ?? 0;
  // the text's origin (baseline, left) so that its centre lands on (cx, cy)
  const [ox, oy] = rotate(-width / 2, -capHeight / 2, a);
  const [px, py] = toPage(v, t.cx + ox, t.cy + oy);
  const fontKey = v.page.node.newFontDictionary(t.font.name, t.font.ref);
  return drawText(t.font.encodeText(t.text), {
    color: hexColor(t.color),
    font: fontKey,
    size: t.size,
    rotate: degrees(a + v.rot),
    xSkew: degrees(0),
    ySkew: degrees(0),
    x: px,
    y: py,
    graphicsState: opacityState(doc, v.page, t.opacity ?? 1),
  });
};

/** An image centred on a visual point, `width` wide (visual units), at any angle. */
export const imageOps = (doc: PDFDocument, v: Visual, img: PDFImage, o: { cx: number; cy: number; width: number; angle?: number; opacity?: number }): PDFOperator[] => {
  const w = o.width;
  const h = (img.height / img.width) * w;
  const a = o.angle ?? 0;
  const [ox, oy] = rotate(-w / 2, -h / 2, a);
  const [px, py] = toPage(v, o.cx + ox, o.cy + oy);
  const key = v.page.node.newXObject('Image', img.ref);
  return drawImage(key, { x: px, y: py, width: w, height: h, rotate: degrees(a + v.rot), xSkew: degrees(0), ySkew: degrees(0), graphicsState: opacityState(doc, v.page, o.opacity ?? 1) });
};

/** Text width at a size: for laying out lines. */
export const widthOf = (font: PDFFont, text: string, size: number) => font.widthOfTextAtSize(text, size);

/** Shortens text with an ellipsis to fit a width. */
export const fit = (font: PDFFont, text: string, size: number, max: number) => {
  if (widthOf(font, text, size) <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (widthOf(font, text.slice(0, mid) + '…', size) <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + '…';
};

