/*
 * Presets: named combinations of adjustments and filter layers. Curated presets, the user's own
 * presets and random looks all become the same EditState the editor renders, through the same
 * pipeline, so a preset thumbnail always matches what the editor shows.
 */
import { DEFAULT_ADJUST, type Adjustments, type Balance, type Colour, type Curves, type Detail, type GradientMap, type Levels, type Light } from './adjust';
import { BLEND_MODES, type BlendMode } from './blend';
import { NEW_MASK, type MaskSpec } from './mask';
import type { EditState, FilterLayer } from './pipeline';
import { FILTERS, getFilter, paramsFor } from './registry';
import type { Params } from './types';

export type PresetCategory = 'portrait' | 'landscape' | 'food' | 'product' | 'architecture' | 'vintage' | 'cinematic' | 'social';

export const PRESET_CATEGORIES: { value: PresetCategory; label: string }[] = [
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
  { value: 'food', label: 'Food' },
  { value: 'product', label: 'Product' },
  { value: 'architecture', label: 'Buildings' },
  { value: 'vintage', label: 'Vintage' },
  { value: 'cinematic', label: 'Cinematic' },
  { value: 'social', label: 'Social' },
];

export interface AdjustPatch {
  light?: Partial<Light>;
  colour?: Partial<Colour>;
  detail?: Partial<Detail>;
  curves?: Partial<Curves>;
  levels?: Partial<Levels>;
  balance?: Partial<Balance>;
  gradient?: Partial<GradientMap>;
}

export interface LookLayer {
  id: string;
  params?: Params;
  amount?: number;
  opacity?: number;
  blend?: BlendMode;
  mask?: MaskSpec | null;
  visible?: boolean;
}

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory | 'mine';
  adjust?: AdjustPatch;
  layers: LookLayer[];
}

export const mergeAdjust = (p: AdjustPatch = {}): Adjustments => ({
  light: { ...DEFAULT_ADJUST.light, ...p.light },
  colour: { ...DEFAULT_ADJUST.colour, ...p.colour },
  detail: { ...DEFAULT_ADJUST.detail, ...p.detail },
  curves: { ...DEFAULT_ADJUST.curves, ...p.curves },
  levels: { ...DEFAULT_ADJUST.levels, ...p.levels },
  balance: { ...DEFAULT_ADJUST.balance, ...p.balance },
  gradient: { ...DEFAULT_ADJUST.gradient, ...p.gradient },
});

let n = 0;
export const layerKey = () => `l${Date.now().toString(36)}${(n++).toString(36)}`;

/** A layer with every field filled in, ready for the stack. */
export const toLayer = (l: LookLayer): FilterLayer => ({
  key: layerKey(),
  id: l.id,
  params: paramsFor(l.id, l.params ?? {}),
  amount: l.amount ?? 100,
  opacity: l.opacity ?? 100,
  blend: l.blend ?? 'normal',
  visible: l.visible ?? true,
  mask: l.mask ?? null,
});

export const presetState = (p: Preset, seed = 1): EditState => ({ adjust: mergeAdjust(p.adjust), layers: p.layers.filter((l) => getFilter(l.id)).map(toLayer), seed });

const S = (shadows: [number, number, number], midtones: [number, number, number], highlights: [number, number, number]): Partial<Balance> => ({ shadows, midtones, highlights, preserve: true });

/* ---------- curated: 7 per category ---------- */

