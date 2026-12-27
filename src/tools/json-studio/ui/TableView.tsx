'use client';

/*
 * Table view of a list (rows) or an object (key/value). Rows and columns are virtualized.
 * Click a column to sort (the document is not changed); double-click a cell to edit it;
 * click a nested cell to open it as its own table. The breadcrumb walks back up.
 */
import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isNumberLike, isStruct, kindOf, numberKey, preview, toFloat, type Value } from '@/lib/devdata/value';
import { pointerAppend, resolveSegments, toJsonPath } from '@/lib/devdata/json/pointer';
import { setAt } from '@/lib/devdata/json/edit';
import { parseValue } from '@/lib/devdata/json/parse';
import { stringify } from '@/lib/devdata/json/stringify';
import { toast } from '@/store/toastStore';
import { errMsg } from './bits';

const ROW_H = 32;
const MAX_COLS = 300;

const getAtPtr = (doc: Value, ptr: string): Value | undefined => {
  let cur: Value | undefined = doc;
  for (const s of ptr.split('/').slice(1).map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (Array.isArray(cur)) cur = cur[Number(s)];
    else if (isStruct(cur)) cur = Object.prototype.hasOwnProperty.call(cur, s) ? cur[s] : undefined;
    else return undefined;
  }
  return cur;
};

/** Lists of objects in the document, to pick as the table (first 40, breadth first). */
const tableCandidates = (doc: Value): { ptr: string; size: number }[] => {
  const out: { ptr: string; size: number }[] = [];
  const queue: [Value, string][] = [[doc, '']];
  let seen = 0;
  while (queue.length && out.length < 40 && seen < 50000) {
    const [v, p] = queue.shift()!;
    seen++;
    if (Array.isArray(v)) {
      if (v.length && v.some(isStruct)) out.push({ ptr: p, size: v.length });
      v.slice(0, 50).forEach((x, i) => queue.push([x, pointerAppend(p, i)]));
    } else if (isStruct(v)) for (const k of Object.keys(v)) queue.push([v[k], pointerAppend(p, k)]);
  }
  return out;
};

const compare = (a: Value | undefined, b: Value | undefined): number => {
  if (a === undefined || a === null) return b === undefined || b === null ? 0 : 1;
  if (b === undefined || b === null) return -1;
  if (isNumberLike(a) && isNumberLike(b)) {
    const fa = toFloat(a);
    const fb = toFloat(b);
    return fa !== fb ? fa - fb : numberKey(a).localeCompare(numberKey(b));
  }
  return String(typeof a === 'object' ? preview(a) : a).localeCompare(String(typeof b === 'object' ? preview(b) : b), undefined, { numeric: true });
};

