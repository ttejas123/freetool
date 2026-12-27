/* Pixelation and dithering: pixelate, Floyd–Steinberg, Atkinson, Bayer, retro palettes, LEGO, cross-stitch. */
import { C, R, S, T, filter } from '../define';
import type { FilterDef, Img } from '../types';
import { ATKINSON, FLOYD, bayer, bool, clamp, diffuse, hash2, hexRgb, lum, makeImg, nearest, num, perPixel, px, quant, str } from '../util';

const PALS: Record<string, [number, number, number][]> = {
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'].map(hexRgb),
  pico8: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'].map(hexRgb),
  nes: ['#000000', '#fcfcfc', '#bcbcbc', '#7c7c7c', '#a80020', '#f83800', '#fca044', '#f8b800', '#00a800', '#58d854', '#0058f8', '#3cbcfc', '#6844fc', '#d800cc', '#f878f8', '#503000'].map(hexRgb),
  c64: ['#000000', '#ffffff', '#883932', '#67b6bd', '#8b3f96', '#55a049', '#40318d', '#bfce72', '#8b5429', '#574200', '#b86962', '#505050', '#787878', '#94e089', '#7869c4', '#9f9f9f'].map(hexRgb),
  cga: ['#000000', '#55ffff', '#ff55ff', '#ffffff'].map(hexRgb),
  mac: ['#000000', '#ffffff'].map(hexRgb),
};

/** Averages blocks of `cell` px into a small image (for working at "pixel" size). */
const downsample = (img: Img, cell: number) => {
  const { width: w, height: h, data: d } = img;
  const sw = Math.max(1, Math.ceil(w / cell));
  const sh = Math.max(1, Math.ceil(h / cell));
  const out = makeImg(sw, sh);
  const o = out.data;
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let yy = y * cell; yy < Math.min(h, (y + 1) * cell); yy++)
        for (let xx = x * cell; xx < Math.min(w, (x + 1) * cell); xx++) {
          const i = (yy * w + xx) * 4;
          r += d[i];
          g += d[i + 1];
          b += d[i + 2];
          a += d[i + 3];
          n++;
        }
      const i = (y * sw + x) * 4;
      o[i] = r / n;
      o[i + 1] = g / n;
      o[i + 2] = b / n;
      o[i + 3] = a / n;
    }
  return out;
};

/** Scales a small image back up with hard pixel edges. */
const upsample = (small: Img, w: number, h: number, cell: number) => {
  const out = makeImg(w, h);
  const o = out.data;
  const s = small.data;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const j = (Math.floor(y / cell) * small.width + Math.floor(x / cell)) * 4;
      o[i] = s[j];
      o[i + 1] = s[j + 1];
      o[i + 2] = s[j + 2];
      o[i + 3] = s[j + 3];
    }
  return out;
};

const levelsPalette = (levels: number, mono: boolean): [number, number, number][] => {
  const steps = Array.from({ length: levels }, (_, i) => (i * 255) / (levels - 1));
  if (mono) return steps.map((v) => [v, v, v]);
  const pal: [number, number, number][] = [];
  for (const r of steps) for (const g of steps) for (const b of steps) pal.push([r, g, b]);
  return pal;
};

