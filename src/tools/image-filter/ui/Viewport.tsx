'use client';

/*
 * The photo stage: zoom (buttons, Ctrl/⌘ + wheel, pinch, double-click), pan (drag, wheel when
 * zoomed in), fit, 100 %, full screen, and three ways to compare with the original:
 * a before/after slider, side by side, or hold to see the original.
 * Text and stickers are passed in as `overlay` and sit in the edited picture's box, so they zoom with it.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Maximize, Minimize, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Img } from '../engine/types';

export type CompareMode = 'off' | 'split' | 'side';
export interface ViewportHandle {
  fit: () => void;
  actual: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

type View = { fitted: true } | { fitted: false; s: number; cx: number; cy: number };
const MAX_ZOOM = 16; // screen pixels per image pixel (×dpr): 1600 %
const PAD = 24;

export const Viewport = forwardRef<
  ViewportHandle,
  {
    width: number;
    height: number;
    edited: Img | null;
    originalSrc: string;
    compare: CompareMode;
    holding: boolean;
    overlay?: React.ReactNode;
    /** Box of the edited picture (text and stickers measure against it). */
    boxRef: React.RefObject<HTMLDivElement | null>;
    onBackground?: () => void;
    /** Reports the zoom as screen device pixels per image pixel (1 = 100 %). */
    onZoom?: (zoom: number) => void;
    /** Extra controls in the bottom-left corner (compare choice). */
    controls?: React.ReactNode;
  }
