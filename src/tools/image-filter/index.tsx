'use client';

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Copy, Download, Eye, ImageUp, Layers as LayersIcon, Loader2, Palette, Redo2, SlidersHorizontal, Smile, Sparkles, Spline, Trash2, Type, Undo2, Wand2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { byLightness, handoffFile } from '@/lib/handoff/client';
import { useToastStore } from '../../store/toastStore';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, StageDropZone, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { ResetButton } from '@/components/tools/PanelControls';
import { Switch, SliderRow, ColourField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { FontPicker, fontStack, loadFont } from '@/components/tools/fonts';
import { cn } from '@/lib/utils';
import { DEFAULT_ADJUST, histogram, isNeutral, type Adjustments, type Histogram } from './engine/adjust';
import type { EditState, FilterLayer } from './engine/pipeline';
import { NEW_MASK, type MaskShape, type MaskSpec, type Stroke } from './engine/mask';
import { PRESETS, layerKey, presetFromState, presetState, randomLook, toLayer, type Preset } from './engine/presets';
import { FILTERS, getFilter, paramsFor } from './engine/registry';
import type { Img, ParamValue, Params } from './engine/types';
import { createRenderer, type Renderer } from './worker/client';
import { FilterBrowser, type CategoryPick } from './ui/FilterBrowser';
import { AdjustPanel, BalancePanel, CurvesEditor, FilterSettings, GradientPanel, HistogramView, LevelsPanel } from './ui/controls';
import { Viewport, type CompareMode, type ViewportHandle } from './ui/Viewport';
import { LayerBlend, LayersPanel, layerName } from './ui/Layers';
import { DEFAULT_BRUSH, MaskOverlay, MaskPanel, type Brush, type MaskTool, type SubjectState } from './ui/Masks';
import { PresetsPanel, usePresetStore } from './ui/Presets';
import { useSubjects } from '../color-palette/ui/subject';

/*
 * Image Filter: 127 filters in a non-destructive stack (each layer with intensity, opacity, blend
 * mode and mask), 56 presets plus your own, pro adjustments (light, colour, detail, curves,
 * levels, colour balance, gradient map), text and stickers, in the Canva-style editor.
 *   left:   Presets / Filters / Layers / Adjust / Tone / Colour / Text / Stickers
 *   middle: the photo, with zoom, pan, full screen, before/after compare and mask drawing
 *   right:  the selected layer: filter settings, opacity and blend, mask; and a live histogram
 * All pixel work runs in a Web Worker (main thread as fallback). The photo is never uploaded.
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
type Edit = { adjust: Adjustments; layers: FilterLayer[] };
type Snapshot = { edit: Edit; elements: Element[] };
type Format = 'png' | 'jpg' | 'webp' | 'avif';

const EMOJIS = ['✨', '❤️', '🔥', '⭐', '🌈', '🎉', '💯', '😍', '😎', '🥳', '👍', '🙌', '💜', '🌸', '🌿', '☀️', '🌙', '⚡', '🎨', '📸', '🚀', '💎', '🍀', '🎵'];
const EDIT: Edit = { adjust: DEFAULT_ADJUST, layers: [] };
/** Long edge of the small photo copy used to draw masks on screen and to pick colours. */
const MASK_SRC_MAX = 420;
/** Long edge of the live preview, of the thumbnails, and the largest export. */
const PREVIEW_MAX = 1600;
const THUMB_MAX = 200;
const EXPORT_MAX = 8192;
const EXPORT_PIXELS = 36e6;
const SEED = 7;
const MIME: Record<Format, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };

