'use client';

/*
 * Interactive tree: only the visible rows are drawn, so documents with hundreds of thousands of
 * nodes stay smooth. Double-click (or Enter/F2) edits a key or value; the ⋯ menu inserts,
 * duplicates, deletes, reorders list items, changes types and copies paths. Search expands the
 * branches that hold matches. Every edit hands a new document up; the text follows it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, ChevronUp, MoreHorizontal, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isStruct, kindOf, preview, type Value } from '@/lib/devdata/value';
import { pointerAppend, resolveSegments, splitPointer, toJsPath, toJsonPath } from '@/lib/devdata/json/pointer';
import { duplicateAt, emptyOf, insertAt, moveAt, removeAt, renameAt, setAt } from '@/lib/devdata/json/edit';
import { parseValue } from '@/lib/devdata/json/parse';
import { stringify } from '@/lib/devdata/json/stringify';
import { copyText, errMsg } from './bits';
import { toast } from '@/store/toastStore';

interface Row {
  ptr: string;
  key: string | number | null;
  depth: number;
  value: Value;
  container: boolean;
  parentArray: boolean;
}

const ROW_H = 28;
const MAX_MATCHES = 5000;

const childEntries = (v: Value): [string | number, Value][] => (Array.isArray(v) ? v.map((x, i) => [i, x]) : isStruct(v) ? Object.keys(v).map((k) => [k, v[k]]) : []);

/** Pointers of every match, and the containers above them. */
const searchDoc = (doc: Value, q: string) => {
  const needle = q.toLowerCase();
  const matches: string[] = [];
  const open = new Set<string>();
  let truncated = false;
  const walk = (v: Value, ptr: string, key: string | number | null, parents: string[]): void => {
    if (matches.length >= MAX_MATCHES) {
      truncated = true;
      return;
    }
    const hitKey = key !== null && String(key).toLowerCase().includes(needle);
    const hitVal = !(Array.isArray(v) || isStruct(v)) && String(v === null ? 'null' : v).toLowerCase().includes(needle);
    if (hitKey || hitVal) {
      matches.push(ptr);
      for (const p of parents) open.add(p);
    }
    if (Array.isArray(v) || isStruct(v)) for (const [k, x] of childEntries(v)) walk(x, pointerAppend(ptr, k), k, [...parents, ptr]);
  };
  walk(doc, '', null, []);
  return { matches, open, truncated };
};

const defaultOpen = (doc: Value): Set<string> => {
  const s = new Set<string>(['']);
  // open the first two levels of small documents, one level of large ones
  const kids = childEntries(doc);
  if (kids.length <= 50) for (const [k, v] of kids) if (Array.isArray(v) || isStruct(v)) s.add(pointerAppend('', k));
  return s;
};

const valueClass = (v: Value) => {
  const k = kindOf(v);
  return k === 'string' ? 'text-emerald-700 dark:text-emerald-300' : k === 'number' || k === 'integer' ? 'text-sky-700 dark:text-sky-300' : k === 'boolean' ? 'text-ft-purple dark:text-ft-violet' : k === 'null' ? 'text-gray-400' : 'text-gray-500 dark:text-gray-400';
};

/** Text typed into a value box: JSON literals keep their type (big numbers too), anything else is a string. */
const readTyped = (text: string, was: Value): Value => {
  const t = text.trim();
  if (typeof was === 'string') {
    // a string stays a string unless the user typed a quoted JSON string explicitly
    if (/^".*"$/s.test(t)) {
      try {
        return parseValue(t);
      } catch {
        return text;
      }
    }
    return text;
  }
  try {
    return parseValue(t);
  } catch {
    return text;
  }
};

