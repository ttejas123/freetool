import { arc, blob, circle, drop, ellipse, leaf, polar, range, rng, shard, sine, smoothClosed, smoothOpen, vsine, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

export default definePatterns('organic', ['organic', 'natural', 'hand drawn', 'irregular'], 65, [
  {
    id: 'blobs',
    name: 'Blobs',
    tags: ['shapes', 'fluid', 'random'],
    w: 120,
    h: 120,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(12);
      return range(6).map((i) => fill(blob(r() * 120, r() * 120, (10 + r() * 10) * k, r, 7, 0.45), i % 3)).join('');
    },
  },
  {
    id: 'terrazzo',
    name: 'Terrazzo',
    tags: ['stone', 'chips', 'speckled', 'random'],
    w: 120,
    h: 120,
    slots: 4,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(88);
      const chips = range(4).map(() => '') as string[];
      range(46).forEach((i) => {
        const big = i < 10;
        chips[i % 4] += shard(r() * 120, r() * 120, (big ? 5 + r() * 4 : 1.2 + r() * 2) * k, r, big ? 6 : 5);
      });
      return chips.map((d, s) => fill(d, s)).join('');
    },
  },
  {
    id: 'pebbles',
    name: 'Pebbles',
    tags: ['stones', 'river', 'rounded'],
    w: 80,
    h: 80,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(33);
      return range(16).map((i) => {
        const cx = (i % 4) * 20 + 10 + (r() - 0.5) * 6;
        const cy = Math.floor(i / 4) * 20 + 10 + (r() - 0.5) * 6;
        return fill(blob(cx, cy, 7 * k, r, 6, 0.3), i % 2);
      }).join('');
    },
  },
  {
    id: 'cells',
    name: 'Cells',
    tags: ['biology', 'microscope', 'membrane'],
    w: 80,
    h: 80,
    slots: 2,
    stroke: 1.2,
    density: true,
    render: ({ line, fill, k }) => {
      const r = rng(61);
      return range(16).map((i) => {
        const cx = (i % 4) * 20 + 10 + (r() - 0.5) * 5;
        const cy = Math.floor(i / 4) * 20 + 10 + (r() - 0.5) * 5;
        return line(blob(cx, cy, 8.5 * k, r, 6, 0.25)) + fill(circle(cx + (r() - 0.5) * 4, cy + (r() - 0.5) * 4, 2 * k), 1);
      }).join('');
    },
  },
  {
    id: 'topographic',
    name: 'Topographic',
    tags: ['contour', 'map', 'terrain'],
    w: 100,
    h: 100,
    stroke: 1,
    render: ({ line }) => {
      const contours = (cx: number, cy: number, seed: number) => {
        const r = rng(seed);
        const base = range(9).map(() => 0.75 + r() * 0.5);
        return range(5).map((ring) => smoothClosed(base.map((m, i) => polar(cx, cy, (6 + ring * 7) * m, i * 40)))).join('');
      };
      return line(contours(30, 30, 2) + contours(80, 75, 5));
    },
  },
  {
    id: 'wood-grain',
    name: 'Wood grain',
    tags: ['timber', 'lines', 'natural'],
    w: 80,
    h: 40,
    slots: 2,
    stroke: 1,
    render: ({ line }) =>
      range(6).map((i) => line(sine(0, 4 + i * 6.5, 80, 1.5 + (i % 3), 1, i * 0.13, 24, [[2, 0.3 * ((i % 2) * 2 - 1)]]), i % 2)).join(''),
  },
  {
    id: 'raindrops',
    name: 'Raindrops',
    tags: ['rain', 'water', 'drops', 'random'],
    w: 90,
    h: 90,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(17);
      return range(12).map((i) => fill(drop(r() * 90, r() * 90, (2 + r() * 2.5) * k), i % 2)).join('');
    },
  },
  {
    id: 'falling-leaves',
    name: 'Falling leaves',
    tags: ['autumn', 'fall', 'scattered', 'random'],
    w: 100,
    h: 100,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(29);
      return range(12).map((i) => fill(leaf(r() * 100, r() * 100, (10 + r() * 6) * k, (3 + r() * 1.5) * k, r() * 360), i % 3)).join('');
    },
  },
  {
    id: 'seaweed',
    name: 'Seaweed',
    tags: ['kelp', 'underwater', 'strands'],
    w: 48,
    h: 60,
    slots: 2,
    stroke: 2,
    render: ({ line }) => line(vsine(8, 0, 60, 4, 1)) + line(vsine(24, 0, 60, 3, 2, 0.25), 1) + line(vsine(40, 0, 60, 5, 1, 0.5)),
  },
  {
    id: 'worms',
    name: 'Squiggle worms',
    tags: ['noodles', 'random', 'curly'],
    w: 90,
    h: 90,
    slots: 3,
    stroke: 2.5,
    render: ({ line }) => {
      const r = rng(48);
      return range(10).map((i) => {
        let [x, y] = [r() * 90, r() * 90];
        let a = r() * 360;
        const pts: Pt[] = [];
        for (let s = 0; s < 7; s++) {
          pts.push([x, y]);
          a += (r() - 0.5) * 100;
          [x, y] = polar(x, y, 3.5, a);
        }
        return line(smoothOpen(pts), i % 3);
      }).join('');
    },
  },
  {
    id: 'sand-ripples',
    name: 'Sand ripples',
    tags: ['dunes', 'desert', 'lines'],
    w: 96,
    h: 24,
    stroke: 1.2,
    render: ({ line }) => range(3).map((i) => line(sine(0, 4 + i * 8, 96, 2.2, 2, i * 0.1, 24, [[3, 0.25]]))).join(''),
  },
  {
    id: 'leopard',
    name: 'Leopard spots',
    tags: ['animal print', 'cheetah', 'safari'],
    w: 90,
    h: 90,
    slots: 2,
    stroke: 2.5,
    palette: 9,
    render: ({ fill, line }) => {
      const r = rng(73);
      return range(11).map(() => {
        const cx = r() * 90;
        const cy = r() * 90;
        const s = 4 + r() * 3;
        const start = r() * 360;
        return fill(blob(cx, cy, s, r, 6, 0.4), 1) + line(arc(cx, cy, s + 3, start, start + 110) + arc(cx, cy, s + 3, start + 150, start + 250) + arc(cx, cy, s + 3, start + 285, start + 335));
      }).join('');
    },
  },
  {
    id: 'hand-dots',
    name: 'Hand-drawn dots',
    tags: ['dots', 'imperfect', 'sketch'],
    w: 60,
    h: 60,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(26);
      return range(9).map((i) => {
        const cx = (i % 3) * 20 + 10 + (r() - 0.5) * 5;
        const cy = Math.floor(i / 3) * 20 + 10 + (r() - 0.5) * 5;
        return fill(ellipse(cx, cy, (3 + r() * 2) * k, (3 + r() * 2) * k), i % 2);
      }).join('');
    },
  },
  {
    id: 'foam',
    name: 'Foam',
    tags: ['bubbles', 'soap', 'outline', 'random'],
    w: 80,
    h: 80,
    stroke: 1,
    density: true,
    render: ({ line, k }) => {
      const r = rng(94);
      return line(range(22).map(() => circle(r() * 80, r() * 80, (2 + r() * 7) * k)).join(''));
    },
  },
]);

