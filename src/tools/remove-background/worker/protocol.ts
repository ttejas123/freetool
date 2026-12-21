/* Messages between the page and the two workers (AI, mask). */
import type { Raster, Rect } from '../core/types';
import type { ModelFamily, ModelId, Quality } from '../ai/models';
import type { Subject } from '../core/presets';
import type { Refine } from '../core/refine';
import type { ColourSample } from '../core/chroma';
import type { Backend, BackendPref } from '../ai/session';
import type { CachedModel } from '../ai/fetchModel';

/* ---------- AI worker ---------- */

export type AiJob =
  | { kind: 'auto'; family: ModelFamily; quality: Quality }
  | { kind: 'box'; box: Rect; family: ModelFamily; quality: Quality }
  | { kind: 'subjects'; subjects: Subject[] };

export type AiRequest =
  | { type: 'image'; raster: Raster }
  | { type: 'run'; id: number; job: AiJob; backend: BackendPref }
  | { type: 'abort' }
  | { type: 'cache' }
  | { type: 'clear' };

export type AiStage = 'download' | 'init' | 'encode' | 'infer' | 'post';

export interface AiTimings {
  download: number;
  init: number;
  infer: number;
  post: number;
}

export type AiResponse =
  | { type: 'progress'; id: number; stage: AiStage; model: ModelId; loaded: number; total: number; fromCache?: boolean }
  | { type: 'result'; id: number; mask: Uint8Array; width: number; height: number; backend: Backend; models: ModelId[]; timings: AiTimings; notes: string[] }
  | { type: 'error'; id: number; message: string; kind: 'network' | 'integrity' | 'cancelled' | 'memory' | 'unsupported' | 'storage' | 'other' }
  | { type: 'cache'; models: CachedModel[]; webgpu: boolean }
  | { type: 'cleared' };

/* ---------- mask worker ---------- */

export type EngineJob =
  | { kind: 'chroma'; key: string; tolerance: number; softness: number }
  | { kind: 'colour'; samples: ColourSample[]; tolerance: number; softness: number; contiguous: boolean };

export type ExportKind = 'cutout' | 'mask' | 'background';

export type MaskRequest =
  | { type: 'image'; raster: Raster }
  | { type: 'engine'; id: number; job: EngineJob }
  | { type: 'refine'; id: number; base: Uint8Array; settings: Refine; scale: number }
  | { type: 'colours'; id: number; final: Uint8Array; settings: Refine; scale: number; keyHint: string | null }
  | { type: 'guided'; id: number; final: Uint8Array; radius: number; detail: number }
  | { type: 'export'; id: number; file: Blob | null; final: Uint8Array; settings: Refine; scale: number; keyHint: string | null; kind: ExportKind; maxPixels: number };

export type MaskResponse =
  | { type: 'mask'; id: number; mask: Uint8Array; ms: number }
  | { type: 'colours'; id: number; data: Uint8ClampedArray; ms: number }
  | { type: 'export'; id: number; blob: Blob; width: number; height: number; ms: number; note: string | null }
  | { type: 'error'; id: number; message: string };