export const PIXEL: FilterDef[] = [
  filter(
    'pixel',
    'pixelate',
    'Pixelate',
    'Big square pixels, like a zoomed-in video game.',
    [R('size', 'Pixel size', 2, 80, 12, 1, 'px'), T('grid', 'Show grid', false)],
    (img, p, ctx) => {
      const cell = Math.max(2, Math.round(px(num(p, 'size'), ctx.unit)));
      const out = upsample(downsample(img, cell), img.width, img.height, cell);
      if (bool(p, 'grid')) {
        const o = out.data;
        for (let y = 0, i = 0; y < img.height; y++) for (let x = 0; x < img.width; x++, i += 4) if (x % cell === 0 || y % cell === 0) { o[i] *= 0.8; o[i + 1] *= 0.8; o[i + 2] *= 0.8; }
      }
      return out;
    },
  ),
  filter(
    'pixel',
    'floyd-dither',
    'Error diffusion dither',
    'Floyd–Steinberg dithering: few colours, with fine grain that fakes the missing shades.',
    [R('levels', 'Shades per colour', 2, 6, 2, 1), T('mono', 'Black and white', false), R('size', 'Dot size', 1, 8, 1, 1, 'px')],
    (img, p, ctx) => {
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      if (bool(p, 'mono')) for (let i = 0; i < small.data.length; i += 4) small.data[i] = small.data[i + 1] = small.data[i + 2] = lum(small.data[i], small.data[i + 1], small.data[i + 2]);
      diffuse(small, levelsPalette(num(p, 'levels'), bool(p, 'mono')), FLOYD);
      return upsample(small, img.width, img.height, cell);
    },
  ),
  filter(
    'pixel',
    'atkinson',
    'Classic Mac dither',
    'Crisp 1-bit dithering from early Macintosh computers: bright, high contrast.',
    [R('size', 'Dot size', 1, 8, 1, 1, 'px'), R('contrast', 'Contrast', -50, 100, 10, 1, '%'), C('dark', 'Dark', '#000000'), C('light', 'Light', '#ffffff')],
    (img, p, ctx) => {
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      const ct = 1 + num(p, 'contrast') / 100;
      const sd = small.data;
      for (let i = 0; i < sd.length; i += 4) sd[i] = sd[i + 1] = sd[i + 2] = (lum(sd[i], sd[i + 1], sd[i + 2]) - 128) * ct + 128;
      diffuse(small, PALS.mac, ATKINSON);
      const a = hexRgb(str(p, 'dark'));
      const b = hexRgb(str(p, 'light'));
      for (let i = 0; i < sd.length; i += 4) {
        const c = sd[i] > 127 ? b : a;
        sd[i] = c[0];
        sd[i + 1] = c[1];
        sd[i + 2] = c[2];
      }
      return upsample(small, img.width, img.height, cell);
    },
  ),
  filter(
    'pixel',
    'bayer-dither',
    'Ordered dither',
    'Bayer pattern dithering: a regular crosshatch texture, like old graphics cards.',
    [S('matrix', 'Pattern size', [['2', '2×2'], ['4', '4×4'], ['8', '8×8']], '4'), R('levels', 'Shades per colour', 2, 6, 2, 1), R('size', 'Dot size', 1, 8, 1, 1, 'px'), T('mono', 'Black and white', false)],
    (img, p, ctx) => {
      const n = parseInt(str(p, 'matrix', '4'), 10);
      const m = bayer(n);
      const lv = num(p, 'levels');
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      const mono = bool(p, 'mono');
      const step = 255 / (lv - 1);
      const small = downsample(img, cell);
      const sd = small.data;
      for (let y = 0, i = 0; y < small.height; y++)
        for (let x = 0; x < small.width; x++, i += 4) {
          const t = (m[(y % n) * n + (x % n)] - 0.5) * step;
          if (mono) {
            const v = quant(clamp(lum(sd[i], sd[i + 1], sd[i + 2]) + t, 0, 255), lv);
            sd[i] = sd[i + 1] = sd[i + 2] = v;
          } else for (let k = 0; k < 3; k++) sd[i + k] = quant(clamp(sd[i + k] + t, 0, 255), lv);
        }
      return upsample(small, img.width, img.height, cell);
    },
  ),
  filter(
    'pixel',
    'handheld',
    'Handheld console',
    'Four shades of green on chunky pixels, like a 1989 handheld game screen.',
    [R('size', 'Pixel size', 1, 16, 4, 1, 'px'), T('dither', 'Dither', true), R('contrast', 'Contrast', -50, 100, 20, 1, '%')],
    (img, p, ctx) => {
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      const sd = small.data;
      const ct = 1 + num(p, 'contrast') / 100;
      for (let i = 0; i < sd.length; i += 4) {
        const v = (lum(sd[i], sd[i + 1], sd[i + 2]) - 128) * ct + 128;
        // map grey onto the green ramp brightness before matching
        sd[i] = v * 0.62;
        sd[i + 1] = v * 0.74;
        sd[i + 2] = v * 0.06 + 15;
      }
      if (bool(p, 'dither')) diffuse(small, PALS.gameboy, FLOYD, 0.8);
      else perPixel(small, (r, g, b, _x, _y, o) => {
        const c = nearest(PALS.gameboy, r, g, b);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
      return upsample(small, img.width, img.height, cell);
    },
  ),
  filter(
    'pixel',
    'hex-pixelate',
    'Hexagon pixels',
    'Like pixelate, but with honeycomb cells.',
    [R('size', 'Cell size', 4, 80, 16, 1, 'px'), R('gap', 'Gap', 0, 30, 6, 1, '%'), C('gapColor', 'Gap colour', '#111111')],
    (img, p, ctx) => {
      const s = px(num(p, 'size'), ctx.unit, 3) / 2;
      const gap = num(p, 'gap') / 100;
      const gc = hexRgb(str(p, 'gapColor'));
      const src = img;
      const out = makeImg(img.width, img.height);
      const o = out.data;
      const sq3 = Math.sqrt(3);
      for (let y = 0, i = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++, i += 4) {
          // axial hex coordinates (pointy top), rounded to the nearest hex
          const q = ((sq3 / 3) * x - y / 3) / s;
          const r = ((2 / 3) * y) / s;
          let rx = Math.round(q);
          let rz = Math.round(r);
          const ry0 = Math.round(-q - r);
          const dx = Math.abs(rx - q);
          const dz = Math.abs(rz - r);
          const dy = Math.abs(ry0 - (-q - r));
          if (dx > dy && dx > dz) rx = -ry0 - rz;
          else if (dz >= dy) rz = -rx - ry0;
          const cx = s * sq3 * (rx + rz / 2);
          const cy = s * 1.5 * rz;
          const j = (clamp(Math.round(cy), 0, img.height - 1) * img.width + clamp(Math.round(cx), 0, img.width - 1)) * 4;
          const dist = Math.hypot(x - cx, y - cy) / s;
          const inGap = gap > 0 && dist > 0.87 * (1 - gap);
          o[i] = inGap ? gc[0] : src.data[j];
          o[i + 1] = inGap ? gc[1] : src.data[j + 1];
          o[i + 2] = inGap ? gc[2] : src.data[j + 2];
          o[i + 3] = src.data[i + 3];
        }
      return out;
    },
  ),
  filter(
    'pixel',
    'retro-palette',
    'Retro computer',
    'Pixel art in the exact colours of a classic home computer or console.',
    [S('palette', 'Computer', [['nes', '8-bit console'], ['c64', 'C64'], ['pico8', 'PICO-8'], ['cga', 'CGA']], 'pico8'), R('size', 'Pixel size', 1, 16, 4, 1, 'px'), T('dither', 'Dither', true)],
    (img, p, ctx) => {
      const pal = PALS[str(p, 'palette', 'pico8')] ?? PALS.pico8;
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      if (bool(p, 'dither')) diffuse(small, pal, FLOYD, 0.75);
      else perPixel(small, (r, g, b, _x, _y, o) => {
        const c = nearest(pal, r, g, b);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
      return upsample(small, img.width, img.height, cell);
    },
  ),
  filter(
    'pixel',
    'noise-dither',
    '1-bit noise',
    'Black and white made from random noise, gritty and photocopied.',
    [R('threshold', 'Brightness', 0, 100, 50, 1, '%'), R('noise', 'Noise', 0, 100, 70, 1, '%'), R('size', 'Grain size', 1, 6, 1, 1, 'px')],
    (img, p, ctx) => {
      const th = num(p, 'threshold') / 100;
      const nz = num(p, 'noise') / 100;
      const cell = Math.max(1, Math.round(px(num(p, 'size'), ctx.unit)));
      return perPixel(img, (r, g, b, x, y, o) => {
        const l = lum(r, g, b) / 255;
        const n = (hash2(Math.floor(x / cell), Math.floor(y / cell), ctx.seed) - 0.5) * nz;
        o[0] = o[1] = o[2] = l + n > 1 - th ? 255 : 0;
      });
    },
  ),
  filter(
    'pixel',
    'lego',
    'Toy bricks',
    'Rebuilds the photo from little plastic bricks with round studs.',
    [R('size', 'Brick size', 6, 60, 18, 1, 'px'), R('colors', 'Colour steps', 3, 10, 6, 1)],
    (img, p, ctx) => {
      const cell = Math.max(4, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      const lv = num(p, 'colors');
      const sd = small.data;
      for (let i = 0; i < sd.length; i += 4) for (let k = 0; k < 3; k++) sd[i + k] = quant(sd[i + k], lv);
      const out = upsample(small, img.width, img.height, cell);
      const o = out.data;
      for (let y = 0, i = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++, i += 4) {
          const fx = (x % cell) / cell - 0.5;
          const fy = (y % cell) / cell - 0.5;
          const d = Math.hypot(fx, fy);
          let k = 1;
          // stud: lit top-left rim, shaded bottom-right rim
          if (d < 0.32 && d > 0.24) k = fx + fy < 0 ? 1.25 : 0.7;
          // brick edges
          if (Math.abs(fx) > 0.46 || Math.abs(fy) > 0.46) k = fx > 0.46 || fy > 0.46 ? 0.6 : 1.15;
          o[i] *= k;
          o[i + 1] *= k;
          o[i + 2] *= k;
        }
      return out;
    },
  ),
  filter(
    'pixel',
    'cross-stitch',
    'Cross-stitch',
    'Embroidered X stitches on fabric, one per pixel.',
    [R('size', 'Stitch size', 4, 30, 10, 1, 'px'), R('colors', 'Thread colours', 3, 12, 6, 1), C('fabric', 'Fabric', '#f4efe4')],
    (img, p, ctx) => {
      const cell = Math.max(3, Math.round(px(num(p, 'size'), ctx.unit)));
      const small = downsample(img, cell);
      const lv = num(p, 'colors');
      const sd = small.data;
      for (let i = 0; i < sd.length; i += 4) for (let k = 0; k < 3; k++) sd[i + k] = quant(sd[i + k], lv);
      const fab = hexRgb(str(p, 'fabric'));
      const out = makeImg(img.width, img.height);
      const o = out.data;
      for (let y = 0, i = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++, i += 4) {
          const fx = (x % cell) / cell;
          const fy = (y % cell) / cell;
          const j = (Math.floor(y / cell) * small.width + Math.floor(x / cell)) * 4;
          const d1 = Math.abs(fx - fy);
          const d2 = Math.abs(fx + fy - 1);
          const thread = Math.min(d1, d2) < 0.16 && fx > 0.08 && fx < 0.92;
          const shade = thread ? (d1 < d2 ? 1.05 : 0.92) : 1;
          const weave = (x + y) % 2 ? 0.97 : 1;
          for (let k = 0; k < 3; k++) o[i + k] = thread ? sd[j + k] * shade : fab[k] * weave;
          o[i + 3] = img.data[i + 3];
        }
      return out;
    },
  ),
];
