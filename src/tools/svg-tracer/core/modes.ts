/*
 * Tracing modes. Each one is a full set of algorithm settings (engine, colour reduction, threshold,
 * curve fitting, clean-up) plus the preprocessing it needs, not just a label.
 */
import type { Preprocess, TraceSettings } from './types';

export const DEFAULT_SETTINGS: TraceSettings = {
  engine: 'regions',
  colorMode: 'color',
  detail: 600,
  colors: 8,
  colorPrecision: 6,
  colorMerge: 4,
  threshold: 128,
  thresholdMethod: 'otsu',
  adaptiveWindow: 31,
  contrastSensitivity: 10,
  alphaThreshold: 128,
  invert: false,
  noise: 1,
  minArea: 8,
  cornerThreshold: 110,
  smoothing: 3,
  fitTolerance: 1,
  nodeReduction: 0.8,
  precision: 1,
  maxNodes: 0,
  strokeWidth: 0,
  gapClose: 0,
  holes: true,
  transparency: true,
  layering: 'stacked',
  dropBackground: false,
};

/** Preprocessing fields a mode may set; picking a mode resets these and keeps crop / rotate / flip. */
export type ModePreprocess = Partial<Pick<Preprocess, 'blur' | 'denoise' | 'posterize' | 'sharpen' | 'edges' | 'grayscale'>>;
const MODE_PRE_KEYS = ['blur', 'denoise', 'posterize', 'sharpen', 'edges', 'grayscale'] as const;

export type ModeId =
  | 'bw'
  | 'color'
  | 'grayscale'
  | 'logo'
  | 'icon'
  | 'silhouette'
  | 'outline'
  | 'centerline'
  | 'signature'
  | 'sketch'
  | 'technical'
  | 'photo'
  | 'posterized'
  | 'pixel'
  | 'artistic';

export interface Mode {
  id: ModeId;
  label: string;
  hint: string;
  settings: Partial<TraceSettings>;
  preprocess?: ModePreprocess;
}

export const MODES: Mode[] = [
  { id: 'logo', label: 'Logo', hint: 'Few flat colours, crisp corners, clean curves', settings: { colors: 5, colorMerge: 8, noise: 2, minArea: 20, smoothing: 4, cornerThreshold: 120, fitTolerance: 0.8, detail: 800 }, preprocess: { denoise: 1 } },
  { id: 'icon', label: 'Icon', hint: 'Small artwork, 2–3 colours, sharp geometry', settings: { colors: 3, colorMerge: 10, detail: 256, smoothing: 1, cornerThreshold: 135, fitTolerance: 0.6, minArea: 4 } },
  { id: 'color', label: 'Full colour', hint: 'Illustrations with many flat colours', settings: { colors: 12, colorMerge: 3, smoothing: 2, minArea: 6 } },
  { id: 'bw', label: 'Black & white', hint: 'Two tones with an automatic (Otsu) cut-off', settings: { colorMode: 'bw', colors: 2, minArea: 10 } },
  { id: 'grayscale', label: 'Grayscale', hint: 'Shades of grey as stacked layers', settings: { colorMode: 'gray', colors: 6, smoothing: 2 } },
  { id: 'silhouette', label: 'Silhouette', hint: 'One solid filled shape, no holes, background left out', settings: { colorMode: 'bw', holes: false, gapClose: 2, minArea: 60, smoothing: 4, dropBackground: true } },
  { id: 'outline', label: 'Outline', hint: 'The edges of dark shapes as strokes', settings: { engine: 'outline', colorMode: 'bw', strokeWidth: 1.5, smoothing: 3, minArea: 20 } },
  { id: 'centerline', label: 'Centerline', hint: 'Single strokes down the middle of lines', settings: { engine: 'centerline', colorMode: 'bw', smoothing: 3, minArea: 9, gapClose: 1, detail: 900 } },
  { id: 'signature', label: 'Signature', hint: 'Handwriting on paper; adapts to uneven light', settings: { colorMode: 'bw', thresholdMethod: 'adaptive', adaptiveWindow: 41, contrastSensitivity: 14, smoothing: 5, fitTolerance: 0.8, minArea: 12, dropBackground: true, detail: 1000 }, preprocess: { denoise: 1 } },
  { id: 'sketch', label: 'Pencil sketch', hint: 'Soft pencil lines on paper', settings: { colorMode: 'bw', thresholdMethod: 'adaptive', adaptiveWindow: 25, contrastSensitivity: 8, smoothing: 2, minArea: 6, dropBackground: true, detail: 900 }, preprocess: { blur: 1 } },
  { id: 'technical', label: 'Technical drawing', hint: 'Straight centre lines with sharp corners', settings: { engine: 'centerline', colorMode: 'bw', thresholdMethod: 'adaptive', adaptiveWindow: 35, contrastSensitivity: 10, smoothing: 0, nodeReduction: 0.7, cornerThreshold: 150, precision: 2, minArea: 4, detail: 1200 } },
  { id: 'photo', label: 'Photo', hint: 'Many colours and fine detail; large files', settings: { colors: 24, colorPrecision: 5, colorMerge: 2, detail: 700, smoothing: 1, minArea: 3, fitTolerance: 1.2 } },
  { id: 'posterized', label: 'Posterized', hint: 'Bold poster look with banded colour', settings: { colors: 6, colorMerge: 6, smoothing: 2, noise: 2 }, preprocess: { posterize: 4 } },
  { id: 'pixel', label: 'Pixel art', hint: 'Exact pixel squares and colours, no smoothing', settings: { engine: 'pixel', colors: 64, colorPrecision: 8, colorMerge: 0, noise: 0, detail: 512, precision: 0, smoothing: 0 } },
  { id: 'artistic', label: 'Artistic', hint: 'Loose painted blobs with soft curves', settings: { colors: 7, colorMerge: 10, smoothing: 8, fitTolerance: 3, minArea: 80, noise: 3, cornerThreshold: 60 }, preprocess: { blur: 3 } },
];

