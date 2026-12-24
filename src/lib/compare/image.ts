/*
 * Image comparison on RGBA pixels (same size; the page scales, pads or aligns first).
 *
 * Colour difference is measured in YIQ space, weighted the way the eye sees it, after blending
 * transparent pixels over white (or comparing alpha on its own when asked). Anti-aliased edge
 * pixels can be told apart from real changes: a pixel counts as anti-aliasing when it sits on a
 * high-contrast edge in one image and has a similar neighbour in the other (the idea popularised
 * by pixelmatch, written here from scratch). SSIM is the mean of 8×8 windows on luminance.
 *
 * Everything here is plain arithmetic on arrays, so it runs in a worker and in Node tests.
 */

export interface Img {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelOptions {
  /** 0–1: how different two colours must be to count (0.1 is a good default). */
  threshold: number;
  /** Do not count anti-aliased edge pixels as changes. */
  ignoreAA: boolean;
  /** Compare transparency on its own instead of blending over white. */
  alpha: boolean;
  /** Rectangles left out of the comparison. */
  ignore: Rect[];
}

export const defaultPixelOptions = (): PixelOptions => ({ threshold: 0.1, ignoreAA: true, alpha: false, ignore: [] });

export interface PixelDiff {
  width: number;
  height: number;
  /** Per pixel: 0 same, 1 changed, 2 anti-aliasing, 3 ignored. */
  mask: Uint8Array;
  /** Per pixel colour difference, 0–1. */
  delta: Float32Array;
  changed: number;
  antialiased: number;
  ignoredPixels: number;
  /** Changed share of the compared pixels, 0–100. */
  percent: number;
  /** Largest colour difference found, 0–1. */
  maxDelta: number;
}

// largest possible YIQ delta (black vs white)
const MAX_YIQ = 35215;

const blend = (c: number, a: number) => 255 + ((c - 255) * a) / 255;
const rgb2y = (r: number, g: number, b: number) => r * 0.29889531 + g * 0.58662247 + b * 0.11448223;
const rgb2i = (r: number, g: number, b: number) => r * 0.59597799 - g * 0.2741761 - b * 0.32180189;
const rgb2q = (r: number, g: number, b: number) => r * 0.21147017 - g * 0.52261711 + b * 0.31114694;

/** Squared YIQ difference of pixel k in a and pixel m in b (signed by brightness when `y` only). */
const colorDelta = (a: Uint8ClampedArray, b: Uint8ClampedArray, k: number, m: number, yOnly = false, alphaApart = false) => {
  let r1 = a[k];
  let g1 = a[k + 1];
  let b1 = a[k + 2];
  const a1 = a[k + 3];
  let r2 = b[m];
  let g2 = b[m + 1];
  let b2 = b[m + 2];
  const a2 = b[m + 3];
  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;
  if (!alphaApart) {
    if (a1 < 255) {
      r1 = blend(r1, a1);
      g1 = blend(g1, a1);
      b1 = blend(b1, a1);
    }
    if (a2 < 255) {
      r2 = blend(r2, a2);
      g2 = blend(g2, a2);
      b2 = blend(b2, a2);
    }
  }
  const y1 = rgb2y(r1, g1, b1);
  const y2 = rgb2y(r2, g2, b2);
  const y = y1 - y2;
  if (yOnly) return y;
  const i = rgb2i(r1, g1, b1) - rgb2i(r2, g2, b2);
  const q = rgb2q(r1, g1, b1) - rgb2q(r2, g2, b2);
  let d = 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
  if (alphaApart && a1 !== a2) d = Math.max(d, ((a1 - a2) / 255) ** 2 * MAX_YIQ);
  return y1 > y2 ? -d : d;
};

/** Pixel x,y of `img` has at least 3 identical neighbours (a flat area, not an edge). */
const hasManySiblings = (img: Uint8ClampedArray, x1: number, y1: number, w: number, h: number) => {
  const k = (y1 * w + x1) * 4;
  let zeroes = x1 === 0 || x1 === w - 1 || y1 === 0 || y1 === h - 1 ? 1 : 0;
  for (let x = Math.max(x1 - 1, 0); x <= Math.min(x1 + 1, w - 1); x++)
    for (let y = Math.max(y1 - 1, 0); y <= Math.min(y1 + 1, h - 1); y++) {
      if (x === x1 && y === y1) continue;
      const m = (y * w + x) * 4;
      if (img[k] === img[m] && img[k + 1] === img[m + 1] && img[k + 2] === img[m + 2] && img[k + 3] === img[m + 3]) zeroes++;
      if (zeroes > 2) return true;
    }
  return false;
};

/** Pixel x,y of `a` looks like anti-aliasing relative to `b`. */
const antialiased = (a: Uint8ClampedArray, x1: number, y1: number, w: number, h: number, b: Uint8ClampedArray) => {
  const x0 = Math.max(x1 - 1, 0);
  const y0 = Math.max(y1 - 1, 0);
  const x2 = Math.min(x1 + 1, w - 1);
  const y2 = Math.min(y1 + 1, h - 1);
  const k = (y1 * w + x1) * 4;
  let zeroes = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0;
  let min = 0;
  let max = 0;
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  for (let x = x0; x <= x2; x++)
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue;
      const delta = colorDelta(a, a, k, (y * w + x) * 4, true);
      if (delta === 0) {
        zeroes++;
        if (zeroes > 2) return false;
      } else if (delta < min) {
        min = delta;
        minX = x;
        minY = y;
      } else if (delta > max) {
        max = delta;
        maxX = x;
        maxY = y;
      }
    }
  if (min === 0 || max === 0) return false;
  return (hasManySiblings(a, minX, minY, w, h) && hasManySiblings(b, minX, minY, w, h)) || (hasManySiblings(a, maxX, maxY, w, h) && hasManySiblings(b, maxX, maxY, w, h));
};