export const PRESETS: Preset[] = [
  // portraits: kind to skin, soft contrast
  { id: 'p-soft-skin', name: 'Soft skin', category: 'portrait', adjust: { light: { exposure: 6, highlights: -20, shadows: 18 }, colour: { temperature: 6, vibrance: 10 }, detail: { clarity: -15 } }, layers: [{ id: 'soft-focus', params: { radius: 14, glow: 30 }, amount: 45 }] },
  { id: 'p-warm-glow', name: 'Warm glow', category: 'portrait', adjust: { colour: { temperature: 18, vibrance: 12 }, light: { shadows: 12 } }, layers: [{ id: 'golden-hour', params: { warmth: 40, glow: 30 }, amount: 70 }] },
  { id: 'p-studio-mono', name: 'Studio mono', category: 'portrait', adjust: { light: { contrast: 18, blacks: -10 } }, layers: [{ id: 'black-white', params: { red: 60, green: 30, blue: 10, contrast: 15 } }] },
  { id: 'p-pastel-film', name: 'Pastel film', category: 'portrait', adjust: { light: { shadows: 15 } }, layers: [{ id: 'portrait-film', params: { soft: 40, warm: 50, pastel: 50 } }] },
  { id: 'p-rosy', name: 'Rosy', category: 'portrait', adjust: { colour: { tint: 10, temperature: 8 }, balance: S([0, 0, 0], [8, -6, 0], [6, -4, -6]) }, layers: [{ id: 'fade', params: { lift: 20, soften: 10, mute: 10 }, amount: 60 }] },
  { id: 'p-clean-bright', name: 'Clean and bright', category: 'portrait', adjust: { light: { exposure: 12, highlights: -25, shadows: 25, whites: 10 }, colour: { vibrance: 15 }, detail: { sharpness: 15 } }, layers: [] },
  { id: 'p-moody-face', name: 'Moody', category: 'portrait', adjust: { light: { exposure: -8, contrast: 20, highlights: -30 }, colour: { saturation: -25, temperature: -6 } }, layers: [{ id: 'vignette', params: { amount: 50, feather: 70 } }] },

  // landscapes: depth, sky and greens
  { id: 'l-vivid-nature', name: 'Vivid nature', category: 'landscape', adjust: { colour: { vibrance: 35, saturation: 8 }, light: { contrast: 12, highlights: -20, shadows: 10 }, detail: { clarity: 20 } }, layers: [] },
  { id: 'l-clear-sky', name: 'Clear sky', category: 'landscape', adjust: { light: { highlights: -35 }, colour: { vibrance: 20, temperature: -6 } }, layers: [{ id: 'dehaze', params: { amount: 50 }, amount: 80 }] },
  { id: 'l-golden-valley', name: 'Golden valley', category: 'landscape', adjust: { colour: { temperature: 20, vibrance: 15 } }, layers: [{ id: 'golden-hour', params: { warmth: 60, glow: 45 } }] },
  { id: 'l-big-hdr', name: 'Big HDR', category: 'landscape', adjust: { colour: { vibrance: 15 } }, layers: [{ id: 'hdr', params: { strength: 55, detail: 90 } }] },
  { id: 'l-misty', name: 'Misty morning', category: 'landscape', adjust: { light: { contrast: -18, shadows: 20 }, colour: { saturation: -20, temperature: -10 } }, layers: [{ id: 'fade', params: { lift: 45, soften: 30, mute: 30 } }] },
  { id: 'l-infrared', name: 'Infrared', category: 'landscape', layers: [{ id: 'infrared', params: { foliage: 80, glow: 30 } }] },
  { id: 'l-tiny-world', name: 'Tiny world', category: 'landscape', adjust: { colour: { vibrance: 25 }, light: { contrast: 15 } }, layers: [{ id: 'tilt-shift', params: { band: 18, blur: 14, saturation: 40 } }] },

  // food: warm, saturated, crisp
  { id: 'f-fresh', name: 'Fresh', category: 'food', adjust: { light: { exposure: 8, shadows: 18 }, colour: { vibrance: 30, temperature: 6 }, detail: { sharpness: 25 } }, layers: [] },
  { id: 'f-cosy-cafe', name: 'Cosy café', category: 'food', adjust: { colour: { temperature: 22, saturation: -5 }, light: { contrast: 10 } }, layers: [{ id: 'fade', params: { lift: 25, soften: 10, mute: 15 }, amount: 70 }, { id: 'vignette', params: { amount: 35 } }] },
  { id: 'f-crisp-greens', name: 'Crisp greens', category: 'food', adjust: { colour: { vibrance: 35, tint: -6 }, detail: { clarity: 15, sharpness: 20 } }, layers: [] },
  { id: 'f-dark-table', name: 'Dark table', category: 'food', adjust: { light: { exposure: -10, contrast: 25, highlights: -15, blacks: -20 }, colour: { vibrance: 20 } }, layers: [{ id: 'vignette', params: { amount: 60, feather: 70 } }] },
  { id: 'f-bright-brunch', name: 'Bright brunch', category: 'food', adjust: { light: { exposure: 15, whites: 15, shadows: 20 }, colour: { vibrance: 20, temperature: 4 } }, layers: [] },
  { id: 'f-sweet', name: 'Sweet pastel', category: 'food', layers: [{ id: 'pastel', params: { light: 40, soft: 30, tint: '#ffd6e8', tintAmount: 20 } }] },
  { id: 'f-rustic', name: 'Rustic', category: 'food', adjust: { colour: { temperature: 15, saturation: -12 }, detail: { clarity: 20 } }, layers: [{ id: 'film-grain', params: { amount: 25 } }] },

  // products: neutral, clean, sharp
  { id: 'e-clean-white', name: 'Clean white', category: 'product', adjust: { light: { exposure: 12, whites: 25, highlights: 10, shadows: 15 }, colour: { saturation: -5 }, detail: { sharpness: 25 } }, layers: [] },
  { id: 'e-true-colour', name: 'True colour', category: 'product', layers: [{ id: 'auto-color', params: { clip: 0.5, balance: 80 } }, { id: 'unsharp', params: { amount: 60, radius: 1.2 } }] },
  { id: 'e-pop', name: 'Colour pop', category: 'product', adjust: { colour: { vibrance: 40 }, light: { contrast: 18 }, detail: { clarity: 15 } }, layers: [] },
  { id: 'e-auto-fix', name: 'Auto fix', category: 'product', layers: [{ id: 'auto-enhance', params: { strength: 60, vivid: 30 } }] },
  { id: 'e-matte-catalog', name: 'Matte catalogue', category: 'product', adjust: { levels: { outBlack: 18 }, light: { contrast: -5 }, colour: { saturation: -10 } }, layers: [] },
  { id: 'e-sharp-detail', name: 'Sharp detail', category: 'product', adjust: { detail: { clarity: 30, sharpness: 40, noise: 15 } }, layers: [] },
  { id: 'e-spotlight', name: 'Spotlight', category: 'product', layers: [{ id: 'spotlight', params: { radius: 45, ambient: 60, soft: 60 } }] },

  // buildings: lines, contrast, cool tones
  { id: 'a-crisp-lines', name: 'Crisp lines', category: 'architecture', adjust: { light: { contrast: 18 }, detail: { clarity: 35, sharpness: 30 } }, layers: [] },
  { id: 'a-concrete', name: 'Concrete', category: 'architecture', adjust: { colour: { saturation: -55, temperature: -8 }, light: { contrast: 25 }, detail: { clarity: 30 } }, layers: [] },
  { id: 'a-blueprint', name: 'Blueprint', category: 'architecture', layers: [{ id: 'blueprint', params: { detail: 55, grid: 30 } }] },
  { id: 'a-city-night', name: 'City night', category: 'architecture', adjust: { colour: { temperature: -15, vibrance: 20 }, light: { contrast: 20 } }, layers: [{ id: 'bloom', params: { threshold: 190, radius: 20, intensity: 90 } }] },
  { id: 'a-graphic-bw', name: 'Graphic B&W', category: 'architecture', adjust: { light: { contrast: 35, blacks: -20, whites: 15 } }, layers: [{ id: 'black-white', params: { red: 30, green: 40, blue: 50, contrast: 30 } }] },
  { id: 'a-warm-stone', name: 'Warm stone', category: 'architecture', adjust: { colour: { temperature: 15, vibrance: 10 }, detail: { clarity: 25 } }, layers: [{ id: 'dehaze', params: { amount: 30 }, amount: 70 }] },
  { id: 'a-ink-drawing', name: 'Ink drawing', category: 'architecture', layers: [{ id: 'ink-outline', params: { detail: 60, thickness: 1 } }] },

  // vintage
  { id: 'v-faded-70s', name: 'Faded 70s', category: 'vintage', layers: [{ id: 'seventies', params: { amber: 60, olive: 50, fade: 35 } }, { id: 'film-grain', params: { amount: 25 } }] },
  { id: 'v-old-photo', name: 'Old photo', category: 'vintage', layers: [{ id: 'sepia', params: { tone: 70, fade: 25 } }, { id: 'film-damage', params: { scratches: 6, dust: 30 } }, { id: 'vignette', params: { amount: 55 } }] },
  { id: 'v-instant', name: 'Instant', category: 'vintage', layers: [{ id: 'instant-photo', params: { shift: 60, soft: 30, frame: true } }] },
  { id: 'v-lomo', name: 'Lomo', category: 'vintage', layers: [{ id: 'lomo', params: { saturation: 60, vignette: 70 } }] },
  { id: 'v-super8', name: 'Home movie', category: 'vintage', layers: [{ id: 'super8', params: { grain: 50, soft: 35 } }, { id: 'light-leak', params: { strength: 45 }, blend: 'screen' }] },
  { id: 'v-tintype', name: 'Tintype', category: 'vintage', layers: [{ id: 'tintype', params: { silver: 60, vignette: 70, wear: 35 } }] },
  { id: 'v-cross', name: 'Cross processed', category: 'vintage', layers: [{ id: 'cross-process', params: { amount: 75 } }, { id: 'film-grain', params: { amount: 20 } }] },

  // cinematic
  { id: 'c-teal-orange', name: 'Teal and orange', category: 'cinematic', layers: [{ id: 'teal-orange', params: { strength: 60, contrast: 30 } }, { id: 'letterbox', params: { ratio: '2.39' } }] },
  { id: 'c-bleach', name: 'Bleach bypass', category: 'cinematic', layers: [{ id: 'bleach-bypass', params: { silver: 60, contrast: 50 } }] },
  { id: 'c-noir', name: 'Noir', category: 'cinematic', layers: [{ id: 'noir', params: { contrast: 60, crush: 30, grain: 15 } }, { id: 'vignette', params: { amount: 60 } }] },
  { id: 'c-night', name: 'Day for night', category: 'cinematic', layers: [{ id: 'day-for-night', params: { dark: 60, blue: 70 } }] },
  { id: 'c-blockbuster', name: 'Blockbuster', category: 'cinematic', adjust: { light: { contrast: 15 } }, layers: [{ id: 'split-tone', params: { shadow: '#1f6f8b', highlight: '#f2a65a', amount: 55 } }, { id: 'anamorphic-flare', params: { strength: 60 }, blend: 'screen' }, { id: 'letterbox', params: { ratio: '2.39' } }] },
  { id: 'c-technicolor', name: 'Technicolor', category: 'cinematic', layers: [{ id: 'technicolor', params: { amount: 80 } }] },
  { id: 'c-green-code', name: 'Green code', category: 'cinematic', layers: [{ id: 'matrix', params: { green: 65, crush: 40 } }, { id: 'film-grain', params: { amount: 20 } }] },

  // social
  { id: 's-dreamy', name: 'Dreamy', category: 'social', adjust: { light: { exposure: 8 } }, layers: [{ id: 'bloom', params: { threshold: 140, radius: 30, intensity: 80 }, blend: 'screen', opacity: 70 }, { id: 'pastel', params: { light: 30, tintAmount: 15 } }] },
  { id: 's-duotone-pop', name: 'Duotone pop', category: 'social', layers: [{ id: 'duotone', params: { dark: '#2a1a6e', light: '#d4fbb6' } }] },
  { id: 's-retro-wave', name: 'Retro wave', category: 'social', layers: [{ id: 'tritone', params: { dark: '#1b1340', mid: '#d6336c', light: '#ffe8a3' } }, { id: 'scanlines', params: { spacing: 4, dark: 30 }, opacity: 60 }] },
  { id: 's-vhs', name: 'VHS', category: 'social', layers: [{ id: 'vhs', params: { bleed: 50, tracking: 40 } }] },
  { id: 's-glitch', name: 'Glitch', category: 'social', layers: [{ id: 'rgb-shift', params: { distance: 8 } }, { id: 'slice-shift', params: { slices: 10, shift: 30 }, opacity: 80 }] },
  { id: 's-comic', name: 'Comic', category: 'social', layers: [{ id: 'cartoon', params: { levels: 5, edge: 55 } }, { id: 'halftone', params: { size: 6, color: true }, blend: 'multiply', opacity: 40 }] },
  { id: 's-riso', name: 'Riso print', category: 'social', layers: [{ id: 'risograph', params: { ink1: '#ff48b0', ink2: '#0078bf' } }] },
];

