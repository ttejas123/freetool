/* Shared types for the background remover. Everything in core/ is plain TypeScript on typed arrays. */

/** RGBA pixels, row by row (like ImageData). */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** One value per pixel, 0–255: an alpha mask, a probability map or a selection. */
export interface Alpha {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Point = [number, number];

export const alpha = (width: number, height: number, fill = 0): Alpha => {
  const data = new Uint8Array(width * height);
  if (fill) data.fill(fill);
  return { width, height, data };
};

export const cloneAlpha = (a: Alpha): Alpha => ({ width: a.width, height: a.height, data: a.data.slice() });

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