const inRects = (rects: Rect[], x: number, y: number) => rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);

export const comparePixels = (a: Img, b: Img, opts: Partial<PixelOptions> = {}): PixelDiff => {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Images must be the same size here; the page scales or pads them first.');
  const o = { ...defaultPixelOptions(), ...opts };
  const { width: w, height: h } = a;
  const n = w * h;
  const mask = new Uint8Array(n);
  const delta = new Float32Array(n);
  const maxD = MAX_YIQ * o.threshold * o.threshold;
  let changed = 0;
  let aa = 0;
  let ignoredPixels = 0;
  let maxDelta = 0;
  const hasIgnore = o.ignore.length > 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (hasIgnore && inRects(o.ignore, x, y)) {
        mask[p] = 3;
        ignoredPixels++;
        continue;
      }
      const k = p * 4;
      const d = Math.abs(colorDelta(a.data, b.data, k, k, false, o.alpha));
      const nd = Math.min(1, Math.sqrt(d / MAX_YIQ));
      delta[p] = nd;
      if (nd > maxDelta) maxDelta = nd;
      if (d > maxD) {
        if (o.ignoreAA && (antialiased(a.data, x, y, w, h, b.data) || antialiased(b.data, x, y, w, h, a.data))) {
          mask[p] = 2;
          aa++;
        } else {
          mask[p] = 1;
          changed++;
        }
      }
    }
  const compared = n - ignoredPixels;
  return { width: w, height: h, mask, delta, changed, antialiased: aa, ignoredPixels, percent: compared ? (changed / compared) * 100 : 0, maxDelta };
};

/* ---------------- pictures of the difference ---------------- */

export type DiffView = 'highlight' | 'heatmap' | 'subtract' | 'grayscale';

