/*
 * Removal engines and the subject presets. A preset is a real combination of engine, model and
 * refinement settings, not a label: e.g. Portraits use the MODNet matting model with soft edges,
 * Products use ISNet with hard edges and hole filling, Green screen uses the chroma key with spill
 * suppression.
 */
import type { Rect } from './types';
import { clamp } from './types';
import type { ModelFamily, Quality, SamPoint } from '../ai/models';
import { DEFAULT_REFINE, normalizeRefine, type Refine } from './refine';
import type { ColourSample } from './chroma';

export type EngineId = 'ai' | 'subject' | 'box' | 'chroma' | 'colour';

export const ENGINES: { id: EngineId; label: string; hint: string; ai: boolean }[] = [
  { id: 'ai', label: 'Automatic AI', hint: 'Finds the main subject and removes everything else.', ai: true },
  { id: 'subject', label: 'Click subject', hint: 'Click the subjects to keep; right-click or Alt-click areas to leave out.', ai: true },
  { id: 'box', label: 'Draw a box', hint: 'Draw a box around the subject; the AI only looks inside it.', ai: true },
  { id: 'chroma', label: 'Chroma key', hint: 'Removes a screen colour (green, blue…), including its shadows.', ai: false },
  { id: 'colour', label: 'Pick colours', hint: 'Click background colours to remove, everywhere or only connected areas.', ai: false },
];

export interface Subject {
  points: SamPoint[];
}

export interface EngineSettings {
  engine: EngineId;
  family: ModelFamily;
  quality: Quality;
  /** Box selection, 0–1 of the image. */
  box: Rect | null;
  /** Click selection: one entry per subject. */
  subjects: Subject[];
  keyColor: string;
  keyTolerance: number;
  keySoftness: number;
  samples: ColourSample[];
  colourTolerance: number;
  colourSoftness: number;
  contiguous: boolean;
}

export const DEFAULT_ENGINE: EngineSettings = {
  engine: 'ai',
  family: 'general',
  quality: 'balanced',
  box: null,
  subjects: [],
  keyColor: '#00b140',
  keyTolerance: 22,
  keySoftness: 14,
  samples: [],
  colourTolerance: 12,
  colourSoftness: 8,
  contiguous: true,
};

export type PresetId = 'general' | 'portrait' | 'product' | 'animal' | 'vehicle' | 'logo' | 'hair' | 'transparent' | 'greenscreen';

export interface Preset {
  id: PresetId;
  label: string;
  hint: string;
  engine: Partial<EngineSettings>;
  refine: Partial<Refine>;
}

export const PRESETS: Preset[] = [
  { id: 'general', label: 'General', hint: 'ISNet, balanced edges.', engine: { engine: 'ai', family: 'general' }, refine: {} },
  {
    id: 'portrait',
    label: 'Portrait',
    hint: 'MODNet portrait matting: soft hair edges, colour fringes removed.',
    engine: { engine: 'ai', family: 'portrait' },
    refine: { softness: 100, threshold: 50, decontaminate: 60, specks: 0.2 },
  },
  {
    id: 'product',
    label: 'Product',
    hint: 'ISNet with crisp edges, holes filled, stray bits removed.',
    engine: { engine: 'ai', family: 'general' },
    refine: { softness: 18, edgeAware: 2, holes: 'small', specks: 0.3, keepLargest: false, decontaminate: 40 },
  },
  {
    id: 'animal',
    label: 'Animal',
    hint: 'ISNet with edge-aware refinement for fur outlines.',
    engine: { engine: 'ai', family: 'general' },
    refine: { softness: 60, edgeAware: 4, detail: 90, specks: 0.2, decontaminate: 50 },
  },
  {
    id: 'vehicle',
    label: 'Vehicle',
    hint: 'ISNet with hard edges; keeps only the main subject.',
    engine: { engine: 'ai', family: 'general' },
    refine: { softness: 14, edgeAware: 2, keepLargest: true, holes: 'off', decontaminate: 30 },
  },
  {
    id: 'logo',
    label: 'Logo / graphic',
    hint: 'Colour removal of the flat background, connected areas only, hard edges.',
    engine: { engine: 'colour', contiguous: true, colourTolerance: 10, colourSoftness: 6 },
    refine: { softness: 30, decontaminate: 70 },
  },
  {
    id: 'hair',
    label: 'Hair & fur',
    hint: 'Keeps the soft matte and follows fine strands with edge-aware refinement.',
    engine: { engine: 'ai', family: 'general', quality: 'high' },
    refine: { softness: 80, edgeAware: 3, detail: 95, decontaminate: 75 },
  },
  {
    id: 'transparent',
    label: 'Glass & sheer',
    hint: 'Keeps partial transparency from the AI matte. Results on glass vary: check the edges.',
    engine: { engine: 'ai', family: 'general' },
    refine: { softness: 100, specks: 0, decontaminate: 80 },
  },
  {
    id: 'greenscreen',
    label: 'Green screen',
    hint: 'Chroma key on the screen colour with spill suppression on the whole subject.',
    engine: { engine: 'chroma', keyTolerance: 22, keySoftness: 14 },
    refine: { softness: 100, despill: 85, despillArea: 'all', decontaminate: 30 },
  },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);

