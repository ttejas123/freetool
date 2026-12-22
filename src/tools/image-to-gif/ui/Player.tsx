'use client';

/*
 * Preview: plays the render plan (frames, transition in-betweens, moving layers) with the exact
 * timing used for export, onion skin, backdrops, zoom and pan, full screen, a time scrubber, and
 * a "Result" view of the GIF that was actually generated. While paused, layers can be picked,
 * dragged, resized and turned on the canvas.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize, Minimize, Minus, Pause, Play, Plus, RotateCcw, RotateCw, SkipBack, SkipForward } from 'lucide-react';
import { cn } from '@/lib/utils';
import { evaluate, transformAt, type Key, type Layer } from '../core/layers';
import { stepAt, type PlanStep } from '../core/plan';
import { Compositor, measureLayer } from '../media/compose';
import type { Project, StudioFrame } from '../media/export';
import type { Asset } from '../media/import';

export type Backdrop = 'checker' | 'light' | 'dark';
const PREVIEW_MAX = 960;
const btn = 'w-9 h-9 grid place-items-center rounded-lg text-gray-700 dark:text-gray-200 hover:bg-ft-mist dark:hover:bg-white/10 disabled:opacity-40';
const secs = (ms: number) => `${(ms / 1000).toFixed(2)}`;

type Drag = { mode: 'move' | 'scale' | 'rotate'; id: string; sx: number; sy: number; x0: number; y0: number; s0: number; r0: number; cx: number; cy: number; d0: number; a0: number };

export const Player = ({
  look,
  frames,
  assets,
  steps,
  total,
  time,
  onSeek,
  onPrev,
  onNext,
  playing,
  onPlaying,
  onion,
  result,
  view,
  onView,
  resultStale,
  layers,
  selectedLayer,
  onSelectLayer,
  onLayerChange,
  fontTick,
}: {
  look: Project;
  frames: StudioFrame[];
  assets: Map<string, Asset>;
  steps: PlanStep[];
  total: number;
  time: number;
  onSeek: (ms: number) => void;
  onPrev: () => void;
  onNext: () => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  onion: boolean;
  /** Object URL of the generated GIF, if any. */
  result: string | null;
  view: 'edit' | 'result';
  onView: (v: 'edit' | 'result') => void;
  resultStale: boolean;
  layers: Layer[];
  selectedLayer: string | null;
  onSelectLayer: (id: string | null) => void;
  onLayerChange: (id: string, patch: Partial<Omit<Key, 't'>>) => void;
  /** Changes when web fonts finish loading, to redraw text. */
  fontTick: number;
}) => {
  const { width: W, height: H, loop } = look;
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number | null>(null); // null = fit
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [backdrop, setBackdrop] = useState<Backdrop>('checker');
  const [full, setFull] = useState(false);
  const [guides, setGuides] = useState({ v: false, h: false });
  const panning = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const live = useRef({ time, onSeek, onPlaying });
  useEffect(() => {
    live.current = { time, onSeek, onPlaying };
  });

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === wrap.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  // preview resolution
  const k = Math.min(1, PREVIEW_MAX / Math.max(W, H));
  const pw = Math.max(1, Math.round(W * k));
  const ph = Math.max(1, Math.round(H * k));
  const lookKey = `${W}x${H}|${look.fit}|${look.background}|${look.backdrop}|${look.background2}|${look.angle}|${look.backAsset}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const comp = useMemo(() => new Compositor(assets, look, pw, ph, 48), [assets, lookKey, pw, ph]);
  useEffect(() => () => comp.dispose(), [comp]);

  const idx = steps.length ? stepAt(steps, time) : -1;
  const step = idx >= 0 ? steps[idx] : null;

  // draw the current step (with onion skin when paused on a frame)
  useEffect(() => {
    const c = canvas.current;
    if (!c || !step) return;
    const ctx = c.getContext('2d')!;
    const onionAt = onion && !playing && step.b === undefined && step.a > 0 ? step.a - 1 : undefined;
    comp.render(ctx, step, frames, layers, total, onionAt);
  }, [comp, step, frames, layers, total, onion, playing, fontTick, view]);

  // playback with real durations
  useEffect(() => {
    if (!playing || steps.length < 2) return;
    let k0 = stepAt(steps, live.current.time);
    let stepStart = performance.now();
    let plays = 0;
    let raf = 0;
    const tick = (now: number) => {
      let moved = false;
      while (now - stepStart >= steps[k0].duration) {
        stepStart += steps[k0].duration;
        k0++;
        moved = true;
        if (k0 >= steps.length) {
          plays++;
          if (loop > 0 && plays >= loop) {
            live.current.onSeek(steps[steps.length - 1].time);
            live.current.onPlaying(false);
            return;
          }
          k0 = 0;
        }
      }
      if (moved) live.current.onSeek(steps[k0].time);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, steps, loop]);

  const fitScale = size.w && size.h ? Math.min((size.w - 32) / W, (size.h - 32) / H) : 1;
  const scale = zoom ?? fitScale;
  const pct = Math.round(scale * (typeof window !== 'undefined' ? window.devicePixelRatio : 1) * 100);
  const setZ = (z: number | null) => {
    setZoom(z);
    if (z === null) setPan({ x: 0, y: 0 });
  };
  const bw = W * scale;
  const bh = H * scale;
  const box: React.CSSProperties = { width: bw, height: bh, transform: `translate(${pan.x}px, ${pan.y}px)` };
  const zoomed = zoom !== null && zoom > fitScale;
  const editing = view === 'edit' && !playing;

  const backdropClass = {
    checker: 'bg-[length:20px_20px] bg-[conic-gradient(#e9e9ee_25%,#fff_0_50%,#e9e9ee_0_75%,#fff_0)] dark:bg-[conic-gradient(#1f1f1f_25%,#2a2a2a_0_50%,#1f1f1f_0_75%,#2a2a2a_0)]',
    light: 'bg-white',
    dark: 'bg-[#111]',
  }[backdrop];

  /* ---------- layer handles ---------- */
  const startDrag = (e: React.PointerEvent, l: Layer, mode: Drag['mode']) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectLayer(l.id);
    const r = boxRef.current!.getBoundingClientRect();
    const tr = transformAt(l, time);
    const cx = r.left + tr.x * r.width;
    const cy = r.top + tr.y * r.height;
    drag.current = { mode, id: l.id, sx: e.clientX, sy: e.clientY, x0: tr.x, y0: tr.y, s0: tr.scale, r0: tr.rotation, cx, cy, d0: Math.max(4, Math.hypot(e.clientX - cx, e.clientY - cy)), a0: Math.atan2(e.clientY - cy, e.clientX - cx) };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = boxRef.current!.getBoundingClientRect();
    if (d.mode === 'move') {
      let x = d.x0 + (e.clientX - d.sx) / r.width;
      let y = d.y0 + (e.clientY - d.sy) / r.height;
      const v = Math.abs(x - 0.5) < 6 / r.width;
      const h = Math.abs(y - 0.5) < 6 / r.height;
      if (v) x = 0.5;
      if (h) y = 0.5;
      setGuides({ v, h });
      onLayerChange(d.id, { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    } else if (d.mode === 'scale') {
      const s = (d.s0 * Math.hypot(e.clientX - d.cx, e.clientY - d.cy)) / d.d0;
      onLayerChange(d.id, { scale: Math.max(0.05, Math.min(20, Math.round(s * 1000) / 1000)) });
    } else {
      let deg = d.r0 + ((Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.a0) * 180) / Math.PI;
      deg = ((((deg + 180) % 360) + 360) % 360) - 180;
      const snap = Math.round(deg / 45) * 45;
      if (Math.abs(deg - snap) < 4) deg = snap;
      onLayerChange(d.id, { rotation: Math.round(deg * 10) / 10 });
    }
  };
  const endDrag = () => {
    drag.current = null;
    setGuides({ v: false, h: false });
  };

  const handles = editing
    ? layers.map((l) => {
        if (!evaluate(l, time, total)) return null;
        const tr = transformAt(l, time);
        const m = measureLayer(l);
        const on = l.id === selectedLayer;
        return (
          <div
            key={`${l.id}-${fontTick}`}
            role="button"
            tabIndex={-1}
            aria-label={`Layer: ${l.kind}`}
            onPointerDown={(e) => startDrag(e, l, 'move')}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className={cn('absolute cursor-move touch-none', on ? 'outline outline-[1.5px] outline-ft-purple' : 'hover:outline hover:outline-1 hover:outline-ft-purple/60')}
            style={{ left: tr.x * bw, top: tr.y * bh, width: Math.max(12, m.w * tr.scale * scale), height: Math.max(12, m.h * tr.scale * scale), transform: `translate(-50%, -50%) rotate(${tr.rotation}deg)` }}
          >
            {on && (
              <>
                <span aria-hidden="true" className="absolute left-1/2 -top-7 h-6 w-px bg-ft-purple" />
                <span
                  role="button"
                  aria-label="Turn"
                  title="Drag to turn"
                  onPointerDown={(e) => startDrag(e, l, 'rotate')}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  className="absolute left-1/2 -top-10 -translate-x-1/2 w-6 h-6 rounded-full bg-white border-[1.5px] border-ft-purple grid place-items-center cursor-grab touch-none text-ft-purple"
                >
                  <RotateCw className="w-3 h-3" />
                </span>
                {(['-left-2 -top-2 cursor-nwse-resize', '-right-2 -top-2 cursor-nesw-resize', '-left-2 -bottom-2 cursor-nesw-resize', '-right-2 -bottom-2 cursor-nwse-resize'] as const).map((pos) => (
                  <span key={pos} role="button" aria-label="Resize" title="Drag to resize" onPointerDown={(e) => startDrag(e, l, 'scale')} onPointerMove={moveDrag} onPointerUp={endDrag} className={cn('absolute w-4 h-4 rounded-full bg-white border-[1.5px] border-ft-purple touch-none', pos)} />
                ))}
              </>
            )}
          </div>
        );
      })
    : null;

  return (
    <div ref={wrap} className={cn('relative flex-1 min-h-0 flex flex-col', full ? 'bg-ft-mist dark:bg-[#0b0b0b]' : 'bg-ft-mist/70 dark:bg-[#141414]')}>
      <div
        ref={stage}
        className={cn('relative flex-1 min-h-0 overflow-hidden grid place-items-center', zoomed && 'cursor-grab active:cursor-grabbing')}
        style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || e.target === canvas.current) onSelectLayer(null);
          if (!zoomed) return;
          panning.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => panning.current && setPan({ x: e.clientX - panning.current.x, y: e.clientY - panning.current.y })}
        onPointerUp={() => (panning.current = null)}
        onDoubleClick={(e) => e.target === canvas.current && setZ(zoom === null ? 1 / (window.devicePixelRatio || 1) : null)}
      >
        <div ref={boxRef} className={cn('relative ring-1 ring-black/5 dark:ring-white/10', backdropClass)} style={box}>
          {view === 'result' && result ? (
            <img src={result} alt="The generated GIF" className="absolute inset-0 w-full h-full" style={{ imageRendering: scale > 2 ? 'pixelated' : undefined }} />
          ) : (
            <canvas ref={canvas} width={pw} height={ph} role="img" aria-label={step ? `Frame ${step.a + 1} of ${frames.length}` : 'Preview'} className="absolute inset-0 w-full h-full" style={{ imageRendering: scale / k > 2 ? 'pixelated' : undefined }} />
          )}
          {guides.v && <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px bg-ft-pink pointer-events-none" />}
          {guides.h && <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-ft-pink pointer-events-none" />}
          {handles}
        </div>
        {result && (
          <div role="group" aria-label="What to show" className="absolute top-3 left-3 inline-flex rounded-lg bg-white/95 dark:bg-[#1a1a1a]/95 p-0.5 ring-1 ring-gray-200 dark:ring-white/10" onPointerDown={(e) => e.stopPropagation()}>
            {(
              [
                ['edit', 'Editing'],
                ['result', resultStale ? 'Result (older)' : 'Result'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)} className={cn('h-7 rounded-md px-2.5 text-[12px] font-medium', view === v ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink' : 'text-gray-600 dark:text-gray-400')}>
                {l}
              </button>
            ))}
          </div>
        )}
        {step?.b !== undefined && view === 'edit' && <span className="absolute top-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">Transition</span>}
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-1 px-2 sm:px-3 py-1.5 border-t border-gray-100 dark:border-white/10 bg-white dark:bg-[#0b0b0b]">
        <button type="button" className={btn} onClick={onPrev} disabled={view === 'result'} aria-label="Previous frame" title="Previous frame (←)">
          <SkipBack className="w-4 h-4" />
        </button>
        <button type="button" className={cn(btn, 'bg-ft-ink text-white hover:bg-ft-ink/90 dark:bg-white dark:text-ft-ink dark:hover:bg-white/90')} onClick={() => onPlaying(!playing)} disabled={view === 'result' || steps.length < 2} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button type="button" className={btn} onClick={onNext} disabled={view === 'result'} aria-label="Next frame" title="Next frame (→)">
          <SkipForward className="w-4 h-4" />
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            onSeek(0);
            onPlaying(true);
          }}
          disabled={view === 'result' || steps.length < 2}
          aria-label="Restart"
          title="Play from the start"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <label className="hidden sm:flex items-center gap-2 ml-1 text-[12px] tabular-nums text-gray-500 dark:text-gray-400">
          <input type="range" min={0} max={Math.max(1, Math.round(total) - 1)} step={1} value={Math.round(time)} onChange={(e) => onSeek(Number(e.target.value))} disabled={view === 'result'} aria-label="Time" className="w-24 2xl:w-40 accent-ft-purple" />
          <span>
            {secs(time)} / {secs(total)} s
          </span>
        </label>
        <span className="ml-auto flex items-center gap-0.5">
          <select value={backdrop} onChange={(e) => setBackdrop(e.target.value as Backdrop)} aria-label="Preview background" title="Preview background (not saved)" className="h-8 rounded-lg bg-transparent px-1 text-[13px] text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10 cursor-pointer">
            <option value="checker">Checkers</option>
            <option value="light">White</option>
            <option value="dark">Dark</option>
          </select>
          <button type="button" className={btn} onClick={() => setZ(Math.max(0.05, scale / 1.25))} aria-label="Zoom out" title="Zoom out">
            <Minus className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => setZ(zoom === null ? 1 / (window.devicePixelRatio || 1) : null)} className="h-8 min-w-[3.25rem] rounded-lg px-1 text-[13px] font-semibold tabular-nums text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10" title={zoom === null ? 'Show at 100 %' : 'Fit'}>
            {zoom === null ? 'Fit' : `${pct}%`}
          </button>
          <button type="button" className={btn} onClick={() => setZ(Math.min(16, scale * 1.25))} aria-label="Zoom in" title="Zoom in">
            <Plus className="w-4 h-4" />
          </button>
          <button type="button" className={btn} onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen?.())} aria-label={full ? 'Leave full screen' : 'Full screen'} title="Full screen">
            {full ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </span>
      </div>
    </div>
  );
};
