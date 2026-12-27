'use client';

import { useState, useRef, useEffect } from 'react';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { byLightness } from '@/lib/handoff/core';
import { useToastStore } from '../../store/toastStore';
import { Download, LayoutGrid, Palette, Shapes, Shuffle, Sparkles, Undo2, Wand2 } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, OptionButton, ColourField, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';

/*
 * Abstract grid art, in the Canva-style editor:
 *   panels Styles / Shapes / Colours / Layout on the left, the artwork in the middle (click a tile to change it),
 *   picture size, Shuffle and Undo in the top bar, SVG and Download (PNG) on the right.
 *
 * The art is a grid of blocks. A block is 1×1, 2×2 or 3×3 cells (Big tiles), can be mirrored (Symmetry),
 * and holds one shape plus an optional shape on top (Extra shapes). Each shape is one SVG path in a 1×1 tile;
 * the canvas draws it with Path2D and the SVG export writes the same path, so both files match.
 * Sliders compare against random numbers stored with each cell, so moving a slider never reshuffles the art.
 */

type ShapeId =
  | 'circle' | 'half' | 'quarter' | 'diagonal' | 'ring' | 'leaf' | 'arch' | 'dot' | 'bar' | 'square'
  | 'triangle' | 'stripes' | 'target' | 'plus' | 'wave' | 'petals' | 'steps' | 'dots';
type Frame = 'square' | 'wide' | 'story' | 'poster';
type Symmetry = 'none' | 'mirror' | 'four';
type ClickMode = 'turn' | 'shape' | 'colour';
type Cell = { shape: ShapeId; turn: number; a: number; b: number; inv: boolean; x: number; extra: ShapeId; et: number };
type Art = { cells: Cell[]; seed: number };
type Block = { x: number; y: number; s: number; ci: number; fx: boolean; fy: boolean };

const SHAPES: { id: ShapeId; label: string; d: string }[] = [
  { id: 'circle', label: 'Circle', d: 'M.01 .5a.49 .49 0 1 0 .98 0a.49 .49 0 1 0 -.98 0' },
  { id: 'half', label: 'Half', d: 'M.5 0A.5 .5 0 0 1 .5 1Z' },
  { id: 'quarter', label: 'Quarter', d: 'M0 1V0A1 1 0 0 1 1 1Z' },
  { id: 'diagonal', label: 'Diagonal', d: 'M0 0H1L0 1Z' },
  { id: 'ring', label: 'Ring', d: 'M.08 .5a.42 .42 0 1 0 .84 0a.42 .42 0 1 0 -.84 0ZM.28 .5a.22 .22 0 1 0 .44 0a.22 .22 0 1 0 -.44 0Z' },
  { id: 'leaf', label: 'Leaf', d: 'M0 1A1 1 0 0 1 1 0A1 1 0 0 1 0 1Z' },
  { id: 'arch', label: 'Arch', d: 'M0 0A1 1 0 0 1 1 1H.55A.55 .55 0 0 0 0 .45Z' },
  { id: 'dot', label: 'Dot', d: 'M.28 .5a.22 .22 0 1 0 .44 0a.22 .22 0 1 0 -.44 0' },
  { id: 'bar', label: 'Bar', d: 'M0 0H.5V1H0Z' },
  { id: 'square', label: 'Block', d: 'M.18 .18H.82V.82H.18Z' },
  { id: 'triangle', label: 'Triangle', d: 'M0 1L.5 0L1 1Z' },
  { id: 'stripes', label: 'Stripes', d: 'M0 0H1V.2H0ZM0 .4H1V.6H0ZM0 .8H1V1H0Z' },
  { id: 'target', label: 'Target', d: 'M.02 .5a.48 .48 0 1 0 .96 0a.48 .48 0 1 0 -.96 0ZM.16 .5a.34 .34 0 1 0 .68 0a.34 .34 0 1 0 -.68 0ZM.3 .5a.2 .2 0 1 0 .4 0a.2 .2 0 1 0 -.4 0Z' },
  { id: 'plus', label: 'Plus', d: 'M.35 0H.65V.35H1V.65H.65V1H.35V.65H0V.35H.35Z' },
  { id: 'wave', label: 'Wave', d: 'M0 .5Q.25 .2 .5 .5T1 .5V1H0Z' },
  { id: 'petals', label: 'Petals', d: 'M0 0H.5A.5 .5 0 0 1 0 .5ZM1 0V.5A.5 .5 0 0 1 .5 0ZM1 1H.5A.5 .5 0 0 1 1 .5ZM0 1V.5A.5 .5 0 0 1 .5 1Z' },
  { id: 'steps', label: 'Steps', d: 'M0 1V.66H.33V.33H.66V0H1V1Z' },
  { id: 'dots', label: 'Four dots', d: 'M.1 .25a.15 .15 0 1 0 .3 0a.15 .15 0 1 0 -.3 0ZM.6 .25a.15 .15 0 1 0 .3 0a.15 .15 0 1 0 -.3 0ZM.1 .75a.15 .15 0 1 0 .3 0a.15 .15 0 1 0 -.3 0ZM.6 .75a.15 .15 0 1 0 .3 0a.15 .15 0 1 0 -.3 0Z' },
];
const PATH = Object.fromEntries(SHAPES.map((s) => [s.id, s.d])) as Record<ShapeId, string>;
/** Small shapes that sit on top of a tile. */
const TOPPERS: ShapeId[] = ['dot', 'ring', 'plus', 'dots', 'square', 'target'];