>(function Viewport({ width: W, height: H, edited, originalSrc, compare, holding, overlay, boxRef, onBackground, onZoom, controls }, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ fitted: true });
  const [split, setSplit] = useState(50);
  const [full, setFull] = useState(false);
  const [dpr, setDpr] = useState(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; mx: number; my: number } | null>(null);

  // stage size
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
      setDpr(window.devicePixelRatio || 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // a new photo starts fitted
  useEffect(() => {
    const t = setTimeout(() => setView({ fitted: true }), 0);
    return () => clearTimeout(t);
  }, [W, H]);

  const side = compare === 'side';
  const gap = side ? 8 : 0;
  const pw = side ? (size.w - gap) / 2 : size.w;
  const ph = size.h;
  const fitS = W && pw > 0 && ph > 0 ? Math.max(0.01, Math.min((pw - PAD * 2) / W, (ph - PAD * 2) / H)) : 1;
  const s = view.fitted ? fitS : view.s;
  const cx = view.fitted ? W / 2 : view.cx;
  const cy = view.fitted ? H / 2 : view.cy;
  const bx = pw / 2 - cx * s;
  const by = ph / 2 - cy * s;
  const zoomed = !view.fitted && s > fitS * 1.001;

  /** Zoom by `k` keeping the image point under (px, py) — pane coordinates — in place. */
  const zoomAt = useCallback(
    (k: number, px = pw / 2, py = ph / 2) => {
      setView((v) => {
        const s0 = v.fitted ? fitS : v.s;
        const c0x = v.fitted ? W / 2 : v.cx;
        const c0y = v.fitted ? H / 2 : v.cy;
        const ns = Math.min(MAX_ZOOM / dpr, Math.max(fitS * 0.5, s0 * k));
        const ix = (px - (pw / 2 - c0x * s0)) / s0;
        const iy = (py - (ph / 2 - c0y * s0)) / s0;
        const nbx = px - ix * ns;
        const nby = py - iy * ns;
        const ncx = (pw / 2 - nbx) / ns;
        const ncy = (ph / 2 - nby) / ns;
        if (Math.abs(ns - fitS) < fitS * 0.02 && k < 1) return { fitted: true };
        return { fitted: false, s: ns, cx: Math.min(W, Math.max(0, ncx)), cy: Math.min(H, Math.max(0, ncy)) };
      });
    },
    [W, H, pw, ph, fitS, dpr],
  );
  const pan = (dx: number, dy: number) =>
    setView((v) => (v.fitted ? v : { ...v, cx: Math.min(W, Math.max(0, v.cx - dx / v.s)), cy: Math.min(H, Math.max(0, v.cy - dy / v.s)) }));

  const actualAt = useCallback((px = pw / 2, py = ph / 2) => zoomAt(1 / dpr / s, px, py), [zoomAt, dpr, s, pw, ph]);

  useImperativeHandle(ref, () => ({
    fit: () => setView({ fitted: true }),
    actual: () => actualAt(),
    zoomIn: () => zoomAt(1.25),
    zoomOut: () => zoomAt(0.8),
  }));

  // draw the edited pixels
  useEffect(() => {
    const c = canvas.current;
    if (!c || !edited) return;
    if (c.width !== edited.width) c.width = edited.width;
    if (c.height !== edited.height) c.height = edited.height;
    c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(edited.data), edited.width, edited.height), 0, 0);
  }, [edited]);

  // the editor uses the zoom to decide when to render a sharper version
  const shownRes = edited ? edited.width / W : 1;
  const zoom = s * dpr;
  useEffect(() => {
    onZoom?.(zoom);
  }, [zoom, onZoom]);

  // wheel: Ctrl/⌘ (and trackpad pinch) zooms; plain wheel pans once zoomed in
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      let px = e.clientX - r.left;
      if (side && px > pw + gap) px -= pw + gap;
      const py = e.clientY - r.top;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAt(Math.exp(-e.deltaY * 0.0025 * (e.deltaMode === 1 ? 16 : 1)), px, py);
      } else if (zoomed) {
        e.preventDefault();
        pan(-e.deltaX, -e.deltaY);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // full screen
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === wrap.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrap.current?.requestFullscreen?.();
  };

  /* pointers: one drags (pans when zoomed), two pinch */
  const paneXY = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    let x = e.clientX - r.left;
    if (side && x > pw + gap) x -= pw + gap;
    return { x, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    onBackground?.();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
  };
  const move = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const prev = { ...p };
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const r = stage.current!.getBoundingClientRect();
      zoomAt(d / pinch.current.d, mx - r.left, my - r.top);
      pan(mx - pinch.current.mx, my - pinch.current.my);
      pinch.current = { d, mx, my };
    } else if (pointers.current.size === 1 && zoomed) {
      pan(e.clientX - prev.x, e.clientY - prev.y);
    }
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const dbl = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.surface) return;
    const { x, y } = paneXY(e as unknown as React.PointerEvent);
    if (view.fitted) actualAt(x, y);
    else setView({ fitted: true });
  };

  const box: React.CSSProperties = { left: bx, top: by, width: W * s, height: H * s };
  const pixelated = s * dpr > shownRes * 2.5;
  const pct = Math.round(s * dpr * 100);

  const original = <img src={originalSrc} alt="Original photo" draggable={false} data-surface="1" className="absolute inset-0 w-full h-full max-w-none select-none" style={{ imageRendering: pixelated ? 'pixelated' : undefined }} />;
  const label = (t: string, pos: string) => <span className={cn('pointer-events-none absolute top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white', pos)}>{t}</span>;

  const editedBox = (
    <div ref={boxRef} className="absolute select-none" style={{ ...box, containerType: 'size' }}>
      <canvas ref={canvas} data-surface="1" role="img" aria-label="Your edited photo" className="absolute inset-0 w-full h-full" style={{ imageRendering: pixelated ? 'pixelated' : undefined }} />
      {overlay}
      {compare === 'split' && !holding && (
        <>
          <div className="absolute inset-0 pointer-events-none" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
            {original}
          </div>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Before and after divider"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplit((v) => Math.max(0, v - 5));
              if (e.key === 'ArrowRight') setSplit((v) => Math.min(100, v + 5));
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!(e.currentTarget as Element).hasPointerCapture(e.pointerId)) return;
              const r = boxRef.current!.getBoundingClientRect();
              setSplit(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
            }}
            className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize touch-none focus:outline-none group"
            style={{ left: `${split}%` }}
          >
            <span className="absolute left-1/2 top-0 bottom-0 w-0.5 -ml-px bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)]" />
            <span className="absolute left-1/2 top-1/2 -ml-4 -mt-4 w-8 h-8 rounded-full bg-white ring-1 ring-black/10 grid place-items-center text-ft-ink text-xs font-bold group-focus-visible:ring-4 group-focus-visible:ring-ft-purple/40">⇆</span>
          </div>
        </>
      )}
      {holding && <div className="absolute inset-0 pointer-events-none">{original}</div>}
    </div>
  );

  const paneClass = 'relative h-full overflow-hidden';
  const paneEvents = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onDoubleClick: dbl };

  return (
    <div ref={wrap} className={cn('absolute inset-0 bg-ft-mist/70 dark:bg-[#141414]', full && 'bg-ft-mist dark:bg-[#0b0b0b]')}>
      <div ref={stage} className="absolute inset-0 flex" style={{ gap, touchAction: zoomed ? 'none' : 'pan-y' }}>
        {side && (
          <div className={paneClass} style={{ width: pw }} {...paneEvents}>
            <div className="absolute" style={box}>
              {original}
            </div>
            {label('Before', 'left-3')}
          </div>
        )}
        <div className={paneClass} style={{ width: pw }} {...paneEvents}>
          {editedBox}
          {side && label('After', 'left-3')}
          {compare === 'split' && !holding && (
            <>
              {label('Before', 'left-3')}
              {label('After', 'right-3')}
            </>
          )}
          {holding && label('Original', 'left-3')}
        </div>
      </div>

      {/* bottom bar: compare (from the editor) on the left, zoom on the right */}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 sm:inset-x-3 sm:bottom-3 flex items-end justify-between gap-2">
        <div className="pointer-events-auto">{controls}</div>
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#1a1a1a]/95 ring-1 ring-gray-200 dark:ring-white/10 p-1">
          <button type="button" onClick={() => zoomAt(0.8)} aria-label="Zoom out" title="Zoom out (−)" className="w-8 h-8 grid place-items-center rounded-lg text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10">
            <Minus className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => (view.fitted ? actualAt() : setView({ fitted: true }))} title={view.fitted ? 'Show at 100 % (1)' : 'Fit to screen (0)'} className="h-8 min-w-[3.5rem] rounded-lg px-1.5 text-[13px] font-semibold tabular-nums text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10">
            {view.fitted ? 'Fit' : `${pct}%`}
          </button>
          <button type="button" onClick={() => zoomAt(1.25)} aria-label="Zoom in" title="Zoom in (+)" className="w-8 h-8 grid place-items-center rounded-lg text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10">
            <Plus className="w-4 h-4" />
          </button>
          <span className="mx-0.5 h-5 w-px bg-gray-200 dark:bg-white/10" aria-hidden="true" />
          <button type="button" onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'} className="w-8 h-8 grid place-items-center rounded-lg text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10">
            {full ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
});
