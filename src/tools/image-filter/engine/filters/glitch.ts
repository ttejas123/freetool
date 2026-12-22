/* Digital glitch: RGB shift, scanlines, VHS, pixel sorting, block glitches, CRT, bad signal, bit crush. */
import { R, S, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurPlane, bool, clamp, cloneImg, hash2, lum, num, perPixel, px, rng, sample, str } from '../util';

export const GLITCH: FilterDef[] = [
  filter(
    'glitch',
    'rgb-shift',
    'RGB split',
    'Red, green and blue pulled apart in a direction, like a misaligned screen.',
    [R('distance', 'Distance', 0, 60, 10, 0.5, 'px'), R('angle', 'Direction', 0, 360, 0, 1, '°'), T('green', 'Shift green too', false)],
    (img, p, ctx) => {
      const src = cloneImg(img);
      const d = px(num(p, 'distance'), ctx.unit, 0);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d;
      const g = bool(p, 'green');
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, gg, _b, x, y, o) => {
        sample(src, x - dx, y - dy, c);
        o[0] = c[0];
        if (g) {
          sample(src, x + dy * 0.5, y - dx * 0.5, c);
          o[1] = c[1];
        } else o[1] = gg;
        sample(src, x + dx, y + dy, c);
        o[2] = c[2];
      });
    },
  ),
  filter(
    'glitch',
    'scanlines',
    'Scanlines',
    'Dark horizontal lines of an old TV or arcade screen.',
    [R('spacing', 'Line spacing', 2, 12, 4, 0.5, 'px'), R('dark', 'Darkness', 0, 100, 45, 1, '%'), R('glow', 'Glow', 0, 100, 25, 1, '%'), T('vertical', 'Vertical', false)],
    (img, p, ctx) => {
      const sp = px(num(p, 'spacing'), ctx.unit, 2);
      const dk = num(p, 'dark') / 100;
      const gl = 1 + (num(p, 'glow') / 100) * 0.3;
      const vert = bool(p, 'vertical');
      return perPixel(img, (r, g, b, x, y, o) => {
        const ph = ((vert ? x : y) % sp) / sp;
        const k = (1 - dk * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2))) * gl;
        o[0] = r * k;
        o[1] = g * k;
        o[2] = b * k;
      });
    },
  ),
  filter(
    'glitch',
    'vhs',
    'VHS tape',
    'Worn videotape: colour bleeding sideways, tracking lines and noise.',
    [R('bleed', 'Colour bleed', 0, 100, 50, 1, '%'), R('tracking', 'Tracking lines', 0, 100, 40, 1, '%'), R('noise', 'Noise', 0, 100, 35, 1, '%'), R('seed', 'Variation', 1, 50, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const n = w * h;
      // YIQ-like split: keep sharp brightness, smear colour horizontally
      const Y = new Float32Array(n);
      const I = new Float32Array(n);
      const Q = new Float32Array(n);
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        Y[j] = 0.299 * r + 0.587 * g + 0.114 * b;
        I[j] = 0.596 * r - 0.274 * g - 0.322 * b;
        Q[j] = 0.211 * r - 0.523 * g + 0.312 * b;
      }
      const L = Math.max(1, Math.round(px((num(p, 'bleed') / 100) * 14, ctx.unit, 0)));
      const smear = (pl: Float32Array) => {
        const out = new Float32Array(n);
        for (let y = 0; y < h; y++) {
          let acc = 0;
          for (let x = 0; x < w; x++) {
            acc += pl[y * w + x] - (x - L >= 0 ? pl[y * w + x - L] : pl[y * w]);
            out[y * w + Math.min(w - 1, x + (L >> 2))] = acc / L;
          }
        }
        return out;
      };
      const Is = smear(I);
      const Qs = smear(Q);
      const rand = rng(num(p, 'seed') * 13);
      const tk = num(p, 'tracking') / 100;
      const bands = Array.from({ length: Math.round(tk * 6) }, () => ({ y: rand() * h, hgt: (2 + rand() * 12) * ctx.unit, off: (rand() - 0.5) * 40 * ctx.unit }));
      const nz = num(p, 'noise') / 100;
      const src = cloneImg(img);
      for (let y = 0, i = 0; y < h; y++) {
        let off = Math.sin(y * 0.05 + num(p, 'seed')) * 1.5 * ctx.unit * tk;
        let band = 0;
        for (const b of bands) if (y > b.y && y < b.y + b.hgt) { off += b.off; band = 1; }
        for (let x = 0; x < w; x++, i += 4) {
          const sx = clamp(Math.round(x - off), 0, w - 1);
          const j = y * w + sx;
          const yy = Y[j] + (hash2(x, y, ctx.seed) - 0.5) * 60 * nz + band * 40;
          d[i] = yy + 0.956 * Is[j] + 0.621 * Qs[j];
          d[i + 1] = yy - 0.272 * Is[j] - 0.647 * Qs[j];
          d[i + 2] = yy - 1.106 * Is[j] + 1.703 * Qs[j];
          d[i + 3] = src.data[i + 3];
        }
      }
      return img;
    },
  ),
  filter(
    'glitch',
    'pixel-sort',
    'Pixel sort',
    'Rows of pixels sorted by brightness, giving long melting streaks.',
    [R('low', 'Sort above', 0, 255, 60, 1), R('high', 'Sort below', 0, 255, 220, 1), S('direction', 'Direction', [['horizontal', 'Sideways'], ['vertical', 'Downwards']], 'horizontal'), S('by', 'Sort by', [['brightness', 'Brightness'], ['hue', 'Hue'], ['saturation', 'Saturation']], 'brightness'), T('reverse', 'Reverse', false)],
    (img, p) => {
      const { width: w, height: h, data: d } = img;
      const lo = num(p, 'low');
      const hi = num(p, 'high');
      const vertical = str(p, 'direction') === 'vertical';
      const by = str(p, 'by');
      const rev = bool(p, 'reverse') ? -1 : 1;
      const key = (i: number) => {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        if (by === 'hue') {
          const mx = Math.max(r, g, b);
          const mn = Math.min(r, g, b);
          if (mx === mn) return 0;
          const dd = mx - mn;
          return mx === r ? ((g - b) / dd + 6) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
        }
        if (by === 'saturation') return (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) || 1);
        return lum(r, g, b);
      };
      const lines = vertical ? w : h;
      const len = vertical ? h : w;
      const idx = (a: number, t: number) => (vertical ? t * w + a : a * w + t) * 4;
      for (let a = 0; a < lines; a++) {
        let t = 0;
        while (t < len) {
          // find a run of pixels inside the brightness window
          while (t < len) {
            const l = lum(d[idx(a, t)], d[idx(a, t) + 1], d[idx(a, t) + 2]);
            if (l >= lo && l <= hi) break;
            t++;
          }
          const start = t;
          while (t < len) {
            const l = lum(d[idx(a, t)], d[idx(a, t) + 1], d[idx(a, t) + 2]);
            if (l < lo || l > hi) break;
            t++;
          }
          if (t - start > 1) {
            const run: [number, number, number, number, number][] = [];
            for (let k = start; k < t; k++) {
              const i = idx(a, k);
              run.push([key(i), d[i], d[i + 1], d[i + 2], d[i + 3]]);
            }
            run.sort((x, y) => (x[0] - y[0]) * rev);
            for (let k = start; k < t; k++) {
              const i = idx(a, k);
              const v = run[k - start];
              d[i] = v[1];
              d[i + 1] = v[2];
              d[i + 2] = v[3];
              d[i + 3] = v[4];
            }
          }
        }
      }
      return img;
    },
  ),
  filter(
    'glitch',
    'block-glitch',
    'Data corruption',
    'Blocks of the picture jumped out of place and miscoloured, like a broken video file.',
    [R('blocks', 'Blocks', 1, 80, 20, 1), R('size', 'Block size', 10, 200, 60, 1, 'px'), R('shift', 'Jump distance', 0, 200, 50, 1, 'px'), T('color', 'Wrong colours', true), R('seed', 'Variation', 1, 99, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const src = cloneImg(img).data;
      const rand = rng(num(p, 'seed') * 977);
      const sz = px(num(p, 'size'), ctx.unit, 4);
      const sh = px(num(p, 'shift'), ctx.unit, 0);
      const col = bool(p, 'color');
      for (let b = 0; b < num(p, 'blocks'); b++) {
        const bw = Math.round(sz * (0.5 + rand() * 2));
        const bh = Math.round(sz * (0.15 + rand() * 0.6));
        const x0 = Math.floor(rand() * w);
        const y0 = Math.floor(rand() * h);
        const dx = Math.round((rand() - 0.5) * 2 * sh);
        const dy = Math.round((rand() - 0.5) * sh * 0.3);
        const swap = col ? Math.floor(rand() * 3) : -1;
        for (let y = y0; y < Math.min(h, y0 + bh); y++)
          for (let x = x0; x < Math.min(w, x0 + bw); x++) {
            const sx = clamp(x - dx, 0, w - 1);
            const sy = clamp(y - dy, 0, h - 1);
            const i = (y * w + x) * 4;
            const j = (sy * w + sx) * 4;
            d[i] = src[j + (swap === 0 ? 1 : 0)];
            d[i + 1] = src[j + (swap === 1 ? 2 : 1)];
            d[i + 2] = src[j + (swap === 2 ? 0 : 2)];
          }
      }
      return img;
    },
  ),
  filter(
    'glitch',
    'slice-shift',
    'Slice shift',
    'The picture cut into horizontal strips that slide sideways.',
    [R('slices', 'Slices', 2, 60, 14, 1), R('shift', 'Slide amount', 0, 200, 40, 1, 'px'), T('wrap', 'Wrap around', true), R('seed', 'Variation', 1, 99, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const src = cloneImg(img).data;
      const rand = rng(num(p, 'seed') * 499);
      const n = num(p, 'slices');
      const cuts = Array.from({ length: n - 1 }, () => rand() * h).sort((a, b) => a - b);
      const edges = [0, ...cuts, h];
      const sh = px(num(p, 'shift'), ctx.unit, 0);
      const wrap = bool(p, 'wrap');
      for (let s = 0; s < edges.length - 1; s++) {
        const off = Math.round((rand() - 0.5) * 2 * sh * (rand() < 0.4 ? 0.1 : 1));
        for (let y = Math.floor(edges[s]); y < Math.floor(edges[s + 1]); y++)
          for (let x = 0; x < w; x++) {
            let sx = x - off;
            sx = wrap ? ((sx % w) + w) % w : clamp(sx, 0, w - 1);
            const i = (y * w + x) * 4;
            const j = (y * w + sx) * 4;
            d[i] = src[j];
            d[i + 1] = src[j + 1];
            d[i + 2] = src[j + 2];
            d[i + 3] = src[j + 3];
          }
      }
      return img;
    },
  ),
  filter(
    'glitch',
    'crt',
    'CRT monitor',
    'Old tube monitor: curved glass, red-green-blue phosphor stripes and glow.',
    [R('curve', 'Screen curve', 0, 100, 40, 1, '%'), R('mask', 'Phosphor size', 2, 10, 3, 0.5, 'px'), R('glow', 'Glow', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const src = cloneImg(img);
      const k = (num(p, 'curve') / 100) * 0.25;
      const m = px(num(p, 'mask'), ctx.unit, 2);
      const gl = num(p, 'glow') / 100;
      const c = [0, 0, 0, 0];
      // bloom of the bright parts
      const lp = new Float32Array(w * h);
      for (let i = 0, j = 0; j < lp.length; i += 4, j++) lp[j] = lum(src.data[i], src.data[i + 1], src.data[i + 2]);
      const bloom = blurPlane(lp, w, h, px(6, ctx.unit));
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const nx = (x / w) * 2 - 1;
        const ny = (y / h) * 2 - 1;
        const r2 = nx * nx + ny * ny;
        const sx = ((nx * (1 + k * r2) + 1) / 2) * w;
        const sy = ((ny * (1 + k * r2) + 1) / 2) * h;
        if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) {
          o[0] = o[1] = o[2] = 8;
          return;
        }
        sample(src, sx, sy, c);
        const col = Math.floor(x / (m / 3)) % 3;
        const row = (y % m) / m;
        const line = row < 0.15 ? 0.6 : 1;
        const vig = 1 - r2 * 0.25;
        const b = bloom[clamp(Math.round(sy), 0, h - 1) * w + clamp(Math.round(sx), 0, w - 1)] * gl * 0.4;
        o[0] = (c[0] * (col === 0 ? 1.3 : 0.55) * line + b) * vig;
        o[1] = (c[1] * (col === 1 ? 1.3 : 0.55) * line + b) * vig;
        o[2] = (c[2] * (col === 2 ? 1.3 : 0.55) * line + b) * vig;
      });
    },
  ),
  filter(
    'glitch',
    'bad-signal',
    'Bad signal',
    'Wobbling, wavy picture with interference bars, like a TV losing its signal.',
    [R('wave', 'Wobble', 0, 100, 40, 1, 'px'), R('frequency', 'Wave count', 1, 40, 8, 1), R('bars', 'Interference', 0, 100, 40, 1, '%'), R('noise', 'Snow', 0, 100, 30, 1, '%')],
    (img, p, ctx) => {
      const { height: h } = img;
      const src = cloneImg(img);
      const amp = px(num(p, 'wave'), ctx.unit, 0) * 0.5;
      const fq = num(p, 'frequency');
      const bars = num(p, 'bars') / 100;
      const nz = num(p, 'noise') / 100;
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const off = Math.sin((y / h) * fq * Math.PI * 2) * amp + Math.sin((y / h) * fq * 7.3) * amp * 0.3;
        sample(src, x + off, y, c);
        const bar = 1 + bars * 0.35 * Math.sin((y / h) * 3 * Math.PI * 2 + 1.3);
        const snow = (hash2(x, y, ctx.seed) - 0.5) * 255 * nz;
        o[0] = c[0] * bar + snow;
        o[1] = c[1] * bar + snow;
        o[2] = c[2] * bar + snow;
      });
    },
  ),
  filter(
    'glitch',
    'channel-swap',
    'Channel swap',
    'Swaps the red, green and blue channels for unreal colours.',
    [S('order', 'New order', [['gbr', 'Green, blue, red'], ['brg', 'Blue, red, green'], ['bgr', 'Blue, green, red'], ['rbg', 'Red, blue, green'], ['grb', 'Green, red, blue']], 'brg')],
    (img, p) => {
      const order = str(p, 'order', 'brg');
      const map = order.split('').map((c) => 'rgb'.indexOf(c));
      return perPixel(img, (r, g, b, _x, _y, o) => {
        const v = [r, g, b];
        o[0] = v[map[0]];
        o[1] = v[map[1]];
        o[2] = v[map[2]];
      });
    },
  ),
  filter(
    'glitch',
    'bit-crush',
    'Bit crush',
    'Throws away colour precision and garbles low bits, giving harsh banding and digital junk.',
    [R('bits', 'Bits per colour', 1, 6, 3, 1), R('junk', 'Digital junk', 0, 100, 30, 1, '%'), T('xor', 'Bit pattern', false)],
    (img, p, ctx) => {
      const bits = num(p, 'bits');
      const mask = (0xff << (8 - bits)) & 0xff;
      const junk = num(p, 'junk') / 100;
      const xr = bool(p, 'xor');
      return perPixel(img, (r, g, b, x, y, o) => {
        const n = hash2(x >> 2, y, ctx.seed) < junk * 0.3 ? Math.floor(hash2(x, y >> 1, ctx.seed + 1) * 255) : 0;
        const pat = xr ? (x ^ y) & 0xff & ~mask : 0;
        o[0] = ((r ^ n) & mask) | pat;
        o[1] = ((g ^ (n >> 1)) & mask) | pat;
        o[2] = ((b ^ (n >> 2)) & mask) | pat;
      });
    },
  ),
];
