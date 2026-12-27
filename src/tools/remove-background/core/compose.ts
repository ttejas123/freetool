/*
 * Turning image + mask into pictures: the cut-out, the background only, the mask itself, and the
 * preview overlays (coloured mask, edge view). Writes into RGBA buffers.
 */
import type { Raster, Rect } from './types';
import { clamp255 } from './types';

export type Extract = 'foreground' | 'background';

/**
 * Cut-out pixels: colour from `colours` (cleaned edges) or `image`, alpha = mask × the image's own
 * alpha. 'background' keeps what the mask removes instead.
 */
export const cutout = (image: Raster, mask: Uint8Array, colours: Raster | null = null, extract: Extract = 'foreground', out?: Uint8ClampedArray, rect?: Rect): Uint8ClampedArray => {
  const { width: w, height: h } = image;
  const dst = out ?? new Uint8ClampedArray(w * h * 4);
  const src = extract === 'foreground' && colours ? colours.data : image.data;
  const x0 = rect?.x ?? 0;
  const y0 = rect?.y ?? 0;
  const x1 = rect ? rect.x + rect.w : w;
  const y1 = rect ? rect.y + rect.h : h;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const p = i * 4;
      const m = extract === 'foreground' ? mask[i] : 255 - mask[i];
      dst[p] = src[p];
      dst[p + 1] = src[p + 1];
      dst[p + 2] = src[p + 2];
      dst[p + 3] = (m * image.data[p + 3] + 127) / 255;
    }
  }
  return dst;
};

/** The mask as a grey image (white = kept). */
export const maskPixels = (mask: Uint8Array, w: number, h: number, out?: Uint8ClampedArray, rect?: Rect) => {
  const dst = out ?? new Uint8ClampedArray(w * h * 4);
  const x0 = rect?.x ?? 0;
  const y0 = rect?.y ?? 0;
  const x1 = rect ? rect.x + rect.w : w;
  const y1 = rect ? rect.y + rect.h : h;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const p = i * 4;
      dst[p] = dst[p + 1] = dst[p + 2] = mask[i];
      dst[p + 3] = 255;
    }
  }
  return dst;
};

/** The photo with the removed area tinted (colour at `amount` 0–1). */
export const overlayPixels = (image: Raster, mask: Uint8Array, tint: [number, number, number], amount: number, out?: Uint8ClampedArray, rect?: Rect) => {
  const { width: w, height: h } = image;
  const dst = out ?? new Uint8ClampedArray(w * h * 4);
  const x0 = rect?.x ?? 0;
  const y0 = rect?.y ?? 0;
  const x1 = rect ? rect.x + rect.w : w;
  const y1 = rect ? rect.y + rect.h : h;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const p = i * 4;
      const k = ((255 - mask[i]) / 255) * amount;
      for (let c = 0; c < 3; c++) dst[p + c] = clamp255(image.data[p + c] + (tint[c] - image.data[p + c]) * k);
      dst[p + 3] = 255;
    }
  }
  return dst;
};

/**
 * Edge view: the photo dimmed, solid subject in grey, and partially transparent pixels in a bright
 * colour by how transparent they are, so soft or ragged edges stand out.
 */
export const edgePixels = (image: Raster, mask: Uint8Array, out?: Uint8ClampedArray, rect?: Rect) => {
  const { width: w, height: h } = image;
  const dst = out ?? new Uint8ClampedArray(w * h * 4);
  const x0 = rect?.x ?? 0;
  const y0 = rect?.y ?? 0;
  const x1 = rect ? rect.x + rect.w : w;
  const y1 = rect ? rect.y + rect.h : h;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const p = i * 4;
      const m = mask[i];
      const lum = (image.data[p] * 0.299 + image.data[p + 1] * 0.587 + image.data[p + 2] * 0.114) * 0.35;
      if (m > 3 && m < 252) {
        // soft edge: magenta (more transparent) → yellow (more solid)
        const t = m / 255;
        dst[p] = 255;
        dst[p + 1] = clamp255(40 + 200 * t);
        dst[p + 2] = clamp255(200 * (1 - t));
      } else {
        const v = m >= 252 ? 90 + lum : lum * 0.6;
        dst[p] = dst[p + 1] = dst[p + 2] = v;
      }
      dst[p + 3] = 255;
    }
  }
  return dst;
};

/** Share of pixels kept (mask ≥ 128), 0–1. */
export const coverage = (mask: Uint8Array) => {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] >= 128) n++;
  return mask.length ? n / mask.length : 0;
};