/* ---------- the user's presets: validation for storage and import ---------- */

const BLENDS = new Set(BLEND_MODES.map((b) => b.value));
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Keeps only known filters, known parameters of the right type, and in-range numbers. */
export const cleanLayer = (raw: unknown): LookLayer | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const f = typeof r.id === 'string' ? getFilter(r.id) : undefined;
  if (!f) return null;
  const params: Params = {};
  const src = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  for (const d of f.params) {
    const v = src[d.key];
    if (d.type === 'range') params[d.key] = num(v, d.min, d.max, d.default);
    else if (d.type === 'toggle') params[d.key] = typeof v === 'boolean' ? v : d.default;
    else if (d.type === 'color') params[d.key] = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d.default;
    else params[d.key] = typeof v === 'string' && d.options.some((o) => o.value === v) ? v : d.default;
  }
  return {
    id: f.id,
    params,
    amount: num(r.amount, 0, 100, 100),
    opacity: num(r.opacity, 0, 100, 100),
    blend: typeof r.blend === 'string' && BLENDS.has(r.blend as BlendMode) ? (r.blend as BlendMode) : 'normal',
    visible: r.visible !== false,
    mask: cleanMask(r.mask),
  };
};

const pt = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [num(v[0], -1, 2, 0), num(v[1], -1, 2, 0)] : null);

