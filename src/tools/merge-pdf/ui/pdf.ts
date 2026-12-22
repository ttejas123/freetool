/*
 * PDF.js (Apache-2.0) in the page: open files (with passwords), page sizes, thumbnails rendered
 * only when they scroll into view, the final preview, and rasterising pages of encrypted files
 * (pdf-lib cannot decrypt, so those pages are added as images). Loaded on first use.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

type PdfJs = typeof import('pdfjs-dist');
let lib: Promise<PdfJs> | null = null;
export const pdfjs = () => {
  lib ??= (import('pdfjs-dist/build/pdf.min.mjs') as Promise<PdfJs>).then((m) => {
    // self-hosted worker, bundled with the site: nothing is fetched from a CDN
    m.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    return m;
  });
  return lib;
};

export class NeedPassword extends Error {
  constructor(public wrong: boolean) {
    super(wrong ? 'That password is not right.' : 'This file needs a password to open.');
  }
}

/** Opens a PDF. Throws NeedPassword when a password is needed (or the given one is wrong). */
export const openPdf = async (bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> => {
  const m = await pdfjs();
  try {
    // pdf.js takes over the buffer it is given: pass a copy so the caller's bytes stay usable
    return await m.getDocument({ data: bytes.slice(), password, isEvalSupported: false, verbosity: 0 }).promise;
  } catch (e) {
    const err = e as { name?: string; code?: number };
    if (err?.name === 'PasswordException') throw new NeedPassword(err.code === 2);
    throw new Error('This file could not be opened as a PDF.');
  }
};

/** Finds "/Encrypt" in the file (trailer or cross-reference stream): pdf-lib cannot copy such files. */
export const looksEncrypted = (bytes: Uint8Array) => {
  const pat = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]; // "/Encrypt"
  outer: for (let i = bytes.length - pat.length; i >= 0; i--) {
    if (bytes[i] !== 0x2f) continue;
    for (let k = 1; k < pat.length; k++) if (bytes[i + k] !== pat[k]) continue outer;
    return true;
  }
  return false;
};

/** Visual size of a page in points (after its own rotation). */
export const pageSize = async (doc: PDFDocumentProxy, index: number) => {
  const p = await doc.getPage(index + 1);
  const vp = p.getViewport({ scale: 1 });
  return { width: vp.width, height: vp.height };
};

/* ---------- thumbnails: a small queue, newest requests first, cached as blob URLs ---------- */

const cache = new Map<string, string>();
const waiting: { key: string; run: () => Promise<void>; prio: number }[] = [];
let running = 0;
const MAX_RUNNING = 2;
let tick = 0;

const pump = () => {
  while (running < MAX_RUNNING && waiting.length) {
    waiting.sort((a, b) => b.prio - a.prio);
    const job = waiting.shift()!;
    running++;
    void job.run().finally(() => {
      running--;
      pump();
    });
  }
};

const toBlobUrl = (canvas: HTMLCanvasElement, type = 'image/jpeg', q = 0.82) =>
  new Promise<string>((res, rej) => canvas.toBlob((b) => (b ? res(URL.createObjectURL(b)) : rej(new Error('Could not draw the page.'))), type, q));

const draw = async (doc: PDFDocumentProxy, index: number, width: number) => {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: g, viewport: vp }).promise;
  page.cleanup();
  return canvas;
};

/** A thumbnail of one page as a blob URL; repeated calls share the work and the result. */
export const thumb = (key: string, doc: PDFDocumentProxy, index: number, width: number): Promise<string> => {
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  return new Promise<string>((resolve, reject) => {
    const existing = waiting.find((w) => w.key === key);
    if (existing) existing.prio = ++tick;
    waiting.push({
      key,
      prio: ++tick,
      run: async () => {
        const again = cache.get(key);
        if (again) return resolve(again);
        try {
          const url = await toBlobUrl(await draw(doc, index, width));
          cache.set(key, url);
          resolve(url);
        } catch (e) {
          reject(e);
        }
      },
    });
    pump();
  });
};

/** Frees the thumbnails of a removed file. */
export const forgetThumbs = (prefix: string) => {
  for (const [k, url] of cache)
    if (k.startsWith(prefix)) {
      URL.revokeObjectURL(url);
      cache.delete(k);
    }
  for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].key.startsWith(prefix)) waiting.splice(i, 1);
};

/** A page drawn large, for the final preview. */
export const renderLarge = async (doc: PDFDocumentProxy, index: number, width: number) => toBlobUrl(await draw(doc, index, width), 'image/jpeg', 0.9);

/**
 * Pages of an encrypted file as JPEG images at `dpi`, with their size in points. Their look is
 * kept; their text can no longer be selected or searched.
 */
export const rasterise = async (doc: PDFDocumentProxy, indices: number[], dpi: number, onPage?: (n: number) => void) => {
  const out: { index: number; jpeg: Uint8Array; width: number; height: number }[] = [];
  for (const [n, index] of indices.entries()) {
    onPage?.(n);
    const page = await doc.getPage(index + 1);
    const base = page.getViewport({ scale: 1 });
    const canvas = await draw(doc, index, (base.width * dpi) / 72);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    if (!blob) throw new Error('A page could not be drawn.');
    out.push({ index, jpeg: new Uint8Array(await blob.arrayBuffer()), width: base.width, height: base.height });
    canvas.width = canvas.height = 0;
  }
  return out;
};
