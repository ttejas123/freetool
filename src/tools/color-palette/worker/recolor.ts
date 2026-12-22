/*
 * Recolouring job shared by the worker and the main-thread fallback: builds the mask at the
 * picture's size (feather is given in pixels on a 1000 px picture, so preview and full size match)
 * and runs the recolour.
 */
import type { Img } from '../../image-filter/engine/types';
import { boxMask, recolor, subjectMask, type Box, type RecolorOptions } from '../engine/recolor';

export type MaskSpec =
  | null
  | { kind: 'box'; box: Box; invert: boolean; feather: number }
  | { kind: 'subject'; data: Uint8Array; width: number; height: number; invert: boolean; feather: number };

export const runRecolor = (img: Img, options: RecolorOptions, spec: MaskSpec): Img => {
  const unit = Math.max(img.width, img.height) / 1000;
  const mask =
    spec?.kind === 'box'
      ? boxMask(img.width, img.height, spec.box, spec.invert, spec.feather * unit)
      : spec?.kind === 'subject'
        ? subjectMask(spec.data, spec.width, spec.height, img.width, img.height, spec.invert, spec.feather * unit)
        : null;
  return recolor(img, options, mask);
};
