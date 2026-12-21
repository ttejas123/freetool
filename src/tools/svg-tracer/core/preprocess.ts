/*
 * Non-destructive preprocessing: every step reads a Raster and returns a new one, so the original
 * image is never changed and any step can be reset on its own. Order:
 *   crop → rotate/flip → resize to the trace size → background removal → tone (exposure, brightness,
 *   contrast, saturation, grayscale, invert) → denoise → blur → sharpen → posterize → edges → opacity
 */
import type { Crop, Preprocess, Raster } from './types';
import { colorDistance, parseHex } from './color';

export const DEFAULT_PREPROCESS: Preprocess = {
  crop: null,
  rotate: 0,
  flipH: false,
  flipV: false,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  grayscale: false,
  invert: false,
  blur: 0,
  sharpen: 0,
  denoise: 0,
  posterize: 0,
  edges: false,
  alpha: 100,
  removeBg: 'off',
  bgColor: '#ffffff',
  bgTolerance: 12,
};

export const blank = (width: number, height: number): Raster => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const copy = (r: Raster): Raster => ({ width: r.width, height: r.height, data: new Uint8ClampedArray(r.data) });

export const cropRaster = (r: Raster, c: Crop): Raster => {
  const x0 = Math.max(0, Math.min(r.width - 1, Math.round(c.x * r.width)));
  const y0 = Math.max(0, Math.min(r.height - 1, Math.round(c.y * r.height)));
  const w = Math.max(1, Math.min(r.width - x0, Math.round(c.w * r.width)));
  const h = Math.max(1, Math.min(r.height - y0, Math.round(c.h * r.height)));
  const out = blank(w, h);
  for (let y = 0; y < h; y++) out.data.set(r.data.subarray(((y0 + y) * r.width + x0) * 4, ((y0 + y) * r.width + x0 + w) * 4), y * w * 4);
  return out;
};

export const rotateRaster = (r: Raster, deg: 0 | 90 | 180 | 270): Raster => {
  if (deg === 0) return r;
  const { width: w, height: h, data } = r;
  const out = deg === 180 ? blank(w, h) : blank(h, w);
  const ow = out.width;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
  const o32 = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = u32[y * w + x];
      if (deg === 90) o32[x * ow + (h - 1 - y)] = v;
      else if (deg === 180) o32[(h - 1 - y) * w + (w - 1 - x)] = v;
      else o32[(w - 1 - x) * ow + y] = v;
    }
  }
  return out;
};

export const flipRaster = (r: Raster, horizontal: boolean, vertical: boolean): Raster => {
  if (!horizontal && !vertical) return r;
  const { width: w, height: h } = r;
  const out = blank(w, h);
  const u32 = new Uint32Array(r.data.buffer, r.data.byteOffset, w * h);
  const o32 = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) {
    const sy = vertical ? h - 1 - y : y;
    for (let x = 0; x < w; x++) o32[y * w + x] = u32[sy * w + (horizontal ? w - 1 - x : x)];
  }
  return out;
};

/**
 * Scale so the longest side is at most `maxSide`. Downscaling averages each covered block
 * (alpha-weighted, so transparent pixels don't darken edges); `nearest` keeps hard pixels for pixel art.
 */
export const resizeRaster = (r: Raster, maxSide: number, nearest = false): Raster => {
  const scale = Math.min(1, maxSide / Math.max(r.width, r.height));
  if (scale >= 1) return r;
  const w = Math.max(1, Math.round(r.width * scale));
  const h = Math.max(1, Math.round(r.height * scale));
  const out = blank(w, h);
  const sx = r.width / w;
  const sy = r.height / h;
  const src = r.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (nearest) {
        const i = (Math.min(r.height - 1, Math.floor((y + 0.5) * sy)) * r.width + Math.min(r.width - 1, Math.floor((x + 0.5) * sx))) * 4;
        out.data[o] = src[i];
        out.data[o + 1] = src[i + 1];
        out.data[o + 2] = src[i + 2];
        out.data[o + 3] = src[i + 3];
        continue;
      }
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      let R = 0;
      let G = 0;
      let B = 0;
      let A = 0;
      let n = 0;
      for (let yy = y0; yy < y1 && yy < r.height; yy++) {
        for (let xx = x0; xx < x1 && xx < r.width; xx++) {
          const i = (yy * r.width + xx) * 4;
          const a = src[i + 3];
          R += src[i] * a;
          G += src[i + 1] * a;
          B += src[i + 2] * a;
          A += a;
          n++;
        }
      }
      if (A > 0) {
        out.data[o] = R / A;
        out.data[o + 1] = G / A;
        out.data[o + 2] = B / A;
      }
      out.data[o + 3] = A / Math.max(1, n);
    }
  }
  return out;
};

