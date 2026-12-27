/*
 * Image import (browser only): checks the file's bytes, decodes it, scales the working copy down to
 * WORK_MAX_SIDE and reports what it found. SVG files are sanitised, then drawn as an image.
 */
import type { Raster } from '../core/types';
import { ACCEPT, FORMAT_LABEL, MAX_FILE_BYTES, WORK_MAX_SIDE, checkFile, type ImageFormat } from '../core/formats';
import { hasTransparency } from '../core/preprocess';
import { parseXml, writeXml } from '../core/xml';
import { sanitizeSvg, svgSize } from '../core/sanitize';

export { ACCEPT };

export interface SourceInfo {
  name: string;
  format: ImageFormat;
  formatLabel: string;
  width: number;
  height: number;
  bytes: number;
  hasAlpha: boolean;
  /** Size of the working copy when the image was scaled down. */
  workWidth: number;
  workHeight: number;
  notes: string[];
}

export interface LoadedImage {
  raster: Raster;
  info: SourceInfo;
}

export class ImportError extends Error {}

const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || 'image';

const toRaster = (src: CanvasImageSource, w: number, h: number): Raster => {
  const scale = Math.min(1, WORK_MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ImportError('The browser could not create a drawing surface for this image.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch);
  canvas.width = canvas.height = 0;
  return { width: cw, height: ch, data: data.data };
};

const loadSvg = async (file: Blob, name: string): Promise<LoadedImage> => {
  const text = await file.text();
  let clean: string;
  const notes: string[] = [];
  try {
    const r = sanitizeSvg(text);
    clean = r.svg;
    if (r.removedElements || r.removedAttributes) notes.push(`Removed ${r.removedElements} unsafe element(s) and ${r.removedAttributes} attribute(s) (scripts, links or external files).`);
  } catch (e) {
    throw new ImportError(`This SVG can’t be read: ${e instanceof Error ? e.message : 'invalid XML'}.`);
  }
  const size = svgSize(clean) ?? { width: 512, height: 512 };
  // draw vector files at a useful size: at least 1024 px on the long side
  const k = Math.min(WORK_MAX_SIDE, Math.max(1024, Math.max(size.width, size.height))) / Math.max(size.width, size.height);
  const w = Math.round(size.width * k);
  const h = Math.round(size.height * k);
  const root = parseXml(clean);
  root.attrs = root.attrs.filter(([a]) => a !== 'width' && a !== 'height');
  root.attrs.push(['width', String(w)], ['height', String(h)]);
  if (!root.attrs.some(([a]) => a === 'viewBox')) root.attrs.push(['viewBox', `0 0 ${size.width} ${size.height}`]);
  const url = URL.createObjectURL(new Blob([writeXml(root)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode().catch(() => {
      throw new ImportError('The browser could not draw this SVG.');
    });
    const raster = toRaster(img, w, h);
    notes.push('SVG files are drawn as an image and traced again.');
    return {
      raster,
      info: { name, format: 'svg', formatLabel: 'SVG', width: Math.round(size.width), height: Math.round(size.height), bytes: file.size, hasAlpha: hasTransparency(raster), workWidth: raster.width, workHeight: raster.height, notes },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Check and decode an image file. Throws ImportError with a message for the user. */
export const loadImageFile = async (file: Blob, fileName = 'image'): Promise<LoadedImage> => {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const check = checkFile(head, file.size);
  if (!check.ok) throw new ImportError(check.error);
  const name = baseName(fileName);
  if (check.format === 'svg') return loadSvg(file, name);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (check.format === 'tiff') throw new ImportError('This browser can’t open TIFF files. Safari can; elsewhere, save it as PNG first.');
    throw new ImportError(`This ${FORMAT_LABEL[check.format]} file couldn’t be decoded; it may be damaged.`);
  }
  try {
    const raster = toRaster(bitmap, bitmap.width, bitmap.height);
    const notes: string[] = [];
    if (check.format === 'gif') notes.push('Animated GIFs use their first frame.');
    if (raster.width !== bitmap.width) notes.push(`Working copy scaled to ${raster.width}×${raster.height} px.`);
    return {
      raster,
      info: { name, format: check.format, formatLabel: FORMAT_LABEL[check.format], width: bitmap.width, height: bitmap.height, bytes: file.size, hasAlpha: hasTransparency(raster), workWidth: raster.width, workHeight: raster.height, notes },
    };
  } finally {
    bitmap.close();
  }
};

/** Fetch an image from a web address. Only works when the other site allows it (CORS). */
export const loadImageUrl = async (address: string): Promise<LoadedImage> => {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    throw new ImportError('That isn’t a valid web address.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ImportError('Only http and https addresses can be loaded.');
  let res: Response;
  try {
    res = await fetch(url.href, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new ImportError('That site doesn’t allow other pages to load its images (CORS). Save the image, then drop it here.');
  }
  if (!res.ok) throw new ImportError(`The site answered ${res.status} ${res.statusText || ''}`.trim() + '.');
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_FILE_BYTES) throw new ImportError(`The image is ${(length / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const blob = await res.blob();
  const file = decodeURIComponent(url.pathname.split('/').pop() || 'image');
  return loadImageFile(blob, file);
};

/** Raster → PNG object URL, for showing the original and prepared images. The caller revokes it. */
export const rasterUrl = async (r: Raster): Promise<string> => {
  const canvas = document.createElement('canvas');
  canvas.width = r.width;
  canvas.height = r.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  canvas.width = canvas.height = 0;
  return blob ? URL.createObjectURL(blob) : '';
};
