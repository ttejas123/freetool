'use client';

/*
 * Palette library: original palettes by theme with search and filters, favourites, your saved
 * palettes, collections and recently used colours. Everything you save stays in this browser
 * (localStorage) and can be deleted here.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FolderPlus, Search, Star, Trash2, X } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { CATEGORIES, LIBRARY, type LibraryPalette } from '../engine/library';

const KEY = 'ft-palette-library-v1';
export interface SavedPalette {
  id: string;
  name: string;
  colors: string[];
  created: number;
}
export interface Collection {
  id: string;
  name: string;
  items: string[];
}
interface Store {
  favorites: string[];
  saved: SavedPalette[];
  collections: Collection[];
  recent: string[];
}
const EMPTY: Store = { favorites: [], saved: [], collections: [], recent: [] };

const load = (): Store => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return EMPTY;
    const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []);
    const hex = (a: unknown) => strs(a).filter((x) => /^#[0-9a-f]{6,8}$/i.test(x));
    return {
      favorites: strs(raw.favorites),
      saved: Array.isArray(raw.saved) ? raw.saved.filter((p: SavedPalette) => p && typeof p.id === 'string' && typeof p.name === 'string').map((p: SavedPalette) => ({ id: p.id, name: p.name.slice(0, 60), colors: hex(p.colors).slice(0, 16), created: Number(p.created) || 0 })) : [],
      collections: Array.isArray(raw.collections) ? raw.collections.filter((c: Collection) => c && typeof c.id === 'string').map((c: Collection) => ({ id: c.id, name: String(c.name).slice(0, 60), items: strs(c.items) })) : [],
      recent: hex(raw.recent).slice(0, 24),
    };
  } catch {
    return EMPTY;
  }
};

export const useLibrary = () => {
  const [store, setStore] = useState<Store>(EMPTY);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('All');
  useEffect(() => {
    const t = setTimeout(() => {
      setStore(load());
      setReady(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch {
      /* storage full or blocked */
    }
  }, [store, ready]);
  const up = (f: (s: Store) => Store) => setStore((s) => f(s));
  return {
    store,
    query,
    setQuery,
    filter,
    setFilter,
    toggleFav: (id: string) => up((s) => ({ ...s, favorites: s.favorites.includes(id) ? s.favorites.filter((x) => x !== id) : [...s.favorites, id] })),
    save: (name: string, colors: string[]) => up((s) => ({ ...s, saved: [{ id: `my-${Date.now().toString(36)}`, name: name.trim().slice(0, 60) || `Palette ${s.saved.length + 1}`, colors: colors.slice(0, 16), created: Date.now() }, ...s.saved] })),
    removeSaved: (id: string) => up((s) => ({ ...s, saved: s.saved.filter((p) => p.id !== id), favorites: s.favorites.filter((x) => x !== id), collections: s.collections.map((c) => ({ ...c, items: c.items.filter((x) => x !== id) })) })),
    addCollection: (name: string) => up((s) => ({ ...s, collections: [...s.collections, { id: `col-${Date.now().toString(36)}`, name: name.trim().slice(0, 60) || `Collection ${s.collections.length + 1}`, items: [] }] })),
    removeCollection: (id: string) => up((s) => ({ ...s, collections: s.collections.filter((c) => c.id !== id) })),
    toggleInCollection: (cid: string, pid: string) => up((s) => ({ ...s, collections: s.collections.map((c) => (c.id !== cid ? c : { ...c, items: c.items.includes(pid) ? c.items.filter((x) => x !== pid) : [...c.items, pid] })) })),
    pushRecent: (hexes: string[]) => up((s) => ({ ...s, recent: [...new Set([...hexes.map((h) => h.toLowerCase()), ...s.recent])].slice(0, 24) })),
    clearRecent: () => up((s) => ({ ...s, recent: [] })),
    clearAll: () => {
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* blocked */
      }
      setStore(EMPTY);
    },
  };
};
export type Library = ReturnType<typeof useLibrary>;

type AnyPalette = { id: string; name: string; colors: string[]; category?: string; tags?: string[] };
const allPalettes = (lib: Library): AnyPalette[] => [...lib.store.saved.map((p) => ({ ...p, category: 'Saved' })), ...LIBRARY];