/** Exposure, brightness, contrast, saturation, grayscale, invert in one pass. */
export const adjustTone = (r: Raster, p: Pick<Preprocess, 'exposure' | 'brightness' | 'contrast' | 'saturation' | 'grayscale' | 'invert'>): Raster => {
  if (!p.exposure && !p.brightness && !p.contrast && !p.saturation && !p.grayscale && !p.invert) return r;
  const out = copy(r);
  const d = out.data;
  const ex = 2 ** p.exposure;
  const br = p.brightness * 2.55;
  const c = p.contrast * 2.55;
  const cf = (259 * (c + 255)) / (255 * (259 - c));
  const sat = p.grayscale ? 0 : 1 + p.saturation / 100;
  for (let i = 0; i < d.length; i += 4) {
    let R = d[i] * ex + br;
    let G = d[i + 1] * ex + br;
    let B = d[i + 2] * ex + br;
    R = cf * (R - 128) + 128;
    G = cf * (G - 128) + 128;
    B = cf * (B - 128) + 128;
    const y = 0.299 * R + 0.587 * G + 0.114 * B;
    R = y + (R - y) * sat;
    G = y + (G - y) * sat;
    B = y + (B - y) * sat;
    if (p.invert) {
      R = 255 - R;
      G = 255 - G;
      B = 255 - B;
    }
    d[i] = R;
    d[i + 1] = G;
    d[i + 2] = B;
  }
  return out;
};

/** Box blur of the given radius, horizontally then vertically, on premultiplied colour. */
const boxBlurOnce = (r: Raster, radius: number): Raster => {
  const { width: w, height: h } = r;
  const src = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = r.data[i * 4 + 3] / 255;
    src[i * 4] = r.data[i * 4] * a;
    src[i * 4 + 1] = r.data[i * 4 + 1] * a;
    src[i * 4 + 2] = r.data[i * 4 + 2] * a;
    src[i * 4 + 3] = r.data[i * 4 + 3];
  }
  const tmp = new Float32Array(w * h * 4);
  const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
    for (let l = 0; l < lines; l++) {
      for (let ch = 0; ch < 4; ch++) {
        let sum = 0;
        let n = 0;
        for (let k = 0; k <= Math.min(radius, len - 1); k++) {
          sum += from[(l * lineStep + k * step) * 4 + ch];
          n++;
        }
        for (let k = 0; k < len; k++) {
          to[(l * lineStep + k * step) * 4 + ch] = sum / n;
          const add = k + radius + 1;
          const sub = k - radius;
          if (add < len) {
            sum += from[(l * lineStep + add * step) * 4 + ch];
            n++;
          }
          if (sub >= 0) {
            sum -= from[(l * lineStep + sub * step) * 4 + ch];
            n--;
          }
        }
      }
    }
  };
  pass(src, tmp, w, h, 1, w);
  pass(tmp, src, h, w, w, 1);
  const out = blank(w, h);
  for (let i = 0; i < w * h; i++) {
    const a = src[i * 4 + 3];
    out.data[i * 4 + 3] = a;
    if (a > 0) {
      const k = 255 / a;
      out.data[i * 4] = src[i * 4] * k;
      out.data[i * 4 + 1] = src[i * 4 + 1] * k;
      out.data[i * 4 + 2] = src[i * 4 + 2] * k;
    }
  }
  return out;
};

/** Gaussian-like blur: three box blurs. */
export const blurRaster = (r: Raster, radius: number): Raster => {
  if (radius <= 0) return r;
  const k = Math.max(1, Math.round(radius / 1.7));
  return boxBlurOnce(boxBlurOnce(boxBlurOnce(r, k), k), k);
};

