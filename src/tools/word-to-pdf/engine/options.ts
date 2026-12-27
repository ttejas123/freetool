/*
 * Conversion settings, their defaults and the page list parser. No dependencies, so the page can
 * use them without loading the conversion engine.
 */
import { A4, LETTER, paragraphs, type Doc, type DocImage } from './model';

export const PAPER: Record<string, [number, number]> = { a4: A4, letter: LETTER, legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28], b5: [498.9, 708.66] };
export const MARGINS: Record<string, { top: number; right: number; bottom: number; left: number }> = {
  normal: { top: 72, right: 72, bottom: 72, left: 72 },
  narrow: { top: 36, right: 36, bottom: 36, left: 36 },
  moderate: { top: 72, right: 54, bottom: 72, left: 54 },
  wide: { top: 72, right: 144, bottom: 72, left: 144 },
};

export type Corner = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface ConvertOptions {
  page: {
    size: 'document' | keyof typeof PAPER;
    orientation: 'document' | 'portrait' | 'landscape';
    margins: 'document' | keyof typeof MARGINS | 'custom';
    custom: { top: number; right: number; bottom: number; left: number };
  };
  numbers: { on: boolean; position: Corner; format: string; start: number; skipFront: boolean; size: number; color: string };
  watermark: { kind: 'none' | 'text' | 'image'; text: string; color: string; size: number; opacity: number; angle: number; image: DocImage | null; scale: number; behind: boolean };
  cover: { on: boolean; title: string; subtitle: string; author: string; date: string; background: string; accent: string };
  contents: { on: boolean; title: string; depth: number };
  bookmarks: boolean;
  meta: { title: string; author: string; subject: string; keywords: string };
  quality: 'high' | 'balanced' | 'small';
  objectStreams: boolean;
  password: { on: boolean; open: string; owner: string; print: boolean; copy: boolean; edit: boolean };
  /** Pages to export ("1-3, 5"); empty for all. Counted in the final file, cover and contents included. */
  pages: string;
  /** Changes to all body text: size as a share (1 = as is), line spacing (0 = as is), space after paragraphs in points (-1 = as is). */
  text: { scale: number; line: number; after: number };
}

export const QUALITY: Record<ConvertOptions['quality'], { quality: number; maxSide: number } | null> = {
  high: null,
  balanced: { quality: 0.8, maxSide: 2200 },
  small: { quality: 0.62, maxSide: 1400 },
};

export const defaultOptions = (): ConvertOptions => ({
  page: { size: 'document', orientation: 'document', margins: 'document', custom: { top: 72, right: 72, bottom: 72, left: 72 } },
  numbers: { on: false, position: 'bottom-center', format: 'Page {n} of {total}', start: 1, skipFront: true, size: 10, color: '#444444' },
  watermark: { kind: 'none', text: 'DRAFT', color: '#c0392b', size: 72, opacity: 0.15, angle: 45, image: null, scale: 0.4, behind: false },
  cover: { on: false, title: '', subtitle: '', author: '', date: '', background: '#ffffff', accent: '#5b2be0' },
  contents: { on: false, title: 'Contents', depth: 3 },
  bookmarks: true,
  meta: { title: '', author: '', subject: '', keywords: '' },
  quality: 'balanced',
  objectStreams: true,
  password: { on: false, open: '', owner: '', print: true, copy: true, edit: true },
  pages: '',
  text: { scale: 1, line: 0, after: -1 },
});

/** "1-3, 5, 8-" → 0-based page indices (sorted, unique). Throws a readable error. */
export const parsePages = (spec: string, count: number): number[] => {
  const s = spec.trim();
  if (!s) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (const part of s.split(/[,;]+/)) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(\d+)?\s*[-–]\s*(\d+)?$/.exec(p);
    if (m) {
      const a = m[1] ? Number(m[1]) : 1;
      const b = m[2] ? Number(m[2]) : count;
      if (a < 1 || b < a) throw new Error(`“${p}” is not a valid range.`);
      for (let i = a; i <= Math.min(b, count); i++) out.add(i - 1);
    } else if (/^\d+$/.test(p)) {
      const n = Number(p);
      if (n < 1 || n > count) throw new Error(`Page ${n} does not exist (the PDF has ${count} pages).`);
      out.add(n - 1);
    } else throw new Error(`“${p}” is not a page number or range.`);
  }
  if (!out.size) throw new Error('No pages are selected.');
  return [...out].sort((a, b) => a - b);
};

/** True when the document's own headers or footers already show page numbers. */
export const ownPageNumbers = (doc: Doc) =>
  doc.sections.some((s) => [s.headers, s.footers].some((set) => [set.default, set.first, set.even].some((b) => b && [...paragraphs(b)].some((p) => p.runs.some((r) => r.t === 'field' && (r.code === 'PAGE' || r.code === 'NUMPAGES'))))));