/* ---------- stage: gallery ---------- */

export const LibraryStage = ({ lib, onApply }: { lib: Library; onApply: (p: AnyPalette) => void }) => {
  const { store, query, filter } = lib;
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    let l = allPalettes(lib);
    if (filter === 'Favourites') l = l.filter((p) => store.favorites.includes(p.id));
    else if (filter === 'Saved') l = l.filter((p) => p.category === 'Saved');
    else if (filter.startsWith('col-')) {
      const c = store.collections.find((x) => x.id === filter);
      l = l.filter((p) => c?.items.includes(p.id));
    } else if (filter !== 'All') l = l.filter((p) => p.category === filter);
    if (q) l = l.filter((p) => `${p.name} ${p.category ?? ''} ${(p.tags ?? []).join(' ')}`.toLowerCase().includes(q) || p.colors.some((c) => c.includes(q)));
    return l;
  }, [lib, store, query, filter]);

  return (
    <div className="absolute inset-0 overflow-auto bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-6">
      <p className="mb-3 text-[13px] text-gray-500 dark:text-gray-400">
        {list.length} palette{list.length === 1 ? '' : 's'}
        {filter !== 'All' ? ` · ${filter.startsWith('col-') ? store.collections.find((c) => c.id === filter)?.name : filter}` : ''}
        {query ? ` · “${query}”` : ''}
      </p>
      {list.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{filter === 'Favourites' ? 'Star a palette to keep it here.' : filter === 'Saved' ? 'Save your palette in the panel to keep it here.' : 'No palettes match.'}</p>
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((p) => {
            const fav = store.favorites.includes(p.id);
            return (
              <div key={p.id} className="rounded-xl bg-white dark:bg-[#141418] ring-1 ring-black/5 overflow-hidden">
                <button type="button" onClick={() => onApply(p)} className="block w-full text-left" aria-label={`Use ${p.name}`}>
                  <span className="flex h-20">
                    {p.colors.map((c, i) => (
                      <span key={i} className="flex-1" style={{ background: c }} />
                    ))}
                  </span>
                </button>
                <div className="flex items-center gap-1 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-ft-ink dark:text-white">{p.name}</span>
                    <span className="block text-[12px] text-gray-500 dark:text-gray-400">{p.category}</span>
                  </span>
                  {store.collections.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => e.target.value && lib.toggleInCollection(e.target.value, p.id)}
                      aria-label={`Add ${p.name} to a collection`}
                      className="h-8 w-8 rounded-lg bg-transparent text-transparent cursor-pointer appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%239ca3af%22 stroke-width=%222%22><path d=%22M12 10v6M9 13h6M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z%22/></svg>')] bg-[length:16px] bg-center bg-no-repeat hover:bg-ft-mist"
                      title="Add to a collection"
                    >
                      <option value="">Collection…</option>
                      {store.collections.map((c) => (
                        <option key={c.id} value={c.id} className="text-ft-ink">
                          {c.items.includes(p.id) ? '✓ ' : ''}
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" onClick={() => lib.toggleFav(p.id)} aria-pressed={fav} aria-label={fav ? `Unstar ${p.name}` : `Star ${p.name}`} className={cn('w-8 h-8 grid place-items-center rounded-lg hover:bg-ft-mist', fav ? 'text-amber-500' : 'text-gray-400')}>
                    <Star className="w-4 h-4" fill={fav ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-[12px] text-gray-500 dark:text-gray-400">Library palettes are original to FreeTool and free to use.</p>
    </div>
  );
};

/* ---------- panel ---------- */

export const LibraryPanel = ({ lib, current, onApply, onAddColor }: { lib: Library; current: string[]; onApply: (p: AnyPalette) => void; onAddColor: (hex: string) => void }) => {
  const [name, setName] = useState('');
  const [colName, setColName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const { store } = lib;
  const chips = ['All', 'Favourites', 'Saved', ...CATEGORIES];
  return (
    <>
      <PanelSection>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input value={lib.query} onChange={(e) => lib.setQuery(e.target.value)} placeholder="Search: calm, coffee, #2a9d8f" aria-label="Search palettes" className={cn(fieldClass, 'h-11 pl-9')} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c} type="button" aria-pressed={lib.filter === c} onClick={() => lib.setFilter(c)} className={cn('h-8 rounded-full px-3 text-[13px] font-medium border', lib.filter === c ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300')}>
              {c}
              {c === 'Favourites' && store.favorites.length ? ` ${store.favorites.length}` : ''}
              {c === 'Saved' && store.saved.length ? ` ${store.saved.length}` : ''}
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Save my palette" hint="Saved in this browser only. Nothing is uploaded.">
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" maxLength={60} aria-label="Palette name" className={cn(fieldClass, 'h-10 flex-1 min-w-0')} />
          <button type="button" onClick={() => {
            lib.save(name, current);
            setName('');
          }} className={cn(toolbarSecondary, 'h-10')}>
            Save
          </button>
        </div>
        {store.saved.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {store.saved.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <button type="button" onClick={() => onApply(p)} className="flex flex-1 min-w-0 items-center gap-2 text-left" aria-label={`Use ${p.name}`}>
                  <span className="flex h-6 w-20 shrink-0 rounded-md overflow-hidden ring-1 ring-black/10">
                    {p.colors.map((c, i) => (
                      <span key={i} className="flex-1" style={{ background: c }} />
                    ))}
                  </span>
                  <span className="truncate text-[13px] text-ft-ink dark:text-white">{p.name}</span>
                </button>
                <button type="button" onClick={() => lib.removeSaved(p.id)} className="w-7 h-7 grid place-items-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label={`Delete ${p.name}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>

      <PanelSection title="Collections">
        <div className="flex gap-2">
          <input value={colName} onChange={(e) => setColName(e.target.value)} placeholder="New collection" maxLength={60} aria-label="Collection name" className={cn(fieldClass, 'h-10 flex-1 min-w-0')} />
          <button type="button" onClick={() => {
            lib.addCollection(colName);
            setColName('');
          }} className={cn(toolbarSecondary, 'h-10')} aria-label="Create collection">
            <FolderPlus className="w-4 h-4" />
          </button>
        </div>
        {store.collections.length ? (
          <ul className="mt-3 space-y-1">
            {store.collections.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <button type="button" onClick={() => lib.setFilter(c.id)} className={cn('flex-1 text-left text-[13px] truncate', lib.filter === c.id ? 'text-ft-purple font-medium' : 'text-ft-ink dark:text-white')}>
                  {c.name} <span className="text-gray-400">· {c.items.length}</span>
                </button>
                <button type="button" onClick={() => lib.removeCollection(c.id)} className="w-7 h-7 grid place-items-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label={`Delete collection ${c.name}`}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">Create one, then use the folder button on any palette.</p>
        )}
      </PanelSection>

      <PanelSection title="Recent colours" action={store.recent.length ? <button type="button" onClick={lib.clearRecent} className="text-[13px] font-medium text-ft-purple hover:underline">Clear</button> : undefined}>
        {store.recent.length ? (
          <div className="flex flex-wrap gap-1.5">
            {store.recent.map((h) => (
              <button key={h} type="button" onClick={() => onAddColor(h)} title={`Add ${h} to the palette`} aria-label={`Add ${h}`} className="w-7 h-7 rounded-md ring-1 ring-black/10" style={{ background: h }} />
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-gray-500 dark:text-gray-400">Colours you copy, pick or apply show up here.</p>
        )}
      </PanelSection>

      <PanelSection>
        {confirm ? (
          <Note tone="warn">
            Delete all saved palettes, favourites, collections and recent colours from this browser?
            <span className="mt-2 flex gap-2">
              <button type="button" onClick={() => {
                lib.clearAll();
                setConfirm(false);
              }} className="font-semibold text-red-700 hover:underline">
                Delete
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="font-medium hover:underline">
                Cancel
              </button>
            </span>
          </Note>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="text-[13px] font-medium text-gray-500 hover:text-red-600">
            Delete all my saved data
          </button>
        )}
      </PanelSection>
    </>
  );
};

export type { LibraryPalette, AnyPalette };
