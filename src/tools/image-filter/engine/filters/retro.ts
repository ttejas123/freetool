/* Retro and vintage photography: sepia, faded film, instant photo, lomo, tintype, cyanotype, damage. */
import { AMOUNT, C, R, T, filter } from '../define';
import type { FilterDef, Img } from '../types';
import { blurImg, bool, clamp, cloneImg, drawLine, fbm, fillCircle, hash2, hexRgb, lum, mixInto, num, perPixel, px, rng, str } from '../util';

/** Darkens edges: k 0–1, returns multiplier for (x,y). */
const vignetteAt = (x: number, y: number, w: number, h: number, k: number, power = 2) => {
  const dx = (x - w / 2) / (w / 2);
  const dy = (y - h / 2) / (h / 2);
  return 1 - k * Math.pow(Math.min(1.4, Math.hypot(dx, dy)) / 1.4, power);
};

/** Monochrome film grain added to img (amount in levels). */
const grain = (img: Img, amount: number, size: number, seed: number) => {
  const { width: w, data: d } = img;
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const x = j % w;
    const y = (j / w) | 0;
    const n = (hash2(Math.floor(x / size), Math.floor(y / size), seed) - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
};

export const RETRO: FilterDef[] = [
  filter(
    'retro',
    'sepia',
    'Sepia',
    'Warm brown tones of old prints.',
    [R('tone', 'Brown tone', 0, 100, 60, 1, '%'), R('fade', 'Fade', 0, 100, 15, 1, '%'), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const t = num(p, 'tone') / 100;
      const f = (num(p, 'fade') / 100) * 50;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        o[0] = f + (l + 40 * t) * (1 - f / 255);
        o[1] = f + (l + 20 * t) * (1 - f / 255);
        o[2] = f + (l - 20 * t) * (1 - f / 255);
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
    (p) => `sepia(${num(p, 'amount')}%)`,
  ),
  filter(
    'retro',
    'faded-film',
    'Faded film',
    'Old snapshot: lifted blacks, warm cast and a soft vignette.',
    [R('fade', 'Fade', 0, 100, 50, 1, '%'), R('warm', 'Warmth', 0, 100, 50, 1, '%'), R('vignette', 'Vignette', 0, 100, 40, 1, '%'), R('grain', 'Grain', 0, 100, 20, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const fd = num(p, 'fade') / 100;
      const wm = num(p, 'warm') / 100;
      const vg = (num(p, 'vignette') / 100) * 0.7;
      perPixel(img, (r, g, b, x, y, o) => {
        const v = vignetteAt(x, y, w, h, vg);
        o[0] = (r * (1 - 0.2 * fd) + 40 * fd + 20 * wm) * v;
        o[1] = (g * (1 - 0.22 * fd) + 34 * fd + 6 * wm) * v;
        o[2] = (b * (1 - 0.35 * fd) + 46 * fd - 18 * wm) * v;
      });
      grain(img, num(p, 'grain') * 0.7, px(1.2, ctx.unit), ctx.seed);
      return img;
    },
  ),
  filter(
    'retro',
    'instant-photo',
    'Instant photo',
    'Square-ish instant camera print: soft colour, cyan shadows and a white frame.',
    [R('shift', 'Colour shift', 0, 100, 60, 1, '%'), R('soft', 'Softness', 0, 100, 30, 1, '%'), T('frame', 'White frame', true), C('frameColor', 'Frame colour', '#f7f4ec')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const sh = num(p, 'shift') / 100;
      const soft = num(p, 'soft') / 100;
      const blurred = soft > 0 ? blurImg(img, px(2.5 * soft, ctx.unit)) : null;
      if (blurred) mixInto(img, blurred, 1 - soft * 0.6);
      perPixel(img, (r, g, b, x, y, o) => {
        const l = lum(r, g, b) / 255;
        const v = vignetteAt(x, y, w, h, 0.25);
        o[0] = (r + (1 - l) * -10 * sh + l * 18 * sh + 14 * sh) * v;
        o[1] = (g + (1 - l) * 12 * sh + l * 10 * sh + 8 * sh) * v;
        o[2] = (b + (1 - l) * 26 * sh - l * 14 * sh) * v;
      });
      if (bool(p, 'frame')) {
        const c = hexRgb(str(p, 'frameColor', '#f7f4ec'));
        const side = Math.round(Math.min(w, h) * 0.05);
        const bottom = Math.round(Math.min(w, h) * 0.18);
        const d = img.data;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (x >= side && x < w - side && y >= side && y < h - bottom) continue;
            const i = (y * w + x) * 4;
            d[i] = c[0];
            d[i + 1] = c[1];
            d[i + 2] = c[2];
            d[i + 3] = 255;
          }
      }
      return img;
    },
  ),
  filter(
    'retro',
    'lomo',
    'Lomo',
    'Toy-camera look: punchy colour, deep vignette and cross-processed tones.',
    [R('saturation', 'Colour punch', 0, 100, 60, 1, '%'), R('vignette', 'Vignette', 0, 100, 70, 1, '%'), R('contrast', 'Contrast', 0, 100, 50, 1, '%')],
    (img, p) => {
      const { width: w, height: h } = img;
      const s = 1 + (num(p, 'saturation') / 100) * 0.8;
      const vg = num(p, 'vignette') / 100;
      const ct = 1 + (num(p, 'contrast') / 100) * 0.8;
      return perPixel(img, (r, g, b, x, y, o) => {
        const l = lum(r, g, b);
        const v = vignetteAt(x, y, w, h, vg, 2.5);
        const c = (q: number) => (128 + (l + (q - l) * s - 128) * ct) * v;
        o[0] = c(r) + 8;
        o[1] = c(g);
        o[2] = c(b) * 0.92 + 14;
      });
    },
  ),
  filter(
    'retro',
    'cross-process',
    'Cross process',
    'Slide film developed the wrong way: yellow-green highlights and blue shadows.',
    [AMOUNT(80), R('contrast', 'Contrast', 0, 100, 40, 1, '%')],
    (img, p) => {
      const orig = cloneImg(img);
      const k = 1 + num(p, 'contrast') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const s = (v: number, pw: number) => {
          const x = Math.min(1, Math.max(0, v / 255));
          return 255 * (x < 0.5 ? 0.5 * Math.pow(2 * x, pw) : 1 - 0.5 * Math.pow(2 * (1 - x), pw));
        };
        o[0] = s(r, 1.6 * k);
        o[1] = s(g, 1.3 * k) + 6;
        o[2] = 40 + b * 0.68;
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'retro',
    'seventies',
    '70s film',
    'Warm amber highlights, olive shadows and soft contrast, like a family album from the 70s.',
    [R('amber', 'Amber', 0, 100, 60, 1, '%'), R('olive', 'Olive shadows', 0, 100, 50, 1, '%'), R('fade', 'Fade', 0, 100, 30, 1, '%')],
    (img, p) => {
      const am = num(p, 'amber') / 100;
      const ol = num(p, 'olive') / 100;
      const fd = (num(p, 'fade') / 100) * 40;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b) / 255;
        const sh = (1 - l) * (1 - l);
        o[0] = fd + (r + 30 * am * l - 8 * ol * sh) * (1 - fd / 255);
        o[1] = fd + (g + 14 * am * l + 10 * ol * sh) * (1 - fd / 255);
        o[2] = fd + (b - 30 * am * l - 14 * ol * sh) * (1 - fd / 255);
      });
    },
  ),
  filter(
    'retro',
    'tintype',
    'Tintype',
    '1800s metal-plate portrait: cool silver tones, dark edges and a worn surface.',
    [R('silver', 'Silver tone', 0, 100, 60, 1, '%'), R('vignette', 'Dark edges', 0, 100, 70, 1, '%'), R('wear', 'Wear', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const st = num(p, 'silver') / 100;
      const vg = num(p, 'vignette') / 100;
      const wear = num(p, 'wear') / 100;
      const cell = px(60, ctx.unit);
      return perPixel(img, (r, g, b, x, y, o) => {
        const l = lum(r, g, b);
        const v = vignetteAt(x, y, w, h, vg, 1.6);
        const blotch = 1 - wear * 0.35 * Math.max(0, fbm(x, y, cell, ctx.seed) - 0.45) * 2;
        const c = (128 + (l - 128) * 1.25) * v * blotch;
        o[0] = c * (1 - 0.06 * st) + 10 * st;
        o[1] = c * (1 - 0.02 * st) + 8 * st;
        o[2] = c * (1 + 0.04 * st) + 4 * st;
      });
    },
  ),
  filter(
    'retro',
    'cyanotype',
    'Cyanotype',
    'Prussian-blue sun print on paper, like old blueprints and botanical prints.',
    [R('depth', 'Blue depth', 0, 100, 70, 1, '%'), R('paper', 'Paper texture', 0, 100, 30, 1, '%'), T('invert', 'Negative print', false)],
    (img, p, ctx) => {
      const dp = num(p, 'depth') / 100;
      const pp = num(p, 'paper') / 100;
      const inv = bool(p, 'invert');
      const dark = [8, 36 + 20 * (1 - dp), 82 + 40 * (1 - dp)];
      const light = [236, 242, 245];
      const cell = px(4, ctx.unit);
      return perPixel(img, (r, g, b, x, y, o) => {
        let t = lum(r, g, b) / 255;
        if (inv) t = 1 - t;
        t = clamp(t + (fbm(x, y, cell, ctx.seed, 3) - 0.5) * pp * 0.3, 0, 1);
        o[0] = dark[0] + (light[0] - dark[0]) * t;
        o[1] = dark[1] + (light[1] - dark[1]) * t;
        o[2] = dark[2] + (light[2] - dark[2]) * t;
      });
    },
  ),
  filter(
    'retro',
    'light-leak',
    'Light leak',
    'Warm streaks of light bleeding in from the edge, like an old film camera.',
    [R('strength', 'Strength', 0, 100, 60, 1, '%'), R('size', 'Size', 10, 100, 50, 1, '%'), C('color', 'Colour', '#ff6a2b'), R('position', 'Position', 0, 100, 15, 1, '%'), R('seed', 'Variation', 1, 50, 7, 1)],
    (img, p) => {
      const { width: w, height: h } = img;
      const col = hexRgb(str(p, 'color', '#ff6a2b'));
      const k = num(p, 'strength') / 100;
      const size = (num(p, 'size') / 100) * Math.max(w, h);
      const rand = rng(num(p, 'seed'));
      // a few soft blobs along one edge
      const pos = num(p, 'position') / 100;
      const blobs = Array.from({ length: 4 }, () => ({
        x: pos * w + (rand() - 0.5) * w * 0.25,
        y: rand() * h,
        r: size * (0.35 + rand() * 0.6),
        hue: rand(),
      }));
      return perPixel(img, (r, g, b, x, y, o) => {
        let a = 0;
        for (const bl of blobs) {
          const dd = Math.hypot((x - bl.x) * 1.4, y - bl.y) / bl.r;
          a += Math.max(0, 1 - dd) ** 2;
        }
        a = Math.min(1, a) * k;
        // screen blend
        o[0] = 255 - ((255 - r) * (255 - col[0] * a)) / 255;
        o[1] = 255 - ((255 - g) * (255 - col[1] * a * 0.9)) / 255;
        o[2] = 255 - ((255 - b) * (255 - col[2] * a * 0.8)) / 255;
      });
    },
  ),
  filter(
    'retro',
    'film-damage',
    'Old film damage',
    'Scratches, dust and specks of a well-worn film reel.',
    [R('scratches', 'Scratches', 0, 40, 10, 1), R('dust', 'Dust', 0, 100, 40, 1, '%'), R('tone', 'Age tone', 0, 100, 40, 1, '%'), R('seed', 'Variation', 1, 50, 3, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const tn = num(p, 'tone') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        o[0] = r + (l + 20 - r) * tn;
        o[1] = g + (l + 8 - g) * tn;
        o[2] = b + (l - 12 - b) * tn;
      });
      const rand = rng(num(p, 'seed') * 101);
      for (let i = 0; i < num(p, 'scratches'); i++) {
        const x = rand() * w;
        const light = rand() > 0.4;
        const c = light ? [235, 230, 220] : [20, 18, 15];
        drawLine(img, x, rand() * h * 0.3, x + (rand() - 0.5) * w * 0.03, h - rand() * h * 0.3, px(0.8 + rand() * 1.2, ctx.unit), c, 0.35 + rand() * 0.4);
      }
      const specks = Math.round((num(p, 'dust') / 100) * 0.00025 * w * h) + Math.round(num(p, 'dust') / 4);
      for (let i = 0; i < specks; i++) {
        const c = rand() > 0.5 ? [250, 248, 240] : [12, 10, 8];
        fillCircle(img, rand() * w, rand() * h, px(0.6 + rand() * 2.4, ctx.unit, 0.6), c, 0.5 + rand() * 0.5);
      }
      return img;
    },
  ),
  filter(
    'retro',
    'super8',
    'Super 8',
    'Home-movie frame: warm, soft, grainy, with rounded dark corners.',
    [R('grain', 'Grain', 0, 100, 60, 1, '%'), R('soft', 'Softness', 0, 100, 40, 1, '%'), R('corners', 'Rounded corners', 0, 100, 60, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const soft = num(p, 'soft') / 100;
      if (soft > 0) {
        const b = blurImg(img, px(3 * soft, ctx.unit));
        mixInto(img, b, 1 - soft * 0.7);
      }
      const cr = num(p, 'corners') / 100;
      const rad = Math.min(w, h) * 0.18 * cr;
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i += 4) {
          // rounded-rectangle darkening near the corners (the film gate)
          const qx = Math.max(0, Math.abs(x - w / 2) - (w / 2 - rad));
          const qy = Math.max(0, Math.abs(y - h / 2) - (h / 2 - rad));
          const dd = rad > 0 ? Math.hypot(qx, qy) / rad : 0;
          const v = (1 - 0.35 * Math.pow(Math.max(Math.abs(x - w / 2) / (w / 2), Math.abs(y - h / 2) / (h / 2)), 3)) * (1 - smoothEdge(dd));
          d[i] = (d[i] * 1.05 + 10) * v;
          d[i + 1] = (d[i + 1] * 0.98 + 6) * v;
          d[i + 2] = d[i + 2] * 0.82 * v;
        }
      grain(img, num(p, 'grain') * 0.9, px(1.6, ctx.unit), ctx.seed + 5);
      return img;
    },
  ),
  filter(
    'retro',
    'noir',
    'Noir',
    'Hard-boiled black and white: deep blacks and bright whites.',
    [R('contrast', 'Contrast', 0, 100, 60, 1, '%'), R('crush', 'Deep blacks', 0, 100, 30, 1, '%'), R('grain', 'Grain', 0, 100, 15, 1, '%')],
    (img, p, ctx) => {
      const ct = 1 + (num(p, 'contrast') / 100) * 1.5;
      const cr = num(p, 'crush') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        let v = (l - 128) * ct + 128;
        v = v < 80 * cr ? v * (1 - cr * 0.8) : v;
        o[0] = o[1] = o[2] = v;
      });
      grain(img, num(p, 'grain') * 0.6, px(1, ctx.unit), ctx.seed + 9);
      return img;
    },
  ),
];

function smoothEdge(d: number) {
  const t = clamp((d - 0.7) / 0.3, 0, 1);
  return t * t * (3 - 2 * t);
}
