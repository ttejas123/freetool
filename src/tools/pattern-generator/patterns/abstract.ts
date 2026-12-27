import { arc, circle, f, poly, range, rect, rng, sector, seg, square, triangle, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Jittered points on an N×N grid that repeat exactly across tile edges (P[N][j] = P[0][j] + w). */
const periodicPoints = (n: number, size: number, jitter: number, seed: number) => {
  const r = rng(seed);
  const cell = size / n;
  const base = range(n).map(() => range(n).map(() => [(r() - 0.5) * jitter * cell, (r() - 0.5) * jitter * cell] as Pt));
  return (i: number, j: number): Pt => {
    const [dx, dy] = base[((i % n) + n) % n][((j % n) + n) % n];
    return [i * cell + dx, j * cell + dy];
  };
};

/** Two quarter arcs joining edge midpoints of a cell (a Truchet tile). */
const truchet = (x: number, y: number, s: number, flip: boolean) => {
  const h = s / 2;
  return flip
    ? `M${f(x + h)} ${f(y)}A${f(h)} ${f(h)} 0 0 0 ${f(x + s)} ${f(y + h)}M${f(x)} ${f(y + h)}A${f(h)} ${f(h)} 0 0 1 ${f(x + h)} ${f(y + s)}`
    : `M${f(x + h)} ${f(y)}A${f(h)} ${f(h)} 0 0 1 ${f(x)} ${f(y + h)}M${f(x + s)} ${f(y + h)}A${f(h)} ${f(h)} 0 0 0 ${f(x + h)} ${f(y + s)}`;
};

export default definePatterns('abstract', ['abstract', 'geometric', 'modern', 'art'], 33, [
  {
    id: 'truchet',
    name: 'Truchet curves',
    tags: ['arcs', 'maze', 'flow', 'random'],
    w: 80,
    h: 80,
    stroke: 2,
    render: ({ line }) => {
      const r = rng(3);
      return line(range(16).map((i) => truchet((i % 4) * 20, Math.floor(i / 4) * 20, 20, r() > 0.5)).join(''));
    },
  },
  {
    id: 'truchet-triangles',
    name: 'Random triangles',
    tags: ['half square', 'random', 'mosaic'],
    w: 80,
    h: 80,
    slots: 2,
    render: ({ fill }) => {
      const r = rng(19);
      return range(16)
        .map((i) => {
          const x = (i % 4) * 20;
          const y = Math.floor(i / 4) * 20;
          const c = Math.floor(r() * 4);
          const pts: Pt[][] = [
            [[x, y], [x, y + 20], [x + 20, y + 20]],
            [[x, y], [x + 20, y], [x, y + 20]],
            [[x, y], [x + 20, y], [x + 20, y + 20]],
            [[x + 20, y], [x + 20, y + 20], [x, y + 20]],
          ];
          return fill(poly(pts[c]), i % 2);
        })
        .join('');
    },
  },
  {
    id: 'maze',
    name: 'Diagonal maze',
    tags: ['labyrinth', 'random', 'lines'],
    w: 80,
    h: 80,
    stroke: 1.5,
    render: ({ line }) => {
      const r = rng(10);
      return line(range(64).map((i) => {
        const x = (i % 8) * 10;
        const y = Math.floor(i / 8) * 10;
        return r() > 0.5 ? seg(x, y, x + 10, y + 10) : seg(x + 10, y, x, y + 10);
      }).join(''), 0, { cap: 'square' });
    },
  },
  {
    id: 'shapes',
    name: 'Shape mix',
    tags: ['circle', 'square', 'triangle', 'playful'],
    w: 60,
    h: 60,
    slots: 3,
    density: true,
    render: ({ fill, k }) =>
      fill(circle(15, 15, 8 * k)) +
      fill(square(45, 15, 7 * k), 1) +
      fill(triangle(15, 47, 17 * k), 2) +
      fill(circle(45, 45, 8 * k) + circle(45, 45, 4 * k), 0, { evenodd: true }),
  },
  {
    id: 'bauhaus',
    name: 'Bauhaus blocks',
    tags: ['quarter circle', 'mid century', 'random'],
    w: 60,
    h: 60,
    slots: 3,
    render: ({ fill }) => {
      const r = rng(8);
      return range(9)
        .map((i) => {
          const x = (i % 3) * 20;
          const y = Math.floor(i / 3) * 20;
          const type = Math.floor(r() * 3);
          const corner = Math.floor(r() * 4);
          const slot = Math.floor(r() * 3);
          if (type === 2) return fill(circle(x + 10, y + 10, 8), slot);
          if (type === 1) {
            const [cx, cy] = [[x + 10, y], [x + 20, y + 10], [x + 10, y + 20], [x, y + 10]][corner];
            return fill(sector(cx, cy, 0, 10, corner * 90, corner * 90 + 180), slot);
          }
          const [cx, cy] = [[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20]][corner];
          return fill(sector(cx, cy, 0, 20, corner * 90, corner * 90 + 90), slot);
        })
        .join('');
    },
  },
  {
    id: 'composition',
    name: 'Grid composition',
    tags: ['blocks', 'primary', 'lines'],
    w: 80,
    h: 80,
    slots: 4,
    stroke: 2.5,
    render: ({ fill, line }) =>
      fill(rect(30, 0, 25, 25), 1) +
      fill(rect(0, 50, 30, 30), 2) +
      fill(rect(55, 50, 25, 30), 3) +
      line('M0 0V80M0 0H80M30 0V80M0 50H80M55 0V50M30 25H55', 0, { cap: 'square' }),
  },
  {
    id: 'op-squares',
    name: 'Op-art squares',
    tags: ['concentric', 'illusion', 'bands'],
    w: 40,
    h: 40,
    render: ({ fill }) => fill([19, 15, 11, 7, 3].map((h) => square(20, 20, h)).join(''), 0, { evenodd: true }),
  },
  {
    id: 'arcs',
    name: 'Arc segments',
    tags: ['rings', 'rotated', 'random'],
    w: 60,
    h: 60,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(14);
      return range(9)
        .map((i) => {
          const a = Math.floor(r() * 4) * 90;
          return fill(sector((i % 3) * 20 + 10, Math.floor(i / 3) * 20 + 10, 4 * k, 8 * k, a, a + 270), i % 2);
        })
        .join('');
    },
  },
  {
    id: 'split-circles',
    name: 'Split circles',
    tags: ['half', 'two tone', 'rotated'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) =>
      range(4)
        .map((i) => {
          const cx = (i % 2) * 20 + 10;
          const cy = Math.floor(i / 2) * 20 + 10;
          const a = [0, 90, 270, 180][i];
          return fill(sector(cx, cy, 0, 8 * k, a, a + 180)) + fill(sector(cx, cy, 0, 8 * k, a + 180, a + 360), 1);
        })
        .join(''),
  },
  {
    id: 'low-poly',
    name: 'Low poly',
    tags: ['triangles', 'faceted', 'polygon', 'random'],
    w: 80,
    h: 80,
    slots: 4,
    render: ({ fill }) => {
      const p = periodicPoints(4, 80, 0.7, 31);
      const r = rng(77);
      let out = '';
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          out += fill(poly([p(i, j), p(i + 1, j), p(i + 1, j + 1)]), Math.floor(r() * 4));
          out += fill(poly([p(i, j), p(i + 1, j + 1), p(i, j + 1)]), Math.floor(r() * 4));
        }
      return out;
    },
  },
  {
    id: 'kinetic',
    name: 'Kinetic bars',
    tags: ['equaliser', 'rhythm', 'motion'],
    w: 64,
    h: 32,
    density: true,
    render: ({ fill, k }) =>
      fill(range(16).map((i) => {
        const hgt = (6 + 9 * (1 + Math.sin((i / 16) * Math.PI * 2))) * Math.min(1.3, k);
        return rect(i * 4 + 0.8, 16 - hgt / 2, 2.4, hgt);
      }).join('')),
  },
  {
    id: 'network',
    name: 'Network',
    tags: ['nodes', 'connections', 'constellation', 'tech'],
    w: 80,
    h: 80,
    slots: 2,
    stroke: 0.8,
    density: true,
    render: ({ line, fill, k }) => {
      const p = periodicPoints(4, 80, 0.8, 52);
      let edges = '';
      let nodes = '';
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const [x, y] = p(i, j);
          const [ax, ay] = p(i + 1, j);
          const [bx, by] = p(i, j + 1);
          const [cx, cy] = p(i + 1, j + 1);
          edges += seg(x, y, ax, ay) + seg(x, y, bx, by) + ((i + j) % 2 ? seg(x, y, cx, cy) : '');
          nodes += circle(x, y, 2 * k);
        }
      return line(edges) + fill(nodes, 1);
    },
  },
  {
    id: 'corner-rainbows',
    name: 'Corner rainbows',
    tags: ['arcs', 'quarter', 'retro'],
    w: 40,
    h: 40,
    slots: 3,
    stroke: 2,
    render: ({ line }) => [6, 12, 18].map((r, i) => line(arc(0, 0, r, 0, 90) + arc(40, 40, r, 180, 270), i, { cap: 'butt' })).join(''),
  },
  {
    id: 'punched',
    name: 'Punched squares',
    tags: ['cutout', 'holes', 'industrial'],
    w: 40,
    h: 40,
    density: true,
    render: ({ fill, k }) => fill(square(20, 20, 16) + circle(20, 20, 9 * Math.min(1.7, k)), 0, { evenodd: true }),
  },
]);
