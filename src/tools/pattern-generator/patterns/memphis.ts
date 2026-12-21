import { circle, f, polar, poly, range, rect, rng, rotatePts, rrect, sector, seg, triangle, wave, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Short wiggly line centred at (cx,cy), rotated. */
const squiggle = (cx: number, cy: number, len: number, amp: number, deg: number) => {
  const n = 4;
  const pts: Pt[] = range(n * 4 + 1).map((i) => [cx - len / 2 + (len / (n * 4)) * i, cy + Math.sin((i / 4) * Math.PI) * amp]);
  const rot = rotatePts(pts, cx, cy, deg);
  return 'M' + rot.map(([x, y]) => `${f(x)} ${f(y)}`).join('L');
};

/** Small zigzag centred at (cx,cy), rotated. */
const zigzag = (cx: number, cy: number, len: number, amp: number, deg: number) => {
  const pts: Pt[] = range(6).map((i) => [cx - len / 2 + (len / 5) * i, cy + (i % 2 ? -amp : amp)]);
  return poly(rotatePts(pts, cx, cy, deg), false);
};

export default definePatterns('memphis', ['memphis', '80s', '90s', 'retro', 'playful', 'pop'], 45, [
  {
    id: 'squiggles',
    name: 'Memphis squiggles',
    tags: ['wiggle', 'random', 'scribble'],
    w: 100,
    h: 100,
    slots: 3,
    stroke: 2.5,
    render: ({ line }) => {
      const r = rng(9);
      return range(9).map((i) => line(squiggle(r() * 100, r() * 100, 16 + r() * 10, 2.5, r() * 180), i % 3)).join('');
    },
  },
  {
    id: 'confetti',
    name: 'Memphis confetti',
    tags: ['mixed shapes', 'party', 'random'],
    w: 110,
    h: 110,
    slots: 3,
    stroke: 2.5,
    density: true,
    render: ({ fill, line, k }) => {
      const r = rng(27);
      return range(14)
        .map((i) => {
          const x = r() * 110;
          const y = r() * 110;
          const rot = r() * 360;
          const slot = i % 3;
          switch (i % 4) {
            case 0:
              return fill(poly(rotatePts([[x, y - 6 * k], [x + 6 * k, y + 5 * k], [x - 6 * k, y + 5 * k]], x, y, rot)), slot);
            case 1:
              return fill(circle(x, y, 4 * k), slot);
            case 2:
              return line(circle(x, y, 5 * k), slot);
            default:
              return line(zigzag(x, y, 16 * k, 3 * k, rot), slot, { join: 'miter' });
          }
        })
        .join('');
    },
  },
  {
    id: 'dotted-triangles',
    name: 'Triangles and dots',
    tags: ['outline', 'dot grid'],
    w: 48,
    h: 48,
    slots: 2,
    stroke: 2,
    render: ({ line, fill }) =>
      line(triangle(14, 16, 16) + triangle(38, 40, 12, false), 0, { join: 'miter' }) + fill(range(9).map((i) => circle(30 + (i % 3) * 5, 6 + Math.floor(i / 3) * 5, 1)).join(''), 1),
  },
  {
    id: 'half-circles',
    name: 'Half circles',
    tags: ['semicircle', 'scattered', 'random'],
    w: 90,
    h: 90,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(81);
      return range(10).map((i) => {
        const a = Math.floor(r() * 8) * 45;
        return fill(sector(r() * 90, r() * 90, 0, (5 + r() * 5) * k, a, a + 180), i % 3);
      }).join('');
    },
  },
  {
    id: 'sprinkles',
    name: 'Sprinkles',
    tags: ['candy', 'cake', 'random'],
    w: 80,
    h: 80,
    slots: 4,
    stroke: 2.5,
    render: ({ line }) => {
      const r = rng(55);
      return range(22).map((i) => {
        const x = r() * 80;
        const y = r() * 80;
        const [x2, y2] = polar(x, y, 6, r() * 360);
        return line(seg(x, y, x2, y2), i % 4);
      }).join('');
    },
  },
  {
    id: 'icon-grid',
    name: 'Memphis grid',
    tags: ['icons', 'tiles', 'mixed'],
    w: 60,
    h: 60,
    slots: 3,
    stroke: 2,
    render: ({ line, fill }) =>
      fill(circle(10, 10, 5)) +
      line(zigzag(30, 10, 14, 3, 0), 1, { join: 'miter' }) +
      line('M46 6L54 14M54 6L46 14', 2) +
      line(circle(10, 30, 5), 2) +
      fill(triangle(30, 31, 11), 1) +
      line(squiggle(50, 30, 14, 2, 0)) +
      fill(rect(5, 45, 10, 10), 1) +
      line('M25 50H35M30 45V55', 0) +
      fill(sector(50, 54, 0, 6, 180, 360), 2),
  },
  {
    id: 'waves-dots',
    name: 'Waves and dots',
    tags: ['wavy', 'dots', 'rows'],
    w: 32,
    h: 32,
    slots: 2,
    stroke: 2,
    render: ({ line, fill }) => line(wave(0, 8, 8, 2, 4)) + fill(circle(8, 24, 2) + circle(24, 24, 2), 1),
  },
  {
    id: 'shadow-rings',
    name: 'Shadow rings',
    tags: ['offset', 'outline', 'drop shadow'],
    w: 40,
    h: 40,
    slots: 2,
    stroke: 2,
    render: ({ line }) => line(circle(22, 22, 9), 1) + line(circle(19, 19, 9)),
  },
  {
    id: 'pills',
    name: 'Pills',
    tags: ['capsules', 'rounded', 'random'],
    w: 90,
    h: 90,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(36);
      return range(10).map((i) => {
        const x = r() * 90;
        const y = r() * 90;
        const rot = r() * 180;
        const pts = rotatePts([[x - 7 * k, y], [x + 7 * k, y]], x, y, rot);
        // a capsule is a very thick round-capped segment, drawn as a filled stadium
        const [[x1, y1], [x2, y2]] = pts;
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const nx = Math.sin(ang) * 3.2 * k;
        const ny = -Math.cos(ang) * 3.2 * k;
        const rr = f(3.2 * k);
        return fill(`M${f(x1 + nx)} ${f(y1 + ny)}L${f(x2 + nx)} ${f(y2 + ny)}A${rr} ${rr} 0 0 1 ${f(x2 - nx)} ${f(y2 - ny)}L${f(x1 - nx)} ${f(y1 - ny)}A${rr} ${rr} 0 0 1 ${f(x1 + nx)} ${f(y1 + ny)}Z`, i % 3);
      }).join('');
    },
  },
  {
    id: 'zigzag-donut',
    name: 'Zigzags and donuts',
    tags: ['alternating', 'bold'],
    w: 48,
    h: 48,
    slots: 2,
    stroke: 2.5,
    render: ({ line, fill }) => line(zigzag(12, 12, 16, 3, -30), 0, { join: 'miter' }) + fill(circle(36, 36, 7) + circle(36, 36, 3), 1, { evenodd: true }),
  },
  {
    id: 'cross-circle',
    name: 'Cross and circle',
    tags: ['plus', 'ring', 'tic tac toe'],
    w: 40,
    h: 40,
    slots: 2,
    stroke: 2.5,
    render: ({ line }) => line('M5 5L15 15M15 5L5 15') + line(circle(30, 30, 5), 1),
  },
  {
    id: 'striped-blocks',
    name: 'Striped blocks',
    tags: ['squares', 'hatching', 'texture'],
    w: 48,
    h: 48,
    slots: 2,
    stroke: 1.5,
    render: ({ line, fill }) => line(range(4).map((i) => seg(4, 6 + i * 4, 20, 6 + i * 4)).join(''), 0, { cap: 'butt' }) + fill(circle(36, 36, 7), 1) + line(rrect(28, 4, 16, 16, 3), 0),
  },
  {
    id: 'bold-shapes',
    name: 'Bold shapes',
    tags: ['large', 'overlapping', 'poster'],
    w: 80,
    h: 80,
    slots: 3,
    render: ({ fill }) =>
      fill(sector(0, 0, 0, 30, 0, 90) + sector(80, 80, 0, 30, 180, 270)) + fill(poly([[48, 10], [72, 34], [48, 34]]), 1) + fill(circle(22, 58, 10), 2) + fill(rect(52, 52, 4, 20) + rect(44, 60, 20, 4), 1),
  },
  {
    id: 'scribbles',
    name: 'Scribbles',
    tags: ['zigzag', 'random', 'energy'],
    w: 90,
    h: 90,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => {
      const r = rng(71);
      return range(8).map((i) => line(zigzag(r() * 90, r() * 90, 20, 2.5, r() * 180), i % 2, { join: 'miter' })).join('');
    },
  },
]);