export const cleanMask = (raw: unknown): MaskSpec | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = (r.shape ?? {}) as Record<string, unknown>;
  const f = (k: string, lo = -1, hi = 2, d = 0) => num(s[k], lo, hi, d);
  let shape: MaskSpec['shape'];
  switch (s.kind) {
    case 'rect':
      shape = { kind: 'rect', x: f('x'), y: f('y'), w: f('w', 0, 3), h: f('h', 0, 3) };
      break;
    case 'ellipse':
      shape = { kind: 'ellipse', cx: f('cx'), cy: f('cy'), rx: f('rx', 0, 3), ry: f('ry', 0, 3) };
      break;
    case 'radial':
      shape = { kind: 'radial', cx: f('cx'), cy: f('cy'), rx: f('rx', 0, 3), ry: f('ry', 0, 3), inner: f('inner', 0, 1) };
      break;
    case 'linear':
      shape = { kind: 'linear', x0: f('x0'), y0: f('y0'), x1: f('x1'), y1: f('y1', -1, 2, 1) };
      break;
    case 'polygon':
      shape = { kind: 'polygon', points: (Array.isArray(s.points) ? s.points : []).slice(0, 500).map(pt).filter((p): p is [number, number] => !!p) };
      break;
    case 'color':
      shape = { kind: 'color', color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#888888', tolerance: f('tolerance', 0, 100, 10), softness: f('softness', 0, 100, 5) };
      break;
    case 'subject':
      shape = { kind: 'subject' };
      break;
    case 'none':
      shape = { kind: 'none' };
      break;
    default:
      shape = { kind: 'all' };
  }
  const strokes = (Array.isArray(r.strokes) ? r.strokes : []).slice(0, 400).flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const st = x as Record<string, unknown>;
    const points = (Array.isArray(st.points) ? st.points : []).slice(0, 4000).map(pt).filter((p): p is [number, number] => !!p);
    if (!points.length) return [];
    return [{ mode: st.mode === 'erase' ? ('erase' as const) : ('paint' as const), size: num(st.size, 0.001, 1, 0.05), hardness: num(st.hardness, 0, 1, 0.5), opacity: num(st.opacity, 0, 1, 1), points }];
  });
  return { ...NEW_MASK, shape, strokes, invert: r.invert === true, expand: num(r.expand, -100, 100, 0), feather: num(r.feather, 0, 200, 0), opacity: num(r.opacity, 0, 1, 1) };
};

