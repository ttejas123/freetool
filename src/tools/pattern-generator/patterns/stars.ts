import { circle, cross, plus, plusShape, poly, polar, range, rng, seg, sparkle, star } from '../engine/geometry';
import { definePatterns } from './define';

export default definePatterns('stars', ['star', 'stars', 'cross', 'crosses', 'plus'], 29, [
  {
    id: 'five-point',
    name: 'Five-point stars',
    tags: ['classic', 'grid'],
    w: 32,
    h: 32,
    density: true,
    render: ({ fill, k }) => fill(star(16, 17, 9 * k, 3.8 * k, 5)),
  },
  {
    id: 'offset',
    name: 'Offset stars',
    tags: ['two sizes', 'staggered'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(star(10, 11, 7 * k, 3 * k, 5)) + fill(star(30, 31, 4.5 * k, 1.9 * k, 5), 1),
  },
  {
    id: 'sparkles',
    name: 'Sparkles',
    tags: ['twinkle', 'shine', 'four point'],
    w: 28,
    h: 28,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(sparkle(14, 14, 8 * k)) + fill(sparkle(0, 0, 3.5 * k), 1),
  },
  {
    id: 'six-point',
    name: 'Six-point stars',
    tags: ['hexagram'],
    w: 32,
    h: 32,
    density: true,
    render: ({ fill, k }) => fill(star(16, 16, 9 * k, 5 * k, 6)),
  },
  {
    id: 'eight-point',
    name: 'Eight-point stars',
    tags: ['compass rose', 'octagram'],
    w: 36,
    h: 36,
    density: true,
    render: ({ fill, k }) => fill(star(18, 18, 11 * k, 5.5 * k, 8)),
  },
  {
    id: 'outline',
    name: 'Star outlines',
    tags: ['line art', 'hollow'],
    w: 36,
    h: 36,
    stroke: 1.5,
    density: true,
    render: ({ line, k }) => line(star(18, 19, 11 * k, 4.6 * k, 5), 0, { join: 'round' }),
  },
  {
    id: 'plus-grid',
    name: 'Plus grid',
    tags: ['plus', 'medical', 'add'],
    w: 20,
    h: 20,
    stroke: 1.5,
    density: true,
    render: ({ line, k }) => line(plus(10, 10, 4 * k)),
  },
  {
    id: 'x-grid',
    name: 'Cross grid',
    tags: ['x', 'multiply', 'kiss'],
    w: 20,
    h: 20,
    stroke: 1.5,
    density: true,
    render: ({ line, k }) => line(cross(10, 10, 3.5 * k)),
  },
  {
    id: 'swiss',
    name: 'Swiss crosses',
    tags: ['plus', 'filled', 'offset'],
    w: 32,
    h: 32,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(plusShape(8, 8, 6 * k, 4 * k)) + fill(plusShape(24, 24, 6 * k, 4 * k), 1),
  },
  {
    id: 'flared',
    name: 'Flared crosses',
    tags: ['cross', 'heraldic'],
    w: 36,
    h: 36,
    density: true,
    render: ({ fill, k }) => {
      const a = 13 * k;
      const n = 2 * k;
      const wd = 6 * k;
      const c = 18;
      return fill(
        poly([
          [c - n, c - n], [c - wd, c - a], [c + wd, c - a], [c + n, c - n], [c + a, c - wd], [c + a, c + wd],
          [c + n, c + n], [c + wd, c + a], [c - wd, c + a], [c - n, c + n], [c - a, c + wd], [c - a, c - wd],
        ]),
      );
    },
  },
  {
    id: 'starfield',
    name: 'Starfield',
    tags: ['night', 'space', 'sky', 'random'],
    w: 100,
    h: 100,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(42);
      const dots = range(26).map(() => circle(r() * 100, r() * 100, (0.4 + r() * 0.9) * k)).join('');
      const glints = range(4).map(() => sparkle(r() * 100, r() * 100, (3 + r() * 3) * k)).join('');
      return fill(dots) + fill(glints, 1);
    },
  },
  {
    id: 'plus-dot',
    name: 'Plus and dot',
    tags: ['alternating', 'mixed'],
    w: 32,
    h: 32,
    slots: 2,
    stroke: 1.5,
    density: true,
    render: ({ line, fill, k }) => line(plus(8, 8, 4 * k)) + fill(circle(24, 24, 2 * k), 1),
  },
  {
    id: 'asterisks',
    name: 'Asterisks',
    tags: ['spokes', 'snow'],
    w: 24,
    h: 24,
    stroke: 1.2,
    density: true,
    render: ({ line, k }) =>
      line(range(3).map((i) => {
        const [x1, y1] = polar(12, 12, 5 * k, i * 60 - 90);
        const [x2, y2] = polar(12, 12, 5 * k, i * 60 + 90);
        return seg(x1, y1, x2, y2);
      }).join('')),
  },
  {
    id: 'compass',
    name: 'Compass stars',
    tags: ['north star', 'navigation', 'layered'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(star(20, 20, 9 * k, 2.4 * k, 4, 45), 1) + fill(star(20, 20, 15 * k, 3 * k, 4)),
  },
]);
