/*
 * The rendering pipeline: original → adjustments → a stack of filter layers.
 * Each layer runs its filter on the result so far, mixed by its intensity, then is composited over
 * that result with its blend mode, opacity and mask. The original is never changed.
 * The same function makes the small preview, the thumbnails and the full-size export, so they
 * always match. Pixel sizes scale with the image (see FilterContext.unit).
 */
import { applyAdjustments, isNeutral, type Adjustments } from './adjust';
import { composite, type BlendMode } from './blend';
import { buildMask, isFullMask, type MaskContext, type MaskSpec } from './mask';
import { getFilter, paramsFor } from './registry';
import type { Img, Params } from './types';
import { cloneImg, mixInto } from './util';

export interface FilterLayer {
  id: string; // filter id
  params: Params;
  amount: number; // intensity, 0–100: how strongly the filter runs
  /** Stable id for the layer in the stack (a filter can be used more than once). */
  key?: string;
  visible?: boolean; // default true
  opacity?: number; // 0–100, default 100: how much of the layer shows over the layers below
  blend?: BlendMode; // default normal
  mask?: MaskSpec | null;
}

export interface EditState {
  adjust: Adjustments;
  layers: FilterLayer[];
  seed: number;
}

/** Extra inputs that are too big to send with every render: the subject mask from the AI. */
export type RenderExtras = Pick<MaskContext, 'subject'>;

/** Real pixels per "1000-px" unit for an image of this size. */
export const unitFor = (w: number, h: number) => Math.max(w, h) / 1000;

/** Runs one filter on a copy of img, mixed by its intensity. Unknown ids return the copy unchanged. */
export const runFilter = (img: Img, layer: FilterLayer, seed: number): Img => {
  const f = getFilter(layer.id);
  const copy = cloneImg(img);
  if (!f || layer.amount <= 0) return copy;
  const out = f.apply(copy, paramsFor(layer.id, layer.params), { unit: unitFor(img.width, img.height), seed });
  // filters must keep the size; guard against a bad one
  if (out.width !== img.width || out.height !== img.height) return cloneImg(img);
  return layer.amount >= 100 ? out : mixInto(out, img, layer.amount / 100);
};

const isPlain = (l: FilterLayer) => (l.opacity ?? 100) >= 100 && (l.blend ?? 'normal') === 'normal' && isFullMask(l.mask);
export const isActive = (l: FilterLayer) => l.visible !== false && (l.opacity ?? 100) > 0 && l.amount > 0;

/** One layer over `cur`. `maskFor` lets a caller cache masks; `base` is the original photo (colour masks pick from it). */
export const applyLayer = (cur: Img, l: FilterLayer, seed: number, base: Img, extras: RenderExtras = {}, maskFor?: (l: FilterLayer) => Float32Array | null): Img => {
  if (!isActive(l)) return cur;
  const filtered = runFilter(cur, l, seed);
  if (isPlain(l)) return filtered;
  const mask = isFullMask(l.mask) ? null : maskFor ? maskFor(l) : buildMask(l.mask!, cur.width, cur.height, { img: base, subject: extras.subject });
  return composite(cur, filtered, l.blend ?? 'normal', (l.opacity ?? 100) / 100, mask);
};

export const applyLayers = (img: Img, layers: FilterLayer[], seed: number, extras: RenderExtras = {}, original: Img = img): Img => {
  let cur = img;
  for (const l of layers) cur = applyLayer(cur, l, seed, original, extras);
  return cur;
};

/** Full render. Does not change `src`. */
export const render = (src: Img, state: EditState, extras: RenderExtras = {}): Img => {
  let img = cloneImg(src);
  if (!isNeutral(state.adjust)) img = applyAdjustments(img, state.adjust, unitFor(src.width, src.height));
  return applyLayers(img, state.layers, state.seed, extras, src);
};

/** How many layer results a cached renderer keeps (about 10 MB each at preview size). */
const MAX_CACHED_STEPS = 12;

/**
 * Renderer with caches, used by the worker:
 * - the adjusted base is reused while only layers change;
 * - the result after each layer is kept, so editing the top layer does not re-run the ones below;
 * - masks are kept per layer until the mask, the photo or the subject changes.
 */
export const cachedRenderer = () => {
  let key = '';
  let srcRef: Img | null = null;
  let base: Img | null = null;
  let subjectRef: RenderExtras['subject'] = null;
  let steps: { key: string; out: Img }[] = [];
  const masks = new Map<string, Float32Array>();
  return (src: Img, state: EditState, extras: RenderExtras = {}): Img => {
    const k = JSON.stringify(state.adjust);
    const subject = extras.subject ?? null;
    if (src !== srcRef || k !== key || !base) {
      base = isNeutral(state.adjust) ? src : applyAdjustments(cloneImg(src), state.adjust, unitFor(src.width, src.height));
      key = k;
      srcRef = src;
      steps = [];
      masks.clear();
    }
    if (subject !== subjectRef) {
      subjectRef = subject;
      steps = [];
      masks.clear();
    }
    const b = base;
    const maskFor = (l: FilterLayer) => {
      const mk = JSON.stringify(l.mask);
      let m = masks.get(mk);
      if (!m) {
        m = buildMask(l.mask!, b.width, b.height, { img: src, subject });
        if (masks.size > 16) masks.clear();
        masks.set(mk, m);
      }
      return m;
    };
    let cur = b;
    let chain = `${state.seed}`;
    const next: { key: string; out: Img }[] = [];
    for (let i = 0; i < state.layers.length; i++) {
      const l = state.layers[i];
      // a hidden layer changes nothing, so it does not change the chain either
      if (!isActive(l)) continue;
      const { key: _id, ...look } = l;
      void _id;
      chain += '|' + JSON.stringify(look);
      const hit = steps.find((s) => s.key === chain);
      cur = hit ? hit.out : applyLayer(cur, l, state.seed, src, extras, maskFor);
      if (next.length < MAX_CACHED_STEPS) next.push({ key: chain, out: cur });
    }
    steps = next;
    // results are kept in the cache and the worker transfers what it sends, so always hand out a copy
    return cloneImg(cur);
  };
};