const cleanAdjust = (raw: unknown): AdjustPatch => {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, Record<string, unknown>>;
  const group = <T extends object>(k: keyof Adjustments, lo: number, hi: number): Partial<T> => {
    const g = r[k];
    if (!g || typeof g !== 'object') return {};
    const out: Record<string, number> = {};
    for (const key of Object.keys(DEFAULT_ADJUST[k])) if (typeof g[key] === 'number') out[key] = num(g[key], lo, hi, 0);
    return out as Partial<T>;
  };
  const patch: AdjustPatch = { light: group<Light>('light', -100, 100), colour: group<Colour>('colour', -180, 180), detail: group<Detail>('detail', -100, 100) };
  const lv = r.levels;
  if (lv && typeof lv === 'object')
    patch.levels = { inBlack: num(lv.inBlack, 0, 253, 0), inWhite: num(lv.inWhite, 2, 255, 255), gamma: num(lv.gamma, 0.1, 9.99, 1), outBlack: num(lv.outBlack, 0, 255, 0), outWhite: num(lv.outWhite, 0, 255, 255) };
  const trio = (v: unknown): [number, number, number] => (Array.isArray(v) && v.length === 3 ? [num(v[0], -100, 100, 0), num(v[1], -100, 100, 0), num(v[2], -100, 100, 0)] : [0, 0, 0]);
  const b = r.balance;
  if (b && typeof b === 'object') patch.balance = { shadows: trio(b.shadows), midtones: trio(b.midtones), highlights: trio(b.highlights), preserve: b.preserve !== false };
  const curve = (v: unknown) => {
    const pts = (Array.isArray(v) ? v : []).filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x)));
    return pts.length >= 2 ? pts.slice(0, 32).map(([x, y]) => [num(x, 0, 255, 0), num(y, 0, 255, 0)] as [number, number]) : undefined;
  };
  const c = r.curves;
  if (c && typeof c === 'object') {
    const cv: Partial<Curves> = {};
    for (const k of ['rgb', 'r', 'g', 'b'] as const) {
      const v = curve(c[k]);
      if (v) cv[k] = v;
    }
    patch.curves = cv;
  }
  const g = r.gradient;
  if (g && typeof g === 'object') {
    const stops = (Array.isArray(g.stops) ? g.stops : [])
      .slice(0, 16)
      .filter((s): s is { pos: number; color: string } => !!s && typeof s === 'object' && typeof (s as { color: unknown }).color === 'string' && /^#[0-9a-f]{6}$/i.test((s as { color: string }).color))
      .map((s) => ({ pos: num(s.pos, 0, 1, 0), color: s.color }));
    patch.gradient = { on: g.on === true, amount: num(g.amount, 0, 100, 100), ...(stops.length >= 2 ? { stops } : {}) };
  }
  return patch;
};

