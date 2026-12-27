'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Download, Eye, Grid2x2, ImageUp, Palette, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, StageDropZone, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { handoffFile } from '@/lib/handoff/client';
import { useToastStore } from '../../store/toastStore';

/*
 * Photo to pixel art, in the Canva-style editor:
 *   panels Pixels / Colours / Adjust on the left, the live result in the middle (hold Compare to see the photo),
 *   Compare, Replace and Remove in the top bar, download size and Download on the right.
 * Everything runs in the browser; the photo is never uploaded.
 */

type Rgb = [number, number, number];
type Size = 'tiny' | 'normal' | 'large';

const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const PALETTES: { id: string; label: string; colors: Rgb[] | null }[] = [
  { id: 'original', label: 'Original', colors: null },
  { id: 'handheld', label: 'Handheld', colors: [[15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]] },
  { id: 'console', label: '8-bit', colors: [[124, 124, 124], [0, 0, 252], [0, 0, 188], [68, 40, 188], [148, 0, 132], [168, 0, 32], [168, 16, 0], [136, 20, 0], [80, 48, 0], [0, 120, 0], [0, 104, 0], [0, 88, 0], [0, 64, 88], [0, 0, 0], [252, 252, 252], [60, 188, 252]] },
  { id: 'home', label: 'Home computer', colors: [[0, 0, 0], [255, 255, 255], [136, 0, 0], [170, 255, 238], [204, 68, 204], [0, 204, 85], [0, 0, 170], [238, 238, 119], [221, 136, 85], [102, 68, 0], [255, 119, 119], [51, 51, 51], [119, 119, 119], [170, 255, 102], [0, 136, 255], [187, 187, 187]] },
  { id: 'studio', label: 'Studio', colors: ['#17161c', '#5b2be0', '#8b6cf6', '#c8b6f9', '#d4fbb6', '#ffc8e8', '#fff3c4', '#faf9ff'].map(hex) },
  { id: 'pastel', label: 'Pastel', colors: [[255, 179, 186], [255, 223, 186], [255, 255, 186], [186, 255, 201], [186, 225, 255], [218, 186, 255], [255, 255, 255], [90, 90, 110]] },
  { id: 'sunset', label: 'Sunset', colors: ['#2b1b3d', '#7b2cbf', '#ef476f', '#ff6b35', '#f7c548', '#fff1e0'].map(hex) },
  { id: 'ocean', label: 'Ocean', colors: ['#03122b', '#0d3b5e', '#1f5aa6', '#3fa7d6', '#9be3f0', '#f1fbff'].map(hex) },
  { id: 'sepia', label: 'Sepia', colors: ['#2b1d0e', '#5c3d1e', '#8b6239', '#b98d5f', '#dcc39a', '#f6ead2'].map(hex) },
  { id: 'mono', label: 'Black & white', colors: [[0, 0, 0], [255, 255, 255]] },
];

type Options = {
  block: number;
  palette: string;
  dither: boolean;
  levels: number; // colour detail for Original: 2–16 steps per channel, 16 = all
  grid: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  /** "Your palette" (palette id "mine"), sent from the Colour Palette tool. */
  custom: Rgb[] | null;
};
const DEFAULTS: Options = { block: 8, palette: 'original', dither: false, levels: 16, grid: false, brightness: 0, contrast: 0, saturation: 0, custom: null };
/** The palettes to show: "Your palette" first when there is one. */
const palettesFor = (o: Options) => (o.custom ? [{ id: 'mine', label: 'Your palette', colors: o.custom }, ...PALETTES] : PALETTES);
const MAX_SIDE = 512;