/** 0–1 → a perceptually ordered colour (dark blue → teal → yellow), with 0 transparent-ish. */
const heat = (t: number): [number, number, number] => {
  const stops: [number, number, number, number][] = [
    [0, 13, 8, 135],
    [0.25, 84, 2, 163],
    [0.5, 185, 50, 137],
    [0.75, 249, 142, 9],
    [1, 240, 249, 33],
  ];
  for (let i = 1; i < stops.length; i++)
    if (t <= stops[i][0]) {
      const [t0, r0, g0, b0] = stops[i - 1];
      const [t1, r1, g1, b1] = stops[i];
      const f = (t - t0) / (t1 - t0);
      return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f];
    }
  return [240, 249, 33];
};

/**
 * An RGBA picture of the difference:
 *  highlight: the left image faded to grey, changed pixels red, anti-aliasing yellow, ignored blue;
 *  heatmap: colour by how different each pixel is;
 *  subtract: |left − right| per channel (black where equal);
 *  grayscale: |left − right| brightness, white where equal.
 */
export const renderDiff = (a: Img, b: Img, d: PixelDiff, view: DiffView): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(d.width * d.height * 4);
  const n = d.width * d.height;
  for (let p = 0; p < n; p++) {
    const k = p * 4;
    if (view === 'highlight') {
      const m = d.mask[p];
      if (m === 1) out.set([230, 30, 60, 255], k);
      else if (m === 2) out.set([250, 200, 40, 255], k);
      else if (m === 3) out.set([60, 120, 230, 120], k);
      else {
        const al = a.data[k + 3] / 255;
        const g = 255 + (rgb2y(a.data[k], a.data[k + 1], a.data[k + 2]) - 255) * al;
        const v = 255 - (255 - g) * 0.25;
        out.set([v, v, v, 255], k);
      }
    } else if (view === 'heatmap') {
      const t = d.mask[p] === 3 ? 0 : d.delta[p];
      const [r, g, bl] = heat(t);
      out.set([r, g, bl, 255], k);
    } else if (view === 'subtract') {
      out[k] = Math.abs(a.data[k] - b.data[k]);
      out[k + 1] = Math.abs(a.data[k + 1] - b.data[k + 1]);
      out[k + 2] = Math.abs(a.data[k + 2] - b.data[k + 2]);
      out[k + 3] = 255;
    } else {
      const ya = rgb2y(blend(a.data[k], a.data[k + 3]), blend(a.data[k + 1], a.data[k + 3]), blend(a.data[k + 2], a.data[k + 3]));
      const yb = rgb2y(blend(b.data[k], b.data[k + 3]), blend(b.data[k + 1], b.data[k + 3]), blend(b.data[k + 2], b.data[k + 3]));
      const v = 255 - Math.min(255, Math.abs(ya - yb) * 2);
      out.set([v, v, v, 255], k);
    }
  }
  return out;
};

/* ---------------- regions ---------------- */

/**
 * Bounding boxes of changed areas: changed pixels closer than `merge` pixels belong to one region.
 * Works on a coarse grid of merge×merge cells, so it is fast on large images. Largest first.
 */
export const changedRegions = (d: PixelDiff, merge = 8, max = 500): (Rect & { pixels: number })[] => {
  const cs = Math.max(1, merge);
  const gw = Math.ceil(d.width / cs);
  const gh = Math.ceil(d.height / cs);
  const cells = new Uint32Array(gw * gh);
  for (let y = 0; y < d.height; y++)
    for (let x = 0; x < d.width; x++) if (d.mask[y * d.width + x] === 1) cells[Math.floor(y / cs) * gw + Math.floor(x / cs)]++;
  const seen = new Uint8Array(gw * gh);
  const out: (Rect & { pixels: number })[] = [];
  const stack: number[] = [];
  for (let c = 0; c < cells.length; c++) {
    if (!cells[c] || seen[c]) continue;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    let pixels = 0;
    stack.push(c);
    seen[c] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const cx = k % gw;
      const cy = (k - cx) / gw;
      pixels += cells[k];
      x0 = Math.min(x0, cx);
      y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx);
      y1 = Math.max(y1, cy);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const nk = ny * gw + nx;
          if (cells[nk] && !seen[nk]) {
            seen[nk] = 1;
            stack.push(nk);
          }
        }
    }
    // tighten the box to the actual changed pixels inside the cells
    let tx0 = Infinity;
    let ty0 = Infinity;
    let tx1 = -1;
    let ty1 = -1;
    for (let y = y0 * cs; y < Math.min(d.height, (y1 + 1) * cs); y++)
      for (let x = x0 * cs; x < Math.min(d.width, (x1 + 1) * cs); x++)
        if (d.mask[y * d.width + x] === 1) {
          if (x < tx0) tx0 = x;
          if (x > tx1) tx1 = x;
          if (y < ty0) ty0 = y;
          if (y > ty1) ty1 = y;
        }
    out.push({ x: tx0, y: ty0, w: tx1 - tx0 + 1, h: ty1 - ty0 + 1, pixels });
  }
  out.sort((p, q) => q.pixels - p.pixels);
  return out.slice(0, max);
};

