import { poly, range, rect, rotatePts, rrect, seg } from '../engine/geometry';
import { definePatterns } from './define';

/** Brick with a mortar gap g around it. */
const brick = (x: number, y: number, w: number, h: number, g = 1) => rect(x + g / 2, y + g / 2, w - g, h - g);

/** Thin lozenge centred at (cx,cy) along `deg` (diamond plate tread). */
const lozenge = (cx: number, cy: number, len: number, wid: number, deg: number) =>
  poly(rotatePts([[cx - len / 2, cy], [cx - len / 2 + wid, cy - wid / 2], [cx + len / 2 - wid, cy - wid / 2], [cx + len / 2, cy], [cx + len / 2 - wid, cy + wid / 2], [cx - len / 2 + wid, cy + wid / 2]], cx, cy, deg));

export default definePatterns('brick', ['brick', 'bricks', 'construction', 'wall', 'masonry', 'building'], 57, [
  {
    id: 'running-bond',
    name: 'Running bond',
    tags: ['wall', 'offset'],
    w: 48,
    h: 24,
    slots: 2,
    render: ({ fill }) => fill(brick(0, 0, 24, 12) + brick(24, 0, 24, 12)) + fill(brick(12, 12, 24, 12) + brick(36, 12, 24, 12), 1),
  },
  {
    id: 'stack-bond',
    name: 'Stack bond',
    tags: ['grid', 'aligned', 'tiles'],
    w: 24,
    h: 12,
    render: ({ fill }) => fill(brick(0, 0, 24, 12, 1.5)),
  },
  {
    id: 'herringbone',
    name: 'Herringbone',
    tags: ['parquet', 'floor', 'zigzag'],
    w: 40,
    h: 40,
    slots: 2,
    noWrap: true,
    render: ({ fill }) => {
      const u = 10;
      let hd = '';
      let vd = '';
      // bricks 2u Ã— 1u; one diagonal band steps by (u, u), bands repeat every (2u, -2u)
      for (let i = -12; i <= 12; i++)
        for (let a = -6; a <= 6; a++) {
          const ox = (i + 2 * a) * u;
          const oy = (i - 2 * a) * u;
          if (ox > -3 * u && ox < 5 * u && oy > -3 * u && oy < 5 * u) {
            hd += brick(ox, oy, 2 * u, u);
            vd += brick(ox + 2 * u, oy - u, u, 2 * u);
          }
        }
      return fill(hd) + fill(vd, 1);
    },
  },
  {
    id: 'basket-weave',
    name: 'Basket weave',
    tags: ['pavers', 'woven', 'blocks'],
    w: 40,
    h: 40,
    slots: 2,
    render: ({ fill }) => fill(brick(0, 0, 20, 10) + brick(0, 10, 20, 10) + brick(20, 20, 20, 10) + brick(20, 30, 20, 10)) + fill(brick(20, 0, 10, 20) + brick(30, 0, 10, 20) + brick(0, 20, 10, 20) + brick(10, 20, 10, 20), 1),
  },
  {
    id: 'flemish',
    name: 'Flemish bond',
    tags: ['headers', 'stretchers', 'heritage'],
    w: 36,
    h: 12,
    slots: 2,
    render: ({ fill }) => fill(brick(0, 0, 24, 6) + brick(18, 6, 24, 6)) + fill(brick(24, 0, 12, 6) + brick(6, 6, 12, 6), 1),
  },
  {
    id: 'english',
    name: 'English bond',
    tags: ['headers', 'courses'],
    w: 24,
    h: 12,
    slots: 2,
    render: ({ fill }) => fill(brick(0, 0, 24, 6)) + fill(brick(-6, 6, 12, 6) + brick(6, 6, 12, 6) + brick(18, 6, 12, 6), 1),
  },
  {
    id: 'diamond-plate',
    name: 'Diamond plate',
    tags: ['tread', 'metal', 'industrial', 'checker plate'],
    w: 24,
    h: 24,
    slots: 2,
    palette: 21,
    render: ({ fill }) => fill(lozenge(6, 6, 11, 3, 45) + lozenge(18, 18, 11, 3, -45)) + fill(lozenge(5.5, 5.5, 7, 0.8, 45) + lozenge(17.5, 17.5, 7, 0.8, -45), 1),
  },
  {
    id: 'chain-link',
    name: 'Chain-link fence',
    tags: ['fence', 'wire', 'mesh'],
    w: 20,
    h: 20,
    slots: 2,
    stroke: 1.5,
    render: ({ line }) => line('M0 0L20 20M20 0L0 20') + line('M1 0L20 19M19 0L0 19', 1, { mult: 0.35 }),
  },
  {
    id: 'hazard',
    name: 'Hazard stripes',
    tags: ['warning', 'caution', 'safety'],
    w: 28,
    h: 28,
    slots: 2,
    palette: 18,
    render: ({ fill }) => {
      const t = 7;
      const band = (o: number) => poly([[o, 0], [o + t, 0], [o + t - 28, 28], [o - 28, 28]]);
      return fill(band(0) + band(28) + band(56)) + fill(band(14) + band(42), 1);
    },
  },
  {
    id: 'cobblestone',
    name: 'Cobblestones',
    tags: ['street', 'pavers', 'stone'],
    w: 40,
    h: 28,
    slots: 2,
    render: ({ fill }) => {
      const row = (y: number, widths: number[], slot: number) => {
        let x = 0;
        return fill(widths.map((w) => { const d = rrect(x + 1, y + 1, w - 2, 12, 3.5); x += w; return d; }).join(''), slot);
      };
      return row(0, [14, 10, 16], 0) + row(14, [9, 15, 16], 1);
    },
  },
  {
    id: 'subway',
    name: 'Subway tiles',
    tags: ['kitchen', 'bathroom', 'ceramic'],
    w: 64,
    h: 32,
    render: ({ fill }) => fill(rrect(1, 1, 30, 14, 2) + rrect(33, 1, 30, 14, 2) + rrect(17, 17, 30, 14, 2) + rrect(49, 17, 30, 14, 2)),
  },
  {
    id: 'scaffolding',
    name: 'Scaffolding',
    tags: ['frame', 'braces', 'structure'],
    w: 80,
    h: 40,
    slots: 2,
    stroke: 2,
    render: ({ line }) => line('M0 0H80M0 0V40M40 0V40', 0, { cap: 'square' }) + line(seg(0, 0, 40, 40) + seg(80, 0, 40, 40), 1, { mult: 0.6 }),
  },
  {
    id: 'corrugated',
    name: 'Corrugated sheet',
    tags: ['metal', 'roofing', 'ridges'],
    w: 12,
    h: 12,
    slots: 2,
    render: ({ fill }) => fill(rect(0, 0, 4, 12)) + fill(rect(4, 0, 3, 12), 1),
  },
  {
    id: 'parquet',
    name: 'Parquet',
    tags: ['floor', 'wood', 'checker'],
    w: 40,
    h: 40,
    slots: 2,
    render: ({ fill }) => {
      const strips = (x: number, y: number, vertical: boolean) =>
        range(3).map((i) => (vertical ? brick(x + (i * 20) / 3, y, 20 / 3, 20, 0.8) : brick(x, y + (i * 20) / 3, 20, 20 / 3, 0.8))).join('');
      return fill(strips(0, 0, false) + strips(20, 20, false)) + fill(strips(20, 0, true) + strips(0, 20, true), 1);
    },
  },
  {
    id: 'grating',
    name: 'Metal grating',
    tags: ['vent', 'slots', 'industrial'],
    w: 24,
    h: 20,
    render: ({ fill }) => fill(rrect(2, 2, 20, 6, 3) + rrect(14, 12, 20, 6, 3)),
  },
]);

