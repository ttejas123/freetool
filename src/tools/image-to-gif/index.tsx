'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRightLeft, Clapperboard, Copy, Download, Film, Frame, Grid3x3, ImagePlus, Images, Layers as LayersIcon, LayoutTemplate, Loader2, MoveLeft, MoveRight, Plus, Redo2, Sparkles, Timer, Trash2, Type, Undo2, Upload } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import type { EncodeStats } from './core/gif';
import { layerId, newEmoji, newImage, newShape, newText, setKey, transformAt, type Key, type Layer } from './core/layers';
import { firstTimes, planTotal, stepAt } from './core/plan';
import { DEFAULT_PLAYBACK, type Direction, type Easing } from './core/timeline';
import type { Transition } from './core/transitions';
import type { Dither } from './core/types';
import { Compositor, paintFor } from './media/compose';
import { DEFAULT_EXPORT, QUALITY, buildFrames, fontsReady, outputSize, planFor, zipFrames, type ExportSettings, type Project, type StudioFrame } from './media/export';
import { LIMITS, drawFrame, importFile, imageFromFile, loadVideo, newId, sampleAnimation, sniff, type Asset, type Imported } from './media/import';
import { OVERLAYS, loadPresets, savePresets, watermark, type Preset, type Scene } from './media/templates';
import { Cancelled, encodeGifAsync } from './worker/client';
import { LayerPanel, type AddKind } from './ui/LayerPanel';
import { Player } from './ui/Player';
import { SpriteImport, VideoImport } from './ui/importers';
import { TemplatesPanel, TextToGifPanel } from './ui/Templates';
import { Timeline } from './ui/Timeline';
import { TransitionPanel } from './ui/TransitionPanel';

/*
 * GIF Maker & Animation Studio.
 *   left:   Add · Layers · Transitions · Timing · Canvas · Export · Templates
 *   middle: the player (with on-canvas layer editing) and the frame timeline
 *   right:  the selected frames, and facts about the project
 * Frames point at image "assets" by id, so reordering, duplicating and undo never copy pixels.
 * Preview and export both draw the same render plan (core/plan.ts) with the same compositor.
 * Encoding runs in a Web Worker with this tool's own GIF encoder. Nothing is uploaded.
 */

type Snapshot = { frames: StudioFrame[]; project: Project };
type Result = { url: string; blob: Blob; bytes: number; stats: EncodeStats | null; key: string; file: string; ms: number; removed: number; pictures: number };
type Mode = { kind: 'menu' } | { kind: 'text' } | { kind: 'video'; video: HTMLVideoElement; url: string; name: string } | { kind: 'sprite'; sheet: ImageBitmap; name: string };

const PROJECT: Project = { width: 480, height: 360, fit: 'contain', background: 'transparent', backdrop: 'solid', background2: '#d6ecff', angle: 135, backAsset: null, playback: DEFAULT_PLAYBACK, loop: 0, layers: [], smooth: 20 };
const CANVAS_MAX = 800; // default canvas long edge for big pictures (can be changed)
const THUMB = 160;

const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};
const withoutTransition = (f: StudioFrame): StudioFrame => {
  const next = { ...f };
  delete next.transition;
  return next;
};