/** First colour is the page; with "mix" off tiles use colours 1 and 2. */
const PALETTES: { label: string; colors: string[] }[] = [
  { label: 'Bauhaus', colors: ['#f3ead8', '#1d1d1b', '#e63b2e', '#f2b707', '#1f5aa6'] },
  { label: 'Studio', colors: ['#faf9ff', '#5b2be0', '#d4fbb6', '#ffc8e8', '#17161c'] },
  { label: 'Retro', colors: ['#f4e9d8', '#d1495b', '#edae49', '#00798c', '#30638e'] },
  { label: 'Clay', colors: ['#f2e3d5', '#c2603a', '#7a3b24', '#e9b44c', '#264653'] },
  { label: 'Sunset', colors: ['#fff1e0', '#ff6b35', '#f7c548', '#7b2cbf'] },
  { label: 'Night', colors: ['#14112b', '#8b6cf6', '#d4fbb6', '#ff8fd1'] },
  { label: 'Mint', colors: ['#eef7f1', '#0f5132', '#5fbf8f', '#f4a259'] },
  { label: 'Candy', colors: ['#fff4fa', '#ff5fa2', '#ffd23f', '#3bceac', '#540d6e'] },
  { label: 'Forest', colors: ['#e8f0e0', '#1a2e1a'] },
  { label: 'Lilac', colors: ['#f0ebff', '#5b2be0'] },
  { label: 'Ink', colors: ['#f5f2eb', '#0f0f0f'] },
  { label: 'Ocean', colors: ['#cce3f5', '#0d3b5e'] },
];

const FRAMES: { id: Frame; label: string; w: number; h: number }[] = [
  { id: 'square', label: 'Square', w: 1200, h: 1200 },
  { id: 'wide', label: 'Wide', w: 1920, h: 1080 },
  { id: 'story', label: 'Story', w: 1080, h: 1920 },
  { id: 'poster', label: 'Poster', w: 1800, h: 2400 },
];
const GRIDS = [3, 4, 5, 6, 8, 10];
const MAX_CELLS = 10 * 18;

type Options = {
  colors: string[];
  mix: boolean;
  grid: number;
  gap: number;
  margin: number;
  round: number;
  big: number;
  detail: number;
  sym: Symmetry;
  line: boolean;
  lw: number;
  grain: number;
};

/* ---------- random ---------- */

const mulberry = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(list: T[], r: number) => list[Math.floor(r * list.length) % list.length];
const makeCell = (shapes: ShapeId[], rng: () => number): Cell => ({
  shape: pick(shapes, rng()),
  turn: Math.floor(rng() * 4),
  a: rng(),
  b: rng(),
  inv: false,
  x: rng(),
  extra: pick(TOPPERS, rng()),
  et: Math.floor(rng() * 4),
});
const makeArt = (shapes: ShapeId[], seed: number): Art => {
  const rng = mulberry(seed);
  return { cells: Array.from({ length: MAX_CELLS }, () => makeCell(shapes, rng)), seed };
};
const newSeed = () => Math.floor(Math.random() * 1e9);

