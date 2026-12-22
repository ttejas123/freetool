'use client';

/* Filters panel: search, category chips and a grid of live thumbnails of the user's own photo. */
import React, { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { CATEGORIES, FILTERS, searchFilters } from '../engine/registry';
import { CATEGORY_LABEL, type FilterCategory, type FilterDef } from '../engine/types';

export type CategoryPick = FilterCategory | 'all';

/** Phones and tablets get one scrolling row instead of a tall grid. */
const useCompact = () => {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setCompact(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return compact;
};

const Tile = ({ f, on, thumb, onPick, className }: { f: FilterDef | null; on: boolean; thumb?: string; onPick: () => void; className?: string }) => (
  <button
    type="button"
    onClick={onPick}
    aria-pressed={on}
    title={f?.description ?? 'Your photo without a filter'}
    className={cn(
      'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
      className,
      on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
    )}
  >
    <span className={cn('block aspect-[4/3] bg-ft-mist dark:bg-white/5 bg-cover bg-center', !thumb && f && 'animate-pulse')} style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} />
    <span className={cn('block px-2 py-1.5 min-h-[2.75rem] text-[12.5px] leading-tight font-medium line-clamp-2 break-words', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{f?.name ?? 'Original'}</span>
  </button>
);

export const FilterBrowser = ({
  selected,
  onPick,
  thumbs,
  original,
  category,
  onCategory,
  query,
  onQuery,
}: {
  selected: string | null;
  onPick: (id: string | null) => void;
  thumbs: Record<string, string>;
  /** Thumbnail of the photo without a filter. */
  original?: string;
  category: CategoryPick;
  onCategory: (c: CategoryPick) => void;
  query: string;
  onQuery: (q: string) => void;
}) => {
  const compact = useCompact();
  const searching = query.trim().length > 0;
  const list = searching ? searchFilters(query) : category === 'all' ? FILTERS : FILTERS.filter((f) => f.category === category);
  // "All" is grouped by category so the long list stays easy to scan
  const groups: [string, FilterDef[]][] = searching || category !== 'all' ? [['', list]] : CATEGORIES.map((c) => [CATEGORY_LABEL[c.id], list.filter((f) => f.category === c.id)]);

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 px-1 pb-3 bg-white dark:bg-[#0b0b0b]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={`Search ${FILTERS.length} filters`} aria-label="Search filters" className={cn(fieldClass, 'h-11 pl-10 pr-9')} />
          {searching && (
            <button type="button" onClick={() => onQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink dark:hover:text-white">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {!searching && (
          <div role="group" aria-label="Filter groups" className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {(['all', ...CATEGORIES.map((c) => c.id)] as CategoryPick[]).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => onCategory(c)}
                className={cn(
                  'h-8 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors',
                  category === c ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink' : 'bg-ft-mist text-gray-700 hover:text-ft-ink dark:bg-white/5 dark:text-gray-300 dark:hover:text-white',
                )}
              >
                {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        )}
      </div>

      {searching && !list.length && <p className="py-6 text-center text-sm text-gray-500">No filter matches “{query}”.</p>}

      {compact ? (
        <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 flex gap-2 overflow-x-auto pb-2 snap-x">
          {!searching && <Tile f={null} on={selected === null} thumb={original} onPick={() => onPick(null)} className="w-[92px] shrink-0 snap-start" />}
          {list.map((f) => (
            <Tile key={f.id} f={f} on={selected === f.id} thumb={thumbs[f.id]} onPick={() => onPick(f.id)} className="w-[92px] shrink-0 snap-start" />
          ))}
        </div>
      ) : groups.map(([title, items], gi) =>
        items.length ? (
          <section key={title || gi} className={cn(title && 'mt-4 first:mt-0')}>
            {title && <h3 className="mb-2 text-[13px] font-semibold text-ft-ink dark:text-white">{title}</h3>}
            <div className="grid grid-cols-3 gap-2">
              {gi === 0 && !searching && <Tile f={null} on={selected === null} thumb={original} onPick={() => onPick(null)} />}
              {items.map((f) => (
                <Tile key={f.id} f={f} on={selected === f.id} thumb={thumbs[f.id]} onPick={() => onPick(f.id)} />
              ))}
            </div>
          </section>
        ) : null,
      )}
    </div>
  );
};