/** A user's preset from storage or a file, or null if it has nothing usable. */
export const cleanPreset = (raw: unknown): Preset | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const layers = (Array.isArray(r.layers) ? r.layers : []).slice(0, 24).map(cleanLayer).filter((l): l is LookLayer => !!l);
  const adjust = cleanAdjust(r.adjust);
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
  if (!name) return null;
  return { id: typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) ? r.id : `u-${layerKey()}`, name, category: 'mine', adjust, layers };
};

export const PRESET_FILE_KIND = 'freetool-image-filter-presets';

export const exportPresets = (list: Preset[]) => JSON.stringify({ kind: PRESET_FILE_KIND, version: 1, presets: list.map(({ id, name, adjust, layers }) => ({ id, name, adjust, layers })) }, null, 2);

/** Reads a presets file (or a single preset, or a bare list). Throws with a plain message if nothing is usable. */
export const importPresets = (text: string): Preset[] => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const list = Array.isArray(data) ? data : data && typeof data === 'object' && Array.isArray((data as { presets?: unknown }).presets) ? (data as { presets: unknown[] }).presets : [data];
  const out = list.slice(0, 500).map(cleanPreset).filter((p): p is Preset => !!p);
  if (!out.length) throw new Error('No presets were found in that file.');
  return out;
};

