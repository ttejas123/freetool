/* Short helpers for writing filter definitions. */
import type { FilterCategory, FilterDef, ParamDef } from './types';

export const R = (key: string, label: string, min: number, max: number, def: number, step = 1, unit?: string, hint?: string): ParamDef => ({
  key,
  label,
  type: 'range',
  min,
  max,
  step,
  default: def,
  unit,
  hint,
});
export const C = (key: string, label: string, def: string): ParamDef => ({ key, label, type: 'color', default: def });
export const S = (key: string, label: string, options: [string, string][], def: string): ParamDef => ({
  key,
  label,
  type: 'select',
  options: options.map(([value, l]) => ({ value, label: l })),
  default: def,
});
export const T = (key: string, label: string, def: boolean): ParamDef => ({ key, label, type: 'toggle', default: def });

/** Common "how much" control, 0–100 %. */
export const AMOUNT = (def = 100) => R('amount', 'Amount', 0, 100, def, 1, '%');
/** Centre point controls (percent of width/height). */
export const CENTER = [R('cx', 'Centre across', 0, 100, 50, 1, '%'), R('cy', 'Centre down', 0, 100, 50, 1, '%')];

export const filter = (category: FilterCategory, id: string, name: string, description: string, params: ParamDef[], apply: FilterDef['apply'], css?: FilterDef['css']): FilterDef => ({
  id,
  name,
  category,
  description,
  params,
  backend: 'cpu',
  apply,
  css,
});
