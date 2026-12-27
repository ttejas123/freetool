/* Cinematic colour grading: teal & orange, bleach bypass, day for night, film looks, flares, bars. */
import { AMOUNT, C, R, S, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurPlane, bool, clamp, cloneImg, hexRgb, lum, mixInto, num, perPixel, px, rgbHsl, smooth, str } from '../util';

const sCurve = (v: number, k: number) => {
  const x = Math.min(1, Math.max(0, v / 255));
  const y = x < 0.5 ? 0.5 * Math.pow(2 * x, k) : 1 - 0.5 * Math.pow(2 * (1 - x), k);
  return y * 255;
};

export const CINEMATIC: FilterDef[] = [
  filter(
    'cinematic',
    'teal-orange',
    'Teal & orange',
    'The blockbuster look: teal shadows, warm orange skin and highlights.',
    [R('strength', 'Strength', 0, 100, 60, 1, '%'), R('contrast', 'Contrast', 0, 100, 30, 1, '%'), T('skin', 'Protect skin', true)],
    (img, p) => {
      const k = num(p, 'strength') / 100;
      const ct = 1 + (num(p, 'contrast') / 100) * 0.8;
      const protect = bool(p, 'skin');
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b) / 255;
        let skin = 0;
        if (protect) {
          const [h, s] = rgbHsl(r, g, b);
          skin = smooth(0.12, 0.02, Math.abs(h - 0.07)) * smooth(0.1, 0.3, s);
        }
        const t = k * (1 - skin * 0.7);
        // shadows toward teal, highlights toward orange
        const sh = (1 - l) * t;
        const hl = l * t;
        o[0] = sCurve(r + (-30 * sh + 40 * hl), ct);
        o[1] = sCurve(g + (15 * sh + 8 * hl), ct);
        o[2] = sCurve(b + (35 * sh - 45 * hl), ct);
      });
    },
  ),
  filter(
    'cinematic',
    'bleach-bypass',
    'Bleach bypass',
    'Gritty war-film look: silvery, low colour and harsh contrast.',
    [R('silver', 'Silver', 0, 100, 60, 1, '%'), R('contrast', 'Contrast', 0, 100, 50, 1, '%')],
    (img, p) => {
      const s = num(p, 'silver') / 100;
      const ct = 1 + (num(p, 'contrast') / 100) * 1.5;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        // overlay of the grey copy over the colour, then remove some colour
        const ov = (c: number) => {
          const a = c / 255;
          const m = l / 255;
          const v = a < 0.5 ? 2 * a * m : 1 - 2 * (1 - a) * (1 - m);
          return v * 255;
        };
        const mix = (c: number) => sCurve(c + (ov(c) - c) * s, ct);
        const R1 = mix(r);
        const G1 = mix(g);
        const B1 = mix(b);
        const l2 = lum(R1, G1, B1);
        o[0] = l2 + (R1 - l2) * (1 - s * 0.6);
        o[1] = l2 + (G1 - l2) * (1 - s * 0.6);
        o[2] = l2 + (B1 - l2) * (1 - s * 0.6);
      });
    },
  ),
  filter(
    'cinematic',
    'day-for-night',
    'Day for night',
    'Turns a daytime shot into moonlit night, the old Hollywood trick.',
    [R('dark', 'Darkness', 0, 100, 60, 1, '%'), R('blue', 'Moonlight blue', 0, 100, 70, 1, '%'), T('glow', 'Keep bright lights', true)],
    (img, p) => {
      const dk = 1 - (num(p, 'dark') / 100) * 0.75;
      const bl = num(p, 'blue') / 100;
      const keep = bool(p, 'glow');
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        const grey = l * 0.6 + (r + g + b) * 0.4 / 3;
        const lights = keep ? smooth(200, 250, l) : 0;
        const nr = grey * dk * (1 - bl * 0.5);
        const ng = grey * dk * (1 - bl * 0.2);
        const nb = grey * dk * (1 + bl * 0.35) + 10 * bl;
        o[0] = nr + (r - nr) * lights;
        o[1] = ng + (g - ng) * lights;
        o[2] = nb + (b - nb) * lights;
      });
    },
  ),
  filter(
    'cinematic',
    'matrix',
    'Code green',
    'Sickly green cyber look with deep shadows, like a hacker film.',
    [R('green', 'Green', 0, 100, 70, 1, '%'), R('crush', 'Deep shadows', 0, 100, 40, 1, '%')],
    (img, p) => {
      const gk = num(p, 'green') / 100;
      const cr = num(p, 'crush') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b) / 255;
        const v = Math.pow(l, 1 + cr * 1.2) * 255;
        o[0] = r + (v * 0.55 - r) * gk;
        o[1] = g + (v * 1.05 + 8 - g) * gk;
        o[2] = b + (v * 0.5 - b) * gk;
      });
    },
  ),
  filter(
    'cinematic',
    'golden-hour',
    'Golden hour',
    'Warm, glowing sunset light with soft, bright highlights.',
    [R('warmth', 'Warmth', 0, 100, 60, 1, '%'), R('glow', 'Glow', 0, 100, 40, 1, '%'), R('radius', 'Glow size', 5, 80, 30, 1, 'px')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const wk = num(p, 'warmth') / 100;
      const g = new Float32Array(w * h);
      for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = Math.max(0, lum(d[i], d[i + 1], d[i + 2]) - 150);
      const bloom = blurPlane(g, w, h, px(num(p, 'radius'), ctx.unit));
      const gk = (num(p, 'glow') / 100) * 1.6;
      for (let i = 0, j = 0; j < g.length; i += 4, j++) {
        const l = lum(d[i], d[i + 1], d[i + 2]) / 255;
        d[i] = d[i] + 38 * wk * (0.4 + l) + bloom[j] * gk;
        d[i + 1] = d[i + 1] + 14 * wk * (0.3 + l) + bloom[j] * gk * 0.75;
        d[i + 2] = d[i + 2] - 30 * wk * (1 - l * 0.5) + bloom[j] * gk * 0.35;
      }
      return img;
    },
  ),
  filter(
    'cinematic',
    'portrait-film',
    'Portrait film',
    'Soft, flattering film stock: gentle contrast, creamy skin and pastel colour.',
    [R('soft', 'Softness', 0, 100, 50, 1, '%'), R('warm', 'Warm skin', 0, 100, 50, 1, '%'), R('pastel', 'Pastel', 0, 100, 40, 1, '%')],
    (img, p) => {
      const sf = num(p, 'soft') / 100;
      const wm = num(p, 'warm') / 100;
      const ps = num(p, 'pastel') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        const comp = (c: number) => 128 + (c - 128) * (1 - sf * 0.3) + 12 * sf;
        const R1 = comp(r) + 14 * wm;
        const G1 = comp(g) + 5 * wm;
        const B1 = comp(b) - 6 * wm + 6 * ps;
        o[0] = l + (R1 - l) * (1 - ps * 0.35);
        o[1] = l + (G1 - l) * (1 - ps * 0.35);
        o[2] = l + (B1 - l) * (1 - ps * 0.35);
      });
    },
  ),
  filter(
    'cinematic',
    'letterbox',
    'Letterbox',
    'Black bars for a widescreen movie frame.',
    [S('ratio', 'Frame', [['2.39', 'Cinema 2.39:1'], ['1.85', 'Wide 1.85:1'], ['2', 'Univisium 2:1'], ['2.76', 'Ultra 2.76:1']], '2.39'), C('color', 'Bar colour', '#000000'), R('offset', 'Move picture', -50, 50, 0, 1, '%')],
    (img, p) => {
      const { width: w, height: h, data: d } = img;
      const target = parseFloat(str(p, 'ratio', '2.39'));
      const c = hexRgb(str(p, 'color', '#000000'));
      const visH = Math.min(h, Math.round(w / target));
      const bar = (h - visH) / 2;
      const top = Math.round(bar + (num(p, 'offset') / 100) * bar);
      // if the picture is already wider than the frame, add side bars instead
      const visW = Math.min(w, Math.round(h * target));
      const side = Math.round((w - visW) / 2);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const inside = y >= top && y < top + visH && x >= side && x < side + visW;
          if (inside) continue;
          const i = (y * w + x) * 4;
          d[i] = c[0];
          d[i + 1] = c[1];
          d[i + 2] = c[2];
          d[i + 3] = 255;
        }
      return img;
    },
  ),
  filter(
    'cinematic',
    'anamorphic-flare',
    'Anamorphic flare',
    'Long horizontal light streaks across bright spots, like widescreen movie lenses.',
    [R('threshold', 'Brightest only', 150, 252, 228, 1), R('length', 'Streak length', 20, 600, 220, 1, 'px'), R('strength', 'Strength', 0, 200, 90, 1, '%'), C('color', 'Streak colour', '#5aa9ff')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const th = num(p, 'threshold');
      const src = new Float32Array(w * h);
      for (let i = 0, j = 0; j < src.length; i += 4, j++) src[j] = Math.max(0, lum(d[i], d[i + 1], d[i + 2]) - th) / (255 - th + 1);
      // horizontal-only blur by repeated box passes along rows
      const L = Math.max(2, Math.round(px(num(p, 'length'), ctx.unit) / 2));
      const streak = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        const o = y * w;
        let acc = 0;
        const pre = new Float32Array(w + 1);
        for (let x = 0; x < w; x++) pre[x + 1] = acc += src[o + x];
        for (let x = 0; x < w; x++) {
          const a = Math.max(0, x - L);
          const b = Math.min(w, x + L + 1);
          streak[o + x] = (pre[b] - pre[a]) / (2 * L + 1);
        }
      }
      const thin = blurPlane(streak, w, h, Math.max(1, ctx.unit * 1.5));
      const col = hexRgb(str(p, 'color', '#5aa9ff'));
      const k = (num(p, 'strength') / 100) * 9;
      for (let i = 0, j = 0; j < thin.length; i += 4, j++) {
        const v = thin[j] * k;
        d[i] += col[0] * v;
        d[i + 1] += col[1] * v;
        d[i + 2] += col[2] * v;
      }
      return img;
    },
  ),
  filter(
    'cinematic',
    'split-tone',
    'Split tone',
    'One colour in the shadows, another in the highlights.',
    [C('shadow', 'Shadow colour', '#1f6f8b'), C('highlight', 'Highlight colour', '#f2a65a'), R('balance', 'Balance', -100, 100, 0, 1), AMOUNT(60)],
    (img, p) => {
      const orig = cloneImg(img);
      const sc = hexRgb(str(p, 'shadow', '#1f6f8b'));
      const hc = hexRgb(str(p, 'highlight', '#f2a65a'));
      const bal = num(p, 'balance') / 200;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b) / 255;
        const t = clamp(l + bal, 0, 1);
        const sw = (1 - t) * (1 - t);
        const hw = t * t;
        // soft-light style tint keeps brightness
        const tint = (c: number, s: number, hl: number) => c + ((s - 128) * sw + (hl - 128) * hw) * 0.6;
        o[0] = tint(r, sc[0], hc[0]);
        o[1] = tint(g, sc[1], hc[1]);
        o[2] = tint(b, sc[2], hc[2]);
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'cinematic',
    'technicolor',
    'Two-strip colour',
    'Early colour film: rich reds and cyans, with no true blues or greens.',
    [AMOUNT(85), R('contrast', 'Contrast', 0, 100, 30, 1, '%')],
    (img, p) => {
      const orig = cloneImg(img);
      const ct = 1 + num(p, 'contrast') / 100;
      perPixel(img, (r, g, b, _x, _y, o) => {
        // two records: red, and the average of green+blue (cyan)
        const red = r;
        const cyan = (g + b) / 2;
        o[0] = sCurve(red, ct);
        o[1] = sCurve(cyan, ct);
        o[2] = sCurve(cyan, ct);
      });
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
];