/** A preset from the current edit, keeping only what differs from the defaults. */
export const presetFromState = (name: string, state: Pick<EditState, 'adjust' | 'layers'>): Preset => ({
  id: `u-${layerKey()}`,
  name: name.trim().slice(0, 60) || 'My preset',
  category: 'mine',
  adjust: state.adjust,
  layers: state.layers.map(({ id, params, amount, opacity, blend, visible, mask }) => ({ id, params, amount, opacity, blend, visible, mask })),
});

/* ---------- random looks ---------- */

/** Small deterministic generator so a "random" look can be reproduced from its seed. */
const rng = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
};

const TONE = ['basic', 'cinematic', 'retro', 'color'];
const FINISH = ['texture', 'blur', 'print', 'glitch'];

/** A tasteful random look: a colour or tone filter, sometimes a finishing layer, and light adjustments. */
export const randomLook = (seed: number): Preset => {
  const r = rng(seed);
  const pickFrom = (cats: string[]) => {
    const list = FILTERS.filter((f) => cats.includes(f.category));
    return list[Math.floor(r() * list.length)];
  };
  const jitter = (id: string): Params => {
    const f = getFilter(id)!;
    const p: Params = {};
    for (const d of f.params) {
      if (d.type === 'range') {
        const span = (d.max - d.min) * 0.35;
        const v = d.default + (r() * 2 - 1) * span;
        p[d.key] = Math.round(Math.min(d.max, Math.max(d.min, v)) / (d.step ?? 1)) * (d.step ?? 1);
      } else p[d.key] = d.default;
    }
    return p;
  };
  const first = pickFrom(TONE);
  const layers: LookLayer[] = [{ id: first.id, params: jitter(first.id), amount: 60 + Math.round(r() * 40) }];
  if (r() < 0.5) {
    const second = pickFrom(FINISH);
    const blends: BlendMode[] = ['normal', 'soft-light', 'screen', 'overlay', 'multiply'];
    layers.push({ id: second.id, params: jitter(second.id), amount: 100, opacity: 30 + Math.round(r() * 50), blend: blends[Math.floor(r() * blends.length)] });
  }
  const a = () => Math.round((r() * 2 - 1) * 20);
  return { id: `random-${seed}`, name: 'Random look', category: 'mine', adjust: { light: { contrast: a(), shadows: a() }, colour: { temperature: a(), vibrance: Math.abs(a()) } }, layers };
};
