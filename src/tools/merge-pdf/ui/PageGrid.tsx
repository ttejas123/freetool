'use client';

/*
 * The page organiser: every page of the result as a thumbnail.
 *   click selects, Shift+click selects a run, Ctrl/⌘+click adds or removes one;
 *   drag moves the selected pages (mouse, pen or touch); Alt+←/→ moves them with the keyboard.
 * Thumbnails are rendered by PDF.js only when a card scrolls into view.
 */
import React, { useEffect, useRef, useState } from 'react';
import { FileImage, Lock } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { cn } from '@/lib/utils';
import type { PageItem } from '../engine/types';
import { pageSize, thumb } from './pdf';

export interface SourceView {
  id: string;
  name: string;
  kind: 'pdf' | 'image';
  /** Object URL of an image source. */
  url?: string;
  width?: number;
  height?: number;
  locked?: boolean;
}

const THUMB_PX = 260;
const sizes = new Map<string, { w: number; h: number }>();

const Thumb = ({ item, source, doc, onSize }: { item: PageItem; source?: SourceView; doc?: PDFDocumentProxy; onSize: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const key = item.kind === 'page' ? `${item.src}:${item.index}` : '';
  useEffect(() => {
    if (item.kind !== 'page' || !doc) return;
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        if (!sizes.has(key))
          void pageSize(doc, item.index).then((s) => {
            sizes.set(key, { w: s.width, h: s.height });
            if (live) onSize();
          });
        void thumb(key, doc, item.index, THUMB_PX).then(
          (u) => live && setUrl(u),
          () => {},
        );
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
    // the page identity is in `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, doc]);

  // the page's own shape (after its own rotation), then the user's turn on top
  const base = item.kind === 'blank' ? { w: item.width, h: item.height } : item.kind === 'image' ? { w: source?.width ?? 3, h: source?.height ?? 4 } : (sizes.get(key) ?? { w: 612, h: 792 });
  const turned = item.rotate % 180 !== 0;
  const va = turned ? base.h / base.w : base.w / base.h; // aspect as shown
  const src = item.kind === 'image' ? source?.url : item.kind === 'page' ? url : null;
  return (
    <div ref={ref} className="relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-gray-200 dark:ring-white/15" style={{ aspectRatio: String(va) }}>
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute left-1/2 top-1/2 max-w-none object-fill"
          style={{
            width: turned ? `${(1 / va) * 100}%` : '100%',
            height: turned ? `${va * 100}%` : '100%',
            transform: `translate(-50%, -50%) rotate(${item.rotate}deg)`,
          }}
        />
      ) : item.kind === 'page' ? (
        <span className="absolute inset-0 animate-pulse bg-ft-mist dark:bg-white/5" />
      ) : null}
      {source?.locked && (
        <span title="Encrypted file: this page is added as an image" className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-white/90 text-gray-600">
          <Lock className="h-3.5 w-3.5" />
        </span>
      )}
      {item.kind === 'image' && (
        <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-white/90 text-gray-600" title="Image page">
          <FileImage className="h-3.5 w-3.5" />
        </span>
      )}
    </div>
  );
};

export const PageGrid = ({
  pages,
  sources,
  docs,
  selected,
  sectionAt,
  size,
  onSelect,
  onMove,
  onNudge,
}: {
  pages: PageItem[];
  sources: Map<string, SourceView>;
  docs: Map<string, PDFDocumentProxy>;
  selected: Set<string>;
  /** Section title by the uid of the page it starts at. */
  sectionAt: Map<string, string>;
  /** Card width, px. */
  size: number;
  onSelect: (uid: string, how: 'only' | 'toggle' | 'range') => void;
  /** Moves the given pages so they start at index `to` of the list without them. */
  onMove: (uids: string[], to: number) => void;
  onNudge: (dir: -1 | 1) => void;
}) => {
  const scroller = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const press = useRef<{ uid: string; x: number; y: number; id: number } | null>(null);
  type Drag = { uids: string[]; drop: number; x: number; y: number } | null;
  const [drag, setDragState] = useState<Drag>(null);
  // the window listeners read the latest drag from here
  const dragRef = useRef<Drag>(null);
  const setDrag = (d: Drag) => {
    dragRef.current = d;
    setDragState(d);
  };
  const justDragged = useRef(false);
  const [, setSizesSeen] = useState(0);

  // which gap the pointer is over: before card i (0…n)
  const dropIndex = (x: number, y: number) => {
    let best = pages.length;
    let bestD = Infinity;
    pages.forEach((p, i) => {
      const el = cards.current.get(p.uid);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot((x - cx) / r.width, (y - cy) / r.height);
      if (d < bestD) {
        bestD = d;
        best = x > cx ? i + 1 : i;
      }
    });
    return best;
  };

  useEffect(() => {
    let raf = 0;
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id) return;
      if (!dragRef.current && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8) return;
      const uids = dragRef.current?.uids ?? (selected.has(p.uid) ? pages.filter((x) => selected.has(x.uid)).map((x) => x.uid) : [p.uid]);
      if (!dragRef.current && !selected.has(p.uid)) onSelect(p.uid, 'only');
      setDrag({ uids, drop: dropIndex(e.clientX, e.clientY), x: e.clientX, y: e.clientY });
      // scroll when near the top or bottom edge
      cancelAnimationFrame(raf);
      const sc = scroller.current;
      if (!sc) return;
      const r = sc.getBoundingClientRect();
      const edge = 56;
      const v = e.clientY < r.top + edge ? -1 : e.clientY > r.bottom - edge ? 1 : 0;
      if (v) {
        const step = () => {
          sc.scrollTop += v * 14;
          raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }
    };
    const up = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id) return;
      press.current = null;
      cancelAnimationFrame(raf);
      const d = dragRef.current;
      if (d) {
        justDragged.current = true;
        // the drop index counts the dragged pages too: convert to the list without them
        const before = pages.slice(0, d.drop).filter((x) => !d.uids.includes(x.uid)).length;
        onMove(d.uids, before);
        setDrag(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  return (
    <div ref={scroller} className={cn('absolute inset-0 overflow-y-auto overscroll-contain p-4 sm:p-6', drag && 'cursor-grabbing select-none')}>
      <ol aria-label="Pages of the merged PDF" className="grid gap-x-4 gap-y-5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}>
        {pages.map((p, i) => {
          const on = selected.has(p.uid);
          const source = p.kind === 'blank' ? undefined : sources.get(p.src);
          const doc = p.kind === 'page' ? docs.get(p.src) : undefined;
          const where = p.kind === 'page' ? `${source?.name ?? ''} · p${p.index + 1}` : p.kind === 'image' ? (source?.name ?? 'Image') : 'Blank page';
          const section = sectionAt.get(p.uid);
          const dragging = drag?.uids.includes(p.uid);
          return (
            <li key={p.uid} className="relative min-w-0">
              {drag && drag.drop === i && <span aria-hidden className="absolute -left-2.5 top-0 bottom-6 w-1 rounded-full bg-ft-purple" />}
              {drag && drag.drop === i + 1 && i === pages.length - 1 && <span aria-hidden className="absolute -right-2.5 top-0 bottom-6 w-1 rounded-full bg-ft-purple" />}
              {section !== undefined && (
                <span className="absolute -top-2.5 left-2 z-10 max-w-[85%] truncate rounded-full bg-ft-lilac px-2 py-0.5 text-[11px] font-semibold text-ft-ink dark:bg-ft-purple/30 dark:text-white" title={`Section: ${section}`}>
                  {section || 'Section'}
                </span>
              )}
              <button
                type="button"
                ref={(el) => {
                  if (el) cards.current.set(p.uid, el);
                  else cards.current.delete(p.uid);
                }}
                aria-pressed={on}
                aria-label={`Page ${i + 1}: ${where}${p.rotate ? `, turned ${p.rotate}°` : ''}`}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  press.current = { uid: p.uid, x: e.clientX, y: e.clientY, id: e.pointerId };
                }}
                onClick={(e) => {
                  if (justDragged.current) {
                    justDragged.current = false;
                    return;
                  }
                  onSelect(p.uid, e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'only');
                }}
                onKeyDown={(e) => {
                  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault();
                    if (!on) onSelect(p.uid, 'only');
                    onNudge(e.key === 'ArrowLeft' ? -1 : 1);
                  }
                }}
                className={cn('block w-full rounded-xl p-1.5 text-left transition-[background-color,opacity] touch-manipulation', on ? 'bg-ft-lilac dark:bg-ft-purple/25' : 'hover:bg-ft-mist dark:hover:bg-white/5', dragging && 'opacity-40')}
              >
                <Thumb item={p} source={source} doc={doc} onSize={() => setSizesSeen((n) => n + 1)} />
                <span className="mt-1.5 flex items-baseline gap-1.5 px-0.5">
                  <span className={cn('text-[13px] font-semibold tabular-nums', on ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white')}>{i + 1}</span>
                  <span className="min-w-0 truncate text-[11.5px] text-gray-500 dark:text-gray-400">{where}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {drag && (
        <span className="pointer-events-none fixed z-50 rounded-full bg-ft-ink px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-ft-ink" style={{ left: drag.x + 14, top: drag.y + 10 }}>
          {drag.uids.length} page{drag.uids.length === 1 ? '' : 's'}
        </span>
      )}
    </div>
  );
};
