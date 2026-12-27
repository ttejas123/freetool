'use client';

/*
 * Presets: curated looks, your own saved looks, favourites, search, a random look, and JSON
 * import/export. Saved presets and favourites live in this browser's localStorage only, and can
 * be deleted here.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Download, Search, Shuffle, Star, Trash2, Upload, X } from 'lucide-react';
import { toolbarSecondary } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { PRESETS, PRESET_CATEGORIES, cleanPreset, exportPresets, importPresets, type Preset, type PresetCategory } from '../engine/presets';

const STORE = 'ft-image-filter-presets-v1';

/** Your presets and favourites, kept in localStorage. */
export const usePresetStore = () => {
  const [mine, setMine] = useState<Preset[]>([]);
  const [favs, setFavs] = useState<string[]>([]);
  const loaded = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const raw = JSON.parse(localStorage.getItem(STORE) ?? '{}') as { mine?: unknown[]; favs?: unknown[] };
        setMine((raw.mine ?? []).map(cleanPreset).filter((p): p is Preset => !!p));
        setFavs((raw.favs ?? []).filter((x): x is string => typeof x === 'string'));
      } catch {
        /* nothing saved, or storage is blocked */
      }
      loaded.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORE, JSON.stringify({ mine, favs }));
    } catch {
      /* storage full or blocked: presets still work for this visit */
    }
  }, [mine, favs]);
  return {
    mine,
    favs,
    save: (p: Preset) => setMine((m) => [p, ...m.filter((x) => x.name !== p.name)].slice(0, 200)),
    add: (list: Preset[]) => setMine((m) => [...list.map((p) => ({ ...p, id: m.some((x) => x.id === p.id) ? `${p.id}-${Math.random().toString(36).slice(2, 6)}` : p.id })), ...m].slice(0, 200)),
    remove: (id: string) => {
      setMine((m) => m.filter((x) => x.id !== id));
      setFavs((f) => f.filter((x) => x !== id));
    },
    clear: () => {
      setMine([]);
      setFavs([]);
    },
    toggleFav: (id: string) => setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id])),
  };
};
export type PresetStore = ReturnType<typeof usePresetStore>;

type Group = 'all' | 'favs' | 'mine' | PresetCategory;

