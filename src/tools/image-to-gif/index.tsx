'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Clapperboard, Copy, Download, Film, Frame, Grid3x3, ImagePlus, Images, Loader2, MoveLeft, MoveRight, Plus, Redo2, Sparkles, Timer, Trash2, Undo2, Upload } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import type { EncodeStats } from './core/gif';
import { DEFAULT_PLAYBACK, sequence, totalMs, type Direction, type Easing } from './core/timeline';
import type { Dither } from './core/types';
import { DEFAULT_EXPORT, QUALITY, buildFrames, outputSize, zipFrames, type ExportSettings, type Project } from './media/export';
import { LIMITS, drawFrame, importFile, imageFromFile, loadVideo, newId, sampleAnimation, sniff, type Asset, type Imported } from './media/import';
import { Cancelled, encodeGifAsync } from './worker/client';
import { Player } from './ui/Player';
import { SpriteImport, VideoImport } from './ui/importers';
import { Timeline, type TimelineFrame } from './ui/Timeline';

/*
 * GIF Maker & Animation Studio (phase 1).
 *   left:   Add (images, GIF / animated images, video, sprite sheet, sample) · Timing · Canvas · Export
 *   middle: the player and the frame timeline
 *   right:  the selected frames, and facts about the project
 * Frames point at image "assets" by id, so reordering, duplicating and undo never copy pixels.
 * Encoding runs in a Web Worker with this tool's own GIF encoder. Nothing is uploaded.
 */

type Snapshot = { frames: TimelineFrame[]; project: Project };
type Result = { url: string; blob: Blob; bytes: number; stats: EncodeStats | null; key: string; file: string; ms: number; removed: number };
type Mode = { kind: 'menu' } | { kind: 'video'; video: HTMLVideoElement; url: string; name: string } | { kind: 'sprite'; sheet: ImageBitmap; name: string };

const PROJECT: Project = { width: 480, height: 360, fit: 'contain', background: 'transparent', playback: DEFAULT_PLAYBACK, loop: 0 };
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

