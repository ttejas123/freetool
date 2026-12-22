'use client';

/*
 * The data table: only the rows and columns on screen are drawn, and rows are fetched from the
 * worker in blocks, so a million rows scroll as smoothly as ten. Click a header to sort, drag its
 * edge to resize, pin columns to keep them in view. Click a cell to select, Shift+click or
 * Shift+arrows to select a range, Ctrl+C to copy it, Enter or double-click to edit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Pin, PinOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { View } from '@/lib/data/transform';
import { request } from '../worker/client';
import type { ColumnInfo, RowWindow } from '../worker/protocol';
import type { Ds } from './useDatasets';

const ROW_H = 34;
const HEAD_H = 50;
const NUM_W = 64;
const BLOCK = 200;
const MAX_COPY_ROWS = 50_000;

const defaultWidth = (c: ColumnInfo) => Math.min(320, Math.max(c.nested ? 240 : c.numeric ? 120 : c.word === 'date' || c.word === 'date and time' ? 190 : c.word === 'yes/no' ? 100 : 170, c.name.length * 8 + 60));

type Pos = { r: number; c: number };

const tsvCell = (s: string | null) => (s === null ? '' : /[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export interface GridProps {
  ds: Ds;
  onView: (v: View) => void;
  onEdit: (row: number, column: string, text: string) => Promise<string | undefined>;
  onTree: (row: number) => void;
  onNote: (s: string) => void;
  /** Ask the grid to scroll to a table row (1-based), set by "Go to row". */
  jump?: { row: number; n: number };
}

