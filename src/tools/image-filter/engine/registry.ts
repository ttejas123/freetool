/*
 * The central filter registry: every filter's id, name, category, description, parameter
 * definitions, defaults, backend and processing function, in one place. The editor, the
 * thumbnails, the tests and (later) presets and exports all read from here.
 */
import { ARTISTIC } from './filters/artistic';
import { BASIC } from './filters/basic';
import { BLUR } from './filters/blur';
import { CINEMATIC } from './filters/cinematic';
import { COLOR } from './filters/color';
import { DISTORT } from './filters/distort';
import { GLITCH } from './filters/glitch';
import { PENCIL } from './filters/pencil';
import { PIXEL } from './filters/pixel';
import { PRINT } from './filters/print';
import { RETRO } from './filters/retro';
import { TEXTURE } from './filters/texture';
import { CATEGORY_ORDER, defaultsOf, type FilterCategory, type FilterDef, type Params } from './types';

export const FILTERS: FilterDef[] = [...BASIC, ...CINEMATIC, ...RETRO, ...COLOR, ...ARTISTIC, ...PENCIL, ...PRINT, ...PIXEL, ...GLITCH, ...BLUR, ...DISTORT, ...TEXTURE];

const BY_ID = new Map(FILTERS.map((f) => [f.id, f]));

export const getFilter = (id: string): FilterDef | undefined => BY_ID.get(id);

export const filtersIn = (c: FilterCategory) => FILTERS.filter((f) => f.category === c);

export const CATEGORIES = CATEGORY_ORDER.map((id) => ({ id, count: filtersIn(id).length }));

/** Defaults merged with given values (unknown keys dropped, wrong types replaced). */
export const paramsFor = (id: string, values?: Params): Params => {
  const f = getFilter(id);
  if (!f) return {};
  const out = defaultsOf(f.params);
  if (values)
    for (const p of f.params) {
      const v = values[p.key];
      if (v !== undefined && typeof v === typeof p.default) out[p.key] = v;
    }
  return out;
};

/** Case-insensitive search over names, descriptions and categories. */
export const searchFilters = (q: string) => {
  const t = q.trim().toLowerCase();
  if (!t) return FILTERS;
  return FILTERS.filter((f) => `${f.name} ${f.description} ${f.category} ${f.id}`.toLowerCase().includes(t));
};
