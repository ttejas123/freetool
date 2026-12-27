'use client';

/*
 * Recolour: puts the palette onto a picture (palette transfer, palette only with dithering, or a
 * gradient map), with intensity, a before/after split, and limits (inside or outside a box, the
 * subject or the background). Previews run in a worker at up to 1200 px; downloads at full size.
 * Pictures never leave the device.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, RefreshCw, X } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import type { Img } from '../../image-filter/engine/types';
import { DEFAULT_RECOLOR, type Box, type Dither, type RecolorMode, type RecolorOptions } from '../engine/recolor';
import type { MaskSpec } from '../worker/recolor';
import { Cancelled, RecolorClient } from '../worker/recolorClient';
import type { Picture } from './Extractor';
import { SendTo } from './SendTo';
import { useSubjects } from './subject';

export type Where = 'all' | 'box-in' | 'box-out' | 'subject' | 'background';

const PREVIEW_SIDE = 1200;
/** Largest download, in pixels (bigger pictures are scaled down to this). */
const EXPORT_PIXELS = 16_000_000;
const MAX_BYTES = 40 * 1024 * 1024;
let rid = 0;

interface Source {
  id: string;
  name: string;
  bitmap: ImageBitmap;
  /** Opened here (closed when replaced), not borrowed from the Image tab. */
  owned: boolean;
}

/** Pixels of a bitmap with at most `maxPixels` pixels (or longest side `side`). */
const pixelsOf = (bmp: ImageBitmap, limit: { side?: number; pixels?: number }): Img => {
  let k = 1;
  if (limit.side) k = Math.min(1, limit.side / Math.max(bmp.width, bmp.height));
  if (limit.pixels) k = Math.min(k, Math.sqrt(limit.pixels / (bmp.width * bmp.height)));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
};

const pngOf = async (img: Img) => {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c.convertToBlob({ type: 'image/png' });
};