const nearest = (r: number, g: number, b: number, pal: Rgb[]): Rgb => {
  let best = pal[0];
  let bd = Infinity;
  for (const p of pal) {
    const d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
};

/** How many pixel-art pixels the photo becomes. */
const gridOf = (img: HTMLImageElement, block: number) => {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  return {
    w: Math.max(1, Math.floor((img.naturalWidth * scale) / block)),
    h: Math.max(1, Math.floor((img.naturalHeight * scale) / block)),
  };
};

/** The pixel-art image at one pixel per block. */
const pixelate = (img: HTMLImageElement, o: Options) => {
  const { w, h } = gridOf(img, o.block);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;

  // adjust: brightness, contrast, saturation (−100…100)
  const bright = o.brightness * 1.28;
  const k = (259 * (o.contrast * 1.28 + 255)) / (255 * (259 - o.contrast * 1.28));
  const sat = 1 + o.saturation / 100;
  const buf = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    let r = px[i] + bright;
    let g = px[i + 1] + bright;
    let b = px[i + 2] + bright;
    r = k * (r - 128) + 128;
    g = k * (g - 128) + 128;
    b = k * (b - 128) + 128;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    buf[j] = l + (r - l) * sat;
    buf[j + 1] = l + (g - l) * sat;
    buf[j + 2] = l + (b - l) * sat;
  }

  // colours: snap to the palette (or to fewer steps), optionally spreading the error (Floyd–Steinberg)
  const pal = palettesFor(o).find((p) => p.id === o.palette)?.colors ?? null;
  const step = 255 / (o.levels - 1);
  const snap = (r: number, g: number, b: number): Rgb => {
    if (pal) return nearest(r, g, b, pal);
    if (o.levels >= 16) return [r, g, b];
    return [Math.round(r / step) * step, Math.round(g / step) * step, Math.round(b / step) * step];
  };
  const spread = o.dither && (pal || o.levels < 16);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 3;
      const r = Math.min(255, Math.max(0, buf[j]));
      const g = Math.min(255, Math.max(0, buf[j + 1]));
      const b = Math.min(255, Math.max(0, buf[j + 2]));
      const [nr, ng, nb] = snap(r, g, b);
      const i = (y * w + x) * 4;
      px[i] = nr;
      px[i + 1] = ng;
      px[i + 2] = nb;
      if (!spread) continue;
      const er = r - nr;
      const eg = g - ng;
      const eb = b - nb;
      const push = (dx: number, dy: number, f: number) => {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || xx >= w || yy >= h) return;
        const q = (yy * w + xx) * 3;
        buf[q] += er * f;
        buf[q + 1] += eg * f;
        buf[q + 2] += eb * f;
      };
      push(1, 0, 7 / 16);
      push(-1, 1, 3 / 16);
      push(0, 1, 5 / 16);
      push(1, 1, 1 / 16);
    }
  }
  ctx.putImageData(data, 0, 0);
  return c;
};

/** Blow the tiny image up with hard edges, optionally with grid lines. */
const enlarge = (small: HTMLCanvasElement, target: HTMLCanvasElement, cell: number, grid: boolean) => {
  target.width = small.width * cell;
  target.height = small.height * cell;
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, target.width, target.height);
  if (grid && cell >= 4) {
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= small.width; x++) {
      ctx.moveTo(x * cell + 0.5, 0);
      ctx.lineTo(x * cell + 0.5, target.height);
    }
    for (let y = 0; y <= small.height; y++) {
      ctx.moveTo(0, y * cell + 0.5);
      ctx.lineTo(target.width, y * cell + 0.5);
    }
    ctx.stroke();
  }
};

const Swatches = ({ colors }: { colors: Rgb[] | null }) =>
  colors ? (
    <span className="flex h-6 rounded-md overflow-hidden">
      {colors.slice(0, 8).map((c, i) => (
        <span key={i} className="flex-1" style={{ background: `rgb(${c.join(',')})` }} />
      ))}
    </span>
  ) : (
    <span className="block h-6 rounded-md" style={{ background: 'linear-gradient(90deg,#ff6b6b,#ffd93d,#6bff95,#4dd8ff,#8b6cf6)' }} />
  );

/* ---------- page ---------- */

