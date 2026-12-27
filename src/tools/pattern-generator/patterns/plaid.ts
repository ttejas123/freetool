import { bitmap, rect, seg } from '../engine/geometry';
import type { RenderContext } from '../engine/types';
import { definePatterns, type PatternSpec } from './define';

/** One stripe of a sett: width and colour slot; slot -1 is a gap (background shows). */
type Stripe = [number, number];

/**
 * A plaid from a sett (the stripe sequence). The same sequence runs horizontally and vertically;
 * the vertical stripes are semi-transparent so the crossings blend like woven threads.
 */
const plaid = (id: string, name: string, tags: string[], sett: Stripe[], opts: { twill?: boolean; alpha?: number } = {}): PatternSpec => {
  const size = sett.reduce((a, [w]) => a + w, 0);
  const slots = Math.max(1, ...sett.map(([, s]) => s + 1));
  return {
    id,
    name,
    tags: ['plaid', 'tartan', 'check', 'textile', ...tags],
    w: size,
    h: size,
    slots,
    ...(opts.twill ? { stroke: 0.6 } : {}),
    render: ({ fill, line }: RenderContext) => {
      const alpha = opts.alpha ?? 0.55;
      let pos = 0;
      const hBands: string[] = ['', '', '', ''];
      const vBands: string[] = ['', '', '', ''];
      sett.forEach(([w, s]) => {
        if (s >= 0) {
          hBands[s] += rect(0, pos, size, w);
          vBands[s] += rect(pos, 0, w, size);
        }
        pos += w;
      });
      let out = hBands.map((d, s) => (d ? fill(d, s, { opacity: 0.9 }) : '')).join('');
      out += vBands.map((d, s) => (d ? fill(d, s, { opacity: alpha }) : '')).join('');
      if (opts.twill) {
        // fine diagonal weave texture
        let d = '';
        for (let x = -size; x < size; x += 3) d += seg(x, size, x + size, 0);
        out += line(d, 0, { opacity: 0.18, cap: 'butt' });
      }
      return out;
    },
  };
};

export default definePatterns('plaid', ['plaid', 'tartan', 'check', 'flannel', 'fabric'], 53, [
  plaid('gingham', 'Gingham', ['picnic', 'checked'], [[10, 0], [10, -1]]),
  plaid('windowpane', 'Windowpane plaid', ['thin lines', 'formal'], [[2, 0], [26, -1], [1, 1], [3, -1]], { alpha: 0.8 }),
  plaid('madras', 'Madras', ['summer', 'bright', 'multi colour'], [[6, 0], [2, -1], [3, 1], [2, -1], [8, 2], [3, 1], [2, -1], [4, 3], [4, -1]]),
  plaid('highland', 'Highland tartan', ['scottish', 'kilt'], [[12, 0], [2, 1], [4, 0], [2, 1], [12, -1], [3, 2]], { twill: true }),
  plaid('flannel', 'Flannel', ['lumberjack', 'shirt', 'cosy'], [[14, 0], [2, -1], [2, 1], [2, -1], [14, -1], [1, 2]], { twill: true }),
  plaid('balmoral', 'Royal tartan', ['heritage', 'kilt'], [[4, 0], [8, 1], [2, 2], [8, 1], [4, 0], [10, -1], [2, 3], [10, -1]], { twill: true }),
  plaid('tattersall', 'Tattersall', ['country', 'shirt', 'fine lines'], [[1.5, 0], [8, -1], [1.5, 1], [8, -1]], { alpha: 0.85 }),
  plaid('blackwatch', 'Night watch', ['dark', 'military', 'tartan'], [[10, 0], [2, -1], [2, 0], [2, -1], [10, 1], [1, 2], [10, 1], [2, -1]], { twill: true, alpha: 0.6 }),
  plaid('pinstripe', 'Pinstripe plaid', ['suit', 'thin'], [[1, 0], [6, -1], [1, 0], [6, -1], [4, 1], [6, -1]], { alpha: 0.75 }),
  plaid('buffalo-trio', 'Three-colour check', ['bold', 'blocks'], [[12, 0], [12, -1], [12, 1], [12, -1]], { alpha: 0.5 }),
  plaid('glen', 'Glen-style check', ['suit', 'woven', 'fine'], [[1, 0], [1, -1], [1, 0], [1, -1], [1, 0], [1, -1], [1, 0], [1, -1], [8, 0], [2, -1], [1, 1], [8, -1]], { alpha: 0.6 }),
  {
    id: 'dogtooth',
    name: 'Dogtooth check',
    tags: ['houndstooth', 'tweed', 'classic'],
    w: 24,
    h: 24,
    render: ({ fill }) =>
      fill(bitmap(['1111....', '1111...1', '1111..11', '1111.11.', '....1111', '...11111', '..11.111', '.11..111'].map((r) => r), 3)[0]),
  },
  {
    id: 'shepherd',
    name: "Shepherd's check",
    tags: ['twill', 'small check', 'country'],
    w: 16,
    h: 16,
    stroke: 0.8,
    render: ({ fill, line }) => fill(rect(0, 0, 8, 8)) + line(seg(8, 8, 16, 0) + seg(8, 12, 12, 8) + seg(12, 16, 16, 12) + seg(0, 16, 8, 8), 0, { cap: 'butt' }),
  },
]);