/* ---------------- SSIM ---------------- */

const luminance = (img: Img): Float32Array => {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const k = p * 4;
    const al = img.data[k + 3];
    out[p] = rgb2y(blend(img.data[k], al), blend(img.data[k + 1], al), blend(img.data[k + 2], al));
  }
  return out;
};

/**
 * Mean structural similarity (SSIM, Wang et al. 2004) on luminance, 8×8 windows with a step of 4.
 * 1 means identical structure. Large images are measured on a copy at most 1024 pixels wide.
 */
export const ssim = (a: Img, b: Img): number => {
  if (a.width !== b.width || a.height !== b.height) throw new Error('SSIM needs images of the same size.');
  let la = luminance(a);
  let lb = luminance(b);
  let w = a.width;
  let h = a.height;
  const f = Math.ceil(Math.max(w, h) / 1024);
  if (f > 1) {
    const nw = Math.floor(w / f);
    const nh = Math.floor(h / f);
    const shrink = (src: Float32Array) => {
      const out = new Float32Array(nw * nh);
      for (let y = 0; y < nh; y++)
        for (let x = 0; x < nw; x++) {
          let s = 0;
          for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += src[(y * f + dy) * w + x * f + dx];
          out[y * nw + x] = s / (f * f);
        }
      return out;
    };
    la = shrink(la);
    lb = shrink(lb);
    w = nw;
    h = nh;
  }
  const win = 8;
  const step = 4;
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  let sum = 0;
  let count = 0;
  for (let y = 0; y + win <= h; y += step)
    for (let x = 0; x + win <= w; x += step) {
      let ma = 0;
      let mb = 0;
      for (let j = 0; j < win; j++)
        for (let i = 0; i < win; i++) {
          const p = (y + j) * w + x + i;
          ma += la[p];
          mb += lb[p];
        }
      const nn = win * win;
      ma /= nn;
      mb /= nn;
      let va = 0;
      let vb = 0;
      let cov = 0;
      for (let j = 0; j < win; j++)
        for (let i = 0; i < win; i++) {
          const p = (y + j) * w + x + i;
          const da = la[p] - ma;
          const db = lb[p] - mb;
          va += da * da;
          vb += db * db;
          cov += da * db;
        }
      va /= nn - 1;
      vb /= nn - 1;
      cov /= nn - 1;
      sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      count++;
    }
  if (!count) {
    // smaller than one window: compare whole images as one window
    return comparePixels(a, b, { threshold: 0 }).changed === 0 ? 1 : 0;
  }
  return sum / count;
};

/* ---------------- alignment ---------------- */

export interface Alignment {
  dx: number;
  dy: number;
  /** Mean brightness difference before and after the shift (0–255). */
  before: number;
  after: number;
  /** True when the shift clearly improves the match (worth applying). */
  reliable: boolean;
}

