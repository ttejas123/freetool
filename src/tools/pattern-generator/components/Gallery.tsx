'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Heart, LayoutGrid, Maximize2, Search, X } from 'lucide-react';
import { SelectField, Switch, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { configFor, thumbnailUri } from '../engine/render';
import type { PatternConfig, PatternDef } from '../engine/types';
import { SORTS, type GalleryFilter, type GallerySort } from '../gallery/filter';
import { CATEGORIES, PATTERNS, countByCategory } from '../patterns';

const PAGE = 40;

/** One library card. Memoised: re-renders only when its own props change. */
const Card = memo(function Card({
  def,
  colours,
  selected,
  favorite,
  onSelect,
  onFavorite,
  onFullscreen,
}: {
  def: PatternDef;
  colours: Pick<PatternConfig, 'background' | 'colors' | 'invert'> | null;
  selected: boolean;
  favorite: boolean;
  onSelect: (id: string) => void;
  onFavorite: (id: string) => void;
  onFullscreen: (id: string) => void;
}) {
  const uri = useMemo(() => {
    const base = configFor(def);
    return thumbnailUri(def, colours ? { ...base, ...colours } : base);
  }, [def, colours]);
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onSelect(def.id)}
        aria-pressed={selected}
        title={def.name}
        className={cn(
          'block w-full overflow-hidden rounded-xl border-[1.5px] text-left transition-colors',
          selected ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
        )}
      >
        <span className="block h-20 bg-ft-mist" style={{ backgroundImage: `url("${uri}")` }} />
        <span className={cn('block px-2.5 py-1.5 text-[13px] font-medium truncate', selected ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
          {def.name}
        </span>
      </button>
      <div className="absolute right-1.5 top-1.5 flex gap-1">
        <button
          type="button"
          onClick={() => onFullscreen(def.id)}
          aria-label={`Preview ${def.name} full screen`}
          className="w-7 h-7 rounded-full grid place-items-center bg-white/90 dark:bg-black/70 text-ft-ink dark:text-white shadow-sm opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => onFavorite(def.id)}
          aria-pressed={favorite}
          aria-label={favorite ? `Remove ${def.name} from favourites` : `Add ${def.name} to favourites`}
          className={cn(
            'w-7 h-7 rounded-full grid place-items-center shadow-sm transition-opacity',
            favorite ? 'bg-ft-orange text-white opacity-100' : 'bg-white/90 dark:bg-black/70 text-ft-ink dark:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
          )}
        >
          <Heart className={cn('w-3 h-3', favorite && 'fill-current')} />
        </button>
      </div>
    </li>
  );
});

/** Pattern library for the editor's left panel ("Styles"). */
export function Gallery({
  list,
  selectedId,
  filter,
  onFilter,
  sort,
  onSort,
  query,
  onQuery,
  favorites,
  recents,
  onSelect,
  onFavorite,
  onFullscreen,
  useMine,
  onUseMine,
  mine,
}: {
  list: PatternDef[];
  selectedId: string;
  filter: GalleryFilter;
  onFilter: (f: GalleryFilter) => void;
  sort: GallerySort;
  onSort: (s: GallerySort) => void;
  query: string;
  onQuery: (q: string) => void;
  favorites: string[];
  recents: string[];
  onSelect: (id: string) => void;
  onFavorite: (id: string) => void;
  onFullscreen: (id: string) => void;
  useMine: boolean;
  onUseMine: () => void;
  mine: Pick<PatternConfig, 'background' | 'colors' | 'invert'>;
}) {
  // lazy loading: a page at a time, more when the end of the list scrolls into view
  const [shown, setShown] = useState(PAGE);
  const [lastKey, setLastKey] = useState('');
  const key = `${filter}|${sort}|${query}`;
  if (key !== lastKey) {
    setLastKey(key);
    setShown(PAGE);
  }
  const sentinel = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && setShown((n) => n + PAGE), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, list.length]);

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const colours = useMemo(() => (useMine ? mine : null), [useMine, mine]);
  const visible = list.slice(0, shown);

  const collections = [
    { value: 'all', label: `All collections (${PATTERNS.length})` },
    ...CATEGORIES.map((c) => ({ value: c.id, label: `${c.name} (${countByCategory[c.id]})` })),
  ];
  const quick: { value: GalleryFilter; label: string; icon: typeof Heart; count: number }[] = [
    { value: 'all', label: 'All', icon: LayoutGrid, count: PATTERNS.length },
    { value: 'favorites', label: 'Favourites', icon: Heart, count: favorites.length },
    { value: 'recent', label: 'Recent', icon: Clock, count: recents.length },
  ];

  const empty =
    filter === 'favorites' && !favorites.length
      ? 'No favourites yet. Tap the heart on a pattern to keep it here.'
      : filter === 'recent' && !recents.length
        ? 'Patterns you open show up here.'
        : 'No patterns match. Try another word or collection.';

  return (
    <div>
      <div className="relative mb-3">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={`Search ${PATTERNS.length} patterns`}
          aria-label="Search patterns by name or tag"
          className={cn(fieldClass, 'h-11 pl-10 pr-9')}
        />
        {query && (
          <button type="button" onClick={() => onQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full grid place-items-center text-gray-400 hover:text-ft-ink dark:hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="mb-3 grid grid-cols-3 gap-1.5" role="group" aria-label="Show">
        {quick.map((q) => {
          const on = filter === q.value;
          return (
            <button
              key={q.value}
              type="button"
              onClick={() => onFilter(q.value)}
              aria-pressed={on}
              className={cn(
                'h-10 rounded-xl border-[1.5px] text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors',
                on ? 'border-ft-purple bg-ft-lilac text-ft-ink dark:bg-ft-purple/20 dark:text-white' : 'border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <q.icon className="w-3.5 h-3.5" />
              {q.label}
            </button>
          );
        })}
      </div>

      <label htmlFor="pg-collection" className="sr-only">
        Collection
      </label>
      <SelectField
        id="pg-collection"
        value={filter === 'favorites' || filter === 'recent' ? 'all' : filter}
        onChange={(v) => onFilter(v as GalleryFilter)}
        options={collections}
        className="h-11 text-sm"
      />

      <div className="mt-2 mb-3 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <label htmlFor="pg-sort" className="sr-only">
            Sort patterns
          </label>
          <SelectField id="pg-sort" value={sort} onChange={(v) => onSort(v as GallerySort)} options={SORTS} className="h-11 text-sm" />
        </div>
        <span className="flex items-center gap-2 whitespace-nowrap text-sm text-gray-600 dark:text-gray-400">
          <span aria-hidden="true">My colours</span>
          <Switch checked={useMine} onChange={onUseMine} label="Preview patterns with my colours" />
        </span>
      </div>

      <p className="mb-3 text-sm text-gray-500 dark:text-gray-400" aria-live="polite">
        {list.length} {list.length === 1 ? 'pattern' : 'patterns'}
      </p>

      {list.length ? (
        <ul className="grid grid-cols-2 gap-2">
          {visible.map((p) => (
            <Card
              key={p.id}
              def={p}
              colours={colours}
              selected={p.id === selectedId}
              favorite={favSet.has(p.id)}
              onSelect={onSelect}
              onFavorite={onFavorite}
              onFullscreen={onFullscreen}
            />
          ))}
          {shown < list.length && (
            <li ref={sentinel} className="col-span-2 pt-2">
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="w-full h-10 rounded-xl border-[1.5px] border-gray-200 dark:border-white/15 text-sm font-semibold text-ft-ink dark:text-white hover:border-gray-900 dark:hover:border-white transition-colors"
              >
                Show more ({list.length - shown} left)
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">{empty}</p>
      )}
    </div>
  );
}
