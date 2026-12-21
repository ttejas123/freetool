/* Synthetic test images with a known correct mask (ground truth). */
import type { Alpha, Raster } from '../core/types';

export interface Scene {
  image: Raster;
  truth: Alpha;
}

/**
 * A subject (a shaded disc with a square hole) on a background colour. Edges are anti-aliased,
 * and the background gets a soft shadow and noise so it isn't perfectly flat.
 */
export const scene = (w = 160, h = 120, bg: [number, number, number] = [20, 190, 60], fg: [number, number, number] = [200, 80, 60], noise = 6, withShadow = true): Scene => {
  const data = new Uint8ClampedArray(w * h * 4);
  const truth = new Uint8Array(w * h);
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) * 0.32;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // 4×4 supersampled coverage of the disc minus the hole
      let cov = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const px = x + (sx + 0.5) / 4;
          const py = y + (sy + 0.5) / 4;
          const inDisc = (px - cx) ** 2 + (py - cy) ** 2 < R * R;
          const inHole = Math.abs(px - cx) < R * 0.25 && Math.abs(py - cy) < R * 0.25;
          if (inDisc && !inHole) cov++;
        }
      const a = cov / 16;
      truth[i] = Math.round(a * 255);
      const shade = 1 - 0.25 * ((x - cx) / R);
      const shadow = !withShadow ? 1 : 1 - 0.3 * Math.exp(-((x - cx) ** 2 + (y - (cy + R)) ** 2) / (R * R * 0.4));
      for (let c = 0; c < 3; c++) {
        const f = fg[c] * shade;
        const b = bg[c] * shadow + rnd() * noise;
        data[i * 4 + c] = f * a + b * (1 - a);
      }
      data[i * 4 + 3] = 255;
    }
  }
  return { image: { width: w, height: h, data }, truth: { width: w, height: h, data: truth } };
};

/** Intersection over union of two masks at alpha ≥ 128. */
export const iou = (a: Uint8Array, b: Uint8Array) => {
  let inter = 0;
  let uni = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] >= 128;
    const y = b[i] >= 128;
    if (x && y) inter++;
    if (x || y) uni++;
  }
  return uni ? inter / uni : 1;
};

/** Mean absolute difference, 0–255. */
export const mad = (a: Uint8Array, b: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
};

/** A blurry, slightly offset version of a mask: what a low-resolution AI result looks like. */
export const blurryMask = (truth: Alpha, radius: number): Alpha => {
  const { width: w, height: h } = truth;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          s += truth.data[yy * w + xx];
          n++;
        }
      out[y * w + x] = Math.round(s / n);
    }
  return { width: w, height: h, data: out };
};

export const pngHeader = (w: number, h: number) => {
  const b = new Uint8Array(32);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
};

/** Minimal AVIF header: ftyp box with brand avif, then an ispe box. */
export const avifHeader = (w: number, h: number) => {
  const b = new Uint8Array(64);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 24);
  b.set([0x66, 0x74, 0x79, 0x70], 4); // ftyp
  b.set([0x61, 0x76, 0x69, 0x66], 8); // avif
  b.set([0x6d, 0x69, 0x66, 0x31], 16); // mif1
  b.set([0x6d, 0x69, 0x61, 0x66], 20); // miaf
  dv.setUint32(30, 20);
  b.set([0x69, 0x73, 0x70, 0x65], 34); // ispe
  dv.setUint32(42, w);
  dv.setUint32(46, h);
  return b;
};

/** JPEG with an EXIF APP1 block holding an orientation tag. */
export const jpegWithOrientation = (o: number, littleEndian = false) => {
  const b: number[] = [0xff, 0xd8, 0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0];
  const tiff: number[] = littleEndian ? [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0] : [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8];
  const u16 = (v: number) => (littleEndian ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v: number) => (littleEndian ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const ifd = [...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(o), 0, 0, ...u32(0)];
  const app = [...tiff, ...ifd];
  const len = app.length + 8;
  b[4] = len >> 8;
  b[5] = len & 255;
  return new Uint8Array([...b, ...app, 0xff, 0xda, 0, 2]);
};
