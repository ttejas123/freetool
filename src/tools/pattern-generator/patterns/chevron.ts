import { circle, poly, range, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Filled chevron band across the tile width: V of depth `a` and thickness `t`, top at y. */
const band = (w: number, y: number, a: number, t: number) => poly([[0, y], [w / 2, y + a], [w, y], [w, y + t], [w / 2, y + a + t], [0, y + t]]);
const vline = (w: number, y: number, a: number): Pt[] => [[0, y], [w / 2, y + a], [w, y]];

export default definePatterns('chevron', ['chevron', 'chevrons', 'v', 'arrow'], 21, [
  {
    id: 'classic',
    name: 'Classic chevron',
    tags: ['zigzag', 'bands'],
    w: 40,
    h: 20,
    density: true,
    render: ({ fill, k }) => fill(band(40, 0, 10, 10 * Math.min(1.9, k))),
  },
  {
    id: 'tricolour',
    name: 'Tricolour chevron',
    tags: ['multi colour', 'bands'],
    w: 40,
    h: 30,
    slots: 3,
    render: ({ fill }) => range(3).map((i) => fill(band(40, i * 10, 10, 10.2), i)).join(''),
  },
  {
    id: 'double-line',
    name: 'Double-line chevron',
    tags: ['outline', 'parallel'],
    w: 40,
    h: 24,
    stroke: 1.2,
    render: ({ line }) => line(poly(vline(40, 2, 10), false) + poly(vline(40, 7, 10), false), 0, { join: 'miter' }),
  },
  {
    id: 'thick-thin',
    name: 'Thick and thin',
    tags: ['bands', 'rhythm'],
    w: 40,
    h: 24,
    slots: 2,
    render: ({ fill }) => fill(band(40, 0, 12, 8)) + fill(band(40, 12, 12, 3), 1),
  },
  {
    id: 'marks',
    name: 'Chevron marks',
    tags: ['small', 'arrows', 'up'],
    w: 24,
    h: 24,
    stroke: 2,
    density: true,
    render: ({ line, k }) => {
      const m = (cx: number, cy: number) => poly([[cx - 5 * k, cy + 3 * k], [cx, cy - 2 * k], [cx + 5 * k, cy + 3 * k]], false);
      return line(m(6, 6) + m(18, 18), 0, { join: 'miter' });
    },
  },
  {
    id: 'nested',
    name: 'Nested chevrons',
    tags: ['stacked', 'outline'],
    w: 40,
    h: 40,
    slots: 3,
    stroke: 1.5,
    render: ({ line }) => range(3).map((i) => line(poly([[8, 22 + i * 6], [20, 10 + i * 6], [32, 22 + i * 6]], false), i, { join: 'miter' })).join(''),
  },
  {
    id: 'dots',
    name: 'Dotted chevron',
    tags: ['dots', 'v rows'],
    w: 40,
    h: 16,
    density: true,
    render: ({ fill, k }) => fill(range(10).map((i) => circle(i * 4 + 2, 3 + (i < 5 ? i * 2.5 + 1.25 : (9 - i) * 2.5 + 1.25), 1.2 * k)).join('')),
  },
  {
    id: 'flat',
    name: 'Flat chevron',
    tags: ['wide', 'shallow', 'bands'],
    w: 64,
    h: 14,
    slots: 2,
    render: ({ fill }) => fill(band(64, 0, 5, 7)) + fill(band(64, 7, 5, 7), 1),
  },
  {
    id: 'dashed',
    name: 'Stitched chevron',
    tags: ['dashes', 'sewing', 'outline'],
    w: 40,
    h: 16,
    stroke: 1.5,
    render: ({ line }) => line(poly(vline(40, 3, 10), false), 0, { dash: [3, 2.5], cap: 'butt', join: 'miter' }),
  },
  {
    id: 'arrowheads',
    name: 'Arrowheads',
    tags: ['filled', 'small', 'direction'],
    w: 28,
    h: 32,
    density: true,
    render: ({ fill, k }) => {
      const a = (cx: number, cy: number) => poly([[cx - 8 * k, cy + 4 * k], [cx, cy - 4 * k], [cx + 8 * k, cy + 4 * k], [cx + 8 * k, cy + 8 * k], [cx, cy], [cx - 8 * k, cy + 8 * k]]);
      return fill(a(14, 6) + a(0, 22) + a(28, 22));
    },
  },
  {
    id: 'sharp',
    name: 'Sharp chevron',
    tags: ['tall', 'steep', 'bands'],
    w: 20,
    h: 24,
    slots: 2,
    render: ({ fill }) => fill(band(20, 0, 14, 6)) + fill(band(20, 12, 14, 6), 1),
  },
  {
    id: 'columns',
    name: 'Chevron columns',
    tags: ['vertical', 'alternating', 'up down'],
    w: 40,
    h: 16,
    slots: 2,
    render: ({ fill }) => fill(poly([[0, 10], [10, 4], [20, 10], [20, 14], [10, 8], [0, 14]])) + fill(poly([[20, 2], [30, 8], [40, 2], [40, 6], [30, 12], [20, 6]]), 1),
  },
  {
    id: 'outline-bands',
    name: 'Outlined chevron',
    tags: ['bands', 'outline', 'border'],
    w: 40,
    h: 20,
    slots: 2,
    stroke: 1,
    render: ({ fill, line }) => fill(band(40, 0, 10, 8)) + line(poly(vline(40, 0, 10), false) + poly(vline(40, 8, 10), false), 1, { join: 'miter' }),
  },
]);
