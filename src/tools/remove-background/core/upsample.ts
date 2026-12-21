/*
 * Full-resolution output from the working copy's mask.
 *
 * The mask is edited at up to 2048 px; the original may be much larger. Edges are carried over
 * with the fast guided filter: linear coefficients (a, b) are computed on the working copy and
 * applied to the full-size photo's brightness, pixel by pixel, so no full-size float buffers are
 * needed. Areas that are fully kept or fully removed are copied as they are.
 */
import type { Alpha, Raster } from './types';
import { clamp255 } from './types';
import { grayOf } from './filters';
import { guidedCoefficients, guidedParams } from './guided';

const lerp2 = (src: Float32Array | Int16Array | Uint8Array, w: number, h: number, fx: number, fy: number) => {
  const x0 = fx < 0 ? 0 : fx > w - 1 ? w - 1 : Math.floor(fx);
  const y0 = fy < 0 ? 0 : fy > h - 1 ? h - 1 : Math.floor(fy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const tx = Math.min(1, Math.max(0, fx - x0));
  const ty = Math.min(1, Math.max(0, fy - y0));
  const top = src[y0 * w + x0] + (src[y0 * w + x1] - src[y0 * w + x0]) * tx;
  const bot = src[y1 * w + x0] + (src[y1 * w + x1] - src[y1 * w + x0]) * tx;
  return top + (bot - top) * ty;
};

/**
 * Mask at the full image's size. `work` is the working copy the mask was made on; `full` is the
 * full-size image. `detail` 0–100 as in the refine settings.
 */
export const upsampleMask = (mask: Alpha, work: Raster, full: Raster, detail = 85): Uint8Array => {
  const { width: w, height: h } = mask;
  const { width: W, height: H } = full;
  const out = new Uint8Array(W * H);
  if (w === W && h === H) {
    out.set(mask.data);
    return out;
  }
  // which working pixels are on an edge (anything other than solid 0 / 255 around them)
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = mask.data[y * w + x];
      let mixed = v > 0 && v < 255;
      for (let dy = -1; dy <= 1 && !mixed; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          if (mask.data[yy * w + xx] !== v) {
            mixed = true;
            break;
          }
        }
      edge[y * w + x] = mixed ? 1 : 0;
    }
  const p = new Float32Array(w * h);
  for (let i = 0; i < p.length; i++) p[i] = mask.data[i] / 255;
  const { r, eps } = guidedParams(2, detail);
  const c = guidedCoefficients(grayOf(work), p, w, h, r, eps);
  const kx = w / W;
  const ky = h / H;
  const d = full.data;
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * ky - 0.5;
    const sy = Math.min(h - 1, Math.max(0, Math.round(fy)));
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) * kx - 0.5;
      const sx = Math.min(w - 1, Math.max(0, Math.round(fx)));
      const j = sy * w + sx;
      const o = y * W + x;
      if (!edge[j]) {
        out[o] = mask.data[j];
        continue;
      }
      const q = o * 4;
      const I = (0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2]) / 255;
      const v = lerp2(c.a, w, h, fx, fy) * I + lerp2(c.b, w, h, fx, fy);
      out[o] = clamp255(v * 255);
    }
  }
  return out;
};

/**
 * Colour corrections made on the working copy (edge decontamination, spill suppression) carried
 * to the full-size image: the per-pixel change is enlarged smoothly and added where the result is
 * visible. Changes `full` in place.
 */
export const applyColourDelta = (work: Raster, cleaned: Raster, full: Raster, fullMask: Uint8Array) => {
  const { width: w, height: h } = work;
  const { width: W, height: H } = full;
  const delta = [new Int16Array(w * h), new Int16Array(w * h), new Int16Array(w * h)];
  let any = false;
  for (let i = 0; i < w * h; i++)
    for (let ch = 0; ch < 3; ch++) {
      const dv = cleaned.data[i * 4 + ch] - work.data[i * 4 + ch];
      delta[ch][i] = dv;
      if (dv) any = true;
    }
  if (!any) return;
  const kx = w / W;
  const ky = h / H;
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * ky - 0.5;
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      if (!fullMask[o]) continue;
      const fx = (x + 0.5) * kx - 0.5;
      for (let ch = 0; ch < 3; ch++) {
        const dv = lerp2(delta[ch], w, h, fx, fy);
        if (dv) full.data[o * 4 + ch] = clamp255(full.data[o * 4 + ch] + dv);
      }
    }
  }
};
