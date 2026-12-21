import { bitmap, range, rect, rng } from '../engine/geometry';
import type { RenderContext } from '../engine/types';
import { definePatterns, type PatternSpec } from './define';

const PX = 3;

/**
 * A pixel sprite repeated on a grid. `gap` empty pixels surround it; `stagger` shifts every other
 * row by half a tile. Density shrinks each pixel into a dot-matrix look.
 */
const sprite = (id: string, name: string, tags: string[], rows: string[], gap = 2, stagger = false): PatternSpec => {
  const cols = Math.max(...rows.map((r) => r.length));
  const w = (cols + gap) * PX;
  const h = (rows.length + gap) * PX * (stagger ? 2 : 1);
  const slots = Math.max(1, ...rows.join('').split('').map((c) => '1234'.indexOf(c) + 1));
  return {
    id,
    name,
    tags: ['sprite', ...tags],
    w,
    h,
    slots,
    density: true,
    render: ({ fill, k }: RenderContext) => {
      const inset = (PX * (1 - Math.min(1, k))) / 2;
      const draw = (ox: number, oy: number) => bitmap(rows, PX, ox, oy, inset);
      const a = draw((gap * PX) / 2, (gap * PX) / 2);
      const b = stagger ? draw((gap * PX) / 2 + w / 2, (gap * PX) / 2 + h / 2) : ['', '', '', ''];
      return range(4).map((s) => (a[s] || b[s] ? fill(a[s] + b[s], s) : '')).join('');
    },
  };
};

export default definePatterns('pixel', ['pixel', 'pixel art', '8 bit', 'retro', 'game'], 49, [
  sprite('hearts', 'Pixel hearts', ['love', 'heart'], ['.11.11.', '1111111', '1111111', '.11111.', '..111..', '...1...'], 3, true),
  sprite('stars', 'Pixel stars', ['star'], ['...1...', '...1...', '1111111', '.11111.', '..111..', '.11.11.', '.1...1.'], 3, true),
  sprite('arrows', 'Pixel arrows', ['arrow', 'up'], ['...1...', '..111..', '.11111.', '1111111', '..111..', '..111..', '..111..'], 2),
  sprite('clouds', 'Pixel clouds', ['sky', 'weather'], ['...111...', '..11111..', '.1111111.', '111111111', '.1111111.'], 4, true),
  sprite('flowers', 'Pixel flowers', ['flower', 'garden'], ['..1.1..', '.11111.', '..121..', '.11111.', '..1.1..', '...3...', '..33...'], 3, true),
  sprite('smileys', 'Pixel smileys', ['face', 'happy', 'emoji'], ['..1111..', '.111111.', '11211211', '11111111', '12111121', '11222211', '.111111.', '..1111..'], 3),
  sprite('bolts', 'Pixel bolts', ['lightning', 'energy'], ['...111', '..111.', '.111..', '111111', '..111.', '.111..', '.11...', '11....'], 3, true),
  sprite('keys', 'Pixel keys', ['key', 'lock'], ['.111.....', '1...1....', '1...11111', '1...1.1.1', '.111.....'], 3),
  sprite('coins', 'Pixel coins', ['money', 'gold', 'token'], ['.1111.', '112211', '121111', '121111', '112211', '.1111.'], 3, true),
  sprite('trees', 'Pixel pines', ['tree', 'forest', 'christmas'], ['...1...', '..111..', '.11111.', '..111..', '.11111.', '1111111', '...2...', '...2...'], 2),
  sprite('cats', 'Pixel cats', ['cat', 'kitten', 'animal'], ['1.....1', '11...11', '1111111', '1211121', '1111111', '1112111', '.11111.'], 3, true),
  sprite('gems', 'Pixel gems', ['jewel', 'diamond', 'crystal'], ['.11111.', '1221221', '.12221.', '..121..', '...1...'], 3, true),
  sprite('cherries', 'Pixel cherries', ['fruit', 'cherry'], ['.....3...', '....3.3..', '...3...3.', '.11...11.', '1211.1211', '1111.1111', '.11...11.'], 3),
  {
    id: 'noise',
    name: 'Pixel noise',
    tags: ['static', 'random', 'mosaic'],
    w: 48,
    h: 48,
    slots: 2,
    density: true,
    render: ({ fill, k }) => {
      const r = rng(4);
      const inset = (4 * (1 - Math.min(1, k))) / 2;
      let a = '';
      let b = '';
      for (let y = 0; y < 12; y++)
        for (let x = 0; x < 12; x++) {
          const v = r();
          if (v < 0.28) a += rect(x * 4 + inset, y * 4 + inset, 4 - inset * 2, 4 - inset * 2);
          else if (v < 0.4) b += rect(x * 4 + inset, y * 4 + inset, 4 - inset * 2, 4 - inset * 2);
        }
      return fill(a) + fill(b, 1);
    },
  },
  {
    id: 'dither',
    name: 'Dither gradient',
    tags: ['bayer', 'gradient', 'ordered dither'],
    w: 64,
    h: 16,
    render: ({ fill }) => {
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      let d = '';
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 32; x++) {
          // brightness ramps up and back down across the tile so the edges meet
          const t = 1 - Math.abs(x / 16 - 1);
          if (bayer[(y % 4) * 4 + (x % 4)] / 16 < t) d += rect(x * 2, y * 2, 2, 2);
        }
      return fill(d);
    },
  },
  {
    id: 'pixel-waves',
    name: 'Pixel waves',
    tags: ['stepped', 'wave', 'blocky'],
    w: 48,
    h: 24,
    slots: 2,
    render: ({ fill }) => {
      let a = '';
      let b = '';
      for (let x = 0; x < 16; x++) {
        const y = Math.round(3 + 2.5 * Math.sin((x / 16) * Math.PI * 2));
        a += rect(x * 3, y * 3, 3, 3);
        b += rect(x * 3, (y + 4) * 3, 3, 3);
      }
      return fill(a) + fill(b, 1);
    },
  },
]);
