import { SQRT3, circle, ngon, ngonPts, poly, seg, star, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Flat-top hexagon. */
const hex = (cx: number, cy: number, r: number) => ngon(cx, cy, r, 6, 0);

/** Centres of a honeycomb tile for hexagons of radius r: tile is 3r × √3·r. */
const comb = (r: number): Pt[] => [[0, 0], [1.5 * r, (SQRT3 * r) / 2]];

const R = 12;
const CW = 3 * R;
const CH = SQRT3 * R;

export default definePatterns('hexagons', ['hexagon', 'hexagons', 'honeycomb', 'hex', 'geometric'], 9, [
  {
    id: 'honeycomb',
    name: 'Honeycomb',
    tags: ['bee', 'outline', 'cells'],
    w: CW,
    h: CH,
    stroke: 1.5,
    render: ({ line }) => line(comb(R).map(([x, y]) => hex(x, y, R)).join('')),
  },
  {
    id: 'three-tone',
    name: 'Three-tone hexagons',
    tags: ['mosaic', 'tiles', 'filled'],
    w: CW,
    h: 3 * CH,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      let out = '';
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 3; j++) out += fill(hex(1.5 * R * i, (CH / 2) * i + CH * j, R * Math.min(1, 0.92 * k)), (((i - j) % 3) + 3) % 3);
      return out;
    },
  },
  {
    id: 'hex-dots',
    name: 'Hex dots',
    tags: ['dots', 'honeycomb'],
    w: CW,
    h: CH,
    density: true,
    render: ({ fill, k }) => fill(comb(R).map(([x, y]) => circle(x, y, 3 * k)).join('')),
  },
  {
    id: 'nested',
    name: 'Nested hexagons',
    tags: ['concentric', 'outline'],
    w: 48,
    h: 16 * SQRT3,
    slots: 3,
    stroke: 1.2,
    render: ({ line }) => [14, 9, 4].map((r, i) => line(comb(16).map(([x, y]) => hex(x, y, r)).join(''), i)).join(''),
  },
  {
    id: 'flowers',
    name: 'Hex flowers',
    tags: ['clusters', 'rosette'],
    w: 60,
    h: 30 * SQRT3,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = 4.6 * k;
      const cluster = (cx: number, cy: number) => ({
        mid: hex(cx, cy, r),
        ring: ngonPts(cx, cy, SQRT3 * 4.6, 6, 30).map(([x, y]) => hex(x, y, r)).join(''),
      });
      const a = cluster(0, 0);
      const b = cluster(30, 15 * SQRT3);
      return fill(a.ring + b.ring) + fill(a.mid + b.mid, 1);
    },
  },
  {
    id: 'split',
    name: 'Split hexagons',
    tags: ['triangles', 'faceted'],
    w: CW,
    h: CH,
    slots: 2,
    render: ({ fill }) =>
      comb(R)
        .map(([x, y]) => {
          const p = ngonPts(x, y, R, 6, 0);
          return [0, 1, 2, 3, 4, 5].map((i) => fill(poly([[x, y], p[i], p[(i + 1) % 6]]), i % 2)).join('');
        })
        .join(''),
  },
  {
    id: 'stars',
    name: 'Hex stars',
    tags: ['star', 'hexagram'],
    w: 48,
    h: 16 * SQRT3,
    slots: 2,
    stroke: 1.2,
    render: ({ line, fill }) => line(comb(16).map(([x, y]) => hex(x, y, 16)).join('')) + fill(comb(16).map(([x, y]) => star(x, y, 9, 5.2, 6)).join(''), 1),
  },
  {
    id: 'cells',
    name: 'Honeycomb cells',
    tags: ['gap', 'filled', 'bee'],
    w: CW,
    h: CH,
    density: true,
    render: ({ fill, k }) => fill(comb(R).map(([x, y]) => hex(x, y, R * Math.min(1, 0.82 * k))).join('')),
  },
  {
    id: 'vertex-dots',
    name: 'Hex grid and nodes',
    tags: ['graph', 'network', 'outline'],
    w: CW,
    h: CH,
    slots: 2,
    stroke: 1,
    density: true,
    render: ({ line, fill, k }) =>
      line(comb(R).map(([x, y]) => hex(x, y, R)).join('')) + fill(comb(R).flatMap(([x, y]) => ngonPts(x, y, R, 6, 0).map(([a, b]) => circle(a, b, 1.8 * k))).join(''), 1),
  },
  {
    id: 'molecules',
    name: 'Molecules',
    tags: ['chemistry', 'science', 'bonds'],
    w: 3 * 16,
    h: SQRT3 * 16,
    slots: 2,
    stroke: 1.2,
    render: ({ line }) => {
      const r = 16;
      const centres = comb(r);
      const bonds = centres
        .flatMap(([x, y]) => [0, 120, 240].map((deg) => {
          const a = (deg * Math.PI) / 180;
          return seg(x + Math.cos(a) * 5, y + Math.sin(a) * 5, x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 5));
        }))
        .join('');
      // atoms sit on both ends of every bond (the honeycomb's two vertex sets)
      const atoms = centres.flatMap(([x, y]) => [ngon(x, y, 5, 6, 0), ngon(x + r, y, 5, 6, 0)]).join('');
      return line(bonds, 1, { mult: 0.8 }) + line(atoms);
    },
  },
  {
    id: 'bubbles',
    name: 'Hex bubbles',
    tags: ['circles', 'cells'],
    w: CW,
    h: CH,
    slots: 2,
    stroke: 1.2,
    density: true,
    render: ({ line, fill, k }) => line(comb(R).map(([x, y]) => hex(x, y, R)).join('')) + fill(comb(R).map(([x, y]) => circle(x, y, 6 * k)).join(''), 1),
  },
  {
    id: 'double',
    name: 'Double honeycomb',
    tags: ['outline', 'parallel'],
    w: 3 * 14,
    h: SQRT3 * 14,
    slots: 2,
    stroke: 1,
    render: ({ line }) => line(comb(14).map(([x, y]) => hex(x, y, 14)).join('')) + line(comb(14).map(([x, y]) => hex(x, y, 10.5)).join(''), 1),
  },
  {
    id: 'pointy',
    name: 'Pointy hex tiles',
    tags: ['tiles', 'gap', 'filled'],
    w: SQRT3 * 12,
    h: 36,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = 12 * Math.min(1, 0.88 * k);
      return fill(ngon(0, 0, r, 6, 30)) + fill(ngon((SQRT3 * 12) / 2, 18, r, 6, 30), 1);
    },
  },
]);
