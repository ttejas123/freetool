/* Colour manipulation: grey, invert, duotone, tritone, posterise, colour splash, threshold, thermal… */
import { AMOUNT, C, R, S, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurPlane, bool, clamp, cloneImg, grayOf, hexRgb, hslRgb, lum, mixInto, num, perPixel, px, quant, ramp, rgbHsl, smooth, sobel, str } from '../util';

const PALETTES: Record<string, [number, number, number][]> = {
  iron: [
    [0, 0, 10],
    [60, 0, 110],
    [180, 20, 90],
    [240, 110, 0],
    [255, 220, 40],
    [255, 255, 230],
  ],
  rainbow: [
    [40, 0, 120],
    [0, 80, 255],
    [0, 220, 160],
    [180, 240, 0],
    [255, 140, 0],
    [230, 0, 30],
  ],
  viridis: [
    [68, 1, 84],
    [59, 82, 139],
    [33, 145, 140],
    [94, 201, 98],
    [253, 231, 37],
  ],
  night: [
    [0, 10, 0],
    [10, 80, 20],
    [60, 200, 60],
    [210, 255, 200],
  ],
};

export const COLOR: FilterDef[] = [
  filter(
    'color',
    'grayscale',
    'Greyscale',
    'Removes colour. Choose how the grey is worked out.',
    [S('method', 'Method', [['luminance', 'Natural'], ['average', 'Average'], ['lightness', 'Lightness'], ['max', 'Brightest channel'], ['min', 'Darkest channel']], 'luminance'), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const m = str(p, 'method');
      perPixel(img, (r, g, b, _x, _y, o) => {
        const v = m === 'average' ? (r + g + b) / 3 : m === 'lightness' ? (Math.max(r, g, b) + Math.min(r, g, b)) / 2 : m === 'max' ? Math.max(r, g, b) : m === 'min' ? Math.min(r, g, b) : lum(r, g, b);
        o[0] = o[1] = o[2] = v;
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
    (p) => `grayscale(${num(p, 'amount')}%)`,
  ),
  filter(
    'color',
    'invert',
    'Invert',
    'Photo negative. Flip all colours or just some channels.',
    [T('red', 'Red', true), T('green', 'Green', true), T('blue', 'Blue', true), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const [ir, ig, ib] = [bool(p, 'red'), bool(p, 'green'), bool(p, 'blue')];
      perPixel(img, (r, g, b, _x, _y, o) => {
        o[0] = ir ? 255 - r : r;
        o[1] = ig ? 255 - g : g;
        o[2] = ib ? 255 - b : b;
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
    (p) => (bool(p, 'red') && bool(p, 'green') && bool(p, 'blue') ? `invert(${num(p, 'amount')}%)` : ''),
  ),
  filter(
    'color',
    'duotone',
    'Duotone',
    'Two colours: one for the darks, one for the lights. Great for posters.',
    [C('dark', 'Darks', '#2a1a6e'), C('light', 'Lights', '#d4fbb6'), R('contrast', 'Contrast', -50, 100, 10, 1, '%'), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const a = hexRgb(str(p, 'dark'));
      const b = hexRgb(str(p, 'light'));
      const ct = 1 + num(p, 'contrast') / 100;
      perPixel(img, (r, g, bb, _x, _y, o) => {
        const t = clamp(((lum(r, g, bb) - 128) * ct + 128) / 255, 0, 1);
        o[0] = a[0] + (b[0] - a[0]) * t;
        o[1] = a[1] + (b[1] - a[1]) * t;
        o[2] = a[2] + (b[2] - a[2]) * t;
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'color',
    'tritone',
    'Tritone',
    'Three colours for shadows, middle tones and highlights.',
    [C('dark', 'Shadows', '#1b1340'), C('mid', 'Middle', '#d6336c'), C('light', 'Highlights', '#ffe8a3'), R('midpoint', 'Middle point', 20, 80, 50, 1, '%'), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const s = hexRgb(str(p, 'dark'));
      const m = hexRgb(str(p, 'mid'));
      const h = hexRgb(str(p, 'light'));
      const mp = num(p, 'midpoint') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const t = lum(r, g, b) / 255;
        const [a, c, f] = t < mp ? [s, m, t / mp] : [m, h, (t - mp) / (1 - mp)];
        o[0] = a[0] + (c[0] - a[0]) * f;
        o[1] = a[1] + (c[1] - a[1]) * f;
        o[2] = a[2] + (c[2] - a[2]) * f;
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'color',
    'posterize',
    'Posterise',
    'Fewer colour steps for a flat, screen-printed poster look.',
    [R('levels', 'Steps per colour', 2, 12, 4, 1), T('smooth', 'Smooth first', true)],
    (img, p, ctx) => {
      const lv = num(p, 'levels');
      if (bool(p, 'smooth')) {
        const { width: w, height: h, data: d } = img;
        for (let c = 0; c < 3; c++) {
          const pl = new Float32Array(w * h);
          for (let i = 0, j = 0; j < pl.length; i += 4, j++) pl[j] = d[i + c];
          const bl = blurPlane(pl, w, h, px(1.5, ctx.unit));
          for (let i = 0, j = 0; j < pl.length; i += 4, j++) d[i + c] = bl[j];
        }
      }
      return perPixel(img, (r, g, b, _x, _y, o) => {
        o[0] = quant(r, lv);
        o[1] = quant(g, lv);
        o[2] = quant(b, lv);
      });
    },
  ),
  filter(
    'color',
    'color-splash',
    'Colour splash',
    'Everything goes black and white except the colour you pick, like a red dress in a grey street.',
    [R('hue', 'Keep colour', 0, 360, 0, 1, '°'), R('range', 'Range', 5, 90, 25, 1, '°'), R('soft', 'Softness', 0, 100, 40, 1, '%'), R('minSat', 'Ignore greys below', 0, 60, 15, 1, '%')],
    (img, p) => {
      const hue = num(p, 'hue') / 360;
      const rg = num(p, 'range') / 360;
      const sf = Math.max(0.001, (num(p, 'soft') / 100) * rg);
      const ms = num(p, 'minSat') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const [h, s] = rgbHsl(r, g, b);
        let dh = Math.abs(h - hue);
        dh = Math.min(dh, 1 - dh);
        const keep = smooth(rg + sf, rg, dh) * smooth(ms, ms + 0.1, s);
        const l = lum(r, g, b);
        o[0] = l + (r - l) * keep;
        o[1] = l + (g - l) * keep;
        o[2] = l + (b - l) * keep;
      });
    },
  ),
  filter(
    'color',
    'threshold',
    'Threshold',
    'Two flat colours split at a brightness level: bold, graphic, stencil-like.',
    [R('level', 'Level', 0, 255, 128, 1), R('soft', 'Edge softness', 0, 60, 0, 1), C('dark', 'Dark colour', '#111111'), C('light', 'Light colour', '#ffffff')],
    (img, p) => {
      const lv = num(p, 'level');
      const sf = num(p, 'soft');
      const a = hexRgb(str(p, 'dark'));
      const b = hexRgb(str(p, 'light'));
      return perPixel(img, (r, g, bb, _x, _y, o) => {
        const l = lum(r, g, bb);
        const t = sf ? smooth(lv - sf, lv + sf, l) : l >= lv ? 1 : 0;
        o[0] = a[0] + (b[0] - a[0]) * t;
        o[1] = a[1] + (b[1] - a[1]) * t;
        o[2] = a[2] + (b[2] - a[2]) * t;
      });
    },
  ),
  filter(
    'color',
    'solarize',
    'Solarise',
    'Darkroom effect where the brightest tones flip, giving silvery, surreal edges.',
    [R('threshold', 'Flip above', 0, 255, 128, 1), T('mono', 'Black and white', false)],
    (img, p) => {
      const th = num(p, 'threshold');
      const mono = bool(p, 'mono');
      return perPixel(img, (r, g, b, _x, _y, o) => {
        if (mono) {
          const l = lum(r, g, b);
          o[0] = o[1] = o[2] = l > th ? 255 - l : l;
          return;
        }
        o[0] = r > th ? 255 - r : r;
        o[1] = g > th ? 255 - g : g;
        o[2] = b > th ? 255 - b : b;
      });
    },
  ),
  filter(
    'color',
    'false-color',
    'Thermal camera',
    'Maps brightness to heat-camera colours.',
    [S('palette', 'Palette', [['iron', 'Iron'], ['rainbow', 'Rainbow'], ['viridis', 'Scientific'], ['night', 'Night vision']], 'iron'), R('contrast', 'Contrast', -50, 100, 20, 1, '%'), T('reverse', 'Reverse', false)],
    (img, p) => {
      const pal = PALETTES[str(p, 'palette', 'iron')] ?? PALETTES.iron;
      const ct = 1 + num(p, 'contrast') / 100;
      const rev = bool(p, 'reverse');
      return perPixel(img, (r, g, b, _x, _y, o) => {
        let t = clamp(((lum(r, g, b) - 128) * ct + 128) / 255, 0, 1);
        if (rev) t = 1 - t;
        const c = ramp(pal, t);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
    },
  ),
  filter(
    'color',
    'neon-edges',
    'Neon glow',
    'Glowing neon outlines on a dark background.',
    [R('glow', 'Glow', 0, 100, 60, 1, '%'), R('thickness', 'Line thickness', 1, 8, 2, 0.5, 'px'), S('color', 'Colour', [['rainbow', 'Photo colours'], ['pink', 'Pink'], ['cyan', 'Cyan'], ['green', 'Green']], 'rainbow'), R('dark', 'Background', 0, 100, 90, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const g = blurPlane(grayOf(img), w, h, px(1, ctx.unit, 0.5));
      const raw = sobel(g, w, h).mag;
      // thicker lines: spread the edges, then lift them back to full strength
      const th = num(p, 'thickness');
      const mag = blurPlane(raw, w, h, px(th * 0.5, ctx.unit, 0.3));
      for (let i = 0; i < mag.length; i++) mag[i] = Math.max(raw[i], mag[i] * (1 + th * 0.5));
      const glow = blurPlane(mag, w, h, px(6, ctx.unit));
      const gk = num(p, 'glow') / 100;
      const bg = 1 - num(p, 'dark') / 100;
      const mode = str(p, 'color');
      const fixed: Record<string, number[]> = { pink: [255, 60, 200], cyan: [40, 230, 255], green: [80, 255, 120] };
      for (let i = 0, j = 0; j < mag.length; i += 4, j++) {
        const e = clamp(mag[j] / 120, 0, 1) + clamp(glow[j] / 80, 0, 1) * gk;
        let c: number[];
        if (mode === 'rainbow') {
          const [hh, s] = rgbHsl(d[i], d[i + 1], d[i + 2]);
          c = hslRgb(hh, Math.max(0.7, s), 0.6);
        } else c = fixed[mode] ?? fixed.pink;
        for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * bg * 0.6 + c[k] * Math.min(1.3, e);
      }
      return img;
    },
  ),
  filter(
    'color',
    'pastel',
    'Pastel',
    'Soft, chalky, light colours.',
    [R('light', 'Lightness', 0, 100, 50, 1, '%'), R('soft', 'Softer colour', 0, 100, 50, 1, '%'), C('tint', 'Tint', '#ffd6e8'), R('tintAmount', 'Tint amount', 0, 100, 25, 1, '%')],
    (img, p) => {
      const lt = num(p, 'light') / 100;
      const sf = num(p, 'soft') / 100;
      const t = hexRgb(str(p, 'tint'));
      const tk = num(p, 'tintAmount') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const [h, s, l] = rgbHsl(r, g, b);
        const c = hslRgb(h, s * (1 - sf * 0.55), l + (1 - l) * lt * 0.55);
        o[0] = c[0] + (t[0] - c[0]) * tk * 0.5;
        o[1] = c[1] + (t[1] - c[1]) * tk * 0.5;
        o[2] = c[2] + (t[2] - c[2]) * tk * 0.5;
      });
    },
  ),
  filter(
    'color',
    'infrared',
    'Infrared',
    'Infrared film look: leaves and grass turn white, skies go dark.',
    [R('foliage', 'Bright leaves', 0, 100, 80, 1, '%'), T('color', 'False colour', false), R('glow', 'Glow', 0, 100, 30, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const fk = num(p, 'foliage') / 100;
      const col = bool(p, 'color');
      const g = new Float32Array(w * h);
      for (let i = 0, j = 0; j < g.length; i += 4, j++) {
        const r = d[i];
        const gg = d[i + 1];
        const b = d[i + 2];
        // green things reflect infrared strongly, blue sky reflects little
        const ir = clamp(r * 0.3 + gg * (0.7 + 1.2 * fk) - b * (0.6 + 0.6 * fk), 0, 255);
        g[j] = ir;
        if (col) {
          d[i] = ir;
          d[i + 1] = r * 0.9;
          d[i + 2] = gg * 0.6 + b * 0.2;
        } else d[i] = d[i + 1] = d[i + 2] = ir;
      }
      const gl = blurPlane(g, w, h, px(10, ctx.unit));
      const gk = num(p, 'glow') / 100;
      for (let i = 0, j = 0; j < g.length; i += 4, j++) for (let k = 0; k < 3; k++) d[i + k] = 255 - ((255 - d[i + k]) * (255 - gl[j] * gk * 0.6)) / 255;
      return img;
    },
  ),
  filter(
    'color',
    'reduce-colors',
    'Limited palette',
    'Repaints the photo with only a handful of its own main colours.',
    [R('colors', 'Colours', 2, 32, 6, 1), T('smooth', 'Smooth areas', true)],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      if (bool(p, 'smooth')) {
        for (let c = 0; c < 3; c++) {
          const pl = new Float32Array(w * h);
          for (let i = 0, j = 0; j < pl.length; i += 4, j++) pl[j] = d[i + c];
          const bl = blurPlane(pl, w, h, px(2, ctx.unit));
          for (let i = 0, j = 0; j < pl.length; i += 4, j++) d[i + c] = bl[j];
        }
      }
      // median cut on a sample of pixels
      const step = Math.max(1, Math.floor((w * h) / 20000));
      const pts: number[][] = [];
      for (let j = 0; j < w * h; j += step) pts.push([d[j * 4], d[j * 4 + 1], d[j * 4 + 2]]);
      // split the box with the largest total error, at the mean of its widest channel
      // (keeps small but distinct areas, like a face, from being averaged into big ones)
      const stats = (bx: number[][]) => {
        const m = [0, 0, 0];
        for (const q of bx) for (let c = 0; c < 3; c++) m[c] += q[c];
        for (let c = 0; c < 3; c++) m[c] /= Math.max(1, bx.length);
        const v = [0, 0, 0];
        for (const q of bx) for (let c = 0; c < 3; c++) v[c] += (q[c] - m[c]) ** 2;
        return { m, v, sse: v[0] + v[1] + v[2] };
      };
      let boxes = [pts];
      const n = num(p, 'colors');
      while (boxes.length < n) {
        let bi = -1;
        let best = 0;
        let st = stats(pts);
        boxes.forEach((bx, k) => {
          if (bx.length < 2) return;
          const s0 = stats(bx);
          if (s0.sse > best) {
            best = s0.sse;
            bi = k;
            st = s0;
          }
        });
        if (bi < 0) break;
        const c = st.v.indexOf(Math.max(...st.v));
        const lo = boxes[bi].filter((q) => q[c] <= st.m[c]);
        const hi = boxes[bi].filter((q) => q[c] > st.m[c]);
        if (!lo.length || !hi.length) break;
        boxes = [...boxes.slice(0, bi), lo, hi, ...boxes.slice(bi + 1)];
      }
      const pal = boxes.filter((b) => b.length).map((bx) => [0, 1, 2].map((c) => bx.reduce((s, q) => s + q[c], 0) / bx.length) as [number, number, number]);
      return perPixel(img, (r, g, b, _x, _y, o) => {
        let best = pal[0];
        let bd = Infinity;
        for (const c of pal) {
          const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
          if (dd < bd) { bd = dd; best = c; }
        }
        o[0] = best[0];
        o[1] = best[1];
        o[2] = best[2];
      });
    },
  ),
];
