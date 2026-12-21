/*
 * Phase 2: turning a cut-out into a finished picture.
 *
 *   background (none / colour / gradient / blurred photo / your image)
 *     └► shadow (drop / soft / contact / glow), built from the placed subject's alpha
 *          └► outline (sticker edge), a true-distance ring around the subject
 *               └► the subject, resized into place, with brightness / contrast / colour / warmth
 *
 * Pure TypeScript on RGBA buffers: the same code makes the live preview (scaled down) and the
 * full-size export in the mask worker, and runs in Node tests. Sizes of shadows and outlines are
 * relative to the placed subject, so the preview and the export match at any resolution.
 */
import type { Raster } from './types';
import { clamp, clamp255 } from './types';
import { gaussBlur, resizeRaster } from './filters';
import { distanceTo } from './distance';

export type BgKind = 'none' | 'colour' | 'gradient' | 'blur' | 'image';
export type ShadowKind = 'none' | 'drop' | 'soft' | 'contact' | 'glow';
export type CanvasId = 'original' | 'fit' | 'square' | 'portrait' | 'story' | 'landscape' | 'product' | 'youtube' | 'custom';
export type Align = 'center' | 'bottom';

export interface Design {
  /* background */
  bg: BgKind;
  colour: string;
  colour2: string;
  angle: number; // gradient direction, degrees
  bgBlur: number; // 0–100, for 'blur' and 'image'
  bgDim: number; // 0–100, darkens the photo / image background
  /* subject */
  brightness: number; // −100…100
  contrast: number;
  saturation: number;
  warmth: number;
  flip: boolean;
  /* shadow */
  shadow: ShadowKind;
  shadowColour: string;
  shadowOpacity: number; // 0–100
  shadowBlur: number; // 0–100
  shadowX: number; // −100…100
  shadowY: number;
  /* outline */
  outline: number; // 0–100
  outlineColour: string;
  /* canvas */
  canvas: CanvasId;
  customW: number;
  customH: number;
  padding: number; // 0–40 (% of the short side)
  align: Align;
  scale: number; // 20–200 (%)
  offsetX: number; // −50…50 (% of the canvas)
  offsetY: number;
}

export const DEFAULT_DESIGN: Design = {
  bg: 'none',
  colour: '#ffffff',
  colour2: '#d9ccff',
  angle: 135,
  bgBlur: 40,
  bgDim: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  flip: false,
  shadow: 'none',
  shadowColour: '#000000',
  shadowOpacity: 35,
  shadowBlur: 30,
  shadowX: 10,
  shadowY: 20,
  outline: 0,
  outlineColour: '#ffffff',
  canvas: 'original',
  customW: 1200,
  customH: 1200,
  padding: 8,
  align: 'center',
  scale: 100,
  offsetX: 0,
  offsetY: 0,
};

export const CANVASES: { id: CanvasId; label: string; hint: string; size?: [number, number] }[] = [
  { id: 'original', label: 'Original', hint: 'Same size and framing as your photo' },
  { id: 'fit', label: 'Fit subject', hint: 'Trimmed to the subject, with padding' },
  { id: 'square', label: 'Square', hint: 'Instagram post, 1080 × 1080', size: [1080, 1080] },
  { id: 'portrait', label: 'Portrait', hint: 'Instagram portrait, 1080 × 1350', size: [1080, 1350] },
  { id: 'story', label: 'Story', hint: 'Stories and reels, 1080 × 1920', size: [1080, 1920] },
  { id: 'landscape', label: 'Landscape', hint: 'Presentations and banners, 1920 × 1080', size: [1920, 1080] },
  { id: 'product', label: 'Shop listing', hint: 'Marketplaces like Amazon or Etsy, 2000 × 2000', size: [2000, 2000] },
  { id: 'youtube', label: 'Thumbnail', hint: 'YouTube thumbnail, 1280 × 720', size: [1280, 720] },
  { id: 'custom', label: 'Custom', hint: 'Any size you choose' },
];

