'use client';

/*
 * Editing canvas. The working copy and its mask are drawn into canvases at image resolution and
 * scaled with CSS, so zoom and pan are instant; only changed rectangles are redrawn while painting.
 *
 *   wheel / pinch    zoom at the pointer          middle button, Space+drag or the Hand tool: pan
 *   + − 0 1          zoom in / out / fit / 100%   double-click with the Hand tool: fit
 *
 * Side-by-side panes share one zoom and pan, so they stay in sync.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Plus, Scan, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Alpha, Point, Raster, Rect } from '../core/types';
import { cutout, edgePixels, maskPixels, overlayPixels } from '../core/compose';
import { selectionEdge } from '../core/edits';

export type ViewMode = 'design' | 'result' | 'original' | 'split' | 'side' | 'mask' | 'overlay' | 'edges';
export type Backdrop = 'checker' | 'white' | 'black' | 'custom';
export type Tool = 'pan' | 'erase' | 'restore' | 'refine' | 'wand' | 'pick' | 'rect' | 'lasso' | 'polygon' | 'box' | 'point' | 'sample' | 'key';

export const VIEW_MODES: { value: ViewMode; label: string; title: string }[] = [
  { value: 'design', label: 'Design', title: 'The finished picture: background, shadow and size from the Design tab' },
  { value: 'result', label: 'Result', title: 'The cut-out on the chosen background' },
  { value: 'original', label: 'Original', title: 'The image as opened' },
  { value: 'split', label: 'Slider', title: 'Drag the line to compare before and after' },
  { value: 'side', label: 'Side by side', title: 'Original and result next to each other, zoomed together' },
  { value: 'mask', label: 'Mask', title: 'The alpha mask: white is kept, black removed' },
  { value: 'overlay', label: 'Overlay', title: 'The original with the removed area tinted' },
  { value: 'edges', label: 'Edges', title: 'Partly transparent pixels highlighted' },
];

const BRUSH_TOOLS: Tool[] = ['erase', 'restore', 'refine'];
const CLICK_TOOLS: Tool[] = ['wand', 'pick', 'point', 'sample', 'key'];
const MIN_Z = 0.02;
const MAX_Z = 32;
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z));

interface View {
  z: number;
  x: number;
  y: number;
}

export interface Marker {
  x: number;
  y: number;
  kind: 'positive' | 'negative' | 'sample';
  label?: string;
}

export interface WorkspaceProps {
  image: Raster;
  mask: Uint8Array | null;
  colours: Raster | null;
  /** Bumped whenever mask or colours change; `dirty` limits the redraw to a rectangle. */
  version: number;
  dirty: Rect | null;
  extract: 'foreground' | 'background';
  mode: ViewMode;
  backdrop: Backdrop;
  customBackdrop: string;
  tint: [number, number, number];
  tool: Tool;
  brushRadius: number;
  selection: Alpha | null;
  box: Rect | null;
  markers: Marker[];
  busy: boolean;
  progress: { label: string; done: number | null } | null;
  onCancel: () => void;
  onPaint: (phase: 'start' | 'move' | 'end', x: number, y: number) => void;
  onShape: (kind: 'rect' | 'lasso' | 'polygon' | 'box', pts: Point[]) => void;
  onClick: (x: number, y: number, alt: boolean) => void;
  onZoomChange?: (z: number) => void;
}

export const backdropStyle = (b: Backdrop, custom: string): React.CSSProperties =>
  b === 'white'
    ? { background: '#ffffff' }
    : b === 'black'
      ? { background: '#0b0b0b' }
      : b === 'custom'
        ? { background: custom }
        : { backgroundColor: '#ffffff', backgroundImage: 'repeating-conic-gradient(#e4e2ec 0% 25%, #ffffff 0% 50%)', backgroundSize: '16px 16px' };

