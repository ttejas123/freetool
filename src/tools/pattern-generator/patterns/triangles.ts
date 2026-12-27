import { SQRT3, poly, range, rng, rotatePts, shrink, triangle, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

const W = 40;
const TH = (W * SQRT3) / 2; // row height of the triangle lattice

/** The up and down triangles of one tile of the triangle lattice (two rows, offset by half). */
const lattice = () => {
  const out: { pts: Pt[]; up: boolean; row: number }[] = [];
  [0, 1].forEach((row) => {
    const y0 = row * TH;
    const y1 = y0 + TH;
    const o = row ? W / 2 : 0;
    out.push({ pts: [[o, y1], [o + W / 2, y0], [o + W, y1]], up: true, row });
    out.push({ pts: [[o + W / 2, y0], [o + W * 1.5, y0], [o + W, y1]], up: false, row });
  });
  return out;
};

/** Half-square triangle in the corner `corner` (0 lower-left, 1 upper-left, 2 upper-right, 3 lower-right). */
const hst = (x: number, y: number, s: number, corner: number) =>
  poly(
    [
      [[x, y], [x, y + s], [x + s, y + s]],
      [[x, y], [x + s, y], [x, y + s]],
      [[x, y], [x + s, y], [x + s, y + s]],
      [[x + s, y], [x + s, y + s], [x, y + s]],
    ][corner] as Pt[],
  );

const hstGrid = (layout: number[][], s: number, slotOf: (i: number, j: number) => number = () => 0) =>
  layout.flatMap((row, j) => row.map((corner, i) => ({ d: hst(i * s, j * s, s, corner), slot: slotOf(i, j) })));

export default definePatterns('triangles', ['triangle', 'triangles', 'geometric'], 0, [
  {
    id: 'tessellation',
    name: 'Triangle tessellation',
    tags: ['mosaic', 'tiling'],
    w: W,
    h: TH * 2,
    slots: 2,
    render: ({ fill }) => lattice().map((t) => fill(poly(t.pts), t.up ? 0 : 1)).join(''),
  },
  {
    id: 'mesh',
    name: 'Triangle mesh',
    tags: ['grid', 'outline', 'isometric'],
    w: W,
    h: TH * 2,
    stroke: 1.5,
    render: ({ line }) => lattice().map((t) => line(poly(t.pts))).join(''),
  },
  {
    id: 'inset',
    name: 'Inset triangles',
    tags: ['gap', 'mosaic'],
    w: W,
    h: TH * 2,
    slots: 2,
    density: true,
    render: ({ fill, k }) => lattice().map((t) => fill(poly(shrink(t.pts, 0.78 * k)), t.up ? 0 : 1)).join(''),
  },
  {
    id: 'arrows',
    name: 'Up arrows',
    tags: ['arrow', 'up', 'small'],
    w: W,
    h: TH * 2,
    density: true,
    render: ({ fill, k }) => lattice().filter((t) => t.up).map((t) => fill(poly(shrink(t.pts, 0.5 * k)))).join(''),
  },
  {
    id: 'bands',
    name: 'Triangle bands',
    tags: ['rows', 'stripes'],
    w: W,
    h: TH * 2,
    slots: 2,
    render: ({ fill }) => lattice().filter((t) => t.up).map((t) => fill(poly(t.pts), t.row)).join(''),
  },
  {
    id: 'kaleidoscope',
    name: 'Kaleidoscope',
    tags: ['mosaic', 'split', 'faceted'],
    w: W,
    h: TH * 2,
    slots: 3,
    render: ({ fill }) =>
      lattice()
        .flatMap((t) => {
          const c = shrink(t.pts, 0)[0];
          return t.pts.map((p, i) => fill(poly([c, p, t.pts[(i + 1) % 3]]), t.up ? i : (i + 1) % 3));
        })
        .join(''),
  },
  {
    id: 'pinwheel',
    name: 'Pinwheel triangles',
    tags: ['half square', 'quilt', 'windmill'],
    w: 40,
    h: 40,
    slots: 2,
    render: ({ fill }) => hstGrid([[0, 1], [3, 2]], 20, (i, j) => (i + j) % 2).map((t) => fill(t.d, t.slot)).join(''),
  },
  {
    id: 'diamond-quilt',
    name: 'Quilt diamonds',
    tags: ['half square', 'quilt', 'diamond'],
    w: 40,
    h: 40,
    render: ({ fill }) => hstGrid([[3, 0], [2, 1]], 20).map((t) => fill(t.d)).join(''),
  },
  {
    id: 'sawtooth',
    name: 'Sawtooth steps',
    tags: ['half square', 'stairs', 'diagonal'],
    w: 20,
    h: 20,
    render: ({ fill }) => fill(hst(0, 0, 10, 0) + hst(10, 0, 10, 0) + hst(0, 10, 10, 0) + hst(10, 10, 10, 0)),
  },
  {
    id: 'flying-geese',
    name: 'Flying geese',
    tags: ['quilt', 'arrow', 'rows'],
    w: 40,
    h: 20,
    slots: 2,
    render: ({ fill }) => fill(poly([[0, 20], [20, 0], [40, 20]])) + fill(poly([[0, 0], [20, 0], [0, 20]]) + poly([[20, 0], [40, 0], [40, 20]]), 1),
  },
  {
    id: 'dotted',
    name: 'Triangle dots',
    tags: ['small', 'scattered', 'offset'],
    w: 30,
    h: 26,
    density: true,
    render: ({ fill, k }) => fill(triangle(15, 13, 10 * k) + triangle(0, 0, 10 * k) + triangle(30, 0, 10 * k) + triangle(0, 26, 10 * k) + triangle(30, 26, 10 * k)),
  },
  {
    id: 'nested',
    name: 'Nested triangles',
    tags: ['concentric', 'outline'],
    w: 48,
    h: 42,
    slots: 3,
    stroke: 1.5,
    render: ({ line }) => [36, 24, 12].map((s, i) => line(triangle(24, 24, s), i)).join(''),
  },
  {
    id: 'confetti',
    name: 'Triangle confetti',
    tags: ['random', 'scattered', 'party'],
    w: 90,
    h: 90,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(11);
      return range(11)
        .map((i) => {
          const cx = r() * 90;
          const cy = r() * 90;
          const s = (6 + r() * 8) * k;
          return fill(poly(rotatePts([[cx, cy - s * 0.6], [cx + s / 2, cy + s * 0.3], [cx - s / 2, cy + s * 0.3]], cx, cy, r() * 360)), i % 3);
        })
        .join('');
    },
  },
  {
    id: 'sierpinski',
    name: 'Sierpinski',
    tags: ['fractal', 'recursive'],
    w: 64,
    h: 32 * SQRT3 + 4,
    render: ({ fill }) => {
      const out: string[] = [];
      const step = (x: number, y: number, s: number, depth: number) => {
        if (!depth) return out.push(poly([[x, y + (s * SQRT3) / 2], [x + s / 2, y], [x + s, y + (s * SQRT3) / 2]]));
        const h = (s * SQRT3) / 4;
        step(x + s / 4, y, s / 2, depth - 1);
        step(x, y + h, s / 2, depth - 1);
        step(x + s / 2, y + h, s / 2, depth - 1);
      };
      step(0, 2, 64, 3);
      return fill(out.join(''));
    },
  },
  {
    id: 'bunting',
    name: 'Bunting',
    tags: ['flags', 'party', 'garland'],
    w: 40,
    h: 44,
    slots: 3,
    stroke: 1.5,
    render: ({ fill, line }) => line('M0 6H40', 2) + fill(poly([[2, 6], [18, 6], [10, 26]]), 0) + fill(poly([[22, 6], [38, 6], [30, 26]]), 1),
  },
  {
    id: 'bowties',
    name: 'Bowties',
    tags: ['hourglass', 'offset'],
    w: 40,
    h: 48,
    density: true,
    render: ({ fill, k }) => {
      const tie = (cx: number, cy: number) => {
        const a = 14 * k;
        const b = 8 * k;
        return poly([[cx - a, cy - b], [cx, cy], [cx - a, cy + b]]) + poly([[cx + a, cy - b], [cx, cy], [cx + a, cy + b]]);
      };
      return fill(tie(20, 12) + tie(0, 36) + tie(40, 36));
    },
  },
  {
    id: 'shark-teeth',
    name: 'Shark teeth',
    tags: ['sawtooth', 'border', 'rows'],
    w: 40,
    h: 48,
    slots: 2,
    render: ({ fill }) => fill(poly([[0, 24], [10, 6], [20, 24], [30, 6], [40, 24]])) + fill(poly([[0, 24], [40, 24], [30, 42], [20, 24], [10, 42]]), 1),
  },
  {
    id: 'outlines',
    name: 'Triangle outlines',
    tags: ['outline', 'line art'],
    w: W,
    h: TH * 2,
    stroke: 1.5,
    density: true,
    render: ({ line, k }) => lattice().filter((t) => t.up).map((t) => line(poly(shrink(t.pts, 0.62 * k)))).join(''),
  },
]);
