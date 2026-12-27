/* Messages between the page and the tracing worker. */
import type { Preprocess, Raster, SwatchInfo, TraceResult, TraceSettings } from '../core/types';
import type { Analysis } from '../core/analyze';

export type ToWorker =
  | { type: 'source'; raster: Raster }
  | { type: 'trace'; id: number; pre: Preprocess; settings: TraceSettings };

export type FromWorker =
  | { type: 'analysis'; analysis: Analysis }
  | { type: 'prepared'; id: number; raster: Raster; palette: SwatchInfo[] }
  | { type: 'progress'; id: number; stage: string; done: number }
  | { type: 'result'; id: number; result: TraceResult }
  | { type: 'error'; id: number; message: string };