/** One-tap looks for the Design panel. Each sets only what it lists. */
export const DESIGN_LOOKS: { id: string; label: string; patch: Partial<Design> }[] = [
  { id: 'clean', label: 'Clean white', patch: { bg: 'colour', colour: '#ffffff', shadow: 'contact', shadowOpacity: 30, shadowBlur: 35, outline: 0 } },
  { id: 'studio', label: 'Studio', patch: { bg: 'gradient', colour: '#f6f4ff', colour2: '#d9ccff', angle: 180, shadow: 'soft', shadowOpacity: 30, shadowBlur: 45, shadowX: 0, shadowY: 18, outline: 0 } },
  { id: 'bokeh', label: 'Blur photo', patch: { bg: 'blur', bgBlur: 45, bgDim: 10, shadow: 'none', outline: 0 } },
  { id: 'pop', label: 'Pop colour', patch: { bg: 'colour', colour: '#d4fbb6', shadow: 'drop', shadowOpacity: 25, shadowBlur: 10, shadowX: 14, shadowY: 14, outline: 0 } },
  { id: 'sunset', label: 'Sunset', patch: { bg: 'gradient', colour: '#ffb199', colour2: '#ff6aa9', angle: 160, shadow: 'soft', shadowOpacity: 25, shadowBlur: 40, shadowX: 0, shadowY: 16, outline: 0 } },
  { id: 'sticker', label: 'Sticker', patch: { bg: 'none', outline: 22, outlineColour: '#ffffff', shadow: 'drop', shadowOpacity: 30, shadowBlur: 12, shadowX: 6, shadowY: 10, canvas: 'fit', padding: 6 } },
  { id: 'dark', label: 'Dark', patch: { bg: 'gradient', colour: '#2b2b2b', colour2: '#0b0b0b', angle: 180, shadow: 'glow', shadowColour: '#ffffff', shadowOpacity: 25, shadowBlur: 40, outline: 0 } },
];

const HEX = /^#[0-9a-f]{6}$/i;

/** Validate stored or incoming settings; anything unknown falls back to the default. */
export const normalizeDesign = (raw: unknown): Design => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_DESIGN;
  const n = (k: keyof Design, lo: number, hi: number) => (Number.isFinite(Number(r[k])) ? clamp(Number(r[k]), lo, hi) : (d[k] as number));
  const c = (k: keyof Design) => (typeof r[k] === 'string' && HEX.test(r[k] as string) ? (r[k] as string) : (d[k] as string));
  const pick = <T extends string>(k: keyof Design, list: readonly T[]) => (list.includes(r[k] as T) ? (r[k] as T) : (d[k] as T));
  return {
    // a background image is not stored between visits, so 'image' comes back as no background
    bg: pick<BgKind>('bg', ['none', 'colour', 'gradient', 'blur']),
    colour: c('colour'),
    colour2: c('colour2'),
    angle: n('angle', 0, 360),
    bgBlur: n('bgBlur', 0, 100),
    bgDim: n('bgDim', 0, 100),
    brightness: n('brightness', -100, 100),
    contrast: n('contrast', -100, 100),
    saturation: n('saturation', -100, 100),
    warmth: n('warmth', -100, 100),
    flip: r.flip === true,
    shadow: pick<ShadowKind>('shadow', ['none', 'drop', 'soft', 'contact', 'glow']),
    shadowColour: c('shadowColour'),
    shadowOpacity: n('shadowOpacity', 0, 100),
    shadowBlur: n('shadowBlur', 0, 100),
    shadowX: n('shadowX', -100, 100),
    shadowY: n('shadowY', -100, 100),
    outline: n('outline', 0, 100),
    outlineColour: c('outlineColour'),
    canvas: pick<CanvasId>('canvas', CANVASES.map((x) => x.id)),
    customW: Math.round(n('customW', 16, 8000)),
    customH: Math.round(n('customH', 16, 8000)),
    padding: n('padding', 0, 40),
    align: r.align === 'bottom' ? 'bottom' : 'center',
    scale: n('scale', 20, 200),
    offsetX: n('offsetX', -50, 50),
    offsetY: n('offsetY', -50, 50),
  };
};

/** True when the design changes anything compared with a plain cut-out. */
export const isDesigned = (d: Design) =>
  d.bg !== 'none' || d.shadow !== 'none' || d.outline > 0 || d.canvas !== 'original' || d.brightness !== 0 || d.contrast !== 0 || d.saturation !== 0 || d.warmth !== 0 || d.flip || d.scale !== 100 || d.offsetX !== 0 || d.offsetY !== 0;

/** True when the finished picture has see-through pixels (so JPG needs a fill). */
export const hasTransparency = (d: Design) => d.bg === 'none';

