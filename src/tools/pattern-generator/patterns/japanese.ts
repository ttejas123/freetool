import { SQRT3, arc, circle, diamond, f, ngon, poly, polar, range, rect, seg, square, vsine, type Pt } from '../engine/geometry';
import { definePatterns } from './define';

/** Triangle lattice of side 20 in a 40 × 4·(10√3) tile: edges and centroids. */
const TS = 20;
const TH = (TS * SQRT3) / 2;
const triangles = () => {
  const out: Pt[][] = [];
  for (let row = 0; row < 4; row++) {
    const o = row % 2 ? TS / 2 : 0;
    const y0 = row * TH;
    for (let i = -1; i < 2; i++) {
      const x = o + i * TS;
      out.push([[x, y0 + TH], [x + TS / 2, y0], [x + TS, y0 + TH]]);
      out.push([[x + TS / 2, y0], [x + TS * 1.5, y0], [x + TS, y0 + TH]]);
    }
  }
  return out;
};

export default definePatterns('japanese', ['japanese', 'traditional', 'japan', 'wagara'], 37, [
  {
    id: 'seigaiha',
    name: 'Seigaiha waves',
    tags: ['ocean', 'scales', 'arcs', 'blue sea'],
    w: 40,
    h: 20,
    slots: 2,
    stroke: 1.2,
    noWrap: true,
    palette: 17, // dark scales with light rings
    defaults: { size: 200 },
    render: ({ fill, line }) => {
      let out = '';
      for (let row = -1; row <= 4; row++) {
        const y = row * 10;
        const o = Math.abs(row) % 2 ? 20 : 0;
        for (let m = -1; m <= 1; m++) {
          const x = o + m * 40;
          out += fill(circle(x, y, 20)) + line([18, 13, 8, 3].map((r) => circle(x, y, r)).join(''), 1);
        }
      }
      return out;
    },
  },
  {
    id: 'asanoha',
    name: 'Asanoha',
    tags: ['hemp leaf', 'star', 'lattice'],
    w: TS * 2,
    h: TH * 4,
    stroke: 1,
    render: ({ line }) =>
      line(
        triangles()
          .map((t) => {
            const cx = (t[0][0] + t[1][0] + t[2][0]) / 3;
            const cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
            return poly(t) + t.map(([x, y]) => seg(cx, cy, x, y)).join('');
          })
          .join(''),
      ),
  },
  {
    id: 'shippo',
    name: 'Shippo circles',
    tags: ['seven treasures', 'overlapping', 'petals'],
    w: 40,
    h: 40,
    stroke: 1.2,
    render: ({ line }) => line(circle(0, 0, 20) + circle(20, 20, 20) + circle(40, 0, 20) + circle(0, 40, 20) + circle(40, 40, 20)),
  },
  {
    id: 'kikko',
    name: 'Kikko',
    tags: ['tortoise shell', 'hexagon', 'luck'],
    w: 3 * 14,
    h: SQRT3 * 14,
    slots: 2,
    stroke: 1.2,
    render: ({ line }) => {
      const c: Pt[] = [[0, 0], [21, (SQRT3 * 14) / 2]];
      return line(c.map(([x, y]) => ngon(x, y, 14, 6, 0)).join('')) + line(c.map(([x, y]) => ngon(x, y, 9, 6, 0)).join(''), 1);
    },
  },
  {
    id: 'yagasuri',
    name: 'Yagasuri',
    tags: ['arrow feathers', 'fletching', 'columns'],
    w: 40,
    h: 40,
    slots: 2,
    render: ({ fill }) => {
      const feather = (x: number, y: number) => poly([[x, y], [x + 10, y + 7], [x + 20, y], [x + 20, y + 20], [x + 10, y + 27], [x, y + 20]]);
      return fill(feather(0, 0) + feather(0, 40) + feather(0, -40)) + fill(feather(20, 20) + feather(20, -20) + feather(20, 60), 1);
    },
  },
  {
    id: 'uroko',
    name: 'Uroko scales',
    tags: ['triangles', 'scales', 'protection'],
    w: 20,
    h: 40,
    render: ({ fill }) => fill(poly([[0, 20], [10, 0], [20, 20]]) + poly([[-10, 40], [0, 20], [10, 40]]) + poly([[10, 40], [20, 20], [30, 40]])),
  },
  {
    id: 'kagome',
    name: 'Kagome weave',
    tags: ['basket', 'trihexagonal', 'woven'],
    w: TS * 2,
    h: TH * 4,
    stroke: 1.2,
    render: ({ line }) => {
      let d = '';
      for (let i = 0; i < 4; i++) d += `M-20 ${f(TH * i + TH / 2)}H60`;
      for (let x = -80; x <= 80; x += TS) d += seg(x, TH * 4, x + TS * 2, 0) + seg(x, 0, x + TS * 2, TH * 4);
      return line(d, 0, { cap: 'butt' });
    },
  },
  {
    id: 'same-komon',
    name: 'Dotted fans',
    tags: ['same komon', 'dots', 'arcs'],
    w: 40,
    h: 20,
    density: true,
    render: ({ fill, k }) => {
      const dots = (cx: number, cy: number) =>
        [17, 12, 7].map((r) => range(Math.round(r / 1.6)).map((i, _, all) => {
          const [x, y] = polar(cx, cy, r, 180 + (180 / (all.length - 1 || 1)) * i);
          return circle(x, y, 0.9 * k);
        }).join('')).join('');
      return fill(dots(20, 20) + dots(0, 10) + dots(40, 10));
    },
  },
  {
    id: 'key-fret',
    name: 'Key fret',
    tags: ['meander', 'greek key', 'border'],
    w: 20,
    h: 22,
    stroke: 1.5,
    render: ({ line }) => line('M0 18H20M16 18V2H4V12H10V8', 0, { cap: 'square', join: 'miter' }),
  },
  {
    id: 'higaki',
    name: 'Higaki weave',
    tags: ['cypress fence', 'basket', 'diagonal'],
    w: 40,
    h: 40,
    stroke: 1,
    render: ({ line }) => {
      // each 20×20 cell holds parallel diagonals; neighbouring cells lean the other way
      const cell = (cx: number, cy: number, mirror: boolean) =>
        range(7)
          .map((i) => {
            const s = (i + 1) * 5;
            const [a, b]: Pt[] = s <= 20 ? [[0, s], [s, 0]] : [[s - 20, 20], [20, s - 20]];
            const mx = (x: number) => (mirror ? 20 - x : x);
            return seg(cx + mx(a[0]), cy + a[1], cx + mx(b[0]), cy + b[1]);
          })
          .join('');
      return line(cell(0, 0, false) + cell(20, 20, false) + cell(20, 0, true) + cell(0, 20, true) + 'M0 0H40M0 0V40M20 0V40M0 20H40', 0, { cap: 'square' });
    },
  },
  {
    id: 'kumiko',
    name: 'Kumiko lattice',
    tags: ['woodwork', 'screen', 'shoji'],
    w: 40,
    h: 40,
    stroke: 1,
    render: ({ line }) => line('M0 0H40M0 0V40M0 0L40 40M40 0L0 40' + diamond(20, 20, 20) + square(20, 20, 6), 0, { cap: 'square' }),
  },
  {
    id: 'kanoko',
    name: 'Kanoko dots',
    tags: ['fawn spots', 'tie dye', 'shibori'],
    w: 24,
    h: 24,
    density: true,
    render: ({ fill, k }) => {
      const spot = (cx: number, cy: number) => diamond(cx, cy, 6 * k) + square(cx, cy, 1.3 * k);
      return fill(spot(6, 6) + spot(18, 18), 0, { evenodd: true });
    },
  },
  {
    id: 'tachiwaku',
    name: 'Tachiwaku',
    tags: ['rising steam', 'vertical waves', 'ovals'],
    w: 24,
    h: 40,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line(vsine(6, 0, 40, 5, 1, 0) + vsine(18, 0, 40, 5, 1, 0.5)) + line(vsine(6, 0, 40, 5, 1, 0.5) + vsine(18, 0, 40, 5, 1, 0), 1, { mult: 0.6 }),
  },
  {
    id: 'hishi',
    name: 'Hishi diamonds',
    tags: ['water chestnut', 'lozenge', 'nested'],
    w: 24,
    h: 40,
    slots: 2,
    stroke: 1.2,
    render: ({ line }) => line(diamond(12, 20, 12, 20)) + line(diamond(12, 20, 6, 10) + rect(11, 19, 2, 2), 1),
  },
  {
    id: 'ichimatsu',
    name: 'Ichimatsu',
    tags: ['checks', 'kimono', 'textile'],
    w: 30,
    h: 30,
    slots: 2,
    render: ({ fill }) => fill(rect(0, 0, 15, 15)) + fill(rect(15, 15, 15, 15), 1) + fill(rect(2, 2, 11, 11), 1, { opacity: 0.25 }),
  },
  {
    id: 'nami',
    name: 'Nami lines',
    tags: ['waves', 'sea', 'crests'],
    w: 40,
    h: 24,
    stroke: 1.2,
    render: ({ line }) => line(arc(10, 12, 10, 180, 360) + arc(30, 12, 10, 0, 180) + arc(10, 12, 6, 180, 360) + arc(30, 12, 6, 0, 180)),
  },
]);