/** Settings for a preset; `detected` is the background colour found on the image border. */
export const applyPreset = (p: Preset, engine: EngineSettings, detected: string | null): { engine: EngineSettings; refine: Refine } => {
  const e: EngineSettings = { ...engine, ...p.engine };
  if (p.id === 'greenscreen' && detected) e.keyColor = detected;
  if (p.id === 'logo') e.samples = detected ? [{ x: 0, y: 0, color: detected }, { x: 1, y: 1, color: detected }] : e.samples;
  return { engine: e, refine: { ...DEFAULT_REFINE, ...p.refine } };
};

/** Which preset matches the current settings exactly (null when edited). */
export const matchPreset = (engine: EngineSettings, refine: Refine): PresetId | null => {
  for (const p of PRESETS) {
    const want = { ...DEFAULT_REFINE, ...p.refine };
    const sameRefine = (Object.keys(want) as (keyof Refine)[]).every((k) => want[k] === refine[k]);
    const sameEngine = (Object.keys(p.engine) as (keyof EngineSettings)[]).filter((k) => k !== 'quality' && k !== 'samples').every((k) => p.engine[k] === engine[k]);
    if (sameRefine && sameEngine) return p.id;
  }
  return null;
};

const HEX = /^#[0-9a-f]{6}$/i;
const n01 = (v: unknown) => clamp(Number(v) || 0, 0, 1);

/** Validate engine settings from storage or a project file. */
export const normalizeEngine = (raw: unknown): EngineSettings => {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_ENGINE;
  const pct = (v: unknown, f: number) => (Number.isFinite(Number(v)) ? clamp(Math.round(Number(v)), 0, 100) : f);
  const box = r.box && typeof r.box === 'object' ? (r.box as Record<string, unknown>) : null;
  const subjects = Array.isArray(r.subjects)
    ? r.subjects.slice(0, 12).map((s) => ({
        points: Array.isArray((s as Subject)?.points) ? (s as Subject).points.slice(0, 40).map((p) => ({ x: n01(p?.x), y: n01(p?.y), positive: p?.positive !== false })) : [],
      }))
    : d.subjects;
  return {
    engine: ENGINES.some((e) => e.id === r.engine) ? (r.engine as EngineId) : d.engine,
    family: r.family === 'portrait' ? 'portrait' : 'general',
    quality: r.quality === 'fast' || r.quality === 'high' || r.quality === 'balanced' ? r.quality : d.quality,
    box: box ? { x: n01(box.x), y: n01(box.y), w: n01(box.w), h: n01(box.h) } : null,
    subjects,
    keyColor: typeof r.keyColor === 'string' && HEX.test(r.keyColor) ? r.keyColor : d.keyColor,
    keyTolerance: pct(r.keyTolerance, d.keyTolerance),
    keySoftness: pct(r.keySoftness, d.keySoftness),
    samples: Array.isArray(r.samples)
      ? r.samples
          .slice(0, 16)
          .filter((s) => s && typeof s.color === 'string' && HEX.test(s.color))
          .map((s) => ({ x: n01(s.x), y: n01(s.y), color: s.color as string }))
      : d.samples,
    colourTolerance: pct(r.colourTolerance, d.colourTolerance),
    colourSoftness: pct(r.colourSoftness, d.colourSoftness),
    contiguous: typeof r.contiguous === 'boolean' ? r.contiguous : d.contiguous,
  };
};

export { normalizeRefine };