export default function ImageToGif() {
  const [assets, setAssets] = useState<Map<string, Asset>>(new Map());
  const [frames, setFrames] = useState<StudioFrame[]>([]);
  const [project, setProject] = useState<Project>(PROJECT);
  const [lock, setLock] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState(0);
  const [offset, setOffset] = useState(0); // ms after the current frame's first appearance
  const [playing, setPlaying] = useState(false);
  const [onion, setOnion] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Mode>({ kind: 'menu' });
  const [ex, setEx] = useState<ExportSettings>(DEFAULT_EXPORT);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<'edit' | 'result'>('edit');
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [sourceBytes, setSourceBytes] = useState(0);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [tab, setTab] = useState<string | null>('add');
  const [layerSel, setLayerSel] = useState<string | null>(null);
  const [trScope, setTrScope] = useState<'selected' | 'all'>('all');
  const [loopBack, setLoopBack] = useState(true);
  const [fontTick, setFontTick] = useState(0);
  const [presets, setPresets] = useState<Preset[]>([]);

  const files = useRef<HTMLInputElement>(null);
  const animFile = useRef<HTMLInputElement>(null);
  const videoFile = useRef<HTMLInputElement>(null);
  const sheetFile = useRef<HTMLInputElement>(null);
  const backFile = useRef<HTMLInputElement>(null);
  const committed = useRef<Snapshot | null>(null);
  const skipCommit = useRef(false);
  const abort = useRef<AbortController | null>(null);

  const W = project.width;
  const H = project.height;
  const layers = project.layers;
  const sel = frames.filter((f) => selected.has(f.id));
  const steps = useMemo(() => planFor(frames, project), [frames, project]);
  const total = planTotal(steps);
  const starts = useMemo(() => firstTimes(steps, frames.length), [steps, frames.length]);
  const cur = Math.min(current, Math.max(0, frames.length - 1));
  const time = frames.length ? Math.max(0, Math.min(total - 0.001, Math.max(0, starts[cur] ?? 0) + offset)) : 0;
  const memory = useMemo(() => [...assets.values()].reduce((a, x) => a + x.width * x.height * 4, 0), [assets]);
  const outKey = useMemo(() => JSON.stringify({ frames, project, ex }), [frames, project, ex]);
  const stale = !!result && result.key !== outKey;
  const out = outputSize(project, ex);
  const setP = (p: Partial<Project>) => setProject((x) => ({ ...x, ...p }));
  const setX = (p: Partial<ExportSettings>, custom = true) => setEx((x) => ({ ...x, ...p, ...(custom ? { quality: 'custom' as const } : {}) }));

  useEffect(() => {
    const t = setTimeout(() => setPresets(loadPresets()), 0);
    return () => clearTimeout(t);
  }, []);

  /* ---------- playhead ---------- */
  const goFrame = (i: number) => {
    setCurrent(Math.max(0, Math.min(frames.length - 1, i)));
    setOffset(0);
  };
  const seek = (t: number) => {
    const s = steps[stepAt(steps, t)];
    if (!s) return;
    setCurrent(s.a);
    setOffset(t - Math.max(0, starts[s.a] ?? 0));
  };

  /* ---------- adding frames ---------- */

  /** Inserts imported frames after the selection (or at the end). */
  const insert = useCallback(
    (r: Imported, size = 0) => {
      if (!r.assets.length) return;
      setAssets((m) => {
        const next = new Map(m);
        r.assets.forEach((a) => next.set(a.id, a));
        return next;
      });
      const added = r.assets.map((a, i) => ({ id: newId('f'), asset: a.id, duration: Math.round(r.durations[i] ?? 100) }));
      if (!frames.length) {
        // first frames set the canvas size (big pictures are scaled down; change it under Canvas)
        const a = r.assets[0];
        const k = Math.min(1, CANVAS_MAX / Math.max(a.width, a.height));
        setProject((p) => ({ ...p, width: Math.round(a.width * k), height: Math.round(a.height * k), ...(r.loop !== undefined ? { loop: r.loop } : {}) }));
      }
      setFrames((list) => {
        if (!list.length) return added;
        let at = list.length;
        for (let i = list.length - 1; i >= 0; i--)
          if (selected.has(list[i].id)) {
            at = i + 1;
            break;
          }
        return [...list.slice(0, at), ...added, ...list.slice(at)];
      });
      setSelected(new Set(added.map((f) => f.id)));
      setSourceBytes((b) => b + size);
      setNotice(r.note ? { text: r.note } : { text: `Added ${added.length} frame${added.length === 1 ? '' : 's'}.` });
      setMode({ kind: 'menu' });
    },
    [selected, frames.length],
  );

  const addFiles = useCallback(
    async (list: File[]) => {
      if (!list.length) return;
      setNotice(null);
      // a single video goes to the trim screen; sprite sheets are chosen explicitly
      if (list.length === 1 && (await sniff(list[0])) === 'video') return openVideo(list[0]);
      setBusy({ label: 'Reading files', p: 0 });
      const merged: Imported = { assets: [], durations: [] };
      const problems: string[] = [];
      let size = 0;
      for (let i = 0; i < list.length; i++) {
        try {
          const r = await importFile(list[i]);
          merged.assets.push(...r.assets);
          merged.durations.push(...r.durations);
          if (r.loop !== undefined && merged.loop === undefined) merged.loop = r.loop;
          if (r.note) merged.note = r.note;
          size += list[i].size;
        } catch (e) {
          problems.push((e as Error).message);
        }
        setBusy({ label: 'Reading files', p: (i + 1) / list.length });
      }
      setBusy(null);
      if (frames.length + merged.assets.length > LIMITS.maxFrames) {
        merged.assets.forEach((a) => a.bitmap.close());
        return setNotice({ text: `That would be more than ${LIMITS.maxFrames} frames.`, bad: true });
      }
      insert(merged, size);
      if (problems.length) setNotice({ text: problems.join(' '), bad: true });
    },
    [insert, frames.length],
  );
  useFilePaste((f) => void addFiles(f));

  const openVideo = async (f: File) => {
    try {
      const { video, url } = await loadVideo(f);
      setSourceBytes((b) => b + f.size);
      setMode({ kind: 'video', video, url, name: f.name });
      setTab('add');
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  };
  const openSheet = async (f: File) => {
    try {
      const a = await imageFromFile(f);
      setSourceBytes((b) => b + f.size);
      setMode({ kind: 'sprite', sheet: a.bitmap, name: f.name });
      setTab('add');
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  };
  const leaveMode = () => {
    if (mode.kind === 'video') URL.revokeObjectURL(mode.url);
    setMode({ kind: 'menu' });
  };
  const sample = async () => insert(await sampleAnimation());
  const addAsset = (a: Asset) =>
    setAssets((m) => {
      const next = new Map(m);
      next.set(a.id, a);
      return next;
    });

  /** Starts a template or text-to-GIF scene: plain frames (the background) plus layers. */
  const startScene = async (s: Scene) => {
    if (frames.length && !window.confirm('Replace your frames with this? You can undo it.')) return;
    const bitmap = await createImageBitmap(new ImageData(1, 1));
    const blank: Asset = { id: newId('a'), bitmap, width: 1, height: 1 };
    addAsset(blank);
    setFrames(s.durations.map((d) => ({ id: newId('f'), asset: blank.id, duration: d })));
    setProject((p) => ({ ...p, width: s.width, height: s.height, fit: 'contain', background: s.background, backdrop: s.backdrop ?? 'solid', background2: s.background2 ?? p.background2, angle: s.angle ?? p.angle, backAsset: null, layers: s.layers, loop: s.loop ?? 0, smooth: s.smooth ?? p.smooth, playback: DEFAULT_PLAYBACK }));
    setSelected(new Set());
    setCurrent(0);
    setOffset(0);
    setLayerSel(null);
    setMode({ kind: 'menu' });
    setView('edit');
    setTab('layers');
    setNotice({ text: 'Ready. Click any text or shape on the picture to change it.' });
    setTimeout(() => setPlaying(true), 50);
  };

  /* ---------- thumbnails (after the canvas size, fit or background change, too) ---------- */
  const thumbKey = `${W}x${H}-${project.fit}-${project.background}-${project.backdrop}-${project.background2}-${project.angle}-${project.backAsset}`;
  const thumbFor = useRef('');
  useEffect(() => {
    const t = setTimeout(() => {
      if (thumbFor.current !== thumbKey) {
        thumbFor.current = thumbKey;
        setThumbs({});
      }
      const k = THUMB / Math.max(W, H);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * k));
      c.height = Math.max(1, Math.round(H * k));
      const ctx = c.getContext('2d')!;
      const paint = paintFor(project, assets);
      setThumbs((have) => {
        const add: Record<string, string> = {};
        let n = 0;
        for (const f of frames) {
          if (have[f.asset] || add[f.asset]) continue;
          const a = assets.get(f.asset);
          if (!a) continue;
          drawFrame(ctx, a, c.width, c.height, project.fit, paint);
          add[f.asset] = c.toDataURL('image/webp', 0.8);
          if (++n > 400) break;
        }
        return n ? { ...have, ...add } : have;
      });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, assets, thumbKey]);

  /* ---------- fonts for text layers ---------- */
  const fontKey = layers.flatMap((l) => (l.kind === 'text' ? [`${l.font}:${l.weight}`] : [])).sort().join('|');
  useEffect(() => {
    if (!fontKey) return;
    let alive = true;
    void fontsReady(layers).then(() => alive && setFontTick((n) => n + 1));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontKey]);

  /* ---------- history ---------- */
  useEffect(() => {
    const t = setTimeout(() => {
      const snap = { frames, project };
      const prev = committed.current;
      committed.current = snap;
      if (skipCommit.current) {
        skipCommit.current = false;
        return;
      }
      if (prev && JSON.stringify(prev) !== JSON.stringify(snap)) {
        setPast((p) => [...p.slice(-80), prev]);
        setFuture([]);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [frames, project]);
  const restore = (s: Snapshot) => {
    skipCommit.current = true;
    setFrames(s.frames);
    setProject(s.project);
    setSelected((x) => new Set([...x].filter((id) => s.frames.some((f) => f.id === id))));
    setCurrent((c) => Math.min(c, Math.max(0, s.frames.length - 1)));
    setLayerSel((id) => (s.project.layers.some((l) => l.id === id) ? id : null));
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

  /* ---------- frame actions ---------- */
  const duplicate = useCallback(() => {
    if (!selected.size) return;
    const copies: string[] = [];
    setFrames((list) => {
      const out: StudioFrame[] = [];
      // each selected run is copied right after itself
      list.forEach((f, i) => {
        out.push(f);
        const next = list[i + 1];
        if (selected.has(f.id) && (!next || !selected.has(next.id))) {
          let j = i;
          while (j > 0 && selected.has(list[j - 1].id)) j--;
          for (const s of list.slice(j, i + 1)) {
            const c = { ...s, id: newId('f') };
            copies.push(c.id);
            out.push(c);
          }
        }
      });
      return out;
    });
    setTimeout(() => setSelected(new Set(copies)), 0);
  }, [selected]);
  const remove = useCallback(() => {
    if (!selected.size) return;
    setFrames((list) => list.filter((f) => !selected.has(f.id)));
    setSelected(new Set());
    setCurrent((c) => Math.max(0, Math.min(c, frames.length - selected.size - 1)));
    setOffset(0);
  }, [selected, frames.length]);
  const reverse = () =>
    setFrames((list) => {
      if (selected.size < 2) return [...list].reverse();
      // reverse only the selected frames, in their places
      const picked = list.filter((f) => selected.has(f.id)).reverse();
      let k = 0;
      return list.map((f) => (selected.has(f.id) ? picked[k++] : f));
    });
  const moveTo = (ids: string[], to: number) =>
    setFrames((list) => {
      const moving = list.filter((f) => ids.includes(f.id));
      const rest = list.filter((f) => !ids.includes(f.id));
      const at = Math.max(0, Math.min(rest.length, to));
      return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    });
  const nudge = (dir: -1 | 1) => {
    const idx = frames.findIndex((f) => selected.has(f.id));
    if (idx < 0) return;
    moveTo(
      sel.map((f) => f.id),
      Math.max(0, idx + dir),
    );
  };
  const setDuration = (v: number, all = false) => setFrames((list) => list.map((f) => (all || selected.has(f.id) ? { ...f, duration: v } : f)));
  const clearAll = () => {
    if (!window.confirm('Remove all frames and layers? You can undo this.')) return;
    setFrames([]);
    setP({ layers: [] });
    setSelected(new Set());
    setLayerSel(null);
    setCurrent(0);
    setOffset(0);
    setPlaying(false);
  };
  /** The selected frames (or the current one) as PNGs, with layers as they look at that frame. */
  const extract = async () => {
    const comp = new Compositor(assets, project, W, H, 4);
    const c = new OffscreenCanvas(W, H);
    const ctx = c.getContext('2d')!;
    await fontsReady(layers);
    const list = sel.length ? sel : [frames[cur]];
    const draw = (f: StudioFrame) => {
      const i = frames.indexOf(f);
      comp.render(ctx, { a: i, time: Math.max(0, starts[i]), duration: 0 }, frames, layers, total);
      return c.convertToBlob({ type: 'image/png' });
    };
    if (list.length === 1) return save(await draw(list[0]), `${ex.name}-frame-${frames.indexOf(list[0]) + 1}.png`);
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const f of list) zip.file(`${ex.name}-frame-${String(frames.indexOf(f) + 1).padStart(3, '0')}.png`, await draw(f));
    save(await zip.generateAsync({ type: 'blob' }), `${ex.name}-frames.zip`);
  };

  /* ---------- layers ---------- */
  const setLayers = (fn: (ls: Layer[]) => Layer[]) => setProject((p) => ({ ...p, layers: fn(p.layers) }));
  const changeLayer = (id: string, patch: Partial<Layer>) => setLayers((ls) => ls.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)));
  /** Position, size, turn, opacity: into a keyframe at the playhead when the layer has keyframes. */
  const transformLayer = (id: string, patch: Partial<Omit<Key, 't'>>) => setLayers((ls) => ls.map((l) => (l.id !== id ? l : l.keys.length ? { ...l, keys: setKey(l, time, patch) } : { ...l, ...patch })));
  const pickLayer = (id: string | null) => {
    setLayerSel(id);
    if (id && tab !== 'layers') setTab('layers');
  };
  const pushLayer = (l: Layer) => {
    setLayers((ls) => [...ls, l]);
    pickLayer(l.id);
    setPlaying(false);
  };
  const addLayer = (k: AddKind) => {
    if (k === 'text') pushLayer(newText(W, H));
    else if (k === 'shape') pushLayer(newShape(W, H));
    else if (k === 'emoji') pushLayer(newEmoji(W, H));
    else if (k === 'watermark') pushLayer(watermark(W, H));
  };
  const addPicture = async (f: File) => {
    try {
      const a = await imageFromFile(f);
      addAsset(a);
      pushLayer(newImage(a.id, a.width, a.height, W, H));
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  };
  const orderLayer = (id: string, dir: 1 | -1) =>
    setLayers((ls) => {
      const i = ls.findIndex((l) => l.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ls.length) return ls;
      const next = ls.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const duplicateLayer = (id: string) => {
    const l = layers.find((x) => x.id === id);
    if (!l) return;
    const c = { ...l, id: layerId(), x: l.x + 0.04, y: l.y + 0.04, keys: l.keys.map((k) => ({ ...k, x: k.x + 0.04, y: k.y + 0.04 })) } as Layer;
    setLayers((ls) => {
      const i = ls.findIndex((x) => x.id === id);
      return [...ls.slice(0, i + 1), c, ...ls.slice(i + 1)];
    });
    setLayerSel(c.id);
  };
  const deleteLayer = (id: string) => {
    setLayers((ls) => ls.filter((l) => l.id !== id));
    setLayerSel(null);
  };
  const removeKey = (id: string, t: number) =>
    setLayers((ls) =>
      ls.map((l) => {
        if (l.id !== id) return l;
        const keys = l.keys.filter((k) => k.t !== t);
        // the last keyframe's values stay as the layer's own, so nothing jumps
        if (!keys.length && l.keys.length) {
          const { x, y, scale, rotation, opacity } = l.keys[0];
          return { ...l, keys, x, y, scale, rotation, opacity };
        }
        return { ...l, keys };
      }),
    );
  const clearKeys = (id: string) => setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...transformAt(l, time), keys: [] } : l)));

  /* ---------- transitions ---------- */
  const loopsOnce = project.loop === 1 || project.playback.direction === 'pingpong';
  const trTargets = frames.map((_, i) => i).filter((i) => (trScope === 'all' ? i < frames.length - 1 || (loopBack && !loopsOnce) : selected.has(frames[i].id)));
  const trCurrent: Transition | null | undefined = (() => {
    const ts = trTargets.map((i) => frames[i].transition ?? null);
    if (!ts.length) return null;
    const key = JSON.stringify(ts[0]);
    return ts.every((t) => JSON.stringify(t) === key) ? ts[0] : undefined;
  })();
  const applyTransition = (t: Transition | null) => {
    if (!trTargets.length) return;
    const set = new Set(trTargets);
    setFrames((list) => list.map((f, i) => (set.has(i) ? (t ? { ...f, transition: t } : withoutTransition(f)) : f)));
  };
  const setLoopBackOpt = (v: boolean) => {
    setLoopBack(v);
    const t = frames.find((f, i) => i < frames.length - 1 && f.transition)?.transition;
    setFrames((list) => list.map((f, i) => (i !== list.length - 1 ? f : v && t ? { ...f, transition: t } : withoutTransition(f))));
  };
  const openTransition = (i: number) => {
    setSelected(new Set([frames[i].id]));
    setTrScope('selected');
    setTab('transitions');
    setPlaying(false);
    const k = steps.findIndex((s) => s.a === i && s.b !== undefined);
    if (k >= 0) seek(steps[k + Math.floor((steps.filter((s) => s.a === i && s.b !== undefined).length - 1) / 2)].time);
  };

  /* ---------- templates and presets ---------- */
  const addOverlay = (id: string) => {
    const made = OVERLAYS.find((o) => o.id === id)?.make(W, H) ?? [];
    if (!made.length) return;
    setLayers((ls) => [...ls, ...made]);
    pickLayer(made[0].id);
  };
  const slideshow = () => setFrames((list) => list.map((f) => ({ ...f, duration: 1500, transition: { kind: 'fade', ms: 400, ease: 'smooth' } })));
  const boomerang = () => setP({ playback: { ...project.playback, direction: 'pingpong' } });
  const savePreset = (name: string) => {
    const kept = layers.filter((l) => l.kind !== 'image');
    const rest = { ...ex } as Partial<ExportSettings>;
    delete rest.name;
    const p: Preset = { name, layers: kept, transition: frames.find((f) => f.transition)?.transition ?? null, playback: project.playback, loop: project.loop, smooth: project.smooth, export: rest as Preset['export'] };
    const list = [p, ...presets.filter((x) => x.name !== name)];
    const ok = savePresets(list);
    setPresets(list);
    setNotice(ok ? { text: kept.length < layers.length ? `Saved “${name}”. Pictures are not saved in presets.` : `Saved “${name}”.` } : { text: 'This browser would not save the preset (storage is full or blocked).', bad: true });
  };
  const applyPreset = (p: Preset) => {
    setProject((x) => ({ ...x, layers: p.layers.map((l) => ({ ...l, id: layerId() })), playback: p.playback, loop: p.loop, smooth: p.smooth }));
    if (p.transition) {
      const t = p.transition;
      setFrames((list) => list.map((f, i) => (i < list.length - 1 || p.loop !== 1 ? { ...f, transition: t } : f)));
    }
    setEx((e) => ({ ...e, ...p.export }));
    setNotice({ text: `Used “${p.name}”.` });
  };
  const deletePreset = (name: string) => {
    const list = presets.filter((x) => x.name !== name);
    savePresets(list);
    setPresets(list);
  };

  /* ---------- export ---------- */
  const create = async (download: boolean) => {
    if (!frames.length || busy) return;
    if (result && !stale && download) return save(result.blob, result.file);
    setPlaying(false);
    abort.current = new AbortController();
    const signal = abort.current.signal;
    const t0 = performance.now();
    try {
      setBusy({ label: 'Preparing frames', p: 0 });
      const built = await buildFrames(frames, assets, project, ex, (p) => setBusy({ label: 'Preparing frames', p: p * 0.3 }), signal);
      let blob: Blob;
      let stats: EncodeStats | null = null;
      const file = `${ex.name.trim() || 'animation'}.${ex.format === 'gif' ? 'gif' : 'zip'}`;
      if (ex.format === 'gif') {
        const r = await encodeGifAsync(built.frames, { colors: ex.colors, dither: ex.dither, ditherStrength: ex.ditherStrength, palette: ex.palette, loop: project.loop, optimize: ex.optimize }, (p) => setBusy({ label: 'Encoding GIF', p: 0.3 + p * 0.7 }), signal);
        blob = new Blob([r.bytes as BlobPart], { type: 'image/gif' });
        stats = r.stats;
      } else {
        blob = await zipFrames(built.frames, ex.name.trim() || 'frame', project.loop, (p) => setBusy({ label: 'Packing PNG frames', p: 0.3 + p * 0.7 }));
      }
      const url = URL.createObjectURL(blob);
      setResult({ url, blob, bytes: blob.size, stats, key: outKey, file, ms: performance.now() - t0, removed: built.removed, pictures: built.frames.length + built.removed });
      if (ex.format === 'gif') setView('result');
      if (download) save(blob, file);
    } catch (e) {
      if (!(e instanceof Cancelled) && (e as Error).name !== 'AbortError') setNotice({ text: (e as Error).message || 'Something went wrong.', bad: true });
    } finally {
      setBusy(null);
    }
  };
  // editing after a result was made goes back to the editing view
  useEffect(() => {
    if (!stale) return;
    const t = setTimeout(() => setView('edit'), 0);
    return () => clearTimeout(t);
  }, [stale]);
  // free the previous file when a new one replaces it (and on leaving the page)
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );

  /* ---------- keys ---------- */
  const keyState = useRef({ frames, layerSel, cur, undo, redo, duplicate, remove, transformLayer, deleteLayer, duplicateLayer, layers, time });
  useEffect(() => {
    keyState.current = { frames, layerSel, cur, undo, redo, duplicate, remove, transformLayer, deleteLayer, duplicateLayer, layers, time };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const s = keyState.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (!s.frames.length) return;
      // a picked layer takes the arrow keys, Delete and Ctrl+D
      const layer = s.layerSel ? s.layers.find((l) => l.id === s.layerSel) : undefined;
      if (layer) {
        const step = e.shiftKey ? 10 : 1;
        const tr = transformAt(layer, s.time);
        const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        if (move[e.key]) {
          e.preventDefault();
          s.transformLayer(layer.id, { x: tr.x + (move[e.key][0] * step) / project.width, y: tr.y + (move[e.key][1] * step) / project.height });
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          s.deleteLayer(layer.id);
          return;
        }
        if (mod && k === 'd') {
          e.preventDefault();
          s.duplicateLayer(layer.id);
          return;
        }
        if (e.key === 'Escape') {
          setLayerSel(null);
          return;
        }
      }
      if (mod && k === 'd') {
        e.preventDefault();
        s.duplicate();
      } else if (mod && k === 'a') {
        e.preventDefault();
        setSelected(new Set(s.frames.map((f) => f.id)));
      } else if (mod) return;
      else if (e.key === ' ') {
        e.preventDefault();
        setView('edit');
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        setCurrent(Math.max(0, s.cur - 1));
        setOffset(0);
      } else if (e.key === 'ArrowRight') {
        setCurrent(Math.min(s.frames.length - 1, s.cur + 1));
        setOffset(0);
      } else if (e.key === 'Home') {
        setCurrent(0);
        setOffset(0);
      } else if (e.key === 'End') {
        setCurrent(s.frames.length - 1);
        setOffset(0);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.remove();
      } else if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project.width, project.height]);

  /* ---------- panels ---------- */

  const tile = (icon: React.ReactNode, title: string, hint: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-3 rounded-2xl border-[1.5px] border-gray-200 dark:border-white/10 p-3 text-left hover:border-gray-900 dark:hover:border-white transition-colors">
      <span className="w-10 h-10 shrink-0 rounded-xl bg-ft-lilac dark:bg-ft-purple/20 text-ft-purple dark:text-ft-violet grid place-items-center">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-ft-ink dark:text-white">{title}</span>
        <span className="block text-[13px] text-gray-500 dark:text-gray-400 leading-snug">{hint}</span>
      </span>
    </button>
  );
  const input = (ref: React.RefObject<HTMLInputElement | null>, accept: string, multiple: boolean, onFiles: (f: File[]) => void) => (
    <input
      ref={ref}
      type="file"
      accept={accept}
      multiple={multiple}
      className="sr-only"
      onChange={(e) => {
        const list = [...(e.target.files ?? [])];
        e.target.value = '';
        onFiles(list);
      }}
    />
  );
  const needFrames = <p className="text-sm text-gray-500 dark:text-gray-400">Add frames first.</p>;

  const addPanel =
    mode.kind === 'video' ? (
      <VideoImport
        video={mode.video}
        name={mode.name}
        onBack={leaveMode}
        onDone={(r) => {
          insert(r);
          URL.revokeObjectURL(mode.url);
        }}
      />
    ) : mode.kind === 'sprite' ? (
      <SpriteImport sheet={mode.sheet} name={mode.name} onBack={leaveMode} onDone={(r) => insert(r)} />
    ) : mode.kind === 'text' ? (
      <TextToGifPanel onBack={leaveMode} onDone={(s) => void startScene(s)} />
    ) : (
      <PanelSection hint={frames.length && selected.size ? 'New frames go after the selected frame.' : undefined}>
        <div className="grid gap-2">
          {tile(<Images className="w-5 h-5" />, 'Images', 'Pick several photos or drawings; each becomes a frame.', () => files.current?.click())}
          {tile(<Film className="w-5 h-5" />, 'GIF or animated image', 'Edit an existing GIF, animated WebP or APNG.', () => animFile.current?.click())}
          {tile(<Clapperboard className="w-5 h-5" />, 'Video', 'Choose a clip and turn it into frames.', () => videoFile.current?.click())}
          {tile(<Type className="w-5 h-5" />, 'Text', 'Type a message and make it move.', () => setMode({ kind: 'text' }))}
          {tile(<Grid3x3 className="w-5 h-5" />, 'Sprite sheet', 'Cut a grid of frames from one image.', () => sheetFile.current?.click())}
          {tile(<Sparkles className="w-5 h-5" />, 'Sample', 'A bouncing ball to try things with.', () => void sample())}
        </div>
        {input(files, 'image/*', true, (f) => void addFiles(f))}
        {input(animFile, 'image/gif,image/webp,image/png,.apng', true, (f) => void addFiles(f))}
        {input(videoFile, 'video/*', false, (f) => f[0] && void openVideo(f[0]))}
        {input(sheetFile, 'image/*', false, (f) => f[0] && void openSheet(f[0]))}
        <p className="mt-3 text-[13px] text-gray-500 dark:text-gray-400">You can also drop files on the stage, or paste with Ctrl+V.</p>
      </PanelSection>
    );

  const layerPanel = frames.length ? (
    <LayerPanel
      layers={layers}
      selected={layerSel}
      onSelect={pickLayer}
      onAdd={addLayer}
      onImage={(f) => void addPicture(f)}
      onChange={changeLayer}
      onTransform={transformLayer}
      onAddKey={(id) => setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, keys: setKey(l, time, {}) } : l)))}
      onRemoveKey={removeKey}
      onClearKeys={clearKeys}
      onSeek={(t) => {
        setPlaying(false);
        seek(t);
      }}
      onOrder={orderLayer}
      onDuplicate={duplicateLayer}
      onDelete={deleteLayer}
      time={time}
      total={total}
    />
  ) : (
    needFrames
  );

  const transitionPanel = frames.length > 1 ? (
    <TransitionPanel count={frames.length} selectedCount={selected.size} scope={trScope} onScope={setTrScope} current={trCurrent} onApply={applyTransition} loopBack={loopBack} onLoopBack={setLoopBackOpt} loopsOnce={loopsOnce} />
  ) : (
    <p className="text-sm text-gray-500 dark:text-gray-400">Add at least two frames.</p>
  );

  const fps = frames.length ? Math.round(1000 / (frames.reduce((a, f) => a + f.duration, 0) / frames.length)) : 10;
  const timingPanel = (
    <>
      <PanelSection title="Frame rate" hint="Sets how long every frame shows. You can still change single frames on the right.">
        <div className="-mt-2">
          <RangeField id="t-fps" label="Frames per second" value={Math.min(50, Math.max(1, fps))} min={1} max={50} onChange={(v) => setDuration(Math.round(1000 / v), true)} hint="All frames get the same time. 10–15 looks smooth for most GIFs." />
        </div>
      </PanelSection>
      <PanelSection title="Playback">
        <div className="-mt-2">
          <RangeField id="t-speed" label="Speed" value={project.playback.speed} min={10} max={400} step={5} unit="%" onChange={(v) => setP({ playback: { ...project.playback, speed: v } })} hint="Plays faster or slower without changing each frame’s time." />
          <Choice<Direction>
            label="Direction"
            value={project.playback.direction}
            onChange={(v) => setP({ playback: { ...project.playback, direction: v } })}
            options={[
              { value: 'forward', label: 'Forward' },
              { value: 'reverse', label: 'Reverse' },
              { value: 'pingpong', label: 'Ping-pong', title: 'Forward, then back' },
            ]}
          />
          <div className="py-3">
            <label htmlFor="t-ease" className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
              Timing curve
            </label>
            <SelectField
              id="t-ease"
              value={project.playback.easing}
              onChange={(v) => setP({ playback: { ...project.playback, easing: v as Easing } })}
              options={[
                { value: 'linear', label: 'Even' },
                { value: 'ease-in', label: 'Speed up' },
                { value: 'ease-out', label: 'Slow down' },
                { value: 'ease-in-out', label: 'Speed up, then slow down' },
              ]}
            />
          </div>
          <RangeField id="t-smooth" label="Smoothness" value={project.smooth} min={8} max={30} unit="fps" onChange={(v) => setP({ smooth: v })} hint="Frames per second made for transitions and moving layers. Higher looks smoother but makes a bigger file." />
        </div>
      </PanelSection>
      <PanelSection title="Loop">
        <Choice<string>
          value={project.loop === 0 ? 'forever' : project.loop === 1 ? 'once' : 'custom'}
          onChange={(v) => setP({ loop: v === 'forever' ? 0 : v === 'once' ? 1 : 3 })}
          options={[
            { value: 'forever', label: 'Forever' },
            { value: 'once', label: 'Once' },
            { value: 'custom', label: 'Times' },
          ]}
        />
        {project.loop > 1 && <RangeField id="t-loop" label="Plays" value={project.loop} min={2} max={50} onChange={(v) => setP({ loop: v })} />}
      </PanelSection>
    </>
  );

  const setSize = (w: number, h: number) => setP({ width: Math.max(8, Math.min(4096, Math.round(w))), height: Math.max(8, Math.min(4096, Math.round(h))) });
  const first = frames[0] && assets.get(frames[0].asset);
  const bgMode = project.backdrop === 'gradient' ? 'gradient' : project.backdrop === 'image' ? 'image' : project.background === 'transparent' ? 'none' : 'colour';
  const setBg = (m: string) => {
    if (m === 'none') setP({ background: 'transparent', backdrop: 'solid' });
    else if (m === 'colour') setP({ background: project.background === 'transparent' ? '#ffffff' : project.background, backdrop: 'solid' });
    else if (m === 'gradient') setP({ background: project.background === 'transparent' ? '#e9e3ff' : project.background, backdrop: 'gradient' });
    else if (project.backAsset) setP({ backdrop: 'image' });
    else backFile.current?.click();
  };
  const canvasPanel = (
    <>
      <PanelSection title="Size">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <label className="block">
            <span className="block mb-1.5 text-sm text-gray-600 dark:text-gray-400">Width</span>
            <input
              type="number"
              min={8}
              max={4096}
              value={W}
              onChange={(e) => {
                const w = Number(e.target.value) || 8;
                setSize(w, lock ? (w * H) / W : H);
              }}
              className={cn(fieldClass, 'h-11')}
            />
          </label>
          <button type="button" onClick={() => setLock((l) => !l)} aria-pressed={lock} title={lock ? 'Keep the shape: on' : 'Keep the shape: off'} className={cn('mb-1 h-9 rounded-lg px-2 text-[13px] font-medium', lock ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'text-gray-500')}>
            {lock ? 'Linked' : 'Free'}
          </button>
          <label className="block">
            <span className="block mb-1.5 text-sm text-gray-600 dark:text-gray-400">Height</span>
            <input
              type="number"
              min={8}
              max={4096}
              value={H}
              onChange={(e) => {
                const h = Number(e.target.value) || 8;
                setSize(lock ? (h * W) / H : W, h);
              }}
              className={cn(fieldClass, 'h-11')}
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            ...(first && first.width > 1 ? [{ l: 'First frame', w: first.width, h: first.height }] : []),
            { l: 'Square 480', w: 480, h: 480 },
            { l: '16:9 640', w: 640, h: 360 },
            { l: '9:16 360', w: 360, h: 640 },
            { l: '4:3 480', w: 480, h: 360 },
          ].map((p) => (
            <button key={p.l} type="button" onClick={() => setSize(p.w, p.h)} className="h-8 rounded-full border border-gray-200 dark:border-white/15 px-3 text-[13px] font-medium text-gray-700 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white">
              {p.l}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Pictures of other shapes">
        <Choice
          value={project.fit}
          onChange={(v) => setP({ fit: v })}
          options={[
            { value: 'contain', label: 'Fit', title: 'Whole picture, with space around' },
            { value: 'cover', label: 'Fill', title: 'Fills the frame, edges cropped' },
            { value: 'stretch', label: 'Stretch', title: 'Fills the frame, picture stretched' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Background" hint={bgMode === 'none' ? 'GIF transparency is on or off per pixel: soft edges become hard. Pick a background for smooth edges.' : undefined}>
        <Choice
          value={bgMode}
          onChange={setBg}
          options={[
            { value: 'none', label: 'None' },
            { value: 'colour', label: 'Colour' },
            { value: 'gradient', label: 'Gradient' },
            { value: 'image', label: 'Picture' },
          ]}
        />
        {(bgMode === 'colour' || bgMode === 'gradient') && (
          <div className="pt-1 space-y-2">
            <ColourField id="c-bg" label={bgMode === 'gradient' ? 'From' : 'Colour'} value={project.background} onChange={(v) => setP({ background: v })} />
            {bgMode === 'gradient' && (
              <>
                <ColourField id="c-bg2" label="To" value={project.background2} onChange={(v) => setP({ background2: v })} />
                <RangeField id="c-angle" label="Direction" value={project.angle} min={0} max={360} step={5} unit="°" onChange={(v) => setP({ angle: v })} />
              </>
            )}
          </div>
        )}
        {bgMode === 'image' && (
          <button type="button" className={cn(toolbarSecondary, 'mt-1 w-full')} onClick={() => backFile.current?.click()}>
            <ImagePlus className="w-4 h-4" /> Change picture
          </button>
        )}
        {input(backFile, 'image/*', false, (f) => {
          if (!f[0]) return;
          void imageFromFile(f[0])
            .then((a) => {
              addAsset(a);
              setP({ backdrop: 'image', backAsset: a.id });
            })
            .catch((e: Error) => setNotice({ text: e.message, bad: true }));
        })}
      </PanelSection>
      <PanelSection title="Preview">
        <Toggle label="Onion skin" checked={onion} onChange={setOnion} hint="Shows the previous frame faintly while paused, to line up drawings and motion." />
      </PanelSection>
    </>
  );

  const pickQuality = (q: ExportSettings['quality']) => setEx((x) => ({ ...x, quality: q, ...(q !== 'custom' ? QUALITY[q] : {}) }));
  const exportPanel = (
    <>
      <PanelSection title="Format">
        <Choice
          value={ex.format}
          onChange={(v) => setX({ format: v }, false)}
          options={[
            { value: 'gif', label: 'GIF' },
            { value: 'zip', label: 'PNG frames (ZIP)' },
          ]}
        />
        {ex.format === 'zip' && <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">Every frame as a full-quality PNG, plus a timing.json with each frame’s duration.</p>}
      </PanelSection>
      {ex.format === 'gif' && (
        <PanelSection title="Quality">
          <Choice
            value={ex.quality}
            onChange={pickQuality}
            options={[
              { value: 'high', label: 'High' },
              { value: 'balanced', label: 'Balanced' },
              { value: 'small', label: 'Small' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
          <div className="mt-1">
            <RangeField id="x-colors" label="Colours" value={ex.colors} min={2} max={256} onChange={(v) => setX({ colors: v })} hint="GIFs hold at most 256 colours. Fewer colours make smaller files." />
            <div className="py-3">
              <label htmlFor="x-dither" className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
                Dithering
              </label>
              <SelectField
                id="x-dither"
                value={ex.dither}
                onChange={(v) => setX({ dither: v as Dither })}
                options={[
                  { value: 'none', label: 'None (flat areas)' },
                  { value: 'floyd', label: 'Floyd–Steinberg (smooth)' },
                  { value: 'atkinson', label: 'Atkinson (crisp, Mac style)' },
                  { value: 'sierra', label: 'Sierra Lite (light)' },
                  { value: 'bayer4', label: 'Ordered 4×4 (pattern, small files)' },
                  { value: 'bayer8', label: 'Ordered 8×8 (fine pattern)' },
                ]}
              />
            </div>
            {ex.dither !== 'none' && <RangeField id="x-ds" label="Dither strength" value={Math.round(ex.ditherStrength * 100)} min={10} max={100} unit="%" onChange={(v) => setX({ ditherStrength: v / 100 })} />}
            <Choice
              label="Palette"
              value={ex.palette}
              onChange={(v) => setX({ palette: v })}
              options={[
                { value: 'global', label: 'Shared', title: 'One palette for all frames: smaller, steadier colours' },
                { value: 'local', label: 'Per frame', title: 'Each frame gets its own best colours: better for videos' },
              ]}
            />
          </div>
        </PanelSection>
      )}
      <PanelSection title="Size and frames">
        <div className="-mt-2">
          <RangeField id="x-scale" label={`Output size · ${out.w}×${out.h}`} value={ex.scale} min={10} max={100} unit="%" onChange={(v) => setX({ scale: v })} />
          <RangeField id="x-skip" label="Keep every" value={ex.skip} min={1} max={6} onChange={(v) => setX({ skip: v })} hint="1 keeps every frame; 2 keeps every second frame, and so on. The total time stays the same." />
          <Toggle label="Fold repeated frames" checked={ex.dedupe} onChange={(v) => setX({ dedupe: v }, false)} hint="Frames that look the same as the one before are joined, keeping their time." />
          {ex.format === 'gif' && <Toggle label="Store only changes" checked={ex.optimize} onChange={(v) => setX({ optimize: v }, false)} hint="Each frame saves only the area that changed. Much smaller for most GIFs." />}
        </div>
      </PanelSection>
      <PanelSection title="File name">
        <input value={ex.name} onChange={(e) => setX({ name: e.target.value.replace(/[\\/:*?"<>|]/g, '') }, false)} aria-label="File name" className={cn(fieldClass, 'h-11')} />
      </PanelSection>
      <div className="pt-2">
        {busy ? (
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <span className={cn(toolbarSecondary, 'pointer-events-none justify-start')}>
              <Loader2 className="w-4 h-4 animate-spin" /> {busy.label} {Math.round(busy.p * 100)}%
            </span>
            <button type="button" className={toolbarSecondary} onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" className={cn(toolbarPrimary, 'w-full')} onClick={() => void create(false)} disabled={!frames.length}>
            Create {ex.format === 'gif' ? 'GIF' : 'ZIP'}
          </button>
        )}
      </div>
    </>
  );

  const templatesPanel = <TemplatesPanel hasFrames={frames.length > 0} onStart={(s) => void startScene(s)} onOverlay={addOverlay} onSlideshow={slideshow} onBoomerang={boomerang} presets={presets} onSavePreset={savePreset} onApplyPreset={applyPreset} onDeletePreset={deletePreset} />;

  /* right panel: selection and project facts */
  const fact = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-gray-500 dark:text-gray-400">{k}</span>
      <span className="font-medium text-ft-ink dark:text-white tabular-nums text-right">{v}</span>
    </div>
  );
  const side = frames.length ? (
    <div>
      {sel.length ? (
        <section>
          <h2 className="text-lg font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{sel.length === 1 ? `Frame ${frames.indexOf(sel[0]) + 1}` : `${sel.length} frames`}</h2>
          <RangeField id="s-dur" label="Shows for" value={sel[0].duration} min={20} max={10000} step={10} unit="ms" onChange={(v) => setDuration(v)} hint="How long this frame stays on screen. Use a long time to hold a frame." />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" className={toolbarSecondary} onClick={duplicate}>
              <Copy className="w-4 h-4" /> Duplicate
            </button>
            <button type="button" className={toolbarSecondary} onClick={remove}>
              <Trash2 className="w-4 h-4" /> Delete
            </button>
            <button type="button" className={toolbarSecondary} onClick={() => nudge(-1)} title="Move earlier">
              <MoveLeft className="w-4 h-4" /> Earlier
            </button>
            <button type="button" className={toolbarSecondary} onClick={() => nudge(1)} title="Move later">
              <MoveRight className="w-4 h-4" /> Later
            </button>
            <button
              type="button"
              className={cn(toolbarSecondary, 'col-span-2')}
              onClick={() => {
                setTrScope('selected');
                setTab('transitions');
              }}
            >
              <ArrowRightLeft className="w-4 h-4" /> {sel.every((f) => f.transition) ? 'Change transition' : 'Add a transition'}
            </button>
            <button type="button" className={cn(toolbarSecondary, 'col-span-2')} onClick={() => void extract()}>
              <ArrowDownToLine className="w-4 h-4" /> Save {sel.length === 1 ? 'frame as PNG' : 'frames as PNGs'}
            </button>
          </div>
        </section>
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400">Click a frame in the timeline to change it. Shift or Ctrl picks several.</p>
      )}
      <section className="mt-5 pt-4 border-t border-gray-100 dark:border-white/10">
        <h3 className={cn(rowTitle, 'text-[15px] mb-1')}>Animation</h3>
        {fact('Canvas', `${W}×${H}`)}
        {fact('Frames', frames.length)}
        {layers.length > 0 && fact('Layers', layers.length)}
        {fact('Pictures to save', steps.length)}
        {fact('Plays for', ms(total))}
        {fact('Loop', project.loop === 0 ? 'Forever' : project.loop === 1 ? 'Once' : `${project.loop} times`)}
        {fact('Memory used', bytes(memory))}
        {!!sourceBytes && fact('Your files', bytes(sourceBytes))}
      </section>
      {result && (
        <section className="mt-4 pt-4 border-t border-gray-100 dark:border-white/10">
          <h3 className={cn(rowTitle, 'text-[15px] mb-1 flex items-center gap-2')}>
            Last result {stale && <span className="rounded-full bg-ft-yellow px-2 py-0.5 text-[11px] font-semibold text-ft-ink">Settings changed</span>}
          </h3>
          {fact('File', result.file)}
          {fact('Size', bytes(result.bytes))}
          {!!sourceBytes && fact('vs your files', `${Math.round((result.bytes / sourceBytes) * 100)}%`)}
          {result.stats && fact('Frames saved', `${result.stats.framesOut}${result.stats.merged + result.removed ? ` (${result.stats.merged + result.removed} joined)` : ''}`)}
          {result.stats && fact('Colours', result.stats.colours)}
          {result.stats && fact('Plays for', ms(result.stats.durationMs))}
          {fact('Made in', ms(result.ms))}
          <button type="button" className={cn(toolbarSecondary, 'mt-3 w-full')} onClick={() => save(result.blob, result.file)}>
            <Download className="w-4 h-4" /> Download this file
          </button>
        </section>
      )}
    </div>
  ) : undefined;

  /* stage */
  const [over, setOver] = useState(false);
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      setOver(false);
      void addFiles([...e.dataTransfer.files]);
    },
  };
  const stage = frames.length ? (
    <div className="absolute inset-0 flex flex-col" {...drop}>
      <Player
        look={project}
        frames={frames}
        assets={assets}
        steps={steps}
        total={total}
        time={time}
        onSeek={seek}
        onPrev={() => goFrame(cur - 1)}
        onNext={() => goFrame(cur + 1)}
        playing={playing}
        onPlaying={setPlaying}
        onion={onion}
        result={result && result.blob.type === 'image/gif' ? result.url : null}
        view={view}
        onView={setView}
        resultStale={stale}
        layers={layers}
        selectedLayer={layerSel}
        onSelectLayer={pickLayer}
        onLayerChange={transformLayer}
        fontTick={fontTick}
      />
      <Timeline
        frames={frames}
        thumbs={thumbs}
        selected={selected}
        current={cur}
        onSelect={setSelected}
        onCurrent={(i) => {
          setPlaying(false);
          setView('edit');
          goFrame(i);
        }}
        onMove={moveTo}
        onDuplicate={duplicate}
        onDelete={remove}
        onReverse={reverse}
        onAdd={() => files.current?.click()}
        onTransition={openTransition}
      />
      {over && <div className="pointer-events-none absolute inset-2 rounded-2xl border-2 border-dashed border-ft-purple bg-ft-lilac/60 grid place-items-center text-lg font-semibold text-ft-purple">Drop to add frames</div>}
    </div>
  ) : (
    <div {...drop} className={cn('absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center rounded-[6px] border-2 border-dashed transition-colors', over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 bg-white dark:border-white/20 dark:bg-white/5')}>
      <span className="w-14 h-14 rounded-[16px] bg-ft-lilac text-ft-purple grid place-items-center">
        <ImagePlus className="w-7 h-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">Drop images, a GIF or a video</span>
      <span className="max-w-xs text-sm text-gray-500 dark:text-gray-400">Or choose files, start from text or a template. Everything stays on your device.</span>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <button type="button" className={toolbarPrimary} onClick={() => files.current?.click()}>
          <Upload className="w-4 h-4" /> Choose files
        </button>
        <button
          type="button"
          className={toolbarSecondary}
          onClick={() => {
            setMode({ kind: 'text' });
            setTab('add');
          }}
        >
          <Type className="w-4 h-4" /> Text to GIF
        </button>
        <button type="button" className={toolbarSecondary} onClick={() => setTab('templates')}>
          <LayoutTemplate className="w-4 h-4" /> Templates
        </button>
      </div>
      <button type="button" onClick={() => void sample()} className="text-sm font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white">
        or try a sample
      </button>
      {notice?.bad && <p className="text-sm text-red-600">{notice.text}</p>}
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="GIF Maker — Images, Video, Text and GIFs to Animated GIF Online"
        description="Make GIFs from images, video clips, text, sprite sheets or other GIFs. Add text, stickers and shapes that move, 30 transitions, templates, timing and loops, and see the real file size. Free and private: nothing is uploaded."
      />
      <Editor
        hints="info"
        fill={!!frames.length}
        tab={tab}
        onTab={setTab}
        tabs={[
          { id: 'add', label: 'Add', icon: Plus, content: addPanel },
          { id: 'layers', label: 'Layers', icon: LayersIcon, content: layerPanel },
          { id: 'transitions', label: 'Transitions', icon: ArrowRightLeft, content: frames.length ? transitionPanel : needFrames },
          { id: 'timing', label: 'Timing', icon: Timer, content: frames.length ? timingPanel : needFrames },
          { id: 'canvas', label: 'Canvas', icon: Frame, content: canvasPanel },
          { id: 'export', label: 'Export', icon: Download, content: frames.length ? exportPanel : needFrames },
          { id: 'templates', label: 'Templates', icon: LayoutTemplate, content: templatesPanel },
        ]}
        side={side}
        sideLabel="Selected frames"
        aspect={4 / 3}
        toolbar={
          <>
            <button type="button" onClick={undo} disabled={!past.length} className={toolbarSecondary} aria-label="Undo" title="Undo (Ctrl+Z)">
              <Undo2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={redo} disabled={!future.length} className={toolbarSecondary} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
              <Redo2 className="w-4 h-4" />
            </button>
            {!!frames.length && (
              <button type="button" onClick={clearAll} className={toolbarSecondary} aria-label="Start over" title="Remove all frames and layers">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            {notice && frames.length > 0 && (
              <span role="status" className={cn('hidden md:inline text-[13px] truncate max-w-[22rem]', notice.bad ? 'text-red-600' : 'text-gray-500 dark:text-gray-400')}>
                {notice.text}
              </span>
            )}
          </>
        }
        actions={
          busy ? (
            <span className={cn(toolbarPrimary, 'pointer-events-none')}>
              <Loader2 className="w-4 h-4 animate-spin" /> {Math.round(busy.p * 100)}%
            </span>
          ) : (
            <button type="button" onClick={() => void create(true)} disabled={!frames.length} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download {ex.format === 'gif' ? 'GIF' : 'ZIP'}
            </button>
          )
        }
        canvas={stage}
        canvasClassName={frames.length ? '' : 'ring-0'}
        footer={
          frames.length ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <span>
                {W}×{H} · {frames.length} frame{frames.length === 1 ? '' : 's'} · {ms(total)}
              </span>
              <span>
                Saves at {out.w}×{out.h}
              </span>
              {result && (
                <span>
                  Last file {bytes(result.bytes)}
                  {stale ? ' (older settings)' : ''}
                </span>
              )}
              <span>Nothing is uploaded</span>
            </span>
          ) : (
            'Your files stay on your device. Nothing is uploaded.'
          )
        }
      />
    </div>
  );
}
