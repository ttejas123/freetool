import { paletteAt } from '../engine/palettes';
import type { CategoryId, OptionKey, PatternConfig, PatternDef, RenderContext } from '../engine/types';

/** What a pattern author writes. Everything else is filled in by `definePatterns`. */
export interface PatternSpec {
  /** Unique within the category (the full id becomes `category-id`). */
  id: string;
  name: string;
  tags?: string[];
  w: number;
  h: number;
  /** Foreground colours used (default 1). */
  slots?: number;
  /** Uses strokes: true, or the default stroke width. */
  stroke?: boolean | number;
  /** Shape size reacts to the density control. */
  density?: boolean;
  /** Draws its own edge overflow (see PatternDef.wrap). Also disables spacing. */
  noWrap?: boolean;
  /** Index into PALETTES for the default colours. */
  palette?: number;
  defaults?: Partial<PatternConfig>;
  render: (ctx: RenderContext) => string;
}

/**
 * Turn a category's specs into registry entries. `paletteSeed` spreads default palettes so
 * neighbouring patterns in the gallery do not all share the same colours.
 */
export const definePatterns = (category: CategoryId, categoryTags: string[], paletteSeed: number, specs: PatternSpec[]): PatternDef[] =>
  specs.map((s, i) => {
    const pal = paletteAt(s.palette ?? paletteSeed + i * 7);
    const options: OptionKey[] = [];
    if (s.stroke) options.push('stroke');
    if (s.density) options.push('density');
    if (!s.noWrap) options.push('spacing');
    const tags = new Set([...categoryTags, ...(s.tags ?? []), ...s.name.toLowerCase().split(/\s+/)]);
    return {
      id: `${category}-${s.id}`,
      name: s.name,
      category,
      tags: [...tags],
      tile: { w: s.w, h: s.h },
      slots: Math.min(4, Math.max(1, s.slots ?? 1)),
      colors: { background: pal.colors[0], foreground: pal.colors.slice(1) },
      options,
      defaults: { ...(typeof s.stroke === 'number' ? { stroke: s.stroke } : {}), ...s.defaults },
      wrap: !s.noWrap,
      render: s.render,
    };
  });
