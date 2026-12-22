'use client';

/*
 * Masks: choose where the selected layer applies.
 *   MaskPanel   – the area (whole photo, box, oval, radial, linear, shape, colour, subject), the
 *                 brush (paint in / erase), and edge controls (invert, grow, soften, strength).
 *   MaskOverlay – sits on the photo: draws the areas, takes brush strokes and colour picks, and
 *                 tints what the layer affects. It builds the mask with the same engine as the
 *                 render, at a small size, so what you see is what you get.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { ColourField } from '@/components/tools/Studio';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { NEW_MASK, buildMask, type MaskShape, type MaskSpec, type Stroke } from '../engine/mask';
import type { Img } from '../engine/types';

export type MaskTool = 'none' | 'rect' | 'ellipse' | 'radial' | 'linear' | 'polygon' | 'color' | 'paint' | 'erase';
export interface Brush {
  size: number; // % of the long side
  hardness: number; // 0–100
  opacity: number; // 0–100
}
export const DEFAULT_BRUSH: Brush = { size: 6, hardness: 50, opacity: 100 };

type Area = MaskShape['kind'];
const AREAS: { value: Area; label: string; title: string }[] = [
  { value: 'all', label: 'All', title: 'The whole photo' },
  { value: 'rect', label: 'Box', title: 'Drag a box on the photo' },
  { value: 'ellipse', label: 'Oval', title: 'Drag an oval on the photo' },
  { value: 'radial', label: 'Radial', title: 'Drag from the centre outwards: strong in the middle, fading out' },
  { value: 'linear', label: 'Linear', title: 'Drag from where the effect is full to where it ends' },
  { value: 'polygon', label: 'Shape', title: 'Click points around an area' },
  { value: 'color', label: 'Colour', title: 'Click a colour on the photo' },
  { value: 'subject', label: 'Subject', title: 'Find the main subject with on-device AI' },
];
const TOOL_FOR: Partial<Record<Area, MaskTool>> = { rect: 'rect', ellipse: 'ellipse', radial: 'radial', linear: 'linear', polygon: 'polygon', color: 'color' };

const DRAW_NOTE: Partial<Record<MaskTool, string>> = {
  rect: 'Drag on the photo to draw the box.',
  ellipse: 'Drag on the photo to draw the oval.',
  radial: 'Drag from the centre outwards.',
  linear: 'Drag from where the effect is full to where it should fade out.',
  polygon: 'Click to add points. Click the first point (or double-click) to finish. Esc cancels.',
  color: 'Click the colour you want on the photo.',
  paint: 'Paint on the photo to add the effect.',
  erase: 'Paint on the photo to remove the effect.',
};

export interface SubjectState {
  state: 'idle' | 'working' | 'ready' | 'error';
  progress: number;
  note: string;
}

export const MaskPanel = ({
  mask,
  onChange,
  tool,
  onTool,
  brush,
  onBrush,
  subject,
  onFindSubject,
  show,
  onShow,
}: {
  mask: MaskSpec | null | undefined;
  onChange: (m: MaskSpec | null) => void;
  tool: MaskTool;
  onTool: (t: MaskTool) => void;
  brush: Brush;
  onBrush: (b: Brush) => void;
  subject: SubjectState;
  onFindSubject: () => void;
  show: boolean;
  onShow: (v: boolean) => void;
}) => {
  const m = mask ?? NEW_MASK;
  const set = (patch: Partial<MaskSpec>) => onChange({ ...m, ...patch });
  const area = m.shape.kind;
  const pickArea = (a: Area) => {
    if (a === 'all') {
      set({ shape: { kind: 'all' } });
      onTool('none');
    } else if (a === 'subject') {
      set({ shape: { kind: 'subject' } });
      onTool('none');
      if (subject.state !== 'ready') onFindSubject();
    } else if (a === 'color') {
      if (area !== 'color') set({ shape: { kind: 'color', color: '#808080', tolerance: 12, softness: 8 } });
      onTool('color');
    } else onTool(TOOL_FOR[a]!);
  };
  // the chosen area button: a tool being drawn shows as chosen even before the first drag
  const shownArea: Area = tool !== 'none' && tool !== 'paint' && tool !== 'erase' ? (Object.entries(TOOL_FOR).find(([, t]) => t === tool)?.[0] as Area) : area;
  const brushMode = tool === 'paint' || tool === 'erase' ? tool : 'off';

  return (
    <div>
      <Choice label="Area" value={shownArea} onChange={pickArea} options={AREAS} cols={3} />
      {DRAW_NOTE[tool] && <Note>{DRAW_NOTE[tool]}</Note>}
      {area === 'color' && m.shape.kind === 'color' && (
        <div className="pt-2">
          <ColourField id="mask-colour" label="Colour" value={m.shape.color} onChange={(color) => m.shape.kind === 'color' && set({ shape: { ...m.shape, color } })} />
          <RangeField id="mask-tolerance" label="Range" value={m.shape.tolerance} min={1} max={60} onChange={(tolerance) => m.shape.kind === 'color' && set({ shape: { ...m.shape, tolerance } })} hint="How different a colour can be and still count." />
          <RangeField id="mask-softness" label="Blend edges" value={m.shape.softness} min={0} max={40} onChange={(softness) => m.shape.kind === 'color' && set({ shape: { ...m.shape, softness } })} hint="Fades the effect out on colours just outside the range." />
        </div>
      )}
      {area === 'radial' && m.shape.kind === 'radial' && (
        <RangeField id="mask-inner" label="Solid centre" value={Math.round(m.shape.inner * 100)} min={0} max={95} unit="%" onChange={(v) => m.shape.kind === 'radial' && set({ shape: { ...m.shape, inner: v / 100 } })} hint="How much of the middle gets the full effect before it starts to fade." />
      )}
      {area === 'subject' && (
        <div className="pt-1">
          {subject.state === 'working' ? (
            <div className="flex items-center gap-2 py-2 text-[13px] text-gray-600 dark:text-gray-300" role="status">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {subject.note}
                {subject.progress > 0 && subject.progress < 1 ? ` ${Math.round(subject.progress * 100)}%` : ''}
              </span>
            </div>
          ) : (
            <Note tone={subject.state === 'error' ? 'error' : 'info'}>{subject.note || 'The subject is found on your device. Nothing is uploaded.'}</Note>
          )}
        </div>
      )}

      <Choice
        label="Brush"
        value={brushMode}
        onChange={(v) => onTool(v === 'off' ? 'none' : v)}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'paint', label: 'Paint in', title: 'Paint where the effect should show' },
          { value: 'erase', label: 'Erase', title: 'Paint where the effect should not show' },
        ]}
        cols={3}
      />
      {brushMode !== 'off' && (
        <>
          <RangeField id="brush-size" label="Size" value={brush.size} min={1} max={30} unit="%" onChange={(size) => onBrush({ ...brush, size })} />
          <RangeField id="brush-hardness" label="Hard edge" value={brush.hardness} min={0} max={100} unit="%" onChange={(hardness) => onBrush({ ...brush, hardness })} />
          <RangeField id="brush-strength" label="Strength" value={brush.opacity} min={5} max={100} unit="%" onChange={(opacity) => onBrush({ ...brush, opacity })} />
        </>
      )}
      {m.strokes.length > 0 && (
        <button type="button" onClick={() => set({ strokes: [] })} className={cn(toolbarSecondary, 'mt-1 mb-2 w-full')}>
          Clear brush strokes ({m.strokes.length})
        </button>
      )}

      <div className="mt-2 border-t border-gray-100 dark:border-white/10 pt-1">
        <Toggle label="Invert" checked={m.invert} onChange={(invert) => set({ invert })} hint="Swap the areas: the effect goes everywhere except where you chose." />
        <RangeField id="mask-feather" label="Soft edge" value={m.feather} min={0} max={100} onChange={(feather) => set({ feather })} hint="Blurs the edge of the area so the effect fades in." />
        <RangeField id="mask-expand" label="Grow or shrink" value={m.expand} min={-40} max={40} onChange={(expand) => set({ expand })} hint="Moves the edge outwards (more) or inwards (less) to tidy the outline." />
        <RangeField id="mask-opacity" label="Mask strength" value={Math.round(m.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => set({ opacity: v / 100 })} />
        <Toggle label="Show the area" checked={show} onChange={onShow} hint="Tints the part of the photo this layer changes." />
      </div>
      {mask && (
        <button
          type="button"
          onClick={() => {
            onChange(null);
            onTool('none');
          }}
          className={cn(toolbarSecondary, 'mt-2 w-full')}
        >
          Remove mask
        </button>
      )}
    </div>
  );
};

/* ---------- on the photo ---------- */