export const TreeView = ({
  doc,
  onChange,
  readOnly,
  selected,
  onSelect,
  focusRequest,
}: {
  doc: Value;
  onChange?: (next: Value, label: string) => void;
  readOnly?: boolean;
  selected?: string | null;
  onSelect?: (ptr: string) => void;
  /** Pointer to open and scroll to (e.g. from a query result). */
  focusRequest?: { ptr: string; n: number } | null;
}) => {
  const [open, setOpen] = useState<Set<string>>(() => defaultOpen(doc));
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [editing, setEditing] = useState<{ ptr: string; part: 'key' | 'value'; text: string } | null>(null);
  const [menu, setMenu] = useState<{ ptr: string; x: number; y: number } | null>(null);
  const [cursor, setCursor] = useState<string>('');
  const scroller = useRef<HTMLDivElement>(null);

  const search = useMemo(() => (query.trim().length >= 1 ? searchDoc(doc, query.trim()) : null), [doc, query]);
  const matchSet = useMemo(() => new Set(search?.matches ?? []), [search]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const isOpen = (p: string) => open.has(p) || !!search?.open.has(p);
    const walk = (v: Value, ptr: string, key: string | number | null, depth: number, parentArray: boolean) => {
      const container = Array.isArray(v) || isStruct(v);
      out.push({ ptr, key, depth, value: v, container, parentArray });
      if (container && isOpen(ptr)) for (const [k, x] of childEntries(v)) walk(x, pointerAppend(ptr, k), k, depth + 1, Array.isArray(v));
    };
    walk(doc, '', null, 0, false);
    return out;
  }, [doc, open, search]);

  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 16 });

  const scrollTo = (ptr: string) => {
    const i = rows.findIndex((r) => r.ptr === ptr);
    if (i >= 0) virt.scrollToIndex(i, { align: 'center' });
  };

  // jump to a requested node: open its parents first
  useEffect(() => {
    if (!focusRequest) return;
    const segs = focusRequest.ptr.split('/').slice(1);
     
    setOpen((o) => {
      const n = new Set(o);
      let p = '';
      for (const s of segs) {
        n.add(p);
        p += `/${s}`;
      }
      return n;
    });
    setCursor(focusRequest.ptr);
  }, [focusRequest]);

  useEffect(() => {
    if (focusRequest) scrollTo(focusRequest.ptr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, focusRequest]);

  useEffect(() => {
    if (!search?.matches.length) return;
    const p = search.matches[Math.min(hit, search.matches.length - 1)];
     
    setCursor(p);
    scrollTo(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit, search]);

  const toggle = (ptr: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(ptr)) n.delete(ptr);
      else n.add(ptr);
      return n;
    });

  const expandAll = (from = '') => {
    const n = new Set(open);
    let count = 0;
    const walk = (v: Value, ptr: string) => {
      if (count > 20000) return;
      if (Array.isArray(v) || isStruct(v)) {
        n.add(ptr);
        count++;
        for (const [k, x] of childEntries(v)) walk(x, pointerAppend(ptr, k));
      }
    };
    const start = from ? resolveValue(doc, from) : doc;
    if (start !== undefined) walk(start, from);
    if (count > 20000) toast.info('Opened the first 20,000 branches.');
    setOpen(n);
  };

  const collapseAll = (from = '') => {
    if (!from) return setOpen(new Set(['']));
    setOpen((o) => new Set([...o].filter((p) => p !== from && !p.startsWith(`${from}/`))));
  };

  const apply = (fn: () => Value | { root: Value; pointer: string }, label: string) => {
    try {
      const r = fn();
      const root = r && typeof r === 'object' && 'root' in (r as object) && 'pointer' in (r as object) ? (r as { root: Value }).root : (r as Value);
      onChange?.(root, label);
      if (r && typeof r === 'object' && 'pointer' in (r as object)) setCursor((r as { pointer: string }).pointer);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const commitEdit = () => {
    if (!editing) return;
    const { ptr, part, text } = editing;
    setEditing(null);
    const row = rows.find((r) => r.ptr === ptr);
    if (!row) return;
    if (part === 'key') {
      if (text === String(row.key)) return;
      apply(() => renameAt(doc, ptr, text), `Renamed “${row.key}” to “${text}”`);
      const { parent } = splitPointer(ptr);
      setCursor(pointerAppend(parent, text));
    } else {
      const next = readTyped(text, row.value);
      apply(() => setAt(doc, ptr, next), `Edited ${ptr || 'the root'}`);
    }
  };

  const startEdit = (row: Row, part: 'key' | 'value') => {
    if (readOnly) return;
    if (part === 'key' && (row.key === null || row.parentArray)) return;
    if (part === 'value' && row.container) return;
    setEditing({ ptr: row.ptr, part, text: part === 'key' ? String(row.key) : typeof row.value === 'string' ? row.value : stringify(row.value, { indent: 0 }) });
  };

  const addChild = (row: Row) => {
    if (Array.isArray(row.value)) apply(() => insertAt(doc, `${row.ptr}/-`, null), 'Added an item');
    else if (isStruct(row.value)) {
      let name = 'newKey';
      for (let n = 2; Object.prototype.hasOwnProperty.call(row.value, name); n++) name = `newKey${n}`;
      apply(() => insertAt(doc, pointerAppend(row.ptr, name), ''), `Added “${name}”`);
      setEditing({ ptr: pointerAppend(row.ptr, name), part: 'key', text: name });
    }
    setOpen((o) => new Set(o).add(row.ptr));
  };

  const insertSibling = (row: Row, after: boolean) => {
    const { parent, key } = splitPointer(row.ptr);
    const i = Number(key) + (after ? 1 : 0);
    apply(() => insertAt(doc, `${parent}/${i}`, null), 'Inserted an item');
    setCursor(`${parent}/${i}`);
  };

  const changeType = (row: Row, t: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null') => {
    const v = row.value;
    let next: Value = emptyOf(t);
    if (t === 'string' && !row.container) next = v === null ? '' : typeof v === 'string' ? v : stringify(v, { indent: 0 });
    if (t === 'number' && typeof v === 'string') {
      try {
        const n = parseValue(v.trim());
        if (kindOf(n) === 'number' || kindOf(n) === 'integer') next = n;
      } catch {
        /* stays 0 */
      }
    }
    if (t === 'boolean' && typeof v === 'string') next = v.trim().toLowerCase() === 'true';
    if (t === 'array' && !row.container) next = v === null ? [] : [v];
    apply(() => setAt(doc, row.ptr, next), `Changed ${row.ptr || 'the root'} to ${t}`);
  };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const row = rows[i];
    if (!row || editing) return;
    const go = (j: number) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, j))];
      if (!r) return;
      setCursor(r.ptr);
      virt.scrollToIndex(rows.indexOf(r));
      requestAnimationFrame(() => scroller.current?.querySelector<HTMLElement>(`[data-ptr="${CSS.escape(r.ptr)}"]`)?.focus());
    };
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (!row.parentArray || readOnly) return;
      apply(() => moveAt(doc, row.ptr, e.key === 'ArrowUp' ? -1 : 1), 'Moved an item');
    } else if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'ArrowRight' && row.container && !open.has(row.ptr)) toggle(row.ptr);
    else if (e.key === 'ArrowLeft') {
      if (row.container && open.has(row.ptr)) toggle(row.ptr);
      else go(rows.findIndex((r) => r.ptr === splitPointer(row.ptr).parent));
    } else if (e.key === 'Enter' || e.key === 'F2') startEdit(row, row.container || e.shiftKey ? 'key' : 'value');
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !readOnly && row.ptr) apply(() => removeAt(doc, row.ptr), `Deleted ${row.ptr}`);
    else if ((e.ctrlKey || e.metaKey) && e.key === 'd' && !readOnly && row.ptr) {
      e.preventDefault();
      apply(() => duplicateAt(doc, row.ptr), `Duplicated ${row.ptr}`);
    } else return;
    e.preventDefault();
  };

  const menuRow = menu ? rows.find((r) => r.ptr === menu.ptr) : null;
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && (e.target as HTMLElement).closest('[data-tree-menu]')) return;
      setMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  const paths = (ptr: string) => {
    const segs = resolveSegments(doc, ptr) ?? [];
    return { pointer: ptr || '/', jsonpath: toJsonPath(segs), js: toJsPath(segs) };
  };

  const item = 'w-full text-left px-3 py-1.5 text-[13px] rounded-md hover:bg-ft-mist dark:hover:bg-white/10 disabled:opacity-40 disabled:pointer-events-none';

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-100 dark:border-white/10">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHit(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && search?.matches.length) setHit((h) => (e.shiftKey ? (h - 1 + search.matches.length) % search.matches.length : (h + 1) % search.matches.length));
            }}
            placeholder="Search keys and values"
            aria-label="Search the tree"
            className="h-8 w-full rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 pl-8 pr-7 text-[13px] outline-none focus:border-ft-purple"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-ft-ink dark:hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {search && (
          <span className="flex items-center gap-1 text-[12px] text-gray-500 dark:text-gray-400" aria-live="polite">
            {search.matches.length ? `${Math.min(hit + 1, search.matches.length)} / ${search.matches.length}${search.truncated ? '+' : ''}` : 'No matches'}
            <button type="button" aria-label="Previous match" disabled={!search.matches.length} onClick={() => setHit((h) => (h - 1 + search.matches.length) % search.matches.length)} className="p-1 hover:text-ft-ink dark:hover:text-white">
              <ChevronUp className="w-4 h-4" />
            </button>
            <button type="button" aria-label="Next match" disabled={!search.matches.length} onClick={() => setHit((h) => (h + 1) % search.matches.length)} className="p-1 hover:text-ft-ink dark:hover:text-white">
              <ChevronDown className="w-4 h-4" />
            </button>
          </span>
        )}
        <button type="button" onClick={() => expandAll()} className="h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-gray-200 dark:border-white/15 hover:border-gray-900 dark:hover:border-white">
          Expand all
        </button>
        <button type="button" onClick={() => collapseAll()} className="h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-gray-200 dark:border-white/15 hover:border-gray-900 dark:hover:border-white">
          Collapse
        </button>
      </div>

      <div ref={scroller} role="tree" aria-label="Document tree" className="flex-1 min-h-0 overflow-auto font-mono text-[13px]">
        <div style={{ height: virt.getTotalSize(), position: 'relative', minWidth: '100%' }}>
          {virt.getVirtualItems().map((vi) => {
            const row = rows[vi.index];
            const isSel = selected === row.ptr || cursor === row.ptr;
            const isMatch = matchSet.has(row.ptr);
            const ed = editing?.ptr === row.ptr ? editing : null;
            const n = row.container ? childEntries(row.value).length : 0;
            return (
              <div
                key={row.ptr || '$root'}
                data-ptr={row.ptr}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.container ? open.has(row.ptr) || !!search?.open.has(row.ptr) : undefined}
                aria-selected={isSel}
                tabIndex={isSel || (!cursor && vi.index === 0) ? 0 : -1}
                onKeyDown={(e) => onKey(e, vi.index)}
                onClick={() => {
                  setCursor(row.ptr);
                  onSelect?.(row.ptr);
                }}
                className={cn(
                  'group absolute left-0 right-0 flex items-center gap-1 pr-2 whitespace-nowrap outline-none',
                  isSel ? 'bg-ft-lilac/70 dark:bg-ft-purple/20' : 'hover:bg-ft-mist dark:hover:bg-white/5',
                  'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ft-purple/50',
                )}
                style={{ top: vi.start, height: ROW_H, paddingLeft: 8 + row.depth * 16 }}
              >
                {row.container ? (
                  <button type="button" tabIndex={-1} aria-label={open.has(row.ptr) ? 'Collapse' : 'Expand'} onClick={(e) => (e.stopPropagation(), toggle(row.ptr))} className="w-5 h-5 grid place-items-center text-gray-400 hover:text-ft-ink dark:hover:text-white">
                    {open.has(row.ptr) || search?.open.has(row.ptr) ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </button>
                ) : (
                  <span className="w-5" />
                )}
                {row.key !== null &&
                  (ed?.part === 'key' ? (
                    <input
                      autoFocus
                      value={ed.text}
                      aria-label="Key name"
                      onChange={(e) => setEditing({ ...ed, text: e.target.value })}
                      onBlur={commitEdit}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitEdit();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="h-6 min-w-[80px] rounded border border-ft-purple bg-white dark:bg-black px-1 text-[13px] outline-none"
                    />
                  ) : (
                    <span onDoubleClick={() => startEdit(row, 'key')} className={cn(row.parentArray ? 'text-gray-400' : 'text-rose-700 dark:text-rose-300', isMatch && query && String(row.key).toLowerCase().includes(query.toLowerCase()) && 'bg-yellow-200/70 dark:bg-yellow-500/30 rounded')}>
                      {row.parentArray ? row.key : JSON.stringify(row.key)}
                    </span>
                  ))}
                {row.key !== null && <span className="text-gray-400">:</span>}
                {ed?.part === 'value' ? (
                  <input
                    autoFocus
                    value={ed.text}
                    aria-label="Value"
                    onChange={(e) => setEditing({ ...ed, text: e.target.value })}
                    onBlur={commitEdit}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') commitEdit();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                    className="h-6 flex-1 min-w-[120px] rounded border border-ft-purple bg-white dark:bg-black px-1 text-[13px] outline-none"
                  />
                ) : row.container ? (
                  <span className="text-gray-500 dark:text-gray-400">
                    {Array.isArray(row.value) ? `[${n}]` : `{${n}}`}
                    {!open.has(row.ptr) && !search?.open.has(row.ptr) && n > 0 && <span className="ml-2 text-gray-400">{preview(row.value, 60)}</span>}
                  </span>
                ) : (
                  <span onDoubleClick={() => startEdit(row, 'value')} title={readOnly ? undefined : 'Double-click to edit'} className={cn('truncate', valueClass(row.value), isMatch && query && 'bg-yellow-200/70 dark:bg-yellow-500/30 rounded')}>
                    {typeof row.value === 'string' ? JSON.stringify(row.value) : preview(row.value, 400)}
                  </span>
                )}
                <span className="ml-auto pl-2 flex items-center gap-1">
                  <span className="hidden group-hover:inline text-[11px] text-gray-400">{kindOf(row.value)}</span>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Actions for ${row.ptr || 'the root'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setMenu({ ptr: row.ptr, x: Math.min(r.right - 220, window.innerWidth - 230), y: Math.min(r.bottom + 4, window.innerHeight - 420) });
                    }}
                    className="w-6 h-6 grid place-items-center rounded text-gray-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-white dark:hover:bg-white/10 hover:text-ft-ink dark:hover:text-white"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {menu && menuRow && (
        <div data-tree-menu role="menu" style={{ position: 'fixed', left: Math.max(8, menu.x), top: Math.max(8, menu.y) }} className="z-50 w-[220px] max-h-[420px] overflow-y-auto rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#1a1a1a] p-1 shadow-lg">
          {(() => {
            const p = paths(menuRow.ptr);
            const act = (fn: () => void) => () => {
              fn();
              setMenu(null);
            };
            return (
              <>
                <button role="menuitem" className={item} onClick={act(() => copyText(typeof menuRow.value === 'string' ? menuRow.value : stringify(menuRow.value, { indent: 2 }), 'Value copied'))}>
                  Copy value
                </button>
                <button role="menuitem" className={item} onClick={act(() => copyText(p.pointer, 'JSON Pointer copied'))}>
                  Copy JSON Pointer <span className="text-gray-400 font-mono text-[11px]">{p.pointer.length > 18 ? '…' : p.pointer}</span>
                </button>
                <button role="menuitem" className={item} onClick={act(() => copyText(p.jsonpath, 'JSONPath copied'))}>
                  Copy JSONPath
                </button>
                <button role="menuitem" className={item} onClick={act(() => copyText(p.js, 'Path copied'))}>
                  Copy JS path
                </button>
                {menuRow.container && (
                  <>
                    <hr className="my-1 border-gray-100 dark:border-white/10" />
                    <button role="menuitem" className={item} onClick={act(() => expandAll(menuRow.ptr))}>
                      Expand all below
                    </button>
                    <button role="menuitem" className={item} onClick={act(() => collapseAll(menuRow.ptr))}>
                      Collapse all below
                    </button>
                  </>
                )}
                {!readOnly && (
                  <>
                    <hr className="my-1 border-gray-100 dark:border-white/10" />
                    {menuRow.container && (
                      <button role="menuitem" className={item} onClick={act(() => addChild(menuRow))}>
                        {Array.isArray(menuRow.value) ? 'Add item' : 'Add key'}
                      </button>
                    )}
                    {menuRow.parentArray && (
                      <>
                        <button role="menuitem" className={item} onClick={act(() => insertSibling(menuRow, false))}>
                          Insert item above
                        </button>
                        <button role="menuitem" className={item} onClick={act(() => insertSibling(menuRow, true))}>
                          Insert item below
                        </button>
                      </>
                    )}
                    {menuRow.ptr && (
                      <>
                        <button role="menuitem" className={item} onClick={act(() => apply(() => duplicateAt(doc, menuRow.ptr), `Duplicated ${menuRow.ptr}`))}>
                          Duplicate <span className="text-gray-400 text-[11px]">Ctrl+D</span>
                        </button>
                        <button role="menuitem" className={item} onClick={act(() => apply(() => moveAt(doc, menuRow.ptr, -1), 'Moved up'))}>
                          Move up <span className="text-gray-400 text-[11px]">Alt+↑</span>
                        </button>
                        <button role="menuitem" className={item} onClick={act(() => apply(() => moveAt(doc, menuRow.ptr, 1), 'Moved down'))}>
                          Move down <span className="text-gray-400 text-[11px]">Alt+↓</span>
                        </button>
                        {!menuRow.parentArray && (
                          <button role="menuitem" className={item} onClick={act(() => startEdit(menuRow, 'key'))}>
                            Rename key
                          </button>
                        )}
                      </>
                    )}
                    {!menuRow.container && (
                      <button role="menuitem" className={item} onClick={act(() => startEdit(menuRow, 'value'))}>
                        Edit value <span className="text-gray-400 text-[11px]">Enter</span>
                      </button>
                    )}
                    <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Change type</div>
                    <div className="grid grid-cols-3 gap-1 px-2 pb-1">
                      {(['string', 'number', 'boolean', 'null', 'object', 'array'] as const).map((t) => (
                        <button key={t} role="menuitem" className="rounded-md border border-gray-200 dark:border-white/15 py-1 text-[11px] hover:border-gray-900 dark:hover:border-white" onClick={act(() => changeType(menuRow, t))}>
                          {t}
                        </button>
                      ))}
                    </div>
                    {menuRow.ptr && (
                      <>
                        <hr className="my-1 border-gray-100 dark:border-white/10" />
                        <button role="menuitem" className={cn(item, 'text-red-600 dark:text-red-400')} onClick={act(() => apply(() => removeAt(doc, menuRow.ptr), `Deleted ${menuRow.ptr}`))}>
                          Delete <span className="text-gray-400 text-[11px]">Del</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
};

const resolveValue = (doc: Value, ptr: string): Value | undefined => {
  let cur: Value | undefined = doc;
  for (const s of ptr.split('/').slice(1).map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (Array.isArray(cur)) cur = cur[Number(s)];
    else if (isStruct(cur)) cur = Object.prototype.hasOwnProperty.call(cur, s) ? cur[s] : undefined;
    else return undefined;
  }
  return cur;
};
