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
import { flatten, renderDesign } from '../core/design';
import type { ExportOptions, MaskRequest, MaskResponse } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: MaskResponse, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

let image: Raster | null = null;
let guide: Float32Array | null = null;
/** Last cleaned edge colours (work size), reused by the design preview. */
let lastColours: Raster | null = null;
/** The user's picture for the "Your image" background. */
let bgImage: Raster | null = null;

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

const encode = async (r: Raster, o: Pick<ExportOptions, 'format' | 'quality' | 'matte'> = { format: 'png', quality: 0.92, matte: '#ffffff' }) => {
  if (o.format === 'jpeg') flatten(r, o.matte);
  const c = new OffscreenCanvas(r.width, r.height);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This browser can’t encode images in a worker.');
  ctx.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  const type = `image/${o.format}`;
  const blob = await c.convertToBlob(o.format === 'png' ? { type } : { type, quality: o.quality });
  // Safari can't write WebP and quietly returns PNG: say so instead of saving a misnamed file
  if (blob.type !== type) throw new Error(`This browser can’t save ${o.format === 'webp' ? 'WebP' : o.format.toUpperCase()} files. Choose PNG or JPG.`);
  return blob;
};

const handle = async (m: MaskRequest) => {
  if (m.type === 'image') {
    image = m.raster;
    guide = grayOf(m.raster);
    lastColours = null;
    return;
  }
  if (m.type === 'bgimage') {
    bgImage = m.raster;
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
    lastColours = r === image ? null : { width: r.width, height: r.height, data: r.data.slice() };
    const data = r === image ? image.data.slice() : r.data;
    post({ type: 'colours', id: m.id, data, ms: performance.now() - t0 }, [data.buffer]);
  } else if (m.type === 'design') {
    const colours = touchesColour(m.settings) && lastColours && lastColours.width === image.width ? lastColours : null;
    const cut: Raster = { width: image.width, height: image.height, data: cutout(image, m.final, colours, 'foreground') };
    const r = renderDesign({ cut, photo: image, bgImage, design: m.design, maxSide: m.maxSide });
    post({ type: 'design', id: m.id, data: r.data, width: r.width, height: r.height, ms: performance.now() - t0 }, [r.data.buffer]);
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
      // designs build several full-size layers at once: keep them to 24 MP so phones don't run out of memory
      const limit = m.kind === 'design' ? Math.min(m.maxPixels, 24e6) : m.maxPixels;
      try {
        const dec = await decodeFull(m.file, limit);
        full = dec.raster;
        note = dec.note;
        if (full.width !== image.width || full.height !== image.height) mask = upsampleMask(finalWork, image, full, m.settings.detail);
      } catch {
        // some formats (HEIC, TIFF) open on the page but not in a worker: save at the editing size instead of failing
        note = `Saved at ${image.width}×${image.height}: this browser couldn’t reopen the original file at full size.`;
      }
    }
    if (m.kind === 'mask') {
      const px = new Uint8ClampedArray(full.width * full.height * 4);
      for (let i = 0; i < mask.length; i++) {
        px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = mask[i];
        px[i * 4 + 3] = 255;
      }
      full = { width: full.width, height: full.height, data: px };
    } else {
      if ((m.kind === 'cutout' || m.kind === 'design') && touchesColour(m.settings)) {
        const cleaned = cleanColours(image, finalWork, m.settings, m.scale, m.keyHint);
        if (full === image) full = cleaned;
        else applyColourDelta(image, cleaned, full, mask);
      }
      const photo = full;
      full = { width: full.width, height: full.height, data: cutout(full, mask, null, m.kind === 'background' ? 'background' : 'foreground') };
      if (m.kind === 'design' && m.options.design) full = renderDesign({ cut: full, photo, bgImage, design: m.options.design, scale: 1 });
    }
    const blob = await encode(full, m.options);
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
  if (m.type !== 'export' && m.type !== 'image' && m.type !== 'bgimage') {
    const i = queue.findIndex((q) => q.type === m.type);
    if (i >= 0) queue.splice(i, 1);
  }
  queue.push(m);
  void pump();
};
