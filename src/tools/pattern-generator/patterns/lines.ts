import { circle, poly, range, rect, rng } from '../engine/geometry';
import { definePatterns } from './define';

export default definePatterns('lines', ['lines', 'stripes', 'striped', 'linear'], 13, [
  {
    id: 'stripes',
    name: 'Horizontal stripes',
    tags: ['bands', 'classic'],
    w: 20,
    h: 20,
    density: true,
    render: ({ fill, k }) => fill(rect(0, 0, 20, 10 * Math.min(1.9, k))),
  },
  {
    id: 'diagonal',
    name: 'Diagonal stripes',
    tags: ['slant', 'bands'],
    w: 20,
    h: 20,
    density: true,
    render: ({ fill, k }) => {
      const t = 7 * Math.min(1.9, k);
      return fill(poly([[0, 0], [t, 0], [20, 20 - t], [20, 20], [20 - t, 20], [0, t]]) + poly([[20 - t, 0], [20, 0], [20, t]]) + poly([[0, 20 - t], [t, 20], [0, 20]]));
    },
  },
  {
    id: 'pinstripe',
    name: 'Pinstripe',
    tags: ['suit', 'thin', 'vertical'],
    w: 12,
    h: 12,
    stroke: 0.8,
    render: ({ line }) => line('M6 0V12', 0, { cap: 'butt' }),
  },
  {
    id: 'multi',
    name: 'Candy stripes',
    tags: ['multi colour', 'bands', 'awning'],
    w: 30,
    h: 30,
    slots: 4,
    render: ({ fill }) => fill(rect(0, 0, 30, 9)) + fill(rect(0, 11, 30, 3), 1) + fill(rect(0, 16, 30, 6), 2) + fill(rect(0, 24, 30, 2), 3),
  },
  {
    id: 'dashes',
    name: 'Dashed lines',
    tags: ['broken', 'rows'],
    w: 24,
    h: 12,
    stroke: 1.5,
    render: ({ line }) => line('M2 6H14', 0, { cap: 'butt' }),
  },
  {
    id: 'dotted',
    name: 'Dotted lines',
    tags: ['dots', 'rows', 'perforated'],
    w: 8,
    h: 14,
    density: true,
    render: ({ fill, k }) => fill(circle(4, 7, 1.4 * k)),
  },
  {
    id: 'double',
    name: 'Double lines',
    tags: ['pairs', 'parallel'],
    w: 20,
    h: 20,
    stroke: 1,
    render: ({ line }) => line('M0 5H20M0 9H20', 0, { cap: 'butt' }),
  },
  {
    id: 'cross-hatch',
    name: 'Cross-hatch',
    tags: ['hatching', 'sketch', 'diagonal'],
    w: 12,
    h: 12,
    stroke: 0.8,
    render: ({ line }) => line('M0 0L12 12M12 0L0 12'),
  },
  {
    id: 'broken',
    name: 'Broken stripes',
    tags: ['staggered', 'dashes', 'offset'],
    w: 32,
    h: 16,
    stroke: 3,
    render: ({ line }) => line('M2 4H18M18 12H34', 0, { cap: 'butt' }),
  },
  {
    id: 'gradient',
    name: 'Fading stripes',
    tags: ['gradient', 'widths', 'progression'],
    w: 48,
    h: 48,
    render: ({ fill }) => fill([10, 7, 5, 3, 1.5].reduce((acc, t, i, arr) => {
      const y = arr.slice(0, i).reduce((a, v) => a + v + 4, 0);
      return acc + rect(0, y, 48, t);
    }, '')),
  },
  {
    id: 'barcode',
    name: 'Barcode',
    tags: ['scanner', 'vertical', 'random'],
    w: 64,
    h: 20,
    render: ({ fill }) => {
      const r = rng(5);
      let x = 0;
      let d = '';
      while (x < 62) {
        const bw = 0.8 + Math.floor(r() * 4) * 0.9;
        d += rect(x, 0, bw, 20);
        x += bw + 0.9 + Math.floor(r() * 3) * 0.9;
      }
      return fill(d);
    },
  },
  {
    id: 'rails',
    name: 'Rail tracks',
    tags: ['railway', 'sleepers', 'train'],
    w: 12,
    h: 32,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line('M3 8V24', 1, { cap: 'butt' }) + line('M0 10H12M0 22H12', 0, { cap: 'butt' }),
  },
  {
    id: 'ticker',
    name: 'Ticker tape',
    tags: ['band', 'dashes', 'tape'],
    w: 24,
    h: 32,
    slots: 2,
    stroke: 1.5,
    render: ({ fill, line }) => fill(rect(0, 4, 24, 12)) + line('M3 10H13', 1, { cap: 'butt' }),
  },
  {
    id: 'ribbed',
    name: 'Ribbed',
    tags: ['corduroy', 'texture', 'vertical'],
    w: 16,
    h: 16,
    slots: 2,
    stroke: 1,
    render: ({ line }) => line('M3 0V16', 0, { mult: 2, cap: 'butt' }) + line(range(2).map((i) => `M${9 + i * 3} 0V16`).join(''), 1, { mult: 0.6, cap: 'butt' }),
  },
]);
