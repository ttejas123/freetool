/*
 * Reads documents and converts them to PDF off the main thread. It stays up and keeps what it was
 * sent (documents by version, fonts the person added, bundled fonts once fetched), so the live
 * preview only sends what changed. Fonts are fetched from this site; nothing is uploaded.
 */
import { zipSync } from 'fflate';
import { canvasCodec } from '../../merge-pdf/worker/codec';
import { convert, type ConvertOptions, type ConvertResult } from '../engine/convert';
import { fontFaces, type FontFile } from '../engine/fonts';
import type { Doc } from '../engine/model';
import { readDocument, UnsupportedFile } from '../engine/read';
import type { ImageConverter } from '../engine/render';

export interface DocRef {
  key: string;
  version: number;
  name: string;
  /** Sent only when the worker does not have this version yet. */
  doc?: Doc;
}

export interface FileResult {
  name: string;
  bytes: Uint8Array;
  info: Omit<ConvertResult, 'bytes'>;
}

export type ToWorker =
  | { type: 'read'; id: number; name: string; bytes: Uint8Array }
  | { type: 'fonts'; id: number; files: { name: string; bytes: Uint8Array; from: 'upload' | 'device'; only?: string }[] }
  | { type: 'convert'; id: number; docs: DocRef[]; options: ConvertOptions; combine: boolean; preview: boolean; zipName?: string }
  | { type: 'forget'; keys: string[] };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'read'; id: number; doc?: Doc; error?: string; unsupported?: boolean }
  | { type: 'fonts'; id: number; added: { family: string; bold: boolean; italic: boolean; from: string }[]; failed: string[] }
  | { type: 'progress'; id: number; stage: string; done: number; total: number }
  | { type: 'done'; id: number; files: FileResult[]; zip?: Uint8Array; missing: string[] }
  | { type: 'error'; id: number; message: string; missing?: string[] };

const ctx = self as unknown as { postMessage: (m: FromWorker, t?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };

const docs = new Map<string, { version: number; doc: Doc }>();
const userFonts: FontFile[] = [];
const fontCache = new Map<string, Promise<Uint8Array>>();

/** Bundled fonts, fetched from this site once and kept. */
const load = (file: string) => {
  let p = fontCache.get(file);
  if (!p) {
    p = fetch(`/fonts/doc/${file}`).then(async (r) => {
      if (!r.ok) throw new Error(`The font ${file} could not be loaded. Check your connection and try again.`);
      return new Uint8Array(await r.arrayBuffer());
    });
    p.catch(() => fontCache.delete(file));
    fontCache.set(file, p);
  }
  return p;
};

/** GIF, BMP and WebP pictures drawn again as PNG, where this browser can decode them off-screen. */
const convertImage: ImageConverter = async (img) => {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  if (!/gif|bmp|webp/.test(img.mime)) return null;
  try {
    const bmp = await createImageBitmap(new Blob([new Uint8Array(img.bytes)], { type: img.mime }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await c.convertToBlob({ type: 'image/png' });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' };
  } catch {
    return null;
  }
};

const uniqueName = (name: string, used: Set<string>) => {
  let n = name;
  let i = 2;
  while (used.has(n.toLowerCase())) n = name.replace(/(\.pdf)?$/i, ` (${i++}).pdf`);
  used.add(n.toLowerCase());
  return n;
};

ctx.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'forget') {
    for (const k of m.keys) docs.delete(k);
    return;
  }
  if (m.type === 'read') {
    try {
      const doc = readDocument(m.bytes, m.name);
      ctx.postMessage({ type: 'read', id: m.id, doc });
    } catch (err) {
      ctx.postMessage({ type: 'read', id: m.id, error: err instanceof Error ? err.message : String(err), unsupported: err instanceof UnsupportedFile });
    }
    return;
  }
  if (m.type === 'fonts') {
    const added: { family: string; bold: boolean; italic: boolean; from: string }[] = [];
    const failed: string[] = [];
    for (const f of m.files) {
      const faces = fontFaces(f.bytes, f.from, f.only);
      if (!faces.length) failed.push(f.name);
      for (const face of faces) {
        if (userFonts.some((u) => u.family === face.family && u.bold === face.bold && u.italic === face.italic)) continue;
        userFonts.push(face);
        added.push({ family: face.family, bold: face.bold, italic: face.italic, from: face.from });
      }
    }
    ctx.postMessage({ type: 'fonts', id: m.id, added, failed });
    return;
  }
  const { id } = m;
  const missing = new Set<string>();
  try {
    for (const r of m.docs) if (r.doc) docs.set(r.key, { version: r.version, doc: r.doc });
    const inputs = m.docs.map((r) => {
      const d = docs.get(r.key);
      if (!d || d.version !== r.version) throw new Error('The document changed while it was being converted. Try again.');
      return { doc: d.doc, name: r.name };
    });
    const env = {
      load,
      fonts: userFonts,
      convert: convertImage,
      codec: m.preview ? null : canvasCodec(),
      preview: m.preview,
      progress: (stage: string, done: number, total: number) => ctx.postMessage({ type: 'progress', id, stage, done, total }),
    };
    const files: FileResult[] = [];
    const used = new Set<string>();
    const groups = m.combine ? [inputs] : inputs.map((i) => [i]);
    for (const [n, group] of groups.entries()) {
      if (groups.length > 1) env.progress(`Converting ${n + 1} of ${groups.length}`, n, groups.length);
      const { bytes, ...info } = await convert(group, m.options, env);
      for (const c of info.missing) missing.add(c);
      const base = m.combine && groups[0].length > 1 ? (m.zipName ?? 'documents') : group[0].name;
      files.push({ name: uniqueName(`${base}.pdf`, used), bytes, info });
    }
    // several PDFs go into one ZIP (stored: PDFs are already compressed)
    let zip: Uint8Array | undefined;
    if (!m.preview && files.length > 1) {
      env.progress('Making the ZIP', 0, 1);
      zip = zipSync(Object.fromEntries(files.map((f) => [f.name, [f.bytes, { level: 0 }]])), {});
    }
    const transfer = zip ? [zip.buffer as ArrayBuffer] : files.map((f) => f.bytes.buffer as ArrayBuffer);
    ctx.postMessage({ type: 'done', id, files: zip ? files.map((f) => ({ ...f, bytes: new Uint8Array(0) })) : files, zip, missing: [...missing] }, transfer);
  } catch (err) {
    ctx.postMessage({ type: 'error', id, message: err instanceof Error ? err.message : String(err), missing: [...missing] });
  }
};

ctx.postMessage({ type: 'ready' });