/**
 * Finds the shift (dx, dy) of the right image that best lines it up with the left one, searching
 * within ±`range` pixels, coarse to fine on smaller copies. Only shifts are found (no rotation or
 * scale); the result says whether it is reliable.
 */
export const findShift = (a: Img, b: Img, range = 64): Alignment => {
  const la = luminance(a);
  const lb = luminance(b);
  const score = (src: Float32Array, dst: Float32Array, w: number, h: number, dx: number, dy: number, stride: number) => {
    let s = 0;
    let n = 0;
    const x0 = Math.max(0, dx);
    const y0 = Math.max(0, dy);
    const x1 = Math.min(w, w + dx);
    const y1 = Math.min(h, h + dy);
    for (let y = y0; y < y1; y += stride)
      for (let x = x0; x < x1; x += stride) {
        s += Math.abs(src[y * w + x] - dst[(y - dy) * w + (x - dx)]);
        n++;
      }
    // too little overlap is not a real match
    return n < ((w * h) / (stride * stride)) * 0.25 ? Infinity : s / n;
  };
  const w = a.width;
  const h = a.height;
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 40_000)));
  let best = { dx: 0, dy: 0, s: score(la, lb, w, h, 0, 0, stride) };
  const before = best.s;
  // coarse pass with steps of 8, then refine by halving
  for (let step = 8; step >= 1; step = step >> 1) {
    const cx = best.dx;
    const cy = best.dy;
    const reach = step === 8 ? range : step * 2;
    for (let dy = cy - reach; dy <= cy + reach; dy += step)
      for (let dx = cx - reach; dx <= cx + reach; dx += step) {
        if (Math.abs(dx) > range || Math.abs(dy) > range) continue;
        const s = score(la, lb, w, h, dx, dy, stride);
        if (s < best.s) best = { dx, dy, s };
      }
  }
  const after = best.s;
  return { dx: best.dx, dy: best.dy, before, after, reliable: (best.dx !== 0 || best.dy !== 0) && after < before * 0.6 && after < 20 };
};

/* ---------------- metadata ---------------- */

export interface ImageMeta {
  format: string;
  width?: number;
  height?: number;
  bitDepth?: number;
  colorType?: string;
  /** Tag name → value as text. */
  fields: Record<string, string>;
}

const TIFF_TAGS: Record<number, string> = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x011a: 'XResolution', 0x011b: 'YResolution', 0x0128: 'ResolutionUnit', 0x0131: 'Software', 0x0132: 'DateTime', 0x013b: 'Artist', 0x8298: 'Copyright',
  0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8827: 'ISO', 0x9003: 'DateTimeOriginal', 0x9004: 'DateTimeDigitized', 0x9201: 'ShutterSpeedValue', 0x9202: 'ApertureValue', 0x9209: 'Flash', 0x920a: 'FocalLength', 0xa002: 'PixelXDimension', 0xa003: 'PixelYDimension', 0xa405: 'FocalLengthIn35mm', 0xa434: 'LensModel', 0xa001: 'ColorSpace',
};

