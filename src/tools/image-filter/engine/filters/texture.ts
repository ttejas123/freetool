/* Texture and lighting: grain, noise, bloom, lens flare, light rays, paper, canvas, emboss, spotlight, chromatic aberration, rain. */
import { C, CENTER, R, S, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurPlane, bool, clamp, cloneImg, drawLine, fbm, grayOf, hash2, hexRgb, lum, num, perPixel, px, rng, sample, str, valueNoise } from '../util';

/** Standard-normal-ish noise from a hash (sum of uniforms). */
const gauss = (x: number, y: number, seed: number) => hash2(x, y, seed) + hash2(x, y, seed + 1) + hash2(x, y, seed + 2) - 1.5;

export const TEXTURE: FilterDef[] = [
  filter(
    'texture',
    'film-grain',
    'Film grain',
    'Organic film grain that is strongest in the middle tones, like real film.',
    [R('amount', 'Amount', 0, 100, 40, 1, '%'), R('size', 'Grain size', 0.5, 5, 1.2, 0.1, 'px'), T('color', 'Colour grain', false)],
    (img, p, ctx) => {
      const a = (num(p, 'amount') / 100) * 70;
      const s = px(num(p, 'size'), ctx.unit, 0.5);
      const col = bool(p, 'color');
      return perPixel(img, (r, g, b, x, y, o) => {
        const l = lum(r, g, b) / 255;
        const mid = 1 - Math.abs(l - 0.5) * 1.4; // film grain shows most in mid-tones
        const n = valueNoise(x, y, s, ctx.seed) - 0.5;
        const k = a * mid * 2;
        if (col) {
          o[0] = r + n * k;
          o[1] = g + (valueNoise(x, y, s, ctx.seed + 11) - 0.5) * k;
          o[2] = b + (valueNoise(x, y, s, ctx.seed + 23) - 0.5) * k;
        } else {
          o[0] = r + n * k;
          o[1] = g + n * k;
          o[2] = b + n * k;
        }
      });
    },
  ),
  filter(
    'texture',
    'noise',
    'Digital noise',
    'Even, sharp pixel noise, like a high-ISO phone photo.',
    [R('amount', 'Amount', 0, 100, 30, 1, '%'), T('color', 'Colour noise', true), S('kind', 'Kind', [['gaussian', 'Natural'], ['uniform', 'Even'], ['salt', 'Salt and pepper']], 'gaussian')],
    (img, p, ctx) => {
      const a = (num(p, 'amount') / 100) * 120;
      const col = bool(p, 'color');
      const kind = str(p, 'kind');
      return perPixel(img, (r, g, b, x, y, o) => {
        if (kind === 'salt') {
          const h = hash2(x, y, ctx.seed);
          const t = (a / 120) * 0.12;
          const v = h < t / 2 ? 0 : h > 1 - t / 2 ? 255 : -1;
          o[0] = v < 0 ? r : v;
          o[1] = v < 0 ? g : v;
          o[2] = v < 0 ? b : v;
          return;
        }
        const f = (s: number) => (kind === 'uniform' ? hash2(x, y, s) - 0.5 : gauss(x, y, s) * 0.6) * a;
        const n = f(ctx.seed);
        o[0] = r + n;
        o[1] = g + (col ? f(ctx.seed + 9) : n);
        o[2] = b + (col ? f(ctx.seed + 19) : n);
      });
    },
  ),
  filter(
    'texture',
    'bloom',
    'Bloom',
    'Bright parts glow and spill light into their surroundings.',
    [R('threshold', 'Glow from', 60, 250, 150, 1), R('radius', 'Glow size', 2, 80, 25, 1, 'px'), R('intensity', 'Intensity', 0, 300, 120, 1, '%'), C('tint', 'Glow tint', '#ffffff')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const th = num(p, 'threshold');
      const n = w * h;
      const t = hexRgb(str(p, 'tint'));
      const pl = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        const over = Math.max(0, lum(d[i], d[i + 1], d[i + 2]) - th) / (255 - th + 1);
        for (let k = 0; k < 3; k++) pl[k][j] = d[i + k] * over;
      }
      const r = px(num(p, 'radius'), ctx.unit);
      const bl = pl.map((q) => blurPlane(q, w, h, r));
      const k = num(p, 'intensity') / 100;
      for (let i = 0, j = 0; j < n; i += 4, j++) for (let c = 0; c < 3; c++) d[i + c] = 255 - ((255 - d[i + c]) * (255 - clamp(bl[c][j] * k * 2 * (t[c] / 255), 0, 255))) / 255;
      return img;
    },
  ),
  filter(
    'texture',
    'lens-flare',
    'Lens flare',
    'Sun flare with a bright core, rings and coloured ghosts across the frame.',
    [R('size', 'Size', 5, 100, 30, 1, '%'), R('intensity', 'Intensity', 0, 100, 70, 1, '%'), C('color', 'Colour', '#ffd39a'), R('cx', 'Light across', 0, 100, 25, 1, '%'), R('cy', 'Light down', 0, 100, 25, 1, '%')],
    (img, p) => {
      const { width: w, height: h } = img;
      const lx = (num(p, 'cx') / 100) * w;
      const ly = (num(p, 'cy') / 100) * h;
      const S0 = (num(p, 'size') / 100) * Math.max(w, h) * 0.5;
      const k = num(p, 'intensity') / 100;
      const col = hexRgb(str(p, 'color'));
      // ghosts sit on the line from the light through the centre
      const ghosts = [0.4, 0.7, 1.2, 1.6].map((t, i) => ({ x: lx + (w / 2 - lx) * t * 2, y: ly + (h / 2 - ly) * t * 2, r: S0 * [0.18, 0.1, 0.25, 0.08][i], c: [[120, 200, 255], [255, 140, 220], [140, 255, 170], [255, 220, 120]][i] }));
      return perPixel(img, (r, g, b, x, y, o) => {
        const d = Math.hypot(x - lx, y - ly);
        let add0 = 0;
        let add1 = 0;
        let add2 = 0;
        const core = Math.exp(-((d / (S0 * 0.25)) ** 2)) + 0.35 * Math.exp(-d / S0);
        const ring = Math.exp(-(((d - S0 * 0.8) / (S0 * 0.05)) ** 2)) * 0.25;
        add0 += (core + ring) * col[0];
        add1 += (core + ring) * col[1];
        add2 += (core + ring) * col[2];
        for (const gh of ghosts) {
          const gd = Math.hypot(x - gh.x, y - gh.y) / gh.r;
          const v = gd < 1 ? 0.18 * (0.4 + 0.6 * gd) : 0;
          add0 += v * gh.c[0];
          add1 += v * gh.c[1];
          add2 += v * gh.c[2];
        }
        o[0] = 255 - ((255 - r) * (255 - clamp(add0 * k, 0, 255))) / 255;
        o[1] = 255 - ((255 - g) * (255 - clamp(add1 * k, 0, 255))) / 255;
        o[2] = 255 - ((255 - b) * (255 - clamp(add2 * k, 0, 255))) / 255;
      });
    },
  ),
  filter(
    'texture',
    'light-rays',
    'Light rays',
    'God rays: beams of light streaming from a bright point through the scene.',
    [R('length', 'Ray length', 5, 100, 50, 1, '%'), R('intensity', 'Intensity', 0, 200, 80, 1, '%'), R('threshold', 'Light from', 100, 250, 160, 1), C('color', 'Colour', '#fff2cc'), R('cx', 'Light across', 0, 100, 50, 1, '%'), R('cy', 'Light down', 0, 100, 20, 1, '%')],
    (img, p) => {
      const { width: w, height: h, data: d } = img;
      const lx = (num(p, 'cx') / 100) * w;
      const ly = (num(p, 'cy') / 100) * h;
      const th = num(p, 'threshold');
      const bright = new Float32Array(w * h);
      for (let i = 0, j = 0; j < bright.length; i += 4, j++) bright[j] = Math.max(0, lum(d[i], d[i + 1], d[i + 2]) - th) / (255 - th + 1);
      const L = num(p, 'length') / 100;
      const n = 28;
      const col = hexRgb(str(p, 'color'));
      const k = (num(p, 'intensity') / 100) * 3;
      // march from each pixel toward the light, gathering brightness
      return perPixel(img, (r, g, b, x, y, o) => {
        let acc = 0;
        let wt = 1;
        for (let s = 0; s < n; s++) {
          const t = (s / n) * L;
          const sx = Math.round(x + (lx - x) * t);
          const sy = Math.round(y + (ly - y) * t);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) break;
          acc += bright[sy * w + sx] * wt;
          wt *= 0.96;
        }
        const v = (acc / n) * k * 255;
        o[0] = 255 - ((255 - r) * (255 - clamp((v * col[0]) / 255, 0, 255))) / 255;
        o[1] = 255 - ((255 - g) * (255 - clamp((v * col[1]) / 255, 0, 255))) / 255;
        o[2] = 255 - ((255 - b) * (255 - clamp((v * col[2]) / 255, 0, 255))) / 255;
      });
    },
  ),
  filter(
    'texture',
    'paper',
    'Paper texture',
    'Prints the photo on textured paper with fibres and a warm tone.',
    [R('roughness', 'Roughness', 0, 100, 50, 1, '%'), R('fibres', 'Fibres', 0, 100, 40, 1, '%'), C('tint', 'Paper colour', '#f3ead7'), R('tintAmount', 'Paper tone', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const rough = num(p, 'roughness') / 100;
      const fib = num(p, 'fibres') / 100;
      const t = hexRgb(str(p, 'tint'));
      const tk = num(p, 'tintAmount') / 100;
      const s1 = px(3, ctx.unit);
      const s2 = px(40, ctx.unit);
      return perPixel(img, (r, g, b, x, y, o) => {
        const tex = (fbm(x, y, s1, ctx.seed, 3) - 0.5) * rough * 50;
        // long thin fibres: stretched noise
        const f = valueNoise(x * 0.15, y, s1 * 0.6, ctx.seed + 3);
        const fibre = f > 0.82 ? (f - 0.82) * fib * 140 : 0;
        const blot = (fbm(x, y, s2, ctx.seed + 9, 2) - 0.5) * rough * 16;
        const m = (c: number, tc: number) => (c * (255 - (255 - tc) * tk)) / 255 + tex + fibre + blot;
        o[0] = m(r, t[0]);
        o[1] = m(g, t[1]);
        o[2] = m(b, t[2]);
      });
    },
  ),
  filter(
    'texture',
    'canvas',
    'Canvas texture',
    'Woven canvas showing through, like a painting print.',
    [R('scale', 'Weave size', 2, 12, 4, 0.5, 'px'), R('strength', 'Strength', 0, 100, 50, 1, '%')],
    (img, p, ctx) => {
      const s = px(num(p, 'scale'), ctx.unit, 1.5);
      const k = (num(p, 'strength') / 100) * 40;
      return perPixel(img, (r, g, b, x, y, o) => {
        const u = x / s;
        const v = y / s;
        // over-under weave: horizontal and vertical threads alternate per cell
        const cell = (Math.floor(u) + Math.floor(v)) % 2;
        const thread = cell ? Math.sin((v % 1) * Math.PI) : Math.sin((u % 1) * Math.PI);
        const n = (hash2(Math.floor(u * 3), Math.floor(v * 3), ctx.seed) - 0.5) * 0.4;
        const t = (thread - 0.6 + n) * k;
        o[0] = r + t;
        o[1] = g + t;
        o[2] = b + t;
      });
    },
  ),
  filter(
    'texture',
    'emboss',
    'Emboss',
    'Looks pressed into metal or paper, lit from one side.',
    [R('angle', 'Light direction', 0, 360, 135, 1, '°'), R('depth', 'Depth', 0, 300, 100, 1, '%'), T('color', 'Keep colour', false)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(0.8, ctx.unit, 0.5));
      const a = (num(p, 'angle') * Math.PI) / 180;
      const dx = Math.cos(a) * Math.max(1, ctx.unit);
      const dy = Math.sin(a) * Math.max(1, ctx.unit);
      const k = num(p, 'depth') / 100;
      const keep = bool(p, 'color');
      const at = (x: number, y: number) => g[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
      return perPixel(img, (r, gg, b, x, y, o) => {
        const v = 128 + (at(x - dx, y - dy) - at(x + dx, y + dy)) * k * 2;
        if (keep) {
          const f = v / 128;
          o[0] = r * f;
          o[1] = gg * f;
          o[2] = b * f;
        } else o[0] = o[1] = o[2] = v;
      });
    },
  ),
  filter(
    'texture',
    'spotlight',
    'Spotlight',
    'A pool of light on one spot, with the rest falling into darkness.',
    [R('radius', 'Light size', 5, 100, 35, 1, '%'), R('ambient', 'Darkness around', 0, 100, 70, 1, '%'), R('soft', 'Softness', 5, 100, 50, 1, '%'), C('color', 'Light colour', '#fff4e0'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const cx = (num(p, 'cx') / 100) * w;
      const cy = (num(p, 'cy') / 100) * h;
      const R0 = (num(p, 'radius') / 100) * Math.max(w, h) * 0.6;
      const amb = 1 - num(p, 'ambient') / 100;
      const soft = num(p, 'soft') / 100;
      const col = hexRgb(str(p, 'color'));
      return perPixel(img, (r, g, b, x, y, o) => {
        const d = Math.hypot(x - cx, y - cy) / R0;
        const t = clamp((1 - d) / Math.max(0.05, soft), 0, 1);
        const lit = amb + (1.15 - amb) * t * t;
        o[0] = r * lit * (1 - t * 0.15 + (t * 0.15 * col[0]) / 255);
        o[1] = g * lit * (1 - t * 0.15 + (t * 0.15 * col[1]) / 255);
        o[2] = b * lit * (1 - t * 0.15 + (t * 0.15 * col[2]) / 255);
      });
    },
  ),
  filter(
    'texture',
    'chromatic-aberration',
    'Lens fringing',
    'Coloured fringes that grow toward the edges, like a cheap or vintage lens.',
    [R('amount', 'Amount', 0, 100, 50, 1, '%'), T('blur', 'Soft edges', true)],
    (img, p) => {
      const { width: w, height: h } = img;
      const src = cloneImg(img);
      const k = (num(p, 'amount') / 100) * 0.06;
      const soft = bool(p, 'blur');
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, g, _b, x, y, o) => {
        const dx = x - w / 2;
        const dy = y - h / 2;
        const r2 = (dx * dx + dy * dy) / ((w * w + h * h) / 4);
        const s = k * r2;
        sample(src, w / 2 + dx * (1 + s), h / 2 + dy * (1 + s), c);
        o[0] = c[0];
        if (soft) {
          sample(src, w / 2 + dx * (1 + s * 0.5), h / 2 + dy * (1 + s * 0.5), c);
          o[1] = (g + c[1]) / 2;
        } else o[1] = g;
        sample(src, w / 2 + dx * (1 - s), h / 2 + dy * (1 - s), c);
        o[2] = c[2];
      });
    },
  ),
  filter(
    'texture',
    'rain',
    'Rain',
    'Falling rain streaks over the scene, with a slightly misty, wet look.',
    [R('density', 'Amount', 0, 100, 50, 1, '%'), R('angle', 'Slant', -45, 45, 12, 1, '°'), R('length', 'Streak length', 5, 80, 25, 1, 'px'), R('mist', 'Mist', 0, 100, 30, 1, '%'), R('seed', 'Variation', 1, 50, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const mist = num(p, 'mist') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        o[0] = r + (200 - r) * mist * 0.25;
        o[1] = g + (205 - g) * mist * 0.25;
        o[2] = b + (215 - b) * mist * 0.25;
      });
      const rand = rng(num(p, 'seed') * 7);
      const count = Math.round((num(p, 'density') / 100) * (w * h) / (ctx.unit * ctx.unit * 900));
      const a = (num(p, 'angle') * Math.PI) / 180;
      const L = px(num(p, 'length'), ctx.unit);
      for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const l = L * (0.5 + rand());
        drawLine(img, x, y, x + Math.sin(a) * l, y + Math.cos(a) * l, Math.max(0.6, ctx.unit * 0.8), [225, 230, 240], 0.25 + rand() * 0.25);
      }
      return img;
    },
  ),
];