/* ---------- styles ---------- */

const STYLES: { name: string; shapes: ShapeId[]; o: Options }[] = [
  {
    name: 'Bauhaus',
    shapes: ['circle', 'half', 'quarter', 'bar', 'triangle'],
    o: { colors: PALETTES[0].colors, mix: true, grid: 4, gap: 0, margin: 0, round: 0, big: 35, detail: 15, sym: 'none', line: false, lw: 4, grain: 25 },
  },
  {
    name: 'Mid-century',
    shapes: ['leaf', 'arch', 'quarter', 'half', 'dot'],
    o: { colors: PALETTES[2].colors, mix: true, grid: 5, gap: 8, margin: 6, round: 0, big: 25, detail: 20, sym: 'none', line: false, lw: 4, grain: 30 },
  },
  {
    name: 'Kaleidoscope',
    shapes: ['quarter', 'leaf', 'petals', 'diagonal', 'arch'],
    o: { colors: PALETTES[4].colors, mix: true, grid: 6, gap: 0, margin: 0, round: 0, big: 15, detail: 10, sym: 'four', line: false, lw: 4, grain: 0 },
  },
  {
    name: 'Memphis',
    shapes: ['triangle', 'wave', 'stripes', 'plus', 'ring', 'dots'],
    o: { colors: PALETTES[7].colors, mix: true, grid: 5, gap: 10, margin: 6, round: 24, big: 10, detail: 35, sym: 'none', line: false, lw: 4, grain: 0 },
  },
  {
    name: 'Blueprint',
    shapes: ['circle', 'ring', 'quarter', 'arch', 'target', 'diagonal'],
    o: { colors: ['#123a63', '#e6f0ff'], mix: false, grid: 5, gap: 0, margin: 4, round: 0, big: 25, detail: 0, sym: 'none', line: true, lw: 3, grain: 15 },
  },
  {
    name: 'Terracotta',
    shapes: ['arch', 'half', 'leaf', 'steps', 'quarter'],
    o: { colors: PALETTES[3].colors, mix: true, grid: 4, gap: 6, margin: 5, round: 0, big: 30, detail: 10, sym: 'mirror', line: false, lw: 4, grain: 35 },
  },
  {
    name: 'Neon night',
    shapes: ['ring', 'target', 'dot', 'quarter', 'wave'],
    o: { colors: PALETTES[5].colors, mix: true, grid: 6, gap: 6, margin: 4, round: 100, big: 15, detail: 25, sym: 'none', line: false, lw: 4, grain: 0 },
  },
  {
    name: 'Swiss',
    shapes: ['quarter', 'diagonal', 'half', 'stripes'],
    o: { colors: PALETTES[10].colors, mix: false, grid: 6, gap: 0, margin: 0, round: 0, big: 20, detail: 0, sym: 'none', line: false, lw: 4, grain: 10 },
  },
];
const styleSeed = (i: number) => 1000 + i * 77;

/* ---------- layout ---------- */

/** Tile size and position: `grid` tiles along the short side, square tiles, centred inside the margin. */
const layout = (o: Options, W: number, H: number) => {
  const k = Math.min(W, H) / 600;
  const g = o.gap * k;
  const m = (o.margin / 100) * Math.min(W, H);
  const cols = W >= H ? Math.round((o.grid * W) / H) : o.grid;
  const rows = W >= H ? o.grid : Math.round((o.grid * H) / W);
  const cell = Math.min((W - 2 * m - g * (cols - 1)) / cols, (H - 2 * m - g * (rows - 1)) / rows);
  const ox = (W - (cols * cell + (cols - 1) * g)) / 2;
  const oy = (H - (rows * cell + (rows - 1) * g)) / 2;
  return { cols, rows, cell, g, ox, oy, k };
};