export const PresetsPanel = ({
  store,
  thumbs,
  active,
  hasPhoto,
  canSave,
  onApply,
  onSave,
  onRandom,
  onGroup,
}: {
  store: PresetStore;
  thumbs: Record<string, string>;
  active: string | null;
  hasPhoto: boolean;
  /** True when the photo has something worth saving. */
  canSave: boolean;
  onApply: (p: Preset) => void;
  /** Saves the current edit under a name. */
  onSave: (name: string) => void;
  onRandom: () => void;
  /** Tells the page which presets are on screen, so their thumbnails render first. */
  onGroup?: (ids: string[]) => void;
}) => {
  const [group, setGroup] = useState<Group>('all');
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const all = [...store.mine, ...PRESETS];
  const q = query.trim().toLowerCase();
  const catLabel = (c: Preset['category']) => (c === 'mine' ? 'Mine' : (PRESET_CATEGORIES.find((x) => x.value === c)?.label ?? ''));
  const list = all.filter((p) => {
    if (q) return p.name.toLowerCase().includes(q) || catLabel(p.category).toLowerCase().includes(q);
    if (group === 'all') return true;
    if (group === 'favs') return store.favs.includes(p.id);
    return p.category === group;
  });
  const listKey = list.map((p) => p.id).join(',');
  useEffect(() => {
    onGroup?.(listKey ? listKey.split(',') : []);
    // listKey stands for list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  const groups: { value: Group; label: string }[] = [
    { value: 'all', label: 'All' },
    ...(store.favs.length ? [{ value: 'favs' as const, label: 'Favourites' }] : []),
    ...(store.mine.length ? [{ value: 'mine' as const, label: 'Mine' }] : []),
    ...PRESET_CATEGORIES,
  ];

  const download = () => {
    const blob = new Blob([exportPresets(store.mine)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'image-filter-presets.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const upload = async (f: File) => {
    try {
      if (f.size > 5e6) throw new Error('That file is too big for a presets file (over 5 MB).');
      const list = importPresets(await f.text());
      store.add(list);
      setGroup('mine');
      setMsg({ text: `Added ${list.length} preset${list.length === 1 ? '' : 's'}.`, tone: 'info' });
    } catch (e) {
      setMsg({ text: (e as Error).message, tone: 'error' });
    }
  };

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 px-1 pb-3 bg-white dark:bg-[#0b0b0b]">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${all.length} presets`} aria-label="Search presets" className={cn(fieldClass, 'h-11 pl-10 pr-9')} />
            {q && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button type="button" onClick={onRandom} disabled={!hasPhoto} className={cn(toolbarSecondary, 'h-11 w-11 px-0 shrink-0')} aria-label="Random look" title="Random look">
            <Shuffle className="w-4 h-4" />
          </button>
        </div>
        {!q && (
          <div role="group" aria-label="Preset groups" className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {groups.map((g) => (
              <button
                key={g.value}
                type="button"
                aria-pressed={group === g.value}
                onClick={() => setGroup(g.value)}
                className={cn(
                  'h-8 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors',
                  group === g.value ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink' : 'bg-ft-mist text-gray-700 hover:text-ft-ink dark:bg-white/5 dark:text-gray-300 dark:hover:text-white',
                )}
              >
                {g.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!list.length && <p className="py-6 text-center text-sm text-gray-500">{q ? `No preset matches “${query}”.` : 'Nothing here yet.'}</p>}
      <div className="grid grid-cols-2 gap-2">
        {list.map((p) => {
          const on = active === p.id;
          const fav = store.favs.includes(p.id);
          return (
            <div key={p.id} className={cn('relative rounded-xl overflow-hidden border-[1.5px] transition-colors', on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white')}>
              <button type="button" onClick={() => onApply(p)} disabled={!hasPhoto} aria-pressed={on} className="block w-full text-left disabled:cursor-not-allowed">
                <span className={cn('block aspect-[4/3] bg-ft-mist dark:bg-white/5 bg-cover bg-center', hasPhoto && !thumbs[p.id] && 'animate-pulse')} style={thumbs[p.id] ? { backgroundImage: `url(${thumbs[p.id]})` } : undefined} />
                <span className={cn('block px-2 pr-8 py-1.5 text-[12.5px] leading-tight font-medium truncate', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{p.name}</span>
              </button>
              <button
                type="button"
                onClick={() => store.toggleFav(p.id)}
                aria-pressed={fav}
                aria-label={fav ? `Remove ${p.name} from favourites` : `Add ${p.name} to favourites`}
                title={fav ? 'Favourite' : 'Add to favourites'}
                className="absolute right-1 bottom-0.5 w-7 h-7 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink dark:hover:text-white"
              >
                <Star className={cn('w-3.5 h-3.5', fav && 'fill-ft-ink text-ft-ink dark:fill-white dark:text-white')} />
              </button>
              {p.category === 'mine' && (
                <button
                  type="button"
                  onClick={() => store.remove(p.id)}
                  aria-label={`Delete ${p.name}`}
                  title="Delete this preset"
                  className="absolute right-1.5 top-1.5 w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-600 hover:text-ft-ink dark:bg-black/70 dark:text-gray-300 dark:hover:text-white"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <section className="mt-6 border-t border-gray-100 dark:border-white/10 pt-4">
        <h3 className="mb-2.5 text-[15px] font-semibold text-ft-ink dark:text-white">Save your look</h3>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSave) return;
            onSave(name || 'My preset');
            setName('');
            setGroup('mine');
            setMsg({ text: 'Saved in this browser. Only you can see it.', tone: 'info' });
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name" aria-label="Preset name" className={cn(fieldClass, 'h-11 flex-1 min-w-0')} />
          <button type="submit" disabled={!canSave} className={cn(toolbarSecondary, 'h-11 shrink-0')}>
            Save
          </button>
        </form>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className={toolbarSecondary}>
            <Upload className="w-4 h-4" />
            Import
          </button>
          <button type="button" onClick={download} disabled={!store.mine.length} className={toolbarSecondary}>
            <Download className="w-4 h-4" />
            Export
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = '';
          }}
        />
        {msg && (
          <div className="mt-3">
            <Note tone={msg.tone}>{msg.text}</Note>
          </div>
        )}
        {store.mine.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (confirm(`Delete all ${store.mine.length} of your saved presets and favourites from this browser?`)) store.clear();
            }}
            className="mt-3 text-[13px] text-gray-500 underline underline-offset-2 hover:text-ft-ink dark:hover:text-white"
          >
            Delete all my presets
          </button>
        )}
      </section>
    </div>
  );
};