export const Grid = ({ ds, onView, onEdit, onTree, onNote, jump }: GridProps) => {
  const result = ds.result!;
  const columns = result.columns;
  const count = result.shown;
  const scroller = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [pinned, setPinned] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<Pos | null>(null);
  const [focus, setFocus] = useState<Pos | null>(null);
  const [editing, setEditing] = useState<{ pos: Pos; text: string; error?: string } | null>(null);
  const id = `${ds.key}:${ds.version}`;
  const [blocks, setBlocks] = useState<{ id: string; map: Map<number, RowWindow> }>({ id, map: new Map() });
  const inflight = useRef(new Set<string>());

  // display order: pinned columns first
  const order = useMemo(() => {
    const pins = pinned.filter((n) => columns.some((c) => c.name === n));
    return [...pins.map((n) => columns.findIndex((c) => c.name === n)), ...columns.map((_, i) => i).filter((i) => !pins.includes(columns[i].name))];
  }, [columns, pinned]);
  const pinCount = pinned.filter((n) => columns.some((c) => c.name === n)).length;
  const width = useCallback((i: number) => widths[columns[i].name] ?? defaultWidth(columns[i]), [columns, widths]);
  const pinW = order.slice(0, pinCount).reduce((s, i) => s + width(i), 0);
  const free = order.slice(pinCount);

  const rows = useVirtualizer({ count, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 12 });
  const cols = useVirtualizer({ horizontal: true, count: free.length, getScrollElement: () => scroller.current, estimateSize: (k) => width(free[k]), overscan: 4 });
  useEffect(() => {
    cols.measure();
  }, [cols, widths, pinned, columns]);

  const map = blocks.id === id ? blocks.map : null;
  const vRows = rows.getVirtualItems();
  const first = vRows[0]?.index ?? 0;
  const last = vRows[vRows.length - 1]?.index ?? 0;

  // fetch the blocks on screen
  useEffect(() => {
    if (!count) return;
    const want: number[] = [];
    for (let b = Math.floor(first / BLOCK); b <= Math.floor(last / BLOCK); b++) if (!map?.has(b)) want.push(b);
    for (const b of want) {
      const tag = `${id}:${b}`;
      if (inflight.current.has(tag)) continue;
      inflight.current.add(tag);
      request<'rows'>({ type: 'rows', key: ds.key, start: b * BLOCK, end: (b + 1) * BLOCK })
        .then((r) =>
          setBlocks((cur) => {
            const m = new Map(cur.id === id ? cur.map : undefined);
            m.set(b, r.window);
            return { id, map: m };
          }),
        )
        .catch(() => undefined)
        .finally(() => inflight.current.delete(tag));
    }
  }, [count, ds.key, first, id, last, map]);

  const cellAt = (r: number, i: number): string | null | undefined => {
    const w = map?.get(Math.floor(r / BLOCK));
    if (!w) return undefined;
    return w.cells[r - w.start]?.[i];
  };
  const rowNumber = (r: number) => {
    const w = map?.get(Math.floor(r / BLOCK));
    return w ? w.rows[r - w.start] : undefined;
  };

  useEffect(() => {
    if (jump && jump.row >= 1) {
      const r = Math.min(count, jump.row) - 1;
      rows.scrollToIndex(r, { align: 'center' });
      const t = setTimeout(() => {
        setAnchor({ r, c: 0 });
        setFocus({ r, c: 0 });
      });
      return () => clearTimeout(t);
    }
  }, [jump, count, rows]);

  const sort = ds.view.sort;
  const cycleSort = (name: string) => {
    const next = sort?.column !== name ? { column: name, desc: false } : !sort.desc ? { column: name, desc: true } : undefined;
    onView({ ...ds.view, sort: next });
  };

  const startResize = (e: React.PointerEvent, name: string, from: number) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const move = (ev: PointerEvent) => setWidths((w) => ({ ...w, [name]: Math.max(60, Math.min(900, from + ev.clientX - x0)) }));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const sel = anchor && focus ? { r0: Math.min(anchor.r, focus.r), r1: Math.max(anchor.r, focus.r), c0: Math.min(anchor.c, focus.c), c1: Math.max(anchor.c, focus.c) } : null;
  const inSel = (r: number, c: number) => !!sel && r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1;

  const reveal = (p: Pos) => {
    rows.scrollToIndex(p.r);
    const k = p.c - pinCount;
    if (k >= 0) cols.scrollToIndex(k);
  };

  const copy = async () => {
    if (!sel) return;
    const n = sel.r1 - sel.r0 + 1;
    if (n > MAX_COPY_ROWS) {
      onNote(`Select at most ${MAX_COPY_ROWS.toLocaleString()} rows to copy. For more, use Download.`);
      return;
    }
    try {
      const names = order.slice(sel.c0, sel.c1 + 1).map((i) => columns[i].name);
      const r = await request<'rows'>({ type: 'rows', key: ds.key, start: sel.r0, end: sel.r1 + 1, full: true, columns: names });
      const lines = r.window.cells.map((cells) => cells.map(tsvCell).join('\t'));
      if (n > 1 || names.length > 1) lines.unshift(names.map(tsvCell).join('\t'));
      await navigator.clipboard.writeText(lines.join('\n'));
      onNote(n * names.length === 1 ? 'Cell copied' : `Copied ${n.toLocaleString()} rows × ${names.length} columns`);
    } catch {
      onNote('Copying was blocked by the browser.');
    }
  };

  const startEdit = async (p: Pos) => {
    const row = rowNumber(p.r);
    if (row === undefined) return;
    const col = columns[order[p.c]];
    if (col.nested) {
      onTree(row);
      return;
    }
    try {
      const c = await request<'cell'>({ type: 'cell', key: ds.key, row, column: col.name });
      if (!c.editable) {
        onNote(col.word === 'binary' ? 'Binary cells cannot be edited.' : 'This column cannot be edited.');
        return;
      }
      setEditing({ pos: p, text: c.edit });
    } catch {
      /* the file changed meanwhile */
    }
  };

  const saveEdit = async (move: number) => {
    if (!editing) return;
    const row = rowNumber(editing.pos.r);
    if (row === undefined) return;
    const err = await onEdit(row, columns[order[editing.pos.c]].name, editing.text);
    if (err) {
      setEditing({ ...editing, error: err });
      return;
    }
    const next = { r: Math.min(count - 1, editing.pos.r + move), c: editing.pos.c };
    setEditing(null);
    setAnchor(next);
    setFocus(next);
    scroller.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void copy();
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setAnchor({ r: 0, c: 0 });
      setFocus({ r: count - 1, c: order.length - 1 });
      return;
    }
    if (!focus) {
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key) && count) {
        e.preventDefault();
        setAnchor({ r: 0, c: 0 });
        setFocus({ r: 0, c: 0 });
      }
      return;
    }
    if ((e.key === 'Enter' || e.key === 'F2') && !e.shiftKey) {
      e.preventDefault();
      void startEdit(focus);
      return;
    }
    if (e.key === 'Escape') {
      setAnchor(null);
      setFocus(null);
      return;
    }
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / ROW_H) - 2);
    const d: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], PageDown: [page, 0], PageUp: [-page, 0], Tab: [0, e.shiftKey ? -1 : 1] };
    let next: Pos | null = null;
    if (d[e.key]) {
      const [dr, dc] = mod && e.key.startsWith('Arrow') ? [d[e.key][0] * count, d[e.key][1] * order.length] : d[e.key];
      next = { r: Math.max(0, Math.min(count - 1, focus.r + dr)), c: Math.max(0, Math.min(order.length - 1, focus.c + dc)) };
    } else if (e.key === 'Home') next = { r: mod ? 0 : focus.r, c: 0 };
    else if (e.key === 'End') next = { r: mod ? count - 1 : focus.r, c: order.length - 1 };
    if (!next) return;
    e.preventDefault();
    setFocus(next);
    if (!e.shiftKey || e.key === 'Tab') setAnchor(next);
    reveal(next);
  };

  const pick = (p: Pos, e: React.MouseEvent) => {
    scroller.current?.focus();
    setFocus(p);
    if (!e.shiftKey || !anchor) setAnchor(p);
  };

  const totalW = NUM_W + pinW + cols.getTotalSize();
  const vCols = cols.getVirtualItems();

  const headerCell = (i: number, style: React.CSSProperties, pinnedCol: boolean) => {
    const c = columns[i];
    const sorted = sort?.column === c.name ? (sort.desc ? 'descending' : 'ascending') : 'none';
    const w = width(i);
    return (
      <div key={c.name} role="columnheader" aria-sort={sorted} style={{ ...style, width: w }} className={cn('group/h relative h-full flex items-center border-r border-b border-gray-200 dark:border-white/10 bg-ft-mist dark:bg-[#161616]', c.numeric && 'justify-end')}>
        <button type="button" onClick={() => cycleSort(c.name)} aria-label={`Sort by ${c.name}, ${c.type}`} title={`Sort by ${c.name}`} className={cn('min-w-0 flex-1 h-full px-3 flex flex-col justify-center text-left', c.numeric && 'items-end text-right')}>
          <span className="flex items-center gap-1 max-w-full text-[13px] font-semibold text-ft-ink dark:text-white">
            <span className="truncate">{c.name || ' '}</span>
            {sorted === 'ascending' && <ArrowUp className="w-3.5 h-3.5 shrink-0 text-ft-purple" aria-hidden />}
            {sorted === 'descending' && <ArrowDown className="w-3.5 h-3.5 shrink-0 text-ft-purple" aria-hidden />}
          </span>
          <span className="truncate max-w-full text-[11px] text-gray-500 dark:text-gray-400" title={c.type}>
            {c.type}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setPinned((p) => (pinnedCol ? p.filter((n) => n !== c.name) : [...p, c.name]))}
          aria-label={pinnedCol ? `Unpin ${c.name}` : `Pin ${c.name}`}
          title={pinnedCol ? 'Unpin' : 'Keep in view'}
          className={cn('shrink-0 w-7 h-7 mr-1 rounded-md grid place-items-center text-gray-400 hover:text-ft-ink hover:bg-white dark:hover:bg-white/10 dark:hover:text-white', pinnedCol ? 'opacity-100 text-ft-purple' : 'opacity-0 group-hover/h:opacity-100 focus-visible:opacity-100')}
        >
          {pinnedCol ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
        </button>
        <span
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${c.name}`}
          onPointerDown={(e) => startResize(e, c.name, w)}
          onDoubleClick={() => setWidths((x) => ({ ...x, [c.name]: defaultWidth(c) }))}
          className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-ft-purple/40"
        />
      </div>
    );
  };

  const bodyCell = (r: number, k: number, i: number, style: React.CSSProperties) => {
    const c = columns[i];
    const v = cellAt(r, i);
    const on = inSel(r, k);
    const isFocus = focus?.r === r && focus?.c === k;
    return (
      <div
        key={c.name}
        role="gridcell"
        aria-colindex={k + 2}
        aria-selected={on}
        onMouseDown={(e) => pick({ r, c: k }, e)}
        onDoubleClick={() => void startEdit({ r, c: k })}
        style={{ ...style, width: width(i) }}
        className={cn(
          'h-full px-3 flex items-center border-r border-b border-gray-100 dark:border-white/[0.06] text-[13px] whitespace-nowrap overflow-hidden cursor-cell',
          c.numeric && 'justify-end tabular-nums',
          on ? 'bg-ft-lilac/70 dark:bg-ft-purple/20' : 'bg-white dark:bg-[#0b0b0b]',
          isFocus && 'outline outline-2 -outline-offset-2 outline-ft-purple',
        )}
      >
        {v === undefined ? <span className="h-2.5 w-2/3 rounded bg-gray-100 dark:bg-white/5" /> : v === null ? <span className="text-gray-300 dark:text-gray-600 select-none">·</span> : <span className={cn('truncate', c.nested ? 'font-mono text-[12px] text-gray-600 dark:text-gray-300' : 'text-ft-ink dark:text-gray-100')}>{v}</span>}
      </div>
    );
  };

  const editor = editing && (() => {
    const { pos } = editing;
    const top = HEAD_H + pos.r * ROW_H;
    const i = order[pos.c];
    let left = NUM_W;
    if (pos.c < pinCount) for (let k = 0; k < pos.c; k++) left += width(order[k]);
    else left += pinW + (cols.measurementsCache[pos.c - pinCount]?.start ?? 0);
    return (
      <div className="absolute z-30" style={{ top, left, width: Math.max(width(i), 220) }}>
        <input
          autoFocus
          aria-label={`Edit ${columns[i].name}`}
          value={editing.text}
          onChange={(e) => setEditing({ ...editing, text: e.target.value, error: undefined })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void saveEdit(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(null);
              scroller.current?.focus();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              void saveEdit(0);
            }
          }}
          onBlur={() => setEditing(null)}
          className="w-full h-[34px] px-3 text-[13px] bg-white dark:bg-[#111] text-ft-ink dark:text-white border-2 border-ft-purple rounded-md outline-none"
        />
        <p className={cn('mt-1 rounded-lg px-2.5 py-1.5 text-[12px]', editing.error ? 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300' : 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink')}>
          {editing.error ?? `${columns[i].type} · Enter to save, Esc to cancel, empty for no value`}
        </p>
      </div>
    );
  })();

  return (
    <div
      ref={scroller}
      role="grid"
      tabIndex={0}
      aria-label={`${ds.name}: ${count.toLocaleString()} rows, ${columns.length} columns`}
      aria-rowcount={count + 1}
      aria-colcount={columns.length + 1}
      aria-multiselectable
      onKeyDown={onKey}
      className="absolute inset-0 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ft-purple/40 select-none"
    >
      <div className="relative" style={{ width: totalW, height: HEAD_H + count * ROW_H }}>
        {/* header */}
        <div role="row" aria-rowindex={1} className="sticky top-0 z-20 flex" style={{ width: totalW, height: HEAD_H }}>
          <div className="sticky left-0 z-10 flex" style={{ width: NUM_W + pinW }}>
            <div role="columnheader" className="h-full border-r border-b border-gray-200 dark:border-white/10 bg-ft-mist dark:bg-[#161616] text-[11px] text-gray-400 grid place-items-center" style={{ width: NUM_W }}>
              #
            </div>
            {order.slice(0, pinCount).map((i) => headerCell(i, {}, true))}
          </div>
          <div className="relative h-full" style={{ width: cols.getTotalSize() }}>
            {vCols.map((vc) => headerCell(free[vc.index], { position: 'absolute', top: 0, left: vc.start }, false))}
          </div>
        </div>
        {/* rows */}
        {vRows.map((vr) => {
          const r = vr.index;
          const n = rowNumber(r);
          return (
            <div key={vr.key} role="row" aria-rowindex={r + 2} className="absolute left-0 flex" style={{ top: HEAD_H + vr.start, height: ROW_H, width: totalW }}>
              <div className="sticky left-0 z-10 flex h-full" style={{ width: NUM_W + pinW }}>
                <div role="rowheader" className="h-full border-r border-b border-gray-100 dark:border-white/[0.06] bg-ft-mist/60 dark:bg-[#121212] px-2 text-right text-[11px] tabular-nums text-gray-400 flex items-center justify-end" style={{ width: NUM_W }}>
                  {n === undefined ? '' : (n + 1).toLocaleString()}
                </div>
                {order.slice(0, pinCount).map((i, k) => bodyCell(r, k, i, {}))}
              </div>
              <div className="relative h-full" style={{ width: cols.getTotalSize() }}>
                {vCols.map((vc) => bodyCell(r, pinCount + vc.index, free[vc.index], { position: 'absolute', top: 0, left: vc.start }))}
              </div>
            </div>
          );
        })}
        {editor}
      </div>
    </div>
  );
};