export const modeById = (id: string) => MODES.find((m) => m.id === id);

export const settingsFor = (mode: Mode): TraceSettings => ({ ...DEFAULT_SETTINGS, ...mode.settings });

/** Preprocessing after picking a mode: the mode's own values, everything else kept. */
export const preprocessFor = (mode: Mode, current: Preprocess, defaults: Preprocess): Preprocess => {
  const next = { ...current };
  for (const k of MODE_PRE_KEYS) (next as Record<string, unknown>)[k] = mode.preprocess?.[k] ?? defaults[k];
  return next;
};

/** The mode whose settings all match, if any. */
export const matchMode = (s: TraceSettings): ModeId | null => {
  for (const m of MODES) {
    const full = settingsFor(m);
    if ((Object.keys(full) as (keyof TraceSettings)[]).every((k) => k === 'detail' || full[k] === s[k])) return m.id;
  }
  return null;
};

/* ---------- ranges and validation ---------- */

type NumericKey = { [K in keyof TraceSettings]: TraceSettings[K] extends number ? K : never }[keyof TraceSettings];

export const LIMITS: Record<NumericKey, { min: number; max: number; step: number }> = {
  detail: { min: 64, max: 2400, step: 16 },
  colors: { min: 2, max: 64, step: 1 },
  colorPrecision: { min: 1, max: 8, step: 1 },
  colorMerge: { min: 0, max: 40, step: 1 },
  threshold: { min: 1, max: 254, step: 1 },
  adaptiveWindow: { min: 3, max: 101, step: 2 },
  contrastSensitivity: { min: 0, max: 40, step: 1 },
  alphaThreshold: { min: 1, max: 254, step: 1 },
  noise: { min: 0, max: 4, step: 1 },
  minArea: { min: 0, max: 400, step: 1 },
  cornerThreshold: { min: 30, max: 175, step: 5 },
  smoothing: { min: 0, max: 10, step: 1 },
  fitTolerance: { min: 0.2, max: 6, step: 0.1 },
  nodeReduction: { min: 0, max: 6, step: 0.1 },
  precision: { min: 0, max: 3, step: 1 },
  maxNodes: { min: 0, max: 5000, step: 10 },
  strokeWidth: { min: 0, max: 20, step: 0.5 },
  gapClose: { min: 0, max: 8, step: 1 },
};