export const TableView = ({ doc, onChange, readOnly }: { doc: Value; onChange?: (next: Value, label: string) => void; readOnly?: boolean }) => {
  const candidates = useMemo(() => tableCandidates(doc), [doc]);
  const [path, setPath] = useState<string | null>(null);
  const ptr = path !== null && getAtPtr(doc, path) !== undefined ? path : (candidates[0]?.ptr ?? '');
  const node = getAtPtr(doc, ptr);
  const [sort, setSort] = useState<{ col: string; desc: boolean } | null>(null);
  const [editing, setEditing] = useState<{ row: number; col: string; text: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // rows: [pointer, value] pairs; columns from the keys of object rows
  const { rows, cols, objectMode } = useMemo(() => {
    if (Array.isArray(node)) {
      const keys = new Set<string>();
      let plain = false;
      for (const r of node) {
        if (isStruct(r)) {
          for (const k of Object.keys(r)) {
            if (keys.size >= MAX_COLS) break;
            keys.add(k);
          }
        } else plain = true;
      }
      const cols = [...keys];
      if (plain || !cols.length) cols.unshift('(value)');
      return { rows: node.map((v, i) => ({ ptr: pointerAppend(ptr, i), label: String(i), v })), cols, objectMode: false };
    }
    if (isStruct(node)) return { rows: Object.keys(node).map((k) => ({ ptr: pointerAppend(ptr, k), label: k, v: node[k] })), cols: ['(value)'], objectMode: true };
    return { rows: [], cols: [], objectMode: false };
  }, [node, ptr]);

  const cellOf = (v: Value, col: string): Value | undefined => (col === '(value)' ? (isStruct(v) && !objectMode ? undefined : v) : isStruct(v) && Object.prototype.hasOwnProperty.call(v, col) ? v[col] : undefined);

  const order = useMemo(() => {
    const idx = rows.map((_, i) => i);
    if (!sort) return idx;
    const s = sort;
    return idx.sort((a, b) => {
      const c = s.col === '#' ? compare(rows[a].label, rows[b].label) : compare(cellOf(rows[a].v, s.col), cellOf(rows[b].v, s.col));
      return s.desc ? -c : c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);

  const virt = useVirtualizer({ count: order.length, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 12 });
  const width = (c: string) => Math.min(320, Math.max(110, c.length * 9 + 40));
  const colVirt = useVirtualizer({ horizontal: true, count: cols.length, getScrollElement: () => scroller.current, estimateSize: (k) => width(cols[k]), overscan: 4 });
  const firstW = objectMode ? 200 : 64;

  const crumbs = useMemo(() => {
    const segs = resolveSegments(doc, ptr) ?? [];
    return [{ label: '$', ptr: '' }, ...segs.map((s, i) => ({ label: String(s), ptr: segs.slice(0, i + 1).reduce<string>((p, x) => pointerAppend(p, x), '') }))];
  }, [doc, ptr]);

  const commit = () => {
    if (!editing) return;
    const r = rows[editing.row];
    setEditing(null);
    if (!r) return;
    const target = editing.col === '(value)' ? r.ptr : pointerAppend(r.ptr, editing.col);
    const was = editing.col === '(value)' ? r.v : cellOf(r.v, editing.col);
    let next: Value;
    if (typeof was === 'string') next = editing.text;
    else {
      try {
        next = parseValue(editing.text.trim());
      } catch {
        next = editing.text;
      }
    }
    try {
      if (was === undefined && editing.col !== '(value)') {
        if (!isStruct(r.v)) return;
      }
      onChange?.(setAtOrAdd(doc, target, next), `Edited ${target}`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!rows.length) {
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500 dark:text-gray-400">
        {node === undefined ? 'Nothing to show yet.' : 'This value is not a list or an object, so it has no table form. Pick a list from the breadcrumb or the menu.'}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-100 dark:border-white/10 text-[13px]">
        <nav aria-label="Table path" className="flex flex-wrap items-center gap-0.5 font-mono min-w-0">
          {crumbs.map((c, i) => (
            <React.Fragment key={c.ptr}>
              {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
              <button type="button" onClick={() => setPath(c.ptr)} className={cn('rounded px-1 hover:bg-ft-mist dark:hover:bg-white/10', c.ptr === ptr && 'font-semibold text-ft-purple dark:text-ft-violet')}>
                {c.label}
              </button>
            </React.Fragment>
          ))}
        </nav>
        {candidates.length > 1 && (
          <select aria-label="Choose a list" value={candidates.some((c) => c.ptr === ptr) ? ptr : ''} onChange={(e) => setPath(e.target.value)} className="ml-auto h-8 max-w-[240px] rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-2 text-[12px]">
            {!candidates.some((c) => c.ptr === ptr) && <option value="">Other…</option>}
            {candidates.map((c) => (
              <option key={c.ptr} value={c.ptr}>
                {(resolveSegments(doc, c.ptr) && toJsonPath(resolveSegments(doc, c.ptr)!)) || '$'} ({c.size})
              </option>
            ))}
          </select>
        )}
        <span className="text-gray-500 dark:text-gray-400">
          {rows.length.toLocaleString()} {objectMode ? 'keys' : 'rows'} × {cols.length} {cols.length === 1 ? 'column' : 'columns'}
        </span>
      </div>
      <div ref={scroller} className="flex-1 min-h-0 overflow-auto text-[13px]" role="grid" aria-rowcount={rows.length + 1} aria-colcount={cols.length + 1}>
        <div style={{ height: virt.getTotalSize() + ROW_H, width: colVirt.getTotalSize() + firstW, position: 'relative' }}>
          {/* header */}
          <div role="row" className="sticky top-0 z-10 flex bg-white dark:bg-[#0b0b0b] border-b border-gray-200 dark:border-white/15" style={{ height: ROW_H, width: colVirt.getTotalSize() + firstW }}>
            <button type="button" role="columnheader" onClick={() => setSort((s) => (s?.col === '#' ? { col: '#', desc: !s.desc } : { col: '#', desc: false }))} className="sticky left-0 z-10 bg-white dark:bg-[#0b0b0b] px-2 text-left font-semibold text-gray-500 border-r border-gray-100 dark:border-white/10" style={{ width: firstW }}>
              {objectMode ? 'key' : '#'}
            </button>
            {colVirt.getVirtualItems().map((c) => {
              const col = cols[c.index];
              return (
                <button
                  key={col}
                  type="button"
                  role="columnheader"
                  aria-sort={sort?.col === col ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                  onClick={() => setSort((s) => (s?.col === col ? (s.desc ? null : { col, desc: true }) : { col, desc: false }))}
                  className="absolute top-0 h-full px-2 flex items-center gap-1 text-left font-semibold text-ft-ink dark:text-white border-r border-gray-100 dark:border-white/10 hover:bg-ft-mist dark:hover:bg-white/5 truncate"
                  style={{ left: c.start + firstW, width: c.size }}
                  title={col}
                >
                  <span className="truncate">{col}</span>
                  {sort?.col === col && (sort.desc ? <ArrowDown className="w-3 h-3 shrink-0" /> : <ArrowUp className="w-3 h-3 shrink-0" />)}
                </button>
              );
            })}
          </div>
          {virt.getVirtualItems().map((vi) => {
            const ri = order[vi.index];
            const r = rows[ri];
            return (
              <div key={r.ptr} role="row" className="absolute left-0 flex border-b border-gray-100 dark:border-white/5 hover:bg-ft-mist/60 dark:hover:bg-white/[0.03]" style={{ top: vi.start + ROW_H, height: ROW_H, width: colVirt.getTotalSize() + firstW }}>
                <div role="rowheader" className="sticky left-0 z-[1] bg-white dark:bg-[#0b0b0b] px-2 flex items-center font-mono text-gray-400 border-r border-gray-100 dark:border-white/10 truncate" style={{ width: firstW }} title={r.label}>
                  {r.label}
                </div>
                {colVirt.getVirtualItems().map((c) => {
                  const col = cols[c.index];
                  const v = cellOf(r.v, col);
                  const ed = editing && editing.row === ri && editing.col === col;
                  const nested = v !== undefined && v !== null && (Array.isArray(v) || isStruct(v));
                  return (
                    <div
                      key={col}
                      role="gridcell"
                      className="absolute top-0 h-full px-2 flex items-center border-r border-gray-100 dark:border-white/5 font-mono truncate"
                      style={{ left: c.start + firstW, width: c.size }}
                      onDoubleClick={() => !readOnly && !nested && (isStruct(r.v) || col === '(value)') && setEditing({ row: ri, col, text: v === undefined ? '' : typeof v === 'string' ? v : stringify(v, { indent: 0 }) })}
                    >
                      {ed ? (
                        <input
                          autoFocus
                          aria-label={`Edit ${col}`}
                          value={editing.text}
                          onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                          onBlur={commit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commit();
                            if (e.key === 'Escape') setEditing(null);
                          }}
                          className="h-6 w-full rounded border border-ft-purple bg-white dark:bg-black px-1 outline-none"
                        />
                      ) : nested ? (
                        <button type="button" onClick={() => setPath(col === '(value)' ? r.ptr : pointerAppend(r.ptr, col))} className="truncate text-ft-purple dark:text-ft-violet hover:underline" title="Open as a table">
                          {preview(v!, 50)}
                        </button>
                      ) : v === undefined ? (
                        <span className="text-gray-300 dark:text-gray-600">—</span>
                      ) : (
                        <span className={cn('truncate', kindOf(v) === 'string' ? '' : kindOf(v) === 'null' ? 'text-gray-400' : 'text-sky-700 dark:text-sky-300')} title={typeof v === 'string' ? v : undefined}>
                          {typeof v === 'string' ? v : preview(v, 200)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** setAt, or add the key when the row object does not have that column yet. */
const setAtOrAdd = (doc: Value, ptr: string, v: Value): Value => {
  try {
    return setAt(doc, ptr, v);
  } catch {
    const i = ptr.lastIndexOf('/');
    const parentPtr = ptr.slice(0, i);
    const key = ptr.slice(i + 1).replace(/~1/g, '/').replace(/~0/g, '~');
    const parent = getAtPtr(doc, parentPtr);
    if (!isStruct(parent)) throw new Error('Only object rows can get new columns');
    const copy = Object.create(null) as Record<string, Value>;
    for (const k of Object.keys(parent)) copy[k] = parent[k];
    Object.defineProperty(copy, key, { value: v, enumerable: true, writable: true, configurable: true });
    return setAt(doc, parentPtr, copy as Value);
  }
};