const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Pixels of the photo, scaled so the long edge is at most `max` (and the total at most `pixels`). */
const pixelsOf = (img: HTMLImageElement, max: number, pixels = Infinity): Img => {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const k = Math.min(1, max / Math.max(W, H), Math.sqrt(pixels / (W * H)));
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: d.data };
};
const exportSize = (img: HTMLImageElement) => {
  const k = Math.min(1, EXPORT_MAX / Math.max(img.naturalWidth, img.naturalHeight), Math.sqrt(EXPORT_PIXELS / (img.naturalWidth * img.naturalHeight)));
  return { w: Math.round(img.naturalWidth * k), h: Math.round(img.naturalHeight * k) };
};
const thumbCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const toDataUrl = (img: Img) => {
  const c = thumbCanvas!;
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c.toDataURL('image/jpeg', 0.82);
};

/* ---------- page ---------- */

export default function ImageFilter() {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; size: number; type: string }>({ name: 'photo', size: 0, type: '' });
  const [edit, setEdit] = useState<Edit>(EDIT);
  const [elements, setElements] = useState<Element[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [category, setCategory] = useState<CategoryPick>('all');
  const [query, setQuery] = useState('');
  const [format, setFormat] = useState<Format>('png');
  const [avif, setAvif] = useState(false);
  const [compare, setCompare] = useState<CompareMode>('off');
  const [holding, setHolding] = useState(false);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [preview, setPreview] = useState<Img | null>(null);
  const [full, setFull] = useState<{ img: Img; key: string } | null>(null);
  const [zoom, setZoom] = useState(0);
  const [hist, setHist] = useState<Histogram | null>(null);
  const [ms, setMs] = useState(0);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<string | null>('filters');
  const [selLayer, setSelLayer] = useState<string | null>(null);
  const [maskTool, setMaskTool] = useState<MaskTool>('none');
  const [brush, setBrush] = useState<Brush>(DEFAULT_BRUSH);
  const [showMask, setShowMask] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const [lookThumbs, setLookThumbs] = useState<Record<string, string>>({});
  const [lookOrder, setLookOrder] = useState<string[]>([]);

  const view = useRef<ViewportHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const stickerRef = useRef<HTMLInputElement>(null);
  const stickerImgs = useRef(new Map<string, HTMLImageElement>());
  const urls = useRef(new Set<string>());
  const committed = useRef<Snapshot | null>(null);
  const skipCommit = useRef(false);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x: number; y: number; el: Element; rect: DOMRect } | null>(null);
  const renderer = useRef<Renderer | null>(null);
  const fullSource = useRef<HTMLImageElement | null>(null);
  const memory = useRef(new Map<string, { params: Params; amount: number }>());
  const lookDone = useRef(new Set<string>());
  const presets = usePresetStore();
  const subjects = useSubjects();

  const sel = elements.find((e) => e.id === selected) ?? null;
  const update = (id: string, patch: Partial<Element>) => setElements((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const layer = edit.layers.find((l) => l.key === selLayer) ?? null;
  const subjectMask = src ? (subjects.masks[src] ?? null) : null;
  const state: EditState = useMemo(() => ({ adjust: edit.adjust, layers: edit.layers, seed: SEED }), [edit]);
  // the subject mask is an input too: a "Subject" mask renders differently once it is found
  const key = useMemo(() => JSON.stringify(state) + (subjectMask ? '|subject' : ''), [state, subjectMask]);
  const maskSrc = useMemo(() => (img ? pixelsOf(img, MASK_SRC_MAX) : null), [img]);
  const adjustKey = useMemo(() => JSON.stringify(edit.adjust), [edit.adjust]);

  /* renderer and browser support */
  useEffect(() => {
    const r = createRenderer();
    renderer.current = r;
    const t = setTimeout(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      setAvif(c.toDataURL('image/avif').startsWith('data:image/avif'));
    }, 0);
    return () => {
      clearTimeout(t);
      r.dispose();
    };
  }, []);

  /* photo in */
  const open = useCallback((f: File) => {
    if (!f.type.startsWith('image/')) return;
    const url = URL.createObjectURL(f);
    urls.current.add(url);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setSrc(url);
      setFile({ name: f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'photo', size: f.size, type: f.type.replace('image/', '').toUpperCase() });
      setFull(null);
      setPreview(null);
      setThumbs({});
      setLookThumbs({});
      lookDone.current = new Set();
      setMaskTool('none');
    };
    im.src = url;
  }, []);
  useFilePaste((files) => files[0] && open(files[0]));
  // a palette (and maybe a picture) sent from the Colour Palette tool: the palette becomes the
  // gradient map, dark to light
  useHandoff('image-filter', (h) => {
    const f = handoffFile(h);
    if (f) open(f);
    if (h.colors.length >= 2) {
      const dark = byLightness(h.colors).reverse();
      const stops = dark.map((color, i) => ({ pos: i / (dark.length - 1), color }));
      setEdit((e) => ({ ...e, adjust: { ...e.adjust, gradient: { on: true, amount: 100, stops } } }));
    }
    useToastStore.getState().addToast(h.colors.length >= 2 ? 'Your palette is on as a gradient map (Adjust → Gradient map).' : 'Your picture from Colour Palette is here.', 'success');
  });
  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const remove = () => {
    setImg(null);
    setSrc(null);
    setElements([]);
    setSelected(null);
    setPreview(null);
    setFull(null);
  };

  /* sources for the renderer */
  useEffect(() => {
    const r = renderer.current;
    if (!img || !r) return;
    r.setSource('preview', pixelsOf(img, PREVIEW_MAX));
    r.setSource('thumb', pixelsOf(img, THUMB_MAX));
    fullSource.current = null;
  }, [img]);
  /* the subject (for "Subject" masks): sent to the renderer before the render that needs it */
  useEffect(() => {
    renderer.current?.setSubject(subjectMask);
  }, [subjectMask]);
  const findSubject = () => {
    if (!img || !src) return;
    void createImageBitmap(img).then((bmp) => subjects.find(src, bmp));
  };
  const subjectState: SubjectState = (src && subjects.status[src]) || { state: 'idle', progress: 0, note: '' };
  const ensureFull = useCallback(() => {
    const r = renderer.current;
    if (!img || !r || fullSource.current === img) return;
    r.setSource('full', pixelsOf(img, EXPORT_MAX, EXPORT_PIXELS));
    fullSource.current = img;
  }, [img]);

  /* live preview */
  useEffect(() => {
    const r = renderer.current;
    if (!img || !r) return;
    // results arrive in order; skipped (outdated) requests resolve with null
    void r.render('preview', state).then((res) => {
      if (!res) return;
      setPreview(res.img);
      setMs(Math.round(res.ms));
      setHist(histogram(res.img, 2));
    });
    // `key` stands for `state`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, key]);

  /* sharper version when zoomed in past the preview */
  const bigger = !!img && Math.max(img.naturalWidth, img.naturalHeight) > PREVIEW_MAX;
  const previewRes = img ? Math.min(1, PREVIEW_MAX / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
  const needDetail = bigger && zoom > previewRes * 1.05;
  useEffect(() => {
    const r = renderer.current;
    if (!img || !r || !needDetail || !bigger || full?.key === key) return;
    const t = setTimeout(() => {
      ensureFull();
      void r.render('full', state).then((res) => res && setFull({ img: res.img, key }));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, key, needDetail, bigger]);
  const shown = full && full.key === key && needDetail ? full.img : preview;

  /* live thumbnails of every filter, on the photo with the current adjustments */
  useEffect(() => {
    const r = renderer.current;
    if (!img || !r) return;
    const t = setTimeout(() => {
      // current group first, so what's on screen fills in first
      const first = category === 'all' ? FILTERS : FILTERS.filter((f) => f.category === category);
      const ids = ['__original', ...first.map((f) => f.id), ...FILTERS.filter((f) => !first.includes(f)).map((f) => f.id)];
      let buf: Record<string, string> = {};
      let raf = 0;
      r.thumbs(JSON.parse(adjustKey), ids, SEED, (id, im) => {
        buf[id] = toDataUrl(im);
        if (!raf)
          raf = requestAnimationFrame(() => {
            const add = buf;
            buf = {};
            raf = 0;
            setThumbs((p) => ({ ...p, ...add }));
          });
      });
    }, 250);
    return () => clearTimeout(t);
    // category only changes the order; no need to restart for it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, adjustKey]);

  /* live thumbnails of the presets, only while the Presets tab is open; what is on screen first */
  const mineKey = presets.mine.map((p) => p.id).join(',');
  const orderKey = lookOrder.join(',');
  useEffect(() => {
    const r = renderer.current;
    if (!img || !r || tab !== 'presets') return;
    const t = setTimeout(() => {
      const all = [...presets.mine, ...PRESETS];
      const first = new Set(orderKey.split(','));
      const items = [...all.filter((p) => first.has(p.id)), ...all.filter((p) => !first.has(p.id))].filter((p) => !lookDone.current.has(p.id)).map((p) => ({ id: p.id, state: presetState(p, SEED) }));
      if (!items.length) return;
      let buf: Record<string, string> = {};
      let raf = 0;
      r.looks(items, (id, im) => {
        lookDone.current.add(id);
        buf[id] = toDataUrl(im);
        if (!raf)
          raf = requestAnimationFrame(() => {
            const add = buf;
            buf = {};
            raf = 0;
            setLookThumbs((p) => ({ ...p, ...add }));
          });
      });
    }, 200);
    return () => clearTimeout(t);
    // mineKey and orderKey stand for presets.mine and lookOrder
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, tab, mineKey, orderKey]);

  /* history: a change that sits still for a moment becomes one undo step */
  useEffect(() => {
    const t = setTimeout(() => {
      const snap = { edit, elements };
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
  }, [edit, elements]);

  const restore = (s: Snapshot) => {
    skipCommit.current = true;
    setEdit(s.edit);
    setElements(s.elements);
  };
  const undo = useCallback(() => {
    const prev = past[past.length - 1];
    if (!prev || !committed.current) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [committed.current as Snapshot, ...f]);
    restore(prev);
  }, [past]);
  const redo = useCallback(() => {
    const next = future[0];
    if (!next || !committed.current) return;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, committed.current as Snapshot]);
    restore(next);
  }, [future]);

  /*
   * filter choice: replaces the selected layer's filter, or adds a new layer on top when no layer
   * is selected. "Original" clears the stack. Each filter remembers your settings while the photo
   * is open.
   */
  const patchLayer = (k: string, patch: Partial<FilterLayer>) => setEdit((e) => ({ ...e, layers: e.layers.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  const selectLayer = (k: string | null) => {
    setSelLayer(k);
    setMaskTool('none');
  };
  const pick = (id: string | null) => {
    setApplied(null);
    if (!id) {
      setEdit((e) => ({ ...e, layers: [] }));
      selectLayer(null);
      return;
    }
    const m = memory.current.get(id);
    if (layer) {
      memory.current.set(layer.id, { params: layer.params, amount: layer.amount });
      if (layer.id === id) return;
      patchLayer(layer.key!, { id, params: m?.params ?? paramsFor(id), amount: m?.amount ?? 100 });
      return;
    }
    const added = toLayer({ id, params: m?.params, amount: m?.amount });
    setEdit((e) => ({ ...e, layers: [...e.layers, added] }));
    setSelLayer(added.key!);
  };
  const setParam = (k: string, v: ParamValue) => layer && patchLayer(layer.key!, { params: { ...layer.params, [k]: v } });
  const moveLayer = (from: number, to: number) =>
    setEdit((e) => {
      const list = [...e.layers];
      const [x] = list.splice(from, 1);
      list.splice(to, 0, x);
      return { ...e, layers: list };
    });
  const duplicateLayer = (k: string) => {
    const i = edit.layers.findIndex((l) => l.key === k);
    if (i < 0) return;
    const copy = { ...edit.layers[i], key: layerKey() };
    setEdit((e) => ({ ...e, layers: [...e.layers.slice(0, i + 1), copy, ...e.layers.slice(i + 1)] }));
    selectLayer(copy.key);
  };
  const deleteLayer = (k: string) => {
    const i = edit.layers.findIndex((l) => l.key === k);
    if (i < 0) return;
    const rest = edit.layers.filter((l) => l.key !== k);
    setEdit((e) => ({ ...e, layers: e.layers.filter((l) => l.key !== k) }));
    selectLayer(rest[Math.min(i, rest.length - 1)]?.key ?? null);
  };
  const setMask = (m: MaskSpec | null) => layer && patchLayer(layer.key!, { mask: m });
  const setMaskShape = (shape: MaskShape) => layer && patchLayer(layer.key!, { mask: { ...(layer.mask ?? NEW_MASK), shape } });
  const addStroke = (st: Stroke) => {
    if (!layer) return;
    // painting in with no area yet starts from nothing, so only the painted part changes
    const base = layer.mask ?? NEW_MASK;
    const start = st.mode === 'paint' && base.shape.kind === 'all' && !base.strokes.length && !base.invert ? { ...base, shape: { kind: 'none' } as MaskShape } : base;
    patchLayer(layer.key!, { mask: { ...start, strokes: [...start.strokes, st] } });
  };

  /* presets */
  const applyPreset = (p: Preset) => {
    const st = presetState(p, SEED);
    setEdit((e) => ({ ...e, adjust: st.adjust, layers: st.layers }));
    selectLayer(st.layers[st.layers.length - 1]?.key ?? null);
    setApplied(p.id);
  };
  const random = () => applyPreset(randomLook(Math.floor(Math.random() * 1e9)));
  const canSave = edit.layers.length > 0 || !isNeutral(edit.adjust);
  const setAdjust = (a: Adjustments) => setEdit((e) => ({ ...e, adjust: a }));

  /* elements */
  const add = (patch: Partial<Element> & { kind: Kind; content: string }) => {
    const el: Element = { id: uid(), x: 0.5, y: 0.5, size: 0.1, rotation: 0, color: '#ffffff', font: 'Inter', bold: true, aspect: 1, ...patch };
    setElements((list) => [...list, el]);
    setSelected(el.id);
  };
  const addSticker = (f: File) => {
    if (!f.type.startsWith('image/')) return;
    const url = URL.createObjectURL(f);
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

  /* keys: Delete removes the selected element; Ctrl/⌘+Z undo, +Shift or Y redo; + − 0 1 zoom; \ hold to compare */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (mod || !img) return;
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        removeSelected();
      } else if (e.key === '+' || e.key === '=') view.current?.zoomIn();
      else if (e.key === '-') view.current?.zoomOut();
      else if (e.key === '0') view.current?.fit();
      else if (e.key === '1') view.current?.actual();
      else if (e.key === '\\') setHolding(true);
    };
    const onUp = (e: KeyboardEvent) => e.key === '\\' && setHolding(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  }, [selected, removeSelected, undo, redo, img]);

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
      else update(d.id, { size: clamp(d.el.size + (e.clientY - d.y + (e.clientX - d.x)) / 2 / d.rect.height, 0.02, 1.2) });
    };
    const up = () => (drag.current = null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  /* download: renders the full-size photo (up to 8192 px) with the same pipeline, then draws text and stickers */
  const save = async () => {
    const r = renderer.current;
    if (!img || !r || saving) return;
    setSaving(true);
    try {
      let out = full?.key === key ? full.img : null;
      ensureFull();
      for (let i = 0; !out && i < 3; i++) out = (await r.render('full', state))?.img ?? null;
      if (!out) throw new Error('The picture could not be rendered.');
      setFull({ img: out, key });
      const { width: W, height: H } = out;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), W, H), 0, 0);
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
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, MIME[format], 0.92));
      if (!blob) throw new Error('This browser cannot save that file type.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${file.name}-${edit.layers[edit.layers.length - 1]?.id ?? 'edited'}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const filterDef = layer ? getFilter(layer.id) : undefined;
  const ex = img ? exportSize(img) : null;
  const toneChanged = JSON.stringify([edit.adjust.curves, edit.adjust.levels]) !== JSON.stringify([DEFAULT_ADJUST.curves, DEFAULT_ADJUST.levels]);

  /* ---------- panels ---------- */

  const noPhoto = <p className="pt-1 text-sm text-gray-500 dark:text-gray-400">Add a photo first.</p>;

  const filtersPanel = (
    <>
      {img && edit.layers.length > 0 && (
        <p className="mb-3 text-[13px] leading-relaxed text-gray-600 dark:text-gray-300">
          {layer ? (
            <>
              Picking a filter changes <span className="font-semibold text-ft-ink dark:text-white">{layerName(layer)}</span>.{' '}
              <button type="button" onClick={() => selectLayer(null)} className="font-medium text-ft-purple dark:text-ft-violet underline underline-offset-2">
                Add a new layer instead
              </button>
            </>
          ) : (
            'Picking a filter adds a new layer on top.'
          )}
        </p>
      )}
      <FilterBrowser selected={layer?.id ?? (edit.layers.length ? '' : null)} onPick={pick} thumbs={thumbs} original={thumbs.__original} category={category} onCategory={setCategory} query={query} onQuery={setQuery} />
    </>
  );

  const presetsPanel = (
    <PresetsPanel
      store={presets}
      thumbs={lookThumbs}
      active={applied}
      hasPhoto={!!img}
      canSave={canSave}
      onApply={applyPreset}
      onSave={(name) => presets.save(presetFromState(name, edit))}
      onRandom={random}
      onGroup={setLookOrder}
    />
  );

  const layersPanel = (
    <LayersPanel
      layers={edit.layers}
      selected={layer?.key ?? null}
      thumbs={thumbs}
      onSelect={(k) => selectLayer(k === selLayer ? null : k)}
      onToggle={(k) => patchLayer(k, { visible: edit.layers.find((l) => l.key === k)?.visible === false })}
      onMove={moveLayer}
      onDuplicate={duplicateLayer}
      onDelete={deleteLayer}
      onAdd={() => {
        selectLayer(null);
        setTab('filters');
      }}
    />
  );

  const adjustPanel = <AdjustPanel adjust={edit.adjust} onChange={setAdjust} />;

  const tonePanel = (
    <>
      <PanelSection title="Curves" hint="Drag the line: up brightens, down darkens. Click to add a point, double-click a point to remove it.">
        <CurvesEditor curves={edit.adjust.curves} hist={hist} onChange={(curves) => setAdjust({ ...edit.adjust, curves })} />
      </PanelSection>
      <PanelSection
        title="Levels"
        hint="Set where black and white start, and how bright the middle is."
        action={<ResetButton disabled={JSON.stringify(edit.adjust.levels) === JSON.stringify(DEFAULT_ADJUST.levels)} onClick={() => setAdjust({ ...edit.adjust, levels: DEFAULT_ADJUST.levels })} />}
      >
        <LevelsPanel levels={edit.adjust.levels} onChange={(levels) => setAdjust({ ...edit.adjust, levels })} />
      </PanelSection>
      {toneChanged && (
        <button type="button" onClick={() => setAdjust({ ...edit.adjust, curves: DEFAULT_ADJUST.curves, levels: DEFAULT_ADJUST.levels })} className={cn(toolbarSecondary, 'w-full mt-2')}>
          Reset curves and levels
        </button>
      )}
    </>
  );

  const colourPanel = (
    <>
      <PanelSection
        title="Colour balance"
        hint="Tint the shadows, mid-tones and highlights separately, like a film colourist."
        action={<ResetButton disabled={JSON.stringify(edit.adjust.balance) === JSON.stringify(DEFAULT_ADJUST.balance)} onClick={() => setAdjust({ ...edit.adjust, balance: DEFAULT_ADJUST.balance })} />}
      >
        <BalancePanel balance={edit.adjust.balance} onChange={(balance) => setAdjust({ ...edit.adjust, balance })} />
      </PanelSection>
      <PanelSection title="Gradient map" hint="Swap every brightness for a colour from a gradient: great for bold posters and brand colours.">
        <GradientPanel gradient={edit.adjust.gradient} onChange={(gradient) => setAdjust({ ...edit.adjust, gradient })} />
      </PanelSection>
    </>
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

  /* right panel: the selected layer (filter settings, opacity and blend, mask), and the histogram (desktop) */
  const side = img ? (
    <div>
      {filterDef && layer ? (
        <>
          <FilterSettings
            filter={filterDef}
            params={layer.params}
            amount={layer.amount}
            onParam={setParam}
            onAmount={(amount) => patchLayer(layer.key!, { amount })}
            onReset={() => patchLayer(layer.key!, { params: paramsFor(layer.id), amount: 100 })}
            onRemove={() => deleteLayer(layer.key!)}
          />
          <div className="mt-4 border-t border-gray-100 dark:border-white/10 pt-3">
            <h3 className={cn(rowTitle, 'text-[15px]')}>Layer</h3>
            <LayerBlend layer={layer} onChange={(patch) => patchLayer(layer.key!, patch)} />
          </div>
          <div className="mt-2 border-t border-gray-100 dark:border-white/10 pt-3">
            <h3 className={cn(rowTitle, 'text-[15px]')}>Mask</h3>
            <MaskPanel mask={layer.mask} onChange={setMask} tool={maskTool} onTool={setMaskTool} brush={brush} onBrush={setBrush} subject={subjectState} onFindSubject={findSubject} show={showMask} onShow={setShowMask} />
          </div>
        </>
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400 lg:pt-1">{edit.layers.length ? 'Select a layer to change it.' : 'Pick a filter or a preset to see its settings here.'}</p>
      )}
      <div className="hidden lg:block mt-5 pt-4 border-t border-gray-100 dark:border-white/10">
        <h3 className={cn(rowTitle, 'text-[15px] mb-2.5')}>Histogram</h3>
        <HistogramView hist={hist} />
      </div>
    </div>
  ) : undefined;

  const compareControls = img && (
    <div role="group" aria-label="Compare with the original" className="flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#1a1a1a]/95 ring-1 ring-gray-200 dark:ring-white/10 p-1">
      {(
        [
          ['off', 'Edited', 'Edited'],
          ['split', 'Before / after', 'Slider'],
          ['side', 'Side by side', 'Side'],
        ] as const
      ).map(([v, long, short]) => (
        <button
          key={v}
          type="button"
          aria-pressed={compare === v}
          onClick={() => setCompare(v)}
          className={cn('h-8 rounded-lg px-2.5 text-[13px] font-medium transition-colors', compare === v ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink' : 'text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10')}
        >
          <span className="hidden sm:inline">{long}</span>
          <span className="sm:hidden">{short}</span>
        </button>
      ))}
    </div>
  );

  const overlay = elements.map((el) => (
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
      {el.kind === 'image' ? <img src={el.content} alt="" draggable={false} style={{ height: `${el.size * 100}cqh`, width: 'auto', maxWidth: 'none' }} /> : el.content}
      {selected === el.id && (
        <>
          <span className="pointer-events-none absolute -inset-1.5 rounded-md border-2 border-ft-purple" />
          <span onPointerDown={(e) => startDrag(e, el, 'size')} className="absolute -right-3 -bottom-3 w-4 h-4 rounded-full bg-white border-2 border-ft-purple cursor-nwse-resize" aria-label="Drag to resize" />
        </>
      )}
    </div>
  ));
  const maskOverlay = layer && img && (maskTool !== 'none' || (showMask && layer.mask)) && (
    <MaskOverlay
      mask={layer.mask}
      tool={maskTool}
      brush={brush}
      show={showMask || maskTool !== 'none'}
      source={maskSrc}
      subject={subjectMask}
      aspect={img.naturalWidth / img.naturalHeight}
      onShape={setMaskShape}
      onStroke={addStroke}
      onPick={(color) => layer.mask?.shape.kind === 'color' && setMaskShape({ ...layer.mask.shape, color })}
      onDone={() => setMaskTool('none')}
    />
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Image Filter — 120+ Photo Filters, Layers, Masks and Presets Online"
        description="Over 120 photo filters you can stack as layers with blend modes and masks, 56 presets plus your own, curves, levels, colour balance, text and stickers. Free, private and in your browser: nothing is uploaded."
      />
      <Editor
        hints="info"
        fill={!!img}
        tab={tab}
        onTab={setTab}
        tabs={[
          { id: 'presets', label: 'Presets', icon: Sparkles, content: presetsPanel },
          { id: 'filters', label: 'Filters', icon: Wand2, content: filtersPanel },
          { id: 'layers', label: 'Layers', icon: LayersIcon, content: img ? layersPanel : noPhoto },
          { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, content: img ? adjustPanel : noPhoto },
          { id: 'tone', label: 'Tone', icon: Spline, content: img ? tonePanel : noPhoto },
          { id: 'colour', label: 'Colour', icon: Palette, content: img ? colourPanel : noPhoto },
          { id: 'text', label: 'Text', icon: Type, content: textPanel },
          { id: 'stickers', label: 'Stickers', icon: Smile, content: stickersPanel },
        ]}
        side={side}
        sideLabel="Layer settings"
        aspect={img ? img.naturalWidth / img.naturalHeight : 4 / 3}
        toolbar={
          img ? (
            <>
              <button type="button" onClick={undo} disabled={!past.length} className={toolbarSecondary} aria-label="Undo" title="Undo (Ctrl+Z)">
                <Undo2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={redo} disabled={!future.length} className={toolbarSecondary} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={toolbarSecondary}
                onPointerDown={() => setHolding(true)}
                onPointerUp={() => setHolding(false)}
                onPointerLeave={() => setHolding(false)}
                onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setHolding(true)}
                onKeyUp={() => setHolding(false)}
                title="Hold to see the original photo (or hold \)"
              >
                <Eye className="w-4 h-4" />
                <span className="hidden 2xl:inline">Hold to compare</span>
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
                { value: 'png', label: 'PNG', title: 'Lossless, keeps every detail' },
                { value: 'jpg', label: 'JPG', title: 'Small files, best for photos' },
                { value: 'webp', label: 'WEBP', title: 'Smaller than JPG at the same quality' },
                ...(avif ? [{ value: 'avif' as const, label: 'AVIF', title: 'Smallest files, newer browsers and apps' }] : []),
              ]}
            />
            <button type="button" onClick={save} disabled={!img || saving} className={toolbarPrimary}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {saving ? 'Saving' : 'Download'}
            </button>
          </>
        }
        canvas={
          img && src ? (
            <Viewport
              ref={view}
              width={img.naturalWidth}
              height={img.naturalHeight}
              edited={shown}
              originalSrc={src}
              compare={compare}
              holding={holding}
              overlay={
                <>
                  {overlay}
                  {maskOverlay}
                </>
              }
              boxRef={boxRef}
              onBackground={() => setSelected(null)}
              onZoom={setZoom}
              controls={compareControls}
            />
          ) : (
            <StageDropZone onFile={open} />
          )
        }
        canvasClassName={img ? '' : 'ring-0'}
        footer={
          img && ex ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <span>
                {img.naturalWidth}×{img.naturalHeight} px{file.size ? ` · ${bytes(file.size)} ${file.type}` : ''}
              </span>
              {(ex.w !== img.naturalWidth || ex.h !== img.naturalHeight) && <span>Saves at {ex.w}×{ex.h}</span>}
              {preview && <span title="Time to update the preview">Updated in {ms} ms</span>}
              <span>Nothing is uploaded</span>
            </span>
          ) : (
            'Your photo stays on your device. Nothing is uploaded.'
          )
        }
      />
    </div>
  );
}