/** Splits the grid into 1×1, 2×2 and 3×3 blocks, mirrored for symmetry. Same seed → same split. */
const blocksFor = (cols: number, rows: number, big: number, sym: Symmetry, seed: number): Block[] => {
  const rng = mulberry(seed ^ 0x5bd1e995);
  const mirrorX = sym !== 'none';
  const mirrorY = sym === 'four';
  const hw = mirrorX ? Math.ceil(cols / 2) : cols;
  const hh = mirrorY ? Math.ceil(rows / 2) : rows;
  const bigW = mirrorX ? Math.floor(cols / 2) : cols;
  const bigH = mirrorY ? Math.floor(rows / 2) : rows;
  const used = new Uint8Array(cols * rows);
  const free = (x: number, y: number, s: number) => {
    for (let j = y; j < y + s; j++) for (let i = x; i < x + s; i++) if (used[j * cols + i]) return false;
    return true;
  };
  const mark = (x: number, y: number, s: number) => {
    for (let j = y; j < y + s; j++) for (let i = x; i < x + s; i++) used[j * cols + i] = 1;
  };
  const out: Block[] = [];
  let ci = 0;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const r1 = rng();
      const r2 = rng();
      if (used[y * cols + x]) continue;
      let s = 1;
      if (r1 < big / 100) {
        s = r2 < 0.3 ? 3 : 2;
        while (s > 1 && (x + s > bigW || y + s > bigH || !free(x, y, s))) s--;
      }
      mark(x, y, s);
      const id = ci++;
      out.push({ x, y, s, ci: id, fx: false, fy: false });
      const mx = cols - x - s;
      const my = rows - y - s;
      if (mirrorX && mx !== x) {
        mark(mx, y, s);
        out.push({ x: mx, y, s, ci: id, fx: true, fy: false });
      }
      if (mirrorY && my !== y) {
        mark(x, my, s);
        out.push({ x, y: my, s, ci: id, fx: false, fy: true });
        if (mirrorX && mx !== x) {
          mark(mx, my, s);
          out.push({ x: mx, y: my, s, ci: id, fx: true, fy: true });
        }
      }
    }
  }
  return out;
};

/** A tile's colours: background, shape and the extra shape on top. */
const tileColors = (o: Options, c: Cell) => {
  const list = o.colors;
  let bg = list[0];
  let fg = list[1] ?? list[0];
  if (o.mix && list.length >= 3) {
    const bgI = Math.floor(c.a * list.length);
    const fgI = (bgI + 1 + Math.floor(c.b * (list.length - 1))) % list.length;
    bg = list[bgI];
    fg = list[fgI];
  }
  if (c.inv) [bg, fg] = [fg, bg];
  const others = list.filter((x) => x !== bg && x !== fg);
  const top = others.length ? others[Math.floor(c.b * 997) % others.length] : bg;
  return { bg, fg, top };
};

/** Pixel box of a block. */
const blockBox = (L: ReturnType<typeof layout>, b: Block) => ({
  x: L.ox + b.x * (L.cell + L.g),
  y: L.oy + b.y * (L.cell + L.g),
  s: b.s * L.cell + (b.s - 1) * L.g,
});

/* ---------- drawing ---------- */

let noiseTile: HTMLCanvasElement | null = null;
const noise = () => {
  if (noiseTile) return noiseTile;
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  noiseTile = c;
  return c;
};

const draw = (canvas: HTMLCanvasElement, o: Options, art: Art, W: number, H: number) => {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const L = layout(o, W, H);
  ctx.fillStyle = o.colors[0];
  ctx.fillRect(0, 0, W, H);
  for (const b of blocksFor(L.cols, L.rows, o.big, o.sym, art.seed)) {
    const c = art.cells[b.ci % art.cells.length];
    const { x, y, s } = blockBox(L, b);
    const { bg, fg, top } = tileColors(o, c);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, s, s, (o.round / 100) * (s / 2));
    ctx.clip();
    ctx.fillStyle = o.line ? o.colors[0] : bg;
    ctx.fillRect(x, y, s, s);
    ctx.translate(x + s / 2, y + s / 2);
    ctx.scale(b.fx ? -1 : 1, b.fy ? -1 : 1);
    ctx.save();
    ctx.rotate((c.turn * Math.PI) / 2);
    ctx.translate(-s / 2, -s / 2);
    ctx.scale(s, s);
    if (o.line) {
      ctx.strokeStyle = o.colors[1] ?? fg;
      ctx.lineWidth = (o.lw * L.k) / s;
      ctx.stroke(new Path2D(PATH[c.shape]));
    } else {
      ctx.fillStyle = fg;
      ctx.fill(new Path2D(PATH[c.shape]), 'evenodd');
    }
    ctx.restore();
    if (c.x < o.detail / 100) {
      ctx.rotate((c.et * Math.PI) / 2);
      ctx.translate(-s / 2, -s / 2);
      ctx.scale(s, s);
      if (o.line) {
        ctx.strokeStyle = o.colors[1] ?? fg;
        ctx.lineWidth = (o.lw * L.k) / s;
        ctx.stroke(new Path2D(PATH[c.extra]));
      } else {
        ctx.fillStyle = top;
        ctx.fill(new Path2D(PATH[c.extra]), 'evenodd');
      }
    }
    ctx.restore();
  }
  if (o.grain > 0) {
    ctx.save();
    ctx.globalAlpha = o.grain / 100;
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = ctx.createPattern(noise(), 'repeat')!;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
};