type Pt = [number, number];
const MASK_SIDE = 420;

export const MaskOverlay = ({
  mask,
  tool,
  brush,
  show,
  source,
  subject,
  aspect,
  onShape,
  onStroke,
  onPick,
  onDone,
}: {
  mask: MaskSpec | null | undefined;
  tool: MaskTool;
  brush: Brush;
  show: boolean;
  /** A small copy of the original photo, for colour masks and colour picks. */
  source: Img | null;
  subject: { data: Uint8Array; width: number; height: number } | null;
  /** Photo width ÷ height. */
  aspect: number;
  onShape: (s: MaskShape) => void;
  onStroke: (s: Stroke) => void;
  onPick: (hex: string) => void;
  /** A one-shot area was drawn: the tool can go back to none. */
  onDone: () => void;
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<{ a: Pt; b: Pt } | null>(null);
  const [poly, setPoly] = useState<Pt[]>([]);
  const [line, setLine] = useState<Pt[] | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const w = aspect >= 1 ? MASK_SIDE : Math.max(1, Math.round(MASK_SIDE * aspect));
  const h = aspect >= 1 ? Math.max(1, Math.round(MASK_SIDE / aspect)) : MASK_SIDE;
  const maskKey = JSON.stringify(mask ?? null);

  // the tint: built with the render engine, at a small size
  const plane = useMemo(() => {
    if (!mask || !show) return null;
    const ctx = source ? { img: source, subject } : undefined;
    return buildMask(JSON.parse(maskKey) as MaskSpec, w, h, ctx);
    // maskKey stands for mask
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maskKey, show, source, subject, w, h]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, w, h);
    if (!plane) return;
    const im = g.createImageData(w, h);
    for (let i = 0; i < plane.length; i++) {
      im.data[i * 4] = 91;
      im.data[i * 4 + 1] = 43;
      im.data[i * 4 + 2] = 224;
      im.data[i * 4 + 3] = Math.round(plane[i] * 110);
    }
    g.putImageData(im, 0, 0);
  }, [plane, w, h]);

  // Esc cancels a shape being drawn
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPoly([]);
        setDraft(null);
        setLine(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const active = tool !== 'none';
  const at = (e: React.PointerEvent | React.MouseEvent): Pt => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const finishPoly = (pts: Pt[]) => {
    if (pts.length >= 3) {
      onShape({ kind: 'polygon', points: pts });
      onDone();
    }
    setPoly([]);
  };
  const shapeFrom = (a: Pt, b: Pt): MaskShape | null => {
    const dx = Math.abs(b[0] - a[0]);
    const dy = Math.abs(b[1] - a[1]);
    if (tool === 'rect') return dx > 0.005 && dy > 0.005 ? { kind: 'rect', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: dx, h: dy } : null;
    if (tool === 'ellipse') return dx > 0.005 && dy > 0.005 ? { kind: 'ellipse', cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, rx: dx / 2, ry: dy / 2 } : null;
    if (tool === 'radial') {
      // a circle on the photo, whatever its shape
      const r = Math.hypot(dx * aspect, dy);
      if (r < 0.01) return null;
      const inner = mask?.shape.kind === 'radial' ? mask.shape.inner : 0.35;
      return { kind: 'radial', cx: a[0], cy: a[1], rx: r / aspect, ry: r, inner };
    }
    if (tool === 'linear') return Math.hypot(dx, dy) > 0.01 ? { kind: 'linear', x0: a[0], y0: a[1], x1: b[0], y1: b[1] } : null;
    return null;
  };

  const down = (e: React.PointerEvent) => {
    if (!active || (e.button !== 0 && e.pointerType === 'mouse')) return;
    e.stopPropagation();
    e.preventDefault();
    const p = at(e);
    if (tool === 'color') {
      if (!source) return;
      const x = Math.min(source.width - 1, Math.floor(p[0] * source.width));
      const y = Math.min(source.height - 1, Math.floor(p[1] * source.height));
      const i = (y * source.width + x) * 4;
      onPick('#' + [source.data[i], source.data[i + 1], source.data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
      return;
    }
    if (tool === 'polygon') {
      const first = poly[0];
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      if (first && poly.length >= 3 && Math.hypot((p[0] - first[0]) * r.width, (p[1] - first[1]) * r.height) < 12) finishPoly(poly);
      else setPoly([...poly, p]);
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (tool === 'paint' || tool === 'erase') setLine([p]);
    else setDraft({ a: p, b: p });
  };
  const move = (e: React.PointerEvent) => {
    if (!active) return;
    const p = at(e);
    setHover(p);
    if (line) setLine([...line, p]);
    else if (draft) setDraft({ ...draft, b: p });
  };
  const up = () => {
    if (line) {
      onStroke({ mode: tool === 'erase' ? 'erase' : 'paint', size: brush.size / 100, hardness: brush.hardness / 100, opacity: brush.opacity / 100, points: thin(line) });
      setLine(null);
    } else if (draft) {
      const s = shapeFrom(draft.a, draft.b);
      if (s) {
        onShape(s);
        onDone();
      }
      setDraft(null);
    }
  };

  const outline = draft ? shapeFrom(draft.a, draft.b) : mask && tool !== 'paint' && tool !== 'erase' ? mask.shape : null;
  const brushPx = (brush.size / 100) * 100; // % of the long side
  const brushW = aspect >= 1 ? brushPx : brushPx * aspect;

  return (
    <div
      className={cn('absolute inset-0', active ? 'touch-none' : 'pointer-events-none', tool === 'paint' || tool === 'erase' ? 'cursor-none' : active && 'cursor-crosshair')}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => {
        if (tool !== 'polygon') return;
        e.stopPropagation();
        finishPoly(poly);
      }}
    >
      <canvas ref={canvas} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible" aria-hidden>
        {outline && <Outline shape={outline} />}
        {poly.length > 0 && (
          <>
            <polyline points={[...poly, ...(hover ? [hover] : [])].map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} fill="none" stroke="#5b2be0" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            {poly.map(([x, y], i) => (
              <ellipse key={i} cx={x * 100} cy={y * 100} rx={0.8 / Math.max(1, aspect)} ry={0.8 * Math.min(1, aspect)} fill={i === 0 ? '#5b2be0' : 'white'} stroke="#5b2be0" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            ))}
          </>
        )}
        {line && line.length > 1 && (
          <polyline
            points={line.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
            fill="none"
            stroke={tool === 'erase' ? 'rgba(255,255,255,0.55)' : 'rgba(91,43,224,0.45)'}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            style={{ strokeWidth: `${brushW}cqw` }}
          />
        )}
      </svg>
      {(tool === 'paint' || tool === 'erase') && hover && (
        <span
          className="pointer-events-none absolute rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${hover[0] * 100}%`, top: `${hover[1] * 100}%`, width: `${brushW}cqw`, height: `${brushW}cqw` }}
        />
      )}
    </div>
  );
};

/** Drops points closer than about half a percent, so long strokes stay small in history and presets. */
const thin = (pts: Pt[]): Pt[] => {
  const out: Pt[] = [pts[0]];
  for (const p of pts.slice(1)) {
    const q = out[out.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.004) out.push([+p[0].toFixed(4), +p[1].toFixed(4)]);
  }
  if (out.length === 1 && pts.length > 1) out.push(pts[pts.length - 1]);
  return out;
};

const Outline = ({ shape }: { shape: MaskShape }) => {
  const s = { fill: 'none', stroke: '#5b2be0', strokeWidth: 2, vectorEffect: 'non-scaling-stroke' as const };
  const dash = { ...s, strokeDasharray: '5 4', stroke: 'white' };
  switch (shape.kind) {
    case 'rect':
      return (
        <>
          <rect x={shape.x * 100} y={shape.y * 100} width={shape.w * 100} height={shape.h * 100} {...s} />
          <rect x={shape.x * 100} y={shape.y * 100} width={shape.w * 100} height={shape.h * 100} {...dash} />
        </>
      );
    case 'ellipse':
      return (
        <>
          <ellipse cx={shape.cx * 100} cy={shape.cy * 100} rx={shape.rx * 100} ry={shape.ry * 100} {...s} />
          <ellipse cx={shape.cx * 100} cy={shape.cy * 100} rx={shape.rx * 100} ry={shape.ry * 100} {...dash} />
        </>
      );
    case 'radial':
      return (
        <>
          <ellipse cx={shape.cx * 100} cy={shape.cy * 100} rx={shape.rx * 100} ry={shape.ry * 100} {...s} />
          <ellipse cx={shape.cx * 100} cy={shape.cy * 100} rx={shape.rx * shape.inner * 100} ry={shape.ry * shape.inner * 100} {...dash} />
        </>
      );
    case 'linear': {
      // lines across the photo at the start (full effect) and end (no effect), at right angles to the drag
      const dx = shape.x1 - shape.x0;
      const dy = shape.y1 - shape.y0;
      const k = 3 / Math.max(1e-6, Math.hypot(dx, dy));
      const across = (x: number, y: number) => ({ x1: (x - dy * k) * 100, y1: (y + dx * k) * 100, x2: (x + dy * k) * 100, y2: (y - dx * k) * 100 });
      return (
        <>
          <line {...across(shape.x0, shape.y0)} {...s} />
          <line {...across(shape.x1, shape.y1)} {...dash} />
          <line x1={shape.x0 * 100} y1={shape.y0 * 100} x2={shape.x1 * 100} y2={shape.y1 * 100} {...s} strokeDasharray="2 3" />
        </>
      );
    }
    case 'polygon':
      return shape.points.length ? <polygon points={shape.points.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} {...s} /> : null;
    default:
      return null;
  }
};
