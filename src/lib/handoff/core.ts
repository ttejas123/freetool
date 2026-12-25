/*
 * Hand-off between FreeTool tools, entirely inside this browser: one tool leaves a palette, a
 * picture or PDF files for another, which picks them up once when it opens. Nothing is uploaded.
 * This file is the pure part (shape, validation, age limit), so it can be tested in Node; the
 * storage (IndexedDB) is in ./client.
 */

/** Tools that can receive a hand-off, with their routes. */
export const HANDOFF_TARGETS = {
  'image-filter': '/image-filter/',
  'remove-background': '/remove-background/',
  'pattern-generator': '/pattern-generator/',
  'svg-tracer': '/svg-tracer/',
  'geo-art': '/geo-art/',
  'pixel-art': '/pixel-art/',
  'data-visualizer': '/data-visualizer/',
  'pipeline-builder': '/pipeline-builder/',
  'merge-pdf': '/merge-pdf/',
  'ocr-tool': '/ocr-tool/',
  'data-converter': '/data-converter/',
  'sql-playground': '/sql-playground/',
  'json-formatter': '/json-formatter/',
  'diff-checker': '/diff-checker/',
  'compression-tool': '/compression-tool/',
} as const;
export type HandoffTarget = keyof typeof HANDOFF_TARGETS;

export interface Handoff {
  v: 1;
  /** Tool that sent it, e.g. "color-palette". */
  from: string;
  to: HandoffTarget;
  /** #rrggbb, at most 32. */
  colors: string[];
  /** Optional names for the colours (same order). */
  names?: string[];
  /** Optional picture (PNG, JPG or WebP), at most 40 MB. */
  image?: Blob;
  imageName?: string;
  /** Optional PDF files (at most 20, each at most 200 MB), with their names. */
  files?: Blob[];
  fileNames?: string[];
  /** Optional text data (CSV, JSON, SQL or plain text), at most 64 MB, with a file name. */
  text?: string;
  textName?: string;
  /** When it was left (ms since 1970). */
  at: number;
}

/** A hand-off older than this is ignored (the person has moved on). */
export const HANDOFF_MAX_AGE = 30 * 60 * 1000;
export const HANDOFF_MAX_COLORS = 32;
export const HANDOFF_MAX_IMAGE = 40 * 1024 * 1024;
export const HANDOFF_MAX_FILES = 20;
export const HANDOFF_MAX_FILE = 200 * 1024 * 1024;
/** Characters of text data. */
export const HANDOFF_MAX_TEXT = 64 * 1024 * 1024;

const HEX = /^#[0-9a-f]{6}$/;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** Checks something read back from storage; returns a clean hand-off for `to`, or null. */
export const cleanHandoff = (raw: unknown, to: HandoffTarget, now: number): Handoff | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || r.to !== to || typeof r.from !== 'string' || typeof r.at !== 'number') return null;
  if (now - r.at > HANDOFF_MAX_AGE || r.at - now > 60_000) return null;
  const colors = Array.isArray(r.colors) ? r.colors.filter((c): c is string => typeof c === 'string').map((c) => c.trim().toLowerCase()).filter((c) => HEX.test(c)).slice(0, HANDOFF_MAX_COLORS) : [];
  const names = Array.isArray(r.names) && r.names.length === colors.length && r.names.every((n) => typeof n === 'string') ? (r.names as string[]).map((n) => n.slice(0, 60)) : undefined;
  const blob = r.image;
  const image = typeof Blob !== 'undefined' && blob instanceof Blob && IMAGE_TYPES.has(blob.type) && blob.size > 0 && blob.size <= HANDOFF_MAX_IMAGE ? blob : undefined;
  const rawFiles = Array.isArray(r.files) ? r.files : [];
  const rawNames = Array.isArray(r.fileNames) ? r.fileNames : [];
  const files: Blob[] = [];
  const fileNames: string[] = [];
  rawFiles.forEach((f, i) => {
    if (files.length >= HANDOFF_MAX_FILES || typeof Blob === 'undefined' || !(f instanceof Blob) || f.type !== 'application/pdf' || !f.size || f.size > HANDOFF_MAX_FILE) return;
    files.push(f);
    const n = rawNames[i];
    fileNames.push(typeof n === 'string' && n.trim() ? n.slice(0, 120) : `document-${files.length}.pdf`);
  });
  const text = typeof r.text === 'string' && r.text.length > 0 && r.text.length <= HANDOFF_MAX_TEXT ? r.text : undefined;
  const textName = text ? (typeof r.textName === 'string' && r.textName.trim() ? r.textName.replace(/[\\/]/g, '_').slice(0, 120) : 'data.txt') : undefined;
  if (!colors.length && !image && !files.length && !text) return null;
  return {
    v: 1,
    from: r.from.slice(0, 40),
    to,
    colors,
    ...(names && { names }),
    ...(image && { image, imageName: typeof r.imageName === 'string' ? r.imageName.slice(0, 120) : 'picture' }),
    ...(files.length && { files, fileNames }),
    ...(text && { text, textName }),
    at: r.at,
  };
};

/** Spreads a palette over n slots (repeats when the palette is shorter, keeps order). */
export const fitColors = (colors: string[], n: number) => (colors.length ? Array.from({ length: n }, (_, i) => colors[i % colors.length]) : []);

/** Sorts colours light to dark by relative luminance (WCAG). */
export const byLightness = (colors: string[]) => {
  const lum = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    const ch = (v: number) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  };
  return [...colors].sort((a, b) => lum(b) - lum(a));
};
