import { arc, circle, f, polar, range, rng } from '../engine/geometry';
import { definePatterns } from './define';

/** Crescent: a disc of radius r with a same-size disc shifted right by `d` cut away. */
const crescent = (cx: number, cy: number, r: number, d: number) => {
  const xi = cx + d / 2;
  const yo = Math.sqrt(Math.max(0, r * r - (d / 2) ** 2));
  return `M${f(xi)} ${f(cy - yo)}A${f(r)} ${f(r)} 0 1 0 ${f(xi)} ${f(cy + yo)}A${f(r)} ${f(r)} 0 0 1 ${f(xi)} ${f(cy - yo)}Z`;
};

export default definePatterns('circles', ['circle', 'circles', 'dots', 'round'], 5, [
  {
    id: 'polka',
    name: 'Polka dots',
    tags: ['spots', 'classic'],
    w: 20,
    h: 20,
    density: true,
    render: ({ fill, k }) => fill(circle(10, 10, 4 * k)),
  },
  {
    id: 'offset-polka',
    name: 'Offset polka',
    tags: ['spots', 'staggered'],
    w: 24,
    h: 24,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(circle(6, 6, 4 * k)) + fill(circle(18, 18, 4 * k), 1),
  },
  {
    id: 'halftone',
    name: 'Halftone',
    tags: ['gradient', 'print', 'comic'],
    w: 60,
    h: 12,
    density: true,
    render: ({ fill, k }) => fill(range(5).map((i) => circle(6 + i * 12, 6, (1 + i * 1.1) * k)).join('')),
  },
  {
    id: 'rings',
    name: 'Concentric rings',
    tags: ['target', 'bullseye', 'outline'],
    w: 40,
    h: 40,
    slots: 3,
    stroke: 1.5,
    render: ({ line }) => [17, 11, 5].map((r, i) => line(circle(20, 20, r), i)).join(''),
  },
  {
    id: 'interlocking',
    name: 'Interlocking circles',
    tags: ['overlap', 'outline', 'chain'],
    w: 30,
    h: 30,
    stroke: 1.2,
    render: ({ line }) => line(circle(15, 15, 20)),
  },
  {
    id: 'micro-dots',
    name: 'Micro dots',
    tags: ['tiny', 'subtle', 'texture'],
    w: 10,
    h: 10,
    density: true,
    render: ({ fill, k }) => fill(circle(5, 5, 1.1 * k)),
  },
  {
    id: 'bubbles',
    name: 'Bubbles',
    tags: ['random', 'scattered', 'foam'],
    w: 90,
    h: 90,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(7);
      return range(14).map((i) => fill(circle(r() * 90, r() * 90, (2.5 + r() * 8) * k), i % 3)).join('');
    },
  },
  {
    id: 'ring-dot',
    name: 'Ring and dot',
    tags: ['target', 'eye'],
    w: 32,
    h: 32,
    slots: 2,
    stroke: 1.5,
    density: true,
    render: ({ line, fill, k }) => line(circle(16, 16, 10 * k)) + fill(circle(16, 16, 3 * k), 1),
  },
  {
    id: 'quarter-arcs',
    name: 'Quarter arcs',
    tags: ['truchet', 'curves', 'flow'],
    w: 40,
    h: 40,
    stroke: 2,
    render: ({ line }) => line('M20 0A20 20 0 0 1 0 20M40 20A20 20 0 0 0 20 40'),
  },
  {
    id: 'chain',
    name: 'Circle chain',
    tags: ['links', 'rings', 'overlap'],
    w: 36,
    h: 28,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line(circle(9, 14, 11)) + line(circle(27, 14, 11), 1),
  },
  {
    id: 'donuts',
    name: 'Donuts',
    tags: ['rings', 'holes', 'offset'],
    w: 28,
    h: 48,
    slots: 2,
    density: true,
    render: ({ fill, k }) => fill(circle(14, 12, 8 * k) + circle(14, 12, 3.5 * k), 0, { evenodd: true }) + fill(circle(0, 36, 8 * k) + circle(0, 36, 3.5 * k), 1, { evenodd: true }),
  },
  {
    id: 'orbits',
    name: 'Orbits',
    tags: ['planet', 'satellite', 'space'],
    w: 36,
    h: 36,
    slots: 2,
    stroke: 1.2,
    render: ({ line, fill }) => {
      const [x, y] = polar(18, 18, 11, -45);
      return line(circle(18, 18, 11)) + fill(circle(x, y, 3), 1);
    },
  },
  {
    id: 'crescents',
    name: 'Crescents',
    tags: ['moon', 'night'],
    w: 32,
    h: 32,
    density: true,
    render: ({ fill, k }) => fill(crescent(16, 16, 9 * k, 6 * k)),
  },
  {
    id: 'dot-rows',
    name: 'Graded dot rows',
    tags: ['rows', 'sizes'],
    w: 12,
    h: 36,
    slots: 3,
    density: true,
    render: ({ fill, k }) => [1.2, 2.2, 3.4].map((r, i) => fill(circle(6, 6 + i * 12, r * k), i)).join(''),
  },
  {
    id: 'semicircles',
    name: 'Semicircles',
    tags: ['half', 'rainbow', 'arch'],
    w: 40,
    h: 24,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = 9 * k;
      return fill(`M${f(10 - r)} 16A${f(r)} ${f(r)} 0 0 1 ${f(10 + r)} 16Z`) + fill(`M${f(30 - r)} 8A${f(r)} ${f(r)} 0 0 0 ${f(30 + r)} 8Z`, 1);
    },
  },
  {
    id: 'arc-rings',
    name: 'Broken rings',
    tags: ['arcs', 'segments', 'outline'],
    w: 36,
    h: 36,
    slots: 2,
    stroke: 2,
    render: ({ line }) => line(arc(18, 18, 12, 20, 160) + arc(18, 18, 12, 200, 340)) + line(arc(18, 18, 6, 110, 250) + arc(18, 18, 6, 290, 430), 1),
  },
]);
