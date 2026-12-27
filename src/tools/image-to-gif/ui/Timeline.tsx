'use client';

/*
 * Frame timeline: thumbnails with their durations, click / Shift / Ctrl(⌘) selection, drag to
 * reorder the selected frames (mouse or touch), a time ruler to scrub, and card zoom.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Copy, FlipHorizontal2, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import { transitionName, type Transition } from '../core/transitions';

export interface TimelineFrame {
  id: string;
  asset: string;
  duration: number;
  transition?: Transition;
}

const iconBtn = 'w-8 h-8 grid place-items-center rounded-lg text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/10 disabled:opacity-40 disabled:pointer-events-none';
const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s` : `${Math.round(ms)}ms`);

export const Timeline = ({
  frames,
  thumbs,
  selected,
  current,
  onSelect,
  onCurrent,
  onMove,
  onDuplicate,
  onDelete,
  onReverse,
  onAdd,
  onTransition,
}: {
  frames: TimelineFrame[];
  thumbs: Record<string, string>;
  selected: Set<string>;
  current: number;
  onSelect: (ids: Set<string>) => void;
  onCurrent: (index: number) => void;
  /** Move the selected frames so they start at this index (in the list without them). */
  onMove: (ids: string[], to: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReverse: () => void;
  onAdd: () => void;
  /** Clicked a transition marker (after frame i). */
  onTransition?: (i: number) => void;
}) => {
  const [zoom, setZoom] = useState(84);
  const strip = useRef<HTMLDivElement>(null);
  const anchor = useRef<number>(0);
  const drag = useRef<{ x: number; ids: string[]; started: boolean } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const total = frames.reduce((a, f) => a + f.duration, 0);

  // keep the current frame in view
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>(`[data-index="${current}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  const click = (e: React.MouseEvent | React.PointerEvent, i: number) => {
    const id = frames[i].id;
    if (e.shiftKey) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)];
      onSelect(new Set(frames.slice(a, b + 1).map((f) => f.id)));
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelect(next);
      anchor.current = i;
    } else {
      onSelect(new Set([id]));
      anchor.current = i;
    }
    onCurrent(i);
  };

  /** Index to drop at, from the pointer's x over the cards. */
  const indexAt = (clientX: number) => {
    const cards = [...(strip.current?.querySelectorAll<HTMLElement>('[data-index]') ?? [])];
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (clientX < r.left + r.width / 2) return Number(c.dataset.index);
    }
    return frames.length;
  };

  const down = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return;
    const id = frames[i].id;
    // dragging an unselected card drags just that card
    const ids = selected.has(id) && !e.shiftKey && !e.metaKey && !e.ctrlKey ? frames.filter((f) => selected.has(f.id)).map((f) => f.id) : [id];
    drag.current = { x: e.clientX, ids, started: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.started && Math.abs(e.clientX - d.x) > 6) d.started = true;
    if (d.started) {
      setDropAt(indexAt(e.clientX));
      // auto-scroll near the edges
      const r = strip.current!.getBoundingClientRect();
      if (e.clientX < r.left + 40) strip.current!.scrollLeft -= 12;
      if (e.clientX > r.right - 40) strip.current!.scrollLeft += 12;
    }
  };
  const up = (e: React.PointerEvent, i: number) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.started) return click(e, i);
    const at = indexAt(e.clientX);
    setDropAt(null);
    // convert to an index in the list without the dragged frames
    const before = frames.slice(0, at).filter((f) => d.ids.includes(f.id)).length;
    onMove(d.ids, at - before);
  };

  /* ruler: drag to scrub through time */
  const scrub = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * total;
    let acc = 0;
    for (let i = 0; i < frames.length; i++) {
      acc += frames[i].duration;
      if (t < acc || i === frames.length - 1) {
        onCurrent(i);
        break;
      }
    }
  };
  const before = frames.slice(0, current).reduce((a, f) => a + f.duration, 0);

  return (
    <div className="border-t border-gray-100 dark:border-white/10 bg-white dark:bg-[#0b0b0b]">
      <div className="flex items-center gap-1 px-2 sm:px-3 pt-2">
        <span className="mr-auto pl-1 text-[13px] text-gray-500 dark:text-gray-400 tabular-nums">
          {selected.size > 1 ? `${selected.size} selected · ` : ''}
          {frames.length} frame{frames.length === 1 ? '' : 's'} · {fmt(total)}
        </span>
        <button type="button" className={iconBtn} onClick={onDuplicate} disabled={!selected.size} title="Duplicate (Ctrl+D)" aria-label="Duplicate selected frames">
          <Copy className="w-4 h-4" />
        </button>
        <button type="button" className={iconBtn} onClick={onReverse} disabled={frames.length < 2} title={selected.size > 1 ? 'Reverse the selected frames' : 'Reverse all frames'} aria-label="Reverse frame order">
          <FlipHorizontal2 className="w-4 h-4" />
        </button>
        <button type="button" className={iconBtn} onClick={onDelete} disabled={!selected.size} title="Delete (Del)" aria-label="Delete selected frames">
          <Trash2 className="w-4 h-4" />
        </button>
        <span className="mx-1 h-5 w-px bg-gray-200 dark:bg-white/10" aria-hidden="true" />
        <button type="button" className={iconBtn} onClick={() => setZoom((z) => Math.max(52, z - 16))} title="Smaller frames" aria-label="Smaller frames">
          <ZoomOut className="w-4 h-4" />
        </button>
        <button type="button" className={iconBtn} onClick={() => setZoom((z) => Math.min(164, z + 16))} title="Bigger frames" aria-label="Bigger frames">
          <ZoomIn className="w-4 h-4" />
        </button>
      </div>

      {/* time ruler: each frame's share of the time; drag to scrub */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Scrub through the animation"
        aria-valuemin={0}
        aria-valuemax={frames.length - 1}
        aria-valuenow={current}
        aria-valuetext={`Frame ${current + 1} of ${frames.length}`}
        className="relative mx-3 mt-2 h-3 rounded-full bg-ft-mist dark:bg-white/10 cursor-pointer touch-none overflow-hidden"
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          scrub(e);
        }}
        onPointerMove={(e) => (e.currentTarget as Element).hasPointerCapture(e.pointerId) && scrub(e)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') onCurrent(Math.max(0, current - 1));
          if (e.key === 'ArrowRight') onCurrent(Math.min(frames.length - 1, current + 1));
        }}
      >
        <span className="absolute inset-y-0 left-0 bg-ft-purple/25" style={{ width: `${total ? ((before + (frames[current]?.duration ?? 0)) / total) * 100 : 0}%` }} />
        <span className="absolute inset-y-0 w-0.5 bg-ft-purple" style={{ left: `${total ? (before / total) * 100 : 0}%` }} />
      </div>

      <div ref={strip} role="listbox" aria-label="Frames" aria-multiselectable="true" className="flex gap-2 overflow-x-auto px-3 pt-2 pb-3 [scrollbar-width:thin]">
        {frames.map((f, i) => {
          const sel = selected.has(f.id);
          return (
            <React.Fragment key={f.id}>
              {dropAt === i && <span className="w-1 shrink-0 rounded-full bg-ft-purple" aria-hidden="true" />}
              <div
                data-index={i}
                role="option"
                aria-selected={sel}
                tabIndex={i === current ? 0 : -1}
                onPointerDown={(e) => down(e, i)}
                onPointerMove={move}
                onPointerUp={(e) => up(e, i)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && click(e as unknown as React.MouseEvent, i)}
                className={cn(
                  'relative shrink-0 rounded-xl border-[1.5px] overflow-hidden select-none touch-pan-x cursor-grab active:cursor-grabbing transition-colors',
                  sel ? 'border-ft-purple ring-2 ring-ft-purple/20' : 'border-gray-200 dark:border-white/10 hover:border-gray-400',
                  i === current && !sel && 'border-ft-ink dark:border-white',
                )}
                style={{ width: zoom }}
              >
                <span className="block bg-[length:12px_12px] bg-[conic-gradient(#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)] dark:bg-[conic-gradient(#222_25%,#2a2a2a_0_50%,#222_0_75%,#2a2a2a_0)]" style={{ height: zoom * 0.66 }}>
                  {thumbs[f.asset] && <img src={thumbs[f.asset]} alt="" draggable={false} className="w-full h-full object-contain pointer-events-none" />}
                </span>
                <span className="flex items-center justify-between px-1.5 py-1 text-[11px] tabular-nums text-gray-600 dark:text-gray-300">
                  <span className={cn(i === current && 'font-semibold text-ft-ink dark:text-white')}>{i + 1}</span>
                  <span>{fmt(f.duration)}</span>
                </span>
              </div>
              {f.transition && (
                <span className="relative w-0 -mx-1 self-center z-10" style={{ marginTop: -26 }}>
                  <button
                    type="button"
                    onClick={() => onTransition?.(i)}
                    title={`${i === frames.length - 1 ? 'Back to the first frame' : 'Transition'}: ${transitionName(f.transition.kind)}, ${(f.transition.ms / 1000).toFixed(1)} s`}
                    aria-label={`Transition after frame ${i + 1}: ${transitionName(f.transition.kind)}`}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-ft-purple text-white grid place-items-center ring-2 ring-white dark:ring-[#0b0b0b] hover:scale-110 transition-transform"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                  </button>
                </span>
              )}
            </React.Fragment>
          );
        })}
        {dropAt === frames.length && <span className="w-1 shrink-0 rounded-full bg-ft-purple" aria-hidden="true" />}
        <button type="button" onClick={onAdd} className="shrink-0 rounded-xl border-[1.5px] border-dashed border-gray-300 dark:border-white/20 grid place-items-center text-gray-500 hover:border-ft-purple hover:text-ft-purple" style={{ width: zoom, height: zoom * 0.66 + 26 }} aria-label="Add frames" title="Add frames">
          <Plus className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
