/*
 * The original 32 patterns of this tool, kept as the "Classic" collection.
 * Each is a list of layers (one colour each); stroked layers react to the stroke control.
 */

import { circle, diamond, f, poly, rect, sparkle, square } from '../engine/geometry';
import { definePatterns, type PatternSpec } from './define';

type Layer = { d: string; fill?: boolean };

const r2 = (v: number) => Math.round(v * 100) / 100;
const plus = (x: number, y: number, a: number) => `M${f(x - a)} ${f(y)}h${f(a * 2)}M${f(x)} ${f(y - a)}v${f(a * 2)}`;
const cross = (x: number, y: number, a: number) => `M${f(x - a)} ${f(y - a)}l${f(a * 2)} ${f(a * 2)}M${f(x + a)} ${f(y - a)}l${f(-a * 2)} ${f(a * 2)}`;
const hexagon = (x: number, y: number, r: number) => poly(Array.from({ length: 6 }, (_, k) => [x + r * Math.cos((Math.PI / 3) * k), y + r * Math.sin((Math.PI / 3) * k)]));
const octagon = (x: number, y: number, r: number) =>
  poly(Array.from({ length: 8 }, (_, k) => [x + r * Math.cos((Math.PI / 4) * k + Math.PI / 8), y + r * Math.sin((Math.PI / 4) * k + Math.PI / 8)]));
const triangle = (x: number, y: number, side: number) => {
  const th = side * 0.866;
  return poly([[x, y - (th * 2) / 3], [x + side / 2, y + th / 3], [x - side / 2, y + th / 3]]);
};
const heart = (x: number, y: number, k: number) =>
  `M${f(x)} ${f(y + 3 * k)}C${f(x - 6 * k)} ${f(y - k)} ${f(x - 3 * k)} ${f(y - 6 * k)} ${f(x)} ${f(y - 3 * k)}C${f(x + 3 * k)} ${f(y - 6 * k)} ${f(x + 6 * k)} ${f(y - k)} ${f(x)} ${f(y + 3 * k)}Z`;
const leafH = (x: number, y: number) => `M${f(x - 6)} ${f(y)}Q${f(x)} ${f(y - 4.5)} ${f(x + 6)} ${f(y)}Q${f(x)} ${f(y + 4.5)} ${f(x - 6)} ${f(y)}Z`;
const leafV = (x: number, y: number) => `M${f(x)} ${f(y - 6)}Q${f(x + 4.5)} ${f(y)} ${f(x)} ${f(y + 6)}Q${f(x - 4.5)} ${f(y)} ${f(x)} ${f(y - 6)}Z`;
const S = (d: string): Layer => ({ d });
const F = (d: string): Layer => ({ d, fill: true });
const rows = (n: number) => Array.from({ length: n }, (_, i) => i);

const classic = (id: string, name: string, w: number, h: number, layers: Layer[]): PatternSpec => ({
  id,
  name,
  w,
  h,
  slots: Math.min(4, layers.length),
  palette: 0, // the original tool's Studio colours
  stroke: layers.some((l) => !l.fill) ? 1.5 : undefined,
  render: ({ fill, line }) => layers.map((l, i) => (l.fill ? fill(l.d, i) : line(l.d, i))).join(''),
});

const rl = 10;
const hh = Math.sqrt(3) * rl;
const rh = 8;
const hh2 = Math.sqrt(3) * rh;
const q = 10;
const hBars = (x: number, y: number) => rect(x + 1, y + 1, 8, 3.5) + rect(x + 1, y + 5.5, 8, 3.5);
const vBars = (x: number, y: number) => rect(x + 1, y + 1, 3.5, 8) + rect(x + 5.5, y + 1, 3.5, 8);