/** Unsharp mask. */
export const sharpenRaster = (r: Raster, amount: number): Raster => {
  if (amount <= 0) return r;
  const soft = boxBlurOnce(r, 1);
  const out = copy(r);
  const a = amount / 50;
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = r.data[i + c] + (r.data[i + c] - soft.data[i + c]) * a;
  }
  return out;
};

/** 3×3 median per channel: removes salt-and-pepper noise and JPEG specks while keeping edges. */
export const medianRaster = (r: Raster, passes: number): Raster => {
  let cur = r;
  const win = new Uint8Array(9);
  for (let p = 0; p < passes; p++) {
    const { width: w, height: h } = cur;
    const out = copy(cur);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < 4; c++) {
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = Math.min(h - 1, Math.max(0, y + dy));
            for (let dx = -1; dx <= 1; dx++) {
              const xx = Math.min(w - 1, Math.max(0, x + dx));
              win[n++] = cur.data[(yy * w + xx) * 4 + c];
            }
          }
          win.sort();
          out.data[(y * w + x) * 4 + c] = win[4];
        }
      }
    }
    cur = out;
  }
  return cur;
};

export const posterizeRaster = (r: Raster, levels: number): Raster => {
  if (levels < 2) return r;
  const out = copy(r);
  const step = 255 / (levels - 1);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(out.data[i + c] / step) * step;
  }
  return out;
};

/** Sobel edge strength, drawn as dark lines on white (ready to trace as line art). */
export const edgeRaster = (r: Raster): Raster => {
  const { width: w, height: h, data } = r;
  const y = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) y[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) * (data[i * 4 + 3] / 255) + 255 * (1 - data[i * 4 + 3] / 255);
  const out = blank(w, h);
  const at = (xx: number, yy: number) => y[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const gx = at(xx + 1, yy - 1) + 2 * at(xx + 1, yy) + at(xx + 1, yy + 1) - at(xx - 1, yy - 1) - 2 * at(xx - 1, yy) - at(xx - 1, yy + 1);
      const gy = at(xx - 1, yy + 1) + 2 * at(xx, yy + 1) + at(xx + 1, yy + 1) - at(xx - 1, yy - 1) - 2 * at(xx, yy - 1) - at(xx + 1, yy - 1);
      const v = 255 - Math.min(255, Math.hypot(gx, gy) / 2);
      const o = (yy * w + xx) * 4;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
      out.data[o + 3] = 255;
    }
  }
  return out;
};

export const alphaRaster = (r: Raster, percent: number): Raster => {
  if (percent >= 100) return r;
  const out = copy(r);
  const k = Math.max(0, percent) / 100;
  for (let i = 3; i < out.data.length; i += 4) out.data[i] *= k;
  return out;
};

/** The most common colour along the image border, and how much of the border it covers. */
export const detectBackground = (r: Raster): { color: [number, number, number]; share: number; transparent: boolean } => {
  const { width: w, height: h, data } = r;
  const bins = new Map<number, [number, number, number, number]>();
  let total = 0;
  let clear = 0;
  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    total++;
    if (data[i + 3] < 32) {
      clear++;
      return;
    }
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = bins.get(key);
    if (b) {
      b[0] += data[i];
      b[1] += data[i + 1];
      b[2] += data[i + 2];
      b[3]++;
    } else bins.set(key, [data[i], data[i + 1], data[i + 2], 1]);
  };
  for (let x = 0; x < w; x++) {
    visit(x, 0);
    if (h > 1) visit(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    visit(0, y);
    if (w > 1) visit(w - 1, y);
  }
  if (clear / Math.max(1, total) > 0.5) return { color: [255, 255, 255], share: clear / total, transparent: true };
  let best: [number, number, number, number] = [255, 255, 255, 0];
  for (const b of bins.values()) if (b[3] > best[3]) best = b;
  return { color: [best[0] / best[3], best[1] / best[3], best[2] / best[3]], share: best[3] / Math.max(1, total), transparent: false };
};

/**
 * Make the background transparent.
 *   auto:  flood-fill from the border through pixels close to the detected border colour
 *          (foreground/background separation: inner areas of the same colour are kept)
 *   color: remove that colour everywhere
 */
