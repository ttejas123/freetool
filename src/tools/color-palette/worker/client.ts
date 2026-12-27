/*
 * Reads pixels from a picture (optionally one area, at a chosen sampling size) and runs the
 * extraction in a Web Worker. Falls back to the main thread if workers are unavailable.
 */
import { extractPalette, focusKeep, type ExtractOptions, type ExtractResult, type Focus, type FocusMask } from '../engine/extract';

export interface Region {
  /** Fractions of the picture, 0–1. */
  x: number;
  y: number;
  w: number;
  h: number;
}

let worker: Worker | null = null;
let failed = false;
let nextId = 1;
const waiting = new Map<number, { resolve: (r: ExtractResult) => void; reject: (e: Error) => void }>();

const getWorker = () => {
  if (failed) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./extract.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; result?: ExtractResult; error?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.result) w.resolve(e.data.result);
      else w.reject(new Error(e.data.error));
    };
    worker.onerror = () => {
      failed = true;
      worker = null;
      waiting.forEach((w) => w.reject(new Error('worker')));
      waiting.clear();
    };
    return worker;
  } catch {
    failed = true;
    return null;
  }
};

/** Pixels of the picture (or of one area), scaled so the longest side is at most `size`. */
export const samplePixels = (src: ImageBitmap, size: number, region: Region | null) => {
  const r = region ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.round(r.x * src.width);
  const sy = Math.round(r.y * src.height);
  const sw = Math.max(1, Math.round(r.w * src.width));
  const sh = Math.max(1, Math.round(r.h * src.height));
  const k = Math.min(1, size / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k));
  const h = Math.max(1, Math.round(sh * k));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
};

export const extractFromImage = async (src: ImageBitmap, size: number, region: Region | null, options: ExtractOptions, focus: Focus = 'all', mask: FocusMask | null = null): Promise<ExtractResult> => {
  const { data, width, height } = samplePixels(src, size, region);
  const keep = focus !== 'all' && mask ? focusKeep(width, height, mask, focus, region) : null;
  const w = getWorker();
  if (!w) return extractPalette(data, width, height, options, keep);
  try {
    return await new Promise<ExtractResult>((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      w.postMessage({ id, data, width, height, options, keep }, keep ? [data.buffer, keep.buffer] : [data.buffer]);
    });
  } catch (e) {
    if ((e as Error).message !== 'worker') throw e;
    // the worker died: do it here instead (pixels were transferred, so read them again)
    const again = samplePixels(src, size, region);
    return extractPalette(again.data, again.width, again.height, options, focus !== 'all' && mask ? focusKeep(again.width, again.height, mask, focus, region) : null);
  }
};
