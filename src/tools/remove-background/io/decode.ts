/*
 * Image import: checks the file's real format and pixel size from its bytes, decodes it upright
 * (EXIF orientation applied by the browser) and makes the working copy used for editing. The
 * original file is kept in memory, unchanged, for full-resolution export. Nothing is uploaded.
 */
import type { Raster } from '../core/types';
import { fitSize } from '../core/filters';
import { FORMAT_LABEL, MAX_FILE_BYTES, ORIENTATION_LABEL, checkFile, exifOrientation, type ImageFormat } from '../../../lib/image/formats';

export const ALLOW: ImageFormat[] = ['png', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'tiff', 'heic'];
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp,image/tiff,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.avif,.gif,.bmp,.tif,.tiff,.heic,.heif';

export interface SourceInfo {
  name: string;
  format: ImageFormat | 'sample';
  formatLabel: string;
  width: number;
  height: number;
  bytes: number;
  orientation: number;
  notes: string[];
}

export interface LoadedImage {
  /** Working copy (long side ≤ workMaxSide). */
  raster: Raster;
  info: SourceInfo;
  /** The original file for full-size export, or null for samples. */
  file: Blob | null;
}

export class ImportError extends Error {}

/** Long side of the editing copy: smaller on low-memory devices. */
export const workMaxSide = () => {
  const mem = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  return mem !== undefined && mem <= 4 ? 1536 : 2048;
};

/** Largest export in pixels for this device. */
export const exportMaxPixels = () => {
  const mem = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  return mem !== undefined && mem <= 4 ? 16_000_000 : 40_000_000;
};

const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || 'image';

export const rasterFrom = (src: CanvasImageSource, w: number, h: number, max = workMaxSide()): Raster => {
  const { width, height } = fitSize(w, h, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new ImportError('The browser could not create a drawing surface for this image.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;
  return { width, height, data };
};

export const loadImageFile = async (file: Blob, fileName = 'image'): Promise<LoadedImage> => {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const check = checkFile(head, file.size, { allow: ALLOW });
  if (!check.ok) throw new ImportError(check.error);
  const orientation = check.format === 'jpeg' ? exifOrientation(head) : 1;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (check.format === 'heic') throw new ImportError('This browser can’t open HEIC photos. Safari can; on other browsers, export the photo as JPG first.');
    if (check.format === 'tiff') throw new ImportError('This browser can’t open TIFF files. Safari can; elsewhere, save it as PNG first.');
    throw new ImportError(`This ${FORMAT_LABEL[check.format]} file couldn’t be decoded; it may be damaged.`);
  }
  try {
    const raster = rasterFrom(bitmap, bitmap.width, bitmap.height);
    const notes: string[] = [];
    if (orientation !== 1) notes.push(`Turned upright using the photo’s orientation tag (${ORIENTATION_LABEL[orientation]}).`);
    if (check.format === 'gif') notes.push('Animated GIFs use their first frame.');
    if (raster.width !== bitmap.width) notes.push(`Edited at ${raster.width}×${raster.height}; downloads use the full ${bitmap.width}×${bitmap.height}.`);
    return {
      raster,
      file,
      info: { name: baseName(fileName), format: check.format, formatLabel: FORMAT_LABEL[check.format], width: bitmap.width, height: bitmap.height, bytes: file.size, orientation, notes },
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
  return loadImageFile(blob, decodeURIComponent(url.pathname.split('/').pop() || 'image'));
};

/** Raster → PNG object URL (thumbnails). The caller revokes it. */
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
