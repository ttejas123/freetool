/* Painting effects: oil, watercolour, Kuwahara, impressionist, pointillism, gouache, cartoon… */
import { C, R, S, filter } from '../define';
import type { FilterDef, Img } from '../types';
import { blurImg, blurPlane, clamp, cloneImg, dilate, drawLine, fbm, fillCircle, grayOf, hash2, hexRgb, hslRgb, integral, lum, makeImg, num, perPixel, px, quant, rgbHsl, rng, sample, smooth, sobel, str, voronoi } from '../util';

/** Kuwahara filter: each pixel takes the mean of whichever of its four quadrants is calmest. */
export const kuwahara = (img: Img, r: number): Img => {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const ch = [0, 1, 2].map((c) => {
    const pl = new Float32Array(n);
    for (let i = c, j = 0; j < n; i += 4, j++) pl[j] = d[i];
    return integral(pl, w, h);
  });
  const g = integral(grayOf(img), w, h);
  const out = cloneImg(img);
  const o = out.data;
  const R0 = Math.max(1, Math.round(r));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const quads: [number, number, number, number][] = [
        [x - R0, y - R0, x, y],
        [x, y - R0, x + R0, y],
        [x - R0, y, x, y + R0],
        [x, y, x + R0, y + R0],
      ];
      let best = 0;
      let bv = Infinity;
      for (let q = 0; q < 4; q++) {
        const [a, b, c, e] = quads[q];
        const s = g(a, b, c, e);
        const v = s.sq / s.n - (s.sum / s.n) ** 2;
        if (v < bv) { bv = v; best = q; }
      }
      const [a, b, c, e] = quads[best];
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const s = ch[k](a, b, c, e);
        o[i + k] = s.sum / s.n;
      }
    }
  return out;
};