const r1 = (v: number) => Math.round(v * 100) / 100;
const toSvg = (o: Options, art: Art, W: number, H: number) => {
  const L = layout(o, W, H);
  const defs: string[] = [];
  const tiles: string[] = [];
  blocksFor(L.cols, L.rows, o.big, o.sym, art.seed).forEach((b, i) => {
    const c = art.cells[b.ci % art.cells.length];
    const box = blockBox(L, b);
    const x = r1(box.x);
    const y = r1(box.y);
    const s = r1(box.s);
    const h = r1(s / 2);
    const { bg, fg, top } = tileColors(o, c);
    const rect = `x="${x}" y="${y}" width="${s}" height="${s}" rx="${r1((o.round / 100) * h)}"`;
    const base = `translate(${r1(x + h)} ${r1(y + h)}) scale(${b.fx ? -1 : 1} ${b.fy ? -1 : 1})`;
    const paint = (fill: string) =>
      o.line
        ? `fill="none" stroke="${o.colors[1] ?? fg}" stroke-width="${Math.round(((o.lw * L.k) / s) * 10000) / 10000}"`
        : `fill="${fill}" fill-rule="evenodd"`;
    defs.push(`<clipPath id="t${i}"><rect ${rect}/></clipPath>`);
    let g = `<g clip-path="url(#t${i})"><rect ${rect} fill="${o.line ? o.colors[0] : bg}"/>`;
    g += `<path transform="${base} rotate(${c.turn * 90}) translate(${-h} ${-h}) scale(${s})" ${paint(fg)} d="${PATH[c.shape]}"/>`;
    if (c.x < o.detail / 100) g += `<path transform="${base} rotate(${c.et * 90}) translate(${-h} ${-h}) scale(${s})" ${paint(top)} d="${PATH[c.extra]}"/>`;
    tiles.push(g + '</g>');
  });
  const grain =
    o.grain > 0
      ? `<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>${defs.join('')}${grain}</defs>
<rect width="100%" height="100%" fill="${o.colors[0]}"/>
${tiles.join('\n')}
${o.grain > 0 ? `<rect width="100%" height="100%" filter="url(#grain)" opacity="${o.grain / 100}" style="mix-blend-mode:soft-light"/>` : ''}
</svg>`;
};

const download = (href: string, name: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

const ShapeIcon = ({ d, className }: { d: string; className?: string }) => (
  <svg viewBox="-0.08 -0.08 1.16 1.16" className={className} fill="currentColor" fillRule="evenodd" aria-hidden="true">
    <path d={d} />
  </svg>
);

/** A live little picture of a style. */
const StyleThumb = ({ index }: { index: number }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const st = STYLES[index];
    if (ref.current) draw(ref.current, st.o, makeArt(st.shapes, styleSeed(index)), 280, 280);
  }, [index]);
  return <canvas ref={ref} aria-hidden className="block w-full aspect-square" />;
};

/* ---------- page ---------- */