/** EXIF (TIFF) fields from an APP1 / eXIf payload starting at the TIFF header. Bounds are checked everywhere. */
const readTiff = (v: DataView, start: number, end: number, fields: Record<string, string>) => {
  if (start + 8 > end) return;
  const le = v.getUint16(start) === 0x4949;
  const u16 = (o: number) => (o + 2 <= end ? v.getUint16(o, le) : 0);
  const u32 = (o: number) => (o + 4 <= end ? v.getUint32(o, le) : 0);
  const seen = new Set<number>();
  const ifd = (off: number, depth: number) => {
    if (depth > 3 || seen.has(off) || start + off + 2 > end) return;
    seen.add(off);
    const p = start + off;
    const n = Math.min(u16(p), 500);
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12;
      if (e + 12 > end) return;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      const valOff = e + 8;
      if (tag === 0x8769 || tag === 0x8825) {
        if (tag === 0x8825) fields.GPS = 'present';
        else ifd(u32(valOff), depth + 1);
        continue;
      }
      const name = TIFF_TAGS[tag];
      if (!name) continue;
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 0;
      if (!size || count > 1_000_000) continue;
      const dataAt = size * count <= 4 ? valOff : start + u32(valOff);
      if (dataAt + size * Math.min(count, 1) > end) continue;
      let text = '';
      if (type === 2) {
        const bytes: number[] = [];
        for (let k = 0; k < Math.min(count, 256) && dataAt + k < end; k++) {
          const c = v.getUint8(dataAt + k);
          if (!c) break;
          bytes.push(c);
        }
        text = new TextDecoder('latin1').decode(new Uint8Array(bytes)).trim();
      } else if (type === 3) text = String(u16(dataAt));
      else if (type === 4 || type === 9) text = String(u32(dataAt));
      else if (type === 5 || type === 10) {
        const num = u32(dataAt);
        const den = u32(dataAt + 4);
        text = den ? (num / den >= 1 || num === 0 ? String(Math.round((num / den) * 1000) / 1000) : `1/${Math.round(den / num)}`) : String(num);
      } else continue;
      if (text) fields[name] = text;
    }
  };
  ifd(u32(start + 4), 0);
};

const COLOR_TYPES: Record<number, string> = { 0: 'greyscale', 2: 'RGB', 3: 'palette', 4: 'greyscale + alpha', 6: 'RGBA' };

