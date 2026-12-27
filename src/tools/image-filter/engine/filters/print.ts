/* Halftone and print: dot screens, CMYK, line screens, newsprint, risograph, pop art, photocopy… */
import { C, R, S, T, filter } from '../define';
import type { FilterDef, Img } from '../types';
import { blurImg, blurPlane, bool, clamp, cloneImg, fbm, grayOf, hash2, hexRgb, hslRgb, lum, makeImg, num, perPixel, px, rgbHsl, sample, str } from '../util';

/** Coverage (0–1, anti-aliased) of a halftone dot at (x,y) for a given ink amount. */
const dot = (x: number, y: number, cell: number, angle: number, ink: number, shape: string) => {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const u = (x * ca + y * sa) / cell;
  const v = (-x * sa + y * ca) / cell;
  const fu = u - Math.floor(u) - 0.5;
  const fv = v - Math.floor(v) - 0.5;
  const d = shape === 'square' ? Math.max(Math.abs(fu), Math.abs(fv)) : shape === 'diamond' ? (Math.abs(fu) + Math.abs(fv)) * 0.7071 : shape === 'line' ? Math.abs(fv) : Math.hypot(fu, fv);
  // radius whose area matches the ink amount
  const r = shape === 'line' ? ink * 0.5 : shape === 'square' || shape === 'diamond' ? Math.sqrt(ink) * 0.5 : Math.sqrt(ink / Math.PI);
  return clamp((r - d) * cell + 0.5, 0, 1);
};

/** The cell's centre colour (so each dot has one even size). */
const cellSample = (src: Img, x: number, y: number, cell: number, angle: number, out: number[]) => {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const u = Math.floor((x * ca + y * sa) / cell) + 0.5;
  const v = Math.floor((-x * sa + y * ca) / cell) + 0.5;
  sample(src, (u * ca - v * sa) * cell, (u * sa + v * ca) * cell, out);
};

