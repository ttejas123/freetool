/// <reference lib="webworker" />
/*
 * Mask worker: everything that touches every pixel, so the page stays responsive while sliders
 * move. Chroma / colour engines, refinement, colour clean-up, the refine-brush target and the
 * full-resolution export. Newer requests of the same kind replace older queued ones.
 */
import type { Alpha, Raster } from '../core/types';
import { chromaKey, colourSimilarity, hexToRgb } from '../core/chroma';
import { cleanColours, refineMask, touchesColour } from '../core/refine';
import { fromFloat, grayOf, toFloat } from '../core/filters';
import { guidedFilter, guidedParams } from '../core/guided';
import { cutout } from '../core/compose';
import { applyColourDelta, upsampleMask } from '../core/upsample';
import type { MaskRequest, MaskResponse } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: MaskResponse, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

let image: Raster | null = null;
let guide: Float32Array | null = null;

const alphaOf = (data: Uint8Array): Alpha => {
  if (!image) throw new Error('No image loaded.');
  return { width: image.width, height: image.height, data };
};

/** Decode the original file at full size (photos turned upright from their EXIF orientation). */
const decodeFull = async (file: Blob, maxPixels: number): Promise<{ raster: Raster; note: string | null }> => {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  let W = bmp.width;
  let H = bmp.height;
  let note: string | null = null;
  if (W * H > maxPixels) {
    const k = Math.sqrt(maxPixels / (W * H));
    note = `Saved at ${Math.round(W * k)}×${Math.round(H * k)} instead of ${W}×${H}: the full size needs more memory than this device allows.`;
    W = Math.round(W * k);
    H = Math.round(H * k);
  }
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser can’t draw images in a worker.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, W, H);
  bmp.close();
  const d = ctx.getImageData(0, 0, W, H);
  return { raster: { width: W, height: H, data: d.data }, note };
};

const encodePng = async (r: Raster) => {
  const c = new OffscreenCanvas(r.width, r.height);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This browser can’t encode images in a worker.');
  ctx.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  return c.convertToBlob({ type: 'image/png' });
};

const handle = async (m: MaskRequest) => {
  if (m.type === 'image') {
    image = m.raster;
    guide = grayOf(m.raster);
    return;
  }
  if (!image) throw new Error('No image loaded.');
  const t0 = performance.now();
  if (m.type === 'engine') {
    const j = m.job;
    const a = j.kind === 'chroma' ? chromaKey(image, hexToRgb(j.key), j.tolerance, j.softness) : colourSimilarity(image, j.samples, j.tolerance, j.softness, j.contiguous);
    post({ type: 'mask', id: m.id, mask: a.data, ms: performance.now() - t0 }, [a.data.buffer]);
  } else if (m.type === 'refine') {
    const a = refineMask(alphaOf(m.base), image, m.settings, m.scale, guide ?? undefined);
    post({ type: 'mask', id: m.id, mask: a.data, ms: performance.now() - t0 }, [a.data.buffer]);
  } else if (m.type === 'colours') {
    const r = cleanColours(image, alphaOf(m.final), m.settings, m.scale, m.keyHint);
    const data = r === image ? image.data.slice() : r.data;
    post({ type: 'colours', id: m.id, data, ms: performance.now() - t0 }, [data.buffer]);
  } else if (m.type === 'guided') {
    const { r, eps } = guidedParams(m.radius, m.detail);
    const q = guidedFilter(guide ?? grayOf(image), toFloat(alphaOf(m.final)), image.width, image.height, r, eps);
    const a = fromFloat(q, image.width, image.height);
    post({ type: 'mask', id: m.id, mask: a.data, ms: performance.now() - t0 }, [a.data.buffer]);
  } else if (m.type === 'export') {
    const finalWork = alphaOf(m.final);
    let full: Raster = image;
    let mask = m.final;
    let note: string | null = null;
    if (m.file) {
      const dec = await decodeFull(m.file, m.maxPixels);
      full = dec.raster;
      note = dec.note;
      if (full.width !== image.width || full.height !== image.height) mask = upsampleMask(finalWork, image, full, m.settings.detail);
    }
    if (m.kind === 'mask') {
      const px = new Uint8ClampedArray(full.width * full.height * 4);
      for (let i = 0; i < mask.length; i++) {
        px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = mask[i];
        px[i * 4 + 3] = 255;
      }
      full = { width: full.width, height: full.height, data: px };
    } else {
      if (m.kind === 'cutout' && touchesColour(m.settings)) {
        const cleaned = cleanColours(image, finalWork, m.settings, m.scale, m.keyHint);
        if (full === image) full = cleaned;
        else applyColourDelta(image, cleaned, full, mask);
      }
      full = { width: full.width, height: full.height, data: cutout(full, mask, null, m.kind === 'background' ? 'background' : 'foreground') };
    }
    const blob = await encodePng(full);
    post({ type: 'export', id: m.id, blob, width: full.width, height: full.height, ms: performance.now() - t0, note });
  }
};

// coalesce: while busy, keep only the newest request of each kind (except exports, which all run)
const queue: MaskRequest[] = [];
let busy = false;
const pump = async () => {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const m = queue.shift()!;
    try {
      await handle(m);
    } catch (e) {
      if ('id' in m) {
        const text = e instanceof Error ? e.message : String(e);
        const memory = e instanceof RangeError || /memory|allocat/i.test(text);
        post({ type: 'error', id: m.id, message: memory ? 'Not enough memory for this step at this size. Try a smaller export size or close other tabs.' : text.slice(0, 200) });
      }
    }
  }
  busy = false;
};

scope.onmessage = (ev: MessageEvent<MaskRequest>) => {
  const m = ev.data;
  if (m.type !== 'export' && m.type !== 'image') {
    const i = queue.findIndex((q) => q.type === m.type);
    if (i >= 0) queue.splice(i, 1);
  }
  queue.push(m);
  void pump();
};
