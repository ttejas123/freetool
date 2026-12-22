/* Photo basics: automatic fixes, black & white, fade, dehaze, HDR, vignette, soft focus. */
import { AMOUNT, C, CENTER, R, T, filter } from '../define';
import type { FilterDef, Img } from '../types';
import { applyLut, blurImg, blurPlane, bool, clamp, cloneImg, grayOf, hexRgb, lum, lutOf, mixInto, num, perPixel, px, str } from '../util';

/** Value below which `clip` % of pixels fall (and above which, from the top). */
const percentiles = (hist: Uint32Array, total: number, clip: number) => {
  const cut = (total * clip) / 100;
  let lo = 0;
  let hi = 255;
  for (let a = 0; lo < 255 && a + hist[lo] <= cut; lo++) a += hist[lo];
  for (let a = 0; hi > 0 && a + hist[hi] <= cut; hi--) a += hist[hi];
  if (hi <= lo) return [0, 255];
  return [lo, hi];
};

const stretchLuma = (img: Img, clip: number, amount: number) => {
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) hist[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
  const [lo, hi] = percentiles(hist, d.length / 4, clip);
  const k = 255 / (hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const l = lum(d[i], d[i + 1], d[i + 2]);
    const nl = clamp((l - lo) * k, 0, 255);
    // scale the three channels together so hues stay the same
    const f = 1 + (nl / Math.max(1, l) - 1) * amount;
    d[i] *= f;
    d[i + 1] *= f;
    d[i + 2] *= f;
  }
  return img;
};

