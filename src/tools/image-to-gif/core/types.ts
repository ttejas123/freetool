/* Shared types for the GIF studio core. Plain data, so it runs in workers and Node tests. */

/** An RGBA image (same layout as ImageData, without needing the DOM). */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A frame ready for encoding: full-canvas pixels and how long it shows, in milliseconds. */
export interface TimedFrame extends Rgba {
  duration: number;
}

export type Dither = 'none' | 'floyd' | 'atkinson' | 'sierra' | 'bayer4' | 'bayer8';
export type PaletteMode = 'global' | 'local';

export interface GifOptions {
  /** Palette size, 2–256 (one slot is used for transparency when needed). */
  colors: number;
  dither: Dither;
  /** 0–1, how strongly the dither spreads error / applies the pattern. */
  ditherStrength: number;
  palette: PaletteMode;
  /** 0 = loop forever, otherwise how many times the animation plays. */
  loop: number;
  /** Pixels with alpha below this become transparent (GIF transparency is on/off only). */
  alphaThreshold: number;
  /** Encode only the part that changed since the previous frame (smaller files). */
  optimize: boolean;
}

export const DEFAULT_GIF: GifOptions = { colors: 256, dither: 'floyd', ditherStrength: 0.8, palette: 'global', loop: 0, alphaThreshold: 128, optimize: true };
