/*
 * Shared types for the Merge PDF engine. The engine is plain TypeScript on bytes: it runs in the
 * build worker, on the main thread as a fallback, and in Node tests.
 */

export type SourceKind = 'pdf' | 'image';

/** One page in the final order. `uid` is stable across moves, so selection and sections follow it. */
export type PageItem =
  | { uid: string; kind: 'page'; src: string; index: number; rotate: number }
  | { uid: string; kind: 'image'; src: string; rotate: number }
  | { uid: string; kind: 'blank'; width: number; height: number; rotate: number };

export interface Section {
  /** uid of the page the section starts at. */
  at: string;
  title: string;
}

export type FontId = 'helvetica' | 'times' | 'courier' | 'custom';
export type Align = 'left' | 'center' | 'right';
export type Corner = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface Typo {
  font: FontId;
  bold: boolean;
  italic: boolean;
  size: number; // pt
  color: string; // #rrggbb
}

export interface Stamps {
  header: { on: boolean; text: string; align: Align };
  footer: { on: boolean; text: string; align: Align };
  numbers: {
    on: boolean;
    position: Corner;
    /** '{n}', 'Page {n}', 'Page {n} of {total}', '{n} / {total}', or 'roman'. */
    format: string;
    start: number;
    /** Leave the cover and contents pages unnumbered, and start counting after them. */
    skipFront: boolean;
  };
  typo: Typo;
  /** Distance from the page edge, pt. */
  margin: number;
  /** Which pages get header, footer and numbers: '' = all, or a range like "2-". */
  pages: string;
}

export interface Watermark {
  kind: 'none' | 'text' | 'image';
  text: string;
  typo: Typo;
  /** id of an image source (kept apart from the pages). */
  image: string | null;
  /** Image width as a share of the page width, 0.05–1. */
  scale: number;
  opacity: number; // 0–1
  angle: number; // degrees, counter-clockwise as seen on the page
  position: 'center' | Corner;
  tile: boolean;
  behind: boolean;
  pages: string;
}

export interface Contents {
  /** A bookmark per section. */
  bookmarks: boolean;
  /** Keep each file's own bookmarks, under its section. */
  keepBookmarks: boolean;
  toc: { on: boolean; title: string; numbers: boolean };
  separators: boolean;
  cover: {
    on: boolean;
    title: string;
    subtitle: string;
    author: string;
    date: string;
    background: string;
    accent: string;
    image: string | null;
  };
}

export interface Output {
  fileName: string;
  meta: { title: string; author: string; subject: string; keywords: string };
  objectStreams: boolean;
  images: { on: boolean; quality: number; maxSide: number };
  password: {
    on: boolean;
    open: string;
    owner: string;
    print: boolean;
    copy: boolean;
    edit: boolean;
  };
}

/** Size of image pages. */
export interface ImagePages {
  size: 'image' | 'a4' | 'letter';
  margin: number; // pt
}

export interface BuildOptions {
  stamps: Stamps;
  watermark: Watermark;
  contents: Contents;
  output: Output;
  imagePages: ImagePages;
}

/** What the worker gets. Bytes are transferred, not copied. */
export interface BuildSource {
  id: string;
  name: string;
  kind: SourceKind;
  bytes: Uint8Array;
  /** image/png or image/jpeg (other formats are converted before they get here). */
  mime?: string;
  /** Pixel size, for images. */
  width?: number;
  height?: number;
  /** Pages of an encrypted PDF, rendered to JPEG on the main thread (pdf-lib cannot decrypt). */
  raster?: { index: number; jpeg: Uint8Array; width: number; height: number }[];
}

export interface BuildJob {
  pages: PageItem[];
  sections: Section[];
  sources: BuildSource[];
  /** A TrueType or OpenType font for text the built-in fonts cannot draw. */
  font?: Uint8Array | null;
  options: BuildOptions;
  /**
   * Live preview: only the final pages from..to-1 are built and kept (pages outside it are blank
   * stand-ins, so numbers, contents and sections stay right). No bookmarks, metadata, compression
   * or password. Missing pages of encrypted files are reported instead of failing.
   */
  preview?: { from: number; to: number } | { content: number };
}

export interface BuildStats {
  pages: number;
  bytes: number;
  bookmarks: number;
  keptBookmarks: number;
  droppedBookmarks: number;
  links: number;
  droppedLinks: number;
  images: { checked: number; recompressed: number; saved: number };
  encrypted: boolean;
  ms: number;
  /** Where the content pages ended up: front pages (cover + contents) and each page's final index. */
  layout?: { front: number; finalOf: number[] };
  /** Preview only: pages of encrypted files that still need rasterising. */
  missing?: { src: string; index: number }[];
  /** Preview only: the final pages that were kept. */
  window?: { from: number; to: number };
}

export type Progress = (stage: string, done: number, total: number) => void;

export const A4: [number, number] = [595.28, 841.89];
export const LETTER: [number, number] = [612, 792];
