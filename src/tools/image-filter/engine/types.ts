/*
 * Shared types for the image filter engine. The engine is plain TypeScript working on RGBA
 * pixel buffers, so it runs the same in a Web Worker, on the main thread and in Node tests.
 */

/** An RGBA image (same layout as ImageData, without needing the DOM). */
export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type FilterCategory =
  | 'basic'
  | 'artistic'
  | 'pencil'
  | 'retro'
  | 'cinematic'
  | 'blur'
  | 'glitch'
  | 'pixel'
  | 'print'
  | 'distort'
  | 'color'
  | 'texture';

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export type ParamDef =
  | { key: string; label: string; type: 'range'; min: number; max: number; step?: number; default: number; unit?: string; hint?: string }
  | { key: string; label: string; type: 'color'; default: string; hint?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; default: string; hint?: string }
  | { key: string; label: string; type: 'toggle'; default: boolean; hint?: string };

/**
 * What a filter gets besides its parameters.
 *  unit: pixel sizes in parameters are "pixels on a 1000 px image"; multiply by unit to get real
 *        pixels, so the small preview and the full-size export look the same.
 *  seed: for filters with randomness, so results repeat.
 */
export interface FilterContext {
  unit: number;
  seed: number;
}

/**
 * Where a filter can run. Every filter has a CPU version (`apply`). Filters that can also be
 * written as a CSS filter list say so (used by the developer exports in a later phase).
 */
export type Backend = 'cpu';

export interface FilterDef {
  id: string;
  name: string;
  category: FilterCategory;
  description: string;
  params: ParamDef[];
  backend: Backend;
  /** CSS filter() equivalent when one exists (exact or very close). */
  css?: (p: Params) => string;
  /** Returns the filtered image. It may change `img` in place and return it. */
  apply: (img: Img, p: Params, ctx: FilterContext) => Img;
}

export const CATEGORY_LABEL: Record<FilterCategory, string> = {
  basic: 'Photo basics',
  artistic: 'Painting',
  pencil: 'Pencil & ink',
  retro: 'Retro & vintage',
  cinematic: 'Cinematic',
  blur: 'Blur & sharpen',
  glitch: 'Glitch',
  pixel: 'Pixel & dither',
  print: 'Halftone & print',
  distort: 'Distort',
  color: 'Colour',
  texture: 'Texture & light',
};

export const CATEGORY_ORDER: FilterCategory[] = ['basic', 'cinematic', 'retro', 'color', 'artistic', 'pencil', 'print', 'pixel', 'glitch', 'blur', 'distort', 'texture'];

/** Default values for a filter's parameters. */
export const defaultsOf = (params: ParamDef[]): Params => Object.fromEntries(params.map((p) => [p.key, p.default]));