export const BASIC: FilterDef[] = [
  filter(
    'basic',
    'auto-contrast',
    'Auto contrast',
    'Stretches the darkest and brightest parts to full black and white, keeping colours the same.',
    [R('clip', 'Ignore extremes', 0, 5, 0.5, 0.1, '%', 'Share of the darkest and brightest pixels to ignore'), AMOUNT()],
    (img, p) => stretchLuma(img, num(p, 'clip'), num(p, 'amount') / 100),
  ),
  filter(
    'basic',
    'auto-color',
    'Auto colour',
    'Removes colour casts (like yellow indoor light) and balances each channel.',
    [R('clip', 'Ignore extremes', 0, 5, 0.5, 0.1, '%'), R('balance', 'Cast removal', 0, 100, 80, 1, '%'), AMOUNT()],
    (img, p) => {
      const orig = cloneImg(img);
      const d = img.data;
      const n = d.length / 4;
      // grey world: make the average colour neutral
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = 0; i < d.length; i += 4) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; }
      const avg = (sr + sg + sb) / 3 / n;
      const t = num(p, 'balance') / 100;
      const gains = [sr, sg, sb].map((s) => 1 + (avg / Math.max(1, s / n) - 1) * t);
      for (let i = 0; i < d.length; i += 4) { d[i] *= gains[0]; d[i + 1] *= gains[1]; d[i + 2] *= gains[2]; }
      // then stretch each channel
      const luts = [0, 1, 2].map((c) => {
        const hist = new Uint32Array(256);
        for (let i = c; i < d.length; i += 4) hist[d[i]]++;
        const [lo, hi] = percentiles(hist, n, num(p, 'clip'));
        return lutOf((v) => ((v - lo) * 255) / (hi - lo));
      });
      applyLut(img, luts[0], luts[1], luts[2]);
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'basic',
    'auto-enhance',
    'Auto enhance',
    'One-tap fix: balanced contrast, richer colour and a little crispness.',
    [R('strength', 'Strength', 0, 100, 60, 1, '%'), R('vivid', 'Colour boost', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const s = num(p, 'strength') / 100;
      stretchLuma(img, 0.4, s);
      const v = (num(p, 'vivid') / 100) * 0.8;
      perPixel(img, (r, g, b, _x, _y, o) => {
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const satNow = (mx - mn) / 255;
        const k = 1 + v * (1 - satNow); // vibrance: boost dull colours more
        const l = lum(r, g, b);
        o[0] = l + (r - l) * k;
        o[1] = l + (g - l) * k;
        o[2] = l + (b - l) * k;
      });
      const blur = blurImg(img, px(1.5, ctx.unit));
      const d = img.data;
      const bd = blur.data;
      const a = 0.6 * s;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] += (d[i + c] - bd[i + c]) * a;
      return img;
    },
  ),
  filter(
    'basic',
    'equalize',
    'Equalise',
    'Spreads the tones evenly so details in flat, dull photos stand out.',
    [AMOUNT(70)],
    (img, p) => {
      const orig = cloneImg(img);
      const d = img.data;
      const hist = new Uint32Array(256);
      for (let i = 0; i < d.length; i += 4) hist[Math.round(lum(d[i], d[i + 1], d[i + 2]))]++;
      const cdf = new Float32Array(256);
      let acc = 0;
      for (let i = 0; i < 256; i++) cdf[i] = acc += hist[i];
      const n = d.length / 4;
      const min = cdf.find((v) => v > 0) ?? 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = lum(d[i], d[i + 1], d[i + 2]);
        const nl = ((cdf[Math.round(l)] - min) / Math.max(1, n - min)) * 255;
        const f = nl / Math.max(1, l);
        d[i] = l < 1 ? nl : d[i] * f;
        d[i + 1] = l < 1 ? nl : d[i + 1] * f;
        d[i + 2] = l < 1 ? nl : d[i + 2] * f;
      }
      return mixInto(img, orig, num(p, 'amount') / 100);
    },
  ),
  filter(
    'basic',
    'black-white',
    'Black & white',
    'Black and white with control over how bright each colour becomes, like coloured lens filters.',
    [R('red', 'Reds', -100, 200, 40, 1, '%'), R('green', 'Greens', -100, 200, 40, 1, '%'), R('blue', 'Blues', -100, 200, 20, 1, '%'), R('contrast', 'Contrast', -50, 100, 10, 1, '%')],
    (img, p) => {
      const wr = num(p, 'red') / 100;
      const wg = num(p, 'green') / 100;
      const wb = num(p, 'blue') / 100;
      const sum = wr + wg + wb || 1;
      const c = 1 + num(p, 'contrast') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const v = ((r * wr + g * wg + b * wb) / sum - 128) * c + 128;
        o[0] = o[1] = o[2] = v;
      });
    },
  ),
  filter(
    'basic',
    'fade',
    'Fade',
    'Soft, matte look: lifted blacks, softer whites and quieter colours.',
    [R('lift', 'Lift blacks', 0, 100, 40, 1, '%'), R('soften', 'Soften whites', 0, 100, 20, 1, '%'), R('mute', 'Quieter colour', 0, 100, 30, 1, '%')],
    (img, p) => {
      const lo = num(p, 'lift') * 0.9;
      const hi = 255 - num(p, 'soften') * 0.7;
      const m = 1 - num(p, 'mute') / 100;
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const l = lum(r, g, b);
        const f = (v: number) => lo + ((l + (v - l) * m) / 255) * (hi - lo);
        o[0] = f(r);
        o[1] = f(g);
        o[2] = f(b);
      });
    },
  ),
  filter(
    'basic',
    'dehaze',
    'Dehaze',
    'Cuts through haze, fog and smog and brings back contrast in distant parts.',
    [R('amount', 'Amount', 0, 100, 60, 1, '%'), R('radius', 'Detail size', 5, 60, 20, 1, 'px')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const n = w * h;
      // "dark channel": the darkest of R, G, B, smoothed
      const dark = new Float32Array(n);
      for (let i = 0, j = 0; j < n; i += 4, j++) dark[j] = Math.min(d[i], d[i + 1], d[i + 2]);
      const ds = blurPlane(dark, w, h, px(num(p, 'radius'), ctx.unit));
      // haze colour: average of the haziest 0.5 %
      const idx = Array.from(ds.keys()).sort((a, b) => ds[b] - ds[a]).slice(0, Math.max(1, Math.floor(n * 0.005)));
      const A = [0, 0, 0];
      for (const j of idx) for (let c = 0; c < 3; c++) A[c] += d[j * 4 + c] / idx.length;
      const Am = Math.max(1, (A[0] + A[1] + A[2]) / 3);
      const k = (num(p, 'amount') / 100) * 0.95;
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        const t = Math.max(0.15, 1 - (k * ds[j]) / Am);
        for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] - A[c]) / t + A[c];
      }
      return img;
    },
  ),
  filter(
    'basic',
    'hdr',
    'HDR',
    'Evens out bright skies and dark shadows while making local detail pop.',
    [R('strength', 'Even out', 0, 100, 60, 1, '%'), R('detail', 'Detail', 0, 200, 80, 1, '%'), R('radius', 'Area size', 10, 120, 40, 1, 'px')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const g = grayOf(img);
      const logL = new Float32Array(g.length);
      for (let i = 0; i < g.length; i++) logL[i] = Math.log(g[i] + 1);
      const base = blurPlane(logL, w, h, px(num(p, 'radius'), ctx.unit));
      const comp = 1 - (num(p, 'strength') / 100) * 0.7;
      const det = 1 + num(p, 'detail') / 100;
      const mid = Math.log(128);
      for (let j = 0, i = 0; j < g.length; j++, i += 4) {
        // detail is soft-limited, so strong edges don't get bright or dark halos
        const dd = Math.tanh((logL[j] - base[j]) * det * 2) / 2;
        const nl = Math.exp((base[j] - mid) * comp + mid + dd) - 1;
        const f = nl / Math.max(1, g[j]);
        d[i] *= f;
        d[i + 1] *= f;
        d[i + 2] *= f;
      }
      return img;
    },
  ),
  filter(
    'basic',
    'vignette',
    'Vignette',
    'Darkens (or lightens) the edges to draw the eye to the middle.',
    [R('amount', 'Amount', -100, 100, 60, 1, '%', 'Below zero lightens the edges'), R('size', 'Size', 0, 100, 50, 1, '%'), R('round', 'Roundness', 0, 100, 50, 1, '%'), R('feather', 'Softness', 5, 100, 60, 1, '%'), C('color', 'Colour', '#000000'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const cx = (num(p, 'cx') / 100) * w;
      const cy = (num(p, 'cy') / 100) * h;
      const amt = num(p, 'amount') / 100;
      const col = amt < 0 ? [255, 255, 255] : hexRgb(str(p, 'color', '#000000'));
      const rr = num(p, 'round') / 100;
      // ellipse that follows the picture shape (round = circle)
      const rx = mixNum(w / 2, Math.hypot(w, h) / 2, rr) * (0.5 + num(p, 'size') / 100);
      const ry = mixNum(h / 2, Math.hypot(w, h) / 2, rr) * (0.5 + num(p, 'size') / 100);
      const feather = num(p, 'feather') / 100;
      const a = Math.abs(amt);
      return perPixel(img, (r, g, b, x, y, o) => {
        const dd = Math.hypot((x - cx) / rx, (y - cy) / ry);
        const t = clamp((dd - (1 - feather)) / feather, 0, 1);
        const k = t * t * a;
        o[0] = r + (col[0] - r) * k;
        o[1] = g + (col[1] - g) * k;
        o[2] = b + (col[2] - b) * k;
      });
    },
  ),
  filter(
    'basic',
    'soft-focus',
    'Soft focus',
    'A dreamy glow, like a soft-focus portrait lens. Sharp details stay underneath.',
    [R('radius', 'Glow size', 2, 60, 18, 1, 'px'), R('glow', 'Glow', 0, 100, 50, 1, '%'), T('warm', 'Warm glow', false)],
    (img, p, ctx) => {
      const b = blurImg(img, px(num(p, 'radius'), ctx.unit));
      const d = img.data;
      const bd = b.data;
      const k = num(p, 'glow') / 100;
      const warm = bool(p, 'warm');
      for (let i = 0; i < d.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const a = d[i + c] / 255;
          let s = bd[i + c] / 255;
          if (warm) s = clamp(s * (c === 0 ? 1.08 : c === 2 ? 0.9 : 1), 0, 1);
          const screen = 1 - (1 - a) * (1 - s);
          d[i + c] = (a + (screen - a) * k) * 255;
        }
      }
      return img;
    },
  ),
];

function mixNum(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
