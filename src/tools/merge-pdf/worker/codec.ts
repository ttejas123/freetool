/*
 * Pixel codec for image recompression, with OffscreenCanvas (works in workers and on the main
 * thread). Returns null where the browser cannot encode JPEG off-screen; compression is then
 * skipped and the result says so.
 */
import type { Codec } from '../engine/compress';

export const canvasCodec = (): Codec | null => {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined' || !('convertToBlob' in OffscreenCanvas.prototype)) return null;
  return {
    decodeJpeg: async (bytes) => {
      const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      bmp.close();
      return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    },
    encodeJpeg: async (img, width, height, quality) => {
      const src = new OffscreenCanvas(img.width, img.height);
      src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
      const c = width === img.width && height === img.height ? src : new OffscreenCanvas(width, height);
      if (c !== src) {
        const g = c.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, 0, width, height);
      }
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality });
      return new Uint8Array(await blob.arrayBuffer());
    },
  };
};