export const ARTISTIC: FilterDef[] = [
  filter(
    'artistic',
    'oil-paint',
    'Oil paint',
    'Thick oil paint: each area takes its most common colour, like dabs of a brush.',
    [R('radius', 'Brush size', 1, 12, 4, 1, 'px'), R('levels', 'Paint shades', 4, 40, 18, 1)],
    (img, p, ctx) => {
      const { width: w, height: h, data: d } = img;
      const r = Math.max(1, Math.round(px(num(p, 'radius'), ctx.unit)));
      const L = num(p, 'levels');
      const stride = Math.max(1, Math.round(r / 4));
      const inten = new Uint8Array(w * h);
      for (let i = 0, j = 0; j < inten.length; i += 4, j++) inten[j] = Math.min(L - 1, Math.floor((lum(d[i], d[i + 1], d[i + 2]) * L) / 256));
      const out = cloneImg(img);
      const o = out.data;
      const cnt = new Int32Array(L);
      const sr = new Float32Array(L);
      const sg = new Float32Array(L);
      const sb = new Float32Array(L);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          cnt.fill(0);
          sr.fill(0);
          sg.fill(0);
          sb.fill(0);
          for (let dy = -r; dy <= r; dy += stride) {
            const yy = clamp(y + dy, 0, h - 1);
            for (let dx = -r; dx <= r; dx += stride) {
              if (dx * dx + dy * dy > r * r) continue;
              const j = yy * w + clamp(x + dx, 0, w - 1);
              const b = inten[j];
              cnt[b]++;
              sr[b] += d[j * 4];
              sg[b] += d[j * 4 + 1];
              sb[b] += d[j * 4 + 2];
            }
          }
          let best = 0;
          for (let k = 1; k < L; k++) if (cnt[k] > cnt[best]) best = k;
          const i = (y * w + x) * 4;
          o[i] = sr[best] / cnt[best];
          o[i + 1] = sg[best] / cnt[best];
          o[i + 2] = sb[best] / cnt[best];
        }
      return out;
    },
  ),
  filter(
    'artistic',
    'watercolor',
    'Watercolour',
    'Soft washes of colour with darker wet edges and paper texture.',
    [R('brush', 'Wash size', 2, 12, 5, 1, 'px'), R('edges', 'Wet edges', 0, 100, 60, 1, '%'), R('paper', 'Paper texture', 0, 100, 50, 1, '%'), R('bleed', 'Colour bleed', 0, 100, 40, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      let out = kuwahara(img, px(num(p, 'brush'), ctx.unit));
      const bl = num(p, 'bleed') / 100;
      if (bl > 0) {
        const soft = blurImg(out, px(4, ctx.unit));
        const d = out.data;
        const s = soft.data;
        for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] += (s[i] - d[i]) * bl * 0.6;
      }
      const g = grayOf(out);
      const { mag } = sobel(blurPlane(g, w, h, px(1, ctx.unit)), w, h);
      const ek = num(p, 'edges') / 100;
      const pk = num(p, 'paper') / 100;
      const cell = px(3, ctx.unit);
      out = perPixel(out, (r, gg, b, x, y, o) => {
        const edge = clamp(mag[y * w + x] / 90, 0, 1) * ek;
        const paper = (fbm(x, y, cell, ctx.seed, 3) - 0.5) * pk;
        // lighten overall (watercolour is transparent), darken at edges, add paper grain
        const lift = 0.85;
        const f = (c: number) => (255 - (255 - c) * lift) * (1 - edge * 0.45) * (1 + paper * 0.25);
        o[0] = f(r);
        o[1] = f(gg);
        o[2] = f(b);
      });
      return out;
    },
  ),
  filter(
    'artistic',
    'kuwahara',
    'Painterly smooth',
    'Smooths areas into flat brush-like patches while keeping edges crisp.',
    [R('radius', 'Brush size', 1, 16, 5, 1, 'px')],
    (img, p, ctx) => kuwahara(img, px(num(p, 'radius'), ctx.unit)),
  ),
  filter(
    'artistic',
    'impressionist',
    'Impressionist',
    'Short visible brush strokes that follow the shapes, like Monet.',
    [R('brush', 'Brush width', 2, 20, 6, 1, 'px'), R('length', 'Stroke length', 4, 60, 18, 1, 'px'), R('jitter', 'Colour variation', 0, 100, 30, 1, '%'), R('seed', 'Variation', 1, 50, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const base = blurImg(img, px(3, ctx.unit));
      const g = blurPlane(grayOf(img), w, h, px(2, ctx.unit));
      const { ang } = sobel(g, w, h, true);
      const bw = px(num(p, 'brush'), ctx.unit);
      const len = px(num(p, 'length'), ctx.unit);
      const jit = num(p, 'jitter') / 100;
      const rand = rng(num(p, 'seed') * 7919);
      const spacing = Math.max(1, bw * 0.7);
      const pts: [number, number][] = [];
      for (let y = 0; y < h; y += spacing) for (let x = 0; x < w; x += spacing) pts.push([x + rand() * spacing, y + rand() * spacing]);
      // shuffle so strokes overlap randomly
      for (let i = pts.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pts[i], pts[j]] = [pts[j], pts[i]];
      }
      const c = [0, 0, 0, 0];
      for (const [x, y] of pts) {
        sample(img, x, y, c);
        const a = (ang ? ang[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)] : 0) + Math.PI / 2;
        const v = (rand() - 0.5) * 60 * jit;
        const col = [c[0] + v, c[1] + v, c[2] + v];
        const l = len * (0.6 + rand() * 0.8);
        const dx = (Math.cos(a) * l) / 2;
        const dy = (Math.sin(a) * l) / 2;
        drawLine(base, x - dx, y - dy, x + dx, y + dy, bw, col, 0.9);
      }
      return base;
    },
  ),
  filter(
    'artistic',
    'pointillism',
    'Pointillism',
    'Painted with thousands of small dots of pure colour, like Seurat.',
    [R('dot', 'Dot size', 2, 16, 5, 1, 'px'), R('density', 'Density', 30, 100, 75, 1, '%'), R('vivid', 'Colour boost', 0, 100, 50, 1, '%'), C('paper', 'Background', '#f6f1e7'), R('seed', 'Variation', 1, 50, 1, 1)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const bg = hexRgb(str(p, 'paper'));
      const out = makeImg(w, h, [bg[0], bg[1], bg[2], 255]);
      const od = out.data;
      for (let i = 3; i < od.length; i += 4) od[i] = img.data[i];
      const r = px(num(p, 'dot'), ctx.unit) / 2;
      const spacing = Math.max(1, (r * 2) / (num(p, 'density') / 100 + 0.35));
      const vivid = num(p, 'vivid') / 100;
      const rand = rng(num(p, 'seed') * 104729);
      const c = [0, 0, 0, 0];
      for (let y = 0; y < h + spacing; y += spacing * 0.866)
        for (let x = 0; x < w + spacing; x += spacing) {
          const xx = x + (rand() - 0.5) * spacing;
          const yy = y + (rand() - 0.5) * spacing;
          sample(img, xx, yy, c);
          const [hh, s, l] = rgbHsl(c[0], c[1], c[2]);
          const col = hslRgb(hh, clamp(s * (1 + vivid), 0, 1), l);
          fillCircle(out, xx, yy, r * (0.75 + rand() * 0.5), col, 1);
        }
      return out;
    },
  ),
  filter(
    'artistic',
    'gouache',
    'Gouache',
    'Opaque, matte flat paint with gentle shape-following brush marks.',
    [R('brush', 'Brush size', 2, 12, 4, 1, 'px'), R('levels', 'Paint mixes', 3, 12, 6, 1), R('vivid', 'Colour boost', 0, 100, 30, 1, '%')],
    (img, p, ctx) => {
      const out = kuwahara(img, px(num(p, 'brush'), ctx.unit));
      const lv = num(p, 'levels');
      const vivid = num(p, 'vivid') / 100;
      return perPixel(out, (r, g, b, x, y, o) => {
        const [hh, s, l] = rgbHsl(r, g, b);
        // soft steps: flat paint areas with gentle transitions instead of hard bands
        const f = l * lv;
        const ql = (Math.floor(f) + smooth(0.3, 0.7, f - Math.floor(f))) / lv;
        const c = hslRgb(hh, clamp(s * (1 + vivid), 0, 1), clamp(ql * 0.92 + 0.05, 0, 1));
        const grain = (hash2(x >> 1, y >> 1, ctx.seed) - 0.5) * 10;
        o[0] = c[0] + grain;
        o[1] = c[1] + grain;
        o[2] = c[2] + grain;
      });
    },
  ),
  filter(
    'artistic',
    'cartoon',
    'Cartoon',
    'Flat colours with bold black outlines, like a comic or animation still.',
    [R('levels', 'Colour steps', 2, 10, 5, 1), R('edge', 'Outline amount', 0, 100, 55, 1, '%'), R('thickness', 'Outline thickness', 0, 4, 1, 0.5, 'px'), R('smooth', 'Smoothing', 1, 10, 4, 1, 'px')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const flat = kuwahara(img, px(num(p, 'smooth'), ctx.unit));
      const lv = num(p, 'levels');
      const g = blurPlane(grayOf(img), w, h, px(1.2, ctx.unit));
      const { mag } = sobel(g, w, h);
      const th = 200 - (num(p, 'edge') / 100) * 170;
      let edges: Float32Array = new Float32Array(w * h);
      for (let i = 0; i < edges.length; i++) edges[i] = mag[i] > th ? 1 : 0;
      edges = dilate(edges, w, h, Math.round(px(num(p, 'thickness'), ctx.unit, 0)));
      return perPixel(flat, (r, gg, b, x, y, o) => {
        const [hh, s, l] = rgbHsl(r, gg, b);
        const c = hslRgb(hh, clamp(s * 1.25, 0, 1), Math.round(l * lv) / lv * 0.9 + 0.06);
        const e = edges[y * w + x];
        o[0] = c[0] * (1 - e) + 18 * e;
        o[1] = c[1] * (1 - e) + 16 * e;
        o[2] = c[2] * (1 - e) + 20 * e;
      });
    },
  ),
  filter(
    'artistic',
    'stained-glass',
    'Stained glass',
    'Pieces of coloured glass joined by dark lead lines.',
    [R('cell', 'Piece size', 10, 120, 40, 1, 'px'), R('lead', 'Lead width', 0, 10, 3, 0.5, 'px'), C('leadColor', 'Lead colour', '#1b1b1f'), R('glow', 'Light through glass', 0, 100, 40, 1, '%'), R('seed', 'Variation', 1, 50, 1, 1)],
    (img, p, ctx) => {
      const cell = px(num(p, 'cell'), ctx.unit, 3);
      const lead = px(num(p, 'lead'), ctx.unit, 0);
      const lc = hexRgb(str(p, 'leadColor'));
      const glow = num(p, 'glow') / 100;
      const seed = num(p, 'seed') * 31;
      const src = blurImg(img, cell * 0.25);
      const c = [0, 0, 0, 0];
      return perPixel(cloneImg(img), (_r, _g, _b, x, y, o) => {
        const v = voronoi(x, y, cell, 0.9, seed);
        sample(src, v.px, v.py, c);
        const [hh, s, l] = rgbHsl(c[0], c[1], c[2]);
        const shine = 1 + glow * 0.35 * (1 - v.d1 / cell);
        const col = hslRgb(hh, clamp(s * 1.3, 0, 1), clamp(l * shine, 0, 0.95));
        const edge = clamp((lead / 2 + 0.5 - (v.d2 - v.d1) / 2) / 1, 0, 1);
        o[0] = col[0] + (lc[0] - col[0]) * edge;
        o[1] = col[1] + (lc[1] - col[1]) * edge;
        o[2] = col[2] + (lc[2] - col[2]) * edge;
      });
    },
  ),
  filter(
    'artistic',
    'palette-knife',
    'Palette knife',
    'Paint smeared along the shapes with a knife, leaving streaky texture.',
    [R('length', 'Smear length', 2, 40, 12, 1, 'px'), R('texture', 'Streaks', 0, 100, 50, 1, '%')],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const g = blurPlane(grayOf(img), w, h, px(3, ctx.unit));
      const { ang } = sobel(g, w, h, true);
      const L = px(num(p, 'length'), ctx.unit);
      const tex = num(p, 'texture') / 100;
      const out = cloneImg(img);
      const o = out.data;
      const c = [0, 0, 0, 0];
      const N = 8;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const a = (ang ? ang[y * w + x] : 0) + Math.PI / 2;
          const dx = Math.cos(a);
          const dy = Math.sin(a);
          let sr = 0;
          let sg = 0;
          let sb = 0;
          for (let k = 0; k < N; k++) {
            const t = (k / (N - 1) - 0.5) * L;
            sample(img, x + dx * t, y + dy * t, c);
            sr += c[0];
            sg += c[1];
            sb += c[2];
          }
          const i = (y * w + x) * 4;
          const streak = (hash2(Math.round(x * dy - y * dx), 0, ctx.seed) - 0.5) * 40 * tex;
          o[i] = quant(sr / N, 24) + streak;
          o[i + 1] = quant(sg / N, 24) + streak;
          o[i + 2] = quant(sb / N, 24) + streak;
        }
      return out;
    },
  ),
  filter(
    'artistic',
    'crayon',
    'Crayon',
    'Waxy crayon on rough paper: bold colour with white specks where the paper shows.',
    [R('grain', 'Paper tooth', 0, 100, 60, 1, '%'), R('angle', 'Stroke angle', 0, 180, 35, 1, '°'), R('pressure', 'Pressure', 0, 100, 60, 1, '%'), S('paper', 'Paper', [['white', 'White'], ['cream', 'Cream'], ['black', 'Black']], 'white')],
    (img, p, ctx) => {
      const paper = { white: [252, 252, 250], cream: [245, 236, 214], black: [24, 22, 26] }[str(p, 'paper', 'white')] ?? [252, 252, 250];
      const grain = num(p, 'grain') / 100;
      const press = num(p, 'pressure') / 100;
      const a = (num(p, 'angle') * Math.PI) / 180;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const u = ctx.unit;
      return perPixel(img, (r, g, b, x, y, o) => {
        const [hh, s, l] = rgbHsl(r, g, b);
        const col = hslRgb(hh, clamp(s * 1.2, 0, 1), Math.round(l * 6) / 6);
        // streaks along the stroke direction + paper tooth
        const along = (x * ca + y * sa) / u;
        const across = (-x * sa + y * ca) / u;
        const streak = fbm(along * 0.15, across * 2.2, 3, ctx.seed, 2);
        const tooth = hash2(Math.floor(x / Math.max(1, u)), Math.floor(y / Math.max(1, u)), ctx.seed + 3);
        const darkness = 1 - l;
        const cover = clamp(press * 0.6 + darkness * 0.6 + (streak - 0.5) * 0.8 - (tooth < grain * 0.5 ? 0.6 : 0), 0, 1);
        o[0] = paper[0] + (col[0] - paper[0]) * cover;
        o[1] = paper[1] + (col[1] - paper[1]) * cover;
        o[2] = paper[2] + (col[2] - paper[2]) * cover;
      });
    },
  ),
];
