/*
 * Test images drawn in code (no binary fixtures): logos, icons, line art, signatures,
 * transparent artwork, pixel art, a noisy "photo" and an illustration.
 */
import type { Raster } from '../core/types';

export type RGBA = [number, number, number, number];

export const canvas = (w: number, h: number, fill: RGBA = [255, 255, 255, 255]): Raster => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  return { width: w, height: h, data };
};

export const put = (r: Raster, x: number, y: number, c: RGBA) => {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  r.data.set(c, (y * r.width + x) * 4);
};

export const get = (r: Raster, x: number, y: number): RGBA => {
  const i = (y * r.width + x) * 4;
  return [r.data[i], r.data[i + 1], r.data[i + 2], r.data[i + 3]];
};

export const rect = (r: Raster, x0: number, y0: number, w: number, h: number, c: RGBA) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(r, x, y, c);
};

export const disc = (r: Raster, cx: number, cy: number, rad: number, c: RGBA) => {
  for (let y = Math.floor(cy - rad); y <= cy + rad; y++) for (let x = Math.floor(cx - rad); x <= cx + rad; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) put(r, x, y, c);
};

export const ring = (r: Raster, cx: number, cy: number, outer: number, inner: number, c: RGBA) => {
  for (let y = Math.floor(cy - outer); y <= cy + outer; y++) {
    for (let x = Math.floor(cx - outer); x <= cx + outer; x++) {
      const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
      if (d <= outer * outer && d >= inner * inner) put(r, x, y, c);
    }
  }
};

/** Thick line from a to b. */
export const line = (r: Raster, ax: number, ay: number, bx: number, by: number, width: number, c: RGBA) => {
  const len = Math.hypot(bx - ax, by - ay);
  const steps = Math.ceil(len * 2);
  for (let s = 0; s <= steps; s++) disc(r, ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps, width / 2, c);
};

export const BLACK: RGBA = [0, 0, 0, 255];
export const WHITE: RGBA = [255, 255, 255, 255];
export const RED: RGBA = [220, 30, 40, 255];
export const BLUE: RGBA = [30, 80, 220, 255];
export const YELLOW: RGBA = [250, 210, 40, 255];
export const CLEAR: RGBA = [0, 0, 0, 0];

export const logo = () => {
  const r = canvas(200, 160);
  disc(r, 70, 80, 50, RED);
  rect(r, 110, 40, 70, 80, BLUE);
  ring(r, 145, 80, 25, 12, YELLOW);
  return r;
};

export const transparentIcon = () => {
  const r = canvas(64, 64, CLEAR);
  disc(r, 32, 32, 20, RED);
  disc(r, 32, 32, 8, CLEAR);
  return r;
};

export const signature = () => {
  const r = canvas(240, 100, [244, 240, 232, 255]);
  // a looping pen line, about 3 px wide
  let px = 20;
  let py = 60;
  for (let t = 0; t <= 200; t++) {
    const x = 20 + t;
    const y = 60 - Math.sin(t / 12) * 22 - Math.cos(t / 5) * 6;
    line(r, px, py, x, y, 3, [25, 30, 60, 255]);
    px = x;
    py = y;
  }
  return r;
};

export const pixelArt = () => {
  const r = canvas(16, 16, CLEAR);
  const rows = ['....XXXX....', '..XXOOOOXX..', '.XOOOOOOOOX.', 'XOOXOOOOXOOX', 'XOOOOOOOOOOX', 'XOOXXXXXXOOX', '.XOOOOOOOOX.', '..XXXXXXXX..'];
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && put(r, x + 2, y + 4, ch === 'X' ? BLACK : YELLOW)));
  return r;
};

/** Seeded noise over a gradient: stands in for a photograph. */
export const photo = (w = 160, h = 120) => {
  const r = canvas(w, h);
  let s = 12345;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = (rand() - 0.5) * 50;
      put(r, x, y, [(x / w) * 255 + n, (y / h) * 200 + n, 120 + Math.sin(x / 9) * 60 + n, 255]);
    }
  }
  disc(r, 100, 50, 25, [250, 220, 120, 255]);
  return r;
};

export const lineArt = () => {
  const r = canvas(160, 120);
  line(r, 20, 20, 140, 20, 4, BLACK);
  line(r, 140, 20, 140, 100, 4, BLACK);
  line(r, 20, 100, 140, 100, 4, BLACK);
  line(r, 20, 20, 20, 100, 4, BLACK);
  line(r, 20, 20, 140, 100, 4, BLACK);
  return r;
};
