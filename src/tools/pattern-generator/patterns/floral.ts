import { SQRT3, circle, ellipse, f, leaf, petal, polar, range, rng, sine } from '../engine/geometry';
import { definePatterns } from './define';

/** n petals around (cx,cy). */
const flower = (cx: number, cy: number, n: number, len: number, wid: number, rot = -90) =>
  range(n).map((i) => petal(cx, cy, len, wid, rot + (360 / n) * i)).join('');

export default definePatterns('floral', ['floral', 'flower', 'flowers', 'botanical', 'nature'], 41, [
  {
    id: 'four-petal',
    name: 'Four-petal flowers',
    tags: ['clover', 'simple'],
    w: 32,
    h: 32,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(flower(16, 16, 4, 9 * k, 3.2 * k, -45)) + fill(circle(16, 16, 2.2 * k), 1),
  },
  {
    id: 'five-petal',
    name: 'Blossoms',
    tags: ['cherry blossom', 'spring', 'offset'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(flower(10, 10, 5, 7.5 * k, 3.4 * k) + flower(30, 30, 5, 7.5 * k, 3.4 * k)) + fill(circle(10, 10, 1.8 * k) + circle(30, 30, 1.8 * k), 1),
  },
  {
    id: 'daisy',
    name: 'Daisies',
    tags: ['meadow', 'thin petals'],
    w: 36,
    h: 36,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(flower(18, 18, 10, 11 * k, 1.6 * k)) + fill(circle(18, 18, 3.4 * k), 1),
  },
  {
    id: 'buds',
    name: 'Flower buds',
    tags: ['stems', 'tulip', 'garden'],
    w: 28,
    h: 40,
    slots: 2,
    stroke: 1.2,
    render: ({ fill, line }) =>
      line('M14 18Q12 26 14 36', 1) + fill(leaf(10, 28, 7, 2.2, 210), 1) + fill(petal(14, 19, 12, 4.6, -90)),
  },
  {
    id: 'sprigs',
    name: 'Leaf sprigs',
    tags: ['branch', 'herb', 'diagonal'],
    w: 40,
    h: 40,
    stroke: 1.2,
    render: ({ fill, line }) =>
      line('M8 34L32 6') + fill([0.25, 0.45, 0.65, 0.85].map((t, i) => {
        const x = 8 + 24 * t;
        const y = 34 - 28 * t;
        const stem = (Math.atan2(-28, 24) * 180) / Math.PI;
        const [lx, ly] = polar(x, y, 4.5, stem + (i % 2 ? 45 : -45));
        return leaf(lx, ly, 9, 2.4, stem + (i % 2 ? 45 : -45));
      }).join('')),
  },
  {
    id: 'vine',
    name: 'Climbing vine',
    tags: ['ivy', 'leaves', 'wave'],
    w: 60,
    h: 40,
    slots: 2,
    stroke: 1.2,
    render: ({ fill, line }) =>
      line(sine(0, 20, 60, 6, 1), 1) +
      fill(leaf(15, 11, 10, 3, -60) + leaf(45, 29, 10, 3, 120) + leaf(4, 17, 7, 2.2, 200) + leaf(34, 23, 7, 2.2, 20)),
  },
  {
    id: 'dot-flowers',
    name: 'Dot flowers',
    tags: ['dots', 'ring', 'simple'],
    w: 30,
    h: 30,
    slots: 2,
    density: true,
    render: ({ fill, k }) =>
      fill(range(6).map((i) => {
        const [x, y] = polar(15, 15, 6 * k, i * 60);
        return circle(x, y, 2.6 * k);
      }).join('')) + fill(circle(15, 15, 2.4 * k), 1),
  },
  {
    id: 'ditsy',
    name: 'Ditsy florals',
    tags: ['scattered', 'tiny', 'liberty', 'random'],
    w: 100,
    h: 100,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(64);
      const items = range(12).map(() => ({ x: r() * 100, y: r() * 100, s: (3 + r() * 3) * k, rot: r() * 72, slot: Math.floor(r() * 2) }));
      return items.map((it) => fill(flower(it.x, it.y, 5, it.s, it.s * 0.42, it.rot - 90), it.slot)).join('') + fill(items.map((it) => circle(it.x, it.y, it.s * 0.25)).join(''), 2);
    },
  },
  {
    id: 'petal-lattice',
    name: 'Petal lattice',
    tags: ['overlapping circles', 'flower of life', 'sacred geometry'],
    w: 20,
    h: 20 * SQRT3,
    stroke: 1,
    render: ({ line }) => line(circle(0, 0, 20) + circle(10, 10 * SQRT3, 20) + circle(20, 0, 20)),
  },
  {
    id: 'clover',
    name: 'Clover',
    tags: ['shamrock', 'lucky', 'green'],
    w: 36,
    h: 36,
    slots: 2,
    stroke: 1.5,
    density: true,
    render: ({ fill, line, k }) =>
      line(`M18 18Q20 26 24 ${f(18 + 12 * k)}`, 1) + fill(range(4).map((i) => {
        const [x, y] = polar(18, 18, 4.6 * k, i * 90 - 45);
        return circle(x, y, 4.4 * k);
      }).join('')),
  },
  {
    id: 'outline',
    name: 'Blossom outlines',
    tags: ['line art', 'hollow'],
    w: 36,
    h: 36,
    stroke: 1.2,
    density: true,
    render: ({ line, k }) => line(flower(18, 18, 5, 11 * k, 4 * k) + circle(18, 18, 2 * k)),
  },
  {
    id: 'rosette',
    name: 'Rosettes',
    tags: ['layered', 'dahlia', 'ornament'],
    w: 40,
    h: 40,
    slots: 3,
    density: true,
    render: ({ fill, k }) => fill(flower(20, 20, 8, 15 * k, 3.6 * k)) + fill(flower(20, 20, 8, 10 * k, 3 * k, -67.5), 1) + fill(circle(20, 20, 3.2 * k), 2),
  },
  {
    id: 'lavender',
    name: 'Lavender sprigs',
    tags: ['herb', 'stems', 'buds'],
    w: 24,
    h: 44,
    slots: 2,
    stroke: 1,
    render: ({ fill, line }) =>
      line('M12 40V14', 1) + fill(range(5).map((i) => ellipse(12 - 2.2, 8 + i * 4.2, 1.8, 2.4) + ellipse(12 + 2.2, 8 + i * 4.2, 1.8, 2.4)).join('') + ellipse(12, 4.5, 1.6, 2.4)),
  },
  {
    id: 'sunflowers',
    name: 'Sunflowers',
    tags: ['summer', 'many petals'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(flower(20, 20, 14, 14 * k, 2.4 * k)) + fill(circle(20, 20, 6 * k), 1),
  },
]);
