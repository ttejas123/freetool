'use client';

/*
 * Preview and comparison workspace. One zoom/pan state is shared by every pane, so side-by-side
 * panes stay in sync. Mouse wheel zooms at the pointer, drag pans, two fingers pinch-zoom,
 * keyboard: + − to zoom, 0 fit, 1 actual size, arrows pan.
 * The traced SVG is shown through <img>, so its markup never runs on the page; the outline and node
 * views draw the tracer's own path data in an inline <svg>.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Plus, Scan, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DocLayer } from '../core/document';
import { pathNodes } from '../core/document';

export type ViewMode = 'vector' | 'original' | 'split' | 'side' | 'overlay' | 'outline' | 'nodes';
export type Backdrop = 'checker' | 'white' | 'black' | 'custom';

export const VIEW_MODES: { value: ViewMode; label: string; title: string }[] = [
  { value: 'vector', label: 'Vector', title: 'The traced SVG' },
  { value: 'original', label: 'Original', title: 'The image being traced' },
  { value: 'split', label: 'Slider', title: 'Drag the line to compare before and after' },
  { value: 'side', label: 'Side by side', title: 'Original and vector next to each other, zoomed together' },
  { value: 'overlay', label: 'Overlay', title: 'Vector over the original with adjustable opacity' },
  { value: 'outline', label: 'Outline', title: 'Path outlines only (wireframe)' },
  { value: 'nodes', label: 'Nodes', title: 'Path outlines with every anchor point' },
];

const MIN_Z = 0.02;
const MAX_Z = 64;
const NODE_LIMIT = 30000;
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z));

interface View {
  z: number;
  x: number;
  y: number;
}

export interface ViewportProps {
  /** Size of the artwork in output pixels. */
  width: number;
  height: number;
  viewW: number;
  viewH: number;
  vectorUrl: string | null;
  referenceUrl: string | null;
  referenceLabel: string;
  layers: DocLayer[];
  crisp: boolean;
  mode: ViewMode;
  backdrop: Backdrop;
  customBackdrop: string;
  overlay: number;
  highlight: string | null;
  busy: boolean;
  progress: { stage: string; done: number } | null;
  onCancel: () => void;
  onZoomChange?: (z: number) => void;
}

const backdropStyle = (b: Backdrop, custom: string): React.CSSProperties =>
  b === 'white'
    ? { background: '#ffffff' }
    : b === 'black'
      ? { background: '#0b0b0b' }
      : b === 'custom'
        ? { background: custom }
        : { backgroundColor: '#ffffff', backgroundImage: 'repeating-conic-gradient(#ecebf2 0% 25%, #ffffff 0% 50%)', backgroundSize: '16px 16px' };

