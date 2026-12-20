'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Copy, Download, Eye, ImageUp, Redo2, SlidersHorizontal, Smile, Trash2, Type, Undo2, Wand2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, StageDropZone, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, ColourField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { FontPicker, fontStack, loadFont } from '@/components/tools/fonts';
import { cn } from '@/lib/utils';
import { FILTERS, render, type FilterId, type Look } from './filters';

/*
 * Photo filters, text and stickers, in the Canva-style editor:
 *   panels Filters / Adjust / Text / Stickers on the left, the live photo in the middle
 *   (drag text and stickers to move them, drag the corner dot to resize),
 *   Undo, Redo, Compare, Replace and Remove in the top bar, file type and Download on the right.
 * Everything runs in the browser; the photo is never uploaded.
 */

type Kind = 'text' | 'emoji' | 'image';
type Element = {
  id: string;
  kind: Kind;
  content: string; // text, emoji, or image URL
  x: number; // centre, 0–1 of the picture
  y: number;
  size: number; // height, 0–1 of the picture height
  rotation: number;
  color: string;
  font: string;
  bold: boolean;
  aspect: number; // width ÷ height, images only
};
type Snapshot = { look: Look; elements: Element[] };
type Format = 'png' | 'jpg' | 'webp';

const LOOK: Look = { filter: 'none', strength: 70, duoDark: '#2a1a6e', duoLight: '#d4fbb6', brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
const EMOJIS = ['✨', '❤️', '🔥', '⭐', '🌈', '🎉', '💯', '😍', '😎', '🥳', '👍', '🙌', '💜', '🌸', '🌿', '☀️', '🌙', '⚡', '🎨', '📸', '🚀', '💎', '🍀', '🎵'];
const PREVIEW_MAX = 1200;
const EXPORT_MAX = 4096;

const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ---------- page ---------- */

export default function ImageFilter() {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [name, setName] = useState('photo');
  const [look, setLook] = useState<Look>(LOOK);
  const setL = <K extends keyof Look>(k: K, v: Look[K]) => setLook((p) => ({ ...p, [k]: v }));
  const [elements, setElements] = useState<Element[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [format, setFormat] = useState<Format>('png');
  const [comparing, setComparing] = useState(false);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const stickerRef = useRef<HTMLInputElement>(null);
  const stickerImgs = useRef(new Map<string, HTMLImageElement>());
  const urls = useRef(new Set<string>());
  const committed = useRef<Snapshot | null>(null);
  const skipCommit = useRef(false);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x: number; y: number; el: Element; rect: DOMRect } | null>(null);

  const sel = elements.find((e) => e.id === selected) ?? null;
  const update = (id: string, patch: Partial<Element>) => setElements((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  /* photo in */
  const open = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setSrc(url);
      setName(file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'photo');
    };
    im.src = url;
  }, []);
  useFilePaste((files) => files[0] && open(files[0]));
  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const remove = () => {
    setImg(null);
    setSrc(null);
    setElements([]);
    setSelected(null);
  };

  /* live preview */
  useEffect(() => {
    if (!img || !canvasRef.current) return;
    const k = Math.min(1, PREVIEW_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const raf = requestAnimationFrame(() => {
      if (canvasRef.current) render(img, canvasRef.current, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k), look);
    });
    return () => cancelAnimationFrame(raf);
  }, [img, look]);

  /* small live samples for the filter tiles */
  useEffect(() => {
    if (!img) return;
    const t = setTimeout(() => {
      const k = 120 / Math.max(img.naturalWidth, img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * k));
      const h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas');
      const out: Record<string, string> = {};
      for (const f of FILTERS) {
        render(img, c, w, h, { ...LOOK, duoDark: look.duoDark, duoLight: look.duoLight, filter: f.id });
        out[f.id] = c.toDataURL('image/jpeg', 0.8);
      }
      setThumbs(out);
    }, 50);
    return () => clearTimeout(t);
  }, [img, look.duoDark, look.duoLight]);

  /* history: a change that sits still for a moment becomes one undo step */
  useEffect(() => {
    const t = setTimeout(() => {
      const snap = { look, elements };
      const prev = committed.current;
      committed.current = snap;
      if (skipCommit.current) {
        skipCommit.current = false;
        return;
      }
      if (prev && JSON.stringify(prev) !== JSON.stringify(snap)) {
        setPast((p) => [...p.slice(-40), prev]);
        setFuture([]);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [look, elements]);

  const restore = (s: Snapshot) => {
    skipCommit.current = true;
    setLook(s.look);
    setElements(s.elements);
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev || !committed.current) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [committed.current as Snapshot, ...f]);
    restore(prev);
  };
  const redo = () => {
    const next = future[0];
    if (!next || !committed.current) return;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, committed.current as Snapshot]);
    restore(next);
  };

  /* elements */
  const add = (patch: Partial<Element> & { kind: Kind; content: string }) => {
    const el: Element = { id: uid(), x: 0.5, y: 0.5, size: 0.1, rotation: 0, color: '#ffffff', font: 'Inter', bold: true, aspect: 1, ...patch };
    setElements((list) => [...list, el]);
    setSelected(el.id);
  };
  const addSticker = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    const im = new Image();
    im.onload = () => {
      stickerImgs.current.set(url, im);
      add({ kind: 'image', content: url, size: 0.3, aspect: im.naturalWidth / im.naturalHeight });
    };
    im.src = url;
  };
  const removeSelected = useCallback(() => {
    if (!selected) return;
    setElements((list) => list.filter((e) => e.id !== selected));
    setSelected(null);
  }, [selected]);
  const duplicate = () => {
    if (!sel) return;
    const copy = { ...sel, id: uid(), x: clamp(sel.x + 0.04, 0, 1), y: clamp(sel.y + 0.04, 0, 1) };
    setElements((list) => [...list, copy]);
    setSelected(copy.id);
  };

  // Delete / Backspace removes the selected element (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        removeSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, removeSelected]);

  // drag to move, drag the corner dot to resize
  const startDrag = (e: React.PointerEvent, el: Element, mode: 'move' | 'size') => {
    e.stopPropagation();
    e.preventDefault();
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSelected(el.id);
    drag.current = { id: el.id, mode, x: e.clientX, y: e.clientY, el, rect };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = (e.clientX - d.x) / d.rect.width;
      const dy = (e.clientY - d.y) / d.rect.height;
      if (d.mode === 'move') update(d.id, { x: clamp(d.el.x + dx, 0, 1), y: clamp(d.el.y + dy, 0, 1) });
      else update(d.id, { size: clamp(d.el.size + ((e.clientY - d.y) + (e.clientX - d.x)) / 2 / d.rect.height, 0.02, 1.2) });
    };
    const up = () => (drag.current = null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  /* download */
  const save = async () => {
    if (!img) return;
    const k = Math.min(1, EXPORT_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const W = Math.round(img.naturalWidth * k);
    const H = Math.round(img.naturalHeight * k);
    const out = document.createElement('canvas');
    render(img, out, W, H, look);
    const ctx = out.getContext('2d');
    if (!ctx) return;
    await Promise.all(elements.filter((e) => e.kind === 'text').map((e) => loadFont(e.font, e.bold ? 700 : 500)));
    for (const el of elements) {
      ctx.save();
      ctx.translate(el.x * W, el.y * H);
      ctx.rotate((el.rotation * Math.PI) / 180);
      const size = el.size * H;
      if (el.kind === 'image') {
        const im = stickerImgs.current.get(el.content);
        if (im) ctx.drawImage(im, (-size * el.aspect) / 2, -size / 2, size * el.aspect, size);
      } else {
        ctx.font = el.kind === 'text' ? `${el.bold ? 700 : 500} ${size}px ${fontStack(el.font)}` : `${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.fillStyle = el.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const lines = el.content.split('\n');
        lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * size));
      }
      ctx.restore();
    }
    const type = format === 'jpg' ? 'image/jpeg' : `image/${format}`;
    const a = document.createElement('a');
    a.href = out.toDataURL(type, 0.92);
    a.download = `${name}-${look.filter === 'none' ? 'edited' : look.filter}.${format}`;
    a.click();
  };

  const filter = FILTERS.find((f) => f.id === look.filter) ?? FILTERS[0];
  const aspect = img ? img.naturalWidth / img.naturalHeight : 4 / 3;
  const adjusted = look.brightness || look.contrast || look.saturation || look.warmth;

  /* ---------- panels ---------- */

  const filtersPanel = (
    <>
      <PanelSection hint={img ? 'Tap one to try it on your photo.' : 'Add a photo to see every filter on it.'}>
        <div className="grid grid-cols-3 gap-2">
          {FILTERS.map((f) => {
            const on = look.filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setL('filter', f.id as FilterId)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="block h-16 bg-ft-mist dark:bg-white/5 bg-cover bg-center" style={thumbs[f.id] ? { backgroundImage: `url(${thumbs[f.id]})` } : undefined} />
                <span className={cn('block px-2 py-1.5 text-[13px] font-medium truncate', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
                  {f.label}
                </span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      {filter.uses && (
        <div className="border-b border-gray-100 dark:border-white/10">
          <SliderRow
            id="if-strength"
            title={filter.uses === 'size' ? 'Dot size' : filter.uses === 'levels' ? 'Strength' : 'Amount'}
            value={look.strength}
            display={`${look.strength}%`}
            min={0}
            max={100}
            onChange={(v) => setL('strength', v)}
            minLabel={filter.uses === 'size' ? 'Small' : 'Light'}
            maxLabel={filter.uses === 'size' ? 'Big' : 'Strong'}
          />
        </div>
      )}
      {look.filter === 'duotone' && (
        <PanelSection title="Duotone colours">
          <div className="grid gap-3">
            <ColourField id="if-duo-dark" label="Shadows" value={look.duoDark} onChange={(v) => setL('duoDark', v)} />
            <ColourField id="if-duo-light" label="Highlights" value={look.duoLight} onChange={(v) => setL('duoLight', v)} />
          </div>
        </PanelSection>
      )}
    </>
  );

  const adjustPanel = (
    <div className="divide-y divide-gray-100 dark:divide-white/10 -mt-4">
      <SliderRow id="if-bright" title="Brightness" value={look.brightness} display={`${look.brightness}`} min={-100} max={100} onChange={(v) => setL('brightness', v)} />
      <SliderRow id="if-contrast" title="Contrast" value={look.contrast} display={`${look.contrast}`} min={-100} max={100} onChange={(v) => setL('contrast', v)} />
      <SliderRow id="if-sat" title="Saturation" value={look.saturation} display={`${look.saturation}`} min={-100} max={100} onChange={(v) => setL('saturation', v)} />
      <SliderRow id="if-warm" title="Warmth" value={look.warmth} display={`${look.warmth}`} min={-100} max={100} onChange={(v) => setL('warmth', v)} minLabel="Cool" maxLabel="Warm" />
      <div className="pt-5">
        <button
          type="button"
          disabled={!adjusted}
          onClick={() => setLook((p) => ({ ...p, brightness: 0, contrast: 0, saturation: 0, warmth: 0 }))}
          className={cn(toolbarSecondary, 'w-full')}
        >
          Reset adjustments
        </button>
      </div>
    </div>
  );

  // size, turn, duplicate and delete for whatever is selected
  const selectedControls = sel && (
    <>
      <div className="divide-y divide-gray-100 dark:divide-white/10 border-b border-gray-100 dark:border-white/10">
        <SliderRow id="if-el-size" title="Size" value={Math.round(sel.size * 100)} display={`${Math.round(sel.size * 100)}`} min={2} max={100} onChange={(v) => update(sel.id, { size: v / 100 })} />
        <SliderRow id="if-el-turn" title="Turn" value={sel.rotation} display={`${sel.rotation}°`} min={-180} max={180} onChange={(v) => update(sel.id, { rotation: v })} />
      </div>
      <div className="grid grid-cols-2 gap-2 py-5">
        <button type="button" onClick={duplicate} className={toolbarSecondary}>
          <Copy className="w-4 h-4" />
          Duplicate
        </button>
        <button type="button" onClick={removeSelected} className={toolbarSecondary}>
          <Trash2 className="w-4 h-4" />
          Delete
        </button>
      </div>
    </>
  );

  const textPanel = (
    <>
      <PanelSection title="Add text">
        <div className="grid gap-2">
          {(
            [
              ['Add a heading', 0.14, 'text-xl font-bold'],
              ['Add a subheading', 0.08, 'text-base font-semibold'],
              ['Add a little text', 0.05, 'text-sm'],
            ] as const
          ).map(([label, size, cls]) => (
            <button
              key={label}
              type="button"
              disabled={!img}
              onClick={() => add({ kind: 'text', content: label.replace('Add a ', '').replace('little text', 'Your text').replace(/^./, (c) => c.toUpperCase()), size, bold: size > 0.06 })}
              className="h-14 rounded-xl border-[1.5px] border-gray-200 dark:border-white/10 px-4 text-left text-ft-ink dark:text-white hover:border-gray-900 dark:hover:border-white disabled:opacity-50 transition-colors"
            >
              <span className={cls}>{label}</span>
            </button>
          ))}
        </div>
      </PanelSection>
      {sel?.kind === 'text' ? (
        <>
          <PanelSection title="Selected text" hint="Drag it on the photo to move it.">
            <textarea value={sel.content} onChange={(e) => update(sel.id, { content: e.target.value })} rows={2} aria-label="Text" className={cn(fieldClass, 'h-auto py-3 resize-none')} />
            <div className="mt-3">
              <ColourField id="if-el-colour" label="Colour" value={sel.color} onChange={(v) => update(sel.id, { color: v })} />
            </div>
            <div className="mt-4 flex items-center justify-between gap-4">
              <span className={rowTitle}>Bold</span>
              <Switch checked={sel.bold} onChange={() => update(sel.id, { bold: !sel.bold })} label="Bold" />
            </div>
          </PanelSection>
          {selectedControls}
          <PanelSection title="Font">
            <FontPicker value={sel.font} onChange={(f) => update(sel.id, { font: f })} />
          </PanelSection>
        </>
      ) : (
        <p className="pt-1 text-sm text-gray-500 dark:text-gray-400">{img ? 'Click any text on the photo to change it.' : 'Add a photo first.'}</p>
      )}
    </>
  );

  const stickersPanel = (
    <>
      <PanelSection title="Stickers" hint="Tap one to add it, then drag it into place.">
        <div className="grid grid-cols-6 gap-1">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              disabled={!img}
              onClick={() => add({ kind: 'emoji', content: e, size: 0.14 })}
              className="aspect-square rounded-xl text-2xl grid place-items-center hover:bg-ft-mist dark:hover:bg-white/10 disabled:opacity-50 transition-colors"
              aria-label={`Add ${e}`}
            >
              {e}
            </button>
          ))}
        </div>
        <button type="button" disabled={!img} onClick={() => stickerRef.current?.click()} className={cn(toolbarSecondary, 'mt-4 w-full')}>
          <ImageUp className="w-4 h-4" />
          Add your own image
        </button>
        <input
          ref={stickerRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) addSticker(f);
            e.target.value = '';
          }}
        />
      </PanelSection>
      {sel && sel.kind !== 'text' && selectedControls}
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Image Filter — Photo Filters, Text and Stickers Online"
        description="Add filters like halftone, duotone, dither, sketch and vintage to any photo, tune brightness and colour, add text and stickers, then download a PNG, JPG or WEBP. Free and in your browser."
      />
      <Editor
        tabs={[
          { id: 'filters', label: 'Filters', icon: Wand2, content: filtersPanel },
          { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, content: adjustPanel },
          { id: 'text', label: 'Text', icon: Type, content: textPanel },
          { id: 'stickers', label: 'Stickers', icon: Smile, content: stickersPanel },
        ]}
        aspect={aspect}
        toolbar={
          img ? (
            <>
              <button type="button" onClick={undo} disabled={!past.length} className={toolbarSecondary} aria-label="Undo" title="Undo">
                <Undo2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={redo} disabled={!future.length} className={toolbarSecondary} aria-label="Redo" title="Redo">
                <Redo2 className="w-4 h-4" />
              </button>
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
                <span className="hidden xl:inline">Hold to compare</span>
              </button>
              <button type="button" onClick={() => replaceRef.current?.click()} className={toolbarSecondary} aria-label="Replace photo" title="Use another photo">
                <ImageUp className="w-4 h-4" />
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
              label="File type"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'jpg', label: 'JPG' },
                { value: 'webp', label: 'WEBP' },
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
            <div ref={boxRef} className="absolute inset-0 select-none" style={{ containerType: 'size' }} onPointerDown={() => setSelected(null)}>
              <canvas ref={canvasRef} role="img" aria-label="Your photo with the filter" className="absolute inset-0 w-full h-full" />
              {elements.map((el) => (
                <div
                  key={el.id}
                  onPointerDown={(e) => startDrag(e, el, 'move')}
                  className="absolute cursor-move whitespace-pre text-center leading-none touch-none"
                  style={{
                    left: `${el.x * 100}%`,
                    top: `${el.y * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
                    fontSize: `${el.size * 100}cqh`,
                    color: el.color,
                    fontFamily: el.kind === 'text' ? fontStack(el.font) : undefined,
                    fontWeight: el.kind === 'text' ? (el.bold ? 700 : 500) : undefined,
                  }}
                >
                  {el.kind === 'image' ? (
                    <img src={el.content} alt="" draggable={false} style={{ height: `${el.size * 100}cqh`, width: 'auto', maxWidth: 'none' }} />
                  ) : (
                    el.content
                  )}
                  {selected === el.id && (
                    <>
                      <span className="pointer-events-none absolute -inset-1.5 rounded-md border-2 border-ft-purple" />
                      <span
                        onPointerDown={(e) => startDrag(e, el, 'size')}
                        className="absolute -right-3 -bottom-3 w-4 h-4 rounded-full bg-white border-2 border-ft-purple cursor-nwse-resize"
                        aria-label="Drag to resize"
                      />
                    </>
                  )}
                </div>
              ))}
              {comparing && src && <img src={src} alt="Original photo" className="absolute inset-0 w-full h-full object-cover" />}
              {comparing && <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">Original</span>}
            </div>
          ) : (
            <StageDropZone onFile={open} />
          )
        }
        canvasClassName={img ? '' : 'ring-0'}
        footer={
          img
            ? `Drag text and stickers to move them · ${Math.round(img.naturalWidth * Math.min(1, EXPORT_MAX / Math.max(img.naturalWidth, img.naturalHeight)))}×${Math.round(img.naturalHeight * Math.min(1, EXPORT_MAX / Math.max(img.naturalWidth, img.naturalHeight)))} px · Nothing is uploaded`
            : 'Your photo stays on your device. Nothing is uploaded.'
        }
      />
    </div>
  );
}
