/* Geometric distortion: swirl, fisheye, pinch, ripple, waves, kaleidoscope, polar, mirror, tiles, low poly, crystallise. */
import { C, CENTER, R, S, T, filter } from '../define';
import type { FilterDef } from '../types';
import { bool, clamp, cloneImg, fillTriangle, hash2, hexRgb, num, perPixel, px, sample, str, voronoi, warp } from '../util';

const center = (p: Record<string, unknown>, w: number, h: number) => [((p.cx as number) / 100) * w, ((p.cy as number) / 100) * h];

export const DISTORT: FilterDef[] = [
  filter(
    'distort',
    'swirl',
    'Swirl',
    'Twists the picture around a point like water down a drain.',
    [R('angle', 'Twist', -720, 720, 180, 5, '°'), R('radius', 'Radius', 5, 100, 50, 1, '%'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const [cx, cy] = center(p, w, h);
      const R0 = (num(p, 'radius') / 100) * Math.max(w, h) * 0.75;
      const A = (num(p, 'angle') * Math.PI) / 180;
      return warp(img, (x, y, o) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        const t = Math.max(0, 1 - d / R0);
        const a = A * t * t;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        o[0] = cx + dx * ca - dy * sa;
        o[1] = cy + dx * sa + dy * ca;
      });
    },
  ),
  filter(
    'distort',
    'fisheye',
    'Fisheye',
    'Bulges the middle out like an ultra-wide fisheye lens.',
    [R('strength', 'Strength', -100, 100, 60, 1, '%', 'Below zero squeezes inward'), R('radius', 'Radius', 10, 100, 60, 1, '%'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const [cx, cy] = center(p, w, h);
      const R0 = (num(p, 'radius') / 100) * Math.min(w, h) * 0.75;
      const k = num(p, 'strength') / 100;
      return warp(img, (x, y, o) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy) / R0;
        if (d >= 1 || d === 0) {
          o[0] = x;
          o[1] = y;
          return;
        }
        // power curve: <1 magnifies the centre (bulge), >1 shrinks it
        const nd = Math.pow(d, 1 + k * 0.9) / d;
        o[0] = cx + dx * nd;
        o[1] = cy + dy * nd;
      });
    },
  ),
  filter(
    'distort',
    'pinch',
    'Pinch',
    'Pulls everything toward the centre.',
    [R('strength', 'Strength', 0, 100, 50, 1, '%'), R('radius', 'Radius', 10, 100, 60, 1, '%'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const [cx, cy] = center(p, w, h);
      const R0 = (num(p, 'radius') / 100) * Math.min(w, h) * 0.75;
      const k = num(p, 'strength') / 100;
      return warp(img, (x, y, o) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy) / R0;
        if (d >= 1) {
          o[0] = x;
          o[1] = y;
          return;
        }
        const f = Math.pow(Math.sin((Math.PI / 2) * d), -k * 0.8);
        o[0] = cx + dx * Math.min(f, 1 / Math.max(d, 1e-3));
        o[1] = cy + dy * Math.min(f, 1 / Math.max(d, 1e-3));
      });
    },
  ),
  filter(
    'distort',
    'ripple',
    'Ripple',
    'Circular ripples spreading out, like a stone dropped in a pond.',
    [R('amplitude', 'Height', 0, 40, 8, 0.5, 'px'), R('wavelength', 'Wave length', 5, 150, 40, 1, 'px'), R('fade', 'Fade out', 0, 100, 50, 1, '%'), ...CENTER],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const [cx, cy] = center(p, w, h);
      const A = px(num(p, 'amplitude'), ctx.unit, 0);
      const L = px(num(p, 'wavelength'), ctx.unit, 2);
      const fade = num(p, 'fade') / 100;
      const maxD = Math.hypot(w, h) / 2;
      return warp(img, (x, y, o) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy) || 1;
        const off = Math.sin((d / L) * Math.PI * 2) * A * (1 - fade * Math.min(1, d / maxD));
        o[0] = x + (dx / d) * off;
        o[1] = y + (dy / d) * off;
      });
    },
  ),
  filter(
    'distort',
    'waves',
    'Waves',
    'Wavy sine distortion across and down, like a reflection in moving water.',
    [R('ax', 'Sideways wave', 0, 60, 10, 0.5, 'px'), R('ay', 'Up-down wave', 0, 60, 0, 0.5, 'px'), R('length', 'Wave length', 10, 300, 80, 1, 'px')],
    (img, p, ctx) => {
      const ax = px(num(p, 'ax'), ctx.unit, 0);
      const ay = px(num(p, 'ay'), ctx.unit, 0);
      const L = px(num(p, 'length'), ctx.unit, 2);
      return warp(img, (x, y, o) => {
        o[0] = x + Math.sin((y / L) * Math.PI * 2) * ax;
        o[1] = y + Math.sin((x / L) * Math.PI * 2) * ay;
      });
    },
  ),
  filter(
    'distort',
    'kaleidoscope',
    'Kaleidoscope',
    'Mirrored wedges around the centre, like looking through a kaleidoscope.',
    [R('segments', 'Mirrors', 2, 24, 8, 1), R('rotate', 'Turn', 0, 360, 0, 1, '°'), R('zoom', 'Zoom', 50, 300, 100, 1, '%'), ...CENTER],
    (img, p) => {
      const { width: w, height: h } = img;
      const [cx, cy] = center(p, w, h);
      const n = num(p, 'segments');
      const seg = (Math.PI * 2) / n;
      const rot = (num(p, 'rotate') * Math.PI) / 180;
      const z = 100 / num(p, 'zoom');
      return warp(img, (x, y, o) => {
        const dx = x - w / 2;
        const dy = y - h / 2;
        let a = Math.atan2(dy, dx) - rot;
        const r = Math.hypot(dx, dy) * z;
        a = ((a % seg) + seg) % seg;
        if (a > seg / 2) a = seg - a;
        a += rot;
        o[0] = clamp(cx + Math.cos(a) * r, 0, w - 1);
        o[1] = clamp(cy + Math.sin(a) * r, 0, h - 1);
      });
    },
  ),
  filter(
    'distort',
    'polar',
    'Polar',
    'Wraps the picture into a circle (a "tiny planet"), or unwraps a circle into a strip.',
    [S('mode', 'Mode', [['to', 'Tiny planet'], ['from', 'Unwrap']], 'to'), R('rotate', 'Turn', 0, 360, 0, 1, '°'), T('flip', 'Inside out', false)],
    (img, p) => {
      const { width: w, height: h } = img;
      const to = str(p, 'mode') === 'to';
      const rot = (num(p, 'rotate') * Math.PI) / 180;
      const flip = bool(p, 'flip');
      const maxR = Math.min(w, h) / 2;
      return warp(img, (x, y, o) => {
        if (to) {
          const dx = x - w / 2;
          const dy = y - h / 2;
          const a = (Math.atan2(dy, dx) + Math.PI + rot) % (Math.PI * 2);
          const r = Math.hypot(dx, dy) / maxR;
          o[0] = (a / (Math.PI * 2)) * (w - 1);
          o[1] = (flip ? r : 1 - r) * (h - 1);
        } else {
          const a = (x / w) * Math.PI * 2 + rot;
          const r = (flip ? 1 - y / h : y / h) * maxR;
          o[0] = w / 2 + Math.cos(a) * r;
          o[1] = h / 2 + Math.sin(a) * r;
        }
      });
    },
  ),
  filter(
    'distort',
    'mirror',
    'Mirror',
    'Reflects one half onto the other for perfect symmetry.',
    [S('axis', 'Mirror line', [['vertical', 'Down the middle'], ['horizontal', 'Across the middle'], ['both', 'Both (four-way)']], 'vertical'), T('flipSide', 'Use the other half', false), R('position', 'Line position', 10, 90, 50, 1, '%')],
    (img, p) => {
      const { width: w, height: h } = img;
      const axis = str(p, 'axis');
      const other = bool(p, 'flipSide');
      const pos = num(p, 'position') / 100;
      const mx = w * pos;
      const my = h * pos;
      return warp(img, (x, y, o) => {
        let sx = x;
        let sy = y;
        if (axis !== 'horizontal' && (other ? x < mx : x > mx)) sx = 2 * mx - x;
        if (axis !== 'vertical' && (other ? y < my : y > my)) sy = 2 * my - y;
        o[0] = clamp(sx, 0, w - 1);
        o[1] = clamp(sy, 0, h - 1);
      });
    },
  ),
  filter(
    'distort',
    'tiles',
    'Tiles',
    'Cuts the picture into square tiles with gaps, slightly shifted like a mosaic floor.',
    [R('size', 'Tile size', 8, 200, 50, 1, 'px'), R('gap', 'Grout', 0, 20, 3, 0.5, 'px'), R('jitter', 'Shift', 0, 100, 25, 1, '%'), C('grout', 'Grout colour', '#f2efe8')],
    (img, p, ctx) => {
      const src = cloneImg(img);
      const s = px(num(p, 'size'), ctx.unit, 4);
      const g = px(num(p, 'gap'), ctx.unit, 0);
      const jit = (num(p, 'jitter') / 100) * s * 0.15;
      const gc = hexRgb(str(p, 'grout'));
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const tx = Math.floor(x / s);
        const ty = Math.floor(y / s);
        const fx = x - tx * s;
        const fy = y - ty * s;
        if (fx < g / 2 || fy < g / 2 || fx > s - g / 2 || fy > s - g / 2) {
          o[0] = gc[0];
          o[1] = gc[1];
          o[2] = gc[2];
          return;
        }
        const ox = (hash2(tx, ty, ctx.seed) - 0.5) * 2 * jit;
        const oy = (hash2(tx, ty, ctx.seed + 1) - 0.5) * 2 * jit;
        sample(src, x + ox, y + oy, c);
        // small bevel highlight on each tile
        const bev = fx < g / 2 + ctx.unit * 1.5 || fy < g / 2 + ctx.unit * 1.5 ? 1.12 : 1;
        o[0] = clamp(c[0] * bev, 0, 255);
        o[1] = clamp(c[1] * bev, 0, 255);
        o[2] = clamp(c[2] * bev, 0, 255);
      });
    },
  ),
  filter(
    'distort',
    'low-poly',
    'Low poly',
    'Rebuilds the picture from flat-coloured triangles, like 3D game art.',
    [R('size', 'Triangle size', 8, 150, 40, 1, 'px'), R('jitter', 'Irregular', 0, 100, 70, 1, '%'), T('lines', 'Show edges', false)],
    (img, p, ctx) => {
      const { width: w, height: h } = img;
      const s = px(num(p, 'size'), ctx.unit, 4);
      const jit = num(p, 'jitter') / 100;
      const cols = Math.ceil(w / s) + 1;
      const rows = Math.ceil(h / s) + 1;
      const pts: [number, number][] = [];
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= cols; i++) {
          const edgeX = i === 0 || i === cols;
          const edgeY = j === 0 || j === rows;
          const x = i * s + (edgeX ? 0 : (hash2(i, j, ctx.seed) - 0.5) * s * jit);
          const y = j * s + (edgeY ? 0 : (hash2(i, j, ctx.seed + 5) - 0.5) * s * jit);
          pts.push([x, y]);
        }
      const out = cloneImg(img);
      const c = [0, 0, 0, 0];
      const at = (i: number, j: number) => pts[j * (cols + 1) + i];
      const lines = bool(p, 'lines');
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const a = at(i, j);
          const b = at(i + 1, j);
          const cc = at(i, j + 1);
          const d = at(i + 1, j + 1);
          const tris = (i + j) % 2 ? [[a, b, d], [a, d, cc]] : [[a, b, cc], [b, d, cc]];
          for (const [p1, p2, p3] of tris) {
            sample(img, (p1[0] + p2[0] + p3[0]) / 3, (p1[1] + p2[1] + p3[1]) / 3, c);
            const col = lines ? [c[0] * 0.98, c[1] * 0.98, c[2] * 0.98] : c;
            fillTriangle(out, p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], col);
          }
        }
      return out;
    },
  ),
  filter(
    'distort',
    'crystallize',
    'Crystallise',
    'Breaks the picture into irregular flat-coloured crystal cells.',
    [R('size', 'Cell size', 4, 120, 24, 1, 'px'), R('jitter', 'Irregular', 0, 100, 90, 1, '%'), T('edges', 'Dark edges', false)],
    (img, p, ctx) => {
      const src = cloneImg(img);
      const s = px(num(p, 'size'), ctx.unit, 3);
      const jit = num(p, 'jitter') / 100;
      const edges = bool(p, 'edges');
      const c = [0, 0, 0, 0];
      return perPixel(img, (_r, _g, _b, x, y, o) => {
        const v = voronoi(x, y, s, jit, ctx.seed);
        sample(src, v.px, v.py, c);
        const e = edges ? clamp(1 - (v.d2 - v.d1) / Math.max(1, ctx.unit * 1.5), 0, 1) * 0.6 : 0;
        o[0] = c[0] * (1 - e);
        o[1] = c[1] * (1 - e);
        o[2] = c[2] * (1 - e);
      });
    },
  ),
];
