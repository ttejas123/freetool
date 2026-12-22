'use client';

/*
 * Preview: plays the timeline with the exact timing used for export (speed, direction, easing,
 * loop count), onion skin, checkerboard or chosen background, zoom and pan, full screen, and a
 * "Result" view that shows the GIF that was actually generated.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Maximize, Minimize, Minus, Pause, Play, Plus, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sequence, type Playback } from '../core/timeline';
import { drawFrame, type Asset, type Fit } from '../media/import';
import type { TimelineFrame } from './Timeline';

export type Backdrop = 'checker' | 'light' | 'dark';
const PREVIEW_MAX = 960;
const btn = 'w-9 h-9 grid place-items-center rounded-lg text-gray-700 dark:text-gray-200 hover:bg-ft-mist dark:hover:bg-white/10 disabled:opacity-40';

export const Player = ({
  width: W,
  height: H,
  frames,
  assets,
  fit,
  background,
  playback,
  loop,
  current,
  onCurrent,
  playing,
  onPlaying,
  onion,
  result,
  view,
  onView,
  resultStale,
}: {
  width: number;
  height: number;
  frames: TimelineFrame[];
  assets: Map<string, Asset>;
  fit: Fit;
  background: string;
  playback: Playback;
  loop: number;
  current: number;
  onCurrent: (i: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  onion: boolean;
  /** Object URL of the generated GIF, if any. */
  result: string | null;
  view: 'edit' | 'result';
  onView: (v: 'edit' | 'result') => void;
  resultStale: boolean;
}) => {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number | null>(null); // null = fit
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [backdrop, setBackdrop] = useState<Backdrop>('checker');
  const [full, setFull] = useState(false);
  const panning = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ current, onCurrent, onPlaying });
  live.current = { current, onCurrent, onPlaying };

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

  // draw the current frame (with onion skin when paused)
  useEffect(() => {
    const c = canvas.current;
    const f = frames[current];
    if (!c || !f) return;
    const ctx = c.getContext('2d')!;
    const a = assets.get(f.asset);
    if (!a) return;
    drawFrame(ctx, a, pw, ph, fit, background);
    if (onion && !playing && current > 0) {
      const prev = assets.get(frames[current - 1].asset);
      if (prev) {
        ctx.save();
        ctx.globalAlpha = 0.32;
        const tmp = new OffscreenCanvas(pw, ph);
        drawFrame(tmp.getContext('2d')!, prev, pw, ph, fit, 'transparent');
        ctx.drawImage(tmp, 0, 0);
        ctx.restore();
      }
    }
  }, [frames, current, assets, pw, ph, fit, background, onion, playing]);

  // playback with real durations
  const durKey = frames.map((f) => f.duration).join(',');
  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const steps = sequence(
      frames.map((f) => f.duration),
      playback,
    );
    let k0 = Math.max(0, steps.findIndex((s) => s.index === live.current.current));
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
            live.current.onCurrent(steps[steps.length - 1].index);
            live.current.onPlaying(false);
            return;
          }
          k0 = 0;
        }
      }
      if (moved) live.current.onCurrent(steps[k0].index);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, durKey, frames.length, playback.speed, playback.direction, playback.easing, loop]);

  const fitScale = size.w && size.h ? Math.min((size.w - 32) / W, (size.h - 32) / H) : 1;
  const scale = zoom ?? fitScale;
  const pct = Math.round(scale * (typeof window !== 'undefined' ? window.devicePixelRatio : 1) * 100);
  const setZ = (z: number | null) => {
    setZoom(z);
    if (z === null) setPan({ x: 0, y: 0 });
  };
  const box: React.CSSProperties = { width: W * scale, height: H * scale, transform: `translate(${pan.x}px, ${pan.y}px)` };
  const zoomed = zoom !== null && zoom > fitScale;

  const backdropClass = {
    checker: 'bg-[length:20px_20px] bg-[conic-gradient(#e9e9ee_25%,#fff_0_50%,#e9e9ee_0_75%,#fff_0)] dark:bg-[conic-gradient(#1f1f1f_25%,#2a2a2a_0_50%,#1f1f1f_0_75%,#2a2a2a_0)]',
    light: 'bg-white',
    dark: 'bg-[#111]',
  }[backdrop];

  return (
    <div ref={wrap} className={cn('relative flex-1 min-h-0 flex flex-col', full ? 'bg-ft-mist dark:bg-[#0b0b0b]' : 'bg-ft-mist/70 dark:bg-[#141414]')}>
      <div
        ref={stage}
        className={cn('relative flex-1 min-h-0 overflow-hidden grid place-items-center', zoomed && 'cursor-grab active:cursor-grabbing')}
        style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
        onPointerDown={(e) => {
          if (!zoomed) return;
          panning.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => panning.current && setPan({ x: e.clientX - panning.current.x, y: e.clientY - panning.current.y })}
        onPointerUp={() => (panning.current = null)}
        onDoubleClick={() => setZ(zoom === null ? 1 / (window.devicePixelRatio || 1) : null)}
      >
        <div className={cn('relative ring-1 ring-black/5 dark:ring-white/10', backdropClass)} style={box}>
          {view === 'result' && result ? (
            <img src={result} alt="The generated GIF" className="absolute inset-0 w-full h-full" style={{ imageRendering: scale > 2 ? 'pixelated' : undefined }} />
          ) : (
            <canvas ref={canvas} width={pw} height={ph} role="img" aria-label={`Frame ${current + 1} of ${frames.length}`} className="absolute inset-0 w-full h-full" style={{ imageRendering: scale / k > 2 ? 'pixelated' : undefined }} />
          )}
        </div>
        {view === 'result' && result && <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{resultStale ? 'Result (older settings)' : 'Result'}</span>}
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-1 px-2 sm:px-3 py-1.5 border-t border-gray-100 dark:border-white/10 bg-white dark:bg-[#0b0b0b]">
        <button type="button" className={btn} onClick={() => onCurrent(Math.max(0, current - 1))} disabled={view === 'result'} aria-label="Previous frame" title="Previous frame (←)">
          <SkipBack className="w-4 h-4" />
        </button>
        <button type="button" className={cn(btn, 'bg-ft-ink text-white hover:bg-ft-ink/90 dark:bg-white dark:text-ft-ink dark:hover:bg-white/90')} onClick={() => onPlaying(!playing)} disabled={view === 'result' || frames.length < 2} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button type="button" className={btn} onClick={() => onCurrent(Math.min(frames.length - 1, current + 1))} disabled={view === 'result'} aria-label="Next frame" title="Next frame (→)">
          <SkipForward className="w-4 h-4" />
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            onCurrent(0);
            onPlaying(true);
          }}
          disabled={view === 'result' || frames.length < 2}
          aria-label="Restart"
          title="Play from the start"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        {result && (
          <div role="group" aria-label="What to show" className="ml-1 inline-flex rounded-lg bg-ft-mist dark:bg-white/5 p-0.5">
            {(
              [
                ['edit', 'Editing'],
                ['result', 'Result'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)} className={cn('h-8 rounded-md px-2.5 text-[13px] font-medium', view === v ? 'bg-white dark:bg-white/15 text-ft-ink dark:text-white ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-600 dark:text-gray-400')}>
                {l}
              </button>
            ))}
          </div>
        )}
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
