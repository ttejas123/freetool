/* WCAG 2.x relative luminance and contrast ratio (colours are first mapped into sRGB). */
import { toGamut } from './gamut';
import { color, toLinear, type Color } from './spaces';

export const luminance = (c: Color) => {
  const [r, g, b] = toGamut(c, 'srgb').coords.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Contrast ratio 1–21. Transparent colours are first laid over `under` (white by default). */
export const contrast = (fg: Color, bg: Color, under: Color = color('srgb', [1, 1, 1])) => {
  const flat = (c: Color, base: Color) => (c.alpha >= 1 ? c : blendOver(c, base));
  const B = flat(bg, under);
  const F = flat(fg, B);
  const l1 = luminance(F);
  const l2 = luminance(B);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

/** Alpha blending in sRGB, as browsers paint (source over). */
export const blendOver = (top: Color, base: Color): Color => {
  const t = toGamut(top, 'srgb');
  const b = toGamut(base, 'srgb');
  const a = t.alpha + b.alpha * (1 - t.alpha);
  if (a === 0) return color('srgb', [0, 0, 0], 0);
  const ch = (i: number) => (t.coords[i] * t.alpha + b.coords[i] * b.alpha * (1 - t.alpha)) / a;
  return color('srgb', [ch(0), ch(1), ch(2)], a);
};

export const WHITE = color('srgb', [1, 1, 1]);
export const BLACK = color('srgb', [0, 0, 0]);

/** White or near-black text, whichever reads better on this background. */
export const bestText = (bg: Color, dark: Color = color('srgb', [0.09, 0.086, 0.11])) => (contrast(WHITE, bg) >= contrast(dark, bg) ? WHITE : dark);

export interface WcagResult {
  ratio: number;
  /** Normal text */
  aa: boolean;
  aaa: boolean;
  /** Large text (24 px, or 18.66 px bold) */
  aaLarge: boolean;
  aaaLarge: boolean;
  /** Icons, borders and other non-text parts (WCAG 1.4.11) */
  ui: boolean;
}
export const wcag = (fg: Color, bg: Color): WcagResult => {
  const ratio = contrast(fg, bg);
  return { ratio, aa: ratio >= 4.5, aaa: ratio >= 7, aaLarge: ratio >= 3, aaaLarge: ratio >= 4.5, ui: ratio >= 3 };
};
