import { circle, poly, range, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Zigzag points across width w: n teeth, amplitude a around y. */
const zig = (w: number, y: number, a: number, n: number, phase = 0): Pt[] =>
  range(n * 2 + 1).map((i) => [(w / (n * 2)) * i, y + ((i + phase) % 2 ? -a : a)]);

export default definePatterns('zigzag', ['zigzag', 'zig zag', 'sawtooth', 'sharp'], 25, [
  {
    id: 'lines',
    name: 'Zigzag lines',
    tags: ['classic', 'rows'],
    w: 20,
    h: 12,
    stroke: 1.5,
    render: ({ line }) => line(poly(zig(20, 6, 3, 2), false), 0, { join: 'miter' }),
  },
  {
    id: 'band',
    name: 'Zigzag band',
    tags: ['thick', 'filled'],
    w: 20,
    h: 20,
    density: true,
    render: ({ fill, k }) => {
      const t = 5 * Math.min(2, k);
      const top = zig(20, 6, 4, 2);
      return fill(poly([...top, ...top.map(([x, y]) => [x, y + t] as Pt).reverse()]));
    },
  },
  {
    id: 'tight',
    name: 'Tight zigzag',
    tags: ['small', 'texture'],
    w: 8,
    h: 8,
    stroke: 1,
    render: ({ line }) => line(poly(zig(8, 4, 2, 1), false), 0, { join: 'miter' }),
  },
  {
    id: 'two-tone',
    name: 'Two-tone zigzag',
    tags: ['filled', 'bands', 'alternating'],
    w: 20,
    h: 20,
    slots: 2,
    render: ({ fill }) => {
      const a = zig(20, 5, 3, 2);
      const b = zig(20, 15, 3, 2);
      return fill(poly([...a, ...b.slice().reverse()])) + fill(poly([...b, ...a.map(([x, y]) => [x, y + 20] as Pt).reverse()]), 1);
    },
  },
  {
    id: 'double',
    name: 'Double zigzag',
    tags: ['parallel', 'pairs'],
    w: 24,
    h: 20,
    slots: 2,
    stroke: 1.2,
    render: ({ line }) => line(poly(zig(24, 6, 3, 2), false), 0, { join: 'miter' }) + line(poly(zig(24, 11, 3, 2), false), 1, { join: 'miter' }),
  },
  {
    id: 'nodes',
    name: 'Zigzag nodes',
    tags: ['dots', 'graph', 'vertices'],
    w: 24,
    h: 16,
    slots: 2,
    stroke: 1,
    density: true,
    render: ({ line, fill, k }) => {
      const p = zig(24, 8, 4, 2);
      return line(poly(p, false)) + fill(p.slice(0, -1).map(([x, y]) => circle(x, y, 1.8 * k)).join(''), 1);
    },
  },
  {
    id: 'sawtooth',
    name: 'Sawtooth',
    tags: ['saw', 'ramp', 'asymmetric'],
    w: 16,
    h: 14,
    stroke: 1.5,
    render: ({ line }) => line('M0 10L16 3V10', 0, { join: 'miter' }),
  },
  {
    id: 'lightning',
    name: 'Lightning',
    tags: ['bolt', 'electric', 'irregular'],
    w: 32,
    h: 24,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line('M0 8L6 2L10 7L16 0L22 9L26 4L32 8', 0, { join: 'miter' }) + line('M-16 20L-10 14L-6 19L0 12L6 21L10 16L16 20L22 14L26 19L32 12', 1, { join: 'miter' }),
  },
  {
    id: 'grid',
    name: 'Zigzag grid',
    tags: ['mesh', 'crossing', 'woven'],
    w: 24,
    h: 24,
    slots: 2,
    stroke: 1,
    render: ({ line }) => line(poly(zig(24, 12, 3, 2), false), 0, { join: 'miter' }) + line(poly(zig(24, 12, 3, 2).map(([x, y]) => [y, x] as Pt), false), 1, { join: 'miter' }),
  },
  {
    id: 'square-wave',
    name: 'Square wave',
    tags: ['digital', 'signal', 'stepped'],
    w: 16,
    h: 14,
    stroke: 1.5,
    render: ({ line }) => line('M0 4H4V10H12V4H16', 0, { cap: 'square', join: 'miter' }),
  },
  {
    id: 'diamonds',
    name: 'Zigzag diamonds',
    tags: ['mirrored', 'cells', 'lattice'],
    w: 20,
    h: 12,
    stroke: 1.2,
    render: ({ line }) => line(poly(zig(20, 3, 3, 2), false) + poly(zig(20, 9, 3, 2, 1), false), 0, { join: 'miter' }),
  },
  {
    id: 'rickrack',
    name: 'Rickrack',
    tags: ['trim', 'rounded', 'sewing'],
    w: 20,
    h: 12,
    stroke: 2.5,
    // rounded peaks, steep flanks; the end tangent matches the start so the trim runs on seamlessly
    render: ({ line }) => line('M0 6C1 4 3 2 5 2C8 2 12 10 15 10C17 10 19 8 20 6'),
  },
  {
    id: 'tricolour',
    name: 'Tricolour zigzag',
    tags: ['multi colour', 'stripes'],
    w: 24,
    h: 18,
    slots: 3,
    stroke: 1.5,
    render: ({ line }) => range(3).map((i) => line(poly(zig(24, 3 + i * 6, 2.5, 2), false), i, { join: 'miter' })).join(''),
  },
]);
