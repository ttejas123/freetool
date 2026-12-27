import { circle, diamond, poly, range, rng, seg } from '../engine/geometry';
import { definePatterns } from './define';

export default definePatterns('diamonds', ['diamond', 'diamonds', 'rhombus', 'geometric'], 2, [
  {
    id: 'harlequin',
    name: 'Harlequin',
    tags: ['check', 'jester', 'two tone'],
    w: 40,
    h: 60,
    slots: 2,
    render: ({ fill }) => fill(diamond(20, 30, 20, 30)) + fill(diamond(0, 0, 20, 30) + diamond(40, 0, 20, 30) + diamond(0, 60, 20, 30) + diamond(40, 60, 20, 30), 1),
  },
  {
    id: 'lattice',
    name: 'Diamond lattice',
    tags: ['trellis', 'lines', 'outline'],
    w: 32,
    h: 32,
    stroke: 1.5,
    render: ({ line }) => line('M0 0L32 32M32 0L0 32'),
  },
  {
    id: 'dots',
    name: 'Diamond dots',
    tags: ['small', 'grid'],
    w: 20,
    h: 20,
    density: true,
    render: ({ fill, k }) => fill(diamond(10, 10, 4 * k)),
  },
  {
    id: 'nested',
    name: 'Nested diamonds',
    tags: ['concentric', 'outline'],
    w: 40,
    h: 40,
    slots: 3,
    stroke: 1.5,
    render: ({ line }) => [18, 12, 6].map((r, i) => line(diamond(20, 20, r), i)).join(''),
  },
  {
    id: 'centred',
    name: 'Diamond and dot',
    tags: ['outline', 'centre'],
    w: 36,
    h: 36,
    slots: 2,
    stroke: 1.5,
    density: true,
    render: ({ line, fill, k }) => line(diamond(18, 18, 13 * k)) + fill(circle(18, 18, 2.5 * k), 1),
  },
  {
    id: 'argyle',
    name: 'Argyle',
    tags: ['sweater', 'knit', 'classic'],
    w: 40,
    h: 60,
    slots: 3,
    stroke: 1,
    render: ({ fill, line }) =>
      fill(diamond(20, 30, 20, 30)) +
      fill(diamond(0, 0, 20, 30) + diamond(40, 0, 20, 30) + diamond(0, 60, 20, 30) + diamond(40, 60, 20, 30), 1) +
      line(seg(0, 0, 40, 60) + seg(40, 0, 0, 60), 2, { dash: [3, 3], cap: 'butt' }),
  },
  {
    id: 'lozenges',
    name: 'Lozenges',
    tags: ['elongated', 'offset'],
    w: 24,
    h: 56,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(diamond(12, 14, 7 * k, 12 * k)) + fill(diamond(0, 42, 7 * k, 12 * k) + diamond(24, 42, 7 * k, 12 * k), 1),
  },
  {
    id: 'chain',
    name: 'Diamond chain',
    tags: ['links', 'rows', 'outline'],
    w: 32,
    h: 28,
    stroke: 1.5,
    render: ({ line }) => line(diamond(16, 14, 16, 9)),
  },
  {
    id: 'quilted',
    name: 'Quilted diamonds',
    tags: ['padded', 'inset'],
    w: 40,
    h: 40,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(diamond(20, 20, 18) + diamond(0, 0, 18) + diamond(40, 0, 18) + diamond(0, 40, 18) + diamond(40, 40, 18)) + fill(diamond(20, 20, 7 * k) + diamond(0, 0, 7 * k) + diamond(40, 0, 7 * k) + diamond(0, 40, 7 * k) + diamond(40, 40, 7 * k), 1),
  },
  {
    id: 'confetti',
    name: 'Diamond confetti',
    tags: ['random', 'scattered', 'sparkle'],
    w: 80,
    h: 80,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(23);
      return range(14).map((i) => {
        const s = (2.5 + r() * 5) * k;
        return fill(diamond(r() * 80, r() * 80, s * 0.7, s), i % 3);
      }).join('');
    },
  },
  {
    id: 'stripes',
    name: 'Diamond stripes',
    tags: ['rows', 'band'],
    w: 20,
    h: 28,
    density: true,
    render: ({ fill, k }) => fill(diamond(10, 14, 10, 8 * k)),
  },
  {
    id: 'rhombus-grid',
    name: 'Rhombus grid',
    tags: ['lines', 'shallow', 'trellis'],
    w: 40,
    h: 23.09,
    stroke: 1.2,
    render: ({ line }) => line('M0 0L40 23.09M0 23.09L40 0'),
  },
  {
    id: 'faceted',
    name: 'Faceted gems',
    tags: ['jewel', 'crystal', 'shaded'],
    w: 32,
    h: 48,
    slots: 2,
    render: ({ fill }) => {
      const gem = (cx: number, cy: number) => ({
        light: poly([[cx, cy - 20], [cx - 13, cy], [cx, cy]]) + poly([[cx, cy], [cx + 13, cy], [cx, cy + 20]]),
        dark: poly([[cx, cy - 20], [cx + 13, cy], [cx, cy]]) + poly([[cx, cy], [cx - 13, cy], [cx, cy + 20]]),
      });
      const a = gem(16, 24);
      const b = gem(0, 0);
      const c = gem(32, 0);
      const d = gem(0, 48);
      const e = gem(32, 48);
      return fill(a.light + b.light + c.light + d.light + e.light) + fill(a.dark + b.dark + c.dark + d.dark + e.dark, 1);
    },
  },
  {
    id: 'double-lattice',
    name: 'Double lattice',
    tags: ['plaid', 'lines', 'overlay'],
    w: 40,
    h: 40,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line('M0 0L40 40M40 0L0 40') + line('M20 0L40 20L20 40L0 20Z', 1, { mult: 0.5 }),
  },
]);