/** Image canvas that redraws the given view, only inside `dirty` when possible. */
const Layer = memo(function Layer({
  image,
  mask,
  colours,
  version,
  dirty,
  view,
  extract,
  tint,
  pixelated,
}: {
  image: Raster;
  mask: Uint8Array | null;
  colours: Raster | null;
  version: number;
  dirty: Rect | null;
  view: 'result' | 'original' | 'mask' | 'overlay' | 'edges';
  extract: 'foreground' | 'background';
  tint: [number, number, number];
  pixelated: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const buf = useRef<ImageData | null>(null);
  const last = useRef<{ image: Raster; view: string; extract: string; colours: Raster | null; hadMask: boolean; tint: string } | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { width: w, height: h } = image;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    if (!buf.current || buf.current.width !== w || buf.current.height !== h) buf.current = new ImageData(w, h);
    const prev = last.current;
    const same = prev && prev.image === image && prev.view === view && prev.extract === extract && prev.colours === colours && prev.hadMask === !!mask && prev.tint === tint.join();
    const rect = same && dirty ? dirty : null;
    const out = buf.current.data;
    if (!mask || view === 'original') {
      if (!rect) out.set(image.data);
    } else if (view === 'result') cutout(image, mask, colours, extract, out, rect ?? undefined);
    else if (view === 'mask') maskPixels(mask, w, h, out, rect ?? undefined);
    else if (view === 'overlay') overlayPixels(image, mask, tint, 0.6, out, rect ?? undefined);
    else edgePixels(image, mask, out, rect ?? undefined);
    if (rect) ctx.putImageData(buf.current, 0, 0, rect.x, rect.y, rect.w, rect.h);
    else ctx.putImageData(buf.current, 0, 0);
    last.current = { image, view, extract, colours, hadMask: !!mask, tint: tint.join() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, mask, colours, version, view, extract, tint[0], tint[1], tint[2]]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full select-none" style={pixelated ? { imageRendering: 'pixelated' } : undefined} aria-hidden="true" />;
});

/** Selection: tinted inside, solid outline. */
const SelectionLayer = memo(function SelectionLayer({ selection }: { selection: Alpha }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { width: w, height: h, data } = selection;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const img = new ImageData(w, h);
    const edge = selectionEdge(selection);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      if (edge[i]) {
        const odd = ((i % w) + Math.floor(i / w)) % 8 < 4;
        img.data[p] = odd ? 255 : 30;
        img.data[p + 1] = odd ? 255 : 30;
        img.data[p + 2] = odd ? 255 : 30;
        img.data[p + 3] = 255;
      } else if (data[i]) {
        img.data[p] = 108;
        img.data[p + 1] = 71;
        img.data[p + 2] = 255;
        img.data[p + 3] = Math.round(data[i] * 0.28);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [selection]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full pointer-events-none" style={{ imageRendering: 'pixelated' }} aria-hidden="true" />;
});

export const Workspace = (p: WorkspaceProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState({ w: 0, h: 0 });
  const [manual, setManual] = useState<View>({ z: 1, x: 0, y: 0 });
  const [auto, setAuto] = useState(true);
  const [split, setSplit] = useState(50);
  const [full, setFull] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<{ kind: 'rect' | 'box' | 'lasso' | 'polygon'; pts: Point[] } | null>(null);
  const [space, setSpace] = useState(false);
  const side = p.mode === 'side';
  const W = p.image.width;
  const H = p.image.height;
  const { onZoomChange } = p;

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

  const fit = useMemo<View | null>(() => {
    if (!pane.w || !pane.h) return null;
    const z = clampZ(Math.min(pane.w / W, pane.h / H) * 0.92);
    return { z, x: (pane.w - W * z) / 2, y: (pane.h - H * z) / 2 };
  }, [pane, W, H]);
  const view = auto && fit ? fit : manual;
  const base = useRef({ auto, fit });
  useEffect(() => {
    base.current = { auto, fit };
  }, [auto, fit]);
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

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const paneEl = (e.target as HTMLElement).closest('[data-pane]') as HTMLElement | null;
      const r = (paneEl ?? el).getBoundingClientRect();
      zoomAt(Math.exp(-(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Space held = temporary hand tool
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target as HTMLElement).closest('input, textarea, select, button, [contenteditable="true"]')) {
        setSpace(true);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  /** Pointer position in image pixels. */
  const toImage = (e: { clientX: number; clientY: number; target: EventTarget }) => {
    const paneEl = (e.target as HTMLElement).closest('[data-pane]') as HTMLElement | null;
    const r = (paneEl ?? areaRef.current!).getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z, sx: e.clientX - r.left, sy: e.clientY - r.top };
  };

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mx: number; my: number } | null>(null);
  const action = useRef<'pan' | 'paint' | 'drag' | 'lasso' | 'click' | null>(null);
  const down = useRef<{ x: number; y: number; sx: number; sy: number; alt: boolean } | null>(null);
  const panning = p.tool === 'pan' || space;

  const finishPolygon = useCallback(() => {
    setDraft((d) => {
      if (d?.kind === 'polygon' && d.pts.length >= 3) p.onShape('polygon', d.pts);
      return null;
    });
  }, [p]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-pan]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // second finger: stop the tool, pinch instead
      if (action.current === 'paint') {
        const pt = toImage(e);
        p.onPaint('end', pt.x, pt.y);
      }
      action.current = 'pan';
      setDraft((d) => (d?.kind === 'polygon' ? d : null));
      const [a, b] = [...pointers.current.values()];
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
      return;
    }
    const pt = toImage(e);
    const alt = e.altKey || e.button === 2;
    down.current = { ...pt, alt };
    if (e.button === 1 || panning) {
      action.current = 'pan';
      return;
    }
    if (e.button !== 0 && !(e.button === 2 && p.tool === 'point')) return;
    if (BRUSH_TOOLS.includes(p.tool)) {
      action.current = 'paint';
      p.onPaint('start', pt.x, pt.y);
    } else if (p.tool === 'rect' || p.tool === 'box') {
      action.current = 'drag';
      setDraft({ kind: p.tool, pts: [[pt.x, pt.y], [pt.x, pt.y]] });
    } else if (p.tool === 'lasso') {
      action.current = 'lasso';
      setDraft({ kind: 'lasso', pts: [[pt.x, pt.y]] });
    } else if (p.tool === 'polygon') {
      action.current = 'click';
    } else if (CLICK_TOOLS.includes(p.tool)) action.current = 'click';
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pt = toImage(e);
    const area = areaRef.current?.getBoundingClientRect();
    if (area) setCursor({ x: e.clientX - area.left, y: e.clientY - area.top });
    const prev = pointers.current.get(e.pointerId);
    if (!prev) {
      if (draft?.kind === 'polygon') setDraft({ ...draft, pts: [...draft.pts.slice(0, -1), [pt.x, pt.y]] });
      return;
    }
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) zoomAt(dist / pinch.current.dist, side ? pinch.current.mx % (pane.w + 8) : pinch.current.mx, pinch.current.my);
      pinch.current.dist = dist;
      return;
    }
    const act = action.current;
    if (act === 'pan') update((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
    else if (act === 'paint') p.onPaint('move', pt.x, pt.y);
    else if (act === 'drag') setDraft((d) => (d ? { ...d, pts: [d.pts[0], [pt.x, pt.y]] } : d));
    else if (act === 'lasso')
      setDraft((d) => {
        if (!d) return d;
        const lastPt = d.pts[d.pts.length - 1];
        return Math.hypot(lastPt[0] - pt.x, lastPt[1] - pt.y) * view.z > 2 ? { ...d, pts: [...d.pts, [pt.x, pt.y]] } : d;
      });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size) return;
    const act = action.current;
    action.current = null;
    const pt = toImage(e);
    const start = down.current;
    down.current = null;
    if (act === 'paint') p.onPaint('end', pt.x, pt.y);
    else if (act === 'drag' && draft && (draft.kind === 'rect' || draft.kind === 'box')) {
      const [[x0, y0], [x1, y1]] = draft.pts;
      setDraft(null);
      if (Math.abs(x1 - x0) * view.z > 3 && Math.abs(y1 - y0) * view.z > 3) p.onShape(draft.kind, draft.pts);
    } else if (act === 'lasso' && draft?.kind === 'lasso') {
      const pts = draft.pts;
      setDraft(null);
      if (pts.length >= 3) p.onShape('lasso', pts);
    } else if (act === 'click' && start && Math.hypot(pt.sx - start.sx, pt.sy - start.sy) < 6) {
      if (p.tool === 'polygon') {
        setDraft((d) => {
          const pts = d?.kind === 'polygon' ? d.pts.slice(0, -1) : [];
          // clicking near the first point closes the shape
          if (pts.length >= 3 && Math.hypot(pts[0][0] - pt.x, pts[0][1] - pt.y) * view.z < 10) {
            p.onShape('polygon', pts);
            return null;
          }
          return { kind: 'polygon', pts: [...pts, [pt.x, pt.y], [pt.x, pt.y]] };
        });
      } else p.onClick(Math.min(W - 1, Math.max(0, pt.x)), Math.min(H - 1, Math.max(0, pt.y)), start.alt);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === '+' || e.key === '=') zoomCentre(1.25);
    else if (e.key === '-' || e.key === '_') zoomCentre(0.8);
    else if (e.key === '0') setAuto(true);
    else if (e.key === '1') actualSize();
    else if (e.key === 'Enter' && draft?.kind === 'polygon') finishPolygon();
    else if (e.key === 'Escape' && draft) setDraft(null);
    else if (e.key === 'Backspace' && draft?.kind === 'polygon') setDraft({ ...draft, pts: [...draft.pts.slice(0, -2), draft.pts[draft.pts.length - 1]] });
    else if (e.key.startsWith('Arrow')) {
      const step = 40;
      update((v) => ({ ...v, x: v.x + (e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0), y: v.y + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0) }));
    } else return;
    e.preventDefault();
  };

  // a changed tool drops any unfinished shape
  const [draftTool, setDraftTool] = useState(p.tool);
  if (draftTool !== p.tool) {
    setDraftTool(p.tool);
    setDraft(null);
  }

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  const dragSplit = (e: React.PointerEvent) => {
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const box = target.parentElement?.getBoundingClientRect();
    const move = (ev: PointerEvent) => box && setSplit(Math.min(100, Math.max(0, ((ev.clientX - box.left) / box.width) * 100)));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  const pixelated = view.z >= 2;
  const resultView = p.mode === 'mask' || p.mode === 'overlay' || p.mode === 'edges' ? p.mode : 'result';
  const layer = (which: 'result' | 'original' | 'mask' | 'overlay' | 'edges') => (
    <Layer image={p.image} mask={p.mask} colours={p.colours} version={p.version} dirty={p.dirty} view={which} extract={p.extract} tint={p.tint} pixelated={pixelated} />
  );
  const showsBackdrop = (which: 'main' | 'left' | 'right') => (which === 'right' || (which === 'main' && (p.mode === 'result' || p.mode === 'split'))) && !!p.mask;

  // SVG overlay: shapes in image coordinates, strokes kept 1.5 px on screen
  const s = 1 / view.z;
  const overlay = (
    <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {p.box && <rect x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} fill="none" stroke="#6c47ff" strokeWidth={2 * s} strokeDasharray={`${6 * s} ${4 * s}`} />}
      {draft && (draft.kind === 'rect' || draft.kind === 'box') && (
        <rect
          x={Math.min(draft.pts[0][0], draft.pts[1][0])}
          y={Math.min(draft.pts[0][1], draft.pts[1][1])}
          width={Math.abs(draft.pts[1][0] - draft.pts[0][0])}
          height={Math.abs(draft.pts[1][1] - draft.pts[0][1])}
          fill="rgba(108,71,255,0.12)"
          stroke="#6c47ff"
          strokeWidth={1.5 * s}
          strokeDasharray={`${5 * s} ${3 * s}`}
        />
      )}
      {draft && (draft.kind === 'lasso' || draft.kind === 'polygon') && (
        <>
          <polyline points={draft.pts.map((q) => q.join(',')).join(' ')} fill="rgba(108,71,255,0.12)" stroke="#6c47ff" strokeWidth={1.5 * s} />
          {draft.kind === 'polygon' && draft.pts.slice(0, -1).map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={3.5 * s} fill={i === 0 ? '#6c47ff' : '#fff'} stroke="#6c47ff" strokeWidth={1.5 * s} />)}
        </>
      )}
      {p.markers.map((m, i) => (
        <g key={i} transform={`translate(${m.x} ${m.y})`}>
          <circle r={7 * s} fill={m.kind === 'positive' ? '#16a34a' : m.kind === 'negative' ? '#dc2626' : '#ffffff'} stroke={m.kind === 'sample' ? '#1b1b3a' : '#ffffff'} strokeWidth={2 * s} />
          {m.kind !== 'sample' && <path d={m.kind === 'positive' ? `M${-3.5 * s} 0h${7 * s}M0 ${-3.5 * s}v${7 * s}` : `M${-3.5 * s} 0h${7 * s}`} stroke="#fff" strokeWidth={1.8 * s} />}
          {m.label && (
            <text x={10 * s} y={4 * s} fontSize={11 * s} fontWeight={600} fill="#fff" stroke="#1b1b3a" strokeWidth={3 * s} paintOrder="stroke">
              {m.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );

  const box: React.CSSProperties = { left: view.x, top: view.y, width: W * view.z, height: H * view.z };
  const paneEl = (which: 'main' | 'left' | 'right') => {
    const backdrop = showsBackdrop(which) ? backdropStyle(p.backdrop, p.customBackdrop) : { background: '#ffffff' };
    let content: React.ReactNode;
    if (which === 'left' || (which === 'main' && p.mode === 'original')) content = layer('original');
    else if (which === 'right') content = layer('result');
    else if (p.mode === 'split')
      content = (
        <>
          {layer('original')}
          <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)`, ...backdropStyle(p.backdrop, p.customBackdrop) }}>
            {layer('result')}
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
              if (e.key === 'ArrowLeft') setSplit((v) => Math.max(0, v - 5));
              else if (e.key === 'ArrowRight') setSplit((v) => Math.min(100, v + 5));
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
    else content = layer(resultView);
    return (
      <div data-pane className="relative overflow-hidden min-w-0" style={{ width: side ? pane.w : '100%', height: '100%' }}>
        <div className="absolute shadow-[0_1px_3px_rgba(0,0,0,0.12)]" style={{ ...box, ...backdrop }}>
          {content}
          {p.selection && <SelectionLayer selection={p.selection} />}
          {overlay}
        </div>
        {(which === 'left' || which === 'right') && <span className="absolute top-2 left-2 z-10 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">{which === 'left' ? 'Original' : 'Result'}</span>}
        {which === 'main' && p.mode === 'split' && (
          <>
            <span className="absolute top-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">Original</span>
            <span className="absolute top-2 right-2 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white pointer-events-none">Result</span>
          </>
        )}
      </div>
    );
  };

  const brush = BRUSH_TOOLS.includes(p.tool) && !panning;
  const cursorClass = panning ? 'cursor-grab active:cursor-grabbing' : brush ? 'cursor-none' : p.tool === 'pan' ? 'cursor-grab' : 'cursor-crosshair';
  const btn = 'w-8 h-8 rounded-lg grid place-items-center text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10 transition-colors';

  return (
    <div ref={rootRef} className={cn('absolute inset-0 flex flex-col bg-ft-mist/70 dark:bg-[#111]', full && 'bg-[#f4f3f8]')}>
      <div
        ref={areaRef}
        tabIndex={0}
        role="application"
        aria-label="Image canvas. Scroll or pinch to zoom; hold Space and drag to pan; + and − zoom, 0 fits, 1 shows actual size."
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setCursor(null)}
        onContextMenu={(e) => p.tool === 'point' && e.preventDefault()}
        onDoubleClick={() => (p.tool === 'polygon' ? finishPolygon() : p.tool === 'pan' && setAuto(true))}
        className={cn('relative flex-1 min-h-0 flex gap-2 touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ft-purple/40', cursorClass)}
      >
        {side ? (
          <>
            {paneEl('left')}
            {paneEl('right')}
          </>
        ) : (
          paneEl('main')
        )}
        {brush && cursor && (
          <span
            className="absolute pointer-events-none rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)]"
            style={{ left: cursor.x - p.brushRadius * view.z, top: cursor.y - p.brushRadius * view.z, width: p.brushRadius * view.z * 2, height: p.brushRadius * view.z * 2 }}
            aria-hidden="true"
          />
        )}
      </div>

      {draft?.kind === 'polygon' && (
        <div data-no-pan className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-xl bg-black/75 px-3 py-1.5 text-xs font-medium text-white">
          {Math.max(0, draft.pts.length - 1)} points · click the first point, double-click or press Enter to close · Esc cancels
          <button type="button" className="rounded-md bg-white/15 px-2 py-1 hover:bg-white/25" onClick={finishPolygon}>
            Close shape
          </button>
        </div>
      )}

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

      {p.busy && (
        <div data-no-pan className="absolute top-3 right-3 z-20 flex items-center gap-2 rounded-xl bg-black/75 pl-3 pr-1 py-1 text-xs font-medium text-white" role="status">
          <span className="relative w-20 h-1.5 rounded-full bg-white/25 overflow-hidden">
            {p.progress?.done === null || !p.progress ? (
              <span className="absolute inset-y-0 w-1/3 bg-ft-lime animate-[ftslide_1.1s_ease-in-out_infinite]" />
            ) : (
              <span className="absolute inset-y-0 left-0 bg-ft-lime transition-[width] duration-150" style={{ width: `${Math.round(p.progress.done * 100)}%` }} />
            )}
          </span>
          <span>{p.progress?.label ?? 'Working'}…</span>
          <button type="button" onClick={p.onCancel} className="ml-1 h-7 rounded-lg px-2 inline-flex items-center gap-1 hover:bg-white/15" title="Stop">
            <X className="w-3.5 h-3.5" /> Cancel
          </button>
        </div>
      )}
      <style>{'@keyframes ftslide{0%{left:-33%}100%{left:100%}}'}</style>
    </div>
  );
};
