'use client';

/*
 * The palette as big colour columns (rows on phones): click to pick, lock, copy, duplicate,
 * delete, drag the grip to reorder, and "+" between two colours to add the colour halfway.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, CopyPlus, GripVertical, Lock, LockOpen, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { bestText, WHITE } from '../engine/contrast';
import { cssColor, nearestName, toHex } from '../engine/format';
import type { Color } from '../engine/spaces';

export interface Swatch {
  id: string;
  color: Color;
  locked: boolean;
}

const btn = 'w-9 h-9 grid place-items-center rounded-xl transition-colors';

export const PaletteStrip = ({
  swatches,
  selected,
  onSelect,
  onLock,
  onCopy,
  onDuplicate,
  onDelete,
  onMove,
  onInsert,
  copied,
  roles,
}: {
  swatches: Swatch[];
  selected: string | null;
  onSelect: (id: string) => void;
  onLock: (id: string) => void;
  onCopy: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  /** Move a colour to a new index. */
  onMove: (id: string, to: number) => void;
  /** Add the colour halfway between index i − 1 and i. */
  onInsert: (i: number) => void;
  copied: string | null;
  /** Optional role label per swatch id (from the preview roles). */
  roles?: Record<string, string>;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);
  const drag = useRef<{ id: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setVertical(el.clientWidth < 560));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const indexAt = (x: number, y: number) => {
    const cols = [...(box.current?.querySelectorAll<HTMLElement>('[data-swatch]') ?? [])];
    for (let i = 0; i < cols.length; i++) {
      const r = cols[i].getBoundingClientRect();
      if (vertical ? y < r.bottom : x < r.right) return i;
    }
    return cols.length - 1;
  };

  return (
    <div ref={box} className={cn('absolute inset-0 flex overflow-hidden rounded-[6px]', vertical ? 'flex-col' : 'flex-row')}>
      {swatches.map((s, i) => {
        const ink = bestText(s.color);
        const light = ink === WHITE;
        const hex = toHex(s.color, false).toUpperCase();
        const on = s.id === selected;
        const iconCls = cn(btn, light ? 'text-white/85 hover:bg-white/15' : 'text-black/70 hover:bg-black/10');
        return (
          <div
            key={s.id}
            data-swatch
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={`Colour ${i + 1}: ${hex}${s.locked ? ', locked' : ''}`}
            onClick={() => onSelect(s.id)}
            onKeyDown={(e) => e.key === 'Enter' && onSelect(s.id)}
            className={cn('group relative flex-1 min-w-0 min-h-0 flex outline-none transition-[flex] duration-200', vertical ? 'flex-row items-center px-4' : 'flex-col justify-end pb-6 px-3', on && (vertical ? 'flex-[1.35]' : 'flex-[1.25]'), dragging === s.id && 'opacity-80')}
            style={{ background: cssColor(s.color), color: light ? '#fff' : '#16151f' }}
          >
            {s.color.alpha < 1 && <span aria-hidden="true" className="absolute inset-0 -z-10 bg-[length:16px_16px] bg-[conic-gradient(#ddd_25%,#fff_0_50%,#ddd_0_75%,#fff_0)]" />}
            {on && <span aria-hidden="true" className={cn('absolute rounded-full', vertical ? 'left-1.5 top-1/2 -translate-y-1/2 w-1 h-8' : 'top-3 left-1/2 -translate-x-1/2 h-1 w-8', light ? 'bg-white/80' : 'bg-black/60')} />}

            {/* tools */}
            <div className={cn('flex gap-0.5 transition-opacity', vertical ? 'order-2 ml-auto' : 'flex-col items-center mx-auto mb-auto mt-[30%]', on || s.locked ? 'opacity-100' : 'opacity-100 sm:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}>
              <button type="button" className={cn(iconCls, s.locked && (light ? 'bg-white/20' : 'bg-black/10'))} onClick={(e) => (e.stopPropagation(), onLock(s.id))} aria-pressed={s.locked} aria-label={s.locked ? 'Unlock' : 'Lock'} title={s.locked ? 'Unlock (L)' : 'Lock: keep it when generating (L)'}>
                {s.locked ? <Lock className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />}
              </button>
              {(on || !vertical) && (
                <>
                  <button type="button" className={iconCls} onClick={(e) => (e.stopPropagation(), onCopy(s.id))} aria-label="Copy HEX" title="Copy HEX (C)">
                    {copied === s.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <button type="button" className={iconCls} onClick={(e) => (e.stopPropagation(), onDuplicate(s.id))} aria-label="Duplicate" title="Duplicate">
                    <CopyPlus className="w-4 h-4" />
                  </button>
                  <button type="button" className={iconCls} onClick={(e) => (e.stopPropagation(), onDelete(s.id))} disabled={swatches.length <= 2} aria-label="Delete" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <span
                role="button"
                tabIndex={-1}
                aria-label="Drag to move"
                title="Drag to move"
                className={cn(iconCls, 'cursor-grab active:cursor-grabbing touch-none')}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  drag.current = { id: s.id };
                  setDragging(s.id);
                  (e.currentTarget as Element).setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!drag.current) return;
                  const to = indexAt(e.clientX, e.clientY);
                  if (to !== swatches.findIndex((x) => x.id === drag.current!.id)) onMove(drag.current.id, to);
                }}
                onPointerUp={() => {
                  drag.current = null;
                  setDragging(null);
                }}
              >
                <GripVertical className={cn('w-4 h-4', !vertical && 'rotate-90')} />
              </span>
            </div>

            {/* label */}
            <div className={cn('min-w-0', vertical ? 'order-1' : 'text-center')}>
              <div className="font-mono text-[15px] sm:text-[17px] font-semibold tracking-tight">{hex}</div>
              <div className={cn('text-[12px] truncate', light ? 'text-white/70' : 'text-black/55')}>{roles?.[s.id] ?? nearestName(s.color).name}</div>
            </div>

            {/* add between */}
            {i > 0 && (
              <button
                type="button"
                onClick={(e) => (e.stopPropagation(), onInsert(i))}
                aria-label={`Add a colour between ${i} and ${i + 1}`}
                title="Add the colour halfway between these two"
                className={cn('absolute z-10 w-8 h-8 rounded-full bg-white text-ft-ink ring-1 ring-black/10 grid place-items-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity', vertical ? 'left-1/2 -top-4 -translate-x-1/2' : '-left-4 top-1/2 -translate-y-1/2')}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