export default function ImageToGif() {
  const [assets, setAssets] = useState<Map<string, Asset>>(new Map());
  const [frames, setFrames] = useState<TimelineFrame[]>([]);
  const [project, setProject] = useState<Project>(PROJECT);
  const [lock, setLock] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState(0);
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
  const [tab, setTab] = useState(0); // bump to reopen the Add panel

  const files = useRef<HTMLInputElement>(null);
  const animFile = useRef<HTMLInputElement>(null);
  const videoFile = useRef<HTMLInputElement>(null);
  const sheetFile = useRef<HTMLInputElement>(null);
  const committed = useRef<Snapshot | null>(null);
  const skipCommit = useRef(false);
  const abort = useRef<AbortController | null>(null);

  const sel = frames.filter((f) => selected.has(f.id));
  const total = totalMs(sequence(frames.map((f) => f.duration), project.playback));
  const memory = useMemo(() => [...assets.values()].reduce((a, x) => a + x.width * x.height * 4, 0), [assets]);
  const outKey = useMemo(() => JSON.stringify({ frames, project, ex }), [frames, project, ex]);
  const stale = !!result && result.key !== outKey;
  const out = outputSize(project, ex);
  const setP = (p: Partial<Project>) => setProject((x) => ({ ...x, ...p }));
  const setX = (p: Partial<ExportSettings>, custom = true) => setEx((x) => ({ ...x, ...p, ...(custom ? { quality: 'custom' as const } : {}) }));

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
      setTab((t) => t + 1);
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  };
  const openSheet = async (f: File) => {
    try {
      const a = await imageFromFile(f);
      setSourceBytes((b) => b + f.size);
      setMode({ kind: 'sprite', sheet: a.bitmap, name: f.name });
      setTab((t) => t + 1);
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
    }
  };
  const leaveMode = () => {
    if (mode.kind === 'video') URL.revokeObjectURL(mode.url);
    setMode({ kind: 'menu' });
  };
  const sample = async () => insert(await sampleAnimation());

  /* ---------- thumbnails (after the canvas size, fit or background change, too) ---------- */
  const thumbKey = `${project.width}x${project.height}-${project.fit}-${project.background}`;
  const thumbFor = useRef('');
  useEffect(() => {
    const t = setTimeout(() => {
      if (thumbFor.current !== thumbKey) {
        thumbFor.current = thumbKey;
        setThumbs({});
      }
      const k = THUMB / Math.max(project.width, project.height);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(project.width * k));
      c.height = Math.max(1, Math.round(project.height * k));
      const ctx = c.getContext('2d')!;
      setThumbs((have) => {
        const add: Record<string, string> = {};
        let n = 0;
        for (const f of frames) {
          if (have[f.asset] || add[f.asset]) continue;
          const a = assets.get(f.asset);
          if (!a) continue;
          drawFrame(ctx, a, c.width, c.height, project.fit, project.background);
          add[f.asset] = c.toDataURL('image/webp', 0.8);
          if (++n > 400) break;
        }
        return n ? { ...have, ...add } : have;
      });
    }, 60);
    return () => clearTimeout(t);
  }, [frames, assets, thumbKey, project.width, project.height, project.fit, project.background]);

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
      const out: TimelineFrame[] = [];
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
    if (!window.confirm('Remove all frames? You can undo this.')) return;
    setFrames([]);
    setSelected(new Set());
    setCurrent(0);
    setPlaying(false);
  };
  const extract = async () => {
    const c = new OffscreenCanvas(project.width, project.height);
    const ctx = c.getContext('2d')!;
    const list = sel.length ? sel : [frames[current]];
    if (list.length === 1) {
      drawFrame(ctx, assets.get(list[0].asset)!, project.width, project.height, project.fit, project.background);
      return save(await c.convertToBlob({ type: 'image/png' }), `${ex.name}-frame-${frames.indexOf(list[0]) + 1}.png`);
    }
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const f of list) {
      drawFrame(ctx, assets.get(f.asset)!, project.width, project.height, project.fit, project.background);
      zip.file(`${ex.name}-frame-${String(frames.indexOf(f) + 1).padStart(3, '0')}.png`, await c.convertToBlob({ type: 'image/png' }));
    }
    save(await zip.generateAsync({ type: 'blob' }), `${ex.name}-frames.zip`);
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
      setResult({ url, blob, bytes: blob.size, stats, key: outKey, file, ms: performance.now() - t0, removed: built.removed });
      if (ex.format === 'gif') setView('result');
      if (download) save(blob, file);
    } catch (e) {
      if (!(e instanceof Cancelled) && (e as Error).name !== 'AbortError') setNotice({ text: (e as Error).message || 'Something went wrong.', bad: true });
    } finally {
      setBusy(null);
    }
  };
  // free the previous file when a new one replaces it (and on leaving the page)
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );

  /* ---------- keys ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        redo();
      } else if (!frames.length) return;
      else if (mod && k === 'd') {
        e.preventDefault();
        duplicate();
      } else if (mod && k === 'a') {
        e.preventDefault();
        setSelected(new Set(frames.map((f) => f.id)));
      } else if (mod) return;
      else if (e.key === ' ') {
        e.preventDefault();
        setView('edit');
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') setCurrent((c) => Math.max(0, c - 1));
      else if (e.key === 'ArrowRight') setCurrent((c) => Math.min(frames.length - 1, c + 1));
      else if (e.key === 'Home') setCurrent(0);
      else if (e.key === 'End') setCurrent(frames.length - 1);
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove();
      } else if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [frames, undo, redo, duplicate, remove]);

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

  const addPanel =
    mode.kind === 'video' ? (
      <VideoImport video={mode.video} name={mode.name} onBack={leaveMode} onDone={(r) => { insert(r); URL.revokeObjectURL(mode.url); }} />
    ) : mode.kind === 'sprite' ? (
      <SpriteImport sheet={mode.sheet} name={mode.name} onBack={leaveMode} onDone={(r) => insert(r)} />
    ) : (
      <>
        <PanelSection hint={frames.length && selected.size ? 'New frames go after the selected frame.' : undefined}>
          <div className="grid gap-2">
            {tile(<Images className="w-5 h-5" />, 'Images', 'Pick several photos or drawings; each becomes a frame.', () => files.current?.click())}
            {tile(<Film className="w-5 h-5" />, 'GIF or animated image', 'Edit an existing GIF, animated WebP or APNG.', () => animFile.current?.click())}
            {tile(<Clapperboard className="w-5 h-5" />, 'Video', 'Choose a clip and turn it into frames.', () => videoFile.current?.click())}
            {tile(<Grid3x3 className="w-5 h-5" />, 'Sprite sheet', 'Cut a grid of frames from one image.', () => sheetFile.current?.click())}
            {tile(<Sparkles className="w-5 h-5" />, 'Sample', 'A bouncing ball to try things with.', () => void sample())}
          </div>
          {input(files, 'image/*', true, (f) => void addFiles(f))}
          {input(animFile, 'image/gif,image/webp,image/png,.apng', true, (f) => void addFiles(f))}
          {input(videoFile, 'video/*', false, (f) => f[0] && void openVideo(f[0]))}
          {input(sheetFile, 'image/*', false, (f) => f[0] && void openSheet(f[0]))}
          <p className="mt-3 text-[13px] text-gray-500 dark:text-gray-400">You can also drop files on the stage, or paste with Ctrl+V.</p>
        </PanelSection>
      </>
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
  const canvasPanel = (
    <>
      <PanelSection title="Size">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <label className="block">
            <span className="block mb-1.5 text-sm text-gray-600 dark:text-gray-400">Width</span>
            <input type="number" min={8} max={4096} value={project.width} onChange={(e) => { const w = Number(e.target.value) || 8; setSize(w, lock ? (w * project.height) / project.width : project.height); }} className={cn(fieldClass, 'h-11')} />
          </label>
          <button type="button" onClick={() => setLock((l) => !l)} aria-pressed={lock} title={lock ? 'Keep the shape: on' : 'Keep the shape: off'} className={cn('mb-1 h-9 rounded-lg px-2 text-[13px] font-medium', lock ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'text-gray-500')}>
            {lock ? 'Linked' : 'Free'}
          </button>
          <label className="block">
            <span className="block mb-1.5 text-sm text-gray-600 dark:text-gray-400">Height</span>
            <input type="number" min={8} max={4096} value={project.height} onChange={(e) => { const h = Number(e.target.value) || 8; setSize(lock ? (h * project.width) / project.height : project.width, h); }} className={cn(fieldClass, 'h-11')} />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            ...(first ? [{ l: 'First frame', w: first.width, h: first.height }] : []),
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
      <PanelSection title="Background">
        <Toggle label="Transparent" checked={project.background === 'transparent'} onChange={(t) => setP({ background: t ? 'transparent' : '#ffffff' })} hint="GIF transparency is on or off per pixel: soft edges become hard. Pick a colour for smooth edges." />
        {project.background !== 'transparent' && (
          <div className="pt-1">
            <ColourField id="c-bg" label="Colour" value={project.background} onChange={(v) => setP({ background: v })} />
          </div>
        )}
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
          <RangeField id="s-dur" label="Shows for" value={sel[0].duration} min={20} max={5000} step={10} unit="ms" onChange={(v) => setDuration(v)} hint="How long this frame stays on screen. Use a long time to hold a frame." />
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
        {fact('Canvas', `${project.width}×${project.height}`)}
        {fact('Frames', frames.length)}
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
        width={project.width}
        height={project.height}
        frames={frames}
        assets={assets}
        fit={project.fit}
        background={project.background}
        playback={project.playback}
        loop={project.loop}
        current={Math.min(current, frames.length - 1)}
        onCurrent={setCurrent}
        playing={playing}
        onPlaying={setPlaying}
        onion={onion}
        result={result && result.blob.type === 'image/gif' ? result.url : null}
        view={view}
        onView={setView}
        resultStale={stale}
      />
      <Timeline
        frames={frames}
        thumbs={thumbs}
        selected={selected}
        current={Math.min(current, frames.length - 1)}
        onSelect={setSelected}
        onCurrent={(i) => {
          setPlaying(false);
          setView('edit');
          setCurrent(i);
        }}
        onMove={moveTo}
        onDuplicate={duplicate}
        onDelete={remove}
        onReverse={reverse}
        onAdd={() => files.current?.click()}
      />
      {over && <div className="pointer-events-none absolute inset-2 rounded-2xl border-2 border-dashed border-ft-purple bg-ft-lilac/60 grid place-items-center text-lg font-semibold text-ft-purple">Drop to add frames</div>}
    </div>
  ) : (
    <div {...drop} className={cn('absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center rounded-[6px] border-2 border-dashed transition-colors', over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 bg-white dark:border-white/20 dark:bg-white/5')}>
      <span className="w-14 h-14 rounded-[16px] bg-ft-lilac text-ft-purple grid place-items-center">
        <ImagePlus className="w-7 h-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">Drop images, a GIF or a video</span>
      <span className="max-w-xs text-sm text-gray-500 dark:text-gray-400">Or choose files. You can also paste with Ctrl+V. Everything stays on your device.</span>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <button type="button" className={toolbarPrimary} onClick={() => files.current?.click()}>
          <Upload className="w-4 h-4" /> Choose files
        </button>
        <button type="button" className={toolbarSecondary} onClick={() => void sample()}>
          <Sparkles className="w-4 h-4" /> Try a sample
        </button>
      </div>
      {notice?.bad && <p className="text-sm text-red-600">{notice.text}</p>}
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="GIF Maker — Images, Video and GIFs to Animated GIF Online"
        description="Make GIFs from images, video clips, sprite sheets or other GIFs. Reorder frames on a timeline, set timing, loop and ping-pong, choose colours and dithering, and see the real file size. Free and private: nothing is uploaded."
      />
      <Editor
        key={tab}
        hints="info"
        fill={!!frames.length}
        defaultTab="add"
        tabs={[
          { id: 'add', label: 'Add', icon: Plus, content: addPanel },
          { id: 'timing', label: 'Timing', icon: Timer, content: frames.length ? timingPanel : <p className="text-sm text-gray-500">Add frames first.</p> },
          { id: 'canvas', label: 'Canvas', icon: Frame, content: canvasPanel },
          { id: 'export', label: 'Export', icon: Download, content: frames.length ? exportPanel : <p className="text-sm text-gray-500">Add frames first.</p> },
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
              <button type="button" onClick={clearAll} className={toolbarSecondary} aria-label="Remove all frames" title="Remove all frames">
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
                {project.width}×{project.height} · {frames.length} frames · {ms(total)}
              </span>
              <span>Saves at {out.w}×{out.h}</span>
              {result && <span>Last file {bytes(result.bytes)}{stale ? ' (older settings)' : ''}</span>}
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