export default function PixelArt() {
  const [o, setO] = useState<Options>(DEFAULTS);
  const set = <K extends keyof Options>(key: K, value: Options[K]) => setO((prev) => ({ ...prev, [key]: value }));
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [name, setName] = useState('pixel-art');
  const [size, setSize] = useState<Size>('normal');
  const [comparing, setComparing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const smallRef = useRef<HTMLCanvasElement | null>(null);
  const replaceRef = useRef<HTMLInputElement>(null);

  const open = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setSrc((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
      setName(file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'pixel-art');
    };
    im.src = url;
  }, []);
  useFilePaste((files) => files[0] && open(files[0]));
  // a palette (and maybe a picture) sent from the Colour Palette tool
  useHandoff('pixel-art', (h) => {
    if (h.colors.length) setO((prev) => ({ ...prev, custom: h.colors.map(hex), palette: 'mine' }));
    const f = handoffFile(h);
    if (f) open(f);
    useToastStore.getState().addToast(f ? 'Your picture and palette from Colour Palette are here.' : 'Your palette from Colour Palette is selected.', 'success');
  });

  const remove = () => {
    if (src) URL.revokeObjectURL(src);
    setImg(null);
    setSrc(null);
  };

  // live result
  useEffect(() => {
    if (!img || !canvasRef.current) return;
    const small = pixelate(img, o);
    smallRef.current = small;
    enlarge(small, canvasRef.current, o.block, o.grid);
  }, [img, o]);

  const dims = img ? gridOf(img, o.block) : { w: 0, h: 0 };
  const cellFor = (s: Size) => (s === 'tiny' ? 1 : s === 'normal' ? o.block : Math.min(o.block * 2, Math.floor(4096 / Math.max(dims.w, dims.h, 1))));
  const outW = dims.w * cellFor(size);
  const outH = dims.h * cellFor(size);

  const save = () => {
    const small = smallRef.current;
    if (!small) return;
    const out = document.createElement('canvas');
    enlarge(small, out, cellFor(size), o.grid && size !== 'tiny');
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `${name}-pixel-${out.width}x${out.height}.png`;
    a.click();
  };

  const palette = palettesFor(o).find((p) => p.id === o.palette);
  const aspect = img ? img.naturalWidth / img.naturalHeight : 4 / 3;

  /* ---------- panels ---------- */

  const pixelsPanel = (
    <>
      <div className="-mt-4">
        <SliderRow id="pa-block" title="Pixel size" value={o.block} display={`${o.block} px`} min={2} max={32} onChange={(v) => set('block', v)} minLabel="Fine" maxLabel="Chunky" />
      </div>
      <p className="-mt-2 pb-5 text-sm text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-white/10">
        {img ? `${dims.w} × ${dims.h} pixels` : 'Add a photo to see the result.'}
      </p>
      <PanelSection>
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className={cn(rowTitle, 'block')}>Grid lines</span>
            <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Show a thin line around every pixel</span>
          </span>
          <Switch checked={o.grid} onChange={() => set('grid', !o.grid)} label="Grid lines" />
        </div>
      </PanelSection>
    </>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Palette" hint="Snap every pixel to a set of colours">
        <div className="grid grid-cols-2 gap-2">
          {palettesFor(o).map((p) => {
            const on = o.palette === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => set('palette', p.id)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl border-[1.5px] p-2 text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15 bg-ft-lilac/40' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <Swatches colors={p.colors} />
                <span className={cn('block mt-1.5 text-sm font-medium truncate', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
                  {p.label}
                </span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      {!palette?.colors && (
        <div className="border-b border-gray-100 dark:border-white/10">
          <SliderRow
            id="pa-levels"
            title="Colour detail"
            value={o.levels}
            display={o.levels >= 16 ? 'All' : `${o.levels} steps`}
            min={2}
            max={16}
            onChange={(v) => set('levels', v)}
            minLabel="Posterised"
            maxLabel="All colours"
          />
        </div>
      )}
      <PanelSection>
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className={cn(rowTitle, 'block')}>Dithering</span>
            <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Mix pixels to fake in-between colours, like old games</span>
          </span>
          <Switch checked={o.dither} onChange={() => set('dither', !o.dither)} label="Dithering" />
        </div>
      </PanelSection>
    </>
  );

  const adjustPanel = (
    <div className="divide-y divide-gray-100 dark:divide-white/10 -mt-4">
      <SliderRow id="pa-bright" title="Brightness" value={o.brightness} display={`${o.brightness}`} min={-100} max={100} onChange={(v) => set('brightness', v)} />
      <SliderRow id="pa-contrast" title="Contrast" value={o.contrast} display={`${o.contrast}`} min={-100} max={100} onChange={(v) => set('contrast', v)} />
      <SliderRow id="pa-sat" title="Saturation" value={o.saturation} display={`${o.saturation}`} min={-100} max={100} onChange={(v) => set('saturation', v)} />
      <div className="pt-5">
        <button
          type="button"
          onClick={() => setO((prev) => ({ ...prev, brightness: 0, contrast: 0, saturation: 0 }))}
          className={cn(toolbarSecondary, 'w-full')}
        >
          Reset adjustments
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Pixel Art Generator — Convert Photos to Pixel Art"
        description="Turn any photo into pixel art with retro and pastel palettes, dithering, colour detail and grid lines. Live preview, free and browser-based."
      />
      <Editor
        tabs={[
          { id: 'pixels', label: 'Pixels', icon: Grid2x2, content: pixelsPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, content: adjustPanel },
        ]}
        aspect={aspect}
        toolbar={
          img ? (
            <>
              <button
                type="button"
                className={toolbarSecondary}
                onPointerDown={() => setComparing(true)}
                onPointerUp={() => setComparing(false)}
                onPointerLeave={() => setComparing(false)}
                onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setComparing(true)}
                onKeyUp={() => setComparing(false)}
                title="Hold to see the original photo"
              >
                <Eye className="w-4 h-4" />
                <span className="hidden sm:inline">Hold to compare</span>
              </button>
              <button type="button" onClick={() => replaceRef.current?.click()} className={toolbarSecondary} title="Use another photo">
                <ImageUp className="w-4 h-4" />
                <span className="hidden sm:inline">Replace</span>
              </button>
              <button type="button" onClick={remove} className={toolbarSecondary} aria-label="Remove photo" title="Remove photo">
                <Trash2 className="w-4 h-4" />
              </button>
              <input
                ref={replaceRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) open(f);
                  e.target.value = '';
                }}
              />
            </>
          ) : (
            <span className="px-1 text-sm text-gray-500 dark:text-gray-400">Add a photo to start</span>
          )
        }
        actions={
          <>
            <ToolbarSegment
              label="Download size"
              value={size}
              onChange={setSize}
              options={[
                { value: 'tiny', label: 'Tiny', title: '1 pixel per block' },
                { value: 'normal', label: 'Normal' },
                { value: 'large', label: 'Large' },
              ]}
            />
            <button type="button" onClick={save} disabled={!img} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={
          img ? (
            <>
              <canvas ref={canvasRef} role="img" aria-label="Pixel art result" className="absolute inset-0 w-full h-full" style={{ imageRendering: 'pixelated' }} />
              {comparing && src && (
                <img src={src} alt="Original photo" className="absolute inset-0 w-full h-full object-cover" />
              )}
              {comparing && (
                <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">Original</span>
              )}
            </>
          ) : (
            <StageDropZone onFile={open} />
          )
        }
        canvasClassName={img ? '' : 'ring-0'}
        footer={img ? `PNG ${outW}×${outH} px · Made in your browser, your photo is never uploaded` : 'Your photo stays on your device. Nothing is uploaded.'}
      />
    </div>
  );
}
