import { SQRT3, circle, ellipse, f, ngon, ngonPts, poly, rect, seg, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

const R = 20;
const CW = SQRT3 * R; // pointy-top hexagon lattice
const CH = 3 * R;
const centres: Pt[] = [[0, 0], [CW / 2, CH / 2]];

/** The three rhombi of an isometric cube (pointy hexagon split from its centre). */
const cube = (cx: number, cy: number, r: number) => {
  const [, ur, lr, b, ll, ul] = ngonPts(cx, cy, r, 6, -90);
  const top: Pt = [cx, cy - r];
  const c: Pt = [cx, cy];
  return { top: poly([c, ul, top, ur]), left: poly([c, ul, ll, b]), right: poly([c, ur, lr, b]) };
};

export default definePatterns('illusions', ['3d', 'illusion', 'optical', 'depth', 'isometric'], 61, [
  {
    id: 'tumbling-blocks',
    name: 'Tumbling blocks',
    tags: ['cubes', 'baby blocks', 'quilt'],
    w: CW,
    h: CH,
    slots: 3,
    render: ({ fill }) => {
      const cs = centres.map(([x, y]) => cube(x, y, R));
      return fill(cs.map((c) => c.top).join('')) + fill(cs.map((c) => c.left).join(''), 1) + fill(cs.map((c) => c.right).join(''), 2);
    },
  },
  {
    id: 'isometric-grid',
    name: 'Isometric grid',
    tags: ['grid', 'lines', 'drafting'],
    w: SQRT3 * 20,
    h: 20,
    stroke: 1,
    render: ({ line }) => line(`M0 0V20M${f(SQRT3 * 10)} 0V20` + seg(0, 0, SQRT3 * 20, 20) + seg(0, 20, SQRT3 * 20, 0), 0, { cap: 'square' }),
  },
  {
    id: 'pyramids',
    name: 'Pyramids',
    tags: ['studs', 'shaded', 'squares'],
    w: 32,
    h: 32,
    slots: 3,
    render: ({ fill }) => fill(poly([[0, 0], [32, 0], [16, 16]])) + fill(poly([[0, 0], [16, 16], [0, 32]]) + poly([[32, 0], [32, 32], [16, 16]]), 1) + fill(poly([[0, 32], [16, 16], [32, 32]]), 2),
  },
  {
    id: 'beveled',
    name: 'Beveled squares',
    tags: ['buttons', 'raised', 'tiles'],
    w: 32,
    h: 32,
    slots: 3,
    density: true,
    render: ({ fill, k }) => {
      const b = 6 * Math.min(1.5, k);
      const [a, z] = [1, 31];
      return (
        fill(poly([[a, a], [z, a], [z - b, a + b], [a + b, a + b]]) + poly([[a, a], [a + b, a + b], [a + b, z - b], [a, z]])) +
        fill(poly([[z, a], [z, z], [z - b, z - b], [z - b, a + b]]) + poly([[a, z], [a + b, z - b], [z - b, z - b], [z, z]]), 1) +
        fill(rect(a + b, a + b, z - a - 2 * b, z - a - 2 * b), 2)
      );
    },
  },
  {
    id: 'spheres',
    name: 'Spheres',
    tags: ['balls', 'shaded', 'bubbles'],
    w: 32,
    h: 32,
    slots: 3,
    density: true,
    render: ({ fill, k }) => fill(ellipse(16, 27, 9 * k, 2.4 * k), 2, { opacity: 0.5 }) + fill(circle(16, 15, 10 * k)) + fill(circle(12.5, 11.5, 3.6 * k), 1, { opacity: 0.85 }),
  },
  {
    id: 'tubes',
    name: 'Tubes',
    tags: ['pipes', 'cylinders', 'columns'],
    w: 16,
    h: 16,
    slots: 3,
    render: ({ fill }) => fill(rect(3, 0, 4, 16)) + fill(rect(7, 0, 3, 16), 1) + fill(rect(0, 0, 3, 16) + rect(10, 0, 2, 16), 2),
  },
  {
    id: 'folded-ribbon',
    name: 'Folded ribbon',
    tags: ['fold', 'paper', 'zigzag'],
    w: 40,
    h: 20,
    slots: 2,
    render: ({ fill }) => fill(poly([[0, 0], [20, 10], [20, 20], [0, 10]])) + fill(poly([[20, 10], [40, 0], [40, 10], [20, 20]]), 1),
  },
  {
    id: 'cube-outlines',
    name: 'Cube outlines',
    tags: ['wireframe', 'line art'],
    w: CW,
    h: CH,
    stroke: 1.2,
    render: ({ line }) =>
      line(
        centres
          .map(([x, y]) => {
            const p = ngonPts(x, y, R, 6, -90);
            return ngon(x, y, R, 6, -90) + seg(x, y, p[5][0], p[5][1]) + seg(x, y, p[1][0], p[1][1]) + seg(x, y, p[3][0], p[3][1]);
          })
          .join(''),
      ),
  },
  {
    id: 'open-cubes',
    name: 'Open cubes',
    tags: ['corners', 'shaded', 'rhombus'],
    w: CW,
    h: CH,
    slots: 2,
    render: ({ fill }) => {
      const cs = centres.map(([x, y]) => cube(x, y, R));
      return fill(cs.map((c) => c.left).join('')) + fill(cs.map((c) => c.right).join(''), 1);
    },
  },
  {
    id: 'coins',
    name: 'Stacked discs',
    tags: ['coins', 'cylinders', 'extruded'],
    w: 32,
    h: 48,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const disc = (cx: number, cy: number) => {
        const r = 10 * k;
        const ry = 4.5 * k;
        const t = 4 * k;
        return { side: `${ellipse(cx, cy + t, r, ry)}${rect(cx - r, cy, 2 * r, t)}`, top: ellipse(cx, cy, r, ry) };
      };
      const a = disc(16, 10);
      const b = disc(0, 34);
      const c = disc(32, 34);
      return fill(a.side + b.side + c.side, 1) + fill(a.top + b.top + c.top);
    },
  },
  {
    id: 'warped-checker',
    name: 'Warped checker',
    tags: ['bulge', 'op art', 'distortion'],
    w: 80,
    h: 80,
    render: ({ fill }) => {
      const widths = [4, 6, 8, 10, 12, 12, 10, 8, 6, 4];
      const pos = widths.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w], [0]);
      let d = '';
      for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if ((i + j) % 2) d += rect(pos[i], pos[j], widths[i], widths[j]);
      return fill(d);
    },
  },
  {
    id: 'weave',
    name: 'Over-under weave',
    tags: ['woven', 'basket', 'interlaced'],
    w: 40,
    h: 40,
    slots: 2,
    render: ({ fill }) =>
      fill(rect(2, 0, 16, 40) + rect(22, 0, 16, 40), 1) + fill(rect(0, 2, 40, 16) + rect(0, 22, 40, 16)) + fill(rect(2, 2, 16, 16) + rect(22, 22, 16, 16), 1),
  },
  {
    id: 'hex-prisms',
    name: 'Hex prisms',
    tags: ['columns', 'basalt', 'honeycomb'],
    w: 42,
    h: 14 * SQRT3,
    slots: 3,
    render: ({ fill }) => {
      const r = 10;
      const e = 4;
      let top = '';
      let sideA = '';
      let sideB = '';
      ([[0, 0], [21, 7 * SQRT3]] as Pt[]).forEach(([x, y]) => {
        const p = ngonPts(x, y, r, 6, 0); // flat top: p0 right, p1 lower right, p2 lower left, p3 left
        const down = (q: Pt): Pt => [q[0], q[1] + e];
        sideA += poly([p[0], p[1], down(p[1]), down(p[0])]) + poly([p[2], p[3], down(p[3]), down(p[2])]);
        sideB += poly([p[1], p[2], down(p[2]), down(p[1])]);
        top += poly(p);
      });
      return fill(sideA, 1) + fill(sideB, 2) + fill(top);
    },
  },
  {
    id: 'boxes',
    name: 'Stacked boxes',
    tags: ['crates', 'oblique', 'blocks'],
    w: 40,
    h: 40,
    slots: 3,
    render: ({ fill }) => {
      const box = (x: number, y: number) => ({
        front: rect(x, y + 5, 13, 13),
        top: poly([[x, y + 5], [x + 5, y], [x + 18, y], [x + 13, y + 5]]),
        side: poly([[x + 13, y + 5], [x + 18, y], [x + 18, y + 13], [x + 13, y + 18]]),
      });
      const a = box(2, 2);
      const b = box(22, 22);
      return fill(a.front + b.front) + fill(a.top + b.top, 1) + fill(a.side + b.side, 2);
    },
  },
]);
