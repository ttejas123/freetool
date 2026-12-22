/*
 * The rendering pipeline: original → adjustments → filter (mixed by amount).
 * The same function makes the small preview, the thumbnails and the full-size export, so they
 * always match. Pixel sizes scale with the image (see FilterContext.unit).
 *
 * Phase 2 turns the single `filter` slot into a stack of layers; the pipeline already takes a list.
 */
import { applyAdjustments, isNeutral, type Adjustments } from './adjust';
import { getFilter, paramsFor } from './registry';
import type { Img, Params } from './types';
import { cloneImg, mixInto } from './util';

export interface FilterLayer {
  id: string; // filter id
  params: Params;
  amount: number; // 0–100
}

export interface EditState {
  adjust: Adjustments;
  layers: FilterLayer[];
  seed: number;
}

/** Real pixels per "1000-px" unit for an image of this size. */
export const unitFor = (w: number, h: number) => Math.max(w, h) / 1000;

/** Runs one filter on a copy of img. Unknown ids return the copy unchanged. */
export const runFilter = (img: Img, layer: FilterLayer, seed: number): Img => {
  const f = getFilter(layer.id);
  const copy = cloneImg(img);
  if (!f || layer.amount <= 0) return copy;
  const out = f.apply(copy, paramsFor(layer.id, layer.params), { unit: unitFor(img.width, img.height), seed });
  // filters must keep the size; guard against a bad one
  if (out.width !== img.width || out.height !== img.height) return cloneImg(img);
  return layer.amount >= 100 ? out : mixInto(out, img, layer.amount / 100);
};

export const applyLayers = (img: Img, layers: FilterLayer[], seed: number): Img => {
  let cur = img;
  for (const l of layers) cur = runFilter(cur, l, seed);
  return cur;
};

/** Full render. Does not change `src`. */
export const render = (src: Img, state: EditState): Img => {
  let img = cloneImg(src);
  if (!isNeutral(state.adjust)) img = applyAdjustments(img, state.adjust, unitFor(src.width, src.height));
  return applyLayers(img, state.layers, state.seed);
};

/**
 * Renderer with a one-step cache: when only the filter changes, the adjusted base is reused.
 * Used by the worker for the live preview.
 */
export const cachedRenderer = () => {
  let key = '';
  let srcRef: Img | null = null;
  let base: Img | null = null;
  return (src: Img, state: EditState): Img => {
    const k = JSON.stringify(state.adjust);
    if (src !== srcRef || k !== key || !base) {
      base = isNeutral(state.adjust) ? src : applyAdjustments(cloneImg(src), state.adjust, unitFor(src.width, src.height));
      key = k;
      srcRef = src;
    }
    return state.layers.length ? applyLayers(base, state.layers, state.seed) : cloneImg(base);
  };
};
