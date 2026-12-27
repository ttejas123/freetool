/* Pixels in the page: decoding images, rendering PDF pages, and putting two pictures on one canvas size. */
import type { Img } from '@/lib/compare/image';

/** Largest picture compared at full size; bigger ones are scaled down to this many pixels. */
export const MAX_PIXELS = 24_000_000;

const canvasOf = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};

/** Decodes an image file (PNG, JPEG, WebP, GIF first frame, BMP, AVIF where the browser can), respecting EXIF rotation. */
export const decodeImage = async (bytes: Uint8Array, name: string): Promise<{ img: Img; scaled: boolean }> => {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(new Blob([bytes as BlobPart]), { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${name} could not be decoded as an image by this browser.`);
  }
  let w = bmp.width;
  let h = bmp.height;
  let scaled = false;
  if (w * h > MAX_PIXELS) {
    const k = Math.sqrt(MAX_PIXELS / (w * h));
    w = Math.floor(w * k);
    h = Math.floor(h * k);
    scaled = true;
  }
  const c = canvasOf(w, h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const data = g.getImageData(0, 0, w, h).data;
  return { img: { width: w, height: h, data }, scaled };
};

/** Two pictures on one canvas size (the larger of each side), top-left aligned, empty area transparent. */
export const sameSize = (a: Img, b: Img): [Img, Img] => {
  if (a.width === b.width && a.height === b.height) return [a, b];
  const w = Math.max(a.width, b.width);
  const h = Math.max(a.height, b.height);
  const pad = (x: Img): Img => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < x.height; y++) data.set(x.data.subarray(y * x.width * 4, (y + 1) * x.width * 4), y * w * 4);
    return { width: w, height: h, data };
  };
  return [pad(a), pad(b)];
};

/** Scales a picture to the other's size (for "fit" comparison of resized images). */
export const scaleTo = (x: Img, w: number, h: number): Img => {
  const src = canvasOf(x.width, x.height);
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(x.data), x.width, x.height), 0, 0);
  const dst = canvasOf(w, h);
  const g = dst.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return { width: w, height: h, data: g.getImageData(0, 0, w, h).data };
};

/** Moves a picture by (dx, dy) on its own canvas size (for aligning shifted screenshots). */
export const shifted = (x: Img, dx: number, dy: number): Img => {
  const data = new Uint8ClampedArray(x.data.length);
  for (let y = 0; y < x.height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= x.height) continue;
    for (let xx = 0; xx < x.width; xx++) {
      const sx = xx - dx;
      if (sx < 0 || sx >= x.width) continue;
      const s = (sy * x.width + sx) * 4;
      data.set(x.data.subarray(s, s + 4), (y * x.width + xx) * 4);
    }
  }
  return { width: x.width, height: x.height, data };
};

/** A blob URL for pixels (PNG). */
export const imgUrl = async (x: Img): Promise<string> => {
  const c = canvasOf(x.width, x.height);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(x.data), x.width, x.height), 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(URL.createObjectURL(b)) : rej(new Error('Could not draw the picture.'))), 'image/png'));
};

export const imgPng = async (x: Img): Promise<Uint8Array> => {
  const c = canvasOf(x.width, x.height);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(x.data), x.width, x.height), 0, 0);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the picture.'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
};

/* ---------------- PDF pages ---------------- */

type PdfJs = typeof import('pdfjs-dist');
let lib: Promise<PdfJs> | null = null;
const pdfjs = () => {
  lib ??= (import('pdfjs-dist/build/pdf.min.mjs') as Promise<PdfJs>).then((m) => {
    // self-hosted worker, bundled with the site
    m.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    return m;
  });
  return lib;
};

export type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;

export const openPdfDoc = async (bytes: Uint8Array): Promise<PdfDoc> => {
  const m = await pdfjs();
  try {
    return await m.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  } catch (e) {
    if ((e as { name?: string }).name === 'PasswordException') throw new Error('This PDF needs a password. Save an unlocked copy first.');
    throw new Error('This file could not be opened as a PDF.');
  }
};

/** Renders a page (1-based) at `scale` points → pixels, on white. */
export const renderPage = async (doc: PdfDoc, n: number, scale: number): Promise<{ canvas: HTMLCanvasElement; img: Img }> => {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale });
  const canvas = canvasOf(Math.round(vp.width), Math.round(vp.height));
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: g, viewport: vp }).promise;
  page.cleanup();
  return { canvas, img: { width: canvas.width, height: canvas.height, data: g.getImageData(0, 0, canvas.width, canvas.height).data } };
};