export const PRINT: FilterDef[] = [
  filter(
    'print',
    'halftone',
    'Halftone',
    'Comic-book dots: bigger dots where it is darker.',
    [R('size', 'Dot size', 3, 40, 10, 0.5, 'px'), R('angle', 'Angle', 0, 90, 45, 1, '°'), S('shape', 'Dot shape', [['round', 'Round'], ['square', 'Square'], ['diamond', 'Diamond']], 'round'), T('color', 'Keep colour', false), C('ink', 'Ink', '#17161c'), C('paper', 'Paper', '#fffdf7')],
    (img, p, ctx) => {
      const cell = px(num(p, 'size'), ctx.unit, 2);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const shape = str(p, 'shape', 'round');
      const keep = bool(p, 'color');
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      const src = blurImg(img, cell / 4);
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        cellSample(src, x, y, cell, a, c);
        const darkness = 1 - lum(c[0], c[1], c[2]) / 255;
        const t = dot(x, y, cell, a, darkness, shape);
        const col = keep ? [c[0] * 0.75, c[1] * 0.75, c[2] * 0.75] : ink;
        o[0] = pap[0] + (col[0] - pap[0]) * t;
        o[1] = pap[1] + (col[1] - pap[1]) * t;
        o[2] = pap[2] + (col[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'print',
    'cmyk-halftone',
    'CMYK print',
    'Four overlapping screens of cyan, magenta, yellow and black dots, like a magazine under a magnifier.',
    [R('size', 'Dot size', 3, 30, 8, 0.5, 'px'), R('rotate', 'Screen rotation', 0, 90, 0, 1, '°'), R('black', 'Black ink', 0, 100, 80, 1, '%')],
    (img, p, ctx) => {
      const cell = px(num(p, 'size'), ctx.unit, 2);
      const rot = (num(p, 'rotate') * Math.PI) / 180;
      const kAmt = num(p, 'black') / 100;
      const src = blurImg(img, cell / 4);
      const angles = [15, 75, 0, 45].map((a) => (a * Math.PI) / 180 + rot);
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const inks = [0, 0, 0, 0];
        for (let k = 0; k < 4; k++) {
          cellSample(src, x, y, cell, angles[k], c);
          const r = c[0] / 255;
          const g = c[1] / 255;
          const b = c[2] / 255;
          const K = (1 - Math.max(r, g, b)) * kAmt;
          const amount = k === 3 ? K : (1 - [r, g, b][k] - K) / Math.max(0.001, 1 - K);
          inks[k] = dot(x, y, cell, angles[k], clamp(amount, 0, 1), 'round');
        }
        // subtractive mixing on white paper
        o[0] = 255 * (1 - inks[0]) * (1 - inks[3]);
        o[1] = 255 * (1 - inks[1]) * (1 - inks[3]);
        o[2] = 255 * (1 - inks[2]) * (1 - inks[3]);
      });
    },
  ),
  filter(
    'print',
    'line-screen',
    'Line screen',
    'Shading made from parallel lines that thicken in the dark parts.',
    [R('spacing', 'Line spacing', 3, 30, 8, 0.5, 'px'), R('angle', 'Angle', 0, 180, 45, 1, '°'), C('ink', 'Ink', '#20203a'), C('paper', 'Paper', '#ffffff'), T('color', 'Keep colour', false)],
    (img, p, ctx) => {
      const cell = px(num(p, 'spacing'), ctx.unit, 2);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      const keep = bool(p, 'color');
      const src = blurImg(img, cell / 4);
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        sample(src, x, y, c);
        const t = dot(x, y, cell, a, 1 - lum(c[0], c[1], c[2]) / 255, 'line');
        const col = keep ? [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7] : ink;
        o[0] = pap[0] + (col[0] - pap[0]) * t;
        o[1] = pap[1] + (col[1] - pap[1]) * t;
        o[2] = pap[2] + (col[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'print',
    'newsprint',
    'Newsprint',
    'Old newspaper photo: coarse dots, ink spread and yellowed paper.',
    [R('size', 'Dot size', 3, 20, 6, 0.5, 'px'), R('age', 'Paper age', 0, 100, 50, 1, '%'), R('spread', 'Ink spread', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const cell = px(num(p, 'size'), ctx.unit, 2);
      const age = num(p, 'age') / 100;
      const spread = num(p, 'spread') / 100;
      const src = blurImg(img, cell / 3);
      const c = [0, 0, 0, 0];
      const plane = new Float32Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          cellSample(src, x, y, cell, Math.PI / 4, c);
          // dot gain: darker than intended
          const dark = clamp((1 - lum(c[0], c[1], c[2]) / 255) * (1 + spread * 0.3), 0, 1);
          plane[y * w + x] = dot(x, y, cell, Math.PI / 4, dark, 'round');
        }
      const soft = blurPlane(plane, w, h, cell * 0.12 * spread);
      const paper = [240 - 18 * age, 236 - 30 * age, 222 - 55 * age];
      const cellN = px(30, ctx.unit);
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const t = clamp(soft[y * w + x], 0, 1);
        const blot = 1 - age * 0.08 * fbm(x, y, cellN, ctx.seed, 3);
        o[0] = (paper[0] + (35 - paper[0]) * t) * blot;
        o[1] = (paper[1] + (33 - paper[1]) * t) * blot;
        o[2] = (paper[2] + (36 - paper[2]) * t) * blot;
      });
    },
  ),
  filter(
    'print',
    'risograph',
    'Risograph',
    'Two bright soy inks printed slightly out of line, with grain.',
    [C('ink1', 'First ink', '#ff48b0'), C('ink2', 'Second ink', '#0078bf'), R('offset', 'Misalignment', 0, 20, 4, 0.5, 'px'), R('grain', 'Grain', 0, 100, 50, 1, '%'), R('split', 'Ink balance', 0, 100, 50, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const a = hexRgb(str(p, 'ink1'));
      const b = hexRgb(str(p, 'ink2'));
      const off = px(num(p, 'offset'), ctx.unit, 0);
      const gr = num(p, 'grain') / 100;
      const sp = num(p, 'split') / 100;
      const src = cloneImg(img);
      const c = [0, 0, 0, 0];
      const out = makeImg(w, h, [250, 248, 243, 255]);
      const o = out.data;
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i += 4) {
          // first ink takes warm/dark parts, second takes cool parts, shifted
          sample(src, x - off, y - off * 0.5, c);
          const l1 = lum(c[0], c[1], c[2]) / 255;
          const warm = clamp((c[0] - c[2]) / 255 + 0.5, 0, 1);
          const t1 = clamp((1 - l1) * (0.5 + warm * sp), 0, 1);
          sample(src, x + off, y + off * 0.5, c);
          const l2 = lum(c[0], c[1], c[2]) / 255;
          const cool = clamp((c[2] - c[0]) / 255 + 0.5, 0, 1);
          const t2 = clamp((1 - l2) * (0.5 + cool * (1 - sp)), 0, 1);
          const n1 = hash2(x, y, ctx.seed) < 0.15 * gr ? 0.4 : 1;
          const n2 = hash2(x, y, ctx.seed + 1) < 0.15 * gr ? 0.4 : 1;
          // multiply the two inks onto paper
          for (let k = 0; k < 3; k++) {
            const m1 = 1 - (1 - a[k] / 255) * t1 * n1;
            const m2 = 1 - (1 - b[k] / 255) * t2 * n2;
            o[i + k] *= m1 * m2;
          }
          o[i + 3] = img.data[i + 3];
        }
      return out;
    },
  ),
  filter(
    'print',
    'pop-art',
    'Pop art grid',
    'Four copies in loud screen-print colours, like a 60s gallery print.',
    [R('levels', 'Colour steps', 2, 5, 3, 1), T('dots', 'Dot texture', true), R('seed', 'Colour set', 1, 30, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const out = makeImg(w, h, [255, 255, 255, 255]);
      const o = out.data;
      const lv = num(p, 'levels');
      const sets = [
        ['#ffde00', '#ff2e88', '#1c1c8c'],
        ['#00e0c6', '#ff6b00', '#3d0066'],
        ['#ff4f4f', '#ffe14f', '#004fff'],
        ['#a6ff00', '#ff00a8', '#00205b'],
        ['#ffa3d7', '#00c2ff', '#2b2b2b'],
        ['#ff8c00', '#6a00ff', '#002b2b'],
      ];
      const start = Math.round(num(p, 'seed')) - 1;
      const dots = bool(p, 'dots');
      const c = [0, 0, 0, 0];
      const cell = px(6, ctx.unit, 2);
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i += 4) {
          const qx = x < w / 2 ? 0 : 1;
          const qy = y < h / 2 ? 0 : 1;
          const set = sets[(start + qy * 2 + qx) % sets.length].map(hexRgb);
          sample(img, (x - qx * (w / 2)) * 2, (y - qy * (h / 2)) * 2, c);
          const l = lum(c[0], c[1], c[2]) / 255;
          const step = Math.min(lv - 1, Math.floor(l * lv));
          // light → first colour, mid → second, dark → third
          const col = set[Math.round(((lv - 1 - step) / Math.max(1, lv - 1)) * 2)];
          let k = 1;
          if (dots) {
            const fx = (x / cell) % 1 - 0.5;
            const fy = (y / cell) % 1 - 0.5;
            k = fx * fx + fy * fy < 0.12 ? 0.85 : 1;
          }
          o[i] = col[0] * k;
          o[i + 1] = col[1] * k;
          o[i + 2] = col[2] * k;
        }
      return out;
    },
  ),
  filter(
    'print',
    'photocopy',
    'Photocopy',
    'High-contrast toner copy: harsh blacks, lost greys and speckles.',
    [R('threshold', 'Darkness', 0, 100, 50, 1, '%'), R('speckle', 'Speckles', 0, 100, 40, 1, '%'), R('streaks', 'Streaks', 0, 100, 30, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(0.8, ctx.unit, 0.5));
      const th = 0.3 + (num(p, 'threshold') / 100) * 0.4;
      const sp = num(p, 'speckle') / 100;
      const st = num(p, 'streaks') / 100;
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const l = g[y * w + x] / 255;
        const streak = (hash2(Math.floor(x / Math.max(1, ctx.unit * 3)), 0, ctx.seed) - 0.5) * 0.25 * st;
        let v = clamp((l + streak - th) * 6 + 0.5, 0, 1);
        const n = hash2(x, y, ctx.seed + 2);
        if (n < 0.02 * sp) v = 0;
        else if (n > 1 - 0.02 * sp) v = 1;
        o[0] = o[1] = o[2] = 20 + v * 225;
      });
    },
  ),
  filter(
    'print',
    'receipt',
    'Receipt printer',
    'Thermal till-roll print: dithered dots, faded lines and slightly grey paper.',
    [R('dot', 'Dot size', 1, 6, 2, 0.5, 'px'), R('fade', 'Faded lines', 0, 100, 30, 1, '%'), R('contrast', 'Contrast', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const cell = Math.max(1, Math.round(px(num(p, 'dot'), ctx.unit)));
      const fd = num(p, 'fade') / 100;
      const ct = 1 + num(p, 'contrast') / 100;
      const sw = Math.ceil(w / cell);
      const sh = Math.ceil(h / cell);
      // dither at the printer's dot size (Atkinson-style, light)
      const buf = new Float32Array(sw * sh);
      const c = [0, 0, 0, 0];
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++) {
          sample(img, x * cell + cell / 2, y * cell + cell / 2, c);
          buf[y * sw + x] = clamp((lum(c[0], c[1], c[2]) - 128) * ct + 128, 0, 255);
        }
      const on = new Uint8Array(sw * sh);
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++) {
          const j = y * sw + x;
          const v = buf[j] < 128 ? 0 : 255;
          on[j] = v ? 0 : 1;
          const e = (buf[j] - v) / 8;
          for (const [dx, dy] of [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && xx < sw && yy < sh) buf[yy * sw + xx] += e;
          }
        }
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const rowFade = hash2(0, Math.floor(y / Math.max(1, cell * 3)), ctx.seed) < fd * 0.4 ? 0.55 : 1;
        const ink = on[Math.floor(y / cell) * sw + Math.floor(x / cell)] * rowFade;
        const paper = [238, 236, 232];
        o[0] = paper[0] - (paper[0] - 40) * ink;
        o[1] = paper[1] - (paper[1] - 40) * ink;
        o[2] = paper[2] - (paper[2] - 48) * ink;
      });
    },
  ),
  filter(
    'print',
    'rubber-stamp',
    'Rubber stamp',
    'Inked rubber stamp: one colour with rough, patchy edges.',
    [R('threshold', 'Ink level', 0, 100, 50, 1, '%'), R('rough', 'Roughness', 0, 100, 50, 1, '%'), C('ink', 'Ink', '#c8102e'), C('paper', 'Paper', '#faf7f0')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1.5, ctx.unit));
      const th = num(p, 'threshold') / 100;
      const rough = num(p, 'rough') / 100;
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      const cell = px(5, ctx.unit);
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const l = g[y * w + x] / 255;
        const n = (fbm(x, y, cell, ctx.seed, 3) - 0.5) * rough * 0.5;
        const holes = hash2(Math.floor(x / Math.max(1, ctx.unit * 1.5)), Math.floor(y / Math.max(1, ctx.unit * 1.5)), ctx.seed) < rough * 0.12;
        const t = l + n < th && !holes ? 0.92 : 0;
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'print',
    'ben-day',
    'Ben-Day comic',
    'Vintage comic colouring: flat bright inks with dot patterns for the in-between shades.',
    [R('size', 'Dot size', 3, 20, 7, 0.5, 'px'), R('levels', 'Ink steps', 2, 6, 3, 1), R('outline', 'Outlines', 0, 100, 50, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const cell = px(num(p, 'size'), ctx.unit, 2);
      const lv = num(p, 'levels');
      const g = blurPlane(grayOf(img), w, h, px(1.5, ctx.unit));
      const src = blurImg(img, px(2, ctx.unit));
      const c = [0, 0, 0, 0];
      const ok = num(p, 'outline') / 100;
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        sample(src, x, y, c);
        const [hh, s, l] = rgbHsl(c[0], c[1], c[2]);
        const ql = Math.floor(l * lv) / lv;
        const frac = l * lv - Math.floor(l * lv);
        const flat = hslRgb(Math.round(hh * 12) / 12, clamp(s * 1.5, 0, 1), clamp(ql + 0.5 / lv, 0, 0.92));
        // dots of white over the flat ink for the lighter in-between tones
        const t = dot(x, y, cell, Math.PI / 4, frac, 'round');
        const j = y * w + x;
        const gx = j % w < w - 1 ? Math.abs(g[j + 1] - g[j]) : 0;
        const gy = j + w < g.length ? Math.abs(g[j + w] - g[j]) : 0;
        const e = clamp((gx + gy) / (40 * Math.max(0.5, ctx.unit)) - 0.4, 0, 1) * ok;
        for (let k = 0; k < 3; k++) o[k] = (flat[k] + (255 - flat[k]) * t * 0.85) * (1 - e) + 20 * e;
      });
    },
  ),
];