export default function GeoArt() {
  const [o, setO] = useState<Options>(STYLES[0].o);
  const [shapes, setShapes] = useState<ShapeId[]>(STYLES[0].shapes);
  const [art, setArt] = useState<Art | null>(null);
  const [history, setHistory] = useState<Art[]>([]);
  const [frameId, setFrameId] = useState<Frame>('square');
  const [clickMode, setClickMode] = useState<ClickMode>('turn');
  const [styleName, setStyleName] = useState<string | null>(STYLES[0].name);
  const frame = FRAMES.find((f) => f.id === frameId) ?? FRAMES[0];
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // first artwork after mount, the same as the first style's picture
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArt(makeArt(STYLES[0].shapes, styleSeed(0)));
  }, []);

  useEffect(() => {
    if (canvasRef.current && art) draw(canvasRef.current, o, art, frame.w, frame.h);
  }, [o, art, frame]);

  const change = (next: Art) => {
    if (art) setHistory((h) => [...h.slice(-24), art]);
    setArt(next);
  };
  const editOptions = (patch: Partial<Options>) => {
    setO((prev) => ({ ...prev, ...patch }));
    setStyleName(null);
  };
  // a palette sent from the Colour Palette tool: the lightest colour is the page, the rest are tiles
  useHandoff('geo-art', (h) => {
    if (!h.colors.length) return;
    const page = byLightness(h.colors)[0];
    const tiles = h.colors.filter((c) => c !== page).slice(0, 5);
    editOptions({ colors: [page, ...(tiles.length ? tiles : [page])], mix: tiles.length > 2 });
    useToastStore.getState().addToast('Your palette from Colour Palette is applied.', 'success');
  });
  const shuffle = () => change(makeArt(shapes, newSeed()));
  const undo = () => {
    if (!history.length) return;
    setArt(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };

  const applyStyle = (i: number) => {
    const st = STYLES[i];
    setO(st.o);
    setShapes(st.shapes);
    setStyleName(st.name);
    change(makeArt(st.shapes, styleSeed(i)));
  };

  const surprise = () => {
    const r = Math.random;
    const pal = pick(PALETTES, r());
    const pool = [...SHAPES.map((s) => s.id)].sort(() => r() - 0.5).slice(0, 3 + Math.floor(r() * 4));
    setO({
      colors: pal.colors,
      mix: pal.colors.length > 2,
      grid: pick([4, 5, 6, 6, 8], r()),
      gap: pick([0, 0, 4, 8, 12], r()),
      margin: pick([0, 0, 4, 8], r()),
      round: pick([0, 0, 0, 20, 100], r()),
      big: Math.round(r() * 40),
      detail: Math.round(r() * 35),
      sym: pick<Symmetry>(['none', 'none', 'mirror', 'four'], r()),
      line: r() < 0.15,
      lw: 3,
      grain: pick([0, 0, 15, 30], r()),
    });
    setShapes(pool);
    setStyleName(null);
    change(makeArt(pool, newSeed()));
  };

  const toggleShape = (id: ShapeId) => {
    if (!art) return;
    const next = shapes.includes(id) ? shapes.filter((s) => s !== id) : [...shapes, id];
    if (!next.length) return; // keep at least one
    setShapes(next);
    setStyleName(null);
    // tiles keep their turn and colours; only their shape is picked again from the new set
    change({ ...art, cells: art.cells.map((c) => ({ ...c, shape: next[Math.floor(Math.random() * next.length)] })) });
  };

  // click a tile: turn it, change its shape or swap its colours
  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!art) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * frame.w;
    const py = ((e.clientY - r.top) / r.height) * frame.h;
    const L = layout(o, frame.w, frame.h);
    const hit = blocksFor(L.cols, L.rows, o.big, o.sym, art.seed).find((b) => {
      const box = blockBox(L, b);
      return px >= box.x && px <= box.x + box.s && py >= box.y && py <= box.y + box.s;
    });
    if (!hit) return;
    const i = hit.ci % art.cells.length;
    const edit = (c: Cell): Cell => {
      if (clickMode === 'turn') return { ...c, turn: (c.turn + 1) % 4 };
      if (clickMode === 'shape') return { ...c, shape: shapes[(shapes.indexOf(c.shape) + 1) % shapes.length] };
      return o.mix && o.colors.length > 2 ? { ...c, a: Math.random(), b: Math.random() } : { ...c, inv: !c.inv };
    };
    change({ ...art, cells: art.cells.map((c, k) => (k === i ? edit(c) : c)) });
  };

  const palette = PALETTES.find((p) => p.colors.join() === o.colors.join())?.label;
  const name = `geo-art-${frame.w}x${frame.h}`;
  const multi = o.colors.length > 2;

  const savePng = () => {
    const c = canvasRef.current;
    if (c) download(c.toDataURL('image/png'), `${name}.png`);
  };
  const saveSvg = () => {
    if (!art) return;
    const url = URL.createObjectURL(new Blob([toSvg(o, art, frame.w, frame.h)], { type: 'image/svg+xml' }));
    download(url, `${name}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  /* ---------- panels ---------- */

  const stylesPanel = (
    <PanelSection hint="Start from a look, then make it yours.">
      <button type="button" onClick={surprise} className={cn(toolbarPrimary, 'w-full mb-3')}>
        <Wand2 className="w-4 h-4" /> Surprise me
      </button>
      <div className="grid grid-cols-2 gap-2">
        {STYLES.map((st, i) => {
          const on = styleName === st.name;
          return (
            <button
              key={st.name}
              type="button"
              onClick={() => applyStyle(i)}
              aria-pressed={on}
              className={cn(
                'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <StyleThumb index={i} />
              <span className={cn('block px-3 py-2 text-sm font-medium', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{st.name}</span>
            </button>
          );
        })}
      </div>
    </PanelSection>
  );

  const shapesPanel = (
    <>
      <PanelSection title="When you click a tile">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['turn', 'Turn it'],
              ['shape', 'New shape'],
              ['colour', 'Swap colour'],
            ] as const
          ).map(([id, label]) => (
            <OptionButton key={id} selected={clickMode === id} onClick={() => setClickMode(id)} className="text-[13px] px-1">
              {label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Shapes to mix" hint={`${shapes.length} of ${SHAPES.length} in use. Shuffle for a new layout.`}>
        <div className="grid grid-cols-3 gap-2">
          {SHAPES.map((s) => {
            const on = shapes.includes(s.id);
            return (
              <OptionButton key={s.id} selected={on} onClick={() => toggleShape(s.id)} className="h-auto py-3 flex-col gap-1.5 px-1 text-[13px]">
                <ShapeIcon d={s.d} className="w-8 h-8" />
                {s.label}
              </OptionButton>
            );
          })}
        </div>
      </PanelSection>
      <div className="divide-y divide-gray-100 dark:divide-white/10">
        <SliderRow id="ga-big" title="Big tiles" value={o.big} display={`${o.big}%`} min={0} max={60} onChange={(v) => editOptions({ big: v })} minLabel="All small" maxLabel="Many big" />
        <SliderRow id="ga-detail" title="Extra shapes on top" value={o.detail} display={`${o.detail}%`} min={0} max={60} onChange={(v) => editOptions({ detail: v })} minLabel="None" maxLabel="Lots" />
      </div>
    </>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colour sets">
        <div className="grid grid-cols-2 gap-2">
          {PALETTES.map((p) => {
            const on = palette === p.label;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => editOptions({ colors: p.colors, mix: p.colors.length > 2 })}
                aria-pressed={on}
                className={cn(
                  'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="flex h-9">
                  {p.colors.map((c, i) => (
                    <span key={i} className="flex-1" style={{ background: c }} />
                  ))}
                </span>
                <span className={cn('block px-3 py-1.5 text-sm font-medium', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{p.label}</span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection>
        <div className="grid gap-4">
          {multi && (
            <div className="flex items-center justify-between gap-4">
              <span>
                <span className={cn(rowTitle, 'block')}>Mix colours</span>
                <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Every tile gets its own pair</span>
              </span>
              <Switch checked={o.mix} onChange={() => editOptions({ mix: !o.mix })} label="Mix colours" />
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <span>
              <span className={cn(rowTitle, 'block')}>Line art</span>
              <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Draw outlines, not filled shapes</span>
            </span>
            <Switch checked={o.line} onChange={() => editOptions({ line: !o.line })} label="Line art" />
          </div>
        </div>
        {o.line && <SliderRow id="ga-lw" title="Line width" value={o.lw} display={`${o.lw}`} min={1} max={12} onChange={(v) => editOptions({ lw: v })} />}
      </PanelSection>
      <PanelSection title="Your colours">
        <div className="grid gap-3">
          {o.colors.map((c, i) => (
            <ColourField
              key={i}
              id={`ga-c${i}`}
              label={i === 0 ? 'Background' : multi ? `Colour ${i}` : o.line ? 'Lines' : 'Shapes'}
              value={c}
              onChange={(v) => editOptions({ colors: o.colors.map((x, k) => (k === i ? v : x)) })}
            />
          ))}
        </div>
        {!multi && (
          <button type="button" onClick={() => editOptions({ colors: [o.colors[1], o.colors[0]] })} className={cn(toolbarSecondary, 'mt-3 w-full')}>
            Swap colours
          </button>
        )}
      </PanelSection>
    </>
  );

  const layoutPanel = (
    <>
      <PanelSection title="Grid" hint="Tiles along the short side">
        <div className="grid grid-cols-3 gap-2">
          {GRIDS.map((g) => (
            <OptionButton key={g} selected={o.grid === g} onClick={() => editOptions({ grid: g })} className="tabular-nums">
              {g}×{g}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Symmetry">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['none', 'None'],
              ['mirror', 'Mirror'],
              ['four', 'Four-way'],
            ] as const
          ).map(([id, label]) => (
            <OptionButton key={id} selected={o.sym === id} onClick={() => editOptions({ sym: id })} className="text-sm px-1">
              {label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <div className="divide-y divide-gray-100 dark:divide-white/10">
        <SliderRow id="ga-gap" title="Gap" value={o.gap} display={`${o.gap}`} min={0} max={30} onChange={(v) => editOptions({ gap: v })} minLabel="None" maxLabel="Wide" />
        <SliderRow id="ga-margin" title="Margin" value={o.margin} display={`${o.margin}%`} min={0} max={15} onChange={(v) => editOptions({ margin: v })} minLabel="Edge to edge" maxLabel="Poster" />
        <SliderRow id="ga-round" title="Round corners" value={o.round} display={`${o.round}%`} min={0} max={100} onChange={(v) => editOptions({ round: v })} minLabel="Sharp" maxLabel="Round" />
        <SliderRow id="ga-grain" title="Paper grain" value={o.grain} display={`${o.grain}%`} min={0} max={60} onChange={(v) => editOptions({ grain: v })} minLabel="Smooth" maxLabel="Printed" />
      </div>
    </>
  );

  const hint = { turn: 'Click any tile to turn it', shape: 'Click any tile to give it a new shape', colour: 'Click any tile to swap its colours' }[clickMode];

  return (
    <div className="w-full">
      <SEOHelmet
        title="Geo Art Generator — Abstract Geometric Art, Posters and Wallpapers"
        description="Make abstract geometric art from ready styles like Bauhaus and Mid-century. Mix 18 shapes, big tiles, symmetry, line art and paper grain, click tiles to change them, then download PNG or SVG."
      />
      <Editor
        tabs={[
          { id: 'styles', label: 'Styles', icon: Sparkles, content: stylesPanel },
          { id: 'shapes', label: 'Shapes', icon: Shapes, content: shapesPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'layout', label: 'Layout', icon: LayoutGrid, content: layoutPanel },
        ]}
        aspect={frame.w / frame.h}
        toolbar={
          <>
            <ToolbarSegment
              label="Picture size"
              value={frameId}
              onChange={setFrameId}
              options={FRAMES.map((f) => ({ value: f.id, label: f.label, title: `${f.w}×${f.h} px` }))}
            />
            <button type="button" onClick={shuffle} className={cn(toolbarSecondary, 'w-10 px-0 sm:w-auto sm:px-3.5')} aria-label="Shuffle">
              <Shuffle className="w-4 h-4" />
              <span className="hidden sm:inline">Shuffle</span>
            </button>
            <button type="button" onClick={undo} disabled={!history.length} className={cn(toolbarSecondary, 'w-10 px-0')} aria-label="Undo" title="Undo">
              <Undo2 className="w-4 h-4" />
            </button>
          </>
        }
        actions={
          <>
            <button type="button" onClick={saveSvg} className={toolbarSecondary}>
              SVG
            </button>
            <button type="button" onClick={savePng} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={
          <canvas
            ref={canvasRef}
            onClick={onCanvasClick}
            role="img"
            aria-label={`Geometric artwork. ${hint}.`}
            className="absolute inset-0 w-full h-full cursor-pointer"
          />
        }
        footer={`${hint} · PNG ${frame.w}×${frame.h} px · SVG stays sharp at any size`}
      />
    </div>
  );
}