const ENGINES = ['regions', 'outline', 'centerline', 'pixel'] as const;
const COLOR_MODES = ['color', 'gray', 'bw'] as const;
const METHODS = ['fixed', 'otsu', 'adaptive'] as const;
const LAYERINGS = ['stacked', 'cutout'] as const;
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Settings from storage or a file: unknown keys dropped, numbers clamped, wrong types replaced by defaults. */
export const normalizeSettings = (raw: unknown): TraceSettings => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(LIMITS) as NumericKey[]) {
    const v = Number(r[k]);
    if (Number.isFinite(v)) out[k] = Math.min(LIMITS[k].max, Math.max(LIMITS[k].min, v));
  }
  out.engine = oneOf(ENGINES, r.engine, out.engine);
  out.colorMode = oneOf(COLOR_MODES, r.colorMode, out.colorMode);
  out.thresholdMethod = oneOf(METHODS, r.thresholdMethod, out.thresholdMethod);
  out.layering = oneOf(LAYERINGS, r.layering, out.layering);
  for (const k of ['invert', 'holes', 'transparency', 'dropBackground'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  if (out.adaptiveWindow % 2 === 0) out.adaptiveWindow += 1;
  return out;
};

/* ---------- which settings apply ---------- */

export type SettingKey = keyof TraceSettings;

/** For each setting: null when it applies to the current engine, or the reason it doesn't. */
export const unsupported = (s: TraceSettings): Partial<Record<SettingKey, string>> => {
  const out: Partial<Record<SettingKey, string>> = {};
  const strokes = s.engine === 'outline' || s.engine === 'centerline';
  const bw = strokes || s.colorMode === 'bw';
  if (bw) {
    const why = strokes ? 'Outline and centerline trace one ink colour' : 'Black & white uses a threshold, not a colour count';
    out.colors = why;
    out.colorPrecision = why;
    out.colorMerge = why;
  } else {
    const why = 'Only used for black & white, outline and centerline';
    out.threshold = why;
    out.thresholdMethod = why;
    out.adaptiveWindow = why;
    out.contrastSensitivity = why;
  }
  if (bw && s.thresholdMethod !== 'adaptive') {
    out.adaptiveWindow = 'Only used by the adaptive threshold';
    out.contrastSensitivity = 'Only used by the adaptive threshold';
  }
  if (bw && s.thresholdMethod === 'otsu') out.threshold = 'Otsu picks the cut-off automatically';
  if (s.engine === 'pixel') {
    const why = 'Pixel art keeps every pixel edge exactly';
    out.smoothing = why;
    out.cornerThreshold = why;
    out.fitTolerance = why;
    out.nodeReduction = why;
    out.minArea = why;
    out.maxNodes = why;
    out.layering = 'Pixel art always cuts each colour out exactly';
    out.colorPrecision = 'Pixel art keeps the exact colours';
  } else if (s.smoothing === 0) {
    out.cornerThreshold = 'Curves are off (Curve smoothing is 0)';
    out.fitTolerance = 'Curves are off (Curve smoothing is 0)';
  } else if (s.engine !== 'centerline') {
    out.nodeReduction = 'Used when Curve smoothing is 0; curves use Fit tolerance';
  }
  if (!strokes) out.strokeWidth = 'Filled shapes have no stroke';
  if (s.engine === 'centerline') {
    out.holes = 'Centre lines have no holes';
    out.maxNodes = 'Applies to closed shapes only';
  }
  if (s.engine !== 'regions') out.layering = out.layering ?? 'Only for filled colour shapes';
  if (strokes) out.dropBackground = 'Stroke modes never draw the background';
  if (strokes) out.noise = 'Use Minimum size and Gap closing to clean lines';
  if (s.engine === 'regions' && !bw) out.gapClose = 'Gap closing works on black & white shapes';
  if (s.engine === 'pixel') out.gapClose = 'Pixel art keeps every pixel exactly';
  if (!s.transparency) out.alphaThreshold = 'Transparent areas are filled with white first';
  return out;
};
