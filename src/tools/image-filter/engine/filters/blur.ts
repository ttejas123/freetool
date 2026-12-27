/* Blur and sharpening: gaussian, motion, zoom, spin, tilt-shift, lens, unsharp mask, median, surface, frosted glass. */
import { CENTER, R, T, filter } from '../define';
import type { FilterDef } from '../types';
import { blurImg, bool, clamp, cloneImg, hash2, num, perPixel, px, sample, smooth } from '../util';

export const BLUR: FilterDef[] = [
  filter(
    'blur',
    'gaussian-blur',
    'Blur',
    'Smooth, even blur over the whole picture.',
    [R('radius', 'Radius', 0, 80, 8, 0.5, 'px')],
    (img, p, ctx) => blurImg(img, px(num(p, 'radius'), ctx.unit, 0)),
    (p) => `blur(${(num(p, 'radius') / 2).toFixed(1)}px)`,
  ),
  filter(
    'blur',
    'motion-blur',
    'Motion blur',
    'Streaks in one direction, as if the camera or subject moved.',
    [R('distance', 'Distance', 1, 150, 30, 1, 'px'), R('angle', 'Direction', 0, 180, 0, 1, '°')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const src = cloneImg(img).data;
      const L = px(num(p, 'distance'), ctx.unit);
      const a = (num(p, 'angle') * Math.PI) / 180;
      const n = Math.min(48, Math.max(3, Math.ceil(L)));
      // whole-pixel offsets along the streak (fast; the many samples hide the rounding)
      const ox = new Int32Array(n);
      const oy = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        const t = (k / (n - 1) - 0.5) * L;
        ox[k] = Math.round(Math.cos(a) * t);
        oy[k] = Math.round(Math.sin(a) * t);
      }
      const d = img.data;
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i += 4) {
          let r = 0;
          let g = 0;
          let b = 0;
          let al = 0;
          for (let k = 0; k < n; k++) {
            const sx = x + ox[k];
            const sy = y + oy[k];
            const j = ((sy < 0 ? 0 : sy >= h ? h - 1 : sy) * w + (sx < 0 ? 0 : sx >= w ? w - 1 : sx)) * 4;
            r += src[j];
            g += src[j + 1];
            b += src[j + 2];
            al += src[j + 3];
          }
          d[i] = r / n;
          d[i + 1] = g / n;
          d[i + 2] = b / n;
          d[i + 3] = al / n;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'zoom-blur',
    'Zoom blur',
    'Rushing streaks out from a point, like zooming the lens during the shot.',
    [R('strength', 'Strength', 0, 100, 30, 1, '%'), ...CENTER],
    (img, p) => {
      const src = cloneImg(img);
      const cx = (num(p, 'cx') / 100) * img.width;
      const cy = (num(p, 'cy') / 100) * img.height;
      const s = (num(p, 'strength') / 100) * 0.35;
      const n = 24;
      const c = [0, 0, 0, 0];
      const d = img.data;
      for (let y = 0, i = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++, i += 4) {
          let r = 0;
          let g = 0;
          let b = 0;
          for (let k = 0; k < n; k++) {
            const t = 1 - (k / n) * s;
            sample(src, cx + (x - cx) * t, cy + (y - cy) * t, c);
            r += c[0];
            g += c[1];
            b += c[2];
          }
          d[i] = r / n;
          d[i + 1] = g / n;
          d[i + 2] = b / n;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'spin-blur',
    'Spin blur',
    'Circular streaks around a centre, like a spinning wheel.',
    [R('angle', 'Spin', 0, 60, 12, 1, '°'), ...CENTER],
    (img, p) => {
      const src = cloneImg(img);
      const cx = (num(p, 'cx') / 100) * img.width;
      const cy = (num(p, 'cy') / 100) * img.height;
      const A = (num(p, 'angle') * Math.PI) / 180;
      const n = 24;
      const c = [0, 0, 0, 0];
      const d = img.data;
      for (let y = 0, i = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++, i += 4) {
          let r = 0;
          let g = 0;
          let b = 0;
          const dx = x - cx;
          const dy = y - cy;
          for (let k = 0; k < n; k++) {
            const t = (k / (n - 1) - 0.5) * A;
            const ct = Math.cos(t);
            const st = Math.sin(t);
            sample(src, cx + dx * ct - dy * st, cy + dx * st + dy * ct, c);
            r += c[0];
            g += c[1];
            b += c[2];
          }
          d[i] = r / n;
          d[i + 1] = g / n;
          d[i + 2] = b / n;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'tilt-shift',
    'Tilt-shift',
    'Blurs the top and bottom so real scenes look like tiny models.',
    [R('position', 'Focus line', 0, 100, 55, 1, '%'), R('band', 'Sharp band', 2, 80, 20, 1, '%'), R('blur', 'Blur', 1, 40, 12, 0.5, 'px'), R('saturation', 'Toy colours', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const blurred = blurImg(img, px(num(p, 'blur'), ctx.unit));
      const h = img.height;
      const pos = (num(p, 'position') / 100) * h;
      const band = ((num(p, 'band') / 100) * h) / 2;
      const sat = 1 + (num(p, 'saturation') / 100) * 0.6;
      const bd = blurred.data;
      const d = img.data;
      for (let y = 0, i = 0; y < h; y++) {
        const t = smooth(band, band + h * 0.25, Math.abs(y - pos));
        for (let x = 0; x < img.width; x++, i += 4) {
          for (let k = 0; k < 3; k++) d[i + k] += (bd[i + k] - d[i + k]) * t;
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          for (let k = 0; k < 3; k++) d[i + k] = l + (d[i + k] - l) * sat;
        }
      }
      return img;
    },
  ),
  filter(
    'blur',
    'lens-blur',
    'Lens blur',
    'Out-of-focus camera blur, where bright spots become round bokeh discs.',
    [R('radius', 'Radius', 1, 40, 10, 0.5, 'px'), R('bokeh', 'Bright discs', 0, 100, 60, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const r = px(num(p, 'radius'), ctx.unit);
      const bk = 1 + (num(p, 'bokeh') / 100) * 3;
      // average in a brighter space so highlights dominate (that makes the discs): precompute once
      const lut = new Float32Array(256);
      for (let v = 0; v < 256; v++) lut[v] = Math.pow(v / 255, bk);
      const n = w * h;
      const P = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        P[0][j] = lut[d[i]];
        P[1][j] = lut[d[i + 1]];
        P[2][j] = lut[d[i + 2]];
      }
      // golden-angle spiral samples fill a disc evenly
      const N = 40;
      const ox = new Int32Array(N);
      const oy = new Int32Array(N);
      for (let k = 0; k < N; k++) {
        const rr = Math.sqrt((k + 0.5) / N) * r;
        const a = k * 2.39996;
        ox[k] = Math.round(Math.cos(a) * rr);
        oy[k] = Math.round(Math.sin(a) * rr);
      }
      const inv = 1 / bk;
      for (let y = 0, i = 0; y < h; y++)
        for (let x = 0; x < w; x++, i += 4) {
          let R0 = 0;
          let G0 = 0;
          let B0 = 0;
          for (let k = 0; k < N; k++) {
            const sx = x + ox[k];
            const sy = y + oy[k];
            const j = (sy < 0 ? 0 : sy >= h ? h - 1 : sy) * w + (sx < 0 ? 0 : sx >= w ? w - 1 : sx);
            R0 += P[0][j];
            G0 += P[1][j];
            B0 += P[2][j];
          }
          d[i] = Math.pow(R0 / N, inv) * 255;
          d[i + 1] = Math.pow(G0 / N, inv) * 255;
          d[i + 2] = Math.pow(B0 / N, inv) * 255;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'unsharp',
    'Sharpen',
    'Unsharp mask: crisper edges and fine detail.',
    [R('amount', 'Amount', 0, 300, 100, 1, '%'), R('radius', 'Radius', 0.5, 10, 1.5, 0.1, 'px'), R('threshold', 'Ignore below', 0, 40, 2, 1, '', 'Skip small differences so noise is not sharpened')],
    (img, p, ctx) => {
      const b = blurImg(img, px(num(p, 'radius'), ctx.unit, 0.5));
      const a = num(p, 'amount') / 100;
      const th = num(p, 'threshold');
      const d = img.data;
      const bd = b.data;
      for (let i = 0; i < d.length; i += 4)
        for (let k = 0; k < 3; k++) {
          const diff = d[i + k] - bd[i + k];
          if (Math.abs(diff) >= th) d[i + k] += diff * a;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'median',
    'Remove specks',
    'Median filter: removes dust, specks and salt-and-pepper noise while keeping edges.',
    [R('radius', 'Radius', 1, 8, 2, 1, 'px')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const src = cloneImg(img).data;
      const r = Math.max(1, Math.round(px(num(p, 'radius'), ctx.unit)));
      const stride = Math.max(1, Math.round(r / 3));
      const d = img.data;
      // take the neighbour with the median brightness: keeps real colours and edges, one selection per pixel
      const L = new Float32Array(w * h);
      for (let j = 0; j < L.length; j++) L[j] = 0.2126 * src[j * 4] + 0.7152 * src[j * 4 + 1] + 0.0722 * src[j * 4 + 2];
      const keys = new Float32Array(512);
      const idx = new Int32Array(512);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let n = 0;
          for (let dy = -r; dy <= r; dy += stride)
            for (let dx = -r; dx <= r; dx += stride) {
              const j = clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1);
              keys[n] = L[j];
              idx[n] = j;
              n++;
            }
          // quickselect the middle element
          const m = n >> 1;
          let lo = 0;
          let hi = n - 1;
          while (lo < hi) {
            const pv = keys[(lo + hi) >> 1];
            let a = lo;
            let b = hi;
            while (a <= b) {
              while (keys[a] < pv) a++;
              while (keys[b] > pv) b--;
              if (a <= b) {
                const tk = keys[a];
                keys[a] = keys[b];
                keys[b] = tk;
                const ti = idx[a];
                idx[a] = idx[b];
                idx[b] = ti;
                a++;
                b--;
              }
            }
            if (m <= b) hi = b;
            else if (m >= a) lo = a;
            else break;
          }
          const i = (y * w + x) * 4;
          const j = idx[m] * 4;
          d[i] = src[j];
          d[i + 1] = src[j + 1];
          d[i + 2] = src[j + 2];
        }
      return img;
    },
  ),
  filter(
    'blur',
    'surface-blur',
    'Smooth skin',
    'Surface blur: smooths flat areas like skin and sky while keeping edges sharp.',
    [R('radius', 'Radius', 1, 12, 4, 1, 'px'), R('threshold', 'Edge protection', 5, 80, 25, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const src = cloneImg(img).data;
      const r = Math.max(1, Math.round(px(num(p, 'radius'), ctx.unit)));
      const stride = Math.max(1, Math.round(r / 3));
      const th = num(p, 'threshold');
      const inv = 1 / (2 * th * th);
      const d = img.data;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          let sw = 0;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          for (let dy = -r; dy <= r; dy += stride)
            for (let dx = -r; dx <= r; dx += stride) {
              const j = (clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)) * 4;
              const dd = (src[j] - src[i]) ** 2 + (src[j + 1] - src[i + 1]) ** 2 + (src[j + 2] - src[i + 2]) ** 2;
              const wt = Math.exp(-dd * inv) * Math.exp(-(dx * dx + dy * dy) / (2 * r * r));
              sw += wt;
              sr += src[j] * wt;
              sg += src[j + 1] * wt;
              sb += src[j + 2] * wt;
            }
          d[i] = sr / sw;
          d[i + 1] = sg / sw;
          d[i + 2] = sb / sw;
        }
      return img;
    },
  ),
  filter(
    'blur',
    'frosted-glass',
    'Frosted glass',
    'Looks like the photo is seen through frosted or rippled bathroom glass.',
    [R('amount', 'Scatter', 1, 40, 8, 0.5, 'px'), T('ribbed', 'Ribbed glass', false)],
    (img, p, ctx) => {
      const src = cloneImg(img);
      const a = px(num(p, 'amount'), ctx.unit);
      const ribbed = bool(p, 'ribbed');
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        let dx = (hash2(x, y, ctx.seed) - 0.5) * 2 * a;
        let dy = (hash2(x, y, ctx.seed + 7) - 0.5) * 2 * a;
        if (ribbed) {
          dx = Math.sin((x / (a * 2.5)) * Math.PI) * a + dx * 0.3;
          dy *= 0.3;
        }
        sample(src, x + dx, y + dy, c);
        o[0] = c[0];
        o[1] = c[1];
        o[2] = c[2];
      });
    },
  ),
];