/** Outline / node drawing of the layers (inline SVG of the tracer's own numeric path data). */
const Wire = memo(function Wire({
  layers,
  viewW,
  viewH,
  unit,
  nodes,
  highlight,
  onlyHighlight,
  dark,
}: {
  layers: DocLayer[];
  viewW: number;
  viewH: number;
  unit: number;
  nodes: boolean;
  highlight: string | null;
  onlyHighlight?: boolean;
  dark: boolean;
}) {
  const visible = layers.filter((l) => !l.hidden && (!onlyHighlight || l.color === highlight));
  const points = useMemo(() => {
    if (!nodes) return { list: [] as [number, number][], total: 0 };
    const list: [number, number][] = [];
    let total = 0;
    for (const l of visible) {
      total += l.nodes;
      if (list.length < NODE_LIMIT) list.push(...pathNodes(l.d, NODE_LIMIT - list.length));
    }
    return { list, total };
  }, [nodes, visible]);
  const nodePath = useMemo(() => {
    if (!nodes) return '';
    const r = Math.max(unit * 2, 0.0001);
    const f = (v: number) => Math.round(v * 1000) / 1000;
    return points.list.map(([x, y]) => `M${f(x - r)} ${f(y - r)}h${f(2 * r)}v${f(2 * r)}h${f(-2 * r)}z`).join('');
  }, [nodes, points, unit]);
  const ink = dark ? '#c9b8ff' : '#6c47ff';
  return (
    <>
      <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${viewW} ${viewH}`} preserveAspectRatio="none" aria-hidden="true">
        {visible.map((l) => {
          const hot = highlight !== null && l.color === highlight;
          return <path key={l.id} d={l.d} fill="none" stroke={hot ? '#ff5a36' : ink} strokeWidth={unit * (hot ? 2.2 : 1)} strokeLinejoin="round" strokeDasharray={onlyHighlight ? `${unit * 5} ${unit * 3}` : undefined} />;
        })}
        {nodes && <path d={nodePath} fill="#ffffff" stroke={ink} strokeWidth={unit} />}
      </svg>
      {nodes && points.total > points.list.length && (
        <span className="absolute left-2 bottom-2 rounded-md bg-black/70 px-2 py-1 text-[11px] text-white">
          Showing {points.list.length.toLocaleString()} of {points.total.toLocaleString()} nodes
        </span>
      )}
    </>
  );
});

export const Viewport = (p: ViewportProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState({ w: 0, h: 0 });
  const [manual, setManual] = useState<View>({ z: 1, x: 0, y: 0 });
  const [auto, setAuto] = useState(true);
  const [split, setSplit] = useState(50);
  const [full, setFull] = useState(false);
  const side = p.mode === 'side';
  const { onZoomChange } = p;

  // pane size (half the area in side-by-side)
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setPane({ w: side ? Math.max(1, (r.width - 8) / 2) : r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [side]);

  // fitted view; shown until the user zooms or pans
  const fit = useMemo<View | null>(() => {
    if (!pane.w || !pane.h || !p.width || !p.height) return null;
    const z = clampZ(Math.min(pane.w / p.width, pane.h / p.height) * 0.92);
    return { z, x: (pane.w - p.width * z) / 2, y: (pane.h - p.height * z) / 2 };
  }, [pane, p.width, p.height]);
  const view = auto && fit ? fit : manual;
  const base = useRef({ auto, fit });
  useEffect(() => {
    base.current = { auto, fit };
  }, [auto, fit]);

  /** Change the view, continuing from what's on screen (the fitted view if still fitting). */
  const update = useCallback((fn: (v: View) => View) => {
    const b = base.current;
    base.current = { auto: false, fit: b.fit };
    setAuto(false);
    setManual((v) => fn(b.auto && b.fit ? b.fit : v));
  }, []);

  useEffect(() => onZoomChange?.(view.z), [view.z, onZoomChange]);

  const zoomAt = useCallback(
    (factor: number, mx: number, my: number) =>
      update((v) => {
        const z = clampZ(v.z * factor);
        const k = z / v.z;
        return { z, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k };
      }),
    [update],
  );
  const zoomCentre = (factor: number) => zoomAt(factor, pane.w / 2, pane.h / 2);
  const actualSize = () =>
    update((v) => {
      const cx = (pane.w / 2 - v.x) / v.z;
      const cy = (pane.h / 2 - v.y) / v.z;
      return { z: 1, x: pane.w / 2 - cx, y: pane.h / 2 - cy };
    });

  // wheel zoom (non-passive so the page doesn't scroll)
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const paneEl = (e.target as HTMLElement).closest('[data-pane]') as HTMLElement | null;
      const r = (paneEl ?? el).getBoundingClientRect();
      const factor = Math.exp(-(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.0015);
      zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // drag to pan, two pointers to pinch
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mx: number; my: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-pan]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) zoomAt(dist / pinch.current.dist, side ? pinch.current.mx % (pane.w + 8) : pinch.current.mx, pinch.current.my);
      pinch.current.dist = dist;
      return;
    }
    if (pointers.current.size === 1) {
      update((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const step = 40;
    if (e.key === '+' || e.key === '=') zoomCentre(1.25);
    else if (e.key === '-' || e.key === '_') zoomCentre(0.8);
    else if (e.key === '0') setAuto(true);
    else if (e.key === '1') actualSize();
    else if (e.key.startsWith('Arrow')) {
      update((v) => ({ ...v, x: v.x + (e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0), y: v.y + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0) }));
    } else return;
    e.preventDefault();
  };

  // full screen
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  // slider handle drag
  const dragSplit = (e: React.PointerEvent) => {
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const box = target.parentElement?.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      if (!box) return;
      setSplit(Math.min(100, Math.max(0, ((ev.clientX - box.left) / box.width) * 100)));
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  const unit = p.viewW / Math.max(1, p.width * view.z);
  const dark = p.backdrop === 'black';
  const box: React.CSSProperties = { left: view.x, top: view.y, width: p.width * view.z, height: p.height * view.z, ...backdropStyle(p.backdrop, p.customBackdrop) };
  const pix = p.crisp && view.z > 1 ? { imageRendering: 'pixelated' as const } : undefined;
  const vector = p.vectorUrl ? <img src={p.vectorUrl} alt="Traced vector" draggable={false} className="absolute inset-0 w-full h-full select-none" style={pix} /> : null;
  const reference = p.referenceUrl ? <img src={p.referenceUrl} alt={p.referenceLabel} draggable={false} className="absolute inset-0 w-full h-full select-none" style={view.z > 1 ? { imageRendering: 'pixelated' } : undefined} /> : null;
  const hot = p.highlight ? <Wire layers={p.layers} viewW={p.viewW} viewH={p.viewH} unit={unit} nodes={false} highlight={p.highlight} onlyHighlight dark={dark} /> : null;

  const chip = (text: string) => <span className="absolute top-2 left-2 z-10 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">{text}</span>;

  const content = (which: 'main' | 'left' | 'right') => {
    if (p.mode === 'original' || which === 'left') return reference;
    if (p.mode === 'split')
      return (
        <>
          {reference}
          <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
            {vector}
          </div>
          <div
            data-no-pan
            role="slider"
            tabIndex={0}
            aria-label="Comparison position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split)}
            onPointerDown={dragSplit}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') setSplit((s) => Math.max(0, s - 5));
              else if (e.key === 'ArrowRight') setSplit((s) => Math.min(100, s + 5));
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
            className="absolute top-0 bottom-0 z-10 w-8 -ml-4 cursor-ew-resize touch-none focus:outline-none group"
            style={{ left: `${split}%` }}
          >
            <span className="absolute left-1/2 top-0 bottom-0 w-0.5 -ml-px bg-ft-purple shadow-[0_0_0_1px_rgba(255,255,255,0.8)]" />
            <span className="absolute left-1/2 top-1/2 -ml-4 -mt-4 w-8 h-8 rounded-full bg-white ring-2 ring-ft-purple grid place-items-center text-ft-purple text-xs font-bold shadow group-focus-visible:ring-4">⇆</span>
          </div>
        </>
      );
    if (p.mode === 'overlay')
      return (
        <>
          {reference}
          <div className="absolute inset-0" style={{ opacity: p.overlay / 100 }}>
            {vector}
          </div>
        </>
      );
    if (p.mode === 'outline' || p.mode === 'nodes') return <Wire layers={p.layers} viewW={p.viewW} viewH={p.viewH} unit={unit} nodes={p.mode === 'nodes'} highlight={p.highlight} dark={dark} />;
    return (
      <>
        {vector}
        {hot}
      </>
    );
  };

  const paneEl = (which: 'main' | 'left' | 'right') => (
    <div data-pane className="relative overflow-hidden min-w-0" style={{ width: side ? pane.w : '100%', height: '100%' }}>
      <div className="absolute shadow-[0_1px_3px_rgba(0,0,0,0.12)]" style={box}>
        {content(which)}
      </div>
      {which === 'left' && chip(p.referenceLabel)}
      {which === 'right' && chip('Vector')}
      {which === 'main' && p.mode === 'split' && (
        <>
          <span className="absolute top-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">{p.referenceLabel}</span>
          <span className="absolute top-2 right-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">Vector</span>
        </>
      )}
    </div>
  );

  const btn = 'w-8 h-8 rounded-lg grid place-items-center text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10 transition-colors';

  return (
    <div ref={rootRef} className={cn('absolute inset-0 flex flex-col bg-ft-mist/70 dark:bg-[#111]', full && 'bg-[#f4f3f8]')}>
      <div
        ref={areaRef}
        tabIndex={0}
        role="application"
        aria-label="Preview. Scroll or pinch to zoom, drag to pan, + and − zoom, 0 fits, 1 shows actual size."
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setAuto(true)}
        className="relative flex-1 min-h-0 flex gap-2 touch-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ft-purple/40"
      >
        {side ? (
          <>
            {paneEl('left')}
            {paneEl('right')}
          </>
        ) : (
          paneEl('main')
        )}
      </div>

      {/* zoom controls */}
      <div data-no-pan className="absolute bottom-3 left-3 z-20 flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-[#1a1a1a]/95 ring-1 ring-black/5 dark:ring-white/10 p-1 shadow-sm">
        <button type="button" className={btn} onClick={() => zoomCentre(0.8)} aria-label="Zoom out" title="Zoom out (−)">
          <Minus className="w-4 h-4" />
        </button>
        <span className="w-12 text-center text-xs font-semibold tabular-nums text-ft-ink dark:text-white" aria-live="polite">
          {Math.round(view.z * 100)}%
        </span>
        <button type="button" className={btn} onClick={() => zoomCentre(1.25)} aria-label="Zoom in" title="Zoom in (+)">
          <Plus className="w-4 h-4" />
        </button>
        <button type="button" className={btn} onClick={() => setAuto(true)} aria-label="Fit to screen" title="Fit to screen (0)">
          <Scan className="w-4 h-4" />
        </button>
        <button type="button" className={cn(btn, 'w-auto px-2 text-xs font-semibold')} onClick={actualSize} aria-label="Actual size" title="Actual size, 100% (1)">
          1:1
        </button>
        <button type="button" className={btn} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'}>
          {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* progress */}
      {p.busy && (
        <div data-no-pan className="absolute top-3 right-3 z-20 flex items-center gap-2 rounded-xl bg-black/75 pl-3 pr-1 py-1 text-xs font-medium text-white" role="status">
          <span className="relative w-20 h-1.5 rounded-full bg-white/25 overflow-hidden">
            <span className="absolute inset-y-0 left-0 bg-ft-lime transition-[width] duration-150" style={{ width: `${Math.round((p.progress?.done ?? 0) * 100)}%` }} />
          </span>
          <span>{p.progress?.stage ?? 'Tracing'}…</span>
          <button type="button" onClick={p.onCancel} className="ml-1 h-7 rounded-lg px-2 inline-flex items-center gap-1 hover:bg-white/15" title="Stop tracing">
            <X className="w-3.5 h-3.5" /> Cancel
          </button>
        </div>
      )}
    </div>
  );
};
