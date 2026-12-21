import type { CategoryId, PatternDef } from '../engine/types';
import { CATEGORIES, PATTERNS, categoryName } from '../patterns';

/** "Featured" order: one pattern from each category in turn, so the first screen shows the range. */
const FEATURED = (() => {
  const rank = new Map<string, number>();
  const lists = CATEGORIES.map((c) => PATTERNS.filter((p) => p.category === c.id));
  const longest = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const l of lists) if (l[i]) rank.set(l[i].id, rank.size);
  return rank;
})();

export type GalleryFilter = 'all' | 'favorites' | 'recent' | CategoryId;
export type GallerySort = 'featured' | 'az' | 'za' | 'colours' | 'category';

export const SORTS: { value: GallerySort; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'az', label: 'Name A–Z' },
  { value: 'za', label: 'Name Z–A' },
  { value: 'colours', label: 'Most colours' },
  { value: 'category', label: 'Category' },
];

export const isFilter = (v: unknown): v is GalleryFilter =>
  v === 'all' || v === 'favorites' || v === 'recent' || CATEGORIES.some((c) => c.id === v);
export const isSort = (v: unknown): v is GallerySort => SORTS.some((s) => s.value === v);

/** Every word of the query must appear in the name, a tag or the category name. */
const matches = (p: PatternDef, words: string[]) => {
  if (!words.length) return true;
  const hay = `${p.name} ${p.tags.join(' ')} ${categoryName(p.category)}`.toLowerCase();
  return words.every((w) => hay.includes(w));
};

export const filterPatterns = (
  all: PatternDef[],
  opts: { filter: GalleryFilter; query: string; sort: GallerySort; favorites: string[]; recents: string[] },
) => {
  const words = opts.query.toLowerCase().split(/\s+/).filter(Boolean);
  let list: PatternDef[];
  if (opts.filter === 'recent') {
    // most recent first; sorting does not apply
    const byId = new Map(all.map((p) => [p.id, p]));
    return opts.recents.map((id) => byId.get(id)).filter((p): p is PatternDef => !!p && matches(p, words));
  }
  if (opts.filter === 'favorites') {
    const fav = new Set(opts.favorites);
    list = all.filter((p) => fav.has(p.id));
  } else if (opts.filter === 'all') list = all;
  else list = all.filter((p) => p.category === opts.filter);
  list = list.filter((p) => matches(p, words));
  const featured = (a: PatternDef, b: PatternDef) => (FEATURED.get(a.id) ?? 0) - (FEATURED.get(b.id) ?? 0);
  switch (opts.sort) {
    case 'az':
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    case 'za':
      return [...list].sort((a, b) => b.name.localeCompare(a.name));
    case 'colours':
      return [...list].sort((a, b) => b.slots - a.slots || featured(a, b));
    case 'category':
      return [...list].sort((a, b) => categoryName(a.category).localeCompare(categoryName(b.category)) || featured(a, b));
    default:
      return [...list].sort(featured);
  }
};