/** `paletteKey`: the palette as "#rrggbb,#rrggbb,…" (a string, so it only changes when a colour does). */
export const useRecolor = (paletteKey: string) => {
  const palette = useMemo(() => paletteKey.split(',').filter(Boolean), [paletteKey]);
  const [src, setSrc] = useState<Source | null>(null);
  const [base, setBase] = useState<Img | null>(null);
  const [out, setOut] = useState<Img | null>(null);
  const [opts, setOpts] = useState<RecolorOptions>(DEFAULT_RECOLOR);
  const [off, setOff] = useState<string[]>([]);
  const [where, setWhere] = useState<Where>('all');
  const [box, setBox] = useState<Box | null>(null);
  const [feather, setFeather] = useState(8);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subjects = useSubjects();
  const { masks, find } = subjects;
  const client = useRef<RecolorClient | null>(null);
  const srcRef = useRef<Source | null>(null);

  useEffect(() => {
    const c = new RecolorClient();
    client.current = c;
    return () => {
      c.dispose();
      if (srcRef.current?.owned) srcRef.current.bitmap.close();
    };
  }, []);

  const used = useMemo(() => palette.filter((h) => !off.includes(h)), [palette, off]);

  const adopt = (s: Source) => {
    const prev = srcRef.current;
    if (prev?.owned && prev !== s) prev.bitmap.close();
    srcRef.current = s;
    setSrc(s);
    setBox(null);
    setOut(null);
    setError(null);
    setBase(pixelsOf(s.bitmap, { side: PREVIEW_SIDE }));
  };

  const open = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return setError(`${f.name || 'This file'} is not a picture.`);
    if (f.size > MAX_BYTES) return setError(`${f.name} is larger than 40 MB.`);
    try {
      const bitmap = await createImageBitmap(f, { imageOrientation: 'from-image' });
      adopt({ id: `rc${++rid}`, name: f.name.replace(/\.[^.]+$/, '') || 'picture', bitmap, owned: true });
    } catch {
      setError(`${f.name || 'This picture'} could not be opened.`);
    }
  };
  const borrow = (p: Picture) => adopt({ id: `img-${p.id}`, name: p.name.replace(/\.[^.]+$/, '') || 'picture', bitmap: p.bitmap, owned: false });
  const clear = () => {
    if (srcRef.current?.owned) srcRef.current.bitmap.close();
    srcRef.current = null;
    setSrc(null);
    setBase(null);
    setOut(null);
    setBox(null);
  };

  /** The mask for the chosen limit; `undefined` = not ready yet (no box drawn, subject not found). */
  const spec = useMemo((): MaskSpec | undefined => {
    if (where === 'all') return null;
    if (where === 'box-in' || where === 'box-out') return box && box.w > 0.005 && box.h > 0.005 ? { kind: 'box', box, invert: where === 'box-out', feather } : undefined;
    const m = src ? masks[src.id] : undefined;
    return m ? { kind: 'subject', data: m.data, width: m.width, height: m.height, invert: where === 'background', feather } : undefined;
  }, [where, box, feather, masks, src]);

  const full = useMemo(() => ({ ...opts, palette: used }), [opts, used]);
  const ready = !!base && used.length > 0 && spec !== undefined;

  // live preview
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      if ((where === 'subject' || where === 'background') && src && !masks[src.id]) find(src.id, src.bitmap);
      if (!base || !ready || !client.current) {
        setOut(null);
        setBusy(false);
        return;
      }
      setBusy(true);
      client.current
        .run(base, full, spec ?? null)
        .then((img) => {
          if (!live) return;
          setOut(img);
          setError(null);
          setBusy(false);
        })
        .catch((e) => {
          if (!live || e instanceof Cancelled) return;
          setError(e instanceof Error ? e.message : 'The picture could not be recoloured.');
          setBusy(false);
        });
    }, 50);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [base, full, spec, ready, where, src, masks, find]);

  /** Full-size result as PNG (scaled to at most 16 MP). */
  const render = async () => {
    if (!src || !ready || !client.current) return null;
    const img = pixelsOf(src.bitmap, { pixels: EXPORT_PIXELS });
    const done = await client.current.run(img, full, spec ?? null, 'export');
    return { blob: await pngOf(done), name: `${src.name}-recoloured.png`, width: done.width, height: done.height };
  };

  const download = async () => {
    setSaving(true);
    try {
      const r = await render();
      if (!r) return;
      const url = URL.createObjectURL(r.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = r.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      if (!(e instanceof Cancelled)) setError(e instanceof Error ? e.message : 'The picture could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const scaled = src ? src.bitmap.width * src.bitmap.height > EXPORT_PIXELS : false;
  return { palette, src, base, out, opts, setOpts, off, setOff, used, where, setWhere, box, setBox, feather, setFeather, busy, saving, error, open, borrow, clear, render, download, subjects, ready, spec, scaled };
};
export type Recolor = ReturnType<typeof useRecolor>;

/* ---------------- stage ---------------- */

const paint = (c: HTMLCanvasElement | null, img: Img | null) => {
  if (!c || !img) return;
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
};

export const RecolorStage = ({ rc, onOpen }: { rc: Recolor; onOpen: () => void }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [split, setSplit] = useState(0.5);
  const [draft, setDraft] = useState<Box | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // the box being drawn, also kept in a ref: pointer-up can fire before the last move re-renders
  const drawn = useRef<Box | null>(null);
  const base = rc.base;
  const boxing = rc.where === 'box-in' || rc.where === 'box-out';

  useEffect(() => {
    const el = wrap.current;
    if (!el || !base) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const k = Math.min(width / base.width, height / base.height);
      setFit({ w: Math.max(1, Math.floor(base.width * k)), h: Math.max(1, Math.floor(base.height * k)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [base]);
  useEffect(() => paint(before.current, base), [base]);
  useEffect(() => paint(after.current, rc.out ?? base), [rc.out, base]);

  if (!base)
    return (
      <div className="absolute inset-0 grid place-items-center p-6">
        <button type="button" onClick={onOpen} className="w-full max-w-md h-56 rounded-2xl border-2 border-dashed border-gray-300 dark:border-white/20 flex flex-col items-center justify-center gap-2 text-sm text-gray-500 hover:border-ft-purple hover:bg-ft-lilac/40">
          <ImagePlus className="w-8 h-8 text-ft-purple" strokeWidth={1.6} />
          Choose, drop or paste a picture to recolour
        </button>
      </div>
    );

  const at = (e: React.PointerEvent) => {
    const r = after.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const shown = draft ?? rc.box;

  return (
    <div className="absolute inset-0">
      {(rc.busy || (rc.spec === undefined && rc.where !== 'all')) && (
        <span className="absolute left-3 top-3 z-10 h-8 rounded-lg bg-white/95 dark:bg-[#1a1a1f]/95 px-3 text-[13px] font-medium text-gray-600 dark:text-gray-300 ring-1 ring-black/10 inline-flex items-center gap-1.5" aria-live="polite">
          {rc.busy ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Recolouring…
            </>
          ) : boxing ? (
            'Drag on the picture to choose the area'
          ) : (
            (rc.src && rc.subjects.status[rc.src.id]?.note) || 'Finding the subject…'
          )}
        </span>
      )}
      <div ref={wrap} className="absolute inset-x-4 top-14 bottom-4 sm:inset-x-8 sm:bottom-8 grid place-items-center">
        <div className="relative select-none" style={{ width: fit.w, height: fit.h }}>
          <span aria-hidden="true" className="absolute inset-0 bg-[length:16px_16px] bg-[conic-gradient(#e5e5e5_25%,#fff_0_50%,#e5e5e5_0_75%,#fff_0)]" />
          <canvas
            ref={after}
            role="img"
            aria-label={`${rc.src?.name ?? 'Picture'}, recoloured. ${boxing ? 'Drag to choose the area.' : ''}`}
            className={cn('absolute inset-0 w-full h-full touch-none', boxing && 'cursor-crosshair')}
            onPointerDown={(e) => {
              if (!boxing) return;
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
              const p = at(e);
              start.current = p;
              drawn.current = { x: p.x, y: p.y, w: 0, h: 0 };
              setDraft(drawn.current);
            }}
            onPointerMove={(e) => {
              if (!start.current) return;
              const p = at(e);
              const s = start.current;
              drawn.current = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
              setDraft(drawn.current);
            }}
            onPointerUp={(e) => {
              if (start.current) {
                // include the release point itself
                const p = at(e);
                const s = start.current;
                drawn.current = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
              }
              const d = drawn.current;
              if (d && d.w > 0.01 && d.h > 0.01) rc.setBox(d);
              start.current = null;
              drawn.current = null;
              setDraft(null);
            }}
          />
          <canvas ref={before} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" style={{ clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }} />
          {boxing && shown && (
            <span aria-hidden="true" className="absolute border-2 border-white outline outline-1 outline-black/40 pointer-events-none" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }} />
          )}
          <span className="absolute left-2 bottom-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white pointer-events-none">Before</span>
          <span className="absolute right-2 bottom-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white pointer-events-none">After</span>
          {/* split handle */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Before and after split"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split * 100)}
            className="absolute top-0 bottom-0 w-6 -ml-3 cursor-ew-resize touch-none grid place-items-center focus:outline-none group"
            style={{ left: `${split * 100}%` }}
            onPointerDown={(e) => {
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!(e.currentTarget as Element).hasPointerCapture(e.pointerId)) return;
              setSplit(at(e).x);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplit((s) => Math.max(0, s - 0.05));
              if (e.key === 'ArrowRight') setSplit((s) => Math.min(1, s + 0.05));
            }}
          >
            <span className="absolute inset-y-0 left-1/2 w-0.5 -ml-px bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)]" />
            <span className="relative w-6 h-6 rounded-full bg-white ring-1 ring-black/20 group-focus-visible:ring-2 group-focus-visible:ring-ft-purple" />
          </div>
        </div>
      </div>
    </div>
  );
};

/* ---------------- panel ---------------- */

const MODES: { value: RecolorMode; label: string; title: string }[] = [
  { value: 'transfer', label: 'Blend in', title: 'Moves the picture’s own colours towards the palette; shading and texture stay.' },
  { value: 'map', label: 'Palette only', title: 'Every pixel becomes one of the palette colours.' },
  { value: 'gradient', label: 'Gradient', title: 'Dark to light becomes a gradient through the palette.' },
];
const DITHERS: { value: Dither; label: string; title: string }[] = [
  { value: 'none', label: 'None', title: 'Flat areas of colour' },
  { value: 'floyd', label: 'Smooth', title: 'Floyd–Steinberg error diffusion' },
  { value: 'atkinson', label: 'Crisp', title: 'Atkinson error diffusion' },
  { value: 'ordered', label: 'Pattern', title: 'Ordered (Bayer 8×8) dots' },
];
const WHERE: { value: Where; label: string }[] = [
  { value: 'all', label: 'Everywhere' },
  { value: 'subject', label: 'Subject' },
  { value: 'background', label: 'Background' },
  { value: 'box-in', label: 'Inside a box' },
  { value: 'box-out', label: 'Outside a box' },
];

export const RecolorPanel = ({ rc, imagePicture, fileRef }: { rc: Recolor; imagePicture: Picture | null; fileRef: React.RefObject<HTMLInputElement | null> }) => {
  const set = <K extends keyof RecolorOptions>(k: K, v: RecolorOptions[K]) => rc.setOpts((o) => ({ ...o, [k]: v }));
  const st = rc.src ? rc.subjects.status[rc.src.id] : undefined;
  return (
    <>
      <PanelSection hint="Pictures stay on your device. Paste with Ctrl+V, drop one on the canvas, or choose a file.">
        {rc.src ? (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ft-ink dark:text-white" title={rc.src.name}>
              {rc.src.name}
            </span>
            <button type="button" onClick={() => fileRef.current?.click()} className={cn(toolbarSecondary, 'h-9 px-3')}>
              Replace
            </button>
            <button type="button" onClick={rc.clear} aria-label="Remove the picture" className={cn(toolbarSecondary, 'h-9 w-9 px-0')}>
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="grid gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} className={cn(toolbarPrimary, 'h-10 px-3')}>
              <ImagePlus className="w-4 h-4" /> Choose a picture
            </button>
            {imagePicture && (
              <button type="button" onClick={() => rc.borrow(imagePicture)} className={cn(toolbarSecondary, 'h-10 px-3')}>
                Use the picture from Image
              </button>
            )}
          </div>
        )}
        {rc.error && (
          <div className="mt-3">
            <Note tone="error">{rc.error}</Note>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Style" hint={MODES.find((m) => m.value === rc.opts.mode)?.title}>
        <Choice value={rc.opts.mode} options={MODES} cols={3} onChange={(v) => set('mode', v)} />
        {rc.opts.mode === 'transfer' && (
          <RangeField id="rc-light" label="Lightness" value={Math.round(rc.opts.lightness * 100)} min={0} max={100} unit="%" hint="How far light and dark move towards the palette. 0 keeps the picture’s own." onChange={(v) => set('lightness', v / 100)} />
        )}
        {rc.opts.mode === 'map' && (
          <>
            <Choice label="Dithering" value={rc.opts.dither} options={DITHERS} cols={4} onChange={(v) => set('dither', v)} />
            <Toggle label="Keep shading" checked={rc.opts.keepLight} onChange={(v) => set('keepLight', v)} hint="Each pixel keeps its own lightness; only hue and colourfulness come from the palette." />
          </>
        )}
        {rc.opts.mode === 'gradient' && <Toggle label="Light to dark" checked={rc.opts.reverse} onChange={(v) => set('reverse', v)} hint="Flip the gradient so dark parts take the lightest colour." />}
        <RangeField id="rc-amount" label="Intensity" value={Math.round(rc.opts.amount * 100)} min={0} max={100} unit="%" onChange={(v) => set('amount', v / 100)} />
      </PanelSection>

      <PanelSection title="Colours" hint="Click a colour to leave it out of the recolouring.">
        <PaletteToggles rc={rc} />
        {!rc.used.length && <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">Choose at least one colour.</p>}
        {rc.used.length === 1 && rc.opts.mode === 'gradient' && <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">A gradient map needs two colours or more.</p>}
      </PanelSection>

      <PanelSection title="Where" hint="Subject and Background use the Background Remover’s AI, here in your browser. Its model (4.6 MB) downloads once.">
        <Choice value={rc.where} options={WHERE} cols={2} onChange={rc.setWhere} />
        {rc.where !== 'all' && <RangeField id="rc-feather" label="Soft edge" value={rc.feather} min={0} max={60} unit="px" onChange={rc.setFeather} />}
        {(rc.where === 'subject' || rc.where === 'background') && st && (
          <div className="mt-1" aria-live="polite">
            {st.state === 'error' ? <Note tone="error">{st.note}</Note> : <p className="text-[13px] text-gray-500 dark:text-gray-400">{st.note}</p>}
            {st.state === 'working' && st.progress > 0 && st.progress < 1 && (
              <div className="mt-1.5 h-1 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
                <div className="h-full bg-ft-purple" style={{ width: `${Math.round(st.progress * 100)}%` }} />
              </div>
            )}
          </div>
        )}
        {(rc.where === 'box-in' || rc.where === 'box-out') && <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">{rc.box ? 'Drag again to redraw the box.' : 'Drag on the picture to draw the box.'}</p>}
      </PanelSection>

      <PanelSection title="Save" hint={rc.scaled ? 'Pictures over 16 megapixels are saved at 16 megapixels.' : 'Saved at the picture’s full size, as PNG (transparency is kept).'}>
        <button type="button" disabled={!rc.ready || rc.saving} onClick={() => void rc.download()} className={cn(toolbarPrimary, 'w-full h-10 px-3')}>
          <Download className="w-4 h-4" /> {rc.saving ? 'Saving…' : 'Download PNG'}
        </button>
      </PanelSection>

      <PanelSection title="Open in another tool" hint="The recoloured picture and your palette go to the tool, inside this browser. Nothing is uploaded.">
        <SendTo colors={rc.used} picture={rc.ready ? async () => rc.render() : null} only={['image-filter', 'pixel-art', 'svg-tracer', 'remove-background']} />
      </PanelSection>
    </>
  );
};

const PaletteToggles = ({ rc }: { rc: Recolor }) => {
  const shown = Array.from(new Set(rc.palette));
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((h) => {
        const on = !rc.off.includes(h);
        return (
          <button
            key={h}
            type="button"
            aria-pressed={on}
            aria-label={`${h.toUpperCase()} ${on ? 'used' : 'left out'}`}
            title={on ? 'Click to leave out' : 'Click to use'}
            onClick={() => rc.setOff((o) => (on ? [...o, h] : o.filter((x) => x !== h)))}
            className={cn('w-9 h-9 rounded-lg ring-1 ring-black/10 transition', on ? '' : 'opacity-30 scale-90')}
            style={{ background: h }}
          />
        );
      })}
    </div>
  );
};