const rgb = (h: string): [number, number, number] => {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

/** Bounding box of pixels with alpha ≥ min in RGBA data. */
export const alphaBounds = (r: Raster, min = 8) => {
  const { width: w, height: h, data } = r;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3] >= min) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};

export interface Layout {
  /** Canvas size in output pixels (before preview scaling). */
  width: number;
  height: number;
  /** Where the subject's bounding box goes, in canvas pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The subject's bounding box in the cut-out. */
  src: { x: number; y: number; w: number; h: number };
}

/** Canvas size and subject placement for a cut-out of size sw × sh. */
export const layoutDesign = (d: Design, sw: number, sh: number, box: { x: number; y: number; w: number; h: number } | null): Layout => {
  const src = box ?? { x: 0, y: 0, w: sw, h: sh };
  let W: number;
  let H: number;
  let x: number;
  let y: number;
  let w: number;
  let h: number;
  if (d.canvas === 'original') {
    W = sw;
    H = sh;
    ({ x, y, w, h } = src);
  } else if (d.canvas === 'fit') {
    const pad = (d.padding / 100) * Math.max(src.w, src.h);
    W = Math.round(src.w + 2 * pad);
    H = Math.round(src.h + 2 * pad);
    x = pad;
    y = pad;
    w = src.w;
    h = src.h;
  } else {
    const preset = CANVASES.find((c) => c.id === d.canvas)?.size;
    [W, H] = preset ?? [d.customW, d.customH];
    const pad = (d.padding / 100) * Math.min(W, H);
    const s = Math.min((W - 2 * pad) / src.w, (H - 2 * pad) / src.h);
    w = src.w * s;
    h = src.h * s;
    x = (W - w) / 2;
    y = d.align === 'bottom' ? H - pad - h : (H - h) / 2;
  }
  // scale about the centre (or the bottom edge when sitting on the floor), then move
  const k = d.scale / 100;
  if (k !== 1) {
    const cx = x + w / 2;
    const by = d.align === 'bottom' && d.canvas !== 'original' ? y + h : y + h / 2;
    w *= k;
    h *= k;
    x = cx - w / 2;
    y = d.align === 'bottom' && d.canvas !== 'original' ? by - h : by - h / 2;
  }
  x += (d.offsetX / 100) * W;
  y += (d.offsetY / 100) * H;
  return { width: Math.max(1, Math.round(W)), height: Math.max(1, Math.round(H)), x, y, w, h, src };
};

/** Brightness / contrast / saturation / warmth on RGB, in place (alpha untouched). */
export const adjustColours = (r: Raster, d: Pick<Design, 'brightness' | 'contrast' | 'saturation' | 'warmth'>) => {
  if (!d.brightness && !d.contrast && !d.saturation && !d.warmth) return r;
  const b = d.brightness * 1.1;
  const c = 1 + d.contrast / 100;
  const s = 1 + d.saturation / 100;
  const wr = d.warmth * 0.35;
  const px = r.data;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    let R = (px[i] - 128) * c + 128 + b + wr;
    let G = (px[i + 1] - 128) * c + 128 + b + wr * 0.25;
    let B = (px[i + 2] - 128) * c + 128 + b - wr;
    const L = R * 0.299 + G * 0.587 + B * 0.114;
    R = L + (R - L) * s;
    G = L + (G - L) * s;
    B = L + (B - L) * s;
    px[i] = clamp255(R);
    px[i + 1] = clamp255(G);
    px[i + 2] = clamp255(B);
  }
  return r;
};

/** Paint `a` (0–1) of colour (r, g, b) over straight-alpha pixel p. */
const over = (out: Uint8ClampedArray, p: number, r: number, g: number, b: number, a: number) => {
  if (a <= 0) return;
  const da = out[p + 3] / 255;
  const oa = a + da * (1 - a);
  if (oa <= 0) return;
  const k = (da * (1 - a)) / oa;
  const j = a / oa;
  out[p] = r * j + out[p] * k;
  out[p + 1] = g * j + out[p + 1] * k;
  out[p + 2] = b * j + out[p + 2] * k;
  out[p + 3] = oa * 255;
};

/** Cover-fit `src` into W × H (centre crop), returning a new raster. */
const cover = (src: Raster, W: number, H: number): Raster => {
  const k = Math.max(W / src.width, H / src.height);
  const cw = Math.min(src.width, Math.round(W / k));
  const ch = Math.min(src.height, Math.round(H / k));
  const cx = Math.floor((src.width - cw) / 2);
  const cy = Math.floor((src.height - ch) / 2);
  const crop = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) crop.set(src.data.subarray(((cy + y) * src.width + cx) * 4, ((cy + y) * src.width + cx + cw) * 4), y * cw * 4);
  return resizeRaster({ width: cw, height: ch, data: crop }, W, H);
};