/** Format, size and metadata fields of a PNG, JPEG, WebP, GIF or BMP file (without decoding pixels). */
export const imageMeta = (bytes: Uint8Array): ImageMeta => {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length;
  const fields: Record<string, string> = {};
  const latin = (s: number, e: number) => new TextDecoder('latin1').decode(bytes.subarray(s, Math.min(e, n)));
  if (n > 24 && bytes[0] === 0x89 && latin(1, 4) === 'PNG') {
    const meta: ImageMeta = { format: 'PNG', width: v.getUint32(16), height: v.getUint32(20), bitDepth: bytes[24], colorType: COLOR_TYPES[bytes[25]] ?? String(bytes[25]), fields };
    let p = 8;
    let chunks = 0;
    while (p + 8 <= n && chunks++ < 10_000) {
      const len = v.getUint32(p);
      const type = latin(p + 4, p + 8);
      const d = p + 8;
      if (d + len > n) break;
      if (type === 'tEXt') {
        const z = bytes.indexOf(0, d);
        if (z > d && z < d + len) fields[latin(d, z)] = latin(z + 1, d + len).slice(0, 500);
      } else if (type === 'iTXt') {
        const z = bytes.indexOf(0, d);
        if (z > d && z < d + len) fields[latin(d, z)] = '(international text)';
      } else if (type === 'pHYs' && len >= 9) {
        const ppu = v.getUint32(d);
        fields.Resolution = bytes[d + 8] === 1 ? `${Math.round(ppu * 0.0254)} dpi` : `${ppu} per unit`;
      } else if (type === 'gAMA' && len >= 4) fields.Gamma = String(v.getUint32(d) / 100000);
      else if (type === 'iCCP') {
        const z = bytes.indexOf(0, d);
        fields['Colour profile'] = z > d && z < d + len ? latin(d, z) : 'present';
      } else if (type === 'sRGB') fields['Colour profile'] = 'sRGB';
      else if (type === 'acTL' && len >= 8) fields.Animation = `${v.getUint32(d)} frames`;
      else if (type === 'eXIf') readTiff(v, d, d + len, fields);
      else if (type === 'IEND') break;
      p = d + len + 4;
    }
    return meta;
  }
  if (n > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const meta: ImageMeta = { format: 'JPEG', fields };
    let p = 2;
    let segs = 0;
    while (p + 4 <= n && segs++ < 1000) {
      if (bytes[p] !== 0xff) break;
      const marker = bytes[p + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const len = v.getUint16(p + 2);
      const d = p + 4;
      if (marker === 0xe1 && latin(d, d + 4) === 'Exif') readTiff(v, d + 6, Math.min(n, p + 2 + len), fields);
      else if (marker === 0xe2 && latin(d, d + 11) === 'ICC_PROFILE') fields['Colour profile'] = 'embedded ICC';
      else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && d + 5 <= n) {
        meta.bitDepth = bytes[d];
        meta.height = v.getUint16(d + 1);
        meta.width = v.getUint16(d + 3);
        meta.colorType = bytes[d + 5] === 1 ? 'greyscale' : bytes[d + 5] === 4 ? 'CMYK' : 'YCbCr';
        fields.Encoding = marker === 0xc2 ? 'progressive' : 'baseline';
      }
      p += 2 + len;
    }
    return meta;
  }
  if (n > 30 && latin(0, 4) === 'RIFF' && latin(8, 12) === 'WEBP') {
    const meta: ImageMeta = { format: 'WebP', fields };
    let p = 12;
    let chunks = 0;
    while (p + 8 <= n && chunks++ < 1000) {
      const type = latin(p, p + 4);
      const len = v.getUint32(p + 4, true);
      const d = p + 8;
      if (type === 'VP8X' && d + 10 <= n) {
        const flags = bytes[d];
        meta.width = 1 + (bytes[d + 4] | (bytes[d + 5] << 8) | (bytes[d + 6] << 16));
        meta.height = 1 + (bytes[d + 7] | (bytes[d + 8] << 8) | (bytes[d + 9] << 16));
        if (flags & 0x10) fields.Alpha = 'yes';
        if (flags & 0x02) fields.Animation = 'yes';
      } else if (type === 'VP8 ' && d + 10 <= n && !meta.width) {
        meta.width = v.getUint16(d + 6, true) & 0x3fff;
        meta.height = v.getUint16(d + 8, true) & 0x3fff;
        fields.Encoding = 'lossy';
      } else if (type === 'VP8L' && d + 5 <= n && !meta.width) {
        const b = v.getUint32(d + 1, true);
        meta.width = (b & 0x3fff) + 1;
        meta.height = ((b >> 14) & 0x3fff) + 1;
        fields.Encoding = 'lossless';
      } else if (type === 'EXIF') readTiff(v, d + (latin(d, d + 4) === 'Exif' ? 6 : 0), Math.min(n, d + len), fields);
      else if (type === 'ICCP') fields['Colour profile'] = 'embedded ICC';
      p = d + len + (len & 1);
    }
    return meta;
  }
  if (n > 10 && latin(0, 3) === 'GIF') return { format: `GIF (${latin(3, 6)})`, width: v.getUint16(6, true), height: v.getUint16(8, true), fields };
  if (n > 26 && latin(0, 2) === 'BM') return { format: 'BMP', width: v.getInt32(18, true), height: Math.abs(v.getInt32(22, true)), bitDepth: v.getUint16(28, true), fields };
  return { format: 'unknown', fields };
};

/** Fields that differ between two images' metadata (format, size, depth and every field). */
export const metaChanges = (a: ImageMeta, b: ImageMeta, sizeA?: number, sizeB?: number) => {
  const rows: { name: string; a: string; b: string; same: boolean }[] = [];
  const add = (name: string, x?: string | number, y?: string | number) => rows.push({ name, a: x === undefined ? '' : String(x), b: y === undefined ? '' : String(y), same: String(x ?? '') === String(y ?? '') });
  add('Format', a.format, b.format);
  add('Width', a.width, b.width);
  add('Height', a.height, b.height);
  if (sizeA !== undefined || sizeB !== undefined) add('File size (bytes)', sizeA, sizeB);
  if (a.bitDepth || b.bitDepth) add('Bit depth', a.bitDepth, b.bitDepth);
  if (a.colorType || b.colorType) add('Colour type', a.colorType, b.colorType);
  for (const k of [...new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])].sort()) add(k, a.fields[k], b.fields[k]);
  return rows;
};
