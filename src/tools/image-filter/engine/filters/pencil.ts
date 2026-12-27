/* Pencil and ink: sketches, charcoal, outlines, hatching, stippling, engraving, blueprint, woodcut, manga. */
import { C, R, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurPlane, bool, clamp, dilate, fbm, grayOf, hash2, hexRgb, num, perPixel, px, smooth, sobel, str } from '../util';

/** Classic pencil sketch: colour-dodge the grey image with its blurred negative. */
const sketchPlane = (g: Float32Array, w: number, h: number, radius: number, darkness: number) => {
  const inv = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) inv[i] = 255 - g[i];
  const b = blurPlane(inv, w, h, radius);
  const out = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) {
    const v = Math.min(255, (g[i] * 255) / Math.max(1, 255 - b[i]));
    out[i] = 255 * Math.pow(v / 255, darkness);
  }
  return out;
};

export const PENCIL: FilterDef[] = [
  filter(
    'pencil',
    'pencil-sketch',
    'Pencil sketch',
    'A graphite pencil drawing on white paper.',
    [R('radius', 'Line softness', 1, 40, 10, 1, 'px'), R('darkness', 'Darkness', 0, 100, 50, 1, '%'), R('paper', 'Paper texture', 0, 100, 30, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const s = sketchPlane(grayOf(img), w, h, px(num(p, 'radius'), ctx.unit), 1 + (num(p, 'darkness') / 100) * 3);
      const pk = num(p, 'paper') / 100;
      const cell = px(2, ctx.unit);
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const v = s[y * w + x] * (1 - pk * 0.12 * fbm(x, y, cell, ctx.seed, 2));
        o[0] = o[1] = o[2] = v;
      });
    },
  ),
  filter(
    'pencil',
    'color-pencil',
    'Colour pencil',
    'Light coloured-pencil drawing: sketch lines filled with soft colour.',
    [R('radius', 'Line softness', 1, 40, 8, 1, 'px'), R('color', 'Colour amount', 0, 100, 60, 1, '%'), R('darkness', 'Line darkness', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const s = sketchPlane(grayOf(img), w, h, px(num(p, 'radius'), ctx.unit), 1 + (num(p, 'darkness') / 100) * 2.5);
      const ck = num(p, 'color') / 100;
      return perPixel(img, (r, g, b, x, y, o) => {
        const v = s[y * w + x] / 255;
        // light, washed colour multiplied by the pencil lines
        const wash = (c: number) => 255 - (255 - c) * ck * 0.75;
        o[0] = wash(r) * v;
        o[1] = wash(g) * v;
        o[2] = wash(b) * v;
      });
    },
  ),
  filter(
    'pencil',
    'charcoal',
    'Charcoal',
    'Smudgy charcoal: thick dark strokes on toned paper.',
    [R('thickness', 'Stroke thickness', 1, 8, 3, 0.5, 'px'), R('smudge', 'Smudge', 0, 100, 50, 1, '%'), R('shade', 'Shading', 0, 100, 60, 1, '%'), C('paper', 'Paper', '#e9e4d8')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1.5, ctx.unit));
      const { mag } = sobel(g, w, h);
      let edge: Float32Array = new Float32Array(w * h);
      for (let i = 0; i < edge.length; i++) edge[i] = clamp(mag[i] / 140, 0, 1);
      edge = dilate(edge, w, h, Math.round(px(num(p, 'thickness') / 2, ctx.unit, 0)));
      // smudge: strokes spread out and soften
      const sm = num(p, 'smudge') / 100;
      if (sm > 0) {
        const soft = blurPlane(edge, w, h, Math.max(0.6, px(8, ctx.unit) * sm));
        for (let i = 0; i < edge.length; i++) edge[i] = edge[i] * (1 - sm * 0.6) + soft[i] * sm * 1.4;
      }
      const paper = hexRgb(str(p, 'paper'));
      const sk = num(p, 'shade') / 100;
      const cell = px(6, ctx.unit);
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const j = y * w + x;
        const dark = Math.max(edge[j], (1 - g[j] / 255) * sk * (0.6 + 0.6 * fbm(x, y, cell, ctx.seed, 3)));
        const ink = 30;
        o[0] = paper[0] + (ink - paper[0]) * clamp(dark, 0, 1);
        o[1] = paper[1] + (ink - paper[1]) * clamp(dark, 0, 1);
        o[2] = paper[2] + (ink + 4 - paper[2]) * clamp(dark, 0, 1);
      });
    },
  ),
  filter(
    'pencil',
    'ink-outline',
    'Ink outline',
    'Clean ink lines of the shapes only, like a colouring-book page.',
    [R('detail', 'Detail', 0, 100, 50, 1, '%'), R('thickness', 'Line thickness', 0, 6, 1, 0.5, 'px'), C('ink', 'Ink', '#111111'), C('paper', 'Paper', '#ffffff')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1.5, ctx.unit));
      const { mag } = sobel(g, w, h);
      const th = 160 - num(p, 'detail') * 1.4;
      let e: Float32Array = new Float32Array(w * h);
      for (let i = 0; i < e.length; i++) e[i] = smooth(th, th + 30, mag[i]);
      e = dilate(e, w, h, Math.round(px(num(p, 'thickness'), ctx.unit, 0)));
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const t = e[y * w + x];
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'crosshatch',
    'Crosshatch',
    'Shading built from crossing pen lines: more layers where it is darker.',
    [R('spacing', 'Line spacing', 3, 20, 7, 0.5, 'px'), R('width', 'Line width', 0.5, 4, 1.2, 0.1, 'px'), R('layers', 'Layers', 1, 4, 4, 1), C('ink', 'Ink', '#1a1a2e'), C('paper', 'Paper', '#fbf8f1')],
    (img, p, ctx) => {
      const sp = px(num(p, 'spacing'), ctx.unit, 2);
      const lw = px(num(p, 'width'), ctx.unit, 0.4);
      const layers = num(p, 'layers');
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      const angles = [Math.PI / 4, -Math.PI / 4, 0, Math.PI / 2].slice(0, layers);
      const cuts = [0.82, 0.6, 0.4, 0.2];
      return perPixel(img, (r, g, b, x, y, o) => {
        const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        let t = 0;
        angles.forEach((a, k) => {
          if (l > cuts[k]) return;
          const d = Math.abs(((x * Math.cos(a) + y * Math.sin(a)) % sp + sp) % sp - sp / 2);
          t = Math.max(t, clamp(lw / 2 + 0.5 - (sp / 2 - d), 0, 1));
        });
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'stipple',
    'Stippling',
    'Drawn with thousands of ink dots: dense in the shadows, sparse in the light.',
    [R('dot', 'Dot size', 1, 6, 2, 0.5, 'px'), R('density', 'Density', 0, 100, 60, 1, '%'), C('ink', 'Ink', '#141414'), C('paper', 'Paper', '#ffffff')],
    (img, p, ctx) => {
      // dots sit on a jittered grid two dots wide; anti-aliased so small dots still show
      const dot = px(num(p, 'dot'), ctx.unit, 0.6);
      const cell = Math.max(1.5, dot * 2);
      const dens = 0.4 + (num(p, 'density') / 100) * 1.4;
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      return perPixel(img, (r, g, b, x, y, o) => {
        const cx = Math.floor(x / cell);
        const cy = Math.floor(y / cell);
        const dark = 1 - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const on = hash2(cx, cy, ctx.seed) < dark * dens;
        const jx = (hash2(cx, cy, ctx.seed + 5) - 0.5) * (cell - dot);
        const jy = (hash2(cx, cy, ctx.seed + 6) - 0.5) * (cell - dot);
        const d = Math.hypot(x + 0.5 - (cx + 0.5) * cell - jx, y + 0.5 - (cy + 0.5) * cell - jy);
        const t = on ? clamp(dot / 2 + 0.5 - d, 0, 1) : 0;
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'engraving',
    'Engraving',
    'Banknote-style engraving: parallel wavy lines that thicken in the shadows.',
    [R('spacing', 'Line spacing', 3, 20, 6, 0.5, 'px'), R('angle', 'Angle', 0, 180, 20, 1, '°'), R('wave', 'Waviness', 0, 100, 40, 1, '%'), C('ink', 'Ink', '#1d2b24'), C('paper', 'Paper', '#f3efe2')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1, ctx.unit));
      const sp = px(num(p, 'spacing'), ctx.unit, 2);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const wave = (num(p, 'wave') / 100) * sp * 1.2;
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      return perPixel(img, (_r, _gg, _b, x, y, o) => {
        const u = x * ca + y * sa;
        const v = -x * sa + y * ca;
        const l = g[y * w + x] / 255;
        const ph = (v + Math.sin(u / (sp * 6)) * wave + l * sp * 0.3) / sp;
        const d = Math.abs(ph - Math.round(ph)); // 0 at the line centre, 0.5 between
        const thick = (1 - l) * 0.5;
        const t = clamp((thick - d) * sp + 0.5, 0, 1);
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'blueprint',
    'Blueprint',
    'White technical lines on blueprint blue, with a measuring grid.',
    [R('detail', 'Line detail', 0, 100, 55, 1, '%'), R('grid', 'Grid size', 0, 100, 40, 1, 'px'), C('paper', 'Blue', '#1d4f91'), T('fill', 'Faint shading', true)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1.2, ctx.unit));
      const { mag } = sobel(g, w, h);
      const th = 150 - num(p, 'detail') * 1.3;
      const bg = hexRgb(str(p, 'paper'));
      const gs = px(num(p, 'grid'), ctx.unit, 0);
      const fill = bool(p, 'fill');
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const j = y * w + x;
        let t = smooth(th, th + 40, mag[j]);
        if (gs >= 4) {
          const gx = x % gs < Math.max(1, ctx.unit * 0.8) ? 0.22 : 0;
          const gy = y % gs < Math.max(1, ctx.unit * 0.8) ? 0.22 : 0;
          t = Math.max(t, gx, gy);
        }
        if (fill) t = Math.max(t, (g[j] / 255) * 0.18);
        o[0] = bg[0] + (240 - bg[0]) * t;
        o[1] = bg[1] + (246 - bg[1]) * t;
        o[2] = bg[2] + (255 - bg[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'woodcut',
    'Woodcut',
    'Bold carved print: solid black and white with gouged grooves.',
    [R('threshold', 'Black level', 0, 100, 50, 1, '%'), R('grooves', 'Groove spacing', 3, 24, 8, 0.5, 'px'), R('angle', 'Groove angle', 0, 180, 30, 1, '°'), C('ink', 'Ink', '#121212'), C('paper', 'Paper', '#f1e9d8')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(2, ctx.unit));
      const sp = px(num(p, 'grooves'), ctx.unit, 2);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const th = num(p, 'threshold') / 100;
      const ink = hexRgb(str(p, 'ink'));
      const pap = hexRgb(str(p, 'paper'));
      return perPixel(img, (_r, _gg, _b, x, y, o) => {
        const l = g[y * w + x] / 255;
        const wob = (fbm(x, y, sp * 4, ctx.seed, 2) - 0.5) * sp;
        const groove = 0.5 + 0.5 * Math.sin(((x * Math.cos(a) + y * Math.sin(a) + wob) / sp) * Math.PI * 2);
        // mid-tones become grooves; darks stay solid, lights stay paper
        const v = l + (groove - 0.5) * 0.55;
        const t = v < th ? 1 : 0;
        o[0] = pap[0] + (ink[0] - pap[0]) * t;
        o[1] = pap[1] + (ink[1] - pap[1]) * t;
        o[2] = pap[2] + (ink[2] - pap[2]) * t;
      });
    },
  ),
  filter(
    'pencil',
    'manga',
    'Manga',
    'Black-and-white comic page: ink outlines, dot screentone for the greys.',
    [R('tone', 'Screentone size', 2, 12, 4, 0.5, 'px'), R('edge', 'Outline amount', 0, 100, 60, 1, '%'), R('black', 'Solid black below', 0, 50, 18, 1, '%'), R('white', 'White above', 50, 100, 78, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(1.2, ctx.unit));
      const { mag } = sobel(g, w, h);
      const th = 180 - num(p, 'edge') * 1.5;
      const cell = px(num(p, 'tone'), ctx.unit, 2);
      const bl = num(p, 'black') / 100;
      const wh = num(p, 'white') / 100;
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const j = y * w + x;
        const l = g[j] / 255;
        let v: number;
        if (mag[j] > th) v = 0;
        else if (l < bl) v = 0;
        else if (l > wh) v = 255;
        else {
          // 45° dot screen, dot size from darkness
          const u = (x + y) / (cell * Math.SQRT2);
          const t = (x - y) / (cell * Math.SQRT2);
          const fu = u - Math.floor(u) - 0.5;
          const ft = t - Math.floor(t) - 0.5;
          const r = Math.sqrt((1 - (l - bl) / (wh - bl)) * 0.32);
          v = fu * fu + ft * ft < r * r ? 0 : 255;
        }
        o[0] = o[1] = o[2] = v;
      });
    },
  ),
];