const blurRgb = (r: Raster, radius: number) => {
  if (radius < 0.5) return r;
  const { width: w, height: h, data } = r;
  const ch = new Float32Array(w * h);
  const tmp = new Float32Array(w * h);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < w * h; i++) ch[i] = data[i * 4 + c];
    gaussBlur(ch, w, h, radius, tmp);
    for (let i = 0; i < w * h; i++) data[i * 4 + c] = ch[i];
  }
  return r;
};

export interface DesignInput {
  /** The cut-out: straight-alpha RGBA. */
  cut: Raster;
  /** The original photo at the same size, for the blurred-photo background. */
  photo: Raster | null;
  /** The user's background picture, any size. */
  bgImage: Raster | null;
  design: Design;
  /** Output scale (1 = full size). */
  scale?: number;
  /** Or: shrink so the long side is at most this (for the preview). */
  maxSide?: number;
}

/** The finished picture. */
export const renderDesign = ({ cut, photo, bgImage, design: d, scale: given, maxSide }: DesignInput): Raster => {
  const box = d.canvas === 'original' ? null : alphaBounds(cut);
  const L = layoutDesign(d, cut.width, cut.height, box);
  const scale = given ?? (maxSide ? Math.min(1, maxSide / Math.max(L.width, L.height)) : 1);
  const OW = Math.max(1, Math.round(L.width * scale));
  const OH = Math.max(1, Math.round(L.height * scale));
  const out = new Uint8ClampedArray(OW * OH * 4);
  const size = Math.max(OW, OH);

  /* background */
  if (d.bg === 'colour') {
    const [r, g, b] = rgb(d.colour);
    for (let p = 0; p < out.length; p += 4) {
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = 255;
    }
  } else if (d.bg === 'gradient') {
    const a = rgb(d.colour);
    const b = rgb(d.colour2);
    const t = (d.angle * Math.PI) / 180;
    const dx = Math.sin(t);
    const dy = -Math.cos(t);
    // project corners to find the gradient's span
    const span = Math.abs(dx) * OW + Math.abs(dy) * OH || 1;
    const off = (Math.min(0, dx * OW) + Math.min(0, dy * OH)) * -1;
    for (let y = 0; y < OH; y++)
      for (let x = 0; x < OW; x++) {
        const k = clamp((x * dx + y * dy + off) / span, 0, 1);
        const p = (y * OW + x) * 4;
        out[p] = a[0] + (b[0] - a[0]) * k;
        out[p + 1] = a[1] + (b[1] - a[1]) * k;
        out[p + 2] = a[2] + (b[2] - a[2]) * k;
        out[p + 3] = 255;
      }
  } else if ((d.bg === 'blur' && photo) || (d.bg === 'image' && bgImage)) {
    let src = d.bg === 'blur' ? photo! : bgImage!;
    if (d.bg === 'blur' && d.canvas === 'original') src = resizeRaster(src, OW, OH);
    else src = cover(src, OW, OH);
    blurRgb(src, (d.bgBlur / 100) * size * 0.035);
    const dim = 1 - d.bgDim / 100;
    for (let p = 0; p < out.length; p += 4) {
      out[p] = src.data[p] * dim;
      out[p + 1] = src.data[p + 1] * dim;
      out[p + 2] = src.data[p + 2] * dim;
      out[p + 3] = 255;
    }
  }

  /* subject, resized into place */
  const sx = L.x * scale;
  const sy = L.y * scale;
  const sw = Math.max(1, Math.round(L.w * scale));
  const sh = Math.max(1, Math.round(L.h * scale));
  const crop = new Uint8ClampedArray(L.src.w * L.src.h * 4);
  for (let y = 0; y < L.src.h; y++) crop.set(cut.data.subarray(((L.src.y + y) * cut.width + L.src.x) * 4, ((L.src.y + y) * cut.width + L.src.x + L.src.w) * 4), y * L.src.w * 4);
  const subject = adjustColours(resizeRaster({ width: L.src.w, height: L.src.h, data: crop }, sw, sh), d);
  const ox = Math.round(sx);
  const oy = Math.round(sy);
  // the subject's alpha on the canvas (for shadow and outline)
  const needMap = d.shadow !== 'none' || d.outline > 0;
  const A = needMap ? new Float32Array(OW * OH) : null;
  if (A)
    for (let y = 0; y < sh; y++) {
      const ty = oy + y;
      if (ty < 0 || ty >= OH) continue;
      for (let x = 0; x < sw; x++) {
        const tx = ox + x;
        if (tx < 0 || tx >= OW) continue;
        const fx = d.flip ? sw - 1 - x : x;
        A[ty * OW + tx] = subject.data[(y * sw + fx) * 4 + 3] / 255;
      }
    }
  const S = Math.max(sw, sh);

  /* shadow */
  if (A && d.shadow !== 'none' && d.shadowOpacity > 0) {
    const map = new Float32Array(OW * OH);
    const [r, g, b] = rgb(d.shadowColour);
    let radius: number;
    if (d.shadow === 'contact') {
      // a soft ellipse where the subject meets the floor
      const cx = ox + sw / 2 + (d.shadowX / 100) * S * 0.2;
      const cy = oy + sh - sh * 0.01 + (d.shadowY / 100) * S * 0.05;
      const rx = sw * 0.46;
      const ry = Math.max(2, S * 0.035);
      for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(OH, Math.ceil(cy + ry)); y++)
        for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(OW, Math.ceil(cx + rx)); x++) {
          const q = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
          if (q < 1) map[y * OW + x] = 1 - q * 0.5;
        }
      radius = ry * 0.8 + (d.shadowBlur / 100) * S * 0.05;
    } else {
      const reach = d.shadow === 'glow' ? 0 : d.shadow === 'soft' ? 0.12 : 0.18;
      const dx = Math.round((d.shadowX / 100) * S * reach);
      const dy = Math.round((d.shadowY / 100) * S * reach);
      for (let y = 0; y < OH; y++) {
        const syy = y - dy;
        if (syy < 0 || syy >= OH) continue;
        for (let x = 0; x < OW; x++) {
          const sxx = x - dx;
          if (sxx >= 0 && sxx < OW) map[y * OW + x] = A[syy * OW + sxx];
        }
      }
      radius = (d.shadowBlur / 100) * S * (d.shadow === 'soft' ? 0.12 : d.shadow === 'glow' ? 0.1 : 0.06);
    }
    gaussBlur(map, OW, OH, radius);
    const op = d.shadowOpacity / 100 * (d.shadow === 'glow' ? 1.6 : 1);
    for (let i = 0; i < OW * OH; i++) if (map[i] > 0.002) over(out, i * 4, r, g, b, Math.min(1, map[i] * op));
  }

  /* outline: a ring of true distance around the subject */
  if (A && d.outline > 0) {
    const width = (d.outline / 100) * S * 0.06;
    const dist = distanceTo(OW, OH, (i) => A[i] >= 0.5);
    const [r, g, b] = rgb(d.outlineColour);
    for (let i = 0; i < OW * OH; i++) {
      const a = clamp(width + 0.5 - dist[i], 0, 1);
      if (a > 0) over(out, i * 4, r, g, b, a);
    }
  }

  /* subject on top */
  for (let y = 0; y < sh; y++) {
    const ty = oy + y;
    if (ty < 0 || ty >= OH) continue;
    for (let x = 0; x < sw; x++) {
      const tx = ox + x;
      if (tx < 0 || tx >= OW) continue;
      const fx = d.flip ? sw - 1 - x : x;
      const s = (y * sw + fx) * 4;
      over(out, (ty * OW + tx) * 4, subject.data[s], subject.data[s + 1], subject.data[s + 2], subject.data[s + 3] / 255);
    }
  }
  return { width: OW, height: OH, data: out };
};

/** Fill see-through pixels with a colour (for JPG). */
export const flatten = (r: Raster, hex = '#ffffff'): Raster => {
  const [R, G, B] = rgb(hex);
  const px = r.data;
  for (let p = 0; p < px.length; p += 4) {
    const a = px[p + 3] / 255;
    if (a >= 1) continue;
    px[p] = px[p] * a + R * (1 - a);
    px[p + 1] = px[p + 1] * a + G * (1 - a);
    px[p + 2] = px[p + 2] * a + B * (1 - a);
    px[p + 3] = 255;
  }
  return r;
};