export const removeBackground = (r: Raster, mode: 'auto' | 'color', hex: string, tolerance: number): Raster => {
  const { width: w, height: h } = r;
  const out = copy(r);
  const d = out.data;
  const target = mode === 'auto' ? detectBackground(r).color : (parseHex(hex) ?? [255, 255, 255]);
  const tol = Math.max(1, tolerance);
  const near = (p: number) => d[p * 4 + 3] < 16 || colorDistance([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]], target) <= tol;
  if (mode === 'color') {
    for (let p = 0; p < w * h; p++) if (near(p)) d[p * 4 + 3] = 0;
    return out;
  }
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => {
    if (!seen[p] && near(p)) {
      seen[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const p = stack.pop() as number;
    d[p * 4 + 3] = 0;
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < (h - 1) * w) push(p + w);
  }
  return out;
};

/** True when at least one pixel is not fully opaque. */
export const hasTransparency = (r: Raster) => {
  for (let i = 3; i < r.data.length; i += 4) if (r.data[i] < 255) return true;
  return false;
};

const PRE_LIMITS: Partial<Record<keyof Preprocess, [number, number]>> = {
  brightness: [-100, 100],
  contrast: [-100, 100],
  saturation: [-100, 100],
  exposure: [-2, 2],
  blur: [0, 8],
  sharpen: [0, 100],
  denoise: [0, 3],
  posterize: [0, 16],
  alpha: [0, 100],
  bgTolerance: [0, 100],
};

/** Preprocessing from storage or a file, validated field by field. */
export const normalizePreprocess = (raw: unknown): Preprocess => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Preprocess = { ...DEFAULT_PREPROCESS };
  for (const [k, [min, max]] of Object.entries(PRE_LIMITS) as [keyof Preprocess, [number, number]][]) {
    const v = Number(r[k]);
    if (Number.isFinite(v)) (out as unknown as Record<string, number>)[k] = Math.min(max, Math.max(min, v));
  }
  for (const k of ['flipH', 'flipV', 'grayscale', 'invert', 'edges'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if ([0, 90, 180, 270].includes(r.rotate as number)) out.rotate = r.rotate as Preprocess['rotate'];
  if (r.removeBg === 'auto' || r.removeBg === 'color' || r.removeBg === 'off') out.removeBg = r.removeBg;
  if (typeof r.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.bgColor)) out.bgColor = r.bgColor.toLowerCase();
  const c = r.crop as Record<string, unknown> | null;
  if (c && typeof c === 'object') {
    const n = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
    const x = n(c.x);
    const y = n(c.y);
    const w = Math.min(1 - x, n(c.w));
    const h = Math.min(1 - y, n(c.h));
    out.crop = w > 0.01 && h > 0.01 ? { x, y, w, h } : null;
  }
  return out;
};

/** Number of settings that differ from the defaults (shown on the panel tab). */
export const changedSteps = (p: Preprocess) =>
  (Object.keys(DEFAULT_PREPROCESS) as (keyof Preprocess)[]).filter((k) => k !== 'bgColor' && k !== 'bgTolerance' && JSON.stringify(p[k]) !== JSON.stringify(DEFAULT_PREPROCESS[k])).length;

/** Run the whole pipeline. The image is scaled to `maxSide` early, so every later step is cheap. */
export const preprocess = (src: Raster, p: Preprocess, maxSide: number, nearest = false): Raster => {
  let r = src;
  if (p.crop) r = cropRaster(r, p.crop);
  r = rotateRaster(r, p.rotate);
  r = flipRaster(r, p.flipH, p.flipV);
  r = resizeRaster(r, maxSide, nearest);
  if (r === src) r = copy(src);
  if (p.removeBg !== 'off') r = removeBackground(r, p.removeBg, p.bgColor, p.bgTolerance);
  r = adjustTone(r, p);
  if (p.denoise > 0) r = medianRaster(r, Math.min(3, p.denoise));
  if (p.blur > 0) r = blurRaster(r, Math.min(8, p.blur));
  if (p.sharpen > 0) r = sharpenRaster(r, p.sharpen);
  if (p.posterize >= 2) r = posterizeRaster(r, p.posterize);
  if (p.edges) r = edgeRaster(r);
  r = alphaRaster(r, p.alpha);
  return r;
};
