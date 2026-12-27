'use client';

/*
 * Colours from pictures: several pictures (choose, drop or paste), one area of a picture,
 * an eyedropper with a magnifier, real pixel shares, and colours the pictures have in common.
 * Everything runs in the browser; pictures never leave the device.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crop, ImagePlus, Pipette, Plus, X } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { deltaE2000 } from '../engine/difference';
import { DEFAULT_EXTRACT, type ExtractMode, type ExtractOptions, type ExtractResult, type Focus } from '../engine/extract';
import { toHex } from '../engine/format';
import { color, convert, type Color } from '../engine/spaces';
import { extractFromImage, type Region } from '../worker/client';
import { useSubjects } from './subject';

export interface Picture {
  id: string;
  name: string;
  url: string;
  bitmap: ImageBitmap;
}
export type StageTool = 'pick' | 'area';

const MAX_PICTURES = 8;
const MAX_BYTES = 40 * 1024 * 1024;
let pid = 0;

export const swatchColor = (rgb: [number, number, number]): Color => convert(color('srgb', [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255]), 'oklch');

/** Pictures, options and results. Extraction reruns (debounced) when anything changes. */
export const useExtractor = () => {
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [options, setOptions] = useState<ExtractOptions>(DEFAULT_EXTRACT);
  const [size, setSize] = useState(256);
  const [regions, setRegions] = useState<Record<string, Region | null>>({});
  const [results, setResults] = useState<Record<string, ExtractResult>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus>('all');
  const subjects = useSubjects();
  const { masks, find } = subjects;
  const run = useRef(0);
  const live = useRef<Picture[]>([]);
  live.current = pictures;

  // free memory when the tool closes
  useEffect(
    () => () =>
      live.current.forEach((p) => {
        URL.revokeObjectURL(p.url);
        p.bitmap.close();
      }),
    [],
  );

  const add = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) {
      setError(files.length ? 'That file is not a picture. Use PNG, JPG, WEBP, GIF, BMP or AVIF.' : null);
      return;
    }
    const room = MAX_PICTURES - live.current.length;
    const problems: string[] = files.filter((f) => !f.type.startsWith('image/')).map((f) => `${f.name} is not a picture.`);
    if (images.length > room) problems.push(`Up to ${MAX_PICTURES} pictures at a time.`);
    const added: Picture[] = [];
    for (const f of images.slice(0, Math.max(0, room))) {
      if (f.size > MAX_BYTES) {
        problems.push(`${f.name} is larger than 40 MB.`);
        continue;
      }
      try {
        const bitmap = await createImageBitmap(f, { imageOrientation: 'from-image' });
        added.push({ id: `p${++pid}`, name: f.name || 'Pasted picture', url: URL.createObjectURL(f), bitmap });
      } catch {
        problems.push(`${f.name || 'This picture'} could not be opened.`);
      }
    }
    setError(problems.length ? problems.join(' ') : null);
    if (added.length) {
      setPictures((p) => [...p, ...added]);
      setActiveId(added[0].id);
    }
  }, []);

  const remove = (id: string) => {
    const p = pictures.find((x) => x.id === id);
    if (!p) return;
    URL.revokeObjectURL(p.url);
    p.bitmap.close();
    subjects.forget(id);
    const rest = pictures.filter((x) => x.id !== id);
    setPictures(rest);
    setResults((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id)));
    if (activeId === id) setActiveId(rest[0]?.id ?? null);
  };

  useEffect(() => {
    const me = ++run.current;
    const t = setTimeout(async () => {
      if (!pictures.length) {
        setResults({});
        return;
      }
      setBusy(true);
      const next: Record<string, ExtractResult> = {};
      try {
        // the shown picture first, so its colours appear quickly
        const order = [...pictures].sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
        // subject focus: find each picture's subject (once); until it is found, the whole picture counts
        if (focus !== 'all') order.forEach((p) => !masks[p.id] && find(p.id, p.bitmap));
        for (const p of order) {
          const m = focus !== 'all' ? masks[p.id] : undefined;
          next[p.id] = await extractFromImage(p.bitmap, size, regions[p.id] ?? null, options, m ? focus : 'all', m ?? null);
          if (me !== run.current) return;
          setResults((r) => ({ ...r, [p.id]: next[p.id] }));
        }
        setReadError(null);
      } catch {
        if (me === run.current) setReadError('The colours could not be read from this picture.');
      } finally {
        if (me === run.current) setBusy(false);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [pictures, options, size, regions, activeId, focus, masks, find]);

  const active = pictures.find((p) => p.id === activeId) ?? null;
  return {
    pictures,
    active,
    setActiveId,
    add,
    remove,
    options,
    setOptions,
    size,
    setSize,
    region: active ? (regions[active.id] ?? null) : null,
    setRegion: (r: Region | null) => active && setRegions((m) => ({ ...m, [active.id]: r })),
    results,
    result: active ? results[active.id] : undefined,
    busy,
    error: [error, readError].filter(Boolean).join(' ') || null,
    focus,
    setFocus,
    subjects,
  };
};
export type Extractor = ReturnType<typeof useExtractor>;

/* ---------------- stage ---------------- */

const LOUPE = 11;

export const ImageStage = ({ picture, region, onRegion, tool, onTool, onPick }: { picture: Picture; region: Region | null; onRegion: (r: Region | null) => void; tool: StageTool; onTool: (t: StageTool) => void; onPick: (c: Color) => void }) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ x: number; y: number; px: number; py: number; hex: string } | null>(null);
  const [draft, setDraft] = useState<Region | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const k = Math.min(width / picture.bitmap.width, height / picture.bitmap.height);
      setFit({ w: Math.max(1, Math.floor(picture.bitmap.width * k)), h: Math.max(1, Math.floor(picture.bitmap.height * k)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [picture]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !fit.w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(fit.w * dpr);
    c.height = Math.round(fit.h * dpr);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture.bitmap, 0, 0, c.width, c.height);
  }, [picture, fit]);

  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const read = (fx: number, fy: number) => {
    const c = canvas.current!;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const px = Math.min(c.width - 1, Math.floor(fx * c.width));
    const py = Math.min(c.height - 1, Math.floor(fy * c.height));
    const d = ctx.getImageData(px, py, 1, 1).data;
    return { rgb: [d[0], d[1], d[2]] as [number, number, number], alpha: d[3] / 255, px, py };
  };
  // magnifier: the pixels around the pointer, enlarged
  useEffect(() => {
    const l = loupe.current?.getContext('2d');
    const c = canvas.current;
    if (!l || !c || !hover) return;
    l.imageSmoothingEnabled = false;
    l.clearRect(0, 0, LOUPE * 10, LOUPE * 10);
    l.drawImage(c, hover.px - (LOUPE >> 1), hover.py - (LOUPE >> 1), LOUPE, LOUPE, 0, 0, LOUPE * 10, LOUPE * 10);
  }, [hover]);

  const shown = draft ?? region;
  return (
    <div className="absolute inset-0 bg-ft-mist/70 dark:bg-white/[0.03]">
      <div className="absolute left-3 top-3 z-10 inline-flex rounded-lg bg-white/95 dark:bg-[#1a1a1f]/95 p-0.5 ring-1 ring-black/10">
        {(
          [
            ['pick', 'Pick colour', Pipette],
            ['area', 'Select area', Crop],
          ] as const
        ).map(([t, label, Icon]) => (
          <button key={t} type="button" aria-pressed={tool === t} onClick={() => onTool(t)} className={cn('h-8 rounded-md px-2.5 text-[13px] font-medium inline-flex items-center gap-1.5', tool === t ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/25 dark:text-white' : 'text-gray-600 dark:text-gray-300')}>
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>
      {region && (
        <button type="button" onClick={() => onRegion(null)} className="absolute right-3 top-3 z-10 h-9 rounded-lg bg-white/95 dark:bg-[#1a1a1f]/95 px-3 text-[13px] font-medium text-ft-ink dark:text-white ring-1 ring-black/10 inline-flex items-center gap-1.5">
          <X className="w-3.5 h-3.5" /> Whole picture
        </button>
      )}
      <div ref={box} className="absolute inset-x-4 top-14 bottom-4 sm:inset-x-8 sm:bottom-8 grid place-items-center">
        <div className="relative" style={{ width: fit.w, height: fit.h }}>
          <span aria-hidden="true" className="absolute inset-0 bg-[length:16px_16px] bg-[conic-gradient(#e5e5e5_25%,#fff_0_50%,#e5e5e5_0_75%,#fff_0)]" />
          <canvas
            ref={canvas}
            role="img"
            aria-label={tool === 'pick' ? `${picture.name}. Click to pick a colour.` : `${picture.name}. Drag to choose an area.`}
            className={cn('relative block w-full h-full touch-none', tool === 'pick' ? 'cursor-crosshair' : 'cursor-cell')}
            onPointerDown={(e) => {
              const p = at(e);
              if (tool === 'area') {
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                start.current = { x: p.fx, y: p.fy };
                setDraft({ x: p.fx, y: p.fy, w: 0, h: 0 });
              }
            }}
            onPointerMove={(e) => {
              const p = at(e);
              if (tool === 'pick') {
                const { rgb, px, py } = read(p.fx, p.fy);
                setHover({ x: p.x, y: p.y, px, py, hex: toHex(swatchColor(rgb)).toUpperCase() });
              } else if (start.current) {
                const s = start.current;
                setDraft({ x: Math.min(s.x, p.fx), y: Math.min(s.y, p.fy), w: Math.abs(p.fx - s.x), h: Math.abs(p.fy - s.y) });
              }
            }}
            onPointerLeave={() => setHover(null)}
            onPointerUp={(e) => {
              const p = at(e);
              if (tool === 'pick') {
                const { rgb, alpha } = read(p.fx, p.fy);
                if (alpha > 0) onPick(swatchColor(rgb));
              } else if (start.current) {
                start.current = null;
                const d = draft;
                setDraft(null);
                onRegion(d && d.w > 0.02 && d.h > 0.02 ? d : null);
              }
            }}
          />
          {shown && (shown.w > 0 || shown.h > 0) && (
            <span aria-hidden="true" className="absolute pointer-events-none border-2 border-white outline outline-1 outline-black/40 shadow-[0_0_0_9999px_rgba(15,14,20,0.45)]" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }} />
          )}
          {tool === 'pick' && hover && (
            <div className="absolute z-10 pointer-events-none" style={{ left: hover.x + (hover.x > fit.w - 150 ? -134 : 18), top: Math.max(0, Math.min(fit.h - 140, hover.y - 60)) }}>
              <div className="relative w-[116px] rounded-2xl bg-white dark:bg-[#1a1a1f] p-1.5 ring-1 ring-black/15">
                <canvas ref={loupe} width={LOUPE * 10} height={LOUPE * 10} className="block w-[104px] h-[104px] rounded-xl" />
                <span aria-hidden="true" className="absolute left-1/2 top-[58px] w-[10px] h-[10px] -translate-x-1/2 -translate-y-1/2 ring-2 ring-white outline outline-1 outline-black/50" />
                <div className="mt-1 text-center font-mono text-[12px] font-semibold text-ft-ink dark:text-white">{hover.hex}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------------- panel ---------------- */

const MODES: { value: ExtractMode; label: string; title: string }[] = [
  { value: 'dominant', label: 'Main', title: 'The colours that cover the most of the picture' },
  { value: 'vibrant', label: 'Vibrant', title: 'Strong, bright colours' },
  { value: 'muted', label: 'Muted', title: 'Soft, greyish colours' },
  { value: 'neutral', label: 'Neutral', title: 'Greys, whites, blacks and near-greys' },
  { value: 'light', label: 'Light', title: 'Pale colours' },
  { value: 'dark', label: 'Dark', title: 'Deep colours' },
];

const pct = (v: number) => (v >= 0.1 ? `${Math.round(v * 100)}%` : v >= 0.001 ? `${(v * 100).toFixed(1)}%` : '<0.1%');

export const ImagePanel = ({ ex, onUse, onAdd, picked, onPicked, onAddPicked, onReplacePicked }: { ex: Extractor; onUse: (c: Color[]) => void; onAdd: (c: Color[]) => void; picked: Color | null; onPicked: (c: Color) => void; onAddPicked: () => void; onReplacePicked: () => void }) => {
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [shareTol, setShareTol] = useState(10);
  const r = ex.result;
  const colours = useMemo(() => r?.swatches.map((s) => swatchColor(s.rgb)) ?? [], [r]);
  const hasDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  const screenPick = async () => {
    try {
      const ED = (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
      const { sRGBHex } = await new ED().open();
      const h = sRGBHex.match(/[0-9a-f]{2}/gi);
      if (h) onPicked(swatchColor(h.slice(0, 3).map((x) => parseInt(x, 16)) as [number, number, number]));
    } catch {
      /* cancelled */
    }
  };

  // colours of the shown picture that every other picture also has
  const shared = useMemo(() => {
    if (ex.pictures.length < 2 || !r) return null;
    const others = ex.pictures.filter((p) => p.id !== ex.active?.id).map((p) => ex.results[p.id]?.swatches.map((s) => swatchColor(s.rgb)));
    if (others.some((o) => !o)) return null;
    return colours.filter((c) => others.every((o) => o!.some((x) => deltaE2000(c, x) <= shareTol)));
  }, [ex.pictures, ex.results, ex.active, r, colours, shareTol]);

  const covered = r ? r.swatches.reduce((a, s) => a + s.share, 0) : 0;

  return (
    <>
      <PanelSection hint="Pictures stay on your device. Paste with Ctrl+V, drop them here, or choose files.">
        {ex.pictures.length === 0 ? (
          <button
            type="button"
            onClick={() => file.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void ex.add([...e.dataTransfer.files]);
            }}
            className={cn('w-full h-40 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 text-sm text-gray-500 transition-colors', over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 dark:border-white/20 hover:border-ft-purple hover:bg-ft-lilac/40')}
          >
            <ImagePlus className="w-7 h-7 text-ft-purple" strokeWidth={1.6} />
            Choose, drop or paste pictures
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {ex.pictures.map((p, i) => (
              <span key={p.id} className="relative group">
                <button type="button" onClick={() => ex.setActiveId(p.id)} aria-pressed={p.id === ex.active?.id} aria-label={`Picture ${i + 1}: ${p.name}`} title={p.name} className={cn('block w-12 h-12 rounded-lg bg-cover bg-center ring-2 transition', p.id === ex.active?.id ? 'ring-ft-purple' : 'ring-black/5')} style={{ backgroundImage: `url(${p.url})` }} />
                <button type="button" onClick={() => ex.remove(p.id)} aria-label={`Remove ${p.name}`} className="absolute -right-1.5 -top-1.5 w-5 h-5 rounded-full bg-white dark:bg-[#1a1a1f] ring-1 ring-black/15 grid place-items-center text-gray-600 dark:text-gray-300 opacity-100 sm:opacity-0 group-hover:opacity-100 focus:opacity-100">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {ex.pictures.length < MAX_PICTURES && (
              <button type="button" onClick={() => file.current?.click()} aria-label="Add pictures" className="w-12 h-12 rounded-lg border-[1.5px] border-dashed border-gray-300 dark:border-white/20 grid place-items-center text-gray-500 hover:border-ft-purple hover:text-ft-purple">
                <Plus className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => {
            void ex.add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        {ex.error && (
          <div className="mt-3">
            <Note tone="error">{ex.error}</Note>
          </div>
        )}
      </PanelSection>

      {ex.active && (
        <PanelSection title="Colours found" hint="Share = how much of the counted pixels each colour covers. Transparent and skipped background pixels are not counted.">
          {r ? (
            <div aria-busy={ex.busy}>
              <div className="flex h-7 rounded-lg overflow-hidden ring-1 ring-black/10" role="img" aria-label={r.swatches.map((s) => `${toHex(swatchColor(s.rgb))} ${pct(s.share)}`).join(', ')}>
                {r.swatches.map((s, i) => (
                  <span key={i} style={{ width: `${s.share * 100}%`, background: `rgb(${s.rgb.join(',')})` }} />
                ))}
                {covered < 0.995 && <span className="flex-1 bg-[repeating-linear-gradient(45deg,#e5e7eb_0_4px,#f3f4f6_4px_8px)]" title={`Other colours: ${pct(1 - covered)}`} />}
              </div>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                {r.swatches.map((s, i) => {
                  const c = colours[i];
                  return (
                    <li key={i}>
                      <button type="button" onClick={() => onPicked(c)} className="w-full flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-ft-mist dark:hover:bg-white/5 text-left" title="Pick this colour">
                        <span className="w-5 h-5 shrink-0 rounded-md ring-1 ring-black/10" style={{ background: `rgb(${s.rgb.join(',')})` }} />
                        <span className="font-mono text-[12px] text-ft-ink dark:text-white">{toHex(c).toUpperCase()}</span>
                        <span className="ml-auto text-[12px] tabular-nums text-gray-500 dark:text-gray-400">{pct(s.share)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {r.notes.map((n) => (
                <p key={n} className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">
                  {n}
                </p>
              ))}
              <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">
                {r.counted.toLocaleString()} of {r.total.toLocaleString()} sampled pixels counted
                {r.transparent ? `, ${r.transparent.toLocaleString()} transparent skipped` : ''}
                {r.background ? `, ${r.background.toLocaleString()} background skipped` : ''}
                {r.outside ? `, ${r.outside.toLocaleString()} outside the ${ex.focus === 'subject' ? 'subject' : 'background'} skipped` : ''}.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" disabled={!colours.length} onClick={() => onUse(colours)} className={cn(toolbarPrimary, 'h-10 px-3')}>
                  Use these
                </button>
                <button type="button" disabled={!colours.length} onClick={() => onAdd(colours)} className={cn(toolbarSecondary)}>
                  Add to palette
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">{ex.busy ? 'Reading colours…' : 'No colours yet.'}</p>
          )}
        </PanelSection>
      )}

      {(ex.active || hasDropper) && (
        <PanelSection title="Picked colour" hint="Click the picture to pick a colour. The magnifier shows the exact pixels.">
          {picked ? (
            <>
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl ring-1 ring-black/10" style={{ background: toHex(picked) }} />
                <span className="font-mono text-sm font-semibold text-ft-ink dark:text-white">{toHex(picked).toUpperCase()}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={onAddPicked} className={toolbarSecondary}>
                  Add to palette
                </button>
                <button type="button" onClick={onReplacePicked} className={toolbarSecondary}>
                  Replace selected
                </button>
              </div>
            </>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">{ex.active ? 'Nothing picked yet.' : 'Pick any colour on your screen.'}</p>
          )}
          {hasDropper && (
            <button type="button" onClick={() => void screenPick()} className={cn(toolbarSecondary, 'mt-2 w-full')}>
              <Pipette className="w-4 h-4" /> Pick from screen
            </button>
          )}
        </PanelSection>
      )}

      {ex.active && (
        <PanelSection title="Options">
          <FocusChoice ex={ex} />
          <RangeField id="ex-count" label="Colours" value={ex.options.count} min={2} max={16} onChange={(v) => ex.setOptions((o) => ({ ...o, count: v }))} />
          <Choice label="Kind" value={ex.options.mode} options={MODES} cols={3} onChange={(v) => ex.setOptions((o) => ({ ...o, mode: v }))} />
          <RangeField id="ex-tol" label="Merge similar colours" value={Math.round(ex.options.tolerance * 200) / 2} min={0} max={12} step={0.5} hint="Colours closer than this are joined into one. 0 keeps every cluster." onChange={(v) => ex.setOptions((o) => ({ ...o, tolerance: v / 100 }))} />
          <Choice
            label="Detail"
            value={ex.size}
            options={[64, 128, 256, 512].map((v) => ({ value: v, label: String(v), title: `Read the picture at up to ${v} pixels across` }))}
            onChange={ex.setSize}
          />
          <Toggle label="Skip transparent pixels" checked={ex.options.alphaMin > 0} onChange={(v) => ex.setOptions((o) => ({ ...o, alphaMin: v ? 128 : 0 }))} hint="Pixels see-through enough are not counted." />
          {ex.options.alphaMin > 0 && <RangeField id="ex-alpha" label="See-through limit" value={Math.round((ex.options.alphaMin / 255) * 100)} min={1} max={100} unit="%" hint="Pixels less opaque than this are skipped." onChange={(v) => ex.setOptions((o) => ({ ...o, alphaMin: Math.max(1, Math.round((v / 100) * 255)) }))} />}
          <Toggle label="Skip the background" checked={ex.options.excludeBackground} onChange={(v) => ex.setOptions((o) => ({ ...o, excludeBackground: v }))} hint="Finds the colours around the edges and leaves them out." />
          {ex.region && <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">Reading only the selected area.</p>}
        </PanelSection>
      )}

      {ex.pictures.length > 1 && (
        <PanelSection title="Compare pictures">
          <ul className="space-y-2">
            {ex.pictures.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className={cn('w-8 h-8 shrink-0 rounded-md bg-cover bg-center ring-2', p.id === ex.active?.id ? 'ring-ft-purple' : 'ring-black/5')} style={{ backgroundImage: `url(${p.url})` }} />
                <span className="flex flex-1 h-6 rounded-md overflow-hidden ring-1 ring-black/10">
                  {ex.results[p.id]?.swatches.map((s, i) => <span key={i} style={{ width: `${s.share * 100}%`, background: `rgb(${s.rgb.join(',')})` }} title={pct(s.share)} />)}
                </span>
              </li>
            ))}
          </ul>
          <RangeField id="ex-share" label="Counts as the same within" value={shareTol} min={2} max={25} unit=" ΔE" hint="ΔE 2000: under 2 looks the same, 10 is clearly different." onChange={setShareTol} />
          {shared && (
            <div>
              <p className="text-[13px] text-gray-600 dark:text-gray-300">{shared.length ? 'Colours of this picture that all the others have:' : 'No colour of this picture appears in all the others.'}</p>
              {shared.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {shared.map((c, i) => (
                    <button key={i} type="button" onClick={() => onPicked(c)} title={toHex(c).toUpperCase()} aria-label={`Pick ${toHex(c)}`} className="w-8 h-8 rounded-md ring-1 ring-black/10" style={{ background: toHex(c) }} />
                  ))}
                </div>
              )}
            </div>
          )}
        </PanelSection>
      )}
    </>
  );
};

const FOCUS: { value: Focus; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'subject', label: 'Subject' },
  { value: 'background', label: 'Background' },
];

/** Colours from the whole picture, only its subject, or only the background (AI, in the browser). */
const FocusChoice = ({ ex }: { ex: Extractor }) => {
  const st = ex.active ? ex.subjects.status[ex.active.id] : undefined;
  return (
    <div className="mb-1">
      <Choice label="Colours from" value={ex.focus} options={FOCUS} cols={2} onChange={ex.setFocus} />
      {ex.focus !== 'all' && st && (
        <div className="-mt-1 mb-2" aria-live="polite">
          {st.state === 'error' ? (
            <Note tone="error">{st.note}</Note>
          ) : (
            <p className="text-[13px] text-gray-500 dark:text-gray-400">{st.note}</p>
          )}
          {st.state === 'working' && st.progress > 0 && st.progress < 1 && (
            <div className="mt-1.5 h-1 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
              <div className="h-full bg-ft-purple" style={{ width: `${Math.round(st.progress * 100)}%` }} />
            </div>
          )}
        </div>
      )}
      {ex.focus !== 'all' && !st && <p className="-mt-1 mb-2 text-[13px] text-gray-500 dark:text-gray-400">The subject is found by the Background Remover’s AI, here in your browser.</p>}
    </div>
  );
};