export default definePatterns('classic', ['classic', 'original', 'simple'], 0, [
  classic('waves', 'Waves', 40, 40, rows(4).map((i) => { const y = r2(10 * i + 5); return S(`M0 ${y}Q10 ${r2(y - 8)} 20 ${y}T40 ${y}`); })),
  classic('zigzag', 'Zigzag', 20, 40, rows(4).map((i) => S(poly(rows(5).map((k) => [k * 5, 10 * i + 5 + (k % 2 ? -3 : 3)]), false)))),
  classic('squiggles', 'Squiggles', 12, 18, rows(3).map((i) => { const y = r2(6 * i + 3); return S(`M0 ${y}Q3 ${r2(y - 4)} 6 ${y}T12 ${y}`); })),
  classic('scales', 'Scales', 20, 20, [S('M-10 0A10 10 0 0 0 10 0'), S('M0 10A10 10 0 0 0 20 10')]),
  classic('rainbows', 'Rainbows', 24, 13, [11, 7.5, 4].map((r) => S(`M${12 - r} 13A${r} ${r} 0 0 1 ${12 + r} 13`))),
  classic('hexagons', 'Hexagons', 3 * rl, hh, [S(hexagon(0, 0, 10)), S(hexagon(1.5 * rl, hh / 2, 10))]),
  classic('honeycomb', 'Honeycomb dots', 3 * rh, hh2, [F(circle(0, 0, 4)), F(circle(1.5 * rh, hh2 / 2, 4))]),
  classic('grid', 'Grid', 20, 20, [S('M0 0V20'), S('M0 0H20')]),
  classic('diagonal', 'Diagonal lines', 16, 16, [S('M0 16L16 0'), S('M0 8L8 0M8 16L16 8')]),
  classic('argyle', 'Argyle lines', 20, 20, [S('M0 20L20 0'), S('M0 0L20 20')]),
  classic('bricks', 'Bricks', 24, 24, [S('M0 0H24M0 12H24'), S('M0 0V12M12 12V24')]),
  classic('dashes', 'Dashes', 24, 24, rows(3).map((i) => S(`M${i * 8} ${8 * i + 4}h8`))),
  classic('plus', 'Plus signs', 16, 16, [S(plus(8, 8, 4)), S(plus(0, 0, 4))]),
  classic('crosses', 'Crosses', 16, 16, [S(cross(8, 8, 3.5)), S(cross(0, 0, 3.5))]),
  classic('targets', 'Targets', 24, 24, [10, 6.5, 3].map((r) => S(circle(12, 12, r)))),
  classic('nested-squares', 'Nested squares', 26, 26, [10, 6.5, 3].map((h) => S(square(13, 13, h)))),
  classic('linked-rings', 'Linked rings', 20, 20, [S(circle(0, 0, 10)), S(circle(10, 10, 10))]),
  classic('quarter-circles', 'Quarter circles', 40, 20, [S('M10 0A10 10 0 0 1 0 10M20 10A10 10 0 0 0 10 20'), S('M30 0A10 10 0 0 0 40 10M20 10A10 10 0 0 1 30 20')]),
  classic('triangle-outlines', 'Triangle outlines', 20, 32, [S(triangle(10, 8, 14)), S(triangle(0, 24, 14))]),
  classic('octagons', 'Octagons', 24, 24, [S(octagon(12, 12, 12 / Math.cos(Math.PI / 8))), F(diamond(0, 0, 4))]),
  classic('dots', 'Dots', 12, 12, [F(circle(0, 0, 2.5)), F(circle(6, 6, 2.5))]),
  classic('bubbles', 'Bubbles', 30, 30, [F(circle(8, 9, 5)), F(circle(21, 18, 3.5)), F(circle(13, 25, 2))]),
  classic('checks', 'Checks', 20, 20, [F(rect(0, 0, 10, 10) + rect(10, 10, 10, 10))]),
  classic('tiny-squares', 'Tiny squares', 14, 14, [F(square(7, 7, 3)), F(square(0, 0, 2))]),
  classic('diamonds', 'Diamonds', 20, 20, [F(diamond(10, 10, 7)), F(diamond(0, 0, 7))]),
  classic('triangles', 'Triangles', 20, 36, [F(triangle(10, 9, 16)), F(triangle(0, 27, 16))]),
  classic('chevrons', 'Chevrons', 20, 27, rows(3).map((i) => { const y = 9 * i + 1; return F(poly([[0, y], [10, y + 5], [20, y], [20, y + 4], [10, y + 9], [0, y + 4]])); })),
  classic('bars', 'Bars', 10, 32, rows(4).map((i) => F(rect(0, 8 * i, 10, 4)))),
  classic('basket-weave', 'Basket weave', 20, 20, [F(hBars(0, 0) + hBars(q, q)), F(vBars(q, 0) + vBars(0, q))]),
  classic('sparkles', 'Sparkles', 24, 24, [F(sparkle(12, 12, 6)), F(sparkle(0, 0, 3))]),
  classic('hearts', 'Hearts', 20, 20, [F(heart(10, 10, 1)), F(heart(0, 0, 0.6))]),
  classic('leaves', 'Leaves', 20, 20, [F(leafH(10, 10)), F(leafV(0, 0))]),
]);
